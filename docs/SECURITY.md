# DualSFTP security model

This document describes what DualSFTP does to protect credentials and data, and where its protections end. No system is perfectly secure; this one is designed to keep as little as possible for as short a time as possible.

## What is stored, and where

| Data | Browser | Backend | Disk |
| --- | --- | --- | --- |
| Passwords, private keys, passphrases | Form state in page memory until you connect | Passed to ssh2 for the handshake, then dropped | Never |
| Connection details (host, port, user) | Page memory | Session memory until disconnect | Never |
| Session token | Page memory | Session memory | Never |
| Accepted host keys | — | Session memory | Never |
| File contents | Only for your own uploads and downloads | 64 KB stream buffers in flight | Never |
| Theme choice | Page memory | — | Never |

DualSFTP uses no database, cookies, localStorage, sessionStorage, IndexedDB, Cache Storage or service worker. The backend writes no temporary files and does not use `/tmp`. Two automated checks back this up:

- `server/test/storage-audit.test.ts` scans the backend source for disk writes, databases and cookies, and checks at runtime that no transferred content or password appears in the temp directory or working directory.
- `client/src/app.test.tsx` scans the client source for browser storage APIs.

## Sessions

- A session is created when the browser's Socket.io connection opens. It is keyed by that connection, not by anything the client sends.
- Uploads authenticate with a random 256-bit token, which is sent in a header and never in a URL.
- Downloads use single-use tickets that expire after 60 seconds.
- A session ends, closing both SFTP connections and cancelling its transfers, when any of these happens:
  - the socket disconnects;
  - the user ends the session;
  - it has been idle for 15 minutes (configurable).

  Cleanup runs at most once, whichever of these comes first.
- Because credentials are discarded after connecting, a lost connection cannot be re-established silently. The user must sign in again.

## SSH host keys

Every connection verifies the server's host key, in this order:

1. A fingerprint the user typed into the connection form.
2. Fingerprints pinned in `KNOWN_HOST_FINGERPRINTS`.
3. Keys the user already approved in this session.
4. If `STRICT_HOST_KEY_CHECKING=true`, anything else is rejected.
5. Otherwise the user is shown the SHA256 fingerprint and must approve it. No credentials are sent until they do. Unanswered prompts time out and are rejected.

Verification cannot be turned off. On public deployments, pinning fingerprints or using strict mode is strongly recommended. Approving an unknown key on first use is vulnerable to an attacker who is already in the network path at that moment.

## Network and transport

- TLS is expected in front of the backend (Nginx config provided), with HSTS in production.
- Helmet sets a strict Content Security Policy, `frame-ancestors 'none'`, `no-referrer` and related headers. API responses are `Cache-Control: no-store`.
- CORS and Socket.io accept only the origins listed in `CLIENT_ORIGIN`.
- Rate limits:
  - HTTP: 300 requests per minute per IP;
  - Socket.io: 120 events per 10 seconds per connection;
  - sessions: at most 10 per IP, configurable.
- **SSRF controls.** The backend resolves the target host once and dials that address. `BLOCK_PRIVATE_NETWORKS=true` refuses loopback, private, link-local and CGNAT ranges. `ALLOWED_HOSTS` restricts targets to a list. Without these settings the backend will connect to any host a user names, including hosts on its own network.
- **Input checks.** Every socket payload is validated with zod. Remote paths are normalised and confined to the connection's root folder, and names are checked for path separators.

## Logging and errors

- The logger redacts any field whose name suggests a secret (password, key, token, passphrase, credential, ticket, content, body…).
- Handlers never log request payloads or file contents.
- Errors returned to the browser are mapped to fixed codes and messages; stack traces and raw library errors are not sent.

## Known limitations

- **Memory erasure.** JavaScript has no way to guarantee that secrets are wiped from physical memory. Strings are immutable, and the garbage collector decides when memory is reused, so a password may stay in the backend's or the browser's heap until it is overwritten. It can also reach swap or a crash dump if the operating system writes one. DualSFTP keeps references short-lived and never persists them, but cannot promise erasure. To reduce exposure:
  - disable swap or encrypt it;
  - disable core dumps for the service;
  - restrict who can attach a debugger to the process.
- **The backend sees everything.** File data passes through the backend unencrypted in memory, between the two SSH channels. Whoever controls the backend host can read credentials and data in transit. Deploy it only on infrastructure you trust.
- **The browser holds credentials briefly.** They sit in page memory while you type, and browser extensions with page access can read them. Use a clean browser profile for sensitive work.
- **No user accounts.** Phase 1 has no login of its own. Anyone who can reach the site can use the backend to connect to SFTP servers they hold credentials for. Put the site behind your own access control (VPN, SSO proxy, IP allowlist) if that matters for your deployment.
- **Trust on first use.** As noted above, approving an unknown host key is only as safe as the network at that moment.
- **Denial of service.** The rate limits are basic. Large deployments should add limits at the proxy or network layer.

## Reporting a problem

If you find a vulnerability, report it privately to the maintainers instead of opening a public issue.
