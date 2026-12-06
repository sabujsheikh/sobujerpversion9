import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB } from '../server/db';
import { ROUTE_PERMISSION_MAP } from '../server/routePermissions';

describe('Phase 4: Weekly Stock Check & Store/Outlet Dual-Location Visibility', () => {
  let localDb: MirageDB;
  let productA: string;
  let productB: string;

  beforeEach(() => {
    localDb = new MirageDB({ disablePersistence: true });
    const activeProds = Array.from(localDb.products.values()).filter(
      (p) => !p.is_bundle && p.active
    );
    productA = activeProds[0].id;
    productB = activeProds[1].id;

    localDb.receiveImportedStock({
      product_id: productA,
      warehouse_id: 'wh_main',
      qty_received: 10,
      landed_cost_per_unit: 1200,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
    localDb.receiveImportedStock({
      product_id: productB,
      warehouse_id: 'wh_shop',
      qty_received: 6,
      landed_cost_per_unit: 1500,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
  });

  it('creates a Weekly Stock Check session, tracks live variances, and finalizes shortages & overages with balanced GL journals', () => {
    const startInvA = localDb.inventory.get(`${productA}_wh_main`)!.on_hand;
    const startInvB = localDb.inventory.get(`${productB}_wh_main`)?.on_hand || 0;

    const session = localDb.createStockCheckSession({
      warehouse_id: 'wh_main',
      product_ids: [productA, productB],
      notes: 'Friday cycle count',
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    expect(session.status).toBe('draft');
    expect(session.warehouse_id).toBe('wh_main');
    expect(session.items).toHaveLength(2);

    // Shortage of 2 units on productA, overage of 3 units on productB
    const countedA = startInvA - 2;
    const countedB = startInvB + 3;

    const updated = localDb.updateStockCheckSession(session.id, {
      counts: [
        { product_id: productA, counted_qty: countedA, reason: 'Damaged tester' },
        { product_id: productB, counted_qty: countedB, reason: 'Found unlogged carton' },
      ],
    });

    const itemA = updated.items.find((i) => i.product_id === productA)!;
    const itemB = updated.items.find((i) => i.product_id === productB)!;
    expect(itemA.variance).toBe(-2);
    expect(itemB.variance).toBe(3);
    expect(updated.total_variance_units).toBe(1);

    const journalsBefore = localDb.journalEntries.length;
    const movementsBefore = localDb.stockMovements.length;

    const finalized = localDb.finalizeStockCheckSession(
      session.id,
      'usr_owner',
      'Owner'
    );

    expect(finalized.status).toBe('completed');
    expect(finalized.completed_at).toBeTruthy();

    // Inventory on_hand matches physical counts
    expect(localDb.inventory.get(`${productA}_wh_main`)!.on_hand).toBe(countedA);
    expect(localDb.inventory.get(`${productB}_wh_main`)!.on_hand).toBe(countedB);

    // Stock movements recorded as ADJUSTMENT with check_number reference
    const addedMovements = localDb.stockMovements.slice(
      0,
      localDb.stockMovements.length - movementsBefore
    );
    expect(addedMovements).toHaveLength(2);
    expect(addedMovements.every((m) => m.movement_reason === 'ADJUSTMENT')).toBe(true);
    expect(addedMovements.every((m) => m.reference_id === finalized.check_number)).toBe(true);

    // Balanced GL journals posted for both shortage and overage
    const allJournals = localDb.journalEntries;
    expect(allJournals.length).toBe(journalsBefore + 2);
    const shortageJournal = allJournals.find(
      (j) => j.reference_id === finalized.check_number && j.event === 'stock_check_shortage'
    );
    const overageJournal = allJournals.find(
      (j) => j.reference_id === finalized.check_number && j.event === 'stock_check_overage'
    );
    expect(shortageJournal).toBeDefined();
    expect(overageJournal).toBeDefined();

    for (const j of [shortageJournal!, overageJournal!]) {
      const debits = j.lines.reduce((s, l) => s + l.debit, 0);
      const credits = j.lines.reduce((s, l) => s + l.credit, 0);
      expect(Math.round(debits * 100)).toBe(Math.round(credits * 100));
    }

    expect(shortageJournal!.lines.some((l) => l.account_id === 'acc_damaged_exp' && l.debit > 0)).toBe(true);
    expect(shortageJournal!.lines.some((l) => l.account_id === 'acc_inventory' && l.credit > 0)).toBe(true);
    expect(overageJournal!.lines.some((l) => l.account_id === 'acc_inventory' && l.debit > 0)).toBe(true);
    expect(overageJournal!.lines.some((l) => l.account_id === 'acc_other_inc' && l.credit > 0)).toBe(true);
  });

  it('rejects negative physical counts and atomically blocks finalizing below reserved order stock', () => {
    // Reserve 2 units of productB in wh_shop via an active confirmed order
    localDb.createOrder({
      customer_name: 'Nadia Rahman',
      customer_phone: '01722334455',
      delivery_address: 'Dhanmondi, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productB, quantity: 2 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const shopInvBefore = localDb.inventory.get(`${productB}_wh_shop`)!;
    expect(shopInvBefore.reserved).toBeGreaterThanOrEqual(2);
    const startOnHandA = localDb.inventory.get(`${productA}_wh_shop`)?.on_hand || 0;

    const session = localDb.createStockCheckSession({
      warehouse_id: 'wh_shop',
      product_ids: [productA, productB],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    // Reject negative count on update
    expect(() =>
      localDb.updateStockCheckSession(session.id, {
        counts: [{ product_id: productA, counted_qty: -1 }],
      })
    ).toThrow(/non-negative whole number/);

    // Set productA valid delta (+2) and productB below reserved (1 < reserved)
    localDb.updateStockCheckSession(session.id, {
      counts: [
        { product_id: productA, counted_qty: startOnHandA + 2 },
        { product_id: productB, counted_qty: shopInvBefore.reserved - 1 },
      ],
    });

    expect(() =>
      localDb.finalizeStockCheckSession(session.id, 'usr_owner', 'Owner')
    ).toThrow(/reserved for active orders/);

    // Atomic rollback: neither productA nor productB mutated, session remains draft
    expect(localDb.inventory.get(`${productA}_wh_shop`)?.on_hand || 0).toBe(startOnHandA);
    expect(localDb.stockChecks.get(session.id)!.status).toBe('draft');
  });

  it('cancels a draft stock check without touching inventory or GL and blocks subsequent finalization', () => {
    const startOnHand = localDb.inventory.get(`${productA}_wh_main`)!.on_hand;
    const movementsBefore = localDb.stockMovements.length;
    const journalsBefore = localDb.journalEntries.length;

    const session = localDb.createStockCheckSession({
      warehouse_id: 'wh_main',
      product_ids: [productA],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    localDb.updateStockCheckSession(session.id, {
      counts: [{ product_id: productA, counted_qty: startOnHand - 1 }],
    });

    const cancelled = localDb.cancelStockCheckSession(session.id, 'usr_owner', 'Owner');
    expect(cancelled.status).toBe('cancelled');
    expect(localDb.inventory.get(`${productA}_wh_main`)!.on_hand).toBe(startOnHand);
    expect(localDb.stockMovements.length).toBe(movementsBefore);
    expect(localDb.journalEntries.length).toBe(journalsBefore);

    expect(() =>
      localDb.finalizeStockCheckSession(session.id, 'usr_owner', 'Owner')
    ).toThrow(/already cancelled/);
  });

  it('exposes distinct Main Store and Outlet stock fields in getStockReport() and registers stock-check route permissions', () => {
    const report = localDb.getStockReport({ location: 'all', page_size: 500 });
    const rowA = report.products.find((r) => r.id === productA);
    const rowB = report.products.find((r) => r.id === productB);

    expect(rowA).toBeDefined();
    expect(rowB).toBeDefined();
    expect(rowA!.store_on_hand).toBe(localDb.inventory.get(`${productA}_wh_main`)!.on_hand);
    expect(rowA!.store_available).toBe(
      Math.max(0, localDb.inventory.get(`${productA}_wh_main`)!.on_hand - localDb.inventory.get(`${productA}_wh_main`)!.reserved)
    );
    expect(rowB!.outlet_on_hand).toBe(localDb.inventory.get(`${productB}_wh_shop`)!.on_hand);
    expect(rowB!.outlet_available).toBe(
      Math.max(0, localDb.inventory.get(`${productB}_wh_shop`)!.on_hand - localDb.inventory.get(`${productB}_wh_shop`)!.reserved)
    );

    expect(ROUTE_PERMISSION_MAP['GET /api/inventory/stock-checks']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/inventory/stock-checks']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['PUT /api/inventory/stock-checks/:id']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/inventory/stock-checks/:id/finalize']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/inventory/stock-checks/:id/cancel']).toBeDefined();
  });
});
