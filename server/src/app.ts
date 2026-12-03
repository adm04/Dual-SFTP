import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Server } from 'socket.io';
import type { AppConfig } from './config/env.js';
import { filesRouter } from './routes/files.js';
import { SessionStore } from './sessions/store.js';
import { registerSocketHandlers } from './socket/handlers.js';
import { logger } from './utils/logger.js';

export interface AppHandle {
  app: express.Express;
  server: http.Server | https.Server;
  io: Server;
  store: SessionStore;
  close(): Promise<void>;
}

export function createApp(config: AppConfig): AppHandle {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  const origins = new Set(config.clientOrigins);
  const wsOrigins = config.clientOrigins.map((o) => o.replace(/^http/, 'ws'));

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Inline style attributes are used for animation values and progress widths.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'", ...config.clientOrigins, ...wsOrigins],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.nodeEnv === 'production' ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
      strictTransportSecurity: config.nodeEnv === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );

  app.use(
    '/api',
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.has(origin)),
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'X-Session-Token'],
      credentials: false,
      maxAge: 600,
    }),
  );
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a minute.' } },
    }),
  );

  const store = new SessionStore(config);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api', filesRouter(store, config));
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
  });

  if (config.staticDir) {
    const dir = path.resolve(config.staticDir);
    app.use(express.static(dir, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dir, 'index.html'));
    });
  }

  // Final error handler: readable message, never a stack trace.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status;
    if (status === 413) {
      res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' } });
      return;
    }
    logger.error('http.unhandled', { name: (err as Error)?.name });
    res.status(500).json({ error: { code: 'INTERNAL', message: 'An unexpected error occurred.' } });
  });

  const server =
    config.tlsCertFile && config.tlsKeyFile
      ? https.createServer(
          { cert: fs.readFileSync(config.tlsCertFile), key: fs.readFileSync(config.tlsKeyFile), minVersion: 'TLSv1.2' },
          app,
        )
      : http.createServer(app);
  server.requestTimeout = 0; // long uploads and downloads are expected
  server.headersTimeout = 30_000;

  const io = new Server(server, {
    path: '/socket.io',
    serveClient: false,
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    cors: { origin: [...origins], methods: ['GET', 'POST'], credentials: false },
    allowRequest: (req, cb) => {
      const origin = req.headers.origin;
      // Browsers always send Origin on WebSocket and CORS requests. Non-browser clients
      // without one are only accepted outside production (for tests and tooling).
      if (!origin) return cb(null, config.nodeEnv !== 'production');
      cb(null, origins.has(origin));
    },
  });

  registerSocketHandlers(io, store, config);
  store.start();

  return {
    app,
    server,
    io,
    store,
    close: () =>
      new Promise<void>((resolve) => {
        store.stop();
        io.close();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
