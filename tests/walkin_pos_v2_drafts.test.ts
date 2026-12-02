import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createApp } from '../server.ts';
import { db } from '../server/db';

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

async function loginAs(baseUrl: string, identifier: string, password: string): Promise<{ token: string }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  expect(res.status).toBe(200);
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

describe('Walk-in POS v2 — Draft Holds, Stock Reservations, Counter Verification & Permissions', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let ownerToken: string;
  let salesToken: string;
  let packingToken: string;

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
    const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
    ownerToken = (await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw)).token;
    salesToken = (await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw)).token;
    packingToken = (await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw)).token;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('reserves wh_shop stock on draft creation, supports single extend, reopen, cancel, and expires overdue holds', async () => {
    const prod = Array.from(db.products.values()).find(
      (p) => !p.is_bundle && db.getAvailableStock(p.id, 'wh_shop') >= 4 && Boolean(p.barcode)
    )!;
    expect(prod).toBeTruthy();

    const before = db.getProductStockSummary(prod.id);

    // 1. Create draft -> immediately reserves 2 units on wh_shop
    const createRes = await apiReq(baseUrl, salesToken, 'POST', '/api/pos/drafts', {
      status: 'draft',
      customer_name: 'Draft Hold Guest',
      customer_phone: '01712345678',
      sale_type: 'retail',
      items: [{ product_id: prod.id, quantity: 2, price_type: 'retail', unit_price: prod.selling_price }],
    });
    expect(createRes.status).toBe(200);
    const draftId = createRes.json.id;
    expect(createRes.json.status).toBe('draft');
    expect(createRes.json.hold_minutes).toBe(45);

    const afterDraft = db.getProductStockSummary(prod.id);
    expect(afterDraft.reserved).toBe(before.reserved + 2);
    expect(afterDraft.available).toBe(before.available - 2);

    // 2. Extend once -> allowed; second extend -> rejected
    const ext1 = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/extend`);
    expect(ext1.status).toBe(200);
    expect(ext1.json.extended).toBe(true);
    expect(ext1.json.hold_minutes).toBe(90);

    const ext2 = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/extend`);
    expect(ext2.status).toBe(400);

    // 3. Reopen -> releases reservation and returns snapshot
    const reopenRes = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/reopen`);
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.json.items[0].product_id).toBe(prod.id);
    expect(db.getProductStockSummary(prod.id).available).toBe(before.available);

    // 4. Expiry sweep -> force expires_at into past and confirm stock auto-releases
    const draft2Res = await apiReq(baseUrl, salesToken, 'POST', '/api/pos/drafts', {
      status: 'sent',
      customer_name: 'Expire Test',
      items: [{ product_id: prod.id, quantity: 1, price_type: 'retail', unit_price: prod.selling_price }],
    });
    expect(draft2Res.status).toBe(200);
    const d2Id = draft2Res.json.id;
    expect(db.getProductStockSummary(prod.id).available).toBe(before.available - 1);

    const stored = db.walkInDrafts.get(d2Id)!;
    stored.expires_at = new Date(Date.now() - 60_000).toISOString();

    const listRes = await apiReq(baseUrl, salesToken, 'GET', '/api/pos/drafts');
    expect(listRes.status).toBe(200);
    const swept = listRes.json.find((x: any) => x.id === d2Id);
    expect(swept.status).toBe('expired');
    expect(db.getProductStockSummary(prod.id).available).toBe(before.available);

    // Cancel on expired draft cleans it cleanly
    const cancelExpired = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${d2Id}/cancel`);
    expect(cancelExpired.status).toBe(200);
    expect(cancelExpired.json.status).toBe('cancelled');
  });

  it('enforces counter barcode verification, mismatch resolution, line removal reasons, Owner manual approval, and atomic GL/stock completion', async () => {
    const prods = Array.from(db.products.values()).filter(
      (p) => !p.is_bundle && db.getAvailableStock(p.id, 'wh_shop') >= 3 && Boolean(p.barcode)
    );
    expect(prods.length).toBeGreaterThanOrEqual(2);
    const p1 = prods[0];
    const p2 = prods[1];

    // Non-owner cannot enable manual_verify_allowed; Owner can
    const nonOwnerAttempt = await apiReq(baseUrl, salesToken, 'PUT', `/api/products/${p2.id}`, {
      manual_verify_allowed: true,
    });
    expect(nonOwnerAttempt.status).toBe(403);

    const ownerApprove = await apiReq(baseUrl, ownerToken, 'PUT', `/api/products/${p2.id}`, {
      manual_verify_allowed: true,
    });
    expect(ownerApprove.status).toBe(200);
    expect(ownerApprove.json.manual_verify_allowed).toBe(true);

    // Clear owner-approval later? Keep it clean or test manual verify first
    const p1Before = db.getProductStockSummary(p1.id);
    const p2Before = db.getProductStockSummary(p2.id);

    // Create draft and send to counter
    const draftRes = await apiReq(baseUrl, salesToken, 'POST', '/api/pos/drafts', {
      status: 'draft',
      customer_name: 'Counter Verify Customer',
      customer_phone: '01811223344',
      sale_type: 'wholesale',
      items: [
        { product_id: p1.id, quantity: 1, price_type: 'retail', unit_price: p1.selling_price },
        { product_id: p2.id, quantity: 1, price_type: 'retail', unit_price: p2.selling_price },
      ],
    });
    expect(draftRes.status).toBe(200);
    const draftId = draftRes.json.id;

    // Packing role lacks create_edit_orders -> blocked by routePermissions (403)
    const packingBlocked = await apiReq(baseUrl, packingToken, 'POST', `/api/pos/drafts/${draftId}/send`);
    expect(packingBlocked.status).toBe(403);

    const sendRes = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/send`);
    expect(sendRes.status).toBe(200);
    expect(sendRes.json.status).toBe('sent');

    // Attempt complete before scanning -> fails
    const earlyComplete = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/complete`, {
      payment_info: [{ method: 'cash', amount: p1.selling_price + p2.selling_price, account_id: 'acc_cash' }],
    });
    expect(earlyComplete.status).toBe(400);

    // Manual verify on p1 (not owner approved & has barcode) -> fails
    const badManual = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/scan`, {
      product_id: p1.id,
      manual_verify: true,
    });
    expect(badManual.status).toBe(400);

    // Scan p1 barcode -> verifies line 1
    const scan1 = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/scan`, {
      barcode: p1.barcode,
    });
    expect(scan1.status).toBe(200);
    expect(scan1.json.matched).toBe(true);

    // Scan extra p1 -> creates mismatch ('Extra unit scanned')
    const scanExtra = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/scan`, {
      barcode: p1.barcode,
    });
    expect(scanExtra.status).toBe(200);
    expect(scanExtra.json.matched).toBe(false);
    expect(scanExtra.json.mismatch.kind).toBe('Extra unit scanned');
    const mmId = scanExtra.json.mismatch.id;

    // Add mismatch to draft -> increments qty to 2 & reserves +1 unit
    const addMm = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/mismatch-add`, {
      mismatch_id: mmId,
    });
    expect(addMm.status).toBe(200);
    expect(addMm.json.mismatches.length).toBe(0);
    expect(addMm.json.items.find((i: any) => i.product_id === p1.id).quantity).toBe(2);
    expect(db.getProductStockSummary(p1.id).reserved).toBe(p1Before.reserved + 2);

    // Remove p2 line with valid reason -> releases p2 reservation immediately
    const removeP2 = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/remove-line`, {
      product_id: p2.id,
      reason: 'Customer declined',
    });
    expect(removeP2.status).toBe(200);
    expect(db.getProductStockSummary(p2.id).reserved).toBe(p2Before.reserved);

    // Complete sale -> releases remaining draft hold and posts real order (2 units of p1)
    const activeTotal = removeP2.json.items
      .filter((i: any) => !i.removed)
      .reduce((s: number, i: any) => s + i.unit_price * i.quantity, 0);

    const journalsBefore = db.journalEntries.length;
    const completeRes = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/complete`, {
      payment_info: [{ method: 'cash', amount: activeTotal, account_id: 'acc_cash' }],
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.json.draft.status).toBe('completed');
    expect(completeRes.json.order.items.length).toBe(1);
    expect(completeRes.json.order.items[0].quantity).toBe(2);

    // Physical stock deducted by 2, reservation back to baseline, GL posted
    const p1After = db.getProductStockSummary(p1.id);
    expect(p1After.on_hand).toBe(p1Before.on_hand - 2);
    expect(p1After.reserved).toBe(p1Before.reserved);
    expect(db.journalEntries.length).toBeGreaterThan(journalsBefore);
  });

  it('validates Owner-configurable pos_draft_hold_minutes in settings', async () => {
    const badRes = await apiReq(baseUrl, ownerToken, 'PUT', '/api/settings', {
      pos_draft_hold_minutes: 0,
    });
    expect(badRes.status).toBe(400);

    const goodRes = await apiReq(baseUrl, ownerToken, 'PUT', '/api/settings', {
      pos_draft_hold_minutes: 30,
    });
    expect(goodRes.status).toBe(200);
    expect(goodRes.json.pos_draft_hold_minutes).toBe(30);

    // Restore default 45
    await apiReq(baseUrl, ownerToken, 'PUT', '/api/settings', {
      pos_draft_hold_minutes: 45,
    });
  });

  it('persists percentage/fixed overall order discount on WalkInDraft and applies it when completing at counter', async () => {
    const prod = Array.from(db.products.values()).find(
      (p) => !p.is_bundle && db.getAvailableStock(p.id, 'wh_shop') >= 2 && Boolean(p.barcode) && p.selling_price >= 1000
    )!;
    expect(prod).toBeTruthy();

    const draftRes = await apiReq(baseUrl, salesToken, 'POST', '/api/pos/drafts', {
      status: 'sent',
      customer_name: 'Percent Discount Guest',
      sale_type: 'retail',
      order_discount_mode: 'percent',
      order_discount_value: 10,
      items: [{ product_id: prod.id, quantity: 1, price_type: 'retail', unit_price: prod.selling_price }],
    });
    expect(draftRes.status).toBe(200);
    expect(draftRes.json.order_discount_mode).toBe('percent');
    expect(draftRes.json.order_discount_value).toBe(10);
    const expectedDisc = Math.round(prod.selling_price * 0.1);
    expect(draftRes.json.discount_amount).toBe(expectedDisc);

    const draftId = draftRes.json.id;
    const scanRes = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/counter/scan`, {
      barcode: prod.barcode,
    });
    expect(scanRes.status).toBe(200);

    const expectedTotal = Math.max(0, prod.selling_price - expectedDisc);
    const completeRes = await apiReq(baseUrl, salesToken, 'POST', `/api/pos/drafts/${draftId}/complete`, {
      payment_info: [{ method: 'cash', amount: expectedTotal, account_id: 'acc_cash' }],
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.json.order.discount_amount).toBe(expectedDisc);
    expect(completeRes.json.order.total).toBe(expectedTotal);
  });
});
