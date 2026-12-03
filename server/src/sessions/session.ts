import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.js';
import { SftpConnection, type Credentials, type HostKeyInfo } from '../sftp/connection.js';
import { resolveTarget } from '../services/network-policy.js';
import { TransferManager, type ConnRef } from '../transfers/engine.js';
import type { Side } from '../transfers/types.js';
import { AppError, publicError, type PublicError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { isWithin, normalizeRoot, resolveScoped } from '../utils/paths.js';
import { entryType } from '../utils/permissions.js';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'failed';

export interface SideStatus {
  side: Side;
  state: ConnectionState;
  host?: string;
  port?: number;
  username?: string;
  root?: string;
  initialPath?: string;
  fingerprint?: string;
  algorithm?: string;
  connectedAt?: number;
  error?: PublicError;
}

export interface ConnectInput {
  host: string;
  port: number;
  username: string;
  credentials: Credentials;
  rootPath?: string;
  expectedFingerprint?: string;
}

export interface HostKeyPrompt {
  requestId: string;
  side: Side;
  host: string;
  port: number;
  fingerprint: string;
  algorithm: string;
  timeoutMs: number;
}

type Emit = (event: string, payload: unknown) => void;

interface PendingHostKey {
  resolve: (accepted: boolean) => void;
  timer: NodeJS.Timeout;
}

interface DownloadTicket {
  side: Side;
  path: string;
  expiresAt: number;
}

const SIDES: Side[] = ['A', 'B'];

export class Session {
  readonly id = crypto.randomUUID();
  /** Bearer token for the HTTP upload route. Lives only in this object and in client memory. */
  readonly token = crypto.randomBytes(32).toString('base64url');
  readonly transfers: TransferManager;
  lastActivity = Date.now();
  private destroyedFlag = false;

  private conns: Record<Side, ConnRef | null> = { A: null, B: null };
  private states: Record<Side, SideStatus> = {
    A: { side: 'A', state: 'disconnected' },
    B: { side: 'B', state: 'disconnected' },
  };
  private generation: Record<Side, number> = { A: 0, B: 0 };
  private pendingHostKeys = new Map<string, PendingHostKey>();
  private acceptedHostKeys = new Map<string, string>();
  private tickets = new Map<string, DownloadTicket>();

  constructor(
    private config: AppConfig,
    private emit: Emit,
  ) {
    this.transfers = new TransferManager({
      getConn: (side) => this.getConn(side),
      emit: (snapshot) => this.emit('transfer:update', snapshot),
      onActivity: () => this.touch(),
      maxConcurrent: config.maxConcurrentTransfers,
    });
  }

  get destroyed(): boolean {
    return this.destroyedFlag;
  }

  touch(): void {
    this.lastActivity = Date.now();
  }

  isIdle(now: number): boolean {
    return now - this.lastActivity > this.config.sessionIdleTimeoutMs;
  }

  status(side: Side): SideStatus {
    return { ...this.states[side] };
  }

  getConn(side: Side): ConnRef {
    const ref = this.conns[side];
    if (!ref || ref.conn.isClosed) throw new AppError('NOT_CONNECTED', `Server ${side} is not connected.`);
    return ref;
  }

  private setStatus(side: Side, next: Omit<SideStatus, 'side'>): void {
    this.states[side] = { side, ...next };
    if (!this.destroyedFlag) this.emit('conn:status', this.status(side));
  }

  // ------------------------------------------------------------- host keys

  private async verifyHostKey(side: Side, info: HostKeyInfo, expected?: string): Promise<boolean> {
    const key = `${info.host.toLowerCase()}:${info.port}`;
    const mismatch = () =>
      new AppError(
        'HOSTKEY_MISMATCH',
        `Host key verification failed: the server presented ${info.fingerprint}, which does not match the expected fingerprint. The connection was closed.`,
      );

    if (expected) {
      if (info.fingerprint !== expected) throw mismatch();
      this.acceptedHostKeys.set(key, info.fingerprint);
      return true;
    }
    const pinned = this.config.knownHostFingerprints.get(key);
    if (pinned) {
      if (info.fingerprint !== pinned) throw mismatch();
      return true;
    }
    const accepted = this.acceptedHostKeys.get(key);
    if (accepted) {
      if (accepted !== info.fingerprint) throw mismatch();
      return true;
    }
    if (this.config.strictHostKeyChecking) {
      throw new AppError(
        'HOSTKEY_UNKNOWN',
        `This server's host key (${info.fingerprint}) is not pinned, and strict host key checking is on. Enter the expected fingerprint to connect.`,
      );
    }

    const ok = await this.promptHostKey(side, info);
    if (ok) this.acceptedHostKeys.set(key, info.fingerprint);
    return ok;
  }

  private promptHostKey(side: Side, info: HostKeyInfo): Promise<boolean> {
    if (this.destroyedFlag) return Promise.resolve(false);
    const requestId = crypto.randomUUID();
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingHostKeys.delete(requestId);
        this.emit('hostkey:expired', { requestId });
        resolve(false);
      }, this.config.hostKeyPromptTimeoutMs);
      this.pendingHostKeys.set(requestId, { resolve, timer });
      const prompt: HostKeyPrompt = {
        requestId,
        side,
        host: info.host,
        port: info.port,
        fingerprint: info.fingerprint,
        algorithm: info.algorithm,
        timeoutMs: this.config.hostKeyPromptTimeoutMs,
      };
      this.emit('hostkey:verify', prompt);
    });
  }

  respondHostKey(requestId: string, accepted: boolean): boolean {
    const pending = this.pendingHostKeys.get(requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pendingHostKeys.delete(requestId);
    pending.resolve(accepted);
    return true;
  }

  // ------------------------------------------------------------ connections

  private async open(side: Side, input: ConnectInput): Promise<SftpConnection> {
    const address = await resolveTarget(input.host, {
      blockPrivateNetworks: this.config.blockPrivateNetworks,
      allowedHosts: this.config.allowedHosts,
    });
    const mayPrompt = !input.expectedFingerprint && !this.config.strictHostKeyChecking;
    return SftpConnection.connect({
      host: input.host.trim(),
      address,
      port: input.port,
      username: input.username,
      credentials: input.credentials,
      readyTimeoutMs: this.config.sshReadyTimeoutMs + (mayPrompt ? this.config.hostKeyPromptTimeoutMs : 0),
      verifyHostKey: (info) => this.verifyHostKey(side, info, input.expectedFingerprint),
    });
  }

  async connect(side: Side, input: ConnectInput): Promise<SideStatus> {
    if (this.destroyedFlag) throw new AppError('SESSION_INVALID', 'The session has ended.');
    const gen = ++this.generation[side];
    this.closeSide(side);
    const base = { host: input.host.trim(), port: input.port, username: input.username };
    this.setStatus(side, { state: 'connecting', ...base });

    let conn: SftpConnection | null = null;
    try {
      const root = normalizeRoot(input.rootPath);
      conn = await this.open(side, input);
      if (this.destroyedFlag || this.generation[side] !== gen) {
        conn.close();
        throw new AppError('CANCELLED', 'The connection attempt was superseded.');
      }

      const rootStat = await conn.stat(root).catch(() => null);
      if (!rootStat || entryType(rootStat.mode) !== 'dir') {
        throw new AppError('NOT_FOUND', 'The root directory does not exist on this server.');
      }
      let home = root;
      try {
        const realHome = await conn.realpath('.');
        if (isWithin(root, realHome)) home = resolveScoped(root, realHome);
      } catch {
        /* fall back to the root */
      }

      const connected = conn;
      connected.on('lost', () => {
        if (this.conns[side]?.conn !== connected) return;
        this.conns[side] = null;
        this.transfers.cancelForSide(side);
        logger.warn('sftp.connection_lost', { session: this.id, side });
        this.setStatus(side, {
          state: 'disconnected',
          ...base,
          error: { code: 'NETWORK', message: 'The connection to the server was lost.' },
        });
      });
      this.conns[side] = { conn: connected, root };
      this.setStatus(side, {
        state: 'connected',
        ...base,
        root,
        initialPath: home,
        fingerprint: connected.hostKey.fingerprint,
        algorithm: connected.hostKey.algorithm,
        connectedAt: Date.now(),
      });
      logger.info('sftp.connected', { session: this.id, side });
      return this.status(side);
    } catch (e) {
      if (conn && this.conns[side]?.conn !== conn) conn.close();
      const err = publicError(e);
      if (this.generation[side] === gen && !this.destroyedFlag) {
        this.setStatus(side, { state: 'failed', ...base, error: err });
      }
      logger.info('sftp.connect_failed', { session: this.id, side, code: err.code });
      throw e;
    }
  }

  /** Open a connection, confirm it works, then close it again. Nothing is kept. */
  async test(side: Side, input: ConnectInput): Promise<{ fingerprint: string; algorithm: string; root: string }> {
    if (this.destroyedFlag) throw new AppError('SESSION_INVALID', 'The session has ended.');
    const root = normalizeRoot(input.rootPath);
    const conn = await this.open(side, input);
    try {
      const st = await conn.stat(root).catch(() => null);
      if (!st || entryType(st.mode) !== 'dir') throw new AppError('NOT_FOUND', 'The root directory does not exist on this server.');
      return { fingerprint: conn.hostKey.fingerprint, algorithm: conn.hostKey.algorithm, root };
    } finally {
      conn.close();
    }
  }

  private closeSide(side: Side): void {
    this.transfers.cancelForSide(side);
    for (const [id, ticket] of this.tickets) if (ticket.side === side) this.tickets.delete(id);
    const ref = this.conns[side];
    this.conns[side] = null;
    ref?.conn.close();
  }

  disconnect(side: Side): SideStatus {
    this.generation[side]++;
    this.closeSide(side);
    this.setStatus(side, { state: 'disconnected' });
    logger.info('sftp.disconnected', { session: this.id, side });
    return this.status(side);
  }

  // --------------------------------------------------------------- downloads

  createDownloadTicket(side: Side, path: string): string {
    const now = Date.now();
    for (const [id, t] of this.tickets) if (t.expiresAt < now) this.tickets.delete(id);
    if (this.tickets.size >= 50) throw new AppError('RATE_LIMITED', 'Too many pending downloads. Try again shortly.');
    const id = crypto.randomBytes(24).toString('base64url');
    this.tickets.set(id, { side, path, expiresAt: now + this.config.downloadTicketTtlMs });
    return id;
  }

  /** Single use: a ticket is deleted as soon as it is read. */
  consumeTicket(id: string): DownloadTicket | null {
    const ticket = this.tickets.get(id);
    if (!ticket) return null;
    this.tickets.delete(id);
    return ticket.expiresAt >= Date.now() ? ticket : null;
  }

  hasTicket(id: string): boolean {
    return this.tickets.has(id);
  }

  // ---------------------------------------------------------------- cleanup

  /**
   * Release everything this session holds. Safe to call any number of times and from
   * any disconnect, timeout or error path.
   */
  destroy(reason: string): void {
    if (this.destroyedFlag) return;
    this.destroyedFlag = true;
    logger.info('session.destroyed', { session: this.id, reason });

    this.transfers.dispose();
    for (const [id, pending] of this.pendingHostKeys) {
      clearTimeout(pending.timer);
      pending.resolve(false);
      this.pendingHostKeys.delete(id);
    }
    this.tickets.clear();
    this.acceptedHostKeys.clear();
    for (const side of SIDES) {
      this.generation[side]++;
      const ref = this.conns[side];
      this.conns[side] = null;
      ref?.conn.close();
      this.states[side] = { side, state: 'disconnected' };
    }
    this.emit = () => undefined;
  }
}
