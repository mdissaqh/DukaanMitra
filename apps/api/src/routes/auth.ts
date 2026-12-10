import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and, users, userRoles, stores, verifyPassword } from '@dukaanmitra/database';
import { loginSchema, type UserRole } from '@dukaanmitra/shared';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../lib/errors.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { SESSION_COOKIE_NAME, createSessionToken } from '../lib/session.js';
import { requireAuth } from '../middleware/auth.js';

const demoLoginSchema = z.object({
  role: z.enum(['owner', 'staff']).default('owner'),
});

const loginRateLimit = createRateLimiter({ maxRequests: 25, windowMs: 60_000 });

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/login', { preHandler: [loginRateLimit] }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid login credentials format', parsed.error.flatten());
    }

    const { email, password } = parsed.data;
    const [user] = await app.dbConn.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const [roleRow] = await app.dbConn.db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.userId, user.id), eq(userRoles.storeId, user.storeId)))
      .limit(1);

    const role = (roleRow?.role ?? 'staff') as UserRole;

    await app.dbConn.db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const token = createSessionToken(
      {
        userId: user.id,
        storeId: user.storeId,
        role,
        email: user.email,
        name: user.name,
      },
      app.env.SESSION_SECRET,
    );

    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: app.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 7,
    });

    return {
      user: {
        id: user.id,
        storeId: user.storeId,
        email: user.email,
        name: user.name,
        role,
      },
    };
  });

  app.post('/auth/demo-login', async (request, reply) => {
    if (app.env.NODE_ENV === 'production' || !app.env.ENABLE_DEMO_AUTH) {
      throw new ForbiddenError('Demo login is disabled in this environment');
    }

    const parsed = demoLoginSchema.safeParse(request.body ?? {});
    const targetRole = parsed.success ? parsed.data.role : 'owner';

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, app.env.DEFAULT_STORE_SLUG))
      .limit(1);

    if (!store) {
      throw new UnauthorizedError('Demo store not seeded yet');
    }

    const [roleRow] = await app.dbConn.db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.storeId, store.id), eq(userRoles.role, targetRole)))
      .limit(1);

    if (!roleRow) {
      throw new UnauthorizedError(`Demo user for role "${targetRole}" not found`);
    }

    const [user] = await app.dbConn.db
      .select()
      .from(users)
      .where(eq(users.id, roleRow.userId))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Demo user is inactive');
    }

    const token = createSessionToken(
      {
        userId: user.id,
        storeId: store.id,
        role: roleRow.role as UserRole,
        email: user.email,
        name: user.name,
      },
      app.env.SESSION_SECRET,
    );

    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: false,
      maxAge: 60 * 60 * 24 * 7,
    });

    return {
      user: {
        id: user.id,
        storeId: store.id,
        email: user.email,
        name: user.name,
        role: roleRow.role,
      },
    };
  });

  app.post('/auth/logout', async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', { preHandler: [requireAuth] }, async (request) => {
    return {
      user: request.sessionUser,
      demoModeEnabled: app.env.NODE_ENV !== 'production' && app.env.ENABLE_DEMO_AUTH,
    };
  });
}
