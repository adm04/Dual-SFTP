import type { Server, Socket } from 'socket.io';
import type { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import type { Session } from '../sessions/session.js';
import type { SessionStore } from '../sessions/store.js';
import { chmodEntry, createDirectory, deleteEntry, listDirectory, renameEntry, statItem } from '../sftp/operations.js';
import { AppError, publicError, type PublicError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { resolveScoped } from '../utils/paths.js';
import { parseMode } from '../utils/permissions.js';
import * as S from './schemas.js';

type Ack = (response: { ok: true; data: unknown } | { ok: false; error: PublicError }) => void;

/** Fixed-window limiter per socket. */
class EventLimiter {
  private windowStart = Date.now();
  private count = 0;
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  allow(): boolean {
    const now = Date.now();
    if (now - this.windowStart > this.windowMs) {
      this.windowStart = now;
      this.count = 0;
    }
    return ++this.count <= this.max;
  }
}

function clientIp(socket: Socket, config: AppConfig): string {
  if (config.trustProxy > 0) {
    const fwd = socket.handshake.headers['x-forwarded-for'];
    const value = Array.isArray(fwd) ? fwd[0] : fwd;
    const hops = value?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    const ip = hops[Math.max(0, hops.length - config.trustProxy)];
    if (ip) return ip;
  }
  return socket.handshake.address;
}

export function registerSocketHandlers(io: Server, store: SessionStore, config: AppConfig): void {
  io.on('connection', (socket) => {
    const ip = clientIp(socket, config);
    let session: Session;
    try {
      session = store.create(
        socket.id,
        ip,
        (event, payload) => socket.emit(event, payload),
        () => {
          socket.emit('session:expired', { reason: 'idle-timeout' });
          socket.disconnect(true);
        },
      );
    } catch (e) {
      socket.emit('session:error', publicError(e));
      socket.disconnect(true);
      return;
    }

    socket.emit('session:ready', {
      token: session.token,
      idleTimeoutMs: config.sessionIdleTimeoutMs,
      strictHostKeyChecking: config.strictHostKeyChecking,
      maxUploadBytes: config.maxUploadBytes,
    });

    const limiter = new EventLimiter(120, 10_000);

    function handle<T extends z.ZodTypeAny>(event: string, schema: T, fn: (data: z.infer<T>, s: Session) => unknown) {
      socket.on(event, async (raw: unknown, ack: unknown) => {
        if (typeof ack !== 'function') return;
        const reply = ack as Ack;
        if (!limiter.allow()) {
          reply({ ok: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Slow down and try again.' } });
          return;
        }
        const current = store.get(socket.id);
        if (!current || current.destroyed) {
          reply({ ok: false, error: { code: 'SESSION_INVALID', message: 'Your session has ended. Reload to start a new one.' } });
          return;
        }
        const parsed = schema.safeParse(raw ?? {});
        if (!parsed.success) {
          reply({ ok: false, error: { code: 'INVALID_INPUT', message: S.firstIssue(parsed.error) } });
          return;
        }
        current.touch();
        try {
          const data = await fn(parsed.data, current);
          reply({ ok: true, data: data ?? null });
        } catch (e) {
          const err = publicError(e);
          if (err.code === 'INTERNAL') logger.error('socket.handler_failed', { event, name: (e as Error)?.name });
          reply({ ok: false, error: err });
        }
      });
    }

    // ---- session
    handle('activity:ping', S.empty, () => ({ at: Date.now() }));
    handle('session:end', S.empty, () => {
      setImmediate(() => {
        store.destroy(socket.id, 'user-ended');
        socket.disconnect(true);
      });
      return { ended: true };
    });

    // ---- connections
    handle('conn:connect', S.connectSchema, async (d, s) => {
      const { side, auth, ...rest } = d;
      const credentials =
        auth.type === 'password'
          ? { type: 'password' as const, password: auth.password }
          : { type: 'key' as const, privateKey: auth.privateKey, passphrase: auth.passphrase };
      return s.connect(side, { ...rest, credentials });
    });
    handle('conn:test', S.connectSchema, async (d, s) => {
      const { side, auth, ...rest } = d;
      const credentials =
        auth.type === 'password'
          ? { type: 'password' as const, password: auth.password }
          : { type: 'key' as const, privateKey: auth.privateKey, passphrase: auth.passphrase };
      return s.test(side, { ...rest, credentials });
    });
    handle('conn:disconnect', S.sideOnly, (d, s) => s.disconnect(d.side));
    handle('conn:status', S.empty, (_d, s) => ({ A: s.status('A'), B: s.status('B') }));
    handle('hostkey:respond', S.hostKeyResponse, (d, s) => {
      if (!s.respondHostKey(d.requestId, d.accept)) {
        throw new AppError('INVALID_INPUT', 'That host key prompt has expired.');
      }
      return { accepted: d.accept };
    });

    // ---- file system
    handle('fs:list', S.listSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      const path = resolveScoped(root, d.path);
      return { path, root, items: await listDirectory(conn, path) };
    });
    handle('fs:stat', S.listSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      return statItem(conn, resolveScoped(root, d.path));
    });
    handle('fs:mkdir', S.mkdirSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      return { path: await createDirectory(conn, root, resolveScoped(root, d.parent), d.name) };
    });
    handle('fs:rename', S.renameSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      return { path: await renameEntry(conn, root, resolveScoped(root, d.path), d.newName) };
    });
    handle('fs:delete', S.deleteSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      const paths = d.paths.map((p) => resolveScoped(root, p));
      let files = 0;
      let folders = 0;
      const failures: { path: string; error: PublicError }[] = [];
      for (const p of paths) {
        try {
          const r = await deleteEntry(conn, root, p, d.recursive);
          files += r.filesDeleted;
          folders += r.foldersDeleted;
        } catch (e) {
          failures.push({ path: p, error: publicError(e) });
        }
      }
      if (failures.length === paths.length && failures[0]) throw new AppError(failures[0].error.code, failures[0].error.message);
      return { filesDeleted: files, foldersDeleted: folders, failures };
    });
    handle('fs:chmod', S.chmodSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      return chmodEntry(conn, resolveScoped(root, d.path), parseMode(d.mode), d.recursive);
    });

    // ---- transfers
    handle('transfer:start', S.transferSchema, (d, s) =>
      s.transfers.enqueue({
        from: d.from,
        to: d.to,
        sources: d.sources,
        destinationDir: d.destinationDir,
        conflict: d.conflict,
        permissions:
          d.permissions.strategy === 'custom'
            ? { strategy: 'custom', mode: parseMode(d.permissions.mode) }
            : d.permissions,
      }),
    );
    handle('transfer:cancel', S.transferIdSchema, (d, s) => ({ cancelled: s.transfers.cancel(d.id) }));
    handle('transfer:clear', S.empty, (_d, s) => ({ removed: s.transfers.clearFinished() }));
    handle('transfer:list', S.empty, (_d, s) => s.transfers.list());

    // ---- downloads (the browser fetches the returned URL once)
    handle('download:ticket', S.downloadSchema, async (d, s) => {
      const { conn, root } = s.getConn(d.side);
      const path = resolveScoped(root, d.path);
      const st = await conn.stat(path);
      if (!st.isFile()) throw new AppError('UNSUPPORTED', 'Only files can be downloaded.');
      return { url: `/api/download/${s.createDownloadTicket(d.side, path)}` };
    });

    // ---- cleanup on every way a socket can go away
    socket.on('disconnect', (reason) => store.destroy(socket.id, `socket-${reason}`));
    socket.on('error', () => store.destroy(socket.id, 'socket-error'));
  });
}
