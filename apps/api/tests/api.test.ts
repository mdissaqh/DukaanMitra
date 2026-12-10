import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { createSessionToken, verifySessionToken } from '../src/lib/session.js';
import { hashPassword, verifyPassword } from '@dukaanmitra/database';

describe('environment validation', () => {
  it('fails when required variables are missing', () => {
    expect(() => loadEnv({})).toThrow(/Invalid environment configuration/);
  });

  it('defaults GEMINI_MODEL to gemini-3.5-flash-lite', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/dukaanmitra',
      GEMINI_API_KEY: 'test-key',
    });
    expect(env.GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(env.PORT).toBe(3001);
  });
});

describe('authentication & session primitives', () => {
  it('hashes and verifies passwords with scrypt', async () => {
    const hash = await hashPassword('Kirana@123');
    expect(await verifyPassword('Kirana@123', hash)).toBe(true);
    expect(await verifyPassword('wrong-pass', hash)).toBe(false);
  });

  it('signs and verifies HMAC session tokens', () => {
    const secret = 'test-session-secret-123456';
    const token = createSessionToken(
      {
        userId: 'u1',
        storeId: 's1',
        role: 'owner',
        email: 'owner@sharmakirana.in',
        name: 'Rajesh Sharma',
      },
      secret,
    );
    const verified = verifySessionToken(token, secret);
    expect(verified?.role).toBe('owner');
    expect(verifySessionToken(`${token}tamper`, secret)).toBeNull();
  });
});
