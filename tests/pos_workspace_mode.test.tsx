// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import {
  WORKSTATION_STORAGE_KEY,
  getWorkstationConfig,
  setWorkstationConfig,
  isCashCounterWorkstationConfig,
} from '../src/lib/workstation';

// Mock heavy views so MainLayout mounts cleanly in jsdom without network calls
vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    currentUser: {
      id: 'usr_owner',
      name: 'Sobuj',
      email: 'sobuj@mirageperfume.com',
      tier: 1,
      role: 'Owner',
      role_key: 'owner',
      active: true,
    },
    users: [],
    allUsers: [],
    tier: 1,
    isAuthenticated: true,
    isLoading: false,
    sessionToken: 'test-token',
    can: () => true,
    login: vi.fn(),
    logout: vi.fn(),
    switchUser: vi.fn(),
    setRoleTier: vi.fn(),
    toggleCapability: vi.fn(),
    toggleUserActive: vi.fn(),
    updateUserToggles: vi.fn(),
    updateProfile: vi.fn(),
    createUser: vi.fn(),
    refreshUsers: vi.fn(),
  }),
}));

vi.mock('../src/lib/firebaseSync', () => ({
  loadErpStateFromFirestore: vi.fn().mockResolvedValue(null),
  syncErpStateToFirestore: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../src/lib/audio', () => ({
  sound: {
    playOrderChime: vi.fn(),
    playSuccess: vi.fn(),
    playError: vi.fn(),
  },
}));

import App from '../src/App';
import { SettingsView } from '../src/components/settings/SettingsView';
import { AppProvider } from '../src/context/AppContext';
import { ThemeProvider } from '../src/context/ThemeContext';

describe('Cash Counter POS Workspace Mode (Workstation-Scoped)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockJsonResponse = (data: unknown) => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(data),
    json: async () => data,
  });

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/dashboard')) {
          return Promise.resolve(mockJsonResponse({ stats: {}, recentOrders: [] }));
        }
        if (url.includes('/api/orders')) {
          return Promise.resolve(mockJsonResponse({ orders: [], total: 0, page: 1, total_pages: 1 }));
        }
        if (url.includes('/api/products')) {
          return Promise.resolve(mockJsonResponse([]));
        }
        if (url.includes('/api/customers')) {
          return Promise.resolve(mockJsonResponse([]));
        }
        if (url.includes('/api/settings')) {
          return Promise.resolve(
            mockJsonResponse({
              business_name: 'Mirage Perfumes',
              phone: '01999033027',
              address: 'Banani, Dhaka',
              inside_dhaka_delivery: 70,
              outside_dhaka_delivery: 120,
            })
          );
        }
        return Promise.resolve(mockJsonResponse([]));
      })
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('defaults workstation config to standard and persists explicit cash_counter designation', () => {
    expect(getWorkstationConfig().role).toBe('standard');
    expect(isCashCounterWorkstationConfig()).toBe(false);

    const saved = setWorkstationConfig({ role: 'cash_counter', name: 'Counter 1' });
    expect(saved.role).toBe('cash_counter');
    expect(saved.name).toBe('Counter 1');
    expect(isCashCounterWorkstationConfig(getWorkstationConfig())).toBe(true);
    expect(localStorage.getItem(WORKSTATION_STORAGE_KEY)).toContain('cash_counter');
  });

  it('activates full-screen POS Workspace Mode on Walk-in Sale for standard devices too (all users), while keeping normal ERP sidebar on Dashboard', async () => {
    // Standard device (no cash_counter config)
    localStorage.setItem('mirage_sidebar_open', 'true');

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 25));
    });

    // Normal ERP sidebar on Dashboard
    let sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    expect(sidebarContainer.getAttribute('data-pos-workspace-mode')).toBe('false');
    expect(sidebarContainer.className).toContain('md:static');
    expect(sidebarContainer.className).toContain('md:w-64');

    // Open Walk-in Sale via TopBar POS button
    const posBtn = container.querySelector('button[title="Open Walk-in POS"]') as HTMLButtonElement;
    expect(posBtn).toBeTruthy();

    await act(async () => {
      posBtn.click();
    });

    sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    const posRoot = container.querySelector('[data-testid="walkin-pos-root"]') as HTMLElement;
    expect(sidebarContainer).toBeTruthy();
    expect(posRoot).toBeTruthy();

    // Must enter full-screen POS Workspace Mode for all users/devices
    expect(sidebarContainer.getAttribute('data-pos-workspace-mode')).toBe('true');
    expect(sidebarContainer.className).toContain('fixed');
    expect(sidebarContainer.className).toContain('-translate-x-full');
    expect(posRoot.getAttribute('data-pos-workspace-mode')).toBe('true');
    expect(posRoot.className).toContain('w-full');
    expect(posRoot.className).toContain('max-w-none');
  });

  it('activates POS Workspace Mode on Cash Counter workstation with hidden sidebar, full-width POS, and overlay hamburger navigation', async () => {
    setWorkstationConfig({ role: 'cash_counter', name: 'Main Cash Counter' });
    localStorage.setItem('mirage_sidebar_open', 'true');

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 25));
    });

    // On Dashboard first: even on Cash Counter computer, non-POS routes retain normal ERP sidebar
    let sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    expect(sidebarContainer.getAttribute('data-pos-workspace-mode')).toBe('false');
    expect(sidebarContainer.className).toContain('md:static');
    expect(sidebarContainer.className).toContain('md:w-64');

    // Open Walk-in Sale -> automatically collapses sidebar completely and expands POS to full width
    const posBtn = container.querySelector('button[title="Open Walk-in POS"]') as HTMLButtonElement;
    await act(async () => {
      posBtn.click();
    });

    sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    const mainCanvas = container.querySelector('[data-testid="main-workspace-canvas"]') as HTMLElement;
    const posRoot = container.querySelector('[data-testid="walkin-pos-root"]') as HTMLElement;

    expect(sidebarContainer.getAttribute('data-pos-workspace-mode')).toBe('true');
    expect(sidebarContainer.getAttribute('aria-hidden')).toBe('true');
    expect(sidebarContainer.className).toContain('fixed');
    expect(sidebarContainer.className).toContain('-translate-x-full');
    expect(sidebarContainer.className).toContain('w-0');
    expect(sidebarContainer.className).not.toContain('md:w-16');
    expect(sidebarContainer.className).not.toContain('md:static');

    expect(mainCanvas.getAttribute('data-pos-workspace-mode')).toBe('true');
    expect(posRoot.getAttribute('data-pos-workspace-mode')).toBe('true');
    expect(posRoot.className).toContain('w-full');
    expect(posRoot.className).toContain('max-w-none');

    // Click Hamburger menu -> opens sidebar as overlay WITHOUT shifting or resizing POS
    const hamburgerBtn = container.querySelector('button[aria-label="Expand navigation"]') as HTMLButtonElement;
    expect(hamburgerBtn).toBeTruthy();

    await act(async () => {
      hamburgerBtn.click();
    });

    const backdrop = container.querySelector('[data-testid="sidebar-overlay-backdrop"]') as HTMLElement;
    expect(backdrop).toBeTruthy();
    expect(backdrop.className).not.toContain('md:hidden');

    sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    expect(sidebarContainer.getAttribute('aria-hidden')).toBeNull();
    expect(sidebarContainer.className).toContain('fixed');
    expect(sidebarContainer.className).toContain('translate-x-0');
    expect(sidebarContainer.className).not.toContain('md:static');
    // POS remains full-width underneath the overlay
    expect(posRoot.className).toContain('max-w-none');

    // Clicking backdrop closes the overlay again
    await act(async () => {
      backdrop.click();
    });
    expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeNull();
    expect(sidebarContainer.getAttribute('aria-hidden')).toBe('true');

    // Re-open via hamburger and verify Escape key closes overlay
    await act(async () => {
      (container.querySelector('button[aria-label="Expand navigation"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeNull();

    // Verify normal ERP sidebar preference in localStorage was preserved and restored on navigating away
    expect(localStorage.getItem('mirage_sidebar_open')).toBe('true');
    await act(async () => {
      (container.querySelector('button[aria-label="Expand navigation"]') as HTMLButtonElement).click();
    });
    const dashboardBtn = Array.from(sidebarContainer.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Dashboard'
    ) as HTMLButtonElement;
    expect(dashboardBtn).toBeTruthy();

    await act(async () => {
      dashboardBtn.click();
    });

    sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
    expect(sidebarContainer.getAttribute('data-pos-workspace-mode')).toBe('false');
    expect(sidebarContainer.className).toContain('md:static');
    expect(sidebarContainer.className).toContain('md:w-64');
  });

  it('allows designating the Cash Counter workstation from Settings -> System', async () => {
    await act(async () => {
      root.render(
        <ThemeProvider>
          <AppProvider>
            <SettingsView />
          </AppProvider>
        </ThemeProvider>
      );
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 25));
    });

    const systemTab = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('9. System')
    ) as HTMLButtonElement;
    expect(systemTab).toBeTruthy();

    await act(async () => {
      systemTab.click();
    });

    expect(container.textContent).toContain('Workstation & Cash Counter Designation');

    const cashCounterCard = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Designated Cash Counter Workstation')
    ) as HTMLButtonElement;
    expect(cashCounterCard).toBeTruthy();

    await act(async () => {
      cashCounterCard.click();
    });

    expect(getWorkstationConfig().role).toBe('cash_counter');
    expect(container.textContent).toContain('Settings successfully updated and applied.');
  });

  it('keeps sidebar completely hidden on mobile viewports when closed and opens as a full-screen slide-over drawer on Menu tap', async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 375,
    });
    // Even if desktop previously left mirage_sidebar_open = true, mobile must start with drawer closed
    localStorage.setItem('mirage_sidebar_open', 'true');

    try {
      await act(async () => {
        root.render(<App />);
      });
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 25));
      });

      let sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
      let mainSidebar = container.querySelector('#main-sidebar') as HTMLElement;
      expect(sidebarContainer).toBeTruthy();
      expect(mainSidebar).toBeTruthy();
      expect(sidebarContainer.className).toContain('max-md:hidden');
      expect(sidebarContainer.className).toContain('overflow-hidden');
      expect(sidebarContainer.className).toContain('pointer-events-none');
      expect(sidebarContainer.className).toContain('invisible');
      expect(mainSidebar.className).toContain('hidden');
      expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeNull();

      // Open drawer via MobileBottomNav Menu button
      const mobileMenuBtn = container.querySelector('button[aria-label="Open ERP Navigation Menu"]') as HTMLButtonElement;
      expect(mobileMenuBtn).toBeTruthy();
      await act(async () => {
        mobileMenuBtn.click();
      });

      sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
      mainSidebar = container.querySelector('#main-sidebar') as HTMLElement;
      expect(sidebarContainer.className).toContain('translate-x-0');
      expect(sidebarContainer.className).not.toContain('max-md:hidden');
      expect(mainSidebar.className).not.toContain('hidden');
      expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeTruthy();

      // Close drawer via Close button inside mobile drawer header
      const closeBtn = container.querySelector('button[aria-label="Close navigation menu"]') as HTMLButtonElement;
      expect(closeBtn).toBeTruthy();
      await act(async () => {
        closeBtn.click();
      });

      sidebarContainer = container.querySelector('[data-testid="sidebar-container"]') as HTMLElement;
      expect(sidebarContainer.className).toContain('max-md:hidden');
      expect(container.querySelector('[data-testid="sidebar-overlay-backdrop"]')).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: originalInnerWidth,
      });
    }
  });
});
