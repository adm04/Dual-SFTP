/**
 * Sanitized operational logger.
 *
 * Rules: never pass credentials, private keys, passphrases, file contents or raw
 * connection payloads to the logger. As a second line of defence, any metadata key
 * that looks sensitive is redacted, and string values are truncated.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE_KEY = /pass|secret|token|key|credential|auth|cookie|ticket|payload|content|body/i;

let threshold: Level = 'info';
let silent = false;

export function configureLogger(level: Level, isSilent = false): void {
  threshold = level;
  silent = isSilent;
}

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 3) return '[depth]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}...` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Buffer.isBuffer(value)) return '[buffer]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitize(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : sanitize(v, depth + 1);
    }
    return out;
  }
  return '[unloggable]';
}

function write(level: Level, msg: string, meta?: Record<string, unknown>): void {
  if (silent || ORDER[level] < ORDER[threshold]) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(meta ? (sanitize(meta) as object) : {}) });
  if (level === 'error' || level === 'warn') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => write('debug', msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => write('info', msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => write('warn', msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => write('error', msg, meta),
};
