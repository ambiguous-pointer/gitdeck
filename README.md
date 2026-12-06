# GitDeck

> A production-grade, cross-platform **web Git GUI** — a GitKraken-style commit graph, first-class
> diffs and staging, every day Git operations, worktree discovery and a transparent command console.
> Built with a pnpm monorepo, Express + the real `git` CLI, and React.

GitDeck gives you the visual clarity of a desktop Git client **plus** the transparency of the CLI:
every action shows the exact `git` command it runs and the raw output it produced.

![GitDeck dark theme](docs/screenshots/gitdeck-dark.png)

| Light theme | Commit context menu |
| --- | --- |
| ![GitDeck light theme](docs/screenshots/gitdeck-light.png) | ![Commit context menu](docs/screenshots/gitdeck-context-menu.png) |

| Diff viewer | Worktree auto-scan | Settings & custom accent |
| --- | --- | --- |
| ![Diff viewer](docs/screenshots/gitdeck-diff.png) | ![Worktree scan](docs/screenshots/gitdeck-worktree-scan.png) | ![Settings](docs/screenshots/gitdeck-settings-zh.png) |

| Side-by-side diff | File tree |
| --- | --- |
| ![Side-by-side diff](docs/screenshots/gitdeck-diff-split.png) | ![File tree](docs/screenshots/gitdeck-diff-tree.png) |

## ✨ Features

### History & inspection
- **Commit graph** with continuous multi-lane SVG rendering: merge curves, branch convergence,
  stable lane colors, ref pills (local branches, remote branches, tags, HEAD).
- **Commit details** panel: author, dates, hash (copy), message, stats, changed files with
  per-file `+/-` counts and a click-through unified diff viewer.
- **Search & filter** commits by message/author/hash, toggle between current branch and all branches.
- **Context menus** for every ref: checkout, create/rename/delete branch, merge, rebase, push,
  cherry-pick, revert, reset, add tag, copy hash/name, set/unset upstream.
- **Command console**: searchable history of every Git command GitDeck executed, with stdout/stderr,
  exit code, duration and an advanced command runner.

### Working tree
- Stage / unstage / discard per file or in bulk, with confirmation for destructive actions.
- Staged / unstaged / untracked / conflict groups, merge-conflict resolution (keep ours/theirs).
- **File tree for every change list**: changed files are grouped into collapsible folders
  (working tree groups, diff sidebar, commit details) exactly like VS Code / GitKraken.
- Commit composer: amend, sign-off, commit & push, `Ctrl+Enter` shortcut.
- **Diff viewer with the two classic layouts** — side-by-side (split, left = old / right = new)
  and unified (single column) — switchable at any time and persisted locally.
  Works for working tree, index, commits and ranges; binary/image placeholders included.

### Repository operations
- Fetch, pull (merge / rebase / fast-forward-only), push (set upstream, force-with-lease, tags).
- Merge (`--no-ff`, squash), rebase (`--autostash`), cherry-pick, revert, reset (soft/mixed/hard).
- Tags (annotated + lightweight, push to remote), stashes (push/apply/pop/drop/view).
- Remotes: add, edit URLs, rename, remove, fetch and prune.
- Git config editor: user identity, `http.proxy` / `https.proxy`, local or global scope.
- **Worktree manager**: list, create, remove, prune, lock/unlock — plus automatic discovery of
  repositories **and linked worktrees** by scanning configured folders.

### Experience
- **Dark (default) and light themes** with AA-ish contrast, plus **fully custom accent color**
  (presets + color picker), persisted locally.
- **Chinese + English UI** switchable at runtime, persisted locally.
- Desktop-app density: resizable panels, keyboard navigation, command palette (`Ctrl/Cmd+K`),
  toasts, skeletons, empty states, zero layout jank.
- **Cross-platform**: Windows and Linux. No shell interpolation of user input, safe argument arrays,
  UTF-8, long paths, CRLF-safe.
- **LAN access**: run with `HOST=0.0.0.0` to open GitDeck from any device on your network;
  an optional `GITDECK_TOKEN` access token (bearer auth + token prompt in the UI) protects the API.

## 🚀 Quick start

Requirements: **Node.js ≥ 20.11**, **pnpm ≥ 10**, **git** on `PATH`.

```bash
pnpm install          # install workspace dependencies
pnpm seed             # create a realistic demo repo (.demo/gitdeck-demo + bare origin + worktree)
pnpm dev              # API on :4319, web app on http://127.0.0.1:5188
```

Open <http://127.0.0.1:5188>. The demo repository is discovered automatically; you can also use
**Scan for repositories** in the welcome screen or settings.

Production build:

```bash
pnpm build            # shared + server (tsup) + web (vite)
node apps/server/dist/index.js   # serves the built web app and the API from :4319
```

### Single-file binary (Node SEA)

GitDeck can be shipped as one self-contained executable (Node runtime + API +
embedded web UI). Build it on the target platform (Linux produces an ELF):

```bash
pnpm install
pnpm build:sea
./build/sea/gitdeck      # serves API + UI on :4319
```

The target machine still needs a `git` executable on PATH. See
[docs/SEA.md](docs/SEA.md) for options, size expectations and troubleshooting.

### Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address; `0.0.0.0` exposes the UI/API on the LAN |
| `PORT` | `4319` | API / production web port |
| `GITDECK_TOKEN` | *(unset)* | Optional access token; when set, `/api/*` requires `Authorization: Bearer <token>` |
| `GITDECK_HOME` | `<repo>/.gitdeck` or `~/.gitdeck` | Data directory (`repos.json`, `settings.json`) |
| `GIT_BIN` | `git` | Path to the git executable |
| `CORS_ORIGIN` | `http://127.0.0.1:5188,...` | Allowed web origins (comma separated); `*` for dev only |
| `COMMAND_TIMEOUT_MS` | `120000` | Hard timeout for a single git command |
| `LOG_LEVEL` | `info` | pino log level |
| `VITE_HOST` / `VITE_API_TARGET` / `VITE_PORT` | `127.0.0.1` / `http://127.0.0.1:4319` / `5188` | Vite dev server (LAN dev) |

### LAN access

By default GitDeck listens on loopback only. To open it from a phone, tablet or
another computer on your network:

```bash
HOST=0.0.0.0 GITDECK_TOKEN="$(openssl rand -hex 24)" ./gitdeck
# startup log prints the reachable URLs, e.g. http://192.168.1.42:4319
```

The web app asks for the token once and stores it in the browser; you can also
share `http://<lan-ip>:4319/?token=<token>`. Remember to allow the port in your
firewall (Private profile only). Full guide:
[docs/NETWORK.md](docs/NETWORK.md).

## 📦 Releases & CI/CD

Two GitHub Actions workflows ship the project:

- **CI** (`.github/workflows/ci.yml`) — on every push to `main` and every PR:
  install, strict typecheck, unit + API tests (92 tests against real git repos),
  production build, demo seed + REST smoke test, i18n audit.
- **Release** (`.github/workflows/release.yml`) — on `v*` tags (or manual
  dispatch): builds the **single-file Node SEA executables** on
  `ubuntu-latest` (linux-x64), `ubuntu-24.04-arm` (linux-arm64),
  `windows-latest` (windows-x64) and `macos-latest` (macos-arm64) via
  `pnpm build:sea`, then publishes a GitHub Release with
  `gitdeck-linux-x64`, `gitdeck-linux-arm64`, `gitdeck-windows-x64.exe`,
  `gitdeck-macos-arm64` and `SHA256SUMS.txt`.

```bash
git tag -a v0.3.0 -m "GitDeck v0.3.0"
git push origin v0.3.0     # -> Release workflow builds & publishes assets
```

## 🏗 Architecture

```
pnpm workspace
├── apps/web                React 18 · Vite 5 · Tailwind 3 · TanStack Query · zustand
│   └── src
│       ├── api/            typed fetch client + React Query hooks (single data layer)
│       ├── stores/         UI state (selection, dialogs, command log, filters)
│       ├── features/       shell · graph · changes · dialogs · console · settings · diff
│       ├── components/ui/  design system (buttons, modals, menus, toasts, …)
│       ├── i18n/           zh/en dictionaries + provider (t(key, fallback, params))
│       ├── styles/         semantic CSS tokens, dark/light palettes
│       └── theme/          runtime theme + custom accent engine
├── apps/server             Express 5 · pino · zod · git CLI
│   └── src
│       ├── git/            command runner, argument-safe git service, parsers
│       ├── routes/         REST endpoints (see docs/CONTRACTS.md)
│       ├── store/          repo registry + settings persistence
│       └── scan/           bounded filesystem discovery of repos/worktrees
└── packages/shared         types · zod request schemas · route builders · graph layout algorithm
```

Design decisions:

- **The API is the only way the web app touches Git.** The server owns a repository allowlist and
  validates every request body with zod shared schemas; no user input is ever interpolated into a
  shell string (`spawn` with argument arrays only).
- **One data layer.** All requests go through `apps/web/src/api/hooks.ts`; mutations invalidate the
  repository query namespace and append the executed command to the console.
- **Semantic theming.** Tailwind colors map to CSS variables (`--bg-surface`, `--fg-primary`,
  `--accent`, …), so dark/light/custom accent switch instantly with no rebuild. The commit graph has
  a dedicated `--graph-1..10` palette.
- **Graph layout is pure and tested.** `packages/shared/src/graph.ts` computes lanes, merges and
  convergence with a deterministic algorithm; the web app only renders.

The full REST contract and engineering conventions live in [`docs/CONTRACTS.md`](docs/CONTRACTS.md).

## 🧪 Quality

```bash
pnpm typecheck        # strict TypeScript across all packages
pnpm test             # vitest: graph layout + server integration tests
pnpm build            # production build of every package
pnpm check:i18n       # report missing translations / unused keys
pnpm smoke            # end-to-end REST API smoke test against a running server
```

- Server integration tests create real temporary git repositories (branches, merges, tags, stashes,
  worktrees) and exercise the API end-to-end.
- UI verified in Chrome (no console errors) in dark and light themes, Chinese and English.

## 🌱 Development workflow (git worktrees + agents)

GitDeck itself was built with parallel feature branches in git worktrees:

```
.worktrees/backend   feat/backend-engine   git engine + REST API + tests
.worktrees/core      feat/web-core         shell, commit graph, details, palette
.worktrees/actions   feat/web-actions      changes, diffs, dialogs, console
.worktrees/design    feat/design-system    UI kit, themes, i18n, settings
```

Each branch owns a disjoint set of files (documented in `docs/CONTRACTS.md`), so the branches merge
cleanly into `main`. Run `git worktree list` to see the layout; the app's own worktree panel can be
used to inspect the very worktrees it was developed in.

## 🔒 Security model

- Server binds `127.0.0.1` by default; CORS restricted to the web origin.
- Repository ids are opaque and resolved against a server-side allowlist — no arbitrary path from the
  client is executed against.
- All git invocations use argument arrays with `shell: false`; zod validates ref names, paths and
  scopes.
- The `exec` endpoint is constrained to an allowlisted set of git subcommands and is intended for
  experienced users; destructive UI actions require confirmation.

## 📄 License

Private / internal demo project. Third-party dependencies keep their respective licenses.
