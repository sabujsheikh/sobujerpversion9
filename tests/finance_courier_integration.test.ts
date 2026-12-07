import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import {
  CourierProviderNotConfiguredError,
  getCourierAdapter,
  listCourierAdapters,
} from '../server/courierService';
import { computeCustomerRfm } from '../src/lib/customerRfm';
import { computeOrderFinancialMetrics } from '../src/lib/orderFinancials';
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

function getSumForAccountInJournals(
  entries: typeof db.journalEntries,
  referenceId: string,
  accountId: string
): { debit: number; credit: number } {
  let debit = 0;
  let credit = 0;
  for (const je of entries) {
    if (je.reference_id === referenceId && !je.is_reversed) {
      for (const l of je.lines) {
        if (l.account_id === accountId) {
          debit += l.debit || 0;
          credit += l.credit || 0;
        }
      }
    }
  }
  return { debit: Math.round(debit * 100) / 100, credit: Math.round(credit * 100) / 100 };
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

describe('Mirage ERP — Order, Accounting, Multi-Courier & RFM Integration', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  let ownerSession: { token: string; user: User };
  let accountantSession: { token: string; user: User };
  let salesSession: { token: string; user: User };

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    accountantSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedPw);
    salesSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw);
  });

  afterAll(async () => {
    await closeServer();
  });

  it('1. Multi-courier registry: Steadfast active, Pathao/CarryBee throw honest unconfigured error, and NO RedX exists', async () => {
    const adapters = listCourierAdapters();
    const ids = adapters.map((a) => a.id);
    expect(ids).toEqual(['steadfast', 'pathao', 'carrybee']);
    expect(ids).not.toContain('redx');

    const steadfast = getCourierAdapter('steadfast');
    expect(steadfast.supports_live_booking).toBe(true);
    expect(steadfast.integration_mode).toBe('live_api');

    for (const futureId of ['pathao', 'carrybee'] as const) {
      const adapter = getCourierAdapter(futureId);
      expect(adapter.supports_live_booking).toBe(false);
      expect(adapter.integration_mode).toBe('manual_tariff_ready');
      expect(adapter.isConfigured()).toBe(false);
      await expect(
        adapter.createConsignment({} as Order)
      ).rejects.toBeInstanceOf(CourierProviderNotConfiguredError);
    }

    expect(() => getCourierAdapter('redx')).toThrow();
  });

  it('2. Pre-delivery payment hits Customer Advance (2020) and clears cleanly at courier delivery without double-counting revenue or COGS', () => {
    const product = pickAvailableProduct(1000)!;
    expect(product).toBeTruthy();

    const advanceAmt = 500;
    const deliveryCharge = 70;
    const order = db.createOrder({
      customer_name: 'Advance Flow Customer',
      customer_phone: '01781112233',
      delivery_address: 'Banani Road 11, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      courier_provider: 'steadfast',
      delivery_charge: deliveryCharge,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      payment_info: [
        {
          method: 'bkash',
          amount: advanceAmt,
          account_id: 'acc_bkash',
          transaction_ref: 'BK-ADV-101',
        },
      ],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });

    // At order creation: NO revenue recognized yet; advance sits in acc_cust_adv (2020)
    const journalsAfterCreate = db.journalEntries;
    expect(getSumForAccountInJournals(journalsAfterCreate, order.id, 'acc_sales_rev').credit).toBe(0);
    expect(getSumForAccountInJournals(journalsAfterCreate, order.id, 'acc_cust_adv').credit).toBe(advanceAmt);
    expect(getSumForAccountInJournals(journalsAfterCreate, order.id, 'acc_bkash').debit).toBe(advanceAmt);

    // Pack + Book Steadfast + Deliver via syncCourierStatus (twice to verify idempotency)
    db.packOrder({
      order_id: order.id,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    db.recordCourierBooking({
      order_id: order.id,
      provider: 'steadfast',
      consignment_id: `CN-${Date.now()}`,
      tracking_code: `TRK-${Date.now()}`,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const booking = Array.from(db.courierBookings.values()).find((b) => b.order_id === order.id)!;
    expect(booking).toBeTruthy();
    expect(booking.cod_amount).toBe(order.total - advanceAmt);

    db.syncCourierStatus({
      booking_id: booking.id,
      new_status: 'delivered',
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    // Repeat delivered sync — must NOT double-post revenue/COGS
    db.syncCourierStatus({
      booking_id: booking.id,
      new_status: 'delivered',
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const journalsAfterDeliver = db.journalEntries;
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_sales_rev').credit).toBe(
      product.selling_price
    );
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_deliv_inc').credit).toBe(
      deliveryCharge
    );
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_cust_adv')).toEqual({
      debit: advanceAmt,
      credit: advanceAmt,
    });
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_courier_rec').debit).toBe(
      order.total - advanceAmt
    );
  });

  it('3. In-house / self-pickup markOrderDelivered posts cash/MFS + Customer AR (1110), respects idempotency, and routes post-delivery collection to 1110', () => {
    const product = pickAvailableProduct(1000)!;
    expect(product).toBeTruthy();

    const order = db.createOrder({
      customer_name: 'Hand Delivery Customer',
      customer_phone: '01811223344',
      delivery_address: 'Dhanmondi 27, Dhaka',
      channel: 'whatsapp',
      fulfillment_method: 'in_house',
      delivery_charge: 60,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });

    const partialCash = 1000;
    const delivered = db.markOrderDelivered({
      order_id: order.id,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
      collect_amount: partialCash,
      payment_method: 'cash',
      payment_account_id: 'acc_cash',
    });

    expect(delivered.status).toBe('delivered');
    expect(delivered.paid_amount).toBe(partialCash);
    expect(delivered.due_amount).toBe(order.total - partialCash);

    // Calling markOrderDelivered a second time is idempotent
    const deliveredAgain = db.markOrderDelivered({
      order_id: order.id,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    expect(deliveredAgain.paid_amount).toBe(partialCash);

    const journalsAfterDeliver = db.journalEntries;
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_cust_rec').debit).toBe(
      order.total - partialCash
    );
    expect(getSumForAccountInJournals(journalsAfterDeliver, order.id, 'acc_cash').debit).toBe(partialCash);

    // Collect remaining balance post-delivery -> must credit Customer AR (1110), NOT Advance (2020)
    db.recordOrderPayment({
      order_id: order.id,
      amount: order.total - partialCash,
      method: 'nagad',
      payment_account_id: 'acc_nagad',
      transaction_ref: 'NG-SETTLE-1',
      actor_id: accountantSession.user.id,
      actor_name: accountantSession.user.name,
    });

    const journalsAfterSettle = db.journalEntries;
    const custAr = getSumForAccountInJournals(journalsAfterSettle, order.id, 'acc_cust_rec');
    expect(custAr.debit).toBe(order.total - partialCash);
    expect(custAr.credit).toBe(order.total - partialCash);
    expect(getSumForAccountInJournals(journalsAfterSettle, order.id, 'acc_cust_adv')).toEqual({
      debit: 0,
      credit: 0,
    });
  });

  it('4. Pre-delivery cancellation reverses Customer Advance (2020) back through explicit refundAccountId', () => {
    const product = pickAvailableProduct(500)!;
    expect(product).toBeTruthy();

    const order = db.createOrder({
      customer_name: 'Refund Target Test',
      customer_phone: '01922334455',
      delivery_address: 'Uttara Sector 7, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      payment_info: [
        {
          method: 'bkash',
          amount: 400,
          account_id: 'acc_bkash',
          transaction_ref: 'BK-REFUND-TEST',
        },
      ],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });

    const cancelled = db.cancelOrder(
      order.id,
      'Customer changed their mind',
      ownerSession.user.id,
      ownerSession.user.name,
      'acc_bank'
    );
    expect(cancelled.status).toBe('cancelled');

    const journals = db.journalEntries;
    expect(getSumForAccountInJournals(journals, order.id, 'acc_cust_adv')).toEqual({
      debit: 400,
      credit: 400,
    });
    expect(getSumForAccountInJournals(journals, order.id, 'acc_bank').credit).toBe(400);
  });

  it('5. Effective-dated tariffs freeze booking charge_breakdown snapshots and shared multi-courier settlements enforce 6035 confirmation', () => {
    const today = new Date().toISOString().slice(0, 10);
    const agreement = db.createCourierPricingAgreement({
      provider: 'pathao',
      effective_from: today,
      inside_dhaka_base: 85,
      sub_dhaka_base: 105,
      outside_dhaka_base: 145,
      base_weight_grams: 1000,
      extra_kg_fee_inside: 20,
      extra_kg_fee_outside: 30,
      cod_fee_percent: 1,
      vat_percent: 0,
      rto_charge_percent: 100,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const product = pickAvailableProduct(500)!;
    expect(product).toBeTruthy();

    const order = db.createOrder({
      customer_name: 'Pathao Tariff Test',
      customer_phone: '01633445566',
      delivery_address: 'Mirpur 10, Dhaka',
      channel: 'website',
      fulfillment_method: 'steadfast',
      courier_provider: 'pathao',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: product.selling_price }],
      actor_id: salesSession.user.id,
      actor_name: salesSession.user.name,
    });

    db.packOrder({
      order_id: order.id,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    db.recordCourierBooking({
      order_id: order.id,
      provider: 'pathao',
      consignment_id: `PTH-${Date.now()}`,
      tracking_code: `PTH-TRK-${Date.now()}`,
      manual: true,
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const booking = Array.from(db.courierBookings.values()).find((b) => b.order_id === order.id)!;
    const originalSnapshotTotal = booking.charge_breakdown?.estimated_total;
    expect(booking.courier_provider).toBe('pathao');
    expect(booking.pricing_agreement_id).toBe(agreement.id);
    expect(db.orders.get(order.id)?.courier_pricing_agreement_id).toBe(agreement.id);
    expect(originalSnapshotTotal).toBeGreaterThan(85);

    // Updating the tariff later must NOT mutate the already-snapshotted booking breakdown
    db.updateCourierPricingAgreement(
      agreement.id,
      { inside_dhaka_base: 199 },
      ownerSession.user.id,
      ownerSession.user.name
    );
    expect(booking.charge_breakdown?.estimated_total).toBe(originalSnapshotTotal);

    // Deliver Pathao booking and create Pathao settlement batch
    db.syncCourierStatus({
      booking_id: booking.id,
      new_status: 'delivered',
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });

    const batch = db.createSettlementBatch({
      date_from: '2020-01-01',
      date_to: '2030-12-31',
      carrier: 'pathao',
      booking_ids: [booking.id],
      deposit_account_id: 'acc_bank',
      item_overrides: [
        {
          booking_id: booking.id,
          base_fee: 85,
          cod_fee: 15,
          vat_fee: 0,
          return_fee: 0,
          actual_courier_charge: 100,
        },
      ],
      actor_id: accountantSession.user.id,
      actor_name: accountantSession.user.name,
    });

    expect(batch.carrier).toBe('pathao');
    expect(batch.total_base_fee).toBe(85);
    expect(batch.total_cod_fee).toBe(15);

    // Discrepancy with confirm_discrepancy: false must throw
    expect(() =>
      db.postSettlementBatch(batch.id, {
        deposit_account_id: 'acc_bank',
        actual_bank_payout: batch.net_calculated_payout - 25,
        confirm_discrepancy: false,
        actor_id: accountantSession.user.id,
        actor_name: accountantSession.user.name,
      })
    ).toThrow();

    // Confirmed discrepancy posts balanced GL 6035 & marks settled payout non-cash ('bank')
    const posted = db.postSettlementBatch(batch.id, {
      deposit_account_id: 'acc_bank',
      actual_bank_payout: batch.net_calculated_payout - 25,
      discrepancy_notes: 'Confirmed fee variance',
      confirm_discrepancy: true,
      actor_id: accountantSession.user.id,
      actor_name: accountantSession.user.name,
    });
    expect(posted.status).toBe('posted');
    const journals = db.journalEntries;
    expect(getSumForAccountInJournals(journals, batch.id, 'acc_courier_discrepancy').debit).toBe(25);
    expect(getSumForAccountInJournals(journals, batch.id, 'acc_courier_exp').debit).toBe(100);
    const updatedOrder = db.orders.get(order.id)!;
    expect(updatedOrder.payments.some((p) => p.method === 'bank' && p.status === 'completed')).toBe(true);
  });

  it('6. Daily cash overage variance posts on session_date, Payment Account Statement matches closing balance, and Order Financial Adjustments balance & audit', () => {
    const testDate = '2026-12-01';
    const regLog = db.reconcileDailyCashRegister({
      session_date: testDate,
      opening_float: 1000,
      cash_sales_inflow: 500,
      cash_outflow: 0,
      expected_closing_cash: 1500,
      actual_cash_count: 1650,
      notes: 'Overage count test',
      actor_id: accountantSession.user.id,
      actor_name: accountantSession.user.name,
    });
    expect(regLog.variance).toBe(150);
    const overageJe = db.journalEntries.find((j) => j.reference_id === regLog.id);
    expect(overageJe).toBeTruthy();
    expect(overageJe!.date).toBe(testDate);

    // Payment account statement check
    const cashPayAcc = db.getPaymentAccounts().find((a) => a.linked_chart_account_id === 'acc_cash')!;
    const stmt = db.getPaymentAccountStatement(cashPayAcc.id, '2020-01-01', '2030-12-31');
    expect(typeof stmt.opening_balance).toBe('number');
    expect(typeof stmt.closing_balance).toBe('number');
    expect(
      Math.round((stmt.opening_balance + stmt.total_inflow - stmt.total_outflow) * 100) / 100
    ).toBe(Math.round(stmt.closing_balance * 100) / 100);

    // Owner financial adjustment check + computeOrderFinancialMetrics compatibility
    const anyOrder = Array.from(db.orders.values())[0];
    const adjRes = db.createOrderFinancialAdjustment({
      order_id: anyOrder.id,
      adjustment_type: 'courier_variance',
      direction: 'decrease_profit',
      amount: 45,
      offset_account_id: 'acc_courier_rec',
      reason: 'Courier invoice weight variance adjustment',
      actor_id: ownerSession.user.id,
      actor_name: ownerSession.user.name,
    });
    expect(adjRes.adjustment.amount).toBe(45);
    expect(adjRes.journal_entry.total_debit).toBe(45);
    expect(adjRes.journal_entry.total_credit).toBe(45);

    const metrics = computeOrderFinancialMetrics(adjRes.order, undefined, []);
    expect(metrics.adjustments_net).toBeLessThanOrEqual(-45);
  });

  it('7. Customer 0-100 RFM scoring marks new customers with zero outcomes as Unrated and scores active repeat VIPs accurately', () => {
    const newRfm = computeCustomerRfm(
      { id: 'cust_new_test', name: 'Brand New Buyer', phone: '01799887766' },
      [],
      {},
      new Date('2026-12-06T00:00:00Z')
    );
    expect(newRfm.total_score).toBe(0);
    expect(newRfm.reliability_status).toBe('Unrated');
    expect(newRfm.relationship_tier).toBe('New');

    const vipOrders: Order[] = Array.from({ length: 6 }).map((_, idx) => ({
      id: `ord_rfm_${idx}`,
      invoice_number: `INV-RFM-${idx}`,
      order_barcode: `ORD-RFM-${idx}`,
      order_type: 'direct_sale',
      customer_id: 'cust_vip_test',
      customer_name: 'VIP Buyer',
      customer_phone: '01755667788',
      delivery_address_text: 'Gulshan 2, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      status: 'delivered',
      items: [],
      subtotal: 6000,
      discount_amount: 0,
      delivery_charge: 0,
      total: 6000,
      payments: [],
      created_by: ownerSession.user.id,
      created_by_name: ownerSession.user.name,
      transaction_date: '2026-12-01',
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
    }));

    const vipRfm = computeCustomerRfm(
      { id: 'cust_vip_test', name: 'VIP Buyer', phone: '01755667788' },
      vipOrders,
      {},
      new Date('2026-12-06T00:00:00Z')
    );
    expect(vipRfm.recency_score).toBe(30);
    expect(vipRfm.frequency_score).toBe(28);
    expect(vipRfm.monetary_score).toBe(28);
    expect(vipRfm.total_score).toBe(86);
    expect(vipRfm.relationship_tier).toBe('VIP');
    expect(vipRfm.value_tier).toBe('High Value');
    expect(vipRfm.reliability_status).toBe('Reliable');

    // Returning (2 orders) & Review (1 failure out of 3 = 66.7% success) & High Risk (>=30% fail / >=2 fails)
    const returningOrders: Order[] = vipOrders.slice(0, 2).map((o, idx) => ({
      ...o,
      id: `ord_ret_${idx}`,
      customer_id: 'cust_returning',
      customer_phone: '01755001122',
      total: 2500,
      subtotal: 2500,
    }));
    const returningRfm = computeCustomerRfm(
      { id: 'cust_returning', name: 'Returning Buyer', phone: '01755001122' },
      returningOrders,
      {},
      new Date('2026-12-06T00:00:00Z')
    );
    expect(returningRfm.relationship_tier).toBe('Returning');
    expect(returningRfm.reliability_status).toBe('Reliable');

    const reviewOrders: Order[] = [
      { ...vipOrders[0], id: 'ord_rev_1', customer_id: 'cust_rev', status: 'delivered', total: 2000, subtotal: 2000 },
      { ...vipOrders[0], id: 'ord_rev_2', customer_id: 'cust_rev', status: 'delivered', total: 2000, subtotal: 2000 },
      { ...vipOrders[0], id: 'ord_rev_3', customer_id: 'cust_rev', status: 'delivered', total: 2000, subtotal: 2000 },
      { ...vipOrders[0], id: 'ord_rev_4', customer_id: 'cust_rev', status: 'rto', total: 2000, subtotal: 2000 },
    ];
    const reviewRfm = computeCustomerRfm(
      { id: 'cust_rev', name: 'Regular Review Buyer', phone: '01755001133' },
      reviewOrders,
      {},
      new Date('2026-12-06T00:00:00Z')
    );
    expect(reviewRfm.relationship_tier).toBe('Regular');
    expect(reviewRfm.reliability_status).toBe('Review');

    const highRiskOrders: Order[] = [
      { ...vipOrders[0], id: 'ord_hr_1', customer_id: 'cust_hr', status: 'delivered', total: 2000, subtotal: 2000 },
      { ...vipOrders[0], id: 'ord_hr_2', customer_id: 'cust_hr', status: 'rto', total: 2000, subtotal: 2000 },
      { ...vipOrders[0], id: 'ord_hr_3', customer_id: 'cust_hr', status: 'rto', total: 2000, subtotal: 2000 },
    ];
    const highRiskRfm = computeCustomerRfm(
      { id: 'cust_hr', name: 'High Risk Buyer', phone: '01755001144' },
      highRiskOrders,
      {},
      new Date('2026-12-06T00:00:00Z')
    );
    expect(highRiskRfm.reliability_status).toBe('High Risk');
  });

  it('8. Server RBAC & sanitization strip financial fields from GET /api/orders for non-Owners and guard Owner-only endpoints', async () => {
    const salesOrdersRes = await apiReq(baseUrl, salesSession.token, 'GET', '/api/orders?page=1&page_size=10');
    expect(salesOrdersRes.status).toBe(200);
    expect(Array.isArray(salesOrdersRes.json.orders)).toBe(true);
    if (salesOrdersRes.json.orders.length > 0) {
      const sampleOrder = salesOrdersRes.json.orders[0];
      expect('financial_summary' in sampleOrder).toBe(false);
      expect('financial_adjustments' in sampleOrder).toBe(false);
      if (Array.isArray(sampleOrder.items) && sampleOrder.items.length > 0) {
        expect(Number(sampleOrder.items[0].unit_cost_at_sale || 0)).toBe(0);
      }
    }

    const ownerOrdersRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/orders?page=1&page_size=10');
    expect(ownerOrdersRes.status).toBe(200);
    if (ownerOrdersRes.json.orders.length > 0) {
      const ownerOrder = ownerOrdersRes.json.orders[0];
      expect('financial_summary' in ownerOrder).toBe(true);
      expect('settlement_status' in ownerOrder.financial_summary).toBe(true);
      expect('expected_net_payout' in ownerOrder.financial_summary).toBe(true);
      expect('actual_payout_received' in ownerOrder.financial_summary).toBe(true);
      expect('settlement_variance' in ownerOrder.financial_summary).toBe(true);
    }

    const firstOrderId = ownerOrdersRes.json.orders[0]?.id;
    expect(firstOrderId).toBeTruthy();

    // Non-Owner blocked from Owner-only financial adjustment & pricing agreement writes
    expect(
      (
        await apiReq(baseUrl, salesSession.token, 'POST', `/api/orders/${firstOrderId}/financial-adjustments`, {
          adjustment_type: 'other_adjustment',
          direction: 'decrease_profit',
          amount: 10,
          reason: 'Unauthorized',
        })
      ).status
    ).toBe(403);

    expect(
      (
        await apiReq(baseUrl, accountantSession.token, 'POST', `/api/orders/${firstOrderId}/financial-adjustments`, {
          adjustment_type: 'other_adjustment',
          direction: 'decrease_profit',
          amount: 10,
          reason: 'Unauthorized accountant',
        })
      ).status
    ).toBe(403);

    expect(
      (
        await apiReq(baseUrl, ownerSession.token, 'POST', `/api/orders/${firstOrderId}/financial-adjustments`, {
          adjustment_type: 'fee_rebate',
          direction: 'increase_profit',
          amount: 25,
          offset_account_id: 'acc_courier_rec',
          reason: 'Owner rebate credit',
        })
      ).status
    ).toBe(200);

    // Providers endpoint excludes RedX and returns Steadfast, Pathao, CarryBee
    const providersRes = await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/providers');
    expect(providersRes.status).toBe(200);
    const providerIds = (providersRes.json || []).map((p: any) => p.id);
    expect(providerIds).toEqual(['steadfast', 'pathao', 'carrybee']);
    expect(providerIds).not.toContain('redx');

    // RFM endpoint works via HTTP
    const firstCust = Array.from(db.customers.values())[0];
    if (firstCust) {
      const rfmRes = await apiReq(baseUrl, salesSession.token, 'GET', `/api/customers/${firstCust.id}/rfm`);
      expect(rfmRes.status).toBe(200);
      expect(rfmRes.json.rfm.total_score).toBeGreaterThanOrEqual(0);
      expect(rfmRes.json.rfm.total_score).toBeLessThanOrEqual(100);
    }
  });

  it('9. GET /api/orders supports server-side sorting, extended filters, and Owner-only financial_kpis summary', async () => {
    const ownerRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'GET',
      '/api/orders?page=1&page_size=25&sort_by=invoice&sort_dir=asc'
    );
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.json.financial_kpis).toBeTruthy();
    expect(typeof ownerRes.json.financial_kpis.revenue).toBe('number');
    expect(typeof ownerRes.json.financial_kpis.cogs).toBe('number');
    expect(typeof ownerRes.json.financial_kpis.netProfit).toBe('number');

    const seqs = (ownerRes.json.orders || []).map((o: Order) =>
      Number(String(o.invoice_number || '').split('-').pop())
    );
    for (let i = 1; i < seqs.length; i++) {
      if (Number.isFinite(seqs[i - 1]) && Number.isFinite(seqs[i])) {
        expect(seqs[i]).toBeGreaterThanOrEqual(seqs[i - 1]);
      }
    }

    const salesRes = await apiReq(
      baseUrl,
      salesSession.token,
      'GET',
      '/api/orders?page=1&page_size=10&sort_by=date&sort_dir=desc'
    );
    expect(salesRes.status).toBe(200);
    expect('financial_kpis' in salesRes.json).toBe(false);

    const showroomRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'GET',
      '/api/orders?page=1&page_size=25&business_location=showroom'
    );
    expect(showroomRes.status).toBe(200);
    for (const o of showroomRes.json.orders || []) {
      expect(o.channel === 'walk-in' || o.fulfillment_method === 'n_a_walk_in').toBe(true);
    }

    const onlineRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'GET',
      '/api/orders?page=1&page_size=25&business_location=online'
    );
    expect(onlineRes.status).toBe(200);
    for (const o of onlineRes.json.orders || []) {
      expect(o.channel === 'walk-in' || o.fulfillment_method === 'n_a_walk_in').toBe(false);
    }

    const rtoRes = await apiReq(
      baseUrl,
      ownerSession.token,
      'GET',
      '/api/orders?page=1&page_size=25&status=rto'
    );
    expect(rtoRes.status).toBe(200);
    for (const o of rtoRes.json.orders || []) {
      expect(['rto', 'returned']).toContain(o.status);
    }
  });
});
