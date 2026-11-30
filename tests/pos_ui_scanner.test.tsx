// @vitest-environment jsdom
import React from 'react';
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

const mockCustomers: Customer[] = [];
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

import { WalkInPOS } from '../src/components/orders/WalkInPOS';

describe('WalkInPOS — Barcode scanner status chip and global key capture', () => {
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

  it('shows "Scanner ready" when barcode input is focused, "Click here to enable scanner" when blurred, and focuses barcode input when clicked', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const barcodeInput = container.querySelector('input[placeholder="Scan barcode"]') as HTMLInputElement;
    expect(barcodeInput).toBeTruthy();

    // Auto-focused on mount
    expect(document.activeElement).toBe(barcodeInput);
    expect(container.textContent).toContain('Scanner ready');

    // Blur moves out of scanner state
    act(() => {
      barcodeInput.blur();
    });
    expect(document.activeElement).not.toBe(barcodeInput);
    expect(container.textContent).toContain('Click here to enable scanner');

    // Clicking the status chip focuses the barcode input
    const statusChip = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Click here to enable scanner')
    );
    expect(statusChip).toBeTruthy();

    act(() => {
      statusChip!.click();
    });
    expect(document.activeElement).toBe(barcodeInput);
    expect(container.textContent).toContain('Scanner ready');
  });

  it('captures printable keys when no input is focused, focuses barcode input, and appends characters', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const barcodeInput = container.querySelector('input[placeholder="Scan barcode"]') as HTMLInputElement;
    act(() => {
      barcodeInput.blur();
    });
    expect(document.activeElement).toBe(document.body);

    // First printable character when body is focused focuses barcode input and appends
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'K', bubbles: true }));
    });
    expect(document.activeElement).toBe(barcodeInput);
    expect(barcodeInput.value).toBe('K');

    // Modified key with Ctrl must be ignored even when body is focused
    act(() => {
      barcodeInput.blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, bubbles: true }));
    });
    expect(document.activeElement).toBe(document.body);
    expect(barcodeInput.value).toBe('K');

    // Subsequent printable characters when no input is focused continue appending
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', bubbles: true }));
    });
    expect(document.activeElement).toBe(barcodeInput);
    expect(barcodeInput.value).toBe('KD');
  });

  it('does not steal focus or append to barcode input while customer name input is focused', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const barcodeInput = container.querySelector('input[placeholder="Scan barcode"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="e.g. Arif Islam"]') as HTMLInputElement;
    expect(nameInput).toBeTruthy();

    act(() => {
      nameInput.focus();
    });
    expect(document.activeElement).toBe(nameInput);

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', bubbles: true }));
    });

    expect(document.activeElement).toBe(nameInput);
    expect(barcodeInput.value).toBe('');
  });
});
