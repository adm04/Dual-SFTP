import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from '../utils/errors.js';

const HOSTNAME_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.?$/i;

const privateRanges = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
] as const) {
  privateRanges.addSubnet(addr, prefix, 'ipv4');
}
for (const [addr, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  privateRanges.addSubnet(addr, prefix, 'ipv6');
}

export function isPrivateAddress(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1]) return privateRanges.check(mapped[1], 'ipv4');
  const family = net.isIP(ip);
  if (family === 4) return privateRanges.check(ip, 'ipv4');
  if (family === 6) return privateRanges.check(ip, 'ipv6');
  return true;
}

function matchesAllowlist(host: string, allowed: string[]): boolean {
  if (allowed.length === 0) return true;
  const h = host.toLowerCase().replace(/\.$/, '');
  return allowed.some((pattern) => {
    if (pattern.startsWith('*.')) return h.endsWith(pattern.slice(1)) && h.length > pattern.length - 1;
    return h === pattern;
  });
}

export interface NetworkPolicy {
  blockPrivateNetworks: boolean;
  allowedHosts: string[];
}

/**
 * Validate a user-supplied host and resolve it once. The SSH client then connects to
 * the resolved address, so a DNS answer cannot change between the check and the connect.
 */
export async function resolveTarget(host: string, policy: NetworkPolicy): Promise<string> {
  const trimmed = host.trim();
  const isIp = net.isIP(trimmed) !== 0;
  if (!isIp && !HOSTNAME_RE.test(trimmed)) {
    throw new AppError('INVALID_INPUT', 'Enter a valid host name or IP address.');
  }
  if (!matchesAllowlist(trimmed, policy.allowedHosts)) {
    throw new AppError('HOST_BLOCKED', 'This host is not on the server allowlist.');
  }
  let address = trimmed;
  if (!isIp) {
    try {
      const result = await dns.lookup(trimmed, { verbatim: true });
      address = result.address;
    } catch {
      throw new AppError('HOST_NOT_FOUND', 'The host name could not be resolved.');
    }
  }
  if (policy.blockPrivateNetworks && isPrivateAddress(address)) {
    throw new AppError('HOST_BLOCKED', 'Connections to private or local network addresses are disabled on this server.');
  }
  return address;
}
