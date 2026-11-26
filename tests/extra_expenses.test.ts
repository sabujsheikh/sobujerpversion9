import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB, db as singletonDb } from '../server/db';
import { parseMessengerOrder } from '../server/parser';

describe('Order Other Expense (Gift Wrapping / Special Packaging / Rush Fee)', () => {
  let db: MirageDB;

  beforeEach(() => {
    db = new MirageDB();
  });

  it('1. Rule-based Messenger parser extracts Gift Wrapping without unmatched product alerts', async () => {
    const sampleProduct = Array.from(singletonDb.products.values())[0];
    expect(sampleProduct).toBeDefined();

    const unitPrice = sampleProduct.selling_price;
    const deliveryFee = 70;
    const wrappingFee = 150;
    const expectedTotal = unitPrice + deliveryFee + wrappingFee;

    const rawText = [
      'Arif Islam',
      '01999033027',
      'House 47, Road 27, Banani, Dhaka',
      `${sampleProduct.name} - ${unitPrice} taka`,
      `Gift wrapping - ${wrappingFee} taka`,
      `Delivery charge - ${deliveryFee} taka`,
      `Total - ${expectedTotal} taka`,
    ].join('\n');

    const parsed = await parseMessengerOrder(rawText);

    expect(parsed.parser_used).toBe('rule_based');
    expect(parsed.extra_expenses).toBeDefined();
    expect(parsed.extra_expenses!.length).toBe(1);
    expect(parsed.extra_expenses![0].preset_type).toBe('gift_wrapping');
    expect(parsed.extra_expenses![0].customer_fee).toBe(wrappingFee);
    expect(parsed.extra_fee_total).toBe(wrappingFee);
    expect(parsed.items.some((it) => it.confidence === 'unmatched')).toBe(false);
    expect(parsed.calculated_total).toBe(expectedTotal);
    expect(parsed.total_mismatch).toBe(false);
  });

  it('2. Walk-in order collects customer_fee, credits Account 4025, and introduces zero cross-check variance', () => {
    const product = Array.from(db.products.values()).find((p) => {
      const inv = db.inventory.get(`${p.id}_wh_shop`);
      return inv && inv.on_hand - inv.reserved >= 2;
    })!;
    expect(product).toBeDefined();

    const initialCash = db.accounts.get('acc_cash')?.balance || 0;
    const initialServiceInc = db.accounts.get('acc_service_inc')?.balance || 0;

    const baselineCrossCheck = db.generateFinancialCrossCheckReport();
    const baselineSalesVariance = baselineCrossCheck.checks.find((c) => c.id === 'chk_sales_rev')!.variance;
    const baselinePaymentVariance = baselineCrossCheck.checks.find((c) => c.id === 'chk_payments_inflow')!.variance;

    const itemPrice = 2500;
    const giftFee = 150;
    const expectedTotal = itemPrice + giftFee;

    const order = db.createOrder({
      customer_name: 'Walk-in Buyer',
      customer_phone: '01711000111',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: itemPrice }],
      delivery_charge: 0,
      extra_expenses: [
        {
          id: 'extra-1',
          preset_type: 'gift_wrapping',
          label: 'Gift Wrapping',
          customer_fee: giftFee,
        },
      ],
      payment_info: [{ method: 'cash', amount: expectedTotal, account_id: 'acc_cash' }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(order.total).toBe(expectedTotal);
    expect(order.extra_fee_total).toBe(giftFee);
    expect(order.extra_expenses?.length).toBe(1);

    expect(db.accounts.get('acc_cash')?.balance).toBe(initialCash + expectedTotal);
    expect(db.accounts.get('acc_service_inc')?.balance).toBe(initialServiceInc + giftFee);

    const crossCheck = db.generateFinancialCrossCheckReport();
    expect(crossCheck.checks.find((c) => c.id === 'chk_sales_rev')?.variance).toBe(baselineSalesVariance);
    expect(crossCheck.checks.find((c) => c.id === 'chk_payments_inflow')?.variance).toBe(baselinePaymentVariance);
    expect(crossCheck.checks.find((c) => c.id === 'chk_double_entry_balance')?.is_balanced).toBe(true);

    const pnl = db.generateProfitLossReport();
    expect(pnl.revenue.service_income).toBeGreaterThanOrEqual(giftFee);

    expect(db.generateTrialBalanceReport().is_balanced).toBe(true);
  });

  it('3. Messenger/Steadfast order credits Account 4025 on delivery without touching company expense balances', () => {
    const product = Array.from(db.products.values()).find((p) => {
      const inv = db.inventory.get(`${p.id}_wh_shop`);
      return inv && inv.on_hand - inv.reserved >= 3;
    })!;
    expect(product).toBeDefined();

    const initialCash = db.accounts.get('acc_cash')?.balance || 0;
    const initialServiceInc = db.accounts.get('acc_service_inc')?.balance || 0;

    const deliveredOrder = db.createOrder({
      customer_name: 'Deliver Customer',
      customer_phone: '01811444555',
      delivery_address: 'Gulshan, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: 3000 }],
      extra_expenses: [
        {
          id: 'extra-del',
          preset_type: 'gift_wrapping',
          label: 'Gift Wrapping',
          customer_fee: 150,
        },
      ],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(deliveredOrder.total).toBe(3220);
    expect(db.accounts.get('acc_cash')?.balance).toBe(initialCash);

    db.packOrder({
      order_id: deliveredOrder.id,
      actor_id: 'usr_packing',
      actor_name: 'Packing Staff',
    });

    db.recordCourierBooking({
      order_id: deliveredOrder.id,
      consignment_id: 'CNS-EXTRA-01',
      tracking_code: 'TRK-EXTRA-01',
      actual_charge: 70,
      customer_delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    const booking = Array.from(db.courierBookings.values()).find((b) => b.order_id === deliveredOrder.id);
    expect(booking).toBeDefined();

    const baselineCrossCheck = db.generateFinancialCrossCheckReport();
    const baselineSalesVariance = baselineCrossCheck.checks.find((c) => c.id === 'chk_sales_rev')!.variance;
    const baselineCourierVariance = baselineCrossCheck.checks.find((c) => c.id === 'chk_courier_receivable')!.variance;

    db.syncCourierStatus({
      booking_id: booking!.id,
      new_status: 'delivered',
      actor_id: 'usr_owner',
      actor_name: 'System',
    });

    expect(db.accounts.get('acc_service_inc')?.balance).toBe(initialServiceInc + 150);
    const crossCheck = db.generateFinancialCrossCheckReport();
    expect(crossCheck.checks.find((c) => c.id === 'chk_sales_rev')?.variance).toBe(baselineSalesVariance);
    expect(crossCheck.checks.find((c) => c.id === 'chk_courier_receivable')?.variance).toBe(baselineCourierVariance);
    expect(crossCheck.checks.find((c) => c.id === 'chk_double_entry_balance')?.is_balanced).toBe(true);
    expect(db.generateTrialBalanceReport().is_balanced).toBe(true);
  });

  it('4. editOrder updates extra_expenses and recalculates order total cleanly', () => {
    const product = Array.from(db.products.values()).find((p) => {
      const inv = db.inventory.get(`${p.id}_wh_shop`);
      return inv && inv.on_hand - inv.reserved >= 2;
    })!;
    expect(product).toBeDefined();

    const order = db.createOrder({
      customer_name: 'Edit Extra User',
      customer_phone: '01755666777',
      delivery_address: 'Dhanmondi, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      items: [{ product_id: product.id, quantity: 1, unit_price: 2000 }],
      extra_expenses: [
        {
          id: 'extra-keep',
          preset_type: 'gift_wrapping',
          label: 'Gift Wrapping',
          customer_fee: 100,
        },
        {
          id: 'extra-drop',
          preset_type: 'rush_fee',
          label: 'Rush Fee',
          customer_fee: 80,
        },
      ],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(order.total).toBe(2250);

    const updated = db.editOrder({
      order_id: order.id,
      extra_expenses: [
        { ...order.extra_expenses![0] },
        {
          id: 'extra-new',
          preset_type: 'custom',
          label: 'Custom Ribbon Note',
          customer_fee: 120,
        },
      ],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(updated.total).toBe(2000 + 70 + 100 + 120);
    expect(updated.extra_fee_total).toBe(220);
    expect(db.generateTrialBalanceReport().is_balanced).toBe(true);
  });
});
