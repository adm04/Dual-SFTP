/**
 * A small SFTP server backed by an in-memory file tree, for tests only. It speaks the
 * real SSH/SFTP protocol through ssh2's server implementation, so the code under test
 * exercises the same client paths it uses against OpenSSH.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import ssh2 from 'ssh2';
import type { Attributes, Connection, ParsedKey, SFTPWrapper } from 'ssh2';

const { Server, utils } = ssh2;
const { STATUS_CODE, OPEN_MODE } = utils.sftp;
const posix = path.posix;

const S_IFDIR = 0o040000;
const S_IFREG = 0o100000;

interface DirNode {
  type: 'dir';
  mode: number;
  mtime: number;
}
interface FileNode {
  type: 'file';
  mode: number;
  mtime: number;
  buf: Buffer;
  size: number;
}
type Node = DirNode | FileNode;

interface FileHandle {
  kind: 'file';
  path: string;
}
interface DirHandle {
  kind: 'dir';
  path: string;
  done: boolean;
}

export interface MemorySftpOptions {
  username?: string;
  password?: string;
  /** Keys (public or private, any format ssh2 parses) accepted for publickey auth. */
  authorizedKeys?: string[];
  home?: string;
  /** Paths whose chmod returns PERMISSION_DENIED. */
  denyChmod?: Set<string>;
  /** Artificial delay per READ request, to make transfers observable. */
  readDelayMs?: number;
}

export class MemorySftpServer {
  readonly username: string;
  readonly password: string;
  readonly hostKey: string;
  readonly fingerprint: string;
  port = 0;
  readonly nodes = new Map<string, Node>();
  readonly denyChmod: Set<string>;
  readDelayMs: number;
  private server: InstanceType<typeof Server>;
  private clients = new Set<Connection>();
  private home: string;
  private authorizedKeys: ParsedKey[] = [];

  constructor(opts: MemorySftpOptions = {}) {
    this.username = opts.username ?? 'tester';
    this.password = opts.password ?? 'secret-pass';
    this.home = opts.home ?? '/home/tester';
    this.denyChmod = opts.denyChmod ?? new Set();
    this.readDelayMs = opts.readDelayMs ?? 0;
    const keys = utils.generateKeyPairSync('ed25519');
    this.hostKey = keys.private;
    const parsed = utils.parseKey(keys.private);
    if (parsed instanceof Error) throw parsed;
    const pub = (Array.isArray(parsed) ? parsed[0] : parsed)!.getPublicSSH();
    this.fingerprint = `SHA256:${crypto.createHash('sha256').update(pub).digest('base64').replace(/=+$/, '')}`;
    for (const text of opts.authorizedKeys ?? []) {
      const k = utils.parseKey(text);
      if (k instanceof Error) throw k;
      this.authorizedKeys.push((Array.isArray(k) ? k[0] : k)!);
    }

    this.mkdirp('/');
    this.mkdirp(this.home);
    this.server = new Server({ hostKeys: [this.hostKey] }, (client) => this.onClient(client));
  }

  // ------------------------------------------------------------ fixtures

  mkdirp(p: string, mode = 0o755): void {
    const parts = posix.normalize(p).split('/').filter(Boolean);
    let cur = '/';
    if (!this.nodes.has('/')) this.nodes.set('/', { type: 'dir', mode: 0o755, mtime: now() });
    for (const part of parts) {
      cur = posix.join(cur, part);
      if (!this.nodes.has(cur)) this.nodes.set(cur, { type: 'dir', mode, mtime: now() });
    }
  }

  writeFile(p: string, data: Buffer | string, mode = 0o644): void {
    this.mkdirp(posix.dirname(p));
    const buf = Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(data, 'utf8');
    this.nodes.set(p, { type: 'file', mode, mtime: now(), buf, size: buf.length });
  }

  readFile(p: string): Buffer | null {
    const n = this.nodes.get(p);
    return n?.type === 'file' ? n.buf.subarray(0, n.size) : null;
  }

  modeOf(p: string): number | null {
    return this.nodes.get(p)?.mode ?? null;
  }

  get connectionCount(): number {
    return this.clients.size;
  }

  listen(): Promise<number> {
    return new Promise((resolve) => {
      this.server.listen(0, '127.0.0.1', () => {
        this.port = (this.server.address() as AddressInfo).port;
        resolve(this.port);
      });
    });
  }

  close(): Promise<void> {
    for (const c of this.clients) c.end();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  // -------------------------------------------------------------- protocol

  private onClient(client: Connection): void {
    this.clients.add(client);
    client.on('close', () => this.clients.delete(client));
    client.on('error', () => undefined);
    client.on('authentication', (ctx) => {
      if (ctx.username !== this.username) return ctx.reject();
      if (ctx.method === 'password' && ctx.password === this.password) return ctx.accept();
      if (ctx.method === 'publickey') {
        const key = this.authorizedKeys.find((k) => ctx.key.data.equals(k.getPublicSSH()));
        if (!key) return ctx.reject();
        if (!ctx.signature) return ctx.accept();
        if (key.verify(ctx.blob!, ctx.signature, ctx.hashAlgo) === true) return ctx.accept();
        return ctx.reject();
      }
      ctx.reject(['password', 'publickey']);
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('sftp', (acceptSftp) => this.serve(acceptSftp()));
      });
    });
  }

  private attrs(n: Node): Attributes {
    const t = Math.floor(n.mtime / 1000);
    return {
      mode: (n.type === 'dir' ? S_IFDIR : S_IFREG) | n.mode,
      uid: 1000,
      gid: 1000,
      size: n.type === 'file' ? n.size : 4096,
      atime: t,
      mtime: t,
    };
  }

  private resolve(p: string): string {
    if (p === '.' || p === '') return this.home;
    return posix.normalize(p.startsWith('/') ? p : posix.join(this.home, p));
  }

  private serve(sftp: SFTPWrapper): void {
    const handles = new Map<number, FileHandle | DirHandle>();
    let nextHandle = 1;
    const makeHandle = (h: FileHandle | DirHandle) => {
      const id = nextHandle++;
      handles.set(id, h);
      const b = Buffer.alloc(4);
      b.writeUInt32BE(id, 0);
      return b;
    };
    const getHandle = (b: Buffer) => (b.length === 4 ? handles.get(b.readUInt32BE(0)) : undefined);
    const parentIsDir = (p: string) => this.nodes.get(posix.dirname(p))?.type === 'dir';

    sftp.on('REALPATH', (id, p) => {
      const r = this.resolve(p);
      sftp.name(id, [{ filename: r, longname: r, attrs: {} as Attributes }]);
    });

    sftp.on('STAT', (id, p) => {
      const n = this.nodes.get(this.resolve(p));
      return n ? sftp.attrs(id, this.attrs(n)) : sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
    });
    sftp.on('LSTAT', (id, p) => {
      const n = this.nodes.get(this.resolve(p));
      return n ? sftp.attrs(id, this.attrs(n)) : sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
    });
    sftp.on('FSTAT', (id, handle) => {
      const h = getHandle(handle);
      const n = h && this.nodes.get(h.path);
      return n ? sftp.attrs(id, this.attrs(n)) : sftp.status(id, STATUS_CODE.FAILURE);
    });

    sftp.on('OPEN', (id, filename, flags, attrs) => {
      const p = this.resolve(filename);
      const existing = this.nodes.get(p);
      const write = (flags & OPEN_MODE.WRITE) !== 0;
      if (existing?.type === 'dir') return sftp.status(id, STATUS_CODE.FAILURE);
      if (!write) {
        if (!existing) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
        return sftp.handle(id, makeHandle({ kind: 'file', path: p }));
      }
      if (existing && flags & OPEN_MODE.EXCL) return sftp.status(id, STATUS_CODE.FAILURE);
      if (!existing && !(flags & OPEN_MODE.CREAT)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (!parentIsDir(p)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (!existing) {
        // Like a real sftp-server process, creation modes are filtered by a 022 umask.
        const mode = (typeof attrs?.mode === 'number' ? attrs.mode & 0o7777 : 0o666) & ~0o022;
        this.nodes.set(p, { type: 'file', mode, mtime: now(), buf: Buffer.alloc(0), size: 0 });
      } else if (flags & OPEN_MODE.TRUNC && existing.type === 'file') {
        existing.size = 0;
      }
      sftp.handle(id, makeHandle({ kind: 'file', path: p }));
    });

    sftp.on('READ', (id, handle, offset, length) => {
      const h = getHandle(handle);
      const n = h && this.nodes.get(h.path);
      if (!n || n.type !== 'file') return sftp.status(id, STATUS_CODE.FAILURE);
      const respond = () => {
        if (offset >= n.size) return sftp.status(id, STATUS_CODE.EOF);
        sftp.data(id, n.buf.subarray(offset, Math.min(n.size, offset + length)));
      };
      if (this.readDelayMs > 0) setTimeout(respond, this.readDelayMs);
      else respond();
    });

    sftp.on('WRITE', (id, handle, offset, data) => {
      const h = getHandle(handle);
      const n = h && this.nodes.get(h.path);
      if (!n || n.type !== 'file') return sftp.status(id, STATUS_CODE.FAILURE);
      const end = offset + data.length;
      if (end > n.buf.length) {
        const grown = Buffer.alloc(Math.max(end, n.buf.length * 2));
        n.buf.copy(grown, 0, 0, n.size);
        n.buf = grown;
      }
      data.copy(n.buf, offset);
      n.size = Math.max(n.size, end);
      n.mtime = now();
      sftp.status(id, STATUS_CODE.OK);
    });

    sftp.on('CLOSE', (id, handle) => {
      const h = getHandle(handle);
      if (!h) return sftp.status(id, STATUS_CODE.FAILURE);
      handles.delete(handle.readUInt32BE(0));
      sftp.status(id, STATUS_CODE.OK);
    });

    sftp.on('OPENDIR', (id, p) => {
      const r = this.resolve(p);
      const n = this.nodes.get(r);
      if (!n) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (n.type !== 'dir') return sftp.status(id, STATUS_CODE.FAILURE);
      sftp.handle(id, makeHandle({ kind: 'dir', path: r, done: false }));
    });

    sftp.on('READDIR', (id, handle) => {
      const h = getHandle(handle);
      if (!h || h.kind !== 'dir') return sftp.status(id, STATUS_CODE.FAILURE);
      if (h.done) return sftp.status(id, STATUS_CODE.EOF);
      h.done = true;
      const prefix = h.path === '/' ? '/' : `${h.path}/`;
      const entries = [...this.nodes.entries()]
        .filter(([p]) => p !== h.path && p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
        .map(([p, n]) => {
          const name = p.slice(prefix.length);
          return { filename: name, longname: name, attrs: this.attrs(n) };
        });
      if (entries.length === 0) return sftp.status(id, STATUS_CODE.EOF);
      sftp.name(id, entries);
    });

    sftp.on('MKDIR', (id, p, attrs) => {
      const r = this.resolve(p);
      if (this.nodes.has(r)) return sftp.status(id, STATUS_CODE.FAILURE);
      if (!parentIsDir(r)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      const mode = (typeof attrs?.mode === 'number' ? attrs.mode & 0o7777 : 0o777) & ~0o022;
      this.nodes.set(r, { type: 'dir', mode, mtime: now() });
      sftp.status(id, STATUS_CODE.OK);
    });

    sftp.on('RMDIR', (id, p) => {
      const r = this.resolve(p);
      const n = this.nodes.get(r);
      if (!n) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (n.type !== 'dir') return sftp.status(id, STATUS_CODE.FAILURE);
      const prefix = `${r}/`;
      for (const k of this.nodes.keys()) if (k.startsWith(prefix)) return sftp.status(id, STATUS_CODE.FAILURE);
      this.nodes.delete(r);
      sftp.status(id, STATUS_CODE.OK);
    });

    sftp.on('REMOVE', (id, p) => {
      const r = this.resolve(p);
      const n = this.nodes.get(r);
      if (!n) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (n.type !== 'file') return sftp.status(id, STATUS_CODE.FAILURE);
      this.nodes.delete(r);
      sftp.status(id, STATUS_CODE.OK);
    });

    sftp.on('RENAME', (id, from, to) => {
      const a = this.resolve(from);
      const b = this.resolve(to);
      if (!this.nodes.has(a)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (this.nodes.has(b) || !parentIsDir(b)) return sftp.status(id, STATUS_CODE.FAILURE);
      const moves: [string, Node][] = [];
      for (const [k, n] of this.nodes) if (k === a || k.startsWith(`${a}/`)) moves.push([k, n]);
      for (const [k, n] of moves) {
        this.nodes.delete(k);
        this.nodes.set(b + k.slice(a.length), n);
      }
      sftp.status(id, STATUS_CODE.OK);
    });

    const setstat = (id: number, p: string | undefined, attrs: Attributes) => {
      const n = p ? this.nodes.get(p) : undefined;
      if (!n || !p) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      if (typeof attrs.mode === 'number') {
        if (this.denyChmod.has(p)) return sftp.status(id, STATUS_CODE.PERMISSION_DENIED);
        n.mode = attrs.mode & 0o7777;
      }
      sftp.status(id, STATUS_CODE.OK);
    };
    sftp.on('SETSTAT', (id, p, attrs) => setstat(id, this.resolve(p), attrs));
    sftp.on('FSETSTAT', (id, handle, attrs) => setstat(id, getHandle(handle)?.path, attrs));
  }
}

function now(): number {
  return Date.now();
}
