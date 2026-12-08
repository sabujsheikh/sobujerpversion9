import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppProvider, useApp } from './context/AppContext';
import { ThemeProvider } from './context/ThemeContext';
import { resolveNavPath } from './lib/nav-config';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Views
import { DashboardView } from './components/dashboard/DashboardView';
import { NewOrderMessenger } from './components/orders/NewOrderMessenger';
import { WalkInPOS } from './components/orders/WalkInPOS';
import { TodaysOrdersView } from './components/orders/TodaysOrdersView';
import { AllOrdersView } from './components/orders/AllOrdersView';
import { CancelledOrdersView } from './components/orders/CancelledOrdersView';
import { PreOrdersView } from './components/orders/PreOrdersView';
import { ScheduledOrdersView } from './components/orders/ScheduledOrdersView';
import { OrdersList } from './components/orders/OrdersList';
import { PackingView } from './components/packing/PackingView';
import { PackagingMaterialsView } from './components/operations/PackagingMaterialsView';
import { CourierBookingsView } from './components/courier/CourierBookingsView';
import { ProductsView } from './components/inventory/ProductsView';
import { StockAlertsView } from './components/inventory/StockAlertsView';
import { LocationsView } from './components/inventory/LocationsView';
import { BatchesView } from './components/inventory/BatchesView';
import { StockLedgerView } from './components/inventory/StockLedgerView';
import { TestersView } from './components/inventory/TestersView';
import { ReservationsView } from './components/inventory/ReservationsView';
import { StockTransferView } from './components/inventory/StockTransferView';
import { StockCheckView } from './components/inventory/StockCheckView';
import { FragranceNotesView } from './components/inventory/FragranceNotesView';
import { StockReportView } from './components/inventory/StockReportView';
import { ProductStockHistoryView } from './components/inventory/ProductStockHistoryView';
import { SuppliersView } from './components/purchasing/SuppliersView';
import { PurchaseOrdersView } from './components/purchasing/PurchaseOrdersView';
import { PurchaseReturnsView } from './components/purchasing/PurchaseReturnsView';
import { CustomerReturnsView } from './components/returns/CustomerReturnsView';
import { CustomersView } from './components/customers/CustomersView';
import { MembershipView } from './components/customers/MembershipView';
import { CustomerProfileView } from './components/customers/CustomerProfileView';
import { CustomerItemHistoryView } from './components/customers/CustomerItemHistoryView';
import { SupplierProfileView } from './components/purchasing/SupplierProfileView';
import { JournalView } from './components/accounting/JournalView';
import { DailyCashView } from './components/accounting/DailyCashView';
import { ExpensesView } from './components/accounting/ExpensesView';
import { PayrollView } from './components/accounting/PayrollView';
import { FinancialReportsCombinedView } from './components/accounting/FinancialReportsCombinedView';
import { IncomeSalesView } from './components/accounting/IncomeSalesView';
import { PaymentsView } from './components/accounting/PaymentsView';
import { PaymentInboxView } from './components/payments/PaymentInboxView';
import { PayableReceivableView } from './components/accounting/PayableReceivableView';
import { ReconciliationView } from './components/accounting/ReconciliationView';
import { ReceivePayMoneyView } from './components/accounting/receive-pay/ReceivePayMoneyView';
import { PrintReportsView } from './components/dashboard/PrintReportsView';
import { PricingEngineView } from './components/pricing/PricingEngineView';
import { MarketIntelligenceView } from './components/pricing/MarketIntelligenceView';
import { UsersView } from './components/settings/UsersView';
import { AuditLogView } from './components/audit/AuditLogView';
import { SettingsView } from './components/settings/SettingsView';
import { SystemSecurityView } from './components/settings/SystemSecurityView';
import { UserProfileView } from './components/profile/UserProfileView';
import { HRManagementView } from './components/hr/HRManagementView';
import { LoginView } from './components/auth/LoginView';

const MainLayout: React.FC = () => {
  const { currentUser, isAuthenticated, isLoading, can, tier } = useAuth();
  const {
    activePath,
    setActivePath,
    isInitialized,
    sidebarOpen,
    setSidebarOpen,
    isPosWorkspaceMode = false,
  } = useApp();
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);

  useEffect(() => {
    if (!isPosWorkspaceMode || !sidebarOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isPosWorkspaceMode, sidebarOpen, setSidebarOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          setActivePath('/orders/new');
        } else if (e.key.toLowerCase() === 'p') {
          e.preventDefault();
          setActivePath('/orders/walk-in');
        } else if (e.key.toLowerCase() === 'o') {
          e.preventDefault();
          setActivePath('/orders');
        } else if (e.key.toLowerCase() === 'd') {
          e.preventDefault();
          setActivePath('/dashboard');
        } else if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          setActivePath('/inventory/products');
        } else if (e.key === '/') {
          e.preventDefault();
          setShowShortcutsModal(prev => !prev);
        }
      } else if (!isInput) {
        if (e.key === '?') {
          e.preventDefault();
          setShowShortcutsModal(prev => !prev);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setActivePath]);

  const renderActiveView = () => {
    const basePath = resolveNavPath(activePath.split('?')[0]);
    switch (basePath) {
      case '/dashboard':
        return <DashboardView />;
      case '/orders/new':
        return <NewOrderMessenger />;
      case '/orders/walk-in':
        return <WalkInPOS />;
      case '/orders/daily-closing':
      case '/cashier-closing':
        return <DailyCashView />;
      case '/orders/today':
      case '/orders/today/steadfast':
      case '/orders/today/all':
      case '/orders/today/walk-in':
      case '/orders/today/instant':
      case '/orders/today/dropship':
        return <TodaysOrdersView />;
      case '/orders/scheduled':
        return <ScheduledOrdersView />;
      case '/orders/pre-orders':
        return <PreOrdersView />;
      case '/orders':
        return <AllOrdersView />;
      case '/orders/cancelled':
        return <CancelledOrdersView />;
      case '/orders/returns':
      case '/returns':
        return <CustomerReturnsView />;
      case '/packing':
        return <PackingView />;
      case '/inventory/packaging':
      case '/operations/packaging':
        return <PackagingMaterialsView />;
      case '/courier':
      case '/courier/overview':
      case '/courier/bookings':
      case '/courier/tracking':
      case '/courier/settlements':
      case '/courier/charge-reconciliation':
      case '/courier/reconciliation':
      case '/courier/rto':
      case '/courier/settings':
        return <CourierBookingsView />;
      case '/inventory':
      case '/inventory/products':
        return <ProductsView />;
      case '/inventory/stock-alerts':
        return <StockAlertsView />;
      case '/inventory/stock-report':
      case '/reports/stock':
        return <StockReportView />;
      case '/inventory/stock-history':
      case '/reports/stock-history':
        return <ProductStockHistoryView />;
      case '/inventory/locations':
        return <LocationsView />;
      case '/inventory/batches':
        return <BatchesView />;
      case '/inventory/movements':
      case '/inventory/ledger':
        return <StockLedgerView />;
      case '/inventory/testers':
        return <TestersView />;
      case '/inventory/reservations':
        return <ReservationsView />;
      case '/inventory/transfer':
        return <StockTransferView />;
      case '/inventory/stock-check':
        return <StockCheckView />;
      case '/inventory/fragrance-notes':
        return <FragranceNotesView />;
      case '/purchasing/suppliers':
      case '/purchasing/reconciliation':
        return <SuppliersView />;
      case '/purchasing/orders':
      case '/purchasing/receive':
        return <PurchaseOrdersView />;
      case '/purchasing/returns':
        return <PurchaseReturnsView />;
      case '/customers':
        return <CustomersView />;
      case '/membership':
        return <MembershipView />;
      // Accounting Routes
      case '/accounting/daily-cash':
      case '/accounting/daily-till':
      case '/accounting/cash-register':
      case '/accounting/daily-closing':
      case '/accounting':
        return <DailyCashView />;
      case '/accounting/reconciliation':
      case '/accounting/courier-reconciliation':
        return <ReconciliationView />;
      case '/accounting/income':
      case '/accounting/sales-payments':
        return <IncomeSalesView />;
      case '/accounting/expenses':
        return <ExpensesView />;
      case '/accounting/payments':
      case '/accounting/payment-accounts':
        return <PaymentsView />;
      case '/payment-inbox':
        return <PaymentInboxView />;
      case '/accounting/payable-receivable':
        return <PayableReceivableView />;
      case '/accounting/receive-pay':
        return <ReceivePayMoneyView />;
      case '/accounting/payroll':
      case '/accounting/salary':
      case '/payroll':
        if (!can('view_salary_data') && !can('manage_payroll')) {
          return (
            <div className="max-w-lg mx-auto mt-12 p-6 bg-[var(--card)] border border-[var(--border)] rounded-xl text-center space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">Access Restricted</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                You do not have permission to view salary or payroll data.
              </p>
            </div>
          );
        }
        return <PayrollView />;
      case '/accounting/reports':
      case '/accounting/pnl':
      case '/accounting/tax':
      case '/accounting/vat':
        return <FinancialReportsCombinedView />;
      case '/accounting/ledger':
      case '/accounting/journal':
      case '/accounting/journals':
        return <JournalView />;
      case '/reports':
      case '/reports/daily-sales':
      case '/reports/daily-control':
      case '/reports/payment-accounts':
      case '/reports/inventory-valuation':
      case '/reports/courier-rto':
      case '/reports/financial-summary':
        return <PrintReportsView />;
      case '/customers/profile':
        return <CustomerProfileView />;
      case '/customers/item-history':
        return <CustomerItemHistoryView />;
      case '/purchasing/suppliers/profile':
        return <SupplierProfileView />;
      case '/pricing':
      case '/pricing/engine':
        if (!can('view_pricing') && !can('manage_pricing')) {
          return (
            <div className="max-w-lg mx-auto mt-12 p-6 bg-[var(--card)] border border-[var(--border)] rounded-xl text-center space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">Access Restricted</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                You do not have permission to view Product & Pricing.
              </p>
            </div>
          );
        }
        return <PricingEngineView />;
      case '/pricing/market':
        if (!can('view_pricing') && !can('manage_pricing')) {
          return (
            <div className="max-w-lg mx-auto mt-12 p-6 bg-[var(--card)] border border-[var(--border)] rounded-xl text-center space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">Access Restricted</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                You do not have permission to view Market Intelligence.
              </p>
            </div>
          );
        }
        return <MarketIntelligenceView />;
      case '/staff':
      case '/hr':
      case '/operations/staff':
      case '/hr/employees':
      case '/hr/attendance':
      case '/hr/leaves':
      case '/hr/payroll':
      case '/hr/recruitment':
      case '/hr/performance':
      case '/hr/offboarding':
        return <HRManagementView currentUser={currentUser} />;
      case '/settings/users':
        if (!can('manage_users')) {
          return (
            <div className="max-w-lg mx-auto mt-12 p-6 bg-[var(--card)] border border-[var(--border)] rounded-xl text-center space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">Access Restricted</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                You do not have permission to manage users and roles.
              </p>
            </div>
          );
        }
        return <UsersView />;
      case '/settings/security':
      case '/settings/backups':
        return <SystemSecurityView />;
      case '/profile':
      case '/my-profile':
        return <UserProfileView />;
      case '/audit-log':
      case '/audit-logs':
        return <AuditLogView />;
      case '/settings':
        return <SettingsView />;
      default:
        return <DashboardView />;
    }
  };


  if (isLoading || !isInitialized) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-bold text-[var(--text)] tracking-wide uppercase">
            Loading Mirage Perfume ERP...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !currentUser) {
    return <LoginView />;
  }

  return (
    <div className="flex flex-col h-[100dvh] w-full overflow-hidden bg-[var(--bg)] text-[var(--text)] font-sans antialiased transition-colors">
      {/* Unified TopBar - ONE continuous header across the entire top of the application */}
      <TopBar />

      {/* Application Body: Sidebar + Main Canvas underneath the top header */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile backdrop overlay - or full-screen overlay backdrop in Cash Counter POS Workspace Mode */}
        {sidebarOpen && (
          <div
            data-testid="sidebar-overlay-backdrop"
            className={
              isPosWorkspaceMode
                ? 'fixed inset-x-0 top-14 bottom-0 bg-black/45 z-40 backdrop-blur-xs transition-opacity'
                : 'fixed inset-0 bg-black/50 z-40 backdrop-blur-xs transition-opacity md:hidden'
            }
            onClick={() => setSidebarOpen(false)}
            title="Click to collapse sidebar"
          />
        )}

        {/* Collapsible Sidebar: overlay-only in Cash Counter POS Workspace Mode; slide-over drawer on mobile, rail/expanded on md+ */}
        <div
          data-testid="sidebar-container"
          data-pos-workspace-mode={isPosWorkspaceMode ? 'true' : 'false'}
          aria-hidden={isPosWorkspaceMode && !sidebarOpen ? true : undefined}
          className={`shrink-0 transition-all duration-200 ease-in-out bg-[var(--sidebar-bg)] border-r border-[var(--sidebar-border)] ${
            isPosWorkspaceMode
              ? sidebarOpen
                ? 'w-72 max-w-[85vw] sm:w-64 translate-x-0 fixed top-14 bottom-0 left-0 z-50 shadow-2xl'
                : 'w-0 -translate-x-full fixed top-14 bottom-0 left-0 z-50 overflow-hidden pointer-events-none invisible'
              : sidebarOpen
              ? 'h-full z-50 md:z-30 w-72 max-w-[85vw] translate-x-0 fixed inset-y-0 left-0 shadow-2xl md:shadow-none md:static md:top-14 md:w-64'
              : 'max-md:hidden h-full z-50 md:z-30 w-0 -translate-x-full fixed inset-y-0 left-0 overflow-hidden pointer-events-none invisible md:visible md:pointer-events-auto md:overflow-visible md:translate-x-0 md:w-16 md:static md:top-14'
          }`}
        >
          <Sidebar />
        </div>

        {/* Scrollable View Canvas - Expands to fill available space, with safe padding for mobile bottom bar */}
        <main
          data-testid="main-workspace-canvas"
          data-pos-workspace-mode={isPosWorkspaceMode ? 'true' : 'false'}
          className={`flex-1 overflow-y-auto ${
            isPosWorkspaceMode
              ? 'p-2 sm:p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-4'
              : 'p-3 sm:p-6 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-6'
          } scrollbar-thin min-w-0 bg-[var(--bg)]`}
        >
          <ErrorBoundary key={activePath} onReset={() => setActivePath('/dashboard')}>
            {renderActiveView()}
          </ErrorBoundary>
        </main>
      </div>

      {/* Mobile Bottom Navigation Quick Bar */}
      <MobileBottomNav />

      <KeyboardShortcutsModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AppProvider>
            <MainLayout />
          </AppProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

