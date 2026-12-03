# Deploying DualSFTP

This guide assumes a Linux host with Nginx, Node.js 20.11 or later, and a domain with a TLS certificate. It uses `sftp.example.com` as the example domain.

## 1. Build

```bash
git clone <your repo> /opt/dualsftp && cd /opt/dualsftp
npm ci
npm run build
npm test            # optional, but recommended on the target host
```

Copy the built client to the directory Nginx serves:

```bash
sudo mkdir -p /var/www/dualsftp
sudo rsync -a --delete client/dist/ /var/www/dualsftp/
```

## 2. Configure the backend

```bash
cp server/.env.example server/.env
```

Set at least:

```
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
CLIENT_ORIGIN=https://sftp.example.com
TRUST_PROXY=1
BLOCK_PRIVATE_NETWORKS=true
```

Then decide how host keys are handled:

- **Known fleet:** list each server in `KNOWN_HOST_FINGERPRINTS` (for example `files.example.com:22=SHA256:...`) and set `STRICT_HOST_KEY_CHECKING=true`. Users can't approve unknown keys.
- **Open use:** leave strict mode off. Users see each unknown fingerprint and must approve it before credentials are sent. Approvals last only for that browser session.

To read a server's fingerprint from a trusted machine:

```bash
ssh-keyscan -t ed25519 files.example.com | ssh-keygen -lf -
```

## 3. Run the backend as a service

Example systemd unit, `/etc/systemd/system/dualsftp.service`:

```ini
[Unit]
Description=DualSFTP backend
After=network-online.target

[Service]
Type=simple
User=dualsftp
WorkingDirectory=/opt/dualsftp/server
ExecStart=/usr/bin/node dist/server.js
Restart=on-failure
Environment=NODE_ENV=production
# The backend writes nothing to disk; make that a guarantee.
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
ReadOnlyPaths=/opt/dualsftp

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --no-create-home dualsftp
sudo systemctl daemon-reload
sudo systemctl enable --now dualsftp
journalctl -u dualsftp -f
```

Logs are JSON lines. They never contain passwords, keys, passphrases, file contents or session tokens. They include event names, session IDs, the pane (A or B) and error codes.

## 4. Nginx

```bash
sudo cp nginx/dualsftp.conf /etc/nginx/sites-available/dualsftp.conf
sudo ln -s /etc/nginx/sites-available/dualsftp.conf /etc/nginx/sites-enabled/
# edit server_name and certificate paths, then:
sudo nginx -t && sudo systemctl reload nginx
```

The provided configuration:

- redirects HTTP to HTTPS and allows TLS 1.2 and 1.3 only;
- serves the client with `no-store` on HTML and long caching on hashed assets;
- proxies `/socket.io/` with WebSocket upgrade and a 1-hour read timeout;
- proxies `/api/` with `proxy_request_buffering off`, `proxy_buffering off` and `proxy_max_temp_file_size 0`, so uploads and downloads are not spooled to Nginx's temp directory;
- logs paths without query strings, because query strings carry folder and file names.

Keep `client_max_body_size` in step with `MAX_UPLOAD_BYTES`.

## 5. Check it

```bash
curl -s https://sftp.example.com/api/health      # {"ok":true}
```

Then open the site, connect to a server and run a small transfer.

## Operations notes

- **Restarts end every session.** Sessions and transfers live in memory, so deploy during quiet periods.
- **Scaling.** Run one instance per host. If you run several behind a load balancer, you need sticky sessions keyed on the Socket.io connection, and uploads must reach the same instance as the socket.
- **Resources.** Each active transfer holds a few 64 KB buffers per stream. Memory use scales with concurrent transfers (`MAX_CONCURRENT_TRANSFERS` per session) rather than with file size.
- **Without Nginx.** You can set `TLS_CERT_FILE`, `TLS_KEY_FILE` and `STATIC_DIR=../client/dist` to let Node serve HTTPS and the client directly. Nginx is still recommended.
