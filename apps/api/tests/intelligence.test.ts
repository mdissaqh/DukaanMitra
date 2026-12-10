import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, and, customers, products, stores } from '@dukaanmitra/database';
import { buildApp } from '../src/app.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Phase 5 Kirana Intelligence & Analytics', () => {
  let app: FastifyInstance;
  let storeId: string;
  let rohanId: string;
  let parleGoldId: string;
  let authCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    storeId = store!.id;

    const [rohan] = await app.dbConn.db
      .select()
      .from(customers)
      .where(and(eq(customers.storeId, storeId), eq(customers.phone, '+919876543210')))
      .limit(1);
    rohanId = rohan!.id;

    const [parle] = await app.dbConn.db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-BISC-001')))
      .limit(1);
    parleGoldId = parle!.id;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    authCookie = Array.isArray(loginRes.headers['set-cookie'])
      ? loginRes.headers['set-cookie'][0]!
      : loginRes.headers['set-cookie']!;
  });

  afterAll(async () => {
    await app.close();
  });

  it('ranks substitutes using configured priority, pack size, price diff, and customer preference', async () => {
    const res = await app.services.inventory.findSubstitutes({
      storeId,
      productId: parleGoldId,
      requestedQty: 1,
      customerId: rohanId,
    });

    expect(res.originalProduct.name).toContain('Parle-G Gold');
    expect(res.substitutes.length).toBeGreaterThanOrEqual(2);
    // Customer preference + same brand boosts Parle-G Original to #1 for Rohan
    expect(res.substitutes[0]?.name).toContain('Parle-G Original');
    expect(res.substitutes[0]?.matchesCustomerPreference).toBe(true);
    expect(res.substitutes.some((s) => s.name.includes('Marie Gold'))).toBe(true);
    expect(typeof res.substitutes[0]?.priceDifferencePaise).toBe('number');
  });

  it('enriches low-stock products with preferredMaxStock, sales velocity & reorder recommendations', async () => {
    const lowStock = await app.services.inventory.listLowStockProducts({ storeId });
    expect(lowStock.length).toBeGreaterThan(0);
    const first = lowStock[0]!;
    expect(first.preferredMaxStock).toBeGreaterThan(first.reorderLevel);
    expect(first.recommendedReorderQty).toBeGreaterThan(0);
    expect(typeof first.dailyVelocity).toBe('number');
  });

  it('computes customer insights and repeat-order suggestions from real PostgreSQL history', async () => {
    const insights = await app.services.customer.getCustomerInsights({
      storeId,
      customerId: rohanId,
    });
    expect(insights.favouriteBrands.length).toBeGreaterThan(0);
    expect(insights.repeatSuggestion.items.length).toBeGreaterThan(0);
  });

  it('serves deterministic business analytics, owner insights & unified activity timeline', async () => {
    const insightsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/insights',
      headers: { cookie: authCookie },
    });
    expect(insightsRes.statusCode).toBe(200);
    const body = insightsRes.json();
    expect(Array.isArray(body.insights)).toBe(true);
    expect(body.insights.length).toBeGreaterThan(0);
    expect(body.analytics.customerRetention.totalCustomers).toBeGreaterThanOrEqual(5);

    const activityRes = await app.inject({
      method: 'GET',
      url: '/api/v1/activity',
      headers: { cookie: authCookie },
    });
    expect(activityRes.statusCode).toBe(200);
    expect(Array.isArray(activityRes.json().timeline)).toBe(true);
  });
});
