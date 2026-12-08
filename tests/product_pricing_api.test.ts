import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import type { User } from '../src/types';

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
): Promise<{ token: string; user: User }> {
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

describe('Product & Pricing Backend API, Cost Integrity & Authorization', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  let ownerSession: { token: string; user: User };
  let managerSession: { token: string; user: User };
  let accountantSession: { token: string; user: User };
  let salesSession: { token: string; user: User };
  let packingSession: { token: string; user: User };
  let inventorySession: { token: string; user: User };

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    accountantSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedPw);
    salesSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);

    // Ensure an inventory session exists
    const invEmail = `pricing_inv_${Date.now()}@mirageperfume.com`;
    const createdInv = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
      name: 'Pricing Test Inventory',
      email: invEmail,
      phone: '01799001121',
      role_key: 'inventory',
      password: 'PricingInv!2026',
    });
    expect([200, 201]).toContain(createdInv.status);
    inventorySession = await loginAs(baseUrl, invEmail, 'PricingInv!2026');

    // Ensure a manager session exists
    const mgrEmail = `pricing_mgr_${Date.now()}@mirageperfume.com`;
    const createdMgr = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
      name: 'Pricing Test Manager',
      email: mgrEmail,
      phone: '01799001122',
      role_key: 'manager',
      password: 'PricingMgr!2026',
    });
    expect([200, 201]).toContain(createdMgr.status);
    managerSession = await loginAs(baseUrl, mgrEmail, 'PricingMgr!2026');
  });

  afterAll(async () => {
    await closeServer();
  });

  it('3 & 9. Authorized Owner/Manager can set purchase/landing/VAT/landed cost on create & edit, unauthorized roles are blocked, duplicate SKU/barcode returns 409, and missing-cost products stay Cost Pending', async () => {
    // Unauthorized role (inventory lacks view_cost_margin) cannot set cost fields on POST /api/products
    const blockedCostCreate = await apiReq(baseUrl, inventorySession.token, 'POST', '/api/products', {
      brand: 'TestBrand',
      name: 'Blocked Cost Perfume',
      sku: `TST_BLK_${Date.now()}`,
      selling_price: 3000,
      avg_cost: 1500,
    });
    expect(blockedCostCreate.status).toBe(403);

    // Owner creates product with full cost breakdown (purchase + landing + vat_tax auto-sums landed cost)
    const costSku = `TST_COST_${Date.now()}`;
    const costCreated = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/products', {
      brand: 'Parfums de Marly',
      name: 'Layton',
      sku: costSku,
      selling_price: 22000,
      wholesale_type: 'separate',
      wholesale_price: 19500,
      purchase_cost: 14000,
      landing_cost: 1200,
      vat_tax: 800,
    });
    expect(costCreated.status).toBe(200);
    expect(costCreated.json.purchase_cost).toBe(14000);
    expect(costCreated.json.landing_cost).toBe(1200);
    expect(costCreated.json.vat_tax).toBe(800);
    expect(costCreated.json.avg_cost).toBe(16000);

    // Create valid zero-cost product when cost fields are omitted
    const sku = `TST_${Date.now()}`;
    const barcode = `8800${Date.now().toString().slice(-8)}`;
    const created = await apiReq(baseUrl, managerSession.token, 'POST', '/api/products', {
      brand: 'Xerjoff',
      name: 'Naxos Sample',
      sku,
      barcode,
      selling_price: 5000,
      wholesale_type: 'separate',
      wholesale_price: 4500,
      batch_tracked: true,
    });
    expect(created.status).toBe(200);
    expect(created.json.avg_cost).toBe(0);
    expect(created.json.selling_price).toBe(5000);
    expect(created.json.wholesale_price).toBe(4500);

    // Reject duplicate SKU (409) & duplicate barcode (409)
    const dupSku = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/products', {
      brand: 'Xerjoff',
      name: 'Duplicate SKU',
      sku,
      selling_price: 5000,
    });
    expect(dupSku.status).toBe(409);

    const dupBarcode = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/products', {
      brand: 'Xerjoff',
      name: 'Duplicate Barcode',
      sku: `${sku}_2`,
      barcode,
      selling_price: 5000,
    });
    expect(dupBarcode.status).toBe(409);

    // Authorized Owner updates cost breakdown on PUT /api/products/:id and syncs inventory avg_cost
    const updatedCostPut = await apiReq(baseUrl, ownerSession.token, 'PUT', `/api/products/${costCreated.json.id}`, {
      purchase_cost: 14500,
      landing_cost: 1000,
      vat_tax: 500,
    });
    expect(updatedCostPut.status).toBe(200);
    expect(updatedCostPut.json.avg_cost).toBe(16000);
    expect(updatedCostPut.json.purchase_cost).toBe(14500);

    // Add fresh in-stock competitor price for zero-cost product -> suggestion must have cost_missing: true and no 2200 fallback
    const compRes = await apiReq(baseUrl, managerSession.token, 'POST', '/api/pricing/competitors', {
      product_id: created.json.id,
      competitor_name: 'NicheHub',
      competitor_product_name: 'Xerjoff Naxos 100ml',
      competitor_price: 4700,
      in_stock: true,
    });
    expect(compRes.status).toBe(200);

    const sugRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/suggestions');
    expect(sugRes.status).toBe(200);
    const missingSug = sugRes.json.find((s: any) => s.product_id === created.json.id);
    expect(missingSug).toBeTruthy();
    expect(missingSug.cost_missing).toBe(true);
    expect(missingSug.status).toBe('missing_cost');
    expect(missingSug.cost_price).toBe(0);
  });

  it('7 & 9. Wholesale & retail repricing stamps price_updated_at, creates notification + structured audit log, and preserves historical batch purchase_cost', async () => {
    const targetProduct = Array.from(db.products.values()).find((p) => (p.avg_cost ?? 0) > 0)!;
    expect(targetProduct).toBeTruthy();

    // Seed a product batch to ensure repricing never alters historical batch purchase_cost
    const batchId = `batch_preserve_${Date.now()}`;
    db.batches.push({
      id: batchId,
      product_id: targetProduct.id,
      warehouse_id: 'wh_shop',
      batch_code: 'B-PRESERVE',
      quantity_received: 5,
      quantity_remaining: 5,
      purchase_cost: 1234,
      received_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

    const notifBefore = db.notifications.length;
    const auditBefore = db.auditLogs.length;

    const rawPrevWholesale = targetProduct.wholesale_price ?? null;
    const prevWholesale = targetProduct.wholesale_price ?? targetProduct.selling_price;
    const nextWholesale = prevWholesale + 150;

    const applyRes = await apiReq(baseUrl, managerSession.token, 'POST', '/api/pricing/apply', {
      product_id: targetProduct.id,
      new_price: targetProduct.selling_price,
      new_wholesale_price: nextWholesale,
      wholesale_type: 'separate',
      reason: 'Wholesale tier revision',
      is_manual: true,
    });
    expect(applyRes.status).toBe(200);
    expect(applyRes.json.wholesale_price).toBe(nextWholesale);
    expect(applyRes.json.price_updated_at).toBeTruthy();

    // Notification pushed even when only wholesale changed
    const newNotifs = db.notifications.slice(0, db.notifications.length - notifBefore);
    expect(newNotifs.some((n) => n.type === 'price_changed' && n.ref_id === targetProduct.id)).toBe(true);

    // Structured audit log created
    const newLogs = db.auditLogs.slice(0, db.auditLogs.length - auditBefore);
    const repriceLog = newLogs.find((l) => l.entity_id === targetProduct.id && l.action === 'product_repriced');
    expect(repriceLog).toBeTruthy();
    expect(repriceLog!.old_state?.wholesale_price).toBe(rawPrevWholesale);
    expect(repriceLog!.new_state?.wholesale_price).toBe(nextWholesale);

    // Historical batch purchase_cost remains untouched
    expect(db.batches.find((b) => b.id === batchId)!.purchase_cost).toBe(1234);
  });

  it('8. Stale (>30d) and out-of-stock competitor prices are stored in Market Intelligence but excluded from repricing suggestions', async () => {
    const prod = Array.from(db.products.values()).find((p) => (p.avg_cost ?? 0) > 0)!;
    // Remove any existing competitor prices for this isolated SKU
    const isoSku = `ISO_${Date.now()}`;
    const created = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/products', {
      brand: 'Isolation',
      name: 'Freshness Test',
      sku: isoSku,
      selling_price: 4000,
    });
    expect(created.status).toBe(200);
    const prodId = created.json.id;
    // Simulate landed cost from stock receiving directly on db product
    db.products.get(prodId)!.avg_cost = 2000;

    // 1. Out-of-stock recent observation -> excluded from suggestions
    await apiReq(baseUrl, ownerSession.token, 'POST', '/api/pricing/competitors', {
      product_id: prodId,
      competitor_name: 'OOS Store',
      competitor_product_name: 'Freshness Test OOS',
      competitor_price: 2500,
      in_stock: false,
    });

    // 2. Old (>30 days) in-stock observation -> excluded from suggestions
    const staleDate = new Date(Date.now() - 40 * 86400 * 1000).toISOString();
    const staleId = `comp_stale_${Date.now()}`;
    db.competitorPrices.set(staleId, {
      id: staleId,
      product_id: prodId,
      product_name: created.json.display_name,
      sku: isoSku,
      competitor_name: 'Old Store',
      competitor_product_name: 'Freshness Test Old',
      competitor_price: 2400,
      in_stock: true,
      matching_status: 'matched',
      recorded_at: staleDate,
    });

    // 3. Unmatched observation allowed without Mirage product_id
    const unmatchedRes = await apiReq(baseUrl, managerSession.token, 'POST', '/api/pricing/competitors', {
      competitor_name: 'Unmatched Store',
      competitor_product_name: 'Unknown Niche Bottle',
      competitor_price: 3900,
      in_stock: true,
    });
    expect(unmatchedRes.status).toBe(200);
    expect(unmatchedRes.json.matching_status).toBe('unmatched');

    const compList = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/pricing/competitors');
    expect(compList.status).toBe(200);
    expect(compList.json.some((c: any) => c.competitor_product_name === 'Freshness Test OOS')).toBe(true);
    expect(compList.json.some((c: any) => c.competitor_product_name === 'Freshness Test Old')).toBe(true);

    const sugs = db.generateRepricingSuggestions();
    const isolatedSug = sugs.find((s) => s.product_id === prodId);
    expect(isolatedSug).toBeTruthy();
    expect(isolatedSug!.lowest_competitor_price).toBeUndefined();
    expect(isolatedSug!.average_market_price).toBeUndefined();
    expect(isolatedSug!.competitor_recorded_at).toBeUndefined();
    expect(prod).toBeTruthy();
  });

  it('10. Role-based visibility & scoped POST /api/orders/resolve-prices protect costs/wholesale from inventory/sales/packing', async () => {
    // GET /api/products strips avg_cost and wholesale fields for inventory, sales, packing
    for (const sess of [inventorySession, salesSession, packingSession]) {
      const res = await apiReq(baseUrl, sess.token, 'GET', '/api/products');
      expect(res.status).toBe(200);
      expect(res.json.length).toBeGreaterThan(0);
      expect(
        res.json.every(
          (p: any) => !('avg_cost' in p) && !('wholesale_price' in p) && !('wholesale_type' in p)
        )
      ).toBe(true);
    }

    // Owner & Accountant retain avg_cost and wholesale_price
    for (const sess of [ownerSession, accountantSession]) {
      const res = await apiReq(baseUrl, sess.token, 'GET', '/api/products');
      expect(res.status).toBe(200);
      expect('avg_cost' in res.json[0]).toBe(true);
      expect(res.json.some((p: any) => 'wholesale_price' in p)).toBe(true);
    }

    // Sales can resolve effective wholesale prices via scoped POS endpoint (without cost/margin!)
    const resolveSales = await apiReq(baseUrl, salesSession.token, 'POST', '/api/orders/resolve-prices', {});
    expect(resolveSales.status).toBe(200);
    const firstKey = Object.keys(resolveSales.json.prices)[0];
    expect(firstKey).toBeTruthy();
    expect('effective_wholesale_price' in resolveSales.json.prices[firstKey]).toBe(true);
    expect('avg_cost' in resolveSales.json.prices[firstKey]).toBe(false);

    // Packing cannot access resolve-prices or pricing routes
    const resolvePacking = await apiReq(baseUrl, packingSession.token, 'POST', '/api/orders/resolve-prices', {});
    expect(resolvePacking.status).toBe(403);

    // Accountant is strictly read-only in pricing (cannot record competitor or apply repricing)
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/pricing/suggestions')).status).toBe(200);
    expect(
      (
        await apiReq(baseUrl, accountantSession.token, 'POST', '/api/pricing/competitors', {
          competitor_name: 'Blocked',
          competitor_product_name: 'Blocked Item',
          competitor_price: 1000,
        })
      ).status
    ).toBe(403);
  });
});
