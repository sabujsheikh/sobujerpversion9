// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import type { CourierBooking, Customer, Order, User } from '../src/types';

let mockCurrentUser: User = {
  id: 'usr_owner',
  name: 'Sobuj Sheikh',
  email: 'sobuj@mirageperfume.com',
  phone: '01999033027',
  tier: 1,
  role: 'Owner',
  role_key: 'owner',
  active: true,
  capabilities: [],
  toggles: {},
  created_at: new Date().toISOString(),
};

let mockOrders: Order[] = [];
let mockCustomers: Customer[] = [];
let mockBookings: CourierBooking[] = [];
const mockUsers: User[] = [
  {
    id: 'usr_owner',
    name: 'Sobuj Sheikh',
    email: 'sobuj@mirageperfume.com',
    phone: '01999033027',
    tier: 1,
    role: 'Owner',
    role_key: 'owner',
    active: true,
    capabilities: [],
    toggles: {},
    created_at: new Date().toISOString(),
  },
  {
    id: 'usr_sales',
    name: 'Tanvir Ahmed',
    email: 'tanvir@mirageperfume.com',
    phone: '01700000001',
    tier: 2,
    role: 'Sales Staff',
    role_key: 'sales',
    active: true,
    capabilities: [],
    toggles: {},
    created_at: new Date().toISOString(),
  },
];

vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    can: () => true,
    currentUser: mockCurrentUser,
    users: mockUsers,
    allUsers: mockUsers,
    tier: mockCurrentUser.tier,
    isAuthenticated: true,
    isLoading: false,
    sessionToken: 'test-token',
    updateProfile: vi.fn(),
  }),
}));

const mockFetchCustomerRfm = vi.fn().mockRejectedValue(new Error('offline'));

vi.mock('../src/context/AppContext', () => ({
  AppProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useApp: () => ({
    activePath: '/orders',
    setActivePath: vi.fn(),
    orders: mockOrders,
    products: [],
    customers: mockCustomers,
    courierBookings: mockBookings,
    users: mockUsers,
    customerReturns: [],
    settings: {
      company_name: 'Mirage Perfume',
      phone: '01999033027',
      address: 'Banani, Dhaka',
      delivery_charge_dhaka: 70,
      delivery_charge_outside: 120,
    },
    cancelOrder: vi.fn(),
    deliverOrder: vi.fn(),
    refreshAll: vi.fn(),
    bookCourier: vi.fn(),
    fetchCustomerRfm: mockFetchCustomerRfm,
  }),
}));

import { AllOrdersView } from '../src/components/orders/AllOrdersView';

const EXPECTED_13_BUSINESS_HEADERS = [
  'Invoice No.',
  'Date',
  'Customer & Address',
  'Sales Channel',
  'Order Status',
  'Items',
  'Payment Status',
  'Payment Method',
  'Payment Summary',
  'COD',
  'Consignment',
  'Customer Profile',
  'Created By',
];

function normalizeHeaderText(th: Element): string {
  return (th.textContent || '')
    .replace(/[↕↑↓]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('All Sales & Orders — Prototype Layout, Owner Default Financial View, Selection Mode, Filters, Sorting & RFM Drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockCurrentUser = {
      id: 'usr_owner',
      name: 'Sobuj Sheikh',
      email: 'sobuj@mirageperfume.com',
      phone: '01999033027',
      tier: 1,
      role: 'Owner',
      role_key: 'owner',
      active: true,
      capabilities: [],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    const courierOrder: Order = {
      id: 'ord_courier_1',
      invoice_number: 'INV-2026-0093',
      order_barcode: 'MP-INV-2026-0093',
      order_type: 'direct_sale',
      customer_id: 'cust_returning',
      customer_name: 'Arif Islam',
      customer_phone: '01999033027',
      delivery_address_text: 'House 47, Road 27, Banani, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      courier_provider: 'steadfast',
      courier_booked: true,
      courier_tracking_code: 'SF123456789',
      courier_cod_amount: 650,
      status: 'dispatched',
      items: [
        {
          id: 'it_1',
          order_id: 'ord_courier_1',
          product_id: 'p1',
          sku: 'KDL006',
          product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
          barcode: '6291107971001',
          quantity: 2,
          unit_price: 1000,
          discount_amount: 0,
          total_price: 2000,
          unit_cost_at_sale: 800,
        },
        {
          id: 'it_2',
          order_id: 'ord_courier_1',
          product_id: 'p2',
          sku: 'AMF002',
          product_name: 'Armaf Dunescape EDP 100ML',
          barcode: '6291107971002',
          quantity: 1,
          unit_price: 650,
          discount_amount: 0,
          total_price: 650,
          unit_cost_at_sale: 500,
        },
      ],
      subtotal: 2650,
      delivery_charge: 0,
      discount_amount: 0,
      total: 2650,
      payments: [
        {
          id: 'pay_1',
          order_id: 'ord_courier_1',
          method: 'bkash',
          amount: 1200,
          status: 'completed',
          payment_account_id: 'acc_bkash',
          received_by: 'usr_sales',
          created_at: '2026-09-24T14:15:00.000Z',
        },
        {
          id: 'pay_2',
          order_id: 'ord_courier_1',
          method: 'nagad',
          amount: 800,
          status: 'completed',
          payment_account_id: 'acc_nagad',
          received_by: 'usr_sales',
          created_at: '2026-09-24T14:15:00.000Z',
        },
      ],
      paid_amount: 2000,
      due_amount: 650,
      financial_summary: {
        product_sales: 2650,
        product_cost_cogs: 1700,
        delivery_income: 0,
        service_income: 0,
        discount_amount: 0,
        estimated_courier_charge: 90,
        actual_courier_charge: 85,
        delivery_variance: 5,
        refunds_total: 0,
        net_collected: 2000,
        outstanding_due: 650,
        gross_order_value: 2650,
        courier_fee_confirmed: true,
        courier_cod_fee: 10,
        courier_vat_fee: 0,
        courier_other_adjustments: 0,
        expected_net_payout: 555,
        actual_payout_received: 555,
        settlement_variance: 0,
        settlement_status: 'Settled',
        settlement_batch_number: 'STL-2026-01',
        settlement_batch_discrepancy: 0,
        gross_profit: 950,
        adjustments_net: 0,
        net_contribution_profit: 865,
        margin_percent: 32.6,
      },
      created_by: 'usr_sales',
      created_by_name: 'Tanvir Ahmed',
      created_at: '2026-09-24T14:15:00.000Z', // 08:15 PM Asia/Dhaka
      updated_at: '2026-09-24T14:15:00.000Z',
    };

    const returningPriorOrder: Order = {
      ...courierOrder,
      id: 'ord_returning_prior',
      invoice_number: 'INV-2026-0050',
      order_barcode: 'MP-INV-2026-0050',
      status: 'delivered',
      courier_booked: false,
      courier_tracking_code: undefined,
      created_at: '2026-09-01T10:00:00.000Z',
      updated_at: '2026-09-02T10:00:00.000Z',
    };

    const walkInOrder: Order = {
      id: 'ord_walkin_2',
      invoice_number: 'INV-2026-0094',
      order_barcode: 'MP-INV-2026-0094',
      order_type: 'direct_sale',
      customer_id: 'cust_walkin_anon',
      customer_name: 'Walk-in Customer',
      customer_phone: '—',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      status: 'delivered',
      items: [
        {
          id: 'it_3',
          order_id: 'ord_walkin_2',
          product_id: 'p1',
          sku: 'KDL006',
          product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
          barcode: '6291107971001',
          quantity: 1,
          unit_price: 2750,
          discount_amount: 0,
          total_price: 2750,
          unit_cost_at_sale: 1800,
        },
      ],
      subtotal: 2750,
      delivery_charge: 0,
      discount_amount: 0,
      total: 2750,
      payments: [
        {
          id: 'pay_3',
          order_id: 'ord_walkin_2',
          method: 'cash',
          amount: 2750,
          status: 'completed',
          payment_account_id: 'acc_cash',
          received_by: 'usr_owner',
          created_at: '2026-09-24T15:00:00.000Z',
        },
      ],
      paid_amount: 2750,
      due_amount: 0,
      created_by: 'usr_owner',
      created_by_name: 'Sobuj Sheikh',
      created_at: '2026-09-24T15:00:00.000Z',
      updated_at: '2026-09-24T15:00:00.000Z',
    };

    const firstTimeConfirmedOrder: Order = {
      id: 'ord_new_3',
      invoice_number: 'INV-2026-0095',
      order_barcode: 'MP-INV-2026-0095',
      order_type: 'direct_sale',
      customer_id: 'cust_brand_new',
      customer_name: 'Nadia Rahman',
      customer_phone: '01722334455',
      delivery_address_text: 'Uttara Sector 11, Dhaka',
      channel: 'whatsapp',
      fulfillment_method: 'in_house',
      status: 'confirmed',
      items: [
        {
          id: 'it_4',
          order_id: 'ord_new_3',
          product_id: 'p2',
          sku: 'AMF002',
          product_name: 'Armaf Dunescape EDP 100ML',
          barcode: '6291107971002',
          quantity: 1,
          unit_price: 3400,
          discount_amount: 0,
          total_price: 3400,
          unit_cost_at_sale: 2100,
        },
      ],
      subtotal: 3400,
      delivery_charge: 0,
      discount_amount: 0,
      total: 3400,
      payments: [],
      paid_amount: 0,
      due_amount: 3400,
      created_by: 'usr_sales',
      created_by_name: 'Tanvir Ahmed',
      created_at: '2026-09-24T16:00:00.000Z',
      updated_at: '2026-09-24T16:00:00.000Z',
    };

    mockOrders = [courierOrder, returningPriorOrder, walkInOrder, firstTimeConfirmedOrder];
    mockCustomers = [
      {
        id: 'cust_returning',
        name: 'Arif Islam',
        phone: '01999033027',
        customer_type: 'retail',
        city: 'Dhaka',
        total_spent: 5300,
        order_count: 2,
        risk_flag: false,
        membership_enrolled: true,
        membership_tier: 'gold',
        membership_number: 'MP-MEM-0012',
        membership_points: 53,
        addresses: [],
        created_at: new Date().toISOString(),
      },
      {
        id: 'cust_walkin_anon',
        name: 'Walk-in Customer',
        phone: '0000000000',
        customer_type: 'retail',
        city: 'Dhaka',
        total_spent: 2750,
        order_count: 1,
        risk_flag: false,
        is_anonymous: true,
        addresses: [],
        created_at: new Date().toISOString(),
      },
      {
        id: 'cust_brand_new',
        name: 'Nadia Rahman',
        phone: '01722334455',
        customer_type: 'retail',
        city: 'Dhaka',
        total_spent: 0,
        order_count: 1,
        risk_flag: false,
        addresses: [],
        created_at: new Date().toISOString(),
      },
    ];
    mockBookings = [
      {
        id: 'bk_1',
        order_id: 'ord_courier_1',
        invoice_number: 'INV-2026-0093',
        customer_name: 'Arif Islam',
        customer_phone: '01999033027',
        delivery_address: 'Banani',
        booking_id: 'BID123',
        courier_provider: 'steadfast',
        consignment_no: 'SF123456789',
        cod_amount: 650,
        delivery_charge: 70,
        status: 'booked',
        booked_at: '2026-09-24T14:30:00.000Z',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [courierOrder, walkInOrder, firstTimeConfirmedOrder],
            total: 3,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { dispatched: 1, delivered: 1, confirmed: 1 },
          }),
      })
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('Owner defaults to Financial View automatically and non-Owner stays in Operational View without Financial View access', async () => {
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Owner immediately sees Financial View KPIs + Financial columns without clicking toggle
    expect(container.textContent).toContain('Recognized Sales (Filtered)');
    expect(container.textContent).toContain('Product COGS');
    expect(container.textContent).toContain('Net Contribution');

    const ownerHeaders = Array.from(container.querySelectorAll('table thead th')).map(normalizeHeaderText);
    expect(ownerHeaders.slice(0, 13)).toEqual(EXPECTED_13_BUSINESS_HEADERS);
    expect(ownerHeaders).toContain('Expected Net Payout');
    expect(ownerHeaders).toContain('Actual Payout Received');
    expect(ownerHeaders).toContain('Settlement Variance');
    expect(ownerHeaders).toContain('Settlement Status');
    expect(ownerHeaders).toContain('Net Profit');
    expect(ownerHeaders[ownerHeaders.length - 1]).toBe('Quick Actions');

    // Non-Owner must NOT see Financial View toggle or KPIs
    mockCurrentUser = {
      id: 'usr_sales',
      name: 'Tanvir Ahmed',
      email: 'tanvir@mirageperfume.com',
      phone: '01700000001',
      tier: 2,
      role: 'Sales Staff',
      role_key: 'sales',
      active: true,
      capabilities: [],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const nonOwnerFinBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Financial View (Owner)')
    );
    expect(nonOwnerFinBtn).toBeUndefined();
    expect(container.textContent).not.toContain('Recognized Sales (Filtered)');
    const nonOwnerHeaders = Array.from(container.querySelectorAll('table thead th')).map(normalizeHeaderText);
    expect(nonOwnerHeaders).toEqual([...EXPECTED_13_BUSINESS_HEADERS, 'Quick Actions']);
  });

  it('renders exact 13 Operational columns, shortened #0093 invoice, Partial/Method, Dhaka time, stacked Profile, and no min-w-[1890px]', async () => {
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Switch Owner to Operational View
    const opBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Operational View'
    )!;
    expect(opBtn).toBeTruthy();
    await act(async () => {
      opBtn.click();
    });

    const table = container.querySelector('table')!;
    expect(table).not.toBeNull();
    expect(table.className).not.toContain('min-w-[1890px]');
    expect(table.className).toContain('min-w-[1270px]');

    const cols = Array.from(table.querySelectorAll('colgroup col'));
    const headers = Array.from(table.querySelectorAll('thead th'));
    const headerLabels = headers.map(normalizeHeaderText);

    expect(headerLabels).toEqual([...EXPECTED_13_BUSINESS_HEADERS, 'Quick Actions']);
    expect(cols.length).toBe(14);
    expect(headers.length).toBe(14);

    // Sticky Invoice No. and Date left offsets (no selection column in normal mode)
    const th0 = headers[0] as HTMLElement;
    const th1 = headers[1] as HTMLElement;
    expect(th0.className).toContain('sticky');
    expect(th0.style.left).toBe('0px');
    expect(th1.className).toContain('sticky');
    expect(th1.style.left).toBe('90px');

    // Verify exact alignments on headers
    expect(headers[0].className).toContain('text-left'); // Invoice No.
    expect(headers[1].className).toContain('text-left'); // Date
    expect(headers[2].className).toContain('text-left'); // Customer & Address
    expect(headers[3].className).toContain('text-center'); // Sales Channel
    expect(headers[4].className).toContain('text-center'); // Order Status
    expect(headers[5].className).toContain('text-center'); // Items
    expect(headers[6].className).toContain('text-center'); // Payment Status
    expect(headers[7].className).toContain('text-left'); // Payment Method
    expect(headers[8].className).toContain('text-right'); // Payment Summary
    expect(headers[9].className).toContain('text-right'); // COD
    expect(headers[10].className).toContain('text-left'); // Consignment
    expect(headers[11].className).toContain('text-left'); // Customer Profile
    expect(headers[12].className).toContain('text-left'); // Created By
    expect(headers[13].className).toContain('text-center'); // Quick Actions

    const rows = Array.from(table.querySelectorAll('tbody tr'));
    expect(rows.length).toBe(3);

    const courierRow = rows.find((r) => r.textContent?.includes('#0093'))!;
    const walkInRow = rows.find((r) => r.textContent?.includes('#0094'))!;
    const newUnratedRow = rows.find((r) => r.textContent?.includes('#0095'))!;
    expect(courierRow).toBeTruthy();
    expect(walkInRow).toBeTruthy();
    expect(newUnratedRow).toBeTruthy();

    const courierCells = Array.from(courierRow.querySelectorAll('td'));
    const walkInCells = Array.from(walkInRow.querySelectorAll('td'));
    const newUnratedCells = Array.from(newUnratedRow.querySelectorAll('td'));

    // 1. Shortened Invoice Ref + Full title + No internal ID
    expect(courierCells[0].textContent?.trim()).toBe('#0093');
    expect(courierCells[0].querySelector('[title="INV-2026-0093"]')).not.toBeNull();
    expect(courierCells[0].textContent).not.toContain('ord_courier_1');

    // 2. Date (24 Sep 2026 / 08:15 PM Dhaka)
    expect(courierCells[1].textContent).toContain('24 Sep 2026');
    expect(courierCells[1].textContent).toContain('08:15 PM');

    // 3. Customer & Address
    expect(courierCells[2].textContent).toContain('Arif Islam');
    expect(courierCells[2].textContent).toContain('01999033027');
    expect(courierCells[2].textContent).toContain('House 47, Road 27, Banani, Dhaka');
    expect(walkInCells[2].textContent).toContain('Mirage Showroom (Walk-in)');

    // 4. Sales Channel
    expect(courierCells[3].textContent?.trim()).toBe('Messenger');
    expect(walkInCells[3].textContent?.trim()).toBe('Walk-in');
    expect(newUnratedCells[3].textContent?.trim()).toBe('WhatsApp');

    // 5. Order Status
    expect(courierCells[4].textContent?.trim()).toBe('Dispatched');
    expect(walkInCells[4].textContent?.trim()).toBe('Delivered');
    expect(newUnratedCells[4].textContent?.trim()).toBe('Confirmed');

    // 6. Items breakdown popover
    const itemsButton = courierCells[5].querySelector('button')!;
    expect(itemsButton.textContent?.trim()).toBe('3 Items');
    await act(async () => {
      itemsButton.click();
    });
    expect(courierCells[5].textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');

    // 7, 8, 9. Payment Status (Partial), Method (— when unpaid), Payment Summary
    expect(courierCells[6].textContent?.trim()).toBe('Partial');
    expect(courierCells[7].textContent?.trim()).toBe('Multiple');
    expect(courierCells[8].textContent).toContain('Paid: ৳2,000');
    expect(courierCells[8].textContent).toContain('Due: ৳650');

    expect(walkInCells[6].textContent?.trim()).toBe('Paid');
    expect(walkInCells[7].textContent?.trim()).toBe('Cash');

    expect(newUnratedCells[6].textContent?.trim()).toBe('Due');
    expect(newUnratedCells[7].textContent?.trim()).toBe('—');

    // 10 & 11. COD and Consignment
    expect(courierCells[9].textContent?.trim()).toBe('৳650');
    expect(courierCells[10].textContent).toContain('Steadfast');
    expect(courierCells[10].textContent).toContain('SF123456789');
    expect(walkInCells[9].textContent?.trim()).toBe('—');
    expect(walkInCells[10].textContent?.trim()).toBe('—');

    // 12. Customer Profile (stacked vertically)
    expect(courierCells[11].textContent).toContain('Returning');
    expect(courierCells[11].textContent).toContain('/100');
    expect(courierCells[11].textContent).toContain('Reliable');

    // 13. Created By
    expect(courierCells[12].textContent?.trim()).toBe('Tanvir Ahmed');
    expect(walkInCells[12].textContent?.trim()).toBe('Sobuj Sheikh');
  });

  it('enforces 4 status tabs, collapsible 11-filter panel, immediate sorting, explicit Selection Mode, and CustomerRfmDrawer eligibility', async () => {
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Only 4 status tabs (no Confirmed, Packed, or Dispatched top-level tabs)
    const statusTabButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      ['All Time', 'Delivered', 'Cancelled', 'RTO', 'Confirmed', 'Packed', 'Dispatched'].some((lbl) =>
        b.textContent?.trim().startsWith(lbl)
      )
    );
    const tabLabels = statusTabButtons.map((b) => b.textContent?.replace(/[0-9]+/g, '').trim());
    expect(tabLabels).toEqual(['All Time', 'Delivered', 'Cancelled', 'RTO']);

    // Normal mode: NO checkboxes rendered in the table
    expect(container.querySelectorAll('table input[type="checkbox"]').length).toBe(0);

    // Click Select -> shows row checkboxes and select-all checkbox
    const selectBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Select')
    )!;
    await act(async () => {
      selectBtn.click();
    });
    const tableCheckboxes = container.querySelectorAll('table input[type="checkbox"]');
    expect(tableCheckboxes.length).toBe(4); // 1 header + 3 rows

    // Select first row -> contextual bulk bar appears
    await act(async () => {
      (tableCheckboxes[1] as HTMLInputElement).click();
    });
    expect(container.textContent).toContain('1 selected');
    expect(container.textContent).toContain('Print Invoices');
    expect(container.textContent).toContain('Packing Slips');
    expect(container.textContent).toContain('Export Selected');

    // Click Cancel -> exits Selection Mode and hides checkboxes
    const cancelSelBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Cancel'
    )!;
    await act(async () => {
      cancelSelBtn.click();
    });
    expect(container.querySelectorAll('table input[type="checkbox"]').length).toBe(0);

    // Expand collapsible Filters panel -> verify 11 filters and NO Apply button inside filter panel
    const filterToggle = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Filters')
    )!;
    await act(async () => {
      filterToggle.click();
    });
    expect(container.querySelector('#filter-location')).not.toBeNull();
    expect(container.querySelector('#filter-date-from')).not.toBeNull();
    expect(container.querySelector('#filter-date-to')).not.toBeNull();
    expect(container.querySelector('#filter-channel')).not.toBeNull();
    expect(container.querySelector('#filter-customer')).not.toBeNull();
    expect(container.querySelector('#filter-order-status')).not.toBeNull();
    expect(container.querySelector('#filter-payment-status')).not.toBeNull();
    expect(container.querySelector('#filter-payment-method')).not.toBeNull();
    expect(container.querySelector('#filter-courier')).not.toBeNull();
    expect(container.querySelector('#filter-created-by')).not.toBeNull();
    expect(container.querySelector('#filter-profile')).not.toBeNull();
    expect(container.textContent).toContain('Changes apply immediately. No Apply button.');

    // Immediate filtering by Order Status = Dispatched
    const orderStatusSel = container.querySelector('#filter-order-status') as HTMLSelectElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(orderStatusSel, 'dispatched');
      orderStatusSel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelectorAll('table tbody tr').length).toBe(1);
    expect(container.textContent).toContain('#0093');

    // Clear all filters restores all 3 rows
    const clearBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Clear all filters'
    )!;
    await act(async () => {
      clearBtn.click();
    });
    expect(container.querySelectorAll('table tbody tr').length).toBe(3);

    // Immediate header sorting by Invoice No. updates Sort notice and order
    const invSortBtn = Array.from(container.querySelectorAll('table thead button')).find((b) =>
      b.textContent?.includes('Invoice No.')
    ) as HTMLButtonElement;
    await act(async () => {
      invSortBtn.click();
    });
    expect(container.textContent).toContain('Sorted by Invoice No. ↑');
    const firstRowText = container.querySelector('table tbody tr')!.textContent;
    expect(firstRowText).toContain('#0093');

    // Anonymous walk-in customer click must NOT open CustomerRfmDrawer
    const walkInRow = Array.from(container.querySelectorAll('table tbody tr')).find((r) =>
      r.textContent?.includes('#0094')
    )!;
    const walkInNameEl = Array.from(walkInRow.querySelectorAll('div')).find(
      (d) => d.textContent?.trim() === 'Walk-in Customer'
    ) as HTMLElement;
    await act(async () => {
      walkInNameEl.click();
    });
    expect(container.querySelector('[aria-label="Customer profile"]')).toBeNull();

    // Registered customer click opens CustomerRfmDrawer with Membership + RFM breakdown
    const courierRow = Array.from(container.querySelectorAll('table tbody tr')).find((r) =>
      r.textContent?.includes('#0093')
    )!;
    const arifNameEl = Array.from(courierRow.querySelectorAll('div')).find(
      (d) => d.textContent?.trim() === 'Arif Islam'
    ) as HTMLElement;
    await act(async () => {
      arifNameEl.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const drawer = container.querySelector('[aria-label="Customer profile"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.textContent).toContain('Arif Islam');
    expect(drawer!.textContent).toContain('Gold Member');
    expect(drawer!.textContent).toContain('Customer RFM Profile (0–100)');
  });
});
