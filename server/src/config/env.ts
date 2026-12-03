import 'dotenv/config';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** Comma-separated list of browser origins allowed to talk to the API and socket. */
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  /** Number of reverse-proxy hops to trust for client IPs (1 behind a single Nginx). */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  TLS_CERT_FILE: z.string().optional(),
  TLS_KEY_FILE: z.string().optional(),
  /** Serve the built client from this directory (optional; Nginx can serve it instead). */
  STATIC_DIR: z.string().optional(),

  SESSION_IDLE_TIMEOUT_MS: z.coerce.number().int().min(10_000).default(15 * 60_000),
  SESSION_SWEEP_INTERVAL_MS: z.coerce.number().int().min(1_000).default(30_000),
  MAX_SESSIONS_PER_IP: z.coerce.number().int().min(1).default(10),

  SSH_READY_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(20_000),
  HOST_KEY_PROMPT_TIMEOUT_MS: z.coerce.number().int().min(5_000).default(90_000),
  /** When true, unknown host keys are rejected instead of being shown to the user for approval. */
  STRICT_HOST_KEY_CHECKING: flag.default('false'),
  /** Pinned fingerprints: "host:port=SHA256:xxxx,host=SHA256:yyyy". Port defaults to 22. */
  KNOWN_HOST_FINGERPRINTS: z.string().default(''),
  /** Refuse to connect to loopback, private, link-local and CGNAT addresses. */
  BLOCK_PRIVATE_NETWORKS: flag.default('false'),
  /** Optional allowlist of hostnames ("example.com,*.example.org"). Empty means any host. */
  ALLOWED_HOSTS: z.string().default(''),

  MAX_CONCURRENT_TRANSFERS: z.coerce.number().int().min(1).max(8).default(2),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1).default(10 * 1024 ** 3),
  DOWNLOAD_TICKET_TTL_MS: z.coerce.number().int().min(5_000).default(60_000),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  host: string;
  port: number;
  clientOrigins: string[];
  trustProxy: number;
  tlsCertFile?: string;
  tlsKeyFile?: string;
  staticDir?: string;
  sessionIdleTimeoutMs: number;
  sessionSweepIntervalMs: number;
  maxSessionsPerIp: number;
  sshReadyTimeoutMs: number;
  hostKeyPromptTimeoutMs: number;
  strictHostKeyChecking: boolean;
  knownHostFingerprints: Map<string, string>;
  blockPrivateNetworks: boolean;
  allowedHosts: string[];
  maxConcurrentTransfers: number;
  maxUploadBytes: number;
  downloadTicketTtlMs: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

const FINGERPRINT_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;

export function parseKnownHosts(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const eq = part.indexOf('=');
    if (eq <= 0) throw new Error(`KNOWN_HOST_FINGERPRINTS entry is malformed: "${part}"`);
    const target = part.slice(0, eq).trim().toLowerCase();
    const fp = part.slice(eq + 1).trim();
    if (!FINGERPRINT_RE.test(fp)) throw new Error(`Fingerprint for "${target}" must look like SHA256:<43 base64 chars>`);
    map.set(target.includes(':') ? target : `${target}:22`, fp);
  }
  return map;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const env = envSchema.parse(source);
  return {
    nodeEnv: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    clientOrigins: env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: env.TRUST_PROXY,
    tlsCertFile: env.TLS_CERT_FILE,
    tlsKeyFile: env.TLS_KEY_FILE,
    staticDir: env.STATIC_DIR,
    sessionIdleTimeoutMs: env.SESSION_IDLE_TIMEOUT_MS,
    sessionSweepIntervalMs: env.SESSION_SWEEP_INTERVAL_MS,
    maxSessionsPerIp: env.MAX_SESSIONS_PER_IP,
    sshReadyTimeoutMs: env.SSH_READY_TIMEOUT_MS,
    hostKeyPromptTimeoutMs: env.HOST_KEY_PROMPT_TIMEOUT_MS,
    strictHostKeyChecking: env.STRICT_HOST_KEY_CHECKING,
    knownHostFingerprints: parseKnownHosts(env.KNOWN_HOST_FINGERPRINTS),
    blockPrivateNetworks: env.BLOCK_PRIVATE_NETWORKS,
    allowedHosts: env.ALLOWED_HOSTS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    maxConcurrentTransfers: env.MAX_CONCURRENT_TRANSFERS,
    maxUploadBytes: env.MAX_UPLOAD_BYTES,
    downloadTicketTtlMs: env.DOWNLOAD_TICKET_TTL_MS,
    logLevel: env.LOG_LEVEL,
  };
}
