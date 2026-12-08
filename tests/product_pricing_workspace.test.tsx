// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Product, CompetitorPriceRecord, RepricingSuggestion, Capability, User } from '../src/types';
import { NAV_CONFIG } from '../src/lib/nav-config';
import { hasEffectiveCapability, ROLE_TEMPLATES } from '../src/lib/permissions';

let mockCapabilities: Capability[] = [...ROLE_TEMPLATES.owner];
let mockCurrentUser: User = {
  id: 'usr_owner',
  name: 'Owner',
  email: 'owner@mirageperfume.com',
  phone: '01700000001',
  role: 'Owner',
  role_key: 'owner',
  tier: 1,
  active: true,
  capabilities: mockCapabilities,
  toggles: {},
  created_at: '2026-01-01T00:00:00.000Z',
};

const mockApplyRepricing = vi.fn();
const mockCreateProduct = vi.fn();
const mockUpdateProduct = vi.fn();
const mockFocusProductInPricing = vi.fn();
const mockSetActivePath = vi.fn();
const mockRecordCompetitorPrice = vi.fn();
const mockDeleteCompetitorPrice = vi.fn();
const mockRefreshPricing = vi.fn();

const nowIso = new Date().toISOString();
const recentRepriceIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
const oldCompDate = new Date(Date.now() - 45 * 86400 * 1000).toISOString();

const mockProducts: Product[] = [
  {
    id: 'prod_in_stock',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold Absolu',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    barcode: '6291118301163',
    selling_price: 2750,
    wholesale_price: 2400,
    wholesale_type: 'separate',
    avg_cost: 1650,
    stock_on_hand: 12,
    stock_reserved: 2,
    stock_available: 10,
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Shop Floor', on_hand: 5, reserved: 1, available: 4 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 7, reserved: 1, available: 6 },
    ],
    low_stock_threshold: 3,
    batch_tracked: true,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_low_stock',
    sku: 'AMF002',
    brand: 'Armaf',
    name: 'Dunescape',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Armaf Dunescape EDP 100ML',
    barcode: '6294015111223',
    selling_price: 3400,
    wholesale_price: 3400,
    wholesale_type: 'same_as_retail',
    avg_cost: 2100,
    stock_on_hand: 2,
    stock_reserved: 0,
    stock_available: 2,
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Shop Floor', on_hand: 0, reserved: 0, available: 0 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 2, reserved: 0, available: 2 },
    ],
    low_stock_threshold: 3,
    batch_tracked: true,
    price_updated_at: recentRepriceIso,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_oos',
    sku: 'RS011',
    brand: 'Rasasi',
    name: 'Hawas Ice',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Rasasi Hawas Ice EDP 100ML',
    barcode: '614514330111',
    selling_price: 4200,
    wholesale_price: 3900,
    wholesale_type: 'separate',
    avg_cost: 0,
    stock_on_hand: 1,
    stock_reserved: 1,
    stock_available: 0,
    stock_by_warehouse: [
      { warehouse_id: 'wh_shop', warehouse_name: 'Shop Floor', on_hand: 1, reserved: 1, available: 0 },
      { warehouse_id: 'wh_main', warehouse_name: 'Main Store', on_hand: 0, reserved: 0, available: 0 },
    ],
    low_stock_threshold: 3,
    batch_tracked: true,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const mockSuggestions: RepricingSuggestion[] = [
  {
    product_id: 'prod_in_stock',
    product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    sku: 'KDL006',
    current_price: 2750,
    cost_price: 1650,
    floor_price: 1850,
    lowest_competitor_price: 2600,
    lowest_competitor_name: 'Perfume World BD',
    average_market_price: 2600,
    competitor_recorded_at: nowIso,
    suggested_price: 2550,
    projected_margin_percent: 35.3,
    retail_margin_percent: 40.0,
    wholesale_margin_percent: 31.3,
    price_difference_vs_current: -200,
    recommendation_reason: 'Competitor lowest ৳2,600 (1 in-stock observation in last 30d)',
    status: 'overvalued' as any,
  },
  {
    product_id: 'prod_oos',
    product_name: 'Rasasi Hawas Ice EDP 100ML',
    sku: 'RS011',
    current_price: 4200,
    cost_price: 0,
    cost_missing: true,
    floor_price: 0,
    lowest_competitor_price: 4000,
    lowest_competitor_name: 'Perfume World BD',
    average_market_price: 4000,
    competitor_recorded_at: nowIso,
    suggested_price: 4200,
    projected_margin_percent: 0,
    price_difference_vs_current: 0,
    recommendation_reason: 'Cost pending — receive stock or set opening balance before cost-based repricing',
    status: 'missing_cost',
  },
];

const mockCompetitorPrices: CompetitorPriceRecord[] = [
  {
    id: 'comp_1',
    product_id: 'prod_in_stock',
    product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    sku: 'KDL006',
    competitor_name: 'Perfume World BD',
    competitor_product_name: 'Karus Gold 100ml',
    competitor_price: 2600,
    in_stock: true,
    matching_status: 'matched',
    recorded_at: nowIso,
    competitor_url: 'https://example.com/karus-gold',
  },
  {
    id: 'comp_2',
    product_id: null,
    competitor_name: 'ScentZone',
    competitor_product_name: 'Lattafa Khamrah Qahwa 100ml',
    competitor_price: 3300,
    in_stock: false,
    matching_status: 'unmatched',
    recorded_at: oldCompDate,
  },
];

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: mockCurrentUser,
    can: (cap: Capability) => mockCapabilities.includes(cap),
    sessionToken: 'test-token',
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    batches: [],
    stockMovements: [
      {
        id: 'mov_1',
        product_id: 'prod_in_stock',
        warehouse_id: 'wh_shop',
        warehouse_name: 'Shop Floor',
        quantity_delta: 5,
        movement_reason: 'PO_RECEIVING',
        unit_cost: 1650,
        total_cost: 8250,
        created_at: '2026-02-01T00:00:00.000Z',
        created_by: 'usr_owner',
        created_by_name: 'Owner',
      },
    ],
    warehouses: [
      { id: 'wh_shop', name: 'Shop Floor' },
      { id: 'wh_main', name: 'Main Store' },
    ],
    settings: { price_highlight_duration_hours: 48 },
    focusedProductId: null,
    clearFocusedProduct: vi.fn(),
    focusedPricingProductId: null,
    focusProductInPricing: mockFocusProductInPricing,
    clearFocusedPricingProduct: vi.fn(),
    setActivePath: mockSetActivePath,
    receiveStock: vi.fn(),
    setOpeningStock: vi.fn(),
    createProduct: mockCreateProduct,
    updateProduct: mockUpdateProduct,
    deleteProduct: vi.fn(),
    importBulkCsv: vi.fn(),
    refreshAll: vi.fn(),
    repricingSuggestions: mockSuggestions,
    competitorPrices: mockCompetitorPrices,
    pricingRules: [],
    pricingCampaigns: [],
    applyRepricing: mockApplyRepricing,
    recordCompetitorPrice: mockRecordCompetitorPrice,
    deleteCompetitorPrice: mockDeleteCompetitorPrice,
    refreshPricing: mockRefreshPricing,
  }),
}));

import { PricingEngineView } from '../src/components/pricing/PricingEngineView';
import { MarketIntelligenceView } from '../src/components/pricing/MarketIntelligenceView';
import { ProductsView } from '../src/components/inventory/ProductsView';

function setInputValue(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? window.HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  nativeSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeUserForRole(roleKey: User['role_key']): User {
  return {
    id: `usr_${roleKey}`,
    name: roleKey,
    email: `${roleKey}@mirageperfume.com`,
    phone: '01700000000',
    role: roleKey,
    role_key: roleKey,
    tier: roleKey === 'owner' ? 1 : roleKey === 'manager' || roleKey === 'accountant' ? 2 : 3,
    active: true,
    capabilities: [],
    toggles: {},
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('Product & Pricing Workspace UI & Navigation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockCapabilities = [...ROLE_TEMPLATES.owner];
    mockCurrentUser = { ...mockCurrentUser, role_key: 'owner', capabilities: mockCapabilities };
    mockApplyRepricing.mockReset().mockResolvedValue(mockProducts[0]);
    mockCreateProduct.mockReset().mockResolvedValue(mockProducts[0]);
    mockUpdateProduct.mockReset().mockResolvedValue(mockProducts[0]);
    mockFocusProductInPricing.mockReset();
    mockSetActivePath.mockReset();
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

  it('1. Sidebar uses "Product & Pricing" with only Product Price List and Market Intelligence, authorized cleanly per role', () => {
    const pricingGroup = NAV_CONFIG.find((g) => g.label === 'Product & Pricing');
    expect(pricingGroup).toBeTruthy();
    expect(NAV_CONFIG.find((g) => g.label === 'Pricing')).toBeUndefined();
    expect(pricingGroup!.children?.map((i) => ({ label: i.label, path: i.path }))).toEqual([
      { label: 'Product Price List', path: '/pricing/engine' },
      { label: 'Market Intelligence', path: '/pricing/market' },
    ]);

    const canSeePricing = (roleKey: User['role_key']) => {
      const u = makeUserForRole(roleKey);
      return (pricingGroup!.requiredCapabilities || []).some((cap) => hasEffectiveCapability(u, cap));
    };

    expect(canSeePricing('owner')).toBe(true);
    expect(canSeePricing('manager')).toBe(true);
    expect(canSeePricing('accountant')).toBe(true);
    expect(canSeePricing('sales')).toBe(false);
    expect(canSeePricing('packing')).toBe(false);
    expect(canSeePricing('inventory')).toBe(false);
  });

  it('2. PricingEngineView removes guardrails/competitor clutter, shows Taka + % margins, supports Missing Cost filter, and hides Cost/Margin without view_cost_margin', async () => {
    act(() => {
      root.render(<PricingEngineView />);
    });

    // All 3 products rendered, guardrails & Needs Repricing clutter removed
    expect(container.textContent).toContain('KDL006');
    expect(container.textContent).toContain('AMF002');
    expect(container.textContent).toContain('RS011');
    expect(container.textContent).toContain('Cost Pending');
    expect(container.textContent).toContain('Avg Landed');
    expect(container.textContent).not.toContain('Configure Margin Guardrails');
    expect(container.textContent).not.toContain('Needs Repricing');
    // Both % and Taka profit displayed in Margin cells for KDL006 (2750 - 1650 = +৳1,100, 40.0%)
    expect(container.textContent).toContain('40.0%');
    expect(container.textContent).toContain('+৳1,100');

    const headers = Array.from(container.querySelectorAll('th')).map((th) => th.textContent?.replace(/\s+/g, ' ').trim());
    expect(headers.some((h) => h?.includes('Competitor Price'))).toBe(false);
    expect(headers.some((h) => h?.includes('Suggested Retail'))).toBe(false);

    // Quick filter: Missing Cost
    const missingCostBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Missing Cost') && b.textContent?.includes('(')
    ) as HTMLButtonElement;
    expect(missingCostBtn).toBeTruthy();
    await act(async () => {
      missingCostBtn.click();
    });
    expect(container.textContent).toContain('RS011');
    expect(container.textContent).not.toContain('KDL006');

    // Without view_cost_margin, Cost & Margin columns are hidden
    mockCapabilities = ['view_pricing'];
    await act(async () => {
      root.render(<PricingEngineView />);
    });
    expect(container.textContent).not.toContain('Avg Landed');
    expect(container.textContent).not.toContain('Margin %');
  });

  it('3. Add Product renders clean Section 2 (no location/batch fields), editable Buying/Landing/VAT/Landed cost, live Taka + % margins, and submits full cost + price', async () => {
    act(() => {
      root.render(<PricingEngineView />);
    });

    const addBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Product')
    ) as HTMLButtonElement;
    expect(addBtn).toBeTruthy();

    await act(async () => {
      addBtn.click();
    });

    const formModal = container.querySelector('[data-testid="pricing-product-form-modal"]')!;
    expect(formModal.textContent).toContain('1. Product Information');
    expect(formModal.textContent).toContain('2. Inventory Information');
    expect(formModal.textContent).toContain('3. Pricing Information');
    expect(formModal.textContent).not.toContain('Shop Floor Location');
    expect(formModal.textContent).not.toContain('Main Store Location');
    expect(formModal.textContent).not.toContain('Batch / Lot Tracked');

    const brandInput = formModal.querySelector('input[placeholder="e.g. Khadlaj"]') as HTMLInputElement;
    const nameInput = formModal.querySelector('input[placeholder="e.g. Karus Gold Absolu"]') as HTMLInputElement;
    const skuInput = formModal.querySelector('input[placeholder="Auto-generated if blank"]') as HTMLInputElement;
    const purchaseInput = formModal.querySelector('[data-testid="input-purchase-cost"]') as HTMLInputElement;
    const landingInput = formModal.querySelector('[data-testid="input-landing-cost"]') as HTMLInputElement;
    const vatInput = formModal.querySelector('[data-testid="input-vat-tax"]') as HTMLInputElement;
    const totalCostInput = formModal.querySelector('[data-testid="input-total-landed-cost"]') as HTMLInputElement;
    const retailInput = formModal.querySelector('input[placeholder="e.g. 3400"]') as HTMLInputElement;

    expect(brandInput).toBeTruthy();
    expect(nameInput).toBeTruthy();
    expect(skuInput).toBeTruthy();
    expect(purchaseInput).toBeTruthy();
    expect(landingInput).toBeTruthy();
    expect(vatInput).toBeTruthy();
    expect(totalCostInput).toBeTruthy();
    expect(retailInput).toBeTruthy();

    await act(async () => {
      setInputValue(brandInput, 'Lattafa');
      setInputValue(nameInput, 'Khamrah');
      setInputValue(skuInput, 'LTF099');
      setInputValue(purchaseInput, '1800');
      setInputValue(landingInput, '200');
      setInputValue(vatInput, '100');
      setInputValue(retailInput, '3150');
    });

    // Auto-summed landed cost = 1800 + 200 + 100 = 2100; profit = +৳1,050 (33.3%)
    expect(totalCostInput.value).toBe('2100');
    const retailMarginBox = formModal.querySelector('[data-testid="live-retail-margin"]')?.textContent || '';
    expect(retailMarginBox).toContain('+৳1,050');
    expect(retailMarginBox).toContain('33.3%');

    const form = brandInput.closest('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mockCreateProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        brand: 'Lattafa',
        name: 'Khamrah',
        sku: 'LTF099',
        purchase_cost: 1800,
        landing_cost: 200,
        vat_tax: 100,
        avg_cost: 2100,
        selling_price: 3150,
        wholesale_type: 'same_as_retail',
        wholesale_price: 3150,
        batch_tracked: true,
      })
    );
  });

  it('4 & 5. ProductsView removes cost/wholesale/margin/toggle, applies warehouse-aware red/yellow backgrounds, and pins Price Updated items', async () => {
    act(() => {
      root.render(<ProductsView />);
    });

    // Sensitive data and toggles removed from shared Products page
    expect(container.textContent).not.toContain('Show Wholesale Prices');
    expect(container.textContent).not.toContain('Wholesale Price');
    expect(container.textContent).not.toContain('Click row for details');
    expect(container.textContent).not.toContain('Price Updated pinned & highlighted');
    const searchInput = container.querySelector('input[placeholder*="Name, brand, SKU"]') as HTMLInputElement | null;
    expect(searchInput?.className).toContain('pl-9');
    const thEls = Array.from(container.querySelectorAll('th'));
    const headers = thEls.map((th) => th.textContent?.trim());
    expect(headers).not.toContain('Cost');
    expect(headers).not.toContain('Wholesale');
    expect(headers).not.toContain('Margin');
    expect(headers).toContain('Shop Floor Available');
    expect(headers).toContain('Main Store Available');
    expect(headers).toContain('Total Available');
    expect(headers).toContain('Retail Price');
    for (const label of ['Shop Floor Available', 'Main Store Available', 'Total Available']) {
      const th = thEls.find((el) => el.textContent?.trim() === label);
      expect(th?.className).toContain('whitespace-normal');
      expect(th?.querySelector('br')).not.toBeNull();
    }

    // Recently repriced product (AMF002) is pinned first & shows Price Updated badge
    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(rows[0].textContent).toContain('AMF002');
    expect(rows[0].textContent).toContain('Price Updated');

    // Low Stock row (shop=0, main=2 => totalAvail=2 <= threshold 3): MUST NOT be out_of_stock, gets subtle yellow
    expect(rows[0].getAttribute('data-stock-status')).toBe('low_stock');
    expect(rows[0].className).toContain('bg-amber-500/[0.06]');

    // In Stock row (KDL006): normal row background
    const inStockRow = rows.find((r) => r.textContent?.includes('KDL006'))!;
    expect(inStockRow.getAttribute('data-stock-status')).toBe('in_stock');
    expect(inStockRow.className).not.toContain('bg-rose-500');
    expect(inStockRow.className).not.toContain('bg-amber-500');

    // Out of Stock row (RS011: shop=0 avail, main=0 avail): subtle light red
    const oosRow = rows.find((r) => r.textContent?.includes('RS011'))!;
    expect(oosRow.getAttribute('data-stock-status')).toBe('out_of_stock');
    expect(oosRow.className).toContain('bg-rose-500/[0.06]');

    // Opening Product Details must NOT expose Wholesale Price, Avg Cost, or Unit Cost in Stock History
    await act(async () => {
      (inStockRow as HTMLElement).click();
    });
    expect(container.textContent).toContain('Retail Price');
    expect(container.textContent).not.toContain('Wholesale Price');
    expect(container.textContent).not.toContain('Avg Cost (Landed)');

    const historyTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Stock History'
    ) as HTMLButtonElement;
    await act(async () => {
      historyTab.click();
    });
    expect(container.textContent).not.toContain('Unit Cost');
  });

  it('6. Clicking a row opens Product View modal, Reprice supports manual cost & price editing without competitor clutter, and has no far-right Actions header', async () => {
    act(() => {
      root.render(<PricingEngineView />);
    });

    const headers = Array.from(container.querySelectorAll('th')).map((th) => th.textContent?.trim());
    expect(headers).not.toContain('Actions');

    // Direct row Edit button opens ProductFormModal without opening View modal
    const kdlRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('KDL006')
    ) as HTMLTableRowElement;
    expect(kdlRow).toBeTruthy();
    const rowEditBtn = kdlRow.querySelector('button[aria-label*="Edit"]') as HTMLButtonElement;
    expect(rowEditBtn).toBeTruthy();

    await act(async () => {
      kdlRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
      kdlRow.click();
    });

    const viewModal = container.querySelector('[data-testid="pricing-product-view-modal"]');
    expect(viewModal).toBeTruthy();
    expect(viewModal?.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');

    const repriceBtn = Array.from(viewModal!.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Reprice'
    ) as HTMLButtonElement;
    expect(repriceBtn).toBeTruthy();

    await act(async () => {
      repriceBtn.click();
    });

    expect(container.textContent).not.toContain('Competitor Reference');
    expect(container.textContent).not.toContain('Min Price Floor');

    const retailInput = container.querySelector('[data-testid="reprice-retail-input"]') as HTMLInputElement;
    const reasonInput = container.querySelector(
      'input[placeholder*="Optional note for cost/price update"]'
    ) as HTMLInputElement;
    expect(retailInput).toBeTruthy();
    expect(reasonInput).toBeTruthy();

    await act(async () => {
      setInputValue(retailInput, '2900');
      setInputValue(reasonInput, 'Q4 margin update');
    });

    const reviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Review & Confirm Changes')
    ) as HTMLButtonElement;
    expect(reviewBtn).toBeTruthy();

    await act(async () => {
      reviewBtn.click();
    });

    // Confirmation dialog details
    const confirmDialog = container.querySelector('[data-testid="reprice-confirmation-dialog"]');
    expect(confirmDialog).toBeTruthy();
    expect(container.textContent).toContain('Confirm Price Authorization');
    expect(container.textContent).toContain('Retail Gross Margin');
    expect(container.textContent).toContain('Total Landed Cost');

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm & Authorize Price')
    ) as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();

    await act(async () => {
      confirmBtn.click();
    });

    expect(mockApplyRepricing).toHaveBeenCalledWith(
      expect.objectContaining({
        product_id: 'prod_in_stock',
        new_selling_price: 2900,
        new_wholesale_price: 2400,
        wholesale_type: 'separate',
        avg_cost: 1650,
        reason: 'Q4 margin update',
        is_manual: true,
      })
    );
  });

  it('8. MarketIntelligenceView displays dynamic unmatched KPI, matching/stock badges, date presets, and Price List navigation', async () => {
    act(() => {
      root.render(<MarketIntelligenceView />);
    });

    const unmatchedKpi = container.querySelector('[data-testid="unmatched-products-kpi"]');
    expect(unmatchedKpi?.textContent).toContain('1');
    expect(container.textContent).toContain('Perfume World BD');
    expect(container.textContent).toContain('Karus Gold 100ml');
    expect(container.textContent).toContain('MATCHED');
    expect(container.textContent).toContain('UNMATCHED');
    expect(container.textContent).toContain('In Stock');
    expect(container.textContent).toContain('Out of Stock');

    // Date filter Last 30 Days excludes the 45-day-old unmatched observation
    const dateSelect = container.querySelector('select[aria-label="Filter by date range"]') as HTMLSelectElement;
    expect(dateSelect).toBeTruthy();
    await act(async () => {
      setInputValue(dateSelect, '30d');
    });
    expect(container.textContent).toContain('Karus Gold 100ml');
    expect(container.textContent).not.toContain('Lattafa Khamrah Qahwa 100ml');

    // Price List button navigates cleanly
    const priceListBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Price List')
    ) as HTMLButtonElement;
    await act(async () => {
      priceListBtn.click();
    });
    expect(mockFocusProductInPricing).toHaveBeenCalledWith('prod_in_stock');
  });

  it('9. PricingEngineView freezes left 5 columns with vertical divider, uses compact 2-line headers, taller sheet height, and full Edit Product', async () => {
    act(() => {
      root.render(<PricingEngineView />);
    });

    const rootWorkspace = container.querySelector('#pricing-engine-view') as HTMLDivElement;
    const topScroll = container.querySelector('[data-testid="pricing-table-top-scroll"]') as HTMLDivElement;
    const tableScroll = container.querySelector('[data-testid="pricing-table-scroll"]') as HTMLDivElement;
    const tableEl = container.querySelector('table.pricing-sheet-table') as HTMLTableElement;
    expect(rootWorkspace.className).toContain('md:overflow-hidden');
    expect(topScroll).toBeTruthy();
    expect(tableScroll).toBeTruthy();
    expect(tableScroll.className).toContain('overflow-x-auto');
    expect(tableScroll.className).toContain('flex-1');
    expect(tableEl).toBeTruthy();
    expect(tableEl.querySelectorAll('colgroup col').length).toBeGreaterThanOrEqual(13);

    const ths = Array.from(container.querySelectorAll('thead th'));
    expect(ths[0].className).toContain('freeze-col'); // SKU
    expect(ths[4].className).toContain('freeze-col'); // Size
    expect(ths[4].className).toContain('freeze-divider'); // Vertical divider after Size
    expect(ths[5].className).not.toContain('freeze-col'); // Gender scrolls horizontally underneath frozen headers

    // Click row to open View modal, then Close
    const amfRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('AMF002')
    ) as HTMLTableRowElement;
    await act(async () => {
      amfRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 50, clientY: 50 }));
      amfRow.click();
    });

    let viewModal = container.querySelector('[data-testid="pricing-product-view-modal"]');
    expect(viewModal).toBeTruthy();
    const closeBtn = Array.from(viewModal!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Close') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[data-testid="pricing-product-view-modal"]')).toBeNull();

    // Click direct row Edit button on AMF002 to open Edit Product modal
    const directRowEditBtn = amfRow.querySelector('button[aria-label*="Edit"]') as HTMLButtonElement;
    expect(directRowEditBtn).toBeTruthy();
    await act(async () => {
      directRowEditBtn.click();
    });

    const editModal = container.querySelector('[data-testid="pricing-product-form-modal"]');
    expect(editModal).toBeTruthy();
    expect(editModal?.textContent).toContain('Edit Product');
    expect(editModal?.textContent).not.toContain('Shop Floor Location');
    expect(editModal?.textContent).not.toContain('Main Store Location');
    expect(editModal?.textContent).not.toContain('Batch / Lot Tracked');

    const barcodeInput = editModal!.querySelector('input[placeholder*="Scan or enter barcode"]') as HTMLInputElement;
    const photoInput = editModal!.querySelector('input[placeholder="https://... image link"]') as HTMLInputElement;
    expect(barcodeInput).toBeTruthy();
    expect(photoInput).toBeTruthy();

    // Clear barcode (optional) and set photo URL -> saves directly without price confirmation if price/cost unchanged
    await act(async () => {
      setInputValue(barcodeInput, '');
      setInputValue(photoInput, 'https://cdn.example.com/dunescape.jpg');
    });

    const form = editModal!.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mockUpdateProduct).toHaveBeenCalledWith(
      'prod_low_stock',
      expect.objectContaining({
        barcode: '',
        photo_url: 'https://cdn.example.com/dunescape.jpg',
      })
    );
  });

  it('10. Dragging across text or having an active text selection does NOT open row modal in PricingEngineView or ProductsView', async () => {
    // 1) PricingEngineView drag guard
    act(() => {
      root.render(<PricingEngineView />);
    });
    const pricingRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('KDL006')
    ) as HTMLTableRowElement;

    // Simulate mouse drag (dx = 40px)
    await act(async () => {
      pricingRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 20, clientY: 20 }));
      pricingRow.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 60, clientY: 20 }));
    });
    expect(container.querySelector('[data-testid="pricing-product-view-modal"]')).toBeNull();

    // Simulate active text selection
    const origGetSelection = window.getSelection;
    window.getSelection = (() => ({ type: 'Range', toString: () => 'KDL006' })) as any;
    try {
      await act(async () => {
        pricingRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 20, clientY: 20 }));
        pricingRow.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 20, clientY: 20 }));
      });
      expect(container.querySelector('[data-testid="pricing-product-view-modal"]')).toBeNull();
    } finally {
      window.getSelection = origGetSelection;
    }

    // 2) ProductsView drag & selection guard
    await act(async () => {
      root.render(<ProductsView />);
    });
    const prodRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('KDL006')
    ) as HTMLTableRowElement;

    await act(async () => {
      prodRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
      prodRow.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 55, clientY: 10 }));
    });
    expect(container.textContent).not.toContain('Stock History');

    window.getSelection = (() => ({ type: 'Range', toString: () => 'Karus Gold' })) as any;
    try {
      await act(async () => {
        prodRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
        prodRow.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }));
      });
      expect(container.textContent).not.toContain('Stock History');
    } finally {
      window.getSelection = origGetSelection;
    }
  });
});

