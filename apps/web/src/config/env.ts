const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
const normalizedBaseUrl = rawBaseUrl.replace(/\/+$/, '');

/**
 * Central URL builder for all REST API requests.
 * Uses relative `/api/v1/...` when VITE_API_BASE_URL is empty (proxied by Vite in local dev),
 * or `${VITE_API_BASE_URL}/api/v1/...` when explicitly configured.
 */
export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBaseUrl}/api/v1${cleanPath}`;
}

/**
 * Central URL builder for Socket.IO connection, derived from the same VITE_API_BASE_URL.
 */
export function socketUrl(): string {
  if (normalizedBaseUrl) {
    return normalizedBaseUrl;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}
