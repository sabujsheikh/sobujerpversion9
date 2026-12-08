// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { User } from '../src/types';

let mockActivePath = '/profile';
const mockSetActivePath = vi.fn((next: string) => {
  mockActivePath = next;
});

const MOCK_USER: User = {
  id: 'usr_owner',
  name: 'Sobuj Owner',
  email: 'sobuj@mirageperfume.com',
  phone: '01711000001',
  role: 'Owner',
  role_key: 'owner',
  tier: 1,
  active: true,
  capabilities: ['system_settings'],
  toggles: {},
  created_at: '2026-01-01T00:00:00.000Z',
};

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: MOCK_USER,
    updateProfile: vi.fn(async () => ({ success: true })),
    updateUserToggles: vi.fn(async () => {}),
    can: () => true,
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => {
    const [activePath, setPathState] = useState(mockActivePath);
    const setActivePath = (next: string) => {
      mockSetActivePath(next);
      setPathState(next);
    };
    return {
      activePath,
      setActivePath,
      settings: {
        business_name: 'Mirage Perfumes',
        phone: '+880 1994 505 935',
        address: 'Dhaka, Bangladesh',
        inside_dhaka_delivery: 70,
        outside_dhaka_delivery: 120,
      },
      courierApiConfig: { base_url: 'https://portal.steadfast.com.bd/api/v1' },
      updateSettings: vi.fn(async () => {}),
      updateCourierApiConfig: vi.fn(async () => {}),
      testCourierApiConnection: vi.fn(async () => ({ message: 'OK' })),
      users: [MOCK_USER],
      workstationConfig: { role: 'standard', name: 'Standard ERP Terminal' },
      updateWorkstationConfig: vi.fn(),
    };
  },
}));

import { ThemeProvider } from '../src/context/ThemeContext';
import { UserProfileView } from '../src/components/profile/UserProfileView';
import { SettingsView } from '../src/components/settings/SettingsView';

describe('UserProfileView -> Settings My Profile Linking & Clean Settings Tabs', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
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
    mockActivePath = '/profile';
    mockSetActivePath.mockClear();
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

  it('navigates directly to /settings?tab=profile&section=password from Password & Security and Manage in Settings in UserProfileView', () => {
    act(() => {
      root.render(<UserProfileView />);
    });

    const pwdBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Password & Security')
    )!;
    const manageBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Manage in Settings')
    )!;
    expect(pwdBtn).toBeTruthy();
    expect(manageBtn).toBeTruthy();

    act(() => {
      pwdBtn.click();
    });
    expect(mockSetActivePath).toHaveBeenCalledWith('/settings?tab=profile&section=password');

    mockSetActivePath.mockClear();
    act(() => {
      manageBtn.click();
    });
    expect(mockSetActivePath).toHaveBeenCalledWith('/settings?tab=profile&section=password');
  });

  it('opens My Profile tab (not My Preferences) with password inputs expanded when SettingsView receives ?tab=profile&section=password', () => {
    mockActivePath = '/settings?tab=profile&section=password';
    act(() => {
      root.render(
        <ThemeProvider>
          <SettingsView />
        </ThemeProvider>
      );
    });

    const nav = container.querySelector('nav[aria-label="Settings sections"]')!;
    expect(nav).toBeTruthy();

    const myProfileBtn = Array.from(nav.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'My Profile'
    )!;
    const myPrefsBtn = Array.from(nav.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'My Preferences'
    )!;

    expect(myProfileBtn.getAttribute('aria-current')).toBe('page');
    expect(myPrefsBtn.getAttribute('aria-current')).toBeNull();
    expect(container.textContent).toContain('New Password');
    expect(container.textContent).toContain('Confirm New Password');
  });

  it('excludes Categories and Users & Roles sections from Settings navigation', () => {
    mockActivePath = '/settings';
    act(() => {
      root.render(
        <ThemeProvider>
          <SettingsView />
        </ThemeProvider>
      );
    });

    const nav = container.querySelector('nav[aria-label="Settings sections"]')!;
    const labels = Array.from(nav.querySelectorAll('button')).map(b => b.textContent?.trim());

    expect(labels).toEqual([
      'My Profile',
      'My Preferences',
      'Company Info',
      'Delivery & Courier',
      'Approval Rules',
      'Integrations',
      'System & Security',
      'Keyboard Shortcuts',
    ]);
    expect(labels).not.toContain('Categories');
    expect(labels).not.toContain('Users & Roles');
  });
});
