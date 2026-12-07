// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type {
  Customer,
  PartyStatementResponse,
  PaymentAccount,
  ReceivePaySummaryResponse,
  Supplier,
} from '../src/types';

const mockCustomers: Customer[] = [
  {
    id: 'cust_1',
    name: 'Afrin Momo',
    phone: '01816419470',
    addresses: [{ id: 'addr_1', customer_id: 'cust_1', address_text: 'Banani, Dhaka', is_primary: true }],
    rating: 5,
    order_count: 2,
    total_spent: 5000,
    rto_count: 0,
    risk_flag: false,
    advance_balance: 500,
    created_at: '2026-11-01T00:00:00.000Z',
  },
];

const mockSuppliers: Supplier[] = [
  {
    id: 'supp_1',
    name: 'md rubel mia',
    contact_person: 'md rubel mia',
    phone: '01718137560',
    email: 'rubel@supplier.example',
    address: 'Dhaka',
    country: 'Bangladesh',
    currency: 'BDT',
    default_exchange_rate: 1,
    payment_terms: 'Net 30',
    balance_payable: 1500,
    advance_balance: 0,
    active: true,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
  },
];

const mockAccounts: PaymentAccount[] = [
  {
    id: 'pmt_cash_shop',
    account_name: 'Main Cash Counter',
    account_type: 'cash',
    account_number: '019912229',
    opening_balance: 0,
    current_balance: 50000,
    linked_chart_account_id: 'acc_cash',
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockCustomerStatement: PartyStatementResponse = {
  party_type: 'customer',
  party: { id: 'cust_1', name: 'Afrin Momo', phone: '01816419470', address: 'Banani, Dhaka' },
  from_date: null,
  to_date: null,
  opening_balance_in_range: 0,
  summary: {
    total_billed: 5000,
    paid_or_returned: 3500,
    outstanding_due: 2000,
    advance_balance: 500,
    net_balance: 1500,
    courier_cod_orders_count: 1,
    courier_cod_total: 2500,
  },
  unpaid_invoices: [
    {
      invoice_id: 'ord_1',
      invoice_number: 'INV-2026-0091',
      invoice_date: '2026-11-10',
      total: 2000,
      paid: 0,
      due: 2000,
      source: 'order',
    },
  ],
  transactions: [
    {
      id: 'sale_ord_1',
      date: '2026-11-10',
      created_at: '2026-11-10T10:00:00.000Z',
      tx_kind: 'sale',
      type_label: 'Sale',
      reference: 'INV-2026-0091',
      details: 'In-house Delivery · 1 item',
      bill: 2000,
      paid: null,
      balance: 2000,
      status: 'completed',
      order_id: 'ord_1',
      can_view_detail: true,
      can_print_voucher: false,
      can_edit_reverse: false,
    },
    {
      id: 'rp_1',
      date: '2026-11-11',
      created_at: '2026-11-11T12:00:00.000Z',
      tx_kind: 'advance_receipt',
      type_label: 'Advance receipt',
      reference: 'RCV-2026-1001',
      details: 'Cash · Main Cash Counter',
      bill: null,
      paid: 500,
      balance: 1500,
      status: 'completed',
      party_payment_id: 'rp_1',
      can_view_detail: true,
      can_print_voucher: true,
      can_edit_reverse: true,
    },
  ],
};

const mockSupplierStatement: PartyStatementResponse = {
  party_type: 'supplier',
  party: { id: 'supp_1', name: 'md rubel mia', phone: '01718137560' },
  from_date: null,
  to_date: null,
  opening_balance_in_range: 0,
  summary: {
    total_billed: 2000,
    paid_or_returned: 500,
    outstanding_due: 1500,
    advance_balance: 0,
    net_balance: 1500,
  },
  unpaid_invoices: [
    {
      invoice_id: 'PO-1',
      invoice_number: 'PO-2026-0001',
      invoice_date: '2026-11-19',
      total: 2000,
      paid: 500,
      due: 1500,
      source: 'purchase_order',
    },
  ],
  transactions: [
    {
      id: 'po_1',
      date: '2026-11-19',
      created_at: '2026-11-19T10:00:00.000Z',
      tx_kind: 'purchase',
      type_label: 'Purchase',
      reference: 'PO-2026-0001',
      details: 'PO received',
      bill: 2000,
      paid: null,
      balance: 2000,
      status: 'completed',
      purchase_order_id: 'PO-1',
      can_view_detail: true,
      can_print_voucher: false,
      can_edit_reverse: false,
    },
  ],
};

const mockSummary: ReceivePaySummaryResponse = {
  from_date: null,
  to_date: null,
  totals: {
    total_customer_receivable: 2000,
    total_customer_advance: 500,
    customers_with_due_count: 1,
    total_supplier_payable: 1500,
    total_supplier_advance: 0,
    suppliers_with_due_count: 1,
    net_position: 0,
    net_receivable_payable: 500,
    total_money_received: 500,
    total_money_paid: 500,
  },
  customers: [
    {
      party_type: 'customer',
      party_id: 'cust_1',
      name: 'Afrin Momo',
      phone: '01816419470',
      total_billed: 5000,
      paid_or_returned: 3500,
      outstanding_due: 2000,
      advance_balance: 500,
      net_balance: 1500,
      unpaid_invoices_count: 1,
      age_0_30: 2000,
      age_31_60: 0,
      age_60_plus: 0,
      last_activity_date: '2026-11-11',
    },
  ],
  suppliers: [
    {
      party_type: 'supplier',
      party_id: 'supp_1',
      name: 'md rubel mia',
      phone: '01718137560',
      total_billed: 2000,
      paid_or_returned: 500,
      outstanding_due: 1500,
      advance_balance: 0,
      net_balance: 1500,
      unpaid_invoices_count: 1,
      age_0_30: 1500,
      age_31_60: 0,
      age_60_plus: 0,
      last_activity_date: '2026-11-19',
    },
  ],
  money_received_from_customers: [
    {
      id: 'rp_1',
      date: '2026-11-11',
      created_at: '2026-11-11T12:00:00.000Z',
      customer_id: 'cust_1',
      customer_name: 'Afrin Momo',
      is_anonymous: false,
      reference: 'RCV-2026-1001',
      type_label: 'Advance (deposit)',
      method_account: 'Cash · Main Cash Counter',
      amount: 500,
      party_payment_id: 'rp_1',
    },
  ],
  money_paid_to_suppliers: [
    {
      id: 'rp_supp_1',
      date: '2026-11-19',
      created_at: '2026-11-19T12:00:00.000Z',
      supplier_id: 'supp_1',
      supplier_name: 'md rubel mia',
      reference: 'PO-2026-0001',
      method_account: 'Cash · Main Cash Counter',
      amount: 500,
      party_payment_id: 'rp_supp_1',
    },
  ],
};

const mockRefreshAll = vi.fn().mockResolvedValue(undefined);
const mockCreateSupplier = vi.fn();

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    customers: mockCustomers,
    suppliers: mockSuppliers,
    paymentAccounts: mockAccounts,
    refreshAll: mockRefreshAll,
    createSupplier: mockCreateSupplier,
    updateSupplier: vi.fn(),
  }),
}));

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    can: () => true,
  }),
}));

const mockApiFetch = vi.fn();
vi.mock('../src/lib/fetchAuth', () => ({
  apiFetch: (...args: any[]) => mockApiFetch(...args),
  parseJsonResponse: async (res: any) => res.json(),
}));

vi.mock('../src/lib/partyStatementPdf', () => ({
  generatePartyStatementPdf: vi.fn(),
  generatePaymentVoucherPdf: vi.fn(),
  generateReceivePaySummaryPdf: vi.fn(),
}));

import { ReceivePayMoneyView } from '../src/components/accounting/receive-pay/ReceivePayMoneyView';

const flush = () => new Promise((r) => setTimeout(r, 20));

describe('ReceivePayMoneyView UI Tests', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockApiFetch.mockImplementation(async (url: string) => {
      if (url.includes('/api/finance/receive-pay/party/customer/cust_1')) {
        return { ok: true, json: async () => mockCustomerStatement };
      }
      if (url.includes('/api/finance/receive-pay/party/supplier/supp_1')) {
        return { ok: true, json: async () => mockSupplierStatement };
      }
      if (url.includes('/api/finance/receive-pay/summary')) {
        return { ok: true, json: async () => mockSummary };
      }
      if (url.includes('/api/finance/receive-pay/rp_1')) {
        return {
          ok: true,
          json: async () => ({
            id: 'rp_1',
            voucher_number: 'RCV-2026-1001',
            party_type: 'customer',
            party_id: 'cust_1',
            party_name: 'Afrin Momo',
            action_type: 'receive',
            tx_kind: 'advance_receipt',
            amount: 500,
            allocated_total: 0,
            advance_delta: 500,
            payment_date: '2026-11-11',
            payment_method: 'cash',
            payment_account_id: 'pmt_cash_shop',
            payment_account_name: 'Main Cash Counter',
            allocations: [],
            status: 'completed',
            created_by: 'usr_owner',
            created_by_name: 'Sobuj Sehk',
            created_at: '2026-11-11T12:00:00.000Z',
            updated_at: '2026-11-11T12:00:00.000Z',
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  it('1. renders Customer ledger view with KPI cards, unpaid invoices, courier separation badge, and transactions', async () => {
    await act(async () => {
      root.render(<ReceivePayMoneyView />);
      await flush();
    });

    const text = container.textContent || '';
    expect(text).toContain('Receive / Pay Money');
    expect(text).toContain('Afrin Momo');
    expect(text).toContain('Total sales');
    expect(text).toContain('5,000.00');
    expect(text).toContain('Due (they owe you)');
    expect(text).toContain('2,000.00');
    expect(text).toContain('Advance balance');
    expect(text).toContain('500.00');
    expect(text).toContain('Courier COD orders tracked separately');
    expect(text).toContain('INV-2026-0091');
    expect(text).toContain('RCV-2026-1001');
  });

  it('2. opens Receive Money modal with Full due shortcut and invoice allocation switcher', async () => {
    await act(async () => {
      root.render(<ReceivePayMoneyView />);
      await flush();
    });

    const receiveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Receive Money')
    )!;
    expect(receiveBtn).toBeTruthy();

    await act(async () => {
      receiveBtn.click();
      await flush();
    });

    expect(document.body.textContent).toContain('Receive Money from Customer');
    const fullDueBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Full due'
    )!;
    expect(fullDueBtn).toBeTruthy();

    await act(async () => {
      fullDueBtn.click();
      await flush();
    });

    const amtInput = document.querySelector('input[type="number"][placeholder="0.00"]') as HTMLInputElement;
    expect(amtInput.value).toBe('2000');

    const selectInvoicesBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Select invoices'
    )!;
    expect(selectInvoicesBtn).toBeTruthy();
    await act(async () => {
      selectInvoicesBtn.click();
      await flush();
    });
    expect(document.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThan(0);
  });

  it('3. switches cleanly between Supplier and Summary tabs', async () => {
    await act(async () => {
      root.render(<ReceivePayMoneyView />);
      await flush();
    });

    const supplierTab = Array.from(container.querySelectorAll('button[role="tab"]')).find(
      (b) => b.textContent?.trim() === 'Supplier'
    ) as HTMLButtonElement;
    await act(async () => {
      supplierTab.click();
      await flush();
    });

    expect(container.textContent).toContain('md rubel mia');
    expect(container.textContent).toContain('Pay Money');
    expect(container.textContent).toContain('Total purchases');
    expect(container.textContent).toContain('PO-2026-0001');

    const summaryTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Summary')
    ) as HTMLButtonElement;
    await act(async () => {
      summaryTab.click();
      await flush();
    });

    expect(container.textContent).toContain('All customers & suppliers');
    expect(container.textContent).toContain('Customers owe you');
    expect(container.textContent).toContain('You owe suppliers');
    expect(container.textContent).toContain('Customer advance');
    expect(container.textContent).toContain('Net (receivable − payable)');
    expect(container.textContent).toContain('Only with due / advance');
    expect(container.textContent).toContain('0-30 days');
    expect(container.textContent).toContain('Direct sales only (Courier COD excluded)');
    expect(container.textContent).toContain('Money received from customers');
    expect(container.textContent).toContain('Money paid to suppliers');
    expect(container.textContent).toContain('RCV-2026-1001');
  });
});
