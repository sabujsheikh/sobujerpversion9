import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createApp } from '../server.ts';
import { db } from '../server/db';
import type { Product, ProductStockHistoryResponse, StockMovement, User } from '../src/types';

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

describe('Product Stock History — Running Balance, Filtering, Parties & Cost RBAC', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';

  let ownerSession: { token: string; user: User };
  let packingSession: { token: string; user: User };

  const testProductId = 'prod_test_stock_hist_001';
  const testOrderId = 'ord_test_hist_001';
  const testPoId = 'po_test_hist_001';
  const addedMovementIds: string[] = [];

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);

    const testProduct: Product = {
      id: testProductId,
      sku: 'TST-HIST-001',
      name: 'Test Oud Reserve',
      display_name: 'Mirage Test Oud Reserve EDP 100ML',
      brand: 'Mirage',
      concentration: 'EDP',
      size_variant: '100ML',
      barcode: '8800123499001',
      category_id: 'cat_woody',
      category_name: 'Woody',
      selling_price: 4500,
      avg_cost: 2800,
      stock_on_hand: 11,
      stock_reserved: 0,
      stock_available: 11,
      low_stock_threshold: 3,
      is_bundle: false,
      active: true,
      created_at: '2026-10-01T06:00:00.000Z',
    };
    db.products.set(testProductId, testProduct);

    db.orders.set(testOrderId, {
      id: testOrderId,
      invoice_number: 'INV-TEST-8841',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      status: 'delivered',
      customer_id: 'cust_test_hist',
      customer_name: 'Nadia Rahman',
      customer_phone: '01711223344',
      delivery_address_text: 'Banani, Dhaka',
      order_barcode: 'ORD-TEST-8841',
      items: [],
      subtotal: 9000,
      discount_amount: 0,
      delivery_charge: 70,
      total: 9070,
      paid_amount: 9070,
      due_amount: 0,
      payments: [],
      created_by: 'usr_owner',
      created_by_name: 'Sobuj Owner',
      created_at: '2026-10-10T08:00:00.000Z',
      updated_at: '2026-10-10T08:00:00.000Z',
    });

    db.purchaseOrders.set(testPoId, {
      id: testPoId,
      po_number: 'PO-TEST-4402',
      supplier_id: 'supp_test_dubai',
      supplier_name: 'Al Haramain Imports LLC',
      target_warehouse_id: 'wh_main',
      target_warehouse_name: 'Main Warehouse',
      order_date: '2026-10-03',
      currency: 'BDT',
      exchange_rate: 1,
      status: 'received',
      items: [],
      subtotal_bdt: 28000,
      freight_total_bdt: 0,
      customs_duty_total_bdt: 0,
      other_costs_bdt: 0,
      total_amount_bdt: 28000,
      amount_paid_bdt: 28000,
      payment_status: 'paid',
      created_by: 'usr_owner',
      created_by_name: 'Sobuj Owner',
      created_at: '2026-10-03T06:00:00.000Z',
      updated_at: '2026-10-03T06:00:00.000Z',
    });

    const fixtures: StockMovement[] = [
      {
        id: 'mov_hist_1',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'OPENING_BALANCE',
        quantity_delta: 5,
        unit_cost: 2800,
        total_cost: 14000,
        reference_id: 'OB-2026-01',
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Owner',
        notes: 'Initial opening stock',
        created_at: '2026-10-01T08:00:00.000Z',
      },
      {
        id: 'mov_hist_2',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'PO_RECEIVING',
        quantity_delta: 10,
        unit_cost: 2800,
        total_cost: 28000,
        reference_id: testPoId,
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Owner',
        notes: 'Received batch from Dubai',
        created_at: '2026-10-03T10:00:00.000Z',
      },
      {
        id: 'mov_hist_3',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'SALE',
        quantity_delta: -3,
        unit_cost: 2800,
        total_cost: 8400,
        reference_id: testOrderId,
        created_by: 'usr_sales',
        created_by_name: 'Tanvir Sales',
        notes: 'Messenger order dispatched',
        created_at: '2026-10-10T11:30:00.000Z',
      },
      {
        id: 'mov_hist_4',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'TRANSFER',
        quantity_delta: -2,
        unit_cost: 2800,
        total_cost: 5600,
        reference_id: 'TRF-2026-009',
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Owner',
        notes: 'Transferred from Main Warehouse to Banani Outlet',
        created_at: '2026-10-12T09:00:00.000Z',
      },
      {
        id: 'mov_hist_5',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_outlet',
        warehouse_name: 'Banani Outlet',
        movement_reason: 'TRANSFER',
        quantity_delta: 2,
        unit_cost: 2800,
        total_cost: 5600,
        reference_id: 'TRF-2026-009',
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Owner',
        notes: 'Transferred from Main Warehouse to Banani Outlet',
        created_at: '2026-10-12T09:00:01.000Z',
      },
      {
        id: 'mov_hist_6',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'ADJUSTMENT',
        quantity_delta: 1,
        unit_cost: 2800,
        total_cost: 2800,
        reference_id: 'CHK-2026-101',
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Owner',
        notes: 'Found extra sealed unit during shelf audit',
        created_at: '2026-10-15T14:00:00.000Z',
      },
      {
        id: 'mov_hist_7',
        product_id: testProductId,
        product_name: 'Mirage Test Oud Reserve EDP 100ML',
        sku: 'TST-HIST-001',
        warehouse_id: 'wh_main',
        warehouse_name: 'Main Warehouse',
        movement_reason: 'DAMAGE',
        quantity_delta: -2,
        unit_cost: 2800,
        total_cost: 5600,
        reference_id: 'DMG-2026-04',
        created_by: 'usr_pack',
        created_by_name: 'Kalam Packing',
        notes: 'Broken atomizer cap in transit',
        created_at: '2026-10-18T16:15:00.000Z',
      },
    ];

    for (const m of fixtures) {
      db.stockMovements.push(m);
      addedMovementIds.push(m.id);
    }
  });

  afterAll(async () => {
    for (let i = db.stockMovements.length - 1; i >= 0; i--) {
      if (addedMovementIds.includes(db.stockMovements[i].id)) {
        db.stockMovements.splice(i, 1);
      }
    }
    db.products.delete(testProductId);
    db.orders.delete(testOrderId);
    db.purchaseOrders.delete(testPoId);
    await closeServer();
  });

  it('computes accurate chronological running balances, inflow/outflow totals, reference numbers, and associated parties', () => {
    const ascHistory = db.getProductStockHistory(testProductId, {
      sort_order: 'asc',
      page_size: 50,
    });

    // Summary: Opening(5) + PO(10) + TransferIn(2) + PosAdj(1) = 18 inflow
    // Outflow: Sale(3) + TransferOut(2) + Damage(2) = 7 outflow -> 18 - 7 = 11 current_stock
    expect(ascHistory.summary.total_inflow).toBe(18);
    expect(ascHistory.summary.total_outflow).toBe(7);
    expect(ascHistory.summary.current_stock).toBe(11);
    expect(ascHistory.summary.positive_adjustments).toBe(1);
    expect(ascHistory.summary.total_inflow - ascHistory.summary.total_outflow).toBe(
      ascHistory.summary.current_stock
    );

    const rows = ascHistory.movements;
    expect(rows).toHaveLength(7);

    // Check chronological previous_quantity -> new_quantity chain
    expect(rows.map(r => [r.previous_quantity, r.quantity_delta, r.new_quantity])).toEqual([
      [0, 5, 5],
      [5, 10, 15],
      [15, -3, 12],
      [12, -2, 10],
      [10, 2, 12],
      [12, 1, 13],
      [13, -2, 11],
    ]);

    // Check resolved reference numbers and associated parties
    const poRow = rows[1];
    expect(poRow.reference_number).toBe('PO-TEST-4402');
    expect(poRow.party_name).toBe('Al Haramain Imports LLC');
    expect(poRow.party_type).toBe('supplier');

    const saleRow = rows[2];
    expect(saleRow.reference_number).toBe('INV-TEST-8841');
    expect(saleRow.party_name).toBe('Nadia Rahman');
    expect(saleRow.party_type).toBe('customer');

    const transferOutRow = rows[3];
    expect(transferOutRow.party_type).toBe('warehouse');
    expect(transferOutRow.party_name).toBe('Banani Outlet');

    const transferInRow = rows[4];
    expect(transferInRow.party_type).toBe('warehouse');
    expect(transferInRow.party_name).toBe('Main Warehouse');

    const adjRow = rows[5];
    expect(adjRow.party_type).toBe('staff');
    expect(adjRow.party_name).toBe('Sobuj Owner');
  });

  it('preserves true historical running balance when filtering by transaction type, date range, or search', () => {
    // Filter only SALE movements -> running balance at that sale must still be 15 -> 12 (not 0 -> -3!)
    const saleOnly = db.getProductStockHistory(testProductId, {
      movement_reason: 'SALE',
    });
    expect(saleOnly.total).toBe(1);
    expect(saleOnly.movements[0].reference_number).toBe('INV-TEST-8841');
    expect(saleOnly.movements[0].previous_quantity).toBe(15);
    expect(saleOnly.movements[0].new_quantity).toBe(12);

    // Filter by date range covering 2026-10-12 to 2026-10-15 (in Asia/Dhaka)
    const midOctober = db.getProductStockHistory(testProductId, {
      date_from: '2026-10-12',
      date_to: '2026-10-15',
      sort_order: 'asc',
    });
    expect(midOctober.movements.map(m => m.id)).toEqual(['mov_hist_4', 'mov_hist_5', 'mov_hist_6']);
    expect(midOctober.movements[0].previous_quantity).toBe(12);
    expect(midOctober.movements[2].new_quantity).toBe(13);

    // Search by party name
    const bySupplier = db.getProductStockHistory(testProductId, {
      search: 'Al Haramain',
    });
    expect(bySupplier.total).toBe(1);
    expect(bySupplier.movements[0].id).toBe('mov_hist_2');

    // Warehouse-scoped running balance (wh_outlet only has +2 transfer in -> current_stock = 2)
    const outletOnly = db.getProductStockHistory(testProductId, {
      warehouse_id: 'wh_outlet',
    });
    expect(outletOnly.summary.current_stock).toBe(2);
    expect(outletOnly.movements[0].previous_quantity).toBe(0);
    expect(outletOnly.movements[0].new_quantity).toBe(2);
  });

  it('masks unit_cost, total_cost, and avg_cost on HTTP API for users without view_cost_margin', async () => {
    const ownerRes = await fetch(
      `${baseUrl}/api/reports/stock/${testProductId}/history?sort_order=desc`,
      { headers: { Authorization: `Bearer ${ownerSession.token}` } }
    );
    expect(ownerRes.status).toBe(200);
    const ownerData: ProductStockHistoryResponse = await ownerRes.json();
    expect(ownerData.product.avg_cost).toBe(2800);
    expect(ownerData.movements[0].unit_cost).toBe(2800);
    expect(ownerData.movements[0].total_cost).toBe(5600);

    // Packing user lacks view_cost_margin (or if packing lacks view_inventory_reports, check status cleanly)
    const packRes = await fetch(
      `${baseUrl}/api/reports/stock/${testProductId}/history?sort_order=desc`,
      { headers: { Authorization: `Bearer ${packingSession.token}` } }
    );
    if (packRes.status === 200) {
      const packData: ProductStockHistoryResponse = await packRes.json();
      expect(packData.product.avg_cost).toBeNull();
      for (const m of packData.movements) {
        expect(m.unit_cost).toBeNull();
        expect(m.total_cost).toBeNull();
      }
    } else {
      expect(packRes.status).toBe(403);
    }
  });
});
