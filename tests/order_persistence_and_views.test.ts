import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { MirageDB } from '../server/db';
import { createApp } from '../server.ts';
import { db as sharedDb } from '../server/db';
import type { Order } from '../src/types';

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

describe('MirageDB Disk Persistence & Order View Visibility', () => {
  let tmpDir: string;
  let stateFilePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-db-persist-'));
    stateFilePath = path.join(tmpDir, 'erp-state.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists newly created orders, stock reservations, customers, sessions, and invoice sequences across restarts', () => {
    const db1 = new MirageDB({ stateFilePath });
    expect(fs.existsSync(stateFilePath)).toBe(true);

    const product = Array.from(db1.products.values()).find(
      (p) => !p.is_bundle && db1.getAvailableStock(p.id, 'wh_shop') >= 5
    );
    expect(product).toBeTruthy();
    const initialAvail = db1.getAvailableStock(product!.id, 'wh_shop');

    const sessionToken = db1.createSession('usr_owner', '127.0.0.1', 'vitest');

    const steadfastOrder = db1.createOrder({
      customer_name: 'Persist Steadfast',
      customer_phone: '01711223344',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      order_type: 'direct_sale',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj',
    });

    const walkInOrder = db1.createOrder({
      customer_name: 'Persist Walkin',
      customer_phone: '01811223344',
      channel: 'walk-in',
      order_type: 'direct_sale',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 0,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj',
    });

    const dropshipOrder = db1.createOrder({
      customer_name: 'Dropship Merchant',
      customer_phone: '01911223344',
      delivery_address: 'Gulshan, Dhaka',
      channel: 'messenger',
      order_type: 'merchant_fulfillment',
      parcel_id: 'MRC-9988',
      merchant_name: 'Aroma Hub',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj',
    });

    // Simulate full server restart with a brand new MirageDB reading the same disk file
    const db2 = new MirageDB({ stateFilePath });

    expect(db2.orders.get(steadfastOrder.id)?.invoice_number).toBe(steadfastOrder.invoice_number);
    expect(db2.orders.get(walkInOrder.id)?.invoice_number).toBe(walkInOrder.invoice_number);
    expect(db2.orders.get(dropshipOrder.id)?.parcel_id).toBe('MRC-9988');

    // Stock available reflects both online reservation + walk-in deduction across restart
    expect(db2.getAvailableStock(product!.id, 'wh_shop')).toBe(initialAvail - 3);

    // Active session survives server restart
    const sessCheck = db2.validateSession(sessionToken);
    expect(sessCheck.valid).toBe(true);
    expect(sessCheck.user?.id).toBe('usr_owner');

    // Subsequent invoice number does not collide with persisted orders
    const postRestartOrder = db2.createOrder({
      customer_name: 'Post Restart Order',
      customer_phone: '01611223344',
      delivery_address: 'Mirpur, Dhaka',
      channel: 'messenger',
      order_type: 'direct_sale',
      fulfillment_method: 'instant_delivery',
      instant_delivery_provider: 'pathao',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 80,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj',
    });
    expect(postRestartOrder.invoice_number).not.toBe(steadfastOrder.invoice_number);
    expect(postRestartOrder.invoice_number).not.toBe(walkInOrder.invoice_number);
    expect(postRestartOrder.invoice_number).not.toBe(dropshipOrder.invoice_number);
  });

  it('recovers safely when persisted state file is corrupted and rejects invalid paths', () => {
    fs.writeFileSync(stateFilePath, '{not valid json', 'utf8');
    const db = new MirageDB({ stateFilePath });
    expect(db.orders.size).toBeGreaterThanOrEqual(3);

    const outsidePath = path.resolve(process.cwd(), 'outside-state.json');
    expect(() => new MirageDB({ stateFilePath: outsidePath })).toThrow(/Invalid persistence file path/i);
  });
});

describe('Order Visibility Across All 6 Order Queues (/api/orders)', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let ownerToken: string;

  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';

  beforeEach(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;
    ownerToken = (await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw)).token;
  });

  afterEach(async () => {
    await closeServer();
  });

  it('surfaces newly created orders across All Orders, Today Combined, Walk-in, Instant, Dropship, and Steadfast', async () => {
    const product = Array.from(sharedDb.products.values()).find(
      (p) => !p.is_bundle && sharedDb.getAvailableStock(p.id, 'wh_shop') >= 5
    );
    expect(product).toBeTruthy();

    const createViaApi = async (payload: Record<string, unknown>): Promise<Order> => {
      const res = await fetch(`${baseUrl}/api/orders/create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      expect(res.status).toBe(200);
      return body;
    };

    const sfOrder = await createViaApi({
      customer_name: 'Steadfast Queue Test',
      customer_phone: '01755000001',
      delivery_address: 'Dhanmondi 15',
      channel: 'messenger',
      order_type: 'direct_sale',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 70,
    });

    const instOrder = await createViaApi({
      customer_name: 'Instant Queue Test',
      customer_phone: '01755000002',
      delivery_address: 'Uttara Sector 7',
      channel: 'messenger',
      order_type: 'direct_sale',
      fulfillment_method: 'instant_delivery',
      instant_delivery_provider: 'pathao',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 100,
    });

    const dsOrder = await createViaApi({
      customer_name: 'Dropship Queue Test',
      customer_phone: '01755000003',
      delivery_address: 'Mohakhali',
      channel: 'messenger',
      order_type: 'merchant_fulfillment',
      parcel_id: 'DS-TEST-101',
      merchant_name: 'Partner Store',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 70,
    });

    const walkOrder = await createViaApi({
      customer_name: 'Walkin Queue Test',
      customer_phone: '01755000004',
      channel: 'walk-in',
      order_type: 'direct_sale',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product!.id, quantity: 1 }],
      delivery_charge: 0,
    });

    const queryIds = async (qs: string): Promise<string[]> => {
      const res = await fetch(`${baseUrl}/api/orders?${qs}`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      return (data.orders || []).map((o: Order) => o.id);
    };

    const allIds = await queryIds('page=1&page_size=50');
    expect(allIds).toEqual(expect.arrayContaining([sfOrder.id, instOrder.id, dsOrder.id, walkOrder.id]));

    const todayCombinedIds = await queryIds('page=1&page_size=50&view=today');
    expect(todayCombinedIds).toEqual(expect.arrayContaining([sfOrder.id, instOrder.id, dsOrder.id, walkOrder.id]));

    const walkInIds = await queryIds('page=1&page_size=50&view=today&channel=walk-in');
    expect(walkInIds).toContain(walkOrder.id);

    const instantIds = await queryIds('page=1&page_size=50&view=today&fulfillment_method=instant_delivery');
    expect(instantIds).toContain(instOrder.id);

    const dropshipIds = await queryIds('page=1&page_size=50&view=today&order_type=merchant_fulfillment');
    expect(dropshipIds).toContain(dsOrder.id);

    const steadfastIds = await queryIds('page=1&page_size=50&view=today&fulfillment_method=steadfast');
    expect(steadfastIds).toContain(sfOrder.id);
  });
});
