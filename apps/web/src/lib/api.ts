import { apiUrl } from '@/config/env';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    let code = 'API_ERROR';
    try {
      const errBody = (await response.json()) as { error?: { message?: string; code?: string } };
      if (errBody.error?.message) message = errBody.error.message;
      if (errBody.error?.code) code = errBody.error.code;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiClientError(message, response.status, code);
  }

  return (await response.json()) as T;
}
