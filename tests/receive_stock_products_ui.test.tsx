// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import type { Product } from '../src/types';
import { MirageDB } from '../server/db';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'AMF002',
    brand: 'Armaf',
    name: 'Dunescape',
    display_name: 'Armaf Dunescape EDP 100ML',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_fresh',
    category_name: 'Fresh',
    barcode: '629401500023',
    selling_price: 3400,
    avg_cost: 2200,
    stock_on_hand: 13,
    stock_reserved: 0,
    stock_available: 13,
    low_stock_threshold: 3,
    is_bundle: false,
    active: true,
    created_at: new Date().toISOString(),
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Outlet (Shop Floor)', on_hand: 3, reserved: 0, available: 3 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 10, reserved: 0, available: 10 },
    ],
  },
  {
    id: 'prod_out',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold Absolu',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    barcode: '6291107450012',
    selling_price: 2750,
    avg_cost: 1800,
    stock_on_hand: 0,
    stock_reserved: 0,
    stock_available: 0,
    low_stock_threshold: 3,
    is_bundle: false,
    active: true,
    created_at: new Date().toISOString(),
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Outlet (Shop Floor)', on_hand: 0, reserved: 0, available: 0 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 0, reserved: 0, available: 0 },
    ],
  },
  {
    id: 'prod_low',
    sku: 'AFN001',
    brand: 'Afnan',
    name: '9AM Dive',
    display_name: 'Afnan 9AM Dive EDP 100ML',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_citrus',
    category_name: 'Citrus',
    barcode: '629017300018',
    selling_price: 3300,
    avg_cost: 2100,
    stock_on_hand: 2,
    stock_reserved: 0,
    stock_available: 2,
    low_stock_threshold: 3,
    is_bundle: false,
    active: true,
    created_at: new Date().toISOString(),
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Outlet (Shop Floor)', on_hand: 1, reserved: 0, available: 1 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 1, reserved: 0, available: 1 },
    ],
  },
];

const mockReceiveStock = vi.fn().mockResolvedValue({ ok: true });
const mockSetActivePath = vi.fn();

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { id: 'u1', name: 'Admin', role: 'Owner', role_key: 'owner', tier: 1 },
    can: () => true,
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    orders: [],
    batches: [],
    stockMovements: [],
    warehouses: [
      { id: 'wh_shop', name: 'Shop Floor (Outlet)', code: 'SHOP' },
      { id: 'wh_main', name: 'Main / Back-store', code: 'MAIN' },
    ],
    settings: { company_name: 'Mirage Perfume' },
    activePath: '/inventory/products',
    setActivePath: mockSetActivePath,
    sidebarOpen: true,
    setSidebarOpen: vi.fn(),
    isPosWorkspaceMode: false,
    receiveStock: mockReceiveStock,
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    deleteProduct: vi.fn(),
    importBulkCsv: vi.fn(),
    refreshAll: vi.fn(),
    focusedProductId: null,
    clearFocusedProduct: vi.fn(),
  }),
}));

import { ProductsView } from '../src/components/inventory/ProductsView';
import { Sidebar } from '../src/components/layout/Sidebar';

function setNativeValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Products & Inventory: Receive Stock, Stock Alerts Colors, Opening Balance & Sidebar Badge Removal', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockReceiveStock.mockClear();
    mockSetActivePath.mockClear();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('1. Sidebar removes stock alert notification count badge from Products & Inventory', () => {
    act(() => {
      root.render(<Sidebar />);
    });

    const invButton = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Products & Inventory')
    ) as HTMLButtonElement;
    expect(invButton).toBeTruthy();
    // Should only show label text, no badge count (e.g. 2 for prod_out + prod_low)
    expect(invButton.textContent?.trim()).toBe('Products & Inventory');
  });

  it('2. ProductsView removes Opening Balance button and renders red Out + light-yellow Low pills in Stock Alerts', () => {
    act(() => {
      root.render(<ProductsView />);
    });

    const allButtonTexts = Array.from(container.querySelectorAll('button')).map(b => b.textContent || '');
    expect(allButtonTexts.some(t => t.includes('Opening Balance'))).toBe(false);

    const stockAlertBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Stock Alerts')
    ) as HTMLButtonElement;
    expect(stockAlertBtn).toBeTruthy();

    const spans = Array.from(stockAlertBtn.querySelectorAll('span'));
    const outPill = spans.find(s => s.textContent?.includes('Out'));
    const lowPill = spans.find(s => s.textContent?.includes('Low'));
    expect(outPill?.textContent?.trim()).toBe('1 Out');
    expect(outPill?.className).toContain('bg-rose-500');
    expect(lowPill?.textContent?.trim()).toBe('1 Low');
    expect(lowPill?.className).toContain('bg-amber-300');
  });

  it('3. Receive Stock modal removes Landed Cost, defaults to Main Store, auto-selects by barcode, and requires double verification', async () => {
    act(() => {
      root.render(<ProductsView />);
    });

    const receiveBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Receive Stock')
    ) as HTMLButtonElement;
    await act(async () => {
      receiveBtn.click();
    });

    const modal = container.querySelector('[data-testid="receive-stock-modal"]') as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.textContent).not.toContain('Landed Cost');

    // Main Store is selected by default
    const mainLocBtn = modal.querySelector('[data-testid="receive-loc-main"]') as HTMLButtonElement;
    expect(mainLocBtn.className).toContain('bg-[var(--accent)]');

    // Scan barcode of prod_1 (629401500023) -> auto-selects Armaf Dunescape immediately
    const searchInput = modal.querySelector('[data-testid="receive-product-search"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(searchInput, '629401500023');
    });

    const selectedCard = modal.querySelector('[data-testid="receive-selected-product"]');
    expect(selectedCard?.textContent).toContain('Armaf Dunescape EDP 100ML');

    // Enter quantity 5 in Main Store
    const qtyInput = modal.querySelector('[data-testid="receive-qty-main"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(qtyInput, '5');
    });

    // Click Receive Stock -> opens double verification step (does NOT submit yet)
    const nextBtn = modal.querySelector('[data-testid="receive-next-btn"]') as HTMLButtonElement;
    await act(async () => {
      nextBtn.click();
    });

    expect(mockReceiveStock).not.toHaveBeenCalled();
    const confirmStep = modal.querySelector('[data-testid="receive-confirm-step"]') as HTMLElement;
    expect(confirmStep).toBeTruthy();
    expect(confirmStep.textContent).toContain('Double Verification Required');
    expect(confirmStep.textContent).toContain('Armaf Dunescape EDP 100ML');
    expect(confirmStep.textContent).toContain('+5');

    // Confirm & Receive -> submits without landed_cost_per_unit
    const confirmBtn = modal.querySelector('[data-testid="receive-confirm-submit"]') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockReceiveStock).toHaveBeenCalledTimes(1);
    expect(mockReceiveStock).toHaveBeenCalledWith(
      expect.objectContaining({
        product_id: 'prod_1',
        warehouse_id: 'wh_main',
        qty_received: 5,
      })
    );
    expect(mockReceiveStock.mock.calls[0][0].landed_cost_per_unit).toBeUndefined();
  });

  it('4. Receive Stock modal supports searching by name and splitting received stock between Main Store and Outlet', async () => {
    act(() => {
      root.render(<ProductsView />);
    });

    const receiveBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Receive Stock')
    ) as HTMLButtonElement;
    await act(async () => {
      receiveBtn.click();
    });

    const modal = container.querySelector('[data-testid="receive-stock-modal"]') as HTMLElement;
    const searchInput = modal.querySelector('[data-testid="receive-product-search"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(searchInput, 'Karus');
    });

    const matchBtn = Array.from(modal.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Khadlaj Karus Gold Absolu EDP 100ML')
    ) as HTMLButtonElement;
    expect(matchBtn).toBeTruthy();
    await act(async () => {
      matchBtn.click();
    });

    const splitBtn = modal.querySelector('[data-testid="receive-loc-split"]') as HTMLButtonElement;
    await act(async () => {
      splitBtn.click();
    });

    const mainSplitInput = modal.querySelector('[data-testid="receive-split-main"]') as HTMLInputElement;
    const shopSplitInput = modal.querySelector('[data-testid="receive-split-shop"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(mainSplitInput, '8');
      setNativeValue(shopSplitInput, '2');
    });

    const nextBtn = modal.querySelector('[data-testid="receive-next-btn"]') as HTMLButtonElement;
    await act(async () => {
      nextBtn.click();
    });

    const confirmStep = modal.querySelector('[data-testid="receive-confirm-step"]') as HTMLElement;
    expect(confirmStep.textContent).toContain('+8');
    expect(confirmStep.textContent).toContain('+2');
    expect(confirmStep.textContent).toContain('+10');

    const confirmBtn = modal.querySelector('[data-testid="receive-confirm-submit"]') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockReceiveStock).toHaveBeenCalledTimes(2);
    expect(mockReceiveStock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ product_id: 'prod_out', warehouse_id: 'wh_main', qty_received: 8 })
    );
    expect(mockReceiveStock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ product_id: 'prod_out', warehouse_id: 'wh_shop', qty_received: 2 })
    );
  });

  it('5. Backend MirageDB.receiveStock preserves existing product avg_cost when landed_cost_per_unit is omitted', () => {
    const db = new MirageDB({ disablePersistence: true });
    const product = Array.from(db.products.values()).find(p => p.avg_cost > 0)!;
    const originalAvgCost = product.avg_cost;
    const beforeMain = db.inventory.get(`${product.id}_wh_main`)?.on_hand || 0;

    const result = db.receiveStock({
      product_id: product.id,
      warehouse_id: 'wh_main',
      qty_received: 4,
      actor_id: 'u1',
      actor_name: 'Manager',
    });

    expect(result.inventory.on_hand).toBe(beforeMain + 4);
    expect(result.product.avg_cost).toBe(originalAvgCost);
    expect(result.new_avg_cost).toBe(originalAvgCost);
  });
});
