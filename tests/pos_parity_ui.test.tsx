// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Customer, Order, Product } from '../src/types';

const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold Absolu',
    perfume_name: 'Karus Gold Absolu',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    barcode: '8800112233',
    selling_price: 2750,
    avg_cost: 1600,
    is_bundle: false,
    active: true,
    stock_on_hand: 10,
    stock_reserved: 0,
    stock_available: 10,
    low_stock_threshold: 2,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockCustomers: Customer[] = [
  {
    id: 'cust_walkin_anon',
    name: 'Anonymous Walk-in',
    phone: '',
    addresses: [],
    rating: 3,
    order_count: 15,
    total_spent: 50000,
    rto_count: 0,
    risk_flag: false,
    is_anonymous: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cust_real_1',
    name: 'Arif Islam',
    phone: '01999033027',
    addresses: [
      {
        id: 'addr_real_1',
        customer_id: 'cust_real_1',
        address_text: 'House 47, Banani, Dhaka',
        is_default: true,
      },
    ],
    rating: 5,
    order_count: 4,
    total_spent: 18500,
    rto_count: 0,
    risk_flag: false,
    last_order_date: '2026-03-14T10:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockOrders: Order[] = [];

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: {
      id: 'usr_sales',
      name: 'Tanvir',
      email: 'tanvir@mirageperfume.com',
      phone: '01700000003',
      role: 'Sales & Orders',
      role_key: 'sales',
      tier: 3,
      active: true,
      capabilities: ['create_edit_orders'],
      created_at: '2026-01-01T00:00:00.000Z',
    },
    can: () => true,
    sessionToken: 'test-token',
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    customers: mockCustomers,
    orders: mockOrders,
    settings: { max_testers_per_order: 5 },
    activeCashierClosing: null,
    unclosedCashierDays: [],
    setActivePath: vi.fn(),
    createOrder: vi.fn(),
  }),
}));

import { CustomerLookupInput } from '../src/components/common/CustomerLookupInput';
import { WalkInPOS } from '../src/components/orders/WalkInPOS';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Walk-in POS Parity UI — CustomerLookupInput & WalkInPOS', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    sessionStorage.clear();
  });

  it('excludes anonymous customer, shows phone + order count + last order date in suggestions, and renders concise returning-customer chip in pos layout', () => {
    const Harness: React.FC = () => {
      const [name, setName] = useState('');
      const [phone, setPhone] = useState('');
      return (
        <CustomerLookupInput
          customerName={name}
          onCustomerNameChange={setName}
          customerPhone={phone}
          onCustomerPhoneChange={setPhone}
          layout="pos"
          showAddress={false}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const inputs = container.querySelectorAll('input');
    const nameInput = inputs[0] as HTMLInputElement;
    const phoneInput = inputs[1] as HTMLInputElement;

    // Searching "Anonymous" must NOT match cust_walkin_anon
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, 'Anon');
    });
    expect(container.textContent).not.toContain('Anonymous Walk-in');

    // Searching "Arif" shows suggestion row with phone, order count, and last order date
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, 'Arif');
    });
    expect(container.textContent).toContain('Arif Islam');
    expect(container.textContent).toContain('01999033027');
    expect(container.textContent).toContain('4 orders');
    expect(container.textContent).toContain('Last: 14 Mar 2026');

    // Typing full phone in POS shows concise single-line returning-customer chip
    act(() => {
      setInputValue(phoneInput, '01999033027');
    });
    const chip = container.querySelector('[data-testid="pos-returning-customer-chip"]');
    expect(chip).toBeTruthy();
    expect(chip!.textContent).toContain('Returning customer: 4 orders, last purchase 14 Mar 2026');

    // Clearing phone clears the returning-customer chip
    act(() => {
      setInputValue(phoneInput, '');
    });
    expect(container.querySelector('[data-testid="pos-returning-customer-chip"]')).toBeNull();
  });

  it('defaults WalkInPOS phone & name to empty, hides optional address when phone is blank, and opens TesterPickerModal to add free testers', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const inputs = Array.from(container.querySelectorAll('input')) as HTMLInputElement[];
    const phoneInput = inputs.find((i) => i.placeholder === '01XXXXXXXXX')!;
    const nameInput = inputs.find((i) => i.placeholder === 'e.g. Arif Islam')!;

    expect(phoneInput.value).toBe('');
    expect(nameInput.value).toBe('');

    // Optional address toggle hidden when phone is blank
    expect(container.textContent).not.toContain('+ Add optional address');
    expect(container.querySelector('input[placeholder="Optional customer address"]')).toBeNull();

    // Entering phone reveals collapsed "+ Add optional address" toggle
    act(() => {
      setInputValue(phoneInput, '01999033027');
    });
    const addAddrBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add optional address')
    );
    expect(addAddrBtn).toBeTruthy();
    expect(container.querySelector('input[placeholder="Optional customer address"]')).toBeNull();

    act(() => {
      addAddrBtn!.click();
    });
    expect(container.querySelector('input[placeholder="Optional customer address"]')).toBeTruthy();

    // Tester button opens modal and adds a free tester to the cart
    const testerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Tester' || b.getAttribute('title')?.includes('tester')
    );
    expect(testerBtn).toBeTruthy();
    act(() => {
      testerBtn!.click();
    });

    const modalButtons = Array.from(document.body.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('+ Add Tester')
    );
    expect(modalButtons.length).toBeGreaterThan(0);
    act(() => {
      modalButtons[0].click();
    });

    expect(container.textContent).toContain('FREE TESTER');
    expect(container.textContent).toContain('Free (৳0)');
  });
});
