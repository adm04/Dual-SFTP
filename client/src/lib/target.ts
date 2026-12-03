export interface ParsedTarget {
  host: string;
  username?: string;
  port?: string;
}

/**
 * Split what people paste into the host field — `user@host`, `user@host:2222`,
 * `sftp://user@host:22/path`, `[2001:db8::1]:22` — into separate form fields.
 * A bare IPv6 address (several colons, no brackets) is left as the host.
 */
export function parseTarget(raw: string): ParsedTarget {
  let rest = raw.trim().replace(/^(sftp|ssh|scp):\/\//i, '');
  const slash = rest.indexOf('/');
  if (slash > 0) rest = rest.slice(0, slash);

  let username: string | undefined;
  const at = rest.lastIndexOf('@');
  if (at >= 0) {
    username = rest.slice(0, at) || undefined;
    rest = rest.slice(at + 1);
  }

  let port: string | undefined;
  const bracketed = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(rest);
  if (bracketed) {
    rest = bracketed[1]!;
    port = bracketed[2];
  } else {
    const hostPort = /^([^:]+):(\d{1,5})$/.exec(rest);
    if (hostPort) {
      rest = hostPort[1]!;
      port = hostPort[2];
    }
  }

  return { host: rest, ...(username ? { username } : {}), ...(port ? { port } : {}) };
}
