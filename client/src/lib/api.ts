import { syncServerClock } from './utils';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const requestStartedAtMs = Date.now();
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const serverNowHeader = response.headers.get('x-server-now-ms');
  if (serverNowHeader) {
    const parsedServerNow = Number(serverNowHeader);
    if (Number.isFinite(parsedServerNow)) {
      const midpointMs = Math.round((requestStartedAtMs + Date.now()) / 2);
      syncServerClock(parsedServerNow, midpointMs);
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erreur réseau (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}
