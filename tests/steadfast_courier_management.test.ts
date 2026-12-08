import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import {
  courierService,
  SteadfastAdapter,
  CourierProviderNotConfiguredError,
  CourierApiAuthError,
} from '../server/courierService';
import type { Order, User } from '../src/types';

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

function pickAvailableProduct(minPrice = 0) {
  return Array.from(db.products.values()).find((p) => {
    if (p.is_bundle || p.selling_price <= minPrice) return false;
    const inv = Array.from(db.inventory.values()).find(
      (i) => i.product_id === p.id && i.warehouse_id === 'wh_shop'
    );
    return Boolean(inv && inv.on_hand - inv.reserved >= 5);
  });
}

describe('Steadfast Courier Management — Security, Reliability, Bulk & Financial Integration', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  let ownerSession: { token: string; user: User };
  let salesSession: { token: string; user: User };
  let packingSession: { token: string; user: User };

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    salesSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);
  });

  afterAll(async () => {
    // Restore simulation mode cleanly after tests
    db.updateCourierApiConfig({ is_live: false, webhook_secret: '' }, 'usr_owner', 'Test Cleanup');
    db.setCourierProviderEnabled('pathao', false, 'usr_owner', 'Test Cleanup');
    db.setCourierProviderEnabled('carrybee', false, 'usr_owner', 'Test Cleanup');
    await closeServer();
  });

  it('1. Provider priority: Steadfast active default, Pathao & CarryBee disabled/coming soon, Owner-only toggle', async () => {
    const provRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/providers');
    expect(provRes.status).toBe(200);
    const steadfast = provRes.json.find((p: any) => p.id === 'steadfast');
    const pathao = provRes.json.find((p: any) => p.id === 'pathao');
    const carrybee = provRes.json.find((p: any) => p.id === 'carrybee');

    expect(steadfast.enabled).toBe(true);
    expect(steadfast.is_default).toBe(true);
    expect(pathao.enabled).toBe(false);
    expect(pathao.coming_soon).toBe(true);
    expect(carrybee.enabled).toBe(false);
    expect(carrybee.coming_soon).toBe(true);

    // Sales/non-owner cannot toggle providers
    const deniedToggle = await apiReq(baseUrl, salesSession.token, 'PUT', '/api/courier/providers/pathao/toggle', {
      enabled: true,
    });
    expect(deniedToggle.status).toBe(403);

    // Owner can toggle and re-disable
    const okToggle = await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/courier/providers/pathao/toggle', {
      enabled: true,
    });
    expect(okToggle.status).toBe(200);
    expect(okToggle.json.config.enabled_providers.pathao).toBe(true);

    const offToggle = await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/courier/providers/pathao/toggle', {
      enabled: false,
    });
    expect(offToggle.status).toBe(200);
    expect(offToggle.json.config.enabled_providers.pathao).toBe(false);
  });

  it('2. Masked credentials in GET /api/courier/config never leak secrets and PUT never overwrites with placeholders', async () => {
    const saveRes = await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/courier/config', {
      api_key: 'stdf_real_merchant_key_9988',
      secret_key: 'stdf_real_secret_7766',
      webhook_secret: 'whsec_test_bearer_token_123',
      is_live: false,
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.json.api_key).toContain('••••');
    expect(saveRes.json.api_key).not.toContain('stdf_real_merchant_key');
    expect(saveRes.json.secret_key).toContain('••••');
    expect(saveRes.json.webhook_secret).toContain('••••');
    expect(saveRes.json.has_api_key).toBe(true);
    expect(saveRes.json.has_secret_key).toBe(true);
    expect(saveRes.json.has_webhook_secret).toBe(true);

    // Attempt overwrite with masked placeholder values
    const placeholderRes = await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/courier/config', {
      api_key: saveRes.json.api_key,
      secret_key: saveRes.json.secret_key,
      webhook_secret: saveRes.json.webhook_secret,
      auto_sync_interval_minutes: 25,
    });
    expect(placeholderRes.status).toBe(200);

    // Server-side decrypted config must still have the original real secrets intact
    const internalCfg = courierService.getConfig();
    expect(internalCfg.apiKey).toBe('stdf_real_merchant_key_9988');
    expect(internalCfg.secretKey).toBe('stdf_real_secret_7766');
    expect(db.getCourierPlaintextSecret('webhook_secret')).toBe('whsec_test_bearer_token_123');
  });

  it('3. Live mode refuses demo/missing keys without generating fake tracking IDs, prevents timeout duplicates, and does not retry 401', async () => {
    const originalFetch = globalThis.fetch;
    try {
      // Missing / demo keys in live mode -> throws CourierProviderNotConfiguredError
      db.updateCourierApiConfig(
        { is_live: true, api_key: 'demo-api-key', secret_key: 'demo-secret-key' },
        'usr_owner',
        'Test'
      );
      const adapter = new SteadfastAdapter();
      expect(adapter.getConnectionState()).toBe('disconnected');
      await expect(
        adapter.createConsignment({
          invoice_number: 'INV-LIVE-BLOCK',
          customer_name: 'Test Buyer',
          customer_phone: '01711223344',
          delivery_address_text: 'Banani, Dhaka',
          total: 2500,
        } as unknown as Order)
      ).rejects.toBeInstanceOf(CourierProviderNotConfiguredError);

      // Valid live keys -> test 401 no-retry
      db.updateCourierApiConfig(
        {
          is_live: true,
          api_key: 'live_key_alpha_1234',
          secret_key: 'live_secret_beta_5678',
          base_url: 'https://steadfast-mock.local/api/v1',
        },
        'usr_owner',
        'Test'
      );
      const authFetchSpy = vi.fn(async () => {
        return new Response(JSON.stringify({ message: 'Invalid Api-Key' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      globalThis.fetch = authFetchSpy as any;

      await expect(adapter.getBalance()).rejects.toBeInstanceOf(CourierApiAuthError);
      // Auth error (401) must NOT retry
      expect(authFetchSpy).toHaveBeenCalledTimes(1);

      // Test duplicate booking prevention after 502/timeout on POST /create_order -> checks /status_by_invoice first
      const dupFetchSpy = vi.fn(async (url: string) => {
        if (url.includes('/create_order')) {
          return new Response('Bad Gateway', { status: 502 });
        }
        if (url.includes('/status_by_invoice/INV-DUP-GUARD')) {
          return new Response(
            JSON.stringify({
              status: 200,
              consignment_id: 778899,
              tracking_code: 'TRK-RECOVERED-778899',
              delivery_status: 'in_review',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 404 });
      });
      globalThis.fetch = dupFetchSpy as any;

      const recovered = await adapter.createConsignment({
        invoice_number: 'INV-DUP-GUARD',
        customer_name: 'Recovered Buyer',
        customer_phone: '01899887766',
        delivery_address_text: 'Gulshan 1, Dhaka',
        total: 3200,
      } as unknown as Order);

      expect(String(recovered.consignment_id)).toBe('778899');
      expect(recovered.tracking_code).toBe('TRK-RECOVERED-778899');
      // Must have stopped after recovering existing consignment on first status_by_invoice check
      expect(dupFetchSpy.mock.calls.some((c) => String(c[0]).includes('/status_by_invoice/INV-DUP-GUARD'))).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      db.updateCourierApiConfig({ is_live: false }, 'usr_owner', 'Restore Simulation');
    }
  });

  it('4. Bulk booking endpoint (/api/orders/bulk-book-courier) handles mixed eligible, already-booked, and non-eligible parcels', async () => {
    const product = pickAvailableProduct(500)!;
    expect(product).toBeTruthy();

    const ord1 = db.createOrder({
      customer_name: 'Bulk Parcel One',
      customer_phone: '01710000001',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });
    const ord2 = db.createOrder({
      customer_name: 'Bulk Parcel Two',
      customer_phone: '01710000002',
      delivery_address: 'Uttara, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });
    const ordWalkIn = db.createOrder({
      customer_name: 'WalkIn Not Courier',
      customer_phone: '01710000003',
      delivery_address: 'Shop',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      delivery_charge: 0,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });

    db.packOrder({ order_id: ord1.id, actor_id: packingSession.user.id, actor_name: packingSession.user.name });
    db.packOrder({ order_id: ord2.id, actor_id: packingSession.user.id, actor_name: packingSession.user.name });

    // Pre-book ord2 to test already_booked handling
    db.recordCourierBooking({
      order_id: ord2.id,
      provider: 'steadfast',
      consignment_id: `CN-PRE-${Date.now()}`,
      tracking_code: `TRK-PRE-${Date.now()}`,
      actor_id: packingSession.user.id,
      actor_name: packingSession.user.name,
    });

    // Reject non-steadfast provider
    const badProv = await apiReq(baseUrl, packingSession.token, 'POST', '/api/orders/bulk-book-courier', {
      order_ids: [ord1.id],
      provider: 'pathao',
    });
    expect(badProv.status).toBe(400);

    const bulkRes = await apiReq(baseUrl, packingSession.token, 'POST', '/api/orders/bulk-book-courier', {
      order_ids: [ord1.id, ord2.id, ordWalkIn.id, 'NON_EXISTENT_ID'],
      provider: 'steadfast',
    });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.json.total_requested).toBe(4);
    expect(bulkRes.json.booked_count).toBe(1);
    expect(bulkRes.json.already_booked_count).toBe(1);
    expect(bulkRes.json.failed_count).toBe(2);

    const refreshedOrd1 = db.orders.get(ord1.id)!;
    expect(refreshedOrd1.courier_booked).toBe(true);
    expect(refreshedOrd1.courier_consignment_id).toBeTruthy();
  });

  it('5. Webhook Bearer auth verification & idempotent duplicate delivery updates', async () => {
    const product = pickAvailableProduct(500)!;
    const ord = db.createOrder({
      customer_name: 'Webhook Idempotency Buyer',
      customer_phone: '01822334455',
      delivery_address: 'Dhanmondi, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });
    db.packOrder({ order_id: ord.id, actor_id: ownerSession.user.id, actor_name: ownerSession.user.name });
    const cid = `CN-WH-${Date.now()}`;
    db.recordCourierBooking({
      order_id: ord.id,
      provider: 'steadfast',
      consignment_id: cid,
      tracking_code: `TRK-WH-${Date.now()}`,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    const booking = Array.from(db.courierBookings.values()).find((b) => b.order_id === ord.id)!;

    // Set webhook Bearer secret
    await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/courier/config', {
      webhook_secret: 'wh_secret_strict_token_2026',
    });

    // Unauthorized without Bearer token
    const unauthRes = await fetch(`${baseUrl}/api/webhooks/steadfast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notification_type: 'delivery_status',
        consignment_id: cid,
        invoice: ord.invoice_number,
        status: 'delivered',
        cod_amount: ord.total,
        delivery_charge: 75,
      }),
    });
    expect(unauthRes.status).toBe(401);

    // Authorized with Bearer token -> processes once
    const payload = {
      notification_type: 'delivery_status',
      consignment_id: cid,
      invoice: ord.invoice_number,
      status: 'delivered',
      cod_amount: ord.total,
      delivery_charge: 75,
      tracking_message: 'Delivered to recipient',
    };
    const authRes1 = await fetch(`${baseUrl}/api/webhooks/steadfast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wh_secret_strict_token_2026',
      },
      body: JSON.stringify(payload),
    });
    expect(authRes1.status).toBe(200);
    const json1 = await authRes1.json();
    expect(json1.duplicate).toBeFalsy();

    const journalCountAfterFirst = db.journalEntries.filter((j) => j.reference_id === ord.id).length;
    const historyCountAfterFirst = (db.courierBookings.get(booking.id)?.tracking_history || []).length;

    // Duplicate webhook -> idempotent, no extra journal entries or tracking history bloat
    const authRes2 = await fetch(`${baseUrl}/api/webhooks/steadfast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wh_secret_strict_token_2026',
      },
      body: JSON.stringify(payload),
    });
    expect(authRes2.status).toBe(200);
    const json2 = await authRes2.json();
    expect(json2.duplicate).toBe(true);
    expect(db.journalEntries.filter((j) => j.reference_id === ord.id).length).toBe(journalCountAfterFirst);
    expect((db.courierBookings.get(booking.id)?.tracking_history || []).length).toBe(historyCountAfterFirst);
  });

  it('6. Health/balance, single status refresh, return request creation/sync & payouts endpoints work with RBAC', async () => {
    const healthRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.json.provider).toBe('steadfast');
    expect(['live_connected', 'simulation', 'disconnected', 'error']).toContain(healthRes.json.connection_state);

    const anyBooking = Array.from(db.courierBookings.values()).find(
      (b) => (b.courier_provider || 'steadfast') === 'steadfast'
    )!;
    expect(anyBooking).toBeTruthy();

    const refreshRes = await apiReq(
      baseUrl,
      packingSession.token,
      'POST',
      `/api/courier/bookings/${anyBooking.id}/refresh-status`,
      { force: true }
    );
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.json.booking).toBeTruthy();

    // Packing role lacks manage_courier / process_returns -> 403 on return-request create
    const retCreateDenied = await apiReq(baseUrl, packingSession.token, 'POST', '/api/courier/return-requests', {
      invoice: anyBooking.invoice_number,
      consignment_id: anyBooking.consignment_no,
      reason: 'Unauthorized packing return test',
    });
    expect(retCreateDenied.status).toBe(403);

    // Owner/authorized role can create and sync Steadfast return requests
    const retCreateRes = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/courier/return-requests', {
      invoice: anyBooking.invoice_number,
      consignment_id: anyBooking.consignment_no,
      reason: 'Customer requested return pickup',
    });
    expect(retCreateRes.status).toBe(201);
    expect(retCreateRes.json.invoice).toBe(anyBooking.invoice_number);

    const retSyncRes = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/courier/return-requests/sync');
    expect(retSyncRes.status).toBe(200);

    const retListRes = await apiReq(baseUrl, packingSession.token, 'GET', '/api/courier/return-requests');
    expect(retListRes.status).toBe(200);
    expect(Array.isArray(retListRes.json)).toBe(true);
    expect(retListRes.json.length).toBeGreaterThan(0);

    // Packing staff should NOT access Courier Payments (accounting/finance permission required)
    const payDenied = await apiReq(baseUrl, packingSession.token, 'GET', '/api/courier/payments');
    expect(payDenied.status).toBe(403);

    const payOk = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/payments');
    expect(payOk.status).toBe(200);
    expect(Array.isArray(payOk.json.payments)).toBe(true);
  });

  it('7. Courier Overview analytics aggregates real shipments, excludes unconfirmed estimates & unsettled payouts, caches repeat queries, and returns empty arrays for empty ranges', async () => {
    const product = pickAvailableProduct(500)!;
    expect(product).toBeTruthy();

    // Order A: delivered, WITH confirmed actual_charge = 90 (customer charged 70 => -20 variance), UNSETTLED (payout_status = pending)
    const ordUnsettled = db.createOrder({
      customer_name: 'Analytics Unsettled Delivered',
      customer_phone: '01733000011',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });
    db.packOrder({ order_id: ordUnsettled.id, actor_id: ownerSession.user.id, actor_name: ownerSession.user.name });
    db.recordCourierBooking({
      order_id: ordUnsettled.id,
      provider: 'steadfast',
      consignment_id: `CN-ANA-U-${Date.now()}`,
      tracking_code: `TRK-ANA-U-${Date.now()}`,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    const bkUnsettled = Array.from(db.courierBookings.values()).find((b) => b.order_id === ordUnsettled.id)!;
    db.processSteadfastWebhook({
      notification_type: 'delivery_status',
      consignment_id: bkUnsettled.booking_id,
      invoice: ordUnsettled.invoice_number,
      status: 'delivered',
      cod_amount: ordUnsettled.total,
      delivery_charge: 90,
      tracking_message: 'Delivered with confirmed charge 90',
    });

    // Order B: booked/in_transit, ONLY estimated_charge = 70 (actual_charge = null -> must NOT be counted as confirmed actual)
    const ordEstimatedOnly = db.createOrder({
      customer_name: 'Analytics Estimated Only',
      customer_phone: '01733000012',
      delivery_address: 'Mirpur, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });
    db.packOrder({ order_id: ordEstimatedOnly.id, actor_id: ownerSession.user.id, actor_name: ownerSession.user.name });
    db.recordCourierBooking({
      order_id: ordEstimatedOnly.id,
      provider: 'steadfast',
      consignment_id: `CN-ANA-E-${Date.now()}`,
      tracking_code: `TRK-ANA-E-${Date.now()}`,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    const bkEstimatedOnly = Array.from(db.courierBookings.values()).find((b) => b.order_id === ordEstimatedOnly.id)!;
    bkEstimatedOnly.estimated_charge = 70;
    bkEstimatedOnly.actual_charge = null;

    // Fetch default 30d analytics (miss then hit cache)
    const res1 = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/analytics?range=30d');
    expect(res1.status).toBe(200);
    expect(res1.json.range).toBe('30d');
    expect(res1.json.cached).toBe(false);
    expect(res1.json.totals.pending_charge_shipments).toBeGreaterThanOrEqual(1);
    expect(res1.json.totals.confirmed_charge_shipments).toBeGreaterThanOrEqual(1);

    // Second identical request should hit server cache
    const resCached = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/analytics?range=30d');
    expect(resCached.status).toBe(200);
    expect(resCached.json.cached).toBe(true);

    // Unsettled delivered booking MUST NOT be counted in actual_received_payout
    const resBeforeSettle = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/analytics?range=7d');
    expect(resBeforeSettle.status).toBe(200);
    const receivedBefore = Number(resBeforeSettle.json.totals.actual_received_payout || 0);
    const expectedBefore = Number(resBeforeSettle.json.totals.expected_net_payout || 0);
    expect(expectedBefore).toBeGreaterThanOrEqual(ordUnsettled.total - 90);
    expect(receivedBefore).toBeLessThan(expectedBefore);

    // Reconcile / settle bkUnsettled explicitly -> actual_received_payout must increase by settled payout
    const expectedNetUnsettled = ordUnsettled.total - 90;
    db.reconcileCourierPayout({
      booking_id: bkUnsettled.id,
      actual_payout: expectedNetUnsettled,
      payment_account_id: 'acc_bank',
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const resAfterSettle = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/analytics?range=7d');
    expect(resAfterSettle.status).toBe(200);
    expect(resAfterSettle.json.cached).toBe(false);
    expect(Number(resAfterSettle.json.totals.actual_received_payout)).toBeGreaterThanOrEqual(
      receivedBefore + expectedNetUnsettled - 0.01
    );

    // Empty custom range in the past -> returns empty chart arrays (no fabricated sample points)
    const emptyRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'GET',
      '/api/courier/analytics?range=custom&from=2020-01-01&to=2020-01-07'
    );
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.json.range).toBe('custom');
    expect(emptyRes.json.totals.total_shipments).toBe(0);
    expect(emptyRes.json.daily_shipments).toEqual([]);
    expect(emptyRes.json.settlement_performance).toEqual([]);
    expect(emptyRes.json.status_distribution).toEqual([]);
    expect(emptyRes.json.charge_analysis).toEqual([]);
  });
});
