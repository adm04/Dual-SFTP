import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { Client, type ConnectConfig, type FileEntry, type SFTPWrapper, type Stats } from 'ssh2';
import { AppError, toAppError } from '../utils/errors.js';

export interface HostKeyInfo {
  host: string;
  port: number;
  fingerprint: string;
  algorithm: string;
}

export type HostKeyVerifier = (info: HostKeyInfo) => Promise<boolean>;

export type Credentials =
  | { type: 'password'; password: string }
  | { type: 'key'; privateKey: string; passphrase?: string };

export interface ConnectOptions {
  /** The host name the user typed (used for host-key identity and display). */
  host: string;
  /** The address actually dialled (resolved once by the network policy). */
  address: string;
  port: number;
  username: string;
  credentials: Credentials;
  readyTimeoutMs: number;
  verifyHostKey: HostKeyVerifier;
}

export function fingerprintOf(key: Buffer): string {
  return `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

function keyAlgorithm(key: Buffer): string {
  try {
    const len = key.readUInt32BE(0);
    if (len > 64) return 'unknown';
    return key.subarray(4, 4 + len).toString('ascii');
  } catch {
    return 'unknown';
  }
}

function cb<T>(fn: (done: (err: Error | null | undefined, value?: T) => void) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    fn((err, value) => (err ? reject(err) : resolve(value as T)));
  });
}

/**
 * A single SSH connection with one SFTP channel. Credentials are handed to ssh2 for the
 * handshake and are not stored on this object.
 */
export class SftpConnection extends EventEmitter {
  private closed = false;

  private constructor(
    private client: Client | null,
    private sftp: SFTPWrapper | null,
    readonly hostKey: HostKeyInfo,
    readonly username: string,
  ) {
    super();
    client?.on('close', () => {
      if (!this.closed) {
        this.closed = true;
        this.release();
        this.emit('lost');
      }
    });
    // Errors after "ready" are followed by "close"; the close handler reports them.
    client?.on('error', () => undefined);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Identity used to detect when both panes point at the same account on the same host. */
  get identity(): string {
    return `${this.username}@${this.hostKey.fingerprint}`;
  }

  static connect(opts: ConnectOptions): Promise<SftpConnection> {
    return new Promise<SftpConnection>((resolve, reject) => {
      const client = new Client();
      let settled = false;
      let hostKey: HostKeyInfo | undefined;
      let hostKeyError: AppError | undefined;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        client.removeAllListeners('ready');
        client.on('error', () => undefined);
        client.end();
        reject(hostKeyError ?? toAppError(err));
      };

      client.once('ready', () => {
        client.sftp((err, sftp) => {
          if (err) return fail(err);
          if (settled) {
            client.end();
            return;
          }
          settled = true;
          resolve(new SftpConnection(client, sftp, hostKey!, opts.username));
        });
      });
      client.on('error', fail);
      client.once('close', () => fail(new AppError('NETWORK', 'The connection closed before it was ready.')));

      const config: ConnectConfig = {
        host: opts.address,
        port: opts.port,
        username: opts.username,
        readyTimeout: opts.readyTimeoutMs,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 4,
        tryKeyboard: false,
        hostVerifier: ((key: Buffer, verify: (ok: boolean) => void) => {
          hostKey = { host: opts.host, port: opts.port, fingerprint: fingerprintOf(key), algorithm: keyAlgorithm(key) };
          opts.verifyHostKey(hostKey).then(
            (ok) => {
              if (!ok) hostKeyError = new AppError('HOSTKEY_REJECTED', 'The host key was not accepted, so the connection was closed.');
              verify(ok);
            },
            (e: unknown) => {
              hostKeyError = toAppError(e);
              verify(false);
            },
          );
          return undefined;
        }) as unknown as ConnectConfig['hostVerifier'],
      };
      if (opts.credentials.type === 'password') {
        config.password = opts.credentials.password;
      } else {
        config.privateKey = opts.credentials.privateKey;
        if (opts.credentials.passphrase) config.passphrase = opts.credentials.passphrase;
      }

      try {
        client.connect(config);
      } catch (e) {
        // Synchronous failures are usually private-key parsing problems.
        fail(e);
      }
    });
  }

  private get channel(): SFTPWrapper {
    if (this.closed || !this.sftp) throw new AppError('NOT_CONNECTED', 'This server is not connected.');
    return this.sftp;
  }

  readdir(p: string): Promise<FileEntry[]> {
    return cb<FileEntry[]>((done) => this.channel.readdir(p, done));
  }
  stat(p: string): Promise<Stats> {
    return cb<Stats>((done) => this.channel.stat(p, done));
  }
  lstat(p: string): Promise<Stats> {
    return cb<Stats>((done) => this.channel.lstat(p, done));
  }
  async statOrNull(p: string): Promise<Stats | null> {
    try {
      return await this.lstat(p);
    } catch (e) {
      if ((e as { code?: unknown }).code === 2) return null;
      throw e;
    }
  }
  mkdir(p: string, mode?: number): Promise<void> {
    return cb<void>((done) => this.channel.mkdir(p, mode === undefined ? {} : { mode }, done));
  }
  rmdir(p: string): Promise<void> {
    return cb<void>((done) => this.channel.rmdir(p, done));
  }
  unlink(p: string): Promise<void> {
    return cb<void>((done) => this.channel.unlink(p, done));
  }
  rename(from: string, to: string): Promise<void> {
    return cb<void>((done) => this.channel.rename(from, to, done));
  }
  chmod(p: string, mode: number): Promise<void> {
    return cb<void>((done) => this.channel.chmod(p, mode, done));
  }
  realpath(p: string): Promise<string> {
    return cb<string>((done) => this.channel.realpath(p, done));
  }
  createReadStream(p: string): Readable {
    return this.channel.createReadStream(p, { highWaterMark: 64 * 1024 });
  }
  /**
   * Open (create or truncate) a remote file for writing. The file is opened here rather
   * than by ssh2's stream because ssh2's stream always fchmods new files to 0666 when no
   * mode is given, which would bypass the server's umask. With no mode, the remote
   * server's own defaults apply.
   */
  async openWriteStream(p: string, mode?: number): Promise<Writable> {
    const channel = this.channel;
    const handle = await cb<Buffer>((done) => channel.open(p, 'w', mode === undefined ? {} : { mode }, done));
    return channel.createWriteStream(p, { handle, autoClose: true });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const client = this.client;
    this.release();
    try {
      client?.end();
    } catch {
      /* already closed */
    }
  }

  private release(): void {
    this.sftp = null;
    this.client = null;
  }
}
