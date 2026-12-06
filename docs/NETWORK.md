# Network access (LAN)

GitDeck binds to **127.0.0.1** by default: only the machine that runs the server
can open the UI. This guide shows how to expose it to other devices on your local
network — phones, tablets, a second laptop — and how to do that safely.

> Short version: run the server (or the SEA binary) with `HOST=0.0.0.0` and, when
> the network is not fully trusted, `GITDECK_TOKEN=<something long and random>`.

---

## 1. How it fits together

| Mode | Who serves the UI | Requests from another device |
| --- | --- | --- |
| **Production / SEA binary** | the GitDeck server, same origin as `/api` | `http://<lan-ip>:4319` — no CORS involved |
| **Dev (`pnpm dev`)** | Vite on `:5188`, proxying `/api` to `:4319` | `http://<lan-ip>:5188` — CORS + Vite host opt-in needed |

So in the normal (built) setup there is **only one port to expose**, and the API
and UI share an origin.

---

## 2. Enable LAN listening

```bash
# Linux / macOS
HOST=0.0.0.0 PORT=4319 GITDECK_TOKEN="$(openssl rand -hex 24)" ./gitdeck

# Windows PowerShell
$env:HOST='0.0.0.0'; $env:PORT='4319'; $env:GITDECK_TOKEN=<random-hex>; .\gitdeck.exe
```

On startup the server logs the URLs it is reachable on, for example:

```
GitDeck server listening host=0.0.0.0 port=4319 network=true auth=token
  - http://127.0.0.1:4319
  - http://192.168.1.42:4319
```

Open the `192.168.*` (or `10.*`, `172.16–31.*`) URL on the other device.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address. `0.0.0.0` = all IPv4 interfaces, `::` = all IPv6+IPv4 |
| `PORT` | `4319` | HTTP port |
| `GITDECK_TOKEN` | *(unset)* | Optional access token; when set, every `/api` request must send it |
| `CORS_ORIGIN` | `http://127.0.0.1:5188,http://localhost:5188` | Dev-only origin allowlist; `*` allows any origin |
| `VITE_HOST` | `127.0.0.1` | Vite dev server bind address (`0.0.0.0` to expose the dev UI) |
| `VITE_API_TARGET` | `http://127.0.0.1:4319` | Where the Vite dev proxy sends `/api` |
| `VITE_PORT` | `5188` | Vite dev server port |

---

## 3. Access token (recommended for anything but a trusted LAN)

Set `GITDECK_TOKEN` to any long random string. Then:

* every `/api/*` request must send `Authorization: Bearer <token>` (or
  `x-gitdeck-token: <token>`), otherwise the server answers `401 UNAUTHORIZED`;
* the web UI detects the `401` and shows an **access token** dialog — paste the
  token once and it is stored in this browser's `localStorage`;
* you can also share a ready-to-open link: `http://192.168.1.42:4319/?token=<token>`
  — the app reads it, stores it and strips it from the address bar;
* static assets (the SPA bundle) stay public so the login prompt can render.

Rotate the token by restarting the server with a new value; existing browsers will
get a `401` and the dialog again.

> The token is sent in plaintext over HTTP. On a LAN that is usually acceptable;
> for anything beyond it, terminate TLS in front of GitDeck with a reverse proxy
> (Caddy, nginx, Traefik) and keep the token as a second factor.

---

## 4. Firewall

Windows (PowerShell, run as Administrator):

```powershell
New-NetFirewallRule -DisplayName "GitDeck" -Direction Inbound -Protocol TCP `
  -LocalPort 4319 -Action Allow -Profile Private
```

Linux with `ufw`:

```bash
sudo ufw allow from 192.168.0.0/16 to any port 4319 proto tcp
```

Prefer the **Private/trusted** network profile; do not create a public-profile
rule unless you really mean to expose it to the internet.

---

## 5. Dev mode over the LAN

```bash
# terminal 1 — API on the LAN, permissive CORS for the Vite origin
HOST=0.0.0.0 CORS_ORIGIN='*' pnpm --filter @gitdeck/server dev

# terminal 2 — Vite dev server on the LAN
VITE_HOST=0.0.0.0 VITE_API_TARGET=http://127.0.0.1:4319 pnpm --filter @gitdeck/web dev
```

Open `http://<lan-ip>:5188` from the other device. `CORS_ORIGIN='*'` is only
sensible for local development; use the explicit origin list (e.g.
`http://192.168.1.42:5188`) when the network is shared.

---

## 6. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Connection refused from another device | Server still bound to `127.0.0.1`; check the startup log (`host=0.0.0.0`) |
| Connection times out | Host firewall blocking the port — add the inbound rule above |
| UI loads but API calls fail with `401` | `GITDECK_TOKEN` is set; enter the token in the dialog |
| UI loads but API calls fail with CORS error | Only happens in dev mode: add the dev origin to `CORS_ORIGIN` |
| Wrong IP shown | Pick the address of the interface that is on the same subnet as the client; VPN/virtual adapters add extra addresses |
| Works on one device only | Client on a different VLAN/guest network — guest Wi-Fi often isolates clients |

---

## 7. Security model recap

* The server is an **authenticated-by-default-nothing** local tool: it can run
  `git` commands (including destructive ones like reset/push) in every repository
  you opened. Treat LAN exposure as giving those rights to the network.
* Always set `GITDECK_TOKEN` when `HOST` is not loopback.
* Repository ids stay opaque and are resolved through the server-side registry —
  a client cannot point the server at an arbitrary path.
* All Git invocations use argument arrays with `shell: false`; zod validates refs,
  paths and query parameters.
