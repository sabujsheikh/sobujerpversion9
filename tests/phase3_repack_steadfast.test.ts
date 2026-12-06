import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB, db as singletonDb } from '../server/db';
import { courierService, CourierApiUnavailableError } from '../server/courierService';
import { ROUTE_PERMISSION_MAP } from '../server/routePermissions';

describe('Phase 3: Post-Packing Edit (Re-Pack / Re-Book) & Steadfast Outage Backup', () => {
  let localDb: MirageDB;
  let productA: string;
  let productB: string;

  beforeEach(() => {
    localDb = new MirageDB({ disablePersistence: true });
    const activeProds = Array.from(localDb.products.values()).filter(p => !p.is_bundle && p.active);
    productA = activeProds[0].id;
    productB = activeProds[1].id;

    localDb.receiveImportedStock({
      product_id: productA,
      warehouse_id: 'wh_shop',
      qty_received: 10,
      landed_cost_per_unit: 1200,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
    localDb.receiveImportedStock({
      product_id: productB,
      warehouse_id: 'wh_shop',
      qty_received: 5,
      landed_cost_per_unit: 1500,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });
  });

  it('re-opens a packed and Steadfast-booked order cleanly on edit, restores packed stock, flags re-pack & re-book, then clears flags on re-pack and re-book', () => {
    const startInvA = localDb.inventory.get(`${productA}_wh_shop`)!;
    const startOnHandA = startInvA.on_hand;

    const order = localDb.createOrder({
      customer_name: 'Farhan Hossain',
      customer_phone: '01712345678',
      delivery_address: 'Road 11, Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productA, quantity: 2 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    // Pack and book with Steadfast
    localDb.packOrder({
      order_id: order.id,
      actor_id: 'usr_pack',
      actor_name: 'Packer',
    });
    localDb.recordCourierBooking({
      order_id: order.id,
      consignment_id: 987654,
      tracking_code: 'SF-OLD-987',
      actual_charge: 70,
      actor_id: 'usr_pack',
      actor_name: 'Packer',
    });

    expect(localDb.inventory.get(`${productA}_wh_shop`)!.on_hand).toBe(startOnHandA - 2);
    expect(localDb.inventory.get(`${productA}_wh_shop`)!.reserved).toBe(0);

    // Edit packed order: 2x A -> 1x A + 2x B
    const edited = localDb.editOrder({
      order_id: order.id,
      items: [
        { product_id: productA, quantity: 1 },
        { product_id: productB, quantity: 2 },
      ],
      actor_id: 'usr_mod',
      actor_name: 'Moderator',
    });

    // Order status re-opened to confirmed and flagged
    expect(edited.status).toBe('confirmed');
    expect(edited.repack_required).toBe(true);
    expect(edited.repack_reason).toContain('qty 2');
    expect(edited.edit_diff_summary?.length).toBeGreaterThan(0);
    expect(edited.packed_at).toBeUndefined();
    expect(edited.label_printed).toBe(false);
    expect(edited.tracking_verified).toBe(false);

    // Steadfast consignment invalidated and flagged for re-booking
    expect(edited.courier_booked).toBe(false);
    expect(edited.courier_consignment_id).toBeUndefined();
    expect(edited.courier_tracking_code).toBeUndefined();
    expect(edited.courier_rebook_required).toBe(true);
    expect(edited.previous_consignment_id).toBe('987654');
    expect(edited.previous_tracking_code).toBe('SF-OLD-987');
    expect(edited.courier_booking_state).toBe('rebook_required');

    const oldBooking = localDb.courierBookings.get(`BK-${order.id}`);
    expect(oldBooking?.status).toBe('cancelled');

    // Old packed stock restored to on_hand; new items reserved
    const invA = localDb.inventory.get(`${productA}_wh_shop`)!;
    const invB = localDb.inventory.get(`${productB}_wh_shop`)!;
    expect(invA.on_hand).toBe(startOnHandA);
    expect(invA.reserved).toBe(1);
    expect(invB.reserved).toBe(2);

    // Re-packing clears repack_required and records repacked_at
    const repacked = localDb.packOrder({
      order_id: order.id,
      actor_id: 'usr_pack',
      actor_name: 'Packer',
    });
    expect(repacked.status).toBe('packed');
    expect(repacked.repack_required).toBe(false);
    expect(repacked.repacked_at).toBeTruthy();

    // Re-booking clears courier_rebook_required
    const rebooked = localDb.recordCourierBooking({
      order_id: order.id,
      consignment_id: 112233,
      tracking_code: 'SF-NEW-112',
      actual_charge: 70,
      actor_id: 'usr_pack',
      actor_name: 'Packer',
    });
    expect(rebooked.courier_booked).toBe(true);
    expect(rebooked.courier_rebook_required).toBe(false);
    expect(rebooked.courier_booking_state).toBe('booked');
  });

  it('rejects post-pack edit atomically if updated quantity exceeds available stock', () => {
    const order = localDb.createOrder({
      customer_name: 'Rafi',
      customer_phone: '01812345678',
      delivery_address: 'Uttara, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: productB, quantity: 1 }],
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    localDb.packOrder({
      order_id: order.id,
      actor_id: 'usr_pack',
      actor_name: 'Packer',
    });

    const onHandBefore = localDb.inventory.get(`${productB}_wh_shop`)!.on_hand;
    expect(() =>
      localDb.editOrder({
        order_id: order.id,
        items: [{ product_id: productB, quantity: 999 }],
        actor_id: 'usr_mod',
        actor_name: 'Moderator',
      })
    ).toThrow(/available/);

    // Stock and packed status remain untouched on failure
    expect(localDb.orders.get(order.id)!.status).toBe('packed');
    expect(localDb.inventory.get(`${productB}_wh_shop`)!.on_hand).toBe(onHandBefore);
    expect(localDb.inventory.get(`${productB}_wh_shop`)!.reserved).toBe(0);
  });

  it('throws CourierApiUnavailableError in live mode instead of fabricating synthetic tracking IDs and manages retry queue + manual portal booking', async () => {
    const prevConfig = {
      api_key: singletonDb.getCourierPlaintextSecret('api_key'),
      secret_key: singletonDb.getCourierPlaintextSecret('secret_key'),
      base_url: singletonDb.courierApiConfig.base_url,
      is_live: singletonDb.courierApiConfig.is_live,
    };
    const origFetch = globalThis.fetch;

    try {
      singletonDb.updateCourierApiConfig({
        api_key: 'live-steadfast-key-test',
        secret_key: 'live-steadfast-secret-test',
        base_url: 'https://portal.steadfast.com.bd/api/v1',
        is_live: true,
      });

      const liveOrder = localDb.createOrder({
        customer_name: 'Outage Test',
        customer_phone: '01911223344',
        delivery_address: 'Mirpur 10, Dhaka',
        channel: 'messenger',
        fulfillment_method: 'steadfast',
        items: [{ product_id: productA, quantity: 1 }],
        actor_id: 'usr_owner',
        actor_name: 'Owner',
      });

      globalThis.fetch = (async () =>
        new Response('Bad Gateway', { status: 502 })) as typeof fetch;

      await expect(courierService.createConsignment(liveOrder)).rejects.toThrow(
        CourierApiUnavailableError
      );

      // Enqueue retry twice and check attempt count
      const e1 = localDb.enqueueCourierRetry(
        liveOrder.id,
        'Steadfast HTTP 502',
        'usr_pack',
        'Packer'
      );
      expect(e1.attempt_count).toBe(1);
      expect(localDb.listCourierRetryQueue()).toHaveLength(1);

      const e2 = localDb.enqueueCourierRetry(
        liveOrder.id,
        'Steadfast Timeout',
        'usr_pack',
        'Packer'
      );
      expect(e2.attempt_count).toBe(2);
      expect(localDb.orders.get(liveOrder.id)!.courier_booking_state).toBe('retry_queued');

      // Manual portal entry requires both consignment_id & tracking_code and resolves queue
      expect(() =>
        localDb.recordManualCourierBooking({
          order_id: liveOrder.id,
          consignment_id: '',
          tracking_code: 'SF-PORTAL-1',
          actor_id: 'usr_pack',
          actor_name: 'Packer',
        })
      ).toThrow(/Consignment ID and Tracking Code/);

      const manualBooked = localDb.recordManualCourierBooking({
        order_id: liveOrder.id,
        consignment_id: '10998877',
        tracking_code: 'SF-PORTAL-9988',
        actual_charge: 70,
        notes: 'Portal fallback',
        actor_id: 'usr_pack',
        actor_name: 'Packer',
      });
      expect(manualBooked.courier_booked).toBe(true);
      expect(manualBooked.courier_booking_state).toBe('manual_booked');
      expect(manualBooked.courier_tracking_code).toBe('SF-PORTAL-9988');
      expect(localDb.listCourierRetryQueue()).toHaveLength(0);
    } finally {
      globalThis.fetch = origFetch;
      singletonDb.updateCourierApiConfig(prevConfig);
    }
  });

  it('registers all Phase 3 courier retry & manual portal routes in ROUTE_PERMISSION_MAP', () => {
    expect(ROUTE_PERMISSION_MAP['GET /api/courier/retry-queue']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/orders/:id/retry-courier']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/courier/retry-all']).toBeDefined();
    expect(ROUTE_PERMISSION_MAP['POST /api/orders/:id/manual-courier']).toBeDefined();
  });
});
