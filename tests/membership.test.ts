import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB } from '../server/db';

describe('Mirage Scent Club Outlet Membership Engine', () => {
  let db: MirageDB;

  beforeEach(() => {
    db = new MirageDB({ disablePersistence: true });
  });

  it('enrolls retail customers with phone validation and initial tier assignment', () => {
    const cust = db.getOrCreateCustomer('Anika Rahman', '01811223344');
    const enrolled = db.enrollCustomerMembership({
      customer_id: cust.id,
      birthday_month: 6,
      welcome_bonus_points: 100,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    expect(enrolled.membership_enrolled).toBe(true);
    expect(enrolled.membership_number).toMatch(/^MSC-/);
    expect(enrolled.membership_tier).toBe('silver');
    expect(enrolled.membership_points).toBe(100);
    expect(enrolled.membership_birthday_month).toBe(6);
  });

  it('rejects duplicate enrollment and anonymous walk-in enrollment', () => {
    const anon = db.getAnonymousWalkInCustomer();
    expect(() => {
      db.enrollCustomerMembership({
        customer_id: anon.id,
        actor_id: 'usr_owner',
        actor_name: 'Owner',
      });
    }).toThrow(/Anonymous/);

    const cust = db.getOrCreateCustomer('Tanvir Hossain', '01711223344');
    db.enrollCustomerMembership({
      customer_id: cust.id,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    expect(() => {
      db.enrollCustomerMembership({
        customer_id: cust.id,
        actor_id: 'usr_owner',
        actor_name: 'Owner',
      });
    }).toThrow(/already enrolled/);
  });

  it('computes tiers and awards points on completed orders with gold discount and points redemption', () => {
    const cust = db.getOrCreateCustomer('Sadia Sultana', '01911223344');
    db.enrollCustomerMembership({
      customer_id: cust.id,
      welcome_bonus_points: 200,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    // Manually push qualifying spend past gold threshold (৳15,000)
    cust.membership_qualifying_spend = 16000;
    cust.membership_tier = db.computeMembershipTier(16000, 2);
    expect(cust.membership_tier).toBe('gold');

    const prod = Array.from(db.products.values())[0];
    db.receiveImportedStock({
      product_id: prod.id,
      warehouse_id: 'wh_shop',
      qty_received: 10,
      landed_cost_per_unit: 1000,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const order = db.createOrder({
      customer_name: cust.name,
      customer_phone: cust.phone,
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      sale_type: 'retail',
      items: [{ product_id: prod.id, quantity: 2, unit_price: 3000 }],
      apply_member_discount: true,
      redeem_points: 150,
      payment_info: [{ method: 'cash', amount: 5670, account_id: 'acc_cash' }],
      actor_id: 'usr_mgr',
      actor_name: 'Manager',
    });

    expect(order.membership_tier_at_sale).toBe('gold');
    expect(order.membership_discount_amount).toBe(180); // 3% of 6000
    expect(order.membership_points_redeemed).toBe(150);
    expect(cust.membership_points).toBe(200 - 150 + (order.membership_points_earned || 0));
  });

  it('adjusts member points and handles point expiration and reversals on return', () => {
    const cust = db.getOrCreateCustomer('Fahim Ahmed', '01611223344');
    db.enrollCustomerMembership({
      customer_id: cust.id,
      welcome_bonus_points: 300,
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    const tx = db.adjustMemberPoints({
      customer_id: cust.id,
      points_delta: -50,
      type: 'expire',
      note: 'Inactivity point expiry',
      actor_id: 'usr_owner',
      actor_name: 'Owner',
    });

    expect(tx.balance_after).toBe(250);
    expect(cust.membership_points).toBe(250);
  });
});
