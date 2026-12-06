/**
 * Express application factory.
 *
 * Infrastructure (logging, CORS, JSON parsing, error envelope, static web
 * bundle) lives here. Feature routers are mounted from `src/routes/*`.
 */
import cors from 'cors';
import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import pinoHttp from 'pino-http';
import type { ApiErrorBody, ApiErrorCode } from '@gitdeck/shared';
import { config } from './config';
import { appInfo, createServerContext, type ServerOptions } from './context';
import { createApiRouter } from './routes';
import { createSeaStaticMiddleware } from './sea-assets';

export const logger = pino({ level: config.logLevel });

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, 'VALIDATION_ERROR', message, details);
export const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);
export const gitError = (message: string, details?: unknown) =>
  new ApiError(400, 'GIT_ERROR', message, details);

/** Trim a configured token; blank/undefined means "no auth". */
function normalizeAccessToken(token: string | null | undefined): string | null {
  const trimmed = token?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Constant-time token comparison: both sides are hashed with SHA-256 first so
 * `timingSafeEqual` always sees two fixed-length (32 byte) buffers. Hashing also
 * keeps the compared length independent of the secret.
 */
function tokensMatch(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/** Read the token from `Authorization: Bearer <token>` or `x-gitdeck-token: <token>`. */
function readRequestToken(req: express.Request): string | null {
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    const bearer = match?.[1]?.trim();
    if (bearer) return bearer;
  }
  const headerToken = req.headers['x-gitdeck-token'];
  if (typeof headerToken === 'string') {
    const trimmed = headerToken.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

/**
 * Guard every `/api/*` request with the configured access token.
 *
 * Replies 401 with the standard error envelope and a `WWW-Authenticate: Bearer`
 * challenge. Mounted after CORS (so preflights are answered) and before the API
 * routers; static web assets are deliberately mounted later and stay public.
 */
function createAuthMiddleware(accessToken: string): express.RequestHandler {
  return (req, res, next) => {
    const provided = readRequestToken(req);
    if (provided && tokensMatch(provided, accessToken)) return next();
    res.setHeader('WWW-Authenticate', 'Bearer');
    next(new ApiError(401, 'UNAUTHORIZED', 'Missing or invalid access token'));
  };
}

export interface CreateAppOptions extends ServerOptions {}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const app = express();
  const ctx = createServerContext(options);
  // `undefined` falls back to the environment; explicit `null` disables auth.
  const accessToken = normalizeAccessToken(
    options.accessToken !== undefined ? options.accessToken : config.accessToken,
  );
  const corsOrigin = config.corsOrigins.includes('*')
    ? '*'
    : config.corsOrigins.length > 0
      ? config.corsOrigins
      : false;
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: corsOrigin,
      credentials: false,
    }),
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => req.url === '/api/health',
      },
      customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
    }),
  );

  // Token auth covers the API only. The SPA must load first so it can ask the
  // user for the token, hence the static assets below are never guarded.
  if (accessToken) {
    app.use('/api', createAuthMiddleware(accessToken));
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: appInfo(ctx), settings: ctx.settingsStore.get() });
  });

  // Feature routers (repositories, git operations, settings, scan, exec).
  app.use('/api', createApiRouter(ctx));

  app.use('/api', (req, _res, next) => {
    next(notFound(`Unknown API route: ${req.method} ${req.path}`));
  });

  // Serve the web app: embedded SEA assets first (`pnpm build:sea` builds a
  // single self-contained binary), then the regular on-disk Vite build.
  const seaStatic = createSeaStaticMiddleware();
  if (seaStatic) {
    app.use(seaStatic);
  } else if (config.webDist && fs.existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.sendFile(path.join(config.webDist!, 'index.html'));
    });
  }

  // 404 for everything else.
  app.use((_req, _res, next) => next(notFound('Resource not found')));

  // Central error envelope: { error: { code, message, details } }.
  app.use(
    (error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction): void => {
      const bodyParseError =
        error instanceof SyntaxError && (error as { status?: number }).status === 400 && 'body' in error;
      const apiError =
        error instanceof ApiError
          ? error
          : bodyParseError
            ? new ApiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body')
            : new ApiError(
                500,
                'INTERNAL',
                error instanceof Error ? error.message : 'Unexpected server error',
              );
      const body: ApiErrorBody = {
        error: { code: apiError.code, message: apiError.message, details: apiError.details },
      };
      if (apiError.status >= 500) {
        logger.error({ err: error, url: req.originalUrl }, 'request failed');
      } else {
        logger.debug({ err: error, url: req.originalUrl }, 'request rejected');
      }
      res.status(apiError.status).json(body);
    },
  );

  return app;
}
