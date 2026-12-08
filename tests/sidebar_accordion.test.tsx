// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';

const authState = {
  tier: 1,
  currentUser: {
    id: 'usr_owner',
    name: 'Sobuj Sehk',
    tier: 1,
    capabilities: ['view_sales_financial_ledger'],
    toggles: {},
  },
  can: () => true,
};

let setExternalPath: ((path: string) => void) | null = null;

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => authState,
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => {
    const [activePath, setActivePath] = useState('/dashboard');
    const [sidebarOpen, setSidebarOpen] = useState(true);
    setExternalPath = setActivePath;
    return {
      activePath,
      setActivePath,
      orders: [],
      products: [],
      sidebarOpen,
      setSidebarOpen,
    };
  },
}));

import { Sidebar } from '../src/components/layout/Sidebar';
import { findParentNavGroupId } from '../src/lib/nav-config';

describe('Sidebar single-active-accordion behavior', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(<Sidebar />);
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setExternalPath = null;
  });

  function findButton(label: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === label || b.textContent?.includes(label)
    );
    if (!btn) {
      throw new Error(`Button not found: ${label}`);
    }
    return btn;
  }

  function clickButton(label: string) {
    const btn = findButton(label);
    act(() => {
      btn.click();
    });
  }

  function getExpandedGroupLabels(): string[] {
    return Array.from(container.querySelectorAll('button[aria-expanded="true"]'))
      .filter(b => b.hasAttribute('aria-expanded'))
      .map(b => b.textContent?.trim() || '');
  }

  it('resolves parent nav groups accurately for nested and standalone paths', () => {
    expect(findParentNavGroupId('/dashboard')).toBeNull();
    expect(findParentNavGroupId('/packing')).toBeNull();
    expect(findParentNavGroupId('/payment-inbox')).toBeNull();
    expect(findParentNavGroupId('/orders/walk-in')).toBe('orders');
    expect(findParentNavGroupId('/orders/today/steadfast')).toBe('orders');
    expect(findParentNavGroupId('/inventory/stock-report')).toBe('inventory');
    expect(findParentNavGroupId('/accounting/daily-cash')).toBe('accounting');
    expect(findParentNavGroupId('/orders/daily-closing')).toBe('accounting');
    expect(findParentNavGroupId('/courier/overview')).toBe('courier');
    expect(findParentNavGroupId('/courier/bookings')).toBe('courier');
    expect(findParentNavGroupId('/courier/settlements')).toBe('courier');
    expect(findParentNavGroupId('/courier/charge-reconciliation')).toBe('courier');
    expect(findParentNavGroupId('/courier/rto')).toBe('courier');
    expect(findParentNavGroupId('/courier/settings')).toBe('courier');
    expect(findParentNavGroupId('/courier/tracking')).toBe('courier');
    expect(findParentNavGroupId('/courier/reconciliation')).toBe('courier');
  });

  it('keeps at most one expandable group open and collapses on standalone navigation', () => {
    // Initially on /dashboard -> all expandable sections collapsed
    expect(getExpandedGroupLabels()).toEqual([]);

    // 1. Open Orders -> Orders expanded
    clickButton('Orders');
    expect(getExpandedGroupLabels()).toEqual(['Orders']);
    expect(findButton('Walk-in Sale')).toBeTruthy();

    // 2. Go to Walk-in Sale -> Orders remains expanded & highlighted
    clickButton('Walk-in Sale');
    expect(getExpandedGroupLabels()).toEqual(['Orders']);
    expect(findButton('Walk-in Sale').getAttribute('aria-current')).toBe('page');

    // 3. Go to Scheduled Orders -> Orders remains expanded & highlighted
    clickButton('Scheduled Orders');
    expect(getExpandedGroupLabels()).toEqual(['Orders']);
    expect(findButton('Scheduled Orders').getAttribute('aria-current')).toBe('page');

    // 4. Click Products & Inventory -> Orders collapses, Products & Inventory expands
    clickButton('Products & Inventory');
    expect(getExpandedGroupLabels()).toEqual(['Products & Inventory']);
    expect(findButton('Orders').getAttribute('aria-expanded')).toBe('false');
    expect(findButton('Stock Report')).toBeTruthy();

    // 5. Go to Stock Report -> Products & Inventory remains expanded & highlighted
    clickButton('Stock Report');
    expect(getExpandedGroupLabels()).toEqual(['Products & Inventory']);
    expect(findButton('Stock Report').getAttribute('aria-current')).toBe('page');

    // 6. Click Packing -> Products & Inventory collapses
    clickButton('Packing');
    expect(getExpandedGroupLabels()).toEqual([]);
    expect(findButton('Packing').getAttribute('aria-current')).toBe('page');

    // 7. Re-open Products & Inventory, then go to Dashboard -> All collapsed
    clickButton('Products & Inventory');
    expect(getExpandedGroupLabels()).toEqual(['Products & Inventory']);
    clickButton('Dashboard');
    expect(getExpandedGroupLabels()).toEqual([]);
    expect(findButton('Dashboard').getAttribute('aria-current')).toBe('page');
  });

  it('toggles current group closed on repeat header click and syncs on external standalone route', () => {
    clickButton('Orders');
    expect(getExpandedGroupLabels()).toEqual(['Orders']);

    // Clicking Orders header again collapses it
    clickButton('Orders');
    expect(getExpandedGroupLabels()).toEqual([]);

    // Open Products & Inventory, then navigate externally to Payment Inbox -> collapses Products & Inventory
    clickButton('Products & Inventory');
    expect(getExpandedGroupLabels()).toEqual(['Products & Inventory']);

    act(() => {
      setExternalPath?.('/payment-inbox');
    });
    expect(getExpandedGroupLabels()).toEqual([]);
    expect(findButton('Payment Inbox').getAttribute('aria-current')).toBe('page');
  });

  it('applies smooth CSS grid-row transitions, chevron rotation, visibility, and reduced-motion classes', () => {
    const ordersBtn = findButton('Orders');
    const ordersPanel = ordersBtn.nextElementSibling as HTMLElement | null;
    const ordersChevron = Array.from(ordersBtn.querySelectorAll('svg')).at(-1);

    expect(ordersPanel).toBeTruthy();
    expect(ordersPanel?.getAttribute('aria-hidden')).toBe('true');
    expect(ordersPanel?.className).toContain('grid-rows-[0fr]');
    expect(ordersPanel?.className).toContain('invisible');
    expect(ordersPanel?.className).toContain('motion-reduce:transition-none');
    expect(ordersChevron?.getAttribute('class')).toContain('rotate-0');
    expect(ordersChevron?.getAttribute('class')).toContain('motion-reduce:transition-none');

    // Expand Orders -> panel expands smoothly & chevron rotates 90deg
    clickButton('Orders');
    expect(ordersPanel?.getAttribute('aria-hidden')).toBe('false');
    expect(ordersPanel?.className).toContain('grid-rows-[1fr]');
    expect(ordersPanel?.className).toContain('visible');
    expect(ordersChevron?.getAttribute('class')).toContain('rotate-90');

    // Switch to Inventory -> Orders panel collapses smoothly back to 0fr & 0deg
    const inventoryBtn = findButton('Inventory');
    const inventoryPanel = inventoryBtn.nextElementSibling as HTMLElement | null;
    clickButton('Inventory');

    expect(ordersPanel?.getAttribute('aria-hidden')).toBe('true');
    expect(ordersPanel?.className).toContain('grid-rows-[0fr]');
    expect(ordersChevron?.getAttribute('class')).toContain('rotate-0');
    expect(inventoryPanel?.getAttribute('aria-hidden')).toBe('false');
    expect(inventoryPanel?.className).toContain('grid-rows-[1fr]');
  });
});

