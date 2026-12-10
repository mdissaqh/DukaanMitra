import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../lib/errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight in-memory sliding-window rate limiter for auth & AI endpoints.
 */
export function createRateLimiter(options: { maxRequests: number; windowMs: number }) {
  const buckets = new Map<string, Bucket>();

  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const key = `${request.ip}:${request.routeOptions?.url ?? request.url}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      throw new AppError(
        'Too many requests. Please wait a moment and try again.',
        429,
        'RATE_LIMITED',
      );
    }
  };
}
