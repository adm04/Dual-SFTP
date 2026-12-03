import type { Attributes } from 'ssh2';
import type { SftpConnection } from './connection.js';
import { entryType, type EntryType } from '../utils/permissions.js';
import { join } from '../utils/paths.js';
import { AppError } from '../utils/errors.js';

export interface WalkEntry {
  path: string;
  type: EntryType;
  attrs: Attributes;
}

/**
 * Depth-first, pre-order walk of a remote directory. Only the stack of directories
 * still to visit is held in memory; entries are yielded as they are read, so a parent
 * directory is always yielded before anything inside it. Symlinks are yielded but never
 * followed, which prevents loops and keeps the walk inside the tree.
 */
export async function* walk(conn: SftpConnection, root: string, signal?: AbortSignal): AsyncGenerator<WalkEntry> {
  const stack: string[] = [root];
  while (stack.length > 0) {
    if (signal?.aborted) throw new AppError('CANCELLED', 'The operation was cancelled.');
    const dir = stack.pop()!;
    const entries = await conn.readdir(dir);
    for (const entry of entries) {
      if (entry.filename === '.' || entry.filename === '..') continue;
      const p = join(dir, entry.filename);
      const type = entryType(entry.attrs.mode);
      yield { path: p, type, attrs: entry.attrs };
      if (type === 'dir') stack.push(p);
    }
  }
}
