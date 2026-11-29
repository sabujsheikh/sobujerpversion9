import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createApp } from '../server.ts';
import { db, ANON_WALKIN_CUSTOMER_ID, DEFAULT_MAX_TESTERS_PER_ORDER } from '../server/db';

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

describe('Walk-in POS Parity — Testers Cap, Anonymous Walk-in Customer & CRM Exclusions', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let ownerToken: string;
  let salesToken: string;

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
    const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
    ownerToken = (await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw)).token;
    salesToken = (await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw)).token;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('enforces max_testers_per_order cap (default 5) on createOrder and editOrder without altering stock or GL for testers', async () => {
    expect(DEFAULT_MAX_TESTERS_PER_ORDER).toBe(5);
    const product = Array.from(db.products.values()).find((p) => db.getAvailableStock(p.id, 'wh_shop') >= 5)!;
    expect(product).toBeTruthy();

    const stockBefore = db.getProductStockSummary(product.id);
    const journalCountBefore = db.journalEntries.length;
    const orderCountBefore = db.orders.size;

    // 1. Over-cap tester payload (total 6 > 5) must fail with 400 and leave stock/GL/orders untouched
    const overCapRes = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: 'Tester Overcap Guest',
      customer_phone: '',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      testers: [
        { product_id: 'tester-khadlaj-island', product_name: 'Khadlaj Island Tester', sku: 'TST-KDL-ISL', quantity: 4 },
        { product_id: 'tester-arman-aqua', product_name: 'Aqua Di Gio Tester', sku: 'TST-ADG-01', quantity: 2 },
      ],
    });
    expect(overCapRes.status).toBe(400);
    const stockAfterFail = db.getProductStockSummary(product.id);
    expect(stockAfterFail.on_hand).toBe(stockBefore.on_hand);
    expect(stockAfterFail.reserved).toBe(stockBefore.reserved);
    expect(db.journalEntries.length).toBe(journalCountBefore);
    expect(db.orders.size).toBe(orderCountBefore);

    // 2. Exactly 5 testers succeeds on walk-in sale, deducts ONLY the 1 sold bottle from stock, and records testers on order
    const validRes = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: 'Valid Tester Walkin',
      customer_phone: '',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      testers: [
        { product_id: 'tester-khadlaj-island', product_name: 'Khadlaj Island Tester', sku: 'TST-KDL-ISL', quantity: 3 },
        { product_id: 'tester-arman-aqua', product_name: 'Aqua Di Gio Tester', sku: 'TST-ADG-01', quantity: 2 },
      ],
      payment_info: [{ method: 'cash', amount: product.selling_price, account_id: 'acc_cash' }],
    });
    expect(validRes.status).toBe(200);
    expect(validRes.json.testers?.length).toBe(2);
    const stockAfterValid = db.getProductStockSummary(product.id);
    expect(stockAfterValid.available).toBe(stockBefore.available - 1);

    // 3. Create an editable CONFIRMED order and verify editOrder also enforces max_testers_per_order without stock/GL impact
    const confirmedOrder = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: 'Edit Tester Customer',
      customer_phone: '01711223399',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
    });
    expect(confirmedOrder.status).toBe(200);
    const orderId = confirmedOrder.json.id;
    const stockBeforeEdit = db.getProductStockSummary(product.id);
    const journalsBeforeEdit = db.journalEntries.length;

    const editOverCap = await apiReq(baseUrl, ownerToken, 'PUT', `/api/orders/${orderId}`, {
      testers: [
        { product_id: 'tester-khadlaj-island', product_name: 'Khadlaj Island Tester', sku: 'TST-KDL-ISL', quantity: 6 },
      ],
    });
    expect(editOverCap.status).toBe(400);

    // Valid edit <= 5 succeeds and keeps stock & GL unchanged
    const editOk = await apiReq(baseUrl, ownerToken, 'PUT', `/api/orders/${orderId}`, {
      testers: [
        { product_id: 'tester-khadlaj-island', product_name: 'Khadlaj Island Tester', sku: 'TST-KDL-ISL', quantity: 1 },
      ],
    });
    expect(editOk.status).toBe(200);
    expect(editOk.json.testers?.length).toBe(1);
    expect(editOk.json.testers[0].quantity).toBe(1);
    expect(db.getProductStockSummary(product.id)).toEqual(stockBeforeEdit);
    expect(db.journalEntries.length).toBe(journalsBeforeEdit);
  });

  it('attaches blank-phone walk-in sales to cust_walkin_anon without mutating it, and excludes it from all customer/CRM views and routes', async () => {
    const product = Array.from(db.products.values()).find((p) => db.getAvailableStock(p.id, 'wh_shop') >= 3)!;
    expect(product).toBeTruthy();
    const anonBefore = db.customers.get(ANON_WALKIN_CUSTOMER_ID);
    expect(anonBefore).toBeTruthy();
    expect(anonBefore!.is_anonymous).toBe(true);
    const canonicalAnonName = anonBefore!.name;

    // Anonymous walk-in with cashier-typed guest name
    const anonSale1 = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: 'Cashier Typed Guest',
      customer_phone: '',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
    });
    expect(anonSale1.status).toBe(200);
    expect(anonSale1.json.customer_id).toBe(ANON_WALKIN_CUSTOMER_ID);
    expect(anonSale1.json.customer_name).toBe('Cashier Typed Guest');
    expect(anonSale1.json.customer_phone).toBe('');

    // Anonymous walk-in with blank name defaults order label without mutating cust_walkin_anon
    const anonSale2 = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: '',
      customer_phone: '',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
    });
    expect(anonSale2.status).toBe(200);
    expect(anonSale2.json.customer_id).toBe(ANON_WALKIN_CUSTOMER_ID);
    expect(anonSale2.json.customer_name).toBe('Walk-in Customer');

    const anonAfter = db.customers.get(ANON_WALKIN_CUSTOMER_ID)!;
    expect(anonAfter.name).toBe(canonicalAnonName);
    expect(anonAfter.addresses.length).toBe(0);
    expect(anonAfter.is_anonymous).toBe(true);

    // Excluded from /api/customers and direct lookup/mutation endpoints
    const listRes = await apiReq(baseUrl, ownerToken, 'GET', '/api/customers');
    expect(listRes.status).toBe(200);
    const items = Array.isArray(listRes.json) ? listRes.json : listRes.json.items;
    expect(items.some((c: any) => c.id === ANON_WALKIN_CUSTOMER_ID || c.is_anonymous)).toBe(false);

    expect((await apiReq(baseUrl, ownerToken, 'GET', `/api/customers/${ANON_WALKIN_CUSTOMER_ID}`)).status).toBe(404);
    expect((await apiReq(baseUrl, ownerToken, 'PUT', `/api/customers/${ANON_WALKIN_CUSTOMER_ID}/type`, { customer_type: 'wholesale' })).status).toBe(404);
    expect((await apiReq(baseUrl, ownerToken, 'PUT', `/api/customers/${ANON_WALKIN_CUSTOMER_ID}/rating`, { rating: 5 })).status).toBe(404);
    expect((await apiReq(baseUrl, ownerToken, 'GET', `/api/customers/${ANON_WALKIN_CUSTOMER_ID}/item-history`)).status).toBe(404);

    // Excluded from CRM segments, 360, dashboard, reports, and reorder opportunities
    const segRes = await apiReq(baseUrl, ownerToken, 'POST', '/api/crm/segments/filter', {});
    expect(segRes.status).toBe(200);
    const segCustomers = Array.isArray(segRes.json) ? segRes.json : (segRes.json.customers || []);
    expect(segCustomers.some((c: any) => c.id === ANON_WALKIN_CUSTOMER_ID || c.is_anonymous)).toBe(false);

    const c360Res = await apiReq(baseUrl, ownerToken, 'GET', `/api/crm/customers/${ANON_WALKIN_CUSTOMER_ID}/360`);
    expect(c360Res.status).toBe(404);

    const reorderRes = await apiReq(baseUrl, ownerToken, 'GET', '/api/crm/reorder-opportunities');
    expect(reorderRes.status).toBe(200);
    expect((reorderRes.json || []).some((r: any) => r.customer_id === ANON_WALKIN_CUSTOMER_ID)).toBe(false);

    const dashRes = await apiReq(baseUrl, ownerToken, 'GET', '/api/crm/dashboard');
    expect(dashRes.status).toBe(200);
    const reportsRes = await apiReq(baseUrl, ownerToken, 'GET', '/api/crm/reports');
    expect(reportsRes.status).toBe(200);
    expect((reportsRes.json?.top_customers || []).some((c: any) => c.id === ANON_WALKIN_CUSTOMER_ID)).toBe(false);
  });

  it('creates and returns real customer with last_order_date and optional delivery_address when phone is provided in walk-in', async () => {
    const product = Array.from(db.products.values()).find((p) => db.getAvailableStock(p.id, 'wh_shop') >= 2)!;
    expect(product).toBeTruthy();
    const realPhone = `01888${Math.floor(100000 + Math.random() * 899999)}`;

    const res = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/create', {
      customer_name: 'Nadia Rahman',
      customer_phone: realPhone,
      delivery_address: 'Road 11, Banani, Dhaka',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
    });
    expect(res.status).toBe(200);
    expect(res.json.customer_id).not.toBe(ANON_WALKIN_CUSTOMER_ID);
    expect(res.json.delivery_address_text).toBe('Road 11, Banani, Dhaka');

    const custList = await apiReq(baseUrl, ownerToken, 'GET', '/api/customers');
    const items = Array.isArray(custList.json) ? custList.json : custList.json.items;
    const found = items.find((c: any) => c.phone === realPhone);
    expect(found).toBeTruthy();
    expect(found.is_anonymous).toBeFalsy();
    expect(found.last_order_date).toBeTruthy();
  });
});
