import { describe, it, expect, beforeEach } from 'vitest';
import { MirageDB } from '../server/db';
import { evaluateRouteAccess, resolveRouteRule } from '../server/routePermissions';

describe('Finance -> Receive / Pay Money Engine & RBAC Tests', () => {
  let db: MirageDB;

  beforeEach(() => {
    db = new MirageDB({ disablePersistence: true });
  });

  function getFirstProduct() {
    const prod = Array.from(db.products.values()).find((p) => p.active && !p.is_bundle);
    expect(prod).toBeDefined();
    return prod!;
  }

  function createDirectCustomerOrder(params: {
    customerName: string;
    customerPhone: string;
    qty?: number;
    unitPrice?: number;
    paidAmount?: number;
    transactionDate?: string;
    fulfillmentMethod?: 'in_house' | 'n_a_walk_in' | 'steadfast';
  }) {
    const prod = getFirstProduct();
    const qty = params.qty ?? 1;
    const unitPrice = params.unitPrice ?? prod.selling_price;
    const paidAmount = params.paidAmount ?? 0;

    return db.createOrder({
      customer_name: params.customerName,
      customer_phone: params.customerPhone,
      delivery_address: 'Banani, Dhaka',
      channel: params.fulfillmentMethod === 'n_a_walk_in' ? 'walk-in' : 'messenger',
      fulfillment_method: params.fulfillmentMethod ?? 'in_house',
      transaction_date: params.transactionDate || '2026-11-10',
      items: [{ product_id: prod.id, quantity: qty, unit_price: unitPrice }],
      delivery_charge: 0,
      discount_amount: 0,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
      payment_info:
        paidAmount > 0
          ? [
              {
                method: 'cash',
                amount: paidAmount,
                account_id: 'pmt_cash_shop',
              },
            ]
          : undefined,
    });
  }

  it('1. settles multiple direct customer invoices oldest-first, handles partial & excess advance receipts', () => {
    const o1 = createDirectCustomerOrder({
      customerName: 'Afrin Momo',
      customerPhone: '01816419470',
      qty: 1,
      unitPrice: 2000,
      transactionDate: '2026-11-01',
    });
    const o2 = createDirectCustomerOrder({
      customerName: 'Afrin Momo',
      customerPhone: '01816419470',
      qty: 1,
      unitPrice: 3000,
      transactionDate: '2026-11-05',
    });

    const customer = db.customers.get(o1.customer_id)!;
    const cashAcctBefore = db.getPaymentAccount('pmt_cash_shop').current_balance;

    // Receipt 1: Partial payment of 2500 -> settles o1 (2000) + 500 toward o2
    const r1 = db.recordPartyPayment({
      party_type: 'customer',
      party_id: customer.id,
      action_type: 'receive',
      amount: 2500,
      payment_date: '2026-11-06',
      payment_method: 'cash',
      payment_account_id: 'pmt_cash_shop',
      note: 'Partial settlement',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(r1.voucher_number).toMatch(/^RCV-/);
    expect(r1.tx_kind).toBe('payment_received');
    expect(r1.allocations).toHaveLength(2);
    expect(r1.allocations[0].invoice_id).toBe(o1.id);
    expect(r1.allocations[0].amount_allocated).toBe(2000);
    expect(r1.allocations[1].invoice_id).toBe(o2.id);
    expect(r1.allocations[1].amount_allocated).toBe(500);
    expect(db.orders.get(o1.id)!.due_amount).toBe(0);
    expect(db.orders.get(o1.id)!.paid_amount).toBe(2000);
    expect(db.orders.get(o2.id)!.due_amount).toBe(2500);
    expect(db.orders.get(o2.id)!.paid_amount).toBe(500);
    expect(db.getPaymentAccount('pmt_cash_shop').current_balance).toBe(cashAcctBefore + 2500);

    // Receipt 2: Overpayment of 4000 -> clears remaining 2500 on o2, puts 1500 into advance balance
    const r2 = db.recordPartyPayment({
      party_type: 'customer',
      party_id: customer.id,
      action_type: 'receive',
      amount: 4000,
      payment_date: '2026-11-08',
      payment_method: 'bkash',
      payment_account_id: 'pmt_bkash_merch',
      transaction_ref: 'TRX990011',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(r2.allocated_total).toBe(2500);
    expect(r2.advance_delta).toBe(1500);
    expect(db.orders.get(o2.id)!.due_amount).toBe(0);
    expect(db.customers.get(customer.id)!.advance_balance).toBe(1500);

    const ledger = db.getCustomerDirectLedger(customer.id);
    expect(ledger.summary.total_billed).toBe(5000);
    expect(ledger.summary.outstanding_due).toBe(0);
    expect(ledger.summary.advance_balance).toBe(1500);
    expect(ledger.unpaid_invoices).toHaveLength(0);
  });

  it('2. excludes Steadfast Courier COD orders from direct customer receipts and dues', () => {
    const codOrder = createDirectCustomerOrder({
      customerName: 'Nadia Karim',
      customerPhone: '01799001122',
      qty: 1,
      unitPrice: 2800,
      fulfillmentMethod: 'steadfast',
    });
    const directOrder = createDirectCustomerOrder({
      customerName: 'Nadia Karim',
      customerPhone: '01799001122',
      qty: 1,
      unitPrice: 1200,
      fulfillmentMethod: 'in_house',
    });

    const ledger = db.getCustomerDirectLedger(directOrder.customer_id);
    expect(ledger.summary.courier_cod_orders_count).toBe(1);
    expect(ledger.summary.courier_cod_total).toBe(2800);
    expect(ledger.summary.total_billed).toBe(1200);
    expect(ledger.summary.outstanding_due).toBe(1200);
    expect(ledger.unpaid_invoices.map((i) => i.invoice_id)).toEqual([directOrder.id]);
    expect(ledger.transactions.some((t) => t.order_id === codOrder.id)).toBe(false);
  });

  it('3. supports manual allocation, advance application, customer refunds, and distinct sales returns', () => {
    const o1 = createDirectCustomerOrder({
      customerName: 'Tariq Aziz',
      customerPhone: '01611223344',
      qty: 1,
      unitPrice: 1000,
      transactionDate: '2026-11-01',
    });
    const o2 = createDirectCustomerOrder({
      customerName: 'Tariq Aziz',
      customerPhone: '01611223344',
      qty: 1,
      unitPrice: 1500,
      transactionDate: '2026-11-03',
    });

    // Standalone advance receipt (manual allocations: [])
    const advRec = db.recordPartyPayment({
      party_type: 'customer',
      party_id: o1.customer_id,
      action_type: 'receive',
      amount: 2000,
      payment_date: '2026-11-04',
      payment_method: 'cash',
      payment_account_id: 'pmt_cash_shop',
      allocations: [],
      note: 'Advance deposit',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(advRec.tx_kind).toBe('advance_receipt');
    expect(db.customers.get(o1.customer_id)!.advance_balance).toBe(2000);

    // Apply 1500 of advance specifically to o2 (manual invoice choice)
    const appRec = db.recordPartyPayment({
      party_type: 'customer',
      party_id: o1.customer_id,
      action_type: 'advance_apply',
      amount: 1500,
      payment_date: '2026-11-05',
      payment_method: 'advance',
      allocations: [{ invoice_id: o2.id, amount: 1500 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(appRec.tx_kind).toBe('advance_applied');
    expect(db.orders.get(o2.id)!.due_amount).toBe(0);
    expect(db.orders.get(o1.id)!.due_amount).toBe(1000);
    expect(db.customers.get(o1.customer_id)!.advance_balance).toBe(500);

    // Refund remaining 500 advance to customer
    const refRec = db.recordPartyPayment({
      party_type: 'customer',
      party_id: o1.customer_id,
      action_type: 'customer_refund',
      amount: 500,
      payment_date: '2026-11-06',
      payment_method: 'cash',
      payment_account_id: 'pmt_cash_shop',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(refRec.tx_kind).toBe('customer_refund');
    expect(db.customers.get(o1.customer_id)!.advance_balance).toBe(0);

    // Also record a Sales Return -> must appear distinctly from customer_refund
    const prod = getFirstProduct();
    db.processCustomerReturn({
      order_id: o2.id,
      return_type: 'customer_return',
      reason: 'customer_remorse',
      items: [{ product_id: prod.id, quantity: 1, condition: 'restockable' }],
      refund_amount: 1500,
      refund_method: 'cash',
      refund_account_id: 'pmt_cash_shop',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    const ledger = db.getCustomerDirectLedger(o1.customer_id);
    const kinds = ledger.transactions.map((t) => t.tx_kind);
    expect(kinds).toContain('advance_receipt');
    expect(kinds).toContain('advance_applied');
    expect(kinds).toContain('customer_refund');
    expect(kinds).toContain('sales_return');
  });

  it('4. supports supplier payments against opening balance & POs, advance prepayments, and supplier refunds', () => {
    const supp = db.createSupplier({
      name: 'Dubai Oud Imports',
      contact_person: 'Rubel Mia',
      phone: '01718137560',
      email: 'rubel@dubaioud.example',
      address: 'Dubai, UAE',
      country: 'UAE',
      currency: 'BDT',
      default_exchange_rate: 1,
      payment_terms: 'Net 30',
      initial_balance_payable: 5000,
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    const prod = getFirstProduct();

    const po = db.createPurchaseOrder({
      supplier_id: supp.id,
      order_date: '2026-11-10',
      target_warehouse_id: 'wh_shop',
      currency: 'BDT',
      exchange_rate: 1,
      items: [{ product_id: prod.id, quantity_ordered: 10, unit_cost_bdt: 1000 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    // Receive PO items so PO becomes received & unpaid payable = 10000
    db.receivePurchaseOrderItems({
      po_id: po.id,
      received_items: [{ item_id: po.items[0].id, quantity_receiving: 10 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    const unpaid = db.getSupplierUnpaidInvoices(supp.id);
    expect(unpaid.map((u) => u.source)).toEqual(['opening_balance', 'purchase_order']);
    expect(unpaid[0].due).toBe(5000);
    expect(unpaid[1].due).toBe(10000);

    // Pay 7000 -> clears 5000 opening balance + 2000 on PO
    const pay1 = db.recordPartyPayment({
      party_type: 'supplier',
      party_id: supp.id,
      action_type: 'pay',
      amount: 7000,
      payment_date: '2026-11-12',
      payment_method: 'bank',
      payment_account_id: 'pmt_city_bank',
      transaction_ref: 'FT-10022',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(pay1.voucher_number).toMatch(/^PAY-/);
    expect(db.suppliers.get(supp.id)!.opening_payable_paid_bdt).toBe(5000);
    expect(db.purchaseOrders.get(po.id)!.amount_paid_bdt).toBe(2000);
    expect(db.purchaseOrders.get(po.id)!.payment_status).toBe('partially_paid');

    // Overpay by 9500 -> clears remaining 8000 on PO + leaves 1500 advance
    const pay2 = db.recordPartyPayment({
      party_type: 'supplier',
      party_id: supp.id,
      action_type: 'pay',
      amount: 9500,
      payment_date: '2026-11-13',
      payment_method: 'bank',
      payment_account_id: 'pmt_city_bank',
      transaction_ref: 'FT-10023',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(pay2.advance_delta).toBe(1500);
    expect(db.suppliers.get(supp.id)!.advance_balance).toBe(1500);
    expect(db.purchaseOrders.get(po.id)!.payment_status).toBe('paid');

    // Receive 500 supplier refund
    const suppRef = db.recordPartyPayment({
      party_type: 'supplier',
      party_id: supp.id,
      action_type: 'supplier_refund',
      amount: 500,
      payment_date: '2026-11-14',
      payment_method: 'bank',
      payment_account_id: 'pmt_city_bank',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(suppRef.tx_kind).toBe('supplier_refund');
    expect(db.suppliers.get(supp.id)!.advance_balance).toBe(1000);

    // Summary includes accurate totals
    const summary = db.getReceivePaySummary();
    const sRow = summary.suppliers.find((s) => s.party_id === supp.id)!;
    expect(sRow.outstanding_due).toBe(0);
    expect(sRow.advance_balance).toBe(1000);
  });

  it('5. clears prepaid supplier advance (acc_supp_adv) when ordered PO items are received', () => {
    const supp = db.createSupplier({
      name: 'Prepay Perfumes',
      contact_person: 'Hasan',
      phone: '01755667788',
      email: 'hasan@prepay.example',
      address: 'Dhaka',
      country: 'Bangladesh',
      currency: 'BDT',
      default_exchange_rate: 1,
      payment_terms: 'Prepaid',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    const prod = getFirstProduct();
    const po = db.createPurchaseOrder({
      supplier_id: supp.id,
      order_date: '2026-11-10',
      target_warehouse_id: 'wh_shop',
      currency: 'BDT',
      exchange_rate: 1,
      items: [{ product_id: prod.id, quantity_ordered: 5, unit_cost_bdt: 1000 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    // Pay while PO status is 'ordered'
    db.recordPartyPayment({
      party_type: 'supplier',
      party_id: supp.id,
      action_type: 'pay',
      amount: 5000,
      payment_date: '2026-11-11',
      payment_method: 'bank',
      payment_account_id: 'pmt_city_bank',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(db.accounts.get('acc_supp_adv')!.balance).toBe(5000);

    // Receive items -> acc_supp_adv should clear to 0 and supplier AP should stay 0
    db.receivePurchaseOrderItems({
      po_id: po.id,
      received_items: [{ item_id: po.items[0].id, quantity_receiving: 5 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(db.accounts.get('acc_supp_adv')!.balance).toBe(0);
    expect(db.suppliers.get(supp.id)!.balance_payable).toBe(0);
  });

  it('6. guards duplicates/invalid amounts and supports atomic edit, reversal & persistence round-trip', () => {
    const order = createDirectCustomerOrder({
      customerName: 'Farhan Ahmed',
      customerPhone: '01911223344',
      qty: 1,
      unitPrice: 2000,
    });
    const cashStart = db.getPaymentAccount('pmt_cash_shop').current_balance;

    // Invalid amount rejected
    expect(() =>
      db.recordPartyPayment({
        party_type: 'customer',
        party_id: order.customer_id,
        action_type: 'receive',
        amount: -100,
        payment_date: '2026-11-15',
        payment_method: 'cash',
        payment_account_id: 'pmt_cash_shop',
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      })
    ).toThrow(/greater than 0/i);

    // Duplicate idempotency_key rejected
    const p = db.recordPartyPayment({
      party_type: 'customer',
      party_id: order.customer_id,
      action_type: 'receive',
      amount: 1000,
      payment_date: '2026-11-15',
      payment_method: 'bkash',
      payment_account_id: 'pmt_bkash_merch',
      transaction_ref: 'BK12345',
      idempotency_key: 'idem-001',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    expect(() =>
      db.recordPartyPayment({
        party_type: 'customer',
        party_id: order.customer_id,
        action_type: 'receive',
        amount: 1000,
        payment_date: '2026-11-15',
        payment_method: 'bkash',
        payment_account_id: 'pmt_bkash_merch',
        idempotency_key: 'idem-001',
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      })
    ).toThrow(/Duplicate payment prevented/i);

    // Duplicate transaction reference rejected
    expect(() =>
      db.recordPartyPayment({
        party_type: 'customer',
        party_id: order.customer_id,
        action_type: 'receive',
        amount: 500,
        payment_date: '2026-11-15',
        payment_method: 'bkash',
        payment_account_id: 'pmt_bkash_merch',
        transaction_ref: 'BK12345',
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      })
    ).toThrow(/Duplicate transaction reference/i);

    // Edit voucher to cash 1500 & verify edit_history + balances
    const edited = db.updatePartyPayment(p.id, {
      amount: 1500,
      payment_method: 'cash',
      payment_account_id: 'pmt_cash_shop',
      edit_reason: 'Corrected amount to 1500 cash',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });
    expect(edited.amount).toBe(1500);
    expect(edited.edit_history).toHaveLength(1);
    expect(db.orders.get(order.id)!.due_amount).toBe(500);
    expect(db.getPaymentAccount('pmt_cash_shop').current_balance).toBe(cashStart + 1500);

    // Serialize & rehydrate state round-trip
    const snapshot = (db as any).serializeState();
    const db2 = new MirageDB({ disablePersistence: true });
    (db2 as any).hydrateState(snapshot);
    expect(db2.partyPayments.get(p.id)?.amount).toBe(1500);
    expect(db2.orders.get(order.id)?.due_amount).toBe(500);

    // Atomic Reversal restores order due_amount & payment account balance
    const rev = db2.reversePartyPayment(p.id, 'Customer bounced payment', 'usr_owner', 'Sobuj Sehk');
    expect(rev.status).toBe('reversed');
    expect(rev.reversal_journal_entry_id).toBeTruthy();
    expect(db2.orders.get(order.id)!.due_amount).toBe(2000);
    expect(db2.orders.get(order.id)!.paid_amount).toBe(0);
    expect(db2.getPaymentAccount('pmt_cash_shop').current_balance).toBe(cashStart);
  });

  it('7. enforces RBAC permissions on Receive / Pay endpoints (packing denied, accountant & owner allowed)', () => {
    const owner = Array.from(db.users.values()).find((u) => u.role_key === 'owner')!;
    const accountant = Array.from(db.users.values()).find((u) => u.role_key === 'accountant')!;
    const packing = Array.from(db.users.values()).find((u) => u.role_key === 'packing')!;

    const readRule = resolveRouteRule('GET', '/api/finance/receive-pay/summary');
    const writeRule = resolveRouteRule('POST', '/api/finance/receive-pay');
    const reverseRule = resolveRouteRule('POST', '/api/finance/receive-pay/:id/reverse');

    expect(readRule).toBeDefined();
    expect(writeRule).toBeDefined();
    expect(reverseRule).toBeDefined();

    const dummyReq = { params: {} } as any;
    expect(evaluateRouteAccess(readRule, owner, dummyReq).allowed).toBe(true);
    expect(evaluateRouteAccess(writeRule, accountant, dummyReq).allowed).toBe(true);
    expect(evaluateRouteAccess(reverseRule, accountant, dummyReq).allowed).toBe(true);
    expect(evaluateRouteAccess(readRule, packing, dummyReq).allowed).toBe(false);
    expect(evaluateRouteAccess(writeRule, packing, dummyReq).allowed).toBe(false);
    expect(evaluateRouteAccess(reverseRule, packing, dummyReq).allowed).toBe(false);
  });

  it('8. computes summary aging buckets, net_receivable_payable, and date-filtered customer/supplier cash feeds without double-counting advance_applied or courier COD', () => {
    // 1. Direct customer order with partial cash receipt + advance applied + Steadfast COD order
    const ord = createDirectCustomerOrder({
      customerName: 'Samira Rahman',
      customerPhone: '01877112233',
      qty: 1,
      unitPrice: 4000,
      paidAmount: 0,
      transactionDate: '2026-11-01',
    });
    createDirectCustomerOrder({
      customerName: 'Samira Rahman',
      customerPhone: '01877112233',
      qty: 1,
      unitPrice: 3000,
      fulfillmentMethod: 'steadfast',
      transactionDate: '2026-11-02',
    });

    // Advance deposit of 1000 (no allocation) on Nov 05
    db.recordPartyPayment({
      party_type: 'customer',
      party_id: ord.customer_id,
      action_type: 'receive',
      amount: 1000,
      payment_date: '2026-11-05',
      payment_method: 'cash',
      payment_account_id: 'pmt_cash_shop',
      allocations: [],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    // Apply 1000 advance toward ord on Nov 06 (must NOT appear again in money_received_from_customers)
    db.recordPartyPayment({
      party_type: 'customer',
      party_id: ord.customer_id,
      action_type: 'advance_apply',
      amount: 1000,
      payment_date: '2026-11-06',
      payment_method: 'advance',
      allocations: [{ invoice_id: ord.id, amount: 1000 }],
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    // Sale payment of 1500 on Nov 10
    db.recordPartyPayment({
      party_type: 'customer',
      party_id: ord.customer_id,
      action_type: 'receive',
      amount: 1500,
      payment_date: '2026-11-10',
      payment_method: 'bkash',
      payment_account_id: 'pmt_bkash_merch',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
    });

    const summaryAll = db.getReceivePaySummary();
    const custRow = summaryAll.customers.find((c) => c.party_id === ord.customer_id)!;
    expect(custRow.total_billed).toBe(4000);
    expect(custRow.outstanding_due).toBe(1500);
    expect((custRow.age_0_30 || 0) + (custRow.age_31_60 || 0) + (custRow.age_60_plus || 0)).toBe(1500);
    expect(summaryAll.totals.net_receivable_payable).toBe(
      summaryAll.totals.total_customer_receivable - summaryAll.totals.total_supplier_payable
    );

    const samiraReceipts = (summaryAll.money_received_from_customers || []).filter(
      (r) => r.customer_id === ord.customer_id
    );
    expect(samiraReceipts).toHaveLength(2);
    expect(samiraReceipts.reduce((s, r) => s + r.amount, 0)).toBe(2500);

    // Date-filtered summary only counts receipts in [2026-11-08, 2026-11-12]
    const summaryRange = db.getReceivePaySummary('2026-11-08', '2026-11-12');
    const rangedSamira = (summaryRange.money_received_from_customers || []).filter(
      (r) => r.customer_id === ord.customer_id
    );
    expect(rangedSamira).toHaveLength(1);
    expect(rangedSamira[0].amount).toBe(1500);
  });
});
