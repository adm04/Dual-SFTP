import { describe, expect, it } from 'vitest';
import { parseKnownHosts } from '../src/config/env.js';
import { isPrivateAddress, resolveTarget } from '../src/services/network-policy.js';
import { AppError, toAppError } from '../src/utils/errors.js';
import { joinScoped, normalizeRoot, resolveScoped, validateName } from '../src/utils/paths.js';
import { entryType, parseMode, toOctal, toSymbolic } from '../src/utils/permissions.js';

describe('path scoping', () => {
  it('normalizes roots', () => {
    expect(normalizeRoot(undefined)).toBe('/');
    expect(normalizeRoot('')).toBe('/');
    expect(normalizeRoot('/srv/www/')).toBe('/srv/www');
    expect(() => normalizeRoot('srv')).toThrow(AppError);
  });

  it('keeps paths inside the root, even with traversal segments', () => {
    expect(resolveScoped('/srv', '/srv/a/../b')).toBe('/srv/b');
    expect(resolveScoped('/srv', '/srv/')).toBe('/srv');
    expect(() => resolveScoped('/srv', '/srv/../etc/passwd')).toThrow(/outside the allowed directory/);
    expect(() => resolveScoped('/srv', '/srvx')).toThrow(/outside/);
    expect(() => resolveScoped('/srv', 'relative/path')).toThrow(/absolute/);
    expect(() => resolveScoped('/', '/a\u0000b')).toThrow(/control/);
    expect(resolveScoped('/', '/../../etc')).toBe('/etc');
  });

  it('validates names', () => {
    expect(validateName('report.txt')).toBe('report.txt');
    for (const bad of ['', '.', '..', 'a/b', ' lead', 'trail ', 'x'.repeat(256)]) {
      expect(() => validateName(bad)).toThrow(AppError);
    }
    expect(() => joinScoped('/srv', '/srv', '../x')).toThrow(AppError);
  });
});

describe('permissions', () => {
  it('parses and formats octal and symbolic modes', () => {
    expect(parseMode('755')).toBe(0o755);
    expect(parseMode('0644')).toBe(0o644);
    expect(() => parseMode('799')).toThrow(AppError);
    expect(() => parseMode('77')).toThrow(AppError);
    expect(toSymbolic(0o755)).toBe('rwxr-xr-x');
    expect(toSymbolic(0o644)).toBe('rw-r--r--');
    expect(toSymbolic(0o700)).toBe('rwx------');
    expect(toSymbolic(0o4755)).toBe('rwsr-xr-x');
    expect(toSymbolic(0o1777)).toBe('rwxrwxrwt');
    expect(toOctal(0o100644)).toBe('644');
    expect(toOctal(0o2755)).toBe('2755');
    expect(entryType(0o040755)).toBe('dir');
    expect(entryType(0o100644)).toBe('file');
    expect(entryType(0o120777)).toBe('symlink');
  });
});

describe('error mapping', () => {
  it('maps SFTP status codes and socket errors to readable codes', () => {
    expect(toAppError({ code: 2 }).code).toBe('NOT_FOUND');
    expect(toAppError({ code: 3 }).code).toBe('PERMISSION_DENIED');
    expect(toAppError({ code: 'ECONNREFUSED' }).code).toBe('CONNECTION_REFUSED');
    expect(toAppError({ code: 'ENOTFOUND' }).code).toBe('HOST_NOT_FOUND');
    expect(toAppError({ code: 'EHOSTUNREACH' }).code).toBe('HOST_UNREACHABLE');
    expect(toAppError({ level: 'client-authentication', message: 'x' }).code).toBe('AUTH_FAILED');
    expect(toAppError({ name: 'AbortError' }).code).toBe('CANCELLED');
  });

  it('never forwards raw library messages', () => {
    const e = toAppError(new Error('internal detail /home/other-user/secret at line 42'));
    expect(e.code).toBe('INTERNAL');
    expect(e.message).not.toContain('other-user');
  });
});

describe('configuration', () => {
  it('parses pinned host fingerprints', () => {
    const fp = `SHA256:${'A'.repeat(43)}`;
    const map = parseKnownHosts(`example.com=${fp}, 10.0.0.5:2222=${fp}`);
    expect(map.get('example.com:22')).toBe(fp);
    expect(map.get('10.0.0.5:2222')).toBe(fp);
    expect(() => parseKnownHosts('example.com=md5:abc')).toThrow();
  });
});

describe('network policy', () => {
  it('detects private ranges', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) expect(isPrivateAddress(ip)).toBe(false);
  });

  it('blocks private targets and enforces the allowlist when configured', async () => {
    await expect(resolveTarget('127.0.0.1', { blockPrivateNetworks: true, allowedHosts: [] })).rejects.toMatchObject({ code: 'HOST_BLOCKED' });
    await expect(resolveTarget('127.0.0.1', { blockPrivateNetworks: false, allowedHosts: [] })).resolves.toBe('127.0.0.1');
    await expect(resolveTarget('bad host!', { blockPrivateNetworks: false, allowedHosts: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(resolveTarget('evil.test', { blockPrivateNetworks: false, allowedHosts: ['*.example.com'] })).rejects.toMatchObject({ code: 'HOST_BLOCKED' });
  });
});
