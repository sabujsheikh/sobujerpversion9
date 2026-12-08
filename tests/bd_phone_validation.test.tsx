// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import {
  convertBengaliDigits,
  extractBdPhoneFromText,
  getBdPhoneValidationError,
  isValidBdPhone,
  normalizeBdPhone,
} from '../src/lib/phone';
import { db } from '../server/db';
import { parseMessengerOrder } from '../server/parser';
import type { Customer, Product } from '../src/types';

const mockProducts: Product[] = [
  {
    id: 'prod_phone_test',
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
    id: 'cust_bd_1',
    name: 'Arif Islam',
    phone: '01711123456',
    order_count: 2,
    total_spent: 5500,
    risk_flag: false,
    rto_count: 0,
    cancelled_count: 0,
    completed_count: 2,
    addresses: [{ id: 'addr_1', customer_id: 'cust_bd_1', address_text: 'Banani, Dhaka', is_default: true }],
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockCreateOrder = vi.fn();
const mockCreateWalkInDraft = vi.fn();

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
      capabilities: ['create_edit_orders', 'walkin_pos'],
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
    orders: [],
    settings: { inside_dhaka_delivery: 70, max_testers_per_order: 5 },
    messengerDrafts: [],
    walkInDrafts: [],
    unclosedCashierDays: [],
    createOrder: mockCreateOrder,
    createWalkInDraft: mockCreateWalkInDraft,
    setActivePath: vi.fn(),
  }),
}));

import { NewOrderMessenger } from '../src/components/orders/NewOrderMessenger';
import { WalkInPOS } from '../src/components/orders/WalkInPOS';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const VALID_BD_FORMAT_CASES: { input: string; expected: string }[] = [
  // 1. International Format (+880 / 880)
  { input: '+880 1711-123456', expected: '01711123456' },
  { input: '+8801711123456', expected: '01711123456' },
  { input: '+880 1819 123 456', expected: '01819123456' },
  { input: '+880-1911-123456', expected: '01911123456' },
  { input: '8801611123456', expected: '01611123456' },
  { input: '00880 1511-123456', expected: '01511123456' },
  { input: '+880 01711-123456', expected: '01711123456' },
  { input: '(+880) 1311-123456', expected: '01311123456' },
  // 2. Local Format (01X)
  { input: '01711-123456', expected: '01711123456' },
  { input: '01711123456', expected: '01711123456' },
  { input: '01819 123456', expected: '01819123456' },
  { input: '01911 123 456', expected: '01911123456' },
  { input: '01611.123.456', expected: '01611123456' },
  { input: '(015) 11-123456', expected: '01511123456' },
  // 3. Bengali Script Digits
  { input: '+৮৮০ ১৭১১-১২৩৪৫৬', expected: '01711123456' },
  { input: '০১৭১১-১২৩৪৫৬', expected: '01711123456' },
  { input: '০১৮১৯১২৩৪৫৬', expected: '01819123456' },
  // Valid 014 operator too
  { input: '+880 1411-123456', expected: '01411123456' },
];

describe('Bangladeshi 11-digit Mobile Format Support & Validation', () => {
  it('1. Normalizes and validates all standard BD international, local, punctuated, and Bengali script formats', () => {
    for (const { input, expected } of VALID_BD_FORMAT_CASES) {
      expect(normalizeBdPhone(input)).toBe(expected);
      expect(isValidBdPhone(input)).toBe(true);
      expect(getBdPhoneValidationError(input, { required: true })).toBeNull();
      expect(extractBdPhoneFromText(`Customer Mobile: ${input}`)).toBe(expected);
    }

    expect(convertBengaliDigits('০১২৩৪৫৬৭৮৯')).toBe('0123456789');
  });

  it('2. Rejects invalid lengths, invalid BD operator prefixes (010/011/012), missing prefix, and non-BD numbers', () => {
    const invalidCases = [
      '01711-12345',      // 10 digits
      '017111234567',     // 12 digits
      '+880 1711-12345',  // 10 digits normalized
      '+880 1711-1234567',// 12 digits normalized
      '01211-123456',     // invalid operator 012
      '01111-123456',     // invalid operator 011
      '01011-123456',     // invalid operator 010
      '1711123456',       // missing leading 0 without 880
      '+1 415-555-2671',  // foreign number
      'abc01711123456',   // trailing/leading letters
    ];

    for (const bad of invalidCases) {
      expect(isValidBdPhone(bad)).toBe(false);
      expect(getBdPhoneValidationError(bad, { required: true })).toBeTruthy();
      expect(getBdPhoneValidationError(bad, { required: false })).toBeTruthy();
      expect(extractBdPhoneFromText(bad)).toBe('');
    }
  });

  it('3. Messenger parser extracts & normalizes Bengali numerals, 00880, redundant 0, parentheses, and dot-separated phones', async () => {
    const sampleProduct = Array.from(db.products.values()).find((p) => p.active)!;
    const formatsToParse = [
      '+880 01711-123456',
      '00880 1511-123456',
      '(+880) 1311-123456',
      '01611.123.456',
      '(015) 11-123456',
      '+৮৮০ ১৭১১-১২৩৪৫৬',
      '০১৭১১-১২৩৪৫৬',
      '০১৮১৯১২৩৪৫৬',
    ];

    for (const rawPhone of formatsToParse) {
      const parsed = await parseMessengerOrder(
        [
          'Arif Islam',
          'House 47, Banani, Dhaka',
          rawPhone,
          `${sampleProduct.name} - ${sampleProduct.selling_price} taka`,
          'Delivery charge - 70 taka',
        ].join('\n')
      );
      expect(parsed.phone).toBe(normalizeBdPhone(rawPhone));
      expect(parsed.phone).toMatch(/^01[3-9]\d{8}$/);
    }
  });

  it('4. Server DB enforces 11-digit BD validation on orders & non-blank walk-in drafts, normalizing valid formats while keeping blank walk-in anonymous', () => {
    const prod = Array.from(db.products.values()).find((p) => p.active && db.getAvailableStock(p.id, 'wh_shop') >= 3)!;

    // Invalid messenger phone throws
    expect(() =>
      db.createOrder({
        customer_name: 'Test User',
        customer_phone: '0171112345', // 10 digits
        delivery_address: 'Banani, Dhaka',
        channel: 'messenger',
        fulfillment_method: 'steadfast',
        items: [{ product_id: prod.id, quantity: 1 }],
        actor_id: 'usr_test',
        actor_name: 'Test',
      })
    ).toThrow(/11-digit Bangladeshi/i);

    // Invalid non-blank walk-in phone throws
    expect(() =>
      db.createOrder({
        customer_name: 'POS Guest',
        customer_phone: '01211-123456', // invalid operator
        channel: 'walk-in',
        fulfillment_method: 'n_a_walk_in',
        items: [{ product_id: prod.id, quantity: 1 }],
        actor_id: 'usr_test',
        actor_name: 'Test',
      })
    ).toThrow(/11-digit Bangladeshi/i);

    // Invalid non-blank walk-in draft throws
    expect(() =>
      db.createWalkInDraft({
        status: 'draft',
        customer_name: 'Draft Guest',
        customer_phone: '0171112',
        items: [{ product_id: prod.id, quantity: 1 }],
        actor_id: 'usr_test',
        actor_name: 'Test',
      })
    ).toThrow(/11-digit Bangladeshi/i);

    // Valid Bengali/international phone succeeds and stores canonical 11-digit 01XXXXXXXXX
    const createdMessenger = db.createOrder({
      customer_name: 'Bangla Format Customer',
      customer_phone: '+৮৮০ ১৭১১-৯৮৭৬৫৪',
      delivery_address: 'Dhanmondi, Dhaka',
      channel: 'messenger',
      fulfillment_method: 'steadfast',
      items: [{ product_id: prod.id, quantity: 1 }],
      actor_id: 'usr_test',
      actor_name: 'Test',
    });
    expect(createdMessenger.customer_phone).toBe('01711987654');

    // Blank walk-in remains anonymous
    const anonWalkIn = db.createOrder({
      customer_name: '',
      customer_phone: '',
      channel: 'walk-in',
      fulfillment_method: 'n_a_walk_in',
      items: [{ product_id: prod.id, quantity: 1 }],
      actor_id: 'usr_test',
      actor_name: 'Test',
    });
    expect(anonWalkIn.customer_phone).toBe('');
  });
});

describe('UI 11-digit Mobile Validation in New Order and POS', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    mockCreateOrder.mockReset();
    mockCreateWalkInDraft.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('5. NewOrderMessenger blocks non-11-digit numbers and normalizes BD formats (e.g. +৮৮০ ১৭১১-১২৩৪৫৬ -> 01711123456) on submit', async () => {
    mockCreateOrder.mockResolvedValue({
      id: 'ord_new_1',
      invoice_number: 'INV-9001',
      order_type: 'direct_sale',
      customer_name: 'Arif Islam',
      total: 2820,
      items: [],
      payments: [],
    });

    await act(async () => {
      root.render(<NewOrderMessenger />);
    });

    const nameInput = container.querySelector('input[placeholder="e.g. Arif Islam"]') as HTMLInputElement;
    const phoneInput = container.querySelector('input[placeholder="01XXXXXXXXX"]') as HTMLInputElement;
    const addrInput = container.querySelector('input[placeholder="House, Road, Area, Dhaka / District"]') as HTMLInputElement;
    const searchInput = container.querySelector('input[placeholder*="Search product"]') as HTMLInputElement;

    await act(async () => {
      setInputValue(nameInput, 'Arif Islam');
      setInputValue(addrInput, 'House 47, Banani, Dhaka');
      setInputValue(phoneInput, '01711-1234'); // only 9 digits
      setInputValue(searchInput, 'KDL006');
    });

    await act(async () => {
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    const confirmBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Create Order')
    )!;
    expect(confirmBtn).toBeTruthy();

    // Submit with 9 digits -> blocked with explicit 11-digit error
    await act(async () => {
      confirmBtn.click();
    });
    expect(mockCreateOrder).not.toHaveBeenCalled();
    expect(container.textContent).toContain('exactly 11 digits');

    // Now enter Bengali international format +৮৮০ ১৭১১-১২৩৪৫৬ -> normalizes & submits cleanly
    await act(async () => {
      setInputValue(phoneInput, '+৮৮০ ১৭১১-১২৩৪৫৬');
    });
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockCreateOrder.mock.calls[0][0].customer_phone).toBe('01711123456');
  });

  it('6. WalkInPOS allows blank anonymous walk-in, blocks invalid non-empty phone, and normalizes BD formats like (015) 11-123456', async () => {
    vi.useFakeTimers();
    mockCreateOrder.mockResolvedValue({
      id: 'ord_pos_1',
      invoice_number: 'INV-9002',
      customer_name: 'POS Customer',
      total: 2750,
      items: [],
      payments: [],
    });

    await act(async () => {
      root.render(<WalkInPOS />);
    });

    const phoneInput = container.querySelector('input[placeholder="01XXXXXXXXX (blank = anonymous walk-in)"]') as HTMLInputElement;

    // Add an item via HID barcode scan (mandatory verification)
    for (const ch of '8800112233') {
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        vi.advanceTimersByTime(10);
      });
    }
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    vi.useRealTimers();

    // Enter invalid 10-digit phone -> Complete Sale & Save Draft must block
    await act(async () => {
      setInputValue(phoneInput, '01711-12345');
    });

    const completeBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Complete sale')
    )!;
    await act(async () => {
      completeBtn.click();
    });

    expect(mockCreateOrder).not.toHaveBeenCalled();
    expect(container.textContent).toContain('exactly 11 digits');

    const saveDraftBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Save as draft')
    )!;
    await act(async () => {
      saveDraftBtn.click();
    });
    expect(mockCreateWalkInDraft).not.toHaveBeenCalled();

    // Enter valid formatted BD number "(015) 11-123456" -> Complete Sale opens double-verify modal -> Confirm submits canonical "01511123456"
    await act(async () => {
      setInputValue(phoneInput, '(015) 11-123456');
    });
    await act(async () => {
      completeBtn.click();
    });

    expect(mockCreateOrder).not.toHaveBeenCalled();
    const confirmCompleteBtn = Array.from(document.body.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Complete Sale')
    ) as HTMLButtonElement;
    expect(confirmCompleteBtn).toBeTruthy();
    await act(async () => {
      confirmCompleteBtn.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockCreateOrder.mock.calls[0][0].customer_phone).toBe('01511123456');
  });
});
