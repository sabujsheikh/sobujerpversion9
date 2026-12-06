// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Product } from '../src/types';

const mockUpdateProduct = vi.fn();

const mockProducts: Product[] = [
  {
    id: 'prod_edit_1',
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

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: {
      id: 'usr_owner',
      name: 'Owner',
      email: 'owner@mirageperfume.com',
      phone: '01700000001',
      role: 'Owner',
      role_key: 'owner',
      tier: 1,
      active: true,
      capabilities: ['create_edit_products', 'edit_product_prices', 'view_cost_margin'],
      created_at: '2026-01-01T00:00:00.000Z',
    },
    can: () => true,
    sessionToken: 'test-token',
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    batches: [],
    stockMovements: [],
    warehouses: [
      { id: 'wh_shop', name: 'Shop Floor' },
      { id: 'wh_main', name: 'Main Store' },
    ],
    settings: { price_highlight_hours: 48 },
    focusedProductId: null,
    clearFocusedProduct: vi.fn(),
    setActivePath: vi.fn(),
    receiveStock: vi.fn(),
    setOpeningStock: vi.fn(),
    createProduct: vi.fn(),
    updateProduct: mockUpdateProduct,
    deleteProduct: vi.fn(),
    importBulkCsv: vi.fn(),
    refreshAll: vi.fn(),
  }),
}));

import { ProductsView } from '../src/components/inventory/ProductsView';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ProductsView barcode editing UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockUpdateProduct.mockReset();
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

  it('Edit modal submits edited barcode and displays server error inside modal on failure', async () => {
    mockUpdateProduct.mockRejectedValueOnce(new Error('Barcode "DUPLICATE" is already assigned.'));

    act(() => {
      root.render(<ProductsView />);
    });

    const row = Array.from(container.querySelectorAll('tr')).find((tr) =>
      tr.textContent?.includes('KDL006')
    ) as HTMLElement;
    expect(row).toBeTruthy();

    await act(async () => {
      row.click();
    });

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Edit Product')
    ) as HTMLButtonElement;
    expect(editBtn).toBeTruthy();

    await act(async () => {
      editBtn.click();
    });

    const barcodeInput = container.querySelector(
      'input[placeholder="Manufacturer or auto"]'
    ) as HTMLInputElement;
    expect(barcodeInput).toBeTruthy();
    expect(barcodeInput.value).toBe('8800112233');

    await act(async () => {
      setInputValue(barcodeInput, 'DUPLICATE');
    });

    const form = barcodeInput.closest('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('Barcode "DUPLICATE" is already assigned.');

    mockUpdateProduct.mockResolvedValueOnce({ ...mockProducts[0], barcode: '6291118309999' });
    await act(async () => {
      setInputValue(barcodeInput, '6291118309999');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mockUpdateProduct).toHaveBeenLastCalledWith(
      'prod_edit_1',
      expect.objectContaining({
        barcode: '6291118309999',
        sku: 'KDL006',
      })
    );
  });
});
