/**
 * Starts two throwaway SFTP servers with sample files, for trying DualSFTP locally
 * without real servers. Everything lives in this process's memory and disappears when
 * it stops.
 *
 *   npm run demo:sftp -w server
 *
 * Both servers accept user "demo" with password "demo". Their host-key fingerprints are
 * printed on start (they change on every run).
 */
import crypto from 'node:crypto';
import { MemorySftpServer } from '../test/helpers/memory-sftp-server.js';

async function main() {
  const a = new MemorySftpServer({ username: 'demo', password: 'demo', home: '/home/demo' });
  const b = new MemorySftpServer({ username: 'demo', password: 'demo', home: '/home/demo' });

  a.writeFile('/home/demo/README.md', '# Server A\n\nSample files for DualSFTP.\n');
  a.writeFile('/home/demo/deploy.sh', '#!/bin/sh\necho deploying\n', 0o755);
  a.writeFile('/home/demo/.env.example', 'PORT=8080\n', 0o600);
  a.writeFile('/home/demo/backups/db-2026-11-30.sql.gz', crypto.randomBytes(18 * 1024 * 1024));
  a.writeFile('/home/demo/backups/db-2026-12-01.sql.gz', crypto.randomBytes(21 * 1024 * 1024));
  a.writeFile('/home/demo/site/index.html', '<!doctype html><title>Hello</title>');
  a.writeFile('/home/demo/site/assets/app.js', 'console.log("hi")');
  a.writeFile('/home/demo/site/assets/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  a.writeFile('/home/demo/media/intro.mp4', crypto.randomBytes(64 * 1024 * 1024));
  a.writeFile('/home/demo/keys/id_ed25519.pub', 'ssh-ed25519 AAAA demo', 0o644);
  b.writeFile('/home/demo/incoming/.keep', '');
  b.writeFile('/home/demo/notes.txt', 'Server B\n');
  // A gentle delay makes progress visible on large files.
  a.readDelayMs = 2;
  b.readDelayMs = 2;

  const [pa, pb] = await Promise.all([a.listen(), b.listen()]);
  process.stdout.write(
    [
      'Demo SFTP servers running (user demo, password demo):',
      `  Server A  127.0.0.1:${pa}  ${a.fingerprint}`,
      `  Server B  127.0.0.1:${pb}  ${b.fingerprint}`,
      'Press Ctrl+C to stop.',
      '',
    ].join('\n'),
  );
  const stop = () => void Promise.all([a.close(), b.close()]).then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
