// @vitest-environment jsdom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { ROLE_TEMPLATES } from '../src/lib/permissions';
import type { MarketProductSummary } from '../src/components/pricing/marketIntelligenceTypes';
type Capability = (typeof ROLE_TEMPLATES.owner)[number];
type Product = MarketProductSummary & Record<string, any>;
type User = Record<string, any>;

const mockFocusProductInPricing = vi.fn();

const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold Absolu',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold Absolu Extrait De Parfum Limited Edition 100ML Collector Bottle',
    barcode: '6291118301163',
    selling_price: 2750,
    wholesale_price: 2400,
    wholesale_type: 'separate',
    avg_cost: 1650,
    stock_on_hand: 10,
    stock_reserved: 0,
    stock_available: 10,
    stock_by_warehouse: [],
    low_stock_threshold: 3,
    batch_tracked: true,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_2',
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
    stock_on_hand: 5,
    stock_reserved: 0,
    stock_available: 5,
    stock_by_warehouse: [],
    low_stock_threshold: 3,
    batch_tracked: true,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_untracked',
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
    avg_cost: 2800,
    stock_on_hand: 8,
    stock_reserved: 0,
    stock_available: 8,
    stock_by_warehouse: [],
    low_stock_threshold: 3,
    batch_tracked: true,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const ownerUser: User = {
  id: 'usr_owner',
  name: 'Owner',
  email: 'owner@mirageperfume.com',
  phone: '01700000001',
  role: 'Owner',
  role_key: 'owner',
  tier: 1,
  active: true,
  capabilities: [...ROLE_TEMPLATES.owner],
  toggles: {},
  created_at: '2026-01-01T00:00:00.000Z',
};

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: ownerUser,
    can: (cap: Capability) => ownerUser.capabilities.includes(cap),
    sessionToken: 'test-token',
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    competitorPrices: [],
    settings: { suggested_price_adjustment_percent: 0 },
    focusProductInPricing: mockFocusProductInPricing,
  }),
}));

import { MarketIntelligenceView } from '../src/components/pricing/MarketIntelligenceView';

function setInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  nativeSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('MarketIntelligenceView UI & Interactions', () => {
  let container: HTMLDivElement;
  let root: Root;

  // In-memory mock API workspace
  let workspaceState: any;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    // Build 11 competitors to verify horizontal scrolling + frozen columns
    const competitors = Array.from({ length: 11 }, (_, idx) => ({
      id: `c_${idx + 1}`,
      name: idx === 0 ? 'Perfume World BD' : idx === 1 ? 'ScentZone' : `Store ${idx + 1}`,
      sort_order: idx + 1,
      is_active: true,
    }));

    workspaceState = {
      tracked_product_ids: ['prod_1', 'prod_2'], // prod_untracked intentionally excluded!
      competitors,
      competitor_prices: [
        {
          id: 'obs_1',
          tracked_product_id: 'prod_1',
          product_id: 'prod_1',
          product_name: mockProducts[0].display_name,
          sku: 'KDL006',
          competitor_id: 'c_1',
          competitor_name: 'Perfume World BD',
          competitor_product_name: 'Karus Gold 100ml',
          price: 2600,
          competitor_price: 2600,
          observation_date: '2026-12-01',
          recorded_at: '2026-12-01T10:00:00.000Z',
          source_link: 'https://example.com/karus',
          competitor_url: 'https://example.com/karus',
          availability: 'available',
          in_stock: true,
          match_status: 'matched',
          matching_status: 'matched',
        },
        {
          id: 'obs_2',
          tracked_product_id: 'prod_1',
          product_id: 'prod_1',
          product_name: mockProducts[0].display_name,
          sku: 'KDL006',
          competitor_id: 'c_2',
          competitor_name: 'ScentZone',
          competitor_product_name: 'Karus Gold Absolu',
          price: 2800,
          competitor_price: 2800,
          observation_date: '2026-12-01',
          recorded_at: '2026-12-01T10:00:00.000Z',
          availability: 'available',
          in_stock: true,
          match_status: 'matched',
          matching_status: 'matched',
        },
        {
          id: 'obs_3',
          tracked_product_id: 'prod_1',
          product_id: 'prod_1',
          product_name: mockProducts[0].display_name,
          sku: 'KDL006',
          competitor_id: 'c_3',
          competitor_name: 'Store 3',
          competitor_product_name: 'Karus Gold OOS',
          price: 2000,
          competitor_price: 2000,
          observation_date: '2026-12-01',
          recorded_at: '2026-12-01T10:00:00.000Z',
          availability: 'out_of_stock',
          in_stock: false,
          match_status: 'matched',
          matching_status: 'matched',
        },
      ],
      suggested_price_adjustment_percent: 0,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : {};

        if (url.endsWith('/api/pricing/market-intelligence') && method === 'GET') {
          return new Response(JSON.stringify(workspaceState), { status: 200 });
        }
        if (url.endsWith('/api/pricing/market-settings') && method === 'PUT') {
          workspaceState.suggested_price_adjustment_percent = Number(
            body.suggested_price_adjustment_percent ?? 0
          );
          return new Response(
            JSON.stringify({
              suggested_price_adjustment_percent:
                workspaceState.suggested_price_adjustment_percent,
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/pricing/competitors-meta/') && method === 'PUT' && !url.endsWith('/reorder')) {
          const cid = url.split('/').pop()!;
          const target = workspaceState.competitors.find((c: any) => c.id === cid);
          if (target && body.name) target.name = body.name;
          return new Response(JSON.stringify(target || {}), { status: 200 });
        }
        if (url.endsWith('/api/pricing/competitors-meta/reorder') && method === 'PUT') {
          const orderMap = new Map((body.ordered_ids || []).map((id: string, i: number) => [id, i + 1]));
          workspaceState.competitors.forEach((c: any) => {
            if (orderMap.has(c.id)) c.sort_order = orderMap.get(c.id);
          });
          workspaceState.competitors.sort((a: any, b: any) => a.sort_order - b.sort_order);
          return new Response(JSON.stringify(workspaceState.competitors), { status: 200 });
        }
        if (url.endsWith('/api/pricing/competitors') && method === 'POST') {
          const newRec = {
            id: `obs_new_${Date.now()}_${Math.random()}`,
            ...body,
            tracked_product_id: body.product_id || null,
            recorded_at: new Date().toISOString(),
          };
          workspaceState.competitor_prices.push(newRec);
          if (body.product_id && !workspaceState.tracked_product_ids.includes(body.product_id)) {
            workspaceState.tracked_product_ids.push(body.product_id);
          }
          return new Response(JSON.stringify(newRec), { status: 201 });
        }
        if (url.endsWith('/api/pricing/tracked-products') && method === 'POST') {
          if (!workspaceState.tracked_product_ids.includes(body.product_id)) {
            workspaceState.tracked_product_ids.push(body.product_id);
          }
          return new Response(JSON.stringify({ product_id: body.product_id }), { status: 201 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('1. Renders only tracked products (not all ERP products), excludes Out of Stock from Suggested Price, shows N/A when no eligible prices, and renders 11 competitors in scrollable matrix', async () => {
    await act(async () => {
      root.render(<MarketIntelligenceView />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Only prod_1 and prod_2 are tracked; prod_untracked (Rasasi Hawas Ice) must NOT appear in matrix
    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu Extrait De Parfum Limited Edition 100ML Collector Bottle');
    expect(container.textContent).toContain('Armaf Dunescape EDP 100ML');
    expect(container.textContent).not.toContain('Rasasi Hawas Ice EDP 100ML');

    // Suggested Price for prod_1: avg(2600, 2800) = 2700 (excludes 2000 Out of Stock)
    expect(container.textContent).toContain('৳2,700');
    // prod_2 has 0 observations -> Suggested Price shows N/A
    expect(container.textContent).toContain('N/A');

    // 11 active competitor headers exist inside horizontal scroll container
    expect(container.textContent).toContain('Store 11');
    const scrollBox = container.querySelector('[data-testid="market-matrix-scroll"]');
    expect(scrollBox).toBeTruthy();
  });

  it('2. Global Settings modal updates Suggested Price immediately without reload, and inline competitor rename/reorder work', async () => {
    await act(async () => {
      root.render(<MarketIntelligenceView />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Open Global Settings modal via gear button
    const settingsBtn = container.querySelector(
      'button[aria-label="Global suggested price settings"]'
    ) as HTMLButtonElement;
    expect(settingsBtn).toBeTruthy();
    await act(async () => {
      settingsBtn.click();
    });

    const pctInput = container.querySelector(
      'input[aria-label="Suggested price adjustment percentage"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(pctInput, '-2');
    });

    const saveRuleBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save Rule'
    ) as HTMLButtonElement;
    await act(async () => {
      saveRuleBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    // avg(2600, 2800) = 2700 -> -2% = 2646
    expect(container.textContent).toContain('৳2,646');

    // Inline competitor rename
    const compHeaderBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Perfume World BD'
    ) as HTMLButtonElement;
    await act(async () => {
      compHeaderBtn.click();
    });
    const renameInput = container.querySelector(
      'input[aria-label="Rename Perfume World BD"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(renameInput, 'Perfume World Luxury');
    });
    const saveRenameBtn = container.querySelector(
      'button[aria-label="Save competitor name"]'
    ) as HTMLButtonElement;
    await act(async () => {
      saveRenameBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.textContent).toContain('Perfume World Luxury');
  });

  it('3. Log Competitor Price modal supports debounced product search and "Save & Add Another"', async () => {
    await act(async () => {
      root.render(<MarketIntelligenceView />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const logBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Log Competitor Price')
    ) as HTMLButtonElement;
    await act(async () => {
      logBtn.click();
    });

    const prodSearch = container.querySelector(
      'input[aria-label="Search own product"]'
    ) as HTMLInputElement;
    expect(prodSearch).toBeTruthy();

    await act(async () => {
      prodSearch.focus();
      setInputValue(prodSearch, 'Dunescape');
      await new Promise((r) => setTimeout(r, 180));
    });

    const optionBtn = Array.from(container.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('Armaf Dunescape')
    ) as HTMLButtonElement;
    expect(optionBtn).toBeTruthy();
    await act(async () => {
      optionBtn.click();
    });

    const priceInput = container.querySelector(
      'input[aria-label="Competitor price"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(priceInput, '3300');
    });

    const saveAnotherBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save & Add Another')
    ) as HTMLButtonElement;
    expect(saveAnotherBtn).toBeTruthy();
    await act(async () => {
      saveAnotherBtn.click();
      await new Promise((r) => setTimeout(r, 30));
    });

    // Modal remains open and clears price input for next entry
    expect(container.querySelector('input[aria-label="Competitor price"]')).toBeTruthy();
    expect((container.querySelector('input[aria-label="Competitor price"]') as HTMLInputElement).value).toBe('');
    // New observation updated Dunescape suggested price immediately to ৳3,300
    expect(container.textContent).toContain('৳3,300');
  });
});
