// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Customer, Product, WalkInDraft } from '../src/types';

const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL001',
    brand: 'Khadlaj',
    name: '25 Heritage',
    perfume_name: '25 Heritage',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj 25 Heritage EDP 100ML',
    barcode: '8901234567001',
    selling_price: 2500,
    wholesale_price: 2300,
    wholesale_type: 'separate',
    avg_cost: 1500,
    is_bundle: false,
    active: true,
    stock_on_hand: 10,
    stock_reserved: 0,
    stock_available: 10,
    low_stock_threshold: 2,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_manual',
    sku: 'TST001',
    brand: 'Mirage',
    name: 'Tester Sauvage',
    perfume_name: 'Tester Sauvage',
    concentration: 'EDP',
    size_variant: '30ML',
    category_id: 'cat_fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Tester: Dior Sauvage',
    barcode: '',
    manual_verify_allowed: true,
    selling_price: 0,
    avg_cost: 0,
    is_bundle: false,
    active: true,
    stock_on_hand: 5,
    stock_reserved: 0,
    stock_available: 5,
    low_stock_threshold: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockCustomers: Customer[] = [
  {
    id: 'cust_1',
    name: 'Rahim Uddin',
    phone: '01712345678',
    addresses: [],
    rating: 5,
    order_count: 4,
    total_spent: 12000,
    rto_count: 0,
    risk_flag: false,
    last_order_date: '2026-03-14T10:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

let mockDrafts: WalkInDraft[] = [];
const mockCreateWalkInDraft = vi.fn();
const mockSendWalkInDraftToCounter = vi.fn();
const mockExtendWalkInDraft = vi.fn();
const mockReopenWalkInDraft = vi.fn();
const mockCancelWalkInDraft = vi.fn();
const mockCounterScanWalkInDraft = vi.fn();
const mockCounterRemoveWalkInDraftLine = vi.fn();
const mockCounterAddWalkInDraftMismatch = vi.fn();
const mockCounterDismissWalkInDraftMismatch = vi.fn();
const mockCompleteWalkInDraft = vi.fn();
const mockSetActivePath = vi.fn();
const mockGoBack = vi.fn();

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
    walkInDrafts: mockDrafts,
    settings: { max_testers_per_order: 5, pos_draft_hold_minutes: 45 },
    activeCashierClosing: null,
    unclosedCashierDays: [],
    cashRegisterLogs: [],
    accounts: [],
    cashierClosings: [],
    activePath: '/accounting/daily-closing?tab=closing',
    previousPath: '/orders/walk-in',
    setActivePath: mockSetActivePath,
    goBack: mockGoBack,
    createOrder: vi.fn(),
    createWalkInDraft: mockCreateWalkInDraft,
    sendWalkInDraftToCounter: mockSendWalkInDraftToCounter,
    extendWalkInDraft: mockExtendWalkInDraft,
    reopenWalkInDraft: mockReopenWalkInDraft,
    cancelWalkInDraft: mockCancelWalkInDraft,
    counterScanWalkInDraft: mockCounterScanWalkInDraft,
    counterRemoveWalkInDraftLine: mockCounterRemoveWalkInDraftLine,
    counterAddWalkInDraftMismatch: mockCounterAddWalkInDraftMismatch,
    counterDismissWalkInDraftMismatch: mockCounterDismissWalkInDraftMismatch,
    completeWalkInDraft: mockCompleteWalkInDraft,
  }),
}));

import { WalkInPOS } from '../src/components/orders/WalkInPOS';
import { DailyCashView } from '../src/components/accounting/DailyCashView';
import { resolveNavPath } from '../src/lib/nav-config';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Walk-in POS v2 UI — New Sale, Pending Drafts, Counter Verification & Mobile Bar', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    vi.clearAllMocks();

    mockDrafts = [
      {
        id: 'DR-0007',
        status: 'sent',
        customer_name: 'Rahim Uddin',
        customer_phone: '01712345678',
        sale_type: 'retail',
        items: [
          {
            product_id: 'prod_1',
            product_name: 'Khadlaj 25 Heritage EDP 100ML',
            sku: 'KDL001',
            barcode: '8901234567001',
            quantity: 1,
            price_type: 'retail',
            unit_price: 2500,
            discount_amount: 0,
            scanned_count: 0,
            verified_manually: false,
          },
          {
            product_id: 'prod_manual',
            product_name: 'Tester: Dior Sauvage',
            sku: 'TST001',
            barcode: '',
            quantity: 1,
            price_type: 'retail',
            unit_price: 0,
            discount_amount: 0,
            scanned_count: 0,
            verified_manually: false,
          },
        ],
        mismatches: [],
        created_by: 'usr_sales',
        created_by_name: 'Tanvir',
        hold_minutes: 45,
        extended: false,
        expires_at: new Date(Date.now() + 39 * 60_000).toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'DR-0008',
        status: 'draft',
        customer_name: '',
        customer_phone: '',
        sale_type: 'retail',
        items: [
          {
            product_id: 'prod_1',
            product_name: 'Khadlaj 25 Heritage EDP 100ML',
            sku: 'KDL001',
            barcode: '8901234567001',
            quantity: 1,
            price_type: 'retail',
            unit_price: 2500,
            discount_amount: 0,
            scanned_count: 0,
            verified_manually: false,
          },
        ],
        mismatches: [],
        created_by: 'usr_sales',
        created_by_name: 'Tanvir',
        hold_minutes: 45,
        extended: false,
        expires_at: new Date(Date.now() + 22 * 60_000).toISOString(),
        created_at: new Date(Date.now() - 10_000).toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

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

  it('hides R/W switch in Retail mode, supports Wholesale mode R/W switching, prevents cart overflow, and supports Fixed/Percentage overall discount', async () => {
    const mockCreateOrder = vi.fn().mockResolvedValue({
      id: 'ord_1',
      invoice_number: 'INV-0001',
      items: [],
      subtotal: 2500,
      discount_amount: 250,
      delivery_charge: 0,
      total: 2250,
      payments: [],
    });
    // Temporarily assign createOrder via mockProducts hook? Instead inspect overall discount + createWalkInDraft + UI
    act(() => {
      root.render(<WalkInPOS />);
    });

    expect(container.textContent).toContain('Walk-in Order POS');
    expect(container.textContent).toContain('New sale');
    expect(container.textContent).toContain('Pending drafts (2)');

    const searchInput = container.querySelector('input[placeholder="Search product name, brand or SKU"]') as HTMLInputElement;
    expect(searchInput).toBeTruthy();

    act(() => {
      searchInput.focus();
      setInputValue(searchInput, 'KDL001');
    });
    expect(container.textContent).toContain('KDL001 · 10 available');

    const sugItem = Array.from(container.querySelectorAll('.sug div')).find((d) =>
      d.textContent?.includes('Khadlaj 25 Heritage EDP 100ML')
    ) as HTMLElement;
    expect(sugItem).toBeTruthy();
    act(() => {
      sugItem.click();
    });

    expect(container.textContent).toContain('Total due');
    expect(container.textContent).toContain('৳2,500');

    // In Retail mode, per-line R/W switches must NOT be rendered
    const rwInRetail = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'R' || b.textContent?.trim() === 'W'
    );
    expect(rwInRetail.length).toBe(0);

    // Cart card must have container-query & overflow protection
    const cartCard = searchInput.closest('.\\@container') as HTMLElement | null;
    expect(cartCard).toBeTruthy();
    expect(cartCard!.className).toContain('overflow-hidden');
    expect(cartCard!.className).toContain('min-w-0');

    // Overall discount defaults to Fixed (৳) and is switchable to Percentage (%)
    const fixedBtn = container.querySelector('button[aria-label="Fixed overall discount"]') as HTMLButtonElement;
    const pctBtn = container.querySelector('button[aria-label="Percentage overall discount"]') as HTMLButtonElement;
    const overallDiscInput = container.querySelector('input[aria-label="Overall discount"]') as HTMLInputElement;
    expect(fixedBtn).toBeTruthy();
    expect(pctBtn).toBeTruthy();
    expect(overallDiscInput).toBeTruthy();
    expect(fixedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(pctBtn.getAttribute('aria-pressed')).toBe('false');

    // Fixed ৳200 overall discount -> 2,500 - 200 = ৳2,300
    act(() => {
      setInputValue(overallDiscInput, '200');
    });
    expect(container.textContent).toContain('−৳200');
    expect(container.textContent).toContain('৳2,300');

    // Switch to Percentage (%) -> 10% of 2,500 = ৳250 -> Total due ৳2,250
    act(() => {
      pctBtn.click();
    });
    expect(pctBtn.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      setInputValue(overallDiscInput, '10');
    });
    expect(container.textContent).toContain('−৳250');
    expect(container.textContent).toContain('৳2,250');

    // Saving as draft forwards overall discount settings
    mockCreateWalkInDraft.mockResolvedValueOnce({
      id: 'DR-0099',
      status: 'draft',
      hold_minutes: 45,
    });
    const saveDraftBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save as draft'
    ) as HTMLButtonElement;
    await act(async () => {
      saveDraftBtn.click();
    });
    expect(mockCreateWalkInDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        order_discount_mode: 'percent',
        order_discount_value: 10,
        discount_amount: 250,
      })
    );

    // Re-add item, enable Wholesale mode -> R/W toggles become available
    act(() => {
      searchInput.focus();
      setInputValue(searchInput, 'KDL001');
    });
    const sugItem2 = Array.from(container.querySelectorAll('.sug div')).find((d) =>
      d.textContent?.includes('Khadlaj 25 Heritage EDP 100ML')
    ) as HTMLElement;
    act(() => {
      sugItem2.click();
    });
    const wholesaleTopBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Wholesale'
    ) as HTMLButtonElement;
    act(() => {
      wholesaleTopBtn.click();
    });
    const confirmWholesaleBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Enable Wholesale'
    ) as HTMLButtonElement;
    expect(confirmWholesaleBtn).toBeTruthy();
    act(() => {
      confirmWholesaleBtn.click();
    });
    expect(container.textContent).toContain('৳2,300');
    const wBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'W');
    expect(wBtn).toBeTruthy();
    void mockCreateOrder;
  });

  it('navigates Pending drafts -> Open at counter, unlocks Complete sale only after barcode + manual verification, and opens Remove line reason modal', async () => {
    mockCounterScanWalkInDraft.mockImplementation(async (draftId, payload) => {
      mockDrafts = mockDrafts.map((d) => {
        if (d.id !== draftId) return d;
        return {
          ...d,
          items: d.items.map((item) => {
            if (payload.manual_verify && item.product_id === payload.product_id) {
              return { ...item, verified_manually: true };
            }
            if (!payload.manual_verify && item.barcode === payload.barcode) {
              return { ...item, scanned_count: item.scanned_count + 1 };
            }
            return item;
          }),
        };
      });
      return { draft: mockDrafts.find((d) => d.id === draftId)!, matched: true };
    });

    mockCounterRemoveWalkInDraftLine.mockImplementation(async (draftId, productId, reason) => {
      mockDrafts = mockDrafts.map((d) => {
        if (d.id !== draftId) return d;
        return {
          ...d,
          items: d.items.map((item) =>
            item.product_id === productId ? { ...item, removed: true, removal_reason: reason } : item
          ),
        };
      });
      return mockDrafts.find((d) => d.id === draftId)!;
    });

    act(() => {
      root.render(<WalkInPOS />);
    });

    const draftsTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pending drafts (2)')
    )!;
    act(() => {
      draftsTab.click();
    });

    expect(container.textContent).toContain('DR-0007');
    expect(container.textContent).toContain('Waiting at counter');
    expect(container.textContent).toContain('DR-0008');
    expect(container.textContent).toContain('+45 min');

    const openCounterBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Open at counter'
    )!;
    act(() => {
      openCounterBtn.click();
    });

    expect(container.textContent).toContain('Counter verification · DR-0007');
    expect(container.textContent).toContain('No barcode, manual verification allowed (Owner-approved product)');

    const getCompleteBtn = () =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.startsWith('Complete sale (')
      ) as HTMLButtonElement;

    expect(getCompleteBtn().disabled).toBe(true);

    // Click Mark verified on TST001
    const manualBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Mark verified'
    )!;
    await act(async () => {
      manualBtn.click();
    });

    // Re-render with updated mockDrafts
    act(() => {
      root.render(<WalkInPOS />);
    });
    expect(container.textContent).toContain('Verified manually');
    expect(getCompleteBtn().disabled).toBe(true);

    // Burst scan KDL001 barcode
    vi.useFakeTimers();
    for (const ch of '8901234567001') {
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        vi.advanceTimersByTime(10);
      });
    }
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    vi.useRealTimers();

    act(() => {
      root.render(<WalkInPOS />);
    });

    expect(mockCounterScanWalkInDraft).toHaveBeenCalledWith('DR-0007', { barcode: '8901234567001' });
    expect(getCompleteBtn().disabled).toBe(false);

    // Test Remove line modal prompt when a line is still unverified
    mockDrafts = mockDrafts.map((d, idx) =>
      idx === 0 ? { ...d, items: d.items.map((it, i) => (i === 0 ? { ...it, scanned_count: 0 } : it)) } : d
    );
    act(() => {
      root.render(<WalkInPOS />);
    });
    const removeLineBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Remove line'
    )!;
    act(() => {
      removeLineBtn.click();
    });
    expect(document.body.textContent).toContain('Customer declined');
    expect(document.body.textContent).toContain('Out of stock');
  });

  it('positions .mbar directly above #mobile-bottom-nav when visible and hides it on Pending drafts', () => {
    const fakeNav = document.createElement('div');
    fakeNav.id = 'mobile-bottom-nav';
    fakeNav.getBoundingClientRect = () => ({ height: 60 } as DOMRect);
    document.body.appendChild(fakeNav);

    act(() => {
      root.render(<WalkInPOS />);
    });

    const mbarBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Complete sale'
    );
    expect(mbarBtn).toBeTruthy();
    const mbar = mbarBtn!.parentElement as HTMLElement;
    expect(mbar.style.bottom).toBe('60px');

    const draftsTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pending drafts (2)')
    )!;
    act(() => {
      draftsTab.click();
    });
    expect(
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Complete sale')
    ).toBeUndefined();

    fakeNav.remove();
  });

  it('routes the Closing button to Daily Cash Closing tab and resolves /cashier-closing', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    const closingBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Closing' || b.textContent?.trim() === 'Closing Due'
    ) as HTMLButtonElement | undefined;
    expect(closingBtn).toBeTruthy();

    act(() => {
      closingBtn!.click();
    });

    expect(mockSetActivePath).toHaveBeenCalledWith('/accounting/daily-closing?tab=closing');
    expect(resolveNavPath('/accounting/daily-closing?tab=closing')).toBe('/accounting/daily-cash?tab=closing');
    expect(resolveNavPath('/cashier-closing')).toBe('/accounting/daily-cash');
  });

  it('renders a back arrow button next to Daily Cash heading and navigates back when clicked', () => {
    act(() => {
      root.render(<DailyCashView />);
    });

    const backBtn = container.querySelector('button[aria-label="Go back"]') as HTMLButtonElement | null;
    expect(backBtn).toBeTruthy();
    expect(container.textContent).toContain('Daily Cash');

    act(() => {
      backBtn!.click();
    });

    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});
