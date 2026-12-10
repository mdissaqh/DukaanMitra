import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Fastify API + PostgreSQL integration', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health reports database connected', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.database).toBe('connected');
    expect(body.model).toBe('gemini-3.5-flash-lite');
  });

  it('rejects unauthenticated requests to /api/v1/auth/me', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(res.statusCode).toBe(401);
  });

  it('enforces role-based authorization on store settings', async () => {
    // 1. Staff demo login
    const staffLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'staff' },
    });
    expect(staffLogin.statusCode).toBe(200);
    const staffCookie = staffLogin.headers['set-cookie'];

    const staffPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/store',
      headers: { cookie: Array.isArray(staffCookie) ? staffCookie[0]! : staffCookie! },
      payload: { mithuMode: 'professional' },
    });
    expect(staffPatch.statusCode).toBe(403);

    // 2. Owner demo login
    const ownerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    expect(ownerLogin.statusCode).toBe(200);
    const ownerCookie = ownerLogin.headers['set-cookie'];

    const overviewRes = await app.inject({
      method: 'GET',
      url: '/api/v1/store/overview',
      headers: { cookie: Array.isArray(ownerCookie) ? ownerCookie[0]! : ownerCookie! },
    });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json();
    expect(overview.stats.totalProducts).toBeGreaterThanOrEqual(20);
    expect(overview.stats.totalCustomers).toBeGreaterThanOrEqual(5);
  });
});
