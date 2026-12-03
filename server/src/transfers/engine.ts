import crypto from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Attributes } from 'ssh2';
import type { SftpConnection } from '../sftp/connection.js';
import { walk } from '../sftp/walk.js';
import { AppError, publicError, toAppError } from '../utils/errors.js';
import { basename, dirname, isWithin, join, resolveScoped } from '../utils/paths.js';
import { entryType } from '../utils/permissions.js';
import type {
  ConflictPolicy,
  Endpoint,
  PermissionPolicy,
  Side,
  TransferKind,
  TransferSnapshot,
  TransferSpec,
  TransferStatus,
} from './types.js';

export interface ConnRef {
  conn: SftpConnection;
  root: string;
}

export interface TransferDeps {
  getConn(side: Side): ConnRef;
  emit(snapshot: TransferSnapshot): void;
  onActivity(): void;
  maxConcurrent: number;
}

const EMIT_INTERVAL_MS = 250;
const MAX_JOBS_KEPT = 200;
const MAX_WARNINGS = 20;

class Job {
  readonly id = crypto.randomUUID();
  readonly createdAt = Date.now();
  readonly abort = new AbortController();
  status: TransferStatus = 'queued';
  totalBytes = 0;
  transferredBytes = 0;
  totalFiles = 0;
  completedFiles = 0;
  skippedFiles = 0;
  currentFile?: string;
  scanning = false;
  startedAt?: number;
  finishedAt?: number;
  error?: ReturnType<typeof publicError>;
  warnings: string[] = [];
  speed = 0;
  private lastEmit = 0;
  private sampleAt = 0;
  private sampleBytes = 0;

  constructor(
    readonly kind: TransferKind,
    readonly source: Endpoint,
    readonly destination: Endpoint,
    readonly name: string,
    public destinationPath: string | undefined,
    public spec: TransferSpec | null,
  ) {}

  get finished(): boolean {
    return this.status === 'completed' || this.status === 'failed' || this.status === 'cancelled';
  }

  warn(message: string): void {
    if (this.warnings.length < MAX_WARNINGS && !this.warnings.includes(message)) this.warnings.push(message);
  }

  start(): void {
    this.status = 'running';
    this.startedAt = Date.now();
    this.sampleAt = this.startedAt;
  }

  /** Update the smoothed speed. Returns true when a progress event is due. */
  tick(force = false): boolean {
    const now = Date.now();
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return false;
    const dt = (now - this.sampleAt) / 1000;
    if (dt > 0) {
      const instant = (this.transferredBytes - this.sampleBytes) / dt;
      this.speed = this.speed === 0 ? instant : this.speed * 0.7 + instant * 0.3;
      this.sampleAt = now;
      this.sampleBytes = this.transferredBytes;
    }
    this.lastEmit = now;
    return true;
  }

  snapshot(): TransferSnapshot {
    const remaining = Math.max(0, this.totalBytes - this.transferredBytes);
    return {
      id: this.id,
      kind: this.kind,
      source: this.source,
      destination: this.destination,
      name: this.name,
      destinationPath: this.destinationPath,
      status: this.status,
      totalBytes: this.totalBytes,
      transferredBytes: this.transferredBytes,
      totalFiles: this.totalFiles,
      completedFiles: this.completedFiles,
      skippedFiles: this.skippedFiles,
      currentFile: this.currentFile,
      speed: this.status === 'running' ? Math.max(0, Math.round(this.speed)) : 0,
      etaSeconds: this.status === 'running' && this.speed > 1 && !this.scanning ? Math.ceil(remaining / this.speed) : null,
      scanning: this.scanning,
      createdAt: this.createdAt,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      error: this.error,
      warnings: [...this.warnings],
    };
  }
}

/** Handle given to HTTP upload/download routes, which own their own streams. */
export interface StreamJobHandle {
  id: string;
  signal: AbortSignal;
  counter(): Transform;
  complete(): void;
  fail(err: unknown): void;
}

function abortError(): AppError {
  return new AppError('CANCELLED', 'The transfer was cancelled.');
}

function isDirMode(mode: number | undefined): boolean {
  return entryType(mode) === 'dir';
}

/** Folders keep traversal possible: grant execute wherever read is granted. */
function directoryModeFor(mode: number): number {
  return (mode | ((mode & 0o444) >> 2)) & 0o777;
}

export class TransferManager {
  private jobs = new Map<string, Job>();
  private queue: Job[] = [];
  private running = 0;
  private disposed = false;

  constructor(private deps: TransferDeps) {}

  list(): TransferSnapshot[] {
    return [...this.jobs.values()].map((j) => j.snapshot());
  }

  get activeCount(): number {
    let n = 0;
    for (const j of this.jobs.values()) if (!j.finished) n++;
    return n;
  }

  enqueue(spec: TransferSpec): TransferSnapshot {
    if (this.disposed) throw new AppError('SESSION_INVALID', 'The session has ended.');
    if (spec.from === spec.to) throw new AppError('INVALID_INPUT', 'Source and destination must be different servers.');
    if (spec.sources.length === 0) throw new AppError('INVALID_INPUT', 'Select at least one item to transfer.');

    const src = this.deps.getConn(spec.from);
    const dst = this.deps.getConn(spec.to);
    const sources = [...new Set(spec.sources.map((s) => resolveScoped(src.root, s)))];
    if (sources.some((s) => s === src.root)) throw new AppError('INVALID_INPUT', 'The root folder itself cannot be transferred.');
    const destinationDir = resolveScoped(dst.root, spec.destinationDir);

    // Both panes may point at the same account on the same machine. Copying a folder
    // into itself would never finish, and copying a file onto itself would truncate it.
    if (src.conn.identity === dst.conn.identity) {
      for (const s of sources) {
        if (isWithin(s, destinationDir) || join(destinationDir, basename(s)) === s) {
          throw new AppError('INVALID_INPUT', 'Both panes are the same server: an item cannot be copied into or onto itself.');
        }
      }
    }

    const name = sources.length === 1 ? basename(sources[0]!) : `${sources.length} items`;
    const job = new Job('transfer', spec.from, spec.to, name, destinationDir, { ...spec, sources, destinationDir });
    this.track(job);
    this.queue.push(job);
    this.emit(job);
    this.pump();
    return job.snapshot();
  }

  startStream(opts: {
    kind: 'upload' | 'download';
    source: Endpoint;
    destination: Endpoint;
    name: string;
    path: string;
    totalBytes: number;
  }): StreamJobHandle {
    if (this.disposed) throw new AppError('SESSION_INVALID', 'The session has ended.');
    const job = new Job(opts.kind, opts.source, opts.destination, opts.name, opts.kind === 'upload' ? opts.path : undefined, null);
    job.totalBytes = opts.totalBytes;
    job.totalFiles = 1;
    job.currentFile = opts.path;
    this.track(job);
    job.start();
    this.emit(job);

    return {
      id: job.id,
      signal: job.abort.signal,
      counter: () => this.counter(job),
      complete: () => {
        if (job.finished) return;
        job.completedFiles = 1;
        this.finish(job, 'completed');
      },
      fail: (err: unknown) => {
        if (job.finished) return;
        if (job.abort.signal.aborted) this.finish(job, 'cancelled', abortError());
        else this.finish(job, 'failed', err);
      },
    };
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job || job.finished) return false;
    if (job.status === 'queued') {
      this.queue = this.queue.filter((q) => q !== job);
      job.abort.abort();
      this.finish(job, 'cancelled', abortError());
    } else {
      job.abort.abort();
    }
    return true;
  }

  cancelAll(): void {
    for (const job of this.jobs.values()) this.cancel(job.id);
  }

  /** Cancel every job that reads from or writes to a side that is going away. */
  cancelForSide(side: Side): void {
    for (const job of this.jobs.values()) {
      if (!job.finished && (job.source === side || job.destination === side)) this.cancel(job.id);
    }
  }

  clearFinished(): number {
    let removed = 0;
    for (const [id, job] of this.jobs) {
      if (job.finished) {
        this.jobs.delete(id);
        removed++;
      }
    }
    return removed;
  }

  dispose(): void {
    this.cancelAll();
    this.disposed = true;
    this.queue = [];
    this.jobs.clear();
  }

  // ---------------------------------------------------------------- internals

  private track(job: Job): void {
    this.jobs.set(job.id, job);
    if (this.jobs.size > MAX_JOBS_KEPT) {
      for (const [id, j] of this.jobs) {
        if (this.jobs.size <= MAX_JOBS_KEPT) break;
        if (j.finished) this.jobs.delete(id);
      }
    }
  }

  private emit(job: Job): void {
    if (this.disposed) return;
    this.deps.emit(job.snapshot());
  }

  private progress(job: Job): void {
    if (job.tick()) {
      this.deps.onActivity();
      this.emit(job);
    }
  }

  private finish(job: Job, status: TransferStatus, err?: unknown): void {
    job.status = status;
    job.finishedAt = Date.now();
    job.currentFile = undefined;
    job.scanning = false;
    if (err !== undefined) job.error = publicError(err);
    job.spec = null;
    this.emit(job);
  }

  private counter(job: Job): Transform {
    return new Transform({
      transform: (chunk: Buffer, _enc: BufferEncoding, done: TransformCallback) => {
        job.transferredBytes += chunk.length;
        this.progress(job);
        done(null, chunk);
      },
    });
  }

  private pump(): void {
    while (!this.disposed && this.running < this.deps.maxConcurrent && this.queue.length > 0) {
      const job = this.queue.shift()!;
      if (job.status !== 'queued') continue;
      this.running++;
      void this.run(job).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(job: Job): Promise<void> {
    const spec = job.spec!;
    job.start();
    this.emit(job);
    try {
      const src = this.deps.getConn(spec.from);
      const dst = this.deps.getConn(spec.to);
      const signal = job.abort.signal;

      // Pass 1: count files and bytes so progress and ETA are meaningful. Only totals
      // are kept; no file list is built.
      job.scanning = true;
      this.emit(job);
      for (const source of spec.sources) {
        const st = await src.conn.lstat(source);
        const type = entryType(st.mode);
        if (type === 'file') {
          job.totalFiles++;
          job.totalBytes += st.size;
        } else if (type === 'dir') {
          for await (const entry of walk(src.conn, source, signal)) {
            if (entry.type === 'file') {
              job.totalFiles++;
              job.totalBytes += entry.attrs.size;
            }
          }
        }
        if (signal.aborted) throw abortError();
      }
      job.scanning = false;
      job.tick(true);
      this.emit(job);

      // Pass 2: stream every file.
      for (const source of spec.sources) {
        if (signal.aborted) throw abortError();
        const st = await src.conn.lstat(source);
        const type = entryType(st.mode);
        const target = resolveScoped(dst.root, join(spec.destinationDir, basename(source)));
        if (type === 'file') {
          await this.copyFile(job, src, dst, source, target, st);
        } else if (type === 'dir') {
          await this.copyDirectory(job, src, dst, source, target, st);
        } else {
          job.warn(`Skipped "${basename(source)}": symbolic links and special files are not transferred.`);
        }
      }
      job.currentFile = undefined;
      this.finish(job, 'completed');
    } catch (e) {
      if (job.abort.signal.aborted) this.finish(job, 'cancelled', abortError());
      else this.finish(job, 'failed', e);
    }
  }

  private async copyDirectory(job: Job, src: ConnRef, dst: ConnRef, source: string, target: string, attrs: Attributes): Promise<void> {
    await this.ensureDirectory(job, dst, target, attrs.mode);
    for await (const entry of walk(src.conn, source, job.abort.signal)) {
      if (job.abort.signal.aborted) throw abortError();
      const relative = entry.path.slice(source.length);
      const destination = resolveScoped(dst.root, target + relative);
      if (entry.type === 'dir') {
        await this.ensureDirectory(job, dst, destination, entry.attrs.mode);
      } else if (entry.type === 'file') {
        await this.copyFile(job, src, dst, entry.path, destination, entry.attrs);
      } else {
        job.warn(`Skipped "${relative.slice(1)}": symbolic links and special files are not transferred.`);
      }
    }
  }

  private async ensureDirectory(job: Job, dst: ConnRef, path: string, sourceMode: number): Promise<void> {
    const existing = await dst.conn.statOrNull(path);
    if (existing) {
      if (!isDirMode(existing.mode)) {
        throw new AppError('ALREADY_EXISTS', `A file named "${basename(path)}" exists where a folder is needed.`);
      }
      return; // merge into the existing folder and leave its permissions alone
    }
    await dst.conn.mkdir(path);
    const mode = this.targetMode(job.spec!.permissions, sourceMode, true);
    if (mode !== undefined) await this.applyMode(job, dst, path, mode);
  }

  private targetMode(policy: PermissionPolicy, sourceMode: number, isDir: boolean): number | undefined {
    if (policy.strategy === 'default') return undefined;
    if (policy.strategy === 'preserve') return sourceMode & 0o777;
    return isDir ? directoryModeFor(policy.mode) : policy.mode & 0o777;
  }

  private async applyMode(job: Job, dst: ConnRef, path: string, mode: number): Promise<void> {
    try {
      await dst.conn.chmod(path, mode);
    } catch (e) {
      const err = toAppError(e);
      if (err.code === 'NETWORK') throw err;
      job.warn(`Permissions could not be applied to "${basename(path)}": ${err.message}`);
    }
  }

  private async uniqueName(dst: ConnRef, path: string): Promise<string> {
    const dir = dirname(path);
    const name = basename(path);
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 1; i < 1000; i++) {
      const candidate = resolveScoped(dst.root, join(dir, `${stem} (${i})${ext}`));
      if (!(await dst.conn.statOrNull(candidate))) return candidate;
    }
    throw new AppError('ALREADY_EXISTS', `Could not find a free name for "${name}".`);
  }

  private async resolveConflict(job: Job, dst: ConnRef, target: string, size: number): Promise<string | null> {
    const existing = await dst.conn.statOrNull(target);
    if (!existing) return target;
    if (isDirMode(existing.mode)) {
      throw new AppError('ALREADY_EXISTS', `A folder named "${basename(target)}" already exists at the destination.`);
    }
    const policy: ConflictPolicy = job.spec!.conflict;
    switch (policy) {
      case 'overwrite':
        return target;
      case 'rename':
        return this.uniqueName(dst, target);
      case 'skip':
        job.skippedFiles++;
        job.transferredBytes += size;
        this.progress(job);
        return null;
      case 'fail':
      default:
        throw new AppError('ALREADY_EXISTS', `"${basename(target)}" already exists at the destination.`);
    }
  }

  private async copyFile(job: Job, src: ConnRef, dst: ConnRef, source: string, target: string, attrs: Attributes): Promise<void> {
    job.currentFile = source;
    const finalPath = await this.resolveConflict(job, dst, target, attrs.size);
    if (finalPath === null) return;

    const mode = this.targetMode(job.spec!.permissions, attrs.mode, false);
    const before = job.transferredBytes;
    // File content only ever exists as in-flight chunks between these two streams.
    const write = await dst.conn.openWriteStream(finalPath, mode);
    const read = src.conn.createReadStream(source);
    try {
      await pipeline(read, this.counter(job), write, { signal: job.abort.signal });
    } catch (e) {
      read.destroy();
      write.destroy();
      // Remove the partial file so a cancelled or failed copy never looks complete.
      await dst.conn.unlink(finalPath).catch(() => undefined);
      job.transferredBytes = before;
      throw job.abort.signal.aborted ? abortError() : e;
    }
    if (mode !== undefined) await this.applyMode(job, dst, finalPath, mode);
    job.completedFiles++;
    job.tick(true);
    this.emit(job);
  }
}
