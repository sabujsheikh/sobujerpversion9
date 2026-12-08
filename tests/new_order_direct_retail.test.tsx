// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Product } from '../src/types';

const mockProducts: Product[] = [
  {
    id: 'prod_green',
    sku: 'RAS001',
    brand: 'Rasasi',
    name: 'Hawas for Him',
    perfume_name: 'Hawas for Him',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Rasasi Hawas for Him/Man/OG EDP 100ML',
    barcode: '8800112201',
    selling_price: 2750,
    wholesale_price: 2750,
    wholesale_type: 'same_as_retail',
    avg_cost: 1600,
    is_bundle: false,
    active: true,
    stock_on_hand: 12,
    stock_reserved: 0,
    stock_available: 12,
    low_stock_threshold: 3,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_yellow',
    sku: 'AAM002',
    brand: 'Ahmed Al Magribi',
    name: 'Rawdha',
    perfume_name: 'Rawdha',
    concentration: 'EDP',
    size_variant: '50ML',
    category_id: 'cat_oriental',
    category_name: 'Oriental',
    gender: 'Unisex',
    display_name: 'Ahmed Al Magribi Rawdha EDP 50ML',
    barcode: '8800112202',
    selling_price: 3750,
    wholesale_price: 3750,
    wholesale_type: 'same_as_retail',
    avg_cost: 2200,
    is_bundle: false,
    active: true,
    stock_on_hand: 4,
    stock_reserved: 0,
    stock_available: 4,
    low_stock_threshold: 3,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_red',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold',
    perfume_name: 'Karus Gold',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    barcode: '8800112203',
    selling_price: 2750,
    wholesale_price: 2500,
    wholesale_type: 'separate',
    avg_cost: 1600,
    is_bundle: false,
    active: true,
    stock_on_hand: 2,
    stock_reserved: 0,
    stock_available: 2,
    low_stock_threshold: 3,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockParseMessenger = vi.fn();
const mockCreateOrder = vi.fn();
const mockCheckDuplicateOrders = vi.fn().mockResolvedValue([]);
const mockResolveOrderPrices = vi.fn().mockResolvedValue({});
const mockSetActivePath = vi.fn();
const mockSaveMessengerDraft = vi.fn();
const mockDeleteMessengerDraft = vi.fn();
const mockCustomers: any[] = [];
const mockOrders: any[] = [];
const mockDrafts: any[] = [];
const mockSettings = { inside_dhaka_delivery: 70, max_testers_per_order: 5 };

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: {
      id: 'usr_owner',
      name: 'Sobuj',
      email: 'sobuj@mirageperfume.com',
      phone: '01700000001',
      role: 'Owner',
      role_key: 'owner',
      tier: 1,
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
    settings: mockSettings,
    messengerDrafts: mockDrafts,
    saveMessengerDraft: mockSaveMessengerDraft,
    deleteMessengerDraft: mockDeleteMessengerDraft,
    parseMessenger: mockParseMessenger,
    createOrder: mockCreateOrder,
    checkDuplicateOrders: mockCheckDuplicateOrders,
    setActivePath: mockSetActivePath,
    resolveOrderPrices: mockResolveOrderPrices,
  }),
}));

import { NewOrderMessenger } from '../src/components/orders/NewOrderMessenger';

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
  nativeSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
  nativeSetter?.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('NewOrderMessenger Direct Retail UI, Parsing & Stock Badge States', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockParseMessenger.mockReset();
    mockCreateOrder.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('hides R/W mixed pricing, Master R/W, and raw_line in Direct Retail while showing 3-state bold stock badges and keeping parsed orders in retail', async () => {
    mockParseMessenger.mockResolvedValue({
      order_type: 'direct_sale',
      customer_name: 'Fahim Abrar',
      phone: '01307984517',
      address: 'Mirpur Dohs, Avenue 6, Road 10, House 770',
      fulfillment_method: 'steadfast',
      delivery_charge: 70,
      stated_total: 9320,
      parser_used: 'rule_engine',
      items: [
        {
          matched_product_id: 'prod_green',
          product_name: 'Rasasi Hawas for Him/Man/OG EDP 100ML',
          quantity: 1,
          unit_price: 2750,
          confidence: 'high',
          raw_line: 'Hawas for him - 2750 taka',
        },
        {
          matched_product_id: 'prod_yellow',
          product_name: 'Ahmed Al Magribi Rawdha EDP 50ML',
          quantity: 1,
          unit_price: 3750,
          confidence: 'high',
          raw_line: 'Rawdha - 3750 taka',
        },
        {
          matched_product_id: 'prod_red',
          product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
          quantity: 1,
          unit_price: 2750,
          confidence: 'high',
          raw_line: 'Karus gold - 2750 taka',
        },
      ],
    });

    mockCreateOrder.mockResolvedValue({
      id: 'ord_r1',
      invoice_number: 'INV-2001',
      order_type: 'direct_sale',
      sale_type: 'retail',
      customer_name: 'Fahim Abrar',
      total: 9320,
      items: [],
      payments: [],
    });

    await act(async () => {
      root.render(<NewOrderMessenger />);
    });

    // Open Order Parser modal
    const parserBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Order Parser')
    )!;
    await act(async () => {
      parserBtn.click();
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      setTextareaValue(textarea, 'Fahim Abrar\n01307984517\nMirpur DOHS\nHawas for him - 2750');
    });

    const applyBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Extract & Apply')
    )!;
    await act(async () => {
      applyBtn.click();
    });

    // Header should say "Unit Price", NOT "Unit Price (Mixed Pricing)"
    const headers = Array.from(container.querySelectorAll('thead th')).map(th => th.textContent?.trim());
    expect(headers).toContain('Unit Price');
    expect(headers.join(' ')).not.toContain('Mixed Pricing');

    // Table should NOT contain Master R/W, raw_line, or R/W toggle buttons
    const table = container.querySelector('table')!;
    expect(table.textContent).not.toContain('Master:');
    expect(table.textContent).not.toContain('Hawas for him - 2750 taka');
    expect(table.textContent).not.toContain('Rawdha - 3750 taka');

    const rwButtons = Array.from(table.querySelectorAll('button')).filter(
      b => b.textContent?.trim() === 'R' || b.textContent?.trim() === 'W'
    );
    expect(rwButtons.length).toBe(0);

    // Check 3-state bold stock badges
    const stockBadges = Array.from(table.querySelectorAll('span')).filter(s =>
      s.textContent?.trim().startsWith('Stock:')
    );
    expect(stockBadges.map(s => s.textContent?.trim())).toEqual(['Stock: 12', 'Stock: 4', 'Stock: 2']);
    expect(stockBadges[0].className).toContain('font-bold');
    expect(stockBadges[0].className).toContain('bg-emerald-500/15');
    expect(stockBadges[1].className).toContain('font-bold');
    expect(stockBadges[1].className).toContain('bg-amber-400/20');
    expect(stockBadges[2].className).toContain('font-bold');
    expect(stockBadges[2].className).toContain('bg-rose-500/15');

    // Switching to Wholesale mode still shows Mixed Pricing & R/W controls
    const pricingSelect = container.querySelector('select[title="Pricing Mode"]') as HTMLSelectElement;
    expect(pricingSelect).toBeTruthy();
    await act(async () => {
      setSelectValue(pricingSelect, 'wholesale');
    });

    expect(container.querySelector('thead')?.textContent).toContain('Unit Price (Mixed Pricing)');

    // Switch back to Retail and verify Mixed Pricing disappears again and order submits as retail
    await act(async () => {
      setSelectValue(pricingSelect, 'retail');
    });
    expect(container.querySelector('thead')?.textContent).not.toContain('Mixed Pricing');

    const confirmBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Create Order')
    )!;
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockCreateOrder.mock.calls[0][0].sale_type).toBe('retail');
    expect(mockCreateOrder.mock.calls[0][0].order_type).toBe('direct_sale');
  });
});
