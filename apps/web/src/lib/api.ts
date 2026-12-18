// Thin API client. The access token lives in memory only; the refresh token is
// an httpOnly cookie scoped to /auth, so a reload costs one refresh round trip.
import type { AssetMetadata, Session } from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

type Query = Record<string, string | number | null | undefined>;

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /** Use false for the auth landing endpoints, which must not retry. */
  auth?: boolean;
}

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function parseError(response: Response): Promise<ApiError> {
  let code = 'http_error';
  let message = `request failed with ${response.status}`;
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    if (typeof body.error === 'string') code = body.error;
    if (typeof body.message === 'string') message = body.message;
  } catch {
    // Non-JSON error body: keep the generic message.
  }
  return new ApiError(response.status, code, message);
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (accessToken && options.auth !== false) headers.authorization = `Bearer ${accessToken}`;
  return fetch(withQuery(path, options.query), {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
}

/** Rotate the refresh cookie into a new access token. Shared by all callers. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await send('/auth/refresh', { method: 'POST', auth: false });
      if (!response.ok) return false;
      const session = (await response.json()) as Session;
      accessToken = session.accessToken;
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await send(path, options);
  if (response.status === 401 && options.auth !== false && accessToken) {
    if (await refreshSession()) response = await send(path, options);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Auth header for the two raw-fetch helpers below. */
function authHeaders(): Record<string, string> {
  return accessToken ? { authorization: `Bearer ${accessToken}` } : {};
}

// FormData must be sent without a JSON content type: the browser adds the
// multipart boundary itself.
async function sendMultipart(form: FormData): Promise<Response> {
  const attempt = () => fetch('/assets', { method: 'POST', headers: authHeaders(), body: form, credentials: 'include' });
  let response = await attempt();
  if (response.status === 401 && accessToken) {
    if (await refreshSession()) response = await attempt();
  }
  return response;
}

/** Upload bytes as an asset. `eventId` lets readers of a public event fetch it. */
export async function uploadAsset(file: File, options: { eventId?: string | null } = {}): Promise<AssetMetadata> {
  const form = new FormData();
  form.append('file', file, file.name);
  if (options.eventId) form.append('eventId', options.eventId);
  const response = await sendMultipart(form);
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as AssetMetadata;
}

/** Asset bytes for a preview or download, with the access token in a header. */
export async function fetchAssetBlob(id: string, signal?: AbortSignal): Promise<Blob> {
  const attempt = () =>
    fetch(`/assets/${encodeURIComponent(id)}`, { headers: authHeaders(), credentials: 'include', signal });
  let response = await attempt();
  if (response.status === 401 && accessToken) {
    if (await refreshSession()) response = await attempt();
  }
  if (!response.ok) throw await parseError(response);
  return response.blob();
}

/** Delete an asset. The API refuses (409) while a field value still uses it. */
export async function deleteAsset(id: string): Promise<void> {
  await request(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** List endpoint: reads `X-Next-Cursor` so callers can page through results. */
export async function requestPage<T>(path: string, options: RequestOptions = {}): Promise<Page<T>> {
  let response = await send(path, options);
  if (response.status === 401 && options.auth !== false && accessToken) {
    if (await refreshSession()) response = await send(path, options);
  }
  if (!response.ok) throw await parseError(response);
  const items = (await response.json()) as T[];
  return { items, nextCursor: response.headers.get('x-next-cursor') };
}

/** Follow the cursor until the last page. Capped so a bug cannot loop forever. */
export async function requestAll<T>(path: string, options: RequestOptions = {}): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    const result: Page<T> = await requestPage<T>(path, { ...options, query: { ...options.query, cursor } });
    all.push(...result.items);
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return all;
}
