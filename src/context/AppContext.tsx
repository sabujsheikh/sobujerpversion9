import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  Product,
  Order,
  Customer,
  StockMovement,
  Account,
  JournalEntry,
  AuditLogEntry,
  CompanySettings,
  NotificationItem,
  CourierBooking,
  ReconciliationSummary,
  CourierBookingStatus,
  Supplier,
  SupplierPayment,
  PurchaseOrder,
  PurchaseReturn,
  CourierWebhookLog,
  CourierApiConfig,
  CustomerReturn,
  DailyCashRegisterLog,
  ExpenseRecord,
  Employee,
  PayrollRecord,
  ProfitLossReport,
  BalanceSheetReport,
  TrialBalanceReport,
  ApprovalRequest,
  CompetitorPriceRecord,
  PricingRule,
  PricingCampaign,
  RepricingSuggestion,
  SecuritySettings,
  BackupSnapshot,
  SystemHealthStatus,
  User,
  Warehouse,
  PackagingMaterial,
  PackagingStockMovement,
  ProductBatch,
  DamagedStockRecord,
  CashierDailyClosing,
  PaymentAccount,
  FundTransferRecord,
  ManualAdjustmentRecord,
  PaymentAccountsReportData,
  DailyBusinessControlReportData,
  FinancialCrossCheckReport,
  WalkInDraft,
  WalkInDraftLineRemovalReason,
  MessengerOrderDraft,
  DuplicateOrderMatch,
  CourierRetryEntry,
  StockCheckSession,
  MembershipDashboardResponse,
  MembershipPointTransaction,
  MembershipSettings,
  CourierProviderDescriptor,
  CourierProviderId,
  CourierPricingAgreement,
  CourierReturnRequest,
  CustomerRfmBreakdown,
  OrderFinancialAdjustment,
} from '../types';
import { useAuth } from './AuthContext';
import { sound } from '../lib/audio';
import { apiFetch, parseJsonResponse, tryParseJsonResponse } from '../lib/fetchAuth';
import { loadErpStateFromFirestore, syncErpStateToFirestore } from '../lib/firebaseSync';
import { resolveNavPath } from '../lib/nav-config';
import {
  WorkstationConfig,
  WorkstationRole,
  WORKSTATION_CHANGED_EVENT,
  WORKSTATION_STORAGE_KEY,
  getWorkstationConfig,
  setWorkstationConfig,
  isCashCounterWorkstationConfig,
} from '../lib/workstation';

export interface AppContextType {
  products: Product[];
  orders: Order[];
  customers: Customer[];
  paymentAccounts: PaymentAccount[];
  fundTransfers: FundTransferRecord[];
  manualAdjustments: ManualAdjustmentRecord[];
  fetchPaymentAccounts: () => Promise<void>;
  fetchPaymentAccountStatement: (id: string, startDate?: string, endDate?: string) => Promise<any>;
  createPaymentAccount: (data: any) => Promise<PaymentAccount>;
  updatePaymentAccount: (id: string, data: any) => Promise<PaymentAccount>;
  togglePaymentAccountActive: (id: string, isActive: boolean) => Promise<PaymentAccount>;
  transferFunds: (data: any) => Promise<any>;
  depositFunds: (data: any) => Promise<any>;
  withdrawFunds: (data: any) => Promise<any>;
  fetchFundTransfers: () => Promise<void>;
  fetchManualAdjustments: (paymentAccountId?: string) => Promise<void>;
  createManualAdjustment: (data: any) => Promise<any>;
  voidManualAdjustment: (id: string, reason: string) => Promise<any>;
  courierBookings: CourierBooking[];
  courierRetryQueue: CourierRetryEntry[];
  reconciliationSummary: ReconciliationSummary | null;
  courierWebhookLogs: CourierWebhookLog[];
  courierApiConfig: CourierApiConfig | null;
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturn[];
  customerReturns: CustomerReturn[];
  returnsSummary: any | null;
  cashRegisterLogs: DailyCashRegisterLog[];
  expenses: ExpenseRecord[];
  employees: Employee[];
  payrollRecords: PayrollRecord[];
  approvalRequests: ApprovalRequest[];
  approvalSummary: any | null;
  competitorPrices: CompetitorPriceRecord[];
  pricingRules: PricingRule[];
  pricingCampaigns: PricingCampaign[];
  repricingSuggestions: RepricingSuggestion[];
  backups: BackupSnapshot[];
  securitySettings: SecuritySettings | null;
  systemHealth: SystemHealthStatus | null;
  pnlReport: ProfitLossReport | null;
  balanceSheetReport: BalanceSheetReport | null;
  stockMovements: StockMovement[];
  batches: ProductBatch[];
  damagedStock: DamagedStockRecord[];
  accounts: Account[];
  journalEntries: JournalEntry[];
  auditLogs: AuditLogEntry[];
  settings: CompanySettings | null;
  notifications: NotificationItem[];
  users: User[];
  warehouses: Warehouse[];
  stockChecks: StockCheckSession[];
  membershipDashboard: MembershipDashboardResponse | null;
  packagingMaterials: PackagingMaterial[];
  packagingMovements: PackagingStockMovement[];
  cashierClosings: CashierDailyClosing[];
  activeCashierClosing: CashierDailyClosing | null;
  unclosedCashierDays: CashierDailyClosing[];
  isLoading: boolean;
  isInitialized: boolean;
  activePath: string;
  previousPath?: string | null;
  setActivePath: (path: string) => void;
  focusedProductId: string | null;
  focusProductInCatalog: (productId: string) => void;
  clearFocusedProduct: () => void;
  focusedPricingProductId: string | null;
  focusProductInPricing: (productId: string) => void;
  clearFocusedPricingProduct: () => void;
  resolveOrderPrices: (
    productIds?: string[]
  ) => Promise<
    Record<
      string,
      {
        selling_price: number;
        wholesale_price: number;
        wholesale_type: 'same_as_retail' | 'separate';
        effective_wholesale_price: number;
      }
    >
  >;
  goBack?: () => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  toggleSidebar: () => void;
  workstationConfig?: WorkstationConfig;
  isCashCounterWorkstation?: boolean;
  isPosWorkspaceMode?: boolean;
  updateWorkstationConfig?: (role: WorkstationRole, name?: string) => WorkstationConfig;
  walkInDrafts: WalkInDraft[];
  messengerDrafts: MessengerOrderDraft[];
  createOrder: (data: any) => Promise<Order>;
  checkDuplicateOrders: (payload: {
    customer_phone?: string;
    items?: { product_id: string; quantity?: number }[];
    parcel_id?: string;
    exclude_order_id?: string;
    window_hours?: number;
  }) => Promise<DuplicateOrderMatch[]>;
  acknowledgeInstantOrder: (orderId: string) => Promise<Order>;
  editOrder: (orderId: string, data: any) => Promise<Order>;
  movePreOrderToToday: (orderId: string) => Promise<Order>;
  bulkMovePreOrdersToToday: (orderIds: string[]) => Promise<{ moved_count: number; failed_count: number; errors: string[] }>;
  saveMessengerDraft: (data: any) => Promise<MessengerOrderDraft>;
  deleteMessengerDraft: (draftId: string) => Promise<void>;
  createWalkInDraft: (data: any) => Promise<WalkInDraft>;
  sendWalkInDraftToCounter: (draftId: string) => Promise<WalkInDraft>;
  extendWalkInDraft: (draftId: string) => Promise<WalkInDraft>;
  reopenWalkInDraft: (draftId: string) => Promise<WalkInDraft>;
  cancelWalkInDraft: (draftId: string) => Promise<WalkInDraft>;
  counterScanWalkInDraft: (
    draftId: string,
    payload: { barcode?: string; product_id?: string; manual_verify?: boolean }
  ) => Promise<{ draft: WalkInDraft; matched: boolean; mismatch?: any }>;
  counterRemoveWalkInDraftLine: (
    draftId: string,
    productId: string,
    reason: WalkInDraftLineRemovalReason
  ) => Promise<WalkInDraft>;
  counterAddWalkInDraftMismatch: (draftId: string, mismatchId: string) => Promise<WalkInDraft>;
  counterDismissWalkInDraftMismatch: (draftId: string, mismatchId: string) => Promise<WalkInDraft>;
  completeWalkInDraft: (draftId: string, data: any) => Promise<{ order: Order; draft: WalkInDraft }>;
  parseMessenger: (rawText: string) => Promise<any>;
  receiveStock: (data: any) => Promise<any>;
  setOpeningStock: (data: any) => Promise<void>;
  setOpeningBalance: (data: any) => Promise<void>;
  transferStock: (data: any) => Promise<any>;
  fetchStockChecks: () => Promise<StockCheckSession[]>;
  createStockCheckSession: (data: { warehouse_id: 'wh_main' | 'wh_shop'; product_ids?: string[]; notes?: string }) => Promise<StockCheckSession>;
  updateStockCheckSession: (id: string, data: { counts?: { product_id: string; counted_qty: number | null; reason?: string }[]; notes?: string }) => Promise<StockCheckSession>;
  finalizeStockCheckSession: (id: string) => Promise<StockCheckSession>;
  cancelStockCheckSession: (id: string) => Promise<StockCheckSession>;
  packOrder: (orderId: string, options?: { package_weight_grams?: number; box_size?: string; qa_notes?: string }) => Promise<Order>;
  // Packing \u2192 Steadfast booking \u2192 thermal label \u2192 verify \u2192 dispatch workflow
  bookCourier: (orderId: string, trackingCode?: string, actualCharge?: number) => Promise<Order>;
  bulkBookCourier: (
    orderIds: string[],
    note?: string
  ) => Promise<{
    total_requested: number;
    booked_count: number;
    already_booked_count: number;
    failed_count: number;
    results: any[];
    orders: Order[];
  }>;
  retryCourierBooking: (orderId: string) => Promise<Order>;
  retryAllCourierBookings: () => Promise<{ succeeded: number; failed: number; errors: string[]; queue: CourierRetryEntry[] }>;
  manualBookCourier: (
    orderId: string,
    payload: {
      consignment_id: string;
      tracking_code: string;
      actual_charge?: number;
      notes?: string;
    }
  ) => Promise<Order>;
  recordLabelPrinted: (orderId: string) => Promise<Order>;
  verifyTrackingBarcode: (orderId: string, scannedBarcode: string) => Promise<Order>;
  dispatchOrder: (orderId: string) => Promise<Order>;
  deliverOrder: (
    orderId: string,
    data?: {
      collect_amount?: number;
      payment_method?: string;
      payment_account_id?: string;
      transaction_ref?: string;
      notes?: string;
    }
  ) => Promise<Order>;
  createOrderFinancialAdjustment: (
    orderId: string,
    data: {
      adjustment_type: OrderFinancialAdjustment['adjustment_type'];
      direction: 'increase_profit' | 'decrease_profit';
      amount: number;
      offset_account_id?: string;
      reason: string;
    }
  ) => Promise<{ adjustment: OrderFinancialAdjustment; order: Order; journal_entry: JournalEntry }>;
  fetchCustomerRfm: (
    customerId: string
  ) => Promise<{ customer: Customer; rfm: CustomerRfmBreakdown; recent_orders: Order[] }>;
  fetchCourierProviders: () => Promise<CourierProviderDescriptor[]>;
  toggleCourierProvider: (providerId: CourierProviderId, enabled: boolean) => Promise<any>;
  fetchCourierPricingAgreements: (provider?: string) => Promise<CourierPricingAgreement[]>;
  createCourierPricingAgreement: (data: any) => Promise<CourierPricingAgreement>;
  updateCourierPricingAgreement: (id: string, data: any) => Promise<CourierPricingAgreement>;
  cancelOrder: (orderId: string, reason: string, refundAccountId?: string) => Promise<Order>;
  syncCourierStatus: (bookingId: string, newStatus: CourierBookingStatus, actualChargeOverride?: number, notes?: string) => Promise<CourierBooking>;
  refreshCourierBookingStatus: (bookingId: string, force?: boolean) => Promise<{ booking: CourierBooking; updated: boolean; status_result?: any }>;
  reconcileCourierPayout: (bookingId: string, actualPayout?: number, paymentAccountId?: string, notes?: string) => Promise<CourierBooking>;
  updateCourierActualChargeManual: (bookingId: string, actualCharge: number, notes?: string) => Promise<CourierBooking>;
  resolveCourierChargeConflict: (bookingId: string, resolution: 'accept_api' | 'keep_manual', notes?: string) => Promise<CourierBooking>;
  updateReturnCourierFeeManual: (returnId: string, feeLoss: number, notes?: string) => Promise<CustomerReturn>;
  calculateCourierCharge: (address: string, weightGrams?: number) => Promise<{ zone: string; actualFee: number }>;
  syncAllCourierBookings: () => Promise<any>;
  fetchCourierHealth: (refreshBalance?: boolean) => Promise<any>;
  fetchCourierReturnRequests: () => Promise<CourierReturnRequest[]>;
  createCourierReturnRequest: (data: {
    consignment_id?: string | number;
    invoice?: string;
    tracking_code?: string;
    reason?: string;
  }) => Promise<CourierReturnRequest>;
  syncCourierReturnRequests: () => Promise<{ synced_count: number; items: CourierReturnRequest[] }>;
  fetchCourierPayments: () => Promise<any>;
  simulateCourierWebhook: (data: any) => Promise<any>;
  updateCourierApiConfig: (data: any) => Promise<any>;
  testCourierApiConnection: () => Promise<any>;
  processCustomerReturn: (data: any) => Promise<CustomerReturn>;
  reconcileDailyCashRegister: (data: any) => Promise<DailyCashRegisterLog>;
  fetchCashierClosings: (filters?: any) => Promise<void>;
  fetchActiveCashierClosing: (cashierId?: string) => Promise<CashierDailyClosing | null>;
  startCashierBusinessDay: (data: { opening_float?: number; business_date?: string; cashier_id?: string; cashier_name?: string }) => Promise<CashierDailyClosing>;
  addCashierCashExpense: (closingId: string, expenseData: { category?: string; description: string; amount: number; receipt_reference?: string }) => Promise<CashierDailyClosing>;
  submitCashierDailyClosing: (closingId: string, data: { actual_cash: number; denominations?: any; closing_notes?: string }) => Promise<CashierDailyClosing>;
  reviewCashierDailyClosing: (closingId: string, data: { action: 'approve' | 'reject'; review_notes?: string }) => Promise<CashierDailyClosing>;
  recordExpense: (data: any) => Promise<ExpenseRecord>;
  voidExpense: (id: string, reason: string) => Promise<ExpenseRecord>;
  createEmployee: (data: any) => Promise<Employee>;
  updateEmployee: (id: string, data: any) => Promise<Employee>;
  processPayroll: (data: any) => Promise<PayrollRecord>;
  createApprovalRequest: (data: any) => Promise<ApprovalRequest>;
  reviewApprovalRequest: (id: string, decision: 'approved' | 'rejected', notes?: string) => Promise<ApprovalRequest>;
  recordCompetitorPrice: (data: any) => Promise<CompetitorPriceRecord>;
  deleteCompetitorPrice: (id: string) => Promise<void>;
  savePricingRule: (data: any) => Promise<PricingRule>;
  createPricingCampaign: (data: any) => Promise<PricingCampaign>;
  togglePricingCampaign: (id: string, active: boolean) => Promise<PricingCampaign>;
  applyRepricing: (
    productIdOrParams:
      | string
      | {
          product_id: string;
          new_selling_price?: number;
          new_wholesale_price?: number;
          wholesale_type?: 'same_as_retail' | 'separate';
          avg_cost?: number;
          purchase_cost?: number;
          landing_cost?: number;
          vat_tax?: number;
          reason: string;
          is_manual?: boolean;
        },
    newPrice?: number,
    reason?: string
  ) => Promise<Product>;
  generate2FASetup: (userId: string) => Promise<{ secret: string; qr_code_uri: string; backup_codes: string[] }>;
  verifyAndEnable2FA: (data: any) => Promise<User>;
  disable2FA: (userId: string) => Promise<User>;
  createBackup: () => Promise<BackupSnapshot>;
  downloadBackup: (id: string) => Promise<void>;
  restoreBackup: (snapshotData: any) => Promise<any>;
  updateSecuritySettings: (data: Partial<SecuritySettings>) => Promise<SecuritySettings>;
  fetchSystemHealth: () => Promise<SystemHealthStatus>;
  fetchPnlReport: (startDate?: string, endDate?: string) => Promise<ProfitLossReport>;
  fetchBalanceSheetReport: (asOfDate?: string) => Promise<BalanceSheetReport>;
  fetchTrialBalanceReport: (startDate?: string, endDate?: string, asOfDate?: string) => Promise<TrialBalanceReport>;
  fetchPaymentAccountsReport: (filters?: any) => Promise<PaymentAccountsReportData>;
  fetchDailyBusinessControlReport: (filters?: any) => Promise<DailyBusinessControlReportData>;
  fetchFinancialCrossCheck: () => Promise<FinancialCrossCheckReport>;
  postMovement: (data: any) => Promise<any>;
  postJournalEntry: (data: any) => Promise<any>;
  reverseJournalEntry: (id: string, reason: string) => Promise<JournalEntry>;
  createProduct: (data: any) => Promise<Product>;
  updateProduct: (id: string, data: any) => Promise<Product>;
  deleteProduct: (id: string, reason: string) => Promise<void>;
  importBulkCsv: (rows: any[]) => Promise<number>;
  createSupplier: (data: any) => Promise<Supplier>;
  updateSupplier: (id: string, data: any) => Promise<Supplier>;
  recordSupplierPayment: (supplierId: string, data: any) => Promise<SupplierPayment>;
  fetchSupplierStatement: (supplierId: string) => Promise<any>;
  createPurchaseOrder: (data: any) => Promise<PurchaseOrder>;
  updatePurchaseOrderStatus: (id: string, status: string) => Promise<PurchaseOrder>;
  receivePurchaseOrderItems: (id: string, data: any) => Promise<PurchaseOrder>;
  createPurchaseReturn: (data: any) => Promise<PurchaseReturn>;
  fetchMembershipDashboard: () => Promise<MembershipDashboardResponse | null>;
  enrollCustomerMembership: (data: {
    customer_id?: string;
    name?: string;
    phone?: string;
    birthday_month?: number;
    notes?: string;
    welcome_bonus_points?: number;
  }) => Promise<Customer>;
  updateMemberProfile: (
    customerId: string,
    data: { birthday_month?: number | null; membership_notes?: string; membership_enrolled?: boolean }
  ) => Promise<Customer>;
  adjustMemberPoints: (data: {
    customer_id: string;
    points_delta: number;
    type?: 'bonus' | 'adjust' | 'expire';
    note: string;
  }) => Promise<MembershipPointTransaction>;
  updateMembershipSettings: (data: Partial<MembershipSettings>) => Promise<MembershipSettings>;
  updateSettings: (data: Partial<CompanySettings>) => Promise<void>;
  createPackagingMaterial: (data: any) => Promise<PackagingMaterial>;
  updatePackagingMaterial: (id: string, data: any, actor_id?: string, actor_name?: string) => Promise<void>;
  receivePackagingStock: (material_id: string, quantity: number, unit_cost: number, reference_note?: string, actor_id?: string, actor_name?: string) => Promise<void>;
  createPackagingPurchase: (data: any) => Promise<any>;
  updatePackagingPurchase: (id: string, data: any) => Promise<any>;
  voidPackagingPurchase: (id: string, reason: string) => Promise<any>;
  listPackagingPurchases: (filters?: any) => Promise<any[]>;
  recordPackagingCount: (data: any) => Promise<any>;
  voidPackagingCount: (id: string, reason: string) => Promise<any>;
  createPackagingAdjustment: (data: any) => Promise<any>;
  reversePackagingMovement: (id: string) => Promise<any>;
  convertPackaging: (material_id: string, kg: number, queryParams?: any) => Promise<any>;
  fetchPackagingReport: (month: string) => Promise<any>;
  closePackagingMonth: (month: string) => Promise<any>;
  fetchPackagingBuyList: (cover_days?: number) => Promise<any[]>;
  fetchPackagingRules: () => Promise<any[]>;
  createPackagingRule: (data: any) => Promise<any>;
  updatePackagingRule: (id: string, data: any) => Promise<any>;
  deletePackagingRule: (id: string) => Promise<void>;
  fetchPackagingSettings: () => Promise<any>;
  updatePackagingSettings: (data: any) => Promise<any>;
  markNotificationsRead: () => Promise<void>;
  refreshAll: () => Promise<void>;
  recordOrderPayment: (orderId: string, data: {
    amount: number;
    method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
    payment_account_id: string;
    transaction_ref?: string;
    notes?: string;
  }) => Promise<Order>;
  deleteOrder: (orderId: string) => Promise<void>;
  bulkDeleteOrders: (orderIds: string[]) => Promise<void>;
}




const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, firebaseUser, firebaseAuthReady, users, sessionToken } = useAuth();
  const cloudSyncBootstrappedRef = useRef<boolean>(false);
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cloudSyncRevision, setCloudSyncRevision] = useState<number>(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [courierBookings, setCourierBookings] = useState<CourierBooking[]>([]);
  const [courierRetryQueue, setCourierRetryQueue] = useState<CourierRetryEntry[]>([]);
  const [reconciliationSummary, setReconciliationSummary] = useState<ReconciliationSummary | null>(null);
  const [courierWebhookLogs, setCourierWebhookLogs] = useState<CourierWebhookLog[]>([]);
  const [courierApiConfig, setCourierApiConfig] = useState<CourierApiConfig | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [customerReturns, setCustomerReturns] = useState<CustomerReturn[]>([]);
  const [returnsSummary, setReturnsSummary] = useState<any | null>(null);
  const [cashRegisterLogs, setCashRegisterLogs] = useState<DailyCashRegisterLog[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [payrollRecords, setPayrollRecords] = useState<PayrollRecord[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<ApprovalRequest[]>([]);
  const [approvalSummary, setApprovalSummary] = useState<any | null>(null);
  const [competitorPrices, setCompetitorPrices] = useState<CompetitorPriceRecord[]>([]);
  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [pricingCampaigns, setPricingCampaigns] = useState<PricingCampaign[]>([]);
  const [repricingSuggestions, setRepricingSuggestions] = useState<RepricingSuggestion[]>([]);
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealthStatus | null>(null);
  const [pnlReport, setPnlReport] = useState<ProfitLossReport | null>(null);
  const [balanceSheetReport, setBalanceSheetReport] = useState<BalanceSheetReport | null>(null);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [damagedStock, setDamagedStock] = useState<DamagedStockRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccount[]>([]);
  const [fundTransfers, setFundTransfers] = useState<FundTransferRecord[]>([]);
  const [manualAdjustments, setManualAdjustments] = useState<ManualAdjustmentRecord[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockChecks, setStockChecks] = useState<StockCheckSession[]>([]);
  const [membershipDashboard, setMembershipDashboard] = useState<MembershipDashboardResponse | null>(null);
  const [packagingMaterials, setPackagingMaterials] = useState<PackagingMaterial[]>([]);
  const [packagingMovements, setPackagingMovements] = useState<PackagingStockMovement[]>([]);
  const [cashierClosings, setCashierClosings] = useState<CashierDailyClosing[]>([]);
  const [activeCashierClosing, setActiveCashierClosing] = useState<CashierDailyClosing | null>(null);
  const [unclosedCashierDays, setUnclosedCashierDays] = useState<CashierDailyClosing[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [walkInDrafts, setWalkInDrafts] = useState<WalkInDraft[]>([]);
  const [messengerDrafts, setMessengerDrafts] = useState<MessengerOrderDraft[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);
  const [navState, setNavState] = useState<{ activePath: string; history: string[] }>({
    activePath: '/dashboard',
    history: [],
  });
  const activePath = navState.activePath;
  const previousPath = navState.history.length > 0 ? navState.history[navState.history.length - 1] : null;
  const [focusedProductId, setFocusedProductId] = useState<string | null>(null);
  const [focusedPricingProductId, setFocusedPricingProductId] = useState<string | null>(null);
  const setActivePath = useCallback((nextPath: string) => {
    if (!nextPath) return;
    setNavState(prev => {
      if (nextPath === prev.activePath) return prev;
      return {
        activePath: nextPath,
        history: [...prev.history.slice(-24), prev.activePath],
      };
    });
  }, []);
  const focusProductInCatalog = useCallback((productId: string) => {
    if (!productId) return;
    setFocusedProductId(productId);
    setActivePath('/inventory/products');
  }, [setActivePath]);
  const clearFocusedProduct = useCallback(() => {
    setFocusedProductId(null);
  }, []);
  const focusProductInPricing = useCallback((productId: string) => {
    if (!productId) return;
    setFocusedPricingProductId(productId);
    setActivePath('/pricing/engine');
  }, [setActivePath]);
  const clearFocusedPricingProduct = useCallback(() => {
    setFocusedPricingProductId(null);
  }, []);
  const goBack = useCallback(() => {
    setNavState(prev => {
      if (prev.history.length === 0) {
        const fallback =
          prev.activePath.includes('daily-closing') || prev.activePath.includes('cashier-closing')
            ? '/orders/walk-in'
            : '/dashboard';
        return { activePath: fallback, history: [] };
      }
      const target = prev.history[prev.history.length - 1];
      return {
        activePath: target,
        history: prev.history.slice(0, -1),
      };
    });
  }, []);
  const [workstationConfig, setWorkstationConfigState] = useState<WorkstationConfig>(() =>
    getWorkstationConfig()
  );
  const isCashCounterWorkstation = isCashCounterWorkstationConfig(workstationConfig);
  const isPosWorkspaceMode =
    resolveNavPath(activePath.split('?')[0]) === '/orders/walk-in';

  const updateWorkstationConfig = useCallback((role: WorkstationRole, name?: string) => {
    const next = setWorkstationConfig({ role, name });
    setWorkstationConfigState(next);
    return next;
  }, []);

  useEffect(() => {
    const syncFromStorage = () => {
      setWorkstationConfigState(getWorkstationConfig());
    };
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === WORKSTATION_STORAGE_KEY) {
        syncFromStorage();
      }
    };
    window.addEventListener(WORKSTATION_CHANGED_EVENT, syncFromStorage);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WORKSTATION_CHANGED_EVENT, syncFromStorage);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const isMobileViewport = () =>
    typeof window !== 'undefined' && window.innerWidth < 768;

  const [sidebarOpen, setSidebarOpenState] = useState<boolean>(() => {
    if (isMobileViewport()) return false;
    try {
      const saved = localStorage.getItem('mirage_sidebar_open');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const isPosWorkspaceRef = useRef<boolean>(isPosWorkspaceMode);
  isPosWorkspaceRef.current = isPosWorkspaceMode;

  const setSidebarOpen = useCallback((action: boolean | ((prev: boolean) => boolean)) => {
    setSidebarOpenState(prev => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (!isPosWorkspaceRef.current && !isMobileViewport()) {
        try {
          localStorage.setItem('mirage_sidebar_open', JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpenState(prev => {
      const next = !prev;
      if (!isPosWorkspaceRef.current && !isMobileViewport()) {
        try {
          localStorage.setItem('mirage_sidebar_open', JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const handleViewportChange = (matchesMobile: boolean) => {
      if (matchesMobile) {
        setSidebarOpenState(false);
      } else if (!isPosWorkspaceRef.current) {
        try {
          const saved = localStorage.getItem('mirage_sidebar_open');
          setSidebarOpenState(saved !== null ? JSON.parse(saved) : true);
        } catch {
          setSidebarOpenState(true);
        }
      }
    };
    const onMediaChange = (e: MediaQueryListEvent) => handleViewportChange(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMediaChange);
      return () => mq.removeEventListener('change', onMediaChange);
    }
    mq.addListener?.(onMediaChange);
    return () => mq.removeListener?.(onMediaChange);
  }, []);

  const prevActivePathRef = useRef<string>(activePath);
  const prevPosWorkspaceRef = useRef<boolean>(isPosWorkspaceMode);
  useEffect(() => {
    const prev = prevActivePathRef.current;
    prevActivePathRef.current = activePath;
    if (activePath.startsWith('/packing') && !prev.startsWith('/packing')) {
      setSidebarOpen(false);
    }

    const wasPosWorkspace = prevPosWorkspaceRef.current;
    prevPosWorkspaceRef.current = isPosWorkspaceMode;
    if (isPosWorkspaceMode && !wasPosWorkspace) {
      setSidebarOpenState(false);
    } else if (!isPosWorkspaceMode && wasPosWorkspace) {
      if (isMobileViewport()) {
        setSidebarOpenState(false);
      } else {
        try {
          const saved = localStorage.getItem('mirage_sidebar_open');
          setSidebarOpenState(saved !== null ? JSON.parse(saved) : true);
        } catch {
          setSidebarOpenState(true);
        }
      }
    }
  }, [activePath, isPosWorkspaceMode, setSidebarOpen]);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('mirage_session_token') : null);
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }, [sessionToken]);

  const authFetch = useCallback(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const authHeaders = getAuthHeaders();
    const mergedHeaders = {
      ...authHeaders,
      ...(init?.headers || {}),
    };
    return apiFetch(input, { ...init, headers: mergedHeaders });
  }, [getAuthHeaders]);

  const fetchAllData = useCallback(async () => {
    if (!sessionToken || !currentUser?.id) {
      setIsLoading(false);
      setIsInitialized(true);
      return;
    }
    try {
      const authH = getAuthHeaders();
      const safeFetch = (url: string) =>
        apiFetch(url, { headers: authH })
          .then(r => tryParseJsonResponse(r))
          .catch(() => null);

      const [
        prodsRes,
        ordersRes,
        custsRes,
        bookingsRes,
        reconRes,
        webhookLogsRes,
        courierConfigRes,
        suppsRes,
        posRes,
        returnsRes,
        custReturnsRes,
        returnsSumRes,
        cashRegRes,
        expRes,
        empRes,
        payrollRes,
        approvalsRes,
        rulesRes,
        competitorsRes,
        campaignsRes,
        suggestionsRes,
        backupsRes,
        secSettingsRes,
        healthRes,
        pnlRes,
        bsRes,
        movsRes,
        accsRes,
        jeRes,
        audRes,
        setRes,
        notifRes,
        whRes,
        pkgMatsRes,
        pkgMovRes,
        batchesRes,
        damagedRes,
        closingsRes,
        activeClosingRes,
        pmtAccsRes,
        transfersRes,
        manAdjRes,
        walkInDraftsRes,
        messengerDraftsRes,
        retryQueueRes,
        stockChecksRes,
        membershipRes,
      ] = await Promise.all([
        safeFetch('/api/products'),
        safeFetch('/api/orders'),
        safeFetch('/api/customers'),
        safeFetch('/api/courier/bookings'),
        safeFetch('/api/accounting/reconciliation'),
        safeFetch('/api/courier/webhooks/logs'),
        safeFetch('/api/courier/config'),
        safeFetch('/api/suppliers'),
        safeFetch('/api/purchasing/orders'),
        safeFetch('/api/purchasing/returns'),
        safeFetch('/api/returns'),
        safeFetch('/api/returns/summary'),
        safeFetch('/api/accounting/cash-register'),
        safeFetch('/api/accounting/expenses'),
        safeFetch('/api/employees'),
        safeFetch('/api/accounting/payroll'),
        safeFetch('/api/approvals'),
        safeFetch('/api/pricing/rules'),
        safeFetch('/api/pricing/competitors'),
        safeFetch('/api/pricing/campaigns'),
        safeFetch('/api/pricing/suggestions'),
        safeFetch('/api/backups'),
        safeFetch('/api/security/settings'),
        safeFetch('/api/system/health'),
        safeFetch('/api/accounting/reports/pnl'),
        safeFetch('/api/accounting/reports/balance-sheet'),
        safeFetch('/api/inventory/ledger'),
        safeFetch('/api/accounting/accounts'),
        safeFetch('/api/accounting/journal'),
        safeFetch('/api/audit-log'),
        safeFetch('/api/settings'),
        safeFetch('/api/notifications'),
        safeFetch('/api/warehouses'),
        safeFetch('/api/packaging/materials'),
        safeFetch('/api/packaging/movements'),
        safeFetch('/api/inventory/batches'),
        safeFetch('/api/inventory/damaged-stock'),
        safeFetch('/api/cashier-closings'),
        safeFetch('/api/cashier-closings/active'),
        safeFetch('/api/accounting/payment-accounts'),
        safeFetch('/api/accounting/transfers'),
        safeFetch('/api/accounting/manual-adjustments'),
        safeFetch('/api/pos/drafts'),
        safeFetch('/api/orders/messenger-drafts'),
        safeFetch('/api/courier/retry-queue'),
        safeFetch('/api/inventory/stock-checks'),
        safeFetch('/api/membership'),
      ]);

      setProducts(Array.isArray(prodsRes) ? prodsRes : []);
      setOrders(Array.isArray(ordersRes) ? ordersRes : []);
      setCustomers(Array.isArray(custsRes) ? custsRes : []);
      setCourierBookings(Array.isArray(bookingsRes) ? bookingsRes : []);
      if (reconRes && typeof reconRes === 'object' && reconRes.summary) {
        setReconciliationSummary(reconRes.summary);
      }
      setCourierWebhookLogs(Array.isArray(webhookLogsRes) ? webhookLogsRes : []);
      setCourierApiConfig(courierConfigRes && !courierConfigRes.error ? courierConfigRes : null);
      setSuppliers(Array.isArray(suppsRes) ? suppsRes : []);
      setPurchaseOrders(Array.isArray(posRes) ? posRes : []);
      setPurchaseReturns(Array.isArray(returnsRes) ? returnsRes : []);
      setCustomerReturns(Array.isArray(custReturnsRes) ? custReturnsRes : []);
      setReturnsSummary(returnsSumRes && !returnsSumRes.error ? returnsSumRes : null);
      setCashRegisterLogs(Array.isArray(cashRegRes) ? cashRegRes : []);
      setExpenses(Array.isArray(expRes) ? expRes : []);
      setEmployees(Array.isArray(empRes) ? empRes : []);
      setPayrollRecords(Array.isArray(payrollRes) ? payrollRes : []);
      if (approvalsRes && typeof approvalsRes === 'object' && !approvalsRes.error) {
        setApprovalRequests(Array.isArray(approvalsRes.requests) ? approvalsRes.requests : []);
        setApprovalSummary(approvalsRes.summary || null);
      }
      setPricingRules(Array.isArray(rulesRes) ? rulesRes : []);
      setCompetitorPrices(Array.isArray(competitorsRes) ? competitorsRes : []);
      setPricingCampaigns(Array.isArray(campaignsRes) ? campaignsRes : []);
      setRepricingSuggestions(Array.isArray(suggestionsRes) ? suggestionsRes : []);
      setBackups(Array.isArray(backupsRes) ? backupsRes : []);
      setSecuritySettings(secSettingsRes && !secSettingsRes.error ? secSettingsRes : null);
      setSystemHealth(healthRes && !healthRes.error ? healthRes : null);
      setPnlReport(pnlRes && !pnlRes.error ? pnlRes : null);
      setBalanceSheetReport(bsRes && !bsRes.error ? bsRes : null);
      setStockMovements(Array.isArray(movsRes) ? movsRes : []);
      setAccounts(Array.isArray(accsRes) ? accsRes : []);
      setJournalEntries(Array.isArray(jeRes) ? jeRes : []);
      setAuditLogs(Array.isArray(audRes) ? audRes : []);
      setSettings(setRes && !setRes.error ? setRes : null);
      setNotifications(Array.isArray(notifRes) ? notifRes : []);
      setWarehouses(Array.isArray(whRes) ? whRes : []);
      setPackagingMaterials(Array.isArray(pkgMatsRes) ? pkgMatsRes : []);
      setPackagingMovements(Array.isArray(pkgMovRes) ? pkgMovRes : []);
      setBatches(Array.isArray(batchesRes) ? batchesRes : []);
      setDamagedStock(Array.isArray(damagedRes) ? damagedRes : []);
      setCashierClosings(Array.isArray(closingsRes) ? closingsRes : []);
      if (activeClosingRes && typeof activeClosingRes === 'object') {
        setActiveCashierClosing(activeClosingRes.active || null);
        setUnclosedCashierDays(Array.isArray(activeClosingRes.unclosedDays) ? activeClosingRes.unclosedDays : []);
      }
      setPaymentAccounts(Array.isArray(pmtAccsRes) ? pmtAccsRes : []);
      setFundTransfers(Array.isArray(transfersRes) ? transfersRes : []);
      setManualAdjustments(Array.isArray(manAdjRes) ? manAdjRes : []);
      setWalkInDrafts(Array.isArray(walkInDraftsRes) ? walkInDraftsRes : []);
      setMessengerDrafts(Array.isArray(messengerDraftsRes) ? messengerDraftsRes : []);
      setCourierRetryQueue(Array.isArray(retryQueueRes) ? retryQueueRes : []);
      setStockChecks(Array.isArray(stockChecksRes) ? stockChecksRes : []);
      setMembershipDashboard(membershipRes && !membershipRes.error ? membershipRes : null);
    } catch (err) {
      console.error('Failed to fetch app data:', err);
    } finally {
      setIsLoading(false);
      setIsInitialized(true);
    }
  }, [getAuthHeaders, sessionToken, currentUser?.id]);




  useEffect(() => {
    if (sessionToken && currentUser?.id) {
      fetchAllData();
    } else {
      cloudSyncBootstrappedRef.current = false;
      setIsLoading(false);
      setIsInitialized(true);
    }
  }, [fetchAllData, sessionToken, currentUser?.id]);

  // Automatic silent Firestore persistence when authenticated via Firebase (Owner)
  useEffect(() => {
    if (
      !firebaseAuthReady ||
      !firebaseUser?.emailVerified ||
      !sessionToken ||
      !currentUser?.id ||
      currentUser.tier !== 1 ||
      !isInitialized
    ) {
      return;
    }

    let cancelled = false;
    const authH = getAuthHeaders();

    const runCloudSync = async () => {
      try {
        const stateRes = await apiFetch('/api/cloud-sync/state', { headers: authH });
        if (!stateRes.ok || cancelled) return;
        const localState = await stateRes.json();

        if (!cloudSyncBootstrappedRef.current) {
          cloudSyncBootstrappedRef.current = true;
          const cloudState = await loadErpStateFromFirestore(firebaseUser);
          if (cloudState && !cancelled) {
            const localInv = Number(localState?.counters?.nextInvoiceNumber || 0);
            const cloudInv = Number(cloudState?.counters?.nextInvoiceNumber || 0);
            const localOrders = Array.isArray(localState?.maps?.orders) ? localState.maps.orders.length : 0;
            const cloudOrders = Array.isArray(cloudState?.maps?.orders) ? cloudState.maps.orders.length : 0;
            if (cloudInv > localInv || cloudOrders > localOrders) {
              const restoreRes = await apiFetch('/api/cloud-sync/state', {
                method: 'POST',
                headers: { ...authH, 'Content-Type': 'application/json' },
                body: JSON.stringify({ state: cloudState }),
              });
              if (restoreRes.ok && !cancelled) {
                await fetchAllData();
                return;
              }
            }
          }
        }

        if (!cancelled) {
          await syncErpStateToFirestore(firebaseUser, localState);
        }
      } catch (err) {
        console.warn('Firestore background sync deferred:', err);
      }
    };

    if (cloudSyncTimerRef.current) {
      clearTimeout(cloudSyncTimerRef.current);
    }
    cloudSyncTimerRef.current = setTimeout(() => {
      void runCloudSync();
    }, 1500);

    return () => {
      cancelled = true;
      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
      }
    };
  }, [
    firebaseAuthReady,
    firebaseUser,
    sessionToken,
    currentUser?.id,
    currentUser?.tier,
    isInitialized,
    orders.length,
    products.length,
    customers.length,
    expenses.length,
    journalEntries.length,
    cloudSyncRevision,
    getAuthHeaders,
    fetchAllData,
  ]);

  useEffect(() => {
    if (!sessionToken || !currentUser?.id) {
      return;
    }

    let isDisposed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectSse = async () => {
      if (isDisposed) return;
      try {
        const ticketRes = await authFetch('/api/events/ticket', { method: 'POST' });
        if (!ticketRes.ok || isDisposed) return;
        const { ticket } = await ticketRes.json();
        if (!ticket || isDisposed) return;

        eventSource = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
        eventSource.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data);
            if (parsed.type === 'order_created') {
              if (parsed.data?.fulfillment_method === 'instant_delivery') {
                sound.playInstantOrderAlert();
              } else {
                sound.playNewOrderAlert();
              }
              fetchAllData();
            } else if (
              parsed.type === 'order_updated' ||
              parsed.type === 'orders_bulk_updated' ||
              parsed.type === 'order_cancelled' ||
              parsed.type === 'courier_booked' ||
              parsed.type === 'order_packed' ||
              parsed.type === 'order_dispatched' ||
              parsed.type === 'price_updated' ||
              parsed.type === 'walkin_draft_updated' ||
              parsed.type === 'messenger_draft_updated' ||
              parsed.type === 'membership_updated'
            ) {
              // Refresh so orders, badges, holds, and verification state stay current without extra sound alerts.
              fetchAllData();
            }
          } catch {
            // ignore parse errors
          }
        };
        eventSource.onerror = () => {
          if (eventSource) {
            eventSource.close();
            eventSource = null;
          }
          if (!isDisposed && !reconnectTimer) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              connectSse();
            }, 5000);
          }
        };
      } catch {
        // ignore and rely on polling fallback
      }
    };

    connectSse();

    // Polling interval fallback (Section 4: 10-15 seconds)
    const interval = setInterval(() => {
      fetchAllData();
    }, 12000);

    const handleFocus = () => fetchAllData();
    window.addEventListener('focus', handleFocus);

    return () => {
      isDisposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSource) eventSource.close();
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchAllData, sessionToken, currentUser?.id]);

  const parseMessenger = async (rawText: string) => {
    const res = await authFetch('/api/orders/parse-messenger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw_text: rawText }),
    });
    return parseJsonResponse(res, 'Failed to parse text');
  };

  const createOrder = async (data: any): Promise<Order> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/orders/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const created = await parseJsonResponse<Order>(res, 'Failed to create order');
    await fetchAllData();
    return created;
  };

  const checkDuplicateOrders = async (payload: {
    customer_phone?: string;
    items?: { product_id: string; quantity?: number }[];
    parcel_id?: string;
    exclude_order_id?: string;
    window_hours?: number;
  }): Promise<DuplicateOrderMatch[]> => {
    const res = await authFetch('/api/orders/check-duplicate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonResponse<{ matches: DuplicateOrderMatch[] }>(
      res,
      'Failed to check duplicate orders'
    );
    return Array.isArray(data?.matches) ? data.matches : [];
  };

  const acknowledgeInstantOrder = async (orderId: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/acknowledge-instant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const updated = await parseJsonResponse<Order>(res, 'Failed to acknowledge instant order');
    await fetchAllData();
    return updated;
  };

  const editOrder = async (orderId: string, data: any): Promise<Order> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/orders/${orderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const updated = await parseJsonResponse<Order>(res, 'Failed to edit order');
    await fetchAllData();
    return updated;
  };

  const movePreOrderToToday = async (orderId: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/move-to-today`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const updated = await parseJsonResponse<Order>(res, 'Failed to move order to Today');
    await fetchAllData();
    return updated;
  };

  const bulkMovePreOrdersToToday = async (orderIds: string[]): Promise<{ moved_count: number; failed_count: number; errors: string[] }> => {
    const res = await authFetch('/api/orders/bulk-move-to-today', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_ids: orderIds }),
    });
    const result = await parseJsonResponse<{ moved_count: number; failed_count: number; errors: string[] }>(
      res,
      'Failed to move pre-orders to Today'
    );
    await fetchAllData();
    return result;
  };

  const cancelOrder = async (orderId: string, reason: string, refundAccountId?: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, refund_account_id: refundAccountId || undefined }),
    });
    const updated = await parseJsonResponse<Order>(res, 'Failed to cancel order');
    await fetchAllData();
    return updated;
  };

  const deliverOrder = async (
    orderId: string,
    data?: {
      collect_amount?: number;
      payment_method?: string;
      payment_account_id?: string;
      transaction_ref?: string;
      notes?: string;
    }
  ): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data || {}),
    });
    const updated = await parseJsonResponse<Order>(res, 'Failed to mark order as delivered');
    await fetchAllData();
    return updated;
  };

  const createOrderFinancialAdjustment = async (
    orderId: string,
    data: {
      adjustment_type: OrderFinancialAdjustment['adjustment_type'];
      direction: 'increase_profit' | 'decrease_profit';
      amount: number;
      offset_account_id?: string;
      reason: string;
    }
  ): Promise<{ adjustment: OrderFinancialAdjustment; order: Order; journal_entry: JournalEntry }> => {
    const res = await authFetch(`/api/orders/${orderId}/financial-adjustments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await parseJsonResponse<{
      adjustment: OrderFinancialAdjustment;
      order: Order;
      journal_entry: JournalEntry;
    }>(res, 'Failed to post order financial adjustment');
    await fetchAllData();
    return result;
  };

  const fetchCustomerRfm = async (
    customerId: string
  ): Promise<{ customer: Customer; rfm: CustomerRfmBreakdown; recent_orders: Order[] }> => {
    const res = await authFetch(`/api/customers/${encodeURIComponent(customerId)}/rfm`);
    return parseJsonResponse(res, 'Failed to load customer RFM profile');
  };

  const fetchCourierProviders = async (): Promise<CourierProviderDescriptor[]> => {
    const res = await authFetch('/api/courier/providers');
    return parseJsonResponse(res, 'Failed to fetch courier providers');
  };

  const fetchCourierPricingAgreements = async (provider?: string): Promise<CourierPricingAgreement[]> => {
    const qs = provider ? `?provider=${encodeURIComponent(provider)}` : '';
    const res = await authFetch(`/api/courier/pricing-agreements${qs}`);
    return parseJsonResponse(res, 'Failed to fetch pricing agreements');
  };

  const createCourierPricingAgreement = async (data: any): Promise<CourierPricingAgreement> => {
    const res = await authFetch('/api/courier/pricing-agreements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const created = await parseJsonResponse<CourierPricingAgreement>(res, 'Failed to create tariff agreement');
    return created;
  };

  const updateCourierPricingAgreement = async (id: string, data: any): Promise<CourierPricingAgreement> => {
    const res = await authFetch(`/api/courier/pricing-agreements/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const updated = await parseJsonResponse<CourierPricingAgreement>(res, 'Failed to update tariff agreement');
    return updated;
  };

  const saveMessengerDraft = async (data: any): Promise<MessengerOrderDraft> => {
    const res = await authFetch('/api/orders/messenger-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const draft = await parseJsonResponse<MessengerOrderDraft>(res, 'Failed to save draft');
    await fetchAllData();
    return draft;
  };

  const deleteMessengerDraft = async (draftId: string): Promise<void> => {
    const res = await authFetch(`/api/orders/messenger-drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
    await parseJsonResponse(res, 'Failed to delete draft');
    await fetchAllData();
  };

  const createWalkInDraft = async (data: any): Promise<WalkInDraft> => {
    const res = await authFetch('/api/pos/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save draft');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const sendWalkInDraftToCounter = async (draftId: string): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to send draft to counter');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const extendWalkInDraft = async (draftId: string): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to extend draft hold');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const reopenWalkInDraft = async (draftId: string): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/reopen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to reopen draft');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const cancelWalkInDraft = async (draftId: string): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to cancel draft');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const counterScanWalkInDraft = async (
    draftId: string,
    payload: { barcode?: string; product_id?: string; manual_verify?: boolean }
  ): Promise<{ draft: WalkInDraft; matched: boolean; mismatch?: any }> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/counter/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to verify item');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const counterRemoveWalkInDraftLine = async (
    draftId: string,
    productId: string,
    reason: WalkInDraftLineRemovalReason
  ): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/counter/remove-line`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: productId, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to remove line');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const counterAddWalkInDraftMismatch = async (
    draftId: string,
    mismatchId: string
  ): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/counter/mismatch-add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mismatch_id: mismatchId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to add mismatch item to draft');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const counterDismissWalkInDraftMismatch = async (
    draftId: string,
    mismatchId: string
  ): Promise<WalkInDraft> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/counter/mismatch-dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mismatch_id: mismatchId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to dismiss mismatch');
    }
    const draft: WalkInDraft = await res.json();
    await fetchAllData();
    return draft;
  };

  const completeWalkInDraft = async (
    draftId: string,
    data: any
  ): Promise<{ order: Order; draft: WalkInDraft }> => {
    const res = await authFetch(`/api/pos/drafts/${encodeURIComponent(draftId)}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to complete sale from draft');
    }
    const result: { order: Order; draft: WalkInDraft } = await res.json();
    await fetchAllData();
    return result;
  };

  const receiveStock = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/inventory/receive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await parseJsonResponse(res, 'Failed to receive stock');
    await fetchAllData();
    return result;
  };

  const setOpeningStock = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/inventory/opening-stock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await parseJsonResponse(res, 'Failed to set opening stock');
    await fetchAllData();
  };

  const setOpeningBalance = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/accounting/opening-balance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await parseJsonResponse(res, 'Failed to set opening balance');
    await fetchAllData();
  };

  const transferStock = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/inventory/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await parseJsonResponse(res, 'Failed to transfer stock');
    await fetchAllData();
    return result;
  };

  const fetchStockChecks = async (): Promise<StockCheckSession[]> => {
    const res = await authFetch('/api/inventory/stock-checks');
    const result = await parseJsonResponse(res, 'Failed to load stock checks');
    const list = Array.isArray(result) ? result : [];
    setStockChecks(list);
    return list;
  };

  const createStockCheckSession = async (data: {
    warehouse_id: 'wh_main' | 'wh_shop';
    product_ids?: string[];
    notes?: string;
  }): Promise<StockCheckSession> => {
    const res = await authFetch('/api/inventory/stock-checks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const created = await parseJsonResponse(res, 'Failed to create stock check session');
    await fetchAllData();
    return created;
  };

  const updateStockCheckSession = async (
    id: string,
    data: { counts?: { product_id: string; counted_qty: number | null; reason?: string }[]; notes?: string }
  ): Promise<StockCheckSession> => {
    const res = await authFetch(`/api/inventory/stock-checks/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const updated = await parseJsonResponse(res, 'Failed to save stock check progress');
    await fetchAllData();
    return updated;
  };

  const finalizeStockCheckSession = async (id: string): Promise<StockCheckSession> => {
    const res = await authFetch(`/api/inventory/stock-checks/${id}/finalize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const finalized = await parseJsonResponse(res, 'Failed to finalize stock check');
    await fetchAllData();
    return finalized;
  };

  const cancelStockCheckSession = async (id: string): Promise<StockCheckSession> => {
    const res = await authFetch(`/api/inventory/stock-checks/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const cancelled = await parseJsonResponse(res, 'Failed to cancel stock check');
    await fetchAllData();
    return cancelled;
  };

  const fetchMembershipDashboard = async (): Promise<MembershipDashboardResponse | null> => {
    const res = await authFetch('/api/membership');
    const data = await parseJsonResponse(res, 'Failed to load membership data');
    setMembershipDashboard(data);
    return data;
  };

  const enrollCustomerMembership = async (data: {
    customer_id?: string;
    name?: string;
    phone?: string;
    birthday_month?: number;
    notes?: string;
    welcome_bonus_points?: number;
  }): Promise<Customer> => {
    const res = await authFetch('/api/membership/enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const enrolled = await parseJsonResponse(res, 'Failed to enroll member');
    await fetchAllData();
    return enrolled;
  };

  const updateMemberProfile = async (
    customerId: string,
    data: { birthday_month?: number | null; membership_notes?: string; membership_enrolled?: boolean }
  ): Promise<Customer> => {
    const res = await authFetch(`/api/membership/members/${customerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const updated = await parseJsonResponse(res, 'Failed to update member profile');
    await fetchAllData();
    return updated;
  };

  const adjustMemberPoints = async (data: {
    customer_id: string;
    points_delta: number;
    type?: 'bonus' | 'adjust' | 'expire';
    note: string;
  }): Promise<MembershipPointTransaction> => {
    const res = await authFetch('/api/membership/points/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const tx = await parseJsonResponse(res, 'Failed to adjust member points');
    await fetchAllData();
    return tx;
  };

  const updateMembershipSettings = async (
    data: Partial<MembershipSettings>
  ): Promise<MembershipSettings> => {
    const res = await authFetch('/api/membership/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const updated = await parseJsonResponse(res, 'Failed to update membership settings');
    await fetchAllData();
    return updated;
  };

  const packOrder = async (
    orderId: string,
    options?: { package_weight_grams?: number; box_size?: string; qa_notes?: string }
  ): Promise<Order> => {
    const payload = {
      ...options,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/orders/${orderId}/pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to pack order');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const bookCourier = async (orderId: string, trackingCode?: string, actualCharge?: number): Promise<Order> => {
    const payload = {
      tracking_code: trackingCode,
      actual_charge: actualCharge,
      force_steadfast: true,
    };
    const res = await authFetch(`/api/orders/${orderId}/book-courier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (err?.retry_queued) {
        await fetchAllData();
      }
      throw new Error(err?.error || 'Failed to book order with Steadfast');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const bulkBookCourier = async (
    orderIds: string[],
    note?: string
  ): Promise<{
    total_requested: number;
    booked_count: number;
    already_booked_count: number;
    failed_count: number;
    results: any[];
    orders: Order[];
  }> => {
    const res = await authFetch('/api/orders/bulk-book-courier', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ order_ids: orderIds, provider: 'steadfast', note }),
    });
    const data = await parseJsonResponse<any>(res, 'Bulk Steadfast booking failed');
    await fetchAllData();
    return data;
  };

  const retryCourierBooking = async (orderId: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/retry-courier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      await fetchAllData();
      throw new Error(err?.error || 'Steadfast retry failed');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const retryAllCourierBookings = async (): Promise<{ succeeded: number; failed: number; errors: string[]; queue: CourierRetryEntry[] }> => {
    const res = await authFetch('/api/courier/retry-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      await fetchAllData();
      throw new Error(err?.error || 'Failed to retry queued bookings');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const manualBookCourier = async (
    orderId: string,
    payload: {
      consignment_id: string;
      tracking_code: string;
      actual_charge?: number;
      notes?: string;
    }
  ): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/manual-courier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to save manual Steadfast tracking');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const recordOrderPayment = async (
    orderId: string,
    data: {
      amount: number;
      method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
      payment_account_id: string;
      transaction_ref?: string;
      notes?: string;
    }
  ): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to record payment');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const recordLabelPrinted = async (orderId: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/label-printed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to record label print');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const verifyTrackingBarcode = async (orderId: string, scannedBarcode: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/verify-tracking`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scanned_barcode: scannedBarcode }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to verify tracking barcode');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const dispatchOrder = async (orderId: string): Promise<Order> => {
    const res = await authFetch(`/api/orders/${orderId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to dispatch order');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const calculateCourierCharge = async (address: string, weightGrams?: number): Promise<{ zone: string; actualFee: number }> => {
    const res = await authFetch('/api/courier/calculate-charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, weight_grams: weightGrams }),
    });
    if (!res.ok) {
      return { zone: 'inside_dhaka', actualFee: 60 };
    }
    return res.json();
  };

  const syncCourierStatus = async (
    bookingId: string,
    newStatus: CourierBookingStatus,
    actualChargeOverride?: number,
    notes?: string
  ): Promise<CourierBooking> => {
    const payload = {
      booking_id: bookingId,
      new_status: newStatus,
      actual_charge_override: actualChargeOverride,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
      notes,
    };
    const res = await authFetch('/api/courier/sync-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update courier status');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const reconcileCourierPayout = async (
    bookingId: string,
    actualPayout?: number,
    paymentAccountId?: string,
    notes?: string
  ): Promise<CourierBooking> => {
    const payload = {
      booking_id: bookingId,
      actual_payout: actualPayout,
      payment_account_id: paymentAccountId,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
      notes,
    };
    const res = await authFetch('/api/courier/reconcile-payout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to reconcile payout');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const updateCourierActualChargeManual = async (
    bookingId: string,
    actualCharge: number,
    notes?: string
  ): Promise<CourierBooking> => {
    const payload = {
      actual_charge: actualCharge,
      notes,
    };
    const res = await authFetch(`/api/courier/bookings/${bookingId}/update-actual-charge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update courier charge');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const resolveCourierChargeConflict = async (
    bookingId: string,
    resolution: 'accept_api' | 'keep_manual',
    notes?: string
  ): Promise<CourierBooking> => {
    const payload = {
      resolution,
      notes,
    };
    const res = await authFetch(`/api/courier/bookings/${bookingId}/resolve-conflict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to resolve courier charge conflict');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const updateReturnCourierFeeManual = async (
    returnId: string,
    feeLoss: number,
    notes?: string
  ): Promise<CustomerReturn> => {
    const payload = {
      courier_fee_loss: feeLoss,
      notes,
    };
    const res = await authFetch(`/api/returns/${returnId}/update-fee`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update return courier fee');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const postMovement = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/inventory/adjustment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await parseJsonResponse(res, 'Failed to post stock movement');
    await fetchAllData();
    return result;
  };

  const postJournalEntry = async (data: any) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/accounting/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to post journal entry');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const reverseJournalEntry = async (id: string, reason: string): Promise<JournalEntry> => {
    const res = await authFetch(`/api/accounting/journal/${id}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to reverse journal entry');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const fetchTrialBalanceReport = async (startDate?: string, endDate?: string, asOfDate?: string): Promise<TrialBalanceReport> => {
    const params = new URLSearchParams();
    if (startDate) params.set('start_date', startDate);
    if (endDate) params.set('end_date', endDate);
    if (asOfDate) params.set('as_of_date', asOfDate);
    const res = await authFetch(`/api/accounting/reports/trial-balance?${params.toString()}`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to fetch trial balance report');
    }
    return res.json();
  };

  const createProduct = async (data: any): Promise<Product> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create product');
    }
    const prod: Product = await res.json();
    await fetchAllData();
    setCloudSyncRevision(r => r + 1);
    return prod;
  };

  const updateProduct = async (id: string, data: any): Promise<Product> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update product');
    }
    const prod: Product = await res.json();
    await fetchAllData();
    setCloudSyncRevision(r => r + 1);
    return prod;
  };

  const importBulkCsv = async (rows: any[]): Promise<number> => {
    const payload = {
      rows,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/products/bulk-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to import CSV');
    }
    const data = await res.json();
    await fetchAllData();
    setCloudSyncRevision(r => r + 1);
    return data.count || 0;
  };

  const deleteProduct = async (id: string, reason: string): Promise<void> => {
    const res = await authFetch(`/api/products/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        confirm_step: 3,
        reason,
        actor_id: currentUser?.id || 'system',
        actor_name: currentUser?.name || 'Staff',
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to delete product');
    }
    await fetchAllData();
    setCloudSyncRevision(r => r + 1);
  };

  const updateSettings = async (data: Partial<CompanySettings>) => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update settings');
    }
    const updated = await res.json();
    setSettings(updated);
  };

  // Packaging Materials CRUD
  const createPackagingMaterial = async (data: any): Promise<PackagingMaterial> => {
    const payload = { ...data, actor_id: currentUser?.id || 'system', actor_name: currentUser?.name || 'Staff' };
    const res = await authFetch('/api/packaging/materials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to create packaging material'); }
    const mat = await res.json();
    setPackagingMaterials(prev => [...prev, mat]);
    return mat;
  };

  const updatePackagingMaterial = async (id: string, data: any, actor_id?: string, actor_name?: string): Promise<void> => {
    const payload = { ...data, actor_id: actor_id || currentUser?.id || 'system', actor_name: actor_name || currentUser?.name || 'Staff' };
    const res = await authFetch(`/api/packaging/materials/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to update'); }
    const updated = await res.json();
    setPackagingMaterials(prev => prev.map(m => m.id === id ? { ...m, ...updated } : m));
  };

  const refreshPackagingData = async () => {
    const [mats, movs] = await Promise.all([
      authFetch('/api/packaging/materials').then(r => r.json()),
      authFetch('/api/packaging/movements').then(r => r.json()),
    ]);
    setPackagingMaterials(mats || []);
    setPackagingMovements(movs || []);
  };

  const createPackagingPurchase = async (data: any): Promise<any> => {
    const res = await authFetch('/api/packaging/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to create packaging purchase'); }
    const purchase = await res.json();
    await refreshPackagingData();
    return purchase;
  };

  const updatePackagingPurchase = async (id: string, data: any): Promise<any> => {
    const res = await authFetch(`/api/packaging/purchases/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to update packaging purchase'); }
    const purchase = await res.json();
    await refreshPackagingData();
    return purchase;
  };

  const voidPackagingPurchase = async (id: string, reason: string): Promise<any> => {
    const res = await authFetch(`/api/packaging/purchases/${id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to void purchase'); }
    const purchase = await res.json();
    await refreshPackagingData();
    return purchase;
  };

  const listPackagingPurchases = async (filters?: any): Promise<any[]> => {
    const query = new URLSearchParams(filters).toString();
    const res = await authFetch(`/api/packaging/purchases?${query}`);
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to list purchases'); }
    return res.json();
  };

  const recordPackagingCount = async (data: any): Promise<any> => {
    const res = await authFetch('/api/packaging/counts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to record count'); }
    const record = await res.json();
    await refreshPackagingData();
    return record;
  };

  const voidPackagingCount = async (id: string, reason: string): Promise<any> => {
    const res = await authFetch(`/api/packaging/counts/${id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to void count'); }
    const record = await res.json();
    await refreshPackagingData();
    return record;
  };

  const createPackagingAdjustment = async (data: any): Promise<any> => {
    const res = await authFetch('/api/packaging/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to create adjustment'); }
    const movement = await res.json();
    await refreshPackagingData();
    return movement;
  };

  const reversePackagingMovement = async (id: string): Promise<any> => {
    const res = await authFetch(`/api/packaging/movements/${id}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to reverse movement'); }
    const reversal = await res.json();
    await refreshPackagingData();
    return reversal;
  };

  const convertPackaging = async (material_id: string, kg: number, queryParams?: any): Promise<any> => {
    const query = new URLSearchParams({ material_id, kg: String(kg), ...queryParams }).toString();
    const res = await authFetch(`/api/packaging/convert?${query}`);
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to convert packaging'); }
    return res.json();
  };

  const fetchPackagingReport = async (month: string): Promise<any> => {
    const res = await authFetch(`/api/packaging/report?month=${month}`);
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to fetch report'); }
    return res.json();
  };

  const closePackagingMonth = async (month: string): Promise<any> => {
    const res = await authFetch('/api/packaging/report/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month }),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to close month'); }
    return res.json();
  };

  const fetchPackagingBuyList = async (cover_days?: number): Promise<any[]> => {
    const query = cover_days ? `?cover_days=${cover_days}` : '';
    const res = await authFetch(`/api/packaging/buy-list${query}`);
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to fetch buy-list'); }
    return res.json();
  };

  const fetchPackagingRules = async (): Promise<any[]> => {
    const res = await authFetch('/api/packaging/rules');
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to fetch rules'); }
    return res.json();
  };

  const createPackagingRule = async (data: any): Promise<any> => {
    const res = await authFetch('/api/packaging/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to create rule'); }
    return res.json();
  };

  const updatePackagingRule = async (id: string, data: any): Promise<any> => {
    const res = await authFetch(`/api/packaging/rules/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to update rule'); }
    return res.json();
  };

  const deletePackagingRule = async (id: string): Promise<void> => {
    const res = await authFetch(`/api/packaging/rules/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to delete rule'); }
  };

  const fetchPackagingSettings = async (): Promise<any> => {
    const res = await authFetch('/api/packaging/settings');
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to fetch settings'); }
    return res.json();
  };

  const updatePackagingSettings = async (data: any): Promise<any> => {
    const res = await authFetch('/api/packaging/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Failed to update settings'); }
    return res.json();
  };

  const receivePackagingStock = async (material_id: string, quantity: number, unit_cost: number, reference_note?: string, actor_id?: string, actor_name?: string): Promise<void> => {
    await createPackagingPurchase({
      date: new Date().toISOString().split('T')[0],
      payment_account_id: 'acc_cash',
      reference: reference_note,
      lines: [{ material_id, entered_qty: quantity, entered_unit: 'piece', unit_cost, line_total: quantity * unit_cost }]
    });
  };

  const createSupplier = async (data: any): Promise<Supplier> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create supplier');
    }
    const supp = await res.json();
    await fetchAllData();
    return supp;
  };

  const updateSupplier = async (id: string, data: any): Promise<Supplier> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/suppliers/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update supplier');
    }
    const supp = await res.json();
    await fetchAllData();
    return supp;
  };

  const recordSupplierPayment = async (supplierId: string, data: any): Promise<SupplierPayment> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/suppliers/${supplierId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to record supplier payment');
    }
    const payment = await res.json();
    await fetchAllData();
    return payment;
  };

  const fetchSupplierStatement = async (supplierId: string): Promise<any> => {
    const res = await authFetch(`/api/suppliers/${supplierId}/statement`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to fetch supplier statement');
    }
    return res.json();
  };

  const createPurchaseOrder = async (data: any): Promise<PurchaseOrder> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/purchasing/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create purchase order');
    }
    const po = await res.json();
    await fetchAllData();
    return po;
  };

  const updatePurchaseOrderStatus = async (id: string, status: string): Promise<PurchaseOrder> => {
    const payload = {
      status,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/purchasing/orders/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update PO status');
    }
    const po = await res.json();
    await fetchAllData();
    return po;
  };

  const receivePurchaseOrderItems = async (id: string, data: any): Promise<PurchaseOrder> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/purchasing/orders/${id}/receive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to receive PO items');
    }
    const po = await res.json();
    await fetchAllData();
    return po;
  };

  const createPurchaseReturn = async (data: any): Promise<PurchaseReturn> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/purchasing/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create purchase return');
    }
    const pr = await res.json();
    await fetchAllData();
    return pr;
  };

  const syncAllCourierBookings = async (): Promise<any> => {
    const payload = {
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/courier/sync-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonResponse<any>(res, 'Failed to sync with Steadfast API');
    await fetchAllData();
    return data;
  };

  const simulateCourierWebhook = async (data: any): Promise<any> => {
    const res = await authFetch('/api/courier/webhooks/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await parseJsonResponse<any>(res, 'Failed to simulate webhook');
    await fetchAllData();
    return result;
  };

  const updateCourierApiConfig = async (data: any): Promise<any> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/courier/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const config = await parseJsonResponse<any>(res, 'Failed to update courier API config');
    await fetchAllData();
    return config;
  };

  const testCourierApiConnection = async (): Promise<any> => {
    const res = await authFetch('/api/courier/config/test', { method: 'POST' });
    const data = await parseJsonResponse<any>(res, 'Courier API connection test failed');
    await fetchAllData();
    return data;
  };

  const fetchCourierHealth = async (refreshBalance = false): Promise<any> => {
    const res = await authFetch(`/api/courier/health${refreshBalance ? '?refresh_balance=1' : ''}`);
    const data = await parseJsonResponse<any>(res, 'Failed to fetch courier health');
    if (refreshBalance) {
      await fetchAllData();
    }
    return data;
  };

  const refreshCourierBookingStatus = async (
    bookingId: string,
    force = true
  ): Promise<{ booking: CourierBooking; updated: boolean; status_result?: any }> => {
    const res = await authFetch(`/api/courier/bookings/${encodeURIComponent(bookingId)}/refresh-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    const data = await parseJsonResponse<any>(res, 'Failed to refresh shipment tracking status');
    await fetchAllData();
    return data;
  };

  const fetchCourierReturnRequests = async (): Promise<CourierReturnRequest[]> => {
    const res = await authFetch('/api/courier/return-requests');
    return parseJsonResponse<CourierReturnRequest[]>(res, 'Failed to load courier return requests');
  };

  const createCourierReturnRequest = async (data: {
    consignment_id?: string | number;
    invoice?: string;
    tracking_code?: string;
    reason?: string;
  }): Promise<CourierReturnRequest> => {
    const res = await authFetch('/api/courier/return-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const created = await parseJsonResponse<CourierReturnRequest>(res, 'Failed to create Steadfast return request');
    await fetchAllData();
    return created;
  };

  const syncCourierReturnRequests = async (): Promise<{ synced_count: number; items: CourierReturnRequest[] }> => {
    const res = await authFetch('/api/courier/return-requests/sync', { method: 'POST' });
    return parseJsonResponse<{ synced_count: number; items: CourierReturnRequest[] }>(
      res,
      'Failed to sync return requests from Steadfast'
    );
  };

  const fetchCourierPayments = async (): Promise<any> => {
    const res = await authFetch('/api/courier/payments');
    return parseJsonResponse<any>(res, 'Failed to fetch Steadfast payouts/payments');
  };

  const toggleCourierProvider = async (providerId: CourierProviderId, enabled: boolean): Promise<any> => {
    const res = await authFetch(`/api/courier/providers/${encodeURIComponent(providerId)}/toggle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = await parseJsonResponse<any>(res, 'Failed to update courier provider status');
    await fetchAllData();
    return data;
  };

  const processCustomerReturn = async (data: any): Promise<CustomerReturn> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to process return');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const reconcileDailyCashRegister = async (data: any): Promise<DailyCashRegisterLog> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/accounting/cash-register/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to reconcile cash register');
    }
    const log = await res.json();
    await fetchAllData();
    return log;
  };

  const fetchCashierClosings = async (filters?: any) => {
    try {
      const q = new URLSearchParams(filters || {}).toString();
      const res = await authFetch(`/api/cashier-closings${q ? '?' + q : ''}`);
      if (res.ok) {
        const data = await res.json();
        setCashierClosings(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Failed to fetch cashier closings:', e);
    }
  };

  const fetchActiveCashierClosing = async (cashierId?: string): Promise<CashierDailyClosing | null> => {
    try {
      const cid = cashierId || currentUser?.id;
      const res = await authFetch(`/api/cashier-closings/active${cid ? '?cashier_id=' + cid : ''}`);
      if (res.ok) {
        const data = await res.json();
        setActiveCashierClosing(data.active || null);
        setUnclosedCashierDays(Array.isArray(data.unclosedDays) ? data.unclosedDays : []);
        return data.active || null;
      }
    } catch (e) {
      console.error('Failed to fetch active cashier closing:', e);
    }
    return null;
  };

  const startCashierBusinessDay = async (data: { opening_float?: number; business_date?: string; cashier_id?: string; cashier_name?: string }): Promise<CashierDailyClosing> => {
    const payload = {
      ...data,
      cashier_id: data.cashier_id || currentUser?.id,
      cashier_name: data.cashier_name || currentUser?.name,
    };
    const res = await authFetch('/api/cashier-closings/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to start cashier business day');
    }
    const closing = await res.json();
    setActiveCashierClosing(closing);
    await fetchAllData();
    return closing;
  };

  const addCashierCashExpense = async (closingId: string, expenseData: { category?: string; description: string; amount: number; receipt_reference?: string }): Promise<CashierDailyClosing> => {
    const res = await authFetch(`/api/cashier-closings/${closingId}/expense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(expenseData),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to add cash expense to closing');
    }
    const updated = await res.json();
    setActiveCashierClosing(updated);
    await fetchAllData();
    return updated;
  };

  const submitCashierDailyClosing = async (closingId: string, data: { actual_cash: number; denominations?: any; closing_notes?: string }): Promise<CashierDailyClosing> => {
    const res = await authFetch(`/api/cashier-closings/${closingId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to submit daily closing');
    }
    const updated = await res.json();
    setActiveCashierClosing(null);
    await fetchAllData();
    return updated;
  };

  const reviewCashierDailyClosing = async (closingId: string, data: { action: 'approve' | 'reject'; review_notes?: string }): Promise<CashierDailyClosing> => {
    const res = await authFetch(`/api/cashier-closings/${closingId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to review daily closing');
    }
    const updated = await res.json();
    await fetchAllData();
    return updated;
  };

  const fetchPaymentAccounts = async () => {
    try {
      const res = await authFetch('/api/accounting/payment-accounts');
      if (res.ok) {
        const data = await res.json();
        setPaymentAccounts(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Failed to fetch payment accounts:', e);
    }
  };

  const fetchPaymentAccountStatement = async (id: string, startDate?: string, endDate?: string) => {
    const q = new URLSearchParams();
    if (startDate) q.set('start_date', startDate);
    if (endDate) q.set('end_date', endDate);
    const res = await authFetch(`/api/accounting/payment-accounts/${id}/statement${q.toString() ? '?' + q.toString() : ''}`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to fetch statement');
    }
    return res.json();
  };

  const createPaymentAccount = async (data: any): Promise<PaymentAccount> => {
    const res = await authFetch('/api/accounting/payment-accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create payment account');
    }
    const acc = await res.json();
    await fetchAllData();
    return acc;
  };

  const updatePaymentAccount = async (id: string, data: any): Promise<PaymentAccount> => {
    const res = await authFetch(`/api/accounting/payment-accounts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update payment account');
    }
    const acc = await res.json();
    await fetchAllData();
    return acc;
  };

  const togglePaymentAccountActive = async (id: string, isActive: boolean): Promise<PaymentAccount> => {
    const res = await authFetch(`/api/accounting/payment-accounts/${id}/toggle-active`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: isActive }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to toggle payment account status');
    }
    const acc = await res.json();
    await fetchAllData();
    return acc;
  };

  const transferFunds = async (data: any): Promise<any> => {
    const res = await authFetch('/api/accounting/payment-accounts/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to transfer funds');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const depositFunds = async (data: any): Promise<any> => {
    const res = await authFetch('/api/accounting/payment-accounts/deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to deposit funds');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const withdrawFunds = async (data: any): Promise<any> => {
    const res = await authFetch('/api/accounting/payment-accounts/withdraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to withdraw funds');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const fetchFundTransfers = async () => {
    try {
      const res = await authFetch('/api/accounting/transfers');
      if (res.ok) {
        const data = await res.json();
        setFundTransfers(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Failed to fetch transfers:', e);
    }
  };

  const fetchManualAdjustments = async (paymentAccountId?: string) => {
    try {
      const q = paymentAccountId ? `?payment_account_id=${paymentAccountId}` : '';
      const res = await authFetch(`/api/accounting/manual-adjustments${q}`);
      if (res.ok) {
        const data = await res.json();
        setManualAdjustments(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Failed to fetch manual adjustments:', e);
    }
  };

  const createManualAdjustment = async (data: any): Promise<any> => {
    const res = await authFetch('/api/accounting/manual-adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create manual adjustment');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const voidManualAdjustment = async (id: string, reason: string): Promise<any> => {
    const res = await authFetch(`/api/accounting/manual-adjustments/${id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to void manual adjustment');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const recordExpense = async (data: any): Promise<ExpenseRecord> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/accounting/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to record expense');
    }
    const exp = await res.json();
    await fetchAllData();
    return exp;
  };

  const voidExpense = async (id: string, reason: string): Promise<ExpenseRecord> => {
    const payload = {
      reason,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/accounting/expenses/${id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to void expense');
    }
    const exp = await res.json();
    await fetchAllData();
    return exp;
  };

  const createEmployee = async (data: any): Promise<Employee> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create employee');
    }
    const emp = await res.json();
    await fetchAllData();
    return emp;
  };

  const updateEmployee = async (id: string, data: any): Promise<Employee> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/employees/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update employee');
    }
    const emp = await res.json();
    await fetchAllData();
    return emp;
  };

  const processPayroll = async (data: any): Promise<PayrollRecord> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/accounting/payroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to process payroll');
    }
    const pr = await res.json();
    await fetchAllData();
    return pr;
  };

  const fetchPnlReport = async (startDate?: string, endDate?: string): Promise<ProfitLossReport> => {
    const query = new URLSearchParams();
    if (startDate) query.set('start_date', startDate);
    if (endDate) query.set('end_date', endDate);
    const res = await authFetch(`/api/accounting/reports/pnl?${query.toString()}`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to fetch P&L report');
    const data = await res.json();
    setPnlReport(data);
    return data;
  };

  const fetchBalanceSheetReport = async (asOfDate?: string): Promise<BalanceSheetReport> => {
    const query = new URLSearchParams();
    if (asOfDate) query.set('as_of_date', asOfDate);
    const res = await authFetch(`/api/accounting/reports/balance-sheet?${query.toString()}`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to fetch Balance Sheet report');
    const data = await res.json();
    setBalanceSheetReport(data);
    return data;
  };

  const fetchPaymentAccountsReport = async (filters?: any): Promise<PaymentAccountsReportData> => {
    const query = new URLSearchParams();
    if (filters?.account_id) query.set('account_id', filters.account_id);
    if (filters?.account_type) query.set('account_type', filters.account_type);
    if (filters?.start_date) query.set('start_date', filters.start_date);
    if (filters?.end_date) query.set('end_date', filters.end_date);
    if (filters?.transaction_type) query.set('transaction_type', filters.transaction_type);
    if (filters?.user_name) query.set('user_name', filters.user_name);
    if (filters?.search) query.set('search', filters.search);

    const res = await authFetch(`/api/accounting/reports/payment-accounts?${query.toString()}`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to fetch Payment Accounts report');
    return await res.json();
  };

  const fetchDailyBusinessControlReport = async (filters?: any): Promise<DailyBusinessControlReportData> => {
    const query = new URLSearchParams();
    if (filters?.start_date) query.set('start_date', filters.start_date);
    if (filters?.end_date) query.set('end_date', filters.end_date);
    if (filters?.business_date) query.set('business_date', filters.business_date);

    const res = await authFetch(`/api/accounting/reports/daily-control?${query.toString()}`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to fetch Daily Business Control report');
    return await res.json();
  };

  const fetchFinancialCrossCheck = async (): Promise<FinancialCrossCheckReport> => {
    const res = await authFetch('/api/accounting/reports/cross-check', {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to fetch Financial Cross-Check report');
    return await res.json();
  };

  const createApprovalRequest = async (data: any): Promise<ApprovalRequest> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to submit approval request');
    }
    const req = await res.json();
    await fetchAllData();
    return req;
  };

  const reviewApprovalRequest = async (id: string, decision: 'approved' | 'rejected', notes?: string): Promise<ApprovalRequest> => {
    const payload = {
      decision,
      review_notes: notes,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch(`/api/approvals/${id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || `Failed to ${decision} approval request`);
    }
    const req = await res.json();
    await fetchAllData();
    return req;
  };

  const recordCompetitorPrice = async (data: any): Promise<CompetitorPriceRecord> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/pricing/competitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to log competitor price');
    }
    const rec = await res.json();
    await fetchAllData();
    return rec;
  };

  const deleteCompetitorPrice = async (id: string): Promise<void> => {
    const payload = {
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch(`/api/pricing/competitors/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to delete competitor price');
    }
    await fetchAllData();
  };

  const savePricingRule = async (data: any): Promise<PricingRule> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/pricing/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to save pricing rule');
    }
    const rule = await res.json();
    await fetchAllData();
    return rule;
  };

  const createPricingCampaign = async (data: any): Promise<PricingCampaign> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/pricing/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create pricing campaign');
    }
    const cmp = await res.json();
    await fetchAllData();
    return cmp;
  };

  const togglePricingCampaign = async (id: string, active: boolean): Promise<PricingCampaign> => {
    const payload = {
      active,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch(`/api/pricing/campaigns/${id}/toggle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to toggle campaign');
    }
    const cmp = await res.json();
    await fetchAllData();
    return cmp;
  };

  const applyRepricing = async (
    productIdOrParams:
      | string
      | {
          product_id: string;
          new_selling_price?: number;
          new_wholesale_price?: number;
          wholesale_type?: 'same_as_retail' | 'separate';
          avg_cost?: number;
          purchase_cost?: number;
          landing_cost?: number;
          vat_tax?: number;
          reason: string;
          is_manual?: boolean;
        },
    newPrice?: number,
    reason?: string
  ): Promise<Product> => {
    const payload =
      typeof productIdOrParams === 'string'
        ? {
            product_id: productIdOrParams,
            new_price: newPrice,
            reason: reason || '',
            actor_id: currentUser?.id || 'system',
            actor_name: currentUser?.name || 'Owner',
          }
        : {
            ...productIdOrParams,
            actor_id: currentUser?.id || 'system',
            actor_name: currentUser?.name || 'Owner',
          };
    const res = await authFetch('/api/pricing/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to apply repricing');
    }
    const prod = await res.json();
    await fetchAllData();
    return prod;
  };

  const resolveOrderPrices = useCallback(
    async (productIds?: string[]) => {
      const res = await authFetch('/api/orders/resolve-prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productIds && productIds.length > 0 ? { product_ids: productIds } : {}),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to resolve order prices');
      }
      const data = await res.json();
      return data.prices || {};
    },
    [authFetch]
  );

  const generate2FASetup = async (userId: string): Promise<{ secret: string; qr_code_uri: string; backup_codes: string[] }> => {
    const res = await authFetch('/api/security/2fa/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to generate 2FA setup');
    }
    return await res.json();
  };

  const verifyAndEnable2FA = async (data: any): Promise<User> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Staff',
    };
    const res = await authFetch('/api/security/2fa/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to verify TOTP code');
    }
    const user = await res.json();
    await fetchAllData();
    return user;
  };

  const disable2FA = async (userId: string): Promise<User> => {
    const payload = {
      user_id: userId,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/security/2fa/disable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to disable 2FA');
    }
    const user = await res.json();
    await fetchAllData();
    return user;
  };

  const createBackup = async (): Promise<BackupSnapshot> => {
    const payload = {
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/backups/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to create system backup');
    }
    const snapshot = await res.json();
    await fetchAllData();
    return snapshot;
  };

  const downloadBackup = async (id: string) => {
    const res = await authFetch(`/api/backups/${encodeURIComponent(id)}/download`);
    if (!res.ok) {
      throw new Error('Failed to download backup');
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `mirage_backup_${id}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  };

  const restoreBackup = async (snapshotData: any): Promise<any> => {
    const payload = {
      snapshot_data: snapshotData,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/backups/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to restore database snapshot');
    }
    const result = await res.json();
    await fetchAllData();
    return result;
  };

  const updateSecuritySettings = async (data: Partial<SecuritySettings>): Promise<SecuritySettings> => {
    const payload = {
      ...data,
      actor_id: currentUser?.id || 'system',
      actor_name: currentUser?.name || 'Owner',
    };
    const res = await authFetch('/api/security/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to update security settings');
    }
    const updated = await res.json();
    await fetchAllData();
    return updated;
  };

  const fetchSystemHealth = async (): Promise<SystemHealthStatus> => {
    const res = await authFetch('/api/system/health');
    if (!res.ok) throw new Error('Failed to fetch system health');
    const health = await res.json();
    setSystemHealth(health);
    return health;
  };

  const markNotificationsRead = async () => {
    await authFetch('/api/notifications/mark-read', { method: 'POST' });
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  const deleteOrder = async (orderId: string) => {
    const res = await authFetch(`/api/orders/${orderId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
    setOrders(prev => prev.filter(o => o.id !== orderId));
  };

  const bulkDeleteOrders = async (orderIds: string[]) => {
    const res = await authFetch('/api/orders/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_ids: orderIds }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Bulk delete failed');
    setOrders(prev => prev.filter(o => !orderIds.includes(o.id)));
  };

  return (
    <AppContext.Provider
      value={{
        products,
        orders,
        customers,
        courierBookings,
        reconciliationSummary,
        courierWebhookLogs,
        courierApiConfig,
        suppliers,
        purchaseOrders,
        purchaseReturns,
        customerReturns,
        returnsSummary,
        cashRegisterLogs,
        expenses,
        employees,
        payrollRecords,
        approvalRequests,
        approvalSummary,
        competitorPrices,
        pricingRules,
        pricingCampaigns,
        repricingSuggestions,
        backups,
        securitySettings,
        systemHealth,
        pnlReport,
        balanceSheetReport,
        stockMovements,
        batches,
        damagedStock,
        accounts,
        journalEntries,
        auditLogs,
        settings,
        warehouses,
        stockChecks,
        membershipDashboard,
        users,
        packagingMaterials,
        packagingMovements,
        notifications,
        walkInDrafts,
        messengerDrafts,
        isLoading,
        isInitialized,
        activePath,
        previousPath,
        setActivePath,
        goBack,
        sidebarOpen,
        setSidebarOpen,
        toggleSidebar,
        workstationConfig,
        isCashCounterWorkstation,
        isPosWorkspaceMode,
        updateWorkstationConfig,
        createOrder,
        checkDuplicateOrders,
        acknowledgeInstantOrder,
        editOrder,
        movePreOrderToToday,
        bulkMovePreOrdersToToday,
        saveMessengerDraft,
        deleteMessengerDraft,
        cancelOrder,
        createWalkInDraft,
        sendWalkInDraftToCounter,
        extendWalkInDraft,
        reopenWalkInDraft,
        cancelWalkInDraft,
        counterScanWalkInDraft,
        counterRemoveWalkInDraftLine,
        counterAddWalkInDraftMismatch,
        counterDismissWalkInDraftMismatch,
        completeWalkInDraft,
        parseMessenger,
        receiveStock,
        setOpeningStock,
        setOpeningBalance,
        transferStock,
        fetchStockChecks,
        createStockCheckSession,
        updateStockCheckSession,
        finalizeStockCheckSession,
        cancelStockCheckSession,
        fetchMembershipDashboard,
        enrollCustomerMembership,
        updateMemberProfile,
        adjustMemberPoints,
        updateMembershipSettings,
        packOrder,
        bookCourier,
        bulkBookCourier,
        courierRetryQueue,
        retryCourierBooking,
        retryAllCourierBookings,
        manualBookCourier,
        recordLabelPrinted,
        verifyTrackingBarcode,
        dispatchOrder,
        deliverOrder,
        createOrderFinancialAdjustment,
        fetchCustomerRfm,
        fetchCourierProviders,
        toggleCourierProvider,
        fetchCourierPricingAgreements,
        createCourierPricingAgreement,
        updateCourierPricingAgreement,
        syncCourierStatus,
        refreshCourierBookingStatus,
        reconcileCourierPayout,
        updateCourierActualChargeManual,
        resolveCourierChargeConflict,
        updateReturnCourierFeeManual,
        calculateCourierCharge,
        syncAllCourierBookings,
        fetchCourierHealth,
        fetchCourierReturnRequests,
        createCourierReturnRequest,
        syncCourierReturnRequests,
        fetchCourierPayments,
        simulateCourierWebhook,
        updateCourierApiConfig,
        testCourierApiConnection,
        processCustomerReturn,
        reconcileDailyCashRegister,
        cashierClosings,
        activeCashierClosing,
        unclosedCashierDays,
        paymentAccounts,
        fundTransfers,
        manualAdjustments,
        fetchPaymentAccounts,
        fetchPaymentAccountStatement,
        createPaymentAccount,
        updatePaymentAccount,
        togglePaymentAccountActive,
        transferFunds,
        depositFunds,
        withdrawFunds,
        fetchFundTransfers,
        fetchManualAdjustments,
        createManualAdjustment,
        voidManualAdjustment,
        fetchCashierClosings,
        fetchActiveCashierClosing,
        startCashierBusinessDay,
        addCashierCashExpense,
        submitCashierDailyClosing,
        reviewCashierDailyClosing,
        recordExpense,
        voidExpense,
        createEmployee,
        updateEmployee,
        processPayroll,
        createApprovalRequest,
        reviewApprovalRequest,
        recordCompetitorPrice,
        deleteCompetitorPrice,
        savePricingRule,
        createPricingCampaign,
        togglePricingCampaign,
        applyRepricing,
        generate2FASetup,
        verifyAndEnable2FA,
        disable2FA,
        createBackup,
        downloadBackup,
        restoreBackup,
        updateSecuritySettings,
        fetchSystemHealth,
        fetchPnlReport,
        fetchBalanceSheetReport,
        fetchTrialBalanceReport,
        fetchPaymentAccountsReport,
        fetchDailyBusinessControlReport,
        fetchFinancialCrossCheck,
        postMovement,
        postJournalEntry,
        reverseJournalEntry,
        createProduct,
        updateProduct,
        deleteProduct,
        importBulkCsv,
        createSupplier,
        updateSupplier,
        recordSupplierPayment,
        fetchSupplierStatement,
        createPurchaseOrder,
        updatePurchaseOrderStatus,
        receivePurchaseOrderItems,
        createPurchaseReturn,
        updateSettings,
        createPackagingMaterial,
        updatePackagingMaterial,
        receivePackagingStock,
        createPackagingPurchase,
        updatePackagingPurchase,
        voidPackagingPurchase,
        listPackagingPurchases,
        recordPackagingCount,
        voidPackagingCount,
        createPackagingAdjustment,
        reversePackagingMovement,
        convertPackaging,
        fetchPackagingReport,
        closePackagingMonth,
        fetchPackagingBuyList,
        fetchPackagingRules,
        createPackagingRule,
        updatePackagingRule,
        deletePackagingRule,
        fetchPackagingSettings,
        updatePackagingSettings,
        markNotificationsRead,
        refreshAll: fetchAllData,
        focusedProductId,
        focusProductInCatalog,
        clearFocusedProduct,
        focusedPricingProductId,
        focusProductInPricing,
        clearFocusedPricingProduct,
        resolveOrderPrices,
        recordOrderPayment,
        deleteOrder,
        bulkDeleteOrders,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};




export const useApp = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};
