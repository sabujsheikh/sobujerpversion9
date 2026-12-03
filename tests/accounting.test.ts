import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB } from '../server/db';

describe('Accounting & Journal Engine Integrity Tests', () => {
  let db: MirageDB;

  beforeEach(() => {
    db = new MirageDB();
  });

  // 1. Unbalanced Entry Rejected
  it('1. rejects unbalanced journal entries (Dr != Cr)', () => {
    // Unbalanced manual journal entry
    expect(() => {
      db.createManualJournalEntry({
        date: '2026-03-01',
        reason: 'Unbalanced Test',
        lines: [
          { account_id: 'acc_cash', debit: 1000, credit: 0 },
          { account_id: 'acc_sales_rev', debit: 0, credit: 800 },
        ],
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      });
    }).toThrow(/unbalanced/i);

    // Unbalanced direct postJournal
    expect(() => {
      db.postJournal(
        '2026-03-01',
        'manual',
        'TEST-UNBAL',
        'Unbalanced direct call',
        [
          { account_id: 'acc_cash', debit: 500, credit: 0 },
          { account_id: 'acc_bank', debit: 0, credit: 490 },
        ],
        'usr_owner'
      );
    }).toThrow(/unbalanced/i);
  });

  // 2. Duplicate Event Rejected (Idempotency)
  it('2. rejects duplicate posting of the same business event (source_type, source_id, event)', () => {
    // Post initial event
    const entry1 = db.postJournal(
      '2026-03-01',
      'sale',
      'ORD-9999',
      'Initial sale post',
      [
        { account_id: 'acc_cash', debit: 1200, credit: 0 },
        { account_id: 'acc_sales_rev', debit: 0, credit: 1200 },
      ],
      'usr_owner',
      'Sobuj Sehk',
      'pos_sale',
      'order',
      'ORD-9999',
      'sale'
    );
    expect(entry1).toBeDefined();
    expect(entry1.status).toBe('posted');

    // Attempt second post with identical source_type, source_id, event
    expect(() => {
      db.postJournal(
        '2026-03-01',
        'sale',
        'ORD-9999',
        'Duplicate sale attempt',
        [
          { account_id: 'acc_cash', debit: 1200, credit: 0 },
          { account_id: 'acc_sales_rev', debit: 0, credit: 1200 },
        ],
        'usr_owner',
        'Sobuj Sehk',
        'pos_sale',
        'order',
        'ORD-9999',
        'sale'
      );
    }).toThrow(/duplicate journal event rejected/i);
  });

  // 3. Reversal Works Once and Restores Balances
  it('3. allows reversing a posted entry once, links reversal_of, and blocks duplicate reversals', () => {
    const initialCash = db.accounts.get('acc_cash')?.balance || 0;
    const initialRent = db.accounts.get('acc_rent_exp')?.balance || 0;

    // Post an expense entry: Dr Rent Expense ৳5000, Cr Cash ৳5000
    const entry = db.postJournal(
      '2026-03-05',
      'expense',
      'EXP-TEST-01',
      'Rent Expense March',
      [
        { account_id: 'acc_rent_exp', debit: 5000, credit: 0 },
        { account_id: 'acc_cash', debit: 0, credit: 5000 },
      ],
      'usr_owner',
      'Sobuj Sehk',
      'expense',
      'expense',
      'EXP-TEST-01',
      'posted'
    );

    expect(db.accounts.get('acc_rent_exp')?.balance).toBe(initialRent + 5000);
    expect(db.accounts.get('acc_cash')?.balance).toBe(initialCash - 5000);

    // Reverse the entry
    const rev = db.reverseJournalEntry(entry.id, 'Wrong amount entered', 'usr_owner', 'Sobuj Sehk');
    expect(rev).toBeDefined();
    expect(rev.reversal_of).toBe(entry.entry_number);
    expect(entry.is_reversed).toBe(true);
    expect(entry.status).toBe('reversed');
    expect(entry.reversed_by).toBe(rev.entry_number);

    // Account balances are restored to pre-transaction level
    expect(db.accounts.get('acc_rent_exp')?.balance).toBe(initialRent);
    expect(db.accounts.get('acc_cash')?.balance).toBe(initialCash);

    // Second reversal attempt MUST fail
    expect(() => {
      db.reverseJournalEntry(entry.id, 'Attempting second reversal', 'usr_owner', 'Sobuj Sehk');
    }).toThrow(/already been reversed/i);
  });

  // 4. P&L Date Filter Strictly Honors Period
  it('4. filters P&L by journal lines dated within start_date..end_date and does not use cumulative balance', () => {
    // Clear or record test revenues on distinct dates
    db.postJournal(
      '2026-01-15',
      'sale',
      'ORD-JAN',
      'January Sale',
      [
        { account_id: 'acc_cash', debit: 3000, credit: 0 },
        { account_id: 'acc_sales_rev', debit: 0, credit: 3000 },
      ],
      'usr_owner',
      'Sobuj Sehk',
      'pos_sale',
      'order',
      'ORD-JAN',
      'sale'
    );

    db.postJournal(
      '2026-02-20',
      'sale',
      'ORD-FEB',
      'February Sale',
      [
        { account_id: 'acc_cash', debit: 7000, credit: 0 },
        { account_id: 'acc_sales_rev', debit: 0, credit: 7000 },
      ],
      'usr_owner',
      'Sobuj Sehk',
      'pos_sale',
      'order',
      'ORD-FEB',
      'sale'
    );

    // Report for January only: should see ৳3000, NOT ৳10000
    const janPnl = db.generateProfitLossReport('2026-01-01', '2026-01-31');
    expect(janPnl.revenue.product_sales).toBe(3000);

    // Report for February only: should see ৳7000, NOT ৳10000
    const febPnl = db.generateProfitLossReport('2026-02-01', '2026-02-28');
    expect(febPnl.revenue.product_sales).toBe(7000);

    // Report for both months: should see ৳10000
    const twoMonthPnl = db.generateProfitLossReport('2026-01-01', '2026-02-28');
    expect(twoMonthPnl.revenue.product_sales).toBe(10000);
  });

  // 5. Online Order COGS Snapshot at Packing
  it('5. locks COGS to avg_cost at packing time and uses that snapshot on delivery', () => {
    // Pick an existing seeded product
    const product = Array.from(db.products.values())[0];
    expect(product).toBeDefined();

    // Ensure shop floor inventory has known avg_cost
    const shopInv = db.inventory.get(`${product.id}_wh_shop`);
    if (shopInv) {
      shopInv.on_hand = 10;
      shopInv.avg_cost = 2000;
    }

    // Create an online order
    const order = db.createOrder({
      customer_name: 'Test Customer',
      customer_phone: '01711999888',
      delivery_address: 'House 1, Road 2, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product.id, quantity: 1, unit_price: 3500 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(order.status).toBe('confirmed');

    // Pack the order — this snapshots COGS from shopInv.avg_cost (2000)
    db.packOrder({
      order_id: order.id,
      actor_id: 'usr_packing',
      actor_name: 'Packing Staff',
    });

    expect(order.status).toBe('packed');
    expect(order.items[0].unit_cost_at_sale).toBe(2000);

    // Now simulate supplier cost inflation or product avg_cost change before courier delivers
    if (shopInv) {
      shopInv.avg_cost = 4500; // Drastic change after packing
    }
    product.avg_cost = 4500;

    // Book courier with Steadfast
    db.recordCourierBooking({
      order_id: order.id,
      consignment_id: 'TEST-CNS-999',
      tracking_code: 'TRK-999',
      actual_charge: 70,
      customer_delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    const booking = Array.from(db.courierBookings.values()).find(b => b.order_id === order.id);
    expect(booking).toBeDefined();

    // Delivery occurs via Steadfast status sync
    db.syncCourierStatus({
      booking_id: booking!.id,
      new_status: 'delivered',
      actor_id: 'usr_owner',
      actor_name: 'System',
    });

    expect(order.status).toBe('delivered');

    // Verify the posted journal entry used the packed unit_cost_at_sale (2000), NOT the current 4500
    const deliveredJe = db.journalEntries.find(j => j.reference_id === order.id && (j.transaction_type === 'pos_sale' || j.transaction_type === 'courier_delivered' as any));
    expect(deliveredJe).toBeDefined();

    const cogsLine = deliveredJe?.lines.find(l => l.account_id === 'acc_cogs');
    expect(cogsLine).toBeDefined();
    expect(cogsLine?.debit).toBe(2000); // ৳2000 locked at packing, NOT ৳4500
  });

  // 6. Balance Sheet & P&L Ledger Parity Across All Accounts & Historical Dates
  it('6. balances initial Balance Sheet to 0.00 difference and includes bank charges and other income in P&L', () => {
    const initialBs = db.generateBalanceSheetReport();
    expect(initialBs.is_balanced).toBe(true);
    expect(initialBs.difference).toBe(0);

    // Bank charges posted to acc_bank_charges must be included in P&L expenses so BS remains balanced
    db.postJournal(
      '2026-04-10',
      'bank_fee',
      'BNK-FEE-01',
      'Monthly bank gateway fee',
      [
        { account_id: 'acc_bank_charges', debit: 450, credit: 0 },
        { account_id: 'pmt_bank_city', debit: 0, credit: 450 },
      ],
      'usr_owner',
      'Sobuj Sehk'
    );

    const pnlApril = db.generateProfitLossReport('2026-04-01', '2026-04-30');
    expect(pnlApril.operating_expenses.bank_charges).toBe(450);
    expect(pnlApril.operating_expenses.total_operating_expenses).toBe(450);

    const aprilBs = db.generateBalanceSheetReport('2026-04-30');
    expect(aprilBs.is_balanced).toBe(true);
    expect(aprilBs.difference).toBe(0);

    // Historical asOfDate before March entries must still match Opening Balance Sheet
    const febBs = db.generateBalanceSheetReport('2026-02-28');
    expect(febBs.is_balanced).toBe(true);
    expect(febBs.assets.bank_deposits).toBe(350000);
  });

  // 7. Payment Account ID Resolution (pmt_*) & Courier Discrepancy Double-Entry
  it('7. resolves pmt_* IDs to GL accounts and balances courier payout discrepancies', () => {
    const product = Array.from(db.products.values())[0];
    const order = db.createOrder({
      customer_name: 'Payment Res Test',
      customer_phone: '01722334455',
      delivery_address: 'Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product.id, quantity: 1, unit_price: 3000 }],
      delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    // Record advance payment using pmt_bkash_merchant (not acc_bkash)
    const initialBkash = db.accounts.get('acc_bkash')?.balance || 0;
    db.recordOrderPayment({
      order_id: order.id,
      amount: 1000,
      method: 'bkash',
      payment_account_id: 'pmt_bkash_merchant',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(db.accounts.get('acc_bkash')?.balance).toBe(initialBkash + 1000);

    db.packOrder({ order_id: order.id, actor_id: 'usr_pack', actor_name: 'Kalam' });
    db.recordCourierBooking({
      order_id: order.id,
      consignment_id: 'CNS-PMT-1',
      tracking_code: 'TRK-PMT-1',
      actual_charge: 70,
      customer_delivery_charge: 70,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    const booking = Array.from(db.courierBookings.values()).find(b => b.order_id === order.id)!;
    db.syncCourierStatus({ booking_id: booking.id, new_status: 'delivered', actor_id: 'usr_owner', actor_name: 'System' });

    // Reconcile payout with shortage (expected net 2070 - 70 = 2000, actual 1950 -> 50 shortage) using pmt_bank_city
    const settled = db.reconcileCourierPayout({
      booking_id: booking.id,
      actual_payout: 1950,
      payment_account_id: 'pmt_bank_city',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(settled.payout_status).toBe('discrepancy');
    expect(db.accounts.get('acc_courier_discrepancy')?.balance).toBe(50);

    const bsAfter = db.generateBalanceSheetReport();
    expect(bsAfter.is_balanced).toBe(true);
    expect(bsAfter.difference).toBe(0);
  });

  // 8. Daily Cash Register Normalization (no NaN on `date` + `expected_closing_cash`)
  it('8. handles DailyCashView payload cleanly without NaN variance', () => {
    const log = db.reconcileDailyCashRegister({
      date: '2026-05-02',
      expected_closing_cash: 12500,
      actual_cash_count: 12300,
      denominations: {},
      notes: 'Evening count',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(log.session_date).toBe('2026-05-02');
    expect(log.actual_cash_count).toBe(12300);
    expect(log.variance).toBe(-200);
    expect(Number.isNaN(log.variance)).toBe(false);
  });

  // 9. Daily Business Control Report uses true COGS and excludes cancelled orders
  it('9. excludes cancelled orders and avoids synthetic 2200 COGS fallback in Daily Control', () => {
    const product = Array.from(db.products.values())[0];
    product.avg_cost = 1350;
    const shopInv = db.inventory.get(`${product.id}_wh_shop`);
    if (shopInv) shopInv.avg_cost = 1350;

    const okOrder = db.createOrder({
      customer_name: 'Valid Walkin',
      customer_phone: '01700001122',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: product.id, quantity: 1, unit_price: 2500 }],
      transaction_date: '2026-05-10',
      business_date: '2026-05-10',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
      payment_info: [{ method: 'cash', amount: 2500, account_id: 'acc_cash' }],
    });

    const cancelOrder = db.createOrder({
      customer_name: 'Cancelled Messenger',
      customer_phone: '01700003344',
      delivery_address: 'Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: product.id, quantity: 2, unit_price: 2500 }],
      transaction_date: '2026-05-10',
      business_date: '2026-05-10',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    db.cancelOrder(cancelOrder.id, 'Customer changed their mind', 'usr_owner', 'Sobuj Sehk');

    const control = db.generateDailyBusinessControlReport({ business_date: '2026-05-10' });
    expect(control.rows.length).toBe(1);
    expect(control.rows[0].orders_count).toBe(1);
    expect(control.rows[0].order_value).toBe(okOrder.total);
    expect(control.rows[0].cogs_invoice_cost).not.toBe(2200);
  });
});
