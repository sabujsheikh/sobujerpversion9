// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { hasEffectiveCapability } from '../src/lib/permissions';
import type { Capability, User } from '../src/types';

let mockCurrentUser: User | null = null;

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: mockCurrentUser,
    tier: mockCurrentUser?.tier || 4,
    can: (capability: Capability) => hasEffectiveCapability(mockCurrentUser, capability),
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => {
    const [activePath, setActivePath] = useState('/dashboard');
    const [sidebarOpen, setSidebarOpen] = useState(true);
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

describe('Frontend AuthContext can() semantics & Sidebar capability filtering', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    mockCurrentUser = null;
  });

  function getVisibleButtonLabels(): string[] {
    return Array.from(container.querySelectorAll('button')).map((b) => b.textContent?.trim() || '');
  }

  it('hides denied Accounting, Users, Audit, and Settings nav items for packing role and obeys Deny override even if present in legacy capabilities', () => {
    mockCurrentUser = {
      id: 'usr_pack_test',
      name: 'Packing Staff',
      email: 'kalam@mirageperfume.com',
      phone: '01700000004',
      role: 'Packing & Dispatch',
      role_key: 'packing',
      tier: 4,
      active: true,
      // Even if legacy capabilities still lists 'pack_orders', toggles['pack_orders'] === false must win!
      capabilities: ['pack_orders', 'dispatch_orders', 'view_own_employee_portal'],
      toggles: { pack_orders: false },
      permission_overrides: { pack_orders: 'deny' },
      created_at: new Date().toISOString(),
    };

    act(() => {
      root.render(<Sidebar />);
    });

    const labels = getVisibleButtonLabels();
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('HR');
    expect(labels).not.toContain('Finance & Cash');
    expect(labels).not.toContain('Users & Roles');
    expect(labels).not.toContain('Audit Log');
    expect(labels).not.toContain('Settings');
    expect(labels).not.toContain('Pricing');
    expect(labels).not.toContain('Payment Inbox');

    // Packing group still visible only if user has dispatch_orders; deny dispatch_orders too -> Packing disappears completely
    mockCurrentUser = {
      ...mockCurrentUser,
      toggles: { pack_orders: false, dispatch_orders: false },
      permission_overrides: { pack_orders: 'deny', dispatch_orders: 'deny' },
    };
    act(() => {
      root.render(<Sidebar />);
    });
    expect(getVisibleButtonLabels()).not.toContain('Packing');
  });

  it('shows Accounting -> Daily Cash and Income & Sales when allowed via capability overrides without bypassing via tier', () => {
    mockCurrentUser = {
      id: 'usr_sales_custom',
      name: 'Sales Custom',
      email: 'tanvir@mirageperfume.com',
      phone: '01700000003',
      role: 'Sales & Orders',
      role_key: 'sales',
      tier: 3,
      active: true,
      capabilities: [],
      permission_overrides: {
        manage_cashier_closing: 'allow',
        view_sales_financial_ledger: 'allow',
      },
      toggles: {
        manage_cashier_closing: true,
        view_sales_financial_ledger: true,
      },
      created_at: new Date().toISOString(),
    };

    act(() => {
      root.render(<Sidebar />);
    });

    const accountingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Finance & Cash')
    );
    expect(accountingBtn).toBeTruthy();

    act(() => {
      accountingBtn!.click();
    });

    const labels = getVisibleButtonLabels();
    expect(labels).toContain('Daily Cash');
    expect(labels).toContain('Income & Sales');
    // Sales user without view_accounts / manage_payroll should not see Expenses, Payroll, or Journal
    expect(labels).not.toContain('Expenses');
    expect(labels).not.toContain('Payroll');
    expect(labels).not.toContain('Journal (Advanced)');
  });

  it('hides Users & Roles from manager sidebar based on manage_users capability', () => {
    mockCurrentUser = {
      id: 'usr_mgr_test',
      name: 'Manager Test',
      email: 'mgr@mirageperfume.com',
      phone: '01700000002',
      role: 'Manager',
      role_key: 'manager',
      tier: 2,
      active: true,
      capabilities: [],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    act(() => {
      root.render(<Sidebar />);
    });

    const settingsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Settings')
    );
    if (settingsBtn) {
      act(() => {
        settingsBtn.click();
      });
    }

    const labels = getVisibleButtonLabels();
    expect(labels).not.toContain('Users & Roles');
  });

  it('hides Payroll from accountant sidebar while keeping Expenses and Journal visible', () => {
    mockCurrentUser = {
      id: 'usr_acc_test',
      name: 'Accountant Test',
      email: 'arif@mirageperfume.com',
      phone: '01700000003',
      role: 'Accountant',
      role_key: 'accountant',
      tier: 2,
      active: true,
      capabilities: [],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    act(() => {
      root.render(<Sidebar />);
    });

    const accountingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Finance & Cash')
    );
    expect(accountingBtn).toBeTruthy();
    act(() => {
      accountingBtn!.click();
    });

    const labels = getVisibleButtonLabels();
    expect(labels).not.toContain('Payroll');
    expect(labels).toContain('Expenses');
    expect(labels).toContain('Journal (Advanced)');
  });
});
