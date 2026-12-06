import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  PackageCheck,
  Boxes,
  Truck,
  Send,
  Users,
  Landmark,
  Inbox,
  Tag,
  FileBarChart,
  ShieldCheck,
  History,
  Settings,
  UserCheck,
  HeartHandshake,
  ChevronRight,
  Menu,
  X,
  ChevronLeft,
  Award,
} from 'lucide-react';
import { NAV_CONFIG, NavItem, resolveNavPath, findParentNavGroupId } from '../../lib/nav-config';
import { Capability } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';

const ICON_MAP: Record<string, React.ReactNode> = {
  LayoutDashboard: <LayoutDashboard className="w-5 h-5" />,
  ShoppingCart: <ShoppingCart className="w-5 h-5" />,
  PackageCheck: <PackageCheck className="w-5 h-5" />,
  Boxes: <Boxes className="w-5 h-5" />,
  Truck: <Truck className="w-5 h-5" />,
  Send: <Send className="w-5 h-5" />,
  Users: <Users className="w-5 h-5" />,
  UserCheck: <UserCheck className="w-5 h-5" />,
  HeartHandshake: <HeartHandshake className="w-5 h-5" />,
  Landmark: <Landmark className="w-5 h-5" />,
  Inbox: <Inbox className="w-5 h-5" />,
  Tag: <Tag className="w-5 h-5" />,
  FileBarChart: <FileBarChart className="w-5 h-5" />,
  ShieldCheck: <ShieldCheck className="w-5 h-5" />,
  History: <History className="w-5 h-5" />,
  Settings: <Settings className="w-5 h-5" />,
  Award: <Award className="w-5 h-5" />,
};

export const Sidebar: React.FC = () => {
  const { currentUser, can } = useAuth();
  const {
    activePath,
    setActivePath,
    orders,
    products,
    sidebarOpen,
    setSidebarOpen,
    isPosWorkspaceMode = false,
  } = useApp();
  const collapsed = !sidebarOpen;

  const hasAnyCap = (caps?: Capability[]): boolean => {
    if (!caps || caps.length === 0) return true;
    return caps.some(cap => can(cap));
  };

  const canAccessSalesFinancialLedger = Boolean(
    currentUser && can('view_sales_financial_ledger')
  );
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(() =>
    findParentNavGroupId(activePath)
  );
  const [expandedSubGroups, setExpandedSubGroups] = useState<Record<string, boolean>>({
    '/orders/today': true,
  });
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  // Sync single-active accordion with route changes and collapse on standalone pages
  useEffect(() => {
    const parentId = findParentNavGroupId(activePath);
    setExpandedGroupId(parentId);
    const resolvedActive = resolveNavPath(activePath.split('?')[0]);
    if (resolvedActive.startsWith('/orders/today')) {
      setExpandedSubGroups(prev => ({ ...prev, '/orders/today': true }));
    }
  }, [activePath]);

  // Computed badge counts
  const pendingOrdersCount = orders.filter(o => o.status === 'confirmed').length;
  const preOrdersCount = orders.filter(o => o.order_timing === 'pre_order' && o.status !== 'cancelled').length;
  const scheduledOrdersCount = orders.filter(o => o.order_timing === 'scheduled' && o.status !== 'cancelled').length;
  const lowStockCount = products.filter(p => (p.stock_available || 0) <= (p.low_stock_threshold || 3)).length;

  const dhakaToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const todaysOrdersList = orders.filter(o => {
    if (o.status === 'cancelled') return false;
    if (o.order_timing === 'pre_order') return false;
    if (o.order_timing === 'scheduled') {
      return Boolean(o.scheduled_date && o.scheduled_date <= dhakaToday);
    }
    const oDate = o.created_at
      ? new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Dhaka',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(o.created_at))
      : '';
    const isCreatedToday = oDate === dhakaToday;
    const isMovedToday = Boolean(o.moved_to_today_at && o.moved_to_today_at.slice(0, 10) === dhakaToday);
    const isPendingTodayOrder =
      (o.order_timing === 'today' || !o.order_timing) &&
      ['pending', 'confirmed', 'packed'].includes(o.status);
    return isCreatedToday || isMovedToday || isPendingTodayOrder;
  });

  const todaySubCounts: Record<string, number> = {
    '/orders/today/steadfast': todaysOrdersList.filter(
      o =>
        (o.fulfillment_method === 'steadfast' || !o.fulfillment_method) &&
        o.channel !== 'walk-in' &&
        o.fulfillment_method !== 'n_a_walk_in' &&
        o.order_type !== 'merchant_fulfillment'
    ).length,
    '/orders/today/all': todaysOrdersList.length,
    '/orders/today/walk-in': todaysOrdersList.filter(
      o => o.channel === 'walk-in' || o.fulfillment_method === 'n_a_walk_in'
    ).length,
    '/orders/today/instant': todaysOrdersList.filter(o => o.fulfillment_method === 'instant_delivery').length,
    '/orders/today/dropship': todaysOrdersList.filter(o => o.order_type === 'merchant_fulfillment').length,
  };

  const toggleGroup = (id: string) => {
    setExpandedGroupId(prev => (prev === id ? null : id));
  };

  const isItemActive = (item: NavItem): boolean => {
    const resolvedActive = resolveNavPath(activePath);
    if (item.path && resolveNavPath(item.path) === resolvedActive) return true;
    if (item.children) {
      return item.children.some(c => {
        if (resolveNavPath(c.path) === resolvedActive) return true;
        if (c.children?.some(sub => resolveNavPath(sub.path) === resolvedActive)) return true;
        return false;
      });
    }
    return false;
  };

  const getBadgeValue = (item: NavItem): number | null => {
    if (item.id === 'orders' || item.badgeKey === 'pending_packing') {
      return pendingOrdersCount > 0 ? pendingOrdersCount : null;
    }
    if (item.id === 'inventory') {
      return lowStockCount > 0 ? lowStockCount : null;
    }
    return null;
  };

  return (
    <aside
      className={`relative flex flex-col bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] transition-all duration-200 z-20 select-none ${
        collapsed ? 'w-16' : 'w-64'
      } shrink-0 h-full`}
      id="main-sidebar"
    >
      {/* Mobile / POS Overlay Drawer Header */}
      {!collapsed && (
        <div
          className={`flex ${
            isPosWorkspaceMode ? '' : 'md:hidden'
          } items-center justify-between px-3.5 py-3 border-b border-[var(--border)] shrink-0 bg-[var(--surface-sunken)]`}
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center font-bold text-xs shadow-sm">
              M
            </div>
            <div>
              <div className="font-bold text-xs tracking-tight text-[var(--text)]">Mirage Perfume</div>
              <div className="text-[10px] text-[var(--text-secondary)]">Internal ERP</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Nav List */}
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-1 scrollbar-thin">
        {NAV_CONFIG.map(item => {
          if (!hasAnyCap(item.requiredCapabilities)) {
            return null;
          }

          const visibleChildren = item.children
            ? item.children.filter(child => {
                if (child.path === '/accounting/sales-payments' && !canAccessSalesFinancialLedger) {
                  return false;
                }
                return hasAnyCap(child.requiredCapabilities);
              })
            : [];

          if (item.children && item.children.length > 0 && visibleChildren.length === 0) {
            return null;
          }

          const active = isItemActive(item);
          const hasChildren = visibleChildren.length > 0;
          const isExpanded = expandedGroupId === item.id;
          const badge = getBadgeValue(item);

          return (
            <div
              key={item.id}
              className="relative"
              onMouseEnter={() => collapsed && setHoveredItem(item.id)}
              onMouseLeave={() => collapsed && setHoveredItem(null)}
            >
              {hasChildren ? (
                <button
                  onClick={() => {
                    const wasExpanded = expandedGroupId === item.id;
                    if (collapsed) {
                      setSidebarOpen(true);
                      setExpandedGroupId(item.id);
                    } else {
                      toggleGroup(item.id);
                    }
                    if (
                      item.id === 'accounting' &&
                      !wasExpanded &&
                      !resolveNavPath(activePath.split('?')[0]).startsWith('/accounting')
                    ) {
                      const defaultAccountingPath = visibleChildren.some(c => c.path === '/accounting/ledger')
                        ? '/accounting/ledger'
                        : visibleChildren[0]?.path || '/accounting/daily-cash';
                      setActivePath(defaultAccountingPath);
                    }
                  }}
                  aria-expanded={!collapsed ? isExpanded : undefined}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center text-left ${
                    collapsed ? 'justify-center p-2.5' : 'justify-between gap-2 px-3 py-2.5'
                  } rounded-lg text-sm font-medium transition-colors cursor-pointer relative ${
                    active
                      ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)] font-semibold shadow-[inset_3px_0_0_var(--sidebar-active-text)]'
                      : 'text-[var(--sidebar-text)] hover:bg-[var(--surface-hover)] hover:text-[var(--sidebar-text)]'
                  }`}
                >
                  <div className={`flex items-center min-w-0 ${collapsed ? 'justify-center' : 'gap-3'}`}>
                    <span className={`shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-text)]/70'}`}>
                      {ICON_MAP[item.icon] || <Boxes className="w-5 h-5" />}
                    </span>
                    {!collapsed && <span className="leading-snug">{item.label}</span>}
                  </div>

                  {collapsed && badge !== null && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent)]" />
                  )}

                  {!collapsed && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {badge !== null && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[var(--accent)]/20 text-[var(--accent)]">
                          {badge}
                        </span>
                      )}
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-[var(--sidebar-text)]/70 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                          isExpanded ? 'rotate-90' : 'rotate-0'
                        }`}
                      />
                    </div>
                  )}
                </button>
              ) : (
                <button
                  onClick={() => {
                    setExpandedGroupId(null);
                    if (item.path) {
                      setActivePath(item.path);
                      if (isPosWorkspaceMode || (typeof window !== 'undefined' && window.innerWidth < 768)) {
                        setSidebarOpen(false);
                      }
                    }
                  }}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'
                  } rounded-lg text-sm font-medium transition-colors cursor-pointer relative ${
                    active
                      ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)] shadow-[inset_3px_0_0_var(--sidebar-active-text)] font-semibold'
                      : 'text-[var(--sidebar-text)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                    <span className={active ? 'text-[var(--accent-contrast)]' : 'text-[var(--sidebar-text)]/70'}>
                      {ICON_MAP[item.icon] || <Boxes className="w-5 h-5" />}
                    </span>
                    {!collapsed && <span>{item.label}</span>}
                  </div>

                  {collapsed && badge !== null && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent)]" />
                  )}

                  {!collapsed && badge !== null && (
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                        active ? 'bg-black/20 text-[var(--accent-contrast)]' : 'bg-[var(--accent)]/20 text-[var(--accent)]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              )}

              {/* Sub-items in expanded state with smooth accordion transition */}
              {!collapsed && hasChildren && (
                <div
                  aria-hidden={!isExpanded}
                  className={`grid transition-[grid-template-rows,opacity,visibility] duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                    isExpanded
                      ? 'grid-rows-[1fr] opacity-100 visible'
                      : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
                  }`}
                >
                  <div className="overflow-hidden min-h-0">
                    <div className="mt-1 ml-4 pl-4 border-l border-[var(--border)] space-y-0.5 py-1">
                  {visibleChildren.map(child => {

                    if (child.children && child.children.length > 0) {
                      const isChildGroupActive =
                        resolveNavPath(activePath).startsWith('/orders/today') ||
                        resolveNavPath(activePath) === resolveNavPath(child.path) ||
                        child.children.some(sub => resolveNavPath(activePath) === resolveNavPath(sub.path));
                      const isSubExpanded = expandedSubGroups[child.path] ?? isChildGroupActive;

                      return (
                        <div key={child.path} className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedSubGroups(prev => ({
                                ...prev,
                                [child.path]: !isSubExpanded,
                              }));
                              if (!isChildGroupActive && child.children?.[0]) {
                                setActivePath(child.children[0].path);
                              }
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-between ${
                              isChildGroupActive
                                ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)] font-semibold shadow-[inset_3px_0_0_var(--sidebar-active-text)]'
                                : 'text-[var(--sidebar-text)]/80 hover:text-[var(--sidebar-text)] hover:bg-[var(--surface-hover)]'
                            }`}
                          >
                            <span className="truncate">{child.label}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {todaysOrdersList.length > 0 && (
                                <span className={`text-[10px] font-bold font-num px-1.5 py-0.2 rounded-full ${
                                  isChildGroupActive
                                    ? 'bg-black/20 text-[var(--sidebar-active-text)]'
                                    : 'bg-[var(--accent)]/15 text-[var(--accent)]'
                                }`}>
                                  {todaysOrdersList.length}
                                </span>
                              )}
                              <ChevronRight
                                className={`w-3.5 h-3.5 text-[var(--sidebar-text)]/70 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                                  isSubExpanded ? 'rotate-90' : 'rotate-0'
                                }`}
                              />
                            </div>
                          </button>

                          <div
                            aria-hidden={!isSubExpanded}
                            className={`grid transition-[grid-template-rows,opacity,visibility] duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                              isSubExpanded
                                ? 'grid-rows-[1fr] opacity-100 visible'
                                : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
                            }`}
                          >
                            <div className="overflow-hidden min-h-0">
                              <div className="ml-3 pl-2.5 border-l border-[var(--border)] space-y-0.5 py-0.5">
                              {child.children.map(sub => {
                                const subActive = resolveNavPath(activePath) === resolveNavPath(sub.path);
                                const subCount = todaySubCounts[sub.path];
                                return (
                                  <button
                                    key={sub.path}
                                    type="button"
                                    onClick={() => {
                                      setActivePath(sub.path);
                                      if (isPosWorkspaceMode || (typeof window !== 'undefined' && window.innerWidth < 768)) {
                                        setSidebarOpen(false);
                                      }
                                    }}
                                    aria-current={subActive ? 'page' : undefined}
                                    className={`w-full text-left px-2 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer flex items-center justify-between ${
                                      subActive
                                        ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)] font-semibold shadow-[inset_2.5px_0_0_var(--sidebar-active-text)]'
                                        : 'text-[var(--sidebar-text)]/75 hover:text-[var(--sidebar-text)] hover:bg-[var(--surface-hover)]'
                                    }`}
                                  >
                                    <span className="truncate">{sub.label}</span>
                                    {subCount !== undefined && subCount > 0 && (
                                      <span className={`text-[10px] font-bold font-num px-1.5 py-0.2 rounded-full ${
                                        subActive
                                          ? 'bg-black/20 text-[var(--sidebar-active-text)]'
                                          : 'bg-[var(--surface-hover)] text-[var(--text-secondary)] border border-[var(--border)]'
                                      }`}>
                                        {subCount}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    const childActive = resolveNavPath(activePath) === resolveNavPath(child.path);
                    return (
                      <button
                        key={child.path}
                        onClick={() => {
                          setActivePath(child.path);
                          if (isPosWorkspaceMode || (typeof window !== 'undefined' && window.innerWidth < 768)) {
                            setSidebarOpen(false);
                          }
                        }}
                        aria-current={childActive ? 'page' : undefined}
                        className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-between ${
                          childActive
                            ? 'bg-[var(--sidebar-active)] text-[var(--sidebar-active-text)] font-semibold shadow-[inset_3px_0_0_var(--sidebar-active-text)]'
                            : 'text-[var(--sidebar-text)]/80 hover:text-[var(--sidebar-text)] hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <span>{child.label}</span>
                        {child.label === 'Walk-in Sale' && (
                          <span className="text-[9px] font-semibold px-1 py-0.2 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            POS
                          </span>
                        )}
                        {child.path === '/orders/scheduled' && scheduledOrdersCount > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                            {scheduledOrdersCount}
                          </span>
                        )}
                        {child.path === '/orders/pre-orders' && preOrdersCount > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                            {preOrdersCount}
                          </span>
                        )}
                        {child.label === 'New Order' && pendingOrdersCount > 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                        )}
                      </button>
                    );
                  })}
                    </div>
                  </div>
                </div>
              )}

              {/* Collapsed Hover Tooltip for single item */}
              {collapsed && hoveredItem === item.id && !hasChildren && (
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-[var(--surface)] text-[var(--text)] text-xs font-semibold rounded-md shadow-lg border border-[var(--border)] whitespace-nowrap z-50 pointer-events-none">
                  {item.label}
                  {badge !== null && ` (${badge})`}
                </div>
              )}

              {/* Collapsed Hover Flyout Panel for grouped items */}
              {collapsed && hoveredItem === item.id && hasChildren && (
                <div className="absolute left-full top-0 ml-2.5 w-48 bg-[var(--surface)] border border-[var(--border)] rounded-lg shadow-xl py-2 z-50 animate-in fade-in zoom-in-95 duration-100 text-[var(--text)]">
                  <div className="px-3 py-1 text-xs font-bold text-[var(--text)] border-b border-[var(--border)] mb-1 flex items-center justify-between">
                    <span>{item.label}</span>
                    {badge !== null && (
                      <span className="px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-[var(--accent)]/20 text-[var(--accent)]">
                        {badge}
                      </span>
                    )}
                  </div>
                  {visibleChildren.map(child => {
                    if (child.children && child.children.length > 0) {
                      const isChildActive =
                        resolveNavPath(activePath).startsWith('/orders/today') ||
                        resolveNavPath(activePath) === resolveNavPath(child.path);
                      return (
                        <div key={child.path} className="border-b border-[var(--border)]/30 pb-1 mb-1 last:border-b-0 last:pb-0 last:mb-0">
                          <button
                            onClick={() => {
                              setActivePath(child.children![0].path);
                              setHoveredItem(null);
                            }}
                            className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between font-semibold ${
                              isChildActive
                                ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                            }`}
                          >
                            <span>{child.label}</span>
                            {todaysOrdersList.length > 0 && (
                              <span className="text-[10px] font-bold font-num px-1 py-0.2 rounded bg-black/10">
                                {todaysOrdersList.length}
                              </span>
                            )}
                          </button>
                          <div className="ml-2 pl-2 border-l border-[var(--border)] py-0.5 space-y-0.5">
                            {child.children.map(sub => {
                              const subActive = resolveNavPath(activePath) === resolveNavPath(sub.path);
                              const subCount = todaySubCounts[sub.path];
                              return (
                                <button
                                  key={sub.path}
                                  onClick={() => {
                                    setActivePath(sub.path);
                                    setHoveredItem(null);
                                  }}
                                  className={`w-full text-left px-2 py-1 text-[10.5px] rounded transition-colors cursor-pointer flex items-center justify-between ${
                                    subActive
                                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
                                  }`}
                                >
                                  <span>{sub.label}</span>
                                  {subCount !== undefined && subCount > 0 && (
                                    <span className="text-[9px] font-bold font-num opacity-80">
                                      {subCount}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                    const isChildActive = resolveNavPath(activePath) === resolveNavPath(child.path);
                    return (
                      <button
                        key={child.path}
                        onClick={() => {
                          setActivePath(child.path);
                          setHoveredItem(null);
                        }}
                        className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                          isChildActive
                            ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                            : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <span>{child.label}</span>
                        {child.label === 'Walk-in Sale' && (
                          <span className="text-[9px] font-semibold px-1 py-0.2 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            POS
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
