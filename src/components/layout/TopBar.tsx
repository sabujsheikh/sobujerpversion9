import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Bell,
  RefreshCw,
  LayoutGrid,
  ChevronDown,
  Sparkles,
  AlertTriangle,
  ShoppingCart,
  Store,
  User,
  LogOut,
  Menu,
  Inbox,
  Search,
  X,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { resolveNavPath, NAV_CONFIG, PAGE_TITLE_OVERRIDES } from '../../lib/nav-config';
import type { Product } from '../../types';

export const TopBar: React.FC = () => {
  const { currentUser, logout, can } = useAuth();
  const { theme, setTheme } = useTheme();
  const {
    activePath,
    setActivePath,
    products,
    focusProductInCatalog,
    notifications,
    markNotificationsRead,
    refreshAll,
    toggleSidebar,
    sidebarOpen,
  } = useApp();
  const [showNotifMenu, setShowNotifMenu] = useState<boolean>(false);
  const [notifCategory, setNotifCategory] = useState<'all' | 'orders_sales' | 'payment_notifications'>('all');
  const [showProfileMenu, setShowProfileMenu] = useState<boolean>(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const canViewCatalog = can('view_inventory_stock') || can('create_edit_products');

  // Live clock interval
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const priceNotifOn = currentUser?.toggles?.['notif_price_changed'] !== false;
  const visibleNotifications = notifications.filter(n => n.type !== 'price_changed' || priceNotifOn);
  const unreadCount = visibleNotifications.filter(n => !n.read).length;

  // Clean short display name without role/tier annotations (e.g. "Sobuj", "Tanvir")
  const cleanDisplayName = useMemo(() => {
    return (currentUser?.name || '').replace(/\s*\([^)]*\)/g, '').trim();
  }, [currentUser?.name]);

  const shortDisplayName = useMemo(() => {
    return cleanDisplayName.split(' ')[0] || cleanDisplayName || 'User';
  }, [cleanDisplayName]);

  const shortInitials = useMemo(() => {
    return (
      (cleanDisplayName || 'User')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map(w => w[0].toUpperCase())
        .join('') || 'U'
    );
  }, [cleanDisplayName]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setShowNotifMenu(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotifMenu(false);
        setShowProfileMenu(false);
        setSearchDropdownOpen(false);
      }
    };

    if (showNotifMenu || showProfileMenu || searchDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifMenu, showProfileMenu, searchDropdownOpen]);

  const matchedProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);

    const scored: { product: Product; score: number }[] = [];
    for (const p of products) {
      const display = (p.display_name || `${p.brand} ${p.name} ${p.concentration || ''} ${p.size_variant || ''}`).toLowerCase();
      const name = (p.name || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();
      const hay = `${display} ${name} ${brand} ${sku} ${barcode}`;

      if (!tokens.every(t => hay.includes(t))) continue;

      let score = 0;
      if (sku === q || barcode === q) score += 100;
      else if (sku.startsWith(q) || barcode.startsWith(q)) score += 70;
      if (name.startsWith(q) || display.startsWith(q)) score += 60;
      else if (brand.startsWith(q)) score += 45;
      else if (name.includes(q)) score += 30;
      else score += 10;

      if ((p.stock_available ?? 0) > 0) score += 2;
      scored.push({ product: p, score });
    }

    scored.sort((a, b) => b.score - a.score || (a.product.display_name || a.product.name).localeCompare(b.product.display_name || b.product.name));
    return scored.slice(0, 8).map(item => item.product);
  }, [products, searchQuery]);

  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [searchQuery]);

  const handleSelectSuggestedProduct = (product: Product) => {
    setSearchDropdownOpen(false);
    setSearchQuery('');
    searchInputRef.current?.blur();
    focusProductInCatalog(product.id);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshAll();
    setTimeout(() => setIsRefreshing(false), 500);
  };

  const getPageTitle = (path: string): string => {
    const base = path.split('?')[0];
    const resolved = resolveNavPath(base);

    // 1. Check override map first
    if (PAGE_TITLE_OVERRIDES[base]) {
      return PAGE_TITLE_OVERRIDES[base];
    }
    if (PAGE_TITLE_OVERRIDES[resolved]) {
      return PAGE_TITLE_OVERRIDES[resolved];
    }

    // 2. Find exact match in NAV_CONFIG
    for (const item of NAV_CONFIG) {
      if (item.path && item.path === resolved) {
        return item.label;
      }
      if (item.children) {
        for (const child of item.children) {
          if (child.path === resolved) {
            return child.label;
          }
        }
      }
    }

    // 3. Find longest prefix match in NAV_CONFIG
    let bestMatch: { path: string; label: string } | null = null;
    for (const item of NAV_CONFIG) {
      if (item.path && resolved.startsWith(item.path)) {
        if (!bestMatch || item.path.length > bestMatch.path.length) {
          bestMatch = { path: item.path, label: item.label };
        }
      }
      if (item.children) {
        for (const child of item.children) {
          if (child.path && resolved.startsWith(child.path)) {
            if (!bestMatch || child.path.length > bestMatch.path.length) {
              bestMatch = { path: child.path, label: child.label };
            }
          }
        }
      }
    }

    if (bestMatch) {
      return bestMatch.label;
    }

    return 'Dashboard';
  };

  const currentSection = activePath.replace('/', '') || 'dashboard';

  // Format current date/time cleanly
  const formattedDateTime = useMemo(() => {
    try {
      return currentTime.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return currentTime.toLocaleDateString();
    }
  }, [currentTime]);

  const handleNotificationClick = (n: any) => {
    setShowNotifMenu(false);
    if (n.type === 'new_order' || n.type === 'order_status') {
      setActivePath('/orders');
    } else if (n.type === 'packing') {
      setActivePath('/packing');
    } else if (n.type === 'price_changed' || n.type === 'inventory') {
      setActivePath('/inventory/products');
    } else if (n.type === 'payment') {
      setActivePath('/accounting/payments');
    } else if (n.type === 'payment_notification') {
      setActivePath('/payment-inbox');
    } else {
      setActivePath('/dashboard');
    }
  };

  return (
    <header className="h-14 bg-white border-b border-gray-200 px-3 sm:px-6 flex items-center justify-between sticky top-0 z-30 transition-colors shrink-0 select-none">
      {/* Left: Single Sidebar Toggle & Breadcrumb Title */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={toggleSidebar}
          className="p-1.5 -ml-1 text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer shrink-0"
          aria-label={sidebarOpen ? 'Collapse navigation' : 'Expand navigation'}
          title={sidebarOpen ? 'Collapse navigation' : 'Expand navigation'}
        >
          <Menu className="w-5 h-5 text-gray-800" />
        </button>

        <div className="flex flex-col justify-center min-w-0">
          <div className="text-[10px] sm:text-[11px] text-gray-400 font-normal leading-tight truncate">
            Mirage Perfume / {currentSection}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <h1 className="text-xs sm:text-sm font-bold text-gray-900 tracking-tight leading-tight truncate max-w-[160px] xs:max-w-[220px] sm:max-w-none">
              {getPageTitle(activePath)}
            </h1>
          </div>
        </div>
      </div>

      {/* Right Controls: Global Search Box, Live Date/Time, POS Shortcut, Refresh, Notifications, User Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Global Product Search Box */}
        {canViewCatalog && (
          <div className="relative w-36 xs:w-44 sm:w-56 md:w-64" ref={searchRef}>
            <div
              className={`h-8 px-2.5 rounded-md border flex items-center gap-1.5 transition-colors shadow-2xs ${
                searchDropdownOpen
                  ? 'border-teal-600 bg-white'
                  : 'border-gray-200 bg-gray-50 hover:bg-white focus-within:bg-white focus-within:border-teal-600'
              }`}
            >
              <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => {
                  setShowNotifMenu(false);
                  setShowProfileMenu(false);
                  if (searchQuery.trim() !== '') setSearchDropdownOpen(true);
                }}
                onChange={e => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setSearchDropdownOpen(val.trim() !== '');
                }}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown' && matchedProducts.length > 0) {
                    e.preventDefault();
                    setSearchDropdownOpen(true);
                    setActiveSuggestionIdx(prev => (prev + 1) % matchedProducts.length);
                  } else if (e.key === 'ArrowUp' && matchedProducts.length > 0) {
                    e.preventDefault();
                    setSearchDropdownOpen(true);
                    setActiveSuggestionIdx(prev => (prev - 1 + matchedProducts.length) % matchedProducts.length);
                  } else if (e.key === 'Enter' && matchedProducts.length > 0) {
                    e.preventDefault();
                    const target = matchedProducts[activeSuggestionIdx] || matchedProducts[0];
                    if (target) handleSelectSuggestedProduct(target);
                  } else if (e.key === 'Escape') {
                    setSearchDropdownOpen(false);
                  }
                }}
                aria-label="Global product search"
                className="w-full h-full bg-transparent text-xs text-gray-900 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchDropdownOpen(false);
                    searchInputRef.current?.focus();
                  }}
                  className="p-0.5 text-gray-400 hover:text-gray-700 cursor-pointer shrink-0"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {searchDropdownOpen && searchQuery.trim() !== '' && (
              <div className="absolute right-0 sm:left-0 mt-1.5 w-80 bg-white border border-gray-200 rounded-lg shadow-lg z-50 overflow-hidden">
                <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                  {matchedProducts.length === 0 ? (
                    <div className="px-3 py-3 text-center text-xs text-gray-400">
                      No matching products
                    </div>
                  ) : (
                    matchedProducts.map((p, idx) => {
                      const avail = p.stock_available ?? 0;
                      const isOut = avail <= 0;
                      const isLow = !isOut && avail <= (p.low_stock_threshold ?? 3);
                      const isActive = idx === activeSuggestionIdx;
                      const label =
                        p.display_name ||
                        [p.brand, p.name, p.concentration, p.size_variant].filter(Boolean).join(' ');
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onMouseEnter={() => setActiveSuggestionIdx(idx)}
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => handleSelectSuggestedProduct(p)}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                            isActive ? 'bg-teal-50/80' : 'hover:bg-gray-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-gray-900 truncate">
                              {label}
                            </div>
                            <div className="text-[10px] text-gray-500 font-num truncate">
                              {p.sku}
                              {p.size_variant ? ` • ${p.size_variant}` : ''}
                            </div>
                          </div>

                          <div className="flex flex-col items-end shrink-0 gap-0.5">
                            <span className="text-xs font-bold text-gray-900 font-num">
                              &#2547;{(p.selling_price ?? 0).toLocaleString()}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.2 rounded font-num ${
                                isOut
                                  ? 'bg-rose-50 text-rose-700'
                                  : isLow
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {isOut ? 'Out of stock' : `${avail} available`}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Date & Time Display */}
        <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-gray-200 bg-gray-50 text-[11px] text-gray-700 font-mono font-medium shadow-2xs">
          <span>{formattedDateTime}</span>
        </div>

        {/* POS Shortcut Button */}
        <button
          type="button"
          onClick={() => setActivePath('/orders/walk-in')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          title="Open Walk-in POS"
        >
          <Store className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xs:inline">POS</span>
        </button>

        {/* Refresh Button */}
        <button
          onClick={handleRefresh}
          className="w-8 h-8 rounded-md border border-gray-200 bg-white flex items-center justify-center text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors shadow-2xs cursor-pointer"
          title="Refresh live data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-gray-900' : ''}`} />
        </button>

        {/* Notification Bell */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={() => {
              setShowNotifMenu(!showNotifMenu);
              if (unreadCount > 0) markNotificationsRead();
            }}
            className="w-8 h-8 rounded-md border border-transparent hover:border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer flex items-center justify-center relative"
            title="Notifications"
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-red-500" />
            )}
          </button>

          {showNotifMenu && (
            <div className="absolute right-0 mt-2 w-80 bg-white border border-gray-200 rounded-xl shadow-lg py-2 z-50 animate-in fade-in duration-100">
              <div className="px-3.5 py-1.5 border-b border-gray-100 flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-900">Notifications</span>
                <span className="text-[11px] text-gray-400">{visibleNotifications.length} alerts</span>
              </div>
              <div className="flex items-center gap-3 px-3.5 border-b border-gray-100 bg-gray-50/60">
                <button
                  type="button"
                  onClick={() => setNotifCategory('all')}
                  className={`py-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    notifCategory === 'all'
                      ? 'border-teal-600 text-teal-700 font-semibold'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setNotifCategory('orders_sales')}
                  className={`py-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    notifCategory === 'orders_sales'
                      ? 'border-teal-600 text-teal-700 font-semibold'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Orders & Sales
                </button>
                <button
                  type="button"
                  onClick={() => setNotifCategory('payment_notifications')}
                  className={`py-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    notifCategory === 'payment_notifications'
                      ? 'border-teal-600 text-teal-700 font-semibold'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Payment Notifications
                </button>
              </div>
              {notifCategory === 'payment_notifications' ? (
                <div className="px-4 py-6 text-center space-y-2">
                  <p className="text-xs text-gray-500">
                    Incoming payment notifications will appear here.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotifMenu(false);
                      setActivePath('/payment-inbox');
                    }}
                    className="text-xs font-semibold text-teal-600 hover:text-teal-700 cursor-pointer"
                  >
                    Open Payment Inbox
                  </button>
                </div>
              ) : (
                <>
                  <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                    {visibleNotifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-gray-400">No notifications</div>
                    ) : (
                      visibleNotifications.slice(0, 8).map(n => (
                        <div
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          className="p-2.5 hover:bg-teal-50/50 text-xs cursor-pointer transition-colors"
                        >
                          <div className="flex items-start gap-2">
                            {n.type === 'new_order' ? (
                              <ShoppingCart className="w-3.5 h-3.5 text-teal-600 mt-0.5 shrink-0" />
                            ) : n.type === 'price_changed' ? (
                              <Sparkles className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                            )}
                            <div className="flex-1">
                              <p className="text-gray-900 font-medium leading-snug">{n.message}</p>
                              <span className="text-[10px] text-gray-400 mt-0.5 block">
                                {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="px-3.5 pt-2 mt-1 border-t border-gray-100 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
                      <Inbox className="w-3.5 h-3.5 text-gray-400" />
                      Payment Notifications
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifMenu(false);
                        setActivePath('/payment-inbox');
                      }}
                      className="text-[11px] font-semibold text-teal-600 hover:text-teal-700 cursor-pointer"
                    >
                      Open Payment Inbox
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Compact User Profile Access (Top-Right) */}
        <div className="relative ml-0.5 sm:ml-1" ref={profileRef}>
          <button
            type="button"
            onClick={() => setShowProfileMenu(prev => !prev)}
            aria-expanded={showProfileMenu}
            aria-label="User account menu"
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full border border-gray-200 bg-white hover:bg-gray-50 hover:border-gray-300 transition-colors cursor-pointer shadow-2xs"
          >
            {currentUser?.profile_photo_url ? (
              <img
                src={currentUser.profile_photo_url}
                alt=""
                className="w-6 h-6 rounded-full object-cover border border-gray-200 shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-slate-800 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {shortInitials}
              </div>
            )}
            <span className="text-xs font-semibold text-gray-800 truncate max-w-[100px] xs:max-w-[120px]">
              {shortDisplayName}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-150 ${
                showProfileMenu ? 'rotate-180 text-gray-700' : ''
              }`}
            />
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-1.5 w-48 bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50 animate-in fade-in duration-100">
              <div className="px-3 py-1.5 border-b border-gray-100">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Theme Mode</p>
                <div className="grid grid-cols-3 gap-1 mt-1">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      theme === 'light' ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      theme === 'dark' ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    <Moon className="w-3 h-3" />
                    <span>Dark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('system')}
                    className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      theme === 'system' ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    <Monitor className="w-3 h-3" />
                    <span>System</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(false);
                  setActivePath('/profile');
                }}
                className="w-full text-left px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 hover:text-gray-900 font-medium flex items-center gap-2 transition-colors cursor-pointer mt-0.5"
              >
                <User className="w-3.5 h-3.5 text-gray-500" />
                <span>My Profile</span>
              </button>
              <div className="border-t border-gray-100 my-1" />
              <button
                type="button"
                onClick={async () => {
                  setShowProfileMenu(false);
                  await logout();
                }}
                className="w-full text-left px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 font-medium flex items-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-500" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

