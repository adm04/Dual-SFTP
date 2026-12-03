import type { AddressInfo } from 'node:net';
import { io as connectClient, type Socket } from 'socket.io-client';
import { createApp, type AppHandle } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config/env.js';
import { configureLogger } from '../../src/utils/logger.js';

configureLogger('error', true);

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({ NODE_ENV: 'test' }),
    clientOrigins: ['http://localhost:5173'],
    ...overrides,
  };
}

export interface Harness {
  app: AppHandle;
  baseUrl: string;
  close(): Promise<void>;
}

export async function startApp(overrides: Partial<AppConfig> = {}): Promise<Harness> {
  const app = createApp(testConfig(overrides));
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = app.server.address() as AddressInfo;
  return { app, baseUrl: `http://127.0.0.1:${port}`, close: () => app.close() };
}

export interface Ready {
  token: string;
  idleTimeoutMs: number;
}

export interface TestClient {
  socket: Socket;
  ready: Ready;
  call<T = unknown>(event: string, payload?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }>;
  ok<T = unknown>(event: string, payload?: unknown): Promise<T>;
  close(): void;
}

export async function connectTestClient(baseUrl: string): Promise<TestClient> {
  const socket = connectClient(baseUrl, { transports: ['websocket'], forceNew: true, reconnection: false });
  const ready = await new Promise<Ready>((resolve, reject) => {
    socket.once('session:ready', resolve);
    socket.once('connect_error', reject);
  });
  const call: TestClient['call'] = (event, payload = {}) =>
    new Promise((resolve) => socket.emit(event, payload, resolve as (v: unknown) => void));
  return {
    socket,
    ready,
    call,
    ok: async <T>(event: string, payload?: unknown) => {
      const r = await call<T>(event, payload);
      if (!r.ok) throw new Error(`${event} failed: ${r.error.code} ${r.error.message}`);
      return r.data;
    },
    close: () => socket.close(),
  };
}

export async function waitFor<T>(fn: () => T | undefined | null | false, timeoutMs = 10_000, stepMs = 20): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, stepMs));
  }
}
