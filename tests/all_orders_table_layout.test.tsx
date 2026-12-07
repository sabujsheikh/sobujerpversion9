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

describe('All Sales & Orders — 13-Column ERP Layout, Alignment, Data Separation & Owner Financial View', () => {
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
      customer_id: 'cust_new',
      customer_name: 'Walk-in Guest',
      customer_phone: '01811223344',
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
        addresses: [],
        created_at: new Date().toISOString(),
      },
      {
        id: 'cust_new',
        name: 'Walk-in Guest',
        phone: '01811223344',
        customer_type: 'retail',
        city: 'Dhaka',
        total_spent: 2750,
        order_count: 1,
        risk_flag: false,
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

  it('renders the exact 13 business columns in order plus Quick Actions with matching colgroup, header, and cell alignments', async () => {
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const table = container.querySelector('table');
    expect(table).not.toBeNull();

    const cols = Array.from(table!.querySelectorAll('colgroup col'));
    const headers = Array.from(table!.querySelectorAll('thead th'));
    const headerLabels = headers.map((th) => th.textContent?.replace(/\s+/g, ' ').trim());

    expect(headerLabels).toEqual([...EXPECTED_13_BUSINESS_HEADERS, 'Quick Actions']);
    expect(cols.length).toBe(14);
    expect(headers.length).toBe(14);

    // Sticky Invoice No. and Date left offsets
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

    const rows = Array.from(table!.querySelectorAll('tbody tr'));
    expect(rows.length).toBe(3);

    // Find rows by invoice number
    const courierRow = rows.find((r) => r.textContent?.includes('INV-2026-0093'))!;
    const walkInRow = rows.find((r) => r.textContent?.includes('INV-2026-0094'))!;
    const newUnratedRow = rows.find((r) => r.textContent?.includes('INV-2026-0095'))!;
    expect(courierRow).toBeTruthy();
    expect(walkInRow).toBeTruthy();
    expect(newUnratedRow).toBeTruthy();

    const courierCells = Array.from(courierRow.querySelectorAll('td'));
    const walkInCells = Array.from(walkInRow.querySelectorAll('td'));
    const newUnratedCells = Array.from(newUnratedRow.querySelectorAll('td'));
    expect(courierCells.length).toBe(14);
    expect(walkInCells.length).toBe(14);
    expect(newUnratedCells.length).toBe(14);

    // 1. Invoice No. (not internal ID)
    expect(courierCells[0].textContent).toContain('INV-2026-0093');
    expect(courierCells[0].textContent).not.toContain('ord_courier_1');

    // 2. Date (24 Sep 2026 / 08:15 PM Dhaka)
    expect(courierCells[1].textContent).toContain('24 Sep 2026');
    expect(courierCells[1].textContent).toContain('08:15 PM');

    // 3. Customer & Address (courier address vs Walk-in showroom)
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

    // 6. Items count primary value + clickable breakdown popover
    const itemsButton = courierCells[5].querySelector('button')!;
    expect(itemsButton.textContent?.trim()).toBe('3 Items');
    expect(courierCells[5].textContent).not.toContain('Khadlaj Karus Gold Absolu');
    await act(async () => {
      itemsButton.click();
    });
    expect(courierCells[5].textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(courierCells[5].textContent).toContain('Armaf Dunescape EDP 100ML');

    // 7, 8, 9. Separate Payment Status, Payment Method, Payment Summary
    expect(courierCells[6].textContent?.trim()).toBe('Partially Paid');
    expect(courierCells[7].textContent?.trim()).toBe('Multiple');
    expect(courierCells[8].textContent).toContain('Paid: ৳2,000');
    expect(courierCells[8].textContent).toContain('Due: ৳650');

    expect(walkInCells[6].textContent?.trim()).toBe('Paid');
    expect(walkInCells[7].textContent?.trim()).toBe('Cash');

    expect(newUnratedCells[6].textContent?.trim()).toBe('Due');

    // 10 & 11. COD and Consignment (dash when non-courier, real values when courier)
    expect(courierCells[9].textContent?.trim()).toBe('৳650');
    expect(courierCells[10].textContent).toContain('Steadfast');
    expect(courierCells[10].textContent).toContain('SF123456789');

    expect(walkInCells[9].textContent?.trim()).toBe('—');
    expect(walkInCells[10].textContent?.trim()).toBe('—');
    expect(newUnratedCells[9].textContent?.trim()).toBe('—');
    expect(newUnratedCells[10].textContent?.trim()).toBe('—');

    // 12. Customer Profile (Relationship · Value · Reliability)
    expect(courierCells[11].textContent).toContain('Returning');
    expect(courierCells[11].textContent).toContain('/100');
    expect(courierCells[11].textContent).toContain('Reliable');

    expect(walkInCells[11].textContent).toContain('New');
    expect(walkInCells[11].textContent).toContain('Reliable');

    expect(newUnratedCells[11].textContent).toContain('New');
    expect(newUnratedCells[11].textContent).toContain('Unrated');

    // 13. Created By (final business-data column before Quick Actions)
    expect(courierCells[12].textContent?.trim()).toBe('Tanvir Ahmed');
    expect(walkInCells[12].textContent?.trim()).toBe('Sobuj Sheikh');
  });

  it('Owner Financial View preserves all 13 operational columns and appends courier settlement & profit columns; non-Owner hides Financial View', async () => {
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const finBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Financial View (Owner)')
    );
    expect(finBtn).toBeTruthy();

    await act(async () => {
      finBtn!.click();
    });

    const table = container.querySelector('table')!;
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) =>
      th.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(headers.slice(0, 13)).toEqual(EXPECTED_13_BUSINESS_HEADERS);
    expect(headers).toContain('Expected Net Payout');
    expect(headers).toContain('Actual Payout Received');
    expect(headers).toContain('Settlement Variance');
    expect(headers).toContain('Settlement Status');
    expect(headers).toContain('Net Profit');
    expect(headers[headers.length - 1]).toBe('Quick Actions');
    expect(table.querySelectorAll('colgroup col').length).toBe(headers.length);

    // Non-Owner must NOT see Financial View toggle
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
    const nonOwnerHeaders = Array.from(container.querySelectorAll('table thead th')).map((th) =>
      th.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(nonOwnerHeaders).toEqual([...EXPECTED_13_BUSINESS_HEADERS, 'Quick Actions']);
  });
});
