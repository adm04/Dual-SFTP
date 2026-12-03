import { Router, type NextFunction, type Request, type Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import type { Session } from '../sessions/session.js';
import type { SessionStore } from '../sessions/store.js';
import { AppError, toAppError } from '../utils/errors.js';
import { basename, joinScoped, resolveScoped } from '../utils/paths.js';
import { entryType } from '../utils/permissions.js';

const uploadQuery = z.object({
  side: z.enum(['A', 'B']),
  dir: z.string().min(1).max(4096),
  name: z.string().min(1).max(255),
  conflict: z.enum(['fail', 'overwrite', 'rename']).default('fail'),
});

function sendError(res: Response, err: unknown): void {
  const e = toAppError(err);
  if (!res.headersSent) res.status(e.httpStatus).json({ error: e.toPublic() });
  else res.destroy();
}

function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

async function freeName(session: Session, side: 'A' | 'B', root: string, dir: string, name: string): Promise<string> {
  const { conn } = session.getConn(side);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; i < 1000; i++) {
    const candidate = joinScoped(root, dir, `${stem} (${i})${ext}`);
    if (!(await conn.statOrNull(candidate))) return candidate;
  }
  throw new AppError('ALREADY_EXISTS', `Could not find a free name for "${name}".`);
}

export function filesRouter(store: SessionStore, config: AppConfig): Router {
  const router = Router();

  const requireSession = (req: Request, res: Response, next: NextFunction) => {
    const session = store.getByToken(req.get('x-session-token'));
    if (!session || session.destroyed) {
      res.status(401).json({ error: { code: 'SESSION_INVALID', message: 'Your session has ended. Reload to start a new one.' } });
      return;
    }
    session.touch();
    res.locals.session = session;
    next();
  };

  /**
   * Upload: the request body is piped straight into an SFTP write stream. No multipart
   * parsing, no temporary file; chunks pass through memory with backpressure.
   */
  router.post('/upload', requireSession, async (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    let target: string | null = null;
    let side: 'A' | 'B' | null = null;
    let handle: ReturnType<Session['transfers']['startStream']> | null = null;
    try {
      const q = uploadQuery.safeParse(req.query);
      if (!q.success) throw new AppError('INVALID_INPUT', 'Upload parameters are invalid.');
      const length = Number(req.get('content-length'));
      if (!Number.isFinite(length) || length < 0) throw new AppError('INVALID_INPUT', 'A Content-Length header is required.');
      if (length > config.maxUploadBytes) throw new AppError('PAYLOAD_TOO_LARGE', 'The file is larger than this server allows.');

      const { name, conflict } = q.data;
      side = q.data.side;
      const { conn, root } = session.getConn(side);
      const dir = resolveScoped(root, q.data.dir);
      target = joinScoped(root, dir, name);

      const existing = await conn.statOrNull(target);
      if (existing) {
        if (entryType(existing.mode) === 'dir') throw new AppError('ALREADY_EXISTS', `A folder named "${name}" already exists.`);
        if (conflict === 'fail') throw new AppError('ALREADY_EXISTS', `"${name}" already exists in this folder.`);
        if (conflict === 'rename') target = await freeName(session, side, root, dir, name);
      }

      handle = session.transfers.startStream({
        kind: 'upload',
        source: 'browser',
        destination: side,
        name: basename(target),
        path: target,
        totalBytes: length,
      });
      const write = await conn.openWriteStream(target);
      req.on('aborted', () => handle?.fail(new AppError('NETWORK', 'The upload was interrupted.')));
      await pipeline(req, handle.counter(), write, { signal: handle.signal });
      handle.complete();
      res.status(201).json({ ok: true, path: target });
    } catch (e) {
      if (handle) {
        handle.fail(e);
        // Remove the partial file so an interrupted upload never looks complete.
        if (target && side) {
          try {
            await session.getConn(side).conn.unlink(target);
          } catch {
            /* nothing to clean up */
          }
        }
      }
      // Drain whatever the browser is still sending so the error response can be read.
      req.resume();
      sendError(res, handle?.signal.aborted ? new AppError('CANCELLED', 'The upload was cancelled.') : e);
    }
  });

  /**
   * Download via a single-use ticket issued over the authenticated socket. The file is
   * streamed from SFTP to the response; nothing is written to the server's disk.
   */
  router.get('/download/:ticket', async (req: Request, res: Response) => {
    const ticketId = String(req.params.ticket ?? '');
    if (!/^[A-Za-z0-9_-]{32}$/.test(ticketId)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This download link is invalid or has expired.' } });
      return;
    }
    const session = store.findByTicket(ticketId);
    const ticket = session?.consumeTicket(ticketId);
    if (!session || !ticket) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'This download link is invalid or has expired.' } });
      return;
    }
    session.touch();
    let handle: ReturnType<Session['transfers']['startStream']> | null = null;
    try {
      const { conn } = session.getConn(ticket.side);
      const st = await conn.stat(ticket.path);
      if (!st.isFile()) throw new AppError('UNSUPPORTED', 'Only files can be downloaded.');
      const name = basename(ticket.path);
      handle = session.transfers.startStream({
        kind: 'download',
        source: ticket.side,
        destination: 'browser',
        name,
        path: ticket.path,
        totalBytes: st.size,
      });
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(st.size));
      res.setHeader('Content-Disposition', contentDisposition(name));
      res.setHeader('Cache-Control', 'no-store');
      res.on('close', () => {
        if (!res.writableFinished) handle?.fail(new AppError('CANCELLED', 'The download was cancelled.'));
      });
      await pipeline(conn.createReadStream(ticket.path), handle.counter(), res, { signal: handle.signal });
      handle.complete();
    } catch (e) {
      handle?.fail(e);
      sendError(res, e);
    }
  });

  return router;
}
