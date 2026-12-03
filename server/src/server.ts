import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { configureLogger, logger } from './utils/logger.js';

const config = loadConfig();
configureLogger(config.logLevel);

if (config.nodeEnv === 'production' && !config.tlsCertFile && config.trustProxy === 0) {
  logger.warn('startup.no_tls', {
    hint: 'Run behind an HTTPS reverse proxy (set TRUST_PROXY=1) or set TLS_CERT_FILE and TLS_KEY_FILE.',
  });
}
if (config.nodeEnv === 'production' && !config.strictHostKeyChecking && config.knownHostFingerprints.size === 0) {
  logger.warn('startup.host_keys_interactive', {
    hint: 'Unknown host keys are shown to users for approval. Set KNOWN_HOST_FINGERPRINTS or STRICT_HOST_KEY_CHECKING=true to pin them.',
  });
}

const handle = createApp(config);
handle.server.listen(config.port, config.host, () => {
  logger.info('startup.listening', {
    host: config.host,
    port: config.port,
    tls: Boolean(config.tlsCertFile),
    idleTimeoutMs: config.sessionIdleTimeoutMs,
  });
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutdown.start', { signal });
  // Destroys every session: transfers are cancelled and SFTP connections closed.
  void handle.close().then(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('process.unhandled_rejection', { name: (reason as Error)?.name });
});
