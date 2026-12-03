import type { SftpConnection } from './connection.js';
import { walk } from './walk.js';
import { AppError, toAppError } from '../utils/errors.js';
import { basename, dirname, joinScoped, join } from '../utils/paths.js';
import { entryType, toOctal, toSymbolic, type EntryType } from '../utils/permissions.js';

export interface FileItem {
  name: string;
  path: string;
  type: EntryType;
  /** For symlinks: what the link points at, when it could be determined. */
  targetType?: EntryType;
  size: number;
  mode: number;
  permissions: string;
  symbolic: string;
  modifiedAt: number;
  uid: number;
  gid: number;
}

function toItem(dir: string, name: string, attrs: { mode: number; size: number; mtime: number; uid: number; gid: number }): FileItem {
  return {
    name,
    path: join(dir, name),
    type: entryType(attrs.mode),
    size: attrs.size,
    mode: attrs.mode & 0o7777,
    permissions: toOctal(attrs.mode),
    symbolic: toSymbolic(attrs.mode),
    modifiedAt: attrs.mtime * 1000,
    uid: attrs.uid,
    gid: attrs.gid,
  };
}

export async function listDirectory(conn: SftpConnection, dir: string): Promise<FileItem[]> {
  const st = await conn.stat(dir);
  if (entryType(st.mode) !== 'dir') throw new AppError('INVALID_PATH', 'That path is not a folder.');
  const entries = await conn.readdir(dir);
  const items = entries.filter((e) => e.filename !== '.' && e.filename !== '..').map((e) => toItem(dir, e.filename, e.attrs));

  // Resolve what symlinks point to, so folders behind links can be opened.
  const links = items.filter((i) => i.type === 'symlink');
  await Promise.all(
    links.map(async (item) => {
      try {
        item.targetType = entryType((await conn.stat(item.path)).mode);
      } catch {
        item.targetType = undefined;
      }
    }),
  );

  const isDirLike = (i: FileItem) => i.type === 'dir' || (i.type === 'symlink' && i.targetType === 'dir');
  return items.sort((a, b) => {
    const d = Number(isDirLike(b)) - Number(isDirLike(a));
    return d !== 0 ? d : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export async function statItem(conn: SftpConnection, p: string): Promise<FileItem> {
  const st = await conn.lstat(p);
  const item = toItem(dirname(p), basename(p), st);
  item.path = p;
  if (item.type === 'symlink') {
    try {
      item.targetType = entryType((await conn.stat(p)).mode);
    } catch {
      /* dangling link */
    }
  }
  return item;
}

export async function createDirectory(conn: SftpConnection, root: string, parent: string, name: string): Promise<string> {
  const target = joinScoped(root, parent, name);
  if (await conn.statOrNull(target)) throw new AppError('ALREADY_EXISTS', `"${name}" already exists in this folder.`);
  await conn.mkdir(target);
  return target;
}

export async function renameEntry(conn: SftpConnection, root: string, from: string, newName: string): Promise<string> {
  if (from === root) throw new AppError('INVALID_PATH', 'The root folder cannot be renamed.');
  const target = joinScoped(root, dirname(from), newName);
  if (target === from) return target;
  if (!(await conn.statOrNull(from))) throw new AppError('NOT_FOUND', 'The item no longer exists.');
  if (await conn.statOrNull(target)) throw new AppError('ALREADY_EXISTS', `"${newName}" already exists in this folder.`);
  await conn.rename(from, target);
  return target;
}

export interface DeleteResult {
  filesDeleted: number;
  foldersDeleted: number;
}

export async function deleteEntry(
  conn: SftpConnection,
  root: string,
  p: string,
  recursive: boolean,
  signal?: AbortSignal,
): Promise<DeleteResult> {
  if (p === root || p === '/') throw new AppError('INVALID_PATH', 'The root folder cannot be deleted.');
  const st = await conn.lstat(p);
  const type = entryType(st.mode);
  if (type !== 'dir') {
    await conn.unlink(p);
    return { filesDeleted: 1, foldersDeleted: 0 };
  }
  if (!recursive) {
    const children = await conn.readdir(p);
    if (children.some((c) => c.filename !== '.' && c.filename !== '..')) {
      throw new AppError('NOT_EMPTY', 'The folder is not empty. Confirm a recursive delete to remove its contents.');
    }
    await conn.rmdir(p);
    return { filesDeleted: 0, foldersDeleted: 1 };
  }

  // Files are removed while walking; directories are removed afterwards in reverse
  // discovery order, which always removes children before their parents.
  const dirs: string[] = [p];
  let filesDeleted = 0;
  for await (const entry of walk(conn, p, signal)) {
    if (entry.type === 'dir') dirs.push(entry.path);
    else {
      await conn.unlink(entry.path);
      filesDeleted++;
    }
  }
  for (let i = dirs.length - 1; i >= 0; i--) await conn.rmdir(dirs[i]!);
  return { filesDeleted, foldersDeleted: dirs.length };
}

export interface ChmodResult {
  changed: number;
  failed: number;
  skippedLinks: number;
  firstError?: string;
}

export async function chmodEntry(
  conn: SftpConnection,
  p: string,
  mode: number,
  recursive: boolean,
  signal?: AbortSignal,
): Promise<ChmodResult> {
  const st = await conn.lstat(p);
  const type = entryType(st.mode);
  if (type === 'symlink') {
    throw new AppError('UNSUPPORTED', 'Permissions of symbolic links cannot be changed. Change the target instead.');
  }
  await conn.chmod(p, mode);
  const result: ChmodResult = { changed: 1, failed: 0, skippedLinks: 0 };
  if (!recursive || type !== 'dir') return result;

  for await (const entry of walk(conn, p, signal)) {
    if (entry.type === 'symlink') {
      result.skippedLinks++;
      continue;
    }
    try {
      await conn.chmod(entry.path, mode);
      result.changed++;
    } catch (e) {
      result.failed++;
      result.firstError ??= `${basename(entry.path)}: ${toAppError(e).message}`;
    }
  }
  return result;
}
