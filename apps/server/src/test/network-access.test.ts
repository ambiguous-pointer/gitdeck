/**
 * LAN exposure + optional access-token authentication.
 *
 * Supertest talks to the Express handler directly, so no real socket is bound:
 * these tests are safe in CI and never expose anything on the network.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { config, lanUrls } from '../config';
import { cleanupTemps, mkTempDir } from './helpers';

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetModules();
  await cleanupTemps();
});

/** Build an isolated app (temp data dir) with an explicit token override. */
async function createAuthApp(accessToken?: string | null) {
  const dataDir = await mkTempDir('auth-data');
  return createApp({
    accessToken,
    dataDir,
    demoRepoPath: null,
    settings: { scanRoots: [], gitPath: 'git' },
  });
}

const expectedEnvelope = { error: { code: 'UNAUTHORIZED', message: expect.any(String) } };

describe('access-token authentication', () => {
  it('leaves the API open when no token is configured', async () => {
    const app = await createAuthApp(null);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    expect(health.headers['www-authenticate']).toBeUndefined();

    const repos = await request(app).get('/api/repos');
    expect(repos.status).toBe(200);
    expect(repos.body.repos).toEqual([]);
  });

  it('protects every /api/* route when a token is configured', async () => {
    const app = await createAuthApp('secret');

    const missing = await request(app).get('/api/health');
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual(expectedEnvelope);
    expect(missing.headers['www-authenticate']).toBe('Bearer');

    const wrong = await request(app).get('/api/health').set('Authorization', 'Bearer not-the-secret');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('UNAUTHORIZED');
    expect(wrong.headers['www-authenticate']).toBe('Bearer');

    // Routes other than /api/health, and non-GET verbs, are guarded as well.
    expect((await request(app).get('/api/repos')).status).toBe(401);
    expect((await request(app).post('/api/repos/open').send({ path: '/tmp' })).status).toBe(401);

    const bearer = await request(app).get('/api/health').set('Authorization', 'Bearer secret');
    expect(bearer.status).toBe(200);
    expect(bearer.body.status).toBe('ok');

    // The scheme is case-insensitive, like any HTTP auth-scheme token.
    const lowercase = await request(app).get('/api/health').set('Authorization', 'bearer secret');
    expect(lowercase.status).toBe(200);

    const headerToken = await request(app).get('/api/health').set('x-gitdeck-token', 'secret');
    expect(headerToken.status).toBe(200);
    expect(headerToken.body.status).toBe('ok');

    const wrongHeaderToken = await request(app).get('/api/health').set('x-gitdeck-token', 'nope');
    expect(wrongHeaderToken.status).toBe(401);
  });

  it('keeps static SPA assets public while guarding the API', async () => {
    const webDist = await mkTempDir('web-dist');
    await fs.writeFile(path.join(webDist, 'index.html'), '<!doctype html><title>GitDeck</title>', 'utf8');
    await fs.writeFile(path.join(webDist, 'app.js'), 'console.log("gitdeck");', 'utf8');
    const previousWebDist = config.webDist;
    config.webDist = webDist;
    try {
      const app = await createAuthApp('secret');

      const index = await request(app).get('/');
      expect(index.status).toBe(200);
      expect(index.headers['content-type']).toContain('text/html');
      expect(index.text).toContain('GitDeck');

      const asset = await request(app).get('/app.js');
      expect(asset.status).toBe(200);
      expect(asset.text).toContain('console.log');

      // Client-side route: SPA fallback serves index.html, still unauthenticated.
      const fallback = await request(app).get('/repos/some-id');
      expect(fallback.status).toBe(200);
      expect(fallback.text).toContain('GitDeck');

      // ... but the API itself remains protected.
      expect((await request(app).get('/api/health')).status).toBe(401);
      expect((await request(app).get('/api/health').set('Authorization', 'Bearer secret')).status).toBe(200);
    } finally {
      config.webDist = previousWebDist;
    }
  });

  it('trims blank token overrides (blank means open)', async () => {
    const app = await createAuthApp('   ');
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('CORS', () => {
  it('allows any origin when CORS_ORIGIN is "*"', async () => {
    const previous = config.corsOrigins;
    config.corsOrigins = ['*'];
    try {
      const app = await createAuthApp(null);
      const response = await request(app).get('/api/health').set('Origin', 'http://192.168.1.50:5188');
      expect(response.status).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe('*');
    } finally {
      config.corsOrigins = previous;
    }
  });

  it('keeps echoing the allowlist otherwise', async () => {
    const previous = config.corsOrigins;
    config.corsOrigins = ['http://allowed.test'];
    try {
      const app = await createAuthApp(null);

      const allowed = await request(app).get('/api/health').set('Origin', 'http://allowed.test');
      expect(allowed.headers['access-control-allow-origin']).toBe('http://allowed.test');

      const denied = await request(app).get('/api/health').set('Origin', 'http://evil.test');
      expect(denied.status).toBe(200);
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      config.corsOrigins = previous;
    }
  });

  it('answers preflights even when the API requires a token', async () => {
    const previous = config.corsOrigins;
    config.corsOrigins = ['http://192.168.1.10:5188'];
    try {
      const app = await createAuthApp('secret');
      // Browsers send the preflight without Authorization, so it must not 401.
      const preflight = await request(app)
        .options('/api/health')
        .set('Origin', 'http://192.168.1.10:5188')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization');
      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe('http://192.168.1.10:5188');
      expect(preflight.headers['access-control-allow-headers']).toContain('authorization');
    } finally {
      config.corsOrigins = previous;
    }
  });
});

describe('lanUrls', () => {
  /** Non-internal IPv4 addresses as reported by the OS right now. */
  function currentLanAddresses(): string[] {
    const addresses: string[] = [];
    for (const entries of Object.values(os.networkInterfaces())) {
      for (const entry of entries ?? []) {
        if (String(entry.family) === 'IPv4' && !entry.internal) addresses.push(entry.address);
      }
    }
    return addresses;
  }

  it('returns http:// URLs for every non-internal IPv4 address with the requested port', () => {
    const urls = lanUrls(4319);
    expect(Array.isArray(urls)).toBe(true);

    for (const url of urls) {
      expect(url).toMatch(/^http:\/\/\d{1,3}(?:\.\d{1,3}){3}:4319$/);
    }

    const expected = currentLanAddresses().map((address) => `http://${address}:4319`);
    const uniqueExpected = [...new Set(expected)].sort();
    expect(urls).toHaveLength(uniqueExpected.length);
    expect([...urls].sort()).toEqual(uniqueExpected);

    // Never advertise the loopback interface as a LAN URL.
    for (const url of urls) {
      expect(url).not.toContain('127.0.0.1');
      expect(url).not.toContain('::1');
    }
  });

  it('uses exactly the requested port (and may legitimately be empty)', () => {
    const urls = lanUrls(54321);
    for (const url of urls) expect(url.endsWith(':54321')).toBe(true);
    expect(urls.every((url) => url.startsWith('http://'))).toBe(true);
  });
});

describe('config resolution', () => {
  /** Re-import `config.ts` with a patched environment (module state is per-run). */
  async function loadConfig(env: Record<string, string | undefined>) {
    const previous: Record<string, string | undefined> = {};
    for (const [key] of Object.entries(env)) previous[key] = process.env[key];
    try {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      vi.resetModules();
      return await import('../config');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it('derives networkMode from HOST and sanitises PORT', async () => {
    const lan = await loadConfig({ HOST: '0.0.0.0', PORT: '8080' });
    expect(lan.config.host).toBe('0.0.0.0');
    expect(lan.config.port).toBe(8080);
    expect(lan.config.networkMode).toBe(true);

    const loopback = await loadConfig({ HOST: '127.0.0.1', PORT: '0' });
    expect(loopback.config.port).toBe(4319);
    expect(loopback.config.networkMode).toBe(false);

    const localhost = await loadConfig({ HOST: 'localhost', PORT: 'not-a-port' });
    expect(localhost.config.port).toBe(4319);
    expect(localhost.config.networkMode).toBe(false);

    const tooLarge = await loadConfig({ HOST: '::1', PORT: '70000' });
    expect(tooLarge.config.port).toBe(4319);
    expect(tooLarge.config.networkMode).toBe(false);

    const ipv6Any = await loadConfig({ HOST: '::', PORT: '4319' });
    expect(ipv6Any.config.networkMode).toBe(true);
  });

  it('reads GITDECK_TOKEN (with AUTH_TOKEN alias) and normalises blanks', async () => {
    const primary = await loadConfig({ GITDECK_TOKEN: '  secret-token  ', AUTH_TOKEN: 'ignored' });
    expect(primary.config.accessToken).toBe('secret-token');

    const alias = await loadConfig({ GITDECK_TOKEN: undefined, AUTH_TOKEN: 'alias-token' });
    expect(alias.config.accessToken).toBe('alias-token');

    const blank = await loadConfig({ GITDECK_TOKEN: '   ', AUTH_TOKEN: undefined });
    expect(blank.config.accessToken).toBeNull();

    const unset = await loadConfig({ GITDECK_TOKEN: undefined, AUTH_TOKEN: undefined });
    expect(unset.config.accessToken).toBeNull();
  });
});
