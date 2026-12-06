/**
 * Server configuration resolved from environment variables with sensible
 * defaults for both development (inside the pnpm monorepo) and production
 * (standalone `node dist/index.js`).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSeaBinary, readSeaAssetText } from './sea-assets';

/** True when the server runs from a Node SEA binary (`pnpm build:sea`). */
const seaMode = isSeaBinary();

function findMonorepoRoot(): string | null {
  if (seaMode) return null;
  // `__dirname` is apps/server/src or apps/server/dist — three levels up is the repo root.
  const fromDirname = path.resolve(__dirname, '../../..');
  const candidates = [process.cwd(), fromDirname];
  for (const start of candidates) {
    let current = path.resolve(start);
    for (;;) {
      try {
        if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) return current;
      } catch {
        // ignore unreadable candidates
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  return null;
}

const monorepoRoot = findMonorepoRoot();

function readAppVersion(): string {
  if (seaMode) {
    // The build script embeds the root package.json as `app/package.json`.
    const embedded = readSeaAssetText('app/package.json');
    if (embedded) {
      try {
        const parsed = JSON.parse(embedded) as { version?: string };
        if (parsed.version) return parsed.version;
      } catch {
        // fall through to the default below
      }
    }
    return '0.1.0';
  }
  const candidates = [
    path.resolve(__dirname, '../../package.json'),
    path.resolve(monorepoRoot ?? process.cwd(), 'package.json'),
  ];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { version?: string };
      if (parsed.version) return parsed.version;
    } catch {
      // keep looking
    }
  }
  return '0.1.0';
}

const demoRepoPath = monorepoRoot ? path.join(monorepoRoot, '.demo', 'gitdeck-demo') : null;
const envDataDir = process.env.GITDECK_HOME;

/** Bind address used when `HOST` is unset/blank; loopback-only, the safe default. */
const DEFAULT_HOST = '127.0.0.1';
/** Port used when `PORT` is unset/invalid. */
const DEFAULT_PORT = 4319;

/**
 * Resolve the bind address: `HOST`, trimmed, falling back to loopback.
 * `0.0.0.0` / `::` opt into network exposure.
 */
function readHost(): string {
  const raw = process.env.HOST?.trim();
  return raw ? raw : DEFAULT_HOST;
}

/** True for `127.0.0.0/8`, `::1` and `localhost` (the addresses that never leave the machine). */
export function isLoopbackHost(host: string): boolean {
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (normalized === 'localhost' || normalized.endsWith('.localhost')) return true;
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;
  return normalized.startsWith('127.');
}

/** Parse `PORT`, requiring an integer in 1..65535; anything else falls back to {@link DEFAULT_PORT}. */
export function parsePort(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return DEFAULT_PORT;
  const port = Number.parseInt(trimmed, 10);
  return port >= 1 && port <= 65535 ? port : DEFAULT_PORT;
}

/**
 * The optional access token that protects `/api/*`.
 *
 * `GITDECK_TOKEN` is the documented name; `AUTH_TOKEN` is accepted as an alias.
 * Values are trimmed and a blank value means "no auth".
 */
function readAccessToken(): string | null {
  const raw = process.env.GITDECK_TOKEN ?? process.env.AUTH_TOKEN;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Enumerate every non-internal IPv4 address as a browsable URL for `port`.
 *
 * These are the addresses other devices on the LAN can use once the server
 * binds to `0.0.0.0` (or the machine's LAN address). Returns an empty array when
 * the machine has no non-internal IPv4 interface.
 */
export function lanUrls(port: number): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      // Node >=18 reports `family` as the string 'IPv4'; older versions used 4.
      if (String(entry.family) !== 'IPv4' || entry.internal) continue;
      if (seen.has(entry.address)) continue;
      seen.add(entry.address);
      urls.push(`http://${entry.address}:${port}`);
    }
  }
  return urls;
}

const host = readHost();

export interface ServerConfig {
  host: string;
  port: number;
  /** True when `host` is not a loopback address, i.e. the server may be reachable over the LAN. */
  networkMode: boolean;
  /** Optional access token required by every `/api/*` route (`GITDECK_TOKEN`, alias `AUTH_TOKEN`). */
  accessToken: string | null;
  logLevel: string;
  corsOrigins: string[];
  gitPath: string;
  commandTimeoutMs: number;
  dataDir: string;
  monorepoRoot: string | null;
  demoRepoPath: string | null;
  webDist: string | null;
  appVersion: string;
  maxOutputBytes: number;
  /** Running from a single-file Node SEA executable. */
  seaMode: boolean;
  /** Directory containing the executable (SEA builds use it as a hint for logs). */
  executableDir: string;
}

export const config: ServerConfig = {
  host,
  port: parsePort(process.env.PORT),
  networkMode: !isLoopbackHost(host),
  accessToken: readAccessToken(),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5188,http://localhost:5188')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  gitPath: process.env.GIT_BIN ?? 'git',
  commandTimeoutMs: Number.parseInt(process.env.COMMAND_TIMEOUT_MS ?? '120000', 10),
  dataDir: envDataDir
    ? path.resolve(envDataDir)
    : monorepoRoot
      ? path.join(monorepoRoot, '.gitdeck')
      : path.join(os.homedir(), '.gitdeck'),
  monorepoRoot,
  demoRepoPath,
  webDist: seaMode
    ? null
    : (process.env.GITDECK_WEB_DIST ??
      (monorepoRoot ? path.join(monorepoRoot, 'apps', 'web', 'dist') : null)),
  appVersion: readAppVersion(),
  maxOutputBytes: 2 * 1024 * 1024,
  seaMode,
  executableDir: path.dirname(process.execPath),
};

export function ensureDataDir(): void {
  fs.mkdirSync(config.dataDir, { recursive: true });
}
