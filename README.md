# DualSFTP

A browser-based, dual-pane SFTP client. Connect to two servers at once, browse both, and copy files and folders from one to the other. File content streams from server A through the DualSFTP backend to server B in memory. It is never written to disk, and nothing about your connections is stored.

Phase 1 has no database and no accounts. Every session lives in the backend's memory and disappears when you disconnect, close the tab or stay idle for 15 minutes.

## Features

- Two independent SFTP connections. Each uses a password, or a PEM/OpenSSH private key with an optional passphrase.
- Host-key verification. Unknown keys are shown with their SHA256 fingerprint for approval, or can be pinned per host, or rejected outright in strict mode.
- File explorer for each pane: breadcrumbs, filter, sort, multi-select (click, Ctrl/Cmd and Shift), a context menu and keyboard shortcuts (Enter, Delete, F2, arrow keys).
- File operations: create folder, rename, delete (recursive delete asks for confirmation first), properties, and chmod with checkboxes or numeric entry, optionally recursive.
- Upload from your computer and download to it. Both stream through the backend without temporary files.
- Server-to-server transfers:
  - Streaming with backpressure, for files and whole folder trees.
  - Conflict handling: skip, overwrite, rename or fail.
  - Permissions: preserve the source's, use the destination default, or set custom.
  - Each transfer can be cancelled. Partial destination files are removed on cancel or failure.
- Real-time progress over Socket.io: bytes, files, speed and ETA, plus toasts when a transfer finishes.
- Dark (default) and light themes. Responsive layout: side by side on wide screens, tabs on phones.

## Requirements

- Node.js 20.11 or later
- npm 10 or later

## Local development

```bash
npm install
npm run dev                  # backend on :4000, client on http://localhost:5173
```

You don't need real servers to try it. A second terminal can start two throwaway in-memory SFTP servers with sample files:

```bash
npm run demo:sftp -w server
```

Both demo servers accept user `demo` with password `demo`. The command prints their ports and host-key fingerprints, which are new on every run. The sample data includes a 64 MB video and about 39 MB of backups, so transfer progress is visible.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Backend (tsx watch) and Vite dev server together |
| `npm run build` | Compiles the backend to `server/dist` and the client to `client/dist` |
| `npm start` | Runs the compiled backend |
| `npm test` | Backend unit, integration and storage-audit tests, then client tests |
| `npm run typecheck` | TypeScript checks for both workspaces |

The backend integration tests run real SFTP sessions against an in-memory SSH server (`server/test/helpers/memory-sftp-server.ts`). They cover authentication, host keys, file operations, uploads, downloads, transfers, cancellation, dropped connections and session cleanup.

## Configuration

All settings are environment variables. They are documented in [server/.env.example](server/.env.example). The ones that matter most in production:

| Variable | Purpose |
| --- | --- |
| `CLIENT_ORIGIN` | Exact browser origin(s) allowed to use the API and socket |
| `TRUST_PROXY` | `1` behind Nginx, so rate limits see the client's IP |
| `KNOWN_HOST_FINGERPRINTS` / `STRICT_HOST_KEY_CHECKING` | Pin host keys instead of asking users |
| `BLOCK_PRIVATE_NETWORKS` / `ALLOWED_HOSTS` | Limit which hosts the backend will dial |
| `SESSION_IDLE_TIMEOUT_MS` | Idle session lifetime (default 15 minutes) |
| `MAX_UPLOAD_BYTES` | Upload size cap (keep Nginx `client_max_body_size` in step) |

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In short: build, run the backend on 127.0.0.1:4000 under a process manager, and put Nginx in front using [nginx/dualsftp.conf](nginx/dualsftp.conf). Nginx terminates TLS, serves `client/dist` and proxies `/api` and `/socket.io` with buffering turned off.

## Security

See [docs/SECURITY.md](docs/SECURITY.md) for the security model and its limits. In summary:

- Credentials are used once to open the SSH connection and are not retained afterwards. They are never logged.
- Nothing is stored in a database, cookie, localStorage, sessionStorage or IndexedDB.
- The backend writes no temporary files.

DualSFTP lowers risk; it does not remove it. Treat the backend host as trusted, because it handles your credentials and file contents in memory while it works.

## Known limitations

- **No automatic reconnection.** Credentials aren't kept, so if the browser loses its socket, or the backend restarts, the session ends and you sign in again. Transfers that were running are cancelled.
- **Downloads are file by file.** Downloading a folder to your computer isn't supported; transfer it to another server instead, or download its files one at a time.
- **Symlinks** are listed and can be followed when browsing, but are skipped during recursive transfers and recursive chmod.
- **Ownership** (uid and gid) is not copied between servers; permissions are, according to the policy you choose.
- **One backend instance.** Sessions live in one process's memory, so horizontal scaling needs sticky sessions, and a restart ends every session.
- Transfer speed is limited by the slower of the two links to the backend, because data passes through it.

## Project layout

```
server/   Express + Socket.io + ssh2 backend (TypeScript)
  src/config      environment parsing
  src/sessions    in-memory sessions and idle sweeper
  src/sftp        SFTP connection wrapper, walker, file operations
  src/transfers   server-to-server transfer engine
  src/socket      Socket.io handlers and payload schemas
  src/routes      streaming upload and download routes
  test/           unit, integration and storage-audit tests
client/   React + Vite + Tailwind + shadcn/ui front end
nginx/    reverse-proxy configuration
docs/     deployment and security notes
```

## Credits and licences

- UI components are adapted from [shadcn/ui](https://github.com/shadcn-ui/ui) (MIT).
- The `StatusMark` and `CountUp` components come from [React Bits](https://github.com/DavidHDev/react-bits). React Bits is licensed **MIT + Commons Clause**, which restricts *selling* the components themselves. Check that this fits your use before redistributing DualSFTP commercially.
- Icons: [Lucide](https://lucide.dev) (ISC).
