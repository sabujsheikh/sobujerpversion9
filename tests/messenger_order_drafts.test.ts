import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import type { MessengerOrderDraft, User } from '../src/types';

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

async function loginAs(baseUrl: string, identifier: string, password: string): Promise<{ token: string; user: User }> {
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

describe('Messenger Order Drafts — Backend API & Non-Reservation Invariants', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let salesToken: string;
  let packingToken: string;

  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  beforeEach(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    salesToken = (await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw)).token;
    packingToken = (await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw)).token;
  });

  afterEach(async () => {
    await closeServer();
  });

  it('saves, updates, lists, and deletes Messenger order drafts without reserving stock or posting orders', async () => {
    const product = Array.from(db.products.values()).find(
      p => !p.is_bundle && (p.stock_available ?? 10) > 0
    );
    expect(product).toBeTruthy();

    const invKey = `${product!.id}_${Array.from(db.warehouses.keys())[0] || 'wh_shop'}`;
    const stockSummaryBefore = db.inventory.get(invKey);
    const reservedBefore = stockSummaryBefore?.reserved ?? 0;
    const availableBefore = stockSummaryBefore ? stockSummaryBefore.on_hand - stockSummaryBefore.reserved : product!.stock_available ?? 10;
    const ordersCountBefore = db.orders.size;
    const journalCountBefore = db.journalEntries.length;

    // Empty draft is rejected
    const emptyRes = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/messenger-drafts', {
      customer_name: '',
      items: [],
    });
    expect(emptyRes.status).toBe(400);

    // Packing staff cannot create Messenger drafts
    const packingBlocked = await apiReq(baseUrl, packingToken, 'POST', '/api/orders/messenger-drafts', {
      customer_name: 'Blocked User',
    });
    expect(packingBlocked.status).toBe(403);

    // Create partial Messenger draft
    const createRes = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/messenger-drafts', {
      order_type: 'direct_sale',
      sale_type: 'retail',
      customer_name: 'Nusrat Jahan',
      customer_phone: '01711223344',
      delivery_address: 'Road 12, Dhanmondi, Dhaka',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      discount_amount: 0,
      payment_state: 'cod',
      items: [
        {
          product_id: product!.id,
          product_name: product!.display_name,
          quantity: 2,
          price_type: 'retail',
          unit_price: product!.selling_price,
          retail_price: product!.selling_price,
          wholesale_price: product!.selling_price,
          discount_amount: 0,
        },
      ],
    });
    expect(createRes.status).toBe(200);
    expect(createRes.json.id).toMatch(/^MD-\d+$/);
    expect(createRes.json.customer_name).toBe('Nusrat Jahan');
    expect(createRes.json.total_estimate).toBe(product!.selling_price * 2 + 70);

    // Stock, orders, and accounting remain completely untouched
    const stockAfterDraft = db.inventory.get(invKey);
    expect(stockAfterDraft?.reserved ?? 0).toBe(reservedBefore);
    expect(stockAfterDraft ? stockAfterDraft.on_hand - stockAfterDraft.reserved : availableBefore).toBe(availableBefore);
    expect(db.orders.size).toBe(ordersCountBefore);
    expect(db.journalEntries.length).toBe(journalCountBefore);

    // Update existing draft
    const updateRes = await apiReq(baseUrl, salesToken, 'POST', '/api/orders/messenger-drafts', {
      id: createRes.json.id,
      customer_name: 'Nusrat Jahan Updated',
      customer_phone: '01711223344',
      delivery_address: 'Banani, Dhaka',
      delivery_charge: 70,
      items: createRes.json.items,
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.json.id).toBe(createRes.json.id);
    expect(updateRes.json.customer_name).toBe('Nusrat Jahan Updated');

    // List contains updated draft
    const listRes = await apiReq(baseUrl, salesToken, 'GET', '/api/orders/messenger-drafts');
    expect(listRes.status).toBe(200);
    expect(listRes.json.some((d: MessengerOrderDraft) => d.id === createRes.json.id)).toBe(true);

    // Delete draft
    const delRes = await apiReq(baseUrl, salesToken, 'DELETE', `/api/orders/messenger-drafts/${createRes.json.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.json.deleted).toBe(true);

    const getDeleted = await apiReq(baseUrl, salesToken, 'GET', `/api/orders/messenger-drafts/${createRes.json.id}`);
    expect(getDeleted.status).toBe(404);
  });
});
