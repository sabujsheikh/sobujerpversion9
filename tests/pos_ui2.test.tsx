// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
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

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe('WalkInPOS — POS-UI-2', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    act(() => {
      root.unmount();
    });
    container.remove();
    sessionStorage.clear();
  });

  it('1. Burst scan while another input is focused adds product and keeps focused field value intact', () => {
    vi.useFakeTimers();

    act(() => {
      root.render(<WalkInPOS />);
    });

    const nameInput = container.querySelector('input[placeholder="Optional"]') as HTMLInputElement;
    expect(nameInput).toBeTruthy();

    act(() => {
      nameInput.focus();
      setInputValue(nameInput, 'Arif');
    });
    expect(document.activeElement).toBe(nameInput);
    expect(nameInput.value).toBe('Arif');

    const barcode = '8800112233';
    for (const ch of barcode) {
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        // Simulate browser typing the burst character into the currently focused field
        setInputValue(nameInput, nameInput.value + ch);
        vi.advanceTimersByTime(10);
      });
    }

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(nameInput.value).toBe('Arif');
  });

  it('2. Slow typing of 8+ characters followed by Enter does NOT add product to cart', () => {
    vi.useFakeTimers();

    act(() => {
      root.render(<WalkInPOS />);
    });

    const barcode = '8800112233';
    for (const ch of barcode) {
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        vi.advanceTimersByTime(200);
      });
    }

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });

    expect(container.textContent).not.toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(container.textContent).toContain('Order list is empty');
  });

  it('3. Scanner status dot tracks window blur and focus', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const dot = container.querySelector('span[aria-label^="Scanner "]') as HTMLElement;
    expect(dot).toBeTruthy();
    expect(dot.getAttribute('title')).toBe('Scanner listening');
    expect(dot.getAttribute('aria-label')).toBe('Scanner listening');

    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(dot.getAttribute('title')).toBe('Scanner paused: click anywhere on the page');
    expect(dot.getAttribute('aria-label')).toBe('Scanner paused: click anywhere on the page');

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(dot.getAttribute('title')).toBe('Scanner listening');
    expect(dot.getAttribute('aria-label')).toBe('Scanner listening');
  });

  it('4. Phone lookup only runs on complete BD numbers (11 digits 01... or 13 digits 8801...) and shows no-match note when unmatched', () => {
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

    const phoneInput = container.querySelector('input[placeholder="01XXXXXXXXX"]') as HTMLInputElement;
    expect(phoneInput).toBeTruthy();

    // 5 digits -> no dropdown, no "No existing customer match"
    act(() => {
      phoneInput.focus();
      setInputValue(phoneInput, '01999');
    });
    expect(container.textContent).not.toContain('Existing Customer Master');
    expect(container.textContent).not.toContain('No existing customer match');

    // 11 digits unmatched -> no dropdown, shows "No existing customer match"
    act(() => {
      phoneInput.focus();
      setInputValue(phoneInput, '01811223344');
    });
    expect(container.textContent).not.toContain('Existing Customer Master');
    expect(container.textContent).toContain('No existing customer match');

    // 11 digits matched -> suggestion appears
    act(() => {
      phoneInput.focus();
      setInputValue(phoneInput, '01999033027');
    });
    expect(container.textContent).toContain('Existing Customer Master');
    expect(container.textContent).toContain('Arif Islam');
    expect(container.textContent).not.toContain('No existing customer match');
  });

  it('5. Split payment validates total due, disables Complete on mismatch, and enables when rows sum to total', () => {
    vi.useFakeTimers();
    act(() => {
      root.render(<WalkInPOS />);
    });

    // Add item via HID burst scan (mandatory barcode verification satisfied)
    for (const ch of '8800112233') {
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        vi.advanceTimersByTime(10);
      });
    }
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    vi.useRealTimers();
    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');

    // Switch to Split
    const splitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Split'
    );
    expect(splitBtn).toBeTruthy();
    act(() => {
      splitBtn!.click();
    });

    const getCompleteBtn = () =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Complete sale')
      ) as HTMLButtonElement;

    expect(getCompleteBtn()).toBeTruthy();
    expect(getCompleteBtn().disabled).toBe(true);
    expect(container.textContent).toContain('Split amounts must add up to the total due.');
    expect(container.textContent).toContain('Remaining ৳2,750');

    const amt1 = container.querySelector('input[aria-label="Split amount 1"]') as HTMLInputElement;
    const amt2 = container.querySelector('input[aria-label="Split amount 2"]') as HTMLInputElement;
    expect(amt1).toBeTruthy();
    expect(amt2).toBeTruthy();

    act(() => {
      setInputValue(amt1, '1000');
      setInputValue(amt2, '1750');
    });

    expect(container.textContent).toContain('Fully paid');
    expect(container.textContent).not.toContain('Split amounts must add up to the total due.');
    expect(getCompleteBtn().disabled).toBe(false);
  });

  it('6. Deprecated scanner prompt string does not exist anywhere in src/ or tests/', () => {
    const forbidden = 'Click here to enable ' + 'scanner';
    const rootDir = process.cwd();
    const files = [
      ...walkFiles(path.join(rootDir, 'src')),
      ...walkFiles(path.join(rootDir, 'tests')),
    ];
    const matches = files.filter((file) => fs.readFileSync(file, 'utf8').includes(forbidden));
    expect(matches).toEqual([]);
  });
});
