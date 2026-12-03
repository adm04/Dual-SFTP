export type Who = 'owner' | 'group' | 'others';
export type Perm = 'read' | 'write' | 'execute';

export interface PermissionMatrix {
  owner: Record<Perm, boolean>;
  group: Record<Perm, boolean>;
  others: Record<Perm, boolean>;
}

const SHIFT: Record<Who, number> = { owner: 6, group: 3, others: 0 };
const BIT: Record<Perm, number> = { read: 4, write: 2, execute: 1 };

export const WHO: Who[] = ['owner', 'group', 'others'];
export const PERMS: Perm[] = ['read', 'write', 'execute'];

export function isValidOctal(value: string): boolean {
  return /^[0-7]{3,4}$/.test(value);
}

export function modeToMatrix(mode: number): PermissionMatrix {
  const m = {} as PermissionMatrix;
  for (const who of WHO) {
    m[who] = { read: false, write: false, execute: false };
    for (const p of PERMS) m[who][p] = ((mode >> SHIFT[who]) & BIT[p]) !== 0;
  }
  return m;
}

/** Keeps special bits (setuid, setgid, sticky) from `base` while applying the matrix. */
export function matrixToMode(matrix: PermissionMatrix, base = 0): number {
  let mode = base & 0o7000;
  for (const who of WHO) for (const p of PERMS) if (matrix[who][p]) mode |= BIT[p] << SHIFT[who];
  return mode;
}

export function toOctal(mode: number): string {
  const bits = mode & 0o7777;
  return bits > 0o777 ? bits.toString(8).padStart(4, '0') : bits.toString(8).padStart(3, '0');
}

export function toSymbolic(mode: number): string {
  const chars = 'rwxrwxrwx'.split('');
  const out = chars.map((c, i) => ((mode >> (8 - i)) & 1 ? c : '-'));
  if (mode & 0o4000) out[2] = out[2] === 'x' ? 's' : 'S';
  if (mode & 0o2000) out[5] = out[5] === 'x' ? 's' : 'S';
  if (mode & 0o1000) out[8] = out[8] === 'x' ? 't' : 'T';
  return out.join('');
}
