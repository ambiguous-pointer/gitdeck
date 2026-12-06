/**
 * Tiny typed fetch wrapper around the GitDeck REST API.
 *
 * Errors are normalised into `ApiRequestError` so UI code can show the server
 * error code (`GIT_ERROR`, `CONFLICT`, …) and command output details.
 *
 * LAN access tokens: when the server runs with `GITDECK_TOKEN` set, every API
 * request must carry `Authorization: Bearer <token>`. The token is kept in
 * localStorage, can be bootstrapped from `?token=` URLs and is refreshed through
 * the access-token dialog after a `gitdeck:auth-required` window event.
 */
import type { ApiErrorBody } from '@gitdeck/shared';

/** localStorage key holding the access token required by a LAN-shared server. */
export const GITDECK_TOKEN_STORAGE_KEY = 'gitdeck.token';

/** Window event dispatched when the API answers HTTP 401 (missing/invalid token). */
export const AUTH_REQUIRED_EVENT = 'gitdeck:auth-required';

/** Payload of the `gitdeck:auth-required` window event. */
export interface AuthRequiredDetail {
  /** Server error code (`UNAUTHORIZED`, …). */
  code: string;
  /** Server error message. */
  message: string;
  /** True when the rejected request already carried a stored token. */
  rejectedToken: boolean;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Set when a 401 is seen; the dialog consumes it on mount. */
let authRequiredPending = false;

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    // Storage can be unavailable (disabled cookies, sandboxed iframes, …).
    return null;
  }
}

/** Stored access token, or `null` when the server does not require one. */
export function getAccessToken(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    return storage.getItem(GITDECK_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Persist (or, with `null`, clear) the access token used for API requests. */
export function setAccessToken(token: string | null): void {
  // Any explicit change means the pending notification has been handled.
  authRequiredPending = false;
  const storage = getStorage();
  if (!storage) return;
  try {
    if (token) storage.setItem(GITDECK_TOKEN_STORAGE_KEY, token);
    else storage.removeItem(GITDECK_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore quota/security errors: the app still works for tokenless servers.
  }
}

/**
 * True when a 401 was observed before the access-token dialog started listening
 * (initial data fetch), so the dialog can open on mount.
 */
export function hasPendingAuthRequirement(): boolean {
  return authRequiredPending;
}

function notifyAuthRequired(detail: AuthRequiredDetail): void {
  authRequiredPending = true;
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AuthRequiredDetail>(AUTH_REQUIRED_EVENT, { detail }));
}

/**
 * Bootstrap the token from `?token=<value>` and strip it from the address bar so
 * the secret does not linger in history, bookmarks or shared URLs.
 */
function bootstrapTokenFromUrl(): void {
  if (typeof window === 'undefined') return;
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  if (!url.searchParams.has('token')) return;

  const token = url.searchParams.get('token')?.trim() ?? '';
  url.searchParams.delete('token');
  try {
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // History may be unavailable in exotic embeds; the token is still stored.
  }
  if (token) setAccessToken(token);
}

if (typeof window !== 'undefined') bootstrapTokenFromUrl();

function buildHeaders(init: RequestInit | undefined, accessToken: string | null): Headers {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  // Explicit callers always win; otherwise attach the stored LAN token.
  if (accessToken && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${accessToken}`);
  return headers;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const accessToken = getAccessToken();

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: buildHeaders(init, accessToken),
    });
  } catch (error) {
    throw new ApiRequestError(
      0,
      'NETWORK_ERROR',
      error instanceof Error ? error.message : 'Network request failed',
    );
  }

  const raw = await response.text();
  let payload: unknown = null;
  if (raw) {
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      payload = raw;
    }
  }

  if (!response.ok) {
    const body = payload as ApiErrorBody | null;
    const code = body?.error?.code ?? 'INTERNAL';
    const message =
      body?.error?.message ??
      (typeof payload === 'string' ? payload : `${response.status} ${response.statusText}`);
    if (response.status === 401) {
      notifyAuthRequired({ code, message, rejectedToken: accessToken !== null });
    }
    throw new ApiRequestError(response.status, code, message, body?.error?.details);
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  delete: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }),
};

export function isApiError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError;
}

/** Human readable message for any thrown value. */
export function errorMessage(error: unknown, fallback = 'Unexpected error'): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return fallback;
}

/** Extract git stderr/stdout details when the server rejected a command. */
export function errorDetails(error: unknown): string | undefined {
  if (!(error instanceof ApiRequestError)) return undefined;
  const details = error.details as { stdout?: string; stderr?: string } | undefined;
  if (!details) return undefined;
  return [details.stderr, details.stdout].filter(Boolean).join('\n').trim() || undefined;
}
