import crypto from 'node:crypto';
import ssh2 from 'ssh2';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestClient, startApp, waitFor, type Harness, type TestClient } from './helpers/harness.js';
import { MemorySftpServer } from './helpers/memory-sftp-server.js';

interface Status {
  state: string;
  initialPath?: string;
  fingerprint?: string;
  error?: { code: string };
}
interface Item {
  name: string;
  type: string;
  size: number;
  permissions: string;
  symbolic: string;
}
interface Snapshot {
  id: string;
  status: string;
  totalBytes: number;
  transferredBytes: number;
  totalFiles: number;
  completedFiles: number;
  skippedFiles: number;
  warnings: string[];
  error?: { code: string; message: string };
}

const sha = (b: Buffer | null) => (b ? crypto.createHash('sha256').update(b).digest('hex') : null);

let A: MemorySftpServer;
let B: MemorySftpServer;
let h: Harness;
let c: TestClient;
const updates = new Map<string, Snapshot[]>();

function lastUpdate(id: string): Snapshot | undefined {
  const list = updates.get(id);
  return list?.[list.length - 1];
}

async function finished(id: string, timeoutMs = 20_000): Promise<Snapshot> {
  return waitFor(() => {
    const s = lastUpdate(id);
    return s && ['completed', 'failed', 'cancelled'].includes(s.status) ? s : undefined;
  }, timeoutMs);
}

async function connectBoth(client: TestClient): Promise<void> {
  await client.ok('conn:connect', {
    side: 'A',
    host: '127.0.0.1',
    port: A.port,
    username: A.username,
    auth: { type: 'password', password: A.password },
    expectedFingerprint: A.fingerprint,
  });
  await client.ok('conn:connect', {
    side: 'B',
    host: '127.0.0.1',
    port: B.port,
    username: B.username,
    auth: { type: 'password', password: B.password },
    expectedFingerprint: B.fingerprint,
  });
}

function startTransfer(payload: Record<string, unknown>) {
  return c.ok<Snapshot>('transfer:start', {
    from: 'A',
    to: 'B',
    destinationDir: '/dest',
    conflict: 'fail',
    permissions: { strategy: 'preserve' },
    ...payload,
  });
}

beforeAll(async () => {
  h = await startApp();
});
afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  A = new MemorySftpServer();
  B = new MemorySftpServer({ username: 'bob', password: 'b-secret' });
  await Promise.all([A.listen(), B.listen()]);
  B.mkdirp('/dest');
  updates.clear();
  c = await connectTestClient(h.baseUrl);
  c.socket.on('transfer:update', (s: Snapshot) => {
    const list = updates.get(s.id) ?? [];
    list.push(s);
    updates.set(s.id, list);
  });
});

afterEach(async () => {
  c.close();
  await Promise.all([A.close(), B.close()]);
});

describe('connections', () => {
  it('connects with a password after the user approves the host key', async () => {
    const prompts: { requestId: string; fingerprint: string }[] = [];
    c.socket.on('hostkey:verify', (p) => {
      prompts.push(p);
      c.socket.emit('hostkey:respond', { requestId: p.requestId, accept: true }, () => undefined);
    });
    const status = await c.ok<Status>('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]!.fingerprint).toBe(A.fingerprint);
    expect(status.state).toBe('connected');
    expect(status.initialPath).toBe('/home/tester');
  });

  it('refuses the connection when the user rejects the host key', async () => {
    c.socket.on('hostkey:verify', (p) => c.socket.emit('hostkey:respond', { requestId: p.requestId, accept: false }, () => undefined));
    const r = await c.call('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('HOSTKEY_REJECTED');
  });

  it('fails host-key verification when the pinned fingerprint does not match', async () => {
    const r = await c.call('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
      expectedFingerprint: B.fingerprint,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('HOSTKEY_MISMATCH');
  });

  it('reports failed authentication without echoing the credentials', async () => {
    const r = await c.call('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: 'wrong-password-123' },
      expectedFingerprint: A.fingerprint,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('AUTH_FAILED');
      expect(JSON.stringify(r)).not.toContain('wrong-password-123');
    }
  });

  it('reports a refused connection', async () => {
    const closed = new MemorySftpServer();
    const port = await closed.listen();
    await closed.close();
    const r = await c.call('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port,
      username: 'x',
      auth: { type: 'password', password: 'y' },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('CONNECTION_REFUSED');
  });

  it('authenticates with OpenSSH and PEM private keys, including encrypted ones', async () => {
    const openssh = ssh2.utils.generateKeyPairSync('ed25519');
    const encrypted = ssh2.utils.generateKeyPairSync('ed25519', { passphrase: 'pp-123', cipher: 'aes256-ctr', rounds: 16 });
    const pem = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const keyServer = new MemorySftpServer({ authorizedKeys: [openssh.public, encrypted.public, pem.privateKey] });
    await keyServer.listen();
    const base = { side: 'A', host: '127.0.0.1', port: keyServer.port, username: keyServer.username, expectedFingerprint: keyServer.fingerprint };
    try {
      expect((await c.ok<Status>('conn:connect', { ...base, auth: { type: 'key', privateKey: openssh.private } })).state).toBe('connected');
      expect((await c.ok<Status>('conn:connect', { ...base, auth: { type: 'key', privateKey: pem.privateKey } })).state).toBe('connected');
      expect(
        (await c.ok<Status>('conn:connect', { ...base, auth: { type: 'key', privateKey: encrypted.private, passphrase: 'pp-123' } })).state,
      ).toBe('connected');
      const noPass = await c.call('conn:connect', { ...base, auth: { type: 'key', privateKey: encrypted.private } });
      expect(noPass.ok).toBe(false);
      if (!noPass.ok) expect(noPass.error.code).toBe('KEY_INVALID');
    } finally {
      await keyServer.close();
    }
  });

  it('keeps Server A and Server B independent', async () => {
    await connectBoth(c);
    expect(A.connectionCount).toBe(1);
    expect(B.connectionCount).toBe(1);
    await c.ok('conn:disconnect', { side: 'A' });
    await waitFor(() => A.connectionCount === 0);
    const list = await c.ok<{ items: Item[] }>('fs:list', { side: 'B', path: '/dest' });
    expect(list.items).toEqual([]);
    const r = await c.call('fs:list', { side: 'A', path: '/' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('NOT_CONNECTED');
  });

  it('test connection opens and closes without keeping the connection', async () => {
    const r = await c.ok<{ fingerprint: string }>('conn:test', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
      expectedFingerprint: A.fingerprint,
    });
    expect(r.fingerprint).toBe(A.fingerprint);
    await waitFor(() => A.connectionCount === 0);
  });
});

describe('browsing and file management', () => {
  beforeEach(async () => {
    A.writeFile('/data/readme.md', '# hi', 0o644);
    A.writeFile('/data/bin/run.sh', 'echo run', 0o755);
    A.mkdirp('/data/empty');
    await connectBoth(c);
  });

  it('lists folders first, with sizes and permissions', async () => {
    const r = await c.ok<{ path: string; items: Item[] }>('fs:list', { side: 'A', path: '/data' });
    expect(r.items.map((i) => i.name)).toEqual(['bin', 'empty', 'readme.md']);
    const readme = r.items.find((i) => i.name === 'readme.md')!;
    expect(readme).toMatchObject({ type: 'file', size: 4, permissions: '644', symbolic: 'rw-r--r--' });
    const nested = await c.ok<{ items: Item[] }>('fs:list', { side: 'A', path: '/data/bin/' });
    expect(nested.items[0]).toMatchObject({ name: 'run.sh', permissions: '755' });
  });

  it('rejects traversal outside the configured root directory', async () => {
    await c.ok('conn:connect', {
      side: 'A',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
      expectedFingerprint: A.fingerprint,
      rootPath: '/data',
    });
    const r = await c.call('fs:list', { side: 'A', path: '/data/../home' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('PATH_OUT_OF_SCOPE');
    const del = await c.call('fs:delete', { side: 'A', paths: ['/data'], recursive: true });
    expect(del.ok).toBe(false);
  });

  it('creates, renames and deletes, refusing non-recursive deletes of full folders', async () => {
    await c.ok('fs:mkdir', { side: 'A', parent: '/data', name: 'new folder' });
    expect(A.nodes.get('/data/new folder')?.type).toBe('dir');
    const dup = await c.call('fs:mkdir', { side: 'A', parent: '/data', name: 'new folder' });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe('ALREADY_EXISTS');

    await c.ok('fs:rename', { side: 'A', path: '/data/readme.md', newName: 'README.md' });
    expect(A.readFile('/data/README.md')?.toString()).toBe('# hi');
    const badName = await c.call('fs:rename', { side: 'A', path: '/data/README.md', newName: '../escape' });
    expect(badName.ok).toBe(false);

    const notEmpty = await c.call('fs:delete', { side: 'A', paths: ['/data/bin'], recursive: false });
    expect(notEmpty.ok).toBe(false);
    if (!notEmpty.ok) expect(notEmpty.error.code).toBe('NOT_EMPTY');
    const r = await c.ok<{ filesDeleted: number; foldersDeleted: number }>('fs:delete', {
      side: 'A',
      paths: ['/data/bin', '/data/README.md', '/data/empty'],
      recursive: true,
    });
    expect(r).toMatchObject({ filesDeleted: 2, foldersDeleted: 2 });
    expect([...A.nodes.keys()].filter((k) => k.startsWith('/data/'))).toEqual(['/data/new folder']);
  });

  it('changes permissions, recursively, and reports permission denied', async () => {
    await c.ok('fs:chmod', { side: 'A', path: '/data/readme.md', mode: '600', recursive: false });
    expect(A.modeOf('/data/readme.md')).toBe(0o600);
    const rec = await c.ok<{ changed: number }>('fs:chmod', { side: 'A', path: '/data/bin', mode: '750', recursive: true });
    expect(rec.changed).toBe(2);
    expect(A.modeOf('/data/bin/run.sh')).toBe(0o750);
    const invalid = await c.call('fs:chmod', { side: 'A', path: '/data/readme.md', mode: '999', recursive: false });
    expect(invalid.ok).toBe(false);
    A.denyChmod.add('/data/readme.md');
    const denied = await c.call('fs:chmod', { side: 'A', path: '/data/readme.md', mode: '644', recursive: false });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('PERMISSION_DENIED');
  });
});

describe('upload and download', () => {
  beforeEach(async () => connectBoth(c));

  it('streams an upload into the remote folder and handles conflicts', async () => {
    const body = crypto.randomBytes(300_000);
    const url = (conflict: string) => `${h.baseUrl}/api/upload?side=B&dir=%2Fdest&name=blob.bin&conflict=${conflict}`;
    const headers = { 'x-session-token': c.ready.token, 'content-type': 'application/octet-stream' };
    const res = await fetch(url('fail'), { method: 'POST', headers, body });
    expect(res.status).toBe(201);
    expect(sha(B.readFile('/dest/blob.bin'))).toBe(sha(body));

    const conflict = await fetch(url('fail'), { method: 'POST', headers, body });
    expect(conflict.status).toBe(409);
    const renamed = await fetch(url('rename'), { method: 'POST', headers, body });
    expect(await renamed.json()).toMatchObject({ path: '/dest/blob (1).bin' });

    const noToken = await fetch(url('overwrite'), { method: 'POST', body });
    expect(noToken.status).toBe(401);
  });

  it('downloads through a single-use ticket', async () => {
    const data = crypto.randomBytes(200_000);
    A.writeFile('/home/tester/photo.jpg', data);
    const { url } = await c.ok<{ url: string }>('download:ticket', { side: 'A', path: '/home/tester/photo.jpg' });
    const res = await fetch(h.baseUrl + url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('photo.jpg');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(sha(Buffer.from(await res.arrayBuffer()))).toBe(sha(data));
    const again = await fetch(h.baseUrl + url);
    expect(again.status).toBe(404);
  });
});

describe('server-to-server transfers', () => {
  beforeEach(async () => connectBoth(c));

  it('streams a single file with checksum intact and preserves permissions', async () => {
    const data = crypto.randomBytes(1_000_000);
    A.writeFile('/src/one.bin', data, 0o640);
    const job = await startTransfer({ sources: ['/src/one.bin'] });
    const done = await finished(job.id);
    expect(done.status).toBe('completed');
    expect(done.transferredBytes).toBe(data.length);
    expect(sha(B.readFile('/dest/one.bin'))).toBe(sha(data));
    expect(B.modeOf('/dest/one.bin')).toBe(0o640);
  });

  it('transfers several files and nested folders recursively, B to A as well', async () => {
    A.writeFile('/src/a.txt', 'a');
    A.writeFile('/src/tree/x/y/deep.txt', 'deep', 0o600);
    A.writeFile('/src/tree/top.txt', 'top');
    A.mkdirp('/src/tree/empty-dir', 0o700);
    const job = await startTransfer({ sources: ['/src/a.txt', '/src/tree'] });
    const done = await finished(job.id);
    expect(done).toMatchObject({ status: 'completed', totalFiles: 3, completedFiles: 3 });
    expect(B.readFile('/dest/tree/x/y/deep.txt')?.toString()).toBe('deep');
    expect(B.modeOf('/dest/tree/x/y/deep.txt')).toBe(0o600);
    expect(B.nodes.get('/dest/tree/empty-dir')).toMatchObject({ type: 'dir', mode: 0o700 });

    const back = await c.ok<Snapshot>('transfer:start', {
      from: 'B',
      to: 'A',
      sources: ['/dest/tree'],
      destinationDir: '/home/tester',
      conflict: 'fail',
      permissions: { strategy: 'default' },
    });
    expect((await finished(back.id)).status).toBe('completed');
    expect(A.readFile('/home/tester/tree/top.txt')?.toString()).toBe('top');
  });

  it('streams a large file without corruption', async () => {
    const data = crypto.randomBytes(24 * 1024 * 1024);
    A.writeFile('/src/large.iso', data);
    const job = await startTransfer({ sources: ['/src/large.iso'] });
    const done = await finished(job.id, 60_000);
    expect(done.status).toBe('completed');
    expect(sha(B.readFile('/dest/large.iso'))).toBe(sha(data));
    const progress = updates.get(job.id)!.filter((u) => u.status === 'running' && u.transferredBytes > 0);
    expect(progress.length).toBeGreaterThan(1);
  }, 90_000);

  it('applies each conflict policy', async () => {
    A.writeFile('/src/f.txt', 'new');
    B.writeFile('/dest/f.txt', 'old');

    const fail = await finished((await startTransfer({ sources: ['/src/f.txt'], conflict: 'fail' })).id);
    expect(fail.status).toBe('failed');
    expect(fail.error?.code).toBe('ALREADY_EXISTS');

    const skip = await finished((await startTransfer({ sources: ['/src/f.txt'], conflict: 'skip' })).id);
    expect(skip).toMatchObject({ status: 'completed', skippedFiles: 1 });
    expect(B.readFile('/dest/f.txt')?.toString()).toBe('old');

    const rename = await finished((await startTransfer({ sources: ['/src/f.txt'], conflict: 'rename' })).id);
    expect(rename.status).toBe('completed');
    expect(B.readFile('/dest/f (1).txt')?.toString()).toBe('new');

    const overwrite = await finished((await startTransfer({ sources: ['/src/f.txt'], conflict: 'overwrite' })).id);
    expect(overwrite.status).toBe('completed');
    expect(B.readFile('/dest/f.txt')?.toString()).toBe('new');
  });

  it('applies default and custom permissions, and warns when chmod is refused', async () => {
    A.writeFile('/src/p.txt', 'p', 0o600);
    A.writeFile('/src/dir/q.txt', 'q', 0o600);
    await finished((await startTransfer({ sources: ['/src/p.txt'], permissions: { strategy: 'default' } })).id);
    expect(B.modeOf('/dest/p.txt')).toBe(0o644);

    const custom = await finished((await startTransfer({ sources: ['/src/dir'], permissions: { strategy: 'custom', mode: '640' } })).id);
    expect(custom.status).toBe('completed');
    expect(B.modeOf('/dest/dir/q.txt')).toBe(0o640);
    expect(B.modeOf('/dest/dir')).toBe(0o750);

    B.denyChmod.add('/dest/p2.txt');
    A.writeFile('/src/p2.txt', 'p2', 0o600);
    const warned = await finished((await startTransfer({ sources: ['/src/p2.txt'] })).id);
    expect(warned.status).toBe('completed');
    expect(warned.warnings.join(' ')).toMatch(/Permissions could not be applied/);
  });

  it('cancels a running transfer and removes the partial file', async () => {
    A.readDelayMs = 15;
    A.writeFile('/src/slow.bin', crypto.randomBytes(4 * 1024 * 1024));
    const job = await startTransfer({ sources: ['/src/slow.bin'] });
    await waitFor(() => (lastUpdate(job.id)?.transferredBytes ?? 0) > 0);
    await c.ok('transfer:cancel', { id: job.id });
    const done = await finished(job.id);
    expect(done.status).toBe('cancelled');
    await waitFor(() => !B.nodes.has('/dest/slow.bin'));
  });

  it('fails cleanly when the source connection drops mid-transfer', async () => {
    const statuses: Status[] = [];
    c.socket.on('conn:status', (s: Status & { side: string }) => s.side === 'A' && statuses.push(s));
    A.readDelayMs = 15;
    A.writeFile('/src/drop.bin', crypto.randomBytes(4 * 1024 * 1024));
    const job = await startTransfer({ sources: ['/src/drop.bin'] });
    await waitFor(() => (lastUpdate(job.id)?.transferredBytes ?? 0) > 0);
    await A.close();
    const done = await finished(job.id);
    expect(['failed', 'cancelled']).toContain(done.status);
    const lost = await waitFor(() => statuses.find((s) => s.state === 'disconnected'));
    expect(lost.error?.code).toBe('NETWORK');
    await waitFor(() => !B.nodes.has('/dest/drop.bin'));
  });

  it('reports a missing source as a failed transfer', async () => {
    const done = await finished((await startTransfer({ sources: ['/src/nope.txt'] })).id);
    expect(done.status).toBe('failed');
    expect(done.error?.code).toBe('NOT_FOUND');
  });

  it('refuses to copy into itself when both panes are the same server', async () => {
    await c.ok('conn:connect', {
      side: 'B',
      host: '127.0.0.1',
      port: A.port,
      username: A.username,
      auth: { type: 'password', password: A.password },
      expectedFingerprint: A.fingerprint,
    });
    A.writeFile('/src/loop/f.txt', 'x');
    const r = await c.call('transfer:start', {
      from: 'A',
      to: 'B',
      sources: ['/src/loop'],
      destinationDir: '/src/loop',
      conflict: 'fail',
      permissions: { strategy: 'preserve' },
    });
    expect(r.ok).toBe(false);
  });
});

describe('zero-storage cleanup', () => {
  it('closes every SFTP connection when the socket disconnects', async () => {
    await connectBoth(c);
    expect(h.app.store.size).toBeGreaterThan(0);
    c.close();
    await waitFor(() => A.connectionCount === 0 && B.connectionCount === 0);
    await waitFor(() => h.app.store.size === 0);
  });

  it('ending the session explicitly releases everything', async () => {
    await connectBoth(c);
    await c.ok('session:end');
    await waitFor(() => A.connectionCount === 0 && B.connectionCount === 0 && h.app.store.size === 0);
  });

  it('expires idle sessions, cancels transfers and closes connections', async () => {
    const short = await startApp({ sessionIdleTimeoutMs: 400, sessionSweepIntervalMs: 100 });
    const client = await connectTestClient(short.baseUrl);
    try {
      expect(client.ready.idleTimeoutMs).toBe(400);
      await connectBoth(client);
      const expired = new Promise((resolve) => client.socket.once('session:expired', resolve));
      await expired;
      await waitFor(() => A.connectionCount === 0 && B.connectionCount === 0);
      expect(short.app.store.size).toBe(0);
    } finally {
      client.close();
      await short.close();
    }
  });

  it('activity pings keep a session alive', async () => {
    const short = await startApp({ sessionIdleTimeoutMs: 400, sessionSweepIntervalMs: 100 });
    const client = await connectTestClient(short.baseUrl);
    try {
      let expired = false;
      client.socket.once('session:expired', () => (expired = true));
      for (let i = 0; i < 8; i++) {
        await client.ok('activity:ping');
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(expired).toBe(false);
      expect(short.app.store.size).toBe(1);
    } finally {
      client.close();
      await short.close();
    }
  });
});
