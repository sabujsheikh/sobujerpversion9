import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB } from '../server/db';
import { ROUTE_PERMISSION_MAP } from '../server/routePermissions';

describe('Phase 2: Duplicate Order Detection & Instant Order Acknowledgment', () => {
  let db: MirageDB;
  let productA: string;
  let productB: string;

  beforeEach(() => {
    db = new MirageDB({ disablePersistence: true });
    const activeProds = Array.from(db.products.values()).filter(p => !p.is_bundle && p.active);
    productA = activeProds[0].id;
    productB = activeProds[1].id;

    // Ensure healthy shop stock so orders create cleanly
    db.receiveImportedStock({
      product_id: productA,
      warehouse_id: 'wh_shop',
      qty_received: 20,
      landed_cost_per_unit: 1200,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
    db.receiveImportedStock({
      product_id: productB,
      warehouse_id: 'wh_shop',
      qty_received: 20,
      landed_cost_per_unit: 1400,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
  });

  it('detects duplicate orders by normalized BD phone within window and flags overlapping SKUs', () => {
    const order = db.createOrder({
      customer_name: 'Arif Islam',
      customer_phone: '01999033027',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productA, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const matches = db.findDuplicateOrders({
      customer_phone: '+8801999033027',
      items: [{ product_id: productA, quantity: 2 }],
    });

    expect(matches).toHaveLength(1);
    expect(matches[0].order_id).toBe(order.id);
    expect(matches[0].exact_item_overlap).toBe(true);
    expect(matches[0].match_reasons.some(r => r.includes('Same phone'))).toBe(true);
    expect(matches[0].match_reasons.some(r => r.includes('Overlapping product'))).toBe(true);

    // Different product still flags phone match without exact item overlap
    const nonOverlap = db.findDuplicateOrders({
      customer_phone: '01999033027',
      items: [{ product_id: productB, quantity: 1 }],
    });
    expect(nonOverlap).toHaveLength(1);
    expect(nonOverlap[0].exact_item_overlap).toBe(false);
  });

  it('respects configurable duplicate window hours and ignores cancelled orders', () => {
    const oldOrder = db.createOrder({
      customer_name: 'Tanvir Ahmed',
      customer_phone: '01711223344',
      delivery_address: 'Dhanmondi, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productA, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    // Move order timestamp to 72 hours ago
    oldOrder.created_at = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();

    expect(db.findDuplicateOrders({ customer_phone: '01711223344' })).toHaveLength(0);
    expect(db.findDuplicateOrders({ customer_phone: '01711223344', window_hours: 96 })).toHaveLength(1);

    // Cancelled orders must not trigger duplicate warnings
    oldOrder.created_at = new Date().toISOString();
    db.cancelOrder(oldOrder.id, 'Duplicate order', 'usr_owner', 'Owner');
    expect(db.findDuplicateOrders({ customer_phone: '01711223344' })).toHaveLength(0);
  });

  it('detects duplicate Merchant Parcel ID regardless of phone', () => {
    const dsOrder = db.createOrder({
      order_type: 'merchant_fulfillment',
      merchant_name: 'Luxe Drop BD',
      parcel_id: 'PCL-9981',
      customer_name: 'Sadia Khan',
      customer_phone: '01811223344',
      delivery_address: 'Uttara, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productA, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const matches = db.findDuplicateOrders({
      customer_phone: '01700998877',
      parcel_id: 'pcl-9981',
    });

    expect(matches).toHaveLength(1);
    expect(matches[0].order_id).toBe(dsOrder.id);
    expect(matches[0].match_reasons.some(r => r.includes('Parcel ID'))).toBe(true);
  });

  it('acknowledges instant delivery orders idempotently and rejects non-instant orders', () => {
    const instantOrder = db.createOrder({
      customer_name: 'Nadia Chowdhury',
      customer_phone: '01611223344',
      delivery_address: 'Gulshan 2, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'instant_delivery',
      instant_delivery_provider: 'pathao',
      items: [{ product_id: productA, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const acked = db.acknowledgeInstantOrder(instantOrder.id, 'usr_pack', 'Packer One');
    expect(acked.instant_acknowledged_at).toBeTruthy();
    expect(acked.instant_acknowledged_by).toBe('usr_pack');
    expect(acked.instant_acknowledged_by_name).toBe('Packer One');

    const firstTs = acked.instant_acknowledged_at;
    const ackedAgain = db.acknowledgeInstantOrder(instantOrder.id, 'usr_other', 'Packer Two');
    expect(ackedAgain.instant_acknowledged_at).toBe(firstTs);
    expect(ackedAgain.instant_acknowledged_by).toBe('usr_pack');

    const standardOrder = db.createOrder({
      customer_name: 'Standard Customer',
      customer_phone: '01799887766',
      delivery_address: 'Mirpur 10, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productA, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    expect(() =>
      db.acknowledgeInstantOrder(standardOrder.id, 'usr_pack', 'Packer One')
    ).toThrow(/Only Instant Delivery orders/);
  });

  it('registers Phase 2 routes in ROUTE_PERMISSION_MAP', () => {
    expect(ROUTE_PERMISSION_MAP['POST /api/orders/check-duplicate']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/orders/:id/acknowledge-instant']).toBeDefined();
  });
});
