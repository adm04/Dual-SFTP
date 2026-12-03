import { AppError } from './errors.js';

export const S_IFMT = 0o170000;
export const S_IFDIR = 0o040000;
export const S_IFREG = 0o100000;
export const S_IFLNK = 0o120000;

export type EntryType = 'file' | 'dir' | 'symlink' | 'other';

export function entryType(mode: number | undefined): EntryType {
  switch ((mode ?? 0) & S_IFMT) {
    case S_IFDIR:
      return 'dir';
    case S_IFREG:
      return 'file';
    case S_IFLNK:
      return 'symlink';
    default:
      return 'other';
  }
}

/** Parse an octal permission string ("755", "0644") into a mode number (0-0o7777). */
export function parseMode(input: unknown): number {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input < 0 || input > 0o7777) {
      throw new AppError('INVALID_INPUT', 'Permissions must be between 000 and 7777.');
    }
    return input;
  }
  if (typeof input !== 'string' || !/^[0-7]{3,4}$/.test(input.trim())) {
    throw new AppError('INVALID_INPUT', 'Permissions must be 3 or 4 octal digits, for example 755.');
  }
  return parseInt(input.trim(), 8);
}

export function toOctal(mode: number): string {
  const bits = mode & 0o7777;
  const s = bits.toString(8);
  return bits > 0o777 ? s.padStart(4, '0') : s.padStart(3, '0');
}

/** "rwxr-xr-x" style, including setuid/setgid/sticky markers. */
export function toSymbolic(mode: number): string {
  const chars = ['r', 'w', 'x', 'r', 'w', 'x', 'r', 'w', 'x'];
  const out = chars.map((c, i) => ((mode >> (8 - i)) & 1 ? c : '-'));
  if (mode & 0o4000) out[2] = out[2] === 'x' ? 's' : 'S';
  if (mode & 0o2000) out[5] = out[5] === 'x' ? 's' : 'S';
  if (mode & 0o1000) out[8] = out[8] === 'x' ? 't' : 'T';
  return out.join('');
}
