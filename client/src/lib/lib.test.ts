import { describe, expect, it } from 'vitest';
import { crumbs, joinPath, parentOf } from './files';
import { formatBytes, formatDuration, formatSpeed, percent } from './format';
import { isValidOctal, matrixToMode, modeToMatrix, toOctal, toSymbolic } from './permissions';

describe('format', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(150 * 1024 * 1024)).toBe('150 MB');
    expect(formatBytes(-1)).toBe('-');
  });

  it('formats speed in MB/s and durations', () => {
    expect(formatSpeed(0)).toBe('-');
    expect(formatSpeed(5 * 1024 * 1024)).toBe('5.00 MB/s');
    expect(formatDuration(null)).toBe('-');
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(125)).toBe('2m 05s');
    expect(formatDuration(3 * 3600 + 7 * 60)).toBe('3h 07m');
  });

  it('clamps percentages', () => {
    expect(percent(50, 200)).toBe(25);
    expect(percent(300, 200)).toBe(100);
    expect(percent(0, 0)).toBe(0);
    expect(percent(1, 0)).toBe(100);
  });
});

describe('permissions', () => {
  it('round-trips a mode through the checkbox matrix', () => {
    for (const mode of [0o755, 0o644, 0o600, 0o777, 0o000, 0o751]) {
      expect(matrixToMode(modeToMatrix(mode))).toBe(mode);
    }
    const m = modeToMatrix(0o640);
    expect(m.owner).toEqual({ read: true, write: true, execute: false });
    expect(m.group).toEqual({ read: true, write: false, execute: false });
    expect(m.others).toEqual({ read: false, write: false, execute: false });
  });

  it('keeps special bits from the base mode', () => {
    expect(matrixToMode(modeToMatrix(0o755), 0o4755)).toBe(0o4755);
  });

  it('renders octal and symbolic forms', () => {
    expect(toOctal(0o100644)).toBe('644');
    expect(toOctal(0o1777)).toBe('1777');
    expect(toSymbolic(0o755)).toBe('rwxr-xr-x');
    expect(toSymbolic(0o4755)).toBe('rwsr-xr-x');
    expect(toSymbolic(0o1777)).toBe('rwxrwxrwt');
    expect(toSymbolic(0o1666)).toBe('rw-rw-rwT');
  });

  it('validates numeric input', () => {
    expect(isValidOctal('755')).toBe(true);
    expect(isValidOctal('0644')).toBe(true);
    expect(isValidOctal('800')).toBe(false);
    expect(isValidOctal('75')).toBe(false);
    expect(isValidOctal('rwx')).toBe(false);
  });
});

describe('paths', () => {
  it('joins and walks up', () => {
    expect(joinPath('/', 'a')).toBe('/a');
    expect(joinPath('/a', 'b')).toBe('/a/b');
    expect(parentOf('/a/b')).toBe('/a');
    expect(parentOf('/a')).toBe('/');
    expect(parentOf('/')).toBe('/');
  });

  it('builds breadcrumbs from the connection root', () => {
    expect(crumbs('/', '/home/demo').map((c) => c.path)).toEqual(['/', '/home', '/home/demo']);
    expect(crumbs('/srv/www', '/srv/www/site/assets').map((c) => c.label)).toEqual(['/srv/www', 'site', 'assets']);
    expect(crumbs('/srv/www', '/srv/www')).toHaveLength(1);
  });
});
