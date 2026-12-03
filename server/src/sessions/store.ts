import type { AppConfig } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { Session } from './session.js';

interface Entry {
  session: Session;
  ip: string;
  onExpire: () => void;
}

/**
 * Volatile registry of live sessions, keyed by the Socket.io connection id. Nothing in
 * here is written anywhere; a process restart forgets every session.
 */
export class SessionStore {
  private bySocket = new Map<string, Entry>();
  private byToken = new Map<string, string>();
  private perIp = new Map<string, number>();
  private sweeper: NodeJS.Timeout | null = null;

  constructor(private config: AppConfig) {}

  get size(): number {
    return this.bySocket.size;
  }

  canOpen(ip: string): boolean {
    return (this.perIp.get(ip) ?? 0) < this.config.maxSessionsPerIp;
  }

  create(socketId: string, ip: string, emit: (event: string, payload: unknown) => void, onExpire: () => void): Session {
    if (this.bySocket.has(socketId)) throw new AppError('SESSION_INVALID', 'Session already exists.');
    if (!this.canOpen(ip)) throw new AppError('RATE_LIMITED', 'Too many open sessions from this address.');
    const session = new Session(this.config, emit);
    this.bySocket.set(socketId, { session, ip, onExpire });
    this.byToken.set(session.token, socketId);
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);
    return session;
  }

  get(socketId: string): Session | undefined {
    return this.bySocket.get(socketId)?.session;
  }

  getByToken(token: unknown): Session | undefined {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) return undefined;
    const socketId = this.byToken.get(token);
    return socketId ? this.bySocket.get(socketId)?.session : undefined;
  }

  /** Locate the session that issued a download ticket. */
  findByTicket(ticket: string): Session | undefined {
    for (const { session } of this.bySocket.values()) if (session.hasTicket(ticket)) return session;
    return undefined;
  }

  /** Idempotent: unknown or already-removed ids are ignored. */
  destroy(socketId: string, reason: string): void {
    const entry = this.bySocket.get(socketId);
    if (!entry) return;
    this.bySocket.delete(socketId);
    this.byToken.delete(entry.session.token);
    const count = (this.perIp.get(entry.ip) ?? 1) - 1;
    if (count <= 0) this.perIp.delete(entry.ip);
    else this.perIp.set(entry.ip, count);
    entry.session.destroy(reason);
  }

  sweep(now = Date.now()): number {
    let expired = 0;
    for (const [socketId, entry] of this.bySocket) {
      if (entry.session.isIdle(now)) {
        expired++;
        try {
          entry.onExpire();
        } catch {
          /* the socket may already be gone */
        }
        this.destroy(socketId, 'idle-timeout');
      }
    }
    return expired;
  }

  start(): void {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => {
      const n = this.sweep();
      if (n > 0) logger.info('session.sweep', { expired: n, active: this.size });
    }, this.config.sessionSweepIntervalMs);
    this.sweeper.unref();
  }

  stop(): void {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
    for (const socketId of [...this.bySocket.keys()]) this.destroy(socketId, 'shutdown');
  }
}
