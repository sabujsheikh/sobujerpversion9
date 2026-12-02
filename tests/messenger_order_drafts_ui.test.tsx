// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Customer, MessengerOrderDraft, Product } from '../src/types';

const mockProducts: Product[] = [
  {
    id: 'prod_m1',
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
let mockMessengerDrafts: MessengerOrderDraft[] = [];
const mockSaveMessengerDraft = vi.fn();
const mockDeleteMessengerDraft = vi.fn();
const mockCreateOrder = vi.fn();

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
    orders: [],
    settings: { inside_dhaka_delivery: 70, max_testers_per_order: 5 },
    messengerDrafts: mockMessengerDrafts,
    saveMessengerDraft: mockSaveMessengerDraft,
    deleteMessengerDraft: mockDeleteMessengerDraft,
    parseMessenger: vi.fn(),
    createOrder: mockCreateOrder,
    setActivePath: vi.fn(),
  }),
}));

import { NewOrderMessenger } from '../src/components/orders/NewOrderMessenger';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('NewOrderMessenger UI — Save as Draft & Resume Workflow', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockMessengerDrafts = [
      {
        id: 'MD-0001',
        order_type: 'direct_sale',
        sale_type: 'retail',
        customer_name: 'Arif Islam',
        customer_phone: '01999033027',
        delivery_address: 'House 47, Banani, Dhaka',
        fulfillment_method: 'steadfast',
        delivery_charge: 70,
        discount_amount: 0,
        payment_state: 'cod',
        prepaid_amount: 0,
        advance_method: 'bkash',
        advance_account: 'acc_bkash',
        invoice_note_type: 'none',
        order_timing: 'today',
        items: [
          {
            product_id: 'prod_m1',
            product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
            quantity: 1,
            price_type: 'retail',
            unit_price: 2750,
            retail_price: 2750,
            wholesale_price: 2750,
            discount_amount: 0,
          },
        ],
        total_estimate: 2820,
        created_by: 'usr_sales',
        created_by_name: 'Tanvir',
        created_at: '2026-12-02T10:00:00.000Z',
        updated_at: '2026-12-02T10:05:00.000Z',
      },
    ];
    mockSaveMessengerDraft.mockReset();
    mockDeleteMessengerDraft.mockReset().mockResolvedValue(undefined);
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
  });

  it('renders Save as Draft beside Confirm & Create Order, saves partial orders, and resumes + cleans up on confirm', async () => {
    mockSaveMessengerDraft.mockResolvedValue({
      ...mockMessengerDrafts[0],
      id: 'MD-0002',
      customer_name: 'Sadia Rahman',
    });
    mockCreateOrder.mockResolvedValue({
      id: 'ord_1',
      invoice_number: 'INV-1001',
      order_type: 'direct_sale',
      customer_name: 'Arif Islam',
      total: 2820,
      items: [],
      payments: [],
    });

    await act(async () => {
      root.render(<NewOrderMessenger />);
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const saveDraftBtn = buttons.find(b => b.textContent?.includes('Save as Draft'));
    const confirmBtn = buttons.find(b => b.textContent?.includes('Confirm & Create Order'));
    const draftsHeaderBtn = buttons.find(b => b.textContent?.includes('Drafts (1)'));

    expect(saveDraftBtn).toBeTruthy();
    expect(confirmBtn).toBeTruthy();
    expect(draftsHeaderBtn).toBeTruthy();

    // Clicking Save as Draft on empty form displays inline error instead of saving
    await act(async () => {
      saveDraftBtn!.click();
    });
    expect(container.textContent).toContain('Enter customer details or add items before saving a draft.');
    expect(mockSaveMessengerDraft).not.toHaveBeenCalled();

    // Fill customer name and click Save as Draft
    const nameInput = container.querySelector('input[placeholder="e.g. Arif Islam"]') as HTMLInputElement;
    expect(nameInput).toBeTruthy();
    await act(async () => {
      setInputValue(nameInput, 'Sadia Rahman');
    });

    await act(async () => {
      saveDraftBtn!.click();
    });

    expect(mockSaveMessengerDraft).toHaveBeenCalledTimes(1);
    expect(mockSaveMessengerDraft.mock.calls[0][0].customer_name).toBe('Sadia Rahman');
    expect(container.textContent).toContain('Draft MD-0002 saved.');

    // Open Drafts modal, resume MD-0001, and Confirm & Create Order -> auto-deletes MD-0001
    await act(async () => {
      draftsHeaderBtn!.click();
    });
    expect(document.body.textContent).toContain('Saved Order Drafts (1)');
    expect(document.body.textContent).toContain('Arif Islam');

    const resumeBtn = Array.from(document.body.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Resume'
    );
    expect(resumeBtn).toBeTruthy();

    await act(async () => {
      resumeBtn!.click();
    });

    expect(container.textContent).toContain('Draft MD-0001');
    expect((container.querySelector('input[placeholder="e.g. Arif Islam"]') as HTMLInputElement).value).toBe('Arif Islam');

    const confirmAfterResume = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Create Order')
    );
    await act(async () => {
      confirmAfterResume!.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockDeleteMessengerDraft).toHaveBeenCalledWith('MD-0001');
  });
});
