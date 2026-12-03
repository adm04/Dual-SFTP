<div align="center">

<img src="client/public/favicon.svg" alt="DualSFTP Logo" width="76" height="76" />

# DualSFTP

**A modern, zero-persistence, browser-based dual-pane SFTP client with direct in-memory server-to-server streaming.**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.11-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Socket.io](https://img.shields.io/badge/Socket.io-4.8-010101?style=for-the-badge&logo=socketdotio&logoColor=white)](https://socket.io/)
[![Zero Disk](https://img.shields.io/badge/Storage-Zero_Disk_%2F_In--Memory-4d8dff?style=for-the-badge&logo=shield&logoColor=white)](docs/SECURITY.md)

[![GitHub repo](https://img.shields.io/badge/GitHub-adm04%2FDual--SFTP-181717?style=flat-square&logo=github)](https://github.com/adm04/Dual-SFTP)
[![Stars](https://img.shields.io/github/stars/adm04/Dual-SFTP?style=flat-square&color=f59e0b)](https://github.com/adm04/Dual-SFTP/stargazers)
[![Issues](https://img.shields.io/github/issues/adm04/Dual-SFTP?style=flat-square&color=ef4444)](https://github.com/adm04/Dual-SFTP/issues)
[![Last Commit](https://img.shields.io/github/last-commit/adm04/Dual-SFTP?style=flat-square&color=22c55e)](https://github.com/adm04/Dual-SFTP/commits/main)

<p>
  <a href="#-overview">Overview</a> •
  <a href="#-features">Features</a> •
  <a href="#%EF%B8%8F-architecture">Architecture</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#%EF%B8%8F-configuration">Configuration</a> •
  <a href="#-security-model">Security</a> •
  <a href="#-deployment">Deployment</a>
</p>

</div>

---

## 📖 Overview

**DualSFTP** lets you connect to two independent SSH/SFTP servers simultaneously inside a clean, responsive web workspace, browse both filesystems side by side, and transfer files or entire directory trees directly from **Server A** to **Server B**.

Instead of downloading files to your computer and re-uploading them, DualSFTP pipes SFTP streams directly from source to destination **in memory** inside the backend with backpressure control.

> [!IMPORTANT]
> **Ephemeral by design (Phase 1):** There is **no database**, **no user accounts**, **no cookies**, and **no browser storage** (`localStorage`, `sessionStorage`, or `IndexedDB`). Every session lives strictly in backend memory and vanishes the moment you disconnect, close the tab, or remain idle for 15 minutes.

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 Dual SFTP Connections &amp; Trust</h3>
      <ul>
        <li>🔌 <strong>Two Independent Panes (A &amp; B):</strong> Connect to any two SFTP hosts at once.</li>
        <li>🔑 <strong>Flexible Auth:</strong> Password authentication or PEM / OpenSSH private keys (with optional passphrase).</li>
        <li>🛡️ <strong>Host-Key Verification:</strong> Inspect unknown <code>SHA256</code> fingerprints before credentials are sent, pin keys via env, or enforce strict mode.</li>
        <li>🌐 <strong>SSRF Guardrails:</strong> Optional blocking of loopback, private, and link-local networks plus hostname allowlists.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🗂️ Rich Dual-Pane Explorer</h3>
      <ul>
        <li>🧭 <strong>Fast Navigation:</strong> Interactive path breadcrumbs, live filename filter, and sortable columns.</li>
        <li>🖱️ <strong>Multi-Select &amp; Shortcuts:</strong> Click, <code>Ctrl/Cmd</code>, and <code>Shift</code> selection; context menu; <code>Enter</code>, <code>Delete</code>, <code>F2</code>, and arrow-key navigation.</li>
        <li>🛠️ <strong>Full File Operations:</strong> Create folder, rename, recursive delete confirmation, file properties, and <code>chmod</code> (checkboxes or octal, with recursive option).</li>
        <li>🌓 <strong>Adaptive UI:</strong> Dark (default) and light themes; side-by-side panes on desktop and tabbed panes on mobile.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ Server-to-Server Streaming</h3>
      <ul>
        <li>🚀 <strong>In-Memory Pipelining:</strong> Streams files &amp; whole folder trees with backpressure using 64 KB buffers—never touches disk.</li>
        <li>⚖️ <strong>Conflict Policies:</strong> Choose <code>skip</code>, <code>overwrite</code>, <code>rename</code>, or <code>fail</code>.</li>
        <li>🔒 <strong>Permission Policies:</strong> Preserve source permissions, use destination defaults, or apply custom modes.</li>
        <li>🛑 <strong>Safe Cancellation:</strong> Cancel active transfers anytime; partial destination files are automatically cleaned up on cancel or error.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📡 Browser Transfers &amp; Telemetry</h3>
      <ul>
        <li>📤 <strong>Streaming Uploads:</strong> Upload from your computer straight to the remote server using 256-bit header auth tokens.</li>
        <li>📥 <strong>Ticketed Downloads:</strong> Stream files to your browser via single-use 60-second download tickets.</li>
        <li>📊 <strong>Real-Time Progress:</strong> Live Socket.io updates for bytes, file counts, throughput speed, and ETA.</li>
        <li>🔔 <strong>Instant Feedback:</strong> Non-intrusive toast notifications on completion or failure.</li>
      </ul>
    </td>
  </tr>
</table>

---

## 🏗️ Architecture

```mermaid
flowchart LR
    Browser["🖥️ React 19 Client<br/>(Vite + Tailwind v4 + shadcn/ui)"]
    Nginx["🛡️ Nginx Reverse Proxy<br/>(TLS + Unbuffered /api & /socket.io)"]
    Backend["⚙️ Express + Socket.io + ssh2<br/>(In-Memory Sessions & 64 KB Streams)"]
    ServerA["🗄️ Remote Server A<br/>(SSH / SFTP)"]
    ServerB["🗄️ Remote Server B<br/>(SSH / SFTP)"]

    Browser <-->|"HTTPS + WSS"| Nginx
    Nginx <-->|"HTTP + Socket.io"| Backend
    Backend <-->|"SFTP Channel A"| ServerA
    Backend <-->|"SFTP Channel B"| ServerB
    ServerA -.->|"Direct Memory Stream<br/>(Zero Temp Files)" .-> ServerB
```

### 🧰 Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | ![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite_6-646CFF?style=flat-square&logo=vite&logoColor=white) ![Tailwind](https://img.shields.io/badge/Tailwind_CSS_v4-0F172A?style=flat-square&logo=tailwind-css&logoColor=38BDF8) ![Radix](https://img.shields.io/badge/Radix_UI_%2B_shadcn%2Fui-111114?style=flat-square) ![Lucide](https://img.shields.io/badge/Lucide_Icons-F56565?style=flat-square) ![Motion](https://img.shields.io/badge/Motion-0055FF?style=flat-square) |
| **Backend** | ![Node](https://img.shields.io/badge/Node.js_%E2%89%A520.11-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express_4-000000?style=flat-square&logo=express&logoColor=white) ![Socket.io](https://img.shields.io/badge/Socket.io_4.8-010101?style=flat-square&logo=socketdotio&logoColor=white) ![ssh2](https://img.shields.io/badge/ssh2-1.16-4B5563?style=flat-square) ![Zod](https://img.shields.io/badge/Zod-3E67B1?style=flat-square) ![Helmet](https://img.shields.io/badge/Helmet-1E293B?style=flat-square) |
| **Testing & Tooling** | ![TypeScript](https://img.shields.io/badge/TypeScript_5.7-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Vitest](https://img.shields.io/badge/Vitest_3-6E9F18?style=flat-square&logo=vitest&logoColor=white) ![Testing Library](https://img.shields.io/badge/Testing_Library-E33332?style=flat-square&logo=testinglibrary&logoColor=white) |

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** `20.11` or later
- **npm** `10` or later

### 1️⃣ Install & Run Locally

```bash
git clone https://github.com/adm04/Dual-SFTP.git
cd Dual-SFTP
npm install
npm run dev
```

- **Frontend:** `http://localhost:5173`
- **Backend API & Socket.io:** `http://localhost:4000`

### 2️⃣ Try It Without Real Servers (Built-in Demo SFTP) 🧪

No remote SSH servers handy? Start two throwaway in-memory SFTP servers preloaded with sample files in a second terminal:

```bash
npm run demo:sftp -w server
```

> [!TIP]
> Both demo servers accept username **`demo`** and password **`demo`**. The command prints their randomized ports and `SHA256` host-key fingerprints on every run. Sample data includes a **64 MB video** and **~39 MB of backups**, making transfer speed, backpressure, and ETA progress easy to observe.

---

## 🧪 Scripts & Testing

| Command | Description |
| --- | --- |
| `npm run dev` | Runs backend (`tsx watch`) and Vite dev server concurrently |
| `npm run build` | Compiles backend to `server/dist` and client to `client/dist` |
| `npm start` | Starts the compiled backend (`node dist/server.js`) |
| `npm test` | Runs backend unit, integration & storage-audit tests, then client tests |
| `npm run typecheck` | Runs TypeScript checks (`tsc --noEmit`) across both workspaces |

### Automated Verification Highlights
- **Real SFTP Integration Suite:** `server/test/sftp.integration.test.ts` spins up an in-memory SSH server ([memory-sftp-server.ts](server/test/helpers/memory-sftp-server.ts)) to verify auth, host keys, file operations, uploads, downloads, transfers, cancellation, dropped connections, and session cleanup.
- **Zero-Storage Audits:**
  - `server/test/storage-audit.test.ts` statically scans backend source for disk writes, databases, and cookies, and asserts at runtime that neither passwords nor file contents hit `/tmp` or the working directory.
  - `client/src/app.test.tsx` scans client code to ensure no browser storage APIs are used.

---

## ⚙️ Configuration

All backend settings are configured via environment variables (see [server/.env.example](server/.env.example)).

| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `CLIENT_ORIGIN` | `https://sftp.example.com` | Exact browser origin(s) permitted for CORS & Socket.io |
| `TRUST_PROXY` | `1` | Set to `1` behind Nginx so rate limits use the real client IP |
| `KNOWN_HOST_FINGERPRINTS` | `host:22=SHA256:...` | Comma-separated pinned SSH host-key fingerprints |
| `STRICT_HOST_KEY_CHECKING` | `false` | When `true`, rejects any host key not listed in `KNOWN_HOST_FINGERPRINTS` |
| `BLOCK_PRIVATE_NETWORKS` | `true` | Blocks loopback, private, link-local, and CGNAT targets (SSRF protection) |
| `ALLOWED_HOSTS` | *(empty)* | Optional comma-separated hostname/wildcard allowlist |
| `SESSION_IDLE_TIMEOUT_MS` | `900000` | Idle session lifetime in ms (15 minutes) |
| `MAX_CONCURRENT_TRANSFERS` | `2` | Maximum parallel transfers per session |
| `MAX_UPLOAD_BYTES` | `10737418240` | Max upload size (10 GiB; keep Nginx `client_max_body_size` aligned) |

<details>
<summary>📄 View full <code>server/.env.example</code> reference</summary>

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=4000

CLIENT_ORIGIN=https://sftp.example.com
TRUST_PROXY=1

TLS_CERT_FILE=
TLS_KEY_FILE=
# STATIC_DIR=../client/dist

SESSION_IDLE_TIMEOUT_MS=900000
SESSION_SWEEP_INTERVAL_MS=30000
MAX_SESSIONS_PER_IP=10

SSH_READY_TIMEOUT_MS=20000
HOST_KEY_PROMPT_TIMEOUT_MS=90000
STRICT_HOST_KEY_CHECKING=false
KNOWN_HOST_FINGERPRINTS=
BLOCK_PRIVATE_NETWORKS=true
ALLOWED_HOSTS=

MAX_CONCURRENT_TRANSFERS=2
MAX_UPLOAD_BYTES=10737418240
DOWNLOAD_TICKET_TTL_MS=60000

LOG_LEVEL=info
```

</details>

---

## 🛡️ Security Model

Read the complete security architecture and threat boundaries in **[docs/SECURITY.md](docs/SECURITY.md)**.

- 🔒 **Ephemeral Credentials:** Passwords, private keys, and passphrases are handed to `ssh2` once during handshake and immediately dropped—never persisted or logged.
- 🧹 **Secret Redaction:** Structured JSON logs automatically redact fields like `password`, `key`, `token`, `passphrase`, `credential`, `ticket`, `content`, and `body`.
- 🧱 **Hardened Transport:** Strict Helmet CSP (`frame-ancestors 'none'`, `no-referrer`), `Cache-Control: no-store` on API responses, Zod schema validation on all Socket.io payloads, path confinement, and HTTP/Socket/session rate limits.

> [!WARNING]
> DualSFTP minimizes persistence risk, but the backend handles credentials and unencrypted file streams in memory while active. Always deploy DualSFTP on infrastructure you trust and behind TLS.

---

## 🌐 Deployment

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for step-by-step Linux, systemd, and Nginx instructions.

1. Run `npm ci && npm run build` and serve `client/dist` via Nginx.
2. Run the Node backend on `127.0.0.1:4000` under `systemd` (with `ProtectSystem=strict`, `ProtectHome=true`, `PrivateTmp=true`).
3. Use **[nginx/dualsftp.conf](nginx/dualsftp.conf)** to terminate TLS, enable WebSocket upgrades for `/socket.io/`, and disable buffering (`proxy_buffering off`, `proxy_request_buffering off`) on `/api/`.

---

## ⚠️ Known Limitations

- 🔄 **No automatic reconnection:** Because credentials are discarded after handshake, a dropped socket or backend restart ends the session and cancels active transfers.
- 📁 **Single-file browser downloads:** Downloading entire folders to your local machine is not supported; transfer folders server-to-server or download individual files.
- 🔗 **Symlinks:** Symlinks appear in listings and can be followed when browsing, but are skipped during recursive transfers and recursive `chmod`.
- 👤 **File ownership:** `uid` and `gid` are not replicated across servers; permissions follow your selected policy.
- 🧩 **Single-process state:** Sessions reside in process memory; horizontal scaling requires sticky sessions.
- 🐢 **Throughput ceiling:** Server-to-server speed is bounded by the slower link between the backend and either remote server.

---

## 📁 Project Layout

```text
DualSFTP/
├── client/                  # React 19 + Vite + Tailwind v4 + shadcn/ui frontend
│   ├── public/              # Static assets & DualSFTP SVG icon
│   └── src/
│       ├── components/      # Connection forms, file explorer, dialogs, transfer queue, UI primitives
│       ├── contexts/        # Session, Theme, and Transfer React contexts
│       ├── hooks/           # Explorer & responsive media-query hooks
│       ├── lib/             # Formatting, permissions, path & target helpers + unit tests
│       └── services/        # REST upload/download client & Socket.io wrapper
├── server/                  # Express + Socket.io + ssh2 backend (TypeScript)
│   ├── scripts/             # Throwaway in-memory demo SFTP servers (demo:sftp)
│   ├── src/
│   │   ├── config/          # Environment parsing & validation
│   │   ├── routes/          # Streaming upload and ticketed download HTTP routes
│   │   ├── services/        # DNS resolution & SSRF network policy
│   │   ├── sessions/        # In-memory session store & idle sweeper
│   │   ├── sftp/            # ssh2 connection wrapper, directory walker & file ops
│   │   ├── socket/          # Socket.io event handlers & Zod payload schemas
│   │   ├── transfers/       # Server-to-server streaming engine with backpressure
│   │   └── utils/           # Redacting logger, path confinement, permissions & error mapping
│   └── test/                # Unit, SFTP integration & zero-storage audit tests
├── nginx/                   # Production reverse-proxy configuration (dualsftp.conf)
└── docs/                    # Deployment & security documentation
```

---

## 🙏 Credits & Licences

- **UI Components:** Adapted from [shadcn/ui](https://github.com/shadcn-ui/ui) (MIT).
- **Animated Components:** `StatusMark` and `CountUp` are adapted from [React Bits](https://github.com/DavidHDev/react-bits), which is licensed under **MIT + Commons Clause** (restricts selling the components themselves—please verify compatibility before commercial redistribution).
- **Icons:** [Lucide](https://lucide.dev) (ISC).
