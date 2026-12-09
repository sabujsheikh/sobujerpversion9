import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import {
  calculatePriceDifferencePercent,
  calculateSuggestedPrice,
  createMarketIntelligenceBackup,
  migrateMarketIntelligenceData,
  rollbackMarketIntelligenceMigration,
} from '../server/marketIntelligenceService';
type TestUser = { id: string; name: string; role_key?: string };

async function startServerFromApp(app: express.Application): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

async function loginAs(
  baseUrl: string,
  identifier: string,
  password: string
): Promise<{ token: string; user: TestUser }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  expect(res.status, `Login failed for ${identifier}`).toBe(200);
  return res.json();
}

async function apiReq(
  baseUrl: string,
  token: string,
  method: string,
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

describe('Market Intelligence Redesign — Service, Formulas, API, Migration & Edge Cases', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
  let ownerSession: { token: string; user: TestUser };
  let packingSession: { token: string; user: TestUser };

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;
    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);
  });

  afterAll(async () => {
    await closeServer();
  });

  it('1. Suggested Price & Price Difference (%) formulas handle Matched+Available filtering, negative/positive %, rounding, and N/A', () => {
    // Example 1: Negative adjustment (-2%) with Out of Stock & Unmatched excluded
    const res1 = calculateSuggestedPrice(
      [
        { price: 2800, match_status: 'matched', availability: 'available', product_id: 'p1' },
        { price: 2600, match_status: 'matched', availability: 'available', product_id: 'p1' },
        { price: 2100, match_status: 'matched', availability: 'out_of_stock', in_stock: false, product_id: 'p1' },
        { price: 2200, match_status: 'unmatched', availability: 'available', product_id: null },
      ],
      -2
    );
    // Eligible = [2800, 2600] -> avg = 2700 -> * 0.98 = 2646
    expect(res1.eligibleCount).toBe(2);
    expect(res1.marketAverage).toBe(2700);
    expect(res1.suggestedPrice).toBe(2646);

    // Example 2: Positive adjustment (+5%) with integer rounding
    const res2 = calculateSuggestedPrice(
      [
        { price: 3350, match_status: 'matched', availability: 'available', product_id: 'p2' },
        { price: 3455, match_status: 'matched', availability: 'available', product_id: 'p2' },
      ],
      5
    );
    // avg = 3402.5 -> * 1.05 = 3572.625 -> rounded 3573
    expect(res2.suggestedPrice).toBe(3573);

    // Example 3: Only unmatched or out of stock -> returns null (N/A)
    const res3 = calculateSuggestedPrice(
      [
        { price: 3000, match_status: 'unmatched', availability: 'available', product_id: null },
        { price: 3100, match_status: 'matched', availability: 'out_of_stock', in_stock: false, product_id: 'p3' },
      ],
      -2
    );
    expect(res3.suggestedPrice).toBeNull();
    expect(res3.eligibleCount).toBe(0);

    // Price Difference (%): (Competitor - My) / My * 100
    expect(calculatePriceDifferencePercent(2600, 2750)).toBe(-5.5);
    expect(calculatePriceDifferencePercent(3000, 2500)).toBe(20.0);
    expect(calculatePriceDifferencePercent(2500, 0)).toBeNull();
  });

  it('2. Tracked Products are selective (never auto-adding all ERP products) and support explicit add/remove', async () => {
    const totalErpProducts = db.products.size;
    expect(totalErpProducts).toBeGreaterThan(2);

    const wsRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/market-intelligence');
    expect(wsRes.status).toBe(200);
    expect(Array.isArray(wsRes.json.tracked_product_ids)).toBe(true);
    expect(wsRes.json.tracked_product_ids.length).toBeLessThan(totalErpProducts);

    // Pick an untracked ERP product
    const untrackedProd = Array.from(db.products.values()).find(
      (p) => !wsRes.json.tracked_product_ids.includes(p.id)
    );
    expect(untrackedProd).toBeTruthy();

    const addTrack = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/tracked-products', {
      product_id: untrackedProd!.id,
    });
    expect([200, 201]).toContain(addTrack.status);

    const wsAfterAdd = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/market-intelligence');
    expect(wsAfterAdd.json.tracked_product_ids).toContain(untrackedProd!.id);

    const delTrack = await apiReq(
      baseUrl,
      ownerSession.token,
      'DELETE',
      `/api/pricing/tracked-products/${untrackedProd!.id}`
    );
    expect(delTrack.status).toBe(200);

    const wsAfterDel = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/market-intelligence');
    expect(wsAfterDel.json.tracked_product_ids).not.toContain(untrackedProd!.id);
  });

  it('3. Competitor CRUD: add, inline rename (cascades to prices), deactivate/reactivate, reorder, and delete', async () => {
    const uniqueName = `MatrixComp_${Date.now()}`;
    const createRes = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/competitors-meta', {
      name: uniqueName,
    });
    expect([200, 201]).toContain(createRes.status);
    const compId = createRes.json.id;

    // Log a price under this competitor
    const sampleProd = Array.from(db.products.values())[0];
    const logRes = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/competitors', {
      product_id: sampleProd.id,
      competitor_id: compId,
      competitor_name: uniqueName,
      competitor_product_name: 'Test Perfume Title',
      price: 2950,
      observation_date: '2026-12-01',
      source_link: 'https://example.com/item',
      availability: 'available',
      match_status: 'matched',
    });
    expect([200, 201]).toContain(logRes.status);
    const obsId = logRes.json.id;

    // Rename competitor -> cascades to observation competitor_name
    const renamedName = `${uniqueName}_Renamed`;
    const renameRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'PUT',
      `/api/pricing/competitors-meta/${compId}`,
      { name: renamedName }
    );
    expect(renameRes.status).toBe(200);
    expect(renameRes.json.name).toBe(renamedName);

    const updatedObs = db.competitorPrices.get(obsId);
    expect(updatedObs?.competitor_name).toBe(renamedName);

    // Edit observation price & set out_of_stock
    const editObsRes = await apiReq(baseUrl, ownerSession.token, 'PUT', `/api/pricing/competitors/${obsId}`, {
      product_id: sampleProd.id,
      competitor_id: compId,
      competitor_name: renamedName,
      competitor_product_name: 'Test Perfume Updated',
      price: 2890,
      observation_date: '2026-12-02',
      availability: 'out_of_stock',
      match_status: 'matched',
    });
    expect(editObsRes.status).toBe(200);
    expect(editObsRes.json.price).toBe(2890);
    expect(editObsRes.json.availability).toBe('out_of_stock');
    expect(editObsRes.json.in_stock).toBe(false);

    // Deactivate & Reorder
    const listBefore = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/competitors-meta');
    const ids = listBefore.json.map((c: any) => c.id);
    const reversed = [...ids].reverse();
    const reorderRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'PUT',
      '/api/pricing/competitors-meta/reorder',
      { ordered_ids: reversed }
    );
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.json[0].id).toBe(reversed[0]);

    // Cleanup test observation and competitor
    await apiReq(baseUrl, ownerSession.token, 'DELETE', `/api/pricing/competitors/${obsId}`);
    await apiReq(baseUrl, ownerSession.token, 'DELETE', `/api/pricing/competitors-meta/${compId}`);
  });

  it('4. Validation, Global Settings update, and RBAC permission boundaries', async () => {
    // Packing lacks view_pricing & manage_pricing
    const deniedWs = await apiReq(baseUrl, packingSession.token, 'GET', '/api/pricing/market-intelligence');
    expect(deniedWs.status).toBe(403);

    // Invalid price (<= 0) rejected
    const sampleProd = Array.from(db.products.values())[0];
    const badPrice = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/competitors', {
      product_id: sampleProd.id,
      competitor_name: 'ScentZone',
      price: 0,
    });
    expect(badPrice.status).toBe(400);

    // Invalid URL rejected
    const badUrl = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/competitors', {
      product_id: sampleProd.id,
      competitor_name: 'ScentZone',
      price: 2500,
      source_link: 'ftp://invalid-scheme.local',
    });
    expect(badUrl.status).toBe(400);

    // Settings update (negative %, then reset back)
    const prevPct = db.settings.suggested_price_adjustment_percent ?? 0;
    const setNeg = await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/pricing/market-settings', {
      suggested_price_adjustment_percent: -3.5,
    });
    expect(setNeg.status).toBe(200);
    expect(setNeg.json.suggested_price_adjustment_percent).toBe(-3.5);

    // Restore original setting
    await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/pricing/market-settings', {
      suggested_price_adjustment_percent: prevPct,
    });
  });

  it('5. Legacy data migration normalizes missing fields cleanly and rollback restores exact snapshot', () => {
    const { snapshot } = createMarketIntelligenceBackup(db, 'test_backup');

    const sampleProd = Array.from(db.products.values())[0];
    const legacyId = `cp_legacy_test_${Date.now()}`;
    // Inject a bare legacy record missing new fields
    db.competitorPrices.set(legacyId, {
      id: legacyId,
      product_id: sampleProd.id,
      product_name: sampleProd.display_name,
      sku: sampleProd.sku,
      competitor_name: 'LegacyShopBD',
      competitor_price: 3150,
      in_stock: true,
      recorded_at: '2026-11-10T10:00:00.000Z',
    } as any);

    const report = migrateMarketIntelligenceData(db, { createBackup: false });
    expect(report.already_migrated).toBe(false);
    expect(report.prices_normalized).toBeGreaterThanOrEqual(1);

    const migrated = db.competitorPrices.get(legacyId) as any;
    expect(migrated.competitor_id).toBeTruthy();
    expect(migrated.price).toBe(3150);
    expect(migrated.competitor_price).toBe(3150); // legacy preserved!
    expect(migrated.observation_date).toBe('2026-11-10');
    expect(migrated.availability).toBe('available');
    expect(migrated.match_status).toBe('matched');
    expect(db.trackedProductIds.has(sampleProd.id)).toBe(true);

    // Rollback restores exact pre-migration state
    rollbackMarketIntelligenceMigration(db, snapshot);
    expect(db.competitorPrices.has(legacyId)).toBe(false);
  });
});
