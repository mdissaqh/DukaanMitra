import type { FastifyRequest, FastifyReply } from 'fastify';
import type { UserRole } from '@dukaanmitra/shared';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { SESSION_COOKIE_NAME, verifySessionToken, type SessionPayload } from '../lib/session.js';

declare module 'fastify' {
  interface FastifyRequest {
    sessionUser?: SessionPayload;
  }
}

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    throw new UnauthorizedError('Missing session cookie');
  }

  const session = verifySessionToken(token, request.server.env.SESSION_SECRET);
  if (!session) {
    throw new UnauthorizedError('Invalid or expired session');
  }

  request.sessionUser = session;
}

export function requireRole(...allowedRoles: UserRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!request.sessionUser) {
      throw new UnauthorizedError('Authentication required');
    }
    if (!allowedRoles.includes(request.sessionUser.role)) {
      throw new ForbiddenError(`Role "${request.sessionUser.role}" cannot perform this action`);
    }
  };
}
