import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import type { OwnerDashboardOverviewResponse, User } from '../src/types';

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

describe('Owner Dashboard V3 — Backend Aggregation, Accounting Rules & RBAC', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  let ownerSession: { token: string; user: User };
  let accountantSession: { token: string; user: User };
  let salesSession: { token: string; user: User };
  let packingSession: { token: string; user: User };

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    accountantSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedPw);
    salesSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);
  });

  afterAll(async () => {
    await closeServer();
  });

  it('1. Enforces authorization on GET /api/dashboard/owner-overview and validates custom ranges', async () => {
    const ownerRes = await fetch(`${baseUrl}/api/dashboard/owner-overview?preset=30d`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(ownerRes.status).toBe(200);
    const overview: OwnerDashboardOverviewResponse = await ownerRes.json();
    expect(overview.period.preset).toBe('30d');
    expect(overview.sales_performance.trend.length).toBeGreaterThan(0);

    const accRes = await fetch(`${baseUrl}/api/dashboard/owner-overview?preset=mtd`, {
      headers: { Authorization: `Bearer ${accountantSession.token}` },
    });
    expect(accRes.status).toBe(200);

    // Packing & Sales denied (403)
    const packRes = await fetch(`${baseUrl}/api/dashboard/owner-overview?preset=30d`, {
      headers: { Authorization: `Bearer ${packingSession.token}` },
    });
    expect(packRes.status).toBe(403);

    const salesRes = await fetch(`${baseUrl}/api/dashboard/owner-overview?preset=30d`, {
      headers: { Authorization: `Bearer ${salesSession.token}` },
    });
    expect(salesRes.status).toBe(403);

    // Invalid custom date range returns 400
    const badCustom = await fetch(
      `${baseUrl}/api/dashboard/owner-overview?preset=custom&start_date=2026-09-20&end_date=2026-09-01`,
      { headers: { Authorization: `Bearer ${ownerSession.token}` } }
    );
    expect(badCustom.status).toBe(400);

    // Valid custom date range returns 200 with matched boundaries
    const goodCustom = await fetch(
      `${baseUrl}/api/dashboard/owner-overview?preset=custom&start_date=2026-08-01&end_date=2026-08-15`,
      { headers: { Authorization: `Bearer ${ownerSession.token}` } }
    );
    expect(goodCustom.status).toBe(200);
    const customPayload: OwnerDashboardOverviewResponse = await goodCustom.json();
    expect(customPayload.period.preset).toBe('custom');
    expect(customPayload.period.start_date).toBe('2026-08-01');
    expect(customPayload.period.end_date).toBe('2026-08-15');
    expect(customPayload.period.day_count).toBe(15);
  });

  it('2. Separates Customer Direct A/R from Steadfast COD, separates Supplier Advances from A/P, excludes unreceived POs from overdue, and computes Courier 8 payout metrics without mixing estimates', () => {
    const overview = db.getOwnerDashboardOverview({ preset: '30d' });

    // Direct Customer A/R must equal sum of direct unpaid customer balances (never including Steadfast COD)
    let directCustTotal = 0;
    for (const cust of db.customers.values()) {
      if (cust.is_anonymous || cust.id === 'cust_walkin_anon') continue;
      const invs = db.getCustomerDirectUnpaidInvoices(cust.id);
      directCustTotal += invs.reduce((s, r) => s + r.due, 0);
    }
    expect(overview.customer_credit.total_due).toBeCloseTo(directCustTotal, 2);

    // Ensure confirmed_delivery_charges only sums bookings with actual_charge != null
    const bookings = Array.from(db.courierBookings.values());
    const confirmedSum = bookings
      .filter((b) => b.actual_charge !== undefined && b.actual_charge !== null)
      .reduce((s, b) => s + Number(b.actual_charge || 0), 0);
    expect(overview.courier_control.confirmed_delivery_charges).toBeCloseTo(confirmedSum, 2);

    // Supplier Advances (1120) must equal sum of supplier.advance_balance and remain separate from Trade A/P
    const totalAdv = Array.from(db.suppliers.values()).reduce(
      (s, sup) => s + Number(sup.advance_balance || 0),
      0
    );
    expect(overview.purchasing_payables.supplier_advances_total).toBeCloseTo(totalAdv, 2);

    // Open unreceived POs (status === 'ordered') are tracked in open_purchase_orders_count, never as overdue A/P
    const orderedPOs = Array.from(db.purchaseOrders.values()).filter((po) => po.status === 'ordered');
    expect(overview.purchasing_payables.open_purchase_orders_count).toBe(orderedPOs.length);

    // Verify all 8 Courier Expected Payout fields exist and follow accounting identity
    const cc = overview.courier_control;
    const expectedFromFormula =
      cc.gross_cod_awaiting_settlement -
      cc.confirmed_delivery_charges -
      cc.cod_service_fees -
      cc.vat_tax_and_adjustments;
    expect(cc.expected_net_payout).toBeCloseTo(expectedFromFormula, 2);
    expect(cc.remaining_payout_due).toBeGreaterThanOrEqual(0);

    // Channel restriction: only Walk-in/POS and Messenger orders appear in channel_mix
    expect(
      overview.sales_performance.channel_mix.walk_in_orders +
        overview.sales_performance.channel_mix.messenger_orders
    ).toBe(overview.sales_performance.channel_mix.total_orders);
  });
});
