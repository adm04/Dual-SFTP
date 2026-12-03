import path from 'node:path';
import { AppError } from './errors.js';

const posix = path.posix;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
export const MAX_PATH_LENGTH = 4096;
export const MAX_NAME_LENGTH = 255;

function assertSafeString(value: unknown, what = 'Path'): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AppError('INVALID_PATH', `${what} is required.`);
  }
  if (value.length > MAX_PATH_LENGTH) throw new AppError('INVALID_PATH', `${what} is too long.`);
  if (CONTROL_CHARS.test(value)) throw new AppError('INVALID_PATH', `${what} contains control characters.`);
}

function stripTrailingSlash(p: string): string {
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

/** Normalize the remote root directory a connection is confined to. */
export function normalizeRoot(root?: string | null): string {
  if (root === undefined || root === null || root.trim() === '') return '/';
  assertSafeString(root, 'Root directory');
  if (!root.startsWith('/')) throw new AppError('INVALID_PATH', 'Root directory must be an absolute path.');
  return stripTrailingSlash(posix.normalize(root));
}

export function isWithin(root: string, p: string): boolean {
  if (root === '/') return p.startsWith('/');
  return p === root || p.startsWith(`${root}/`);
}

/**
 * Normalize an absolute remote path and verify it stays inside the connection's root.
 * `..` segments are resolved before the scope check, so traversal cannot escape.
 */
export function resolveScoped(root: string, p: unknown): string {
  assertSafeString(p);
  if (!p.startsWith('/')) throw new AppError('INVALID_PATH', 'Paths must be absolute.');
  const normalized = stripTrailingSlash(posix.normalize(p));
  if (!isWithin(root, normalized)) {
    throw new AppError('PATH_OUT_OF_SCOPE', 'That location is outside the allowed directory for this connection.');
  }
  return normalized;
}

/** Validate a single file or folder name (no separators, no dot entries). */
export function validateName(name: unknown): string {
  assertSafeString(name, 'Name');
  if (name.length > MAX_NAME_LENGTH) throw new AppError('INVALID_PATH', 'Name is too long.');
  if (name === '.' || name === '..') throw new AppError('INVALID_PATH', 'That name is reserved.');
  if (name.includes('/')) throw new AppError('INVALID_PATH', 'Names cannot contain "/".');
  if (name.trim() !== name || name.trim() === '') {
    throw new AppError('INVALID_PATH', 'Names cannot start or end with spaces.');
  }
  return name;
}

export function joinScoped(root: string, dir: string, name: string): string {
  return resolveScoped(root, posix.join(resolveScoped(root, dir), validateName(name)));
}

export const basename = (p: string): string => posix.basename(p);
export const dirname = (p: string): string => posix.dirname(p);
export const join = (...parts: string[]): string => posix.join(...parts);
