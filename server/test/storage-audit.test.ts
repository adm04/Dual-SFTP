import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestClient, startApp, waitFor, type Harness } from './helpers/harness.js';
import { MemorySftpServer } from './helpers/memory-sftp-server.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/** Recursively list files changed after `since` (best effort, bounded). */
function recentFiles(dir: string, since: number, depth = 0, out: string[] = []): string[] {
  if (depth > 3 || out.length > 5000) return out;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) recentFiles(p, since, depth + 1, out);
      else if (e.isFile() && fs.statSync(p).mtimeMs >= since) out.push(p);
    } catch {
      /* raced with another process */
    }
  }
  return out;
}

describe('zero-storage audit', () => {
  it('server source contains no disk writes, databases or temp-file usage', () => {
    const forbidden = [
      /\bfs\.(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdtemp|mkdtempSync)\b/,
      /\bwriteFile\(/,
      /os\.tmpdir\(\)/,
      /['"]\/tmp\b/,
      /\b(sqlite3?|mongodb|mongoose|redis|ioredis|pg|mysql2?|knex|prisma|typeorm)\b['"]/,
      /express-session|cookie-parser|res\.cookie\(/,
    ];
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const re of forbidden) if (re.test(text)) offenders.push(`${path.relative(SRC, file)} matches ${re}`);
    }
    expect(offenders).toEqual([]);
  });

  describe('at runtime', () => {
    let h: Harness;
    let A: MemorySftpServer;
    let B: MemorySftpServer;
    beforeAll(async () => {
      h = await startApp();
      A = new MemorySftpServer();
      B = new MemorySftpServer();
      await Promise.all([A.listen(), B.listen()]);
    });
    afterAll(async () => {
      await Promise.all([A.close(), B.close()]);
      await h.close();
    });

    it('does not write credentials or file contents to the temp directory or working directory', async () => {
      const since = Date.now() - 1;
      const marker = `MARKER-${crypto.randomBytes(12).toString('hex')}`;
      const password = `pw-${crypto.randomBytes(12).toString('hex')}`;
      const C = new MemorySftpServer({ password });
      await C.listen();
      const content = Buffer.concat([Buffer.from(marker), crypto.randomBytes(512 * 1024), Buffer.from(marker)]);
      A.writeFile('/src/secret.bin', content);

      const c = await connectTestClient(h.baseUrl);
      try {
        await c.ok('conn:connect', {
          side: 'A',
          host: '127.0.0.1',
          port: A.port,
          username: A.username,
          auth: { type: 'password', password: A.password },
          expectedFingerprint: A.fingerprint,
        });
        await c.ok('conn:connect', {
          side: 'B',
          host: '127.0.0.1',
          port: C.port,
          username: C.username,
          auth: { type: 'password', password },
          expectedFingerprint: C.fingerprint,
        });
        const done = new Promise<{ status: string }>((resolve) =>
          c.socket.on('transfer:update', (s: { status: string }) => s.status === 'completed' && resolve(s)),
        );
        await c.ok('transfer:start', {
          from: 'A',
          to: 'B',
          sources: ['/src/secret.bin'],
          destinationDir: '/home/tester',
          conflict: 'fail',
          permissions: { strategy: 'preserve' },
        });
        await done;
        const up = await fetch(`${h.baseUrl}/api/upload?side=B&dir=%2Fhome%2Ftester&name=up.bin`, {
          method: 'POST',
          headers: { 'x-session-token': c.ready.token },
          body: content,
        });
        expect(up.status).toBe(201);
        await waitFor(() => C.readFile('/home/tester/up.bin')?.length === content.length);
      } finally {
        c.close();
        await C.close();
      }

      const candidates = [...recentFiles(os.tmpdir(), since), ...recentFiles(process.cwd(), since)].filter(
        (p) => !p.includes(`${path.sep}node_modules${path.sep}`) && !p.includes(`${path.sep}.vite`),
      );
      const leaks = candidates.filter((p) => {
        try {
          const st = fs.statSync(p);
          if (st.size > 64 * 1024 * 1024) return false;
          const buf = fs.readFileSync(p);
          return buf.includes(marker) || buf.includes(password);
        } catch {
          return false;
        }
      });
      expect(leaks).toEqual([]);
    });
  });
});
