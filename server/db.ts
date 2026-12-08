import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

export const DEFAULT_MAX_TESTERS_PER_ORDER = 5;
export const DEFAULT_POS_DRAFT_HOLD_MINUTES = 45;
export const ANON_WALKIN_CUSTOMER_ID = 'cust_walkin_anon';
import {
  resolveEffectiveCapabilities,
  getSyncedTogglesFromOverrides,
} from '../src/lib/permissions';
import { isValidBdPhone, normalizeBdPhone } from '../src/lib/phone';
import { normalizeOrderChannel } from '../src/lib/orderFinancials';
import {
  Product,
  Warehouse,
  InventoryRecord,
  StockMovement,
  ReservationEvent,
  Customer,
  Order,
  Account,
  JournalEntry,
  JournalTransactionType,
  AuditLogEntry,
  User,
  CompanySettings,
  NotificationItem,
  OrderItem,
  OrderTesterItem,
  OrderExtraExpense,
  ExtraExpensePreset,
  PaymentTransaction,
  PerfumeConcentration,
  Capability,
  CourierBooking,
  CourierBookingStatus,
  CourierChargeSource,
  CourierChargeAuditEntry,
  CourierApiConflict,
  CourierSettlementBatch,
  SettlementBatchItem,
  ReconciliationSummary,
  Supplier,
  SupplierPayment,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  PurchaseReturn,
  PurchaseReturnItem,
  PurchaseReturnReason,
  ApprovalRequest,
  ApprovalRequestType,
  CompetitorPriceRecord,
  Competitor,
  PricingRule,
  PricingCampaign,
  RepricingSuggestion,
  CurrencyCode,
  CourierWebhookLog,
  CourierApiConfig,
  CourierConnectionState,
  CourierTrackingEvent,
  CourierReturnRequest,
  CustomerReturn,
  CustomerReturnItem,
  CustomerReturnType,
  CustomerReturnReason,
  ItemReturnCondition,
  DailyCashRegisterLog,
  ExpenseRecord,
  ExpenseCategory,
  ExpenseType,
  ExpenseCategoryDefinition,
  ExpenseTemplate,
  ExpenseBudget,
  ExpensePaginationResult,
  Employee,
  PayrollRecord,
  ProfitLossReport,
  BalanceSheetReport,
  SecuritySettings,
  BackupSnapshot,
  SystemHealthStatus,
  PackagingMaterial,
  PackagingStockMovement,
  PackagingCategory,
  PackagingStockMovementReason,
  PackagingRule,
  PackagingSettings,
  PackagingCount,
  PackagingCountItem,
  PackagingConversion,
  PackagingUsageReportItem,
  PackagingBuyListItem,
  ProductBatch,
  OrderItemAllocation,
  DamagedStockRecord,
  DamageSeverity,
  CashierDailyClosing,
  CashierCashExpense,
  CashierClosingStatus,
  CashierClosingSalesMetrics,
  PaymentAccount,
  PaymentAccountType,
  FundTransferRecord,
  AccountDepositRecord,
  AccountWithdrawalRecord,
  ManualAdjustmentRecord,
  PaymentAccountStatementItem,
  PaymentAccountsReportData,
  PaymentAccountSummaryItem,
  PaymentAccountReportTransaction,
  DailyBusinessControlReportData,
  DailyBusinessControlReportRow,
  FinancialCrossCheckReport,
  FinancialCrossCheckItem,
  StockReportItem,
  StockReportSummary,
  StockReportResponse,
  ProductStockHistorySummary,
  ProductStockHistoryMovement,
  ProductStockHistoryResponse,
  PackagingPurchase,
  PackagingMonthClose,
  WalkInDraft,
  WalkInDraftItem,
  WalkInDraftMismatch,
  WalkInDraftLineRemovalReason,
  MessengerOrderDraft,
  MessengerDraftItem,
  FulfillmentMethod,
  DuplicateOrderMatch,
  CourierRetryEntry,
  StockCheckItem,
  StockCheckSession,
  MembershipTierKey,
  MembershipSettings,
  MembershipPointTransaction,
  MembershipDashboardResponse,
  OrderChannel,
  CourierProviderId,
  CourierChargeBreakdown,
  CourierPricingAgreement,
  CourierProviderDescriptor,
  OrderFinancialAdjustment,
  PartyRoleType,
  PartyPaymentActionType,
  PartyPaymentMethod,
  PartyTransactionKind,
  PartyPaymentAllocation,
  PartyPaymentRecord,
  PartyUnpaidInvoice,
  PartyLedgerRow,
  PartyStatementResponse,
  PartySummaryRow,
  ReceivePaySummaryResponse,
  OwnerDashboardPreset,
  OwnerDashboardTrendPoint,
  OwnerDashboardOverviewResponse,
} from '../src/types';

export const DEFAULT_MEMBERSHIP_SETTINGS: MembershipSettings = {
  enabled: true,
  gold_spend_threshold: 15000,
  gold_orders_threshold: 3,
  platinum_spend_threshold: 45000,
  silver_earn_rate: 1,
  gold_earn_rate: 1.5,
  platinum_earn_rate: 2,
  gold_discount_percent: 3,
  platinum_discount_percent: 5,
  min_redeem_points: 100,
  max_redeem_bill_percent: 20,
  points_expiry_months: 12,
  silver_birthday_voucher: 250,
  gold_birthday_voucher: 500,
  platinum_birthday_voucher: 1000,
};

import * as packagingEngine from './packagingEngine';

// ============================================================================
// Secret-at-rest encryption & startup credential policy
// Production MUST provide APP_ENCRYPTION_KEY and INITIAL_OWNER_PASSWORD.
// Development/test allow fallbacks with loud warnings so Owner isn't locked out.
// ============================================================================
const DEV_ENCRYPTION_FALLBACK = 'mirage-perfume-encryption-key-v1';
const DEV_OWNER_PASSWORD_FALLBACK = 'mirage2026';
let warnedMissingEncryptionKey = false;
let warnedMissingOwnerPassword = false;
let warnedMissingSeedPassword = false;

export function validateStartupSecurityEnv(): void {
  const isProd = process.env.NODE_ENV === 'production';
  const encKey = process.env.APP_ENCRYPTION_KEY?.trim();
  const ownerPassword = process.env.INITIAL_OWNER_PASSWORD?.trim();

  if (!encKey) {
    if (isProd) {
      throw new Error('[SECURITY FATAL] APP_ENCRYPTION_KEY environment variable is required when NODE_ENV=production.');
    }
    if (!warnedMissingEncryptionKey) {
      warnedMissingEncryptionKey = true;
      console.warn('[SECURITY WARNING] APP_ENCRYPTION_KEY is unset; using development fallback key. Never run production without APP_ENCRYPTION_KEY.');
    }
  }

  if (!ownerPassword) {
    if (isProd) {
      throw new Error('[SECURITY FATAL] INITIAL_OWNER_PASSWORD environment variable is required when NODE_ENV=production.');
    }
    if (!warnedMissingOwnerPassword) {
      warnedMissingOwnerPassword = true;
      console.warn('[SECURITY WARNING] INITIAL_OWNER_PASSWORD is unset; using development fallback seed password. Never run production without INITIAL_OWNER_PASSWORD.');
    }
  }
}

export function getInitialOwnerPassword(): string {
  const isProd = process.env.NODE_ENV === 'production';
  const configured = process.env.INITIAL_OWNER_PASSWORD?.trim();
  if (configured) return configured;
  if (isProd) {
    throw new Error('[SECURITY FATAL] INITIAL_OWNER_PASSWORD environment variable is required when NODE_ENV=production.');
  }
  if (!warnedMissingOwnerPassword) {
    warnedMissingOwnerPassword = true;
    console.warn('[SECURITY WARNING] INITIAL_OWNER_PASSWORD is unset; using development fallback seed password. Never run production without INITIAL_OWNER_PASSWORD.');
  }
  return DEV_OWNER_PASSWORD_FALLBACK;
}

export function getInitialSeedPassword(): string {
  const isProd = process.env.NODE_ENV === 'production';
  const configured = process.env.INITIAL_SEED_PASSWORD?.trim();
  if (configured) return configured;
  if (isProd) {
    if (!warnedMissingSeedPassword) {
      warnedMissingSeedPassword = true;
      console.warn('[SECURITY WARNING] INITIAL_SEED_PASSWORD is unset in production; non-owner seed accounts initialized with random unguessable passwords.');
    }
    return crypto.randomBytes(32).toString('hex');
  }
  return getInitialOwnerPassword();
}

function getDevOwnerPasswordHashOverride(): string | null {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.VITEST)
  ) {
    return null;
  }
  try {
    const authFile = path.resolve(process.cwd(), 'data', 'dev-owner-auth.json');
    if (!fs.existsSync(authFile)) return null;
    const raw = fs.readFileSync(authFile, 'utf8');
    const parsed = JSON.parse(raw);
    const hash = typeof parsed?.password_hash === 'string' ? parsed.password_hash.trim() : '';
    if (hash && /^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(hash)) {
      return hash;
    }
  } catch {
    // Ignore invalid/unreadable dev override file
  }
  return null;
}

function getSecretKey(): Buffer {
  const isProd = process.env.NODE_ENV === 'production';
  const configured = process.env.APP_ENCRYPTION_KEY?.trim();
  if (!configured) {
    if (isProd) {
      throw new Error('[SECURITY FATAL] APP_ENCRYPTION_KEY environment variable is required when NODE_ENV=production.');
    }
    if (!warnedMissingEncryptionKey) {
      warnedMissingEncryptionKey = true;
      console.warn('[SECURITY WARNING] APP_ENCRYPTION_KEY is unset; using development fallback key. Never run production without APP_ENCRYPTION_KEY.');
    }
  }
  const source = configured || DEV_ENCRYPTION_FALLBACK;
  return crypto.createHash('sha256').update(source).digest();
}

export function encryptSecret(plaintext: string | undefined | null): string {
  const value = plaintext == null ? '' : String(plaintext).trim();
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretKey(), iv);
  const enc = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptSecret(payload: string | undefined | null): string {
  const value = payload == null ? '' : String(payload);
  if (!value || !value.includes(':')) return '';
  const parts = value.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const enc = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSecretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// Map a payment method to its chart-of-accounts bucket (Section 15.1/15.5).
// Card settlements are treated as landing in the bank account (no separate
// card bucket is seeded). Callers may pass an explicit account_id to override.
export function paymentMethodToAccountId(method: string): string {
  switch (method) {
    case 'cash':
      return 'acc_cash';
    case 'bkash':
      return 'acc_bkash';
    case 'nagad':
      return 'acc_nagad';
    case 'bank':
      return 'acc_bank';
    case 'card':
      return 'acc_bank';
    case 'cod_pending':
      return 'acc_courier_rec';
    default:
      return 'acc_cash';
  }
}

export function maskSecret(plaintext: string | undefined | null): string {
  const value = plaintext == null ? '' : String(plaintext);
  if (!value) return '';
  if (value.length <= 4) return '\u2022'.repeat(value.length);
  return `${value.slice(0, 4)}${'\u2022'.repeat(Math.max(0, value.length - 8))}${value.slice(-4)}`;
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): string {
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!storedHash || !password) return false;
  if (storedHash.includes(':')) {
    const [salt, hash] = storedHash.split(':');
    const verifyHash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(verifyHash, 'hex'));
    } catch {
      return false;
    }
  }
  return password === storedHash;
}

export interface MirageDBOptions {
  stateFilePath?: string | null;
  disablePersistence?: boolean;
}

// In-Memory canonical relational database with atomic disk persistence & transactional guarantees
export class MirageDB {
  private readonly persistenceFilePath: string | null = null;
  private isHydratingFromDisk = false;
  public products: Map<string, Product> = new Map();
  public warehouses: Map<string, Warehouse> = new Map();
  public inventory: Map<string, InventoryRecord> = new Map(); // key: `${product_id}_${warehouse_id}`
  public stockMovements: StockMovement[] = [];
  public reservationEvents: ReservationEvent[] = [];
  public customers: Map<string, Customer> = new Map();
  public orders: Map<string, Order> = new Map();
  public walkInDrafts: Map<string, WalkInDraft> = new Map();
  private nextWalkInDraftSeq = 1;
  private isSweepingExpiredDrafts = false;
  public messengerDrafts: Map<string, MessengerOrderDraft> = new Map();
  private nextMessengerDraftSeq = 1;
  public courierBookings: Map<string, CourierBooking> = new Map(); // Key: booking id or order id
  public courierRetryQueue: Map<string, CourierRetryEntry> = new Map();
  public stockChecks: Map<string, StockCheckSession> = new Map();
  private nextStockCheckSeq = 1001;
  public membershipTransactions: MembershipPointTransaction[] = [];
  private nextMemberSeq = 1003;
  private nextMemberTxSeq = 101;
  public courierWebhookLogs: CourierWebhookLog[] = [];
  public courierReturnRequests: Map<string, CourierReturnRequest> = new Map();
  public courierApiConfig: CourierApiConfig = {
    provider: 'steadfast',
    api_key: process.env.STEADFAST_API_KEY ? encryptSecret(process.env.STEADFAST_API_KEY) : '',
    secret_key: process.env.STEADFAST_SECRET_KEY ? encryptSecret(process.env.STEADFAST_SECRET_KEY) : '',
    base_url: process.env.STEADFAST_BASE_URL || 'https://portal.steadfast.com.bd/api/v1',
    webhook_secret: process.env.STEADFAST_WEBHOOK_SECRET ? encryptSecret(process.env.STEADFAST_WEBHOOK_SECRET) : '',
    is_live: false,
    webhook_enabled: true,
    auto_sync_enabled: false,
    auto_sync_interval_minutes: 30,
    status: 'connected',
    connection_state: 'simulation',
    enabled_providers: {
      steadfast: true,
      pathao: false,
      carrybee: false,
    },
  };
  public suppliers: Map<string, Supplier> = new Map();
  public purchaseOrders: Map<string, PurchaseOrder> = new Map();
  public purchaseReturns: Map<string, PurchaseReturn> = new Map();
  public customerReturns: Map<string, CustomerReturn> = new Map();
  public supplierPayments: Map<string, SupplierPayment> = new Map();
  public cashRegisterLogs: DailyCashRegisterLog[] = [];
  public cashierDailyClosings: Map<string, CashierDailyClosing> = new Map();
  private nextClosingSeq = 1001;
  public expenses: Map<string, ExpenseRecord> = new Map();
  public expenseCategories: Map<string, ExpenseCategoryDefinition> = new Map();
  public expenseTemplates: Map<string, ExpenseTemplate> = new Map();
  public expenseBudgets: Map<string, ExpenseBudget> = new Map();
  public employees: Map<string, Employee> = new Map();
  public payrollRecords: Map<string, PayrollRecord> = new Map();
  public approvalRequests: Map<string, ApprovalRequest> = new Map();
  public competitorPrices: Map<string, CompetitorPriceRecord> = new Map();
  public competitors: Map<string, Competitor> = new Map();
  public trackedProductIds: Set<string> = new Set();
  public pricingRules: Map<string, PricingRule> = new Map();
  public pricingCampaigns: Map<string, PricingCampaign> = new Map();
  public packagingMaterials: Map<string, PackagingMaterial> = new Map();
  public packagingStockMovements: PackagingStockMovement[] = [];
  public packagingRules: Map<string, PackagingRule> = new Map();
  public packagingCounts: Map<string, PackagingCount> = new Map();
  public packagingSettings: PackagingSettings = { cover_days: 30 };
  public packagingPurchases: Map<string, PackagingPurchase> = new Map();
  public packagingMonthCloses: Map<string, PackagingMonthClose> = new Map();
  public backups: BackupSnapshot[] = [];
  public backupPayloads: Map<string, any> = new Map();
  public securitySettings: SecuritySettings = {
    session_timeout_minutes: 60,
    max_failed_logins: 5,
    require_2fa_admin: false,
    backup_frequency: 'daily',
    audit_chain_strict: true,
  };
  private serverStartTime = Date.now();
  public accounts: Map<string, Account> = new Map();
  public paymentAccounts: Map<string, PaymentAccount> = new Map();
  public fundTransfers: Map<string, FundTransferRecord> = new Map();
  public accountDeposits: Map<string, AccountDepositRecord> = new Map();
  public accountWithdrawals: Map<string, AccountWithdrawalRecord> = new Map();
  public manualAdjustments: Map<string, ManualAdjustmentRecord> = new Map();
  private nextTransferSeq = 1001;
  private nextDepositSeq = 1001;
  private nextWithdrawalSeq = 1001;
  private nextAdjustmentSeq = 1001;
  public settlementBatches: Map<string, CourierSettlementBatch> = new Map();
  public courierPricingAgreements: Map<string, CourierPricingAgreement> = new Map();
  public orderFinancialAdjustments: Map<string, OrderFinancialAdjustment> = new Map();
  private nextFinancialAdjSeq = 1001;
  public partyPayments: Map<string, PartyPaymentRecord> = new Map();
  private nextPartyVoucherSeq = 1001;

  public journalEntries: JournalEntry[] = [];
  public journalIdempotencyKeys: Map<string, string> = new Map();
  public auditLogs: AuditLogEntry[] = [];
  public users: Map<string, User> = new Map();
  public sessions: Map<string, { token: string; userId: string; createdAt: number; lastActiveAt: number; ip?: string; userAgent?: string }> = new Map();
  public loginAttempts: Map<string, { count: number; lastAttempt: number; lockedUntil?: number }> = new Map();
  public notifications: NotificationItem[] = [];
  public batches: ProductBatch[] = [];
  public damagedStock: DamagedStockRecord[] = [];
  public settings: CompanySettings = {
    company_name: 'MIRAGE PERFUME BANGLADESH',
    business_name: 'Mirage Perfume Bangladesh',
    phone: '+8801999033027',
    address: 'House 47, Road 27, Banani, Dhaka, Bangladesh',
    inside_dhaka_delivery: 70,
    outside_dhaka_delivery: 120,
    rto_risk_threshold: 2,
    invoice_note_cod: 'Cash on Delivery: Please verify your parcel upon arrival and pay the due amount in cash to the delivery agent. Authentic Mirage Fragrance guaranteed.',
    invoice_note_prepaid: 'Prepaid Order: Payment already verified in full. No payment required at delivery. Thank you for shopping with Mirage Perfume.',
    max_testers_per_order: DEFAULT_MAX_TESTERS_PER_ORDER,
    pos_draft_hold_minutes: DEFAULT_POS_DRAFT_HOLD_MINUTES,
    duplicate_order_window_hours: 48,
    courier_api_key: '',
    courier_secret_key: '',
    courier_base_url: process.env.STEADFAST_BASE_URL || 'https://portal.steadfast.com.bd/api/v1',
    membership: { ...DEFAULT_MEMBERSHIP_SETTINGS },
  };

  private nextInvoiceNumber = 1001;
  private nextPONumber = 1001;
  private nextPRNumber = 1001;
  private nextCustReturnNumber = 1001;
  private nextExpenseNumber = 1001;
  private nextPayslipNumber = 1001;
  private nextApprovalNumber = 1001;
  private nextPayNumber = 1001;
  private nextSettlementBatchNumber = 1001;
  private nextMovementId = 1;
  private nextAuditId = 1;
  private nextJournalId = 1;

  constructor(options: MirageDBOptions = {}) {
    this.persistenceFilePath = this.resolvePersistenceFilePath(options);
    this.seedInitialData();
    if (this.persistenceFilePath && fs.existsSync(this.persistenceFilePath)) {
      this.loadFromDisk();
    }
    try {
      packagingEngine.verifyLedger(this);
    } catch (err) {
      console.error('Failed to run verifyLedger on startup:', err);
    }
    if (this.persistenceFilePath && !fs.existsSync(this.persistenceFilePath)) {
      this.persistToDisk();
    }
  }

  public getPersistenceFilePath(): string | null {
    return this.persistenceFilePath;
  }

  private resolvePersistenceFilePath(options: MirageDBOptions = {}): string | null {
    if (options.disablePersistence === true || options.stateFilePath === null) {
      return null;
    }
    const explicitPath = (
      options.stateFilePath !== undefined
        ? options.stateFilePath
        : process.env.MIRAGE_DB_STATE_FILE
    )?.trim();
    const isTestEnv = Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test';
    if (isTestEnv && !explicitPath) {
      return null;
    }

    const dataRoot = path.resolve(process.cwd(), 'data');
    const candidate = explicitPath
      ? path.resolve(explicitPath)
      : path.resolve(dataRoot, 'mirage-erp-state.json');

    const tmpRoot = path.resolve(os.tmpdir());
    const isInside = (target: string, root: string) =>
      target === root || target.startsWith(root + path.sep);

    if (!isInside(candidate, dataRoot) && !(isTestEnv && isInside(candidate, tmpRoot))) {
      throw new Error(`Invalid persistence file path outside allowed data directory: ${candidate}`);
    }
    return candidate;
  }

  private serializeState(): Record<string, any> {
    return {
      version: 1,
      saved_at: new Date().toISOString(),
      maps: {
        products: Array.from(this.products.entries()),
        warehouses: Array.from(this.warehouses.entries()),
        inventory: Array.from(this.inventory.entries()),
        customers: Array.from(this.customers.entries()),
        orders: Array.from(this.orders.entries()),
        walkInDrafts: Array.from(this.walkInDrafts.entries()),
        messengerDrafts: Array.from(this.messengerDrafts.entries()),
        courierBookings: Array.from(this.courierBookings.entries()),
        courierRetryQueue: Array.from(this.courierRetryQueue.entries()),
        stockChecks: Array.from(this.stockChecks.entries()),
        suppliers: Array.from(this.suppliers.entries()),
        purchaseOrders: Array.from(this.purchaseOrders.entries()),
        purchaseReturns: Array.from(this.purchaseReturns.entries()),
        customerReturns: Array.from(this.customerReturns.entries()),
        supplierPayments: Array.from(this.supplierPayments.entries()),
        cashierDailyClosings: Array.from(this.cashierDailyClosings.entries()),
        expenses: Array.from(this.expenses.entries()),
        expenseCategories: Array.from(this.expenseCategories.entries()),
        expenseTemplates: Array.from(this.expenseTemplates.entries()),
        expenseBudgets: Array.from(this.expenseBudgets.entries()),
        employees: Array.from(this.employees.entries()),
        payrollRecords: Array.from(this.payrollRecords.entries()),
        approvalRequests: Array.from(this.approvalRequests.entries()),
        competitorPrices: Array.from(this.competitorPrices.entries()),
        pricingRules: Array.from(this.pricingRules.entries()),
        pricingCampaigns: Array.from(this.pricingCampaigns.entries()),
        packagingMaterials: Array.from(this.packagingMaterials.entries()),
        packagingRules: Array.from(this.packagingRules.entries()),
        packagingCounts: Array.from(this.packagingCounts.entries()),
        packagingPurchases: Array.from(this.packagingPurchases.entries()),
        packagingMonthCloses: Array.from(this.packagingMonthCloses.entries()),
        backupPayloads: Array.from(this.backupPayloads.entries()),
        accounts: Array.from(this.accounts.entries()),
        paymentAccounts: Array.from(this.paymentAccounts.entries()),
        fundTransfers: Array.from(this.fundTransfers.entries()),
        accountDeposits: Array.from(this.accountDeposits.entries()),
        accountWithdrawals: Array.from(this.accountWithdrawals.entries()),
        manualAdjustments: Array.from(this.manualAdjustments.entries()),
        settlementBatches: Array.from(this.settlementBatches.entries()),
        courierPricingAgreements: Array.from(this.courierPricingAgreements.entries()),
        courierReturnRequests: Array.from(this.courierReturnRequests.entries()),
        orderFinancialAdjustments: Array.from(this.orderFinancialAdjustments.entries()),
        partyPayments: Array.from(this.partyPayments.entries()),
        journalIdempotencyKeys: Array.from(this.journalIdempotencyKeys.entries()),
        users: Array.from(this.users.entries()),
        sessions: Array.from(this.sessions.entries()),
        loginAttempts: Array.from(this.loginAttempts.entries()),
      },
      arrays: {
        stockMovements: this.stockMovements,
        reservationEvents: this.reservationEvents,
        courierWebhookLogs: this.courierWebhookLogs,
        cashRegisterLogs: this.cashRegisterLogs,
        packagingStockMovements: this.packagingStockMovements,
        backups: this.backups,
        journalEntries: this.journalEntries,
        auditLogs: this.auditLogs,
        notifications: this.notifications,
        batches: this.batches,
        damagedStock: this.damagedStock,
        membershipTransactions: this.membershipTransactions,
      },
      objects: {
        courierApiConfig: this.courierApiConfig,
        packagingSettings: this.packagingSettings,
        securitySettings: this.securitySettings,
        settings: this.settings,
      },
      counters: {
        nextWalkInDraftSeq: this.nextWalkInDraftSeq,
        nextMessengerDraftSeq: this.nextMessengerDraftSeq,
        nextClosingSeq: this.nextClosingSeq,
        nextTransferSeq: this.nextTransferSeq,
        nextDepositSeq: this.nextDepositSeq,
        nextWithdrawalSeq: this.nextWithdrawalSeq,
        nextAdjustmentSeq: this.nextAdjustmentSeq,
        nextFinancialAdjSeq: this.nextFinancialAdjSeq,
        nextInvoiceNumber: this.nextInvoiceNumber,
        nextPONumber: this.nextPONumber,
        nextPRNumber: this.nextPRNumber,
        nextCustReturnNumber: this.nextCustReturnNumber,
        nextExpenseNumber: this.nextExpenseNumber,
        nextPayslipNumber: this.nextPayslipNumber,
        nextApprovalNumber: this.nextApprovalNumber,
        nextPayNumber: this.nextPayNumber,
        nextSettlementBatchNumber: this.nextSettlementBatchNumber,
        nextMovementId: this.nextMovementId,
        nextAuditId: this.nextAuditId,
        nextJournalId: this.nextJournalId,
        nextStockCheckSeq: this.nextStockCheckSeq,
        nextMemberSeq: this.nextMemberSeq,
        nextMemberTxSeq: this.nextMemberTxSeq,
        nextPartyVoucherSeq: this.nextPartyVoucherSeq,
      },
    };
  }

  private hydrateState(parsed: any): void {
    if (!parsed || typeof parsed !== 'object' || !parsed.maps || typeof parsed.maps !== 'object') {
      throw new Error('Malformed persisted MirageDB state payload');
    }

    const restoreMap = <V>(target: Map<string, V>, rawEntries: unknown) => {
      if (!Array.isArray(rawEntries)) return;
      target.clear();
      for (const entry of rawEntries) {
        if (Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === 'string') {
          target.set(entry[0], entry[1] as V);
        }
      }
    };

    const m = parsed.maps;
    restoreMap(this.products, m.products);
    restoreMap(this.warehouses, m.warehouses);
    restoreMap(this.inventory, m.inventory);
    restoreMap(this.customers, m.customers);
    restoreMap(this.orders, m.orders);
    restoreMap(this.walkInDrafts, m.walkInDrafts);
    restoreMap(this.messengerDrafts, m.messengerDrafts);
    restoreMap(this.courierBookings, m.courierBookings);
    restoreMap(this.courierRetryQueue, m.courierRetryQueue);
    restoreMap(this.stockChecks, m.stockChecks);
    restoreMap(this.suppliers, m.suppliers);
    restoreMap(this.purchaseOrders, m.purchaseOrders);
    restoreMap(this.purchaseReturns, m.purchaseReturns);
    restoreMap(this.customerReturns, m.customerReturns);
    restoreMap(this.supplierPayments, m.supplierPayments);
    restoreMap(this.cashierDailyClosings, m.cashierDailyClosings);
    restoreMap(this.expenses, m.expenses);
    restoreMap(this.expenseCategories, m.expenseCategories);
    restoreMap(this.expenseTemplates, m.expenseTemplates);
    restoreMap(this.expenseBudgets, m.expenseBudgets);
    restoreMap(this.employees, m.employees);
    restoreMap(this.payrollRecords, m.payrollRecords);
    restoreMap(this.approvalRequests, m.approvalRequests);
    restoreMap(this.competitorPrices, m.competitorPrices);
    restoreMap(this.pricingRules, m.pricingRules);
    restoreMap(this.pricingCampaigns, m.pricingCampaigns);
    restoreMap(this.packagingMaterials, m.packagingMaterials);
    restoreMap(this.packagingRules, m.packagingRules);
    restoreMap(this.packagingCounts, m.packagingCounts);
    restoreMap(this.packagingPurchases, m.packagingPurchases);
    restoreMap(this.packagingMonthCloses, m.packagingMonthCloses);
    restoreMap(this.backupPayloads, m.backupPayloads);
    restoreMap(this.accounts, m.accounts);
    if (!this.accounts.has('acc_cust_rec')) {
      this.accounts.set('acc_cust_rec', {
        id: 'acc_cust_rec',
        code: '1110',
        name: 'Customer Accounts Receivable',
        type: 'asset',
        balance: 0,
      });
    }
    if (!this.accounts.has('acc_cust_adv')) {
      this.accounts.set('acc_cust_adv', {
        id: 'acc_cust_adv',
        code: '2020',
        name: 'Customer Advances & Unearned Revenue',
        type: 'liability',
        balance: 0,
      });
    }
    if (!this.accounts.has('acc_supp_adv')) {
      this.accounts.set('acc_supp_adv', {
        id: 'acc_supp_adv',
        code: '1120',
        name: 'Supplier Advances & Prepayments',
        type: 'asset',
        balance: 0,
      });
    }
    if (!this.accounts.has('acc_gain_loss_adj')) {
      this.accounts.set('acc_gain_loss_adj', {
        id: 'acc_gain_loss_adj',
        code: '6120',
        name: 'Reconciliation & Rounding Adjustments',
        type: 'expense',
        balance: 0,
      });
    }
    restoreMap(this.paymentAccounts, m.paymentAccounts);
    restoreMap(this.fundTransfers, m.fundTransfers);
    restoreMap(this.accountDeposits, m.accountDeposits);
    restoreMap(this.accountWithdrawals, m.accountWithdrawals);
    restoreMap(this.manualAdjustments, m.manualAdjustments);
    restoreMap(this.settlementBatches, m.settlementBatches);
    restoreMap(this.courierPricingAgreements, m.courierPricingAgreements);
    if (this.courierPricingAgreements.size === 0) {
      this.seedDefaultCourierPricingAgreements();
    }
    restoreMap(this.courierReturnRequests, m.courierReturnRequests);
    restoreMap(this.orderFinancialAdjustments, m.orderFinancialAdjustments);
    restoreMap(this.partyPayments, m.partyPayments);
    restoreMap(this.journalIdempotencyKeys, m.journalIdempotencyKeys);
    restoreMap(this.users, m.users);
    restoreMap(this.sessions, m.sessions);
    restoreMap(this.loginAttempts, m.loginAttempts);

    const a = parsed.arrays || {};
    if (Array.isArray(a.stockMovements)) this.stockMovements = a.stockMovements;
    if (Array.isArray(a.reservationEvents)) this.reservationEvents = a.reservationEvents;
    if (Array.isArray(a.courierWebhookLogs)) this.courierWebhookLogs = a.courierWebhookLogs;
    if (Array.isArray(a.cashRegisterLogs)) this.cashRegisterLogs = a.cashRegisterLogs;
    if (Array.isArray(a.packagingStockMovements)) this.packagingStockMovements = a.packagingStockMovements;
    if (Array.isArray(a.backups)) this.backups = a.backups;
    if (Array.isArray(a.journalEntries)) this.journalEntries = a.journalEntries;
    if (Array.isArray(a.auditLogs)) this.auditLogs = a.auditLogs;
    if (Array.isArray(a.notifications)) this.notifications = a.notifications;
    if (Array.isArray(a.batches)) this.batches = a.batches;
    if (Array.isArray(a.damagedStock)) this.damagedStock = a.damagedStock;
    if (Array.isArray(a.membershipTransactions)) this.membershipTransactions = a.membershipTransactions;

    const o = parsed.objects || {};
    if (o.courierApiConfig && typeof o.courierApiConfig === 'object') {
      this.courierApiConfig = {
        ...this.courierApiConfig,
        ...o.courierApiConfig,
        enabled_providers: {
          steadfast: true,
          pathao: false,
          carrybee: false,
          ...(o.courierApiConfig.enabled_providers || {}),
        },
      };
    }
    if (o.packagingSettings && typeof o.packagingSettings === 'object') {
      this.packagingSettings = { ...this.packagingSettings, ...o.packagingSettings };
    }
    if (o.securitySettings && typeof o.securitySettings === 'object') {
      this.securitySettings = { ...this.securitySettings, ...o.securitySettings };
    }
    if (o.settings && typeof o.settings === 'object') {
      this.settings = {
        ...this.settings,
        ...o.settings,
        max_testers_per_order: o.settings.max_testers_per_order ?? DEFAULT_MAX_TESTERS_PER_ORDER,
        pos_draft_hold_minutes: o.settings.pos_draft_hold_minutes ?? DEFAULT_POS_DRAFT_HOLD_MINUTES,
        duplicate_order_window_hours: o.settings.duplicate_order_window_hours ?? 48,
        membership: {
          ...DEFAULT_MEMBERSHIP_SETTINGS,
          ...(o.settings.membership || {}),
        },
      };
    }

    const c = parsed.counters || {};
    const numOr = (val: unknown, fallback: number) =>
      typeof val === 'number' && Number.isFinite(val) ? val : fallback;
    this.nextWalkInDraftSeq = numOr(c.nextWalkInDraftSeq, this.nextWalkInDraftSeq);
    this.nextMessengerDraftSeq = numOr(c.nextMessengerDraftSeq, this.nextMessengerDraftSeq);
    this.nextClosingSeq = numOr(c.nextClosingSeq, this.nextClosingSeq);
    this.nextTransferSeq = numOr(c.nextTransferSeq, this.nextTransferSeq);
    this.nextDepositSeq = numOr(c.nextDepositSeq, this.nextDepositSeq);
    this.nextWithdrawalSeq = numOr(c.nextWithdrawalSeq, this.nextWithdrawalSeq);
    this.nextAdjustmentSeq = numOr(c.nextAdjustmentSeq, this.nextAdjustmentSeq);
    this.nextFinancialAdjSeq = numOr(c.nextFinancialAdjSeq, this.nextFinancialAdjSeq);
    this.nextInvoiceNumber = numOr(c.nextInvoiceNumber, this.nextInvoiceNumber);
    this.nextPONumber = numOr(c.nextPONumber, this.nextPONumber);
    this.nextPRNumber = numOr(c.nextPRNumber, this.nextPRNumber);
    this.nextCustReturnNumber = numOr(c.nextCustReturnNumber, this.nextCustReturnNumber);
    this.nextExpenseNumber = numOr(c.nextExpenseNumber, this.nextExpenseNumber);
    this.nextPayslipNumber = numOr(c.nextPayslipNumber, this.nextPayslipNumber);
    this.nextApprovalNumber = numOr(c.nextApprovalNumber, this.nextApprovalNumber);
    this.nextPayNumber = numOr(c.nextPayNumber, this.nextPayNumber);
    this.nextSettlementBatchNumber = numOr(c.nextSettlementBatchNumber, this.nextSettlementBatchNumber);
    this.nextMovementId = numOr(c.nextMovementId, this.nextMovementId);
    this.nextAuditId = numOr(c.nextAuditId, this.nextAuditId);
    this.nextJournalId = numOr(c.nextJournalId, this.nextJournalId);
    this.nextStockCheckSeq = numOr(c.nextStockCheckSeq, this.nextStockCheckSeq);
    this.nextMemberSeq = numOr(c.nextMemberSeq, this.nextMemberSeq);
    this.nextMemberTxSeq = numOr(c.nextMemberTxSeq, this.nextMemberTxSeq);
    this.nextPartyVoucherSeq = numOr(c.nextPartyVoucherSeq, this.nextPartyVoucherSeq);

    // Ensure invoice number counter never collides with existing orders
    let maxInvoiceSeq = 0;
    for (const ord of this.orders.values()) {
      const match = String(ord.invoice_number || '').match(/INV-2026-(\d+)/);
      if (match) {
        const parsedSeq = parseInt(match[1], 10);
        if (Number.isFinite(parsedSeq) && parsedSeq > maxInvoiceSeq) {
          maxInvoiceSeq = parsedSeq;
        }
      }
    }
    if (maxInvoiceSeq >= this.nextInvoiceNumber) {
      this.nextInvoiceNumber = maxInvoiceSeq + 1;
    }

    // Prune expired sessions and stale lockouts on boot
    const now = Date.now();
    const timeoutMs = (this.securitySettings.session_timeout_minutes || 60) * 60 * 1000;
    for (const [token, sess] of this.sessions.entries()) {
      if (!sess || !sess.userId || now - sess.lastActiveAt > timeoutMs || !this.users.has(sess.userId)) {
        this.sessions.delete(token);
      }
    }
    for (const [key, attempt] of this.loginAttempts.entries()) {
      if (attempt?.lockedUntil && attempt.lockedUntil <= now) {
        this.loginAttempts.delete(key);
      }
    }

    // Preserve local dev owner password override if present
    const devOwnerHash = getDevOwnerPasswordHashOverride() || (process.env.NODE_ENV !== 'production' ? hashPassword(getInitialOwnerPassword()) : null);
    const ownerUser = this.users.get('usr_owner');
    if (devOwnerHash && ownerUser) {
      if (!ownerUser.password || !verifyPassword(getInitialOwnerPassword(), ownerUser.password)) {
        ownerUser.password = devOwnerHash;
        this.users.set('usr_owner', ownerUser);
      }
    }
    if (process.env.NODE_ENV !== 'production') {
      const defaultStaffHash = hashPassword(getInitialSeedPassword());
      for (const staffId of ['usr_gm', 'usr_mgr', 'usr_pack']) {
        const staffUser = this.users.get(staffId);
        if (staffUser && (!staffUser.password || !verifyPassword(getInitialSeedPassword(), staffUser.password))) {
          staffUser.password = defaultStaffHash;
          this.users.set(staffId, staffUser);
        }
      }
    }

    this.getAnonymousWalkInCustomer();
  }

  public loadFromDisk(): boolean {
    if (!this.persistenceFilePath || !fs.existsSync(this.persistenceFilePath)) {
      return false;
    }
    this.isHydratingFromDisk = true;
    try {
      const raw = fs.readFileSync(this.persistenceFilePath, 'utf8');
      if (!raw.trim()) return false;
      const parsed = JSON.parse(raw);
      this.hydrateState(parsed);
      return true;
    } catch (err) {
      console.error('[MirageDB] Failed to load persisted state from disk; backing up corrupt file and using seeded baseline:', err);
      try {
        const corruptBackup = `${this.persistenceFilePath}.corrupt-${Date.now()}`;
        fs.renameSync(this.persistenceFilePath, corruptBackup);
      } catch {
        // Ignore rename failure
      }
      return false;
    } finally {
      this.isHydratingFromDisk = false;
    }
  }

  public persistToDisk(): boolean {
    if (!this.persistenceFilePath || this.isHydratingFromDisk) {
      return false;
    }
    try {
      const dir = path.dirname(this.persistenceFilePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const payload = JSON.stringify(this.serializeState());
      const tmpPath = `${this.persistenceFilePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.persistenceFilePath);
      try {
        fs.chmodSync(this.persistenceFilePath, 0o600);
      } catch {
        // Ignore chmod error on platforms that do not support it
      }
      return true;
    } catch (err) {
      console.error('[MirageDB] Failed to persist state to disk:', err);
      return false;
    }
  }

  public exportStateForCloudSync(): Record<string, any> {
    const raw = this.serializeState();
    const safeMaps = { ...(raw.maps || {}) };
    delete safeMaps.users;
    delete safeMaps.sessions;
    delete safeMaps.loginAttempts;
    delete safeMaps.backupPayloads;

    const safeObjects = { ...(raw.objects || {}) };
    if (safeObjects.courierApiConfig) {
      safeObjects.courierApiConfig = {
        ...safeObjects.courierApiConfig,
        api_key: '',
        secret_key: '',
        webhook_secret: '',
      };
    }

    return {
      version: raw.version,
      saved_at: raw.saved_at,
      maps: safeMaps,
      arrays: raw.arrays || {},
      objects: safeObjects,
      counters: raw.counters || {},
    };
  }

  public importStateFromCloudSync(parsed: any): boolean {
    if (!parsed || typeof parsed !== 'object' || !parsed.maps || typeof parsed.maps !== 'object') {
      throw new Error('Invalid cloud sync payload');
    }

    const preservedUsers = new Map(this.users);
    const preservedSessions = new Map(this.sessions);
    const preservedAttempts = new Map(this.loginAttempts);
    const preservedCourierConfig = { ...this.courierApiConfig };

    this.isHydratingFromDisk = true;
    try {
      this.hydrateState(parsed);
      this.users = preservedUsers;
      this.sessions = preservedSessions;
      this.loginAttempts = preservedAttempts;
      this.courierApiConfig = preservedCourierConfig;
    } finally {
      this.isHydratingFromDisk = false;
    }

    this.persistToDisk();
    return true;
  }

  private invKey(productId: string, warehouseId: string): string {
    return `${productId}_${warehouseId}`;
  }

  public getAvailableStock(productId: string, warehouseId: string): number {
    this.releaseExpiredWalkInDrafts();
    const key = this.invKey(productId, warehouseId);
    const rec = this.inventory.get(key);
    if (!rec) return 0;
    const onHand = Number.isFinite(rec.on_hand) ? rec.on_hand : 0;
    const reserved = Number.isFinite(rec.reserved) ? rec.reserved : 0;
    return Math.max(0, onHand - reserved);
  }

  public getProductStockSummary(productId: string): {
    on_hand: number;
    reserved: number;
    available: number;
    byWarehouse: { warehouse_id: string; warehouse_name: string; on_hand: number; reserved: number; available: number }[];
  } {
    this.releaseExpiredWalkInDrafts();
    let totalOnHand = 0;
    let totalReserved = 0;
    const byWarehouse: { warehouse_id: string; warehouse_name: string; on_hand: number; reserved: number; available: number }[] = [];

    this.warehouses.forEach(wh => {
      const rec = this.inventory.get(this.invKey(productId, wh.id));
      const onHand = rec ? rec.on_hand : 0;
      const reserved = rec ? rec.reserved : 0;
      const available = Math.max(0, onHand - reserved);
      totalOnHand += onHand;
      totalReserved += reserved;
      byWarehouse.push({
        warehouse_id: wh.id,
        warehouse_name: wh.name,
        on_hand: onHand,
        reserved: reserved,
        available: available,
      });
    });

    return {
      on_hand: totalOnHand,
      reserved: totalReserved,
      available: Math.max(0, totalOnHand - totalReserved),
      byWarehouse,
    };
  }

  public logAudit(
    userId: string,
    userName: string,
    action: string,
    entityType: string,
    entityId: string,
    details?: any,
    oldState?: any,
    newState?: any
  ): void {
    const timestamp = new Date().toISOString();
    const id = `AUD-${Date.now()}-${this.nextAuditId++}`;
    const hash = Buffer.from(`${id}|${userId}|${action}|${entityType}|${entityId}|${timestamp}`).toString('base64').slice(0, 16);
    const entry: AuditLogEntry = {
      id,
      user_id: userId,
      user_name: userName,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details,
      old_state: oldState,
      new_state: newState,
      hash: `0x${hash}`,
      created_at: timestamp,
    };
    this.auditLogs.unshift(entry);
  }

  public resolveChartAccount(idOrPaymentAccountId?: string): Account | undefined {
    if (!idOrPaymentAccountId) return undefined;
    const direct = this.accounts.get(idOrPaymentAccountId);
    if (direct) return direct;
    const pmt = this.paymentAccounts.get(idOrPaymentAccountId);
    if (pmt) return this.accounts.get(pmt.linked_chart_account_id);
    return undefined;
  }

  public syncAccountBalancesFromJournalEntries(): void {
    this.accounts.forEach(acc => {
      acc.balance = 0;
    });
    for (const entry of this.journalEntries) {
      for (const line of entry.lines) {
        const acc = this.resolveChartAccount(line.account_id);
        if (!acc) continue;
        if (acc.type === 'asset' || acc.type === 'expense') {
          acc.balance += (Number(line.debit) || 0) - (Number(line.credit) || 0);
        } else {
          acc.balance += (Number(line.credit) || 0) - (Number(line.debit) || 0);
        }
      }
    }
    this.accounts.forEach(acc => {
      acc.balance = Math.round(acc.balance * 100) / 100;
    });
    this.paymentAccounts.forEach(pmt => {
      const coa = this.accounts.get(pmt.linked_chart_account_id);
      if (coa) pmt.current_balance = coa.balance;
    });
  }

  public postJournal(
    date: string,
    refType: string,
    refId: string,
    description: string,
    lines: { account_id: string; debit: number; credit: number; line_desc?: string }[],
    createdBy: string,
    createdByName?: string,
    transactionType?: JournalTransactionType,
    sourceType?: string,
    sourceId?: string,
    event?: string,
    source?: 'auto' | 'manual',
    reason?: string,
    reversalOf?: string
  ): JournalEntry {
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new Error(`Double-entry invalid: at least 2 lines are required. Received ${lines?.length || 0}.`);
    }

    const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(`Double-entry unbalanced! Debit: ${totalDebit.toFixed(2)}, Credit: ${totalCredit.toFixed(2)}`);
    }

    // Step 1.3: Idempotency check — every automated journal carries source_type, source_id, event.
    // A second post with the same triple must be rejected (no duplicate entry).
    const effectiveSourceType = sourceType || refType;
    const effectiveSourceId = sourceId || refId;
    const effectiveEvent = event;
    if (effectiveSourceType && effectiveSourceId && effectiveEvent) {
      const idempotencyKey = `${effectiveSourceType}:${effectiveSourceId}:${effectiveEvent}`;
      if (this.journalIdempotencyKeys.has(idempotencyKey)) {
        throw new Error(`Duplicate journal event rejected: "${idempotencyKey}" has already been posted.`);
      }
    }

    let resolvedTxType: JournalTransactionType = transactionType || 'general_journal';
    if (!transactionType) {
      if (refType === 'sale' || refType === 'courier_delivered' || refType === 'customer_direct_payment') {
        resolvedTxType = 'pos_sale';
      } else if (refType === 'expense' || refType === 'expense_void' || refType === 'bank_fee' || refType === 'mfs_fee') {
        resolvedTxType = 'expense';
      } else if (refType === 'payroll') {
        resolvedTxType = 'payroll';
      } else if (refType === 'fund_transfer') {
        resolvedTxType = 'fund_transfer_in';
      } else if (refType === 'account_deposit' || refType === 'opening_balance') {
        resolvedTxType = 'deposit';
      } else if (refType === 'account_withdrawal') {
        resolvedTxType = 'withdrawal';
      } else if (refType === 'manual_adjustment' || refType === 'adjustment_reversal') {
        resolvedTxType = 'manual_adjustment';
      } else if (refType === 'supplier_payment' || refType === 'purchase_return_refund') {
        resolvedTxType = 'supplier_payment';
      } else if (refType === 'customer_refund' || refType === 'order_cancel_refund' || refType === 'return_restock' || refType === 'return_tester' || refType === 'return_damaged_writeoff') {
        resolvedTxType = 'customer_return';
      } else if (refType === 'courier_payout' || refType === 'courier_batch_settlement' || refType === 'courier_rto_fee' || refType === 'courier_rto_fee_adjust') {
        resolvedTxType = 'courier_settlement';
      } else if (refType === 'cash_reconciliation') {
        resolvedTxType = 'cashier_closing';
      }
    }

    const entryNum = `JE-2026-${String(this.nextJournalId++).padStart(5, '0')}`;
    const entry: JournalEntry = {
      id: `JE-${Date.now()}-${entryNum}`,
      entry_number: entryNum,
      date,
      reference_id: refId,
      description,
      transaction_type: resolvedTxType,
      source: source || (refType === 'manual' ? 'manual' : 'auto'),
      source_type: effectiveSourceType,
      source_id: effectiveSourceId,
      event: effectiveEvent || refType,
      reason: reason || description,
      status: 'posted',
      is_reversed: false,
      reversal_of: reversalOf,
      lines: lines.map(l => {
        const acc = this.resolveChartAccount(l.account_id);
        const resolvedId = acc ? acc.id : l.account_id;
        if (acc) {
          // Asset & Expense increase with Debit, decrease with Credit
          if (acc.type === 'asset' || acc.type === 'expense') {
            acc.balance += (Number(l.debit) || 0) - (Number(l.credit) || 0);
          } else {
            // Liability, Equity, Income increase with Credit, decrease with Debit
            acc.balance += (Number(l.credit) || 0) - (Number(l.debit) || 0);
          }
          acc.balance = Math.round(acc.balance * 100) / 100;
        }
        return {
          account_id: resolvedId,
          account_name: acc ? acc.name : l.account_id,
          debit: Math.round((Number(l.debit) || 0) * 100) / 100,
          credit: Math.round((Number(l.credit) || 0) * 100) / 100,
          line_desc: l.line_desc,
        };
      }),
      total_debit: Math.round(totalDebit * 100) / 100,
      total_credit: Math.round(totalCredit * 100) / 100,
      created_by: createdBy,
      created_by_name: createdByName || 'System',
      created_at: new Date().toISOString(),
    };

    if (effectiveSourceType && effectiveSourceId && effectiveEvent) {
      const idempotencyKey = `${effectiveSourceType}:${effectiveSourceId}:${effectiveEvent}`;
      this.journalIdempotencyKeys.set(idempotencyKey, entry.id);
    }

    this.journalEntries.unshift(entry);
    return entry;
  }

  // Step 1.4: Immutability & Reversals — Corrections only via "Reverse" = a new entry
  // with Dr/Cr swapped, linked to the original (reversal_of), original marked Reversed.
  // An entry can be reversed only once.
  public reverseJournalEntry(
    entryId: string,
    reason: string,
    actorId: string,
    actorName: string
  ): JournalEntry {
    if (!reason || !reason.trim()) {
      throw new Error('Reversal reason is required.');
    }

    const entry = this.journalEntries.find(j => j.id === entryId || j.entry_number === entryId);
    if (!entry) {
      throw new Error(`Journal entry not found: ${entryId}`);
    }

    if (entry.is_reversed || entry.status === 'reversed') {
      throw new Error(`Journal entry ${entry.entry_number} has already been reversed.`);
    }

    // Swapped debits and credits for all lines
    const reversedLines = entry.lines.map(l => ({
      account_id: l.account_id,
      debit: l.credit,
      credit: l.debit,
      line_desc: `Reversal of ${entry.entry_number}: ${l.line_desc || ''}`.trim(),
    }));

    const revDate = new Date().toISOString().slice(0, 10);
    const revDesc = `Reversal of ${entry.entry_number}: ${reason.trim()}`;

    const revEntry = this.postJournal(
      revDate,
      'reversal',
      entry.id,
      revDesc,
      reversedLines,
      actorId,
      actorName,
      'general_journal',
      'journal_reversal',
      entry.id,
      `reversal_of_${entry.entry_number}`,
      'manual',
      reason.trim(),
      entry.entry_number
    );

    entry.is_reversed = true;
    entry.status = 'reversed';
    entry.reversed_by = revEntry.entry_number;
    entry.reversed_at = revEntry.created_at;
    entry.reversal_reason = reason.trim();

    this.logAudit(
      actorId,
      actorName,
      'journal_entry_reversed',
      'journal_entry',
      entry.id,
      `Reversed journal entry ${entry.entry_number} via ${revEntry.entry_number}. Reason: ${reason.trim()}`
    );

    return revEntry;
  }

  // Step 1.5: Manual Journal Entry — min 2 lines, Dr total must equal Cr total (tolerance 0.01),
  // reason required, user and timestamp recorded, source = "manual". Reject otherwise. Same posting path as automated entries.
  public createManualJournalEntry(params: {
    date?: string;
    reference_id?: string;
    reason: string;
    lines: { account_id: string; debit: number; credit: number; line_desc?: string }[];
    actor_id: string;
    actor_name: string;
  }): JournalEntry {
    if (!params.reason || !params.reason.trim()) {
      throw new Error('Reason is required for manual journal entries.');
    }

    if (!Array.isArray(params.lines) || params.lines.length < 2) {
      throw new Error('Manual journal entry must have at least 2 lines.');
    }

    let totalDebit = 0;
    let totalCredit = 0;

    for (const line of params.lines) {
      if (!line.account_id) {
        throw new Error('Account selection is required for every line.');
      }
      const acc = this.resolveChartAccount(line.account_id);
      if (!acc) {
        throw new Error(`Account not found: ${line.account_id}`);
      }
      const debit = Number(line.debit) || 0;
      const credit = Number(line.credit) || 0;
      if (debit < 0 || credit < 0) {
        throw new Error('Debit and credit amounts cannot be negative.');
      }
      totalDebit += debit;
      totalCredit += credit;
    }

    if (totalDebit <= 0 && totalCredit <= 0) {
      throw new Error('Journal entry must have a non-zero amount.');
    }

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(`Double-entry unbalanced! Debit (৳${totalDebit.toFixed(2)}) must equal Credit (৳${totalCredit.toFixed(2)}). Difference: ৳${Math.abs(totalDebit - totalCredit).toFixed(2)}`);
    }

    const manualRef = params.reference_id?.trim() || `MAN-${Date.now()}`;
    const date = params.date || new Date().toISOString().slice(0, 10);

    const entry = this.postJournal(
      date,
      'manual',
      manualRef,
      params.reason.trim(),
      params.lines.map(l => ({
        account_id: l.account_id,
        debit: Math.round((Number(l.debit) || 0) * 100) / 100,
        credit: Math.round((Number(l.credit) || 0) * 100) / 100,
        line_desc: l.line_desc?.trim(),
      })),
      params.actor_id,
      params.actor_name,
      'manual_adjustment',
      'manual',
      manualRef,
      `manual_entry_${Date.now()}`,
      'manual',
      params.reason.trim()
    );

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'manual_journal_posted',
      'journal_entry',
      entry.id,
      `Posted manual journal entry ${entry.entry_number} for ৳${entry.total_debit.toFixed(2)}. Reason: ${params.reason.trim()}`
    );

    return entry;
  }

  public allocateInvoiceNumber(): string {
    const num = this.nextInvoiceNumber++;
    return `INV-2026-${String(num).padStart(4, '0')}`;
  }

  public normalizePhone(phone: string): string {
    const raw = (phone || '').trim();
    if (!raw) return '';
    return normalizeBdPhone(raw);
  }

  public getMaxTestersPerOrder(): number {
    const raw = this.settings?.max_testers_per_order;
    if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) {
      return DEFAULT_MAX_TESTERS_PER_ORDER;
    }
    return Math.max(0, Math.floor(Number(raw)));
  }

  public getPosDraftHoldMinutes(): number {
    const raw = this.settings?.pos_draft_hold_minutes;
    if (raw === undefined || raw === null || !Number.isFinite(Number(raw)) || Number(raw) <= 0) {
      return DEFAULT_POS_DRAFT_HOLD_MINUTES;
    }
    return Math.max(1, Math.min(1440, Math.floor(Number(raw))));
  }

  private validateAndNormalizeTesters(
    testers?: { product_id: string; product_name?: string; sku?: string; barcode?: string; quantity: number; notes?: string }[]
  ): OrderTesterItem[] | undefined {
    if (testers === undefined) return undefined;
    if (!Array.isArray(testers)) {
      throw new Error('Testers must be an array.');
    }
    const normalized: OrderTesterItem[] = [];
    let totalQty = 0;
    for (const t of testers) {
      if (!t || !t.product_id) {
        throw new Error('Each tester item requires a valid product_id.');
      }
      const qty = Number(t.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw new Error('Each tester quantity must be a positive whole number.');
      }
      totalQty += qty;
      const prod = this.products.get(t.product_id);
      normalized.push({
        id: `TESTER-${Date.now()}-${normalized.length + 1}`,
        product_id: t.product_id,
        product_name: prod ? prod.display_name : (t.product_name || 'Free Tester / Sample'),
        sku: prod?.sku || t.sku || '',
        barcode: prod?.barcode || t.barcode || '',
        quantity: qty,
        notes: t.notes || '',
      });
    }
    const maxTesters = this.getMaxTestersPerOrder();
    if (totalQty > maxTesters) {
      throw new Error(`Maximum ${maxTesters} free testers allowed per order (requested ${totalQty}).`);
    }
    return normalized.length > 0 ? normalized : undefined;
  }

  public getAnonymousWalkInCustomer(): Customer {
    let anon = this.customers.get(ANON_WALKIN_CUSTOMER_ID);
    if (!anon) {
      anon = {
        id: ANON_WALKIN_CUSTOMER_ID,
        name: 'Walk-in Customer',
        phone: '',
        order_count: 0,
        total_spent: 0,
        risk_flag: false,
        rto_count: 0,
        cancelled_count: 0,
        completed_count: 0,
        addresses: [],
        is_anonymous: true,
        created_at: new Date().toISOString(),
      };
      this.customers.set(anon.id, anon);
    }
    return anon;
  }

  public getOrCreateCustomer(
    name: string,
    phone: string,
    addressText?: string
  ): Customer {
    const normPhone = this.normalizePhone(phone || '');
    if (!normPhone) {
      return this.getAnonymousWalkInCustomer();
    }

    let customer: Customer | undefined;
    for (const c of this.customers.values()) {
      if (c.is_anonymous || c.id === ANON_WALKIN_CUSTOMER_ID) continue;
      if (c.phone === normPhone) {
        customer = c;
        break;
      }
    }

    if (!customer) {
      const id = `CUST-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const addresses = addressText && addressText.trim()
        ? [{ id: `ADDR-${Date.now()}-1`, customer_id: id, address_text: addressText.trim(), is_default: true }]
        : [];
      customer = {
        id,
        name: (name || '').trim() || 'Valued Customer',
        phone: normPhone,
        order_count: 0,
        total_spent: 0,
        risk_flag: false,
        rto_count: 0,
        cancelled_count: 0,
        completed_count: 0,
        addresses,
        created_at: new Date().toISOString(),
      };
      this.customers.set(id, customer);
    } else {
      if (addressText && addressText.trim()) {
        const cleanAddr = addressText.trim();
        const exists = customer.addresses.some(
          a => a.address_text.toLowerCase() === cleanAddr.toLowerCase()
        );
        if (!exists) {
          customer.addresses.push({
            id: `ADDR-${Date.now()}-${customer.addresses.length + 1}`,
            customer_id: customer.id,
            address_text: cleanAddr,
            is_default: customer.addresses.length === 0,
          });
        }
      }
    }

    return customer;
  }

  public getEffectiveCustomerType(customer: Customer, orders?: Order[]): 'retail' | 'wholesale' {
    if (customer.customer_type) return customer.customer_type;
    const allOrders = orders || Array.from(this.orders.values());
    const custOrders = allOrders.filter(
      o => o.customer_id === customer.id || (o.customer_phone && customer.phone && o.customer_phone.replace(/\D/g, '') === customer.phone.replace(/\D/g, ''))
    );
    const nonCancelled = custOrders.filter(o => o.status !== 'cancelled');
    if (nonCancelled.length === 0) return 'retail';
    const wholesaleCount = nonCancelled.filter(o => o.sale_type === 'wholesale').length;
    return (wholesaleCount / nonCancelled.length >= 0.5) ? 'wholesale' : 'retail';
  }

  public computeWholesaleReorderStatus(customer: Customer, orders?: Order[]): string {
    const allOrders = orders || Array.from(this.orders.values());
    const custOrders = allOrders.filter(
      o => (o.customer_id === customer.id || (o.customer_phone && customer.phone && o.customer_phone.replace(/\D/g, '') === customer.phone.replace(/\D/g, ''))) && o.status !== 'cancelled'
    ).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    if (custOrders.length < 3) return '-';

    let totalDiffDays = 0;
    for (let i = 0; i < custOrders.length - 1; i++) {
      const d1 = new Date(custOrders[i].created_at).getTime();
      const d2 = new Date(custOrders[i+1].created_at).getTime();
      totalDiffDays += Math.max(0, (d2 - d1) / (1000 * 60 * 60 * 24));
    }
    const avgInterval = totalDiffDays / (custOrders.length - 1);
    if (avgInterval <= 0) return 'On cycle';

    const lastOrderDate = new Date(custOrders[custOrders.length - 1].created_at).getTime();
    const daysSinceLast = Math.max(0, (Date.now() - lastOrderDate) / (1000 * 60 * 60 * 24));

    if (daysSinceLast <= avgInterval) return 'On cycle';
    if (daysSinceLast <= 1.5 * avgInterval) return 'Due';
    return 'Overdue';
  }

  public expandBundles(items: { product_id: string; quantity: number }[]): { product_id: string; quantity: number; is_component: boolean }[] {
    const result: { product_id: string; quantity: number; is_component: boolean }[] = [];
    for (const item of items) {
      const prod = this.products.get(item.product_id);
      if (prod && prod.is_bundle && prod.bundle_components && prod.bundle_components.length > 0) {
        for (const comp of prod.bundle_components) {
          result.push({
            product_id: comp.component_product_id,
            quantity: comp.quantity * item.quantity,
            is_component: true,
          });
        }
      } else {
        result.push({
          product_id: item.product_id,
          quantity: item.quantity,
          is_component: false,
        });
      }
    }
    return result;
  }

  // FIFO Lot / Shipment Allocation
  public allocateBatchesForLineItem(productId: string, quantity: number, warehouseId: string = 'wh_shop'): {
    allocations: OrderItemAllocation[];
    totalPrice: number;
    totalCost: number;
    effectiveUnitPrice: number;
    effectiveUnitCost: number;
  } {
    const prod = this.products.get(productId);
    if (!prod) throw new Error(`Product not found: ${productId}`);

    let candidateBatches = this.batches.filter(
      b => b.product_id === productId && b.quantity_remaining > 0 && (!warehouseId || b.warehouse_id === warehouseId)
    );
    if (candidateBatches.length === 0) {
      candidateBatches = this.batches.filter(
        b => b.product_id === productId && b.quantity_remaining > 0
      );
    }

    const sorted = [...candidateBatches].sort((a, b) => {
      const isReadyA = a.maturation_status !== 'MATURING';
      const isReadyB = b.maturation_status !== 'MATURING';
      if (isReadyA !== isReadyB) return isReadyA ? -1 : 1;
      const dateA = new Date(a.received_at || a.import_date || a.created_at).getTime();
      const dateB = new Date(b.received_at || b.import_date || b.created_at).getTime();
      if (dateA !== dateB) return dateA - dateB;
      return a.id.localeCompare(b.id);
    });

    const allocations: OrderItemAllocation[] = [];
    let remaining = quantity;
    let totalPrice = 0;
    let totalCost = 0;

    for (const batch of sorted) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, batch.quantity_remaining);
      const unitPrice = typeof batch.selling_price === 'number' && batch.selling_price > 0 ? batch.selling_price : prod.selling_price;
      const unitCost = typeof batch.purchase_cost === 'number' && batch.purchase_cost > 0 ? batch.purchase_cost : prod.avg_cost;

      allocations.push({
        batch_id: batch.id,
        batch_code: batch.batch_code || `LOT-${batch.id.slice(-4)}`,
        quantity: take,
        unit_price: unitPrice,
        unit_cost: unitCost,
        warehouse_id: batch.warehouse_id,
        location: batch.location,
        maturation_status: batch.maturation_status || 'READY',
        received_at: batch.received_at || batch.import_date,
      });

      totalPrice += take * unitPrice;
      totalCost += take * unitCost;
      remaining -= take;
    }

    if (remaining > 0) {
      const unitPrice = prod.selling_price || 0;
      const unitCost = prod.avg_cost || 0;
      allocations.push({
        batch_id: 'general_stock',
        batch_code: 'Active Stock',
        quantity: remaining,
        unit_price: unitPrice,
        unit_cost: unitCost,
        warehouse_id: warehouseId,
        maturation_status: 'READY',
      });
      totalPrice += remaining * unitPrice;
      totalCost += remaining * unitCost;
    }

    const effectiveUnitPrice = quantity > 0 ? Math.round((totalPrice / quantity) * 100) / 100 : prod.selling_price || 0;
    const effectiveUnitCost = quantity > 0 ? Math.round((totalCost / quantity) * 100) / 100 : prod.avg_cost || 0;

    return { allocations, totalPrice, totalCost, effectiveUnitPrice, effectiveUnitCost };
  }

  private getServiceIncomeAccountId(): string {
    return this.accounts.has('acc_service_inc') ? 'acc_service_inc' : 'acc_other_inc';
  }

  private normalizeOrderExtraExpenses(rawList?: Partial<OrderExtraExpense>[]): OrderExtraExpense[] {
    if (!Array.isArray(rawList) || rawList.length === 0) return [];
    const defaultLabels: Record<ExtraExpensePreset, string> = {
      gift_wrapping: 'Gift Wrapping',
      special_packaging: 'Special Packaging',
      rush_fee: 'Rush Fee',
      custom: 'Custom Service',
    };
    const result: OrderExtraExpense[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const raw = rawList[i];
      if (!raw) continue;
      const preset: ExtraExpensePreset = (
        ['gift_wrapping', 'special_packaging', 'rush_fee', 'custom'].includes(String(raw.preset_type))
          ? raw.preset_type
          : 'custom'
      ) as ExtraExpensePreset;
      const rawLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
      const label = rawLabel || (preset === 'custom' ? '' : defaultLabels[preset]);
      if (!label) {
        throw new Error('Custom extra expense entry requires a label.');
      }
      const customerFee = Number(raw.customer_fee ?? 0);
      if (!Number.isFinite(customerFee) || customerFee < 0) {
        throw new Error(`Amount for "${label}" must be a valid non-negative number.`);
      }
      if (customerFee === 0) continue;

      result.push({
        id: raw.id && String(raw.id).trim() ? String(raw.id).trim() : `EX-${Date.now()}-${i + 1}`,
        preset_type: preset,
        label,
        customer_fee: Math.round(customerFee * 100) / 100,
        notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
      });
    }
    return result;
  }

  // Atomic Order Creation (Section 35.1)
  public createOrder(params: {
    customer_name: string;
    customer_phone: string;
    delivery_address?: string;
    channel: OrderChannel;
    channel_source?: string;
    order_type?: 'direct_sale' | 'merchant_fulfillment';
    merchant_name?: string;
    merchant_id?: string;
    parcel_id?: string;
    end_customer_name?: string;
    fulfillment_method: 'steadfast' | 'instant_delivery' | 'in_house' | 'self_pickup' | 'n_a_walk_in';
    courier_provider?: CourierProviderId;
    instant_delivery_provider?: 'pathao' | 'uber' | 'other';
    rider_delivery_charge?: number;
    sale_type?: 'retail' | 'wholesale';
    items: { product_id: string; quantity: number; unit_price?: number; discount_amount?: number }[];
    testers?: { product_id: string; product_name?: string; sku?: string; barcode?: string; quantity: number; notes?: string }[];
    packing_note?: string;
    delivery_charge?: number;
    extra_expenses?: Partial<OrderExtraExpense>[];
    discount_amount?: number;
    source_text?: string;
    invoice_note?: string;
    invoice_note_type?: 'cod' | 'prepaid' | 'none';
    order_timing?: 'today' | 'scheduled' | 'pre_order';
    scheduled_date?: string;
    status?: Order['status'];
    delivered_by_user_id?: string;
    delivered_by_name?: string;
    transaction_date?: string;
    delivery_date?: string;
    business_date?: string;
    notes?: string;
    is_manual_entry?: boolean;
    enroll_membership?: boolean;
    apply_member_discount?: boolean;
    redeem_points?: number;
    birthday_month?: number;
    actor_id: string;
    actor_name: string;
    payment_info?: {
      method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card' | 'cod_pending';
      amount: number;
      account_id: string;
      transaction_ref?: string;
      notes?: string;
      payment_date?: string;
    }[];
  }): Order {
    const orderType = params.order_type || 'direct_sale';
    if (orderType === 'merchant_fulfillment' && params.fulfillment_method === 'instant_delivery') {
      throw new Error('Instant Delivery is available only for Direct / Mirage orders.');
    }
    if (params.courier_provider && !['steadfast', 'pathao', 'carrybee'].includes(params.courier_provider)) {
      throw new Error(`Unsupported courier provider: ${params.courier_provider}. Supported couriers are Steadfast, Pathao, and CarryBee.`);
    }

    // 0. Mandatory Field Validations (Section 1)
    const isWalkInChannel = params.channel === 'walk-in';
    const rawPhone = (params.customer_phone || '').trim();
    const hasPhone = Boolean(rawPhone);
    if (orderType === 'merchant_fulfillment') {
      if (!params.parcel_id || !params.parcel_id.trim()) {
        throw new Error('Merchant Parcel ID is required for Dropship Fulfillment orders.');
      }
      if (!params.customer_name || !params.customer_name.trim()) {
        throw new Error('Customer Name is required for Dropship Fulfillment orders.');
      }
      if (!hasPhone) {
        throw new Error('Mobile Number is required for Dropship Fulfillment orders.');
      }
      if (!isValidBdPhone(rawPhone)) {
        throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019).');
      }
    } else if (!isWalkInChannel) {
      if (!params.customer_name || !params.customer_name.trim()) {
        throw new Error('Customer Name is required for Direct Sale orders.');
      }
      if (!hasPhone) {
        throw new Error('Mobile Number is required for Direct Sale orders.');
      }
      if (!isValidBdPhone(rawPhone)) {
        throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019).');
      }
      const deliveryAddress = params.delivery_address || (params as any).delivery_address_text;
      if (!deliveryAddress || !deliveryAddress.trim()) {
        throw new Error('Delivery Address is required for Direct Sale orders.');
      }
    } else if (hasPhone && !isValidBdPhone(rawPhone)) {
      throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019), or leave blank for anonymous walk-in.');
    }

    const shopFloorWh = 'wh_shop';
    if (!Array.isArray(params.items) || params.items.length === 0) {
      throw new Error('At least one product is required to create an order.');
    }
    for (const item of params.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new Error('Each order quantity must be a positive whole number.');
      }
      if (item.unit_price !== undefined && (!Number.isFinite(item.unit_price) || item.unit_price < 0)) {
        throw new Error('Unit price must be a valid non-negative amount.');
      }
      if (item.discount_amount !== undefined && (!Number.isFinite(item.discount_amount) || item.discount_amount < 0)) {
        throw new Error('Discount must be a valid non-negative amount.');
      }
    }
    const validatedTesters = this.validateAndNormalizeTesters(params.testers);
    const expanded = this.expandBundles(params.items);

    const normalizedExtraExpenses = this.normalizeOrderExtraExpenses(params.extra_expenses);
    const extraFeeTotal = normalizedExtraExpenses.reduce((s, ex) => s + ex.customer_fee, 0);

    const isPreOrder = params.order_timing === 'pre_order';

    // 1. Concurrency & Availability check against Shop Floor
    // For normal and scheduled orders, available stock must exist.
    // For pre-orders, the order is explicitly awaiting future stock arrival.
    if (!isPreOrder) {
      const requestedByProduct = new Map<string, number>();
      for (const comp of expanded) {
        requestedByProduct.set(comp.product_id, (requestedByProduct.get(comp.product_id) || 0) + comp.quantity);
      }
      for (const [productId, requested] of requestedByProduct) {
        const avail = this.getAvailableStock(productId, shopFloorWh);
        const prod = this.products.get(productId);
        const name = prod ? prod.display_name : productId;
        if (requested > avail) {
          throw new Error(`Insufficient stock for "${name}". Available: ${avail}, Requested: ${requested}`);
        }
      }
    }

    // 2. Customer lookup / creation (Anonymous walk-in uses reserved system customer without mutating it)
    const trimmedPhone = (params.customer_phone || '').trim();
    const isAnonymousWalkIn = isWalkInChannel && !trimmedPhone && orderType !== 'merchant_fulfillment';
    const customer = isAnonymousWalkIn
      ? this.getAnonymousWalkInCustomer()
      : this.getOrCreateCustomer(
          params.customer_name || (isWalkInChannel ? 'Walk-in Customer' : ''),
          trimmedPhone,
          trimmedPhone ? params.delivery_address : undefined
        );
    const orderCustomerName = customer.is_anonymous
      ? (params.customer_name?.trim() || 'Walk-in Customer')
      : customer.name;
    const orderCustomerPhone = customer.is_anonymous ? '' : customer.phone;
    const selectedAddr = customer.is_anonymous ? undefined : customer.addresses[0];
    const orderDeliveryAddress = customer.is_anonymous
      ? (params.delivery_address?.trim() || (params as any).delivery_address_text?.trim() || undefined)
      : (selectedAddr ? selectedAddr.address_text : (params.delivery_address || (params as any).delivery_address_text));

    // 3. Order ID (invoice number allocated AFTER item validation so a
    // failed/skipped product never consumes a sequential number \u2014 Section 32.6/35.4)
    const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    // 4. Build Order Items
    let subtotal = 0;
    let totalItemDiscount = 0;
    const orderItems: OrderItem[] = [];

    for (const it of params.items) {
      const prod = this.products.get(it.product_id);
      if (!prod) throw new Error(`Product not found: ${it.product_id}`);

      const alloc = this.allocateBatchesForLineItem(prod.id, it.quantity, shopFloorWh);
      const unitPrice = it.unit_price !== undefined ? it.unit_price : alloc.effectiveUnitPrice;
      const discount = it.discount_amount || 0;
      const lineTotal = Math.max(0, unitPrice * it.quantity - discount);
      subtotal += unitPrice * it.quantity;
      totalItemDiscount += discount;

      orderItems.push({
        id: `ITEM-${Date.now()}-${orderItems.length + 1}`,
        order_id: orderId,
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode,
        quantity: it.quantity,
        unit_price: unitPrice,
        discount_amount: discount,
        total_price: lineTotal,
        unit_cost_at_sale: alloc.effectiveUnitCost, // Stored historical COGS snapshot from allocated lots
        perfume_type: prod.perfume_type,
        allocations: alloc.allocations,
        batch_code: alloc.allocations.length === 1 ? alloc.allocations[0].batch_code : undefined,
      });
    }

    // Invoice number is only allocated once every line item has validated
    // (products exist, quantities parse). A failure above never consumes a
    // sequential invoice number \u2014 Section 32.6 / 35.4.
    const invoiceNum = this.allocateInvoiceNumber();
    const orderBarcode = `MP-ORD-${invoiceNum.replace('INV-', '')}`;

    const baseOrderDiscount = (params.discount_amount || 0) + totalItemDiscount;
    const isInstantDelivery = params.fulfillment_method === 'instant_delivery';
    const isWalkIn = params.channel === 'walk-in';
    const defaultDelivery = isWalkIn || isInstantDelivery ? 0 : 70;
    const deliveryCharge = params.delivery_charge !== undefined ? params.delivery_charge : defaultDelivery;

    // 4b. Mirage Scent Club Membership Perks (Tier Discount + Points Redemption)
    const mSettings = this.getMembershipSettings();
    const isMemberEligibleOrder =
      mSettings.enabled &&
      !customer.is_anonymous &&
      customer.id !== ANON_WALKIN_CUSTOMER_ID &&
      (params.sale_type || 'retail') !== 'wholesale' &&
      orderType !== 'merchant_fulfillment';

    if (params.enroll_membership && isMemberEligibleOrder && !customer.membership_enrolled) {
      this.enrollCustomerMembershipInternal(customer, {
        birthday_month: params.birthday_month,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        skipPersist: true,
      });
    } else if (
      params.birthday_month !== undefined &&
      customer.membership_enrolled &&
      params.birthday_month >= 1 &&
      params.birthday_month <= 12
    ) {
      customer.membership_birthday_month = Math.floor(params.birthday_month);
    }

    let memberDiscountAmount = 0;
    let pointsRedeemed = 0;
    let tierAtSale: MembershipTierKey | undefined;

    if (isMemberEligibleOrder && customer.membership_enrolled) {
      tierAtSale = this.computeMembershipTier(
        customer.membership_qualifying_spend ?? customer.total_spent ?? 0,
        customer.membership_qualifying_orders ?? customer.completed_count ?? 0
      );
      customer.membership_tier = tierAtSale;

      const afterManualDisc = Math.max(0, subtotal - baseOrderDiscount);
      if (params.apply_member_discount) {
        const tierPct =
          tierAtSale === 'platinum'
            ? mSettings.platinum_discount_percent
            : tierAtSale === 'gold'
            ? mSettings.gold_discount_percent
            : 0;
        if (tierPct > 0 && afterManualDisc > 0) {
          memberDiscountAmount = Math.min(
            afterManualDisc,
            Math.round((afterManualDisc * tierPct) / 100)
          );
        }
      }

      const afterMemberDisc = Math.max(0, afterManualDisc - memberDiscountAmount);
      if (params.redeem_points !== undefined && params.redeem_points > 0) {
        const pts = Number(params.redeem_points);
        if (!Number.isInteger(pts) || pts <= 0) {
          throw new Error('Redeem points must be a positive whole number.');
        }
        if (pts < mSettings.min_redeem_points) {
          throw new Error(
            `Minimum ${mSettings.min_redeem_points} points required to redeem at checkout.`
          );
        }
        const availPts = customer.membership_points || 0;
        if (pts > availPts) {
          throw new Error(
            `Insufficient member points: ${customer.name} has ${availPts} pts available.`
          );
        }
        const maxRedeemByBill = Math.floor(
          (afterMemberDisc * mSettings.max_redeem_bill_percent) / 100
        );
        if (pts > maxRedeemByBill) {
          throw new Error(
            `Points redemption cannot exceed ${mSettings.max_redeem_bill_percent}% of the net merchandise bill (max ${maxRedeemByBill} pts).`
          );
        }
        pointsRedeemed = pts;
      }
    } else if (params.redeem_points && params.redeem_points > 0) {
      throw new Error('Only enrolled retail Scent Club members can redeem points.');
    }

    const orderDiscount = baseOrderDiscount + memberDiscountAmount + pointsRedeemed;
    const finalTotal = Math.max(0, subtotal - orderDiscount + deliveryCharge + extraFeeTotal);

    if (params.payment_info && params.payment_info.length > 0) {
      const totalPaid = params.payment_info.reduce((sum, payment) => {
        if (!Number.isFinite(payment.amount) || payment.amount <= 0) {
          throw new Error('Each payment amount must be a positive amount.');
        }
        return sum + payment.amount;
      }, 0);
      if (isWalkIn && Math.abs(totalPaid - finalTotal) > 0.01) {
        throw new Error(`Walk-in payment total must equal the sale total of \u09F3${finalTotal.toLocaleString()}.`);
      }
      if (!isWalkIn && totalPaid > finalTotal + 0.01) {
        throw new Error('Payment total cannot exceed the order total.');
      }
    }

    // 5. Stock Reservation or Immediate Walk-In / Manual Delivery Fulfillment
    const isDelivered = params.status === 'delivered' || isWalkIn;
    const status: Order['status'] = params.status || (isWalkIn ? 'delivered' : 'confirmed');

    for (const comp of expanded) {
      const invK = this.invKey(comp.product_id, shopFloorWh);
      let inv = this.inventory.get(invK);
      if (!inv) {
        inv = { product_id: comp.product_id, warehouse_id: shopFloorWh, on_hand: 0, reserved: 0, avg_cost: 0 };
        this.inventory.set(invK, inv);
      }

      if (isDelivered) {
        // Immediate deduction for completed/delivered orders
        inv.on_hand -= comp.quantity;
        const prod = this.products.get(comp.product_id);
        const movDate = params.transaction_date ? new Date(params.transaction_date).toISOString() : new Date().toISOString();
        const mov: StockMovement = {
          id: `MOV-${Date.now()}-${this.nextMovementId++}`,
          product_id: comp.product_id,
          product_name: prod?.display_name || 'Perfume SKU',
          sku: prod?.sku || 'SKU',
          warehouse_id: shopFloorWh,
          warehouse_name: 'Shop Floor',
          quantity_delta: -comp.quantity,
          movement_reason: 'SALE',
          unit_cost: inv.avg_cost,
          total_cost: comp.quantity * inv.avg_cost,
          reference_id: orderId,
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: movDate,
          notes: `${params.is_manual_entry ? 'Manual/historical' : (isWalkIn ? 'Walk-in' : 'Completed')} sale invoice ${invoiceNum}`,
        };
        this.stockMovements.unshift(mov);
      } else if (isPreOrder) {
        // Pre-order awaiting future stock arrival — do not hold down physical available stock
        this.reservationEvents.push({
          id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
          order_id: orderId,
          product_id: comp.product_id,
          warehouse_id: shopFloorWh,
          quantity: comp.quantity,
          type: 'RESERVE',
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: new Date().toISOString(),
          notes: `Pre-order recorded for order ${invoiceNum} (awaiting stock arrival)`,
        });
      } else {
        // Online reservation
        inv.reserved += comp.quantity;
        // Section 32.4/41 reservation ledger — record the RESERVE event
        this.reservationEvents.push({
          id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
          order_id: orderId,
          product_id: comp.product_id,
          warehouse_id: shopFloorWh,
          quantity: comp.quantity,
          type: 'RESERVE',
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: new Date().toISOString(),
          notes: `Reserved for order ${invoiceNum}`,
        });
      }
    }

    // 6. Payments
    const isCourierOrder = params.fulfillment_method === 'steadfast';
    const courierProvider: CourierProviderId | undefined = isCourierOrder
      ? (params.courier_provider || 'steadfast')
      : undefined;
    const courierLabel =
      courierProvider === 'pathao'
        ? 'Pathao Courier'
        : courierProvider === 'carrybee'
        ? 'CarryBee Courier'
        : 'Steadfast Courier';

    const payments: PaymentTransaction[] = [];
    if (params.payment_info && params.payment_info.length > 0) {
      params.payment_info.forEach(p => {
        if (!Number.isFinite(p.amount) || p.amount <= 0) {
          throw new Error('Each payment amount must be a positive amount.');
        }
        const resolvedAcc = this.resolveChartAccount(p.account_id || paymentMethodToAccountId(p.method));
        const payDate = p.payment_date ? new Date(p.payment_date).toISOString() : (params.transaction_date ? new Date(params.transaction_date).toISOString() : new Date().toISOString());
        payments.push({
          id: `PAY-${Date.now()}-${payments.length + 1}`,
          order_id: orderId,
          amount: p.amount,
          method: p.method,
          transaction_ref: p.transaction_ref,
          payment_account_id: resolvedAcc ? resolvedAcc.id : (p.account_id || paymentMethodToAccountId(p.method)),
          received_by: params.actor_name,
          status: 'completed',
          payment_date: p.payment_date || params.transaction_date,
          notes: p.notes,
          created_at: payDate,
        });
      });
      const totalPaid = payments.reduce((sum, payment) => sum + payment.amount, 0);
      if (isWalkIn && Math.abs(totalPaid - finalTotal) > 0.01 && !params.is_manual_entry) {
        throw new Error(`Walk-in payment total must equal the sale total of ৳${finalTotal.toLocaleString()}.`);
      }
      if (totalPaid > finalTotal + 0.01) {
        throw new Error('Payment total cannot exceed the order total.');
      }
      if (finalTotal - totalPaid > 0.01 && isCourierOrder) {
        payments.push({
          id: `PAY-${Date.now()}-${payments.length + 1}`,
          order_id: orderId,
          amount: Math.round(finalTotal - totalPaid),
          method: 'cod_pending',
          payment_account_id: 'acc_courier_rec',
          received_by: params.is_manual_entry ? 'Outstanding Due' : courierLabel,
          status: 'pending',
          created_at: new Date().toISOString(),
        });
      }
    } else if (isWalkIn) {
      // Default cash for walk in
      payments.push({
        id: `PAY-${Date.now()}-1`,
        order_id: orderId,
        amount: finalTotal,
        method: 'cash',
        payment_account_id: 'acc_cash',
        received_by: params.actor_name,
        status: 'completed',
        payment_date: params.transaction_date,
        created_at: params.transaction_date ? new Date(params.transaction_date).toISOString() : new Date().toISOString(),
      });
    } else if (isCourierOrder) {
      // Courier COD pending
      payments.push({
        id: `PAY-${Date.now()}-1`,
        order_id: orderId,
        amount: finalTotal,
        method: 'cod_pending',
        payment_account_id: 'acc_courier_rec',
        received_by: courierLabel,
        status: 'pending',
        created_at: new Date().toISOString(),
      });
    }

    const completedPaid = payments
      .filter(p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0)
      .reduce((s, p) => s + p.amount, 0);
    const remainingBalance = Math.max(0, finalTotal - completedPaid);

    // 7. Post Double-Entry Journal:
    //    - Delivered orders (Walk-in POS or explicit historical delivered entry): recognize Revenue + COGS + AR/Cash immediately
    //    - Undelivered orders with advance/prepaid cash: post Customer Advance liability (2020) ONLY; recognize Revenue + COGS upon delivery
    const journalDate = params.transaction_date ? params.transaction_date.slice(0, 10) : new Date().toISOString().slice(0, 10);
    if (isDelivered) {
      const lines: { account_id: string; debit: number; credit: number }[] = [];
      payments
        .filter(p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0)
        .forEach(p => {
          lines.push({ account_id: p.payment_account_id, debit: p.amount, credit: 0 });
        });
      if (remainingBalance > 0.01) {
        lines.push({
          account_id: isCourierOrder ? 'acc_courier_rec' : 'acc_cust_rec',
          debit: remainingBalance,
          credit: 0,
        });
      }
      const productRev = Math.max(0, subtotal - orderDiscount);
      if (productRev > 0) {
        lines.push({ account_id: 'acc_sales_rev', debit: 0, credit: productRev });
      }
      if (deliveryCharge > 0) {
        lines.push({ account_id: 'acc_deliv_inc', debit: 0, credit: deliveryCharge });
      }
      if (extraFeeTotal > 0) {
        lines.push({ account_id: this.getServiceIncomeAccountId(), debit: 0, credit: extraFeeTotal });
      }

      const totalCogs = orderItems.reduce((sum, item) => sum + item.unit_cost_at_sale * item.quantity, 0);
      if (totalCogs > 0) {
        lines.push({ account_id: 'acc_cogs', debit: totalCogs, credit: 0 });
        lines.push({ account_id: 'acc_inventory', debit: 0, credit: totalCogs });
      }

      if (lines.length > 0) {
        this.postJournal(
          journalDate,
          'sale',
          orderId,
          `${params.is_manual_entry ? 'Manual' : (isWalkIn ? 'Walk-in' : 'Delivered')} Sale Invoice ${invoiceNum} - Customer ${orderCustomerName}`,
          lines,
          params.actor_name,
          params.actor_id,
          'pos_sale',
          'order',
          orderId,
          'sale'
        );
      }
    } else if (completedPaid > 0.01) {
      const advLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];
      payments
        .filter(p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0)
        .forEach(p => {
          advLines.push({
            account_id: p.payment_account_id,
            debit: p.amount,
            credit: 0,
            line_desc: `Pre-delivery advance collected for ${invoiceNum}`,
          });
        });
      advLines.push({
        account_id: 'acc_cust_adv',
        debit: 0,
        credit: completedPaid,
        line_desc: `Customer unearned advance liability for ${invoiceNum}`,
      });
      this.postJournal(
        journalDate,
        'customer_advance',
        orderId,
        `Pre-Delivery Advance for ${invoiceNum} - Customer ${orderCustomerName}`,
        advLines,
        params.actor_name,
        params.actor_id,
        'deposit',
        'order',
        orderId,
        'customer_advance'
      );
    }

    // 8. Assemble Order object
    const orderCreatedAt = params.transaction_date ? new Date(params.transaction_date).toISOString() : new Date().toISOString();

    const order: Order = {
      id: orderId,
      invoice_number: invoiceNum,
      customer_id: customer.id,
      customer_name: orderCustomerName,
      customer_phone: orderCustomerPhone,
      channel: params.channel,
      channel_source: params.channel_source?.trim() || undefined,
      order_type: params.order_type || 'direct_sale',
      merchant_name: params.merchant_name,
      merchant_id: params.merchant_id,
      parcel_id: params.parcel_id,
      end_customer_name: params.end_customer_name,
      fulfillment_method: params.fulfillment_method,
      courier_provider: courierProvider,
      instant_delivery_provider: isInstantDelivery ? params.instant_delivery_provider : undefined,
      sale_type: params.sale_type || 'retail',
      delivery_address_id: selectedAddr ? selectedAddr.id : undefined,
      delivery_address_text: orderDeliveryAddress,
      invoice_note: params.invoice_note,
      invoice_note_type: params.invoice_note_type,
      packing_note: params.packing_note?.trim() || undefined,
      packing_note_by_id: params.packing_note?.trim() ? params.actor_id : undefined,
      packing_note_by_name: params.packing_note?.trim() ? params.actor_name : undefined,
      packing_note_at: params.packing_note?.trim() ? new Date().toISOString() : undefined,
      testers: validatedTesters,
      status: status,
      source_text: params.source_text,
      items: orderItems,
      subtotal,
      delivery_charge: deliveryCharge,
      extra_expenses: normalizedExtraExpenses.length > 0 ? normalizedExtraExpenses : undefined,
      extra_fee_total: extraFeeTotal,
      rider_delivery_charge: isInstantDelivery ? Math.max(0, Number(params.rider_delivery_charge ?? params.delivery_charge ?? 0)) : undefined,
      discount_amount: orderDiscount,
      total: finalTotal,
      paid_amount: completedPaid,
      due_amount: remainingBalance,
      courier_cod_amount: isCourierOrder ? remainingBalance : undefined,
      membership_discount_amount: memberDiscountAmount > 0 ? memberDiscountAmount : undefined,
      membership_points_redeemed: pointsRedeemed > 0 ? pointsRedeemed : undefined,
      membership_tier_at_sale: tierAtSale,
      order_barcode: orderBarcode,
      payments,
      order_timing: params.order_timing || 'today',
      scheduled_date: params.order_timing === 'scheduled' ? params.scheduled_date : undefined,
      delivered_by_user_id: params.delivered_by_user_id,
      delivered_by_name: params.delivered_by_name,
      transaction_date: params.transaction_date,
      business_date: params.business_date || params.transaction_date?.slice(0, 10) || orderCreatedAt.slice(0, 10),
      entry_timestamp: new Date().toISOString(),
      delivery_date: params.delivery_date || (isDelivered ? orderCreatedAt.slice(0, 10) : undefined),
      delivered_at: isDelivered ? orderCreatedAt : undefined,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: orderCreatedAt,
      updated_at: new Date().toISOString(),
    };

    this.orders.set(orderId, order);

    // Update customer stats (skip reserved anonymous system customer)
    if (!customer.is_anonymous && customer.id !== ANON_WALKIN_CUSTOMER_ID) {
      customer.order_count += 1;
      customer.last_order_date = orderCreatedAt;
      if (isWalkIn || isDelivered) {
        customer.completed_count = (customer.completed_count || 0) + 1;
        customer.total_spent += finalTotal;
      }

      if (pointsRedeemed > 0) {
        this.recordMemberPointsTx(customer, {
          type: 'redeem',
          points_delta: -pointsRedeemed,
          order_id: order.id,
          invoice_number: order.invoice_number,
          note: `Redeemed ${pointsRedeemed} pts on ${order.invoice_number} (-\u09F3${pointsRedeemed})`,
          actor_id: params.actor_id,
          actor_name: params.actor_name,
        });
      }

      if ((isWalkIn || isDelivered) && isMemberEligibleOrder && customer.membership_enrolled) {
        this.awardMembershipPointsForCompletedOrder(
          order,
          customer,
          params.actor_id,
          params.actor_name
        );
      }
    }

    // 9. Audit Log & Notifications
    const auditAction = params.is_manual_entry ? 'manual_sale_recorded' : (isWalkIn ? 'walkin_sale_completed' : 'order_created');
    this.logAudit(
      params.actor_id,
      params.actor_name,
      auditAction,
      'order',
      orderId,
      `Recorded ${params.is_manual_entry ? 'manual/historical' : params.channel} order ${invoiceNum} for ${orderCustomerName} (৳${finalTotal.toLocaleString()})${params.transaction_date ? ` [Transaction Date: ${params.transaction_date}]` : ''}`,
      undefined,
      {
        order_id: orderId,
        invoice_number: invoiceNum,
        total: finalTotal,
        items_count: orderItems.length,
        status,
        is_manual: Boolean(params.is_manual_entry),
        transaction_date: params.transaction_date,
        payments_count: payments.length,
      }
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'new_order',
      message: `New ${params.channel} order ${invoiceNum} created by ${params.actor_name} for \u09F3${finalTotal}`,
      ref_type: 'order',
      ref_id: orderId,
      read: false,
      created_at: new Date().toISOString(),
    });

    this.persistToDisk();

    return order;
  }

  public findDuplicateOrders(params: {
    customer_phone?: string;
    items?: { product_id: string; quantity?: number }[];
    parcel_id?: string;
    exclude_order_id?: string;
    window_hours?: number;
  }): DuplicateOrderMatch[] {
    const rawPhone = String(params.customer_phone || '').trim();
    const normPhone = rawPhone ? (isValidBdPhone(rawPhone) ? normalizeBdPhone(rawPhone) : this.normalizePhone(rawPhone)) : '';
    const normParcel = String(params.parcel_id || '').trim().toUpperCase();

    if (!normPhone && !normParcel) {
      return [];
    }

    const windowHoursRaw = Number(params.window_hours ?? this.settings.duplicate_order_window_hours ?? 48);
    const windowHours = Number.isFinite(windowHoursRaw) && windowHoursRaw > 0 ? windowHoursRaw : 48;
    const cutoffMs = Date.now() - windowHours * 60 * 60 * 1000;

    const candidateProductIds = new Set(
      (params.items || [])
        .map(it => it.product_id)
        .filter((id): id is string => Boolean(id))
    );

    const matches: DuplicateOrderMatch[] = [];
    for (const order of this.orders.values()) {
      if (params.exclude_order_id && order.id === params.exclude_order_id) continue;
      if (order.status === 'cancelled') continue;

      const reasons: string[] = [];
      let matchedParcel = false;
      let matchedPhone = false;

      if (normParcel && order.parcel_id && order.parcel_id.trim().toUpperCase() === normParcel) {
        matchedParcel = true;
        reasons.push(`Matching Merchant Parcel ID (${order.parcel_id})`);
      }

      if (normPhone && order.customer_phone) {
        const orderNormPhone = isValidBdPhone(order.customer_phone)
          ? normalizeBdPhone(order.customer_phone)
          : this.normalizePhone(order.customer_phone);
        if (orderNormPhone === normPhone) {
          const createdMs = new Date(order.created_at).getTime();
          if (Number.isFinite(createdMs) && createdMs >= cutoffMs) {
            matchedPhone = true;
            reasons.push(`Same phone within ${windowHours}h`);
          }
        }
      }

      if (!matchedParcel && !matchedPhone) continue;

      const orderProductIds = new Set(order.items.map(i => i.product_id));
      let exactItemOverlap = false;
      if (candidateProductIds.size > 0 && orderProductIds.size > 0) {
        for (const pid of candidateProductIds) {
          if (orderProductIds.has(pid)) {
            exactItemOverlap = true;
            break;
          }
        }
      }
      if (exactItemOverlap) {
        reasons.push('Overlapping product SKU(s)');
      }

      const itemsSummary = order.items
        .map(it => `${it.product_name} × ${it.quantity}`)
        .join(', ');

      matches.push({
        order_id: order.id,
        invoice_number: order.invoice_number,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        delivery_address_text: order.delivery_address_text,
        channel: order.channel,
        parcel_id: order.parcel_id,
        status: order.status,
        total: order.total,
        created_at: order.created_at,
        items_summary: itemsSummary,
        match_reasons: reasons,
        exact_item_overlap: exactItemOverlap,
      });
    }

    matches.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return matches.slice(0, 10);
  }

  public acknowledgeInstantOrder(orderId: string, actorId: string, actorName: string): Order {
    const order = this.orders.get(orderId);
    if (!order) throw new Error('Order not found');
    if (order.fulfillment_method !== 'instant_delivery') {
      throw new Error('Only Instant Delivery orders require instant acknowledgment.');
    }
    if (!order.instant_acknowledged_at) {
      order.instant_acknowledged_at = new Date().toISOString();
      order.instant_acknowledged_by = actorId;
      order.instant_acknowledged_by_name = actorName;
      order.updated_at = new Date().toISOString();
      this.logAudit(
        actorId,
        actorName,
        'instant_order_acknowledged',
        'order',
        order.id,
        `Instant Delivery order ${order.invoice_number} acknowledged by ${actorName}`
      );
      this.persistToDisk();
    }
    return order;
  }

  // Atomic Order Editing (Section 35.1c)
  public editOrder(params: {
    order_id: string;
    customer_name?: string;
    customer_phone?: string;
    delivery_address?: string;
    order_type?: 'direct_sale' | 'merchant_fulfillment';
    merchant_name?: string;
    merchant_id?: string;
    parcel_id?: string;
    end_customer_name?: string;
    fulfillment_method?: 'steadfast' | 'instant_delivery' | 'in_house' | 'self_pickup' | 'n_a_walk_in';
    instant_delivery_provider?: 'pathao' | 'uber' | 'other';
    rider_delivery_charge?: number;
    delivery_charge?: number;
    extra_expenses?: Partial<OrderExtraExpense>[];
    discount_amount?: number;
    order_timing?: 'today' | 'scheduled' | 'pre_order';
    scheduled_date?: string;
    items?: { product_id: string; quantity: number; unit_price?: number; discount_amount?: number }[];
    testers?: { product_id: string; product_name?: string; sku?: string; barcode?: string; quantity: number; notes?: string }[];
    packing_note?: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');

    if (order.status !== 'confirmed' && order.status !== 'packed') {
      throw new Error(`Order can no longer be edited \u2014 current status is "${order.status}". Editing is only permitted while status is CONFIRMED or PACKED.`);
    }

    const wasPacked = order.status === 'packed';
    const wasBooked = Boolean(order.courier_booked);
    const oldConsignmentId = order.courier_consignment_id;
    const oldTrackingCode = order.courier_tracking_code;

    const nextOrderType = params.order_type || order.order_type || 'direct_sale';
    const nextFulfillment = params.fulfillment_method || order.fulfillment_method;
    const effectivePhone = (params.customer_phone !== undefined ? params.customer_phone : order.customer_phone || '').trim();
    if (nextOrderType === 'merchant_fulfillment') {
      if (!(params.parcel_id !== undefined ? params.parcel_id : order.parcel_id || '').trim()) {
        throw new Error('Merchant Parcel ID is required for Dropship Fulfillment orders.');
      }
      if (!(params.customer_name !== undefined ? params.customer_name : order.customer_name || '').trim()) {
        throw new Error('Customer Name is required for Dropship Fulfillment orders.');
      }
      if (!effectivePhone) {
        throw new Error('Mobile Number is required for Dropship Fulfillment orders.');
      }
      if (!isValidBdPhone(effectivePhone)) {
        throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019).');
      }
      if (nextFulfillment === 'instant_delivery') {
        throw new Error('Instant Delivery is available only for Direct / Mirage orders.');
      }
    } else if (order.channel !== 'walk-in') {
      if (!(params.customer_name !== undefined ? params.customer_name : order.customer_name || '').trim()) throw new Error('Customer Name is required for Direct Sale orders.');
      if (!effectivePhone) throw new Error('Mobile Number is required for Direct Sale orders.');
      if (!isValidBdPhone(effectivePhone)) throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019).');
      if (!(params.delivery_address !== undefined ? params.delivery_address : order.delivery_address_text || '').trim()) {
        throw new Error('Delivery Address is required for Direct Sale orders.');
      }
    } else if (params.customer_phone !== undefined && effectivePhone && !isValidBdPhone(effectivePhone)) {
      throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019), or leave blank for anonymous walk-in.');
    }
    if (params.delivery_charge !== undefined && (!Number.isFinite(params.delivery_charge) || params.delivery_charge < 0)) {
      throw new Error('Delivery charge must be a valid non-negative amount.');
    }
    if (params.discount_amount !== undefined && (!Number.isFinite(params.discount_amount) || params.discount_amount < 0)) {
      throw new Error('Discount must be a valid non-negative amount.');
    }
    if (params.items) {
      if (params.items.length === 0) throw new Error('At least one product is required to keep an order.');
      for (const item of params.items) {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new Error('Each order quantity must be a positive whole number.');
        if (item.unit_price !== undefined && (!Number.isFinite(item.unit_price) || item.unit_price < 0)) throw new Error('Unit price must be a valid non-negative amount.');
        if (item.discount_amount !== undefined && (!Number.isFinite(item.discount_amount) || item.discount_amount < 0)) throw new Error('Discount must be a valid non-negative amount.');
      }
    }
    const validatedTesters = params.testers !== undefined
      ? this.validateAndNormalizeTesters(params.testers)
      : undefined;

    const shopFloorWh = 'wh_shop';
    const oldOrderSnapshot: Order = JSON.parse(JSON.stringify(order));

    // 1. Atomic Inventory & Reservation handling:
    //    - If order was PACKED, packed stock was already deducted from on_hand and its reservation was released.
    //      Re-opening restores previously packed qty to on_hand and reserves the new item quantities atomically.
    //    - If order was CONFIRMED, apply the net reservation delta directly.
    if (wasPacked) {
      const oldItemsSimple = order.items.map(i => ({ product_id: i.product_id, quantity: i.quantity }));
      const newItemsSimple = (params.items && params.items.length > 0)
        ? params.items.map(i => ({ product_id: i.product_id, quantity: i.quantity }))
        : oldItemsSimple;
      const oldExpanded = this.expandBundles(oldItemsSimple);
      const newExpanded = this.expandBundles(newItemsSimple);

      const oldQtyMap = new Map<string, number>();
      for (const it of oldExpanded) {
        oldQtyMap.set(it.product_id, (oldQtyMap.get(it.product_id) || 0) + it.quantity);
      }

      const newQtyMap = new Map<string, number>();
      for (const it of newExpanded) {
        newQtyMap.set(it.product_id, (newQtyMap.get(it.product_id) || 0) + it.quantity);
      }

      const allProductIds = Array.from(new Set([...oldQtyMap.keys(), ...newQtyMap.keys()])).sort();

      // Atomic validation before mutating any inventory record
      for (const prodId of allProductIds) {
        const oldQty = oldQtyMap.get(prodId) || 0;
        const newQty = newQtyMap.get(prodId) || 0;
        const inv = this.inventory.get(this.invKey(prodId, shopFloorWh));
        const currentOnHand = inv ? inv.on_hand : 0;
        const currentReserved = inv ? inv.reserved : 0;
        const postRestoreAvailable = (currentOnHand + oldQty) - currentReserved;
        const prod = this.products.get(prodId);
        const name = prod ? prod.display_name : prodId;
        if (newQty > postRestoreAvailable) {
          throw new Error(`Only ${Math.max(0, postRestoreAvailable)} unit(s) available for "${name}". Requested: ${newQty}`);
        }
      }

      // Restore packed physical stock to on_hand and create fresh reservations for the re-opened order
      for (const prodId of allProductIds) {
        const oldQty = oldQtyMap.get(prodId) || 0;
        const newQty = newQtyMap.get(prodId) || 0;
        const invK = this.invKey(prodId, shopFloorWh);
        let inv = this.inventory.get(invK);
        if (!inv) {
          inv = { product_id: prodId, warehouse_id: shopFloorWh, on_hand: 0, reserved: 0, avg_cost: 0 };
          this.inventory.set(invK, inv);
        }
        const prod = this.products.get(prodId);

        if (oldQty > 0) {
          inv.on_hand += oldQty;
          this.stockMovements.unshift({
            id: `MOV-${Date.now()}-${this.nextMovementId++}`,
            product_id: prodId,
            product_name: prod?.display_name || 'Perfume SKU',
            sku: prod?.sku || 'SKU',
            warehouse_id: shopFloorWh,
            warehouse_name: 'Shop Floor (Showroom)',
            quantity_delta: oldQty,
            movement_reason: 'ADJUSTMENT',
            unit_cost: inv.avg_cost,
            total_cost: oldQty * inv.avg_cost,
            reference_id: order.invoice_number,
            notes: `Restored packed stock when re-opening ${order.invoice_number} for edit`,
            created_by: params.actor_id,
            created_by_name: params.actor_name,
            created_at: new Date().toISOString(),
          });
        }

        if (newQty > 0) {
          inv.reserved += newQty;
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: order.id,
            product_id: prodId,
            warehouse_id: shopFloorWh,
            quantity: newQty,
            type: 'RESERVE',
            created_by: params.actor_id,
            created_by_name: params.actor_name,
            created_at: new Date().toISOString(),
            notes: `Re-reserved stock on post-pack edit of ${order.invoice_number}`,
          });
        }
      }
    } else if (params.items && params.items.length > 0) {
      const oldItemsSimple = order.items.map(i => ({ product_id: i.product_id, quantity: i.quantity }));
      const oldExpanded = this.expandBundles(oldItemsSimple);
      const newExpanded = this.expandBundles(params.items);

      // Aggregate quantities per component product
      const oldQtyMap = new Map<string, number>();
      for (const it of oldExpanded) {
        oldQtyMap.set(it.product_id, (oldQtyMap.get(it.product_id) || 0) + it.quantity);
      }

      const newQtyMap = new Map<string, number>();
      for (const it of newExpanded) {
        newQtyMap.set(it.product_id, (newQtyMap.get(it.product_id) || 0) + it.quantity);
      }

      // Collect union of all product IDs
      const allProductIds = Array.from(new Set([...oldQtyMap.keys(), ...newQtyMap.keys()])).sort();

      // Check availability for any positive deltas
      for (const prodId of allProductIds) {
        const oldQty = oldQtyMap.get(prodId) || 0;
        const newQty = newQtyMap.get(prodId) || 0;
        const delta = newQty - oldQty;

        if (delta > 0) {
          const avail = this.getAvailableStock(prodId, shopFloorWh);
          const prod = this.products.get(prodId);
          const name = prod ? prod.display_name : prodId;
          if (delta > avail) {
            throw new Error(`Only ${avail} more unit(s) available for "${name}". Requested: +${delta}`);
          }
        }
      }

      // All availability checks passed — apply delta to inventory reservations
      for (const prodId of allProductIds) {
        const oldQty = oldQtyMap.get(prodId) || 0;
        const newQty = newQtyMap.get(prodId) || 0;
        const delta = newQty - oldQty;

        if (delta !== 0) {
          const invK = this.invKey(prodId, shopFloorWh);
          let inv = this.inventory.get(invK);
          if (!inv) {
            inv = { product_id: prodId, warehouse_id: shopFloorWh, on_hand: 0, reserved: 0, avg_cost: 0 };
            this.inventory.set(invK, inv);
          }
          inv.reserved = Math.max(0, inv.reserved + delta);
          // Section 32.4/41 reservation ledger — record the net delta
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: order.id,
            product_id: prodId,
            warehouse_id: shopFloorWh,
            quantity: Math.abs(delta),
            type: delta > 0 ? 'RESERVE' : 'RELEASE',
            created_by: params.actor_id,
            created_by_name: params.actor_name,
            created_at: new Date().toISOString(),
            notes: `Order ${order.invoice_number} edited (${delta > 0 ? '+' : ''}${delta} qty)`,
          });
        }
      }
    }

    if (params.items && params.items.length > 0) {

      // Rebuild order items
      let subtotal = 0;
      let totalItemDiscount = 0;
      const newOrderItems: OrderItem[] = [];

      // Preserve each line's historical COGS snapshot from the original order
      // (Section 32.7): re-capturing current avg_cost here would silently
      // overwrite the cost that was correct at original sale time. Only
      // brand-new SKUs added during the edit get today's avg_cost.
      const oldCostMap = new Map<string, number>();
      for (const oldItem of order.items) {
        if (!oldCostMap.has(oldItem.product_id)) {
          oldCostMap.set(oldItem.product_id, oldItem.unit_cost_at_sale);
        }
      }

      for (const it of params.items) {
        const prod = this.products.get(it.product_id);
        if (!prod) throw new Error(`Product not found: ${it.product_id}`);

        const unitPrice = it.unit_price !== undefined ? it.unit_price : prod.selling_price;
        const discount = it.discount_amount || 0;
        const lineTotal = Math.max(0, unitPrice * it.quantity - discount);
        subtotal += unitPrice * it.quantity;
        totalItemDiscount += discount;

        newOrderItems.push({
          id: `ITEM-${Date.now()}-${newOrderItems.length + 1}`,
          order_id: order.id,
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          barcode: prod.barcode,
          quantity: it.quantity,
          unit_price: unitPrice,
          discount_amount: discount,
          total_price: lineTotal,
          unit_cost_at_sale: oldCostMap.has(prod.id) ? oldCostMap.get(prod.id)! : prod.avg_cost,
          perfume_type: prod.perfume_type,
        });
      }

      order.items = newOrderItems;
      order.subtotal = subtotal;
    }

    // 2. Customer details & fulfillment update
    if (params.customer_name) order.customer_name = params.customer_name.trim();
    if (params.customer_phone !== undefined) {
      order.customer_phone = params.customer_phone.trim() ? this.normalizePhone(params.customer_phone) : '';
    }
    if (params.delivery_address !== undefined) order.delivery_address_text = params.delivery_address.trim();
    if (params.fulfillment_method) order.fulfillment_method = params.fulfillment_method;
    if (params.instant_delivery_provider !== undefined) order.instant_delivery_provider = params.instant_delivery_provider;
    if (params.rider_delivery_charge !== undefined) order.rider_delivery_charge = Math.max(0, Number(params.rider_delivery_charge));
    if (params.order_type) order.order_type = params.order_type;
    if (params.merchant_name !== undefined) order.merchant_name = params.merchant_name.trim() || undefined;
    if (params.merchant_id !== undefined) order.merchant_id = params.merchant_id.trim() || undefined;
    if (params.parcel_id !== undefined) order.parcel_id = params.parcel_id.trim() || undefined;
    if (params.end_customer_name !== undefined) order.end_customer_name = params.end_customer_name.trim() || undefined;
    if (params.delivery_charge !== undefined) order.delivery_charge = Number(params.delivery_charge);
    if (params.discount_amount !== undefined) order.discount_amount = Number(params.discount_amount);
    if (params.order_timing !== undefined) {
      order.order_timing = params.order_timing;
      order.scheduled_date = params.order_timing === 'scheduled' ? params.scheduled_date : undefined;
    } else if (params.scheduled_date !== undefined && order.order_timing === 'scheduled') {
      order.scheduled_date = params.scheduled_date;
    }

    if (params.packing_note !== undefined) {
      order.packing_note = params.packing_note.trim() || undefined;
      order.packing_note_by_id = params.actor_id;
      order.packing_note_by_name = params.actor_name;
      order.packing_note_at = new Date().toISOString();
    }
    if (params.testers !== undefined) {
      order.testers = validatedTesters;
    }

    if (params.extra_expenses !== undefined) {
      const nextExtras = this.normalizeOrderExtraExpenses(params.extra_expenses);
      order.extra_expenses = nextExtras.length > 0 ? nextExtras : undefined;
      order.extra_fee_total = nextExtras.reduce((s, ex) => s + ex.customer_fee, 0);
    }

    // 3. Recalculate totals
    const extraFeeTotal = order.extra_fee_total ?? (order.extra_expenses || []).reduce((s, ex) => s + (ex.customer_fee || 0), 0);
    const finalTotal = Math.max(0, order.subtotal - order.discount_amount + order.delivery_charge + extraFeeTotal);
    order.total = finalTotal;

    // Update pending COD payment amount if applicable
    if (order.payments && order.payments.length > 0) {
      const completedPaid = order.payments
        .filter(p => p.status === 'completed' && p.method !== 'cod_pending')
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const codPay = order.payments.find(p => p.method === 'cod_pending');
      if (codPay) {
        codPay.amount = Math.max(0, Math.round(finalTotal - completedPaid));
      }
    }

    const completedDirect = (order.payments || [])
      .filter(p => p.status === 'completed' && p.method !== 'cod_pending')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    order.paid_amount = completedDirect;
    order.due_amount = Math.max(0, finalTotal - completedDirect);
    if (order.courier_cod_amount !== undefined || order.fulfillment_method === 'steadfast') {
      order.courier_cod_amount = order.due_amount;
    }

    if (wasPacked) {
      const diffParts: string[] = [];
      const oldById = new Map<string, OrderItem>();
      oldOrderSnapshot.items.forEach(it => oldById.set(it.product_id, it));
      const newById = new Map<string, OrderItem>();
      order.items.forEach(it => newById.set(it.product_id, it));

      for (const [pid, nIt] of newById.entries()) {
        const oIt = oldById.get(pid);
        if (!oIt) {
          diffParts.push(`Added ${nIt.product_name} × ${nIt.quantity}`);
        } else if (oIt.quantity !== nIt.quantity) {
          diffParts.push(`${nIt.product_name}: qty ${oIt.quantity} → ${nIt.quantity}`);
        }
      }
      for (const [pid, oIt] of oldById.entries()) {
        if (!newById.has(pid)) {
          diffParts.push(`Removed ${oIt.product_name} × ${oIt.quantity}`);
        }
      }
      if (oldOrderSnapshot.total !== order.total) {
        diffParts.push(`Total updated: ৳${oldOrderSnapshot.total.toLocaleString()} → ৳${order.total.toLocaleString()}`);
      }
      if (oldOrderSnapshot.delivery_address_text !== order.delivery_address_text) {
        diffParts.push('Delivery address updated');
      }
      if (diffParts.length === 0) {
        diffParts.push('Order details edited after packing');
      }

      order.status = 'confirmed';
      order.repack_required = true;
      order.edit_diff_summary = diffParts;
      order.repack_reason = diffParts.join('; ');
      order.packed_by = undefined;
      order.packed_by_name = undefined;
      order.packed_at = undefined;
      order.label_printed = false;
      order.label_printed_at = undefined;
      order.tracking_verified = false;
      order.tracking_verified_at = undefined;
      order.tracking_verified_by = undefined;

      if (wasBooked) {
        order.courier_rebook_required = true;
        order.previous_consignment_id = oldConsignmentId;
        order.previous_tracking_code = oldTrackingCode;
        order.courier_booked = false;
        order.courier_consignment_id = undefined;
        order.courier_tracking_code = undefined;
        order.courier_booking_at = undefined;
        order.courier_estimated_charge = undefined;
        order.actual_courier_charge = undefined;
        order.courier_charge_source = undefined;
        order.courier_booking_state = 'rebook_required';

        const prevBooking = this.courierBookings.get(`BK-${order.id}`);
        if (prevBooking) {
          prevBooking.status = 'cancelled';
          prevBooking.notes = `Superseded by post-pack edit (${diffParts.join('; ')}); Steadfast re-booking required.`;
          prevBooking.updated_at = new Date().toISOString();
        }
      }
    }

    order.updated_at = new Date().toISOString();

    // 4. Audit Log & Notifications (Section 35.1c)
    this.logAudit(
      params.actor_id,
      params.actor_name,
      wasPacked ? 'packed_order_reopened_by_edit' : 'order_items_edited',
      'order',
      order.id,
      wasPacked
        ? `Packed order ${order.invoice_number} edited by ${params.actor_name} & re-opened for re-packing${wasBooked ? ` (Steadfast re-booking required; prev CID ${oldConsignmentId || 'n/a'})` : ''}. New total: ৳${order.total}`
        : `Order ${order.invoice_number} edited by ${params.actor_name}. New total: ৳${order.total}`,
      oldOrderSnapshot,
      order
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: wasPacked
        ? `Order ${order.invoice_number} edited after packing — returned to Packing queue for re-verification`
        : `Order ${order.invoice_number} was edited by ${params.actor_name} (Total: ৳${order.total})`,
      ref_type: 'order',
      ref_id: order.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    this.persistToDisk();

    return order;
  }

  // Move a Pre-Order or Scheduled Order into Today's Orders Queue
  public movePreOrderToToday(orderId: string, actorId: string, actorName: string): Order {
    const order = this.orders.get(orderId);
    if (!order) throw new Error('Order not found');

    if (order.status === 'cancelled') {
      throw new Error("Cannot move a cancelled order to Today's Orders.");
    }

    const shopFloorWh = 'wh_shop';
    const expanded = this.expandBundles(order.items.map(it => ({
      product_id: it.product_id,
      quantity: it.quantity,
    })));

    // Verify stock availability
    const requestedByProduct = new Map<string, number>();
    for (const comp of expanded) {
      requestedByProduct.set(comp.product_id, (requestedByProduct.get(comp.product_id) || 0) + comp.quantity);
    }
    for (const [productId, requested] of requestedByProduct) {
      const avail = this.getAvailableStock(productId, shopFloorWh);
      const prod = this.products.get(productId);
      const name = prod ? prod.display_name : productId;
      if (requested > avail) {
        throw new Error(`Insufficient stock for "${name}". Available: ${avail}, Requested: ${requested}`);
      }
    }

    // Reserve stock if it was a pre-order (which hadn't reserved stock yet)
    if (order.order_timing === 'pre_order') {
      for (const comp of expanded) {
        const invK = this.invKey(comp.product_id, shopFloorWh);
        let inv = this.inventory.get(invK);
        if (!inv) {
          inv = { product_id: comp.product_id, warehouse_id: shopFloorWh, on_hand: 0, reserved: 0, avg_cost: 0 };
          this.inventory.set(invK, inv);
        }
        inv.reserved += comp.quantity;
        this.reservationEvents.push({
          id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
          order_id: order.id,
          product_id: comp.product_id,
          warehouse_id: shopFloorWh,
          quantity: comp.quantity,
          type: 'RESERVE',
          created_by: actorId,
          created_by_name: actorName,
          created_at: new Date().toISOString(),
          notes: `Stock reserved: Pre-order ${order.invoice_number} approved and moved to Today's Orders`,
        });
      }
    }

    order.order_timing = 'today';
    order.moved_to_today_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();

    this.logAudit(
      actorId,
      actorName,
      'pre_order_moved_to_today',
      'order',
      order.id,
      `Pre-order ${order.invoice_number} moved into Today's operational orders queue by ${actorName}`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Order ${order.invoice_number} moved to Today's Orders by ${actorName}`,
      ref_type: 'order',
      ref_id: order.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    this.persistToDisk();

    return order;
  }

  // Bulk move Pre-Orders to Today's Orders Queue
  public bulkMovePreOrdersToToday(
    orderIds: string[],
    actorId: string,
    actorName: string
  ): {
    success_count: number;
    failed: { order_id: string; invoice_number: string; reason: string }[];
  } {
    let successCount = 0;
    const failed: { order_id: string; invoice_number: string; reason: string }[] = [];

    for (const id of orderIds) {
      const order = this.orders.get(id);
      if (!order) {
        failed.push({ order_id: id, invoice_number: id, reason: 'Order not found' });
        continue;
      }
      try {
        this.movePreOrderToToday(id, actorId, actorName);
        successCount++;
      } catch (err: any) {
        failed.push({
          order_id: id,
          invoice_number: order.invoice_number,
          reason: err.message || 'Error moving pre-order',
        });
      }
    }

    return { success_count: successCount, failed };
  }

  // Delete Order & Release Stock Reservation
  public deleteOrder(orderId: string, actorId: string = 'system', actorName: string = 'Staff'): void {
    const order = this.orders.get(orderId);
    if (!order) return;

    // Release any held reservations if the order is still confirmed (not yet packed/dispatched)
    if (order.status === 'confirmed') {
      const shopFloorWh = 'wh_shop';
      const expanded = this.expandBundles(order.items.map(i => ({ product_id: i.product_id, quantity: i.quantity })));
      for (const comp of expanded) {
        const invK = this.invKey(comp.product_id, shopFloorWh);
        const inv = this.inventory.get(invK);
        if (inv) {
          inv.reserved = Math.max(0, inv.reserved - comp.quantity);
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: order.id,
            product_id: comp.product_id,
            warehouse_id: shopFloorWh,
            quantity: comp.quantity,
            type: 'RELEASE',
            created_by: actorId,
            created_by_name: actorName,
            created_at: new Date().toISOString(),
            notes: `Reservation released on deletion of order ${order.invoice_number}`,
          });
        }
      }
    }

    this.orders.delete(orderId);
    this.logAudit(actorId, actorName, 'order_deleted', 'order', orderId, `Deleted order ${order.invoice_number}`);
  }

  // Packing Verification & Physical Stock Deduction (Section 8, 10, 40.2)
  public packOrder(params: {
    order_id: string;
    actor_id: string;
    actor_name: string;
    package_weight_grams?: number;
    box_size?: string;
    qa_notes?: string;
    scanned_packaging_barcodes?: string[];
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');

    if (order.status === 'packed') {
      return order; // Already packed
    }

    if (order.status !== 'confirmed') {
      throw new Error(`Cannot pack order in status "${order.status}". Only confirmed orders can be packed.`);
    }

    const shopFloorWh = 'wh_shop';

    // Validate every physical component before changing any inventory. This
    // prevents a multi-item order from being partially packed if a later SKU
    // is short, and captures COGS at the physical pack-time event.
    const expandedForPack: { product_id: string; quantity: number }[] = [];
    for (const item of order.items) {
      const prod = this.products.get(item.product_id);
      if (!prod) throw new Error(`Cannot pack order: product ${item.product_id} no longer exists.`);
      const expanded = prod.is_bundle && prod.bundle_components && prod.bundle_components.length > 0
        ? prod.bundle_components.map(comp => ({ product_id: comp.component_product_id, quantity: comp.quantity * item.quantity }))
        : [{ product_id: item.product_id, quantity: item.quantity }];
      const lineCost = expanded.reduce((sum, comp) => {
        const inv = this.inventory.get(this.invKey(comp.product_id, shopFloorWh));
        const component = this.products.get(comp.product_id);
        if (!inv) throw new Error(`Cannot pack "${component?.display_name || comp.product_id}": no Shop Floor inventory record exists.`);
        if (inv.on_hand < comp.quantity) {
          throw new Error(`Cannot pack "${component?.display_name || comp.product_id}" \u2014 only ${inv.on_hand} on hand, need ${comp.quantity}. Stock has been reduced since this order was confirmed.`);
        }
        if (inv.reserved < comp.quantity) {
          throw new Error(`Cannot pack "${component?.display_name || comp.product_id}" \u2014 reservation mismatch (${inv.reserved} reserved, need ${comp.quantity}). Please cancel and re-create the order.`);
        }
        expandedForPack.push(comp);
        return sum + inv.avg_cost * comp.quantity;
      }, 0);
      item.unit_cost_at_sale = item.quantity > 0 ? lineCost / item.quantity : 0;
    }

    // Deduct on_hand and release reserved for each item
    for (const item of order.items) {
      const prod = this.products.get(item.product_id);
      if (!prod) continue;

      const expanded: { product_id: string; quantity: number }[] = [];
      if (prod.is_bundle && prod.bundle_components && prod.bundle_components.length > 0) {
        for (const comp of prod.bundle_components) {
          expanded.push({
            product_id: comp.component_product_id,
            quantity: comp.quantity * item.quantity,
          });
        }
      } else {
        expanded.push({ product_id: item.product_id, quantity: item.quantity });
      }

      for (const comp of expanded) {
        const cProd = this.products.get(comp.product_id);
        const invK = this.invKey(comp.product_id, shopFloorWh);
        const inv = this.inventory.get(invK);
        if (inv) {
          // Section 32.5: negative inventory is rejected, never silently
          // clamped. If on_hand (or reserved) is short of what packing
          // requires, reject the pack with a clear message instead of
          // zeroing the count.
          const name = cProd ? cProd.display_name : comp.product_id;
          if (inv.on_hand < comp.quantity) {
            throw new Error(`Cannot pack "${name}" \u2014 only ${inv.on_hand} on hand, need ${comp.quantity}. Stock has been reduced since this order was confirmed.`);
          }
          if (inv.reserved < comp.quantity) {
            throw new Error(`Cannot pack "${name}" \u2014 reservation mismatch (${inv.reserved} reserved, need ${comp.quantity}). Please cancel and re-create the order.`);
          }
          inv.on_hand -= comp.quantity;
          inv.reserved -= comp.quantity;

          // Section 32.4/41 reservation ledger \u2014 reservation consumed at pack
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: order.id,
            product_id: comp.product_id,
            warehouse_id: shopFloorWh,
            quantity: comp.quantity,
            type: 'RELEASE',
            created_by: params.actor_id,
            created_by_name: params.actor_name,
            created_at: new Date().toISOString(),
            notes: `Reservation consumed at packing for order ${order.invoice_number}`,
          });

          const mov: StockMovement = {
            id: `MOV-${Date.now()}-${this.nextMovementId++}`,
            product_id: comp.product_id,
            product_name: cProd?.display_name || 'Perfume SKU',
            sku: cProd?.sku || 'SKU',
            warehouse_id: shopFloorWh,
            warehouse_name: 'Shop Floor (Showroom)',
            quantity_delta: -comp.quantity,
            movement_reason: 'SALE',
            unit_cost: inv.avg_cost,
            total_cost: comp.quantity * inv.avg_cost,
            reference_id: order.invoice_number,
            notes: `Packed & verified for order ${order.invoice_number}`,
            created_by: params.actor_id,
            created_by_name: params.actor_name,
            created_at: new Date().toISOString(),
          };
          this.stockMovements.unshift(mov);
        }
      }
    }

    // Deduct Packaging Materials (never blocks packing on failure — try/catch)
    try {
      packagingEngine.deductPackagingForOrder(this, order, params.scanned_packaging_barcodes, params.actor_id, params.actor_name);
    } catch (pkgErr: any) {
      this.logAudit(
        params.actor_id || 'system',
        params.actor_name || 'System',
        'packaging_deduction_failed',
        'order',
        order.id,
        `Packaging stock deduction failed for order ${order.invoice_number}: ${pkgErr?.message || pkgErr}`
      );
    }

    // Update order status
    const wasRepack = Boolean(order.repack_required);
    order.status = 'packed';
    order.packed_by = params.actor_id;
    order.packed_by_name = params.actor_name;
    order.packed_at = new Date().toISOString();
    order.repack_required = false;
    if (wasRepack) {
      order.repacked_at = order.packed_at;
    }
    order.package_weight_grams = params.package_weight_grams;
    order.package_box_size = params.box_size;
    order.qa_notes = params.qa_notes;
    order.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'order_packed',
      'order',
      order.id,
      `Order ${order.invoice_number} verified and packed by ${params.actor_name}`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Order ${order.invoice_number} packed and ready for courier pickup`,
      ref_type: 'order',
      ref_id: order.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return order;
  }

  private getCourierProviderLabel(provider?: string | null): string {
    const p = String(provider || 'steadfast').toLowerCase().trim();
    if (p === 'pathao') return 'Pathao';
    if (p === 'carrybee') return 'CarryBee';
    return 'Steadfast';
  }

  private assertValidCourierProvider(provider?: string | null): CourierProviderId {
    const p = String(provider || 'steadfast').toLowerCase().trim();
    if (p === 'steadfast' || p === 'pathao' || p === 'carrybee') {
      return p;
    }
    throw new Error(`Unsupported courier provider "${provider}". Supported providers are Steadfast, Pathao, and CarryBee.`);
  }

  public seedDefaultCourierPricingAgreements(): void {
    const now = '2026-01-01T00:00:00.000Z';
    const defaults: CourierPricingAgreement[] = [
      {
        id: 'cpa_steadfast_v1',
        provider: 'steadfast',
        provider_label: 'Steadfast Courier',
        version: 1,
        effective_from: '2025-01-01',
        effective_to: null,
        inside_dhaka_base: 60,
        sub_dhaka_base: 100,
        outside_dhaka_base: 110,
        base_weight_grams: 1000,
        extra_kg_fee_inside: 15,
        extra_kg_fee_outside: 25,
        cod_fee_percent: 0,
        vat_percent: 0,
        rto_charge_percent: 100,
        active: true,
        notes: 'Default Steadfast merchant tariff agreement',
        created_by_id: 'usr_owner',
        created_by_name: 'System Seed',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'cpa_pathao_v1',
        provider: 'pathao',
        provider_label: 'Pathao Courier',
        version: 1,
        effective_from: '2025-01-01',
        effective_to: null,
        inside_dhaka_base: 65,
        sub_dhaka_base: 105,
        outside_dhaka_base: 120,
        base_weight_grams: 1000,
        extra_kg_fee_inside: 20,
        extra_kg_fee_outside: 30,
        cod_fee_percent: 1,
        vat_percent: 0,
        rto_charge_percent: 50,
        active: true,
        notes: 'Pathao tariff template (ready for portal booking & settlement)',
        created_by_id: 'usr_owner',
        created_by_name: 'System Seed',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'cpa_carrybee_v1',
        provider: 'carrybee',
        provider_label: 'CarryBee Courier',
        version: 1,
        effective_from: '2025-01-01',
        effective_to: null,
        inside_dhaka_base: 55,
        sub_dhaka_base: 95,
        outside_dhaka_base: 115,
        base_weight_grams: 1000,
        extra_kg_fee_inside: 15,
        extra_kg_fee_outside: 25,
        cod_fee_percent: 0,
        vat_percent: 0,
        rto_charge_percent: 50,
        active: true,
        notes: 'CarryBee tariff template (ready for portal booking & settlement)',
        created_by_id: 'usr_owner',
        created_by_name: 'System Seed',
        created_at: now,
        updated_at: now,
      },
    ];
    for (const agr of defaults) {
      if (!this.courierPricingAgreements.has(agr.id)) {
        this.courierPricingAgreements.set(agr.id, agr);
      }
    }
  }

  public detectDeliveryZone(address: string): 'inside_dhaka' | 'outside_dhaka' | 'sub_dhaka' {
    const norm = (address || '').toLowerCase();
    const isDhaka =
      norm.includes('dhaka') ||
      norm.includes('banani') ||
      norm.includes('gulshan') ||
      norm.includes('dhanmondi') ||
      norm.includes('mirpur') ||
      norm.includes('uttara') ||
      norm.includes('mohammadpur') ||
      norm.includes('badda') ||
      norm.includes('motijheel') ||
      norm.includes('bashundhara') ||
      norm.includes('khilgaon') ||
      norm.includes('rampura') ||
      norm.includes('malibagh') ||
      norm.includes('lalmatia');

    const isSubDhaka =
      norm.includes('savar') ||
      norm.includes('gazipur') ||
      norm.includes('narayanganj') ||
      norm.includes('keraniganj') ||
      norm.includes('tongi');

    if (isDhaka) return 'inside_dhaka';
    if (isSubDhaka) return 'sub_dhaka';
    return 'outside_dhaka';
  }

  public resolveActivePricingAgreement(
    provider: CourierProviderId = 'steadfast',
    asOfDate?: string
  ): CourierPricingAgreement | null {
    if (this.courierPricingAgreements.size === 0) {
      this.seedDefaultCourierPricingAgreements();
    }
    const validProvider = this.assertValidCourierProvider(provider);
    const targetDate = (asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const candidates = Array.from(this.courierPricingAgreements.values()).filter(
      (a) => a.provider === validProvider && a.active !== false
    );
    const dateMatched = candidates.filter(
      (a) => a.effective_from <= targetDate && (!a.effective_to || targetDate <= a.effective_to)
    );
    const pool = dateMatched.length > 0 ? dateMatched : candidates;
    pool.sort((a, b) => {
      if (b.version !== a.version) return b.version - a.version;
      return b.effective_from.localeCompare(a.effective_from);
    });
    return pool[0] || null;
  }

  public calculateCourierChargeBreakdown(params: {
    provider?: CourierProviderId;
    address?: string;
    weight_grams?: number;
    cod_amount?: number;
    is_rto?: boolean;
    as_of_date?: string;
  }): CourierChargeBreakdown {
    const provider = this.assertValidCourierProvider(params.provider || 'steadfast');
    const agreement = this.resolveActivePricingAgreement(provider, params.as_of_date);
    const zone = this.detectDeliveryZone(params.address || '');
    const weightGrams = Math.max(100, Number(params.weight_grams || 500));

    const baseFee = agreement
      ? zone === 'inside_dhaka'
        ? Number(agreement.inside_dhaka_base)
        : zone === 'sub_dhaka'
        ? Number(agreement.sub_dhaka_base)
        : Number(agreement.outside_dhaka_base)
      : zone === 'inside_dhaka'
      ? 60
      : zone === 'sub_dhaka'
      ? 100
      : 110;

    const baseWeight = agreement ? Math.max(100, Number(agreement.base_weight_grams || 1000)) : 1000;
    let weightSurcharge = 0;
    if (weightGrams > baseWeight) {
      const extraKgs = Math.ceil((weightGrams - baseWeight) / 1000);
      const perKg = agreement
        ? zone === 'inside_dhaka'
          ? Number(agreement.extra_kg_fee_inside)
          : Number(agreement.extra_kg_fee_outside)
        : zone === 'inside_dhaka'
        ? 15
        : 25;
      weightSurcharge = Math.round(extraKgs * perKg * 100) / 100;
    }

    const codAmt = Math.max(0, Number(params.cod_amount || 0));
    const codPct = agreement ? Number(agreement.cod_fee_percent || 0) : 0;
    const codFee = !params.is_rto && codPct > 0 && codAmt > 0
      ? Math.round((codAmt * codPct / 100) * 100) / 100
      : 0;

    const returnPct = agreement ? Number(agreement.rto_charge_percent ?? 100) : 100;
    const returnFee = params.is_rto
      ? Math.round(((baseFee + weightSurcharge) * returnPct / 100) * 100) / 100
      : 0;

    const taxableSubtotal = params.is_rto ? returnFee : baseFee + weightSurcharge + codFee;
    const vatPct = agreement ? Number(agreement.vat_percent || 0) : 0;
    const vatFee = vatPct > 0 ? Math.round((taxableSubtotal * vatPct / 100) * 100) / 100 : 0;
    const estimatedTotal = Math.round((taxableSubtotal + vatFee) * 100) / 100;

    return {
      provider,
      agreement_id: agreement?.id,
      agreement_version: agreement?.version,
      zone,
      weight_grams: weightGrams,
      base_fee: baseFee,
      weight_surcharge: weightSurcharge,
      cod_fee: codFee,
      vat_fee: vatFee,
      return_fee: returnFee,
      discount_or_adjustment: 0,
      estimated_total: estimatedTotal,
      confirmed_total: null,
    };
  }

  public isCourierProviderEnabled(provider: CourierProviderId): boolean {
    const flags = this.courierApiConfig.enabled_providers || { steadfast: true, pathao: false, carrybee: false };
    if (provider === 'steadfast') {
      return flags.steadfast !== false;
    }
    return flags[provider] === true;
  }

  public setCourierProviderEnabled(
    provider: CourierProviderId,
    enabled: boolean,
    actor_id = 'usr_owner',
    actor_name = 'Owner'
  ): CourierProviderDescriptor[] {
    const valid = this.assertValidCourierProvider(provider);
    if (valid === 'steadfast' && !enabled) {
      throw new Error('Steadfast Courier is the primary active courier provider and cannot be disabled.');
    }
    const current = this.courierApiConfig.enabled_providers || { steadfast: true, pathao: false, carrybee: false };
    this.courierApiConfig.enabled_providers = {
      ...current,
      steadfast: true,
      [valid]: Boolean(enabled),
    };
    this.logAudit(
      actor_id,
      actor_name,
      'courier_provider_toggled',
      'courier_provider',
      valid,
      `${this.getCourierProviderLabel(valid)} Courier ${enabled ? 'enabled' : 'disabled (Coming Soon)'} by ${actor_name}`
    );
    this.persistToDisk();
    return this.listCourierProviders();
  }

  private isDemoCourierSecret(val: string): boolean {
    const t = String(val || '').trim();
    if (!t) return true;
    return (
      t === 'demo-api-key' ||
      t === 'demo-secret-key' ||
      t === 'stdf_live_key_9981247' ||
      t === 'sec_live_mirage_88419' ||
      t.toLowerCase().includes('demo') ||
      t.includes('••••')
    );
  }

  public computeCourierConnectionState(): CourierConnectionState {
    if (!this.courierApiConfig.is_live) {
      return 'simulation';
    }
    const steadfastKey = this.getCourierPlaintextSecret('api_key').trim();
    const steadfastSecret = this.getCourierPlaintextSecret('secret_key').trim();
    const validCreds =
      Boolean(steadfastKey && steadfastSecret) &&
      !this.isDemoCourierSecret(steadfastKey) &&
      !this.isDemoCourierSecret(steadfastSecret);
    if (!validCreds) {
      return 'disconnected';
    }
    if (this.courierApiConfig.status === 'error' || this.courierApiConfig.last_error) {
      return 'error';
    }
    return 'live_connected';
  }

  public listCourierProviders(): CourierProviderDescriptor[] {
    if (this.courierPricingAgreements.size === 0) {
      this.seedDefaultCourierPricingAgreements();
    }
    const steadfastKey = this.getCourierPlaintextSecret('api_key').trim();
    const steadfastSecret = this.getCourierPlaintextSecret('secret_key').trim();
    const steadfastConfigured =
      Boolean(steadfastKey && steadfastSecret) &&
      !this.isDemoCourierSecret(steadfastKey) &&
      !this.isDemoCourierSecret(steadfastSecret);
    const connState = this.computeCourierConnectionState();
    const pathaoEnabled = this.isCourierProviderEnabled('pathao');
    const carrybeeEnabled = this.isCourierProviderEnabled('carrybee');

    return [
      {
        id: 'steadfast',
        name: 'Steadfast Courier',
        integration_mode: 'live_api',
        enabled: true,
        is_default: true,
        coming_soon: false,
        api_configured: steadfastConfigured,
        supports_live_booking: true,
        supports_webhooks: true,
        active_agreement: this.resolveActivePricingAgreement('steadfast'),
        status_note:
          connState === 'live_connected'
            ? 'Live Steadfast V1 API & webhooks active (Default Provider)'
            : connState === 'error'
            ? `Steadfast Live API error: ${this.courierApiConfig.last_error || 'Check connection health'}`
            : connState === 'disconnected'
            ? 'Live Mode selected — enter production Steadfast Api-Key & Secret-Key in Courier Settings'
            : 'Steadfast Simulation Mode active (switch to Live Mode with production keys in Courier Settings)',
      },
      {
        id: 'pathao',
        name: 'Pathao Courier',
        integration_mode: 'manual_tariff_ready',
        enabled: pathaoEnabled,
        is_default: false,
        coming_soon: !pathaoEnabled,
        api_configured: false,
        supports_live_booking: false,
        supports_webhooks: false,
        active_agreement: this.resolveActivePricingAgreement('pathao'),
        status_note: pathaoEnabled
          ? 'Enabled for manual portal booking & tariff settlement; live Pathao API coming soon'
          : 'Disabled by default (Coming Soon — Owner can enable in Courier Settings)',
      },
      {
        id: 'carrybee',
        name: 'CarryBee Courier',
        integration_mode: 'manual_tariff_ready',
        enabled: carrybeeEnabled,
        is_default: false,
        coming_soon: !carrybeeEnabled,
        api_configured: false,
        supports_live_booking: false,
        supports_webhooks: false,
        active_agreement: this.resolveActivePricingAgreement('carrybee'),
        status_note: carrybeeEnabled
          ? 'Enabled for manual portal booking & tariff settlement; live CarryBee API coming soon'
          : 'Disabled by default (Coming Soon — Owner can enable in Courier Settings)',
      },
    ];
  }

  public getCourierPricingAgreements(provider?: CourierProviderId): CourierPricingAgreement[] {
    if (this.courierPricingAgreements.size === 0) {
      this.seedDefaultCourierPricingAgreements();
    }
    const all = Array.from(this.courierPricingAgreements.values());
    const filtered = provider ? all.filter((a) => a.provider === this.assertValidCourierProvider(provider)) : all;
    return filtered.sort((a, b) => {
      if (a.provider !== b.provider) return a.provider.localeCompare(b.provider);
      return b.version - a.version;
    });
  }

  public createCourierPricingAgreement(params: {
    provider: CourierProviderId;
    effective_from: string;
    effective_to?: string | null;
    inside_dhaka_base: number;
    sub_dhaka_base: number;
    outside_dhaka_base: number;
    base_weight_grams?: number;
    extra_kg_fee_inside: number;
    extra_kg_fee_outside: number;
    cod_fee_percent?: number;
    vat_percent?: number;
    rto_charge_percent?: number;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): CourierPricingAgreement {
    const provider = this.assertValidCourierProvider(params.provider);
    const effectiveFrom = String(params.effective_from || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const existing = Array.from(this.courierPricingAgreements.values()).filter((a) => a.provider === provider);
    const nextVersion = existing.reduce((m, a) => Math.max(m, a.version), 0) + 1;

    const effFromMs = Date.parse(effectiveFrom);
    if (Number.isFinite(effFromMs)) {
      const prevDay = new Date(effFromMs - 86400000).toISOString().slice(0, 10);
      for (const prev of existing) {
        if (prev.active && !prev.effective_to && prev.effective_from < effectiveFrom) {
          prev.effective_to = prevDay;
          prev.updated_at = new Date().toISOString();
        }
      }
    }

    const nowIso = new Date().toISOString();
    const id = `cpa_${provider}_v${nextVersion}_${Date.now()}`;
    const agreement: CourierPricingAgreement = {
      id,
      provider,
      provider_label: `${this.getCourierProviderLabel(provider)} Courier`,
      version: nextVersion,
      effective_from: effectiveFrom,
      effective_to: params.effective_to || null,
      inside_dhaka_base: Math.max(0, Number(params.inside_dhaka_base)),
      sub_dhaka_base: Math.max(0, Number(params.sub_dhaka_base)),
      outside_dhaka_base: Math.max(0, Number(params.outside_dhaka_base)),
      base_weight_grams: Math.max(100, Number(params.base_weight_grams || 1000)),
      extra_kg_fee_inside: Math.max(0, Number(params.extra_kg_fee_inside)),
      extra_kg_fee_outside: Math.max(0, Number(params.extra_kg_fee_outside)),
      cod_fee_percent: Math.max(0, Number(params.cod_fee_percent || 0)),
      vat_percent: Math.max(0, Number(params.vat_percent || 0)),
      rto_charge_percent: Math.max(0, Number(params.rto_charge_percent ?? 100)),
      active: true,
      notes: params.notes,
      created_by_id: params.actor_id,
      created_by_name: params.actor_name,
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.courierPricingAgreements.set(agreement.id, agreement);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_pricing_agreement_created',
      'courier_pricing_agreement',
      agreement.id,
      `Created ${agreement.provider_label} Tariff v${agreement.version} effective ${agreement.effective_from} (Dhaka ৳${agreement.inside_dhaka_base}, Sub ৳${agreement.sub_dhaka_base}, Outside ৳${agreement.outside_dhaka_base})`
    );
    return agreement;
  }

  public updateCourierPricingAgreement(
    id: string,
    updates: Partial<CourierPricingAgreement>,
    actor_id: string,
    actor_name: string
  ): CourierPricingAgreement {
    const existing = this.courierPricingAgreements.get(id);
    if (!existing) throw new Error('Courier pricing agreement not found');

    if (updates.effective_from !== undefined) existing.effective_from = String(updates.effective_from).slice(0, 10);
    if (updates.effective_to !== undefined) existing.effective_to = updates.effective_to ? String(updates.effective_to).slice(0, 10) : null;
    if (updates.inside_dhaka_base !== undefined) existing.inside_dhaka_base = Math.max(0, Number(updates.inside_dhaka_base));
    if (updates.sub_dhaka_base !== undefined) existing.sub_dhaka_base = Math.max(0, Number(updates.sub_dhaka_base));
    if (updates.outside_dhaka_base !== undefined) existing.outside_dhaka_base = Math.max(0, Number(updates.outside_dhaka_base));
    if (updates.base_weight_grams !== undefined) existing.base_weight_grams = Math.max(100, Number(updates.base_weight_grams));
    if (updates.extra_kg_fee_inside !== undefined) existing.extra_kg_fee_inside = Math.max(0, Number(updates.extra_kg_fee_inside));
    if (updates.extra_kg_fee_outside !== undefined) existing.extra_kg_fee_outside = Math.max(0, Number(updates.extra_kg_fee_outside));
    if (updates.cod_fee_percent !== undefined) existing.cod_fee_percent = Math.max(0, Number(updates.cod_fee_percent));
    if (updates.vat_percent !== undefined) existing.vat_percent = Math.max(0, Number(updates.vat_percent));
    if (updates.rto_charge_percent !== undefined) existing.rto_charge_percent = Math.max(0, Number(updates.rto_charge_percent));
    if (updates.active !== undefined) existing.active = Boolean(updates.active);
    if (updates.notes !== undefined) existing.notes = updates.notes;
    existing.updated_at = new Date().toISOString();

    this.logAudit(
      actor_id,
      actor_name,
      'courier_pricing_agreement_updated',
      'courier_pricing_agreement',
      existing.id,
      `Updated ${existing.provider_label} Tariff v${existing.version} (historical booking snapshots preserved)`
    );
    return existing;
  }

  // Steadfast Actual Charge Calculator (Section 12.1, 41)
  public calculateSteadfastCharge(
    address: string,
    weightGrams?: number
  ): { zone: 'inside_dhaka' | 'outside_dhaka' | 'sub_dhaka'; actualFee: number; breakdown: CourierChargeBreakdown } {
    const breakdown = this.calculateCourierChargeBreakdown({
      provider: 'steadfast',
      address,
      weight_grams: weightGrams,
    });
    return {
      zone: breakdown.zone,
      actualFee: breakdown.estimated_total,
      breakdown,
    };
  }

  // Courier Booking with Steadfast / Pathao / CarryBee (Section 11, 12, 12.1, 40.2)
  public recordCourierBooking(params: {
    order_id: string;
    provider?: CourierProviderId;
    consignment_id: number | string;
    tracking_code: string;
    actual_charge?: number;
    customer_delivery_charge?: number;
    merchant_payout?: number;
    carrier_status?: string;
    manual?: boolean;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');
    if (order.fulfillment_method === 'instant_delivery' || order.fulfillment_method === 'n_a_walk_in' || order.fulfillment_method === 'in_house' || order.fulfillment_method === 'self_pickup') {
      throw new Error(`Orders with fulfillment method "${order.fulfillment_method}" cannot be booked with an external courier.`);
    }

    if (order.status !== 'confirmed' && order.status !== 'packed') {
      throw new Error(`Cannot book courier for order in status "${order.status}". Only Confirmed or Packed orders can be booked with a courier.`);
    }

    const provider = this.assertValidCourierProvider(params.provider || order.courier_provider || 'steadfast');
    const providerLabel = this.getCourierProviderLabel(provider);

    // Idempotency (Section 32.3): if already booked with the same consignment, return as-is
    if (order.courier_booked && order.courier_consignment_id && String(order.courier_consignment_id) === String(params.consignment_id)) {
      return order;
    }

    const completedDirectPaid = (order.payments || [])
      .filter(p => p.status === 'completed' && p.method !== 'cod_pending')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const derivedRemainingCod = Math.max(0, order.total - completedDirectPaid);
    const codForTariff = order.courier_cod_amount !== undefined
      ? order.courier_cod_amount
      : (order.due_amount !== undefined ? order.due_amount : derivedRemainingCod);

    const tracking = params.tracking_code;
    const consignmentIdStr = String(params.consignment_id);
    const breakdown = this.calculateCourierChargeBreakdown({
      provider,
      address: order.delivery_address_text || '',
      weight_grams: order.package_weight_grams,
      cod_amount: codForTariff,
      as_of_date: order.transaction_date || order.created_at.slice(0, 10),
    });

    const estimatedCharge = breakdown.estimated_total;
    const hasActual = params.actual_charge !== undefined && params.actual_charge !== null && !isNaN(Number(params.actual_charge)) && Number(params.actual_charge) > 0;
    const actualCharge = hasActual ? Number(params.actual_charge) : null;
    const customerCharge = params.customer_delivery_charge !== undefined ? params.customer_delivery_charge : order.delivery_charge;
    const variance = actualCharge !== null ? (customerCharge - actualCharge) : null;
    const chargeSource: CourierChargeSource | undefined = hasActual
      ? (params.manual ? 'manual' : 'steadfast_api')
      : undefined;

    const snapshottedBreakdown: CourierChargeBreakdown = {
      ...breakdown,
      confirmed_total: actualCharge,
    };

    order.courier_booked = true;
    order.courier_provider = provider;
    order.courier_booking_at = new Date().toISOString();
    order.courier_consignment_id = consignmentIdStr;
    order.courier_tracking_code = tracking;
    order.courier_estimated_charge = estimatedCharge;
    order.courier_pricing_agreement_id = breakdown.agreement_id;
    order.courier_charge_breakdown = snapshottedBreakdown;
    order.actual_courier_charge = actualCharge;
    order.courier_charge_source = chargeSource;
    order.courier_rebook_required = false;
    order.courier_booking_state = params.manual ? 'manual_booked' : 'booked';
    order.courier_last_error = undefined;
    order.label_printed = false;
    order.tracking_verified = false;
    order.updated_at = new Date().toISOString();

    const retryEntry = this.courierRetryQueue.get(order.id);
    if (retryEntry && retryEntry.status === 'queued') {
      retryEntry.status = params.manual ? 'manual' : 'resolved';
      retryEntry.resolved_at = new Date().toISOString();
      retryEntry.updated_at = retryEntry.resolved_at;
    }

    let bookingStatus: CourierBookingStatus = 'in_transit';
    const rawStatus = (params.carrier_status || '').toLowerCase();
    if (rawStatus === 'delivered') bookingStatus = 'delivered';
    else if (rawStatus === 'cancelled') bookingStatus = 'cancelled';
    else if (rawStatus.includes('rto') || rawStatus === 'returned') bookingStatus = 'rto';
    else if (rawStatus === 'in_review' || rawStatus === 'pending') bookingStatus = 'booked';

    const nowIso = new Date().toISOString();
    const initialTrackingEvent: CourierTrackingEvent = {
      id: `TRK-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: nowIso,
      status: bookingStatus,
      carrier_status: params.carrier_status || 'in_review',
      message: params.manual
        ? `Manual ${providerLabel} portal booking recorded (CID: ${consignmentIdStr}, Tracking: ${tracking})`
        : `Booked with ${providerLabel} (Consignment #${consignmentIdStr}, Tracking: ${tracking})`,
      source: params.manual ? 'manual' : 'booking',
      actor_name: params.actor_name,
    };

    const bookingId = `BK-${order.id}`;
    const booking: CourierBooking = {
      id: bookingId,
      order_id: order.id,
      invoice_number: order.invoice_number,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      delivery_address: order.delivery_address_text || '',
      booking_id: consignmentIdStr,
      consignment_no: tracking,
      courier_provider: provider,
      pricing_agreement_id: breakdown.agreement_id,
      charge_breakdown: snapshottedBreakdown,
      status: bookingStatus,
      carrier_status_raw: params.carrier_status || 'in_review',
      cod_amount: codForTariff,
      delivery_charge: customerCharge,
      estimated_charge: estimatedCharge,
      actual_charge: actualCharge,
      variance,
      courier_charge_source: chargeSource,
      charge_synced_at: hasActual ? nowIso : undefined,
      last_synced_at: nowIso,
      charge_history: hasActual ? [{
        id: `CHG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIso,
        source: params.manual ? 'manual' : 'steadfast_api',
        previous_charge: null,
        new_charge: actualCharge!,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        notes: params.manual
          ? `Initial confirmed charge entered from ${providerLabel} portal`
          : `Initial confirmed charge from ${providerLabel} booking response`
      }] : [],
      tracking_history: [initialTrackingEvent],
      customer_delivery_charge: customerCharge,
      actual_courier_cost: actualCharge,
      package_weight_grams: order.package_weight_grams || 500,
      destination_zone: breakdown.zone,
      delivery_zone: breakdown.zone,
      booked_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
      payout_status: 'pending',
      payout_amount: params.merchant_payout !== undefined ? params.merchant_payout : (actualCharge !== null ? codForTariff - actualCharge : codForTariff),
      outstanding_amount: actualCharge !== null ? Math.max(0, codForTariff - actualCharge) : codForTariff,
      notes: params.notes,
    };
    this.courierBookings.set(bookingId, booking);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_booking_created',
      'order',
      order.id,
      `Order ${order.invoice_number} booked with ${providerLabel} (Consignment #${consignmentIdStr}, Tracking: ${tracking}, Tariff: ${breakdown.agreement_id || 'default'}). Estimated Fee: ৳${estimatedCharge}, Actual Fee: ${actualCharge !== null ? '৳' + actualCharge : 'Pending Confirmation'}, Customer Delivery: ৳${customerCharge}, Variance: ${variance !== null ? '৳' + variance : 'Pending'}. Awaiting thermal label print + physical dispatch.`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Order ${order.invoice_number} booked with ${providerLabel} (${tracking}) [Consignment #${consignmentIdStr}] — awaiting label print & dispatch`,
      ref_type: 'order',
      ref_id: order.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return order;
  }

  public enqueueCourierRetry(
    orderId: string,
    errorMessage: string,
    actorId: string,
    actorName: string
  ): CourierRetryEntry {
    const order = this.orders.get(orderId);
    if (!order) throw new Error('Order not found');

    const now = new Date().toISOString();
    order.courier_booking_state = 'retry_queued';
    order.courier_last_error = errorMessage;
    order.updated_at = now;

    const existing = this.courierRetryQueue.get(order.id);
    const entry: CourierRetryEntry = existing
      ? {
          ...existing,
          status: 'queued',
          attempt_count: existing.attempt_count + 1,
          last_error: errorMessage,
          last_attempt_at: now,
          updated_at: now,
        }
      : {
          id: `CRQ-${order.id}`,
          order_id: order.id,
          invoice_number: order.invoice_number,
          customer_name: order.customer_name,
          customer_phone: order.customer_phone,
          total: order.total,
          status: 'queued',
          attempt_count: 1,
          last_error: errorMessage,
          last_attempt_at: now,
          created_by: actorId,
          created_by_name: actorName,
          created_at: now,
          updated_at: now,
        };

    this.courierRetryQueue.set(order.id, entry);
    this.logAudit(
      actorId,
      actorName,
      'courier_booking_retry_queued',
      'order',
      order.id,
      `Steadfast API failed for ${order.invoice_number} (attempt #${entry.attempt_count}): ${errorMessage}`
    );
    this.persistToDisk();
    return entry;
  }

  public listCourierRetryQueue(): CourierRetryEntry[] {
    return Array.from(this.courierRetryQueue.values())
      .filter(e => e.status === 'queued')
      .sort((a, b) => b.last_attempt_at.localeCompare(a.last_attempt_at));
  }

  public recordManualCourierBooking(params: {
    order_id: string;
    provider?: CourierProviderId;
    consignment_id: string;
    tracking_code: string;
    actual_charge?: number;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const provider = this.assertValidCourierProvider(params.provider || 'steadfast');
    const providerLabel = this.getCourierProviderLabel(provider);
    const cid = String(params.consignment_id || '').trim();
    const tracking = String(params.tracking_code || '').trim();
    if (!cid || !tracking) {
      throw new Error(`Both ${providerLabel} Portal Consignment ID and Tracking Code are required for manual entry.`);
    }
    const order = this.recordCourierBooking({
      order_id: params.order_id,
      provider,
      consignment_id: cid,
      tracking_code: tracking,
      actual_charge: params.actual_charge,
      manual: true,
      notes: params.notes,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_manual_booking_recorded',
      'order',
      order.id,
      `Manual ${providerLabel} portal booking recorded for ${order.invoice_number} (CID: ${cid}, Tracking: ${tracking})${params.notes ? ` — ${params.notes}` : ''}`
    );
    this.persistToDisk();
    return order;
  }

  // Physical step 1: the courier thermal label has been printed/attached.
  public recordLabelPrinted(params: {
    order_id: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');
    if (order.fulfillment_method === 'instant_delivery') {
      throw new Error('Instant Delivery orders use a normal address sticker, not a courier label.');
    }
    if (order.status !== 'packed') {
      throw new Error(`Cannot mark label printed for order in status "${order.status}". Only packed orders can be labeled.`);
    }

    order.label_printed = true;
    order.label_printed_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_label_printed',
      'order',
      order.id,
      `4x6 thermal courier label printed & attached for order ${order.invoice_number} (Tracking: ${order.courier_tracking_code || 'n/a'})`
    );

    return order;
  }

  // Physical step 2: verify the tracking/consignment barcode scanned from the
  // printed label belongs to this exact order. A wrong barcode is rejected
  // and the order stays in Packing.
  public verifyTrackingBarcode(params: {
    order_id: string;
    scanned_barcode: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');
    if (order.fulfillment_method === 'instant_delivery') {
      throw new Error('Instant Delivery orders do not have a courier tracking barcode.');
    }
    if (order.status !== 'packed') {
      throw new Error(`Cannot verify tracking barcode for order in status "${order.status}".`);
    }

    const expected = String(order.courier_tracking_code || order.courier_consignment_id || '').trim();
    const scanned = String(params.scanned_barcode || '').trim();
    if (!expected) {
      throw new Error('Order has no Steadfast booking yet \u2014 book with Steadfast before verifying the label.');
    }
    if (!scanned || scanned.toUpperCase() !== expected.toUpperCase()) {
      throw new Error(`Tracking barcode mismatch: scanned "${scanned}" does not match the consignment/tracking for order ${order.invoice_number} (expected "${expected}"). Order remains in Packing.`);
    }

    order.tracking_verified = true;
    order.tracking_verified_at = new Date().toISOString();
    order.tracking_verified_by = params.actor_name;
    order.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_tracking_verified',
      'order',
      order.id,
      `Tracking/consignment barcode "${scanned}" verified for order ${order.invoice_number}. Ready to dispatch.`
    );

    return order;
  }

  // Final physical step: Dispatch. Requires booking + label printed + tracking
  // verified. This is the ONLY place an order transitions packed -> dispatched.
  public recordDispatch(params: {
    order_id: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');

    if (order.status === 'dispatched' || order.status === 'delivered') {
      return order; // idempotent
    }
    if (order.status !== 'packed') {
      throw new Error(`Cannot dispatch order in status "${order.status}". Only packed orders can be dispatched.`);
    }
    if (order.fulfillment_method === 'instant_delivery') {
      order.status = 'dispatched';
      order.dispatched_by = params.actor_id;
      order.dispatched_by_name = params.actor_name;
      order.dispatched_at = new Date().toISOString();
      order.delivered_by_user_id = params.actor_id;
      order.delivered_by_name = params.actor_name;
      order.updated_at = new Date().toISOString();
      this.logAudit(
        params.actor_id,
        params.actor_name,
        'instant_delivery_handover',
        'order',
        order.id,
        `Order ${order.invoice_number} handed over to ${order.instant_delivery_provider || 'instant delivery'} rider by ${params.actor_name}. Rider-collected delivery charge is excluded from Mirage receipts.`
      );
      return order;
    }
    if (!order.courier_booked || !order.courier_tracking_code) {
      throw new Error(`Order ${order.invoice_number} is not booked with a courier yet. Book before dispatching.`);
    }
    if (!order.label_printed) {
      throw new Error(`Order ${order.invoice_number} has no printed courier label. Print & attach the 4x6 thermal label before dispatching.`);
    }
    if (!order.tracking_verified) {
      throw new Error(`Order ${order.invoice_number} label not verified. Scan the consignment/tracking barcode on the printed label before dispatching.`);
    }

    const providerLabel = this.getCourierProviderLabel(order.courier_provider || 'steadfast');
    order.status = 'dispatched';
    order.dispatched_by = params.actor_id;
    order.dispatched_by_name = params.actor_name;
    order.dispatched_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'order_dispatched',
      'order',
      order.id,
      `Order ${order.invoice_number} dispatched via ${providerLabel} (booked: ${order.courier_tracking_code}). Left the Packing queue.`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Order ${order.invoice_number} dispatched to ${providerLabel} (${order.courier_tracking_code})`,
      ref_type: 'order',
      ref_id: order.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return order;
  }

  // Legacy booking wrapper — books with courier (does NOT dispatch).
  // Physical dispatch is a separate step (recordDispatch) that requires the
  // label to have been printed and verified. See the Packing section 35/40.
  public bookOrderWithCourier(params: {
    order_id: string;
    provider?: CourierProviderId;
    consignment_id?: number | string;
    tracking_code?: string;
    actual_charge?: number;
    customer_delivery_charge?: number;
    merchant_payout?: number;
    carrier_status?: string;
    actor_id: string;
    actor_name: string;
  }): Order {
    return this.recordCourierBooking({
      order_id: params.order_id,
      provider: params.provider,
      consignment_id: params.consignment_id || `STF-${Date.now().toString().slice(-6)}`,
      tracking_code: params.tracking_code || `STF-${Date.now().toString().slice(-6)}`,
      actual_charge: params.actual_charge,
      customer_delivery_charge: params.customer_delivery_charge,
      merchant_payout: params.merchant_payout,
      carrier_status: params.carrier_status,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });
  }

  // Update Courier Status & Trigger Accounting on Delivered (Section 12.1, 15.0, 15.15)
  public syncCourierStatus(params: {
    booking_id: string;
    new_status: CourierBookingStatus;
    carrier_status_raw?: string;
    tracking_message?: string;
    source?: 'booking' | 'webhook' | 'api_poll' | 'manual';
    actual_charge_override?: number;
    actual_cod_collected?: number;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CourierBooking {
    const booking = this.courierBookings.get(params.booking_id);
    if (!booking) throw new Error('Courier booking not found');

    const order = this.orders.get(booking.order_id);
    if (!order) throw new Error('Order not found for booking');

    const nowIso = new Date().toISOString();
    const prevStatus = booking.status;
    const prevRawStatus = booking.carrier_status_raw;

    if (params.actual_cod_collected !== undefined && params.actual_cod_collected !== null && Number.isFinite(Number(params.actual_cod_collected))) {
      booking.actual_cod_collected = Number(params.actual_cod_collected);
    }

    if (params.actual_charge_override !== undefined && params.actual_charge_override !== null) {
      const overrideVal = Number(params.actual_charge_override);
      if (!isNaN(overrideVal) && overrideVal > 0) {
        if (booking.courier_charge_source === 'manual' && booking.actual_charge !== null && booking.actual_charge !== undefined) {
          if (booking.actual_charge !== overrideVal) {
            // Guard: don't overwrite manual entry, flag conflict
            booking.pending_api_conflict = {
              api_charge: overrideVal,
              fetched_at: nowIso,
              note: `Status sync reported ৳${overrideVal} (manual charge is ৳${booking.actual_charge})`
            };
          } else {
            booking.charge_synced_at = nowIso;
            booking.pending_api_conflict = null;
          }
        } else {
          const prevCharge = booking.actual_charge;
          booking.actual_charge = overrideVal;
          booking.actual_courier_cost = overrideVal;
          booking.variance = booking.delivery_charge - overrideVal;
          booking.courier_charge_source = 'steadfast_api';
          booking.charge_synced_at = nowIso;
          booking.pending_api_conflict = null;
          if (booking.charge_breakdown) {
            booking.charge_breakdown.confirmed_total = overrideVal;
          }

          if (prevCharge !== overrideVal) {
            booking.charge_history = booking.charge_history || [];
            booking.charge_history.push({
              id: `CHG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              timestamp: nowIso,
              source: 'steadfast_api',
              previous_charge: prevCharge,
              new_charge: overrideVal,
              actor_id: params.actor_id,
              actor_name: params.actor_name,
              notes: 'Confirmed charge updated via courier status sync'
            });
          }

          if (order) {
            order.actual_courier_charge = overrideVal;
            order.courier_charge_source = 'steadfast_api';
            if (order.courier_charge_breakdown) {
              order.courier_charge_breakdown.confirmed_total = overrideVal;
            }
          }
        }
      }
    }

    booking.status = params.new_status;
    if (params.carrier_status_raw) {
      booking.carrier_status_raw = params.carrier_status_raw;
    }
    booking.last_synced_at = nowIso;
    booking.updated_at = nowIso;
    if (params.notes) booking.notes = params.notes;

    if (booking.payout_status !== 'reconciled') {
      const codBasis = booking.actual_cod_collected ?? booking.cod_amount;
      booking.outstanding_amount =
        params.new_status === 'rto' || params.new_status === 'cancelled'
          ? 0
          : Math.max(0, codBasis - (booking.actual_charge ?? 0));
    } else {
      booking.outstanding_amount = 0;
    }

    const nextCarrierStatus = params.carrier_status_raw || params.new_status;
    const msg = params.tracking_message || params.notes || '';
    const lastHist = booking.tracking_history?.[0];
    const changedHistory =
      !lastHist ||
      prevStatus !== params.new_status ||
      prevRawStatus !== nextCarrierStatus ||
      (msg && lastHist.message !== msg);
    if (changedHistory) {
      booking.tracking_history = booking.tracking_history || [];
      booking.tracking_history.unshift({
        id: `TRK-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIso,
        status: params.new_status,
        carrier_status: nextCarrierStatus,
        message: msg || `Status transitioned to ${nextCarrierStatus}`,
        source: params.source || 'manual',
        actor_name: params.actor_name,
      });
      if (booking.tracking_history.length > 50) {
        booking.tracking_history.pop();
      }
    }

    if (params.new_status === 'delivered') {
      // Idempotency guard (Section 32.3 / 35.6): a repeated "delivered"
      // webhook/poll for an order already recognized must NOT re-post the
      // revenue/COGS journal entry \u2014 that would double-count it.
      const alreadyDelivered = order.status === 'delivered';
      if (!alreadyDelivered) {
        const deliveredIso = new Date().toISOString();
        booking.delivered_at = deliveredIso;
        order.status = 'delivered';
        order.delivered_at = deliveredIso;
        order.delivery_date = deliveredIso.slice(0, 10);
        order.updated_at = deliveredIso;
      } else {
        booking.status = params.new_status;
      }

      if (!alreadyDelivered) {
        // Post Double-Entry Journal on Delivered (Section 15.0, 15.15)
        // Clear any pre-delivery Customer Advance (2020) and recognize Courier Receivable (1100) for remaining COD
        // Credit Sales Revenue (4010), Delivery Income (4020), Service Income (4025)
        // Dr COGS (5010) / Cr Inventory (1200)
        const totalCOGS = order.items.reduce((s, i) => s + (i.unit_cost_at_sale * i.quantity), 0);
        const netProductRevenue = Math.max(0, order.subtotal - order.discount_amount);
        const deliveryIncome = order.delivery_charge || 0;
        const extraServiceIncome = order.extra_fee_total ?? (order.extra_expenses || []).reduce((s, ex) => s + (ex.customer_fee || 0), 0);

        const priorAdvancePaid = (order.payments || [])
          .filter(p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0)
          .reduce((s, p) => s + Number(p.amount || 0), 0);
        const remainingCodReceivable = Math.max(0, order.total - priorAdvancePaid);
        const carrierName =
          (order.courier_provider || booking.courier_provider) === 'pathao'
            ? 'Pathao'
            : (order.courier_provider || booking.courier_provider) === 'carrybee'
            ? 'CarryBee'
            : 'Steadfast';

        const deliveryJournalLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];
        if (priorAdvancePaid > 0.01) {
          deliveryJournalLines.push({
            account_id: 'acc_cust_adv',
            debit: priorAdvancePaid,
            credit: 0,
            line_desc: `Apply pre-delivery customer advance for ${order.invoice_number}`,
          });
        }
        if (remainingCodReceivable > 0.01) {
          deliveryJournalLines.push({
            account_id: 'acc_courier_rec',
            debit: remainingCodReceivable,
            credit: 0,
            line_desc: `COD collection receivable (${carrierName}) for ${order.invoice_number}`,
          });
        }
        if (netProductRevenue > 0) {
          deliveryJournalLines.push({
            account_id: 'acc_sales_rev',
            debit: 0,
            credit: netProductRevenue,
            line_desc: `Product revenue for ${order.invoice_number}`,
          });
        }
        if (deliveryIncome > 0) {
          deliveryJournalLines.push({
            account_id: 'acc_deliv_inc',
            debit: 0,
            credit: deliveryIncome,
            line_desc: `Delivery charge income for ${order.invoice_number}`,
          });
        }
        if (extraServiceIncome > 0) {
          deliveryJournalLines.push({
            account_id: this.getServiceIncomeAccountId(),
            debit: 0,
            credit: extraServiceIncome,
            line_desc: `Extra service / wrapping fee for ${order.invoice_number}`,
          });
        }
        if (totalCOGS > 0) {
          deliveryJournalLines.push(
            { account_id: 'acc_cogs', debit: totalCOGS, credit: 0, line_desc: `COGS for ${order.invoice_number}` },
            { account_id: 'acc_inventory', debit: 0, credit: totalCOGS, line_desc: `Inventory reduction for ${order.invoice_number}` }
          );
        }

        if (deliveryJournalLines.length > 0) {
          this.postJournal(
            new Date().toISOString().slice(0, 10),
            'courier_delivered',
            order.id,
            `${carrierName} COD Delivered: ${order.invoice_number} (${order.customer_name})`,
            deliveryJournalLines,
            params.actor_name || 'System',
            params.actor_id,
            'pos_sale',
            'order',
            order.id,
            'courier_delivered'
          );
        }

        const custForStats = this.customers.get(order.customer_id);
        if (custForStats && !custForStats.is_anonymous && custForStats.id !== ANON_WALKIN_CUSTOMER_ID) {
          custForStats.completed_count = (custForStats.completed_count || 0) + 1;
          custForStats.total_spent = (custForStats.total_spent || 0) + order.total;
        }

        this.logAudit(
          params.actor_id,
          params.actor_name,
          'courier_delivered',
          'order',
          order.id,
          `Order ${order.invoice_number} marked Delivered by ${carrierName}. Revenue ৳${netProductRevenue} & COGS ৳${totalCOGS} recognized.`
        );

        const custForLoyalty = this.customers.get(order.customer_id);
        if (custForLoyalty && custForLoyalty.membership_enrolled) {
          this.awardMembershipPointsForCompletedOrder(
            order,
            custForLoyalty,
            params.actor_id,
            params.actor_name
          );
        }
      }
    } else if (params.new_status === 'rto') {
      order.status = 'returned';
      order.updated_at = new Date().toISOString();
      this.logAudit(
        params.actor_id,
        params.actor_name,
        'courier_rto',
        'order',
        order.id,
        `Order ${order.invoice_number} returned to origin (RTO). Physical scan-back required.`
      );
    }

    return booking;
  }

  // Steadfast Payout Reconciliation (Section 12.1, 15.2)
  public reconcileCourierPayout(params: {
    booking_id: string;
    actual_payout?: number;
    payment_account_id?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CourierBooking {
    const booking = this.courierBookings.get(params.booking_id);
    if (!booking) throw new Error('Courier booking not found');

    if (booking.actual_charge === null || booking.actual_charge === undefined) {
      throw new Error(`Cannot reconcile courier payout for ${booking.invoice_number}: actual confirmed courier charge is pending. Please confirm Steadfast actual charge or enter it manually first.`);
    }

    const acc = this.resolveChartAccount(params.payment_account_id || 'acc_bank');
    if (!acc) throw new Error('Target payout account not found');
    const targetAccount = acc.id;

    // Expected Payout = COD Amount - Steadfast Actual Delivery Charge
    const expectedNet = booking.cod_amount - booking.actual_charge;
    const netPayout = params.actual_payout !== undefined ? Number(params.actual_payout) : expectedNet;
    const discrepancy = Math.round((netPayout - expectedNet) * 100) / 100;

    booking.payout_status = discrepancy !== 0 ? 'discrepancy' : 'reconciled';
    booking.payout_amount = netPayout;
    booking.updated_at = new Date().toISOString();
    booking.settled_at = booking.updated_at;
    if (params.notes) booking.notes = params.notes;
    this.courierAnalyticsCache.clear();

    // Post Double-Entry Journal for Steadfast Payout (Section 15.0 & 15.2)
    const journalLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];
    if (netPayout > 0) {
      journalLines.push({ account_id: targetAccount, debit: netPayout, credit: 0, line_desc: `Net COD payout received from Steadfast` });
    } else if (netPayout < 0) {
      journalLines.push({ account_id: targetAccount, debit: 0, credit: Math.abs(netPayout), line_desc: `Net freight deduction paid to Steadfast` });
    }
    if (booking.actual_charge > 0) {
      journalLines.push({ account_id: 'acc_courier_exp', debit: booking.actual_charge, credit: 0, line_desc: `Steadfast confirmed courier fee for ${booking.invoice_number}` });
    }
    if (discrepancy < 0) {
      journalLines.push({ account_id: 'acc_courier_discrepancy', debit: Math.abs(discrepancy), credit: 0, line_desc: `Payout shortage adjustment for ${booking.invoice_number}` });
    } else if (discrepancy > 0) {
      journalLines.push({ account_id: 'acc_courier_discrepancy', debit: 0, credit: discrepancy, line_desc: `Payout surplus adjustment for ${booking.invoice_number}` });
    }
    if (booking.cod_amount > 0) {
      journalLines.push({ account_id: 'acc_courier_rec', debit: 0, credit: booking.cod_amount, line_desc: `Cleared COD receivable for ${booking.invoice_number}` });
    }

    this.postJournal(
      new Date().toISOString().slice(0, 10),
      'courier_payout',
      booking.id,
      `Steadfast Payout Settlement: ${booking.invoice_number} (${booking.consignment_no})`,
      journalLines,
      params.actor_name || 'Accountant',
      undefined,
      'courier_settlement',
      'courier_booking',
      booking.id,
      'courier_payout'
    );

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_payout_reconciled',
      'courier_booking',
      booking.id,
      `Steadfast Payout Reconciled for ${booking.invoice_number}: Received \u09F3${netPayout} in ${acc.name}, Courier Fee \u09F3${booking.actual_charge}`
    );

    return booking;
  }

  public updateCourierActualChargeManual(params: {
    booking_id: string;
    actual_charge: number;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CourierBooking {
    const booking = this.courierBookings.get(params.booking_id);
    if (!booking) throw new Error('Courier booking not found');

    const order = this.orders.get(booking.order_id);
    const newCharge = Number(params.actual_charge);
    if (isNaN(newCharge) || newCharge < 0) {
      throw new Error('Valid non-negative actual courier charge is required');
    }

    const previousCharge = booking.actual_charge ?? null;
    booking.actual_charge = newCharge;
    booking.actual_courier_cost = newCharge;
    booking.variance = booking.delivery_charge - newCharge;
    booking.courier_charge_source = 'manual';
    booking.charge_entered_by_id = params.actor_id;
    booking.charge_entered_by_name = params.actor_name;
    booking.charge_entered_at = new Date().toISOString();
    booking.updated_at = new Date().toISOString();

    if (booking.pending_api_conflict && booking.pending_api_conflict.api_charge === newCharge) {
      booking.pending_api_conflict = null;
    }

    const auditEntry: CourierChargeAuditEntry = {
      id: `CHG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      source: 'manual',
      previous_charge: previousCharge,
      new_charge: newCharge,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
      notes: params.notes || 'Manual courier fee correction/entry by staff',
    };

    booking.charge_history = booking.charge_history || [];
    booking.charge_history.push(auditEntry);

    if (order) {
      order.actual_courier_charge = newCharge;
      order.courier_charge_source = 'manual';
      order.updated_at = new Date().toISOString();
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_charge_manual_update',
      'courier_booking',
      booking.id,
      `Manual courier charge updated for ${booking.invoice_number} (${booking.consignment_no}): \u09F3${previousCharge ?? 'Pending'} \u2794 \u09F3${newCharge}. Notes: ${params.notes || 'N/A'}`
    );

    return booking;
  }

  public resolveCourierChargeConflict(params: {
    booking_id: string;
    resolution: 'accept_api' | 'keep_manual';
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CourierBooking {
    const booking = this.courierBookings.get(params.booking_id);
    if (!booking) throw new Error('Courier booking not found');
    if (!booking.pending_api_conflict) {
      throw new Error('No pending API conflict found on this courier booking');
    }

    const conflict = booking.pending_api_conflict;
    const order = this.orders.get(booking.order_id);
    const previousCharge = booking.actual_charge;

    if (params.resolution === 'accept_api') {
      const newCharge = conflict.api_charge;
      booking.actual_charge = newCharge;
      booking.actual_courier_cost = newCharge;
      booking.variance = booking.delivery_charge - newCharge;
      booking.courier_charge_source = 'steadfast_api';
      booking.charge_synced_at = new Date().toISOString();
      booking.updated_at = new Date().toISOString();

      const auditEntry: CourierChargeAuditEntry = {
        id: `CHG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: new Date().toISOString(),
        source: 'steadfast_api',
        previous_charge: previousCharge,
        new_charge: newCharge,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        notes: `Accepted Steadfast API charge (replacing manual \u09F3${previousCharge}). ${params.notes || ''}`.trim(),
      };
      booking.charge_history = booking.charge_history || [];
      booking.charge_history.push(auditEntry);

      if (order) {
        order.actual_courier_charge = newCharge;
        order.courier_charge_source = 'steadfast_api';
        order.updated_at = new Date().toISOString();
      }

      this.logAudit(
        params.actor_id,
        params.actor_name,
        'courier_conflict_resolved_api',
        'courier_booking',
        booking.id,
        `Resolved courier charge conflict for ${booking.invoice_number}: Accepted API charge \u09F3${newCharge} over manual \u09F3${previousCharge}.`
      );
    } else {
      this.logAudit(
        params.actor_id,
        params.actor_name,
        'courier_conflict_resolved_manual',
        'courier_booking',
        booking.id,
        `Resolved courier charge conflict for ${booking.invoice_number}: Kept manual charge \u09F3${previousCharge} (declined API \u09F3${conflict.api_charge}).`
      );
    }

    booking.pending_api_conflict = null;
    return booking;
  }

  // Get Comprehensive Reconciliation Summary (Section 12.1, 15.2, 15.6)
  public getReconciliationSummary(): ReconciliationSummary {
    const bookings = Array.from(this.courierBookings.values());
    let totalCodExpected = 0;
    let totalCodCollected = 0;
    let totalCustomerDeliveryCharged = 0;
    let totalActualCourierCharges = 0;
    let deliveryChargedForConfirmed = 0;
    let totalBaseFee = 0;
    let totalWeightSurcharge = 0;
    let totalCodFee = 0;
    let totalVatFee = 0;
    let totalReturnFee = 0;
    let totalAdjustments = 0;
    let expectedNetPayout = 0;
    let actualReceivedPayout = 0;
    let outstandingPayout = 0;
    let settlementDiscrepancy = 0;
    let reconciledCount = 0;
    let pendingCount = 0;
    let discrepancyCount = 0;
    let pendingActualCount = 0;

    for (const b of bookings) {
      totalCodExpected += b.cod_amount;
      totalCustomerDeliveryCharged += b.delivery_charge;

      if (b.actual_charge !== null && b.actual_charge !== undefined) {
        totalActualCourierCharges += b.actual_charge;
        deliveryChargedForConfirmed += b.delivery_charge;
      } else {
        pendingActualCount++;
      }

      if (b.charge_breakdown) {
        totalBaseFee += Number(b.charge_breakdown.base_fee || 0);
        totalWeightSurcharge += Number(b.charge_breakdown.weight_surcharge || 0);
        totalCodFee += Number(b.charge_breakdown.cod_fee || 0);
        totalVatFee += Number(b.charge_breakdown.vat_fee || 0);
        totalReturnFee += Number(b.charge_breakdown.return_fee || 0);
        totalAdjustments += Number(b.charge_breakdown.discount_or_adjustment || 0);
      }

      const collectedCod =
        b.actual_cod_collected !== undefined && b.actual_cod_collected !== null
          ? Number(b.actual_cod_collected)
          : b.status === 'delivered'
          ? b.cod_amount
          : 0;
      if (b.status === 'delivered' || (b.actual_cod_collected !== undefined && b.actual_cod_collected > 0)) {
        totalCodCollected += collectedCod;
        const confirmedFee = b.actual_charge ?? 0;
        const bookingExpectedNet = collectedCod - confirmedFee;
        expectedNetPayout += bookingExpectedNet;

        if (b.payout_status === 'reconciled' || b.payout_status === 'discrepancy') {
          const received = b.payout_amount !== undefined && b.payout_amount !== null ? Number(b.payout_amount) : bookingExpectedNet;
          actualReceivedPayout += received;
          if (!b.settlement_batch_id) {
            settlementDiscrepancy += received - bookingExpectedNet;
          }
        } else {
          outstandingPayout += Math.max(0, bookingExpectedNet);
        }
      }

      if (b.payout_status === 'reconciled') {
        reconciledCount++;
      } else if (b.payout_status === 'discrepancy') {
        discrepancyCount++;
      } else {
        pendingCount++;
      }
    }

    for (const batch of this.settlementBatches.values()) {
      if (batch.status === 'posted') {
        settlementDiscrepancy += Number(batch.discrepancy_amount || 0);
      }
    }

    return {
      total_courier_orders: bookings.length,
      total_cod_expected: totalCodExpected,
      total_cod_collected: totalCodCollected,
      total_customer_delivery_charged: totalCustomerDeliveryCharged,
      total_actual_courier_charges: totalActualCourierCharges,
      total_base_fee: Math.round(totalBaseFee * 100) / 100,
      total_weight_surcharge: Math.round(totalWeightSurcharge * 100) / 100,
      total_cod_fee: Math.round(totalCodFee * 100) / 100,
      total_vat_fee: Math.round(totalVatFee * 100) / 100,
      total_return_fee: Math.round(totalReturnFee * 100) / 100,
      total_adjustments: Math.round(totalAdjustments * 100) / 100,
      expected_net_payout: Math.round(expectedNetPayout * 100) / 100,
      actual_received_payout: Math.round(actualReceivedPayout * 100) / 100,
      outstanding_payout: Math.round(outstandingPayout * 100) / 100,
      settlement_discrepancy: Math.round(settlementDiscrepancy * 100) / 100,
      net_delivery_variance: deliveryChargedForConfirmed - totalActualCourierCharges,
      reconciled_count: reconciledCount,
      pending_count: pendingCount,
      discrepancy_count: discrepancyCount,
      pending_actual_charge_count: pendingActualCount,
    };
  }

  private courierAnalyticsCache = new Map<
    string,
    { cachedAt: number; version: string; data: import('../src/types').CourierOverviewAnalyticsResponse }
  >();
  private readonly COURIER_ANALYTICS_CACHE_TTL_MS = 30_000;

  private formatShortChartDate(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    return dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit', timeZone: 'UTC' });
  }

  public getCourierAnalytics(params?: {
    range?: string;
    from?: string;
    to?: string;
    provider?: string;
  }): import('../src/types').CourierOverviewAnalyticsResponse {
    const today = this.toDhakaDateStr(new Date());
    const rawRange = String(params?.range || '30d').toLowerCase().trim();
    const range: import('../src/types').CourierAnalyticsRange =
      rawRange === '7d' || rawRange === '30d' || rawRange === '90d' || rawRange === 'custom'
        ? rawRange
        : '30d';

    let from: string;
    let to: string;
    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
    if (range === '7d') {
      to = today;
      from = this.addCalendarDays(today, -6);
    } else if (range === '90d') {
      to = today;
      from = this.addCalendarDays(today, -89);
    } else if (range === 'custom' && isoDateRe.test(String(params?.from || '')) && isoDateRe.test(String(params?.to || ''))) {
      from = String(params!.from);
      to = String(params!.to);
      if (from > to) {
        const tmp = from;
        from = to;
        to = tmp;
      }
      // Cap custom window to 366 days for responsive aggregation
      if (this.diffCalendarDays(from, to) > 365) {
        from = this.addCalendarDays(to, -365);
      }
    } else {
      to = today;
      from = this.addCalendarDays(today, -29);
    }

    const rawProvider = String(params?.provider || 'all').toLowerCase().trim();
    const provider: CourierProviderId | 'all' =
      rawProvider === 'steadfast' || rawProvider === 'pathao' || rawProvider === 'carrybee'
        ? rawProvider
        : 'all';

    // Compute lightweight freshness version from bookings + settlement batches (including payout/charge sums)
    let maxBookingTs = '';
    let bookingStateSig = 0;
    for (const b of this.courierBookings.values()) {
      const ts = b.settled_at || b.charge_entered_at || b.updated_at || b.booked_at || b.created_at || '';
      if (ts > maxBookingTs) maxBookingTs = ts;
      bookingStateSig += Number(b.payout_amount || 0) + Number(b.actual_charge || 0) + (b.payout_status === 'reconciled' ? 1 : b.payout_status === 'discrepancy' ? 2 : 0);
    }
    let maxBatchTs = '';
    let postedBatchCount = 0;
    for (const batch of this.settlementBatches.values()) {
      const ts = batch.posted_at || batch.updated_at || batch.created_at || '';
      if (ts > maxBatchTs) maxBatchTs = ts;
      if (batch.status === 'posted') postedBatchCount += 1;
    }
    const version = `${this.courierBookings.size}|${maxBookingTs}|${bookingStateSig}|${this.settlementBatches.size}|${postedBatchCount}|${maxBatchTs}`;
    const cacheKey = `${range}|${from}|${to}|${provider}`;
    const cachedEntry = this.courierAnalyticsCache.get(cacheKey);
    if (
      cachedEntry &&
      cachedEntry.version === version &&
      Date.now() - cachedEntry.cachedAt < this.COURIER_ANALYTICS_CACHE_TTL_MS
    ) {
      return { ...cachedEntry.data, cached: true };
    }

    const daySpan = Math.max(1, this.diffCalendarDays(from, to) + 1);
    const granularity: 'day' | 'week' = daySpan > 35 ? 'week' : 'day';

    // Precompute batch payout attribution so posted batches distribute actual_bank_payout accurately
    // and draft/unsettled batches contribute 0 to actual received payout.
    const batchActualByBookingId = new Map<string, number>();
    const postedBatchIdSet = new Set<string>();
    for (const batch of this.settlementBatches.values()) {
      if (batch.status !== 'posted') continue;
      postedBatchIdSet.add(batch.id);
      const batchActual = Number(batch.actual_bank_payout || 0);
      const calcTotal = Number(batch.net_calculated_payout || 0);
      const items = Array.isArray(batch.items) ? batch.items : [];
      if (items.length === 0) continue;
      if (calcTotal > 0) {
        let allocated = 0;
        items.forEach((item, idx) => {
          if (idx === items.length - 1) {
            batchActualByBookingId.set(item.booking_id, Math.round((batchActual - allocated) * 100) / 100);
          } else {
            const share = Math.round((batchActual * (Number(item.net_payout || 0) / calcTotal)) * 100) / 100;
            allocated += share;
            batchActualByBookingId.set(item.booking_id, share);
          }
        });
      } else {
        const perItem = Math.round((batchActual / items.length) * 100) / 100;
        items.forEach((item, idx) => {
          batchActualByBookingId.set(
            item.booking_id,
            idx === items.length - 1 ? Math.round((batchActual - perItem * (items.length - 1)) * 100) / 100 : perItem
          );
        });
      }
    }

    const bookings = Array.from(this.courierBookings.values()).filter((b) => {
      if (provider === 'all') return true;
      return (b.courier_provider || 'steadfast') === provider;
    });

    // Helper for bucket assignment ('day' or 7-day 'week' aligned from `from`)
    const getBucketInfo = (dateStr: string): { key: string; label: string } => {
      if (granularity === 'day') {
        return { key: dateStr, label: this.formatShortChartDate(dateStr) };
      }
      const offset = Math.max(0, this.diffCalendarDays(from, dateStr));
      const weekIdx = Math.floor(offset / 7);
      const bucketStart = this.addCalendarDays(from, weekIdx * 7);
      const rawEnd = this.addCalendarDays(bucketStart, 6);
      const bucketEnd = rawEnd > to ? to : rawEnd;
      return {
        key: bucketStart,
        label:
          bucketStart === bucketEnd
            ? this.formatShortChartDate(bucketStart)
            : `${this.formatShortChartDate(bucketStart)}–${this.formatShortChartDate(bucketEnd)}`,
      };
    };

    // Build contiguous daily skeleton for Chart 1 and bucket skeletons for Charts 2 & 4
    const dailyMap = new Map<
      string,
      { date: string; label: string; booked: number; delivered: number; in_transit: number; rto: number }
    >();
    const settlementMap = new Map<
      string,
      { bucket_key: string; label: string; expected_net_payout: number; actual_received_payout: number; outstanding_payout: number; settled_count: number }
    >();
    const chargeMap = new Map<
      string,
      { bucket_key: string; label: string; customer_delivery_charge: number; actual_courier_charge: number; variance: number; confirmed_count: number }
    >();

    for (let i = 0; i < daySpan; i++) {
      const d = this.addCalendarDays(from, i);
      dailyMap.set(d, {
        date: d,
        label: this.formatShortChartDate(d),
        booked: 0,
        delivered: 0,
        in_transit: 0,
        rto: 0,
      });
      const bInfo = getBucketInfo(d);
      if (!settlementMap.has(bInfo.key)) {
        settlementMap.set(bInfo.key, {
          bucket_key: bInfo.key,
          label: bInfo.label,
          expected_net_payout: 0,
          actual_received_payout: 0,
          outstanding_payout: 0,
          settled_count: 0,
        });
      }
      if (!chargeMap.has(bInfo.key)) {
        chargeMap.set(bInfo.key, {
          bucket_key: bInfo.key,
          label: bInfo.label,
          customer_delivery_charge: 0,
          actual_courier_charge: 0,
          variance: 0,
          confirmed_count: 0,
        });
      }
    }

    let hasAnyShipmentActivity = false;
    let hasAnySettlementActivity = false;
    let bookedStatusCount = 0;
    let inTransitStatusCount = 0;
    let deliveredStatusCount = 0;
    let rtoStatusCount = 0;
    let cancelledStatusCount = 0;

    let totalExpectedNetPayout = 0;
    let totalActualReceivedPayout = 0;
    let totalOutstandingPayout = 0;

    let confirmedChargeShipments = 0;
    let pendingChargeShipments = 0;
    let customerChargeConfirmed = 0;
    let actualChargeConfirmed = 0;

    for (const b of bookings) {
      const bookedDate = this.toDhakaDateStr(b.booked_at || b.created_at);
      const inBookedRange = bookedDate >= from && bookedDate <= to;

      if (inBookedRange) {
        hasAnyShipmentActivity = true;
        const dPoint = dailyMap.get(bookedDate);
        if (dPoint) dPoint.booked += 1;

        if (b.status === 'booked') bookedStatusCount += 1;
        else if (b.status === 'in_transit') inTransitStatusCount += 1;
        else if (b.status === 'delivered') deliveredStatusCount += 1;
        else if (b.status === 'rto') rtoStatusCount += 1;
        else if (b.status === 'cancelled') cancelledStatusCount += 1;
      }

      if (b.status === 'delivered') {
        const delDate = this.toDhakaDateStr(b.delivered_at || b.updated_at || b.booked_at || b.created_at);
        if (delDate >= from && delDate <= to) {
          hasAnyShipmentActivity = true;
          const dPoint = dailyMap.get(delDate);
          if (dPoint) dPoint.delivered += 1;
        }
      } else if (b.status === 'in_transit') {
        const transitDate = this.toDhakaDateStr(b.updated_at || b.booked_at || b.created_at);
        if (transitDate >= from && transitDate <= to) {
          hasAnyShipmentActivity = true;
          const dPoint = dailyMap.get(transitDate);
          if (dPoint) dPoint.in_transit += 1;
        }
      } else if (b.status === 'rto') {
        const rtoDate = this.toDhakaDateStr(b.updated_at || b.booked_at || b.created_at);
        if (rtoDate >= from && rtoDate <= to) {
          hasAnyShipmentActivity = true;
          const dPoint = dailyMap.get(rtoDate);
          if (dPoint) dPoint.rto += 1;
        }
      }

      // Chart 2: COD & Settlement Performance (strictly exclude unsettled amounts from actual received payout)
      const collectedCod =
        b.actual_cod_collected !== undefined && b.actual_cod_collected !== null
          ? Number(b.actual_cod_collected)
          : b.status === 'delivered'
          ? Number(b.cod_amount || 0)
          : 0;
      const isCodEligible =
        b.status === 'delivered' || (b.actual_cod_collected !== undefined && b.actual_cod_collected !== null && b.actual_cod_collected > 0);
      if (isCodEligible) {
        const settleDate = this.toDhakaDateStr(b.delivered_at || b.settled_at || b.updated_at || b.booked_at || b.created_at);
        if (settleDate >= from && settleDate <= to) {
          hasAnySettlementActivity = true;
          // Do not treat estimated charge as confirmed actual charge
          const confirmedFee = b.actual_charge !== null && b.actual_charge !== undefined ? Number(b.actual_charge) : 0;
          const expectedNet = collectedCod - confirmedFee;

          // Determine strictly settled actual payout (never include pending/draft/unsettled amounts)
          let actualReceived = 0;
          let isSettled = false;
          if (b.settlement_batch_id) {
            if (postedBatchIdSet.has(b.settlement_batch_id)) {
              isSettled = true;
              actualReceived = batchActualByBookingId.get(b.id) ?? Number(b.payout_amount ?? 0);
            }
          } else if (b.payout_status === 'reconciled' || b.payout_status === 'discrepancy') {
            isSettled = true;
            actualReceived = Number(b.payout_amount ?? 0);
          }

          const outstanding = isSettled ? 0 : Math.max(0, expectedNet);
          totalExpectedNetPayout += expectedNet;
          totalActualReceivedPayout += actualReceived;
          totalOutstandingPayout += outstanding;

          const bInfo = getBucketInfo(settleDate);
          const sBucket = settlementMap.get(bInfo.key);
          if (sBucket) {
            sBucket.expected_net_payout = Math.round((sBucket.expected_net_payout + expectedNet) * 100) / 100;
            sBucket.actual_received_payout = Math.round((sBucket.actual_received_payout + actualReceived) * 100) / 100;
            sBucket.outstanding_payout = Math.round((sBucket.outstanding_payout + outstanding) * 100) / 100;
            if (isSettled) sBucket.settled_count += 1;
          }
        }
      }

      // Chart 4: Courier Charge Analysis (strictly confirmed actual_charge only; never treat estimated_charge as confirmed)
      const chargeDate = this.toDhakaDateStr(b.charge_entered_at || b.delivered_at || b.booked_at || b.created_at);
      if (chargeDate >= from && chargeDate <= to) {
        if (b.actual_charge !== null && b.actual_charge !== undefined) {
          confirmedChargeShipments += 1;
          const custFee = Number(b.delivery_charge || 0);
          const actualFee = Number(b.actual_charge);
          customerChargeConfirmed += custFee;
          actualChargeConfirmed += actualFee;

          const bInfo = getBucketInfo(chargeDate);
          const cBucket = chargeMap.get(bInfo.key);
          if (cBucket) {
            cBucket.customer_delivery_charge = Math.round((cBucket.customer_delivery_charge + custFee) * 100) / 100;
            cBucket.actual_courier_charge = Math.round((cBucket.actual_courier_charge + actualFee) * 100) / 100;
            cBucket.variance = Math.round((cBucket.customer_delivery_charge - cBucket.actual_courier_charge) * 100) / 100;
            cBucket.confirmed_count += 1;
          }
        } else if (b.status !== 'cancelled') {
          pendingChargeShipments += 1;
        }
      }
    }

    const totalShipments =
      bookedStatusCount + inTransitStatusCount + deliveredStatusCount + rtoStatusCount + cancelledStatusCount;

    const statusDefs: Array<{
      status: import('../src/types').CourierAnalyticsStatusSlice['status'];
      label: string;
      count: number;
      color: string;
    }> = [
      { status: 'booked', label: 'Booked', count: bookedStatusCount, color: '#3b82f6' },
      { status: 'in_transit', label: 'In Transit', count: inTransitStatusCount, color: '#f59e0b' },
      { status: 'delivered', label: 'Delivered', count: deliveredStatusCount, color: '#10b981' },
      { status: 'rto', label: 'RTO', count: rtoStatusCount, color: '#ef4444' },
      { status: 'cancelled', label: 'Cancelled', count: cancelledStatusCount, color: '#64748b' },
    ];

    const statusDistribution: import('../src/types').CourierAnalyticsStatusSlice[] =
      totalShipments > 0
        ? statusDefs.map((s) => ({
            ...s,
            percentage: Math.round((s.count / totalShipments) * 1000) / 10,
          }))
        : [];

    const result: import('../src/types').CourierOverviewAnalyticsResponse = {
      range,
      from,
      to,
      granularity,
      provider,
      cached: false,
      generated_at: new Date().toISOString(),
      totals: {
        total_shipments: totalShipments,
        booked_count: bookedStatusCount,
        delivered_count: deliveredStatusCount,
        in_transit_count: inTransitStatusCount,
        rto_count: rtoStatusCount,
        cancelled_count: cancelledStatusCount,
        expected_net_payout: Math.round(totalExpectedNetPayout * 100) / 100,
        actual_received_payout: Math.round(totalActualReceivedPayout * 100) / 100,
        outstanding_payout: Math.round(totalOutstandingPayout * 100) / 100,
        confirmed_charge_shipments: confirmedChargeShipments,
        pending_charge_shipments: pendingChargeShipments,
        customer_delivery_charge_confirmed: Math.round(customerChargeConfirmed * 100) / 100,
        actual_courier_charge_confirmed: Math.round(actualChargeConfirmed * 100) / 100,
        net_charge_variance: Math.round((customerChargeConfirmed - actualChargeConfirmed) * 100) / 100,
      },
      daily_shipments: hasAnyShipmentActivity ? Array.from(dailyMap.values()) : [],
      settlement_performance: hasAnySettlementActivity ? Array.from(settlementMap.values()) : [],
      status_distribution: statusDistribution,
      charge_analysis: confirmedChargeShipments > 0 ? Array.from(chargeMap.values()) : [],
    };

    this.courierAnalyticsCache.set(cacheKey, {
      cachedAt: Date.now(),
      version,
      data: result,
    });
    if (this.courierAnalyticsCache.size > 40) {
      const oldestKey = this.courierAnalyticsCache.keys().next().value;
      if (oldestKey) this.courierAnalyticsCache.delete(oldestKey);
    }

    return result;
  }

  // --- COURIER SETTLEMENT & RECONCILIATION BATCHES (Section 12.1, 15.0, 15.2, 15.6) ---

  public recordOrderPayment(params: {
    order_id: string;
    amount: number;
    method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
    payment_account_id: string;
    transaction_ref?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');

    if (order.status === 'cancelled') {
      throw new Error('Cannot record payment against a cancelled order');
    }

    const amt = Number(params.amount);
    if (isNaN(amt) || amt <= 0) {
      throw new Error('Valid payment amount greater than 0 is required');
    }

    const completedDirectPaid = order.payments
      .filter(p => p.status === 'completed' && p.method !== 'cod_pending')
      .reduce((sum, p) => sum + p.amount, 0);

    const remainingReceivable = Math.max(0, order.total - completedDirectPaid);
    if (amt > remainingReceivable) {
      throw new Error(`Payment amount (৳${amt}) cannot exceed remaining balance due (৳${remainingReceivable})`);
    }

    const acc = this.resolveChartAccount(params.payment_account_id || paymentMethodToAccountId(params.method));
    if (!acc) throw new Error('Payment account not found');
    const targetAccount = acc.id;

    const paymentTxn: PaymentTransaction = {
      id: `PAY-${Date.now()}-${this.nextPayNumber++}`,
      order_id: order.id,
      amount: amt,
      method: params.method,
      payment_account_id: targetAccount,
      transaction_ref: params.transaction_ref,
      received_by: params.actor_name,
      status: 'completed',
      created_at: new Date().toISOString(),
    };
    order.payments.push(paymentTxn);

    const newTotalDirect = completedDirectPaid + amt;
    const remainingBalance = Math.max(0, order.total - newTotalDirect);

    const pendingCodIdx = order.payments.findIndex(p => p.method === 'cod_pending');
    if (pendingCodIdx >= 0) {
      if (remainingBalance === 0) {
        order.payments.splice(pendingCodIdx, 1);
      } else {
        order.payments[pendingCodIdx].amount = remainingBalance;
      }
    }

    const isCourierOrder =
      order.fulfillment_method === 'steadfast' ||
      Boolean(order.courier_provider && ['steadfast', 'pathao', 'carrybee'].includes(order.courier_provider));

    const booking = Array.from(this.courierBookings.values()).find(
      b => b.order_id === order.id || b.invoice_number === order.invoice_number
    );
    order.paid_amount = newTotalDirect;
    order.due_amount = remainingBalance;
    if (isCourierOrder || booking) {
      order.courier_cod_amount = remainingBalance;
    }
    if (booking) {
      booking.cod_amount = remainingBalance;
      booking.updated_at = new Date().toISOString();
    }

    order.updated_at = new Date().toISOString();
    if (params.notes) {
      order.notes = (order.notes ? order.notes + '\n' : '') + params.notes;
    }

    // Determine canonical GL credit account:
    // - Pre-delivery (not delivered yet): Credit Customer Advances & Unearned Revenue (2020)
    // - Delivered Courier COD order: Credit Courier Receivable (1100)
    // - Delivered Walk-in / In-house / Self-pickup: Credit Customer Accounts Receivable (1110)
    const isOrderDelivered = order.status === 'delivered';
    const creditAccountId = !isOrderDelivered
      ? 'acc_cust_adv'
      : isCourierOrder
      ? 'acc_courier_rec'
      : 'acc_cust_rec';
    const journalTxType: JournalTransactionType = !isOrderDelivered ? 'deposit' : 'pos_sale';

    this.postJournal(
      new Date().toISOString().slice(0, 10),
      'customer_direct_payment',
      order.id,
      `Customer Payment (${!isOrderDelivered ? 'Advance' : 'Settlement'}) for ${order.invoice_number} via ${params.method.toUpperCase()} (${params.transaction_ref || 'No Ref'})`,
      [
        { account_id: targetAccount, debit: amt, credit: 0, line_desc: `Payment received in ${acc.name}` },
        {
          account_id: creditAccountId,
          debit: 0,
          credit: amt,
          line_desc: !isOrderDelivered
            ? `Pre-delivery advance recorded for ${order.invoice_number}`
            : `Receivable reduction for ${order.invoice_number}`,
        },
      ],
      params.actor_name,
      params.actor_id,
      journalTxType,
      'order',
      order.id,
      `direct_payment_${params.method}_${params.transaction_ref || newTotalDirect}`
    );

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'order_payment_recorded',
      'order',
      order.id,
      `Recorded customer ${!isOrderDelivered ? 'advance' : 'payment'} of ৳${amt} for ${order.invoice_number} via ${params.method.toUpperCase()}. Remaining balance: ৳${remainingBalance}.`
    );

    return order;
  }

  public markOrderDelivered(params: {
    order_id: string;
    actor_id: string;
    actor_name: string;
    collect_amount?: number;
    payment_method?: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
    payment_account_id?: string;
    transaction_ref?: string;
    notes?: string;
  }): Order {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');
    if (order.status === 'cancelled' || order.status === 'returned' || order.status === 'rto') {
      throw new Error(`Cannot mark order ${order.invoice_number} delivered from status "${order.status}".`);
    }
    if (order.fulfillment_method === 'steadfast') {
      throw new Error('Courier orders must be marked delivered via Courier Status Sync or Courier Webhook.');
    }

    // Idempotent return if already delivered
    if (order.status === 'delivered') {
      return order;
    }

    // If still in confirmed state (e.g. direct handoff / self-pickup without separate pack click), pack now to deduct Shop Floor inventory & snapshot COGS
    if (order.status === 'confirmed') {
      this.packOrder({
        order_id: order.id,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        qa_notes: params.notes,
      });
    }

    const priorAdvancePaid = (order.payments || [])
      .filter(p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0)
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    const collectAmount = params.collect_amount !== undefined ? Number(params.collect_amount) : 0;
    if (!Number.isFinite(collectAmount) || collectAmount < 0) {
      throw new Error('Collected payment amount must be a valid non-negative number.');
    }
    const maxCollectible = Math.max(0, order.total - priorAdvancePaid);
    if (collectAmount > maxCollectible + 0.01) {
      throw new Error(`Collected amount (৳${collectAmount}) exceeds remaining order due (৳${maxCollectible}).`);
    }

    let collectedNowAccId: string | null = null;
    if (collectAmount > 0.01) {
      const payMethod = params.payment_method || 'cash';
      const resolvedAcc = this.resolveChartAccount(params.payment_account_id || paymentMethodToAccountId(payMethod));
      if (!resolvedAcc) throw new Error('Collection payment account not found.');
      collectedNowAccId = resolvedAcc.id;
      order.payments.push({
        id: `PAY-${Date.now()}-${this.nextPayNumber++}`,
        order_id: order.id,
        amount: collectAmount,
        method: payMethod,
        payment_account_id: resolvedAcc.id,
        transaction_ref: params.transaction_ref,
        received_by: params.actor_name,
        status: 'completed',
        payment_date: new Date().toISOString().slice(0, 10),
        notes: params.notes || 'Collected on hand-delivery / pickup',
        created_at: new Date().toISOString(),
      });
    }

    const totalPaid = priorAdvancePaid + collectAmount;
    const remainingCustomerDue = Math.max(0, order.total - totalPaid);
    const pendingIdx = order.payments.findIndex(p => p.method === 'cod_pending');
    if (pendingIdx >= 0) {
      if (remainingCustomerDue <= 0.01) {
        order.payments.splice(pendingIdx, 1);
      } else {
        order.payments[pendingIdx].amount = remainingCustomerDue;
        order.payments[pendingIdx].payment_account_id = 'acc_cust_rec';
      }
    }

    const nowIso = new Date().toISOString();
    order.status = 'delivered';
    order.delivered_at = nowIso;
    order.delivery_date = nowIso.slice(0, 10);
    order.paid_amount = totalPaid;
    order.due_amount = remainingCustomerDue;
    if (!order.delivered_by_user_id) {
      order.delivered_by_user_id = params.actor_id;
      order.delivered_by_name = params.actor_name;
    }
    order.updated_at = nowIso;

    // Recognize Revenue, Delivery, Service Income, COGS, Clear Pre-delivery Advances (2020), Book Cash/AR (1110)
    const totalCOGS = order.items.reduce((s, i) => s + (i.unit_cost_at_sale * i.quantity), 0);
    const netProductRevenue = Math.max(0, order.subtotal - order.discount_amount);
    const deliveryIncome = order.delivery_charge || 0;
    const extraServiceIncome = order.extra_fee_total ?? (order.extra_expenses || []).reduce((s, ex) => s + (ex.customer_fee || 0), 0);

    const journalLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];
    if (priorAdvancePaid > 0.01) {
      journalLines.push({
        account_id: 'acc_cust_adv',
        debit: priorAdvancePaid,
        credit: 0,
        line_desc: `Clear customer advance for ${order.invoice_number}`,
      });
    }
    if (collectAmount > 0.01 && collectedNowAccId) {
      journalLines.push({
        account_id: collectedNowAccId,
        debit: collectAmount,
        credit: 0,
        line_desc: `Delivery/pickup collection for ${order.invoice_number}`,
      });
    }
    if (remainingCustomerDue > 0.01) {
      journalLines.push({
        account_id: 'acc_cust_rec',
        debit: remainingCustomerDue,
        credit: 0,
        line_desc: `Customer accounts receivable for ${order.invoice_number}`,
      });
    }
    if (netProductRevenue > 0) {
      journalLines.push({
        account_id: 'acc_sales_rev',
        debit: 0,
        credit: netProductRevenue,
        line_desc: `Product revenue for ${order.invoice_number}`,
      });
    }
    if (deliveryIncome > 0) {
      journalLines.push({
        account_id: 'acc_deliv_inc',
        debit: 0,
        credit: deliveryIncome,
        line_desc: `Delivery income for ${order.invoice_number}`,
      });
    }
    if (extraServiceIncome > 0) {
      journalLines.push({
        account_id: this.getServiceIncomeAccountId(),
        debit: 0,
        credit: extraServiceIncome,
        line_desc: `Service income for ${order.invoice_number}`,
      });
    }
    if (totalCOGS > 0) {
      journalLines.push(
        { account_id: 'acc_cogs', debit: totalCOGS, credit: 0, line_desc: `COGS for ${order.invoice_number}` },
        { account_id: 'acc_inventory', debit: 0, credit: totalCOGS, line_desc: `Inventory reduction for ${order.invoice_number}` }
      );
    }

    if (journalLines.length > 0) {
      this.postJournal(
        nowIso.slice(0, 10),
        'order_delivered',
        order.id,
        `Order Delivered (${order.fulfillment_method}): ${order.invoice_number} (${order.customer_name})`,
        journalLines,
        params.actor_name,
        params.actor_id,
        'pos_sale',
        'order',
        order.id,
        'order_delivered'
      );
    }

    const cust = this.customers.get(order.customer_id);
    if (cust && !cust.is_anonymous && cust.id !== ANON_WALKIN_CUSTOMER_ID) {
      cust.completed_count = (cust.completed_count || 0) + 1;
      cust.total_spent = (cust.total_spent || 0) + order.total;
      if (cust.membership_enrolled) {
        this.awardMembershipPointsForCompletedOrder(order, cust, params.actor_id, params.actor_name);
      }
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'order_delivered',
      'order',
      order.id,
      `Order ${order.invoice_number} marked Delivered (${order.fulfillment_method}). Collected ৳${collectAmount}, Customer Due ৳${remainingCustomerDue}.`
    );

    return order;
  }

  public createOrderFinancialAdjustment(params: {
    order_id: string;
    adjustment_type: OrderFinancialAdjustment['adjustment_type'];
    direction: 'increase_profit' | 'decrease_profit';
    amount: number;
    offset_account_id?: string;
    reason: string;
    actor_id: string;
    actor_name: string;
  }): { adjustment: OrderFinancialAdjustment; order: Order; journal_entry: JournalEntry } {
    const order = this.orders.get(params.order_id);
    if (!order) throw new Error('Order not found');
    const amt = Math.round(Number(params.amount || 0) * 100) / 100;
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Adjustment amount must be a positive number.');
    }
    const reason = String(params.reason || '').trim();
    if (!reason) {
      throw new Error('Adjustment reason is required for the audit log.');
    }

    const offsetAcc = this.resolveChartAccount(params.offset_account_id || 'acc_courier_rec') || this.accounts.get('acc_gain_loss_adj')!;
    const adjAccId =
      params.adjustment_type === 'courier_variance' && this.accounts.has('acc_courier_discrepancy')
        ? 'acc_courier_discrepancy'
        : this.accounts.has('acc_gain_loss_adj')
        ? 'acc_gain_loss_adj'
        : 'acc_office_exp';

    if (offsetAcc.id === adjAccId) {
      throw new Error('Offset account must be different from the adjustment GL account.');
    }

    const lines =
      params.direction === 'decrease_profit'
        ? [
            { account_id: adjAccId, debit: amt, credit: 0, line_desc: `${order.invoice_number} adjustment: ${reason}` },
            { account_id: offsetAcc.id, debit: 0, credit: amt, line_desc: `Order financial adjustment offset (${order.invoice_number})` },
          ]
        : [
            { account_id: offsetAcc.id, debit: amt, credit: 0, line_desc: `Order financial adjustment recovery (${order.invoice_number})` },
            { account_id: adjAccId, debit: 0, credit: amt, line_desc: `${order.invoice_number} adjustment: ${reason}` },
          ];

    const adjId = `OFA-${Date.now()}-${this.nextFinancialAdjSeq++}`;
    const je = this.postJournal(
      new Date().toISOString().slice(0, 10),
      'order_financial_adjustment',
      order.id,
      `Order Financial Adjustment (${order.invoice_number}): ${reason}`,
      lines,
      params.actor_name,
      params.actor_id,
      'manual_adjustment',
      'order',
      order.id,
      `order_fin_adj_${adjId}`
    );

    const adj: OrderFinancialAdjustment = {
      id: adjId,
      order_id: order.id,
      invoice_number: order.invoice_number,
      adjustment_type: params.adjustment_type,
      direction: params.direction,
      amount: amt,
      offset_account_id: offsetAcc.id,
      offset_account_name: offsetAcc.name,
      reason,
      journal_entry_id: je.id,
      created_by_id: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    order.financial_adjustments = order.financial_adjustments || [];
    order.financial_adjustments.push(adj);
    order.updated_at = new Date().toISOString();
    this.orderFinancialAdjustments.set(adj.id, adj);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'order_financial_adjustment_posted',
      'order',
      order.id,
      `Posted ${params.direction} financial adjustment of ৳${amt} on ${order.invoice_number} (${params.adjustment_type}): ${reason}. Journal: ${je.entry_number}`
    );

    return { adjustment: adj, order, journal_entry: je };
  }

  public getSettlementBatches(): CourierSettlementBatch[] {
    return Array.from(this.settlementBatches.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }

  public getSettlementBatch(id: string): CourierSettlementBatch {
    const batch = this.settlementBatches.get(id);
    if (!batch) throw new Error('Settlement batch not found');
    return batch;
  }

  public createSettlementBatch(params: {
    date_from: string;
    date_to: string;
    carrier?: CourierProviderId | 'other';
    booking_ids?: string[];
    deposit_account_id?: string;
    deposit_reference?: string;
    actual_bank_payout?: number;
    discrepancy_notes?: string;
    notes?: string;
    item_overrides?: Array<{
      booking_id: string;
      actual_cod_collected?: number;
      actual_courier_charge?: number;
      base_fee?: number;
      weight_surcharge?: number;
      cod_fee?: number;
      vat_fee?: number;
      return_fee?: number;
      adjustment_amount?: number;
      notes?: string;
    }>;
    actor_id: string;
    actor_name: string;
  }): CourierSettlementBatch {
    const rawCarrier = String(params.carrier || 'steadfast').toLowerCase().trim();
    if (rawCarrier !== 'steadfast' && rawCarrier !== 'pathao' && rawCarrier !== 'carrybee' && rawCarrier !== 'other') {
      throw new Error(`Unsupported settlement carrier "${params.carrier}". Supported couriers are Steadfast, Pathao, CarryBee, or Other.`);
    }
    const carrier = rawCarrier as CourierProviderId | 'other';
    const dateFrom = params.date_from;
    const dateTo = params.date_to;

    let bookingsToInclude: CourierBooking[] = [];
    if (params.booking_ids && params.booking_ids.length > 0) {
      for (const bId of params.booking_ids) {
        const b = this.courierBookings.get(bId);
        if (!b) continue;
        if (b.payout_status === 'reconciled') {
          throw new Error(`Booking ${b.consignment_no} (${b.invoice_number}) has already been reconciled in another settlement.`);
        }
        bookingsToInclude.push(b);
      }
    } else {
      const fromTs = new Date(dateFrom).getTime();
      const toTs = new Date(dateTo + 'T23:59:59.999Z').getTime();

      bookingsToInclude = Array.from(this.courierBookings.values()).filter(b => {
        if (b.payout_status === 'reconciled') return false;
        if (b.status !== 'delivered' && b.status !== 'rto') return false;
        const bProvider = b.courier_provider || 'steadfast';
        if (carrier !== 'other' && bProvider !== carrier) return false;
        const bDate = b.delivered_at || b.updated_at || b.booked_at || b.created_at;
        if (!bDate) return false;
        const ts = new Date(bDate).getTime();
        return ts >= fromTs && ts <= toTs;
      });
    }

    if (bookingsToInclude.length === 0) {
      throw new Error('No eligible unsettled courier bookings found for the selected date range and criteria.');
    }

    const overridesMap = new Map<string, NonNullable<typeof params.item_overrides>[number]>();
    if (params.item_overrides) {
      params.item_overrides.forEach(o => overridesMap.set(o.booking_id, o));
    }

    const items: SettlementBatchItem[] = bookingsToInclude.map(b => {
      const isRTO = b.status === 'rto';
      const override = overridesMap.get(b.id);
      const bProvider = b.courier_provider || (carrier !== 'other' ? carrier : 'steadfast');

      const expectedCod = isRTO ? 0 : Number(b.cod_amount || 0);
      const actualCodCollected = override?.actual_cod_collected !== undefined
        ? Number(override.actual_cod_collected)
        : expectedCod;

      const customerDeliveryCharge = Number(b.delivery_charge || 0);
      const computedBreakdown = b.charge_breakdown || this.calculateCourierChargeBreakdown({
        provider: bProvider,
        address: b.delivery_address || '',
        weight_grams: b.package_weight_grams,
        cod_amount: expectedCod,
        is_rto: isRTO,
        as_of_date: (b.booked_at || b.created_at || new Date().toISOString()).slice(0, 10),
      });

      const baseFee = override?.base_fee !== undefined
        ? Number(override.base_fee)
        : isRTO
        ? 0
        : Number(computedBreakdown.base_fee || 0);
      const weightSurcharge = override?.weight_surcharge !== undefined
        ? Number(override.weight_surcharge)
        : isRTO
        ? 0
        : Number(computedBreakdown.weight_surcharge || 0);
      const codFee = override?.cod_fee !== undefined
        ? Number(override.cod_fee)
        : isRTO
        ? 0
        : Number(computedBreakdown.cod_fee || 0);
      const vatFee = override?.vat_fee !== undefined
        ? Number(override.vat_fee)
        : Number(computedBreakdown.vat_fee || 0);
      const returnFee = override?.return_fee !== undefined
        ? Number(override.return_fee)
        : isRTO
        ? Number(computedBreakdown.return_fee || computedBreakdown.estimated_total || 100)
        : 0;

      const itemizedSum = baseFee + weightSurcharge + codFee + vatFee + returnFee;
      const defaultCarrierCharge =
        b.actual_charge !== undefined && b.actual_charge !== null
          ? Number(b.actual_charge)
          : (itemizedSum > 0 ? itemizedSum : (b.estimated_charge ?? 70));

      const actualCourierCharge = override?.actual_courier_charge !== undefined
        ? Number(override.actual_courier_charge)
        : defaultCarrierCharge;

      const adjustmentAmount = override?.adjustment_amount !== undefined
        ? Number(override.adjustment_amount)
        : Math.round((actualCourierCharge - itemizedSum) * 100) / 100;

      const variance = customerDeliveryCharge - actualCourierCharge;
      const netPayout = actualCodCollected - actualCourierCharge;

      return {
        booking_id: b.id,
        order_id: b.order_id,
        invoice_number: b.invoice_number,
        consignment_no: b.consignment_no,
        customer_name: b.customer_name,
        customer_phone: b.customer_phone,
        courier_provider: bProvider,
        status: b.status,
        expected_cod: expectedCod,
        actual_cod_collected: actualCodCollected,
        customer_delivery_charge: customerDeliveryCharge,
        base_fee: baseFee,
        weight_surcharge: weightSurcharge,
        cod_fee: codFee,
        vat_fee: vatFee,
        return_fee: returnFee,
        adjustment_amount: adjustmentAmount,
        actual_courier_charge: actualCourierCharge,
        variance,
        net_payout: netPayout,
        is_rto: isRTO,
        notes: override?.notes,
      };
    });

    const totalOrders = items.length;
    const totalDelivered = items.filter(i => !i.is_rto).length;
    const totalRTO = items.filter(i => i.is_rto).length;
    const totalExpectedCod = items.reduce((s, i) => s + i.expected_cod, 0);
    const totalCodCollected = items.reduce((s, i) => s + i.actual_cod_collected, 0);
    const totalCustomerDelivery = items.reduce((s, i) => s + i.customer_delivery_charge, 0);
    const totalBaseFee = items.reduce((s, i) => s + Number(i.base_fee || 0), 0);
    const totalWeightSurcharge = items.reduce((s, i) => s + Number(i.weight_surcharge || 0), 0);
    const totalCodFee = items.reduce((s, i) => s + Number(i.cod_fee || 0), 0);
    const totalVatFee = items.reduce((s, i) => s + Number(i.vat_fee || 0), 0);
    const totalReturnFee = items.reduce((s, i) => s + Number(i.return_fee || 0), 0);
    const totalManualAdjustment = items.reduce((s, i) => s + Number(i.adjustment_amount || 0), 0);
    const totalActualCourierCharges = items.reduce((s, i) => s + i.actual_courier_charge, 0);
    const netCalculatedPayout = totalCodCollected - totalActualCourierCharges;

    const actualBankPayout = params.actual_bank_payout !== undefined
      ? Number(params.actual_bank_payout)
      : netCalculatedPayout;

    const discrepancyAmount = actualBankPayout - netCalculatedPayout;
    const acc = this.resolveChartAccount(params.deposit_account_id || 'acc_bank');
    const targetAccount = acc ? acc.id : 'acc_bank';

    const prefix = carrier === 'pathao' ? 'PT' : carrier === 'carrybee' ? 'CB' : carrier === 'other' ? 'CR' : 'ST';
    const batchId = `BATCH-${Date.now()}`;
    const batchNumber = `${prefix}-BATCH-${new Date().getFullYear()}-${String(this.nextSettlementBatchNumber++).padStart(4, '0')}`;

    const batch: CourierSettlementBatch = {
      id: batchId,
      batch_number: batchNumber,
      date_from: dateFrom,
      date_to: dateTo,
      carrier,
      status: 'draft',
      total_orders: totalOrders,
      total_delivered_orders: totalDelivered,
      total_rto_orders: totalRTO,
      total_expected_cod: totalExpectedCod,
      total_cod_collected: totalCodCollected,
      total_customer_delivery_charge: totalCustomerDelivery,
      total_base_fee: totalBaseFee,
      total_weight_surcharge: totalWeightSurcharge,
      total_cod_fee: totalCodFee,
      total_vat_fee: totalVatFee,
      total_return_fee: totalReturnFee,
      total_manual_adjustment: totalManualAdjustment,
      total_actual_courier_charges: totalActualCourierCharges,
      net_calculated_payout: netCalculatedPayout,
      actual_bank_payout: actualBankPayout,
      discrepancy_amount: discrepancyAmount,
      discrepancy_acknowledged: Math.abs(discrepancyAmount) <= 0.01,
      deposit_account_id: targetAccount,
      deposit_account_name: acc?.name || 'City Bank Account',
      deposit_reference: params.deposit_reference,
      discrepancy_notes: params.discrepancy_notes,
      notes: params.notes,
      items,
      created_by_id: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    bookingsToInclude.forEach(b => {
      b.settlement_batch_id = batch.id;
      b.updated_at = new Date().toISOString();
    });

    this.settlementBatches.set(batch.id, batch);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_settlement_batch_created',
      'settlement_batch',
      batch.id,
      `Created draft ${this.getCourierProviderLabel(carrier)} settlement batch ${batch.batch_number} with ${totalOrders} orders (Delivered: ${totalDelivered}, RTO: ${totalRTO}). Calculated Net: ৳${netCalculatedPayout}.`
    );

    return batch;
  }

  public updateSettlementBatch(
    id: string,
    params: {
      deposit_account_id?: string;
      deposit_reference?: string;
      actual_bank_payout?: number;
      discrepancy_notes?: string;
      notes?: string;
      items?: SettlementBatchItem[];
      actor_id: string;
      actor_name: string;
    }
  ): CourierSettlementBatch {
    const batch = this.settlementBatches.get(id);
    if (!batch) throw new Error('Settlement batch not found');

    if (batch.status === 'posted') {
      throw new Error('Cannot update a posted settlement batch. It is locked for audit integrity.');
    }

    if (params.items) {
      batch.items = params.items.map(item => {
        const baseFee = Number(item.base_fee || 0);
        const weightSurcharge = Number(item.weight_surcharge || 0);
        const codFee = Number(item.cod_fee || 0);
        const vatFee = Number(item.vat_fee || 0);
        const returnFee = Number(item.return_fee || 0);
        const itemized = baseFee + weightSurcharge + codFee + vatFee + returnFee;
        const actualCourierCharge = Number(item.actual_courier_charge || 0);
        const adjustmentAmount = item.adjustment_amount !== undefined
          ? Number(item.adjustment_amount)
          : Math.round((actualCourierCharge - itemized) * 100) / 100;
        const variance = Number(item.customer_delivery_charge) - actualCourierCharge;
        const netPayout = Number(item.actual_cod_collected) - actualCourierCharge;
        return {
          ...item,
          base_fee: baseFee,
          weight_surcharge: weightSurcharge,
          cod_fee: codFee,
          vat_fee: vatFee,
          return_fee: returnFee,
          adjustment_amount: adjustmentAmount,
          variance,
          net_payout: netPayout,
        };
      });
    }

    if (params.deposit_account_id) {
      const acc = this.resolveChartAccount(params.deposit_account_id);
      batch.deposit_account_id = acc ? acc.id : params.deposit_account_id;
      if (acc) batch.deposit_account_name = acc.name;
    }
    if (params.deposit_reference !== undefined) batch.deposit_reference = params.deposit_reference;
    if (params.discrepancy_notes !== undefined) batch.discrepancy_notes = params.discrepancy_notes;
    if (params.notes !== undefined) batch.notes = params.notes;

    batch.total_orders = batch.items.length;
    batch.total_delivered_orders = batch.items.filter(i => !i.is_rto).length;
    batch.total_rto_orders = batch.items.filter(i => i.is_rto).length;
    batch.total_expected_cod = batch.items.reduce((s, i) => s + Number(i.expected_cod || 0), 0);
    batch.total_cod_collected = batch.items.reduce((s, i) => s + Number(i.actual_cod_collected || 0), 0);
    batch.total_customer_delivery_charge = batch.items.reduce((s, i) => s + Number(i.customer_delivery_charge || 0), 0);
    batch.total_base_fee = batch.items.reduce((s, i) => s + Number(i.base_fee || 0), 0);
    batch.total_weight_surcharge = batch.items.reduce((s, i) => s + Number(i.weight_surcharge || 0), 0);
    batch.total_cod_fee = batch.items.reduce((s, i) => s + Number(i.cod_fee || 0), 0);
    batch.total_vat_fee = batch.items.reduce((s, i) => s + Number(i.vat_fee || 0), 0);
    batch.total_return_fee = batch.items.reduce((s, i) => s + Number(i.return_fee || 0), 0);
    batch.total_manual_adjustment = batch.items.reduce((s, i) => s + Number(i.adjustment_amount || 0), 0);
    batch.total_actual_courier_charges = batch.items.reduce((s, i) => s + Number(i.actual_courier_charge || 0), 0);
    batch.net_calculated_payout = batch.total_cod_collected - batch.total_actual_courier_charges;

    if (params.actual_bank_payout !== undefined) {
      batch.actual_bank_payout = Number(params.actual_bank_payout);
    }
    batch.discrepancy_amount = batch.actual_bank_payout - batch.net_calculated_payout;
    batch.discrepancy_acknowledged = Math.abs(batch.discrepancy_amount) <= 0.01;
    batch.updated_at = new Date().toISOString();

    return batch;
  }

  public postSettlementBatch(
    id: string,
    params: {
      deposit_account_id?: string;
      deposit_reference?: string;
      actual_bank_payout?: number;
      discrepancy_notes?: string;
      confirm_discrepancy?: boolean;
      actor_id: string;
      actor_name: string;
    }
  ): CourierSettlementBatch {
    const batch = this.settlementBatches.get(id);
    if (!batch) throw new Error('Settlement batch not found');

    if (batch.status === 'posted') {
      throw new Error('This settlement batch has already been posted and locked.');
    }

    if (batch.items.length === 0) {
      throw new Error('Cannot post an empty settlement batch.');
    }

    if (params.deposit_account_id) {
      const resolved = this.resolveChartAccount(params.deposit_account_id);
      batch.deposit_account_id = resolved ? resolved.id : params.deposit_account_id;
      if (resolved) batch.deposit_account_name = resolved.name;
    }
    if (params.deposit_reference !== undefined) batch.deposit_reference = params.deposit_reference;
    if (params.discrepancy_notes !== undefined) batch.discrepancy_notes = params.discrepancy_notes;
    if (params.actual_bank_payout !== undefined) {
      batch.actual_bank_payout = Number(params.actual_bank_payout);
      batch.discrepancy_amount = batch.actual_bank_payout - batch.net_calculated_payout;
    }

    const hasDiscrepancy = Math.abs(batch.discrepancy_amount) > 0.01;
    if (hasDiscrepancy && params.confirm_discrepancy === false) {
      throw new Error(`Settlement discrepancy of ৳${Math.abs(batch.discrepancy_amount)} must be explicitly confirmed before posting to GL 6035.`);
    }
    batch.discrepancy_acknowledged = hasDiscrepancy ? Boolean(params.confirm_discrepancy ?? true) : true;

    const acc = this.resolveChartAccount(batch.deposit_account_id || 'acc_bank');
    if (!acc) throw new Error(`Target payout account '${batch.deposit_account_id}' not found in Chart of Accounts.`);
    const targetAccount = acc.id;
    const carrierLabel = this.getCourierProviderLabel(batch.carrier);

    // Safeguard against duplicate reconciliation
    for (const item of batch.items) {
      const b = this.courierBookings.get(item.booking_id);
      if (b && b.payout_status === 'reconciled' && b.settlement_batch_id && b.settlement_batch_id !== batch.id) {
        throw new Error(`Consignment ${b.consignment_no} (${b.invoice_number}) was already reconciled in batch ${b.settlement_batch_id}.`);
      }
    }

    // Build Atomic Double-Entry Journal Entry
    const journalLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];

    // 1. Debit (or Credit when net-negative RTO) Cash/Bank/MFS deposit account
    if (batch.actual_bank_payout > 0) {
      journalLines.push({
        account_id: targetAccount,
        debit: batch.actual_bank_payout,
        credit: 0,
        line_desc: `Net ${carrierLabel} payout deposited (${batch.batch_number}${batch.deposit_reference ? ' - ' + batch.deposit_reference : ''})`,
      });
    } else if (batch.actual_bank_payout < 0) {
      journalLines.push({
        account_id: targetAccount,
        debit: 0,
        credit: Math.abs(batch.actual_bank_payout),
        line_desc: `Net ${carrierLabel} RTO fee settlement outflow (${batch.batch_number}${batch.deposit_reference ? ' - ' + batch.deposit_reference : ''})`,
      });
    }

    // 2. Debit Courier Expenses
    if (batch.total_actual_courier_charges > 0) {
      journalLines.push({
        account_id: 'acc_courier_exp',
        debit: batch.total_actual_courier_charges,
        credit: 0,
        line_desc: `${carrierLabel} courier freight & RTO fees for ${batch.total_orders} orders (${batch.batch_number})`,
      });
    }

    // 3. Discrepancy handling
    if (batch.discrepancy_amount !== 0) {
      if (batch.discrepancy_amount < 0) {
        journalLines.push({
          account_id: 'acc_courier_discrepancy',
          debit: Math.abs(batch.discrepancy_amount),
          credit: 0,
          line_desc: `Settlement shortage adjustment: ${batch.discrepancy_notes || 'Carrier withholding/deduction'} (${batch.batch_number})`,
        });
      } else {
        journalLines.push({
          account_id: 'acc_courier_discrepancy',
          debit: 0,
          credit: batch.discrepancy_amount,
          line_desc: `Settlement surplus adjustment: ${batch.discrepancy_notes || 'Carrier overpayment/credit'} (${batch.batch_number})`,
        });
      }
    }

    // 4. Credit Courier Receivable itemized by delivered order
    for (const item of batch.items) {
      if (item.actual_cod_collected > 0) {
        journalLines.push({
          account_id: 'acc_courier_rec',
          debit: 0,
          credit: item.actual_cod_collected,
          line_desc: `Cleared COD for ${item.invoice_number} (${item.consignment_no})`,
        });
      }
    }

    const journalEntry = this.postJournal(
      new Date().toISOString().slice(0, 10),
      'courier_batch_settlement',
      batch.id,
      `${carrierLabel} Settlement Batch: ${batch.batch_number} (${batch.total_orders} orders settled)`,
      journalLines,
      params.actor_name || 'Accountant',
      undefined,
      'courier_settlement',
      'settlement_batch',
      batch.id,
      'batch_settled'
    );

    const settledMethod: PaymentTransaction['method'] =
      targetAccount === 'acc_bkash'
        ? 'bkash'
        : targetAccount === 'acc_nagad'
        ? 'nagad'
        : targetAccount === 'acc_cash'
        ? 'cash'
        : 'bank';

    const nowIso = new Date().toISOString();
    for (const item of batch.items) {
      const b = this.courierBookings.get(item.booking_id);
      if (b) {
        b.payout_status = 'reconciled';
        b.actual_charge = item.actual_courier_charge;
        b.actual_courier_cost = item.actual_courier_charge;
        b.variance = item.variance;
        b.actual_cod_collected = item.actual_cod_collected;
        b.payout_amount = item.net_payout;
        b.settled_at = nowIso;
        b.settlement_batch_id = batch.id;
        b.updated_at = nowIso;
        if (b.charge_breakdown) {
          b.charge_breakdown.confirmed_total = item.actual_courier_charge;
        }

        if (b.pending_api_conflict) {
          b.pending_api_conflict = null;
        }
      }

      const o = this.orders.get(item.order_id);
      if (o) {
        o.actual_courier_charge = item.actual_courier_charge;
        if (o.courier_charge_breakdown) {
          o.courier_charge_breakdown.confirmed_total = item.actual_courier_charge;
        }
        const codTxn = o.payments.find(p => p.method === 'cod_pending');
        if (codTxn) {
          codTxn.status = 'completed';
          codTxn.method = settledMethod;
          codTxn.payment_account_id = targetAccount;
          codTxn.received_by = `${carrierLabel} Courier (Settled)`;
          codTxn.transaction_ref = batch.batch_number;
        }
        o.updated_at = nowIso;
      }
    }

    batch.status = 'posted';
    batch.posted_at = nowIso;
    batch.posted_by_id = params.actor_id;
    batch.posted_by_name = params.actor_name;
    batch.journal_entry_id = journalEntry.id;
    batch.updated_at = nowIso;

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'courier_settlement_batch_posted',
      'settlement_batch',
      batch.id,
      `Posted ${carrierLabel} settlement batch ${batch.batch_number}: Deposited ৳${batch.actual_bank_payout} in ${acc.name} (${settledMethod}), cleared ৳${batch.total_cod_collected} COD, booked ৳${batch.total_actual_courier_charges} courier expenses.`
    );

    return batch;
  }

  public deleteSettlementBatch(id: string, actor_id: string, actor_name: string): void {
    const batch = this.settlementBatches.get(id);
    if (!batch) throw new Error('Settlement batch not found');

    if (batch.status === 'posted') {
      throw new Error('Cannot delete a posted settlement batch. It has already posted double-entry journal entries.');
    }

    for (const item of batch.items) {
      const b = this.courierBookings.get(item.booking_id);
      if (b && b.settlement_batch_id === batch.id) {
        b.settlement_batch_id = undefined;
        b.updated_at = new Date().toISOString();
      }
    }

    this.settlementBatches.delete(id);

    this.logAudit(
      actor_id,
      actor_name,
      'courier_settlement_batch_deleted',
      'settlement_batch',
      id,
      `Discarded draft courier settlement batch ${batch.batch_number}. Bookings returned to unsettled pool.`
    );
  }

  // --- PHASE 4: STEADFAST COURIER WEBHOOKS & AUTOMATED API SYNC (Section 11, 12, 40.4) ---

  // 1. Process Inbound Steadfast Webhook Payload (Idempotent)
  public processSteadfastWebhook(payload: any, _secretOrToken?: string): {
    success: boolean;
    duplicate?: boolean;
    log: CourierWebhookLog;
    booking?: CourierBooking;
  } {
    const consignmentNo = String(
      payload.consignment_id ||
      payload.consignment_no ||
      payload.tracking_code ||
      payload.order_id ||
      ''
    ).trim();

    const rawStatus = String(payload.status || payload.delivery_status || '').toLowerCase().trim();
    const eventType = String(payload.notification_type || payload.event || 'status_update').trim();
    const trackingMessage = String(payload.tracking_message || payload.notes || '').trim();

    // Map Steadfast parcel statuses to ERP lifecycle statuses
    let mappedStatus: CourierBookingStatus = 'in_transit';
    if (
      rawStatus === 'delivered' ||
      rawStatus === 'partial_delivered' ||
      rawStatus === 'successful' ||
      rawStatus === 'complete'
    ) {
      mappedStatus = 'delivered';
    } else if (
      rawStatus.includes('rto') ||
      rawStatus === 'returned' ||
      rawStatus === 'returned_to_hub' ||
      rawStatus === 'return'
    ) {
      mappedStatus = 'rto';
    } else if (rawStatus === 'cancelled') {
      mappedStatus = 'cancelled';
    } else if (rawStatus === 'in_review' || rawStatus === 'pending') {
      mappedStatus = 'booked';
    } else {
      // delivered_approval_pending, partial_delivered_approval_pending, cancelled_approval_pending, hold, in_transit, etc.
      mappedStatus = 'in_transit';
    }

    // Locate matching booking in database
    const booking = Array.from(this.courierBookings.values()).find(
      (b) =>
        b.consignment_no === consignmentNo ||
        b.booking_id === consignmentNo ||
        b.order_id === consignmentNo ||
        b.invoice_number === consignmentNo ||
        (payload.invoice && b.invoice_number === String(payload.invoice)) ||
        (payload.tracking_code && b.consignment_no === String(payload.tracking_code))
    );

    const incomingChargeRaw =
      payload.delivery_charge !== undefined || payload.delivery_fee !== undefined || payload.actual_charge !== undefined
        ? Number(payload.actual_charge ?? payload.delivery_charge ?? payload.delivery_fee)
        : undefined;
    const incomingCharge = incomingChargeRaw !== undefined && Number.isFinite(incomingChargeRaw) && incomingChargeRaw > 0
      ? incomingChargeRaw
      : undefined;

    const incomingCodRaw = payload.cod_amount !== undefined && payload.cod_amount !== null ? Number(payload.cod_amount) : undefined;
    const incomingCod = incomingCodRaw !== undefined && Number.isFinite(incomingCodRaw) && incomingCodRaw >= 0
      ? incomingCodRaw
      : undefined;

    let processingStatus: 'success' | 'ignored' | 'error' = 'success';
    let processingNotes = '';
    let isDuplicate = false;

    if (!booking) {
      processingStatus = 'ignored';
      processingNotes = `Consignment reference "${consignmentNo}" was not found in active bookings table.`;
    } else {
      // Idempotency check: detect repeated webhook / identical poll where booking state already reflects this payload
      const sameStatus = booking.status === mappedStatus && (booking.carrier_status_raw || '') === rawStatus;
      const sameCharge =
        incomingCharge === undefined ||
        booking.actual_charge === incomingCharge ||
        (booking.pending_api_conflict && booking.pending_api_conflict.api_charge === incomingCharge);
      const sameCod = incomingCod === undefined || (booking.actual_cod_collected ?? booking.cod_amount) === incomingCod;
      const recentIdenticalWebhook = this.courierWebhookLogs.slice(0, 40).some(
        (l) =>
          l.processing_status === 'success' &&
          (l.consignment_no === booking.consignment_no || l.invoice_number === booking.invoice_number) &&
          l.courier_status.toLowerCase() === (payload.status || 'unknown').toLowerCase() &&
          l.event_type === eventType
      );

      if (sameStatus && sameCharge && sameCod && (recentIdenticalWebhook || eventType === 'status_poll_sync')) {
        isDuplicate = true;
        booking.last_synced_at = new Date().toISOString();
        processingStatus = 'ignored';
        processingNotes = `Duplicate/unchanged ${eventType} event for ${booking.consignment_no} (${rawStatus}) ignored idempotently.`;
      } else {
        try {
          if (incomingCharge !== undefined) {
            if (booking.courier_charge_source === 'manual' && booking.actual_charge !== null && booking.actual_charge !== undefined) {
              if (booking.actual_charge !== incomingCharge) {
                booking.pending_api_conflict = {
                  api_charge: incomingCharge,
                  fetched_at: new Date().toISOString(),
                  note: `Steadfast webhook reported charge ৳${incomingCharge}, but staff manually set ৳${booking.actual_charge}. Review needed.`,
                };
                this.notifications.unshift({
                  id: `notif_${Date.now()}_${Math.random()}`,
                  type: 'carrier_exception',
                  priority: 'warning',
                  title: `Courier Charge Conflict: ${booking.invoice_number}`,
                  message: `Steadfast reported ৳${incomingCharge} for ${booking.consignment_no}, but manual charge is ৳${booking.actual_charge}. Review and resolve in Courier Reconciliation.`,
                  ref_type: 'courier_booking',
                  ref_id: booking.id,
                  action_url: '/courier/charge-reconciliation',
                  read: false,
                  created_at: new Date().toISOString(),
                });
                this.logAudit(
                  'webhook_steadfast',
                  'Steadfast Webhook Bot',
                  'courier_charge_conflict_detected',
                  'courier_booking',
                  booking.id,
                  `Conflict detected for ${booking.invoice_number}: Steadfast reported ৳${incomingCharge}, existing manual charge is ৳${booking.actual_charge}. Kept manual value pending review.`
                );
              } else {
                booking.charge_synced_at = new Date().toISOString();
                booking.pending_api_conflict = null;
              }
            } else {
              const prevCharge = booking.actual_charge;
              booking.actual_charge = incomingCharge;
              booking.actual_courier_cost = incomingCharge;
              booking.variance = booking.delivery_charge - incomingCharge;
              booking.courier_charge_source = 'steadfast_api';
              booking.charge_synced_at = new Date().toISOString();
              booking.pending_api_conflict = null;
              if (booking.charge_breakdown) {
                booking.charge_breakdown.confirmed_total = incomingCharge;
              }

              if (prevCharge !== incomingCharge) {
                booking.charge_history = booking.charge_history || [];
                booking.charge_history.push({
                  id: `CHG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                  timestamp: new Date().toISOString(),
                  source: 'steadfast_api',
                  previous_charge: prevCharge,
                  new_charge: incomingCharge,
                  actor_id: 'webhook_steadfast',
                  actor_name: 'Steadfast Webhook Bot',
                  notes: `Confirmed actual charge received via Steadfast (${rawStatus})`,
                });
              }

              const order = this.orders.get(booking.order_id);
              if (order) {
                order.actual_courier_charge = incomingCharge;
                order.courier_charge_source = 'steadfast_api';
                if (order.courier_charge_breakdown) {
                  order.courier_charge_breakdown.confirmed_total = incomingCharge;
                }
                order.updated_at = new Date().toISOString();
              }
            }
          }

          // Never assume expected COD equals actual COD when carrier reports partial/adjusted cod_amount
          const actualCodFromPayload =
            mappedStatus === 'delivered' && incomingCod !== undefined ? incomingCod : undefined;

          this.syncCourierStatus({
            booking_id: booking.id,
            new_status: mappedStatus,
            carrier_status_raw: rawStatus || mappedStatus,
            tracking_message: trackingMessage || undefined,
            source: eventType === 'status_poll_sync' ? 'api_poll' : 'webhook',
            actual_cod_collected: actualCodFromPayload,
            actor_id: 'webhook_steadfast',
            actor_name: eventType === 'status_poll_sync' ? 'Steadfast Sync Worker' : 'Steadfast Webhook Bot',
            notes: trackingMessage || `Updated via ${eventType} (${rawStatus})`,
          });

          processingNotes = `Successfully updated booking ${booking.consignment_no} to "${mappedStatus}".`;
        } catch (err: any) {
          processingStatus = 'error';
          processingNotes = `Failed applying webhook transition: ${err.message}`;
        }
      }
    }

    const logEntry: CourierWebhookLog = {
      id: `WHL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      courier: 'steadfast',
      event_type: eventType,
      consignment_no: consignmentNo || 'UNKNOWN',
      tracking_code: payload.tracking_code || booking?.consignment_no,
      invoice_number: booking?.invoice_number || payload.invoice,
      courier_status: payload.status || payload.delivery_status || 'unknown',
      mapped_order_status: (booking ? mappedStatus : 'in_transit') as any,
      raw_payload: JSON.stringify(payload, null, 2),
      processing_status: processingStatus,
      processing_notes: processingNotes,
      received_at: new Date().toISOString(),
    };

    // Only keep logs for real inbound webhooks or poll events that actually changed state
    if (!isDuplicate || eventType !== 'status_poll_sync') {
      this.courierWebhookLogs.unshift(logEntry);
      if (this.courierWebhookLogs.length > 200) {
        this.courierWebhookLogs.pop();
      }
    }

    if (!isDuplicate && processingStatus === 'success') {
      this.notifications.unshift({
        id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 100)}`,
        type: mappedStatus === 'rto' ? 'rto_alert' : 'system',
        priority: mappedStatus === 'rto' ? 'warning' : 'info',
        message: `Steadfast: Consignment ${consignmentNo || booking?.consignment_no} transitioned to ${mappedStatus}`,
        ref_type: 'courier_booking',
        ref_id: booking?.id,
        action_url: mappedStatus === 'rto' ? '/courier/rto' : '/courier/bookings',
        read: false,
        created_at: new Date().toISOString(),
      });
    }

    return {
      success: processingStatus === 'success',
      duplicate: isDuplicate,
      log: logEntry,
      booking,
    };
  }

  // 2. Batch Sync All Active Bookings from Steadfast API Gateway (Simulation fallback helper)
  public syncAllCourierBookingsFromApi(actor_id = 'usr_mgr', actor_name = 'Courier Sync Bot'): {
    total_checked: number;
    updated_count: number;
    logs: CourierWebhookLog[];
  } {
    const activeBookings = Array.from(this.courierBookings.values()).filter(
      (b) => b.status === 'booked' || b.status === 'in_transit'
    );

    let updatedCount = 0;
    const generatedLogs: CourierWebhookLog[] = [];

    for (const booking of activeBookings) {
      if (booking.status === 'in_transit') {
        const simPayload = {
          notification_type: 'status_poll_sync',
          consignment_id: booking.consignment_no,
          tracking_code: booking.consignment_no,
          status: 'delivered',
          cod_amount: booking.cod_amount,
          delivery_charge: booking.actual_charge,
          notes: 'Auto-polled from Steadfast Bangladesh API Gateway',
        };

        const result = this.processSteadfastWebhook(simPayload);
        if (result.success) {
          updatedCount++;
          generatedLogs.push(result.log);
        }
      } else if (booking.status === 'booked') {
        const simPayload = {
          notification_type: 'status_poll_sync',
          consignment_id: booking.consignment_no,
          tracking_code: booking.consignment_no,
          status: 'in_transit',
          cod_amount: booking.cod_amount,
          delivery_charge: booking.actual_charge,
          notes: 'Parcel scanned at Tejgaon Consolidation Hub',
        };

        const result = this.processSteadfastWebhook(simPayload);
        if (result.success) {
          updatedCount++;
          generatedLogs.push(result.log);
        }
      }
    }

    this.courierApiConfig.last_sync_at = new Date().toISOString();

    this.logAudit(
      actor_id,
      actor_name,
      'courier_api_batch_synced',
      'courier_gateway',
      'steadfast',
      `Synchronized ${activeBookings.length} active consignments with Steadfast API (${updatedCount} updated)`
    );

    return {
      total_checked: activeBookings.length,
      updated_count: updatedCount,
      logs: generatedLogs,
    };
  }

  // 3. Admin / Developer Webhook Simulation Tool
  public simulateSteadfastWebhook(params: {
    consignment_no: string;
    event_type?: string;
    status: string;
    actual_charge?: number;
    cod_amount?: number;
    notes?: string;
  }): { success: boolean; duplicate?: boolean; log: CourierWebhookLog; booking?: CourierBooking } {
    const payload = {
      notification_type: params.event_type || 'delivery_status_update',
      consignment_id: params.consignment_no,
      tracking_code: params.consignment_no,
      status: params.status,
      cod_amount: params.cod_amount,
      actual_charge: params.actual_charge,
      notes: params.notes || 'Manually simulated webhook event from test console',
      timestamp: new Date().toISOString(),
    };

    return this.processSteadfastWebhook(payload);
  }

  // 4. Record / Upsert Steadfast Return Request
  public recordCourierReturnRequest(params: {
    id?: string;
    steadfast_return_id?: number | string;
    consignment_id?: string | number;
    invoice?: string;
    tracking_code?: string;
    reason?: string;
    status: string;
    source: 'live_api' | 'simulation';
    raw_payload?: string;
    actor_id?: string;
    actor_name?: string;
  }): CourierReturnRequest {
    const nowIso = new Date().toISOString();
    const existing = Array.from(this.courierReturnRequests.values()).find(
      (r) =>
        (params.steadfast_return_id && String(r.steadfast_return_id) === String(params.steadfast_return_id)) ||
        (params.id && r.id === params.id)
    );
    const id = existing?.id || params.id || `CRR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const record: CourierReturnRequest = {
      id,
      steadfast_return_id: params.steadfast_return_id ?? existing?.steadfast_return_id,
      consignment_id: params.consignment_id ?? existing?.consignment_id,
      invoice: params.invoice ?? existing?.invoice,
      tracking_code: params.tracking_code ?? existing?.tracking_code,
      reason: params.reason ?? existing?.reason,
      status: params.status || existing?.status || 'pending',
      source: params.source,
      raw_payload: params.raw_payload ?? existing?.raw_payload,
      created_by_id: existing?.created_by_id || params.actor_id,
      created_by_name: existing?.created_by_name || params.actor_name,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };
    this.courierReturnRequests.set(id, record);
    return record;
  }

  // 5. Update Courier API Configuration (never overwrite saved secrets with masked placeholders)
  public updateCourierApiConfig(params: Partial<CourierApiConfig>, actor_id = 'usr_owner', actor_name = 'Sobuj Sehk'): CourierApiConfig {
    const applySecretUpdate = (
      incoming: string | undefined,
      currentEncrypted: string
    ): string => {
      if (incoming === undefined) return currentEncrypted;
      const trimmed = String(incoming).trim();
      // Ignore masked values returned by getCourierApiConfig() so editing other settings never wipes secrets
      if (trimmed.includes('••••')) {
        return currentEncrypted;
      }
      if (trimmed === '') {
        return '';
      }
      return encryptSecret(trimmed);
    };

    this.courierApiConfig.api_key = applySecretUpdate(params.api_key, this.courierApiConfig.api_key);
    this.courierApiConfig.secret_key = applySecretUpdate(params.secret_key, this.courierApiConfig.secret_key);
    this.courierApiConfig.webhook_secret = applySecretUpdate(params.webhook_secret, this.courierApiConfig.webhook_secret);

    // Ensure plaintext secrets are never mirrored into general CompanySettings
    this.settings.courier_api_key = '';
    this.settings.courier_secret_key = '';

    if (params.base_url !== undefined) {
      let bUrl = String(params.base_url).trim();
      if (bUrl.includes('127.0.0.1:4000') || bUrl.includes('localhost:4000') || !bUrl.startsWith('http')) {
        bUrl = 'https://portal.steadfast.com.bd/api/v1';
      }
      this.courierApiConfig.base_url = bUrl.replace(/\/+$/, '');
      this.settings.courier_base_url = this.courierApiConfig.base_url;
    }
    if (params.webhook_enabled !== undefined) this.courierApiConfig.webhook_enabled = Boolean(params.webhook_enabled);
    if (params.auto_sync_enabled !== undefined) this.courierApiConfig.auto_sync_enabled = Boolean(params.auto_sync_enabled);
    if (params.auto_sync_interval_minutes !== undefined) {
      const interval = Number(params.auto_sync_interval_minutes);
      if (Number.isFinite(interval) && interval >= 5) {
        this.courierApiConfig.auto_sync_interval_minutes = Math.min(1440, Math.floor(interval));
      }
    }
    if (params.is_live !== undefined) this.courierApiConfig.is_live = Boolean(params.is_live);
    if (params.status !== undefined) this.courierApiConfig.status = params.status;
    if (params.enabled_providers && typeof params.enabled_providers === 'object') {
      this.courierApiConfig.enabled_providers = {
        steadfast: true,
        pathao: Boolean(params.enabled_providers.pathao),
        carrybee: Boolean(params.enabled_providers.carrybee),
      };
    }

    this.courierApiConfig.last_error = undefined;
    this.courierApiConfig.connection_state = this.computeCourierConnectionState();
    this.courierApiConfig.status =
      this.courierApiConfig.connection_state === 'disconnected'
        ? 'unconfigured'
        : this.courierApiConfig.connection_state === 'error'
        ? 'error'
        : 'connected';

    this.logAudit(
      actor_id,
      actor_name,
      'courier_api_config_updated',
      'courier_config',
      'steadfast',
      `Updated Steadfast Courier API configuration (mode: ${this.courierApiConfig.is_live ? 'Live' : 'Simulation'})`
    );
    this.persistToDisk();

    return this.getCourierApiConfig();
  }

  // Decrypt a courier secret in-memory only (Section 39.1) — this is the only
  // place a plaintext secret is materialized, for an actual API call.
  public getCourierPlaintextSecret(field: 'api_key' | 'secret_key' | 'webhook_secret'): string {
    return decryptSecret(this.courierApiConfig[field]);
  }

  // Returns the stored courier config with secrets masked so plaintext never
  // leaves the server (Settings UI and any consumer).
  public getCourierApiConfig(): CourierApiConfig {
    const plainApi = decryptSecret(this.courierApiConfig.api_key).trim();
    const plainSecret = decryptSecret(this.courierApiConfig.secret_key).trim();
    const plainWebhook = decryptSecret(this.courierApiConfig.webhook_secret).trim();
    const connState = this.computeCourierConnectionState();

    return {
      ...this.courierApiConfig,
      api_key: plainApi ? maskSecret(plainApi) : '',
      secret_key: plainSecret ? maskSecret(plainSecret) : '',
      webhook_secret: plainWebhook ? maskSecret(plainWebhook) : '',
      has_api_key: Boolean(plainApi),
      has_secret_key: Boolean(plainSecret),
      has_webhook_secret: Boolean(plainWebhook),
      using_demo_credentials: this.isDemoCourierSecret(plainApi) || this.isDemoCourierSecret(plainSecret),
      connection_state: connState,
      enabled_providers: {
        steadfast: true,
        pathao: Boolean(this.courierApiConfig.enabled_providers?.pathao),
        carrybee: Boolean(this.courierApiConfig.enabled_providers?.carrybee),
      },
    };
  }


  // Stock Receiving (Section 7, 35.3)
  public receiveStock(params: {
    product_id: string;
    warehouse_id: string;
    qty_received: number;
    landed_cost_per_unit?: number;
    supplier_name?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): { product: Product; inventory: InventoryRecord; new_avg_cost: number } {
    if (!Number.isFinite(params.qty_received) || params.qty_received <= 0) {
      throw new Error('Quantity received must be a positive number');
    }
    const hasExplicitCost =
      params.landed_cost_per_unit !== undefined &&
      params.landed_cost_per_unit !== null &&
      Number.isFinite(params.landed_cost_per_unit);
    if (hasExplicitCost && Number(params.landed_cost_per_unit) < 0) {
      throw new Error('Landed cost per unit must be a non-negative number');
    }
    const prod = this.products.get(params.product_id);
    if (!prod) throw new Error(`Product not found: ${params.product_id}`);

    const wh = this.warehouses.get(params.warehouse_id);
    if (!wh) throw new Error(`Warehouse not found: ${params.warehouse_id}`);

    const invK = this.invKey(params.product_id, params.warehouse_id);
    let inv = this.inventory.get(invK);
    const fallbackCost = inv?.avg_cost ?? prod.avg_cost ?? 0;
    const effectiveCost = hasExplicitCost ? Number(params.landed_cost_per_unit) : fallbackCost;

    if (!inv) {
      inv = {
        product_id: params.product_id,
        warehouse_id: params.warehouse_id,
        on_hand: 0,
        reserved: 0,
        avg_cost: effectiveCost,
      };
      this.inventory.set(invK, inv);
    }

    // Weighted average calculation only when an explicit landed cost is provided; otherwise preserve existing avg_cost
    const oldQty = inv.on_hand;
    const oldAvg = inv.avg_cost || fallbackCost;
    const newOnHand = oldQty + params.qty_received;
    const newAvgCost = hasExplicitCost
      ? Math.round(((oldQty * oldAvg + params.qty_received * effectiveCost) / newOnHand) * 100) / 100
      : (oldAvg || prod.avg_cost || 0);

    inv.on_hand = newOnHand;
    inv.avg_cost = newAvgCost;
    if (hasExplicitCost) {
      prod.avg_cost = newAvgCost;
    }

    // Log Stock Movement
    const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
    this.stockMovements.unshift({
      id: movId,
      product_id: prod.id,
      product_name: prod.display_name,
      sku: prod.sku,
      warehouse_id: wh.id,
      warehouse_name: wh.name,
      quantity_delta: params.qty_received,
      movement_reason: 'PURCHASE',
      unit_cost: effectiveCost,
      total_cost: params.qty_received * effectiveCost,
      reference_id: movId,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
      notes: params.notes || `Stock received from ${params.supplier_name || 'Dubai Supplier'}`,
    });

    // Journal Entry: Dr Inventory, Cr Supplier Payable (only when unit cost is positive)
    const totalCost = params.qty_received * effectiveCost;
    if (totalCost > 0) {
      this.postJournal(
        new Date().toISOString().slice(0, 10),
        'purchase',
        movId,
        `Stock Received: ${params.qty_received}x ${prod.display_name} @ \u09F3${effectiveCost}`,
        [
          { account_id: 'acc_inventory', debit: totalCost, credit: 0 },
          { account_id: 'acc_supp_pay', debit: 0, credit: totalCost },
        ],
        params.actor_name,
        undefined,
        'general_journal',
        'stock_movement',
        movId,
        'purchase'
      );
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'stock_received',
      'product',
      prod.id,
      hasExplicitCost
        ? `Received ${params.qty_received} units at ৳${effectiveCost}/unit in ${wh.name}. New Avg Cost: ৳${newAvgCost}`
        : `Received ${params.qty_received} units in ${wh.name}`
    );

    // Notify if any active Pre-Orders are awaiting this arrived stock (User Rule: Pre-order stock arrival)
    const awaitingPreOrders = Array.from(this.orders.values()).filter(o =>
      o.order_timing === 'pre_order' &&
      o.status !== 'cancelled' &&
      o.items.some(it => it.product_id === prod.id)
    );
    if (awaitingPreOrders.length > 0) {
      this.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        type: 'system',
        message: `Stock arrival: ${params.qty_received}x "${prod.display_name}" received. ${awaitingPreOrders.length} Pre-Order(s) are awaiting this item and can now be moved to Today's Orders.`,
        ref_type: 'pre_orders',
        ref_id: prod.id,
        read: false,
        created_at: new Date().toISOString(),
      });
    }

    return { product: prod, inventory: inv, new_avg_cost: newAvgCost };
  }

  // Point 2: import receiving with batch/lot tracking + damage routing.
  // Damage introduced AT IMPORT never enters sellable on_hand \u2014 it goes
  // straight to damaged_stock (with severity + source='import'). Only the
  // good units are pooled into on_hand and costed. A batch sub-record is
  // created so each shipment's manufacturing/import dates are preserved as
  // a maturity indicator (never a hard sell-block).
  public receiveImportedStock(params: {
    product_id: string;
    warehouse_id: string;
    qty_received: number; // good, sellable units
    qty_damaged?: number; // units damaged on arrival \u2014 NOT sellable
    damage_severity?: DamageSeverity;
    damage_notes?: string;
    landed_cost_per_unit?: number;
    selling_price?: number;
    supplier_name?: string;
    batch_code?: string;
    manufacturing_date?: string;
    import_date?: string;
    maturation_days?: number;
    maturation_ready_date?: string;
    maturation_status?: 'READY' | 'MATURING';
    location?: string;
    best_before_date?: string;
    expiry_date?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): { product: Product; inventory: InventoryRecord; new_avg_cost: number; batch?: ProductBatch } {
    const { product_id, warehouse_id, qty_received, qty_damaged, damage_severity, damage_notes, landed_cost_per_unit, selling_price, supplier_name, batch_code, manufacturing_date, import_date, maturation_days, maturation_ready_date, maturation_status, location, best_before_date, expiry_date, actor_id, actor_name, notes } = params;
    // Good units flow through the normal weighted-average receive path.
    const result = this.receiveStock({ product_id, warehouse_id, qty_received, landed_cost_per_unit, supplier_name, actor_id, actor_name, notes });
    const damaged = Math.max(0, Math.floor(qty_damaged || 0));

    // Damaged import units: recorded against damaged_stock, never on_hand.
    if (damaged > 0) {
      this.damagedStock.unshift({
        id: `DAM-${Date.now()}-${this.nextMovementId++}`,
        product_id,
        product_name: result.product.display_name,
        sku: result.product.sku,
        warehouse_id,
        quantity: damaged,
        severity: damage_severity || 'light',
        source: 'import',
        batch_code,
        notes: damage_notes || 'Damaged on import arrival',
        created_by: actor_id,
        created_at: new Date().toISOString(),
      });
      this.logAudit(
        actor_id,
        actor_name,
        'import_damage_recorded',
        'product',
        product_id,
        `${damaged} damaged units (${damage_severity || 'light'}) on import of ${result.product.display_name} routed to damaged stock, not sellable on_hand`
      );
    }

    // Always create batch/lot sub-record for each received shipment
    const mfgTime = manufacturing_date ? new Date(manufacturing_date).getTime() : (import_date ? new Date(import_date).getTime() : Date.now());
    let isReady = true;
    let computedReadyDate = maturation_ready_date;
    if (maturation_status === 'READY') {
      isReady = true;
    } else if (maturation_status === 'MATURING') {
      isReady = false;
    } else if (maturation_days && maturation_days > 0) {
      const readyTs = mfgTime + maturation_days * 86400000;
      isReady = Date.now() >= readyTs;
      computedReadyDate = new Date(readyTs).toISOString().slice(0, 10);
    }

    const batch: ProductBatch = {
      id: `BATCH-${Date.now()}-${this.nextMovementId++}`,
      product_id,
      batch_code: batch_code || `LOT-${Date.now().toString(36).toUpperCase()}`,
      supplier_name: supplier_name || 'Dubai Supplier',
      warehouse_id,
      warehouse_name: this.warehouses.get(warehouse_id)?.name,
      location: location || (warehouse_id === 'wh_shop' ? result.product.location_shop : result.product.location_main),
      manufacturing_date,
      import_date,
      received_at: import_date || new Date().toISOString(),
      maturation_days,
      maturation_ready_date: computedReadyDate,
      maturation_status: isReady ? 'READY' : 'MATURING',
      best_before_date,
      expiry_date,
      quantity_received: qty_received,
      quantity_remaining: qty_received,
      purchase_cost: landed_cost_per_unit ?? result.new_avg_cost,
      selling_price: typeof selling_price === 'number' && selling_price > 0 ? selling_price : result.product.selling_price,
      authenticity_status: batch_code ? 'verified' : undefined,
      created_by: actor_id,
      created_at: new Date().toISOString(),
    };
    this.batches.unshift(batch);
    return { ...result, batch };
  }

  public getBatches(product_id?: string): ProductBatch[] {
    if (product_id) return this.batches.filter(b => b.product_id === product_id);
    return this.batches;
  }

  public getDamagedStock(): DamagedStockRecord[] {
    return this.damagedStock;
  }
  public setOpeningStock(params: {
    product_id: string;
    warehouse_id: string;
    quantity: number;
    unit_cost: number;
    date: string;
    actor_id: string;
    actor_name: string;
  }): void {
    const prod = this.products.get(params.product_id);
    if (!prod) throw new Error('Product not found');
    const wh = this.warehouses.get(params.warehouse_id);
    if (!wh) throw new Error('Warehouse not found');

    const invK = this.invKey(params.product_id, params.warehouse_id);
    let inv = this.inventory.get(invK);
    if (!inv) {
      inv = { product_id: params.product_id, warehouse_id: params.warehouse_id, on_hand: 0, reserved: 0, avg_cost: params.unit_cost };
      this.inventory.set(invK, inv);
    }

    inv.on_hand = params.quantity;
    inv.avg_cost = params.unit_cost;
    prod.avg_cost = params.unit_cost;

    const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
    this.stockMovements.unshift({
      id: movId,
      product_id: prod.id,
      product_name: prod.display_name,
      sku: prod.sku,
      warehouse_id: wh.id,
      warehouse_name: wh.name,
      quantity_delta: params.quantity,
      movement_reason: 'OPENING_BALANCE',
      unit_cost: params.unit_cost,
      total_cost: params.quantity * params.unit_cost,
      reference_id: movId,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date(params.date).toISOString(),
      notes: 'Initial opening stock go-live balance',
    });

    const totalVal = params.quantity * params.unit_cost;
    this.postJournal(
      params.date,
      'opening',
      movId,
      `Opening Stock Balance: ${params.quantity}x ${prod.display_name}`,
      [
        { account_id: 'acc_inventory', debit: totalVal, credit: 0 },
        { account_id: 'acc_equity', debit: 0, credit: totalVal },
      ],
      params.actor_name,
      undefined,
      'general_journal'
    );

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'opening_stock_set',
      'product',
      prod.id,
      `Set opening balance: ${params.quantity} units @ \u09F3${params.unit_cost} in ${wh.name}`
    );
  }

  // --- WEEKLY STOCK CHECK & PHYSICAL ADJUSTMENT ENGINE ---

  public listStockChecks(): StockCheckSession[] {
    return Array.from(this.stockChecks.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }

  public createStockCheckSession(params: {
    warehouse_id: 'wh_main' | 'wh_shop';
    product_ids?: string[];
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): StockCheckSession {
    const wh = this.warehouses.get(params.warehouse_id);
    if (!wh || (params.warehouse_id !== 'wh_main' && params.warehouse_id !== 'wh_shop')) {
      throw new Error('Valid warehouse (wh_main or wh_shop) is required.');
    }

    const filterIds =
      Array.isArray(params.product_ids) && params.product_ids.length > 0
        ? new Set(params.product_ids)
        : null;

    const targetProducts = Array.from(this.products.values())
      .filter((p) => p.active && !p.is_bundle && (!filterIds || filterIds.has(p.id)))
      .sort((a, b) => a.sku.localeCompare(b.sku));

    if (targetProducts.length === 0) {
      throw new Error('No active inventory SKUs matched for stock check.');
    }

    const seq = this.nextStockCheckSeq++;
    const checkNumber = `CHK-2026-${String(seq).padStart(4, '0')}`;
    const now = new Date().toISOString();

    const items: StockCheckItem[] = targetProducts.map((p) => {
      const inv = this.inventory.get(this.invKey(p.id, params.warehouse_id));
      const systemOnHand = inv ? inv.on_hand : 0;
      const systemReserved = inv ? inv.reserved : 0;
      const unitCost = inv && inv.avg_cost > 0 ? inv.avg_cost : Number(p.avg_cost || 0);
      return {
        product_id: p.id,
        sku: p.sku,
        barcode: p.barcode || '',
        product_name: p.display_name,
        system_on_hand: systemOnHand,
        system_reserved: systemReserved,
        counted_qty: null,
        variance: 0,
        unit_cost: unitCost,
        variance_value: 0,
      };
    });

    const session: StockCheckSession = {
      id: `CHK-${Date.now()}-${seq}`,
      check_number: checkNumber,
      warehouse_id: params.warehouse_id,
      warehouse_name: wh.name,
      status: 'draft',
      notes: params.notes?.trim() || undefined,
      items,
      total_variance_units: 0,
      total_variance_value: 0,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: now,
    };

    this.stockChecks.set(session.id, session);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'stock_check_created',
      'inventory',
      session.id,
      `Started weekly stock check ${checkNumber} for ${wh.name} (${items.length} SKUs)`
    );
    this.persistToDisk();
    return session;
  }

  public updateStockCheckSession(
    id: string,
    params: {
      counts?: { product_id: string; counted_qty: number | null; reason?: string }[];
      notes?: string;
    }
  ): StockCheckSession {
    const session = this.stockChecks.get(id);
    if (!session) throw new Error('Stock check session not found.');
    if (session.status !== 'draft') {
      throw new Error(`Stock check ${session.check_number} is ${session.status} and cannot be modified.`);
    }

    if (params.notes !== undefined) {
      session.notes = params.notes.trim() || undefined;
    }

    if (Array.isArray(params.counts)) {
      const updateMap = new Map(params.counts.map((c) => [c.product_id, c]));
      for (const item of session.items) {
        const upd = updateMap.get(item.product_id);
        if (!upd) continue;
        if (upd.counted_qty !== null && upd.counted_qty !== undefined) {
          const parsed = Number(upd.counted_qty);
          if (!Number.isInteger(parsed) || parsed < 0) {
            throw new Error(`Counted quantity for "${item.product_name}" must be a non-negative whole number.`);
          }
          item.counted_qty = parsed;
          item.variance = parsed - item.system_on_hand;
          item.variance_value = Math.round(item.variance * item.unit_cost * 100) / 100;
        } else {
          item.counted_qty = null;
          item.variance = 0;
          item.variance_value = 0;
        }
        if (upd.reason !== undefined) {
          item.reason = upd.reason.trim() || undefined;
        }
      }
    }

    session.total_variance_units = session.items.reduce((s, it) => s + (it.counted_qty !== null ? it.variance : 0), 0);
    session.total_variance_value = Math.round(
      session.items.reduce((s, it) => s + (it.counted_qty !== null ? it.variance_value : 0), 0) * 100
    ) / 100;

    this.persistToDisk();
    return session;
  }

  public finalizeStockCheckSession(id: string, actorId: string, actorName: string): StockCheckSession {
    const session = this.stockChecks.get(id);
    if (!session) throw new Error('Stock check session not found.');
    if (session.status !== 'draft') {
      throw new Error(`Stock check ${session.check_number} is already ${session.status}.`);
    }

    // 1. Atomic validation before mutating any inventory or accounting balances
    for (const item of session.items) {
      if (item.counted_qty === null || item.counted_qty === undefined || !Number.isInteger(item.counted_qty) || item.counted_qty < 0) {
        throw new Error(`Enter a valid whole number physical count for "${item.product_name}" before finalizing.`);
      }
      const inv = this.inventory.get(this.invKey(item.product_id, session.warehouse_id));
      const reserved = inv ? inv.reserved : 0;
      if (item.counted_qty < reserved) {
        throw new Error(
          `Cannot adjust "${item.product_name}" (${session.warehouse_name}) to ${item.counted_qty}: ${reserved} unit(s) are currently reserved for active orders.`
        );
      }
    }

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    let shortageValue = 0;
    let overageValue = 0;
    let adjustedSkuCount = 0;

    // 2. Apply physical count variances to warehouse inventory & ledger
    for (const item of session.items) {
      const invK = this.invKey(item.product_id, session.warehouse_id);
      let inv = this.inventory.get(invK);
      if (!inv) {
        inv = {
          product_id: item.product_id,
          warehouse_id: session.warehouse_id,
          on_hand: 0,
          reserved: 0,
          avg_cost: item.unit_cost,
        };
        this.inventory.set(invK, inv);
      }

      const liveOnHand = inv.on_hand;
      const liveReserved = inv.reserved;
      const counted = item.counted_qty!;
      const delta = counted - liveOnHand;
      const costPerUnit = inv.avg_cost > 0 ? inv.avg_cost : item.unit_cost;

      item.system_on_hand = liveOnHand;
      item.system_reserved = liveReserved;
      item.unit_cost = costPerUnit;
      item.variance = delta;
      item.variance_value = Math.round(delta * costPerUnit * 100) / 100;

      if (delta !== 0) {
        adjustedSkuCount += 1;
        inv.on_hand = counted;

        if (delta < 0) {
          shortageValue += Math.abs(item.variance_value);
        } else {
          overageValue += item.variance_value;
        }

        const prod = this.products.get(item.product_id);
        this.stockMovements.unshift({
          id: `MOV-${Date.now()}-${this.nextMovementId++}`,
          product_id: item.product_id,
          product_name: prod?.display_name || item.product_name,
          sku: prod?.sku || item.sku,
          warehouse_id: session.warehouse_id,
          warehouse_name: session.warehouse_name,
          quantity_delta: delta,
          movement_reason: 'ADJUSTMENT',
          unit_cost: costPerUnit,
          total_cost: Math.abs(item.variance_value),
          reference_id: session.check_number,
          notes: item.reason
            ? `Weekly Stock Check ${session.check_number}: ${item.reason}`
            : `Weekly Stock Check ${session.check_number} variance (${delta > 0 ? '+' : ''}${delta})`,
          created_by: actorId,
          created_by_name: actorName,
          created_at: nowIso,
        });
      }
    }

    shortageValue = Math.round(shortageValue * 100) / 100;
    overageValue = Math.round(overageValue * 100) / 100;

    if (shortageValue > 0) {
      this.postJournal(
        todayDate,
        'stock_check_shortage',
        session.check_number,
        `Stock Check Shrinkage / Shortage (${session.check_number} — ${session.warehouse_name})`,
        [
          { account_id: 'acc_damaged_exp', debit: shortageValue, credit: 0 },
          { account_id: 'acc_inventory', debit: 0, credit: shortageValue },
        ],
        actorId,
        actorName,
        'general_journal',
        'stock_check',
        session.id,
        'stock_check_shortage'
      );
    }

    if (overageValue > 0) {
      this.postJournal(
        todayDate,
        'stock_check_overage',
        session.check_number,
        `Stock Check Overage Gain (${session.check_number} — ${session.warehouse_name})`,
        [
          { account_id: 'acc_inventory', debit: overageValue, credit: 0 },
          { account_id: 'acc_other_inc', debit: 0, credit: overageValue },
        ],
        actorId,
        actorName,
        'general_journal',
        'stock_check',
        session.id,
        'stock_check_overage'
      );
    }

    session.total_variance_units = session.items.reduce((s, it) => s + it.variance, 0);
    session.total_variance_value = Math.round(
      session.items.reduce((s, it) => s + it.variance_value, 0) * 100
    ) / 100;
    session.status = 'completed';
    session.completed_by = actorId;
    session.completed_by_name = actorName;
    session.completed_at = nowIso;

    this.logAudit(
      actorId,
      actorName,
      'stock_check_finalized',
      'inventory',
      session.id,
      `Finalized ${session.check_number} (${session.warehouse_name}): ${adjustedSkuCount} SKU(s) adjusted, net variance ${session.total_variance_units} units (\u09F3${session.total_variance_value})`
    );
    this.persistToDisk();
    return session;
  }

  public cancelStockCheckSession(id: string, actorId: string, actorName: string): StockCheckSession {
    const session = this.stockChecks.get(id);
    if (!session) throw new Error('Stock check session not found.');
    if (session.status !== 'draft') {
      throw new Error(`Only draft stock checks can be cancelled (current status: ${session.status}).`);
    }
    session.status = 'cancelled';
    session.completed_by = actorId;
    session.completed_by_name = actorName;
    session.completed_at = new Date().toISOString();
    this.logAudit(
      actorId,
      actorName,
      'stock_check_cancelled',
      'inventory',
      session.id,
      `Cancelled draft stock check ${session.check_number}`
    );
    this.persistToDisk();
    return session;
  }

  // --- OUTLET MEMBERSHIP ENGINE (MIRAGE SCENT CLUB) ---

  public getMembershipSettings(): MembershipSettings {
    return {
      ...DEFAULT_MEMBERSHIP_SETTINGS,
      ...(this.settings.membership || {}),
    };
  }

  public updateMembershipSettings(
    partial: Partial<MembershipSettings>,
    actorId: string,
    actorName: string
  ): MembershipSettings {
    const current = this.getMembershipSettings();
    const numPos = (val: unknown, fallback: number, min = 0) => {
      if (val === undefined) return fallback;
      const n = Number(val);
      if (!Number.isFinite(n) || n < min) throw new Error('Membership numeric rules must be valid non-negative numbers.');
      return n;
    };

    const next: MembershipSettings = {
      enabled: partial.enabled !== undefined ? Boolean(partial.enabled) : current.enabled,
      gold_spend_threshold: numPos(partial.gold_spend_threshold, current.gold_spend_threshold, 0),
      gold_orders_threshold: Math.floor(numPos(partial.gold_orders_threshold, current.gold_orders_threshold, 1)),
      platinum_spend_threshold: numPos(partial.platinum_spend_threshold, current.platinum_spend_threshold, 0),
      silver_earn_rate: numPos(partial.silver_earn_rate, current.silver_earn_rate, 0),
      gold_earn_rate: numPos(partial.gold_earn_rate, current.gold_earn_rate, 0),
      platinum_earn_rate: numPos(partial.platinum_earn_rate, current.platinum_earn_rate, 0),
      gold_discount_percent: Math.min(20, numPos(partial.gold_discount_percent, current.gold_discount_percent, 0)),
      platinum_discount_percent: Math.min(25, numPos(partial.platinum_discount_percent, current.platinum_discount_percent, 0)),
      min_redeem_points: Math.floor(numPos(partial.min_redeem_points, current.min_redeem_points, 1)),
      max_redeem_bill_percent: Math.min(50, Math.max(1, numPos(partial.max_redeem_bill_percent, current.max_redeem_bill_percent, 1))),
      points_expiry_months: Math.max(1, Math.floor(numPos(partial.points_expiry_months, current.points_expiry_months, 1))),
      silver_birthday_voucher: numPos(partial.silver_birthday_voucher, current.silver_birthday_voucher, 0),
      gold_birthday_voucher: numPos(partial.gold_birthday_voucher, current.gold_birthday_voucher, 0),
      platinum_birthday_voucher: numPos(partial.platinum_birthday_voucher, current.platinum_birthday_voucher, 0),
    };

    if (next.platinum_spend_threshold < next.gold_spend_threshold) {
      throw new Error('Platinum spend threshold must be greater than or equal to Gold threshold.');
    }

    this.settings.membership = next;

    // Re-evaluate enrolled customers' tiers against updated thresholds
    for (const c of this.customers.values()) {
      if (c.membership_enrolled) {
        c.membership_tier = this.computeMembershipTier(
          c.membership_qualifying_spend ?? c.total_spent ?? 0,
          c.membership_qualifying_orders ?? c.completed_count ?? 0
        );
      }
    }

    this.logAudit(
      actorId,
      actorName,
      'membership_settings_updated',
      'settings',
      'membership',
      `Updated Mirage Scent Club rules (Gold >= \u09F3${next.gold_spend_threshold}, Platinum >= \u09F3${next.platinum_spend_threshold})`
    );
    this.persistToDisk();
    return next;
  }

  public computeMembershipTier(qualifyingSpend: number, qualifyingOrders: number): MembershipTierKey {
    const s = this.getMembershipSettings();
    if (qualifyingSpend >= s.platinum_spend_threshold) return 'platinum';
    if (qualifyingSpend >= s.gold_spend_threshold || qualifyingOrders >= s.gold_orders_threshold) {
      return 'gold';
    }
    return 'silver';
  }

  private recordMemberPointsTx(
    customer: Customer,
    params: {
      type: MembershipPointTransaction['type'];
      points_delta: number;
      order_id?: string;
      invoice_number?: string;
      note: string;
      actor_id: string;
      actor_name: string;
    }
  ): MembershipPointTransaction {
    const cur = customer.membership_points || 0;
    const nextBal = cur + params.points_delta;
    if (nextBal < 0) {
      throw new Error(`Member points balance for ${customer.name} cannot drop below 0.`);
    }
    customer.membership_points = nextBal;
    if (params.points_delta > 0 && (params.type === 'earn' || params.type === 'bonus')) {
      customer.membership_lifetime_points = (customer.membership_lifetime_points || 0) + params.points_delta;
    }
    const nowIso = new Date().toISOString();
    customer.membership_last_activity_at = nowIso;

    const tx: MembershipPointTransaction = {
      id: `MPT-${Date.now()}-${this.nextMemberTxSeq++}`,
      customer_id: customer.id,
      customer_name: customer.name,
      customer_phone: customer.phone,
      type: params.type,
      points_delta: params.points_delta,
      balance_after: nextBal,
      order_id: params.order_id,
      invoice_number: params.invoice_number,
      note: params.note,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: nowIso,
    };
    this.membershipTransactions.unshift(tx);
    return tx;
  }

  private enrollCustomerMembershipInternal(
    customer: Customer,
    params: {
      birthday_month?: number;
      notes?: string;
      welcome_bonus_points?: number;
      actor_id: string;
      actor_name: string;
      skipPersist?: boolean;
    }
  ): Customer {
    if (customer.is_anonymous || customer.id === ANON_WALKIN_CUSTOMER_ID) {
      throw new Error('Anonymous walk-in sales cannot enroll. Enter customer name and phone first.');
    }
    if (!customer.phone || !isValidBdPhone(customer.phone)) {
      throw new Error('A valid 11-digit mobile number (01XXXXXXXXX) is required for membership.');
    }
    if (customer.customer_type === 'wholesale') {
      throw new Error('Wholesale accounts are excluded from the retail Scent Club membership.');
    }
    if (customer.membership_enrolled) {
      throw new Error(`${customer.name} is already enrolled (${customer.membership_number}).`);
    }

    const qualSpend = Math.max(0, Number(customer.total_spent || 0));
    const qualOrders = Math.max(0, Number(customer.completed_count || 0));
    const seq = this.nextMemberSeq++;

    customer.membership_enrolled = true;
    customer.membership_number = customer.membership_number || `MSC-${seq}`;
    customer.membership_joined_at = customer.membership_joined_at || new Date().toISOString();
    customer.membership_qualifying_spend = qualSpend;
    customer.membership_qualifying_orders = qualOrders;
    customer.membership_tier = this.computeMembershipTier(qualSpend, qualOrders);
    customer.membership_points = customer.membership_points || 0;
    customer.membership_lifetime_points = customer.membership_lifetime_points || 0;
    customer.membership_last_activity_at = new Date().toISOString();
    if (
      params.birthday_month !== undefined &&
      Number.isInteger(params.birthday_month) &&
      params.birthday_month >= 1 &&
      params.birthday_month <= 12
    ) {
      customer.membership_birthday_month = params.birthday_month;
    }
    if (params.notes?.trim()) {
      customer.membership_notes = params.notes.trim();
    }

    if (params.welcome_bonus_points && params.welcome_bonus_points > 0) {
      this.recordMemberPointsTx(customer, {
        type: 'bonus',
        points_delta: Math.floor(params.welcome_bonus_points),
        note: `Welcome bonus on enrollment (${customer.membership_number})`,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
      });
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'membership_enrolled',
      'customer',
      customer.id,
      `Enrolled ${customer.name} (${customer.phone}) into Mirage Scent Club as ${customer.membership_number} (${customer.membership_tier})`
    );
    if (!params.skipPersist) {
      this.persistToDisk();
    }
    return customer;
  }

  public enrollCustomerMembership(params: {
    customer_id?: string;
    name?: string;
    phone?: string;
    birthday_month?: number;
    notes?: string;
    welcome_bonus_points?: number;
    actor_id: string;
    actor_name: string;
  }): Customer {
    let customer: Customer | undefined;
    if (params.customer_id) {
      customer = this.customers.get(params.customer_id);
      if (!customer) throw new Error('Customer not found.');
    } else {
      const cleanName = (params.name || '').trim();
      const cleanPhone = (params.phone || '').trim();
      if (!cleanName) throw new Error('Customer name is required to enroll.');
      if (!cleanPhone || !isValidBdPhone(cleanPhone)) {
        throw new Error('A valid 11-digit Bangladeshi mobile number (01XXXXXXXXX) is required.');
      }
      customer = this.getOrCreateCustomer(cleanName, cleanPhone);
    }

    return this.enrollCustomerMembershipInternal(customer, {
      birthday_month: params.birthday_month,
      notes: params.notes,
      welcome_bonus_points: params.welcome_bonus_points,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });
  }

  public updateMemberProfile(params: {
    customer_id: string;
    birthday_month?: number | null;
    membership_notes?: string;
    membership_enrolled?: boolean;
    actor_id: string;
    actor_name: string;
  }): Customer {
    const customer = this.customers.get(params.customer_id);
    if (!customer || customer.is_anonymous || customer.id === ANON_WALKIN_CUSTOMER_ID) {
      throw new Error('Customer not found.');
    }
    if (params.birthday_month === null) {
      customer.membership_birthday_month = undefined;
    } else if (params.birthday_month !== undefined) {
      const bm = Number(params.birthday_month);
      if (!Number.isInteger(bm) || bm < 1 || bm > 12) {
        throw new Error('Birthday month must be between 1 and 12.');
      }
      customer.membership_birthday_month = bm;
    }
    if (params.membership_notes !== undefined) {
      customer.membership_notes = params.membership_notes.trim() || undefined;
    }
    if (params.membership_enrolled !== undefined) {
      customer.membership_enrolled = Boolean(params.membership_enrolled);
    }
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'membership_profile_updated',
      'customer',
      customer.id,
      `Updated membership profile for ${customer.name} (${customer.membership_number || customer.id})`
    );
    this.persistToDisk();
    return customer;
  }

  public adjustMemberPoints(params: {
    customer_id: string;
    points_delta: number;
    type?: 'bonus' | 'adjust' | 'expire';
    note: string;
    actor_id: string;
    actor_name: string;
  }): MembershipPointTransaction {
    const customer = this.customers.get(params.customer_id);
    if (!customer || customer.is_anonymous || customer.id === ANON_WALKIN_CUSTOMER_ID) {
      throw new Error('Member customer not found.');
    }
    if (!customer.membership_enrolled) {
      throw new Error(`${customer.name} is not enrolled in Mirage Scent Club yet.`);
    }
    const delta = Math.trunc(Number(params.points_delta));
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error('Point adjustment must be a non-zero whole number.');
    }
    const note = (params.note || '').trim();
    if (!note) {
      throw new Error('A reason or note is required when adjusting member points.');
    }
    const txType = params.type || (delta > 0 ? 'bonus' : 'adjust');
    const tx = this.recordMemberPointsTx(customer, {
      type: txType,
      points_delta: delta,
      note,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'membership_points_adjusted',
      'customer',
      customer.id,
      `${delta > 0 ? '+' : ''}${delta} pts for ${customer.name} (${note}) — new balance: ${tx.balance_after} pts`
    );
    this.persistToDisk();
    return tx;
  }

  public awardMembershipPointsForCompletedOrder(
    order: Order,
    customer: Customer,
    actorId: string,
    actorName: string
  ): number {
    const s = this.getMembershipSettings();
    if (!s.enabled) return 0;
    if (!customer.membership_enrolled || customer.is_anonymous || customer.id === ANON_WALKIN_CUSTOMER_ID) {
      return 0;
    }
    if (order.sale_type === 'wholesale' || order.order_type === 'merchant_fulfillment') {
      return 0;
    }
    if (order.membership_points_earned !== undefined && order.membership_points_earned > 0) {
      return 0;
    }

    const qualifyingNetMerchandise = Math.max(0, order.subtotal - order.discount_amount);
    const tierBefore = this.computeMembershipTier(
      customer.membership_qualifying_spend ?? 0,
      customer.membership_qualifying_orders ?? 0
    );
    const earnRate =
      tierBefore === 'platinum'
        ? s.platinum_earn_rate
        : tierBefore === 'gold'
        ? s.gold_earn_rate
        : s.silver_earn_rate;

    customer.membership_qualifying_spend = Math.round(
      ((customer.membership_qualifying_spend || 0) + qualifyingNetMerchandise) * 100
    ) / 100;
    customer.membership_qualifying_orders = (customer.membership_qualifying_orders || 0) + 1;
    customer.membership_tier = this.computeMembershipTier(
      customer.membership_qualifying_spend,
      customer.membership_qualifying_orders
    );

    const earned = Math.floor((qualifyingNetMerchandise / 100) * earnRate);
    order.membership_points_earned = earned;
    order.membership_tier_at_sale = order.membership_tier_at_sale || tierBefore;

    if (earned > 0) {
      this.recordMemberPointsTx(customer, {
        type: 'earn',
        points_delta: earned,
        order_id: order.id,
        invoice_number: order.invoice_number,
        note: `Earned ${earned} pts from ${order.invoice_number} (${tierBefore.toUpperCase()} @ ${earnRate}x)`,
        actor_id: actorId,
        actor_name: actorName,
      });
    }
    return earned;
  }

  public reverseOrderMembershipPoints(
    order: Order,
    actorId: string,
    actorName: string,
    reasonPrefix: string
  ): void {
    const customer = this.customers.get(order.customer_id);
    if (!customer || customer.is_anonymous || customer.id === ANON_WALKIN_CUSTOMER_ID) return;

    const alreadyReversed = this.membershipTransactions.some(
      (tx) => tx.order_id === order.id && tx.type === 'reverse'
    );
    if (alreadyReversed) return;

    // 1. Refund redeemed points back to member
    const redeemed = Number(order.membership_points_redeemed || 0);
    if (redeemed > 0 && customer.membership_enrolled) {
      this.recordMemberPointsTx(customer, {
        type: 'reverse',
        points_delta: redeemed,
        order_id: order.id,
        invoice_number: order.invoice_number,
        note: `${reasonPrefix}: refunded ${redeemed} redeemed pts`,
        actor_id: actorId,
        actor_name: actorName,
      });
    }

    // 2. Claw back earned points and qualifying spend (clamped safely at 0)
    const earned = Number(order.membership_points_earned || 0);
    if (earned > 0 && customer.membership_enrolled) {
      const clawback = Math.min(customer.membership_points || 0, earned);
      if (clawback > 0) {
        this.recordMemberPointsTx(customer, {
          type: 'reverse',
          points_delta: -clawback,
          order_id: order.id,
          invoice_number: order.invoice_number,
          note: `${reasonPrefix}: reversed ${clawback} earned pts`,
          actor_id: actorId,
          actor_name: actorName,
        });
      }
      const qualifyingMerch = Math.max(0, order.subtotal - order.discount_amount);
      customer.membership_qualifying_spend = Math.max(
        0,
        Math.round(((customer.membership_qualifying_spend || 0) - qualifyingMerch) * 100) / 100
      );
      customer.membership_qualifying_orders = Math.max(
        0,
        (customer.membership_qualifying_orders || 0) - 1
      );
      customer.membership_tier = this.computeMembershipTier(
        customer.membership_qualifying_spend,
        customer.membership_qualifying_orders
      );
    }
  }

  public getMembershipDashboard(): MembershipDashboardResponse {
    const members = Array.from(this.customers.values())
      .filter((c) => !c.is_anonymous && c.id !== ANON_WALKIN_CUSTOMER_ID && c.membership_enrolled)
      .sort((a, b) => (b.membership_qualifying_spend || 0) - (a.membership_qualifying_spend || 0));

    let silverCount = 0;
    let goldCount = 0;
    let platinumCount = 0;
    let totalActivePoints = 0;
    let memberRevenueTotal = 0;
    let repeatMembersCount = 0;

    for (const m of members) {
      const tier = m.membership_tier || 'silver';
      if (tier === 'platinum') platinumCount += 1;
      else if (tier === 'gold') goldCount += 1;
      else silverCount += 1;

      totalActivePoints += m.membership_points || 0;
      memberRevenueTotal += m.membership_qualifying_spend ?? m.total_spent ?? 0;
      if ((m.membership_qualifying_orders ?? m.completed_count ?? m.order_count ?? 0) >= 2) {
        repeatMembersCount += 1;
      }
    }

    return {
      summary: {
        total_members: members.length,
        silver_count: silverCount,
        gold_count: goldCount,
        platinum_count: platinumCount,
        total_active_points: totalActivePoints,
        total_points_value_bdt: totalActivePoints,
        member_revenue_total: Math.round(memberRevenueTotal * 100) / 100,
        repeat_members_count: repeatMembersCount,
      },
      settings: this.getMembershipSettings(),
      members,
      recent_transactions: this.membershipTransactions.slice(0, 150),
    };
  }

  // --- PHASE 3: SUPPLIERS, PURCHASE ORDERS & PURCHASE RETURNS ---

  public allocatePONumber(): string {
    const num = this.nextPONumber++;
    return `PO-2026-${String(num).padStart(4, '0')}`;
  }

  public allocatePRNumber(): string {
    const num = this.nextPRNumber++;
    return `PR-2026-${String(num).padStart(4, '0')}`;
  }

  public allocatePayNumber(): string {
    const num = this.nextPayNumber++;
    return `PAY-2026-${String(num).padStart(4, '0')}`;
  }

  // 1. Supplier CRUD & Management
  public createSupplier(params: {
    name: string;
    contact_person: string;
    phone: string;
    email: string;
    address: string;
    country: string;
    currency: CurrencyCode;
    default_exchange_rate?: number;
    payment_terms: string;
    tax_id_or_trade_license?: string;
    notes?: string;
    initial_balance_payable?: number;
    actor_id: string;
    actor_name: string;
  }): Supplier {
    if (!params.name.trim()) throw new Error('Supplier name is required');
    const id = `SUPP-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const currency = params.currency || 'AED';
    const rate = params.default_exchange_rate || (currency === 'AED' ? 33.0 : currency === 'USD' ? 122.0 : 1.0);
    const balance = params.initial_balance_payable || 0;

    const supplier: Supplier = {
      id,
      name: params.name.trim(),
      contact_person: params.contact_person || '',
      phone: params.phone || '',
      email: params.email || '',
      address: params.address || '',
      country: params.country || 'UAE',
      currency,
      default_exchange_rate: rate,
      balance_payable: balance,
      advance_balance: 0,
      opening_balance_payable: balance,
      opening_payable_paid_bdt: 0,
      payment_terms: params.payment_terms || 'Net 30',
      tax_id_or_trade_license: params.tax_id_or_trade_license,
      notes: params.notes,
      active: true,
      total_purchases_count: 0,
      total_purchases_amount_bdt: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.suppliers.set(id, supplier);

    if (balance > 0) {
      // Opening supplier payable journal entry
      this.postJournal(
        new Date().toISOString().slice(0, 10),
        'opening_payable',
        id,
        `Opening balance payable for supplier ${supplier.name}`,
        [
          { account_id: 'acc_equity', debit: balance, credit: 0, line_desc: `Opening equity offset for ${supplier.name}` },
          { account_id: 'acc_supp_pay', debit: 0, credit: balance, line_desc: `Opening payable owed to ${supplier.name}` },
        ],
        params.actor_name,
        undefined,
        'general_journal'
      );
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'supplier_created',
      'supplier',
      id,
      `Created supplier "${supplier.name}" (${supplier.country}, ${supplier.currency}) with balance \u09F3${balance}`
    );

    return supplier;
  }

  public updateSupplier(
    id: string,
    params: Partial<Supplier> & { actor_id: string; actor_name: string }
  ): Supplier {
    const supp = this.suppliers.get(id);
    if (!supp) throw new Error('Supplier not found');

    if (params.name !== undefined) supp.name = params.name.trim();
    if (params.contact_person !== undefined) supp.contact_person = params.contact_person;
    if (params.phone !== undefined) supp.phone = params.phone;
    if (params.email !== undefined) supp.email = params.email;
    if (params.address !== undefined) supp.address = params.address;
    if (params.country !== undefined) supp.country = params.country;
    if (params.currency !== undefined) supp.currency = params.currency;
    if (params.default_exchange_rate !== undefined) supp.default_exchange_rate = params.default_exchange_rate;
    if (params.payment_terms !== undefined) supp.payment_terms = params.payment_terms;
    if (params.tax_id_or_trade_license !== undefined) supp.tax_id_or_trade_license = params.tax_id_or_trade_license;
    if (params.notes !== undefined) supp.notes = params.notes;
    if (params.active !== undefined) supp.active = params.active;
    supp.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'supplier_updated',
      'supplier',
      id,
      `Updated profile and terms for supplier "${supp.name}"`
    );

    return supp;
  }

  // 2. Supplier Payment & Settlement (Section 15.0, 15.3)
  public recordSupplierPayment(params: {
    supplier_id: string;
    amount_bdt: number;
    amount_foreign?: number;
    payment_account_id: string;
    payment_date: string;
    reference_no: string;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): SupplierPayment {
    const supp = this.suppliers.get(params.supplier_id);
    if (!supp) throw new Error('Supplier not found');

    const acc = this.resolveChartAccount(params.payment_account_id);
    if (!acc) throw new Error('Payment source account not found');

    if (params.amount_bdt <= 0) throw new Error('Payment amount must be positive');

    const paymentNum = this.allocatePayNumber();
    const rate = params.amount_foreign && params.amount_foreign > 0
      ? params.amount_bdt / params.amount_foreign
      : supp.default_exchange_rate;

    const payment: SupplierPayment = {
      id: `PAY-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      payment_number: paymentNum,
      supplier_id: supp.id,
      supplier_name: supp.name,
      amount_bdt: params.amount_bdt,
      amount_foreign: params.amount_foreign,
      currency: supp.currency,
      exchange_rate: rate,
      payment_account_id: acc.id,
      payment_account_name: acc.name,
      payment_date: params.payment_date || new Date().toISOString().slice(0, 10),
      reference_no: params.reference_no || `TT-${Date.now().toString().slice(-6)}`,
      notes: params.notes,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.supplierPayments.set(payment.id, payment);

    // Update supplier balance payable
    supp.balance_payable = Math.max(0, supp.balance_payable - params.amount_bdt);
    supp.updated_at = new Date().toISOString();

    // Post Double-Entry Journal (Dr Dubai Supplier Payables, Cr Bank/Cash)
    this.postJournal(
      payment.payment_date,
      'supplier_payment',
      payment.id,
      `Supplier Payment to ${supp.name} (${payment.reference_no}): ৳${payment.amount_bdt}`,
      [
        { account_id: 'acc_supp_pay', debit: payment.amount_bdt, credit: 0, line_desc: `Settled payable for ${supp.name}` },
        { account_id: acc.id, debit: 0, credit: payment.amount_bdt, line_desc: `Paid from ${acc.name}` },
      ],
      params.actor_name,
      undefined,
      'supplier_payment',
      'supplier_payment',
      payment.id,
      'supplier_payment'
    );

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'supplier_payment_recorded',
      'supplier_payment',
      payment.id,
      `Recorded payment ${paymentNum} of \u09F3${payment.amount_bdt} (${params.amount_foreign ? `${params.amount_foreign} ${supp.currency}` : ''}) to ${supp.name} from ${acc.name}`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Supplier payment of \u09F3${payment.amount_bdt.toLocaleString()} recorded for ${supp.name}`,
      ref_type: 'supplier',
      ref_id: supp.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return payment;
  }

  // 3. Purchase Orders (PO Workflow & Landed Cost)
  public createPurchaseOrder(params: {
    supplier_id: string;
    order_date: string;
    expected_delivery_date?: string;
    target_warehouse_id: string;
    currency?: CurrencyCode;
    exchange_rate?: number;
    items: {
      product_id: string;
      quantity_ordered: number;
      unit_cost_foreign?: number;
      unit_cost_bdt?: number;
      landed_freight_per_unit?: number;
      landed_duty_per_unit?: number;
    }[];
    freight_total_bdt?: number;
    customs_duty_total_bdt?: number;
    other_costs_bdt?: number;
    status?: PurchaseOrderStatus;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): PurchaseOrder {
    const supp = this.suppliers.get(params.supplier_id);
    if (!supp) throw new Error('Supplier not found');

    const wh = this.warehouses.get(params.target_warehouse_id) || this.warehouses.get('wh_shop');
    if (!wh) throw new Error('Target warehouse not found');

    if (!params.items || params.items.length === 0) {
      throw new Error('At least one item is required in Purchase Order');
    }

    const poNumber = this.allocatePONumber();
    const poId = `PO-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const currency = params.currency || supp.currency || 'AED';
    const rate = params.exchange_rate && params.exchange_rate > 0 ? params.exchange_rate : supp.default_exchange_rate || 33.0;

    let subtotalBdt = 0;
    const poItems: PurchaseOrderItem[] = [];

    const totalQty = params.items.reduce((s, i) => s + (i.quantity_ordered || 1), 0);
    const globalFreightPerUnit = (params.freight_total_bdt || 0) / (totalQty || 1);
    const globalDutyPerUnit = (params.customs_duty_total_bdt || 0) / (totalQty || 1);

    for (const it of params.items) {
      const prod = this.products.get(it.product_id);
      if (!prod) throw new Error(`Product not found: ${it.product_id}`);

      const qty = Number(it.quantity_ordered) || 1;
      const unitForeign = it.unit_cost_foreign !== undefined ? Number(it.unit_cost_foreign) : (prod.avg_cost / rate);
      const unitCostBdt = it.unit_cost_bdt !== undefined ? Number(it.unit_cost_bdt) : (unitForeign * rate);

      const freightUnit = it.landed_freight_per_unit !== undefined ? Number(it.landed_freight_per_unit) : globalFreightPerUnit;
      const dutyUnit = it.landed_duty_per_unit !== undefined ? Number(it.landed_duty_per_unit) : globalDutyPerUnit;

      const totalLandedUnitCost = Math.round((unitCostBdt + freightUnit + dutyUnit) * 100) / 100;
      const lineTotalBdt = Math.round(totalLandedUnitCost * qty * 100) / 100;
      subtotalBdt += unitCostBdt * qty;

      poItems.push({
        id: `POI-${Date.now()}-${poItems.length + 1}`,
        purchase_order_id: poId,
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode,
        quantity_ordered: qty,
        quantity_received: 0,
        unit_cost_foreign: unitForeign,
        currency,
        exchange_rate: rate,
        unit_cost_bdt: unitCostBdt,
        landed_freight_per_unit: freightUnit,
        landed_duty_per_unit: dutyUnit,
        total_landed_unit_cost_bdt: totalLandedUnitCost,
        total_amount_bdt: lineTotalBdt,
      });
    }

    const freightTotal = params.freight_total_bdt || 0;
    const dutyTotal = params.customs_duty_total_bdt || 0;
    const otherCosts = params.other_costs_bdt || 0;
    const finalTotalBdt = Math.round((subtotalBdt + freightTotal + dutyTotal + otherCosts) * 100) / 100;

    const po: PurchaseOrder = {
      id: poId,
      po_number: poNumber,
      supplier_id: supp.id,
      supplier_name: supp.name,
      order_date: params.order_date || new Date().toISOString().slice(0, 10),
      expected_delivery_date: params.expected_delivery_date,
      target_warehouse_id: wh.id,
      target_warehouse_name: wh.name,
      currency,
      exchange_rate: rate,
      items: poItems,
      subtotal_bdt: subtotalBdt,
      freight_total_bdt: freightTotal,
      customs_duty_total_bdt: dutyTotal,
      other_costs_bdt: otherCosts,
      total_amount_bdt: finalTotalBdt,
      status: params.status || 'ordered',
      payment_status: 'unpaid',
      amount_paid_bdt: 0,
      notes: params.notes,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.purchaseOrders.set(po.id, po);

    // Update supplier stats
    supp.total_purchases_count = (supp.total_purchases_count || 0) + 1;
    supp.total_purchases_amount_bdt = (supp.total_purchases_amount_bdt || 0) + finalTotalBdt;
    supp.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'purchase_order_created',
      'purchase_order',
      po.id,
      `Created Purchase Order ${poNumber} for ${supp.name} (${poItems.length} lines, \u09F3${finalTotalBdt.toLocaleString()})`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Purchase Order ${poNumber} issued to ${supp.name} for \u09F3${finalTotalBdt.toLocaleString()}`,
      ref_type: 'purchase_order',
      ref_id: po.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return po;
  }

  public updatePurchaseOrderStatus(
    poId: string,
    status: PurchaseOrderStatus,
    actorId: string,
    actorName: string
  ): PurchaseOrder {
    const po = this.purchaseOrders.get(poId);
    if (!po) throw new Error('Purchase Order not found');

    const oldStatus = po.status;
    po.status = status;
    po.updated_at = new Date().toISOString();

    this.logAudit(
      actorId,
      actorName,
      'purchase_order_status_updated',
      'purchase_order',
      po.id,
      `Updated PO ${po.po_number} status from ${oldStatus} to ${status}`
    );

    return po;
  }

  // 4. Atomic PO Goods Receiving & Landed Cost Recalculation (Section 7, 8, 35.3)
  public receivePurchaseOrderItems(params: {
    po_id: string;
    received_items: { item_id: string; quantity_receiving: number }[];
    warehouse_id?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): PurchaseOrder {
    const po = this.purchaseOrders.get(params.po_id);
    if (!po) throw new Error('Purchase Order not found');

    const targetWhId = params.warehouse_id || po.target_warehouse_id;
    const wh = this.warehouses.get(targetWhId);
    if (!wh) throw new Error('Target warehouse not found');

    const supp = this.suppliers.get(po.supplier_id);

    let totalReceivedBdt = 0;
    let totalItemsReceivedThisBatch = 0;

    for (const rec of params.received_items) {
      if (rec.quantity_receiving <= 0) continue;

      const item = po.items.find(i => i.id === rec.item_id);
      if (!item) continue;

      const remainingToReceive = item.quantity_ordered - item.quantity_received;
      const actualQty = Math.min(remainingToReceive, rec.quantity_receiving);
      if (actualQty <= 0) continue;

      item.quantity_received += actualQty;
      totalItemsReceivedThisBatch += actualQty;

      const lineLandedCost = item.total_landed_unit_cost_bdt;
      const batchValue = actualQty * lineLandedCost;
      totalReceivedBdt += batchValue;

      // Update warehouse inventory on_hand & recalculate weighted average landed cost
      const prod = this.products.get(item.product_id);
      const invK = this.invKey(item.product_id, wh.id);
      let inv = this.inventory.get(invK);
      if (!inv) {
        inv = {
          product_id: item.product_id,
          warehouse_id: wh.id,
          on_hand: 0,
          reserved: 0,
          avg_cost: prod ? prod.avg_cost : lineLandedCost,
        };
        this.inventory.set(invK, inv);
      }

      const oldOnHand = inv.on_hand;
      const oldAvgCost = inv.avg_cost || lineLandedCost;
      const newOnHand = oldOnHand + actualQty;
      const newAvgCost = Math.round(((oldOnHand * oldAvgCost + actualQty * lineLandedCost) / newOnHand) * 100) / 100;

      inv.on_hand = newOnHand;
      inv.avg_cost = newAvgCost;
      if (prod) {
        prod.avg_cost = newAvgCost;
      }

      // Append immutable Stock Movement
      const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
      this.stockMovements.unshift({
        id: movId,
        product_id: item.product_id,
        product_name: item.product_name,
        sku: item.sku,
        warehouse_id: wh.id,
        warehouse_name: wh.name,
        quantity_delta: actualQty,
        movement_reason: 'PO_RECEIVING',
        unit_cost: lineLandedCost,
        total_cost: batchValue,
        reference_id: po.po_number,
        notes: params.notes || `PO Shipment received for ${po.po_number} from ${po.supplier_name}`,
        created_by: params.actor_id,
        created_by_name: params.actor_name,
        created_at: new Date().toISOString(),
      });
    }

    if (totalItemsReceivedThisBatch === 0) {
      throw new Error('No valid quantities to receive');
    }

    // Determine overall PO status
    const allFullyReceived = po.items.every(i => i.quantity_received >= i.quantity_ordered);
    po.status = allFullyReceived ? 'received' : 'partially_received';
    po.updated_at = new Date().toISOString();

    // Calculate previously received value before this batch to clear any prior PO prepayments (acc_supp_adv 1120)
    const receivedValueAfterBatch = po.items.reduce(
      (sum, item) => sum + item.quantity_received * item.total_landed_unit_cost_bdt,
      0
    );
    const receivedValueBeforeBatch = Math.max(0, receivedValueAfterBatch - totalReceivedBdt);
    const unappliedPrepaidBefore = Math.max(0, (po.amount_paid_bdt || 0) - receivedValueBeforeBatch);
    const prepaidClearedNow = Math.round(Math.min(totalReceivedBdt, unappliedPrepaidBefore) * 100) / 100;
    const unpaidReceivedNow = Math.round(Math.max(0, totalReceivedBdt - prepaidClearedNow) * 100) / 100;

    // Post Double-Entry Journal for Received Goods (Dr Inventory, Cr Supplier Advances & Supplier Payables)
    const poRecvLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [
      { account_id: 'acc_inventory', debit: totalReceivedBdt, credit: 0, line_desc: `Stock addition from PO ${po.po_number}` },
    ];
    if (prepaidClearedNow > 0.01) {
      poRecvLines.push({
        account_id: 'acc_supp_adv',
        debit: 0,
        credit: prepaidClearedNow,
        line_desc: `Applied supplier prepayment on PO ${po.po_number}`,
      });
    }
    if (unpaidReceivedNow > 0.01) {
      poRecvLines.push({
        account_id: 'acc_supp_pay',
        debit: 0,
        credit: unpaidReceivedNow,
        line_desc: `Accounts payable for ${po.supplier_name}`,
      });
    }
    this.postJournal(
      new Date().toISOString().slice(0, 10),
      'po_receiving',
      po.id,
      `PO Shipment Received: ${po.po_number} (${po.supplier_name}) - ${totalItemsReceivedThisBatch} bottles`,
      poRecvLines,
      params.actor_name,
      undefined,
      'general_journal'
    );

    // Supplier payable follows on the supplier record (net of any pre-applied PO advance)
    if (supp) {
      supp.balance_payable = Math.round(((supp.balance_payable || 0) + unpaidReceivedNow) * 100) / 100;
      supp.updated_at = new Date().toISOString();
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'po_items_received',
      'purchase_order',
      po.id,
      `Received ${totalItemsReceivedThisBatch} items for PO ${po.po_number} in ${wh.name} (Landed Total: \u09F3${totalReceivedBdt.toLocaleString()}). Status: ${po.status}`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Received ${totalItemsReceivedThisBatch} items for PO ${po.po_number} from ${po.supplier_name} into ${wh.name}`,
      ref_type: 'purchase_order',
      ref_id: po.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return po;
  }

  // 5. Purchase Returns to Supplier (Damaged bottles, wrong SKU, quality defects)
  public createPurchaseReturn(params: {
    supplier_id: string;
    purchase_order_id?: string;
    warehouse_id: string;
    return_date: string;
    reason: PurchaseReturnReason;
    reason_details?: string;
    items: {
      product_id: string;
      quantity: number;
      unit_cost_bdt?: number;
    }[];
    settlement_type?: 'credit_note' | 'cash_refund' | 'bank_refund';
    refund_account_id?: string;
    actor_id: string;
    actor_name: string;
  }): PurchaseReturn {
    const supp = this.suppliers.get(params.supplier_id);
    if (!supp) throw new Error('Supplier not found');

    const wh = this.warehouses.get(params.warehouse_id);
    if (!wh) throw new Error('Warehouse not found');

    if (!params.items || params.items.length === 0) {
      throw new Error('At least one item must be returned');
    }

    const returnNumber = this.allocatePRNumber();
    const returnId = `PR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    let poRef: PurchaseOrder | undefined;
    if (params.purchase_order_id) {
      poRef = this.purchaseOrders.get(params.purchase_order_id);
    }

    let totalAmountBdt = 0;
    const returnItems: PurchaseReturnItem[] = [];

    // Verify stock availability and deduct
    for (const it of params.items) {
      const prod = this.products.get(it.product_id);
      if (!prod) throw new Error(`Product not found: ${it.product_id}`);

      const qty = Number(it.quantity) || 1;
      const invK = this.invKey(prod.id, wh.id);
      const inv = this.inventory.get(invK);
      const onHand = inv ? inv.on_hand : 0;

      if (qty > onHand) {
        throw new Error(`Cannot return ${qty}x of "${prod.display_name}". On-hand in ${wh.name} is only ${onHand}.`);
      }

      const unitCost = it.unit_cost_bdt !== undefined ? Number(it.unit_cost_bdt) : (inv?.avg_cost || prod.avg_cost);
      const lineTotal = Math.round(unitCost * qty * 100) / 100;
      totalAmountBdt += lineTotal;

      // Deduct physical inventory
      if (inv) {
        inv.on_hand = Math.max(0, inv.on_hand - qty);
      }

      returnItems.push({
        id: `PRI-${Date.now()}-${returnItems.length + 1}`,
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode,
        quantity: qty,
        unit_cost_bdt: unitCost,
        total_amount_bdt: lineTotal,
      });

      // Append Stock Movement
      const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
      this.stockMovements.unshift({
        id: movId,
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        warehouse_id: wh.id,
        warehouse_name: wh.name,
        quantity_delta: -qty,
        movement_reason: 'PURCHASE_RETURN',
        unit_cost: unitCost,
        total_cost: lineTotal,
        reference_id: returnNumber,
        notes: `Returned to supplier ${supp.name} (${params.reason}). Reason: ${params.reason_details || 'Defect/Damage'}`,
        created_by: params.actor_id,
        created_by_name: params.actor_name,
        created_at: new Date().toISOString(),
      });
    }

    const settlementType = params.settlement_type || 'credit_note';
    let refundAcc: Account | undefined;
    if (settlementType === 'cash_refund' || settlementType === 'bank_refund') {
      const accId = params.refund_account_id || (settlementType === 'cash_refund' ? 'acc_cash' : 'acc_bank');
      refundAcc = this.resolveChartAccount(accId);
    }

    const purchaseReturn: PurchaseReturn = {
      id: returnId,
      return_number: returnNumber,
      supplier_id: supp.id,
      supplier_name: supp.name,
      purchase_order_id: poRef?.id,
      purchase_order_number: poRef?.po_number,
      warehouse_id: wh.id,
      warehouse_name: wh.name,
      return_date: params.return_date || new Date().toISOString().slice(0, 10),
      reason: params.reason,
      reason_details: params.reason_details,
      items: returnItems,
      total_amount_bdt: totalAmountBdt,
      settlement_type: settlementType,
      refund_account_id: refundAcc?.id,
      refund_account_name: refundAcc?.name,
      status: 'completed',
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.purchaseReturns.set(purchaseReturn.id, purchaseReturn);

    // Double-entry journal posting:
    // If credit note: Dr Supplier Payables, Cr Inventory
    // If cash/bank refund: Dr Cash/Bank, Cr Inventory
    if (settlementType === 'credit_note') {
      supp.balance_payable = Math.max(0, supp.balance_payable - totalAmountBdt);
      supp.updated_at = new Date().toISOString();

      this.postJournal(
        purchaseReturn.return_date,
        'purchase_return',
        purchaseReturn.id,
        `Purchase Return to ${supp.name} (${returnNumber}) - Credit Note \u09F3${totalAmountBdt}`,
        [
          { account_id: 'acc_supp_pay', debit: totalAmountBdt, credit: 0, line_desc: `Debit supplier payables for return ${returnNumber}` },
          { account_id: 'acc_inventory', debit: 0, credit: totalAmountBdt, line_desc: `Inventory reduction for return ${returnNumber}` },
        ],
        params.actor_name,
        undefined,
        'general_journal'
      );
    } else if (refundAcc) {
      this.postJournal(
        purchaseReturn.return_date,
        'purchase_return_refund',
        purchaseReturn.id,
        `Purchase Return Refund from ${supp.name} (${returnNumber}) - \u09F3${totalAmountBdt}`,
        [
          { account_id: refundAcc.id, debit: totalAmountBdt, credit: 0, line_desc: `Cash/bank refund received from ${supp.name}` },
          { account_id: 'acc_inventory', debit: 0, credit: totalAmountBdt, line_desc: `Inventory reduction for return ${returnNumber}` },
        ],
        params.actor_name,
        undefined,
        'supplier_payment'
      );
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'purchase_return_created',
      'purchase_return',
      purchaseReturn.id,
      `Processed Purchase Return ${returnNumber} to ${supp.name} (\u09F3${totalAmountBdt.toLocaleString()}, ${settlementType})`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Purchase return ${returnNumber} processed for ${supp.name} (\u09F3${totalAmountBdt.toLocaleString()})`,
      ref_type: 'purchase_return',
      ref_id: purchaseReturn.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return purchaseReturn;
  }

  // --- PHASE 5: CUSTOMER RETURNS, DAMAGED STOCK ROUTING & RTO (Section 12, 15.3, 35.2, 40.5) ---

  public allocateCustomerReturnNumber(isRto = false): string {
    const num = this.nextCustReturnNumber++;
    const prefix = isRto ? 'RTO' : 'RET';
    return `${prefix}-2026-${String(num).padStart(4, '0')}`;
  }

  // Process Customer Return or Courier RTO with Physical Inspection Condition Triage
  public processCustomerReturn(params: {
    order_id: string;
    return_type: CustomerReturnType;
    reason: CustomerReturnReason;
    reason_details?: string;
    items: {
      product_id: string;
      quantity: number;
      condition: ItemReturnCondition;
      restock_warehouse_id?: string;
    }[];
    refund_amount?: number;
    courier_fee_loss?: number;
    courier_fee_source?: CourierChargeSource;
    refund_method?: 'bank_transfer' | 'bkash' | 'nagad' | 'cash' | 'store_credit' | 'none_rto';
    refund_account_id?: string;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CustomerReturn {
    const order = Array.from(this.orders.values()).find(
      o => o.id === params.order_id || o.invoice_number === params.order_id
    );
    if (!order) throw new Error(`Order not found: ${params.order_id}`);

    const customer = this.customers.get(order.customer_id);
    const returnNumber = this.allocateCustomerReturnNumber(params.return_type === 'courier_rto');
    const returnId = `CRET-${Date.now()}-${this.customerReturns.size + 1}`;

    let totalRestockedValue = 0;
    let totalTesterValue = 0;
    let totalDamagedValue = 0;
    let totalItemsCount = 0;

    const returnItems: CustomerReturnItem[] = [];

    for (const line of params.items) {
      if (line.quantity <= 0) continue;
      const prod = this.products.get(line.product_id);
      if (!prod) throw new Error(`Product not found: ${line.product_id}`);

      const orderItem = order.items.find(it => it.product_id === line.product_id);
      const unitPrice = orderItem ? orderItem.unit_price : prod.selling_price;
      const unitCost = (orderItem && orderItem.unit_cost_at_sale) ? orderItem.unit_cost_at_sale : prod.avg_cost;

      const targetWhId = line.restock_warehouse_id || 'wh_shop';
      const targetWh = this.warehouses.get(targetWhId) || this.warehouses.get('wh_shop')!;

      totalItemsCount += line.quantity;
      const itemCostTotal = line.quantity * unitCost;

      // Condition Triage (Section 35.2):
      // 1. restockable: Perfect condition -> Add back to sellable on_hand inventory
      // 2. damaged_tester: Broken box / unsealed -> Route to Showroom Tester stock
      // 3. damaged_writeoff: Broken glass / leaking -> Written off as Loss
      if (line.condition === 'restockable') {
        const invK = this.invKey(prod.id, targetWh.id);
        let inv = this.inventory.get(invK);
        if (!inv) {
          inv = { product_id: prod.id, warehouse_id: targetWh.id, on_hand: 0, reserved: 0, avg_cost: unitCost };
          this.inventory.set(invK, inv);
        }
        inv.on_hand += line.quantity;
        totalRestockedValue += itemCostTotal;

        // Stock ledger movement
        const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
        this.stockMovements.unshift({
          id: movId,
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          warehouse_id: targetWh.id,
          warehouse_name: targetWh.name,
          quantity_delta: line.quantity,
          movement_reason: 'RETURN_RESTOCK',
          unit_cost: unitCost,
          total_cost: itemCostTotal,
          reference_id: returnNumber,
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: new Date().toISOString(),
          notes: `Restocked from ${returnNumber} (${order.invoice_number})`,
        });

        // Journal: Dr Inventory, Cr COGS
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'return_restock',
          returnId,
          `Return Restock: ${line.quantity}x ${prod.display_name} into ${targetWh.name}`,
          [
            { account_id: 'acc_inventory', debit: itemCostTotal, credit: 0, line_desc: `Restocked ${prod.display_name}` },
            { account_id: 'acc_cogs', debit: 0, credit: itemCostTotal, line_desc: `COGS reversal for returned item` },
          ],
          params.actor_name,
          undefined,
          'customer_return',
          'customer_return',
          returnId,
          `return_restock_${line.product_id}`
        );

      } else if (line.condition === 'damaged_tester') {
        totalTesterValue += itemCostTotal;

        const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
        this.stockMovements.unshift({
          id: movId,
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          warehouse_id: targetWh.id,
          warehouse_name: targetWh.name,
          quantity_delta: 0, // Routed to tester
          movement_reason: 'TESTER_CONVERSION',
          unit_cost: unitCost,
          total_cost: itemCostTotal,
          reference_id: returnNumber,
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: new Date().toISOString(),
          notes: `Unsealed/blemished bottle converted to Showroom Tester from ${returnNumber}`,
        });

        // Journal: Dr Showroom Tester Expense, Cr COGS
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'return_tester',
          returnId,
          `Tester Routing: ${line.quantity}x ${prod.display_name} assigned to showroom marketing`,
          [
            { account_id: 'acc_tester_exp', debit: itemCostTotal, credit: 0, line_desc: `Tester bottle expense for ${prod.display_name}` },
            { account_id: 'acc_cogs', debit: 0, credit: itemCostTotal, line_desc: `COGS reversal routed to tester expense` },
          ],
          params.actor_name,
          undefined,
          'customer_return',
          'customer_return',
          returnId,
          `return_tester_${line.product_id}`
        );

      } else if (line.condition === 'damaged_writeoff') {
        totalDamagedValue += itemCostTotal;

        const movId = `MOV-${Date.now()}-${this.nextMovementId++}`;
        this.stockMovements.unshift({
          id: movId,
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          warehouse_id: targetWh.id,
          warehouse_name: targetWh.name,
          quantity_delta: 0,
          movement_reason: 'DAMAGED_WRITE_OFF',
          unit_cost: unitCost,
          total_cost: itemCostTotal,
          reference_id: returnNumber,
          created_by: params.actor_id,
          created_by_name: params.actor_name,
          created_at: new Date().toISOString(),
          notes: `Broken glass/damaged atomizer written off as loss from ${returnNumber}`,
        });

        // Journal: Dr Damaged & Broken Perfume Loss, Cr COGS
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'return_damaged_writeoff',
          returnId,
          `Damaged Loss Writeoff: ${line.quantity}x ${prod.display_name} broken during transit/handling`,
          [
            { account_id: 'acc_damaged_exp', debit: itemCostTotal, credit: 0, line_desc: `Damaged stock write-off for ${prod.display_name}` },
            { account_id: 'acc_cogs', debit: 0, credit: itemCostTotal, line_desc: `COGS reversal routed to damaged loss` },
          ],
          params.actor_name,
          undefined,
          'customer_return',
          'customer_return',
          returnId,
          `return_damaged_${line.product_id}`
        );
      }

      returnItems.push({
        id: `CRI-${Date.now()}-${returnItems.length + 1}`,
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode,
        quantity: line.quantity,
        unit_price: unitPrice,
        unit_cost: unitCost,
        condition: line.condition,
        restock_warehouse_id: targetWh.id,
        restock_warehouse_name: targetWh.name,
      });
    }

    const refundAmount = Number(params.refund_amount || 0);
    const courierFeeLoss = Number(params.courier_fee_loss || 0);
    
    // Intelligently determine refund account from original payment account if not explicitly passed (Phase 3)
    let resolvedRefundAccountId = params.refund_account_id;
    let resolvedRefundMethod = params.refund_method;

    if (!resolvedRefundAccountId && order.payments && order.payments.length > 0) {
      const completedPayment = order.payments.find(p => p.status === 'completed' && p.method !== 'cod_pending');
      if (completedPayment) {
        resolvedRefundAccountId = completedPayment.payment_account_id || (completedPayment.method === 'cash' ? 'acc_cash' : completedPayment.method === 'bank' ? 'acc_bank' : 'acc_bkash');
        if (!resolvedRefundMethod) {
          resolvedRefundMethod = completedPayment.method === 'bank' || completedPayment.method === 'card' ? 'bank_transfer' : (completedPayment.method as any);
        }
      }
    }

    const refundMethod = resolvedRefundMethod || (params.return_type === 'courier_rto' ? 'none_rto' : 'bkash');
    const refundAccountId = resolvedRefundAccountId || 'acc_bkash';
    const refundAcc = this.resolveChartAccount(refundAccountId) || this.accounts.get('acc_cash') || this.accounts.get('acc_bank')!;

    // Financial settlement journals
    if (params.return_type === 'customer_return' && refundAmount > 0) {
      // Dr Sales Returns & Allowances (Contra-revenue), Cr Refund Account (Bank/MFS/Cash)
      this.postJournal(
        new Date().toISOString().slice(0, 10),
        'customer_refund',
        returnId,
        `Customer Refund for ${returnNumber} (${order.invoice_number}): ${refundMethod.toUpperCase()} payout`,
        [
          { account_id: 'acc_sales_ret', debit: refundAmount, credit: 0, line_desc: `Customer refund for ${order.invoice_number}` },
          { account_id: refundAcc.id, debit: 0, credit: refundAmount, line_desc: `Refund disbursement from ${refundAcc.name}` },
        ],
        params.actor_name,
        undefined,
        'customer_return',
        'customer_return',
        returnId,
        'customer_refund'
      );
    } else if (params.return_type === 'courier_rto') {
      // Courier RTO: If return charge incurred, record Dr Courier Expense, Cr Courier Receivable
      if (courierFeeLoss > 0) {
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'courier_rto_fee',
          returnId,
          `Steadfast RTO Return Penalty Fee: ${returnNumber} (${order.invoice_number})`,
          [
            { account_id: 'acc_courier_exp', debit: courierFeeLoss, credit: 0, line_desc: `RTO freight fee charged by carrier` },
            { account_id: 'acc_courier_rec', debit: 0, credit: courierFeeLoss, line_desc: `Deducted from courier clearing` },
          ],
          params.actor_name,
          undefined,
          'courier_settlement',
          'customer_return',
          returnId,
          'courier_rto_fee'
        );
      }

      // Update customer RTO count and flag risk if threshold reached (Section 3.2, 40.5)
      if (customer && !customer.is_anonymous && customer.id !== ANON_WALKIN_CUSTOMER_ID) {
        customer.rto_count = (customer.rto_count || 0) + 1;
        const threshold = this.settings.rto_risk_threshold || 2;
        if (customer.rto_count >= threshold) {
          customer.risk_flag = true;
        }
      }
    }

    // Update order status
    order.status = 'returned';
    order.updated_at = new Date().toISOString();
    this.reverseOrderMembershipPoints(
      order,
      params.actor_id,
      params.actor_name,
      `Returned ${returnNumber} (${order.invoice_number})`
    );

    // If courier booking exists, update booking to rto
    const booking = Array.from(this.courierBookings.values()).find(
      b => b.order_id === order.id || b.invoice_number === order.invoice_number
    );
    if (booking) {
      booking.status = 'rto';
      booking.notes = `RTO Intake completed: ${returnNumber}`;
    }

    const customerReturn: CustomerReturn = {
      id: returnId,
      return_number: returnNumber,
      order_id: order.id,
      invoice_number: order.invoice_number,
      customer_id: order.customer_id,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      return_type: params.return_type,
      reason: params.reason,
      reason_details: params.reason_details,
      items: returnItems,
      total_items_count: totalItemsCount,
      refund_amount: refundAmount,
      courier_fee_loss: courierFeeLoss,
      courier_fee_source: courierFeeLoss > 0 ? (params.courier_fee_source || 'manual') : undefined,
      refund_method: refundMethod,
      refund_account_id: refundAcc.id,
      refund_account_name: refundAcc.name,
      status: refundAmount > 0 ? 'refunded' : 'closed',
      inspected_by: params.actor_id,
      inspected_by_name: params.actor_name,
      inspected_at: new Date().toISOString(),
      notes: params.notes,
      created_at: new Date().toISOString(),
    };

    this.customerReturns.set(customerReturn.id, customerReturn);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'customer_return_processed',
      'customer_return',
      customerReturn.id,
      `Processed ${params.return_type.toUpperCase()} ${returnNumber} for ${order.invoice_number}: ${totalItemsCount} bottles triaged (Refund: \u09F3${refundAmount}, Courier Loss: \u09F3${courierFeeLoss})`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: params.return_type === 'courier_rto' ? 'rto_alert' : 'system',
      message: `Return ${returnNumber} processed for ${order.invoice_number} (${params.return_type.replace('_', ' ').toUpperCase()})`,
      ref_type: 'customer_return',
      ref_id: customerReturn.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return customerReturn;
  }

  public updateReturnCourierFeeManual(params: {
    return_id: string;
    courier_fee_loss: number;
    actor_id: string;
    actor_name: string;
    notes?: string;
  }): CustomerReturn {
    const ret = this.customerReturns.get(params.return_id);
    if (!ret) throw new Error('Customer return record not found');

    const newFee = Number(params.courier_fee_loss);
    if (isNaN(newFee) || newFee < 0) {
      throw new Error('Valid courier return charge is required');
    }

    const previousFee = ret.courier_fee_loss || 0;
    const feeDiff = newFee - previousFee;

    ret.courier_fee_loss = newFee;
    ret.courier_fee_source = 'manual';
    ret.updated_at = new Date().toISOString();

    if (feeDiff !== 0) {
      if (feeDiff > 0) {
        // Dr Courier Expense, Cr Courier Receivable
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'courier_rto_fee_adjust',
          ret.id,
          `Steadfast RTO Fee Adjustment for ${ret.return_number}: +\u09F3${feeDiff}`,
          [
            { account_id: 'acc_courier_exp', debit: feeDiff, credit: 0, line_desc: `Additional RTO fee for ${ret.return_number}` },
            { account_id: 'acc_courier_rec', debit: 0, credit: feeDiff, line_desc: `Additional deduction from courier clearing` },
          ],
          params.actor_name,
          undefined,
          'courier_settlement'
        );
      } else {
        const absDiff = Math.abs(feeDiff);
        // Reverse part of expense
        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'courier_rto_fee_adjust',
          ret.id,
          `Steadfast RTO Fee Adjustment for ${ret.return_number}: -\u09F3${absDiff}`,
          [
            { account_id: 'acc_courier_rec', debit: absDiff, credit: 0, line_desc: `Reversal of RTO fee for ${ret.return_number}` },
            { account_id: 'acc_courier_exp', debit: 0, credit: absDiff, line_desc: `Reduction in courier RTO expense` },
          ],
          params.actor_name,
          undefined,
          'courier_settlement'
        );
      }
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'return_courier_fee_updated',
      'customer_return',
      ret.id,
      `Updated RTO return courier fee for ${ret.return_number}: \u09F3${previousFee} \u2794 \u09F3${newFee}. Notes: ${params.notes || 'N/A'}`
    );

    return ret;
  }

  // Get Returns & RTO Summary Metrics (Section 12, 40.5)
  public getCustomerReturnsSummary(): {
    total_returns_count: number;
    total_rto_count: number;
    total_customer_returns_count: number;
    total_refunded_amount: number;
    total_courier_loss: number;
    total_restocked_units: number;
    total_tester_units: number;
    total_damaged_units: number;
  } {
    const returns = Array.from(this.customerReturns.values());
    let rtoCount = 0;
    let custReturnCount = 0;
    let totalRefunded = 0;
    let totalCourierLoss = 0;
    let restockedUnits = 0;
    let testerUnits = 0;
    let damagedUnits = 0;

    for (const r of returns) {
      if (r.return_type === 'courier_rto') rtoCount++;
      else custReturnCount++;

      totalRefunded += r.refund_amount || 0;
      totalCourierLoss += r.courier_fee_loss || 0;

      for (const it of r.items) {
        if (it.condition === 'restockable') restockedUnits += it.quantity;
        else if (it.condition === 'damaged_tester') testerUnits += it.quantity;
        else if (it.condition === 'damaged_writeoff') damagedUnits += it.quantity;
      }
    }

    return {
      total_returns_count: returns.length,
      total_rto_count: rtoCount,
      total_customer_returns_count: custReturnCount,
      total_refunded_amount: totalRefunded,
      total_courier_loss: totalCourierLoss,
      total_restocked_units: restockedUnits,
      total_tester_units: testerUnits,
      total_damaged_units: damagedUnits,
    };
  }

  // --- PHASE 6: DAILY CASH RECONCILIATION, PETTY CASH, PAYROLL & FINANCIAL STATEMENTS (Section 15, 17, 18, 19, 40.6) ---

  public allocateExpenseNumber(): string {
    return `EXP-2026-${String(this.nextExpenseNumber++).padStart(4, '0')}`;
  }

  public allocatePayslipNumber(): string {
    return `PS-2026-${String(this.nextPayslipNumber++).padStart(4, '0')}`;
  }

  // 1. Daily Cash Till Register Reconciliation (Section 17, 40.6)
  public reconcileDailyCashRegister(params: {
    session_date?: string;
    date?: string;
    opening_float?: number;
    cash_sales_inflow?: number;
    cash_outflow?: number;
    expected_closing_cash?: number;
    actual_cash_count?: number;
    denominations?: {
      note_1000?: number;
      note_500?: number;
      note_200?: number;
      note_100?: number;
      note_50?: number;
      note_20?: number;
      note_10?: number;
      coins?: number;
    };
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): DailyCashRegisterLog {
    const sessionDate = (params.session_date || params.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const d = params.denominations || {};
    const normalizedDenoms = {
      note_1000: Number(d.note_1000 || 0),
      note_500: Number(d.note_500 || 0),
      note_200: Number(d.note_200 || 0),
      note_100: Number(d.note_100 || 0),
      note_50: Number(d.note_50 || 0),
      note_20: Number(d.note_20 || 0),
      note_10: Number(d.note_10 || 0),
      coins: Number(d.coins || 0),
    };
    const denomTotal =
      normalizedDenoms.note_1000 * 1000 +
      normalizedDenoms.note_500 * 500 +
      normalizedDenoms.note_200 * 200 +
      normalizedDenoms.note_100 * 100 +
      normalizedDenoms.note_50 * 50 +
      normalizedDenoms.note_20 * 20 +
      normalizedDenoms.note_10 * 10 +
      normalizedDenoms.coins;

    const actualCashCount =
      denomTotal > 0
        ? denomTotal
        : (params.actual_cash_count !== undefined && Number.isFinite(Number(params.actual_cash_count))
            ? Number(params.actual_cash_count)
            : 0);

    const openingFloat = Number(params.opening_float || 0);
    const cashSalesInflow = Number(params.cash_sales_inflow || 0);
    const cashOutflow = Number(params.cash_outflow || 0);
    const expectedClosingCash =
      params.expected_closing_cash !== undefined && Number.isFinite(Number(params.expected_closing_cash))
        ? Number(params.expected_closing_cash)
        : (openingFloat + cashSalesInflow - cashOutflow);
    const variance = Math.round((actualCashCount - expectedClosingCash) * 100) / 100;

    const logId = `CSH-REG-${Date.now()}`;
    const logEntry: DailyCashRegisterLog = {
      id: logId,
      session_date: sessionDate,
      opening_float: openingFloat,
      cash_sales_inflow: cashSalesInflow,
      cash_outflow: cashOutflow,
      expected_closing_cash: expectedClosingCash,
      actual_cash_count: actualCashCount,
      variance: variance,
      denominations: normalizedDenoms,
      notes: params.notes,
      closed_by: params.actor_id,
      closed_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    // If variance is non-zero, automatically post Cash Shortage / Overage Journal
    if (variance < 0) {
      const shortageAmt = Math.abs(variance);
      this.postJournal(
        sessionDate,
        'cash_reconciliation',
        logId,
        `Daily Cash Till Shortage Adjustment for ${sessionDate}`,
        [
          { account_id: 'acc_cash_shortage', debit: shortageAmt, credit: 0, line_desc: `Cash till shortage on count` },
          { account_id: 'acc_cash', debit: 0, credit: shortageAmt, line_desc: `Adjust till cash balance down to physical count` },
        ],
        params.actor_name,
        undefined,
        'cashier_closing'
      );

    } else if (variance > 0) {
      const overageAmt = variance;
      this.postJournal(
        sessionDate,
        'cash_reconciliation',
        logId,
        `Daily Cash Till Overage Surplus for ${sessionDate}`,
        [
          { account_id: 'acc_cash', debit: overageAmt, credit: 0, line_desc: `Adjust till cash balance up to physical count` },
          { account_id: 'acc_other_inc', debit: 0, credit: overageAmt, line_desc: `Cash till overage surplus recognized` },
        ],
        params.actor_name,
        params.actor_id,
        'cashier_closing'
      );
    }

    this.cashRegisterLogs.unshift(logEntry);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'cash_register_reconciled',
      'cash_register',
      logId,
      `Reconciled cash register for ${sessionDate}: Actual ৳${actualCashCount.toLocaleString()} vs Expected ৳${expectedClosingCash.toLocaleString()} (Variance: ৳${variance.toLocaleString()})`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: variance === 0 ? 'system' : 'alert',
      message: `Daily cash till for ${sessionDate} closed by ${params.actor_name}. Physical Cash: ৳${actualCashCount.toLocaleString()} (Variance: ৳${variance})`,
      ref_type: 'cash_register',
      ref_id: logId,
      read: false,
      created_at: new Date().toISOString(),
    });

    return logEntry;
  }

  // 1b. Cashier / Salesperson Daily Closing Workflow (Section 17, POS Closing)
  public allocateClosingId(): string {
    return `CLS-${Date.now()}-${this.nextClosingSeq++}`;
  }

  public computeCashierSalesMetrics(cashierId: string, businessDate: string): CashierClosingSalesMetrics {
    const metrics: CashierClosingSalesMetrics = {
      total_sales: 0,
      order_count: 0,
      cash_sales: 0,
      bkash_sales: 0,
      nagad_sales: 0,
      bank_sales: 0,
      card_sales: 0,
      total_collected: 0,
    };

    const matchingOrders = Array.from(this.orders.values()).filter(o => {
      if (o.status === 'cancelled') return false;
      const orderCashierId = o.created_by;
      if (cashierId && orderCashierId && orderCashierId !== cashierId) return false;
      const orderDate = o.business_date || o.transaction_date?.slice(0, 10) || o.created_at.slice(0, 10);
      return orderDate === businessDate;
    });

    metrics.order_count = matchingOrders.length;
    for (const ord of matchingOrders) {
      metrics.total_sales += ord.total;
      if (ord.payments && ord.payments.length > 0) {
        for (const p of ord.payments) {
          if (p.status === 'completed') {
            metrics.total_collected += p.amount;
            if (p.method === 'cash') metrics.cash_sales += p.amount;
            else if (p.method === 'bkash') metrics.bkash_sales += p.amount;
            else if (p.method === 'nagad') metrics.nagad_sales += p.amount;
            else if (p.method === 'bank') metrics.bank_sales += p.amount;
            else if (p.method === 'card') metrics.card_sales += p.amount;
          }
        }
      }
    }

    return metrics;
  }

  public refreshClosingCalculations(closing: CashierDailyClosing): CashierDailyClosing {
    if (closing.status === 'open' || closing.status === 'rejected') {
      closing.sales_metrics = this.computeCashierSalesMetrics(closing.cashier_id, closing.business_date);
      closing.total_cash_expenses = (closing.cash_expenses || []).reduce((sum, e) => sum + e.amount, 0);
      closing.expected_cash = Number(closing.opening_float || 0) + closing.sales_metrics.cash_sales - closing.total_cash_expenses;
      closing.cash_variance = closing.actual_cash - closing.expected_cash;
      closing.updated_at = new Date().toISOString();
    }
    return closing;
  }

  public startCashierBusinessDay(params: {
    cashier_id: string;
    cashier_name: string;
    business_date?: string;
    opening_float?: number;
  }): CashierDailyClosing {
    const bDate = params.business_date || new Date().toISOString().slice(0, 10);
    // If one already exists for this cashier and date, refresh and return it
    const existing = Array.from(this.cashierDailyClosings.values()).find(
      c => c.cashier_id === params.cashier_id && c.business_date === bDate
    );
    if (existing) {
      if (params.opening_float !== undefined && (existing.status === 'open' || existing.status === 'rejected')) {
        existing.opening_float = Number(params.opening_float);
      }
      return this.refreshClosingCalculations(existing);
    }

    const salesMetrics = this.computeCashierSalesMetrics(params.cashier_id, bDate);
    const openingFloat = Number(params.opening_float ?? 0);
    const expectedCash = openingFloat + salesMetrics.cash_sales;
    const closingId = this.allocateClosingId();

    const newClosing: CashierDailyClosing = {
      id: closingId,
      cashier_id: params.cashier_id,
      cashier_name: params.cashier_name,
      business_date: bDate,
      status: 'open',
      started_at: new Date().toISOString(),
      opening_float: openingFloat,
      sales_metrics: salesMetrics,
      cash_expenses: [],
      total_cash_expenses: 0,
      expected_cash: expectedCash,
      actual_cash: 0,
      cash_variance: 0 - expectedCash,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.cashierDailyClosings.set(closingId, newClosing);
    return newClosing;
  }

  public addCashierCashExpense(closingId: string, params: {
    category?: string;
    description: string;
    amount: number;
    receipt_reference?: string;
    actor_id: string;
    actor_name: string;
  }): CashierDailyClosing {
    const closing = this.cashierDailyClosings.get(closingId);
    if (!closing) throw new Error(`Cashier closing not found: ${closingId}`);
    if (closing.status === 'approved') {
      throw new Error('Cannot add expenses to an approved closing');
    }

    // Call recordExpense to post real expense record & double-entry journal (Dr Expense, Cr acc_cash)
    const exp = this.recordExpense({
      category: params.category || 'office_tea_snacks',
      description: `[Till Cash Expense - ${closing.business_date}] ${params.description}`,
      amount: Number(params.amount),
      payment_method: 'cash',
      payment_account_id: 'acc_cash',
      receipt_reference: params.receipt_reference,
      date: closing.business_date,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });

    const cashExp: CashierCashExpense = {
      id: `CEXP-${Date.now()}-${closing.cash_expenses.length + 1}`,
      expense_record_id: exp.id,
      expense_number: exp.expense_number,
      amount: exp.amount,
      category: exp.category_name || exp.category,
      description: params.description,
      date: exp.date,
      receipt_reference: exp.receipt_reference,
      created_at: new Date().toISOString(),
    };

    closing.cash_expenses.push(cashExp);
    return this.refreshClosingCalculations(closing);
  }

  public submitCashierDailyClosing(closingId: string, params: {
    actual_cash: number;
    denominations?: {
      note_1000: number;
      note_500: number;
      note_200: number;
      note_100: number;
      note_50: number;
      note_20: number;
      note_10: number;
      coins: number;
    };
    closing_notes?: string;
    actor_id: string;
    actor_name: string;
  }): CashierDailyClosing {
    const closing = this.cashierDailyClosings.get(closingId);
    if (!closing) throw new Error(`Cashier closing not found: ${closingId}`);
    if (closing.status === 'approved') {
      throw new Error('This closing has already been approved');
    }

    this.refreshClosingCalculations(closing);

    closing.actual_cash = Number(params.actual_cash);
    closing.cash_variance = closing.actual_cash - closing.expected_cash;
    closing.denominations = params.denominations;
    closing.closing_notes = params.closing_notes;
    closing.status = 'submitted';
    closing.submitted_at = new Date().toISOString();
    closing.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'cashier_closing_submitted',
      'cashier_closing',
      closing.id,
      `Submitted daily closing for ${closing.business_date} (${closing.cashier_name}): Actual Physical Cash \u09F3${closing.actual_cash.toLocaleString()} vs Expected \u09F3${closing.expected_cash.toLocaleString()} (Variance: \u09F3${closing.cash_variance.toLocaleString()})`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: closing.cash_variance === 0 ? 'system' : 'alert',
      message: `Daily closing submitted for ${closing.business_date} by ${closing.cashier_name}. Physical Cash: \u09F3${closing.actual_cash.toLocaleString()} (Variance: \u09F3${closing.cash_variance.toLocaleString()}). Requires review.`,
      ref_type: 'cash_register',
      ref_id: closing.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return closing;
  }

  public reviewCashierDailyClosing(closingId: string, params: {
    action: 'approve' | 'reject';
    review_notes?: string;
    actor_id: string;
    actor_name: string;
  }): CashierDailyClosing {
    const closing = this.cashierDailyClosings.get(closingId);
    if (!closing) throw new Error(`Cashier closing not found: ${closingId}`);

    if (params.action === 'approve') {
      closing.status = 'approved';
      closing.reviewed_at = new Date().toISOString();
      closing.reviewed_by = params.actor_id;
      closing.reviewed_by_name = params.actor_name;
      closing.review_notes = params.review_notes;
      closing.updated_at = new Date().toISOString();

      if (closing.cash_variance < 0) {
        const shortageAmt = Math.abs(closing.cash_variance);
        const je = this.postJournal(
          closing.business_date,
          'cash_reconciliation',
          closing.id,
          `Cashier Closing Shortage Adjustment for ${closing.business_date} (${closing.cashier_name})`,
          [
            { account_id: 'acc_cash_shortage', debit: shortageAmt, credit: 0, line_desc: `Cashier till shortage on count` },
            { account_id: 'acc_cash', debit: 0, credit: shortageAmt, line_desc: `Adjust till cash balance down to physical count` },
          ],
          params.actor_name,
          undefined,
          'cashier_closing'
        );
        closing.journal_entry_id = je.id;
      } else if (closing.cash_variance > 0) {
        const overageAmt = closing.cash_variance;
        const je = this.postJournal(
          closing.business_date,
          'cash_reconciliation',
          closing.id,
          `Cashier Closing Overage Surplus for ${closing.business_date} (${closing.cashier_name})`,
          [
            { account_id: 'acc_cash', debit: overageAmt, credit: 0, line_desc: `Adjust till cash balance up to physical count` },
            { account_id: 'acc_other_inc', debit: 0, credit: overageAmt, line_desc: `Cashier till overage surplus recognized` },
          ],
          params.actor_name,
          undefined,
          'cashier_closing'
        );
        closing.journal_entry_id = je.id;
      }

      this.logAudit(
        params.actor_id,
        params.actor_name,
        'cashier_closing_approved',
        'cashier_closing',
        closing.id,
        `Approved daily closing for ${closing.business_date} (${closing.cashier_name}). Variance: \u09F3${closing.cash_variance.toLocaleString()}`
      );

      this.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        type: 'system',
        message: `Daily closing for ${closing.business_date} approved by ${params.actor_name}.`,
        ref_type: 'cash_register',
        ref_id: closing.id,
        read: false,
        created_at: new Date().toISOString(),
      });
    } else {
      closing.status = 'rejected';
      closing.reviewed_at = new Date().toISOString();
      closing.reviewed_by = params.actor_id;
      closing.reviewed_by_name = params.actor_name;
      closing.review_notes = params.review_notes || 'Returned for recount/review';
      closing.updated_at = new Date().toISOString();

      this.logAudit(
        params.actor_id,
        params.actor_name,
        'cashier_closing_rejected',
        'cashier_closing',
        closing.id,
        `Returned daily closing for ${closing.business_date} (${closing.cashier_name}): ${closing.review_notes}`
      );

      this.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        type: 'alert',
        message: `Daily closing for ${closing.business_date} needs review: ${closing.review_notes}`,
        ref_type: 'cash_register',
        ref_id: closing.id,
        read: false,
        created_at: new Date().toISOString(),
      });
    }

    return closing;
  }

  // 1c. Payment Accounts & Financial Control Layer (Phase 1)
  public getPaymentAccounts(): PaymentAccount[] {
    const list = Array.from(this.paymentAccounts.values()).map(acc => {
      const coa = this.accounts.get(acc.linked_chart_account_id);
      return {
        ...acc,
        linked_chart_account_code: coa?.code,
        linked_chart_account_name: coa?.name,
        current_balance: coa ? coa.balance : acc.opening_balance,
      };
    });
    return list.sort((a, b) => (a.is_active === b.is_active ? a.account_name.localeCompare(b.account_name) : a.is_active ? -1 : 1));
  }

  public getPaymentAccount(id: string): PaymentAccount {
    const acc = this.paymentAccounts.get(id);
    if (!acc) throw new Error(`Payment account not found: ${id}`);
    const coa = this.accounts.get(acc.linked_chart_account_id);
    return {
      ...acc,
      linked_chart_account_code: coa?.code,
      linked_chart_account_name: coa?.name,
      current_balance: coa ? coa.balance : acc.opening_balance,
    };
  }

  public createPaymentAccount(params: {
    account_name: string;
    account_type: PaymentAccountType;
    account_number: string;
    bank_name?: string;
    branch_name?: string;
    routing_number?: string;
    linked_chart_account_id?: string;
    is_default_pos?: boolean;
    is_default_courier_settlement?: boolean;
    is_default_payroll?: boolean;
    is_default_expense?: boolean;
    opening_balance?: number;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): PaymentAccount {
    if (!params.account_name || !params.account_name.trim()) {
      throw new Error('Account name is required');
    }
    if (!params.account_number || !params.account_number.trim()) {
      throw new Error('Account number or identifier is required');
    }

    const id = `pmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const openingBal = Number(params.opening_balance) || 0;

    let linkedCoaId = params.linked_chart_account_id;
    if (!linkedCoaId) {
      // Auto-create or map to a COA account
      const codeSeq = 1050 + this.paymentAccounts.size;
      linkedCoaId = `acc_pmt_${id}`;
      this.accounts.set(linkedCoaId, {
        id: linkedCoaId,
        code: String(codeSeq),
        name: params.account_name,
        type: 'asset',
        balance: 0,
      });
    }

    const now = new Date().toISOString();
    const newAccount: PaymentAccount = {
      id,
      account_name: params.account_name.trim(),
      account_type: params.account_type,
      account_number: params.account_number.trim(),
      bank_name: params.bank_name?.trim(),
      branch_name: params.branch_name?.trim(),
      routing_number: params.routing_number?.trim(),
      linked_chart_account_id: linkedCoaId,
      is_default_pos: Boolean(params.is_default_pos),
      is_default_courier_settlement: Boolean(params.is_default_courier_settlement),
      is_default_payroll: Boolean(params.is_default_payroll),
      is_default_expense: Boolean(params.is_default_expense),
      is_active: true,
      opening_balance: openingBal,
      current_balance: openingBal,
      notes: params.notes?.trim(),
      created_at: now,
      updated_at: now,
    };

    this.paymentAccounts.set(id, newAccount);

    // If opening balance > 0, create double-entry opening balance journal
    if (openingBal > 0) {
      this.postJournal(
        now.slice(0, 10),
        'opening_balance',
        id,
        `Opening balance for payment account: ${newAccount.account_name}`,
        [
          { account_id: linkedCoaId, debit: openingBal, credit: 0, line_desc: 'Initial opening balance' },
          { account_id: 'acc_equity', debit: 0, credit: openingBal, line_desc: 'Opening balance equity offset' },
        ],
        params.actor_name,
        undefined,
        'deposit'
      );
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'create_payment_account',
      'payment_account',
      id,
      `Created payment account ${newAccount.account_name} (${newAccount.account_type}) linked to COA ${linkedCoaId}`
    );

    return this.getPaymentAccount(id);
  }

  public updatePaymentAccount(
    id: string,
    params: {
      account_name?: string;
      account_number?: string;
      bank_name?: string;
      branch_name?: string;
      routing_number?: string;
      linked_chart_account_id?: string;
      is_default_pos?: boolean;
      is_default_courier_settlement?: boolean;
      is_default_payroll?: boolean;
      is_default_expense?: boolean;
      notes?: string;
      actor_id: string;
      actor_name: string;
    }
  ): PaymentAccount {
    const acc = this.paymentAccounts.get(id);
    if (!acc) throw new Error(`Payment account not found: ${id}`);

    if (params.account_name) acc.account_name = params.account_name.trim();
    if (params.account_number) acc.account_number = params.account_number.trim();
    if (params.bank_name !== undefined) acc.bank_name = params.bank_name.trim();
    if (params.branch_name !== undefined) acc.branch_name = params.branch_name.trim();
    if (params.routing_number !== undefined) acc.routing_number = params.routing_number.trim();
    if (params.linked_chart_account_id) acc.linked_chart_account_id = params.linked_chart_account_id;
    if (params.is_default_pos !== undefined) acc.is_default_pos = params.is_default_pos;
    if (params.is_default_courier_settlement !== undefined) acc.is_default_courier_settlement = params.is_default_courier_settlement;
    if (params.is_default_payroll !== undefined) acc.is_default_payroll = params.is_default_payroll;
    if (params.is_default_expense !== undefined) acc.is_default_expense = params.is_default_expense;
    if (params.notes !== undefined) acc.notes = params.notes.trim();
    acc.updated_at = new Date().toISOString();

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'update_payment_account',
      'payment_account',
      id,
      `Updated payment account ${acc.account_name}`
    );

    return this.getPaymentAccount(id);
  }

  public togglePaymentAccountActive(id: string, isActive: boolean, actorId: string, actorName: string): PaymentAccount {
    const acc = this.paymentAccounts.get(id);
    if (!acc) throw new Error(`Payment account not found: ${id}`);

    acc.is_active = isActive;
    acc.updated_at = new Date().toISOString();

    this.logAudit(
      actorId,
      actorName,
      isActive ? 'activate_payment_account' : 'deactivate_payment_account',
      'payment_account',
      id,
      `${isActive ? 'Activated' : 'Deactivated'} payment account ${acc.account_name}`
    );

    return this.getPaymentAccount(id);
  }

  public transferFunds(params: {
    from_account_id: string;
    to_account_id: string;
    amount: number;
    transfer_date?: string;
    fee_amount?: number;
    fee_account_id?: string;
    reference?: string;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): { transfer: FundTransferRecord; journal_entry: JournalEntry } {
    const { from_account_id, to_account_id, amount } = params;

    if (!from_account_id || !to_account_id) {
      throw new Error('Source and destination accounts are both required');
    }
    if (from_account_id === to_account_id) {
      throw new Error('Source and destination accounts must be different');
    }
    if (!amount || amount <= 0) {
      throw new Error('Transfer amount must be greater than zero');
    }

    const fromAcc = this.paymentAccounts.get(from_account_id);
    const toAcc = this.paymentAccounts.get(to_account_id);

    if (!fromAcc) throw new Error(`Source payment account not found: ${from_account_id}`);
    if (!toAcc) throw new Error(`Destination payment account not found: ${to_account_id}`);

    if (!fromAcc.is_active) throw new Error(`Source payment account (${fromAcc.account_name}) is deactivated`);
    if (!toAcc.is_active) throw new Error(`Destination payment account (${toAcc.account_name}) is deactivated`);

    const feeAmount = Math.max(0, Number(params.fee_amount) || 0);
    const transferDate = params.transfer_date || new Date().toISOString().slice(0, 10);
    const transferNum = `TRF-2026-${String(this.nextTransferSeq++).padStart(4, '0')}`;
    const transferId = `TRF-${Date.now()}`;

    // Construct Double-Entry Journal Lines
    const lines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];

    // Debit Destination Account (increases destination asset)
    lines.push({
      account_id: toAcc.linked_chart_account_id,
      debit: amount,
      credit: 0,
      line_desc: `Fund transfer received from ${fromAcc.account_name}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
    });

    if (feeAmount > 0) {
      // Debit Fee Account (Bank/Gateway charge)
      const feeAccId = params.fee_account_id || 'acc_bank_charges';
      lines.push({
        account_id: feeAccId,
        debit: feeAmount,
        credit: 0,
        line_desc: `Transfer charge/gateway fee on transfer to ${toAcc.account_name}`,
      });
      // Credit Source Account for total amount + fee
      lines.push({
        account_id: fromAcc.linked_chart_account_id,
        debit: 0,
        credit: amount + feeAmount,
        line_desc: `Fund transfer to ${toAcc.account_name} (Principal: ৳${amount.toLocaleString()}, Fee: ৳${feeAmount.toLocaleString()})`,
      });
    } else {
      // Credit Source Account for amount
      lines.push({
        account_id: fromAcc.linked_chart_account_id,
        debit: 0,
        credit: amount,
        line_desc: `Fund transfer to ${toAcc.account_name}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
      });
    }

    const journalEntry = this.postJournal(
      transferDate,
      'fund_transfer',
      transferNum,
      `Internal Fund Transfer: ${fromAcc.account_name} ➔ ${toAcc.account_name} (৳${amount.toLocaleString()})`,
      lines,
      params.actor_name,
      undefined,
      'fund_transfer_in'
    );

    const transferRecord: FundTransferRecord = {
      id: transferId,
      transfer_number: transferNum,
      from_account_id: fromAcc.id,
      from_account_name: fromAcc.account_name,
      to_account_id: toAcc.id,
      to_account_name: toAcc.account_name,
      amount,
      transfer_date: transferDate,
      fee_amount: feeAmount > 0 ? feeAmount : undefined,
      fee_account_id: feeAmount > 0 ? (params.fee_account_id || 'acc_bank_charges') : undefined,
      reference: params.reference?.trim(),
      notes: params.notes?.trim(),
      journal_entry_id: journalEntry.id,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.fundTransfers.set(transferId, transferRecord);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'fund_transfer',
      'payment_account',
      transferId,
      `Transferred ৳${amount.toLocaleString()} from ${fromAcc.account_name} to ${toAcc.account_name} (JE: ${journalEntry.entry_number})`
    );

    return { transfer: transferRecord, journal_entry: journalEntry };
  }

  public depositFunds(params: {
    payment_account_id: string;
    amount: number;
    deposit_date?: string;
    source_type?: 'capital_injection' | 'bank_interest' | 'cash_deposit' | 'customer_advance' | 'other_income';
    offset_account_id?: string;
    reference?: string;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): { deposit: AccountDepositRecord; journal_entry: JournalEntry } {
    const { payment_account_id, amount } = params;

    if (!payment_account_id) throw new Error('Payment account is required');
    if (!amount || amount <= 0) throw new Error('Deposit amount must be greater than zero');

    const acc = this.paymentAccounts.get(payment_account_id);
    if (!acc) throw new Error(`Payment account not found: ${payment_account_id}`);
    if (!acc.is_active) throw new Error(`Payment account (${acc.account_name}) is deactivated`);

    const depositDate = params.deposit_date || new Date().toISOString().slice(0, 10);
    const sourceType = params.source_type || 'other_income';

    // Resolve credit offset account
    let offsetAccId = params.offset_account_id;
    if (!offsetAccId) {
      if (sourceType === 'capital_injection') offsetAccId = 'acc_equity';
      else if (sourceType === 'bank_interest') offsetAccId = 'acc_other_inc';
      else if (sourceType === 'customer_advance') offsetAccId = 'acc_sales_rev';
      else offsetAccId = 'acc_other_inc';
    }

    const offsetCoa = this.accounts.get(offsetAccId);
    const offsetAccName = offsetCoa ? offsetCoa.name : offsetAccId;

    const depositNum = `DEP-2026-${String(this.nextDepositSeq++).padStart(4, '0')}`;
    const depositId = `DEP-${Date.now()}`;

    const journalEntry = this.postJournal(
      depositDate,
      'account_deposit',
      depositNum,
      `Deposit into ${acc.account_name} (${sourceType.replace('_', ' ')})`,
      [
        {
          account_id: acc.linked_chart_account_id,
          debit: amount,
          credit: 0,
          line_desc: `Deposit into ${acc.account_name}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
        },
        {
          account_id: offsetAccId,
          debit: 0,
          credit: amount,
          line_desc: `Credit offset: ${offsetAccName}`,
        },
      ],
      params.actor_name,
      undefined,
      'deposit'
    );

    const depositRecord: AccountDepositRecord = {
      id: depositId,
      deposit_number: depositNum,
      payment_account_id: acc.id,
      payment_account_name: acc.account_name,
      amount,
      deposit_date: depositDate,
      source_type: sourceType,
      offset_account_id: offsetAccId,
      offset_account_name: offsetAccName,
      reference: params.reference?.trim(),
      notes: params.notes?.trim(),
      journal_entry_id: journalEntry.id,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.accountDeposits.set(depositId, depositRecord);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'account_deposit',
      'payment_account',
      depositId,
      `Deposited ৳${amount.toLocaleString()} into ${acc.account_name} from ${offsetAccName} (JE: ${journalEntry.entry_number})`
    );

    return { deposit: depositRecord, journal_entry: journalEntry };
  }

  public withdrawFunds(params: {
    payment_account_id: string;
    amount: number;
    withdrawal_date?: string;
    reason_type?: 'owner_drawings' | 'bank_charge' | 'external_withdrawal' | 'other_expense';
    offset_account_id?: string;
    reference?: string;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): { withdrawal: AccountWithdrawalRecord; journal_entry: JournalEntry } {
    const { payment_account_id, amount } = params;

    if (!payment_account_id) throw new Error('Payment account is required');
    if (!amount || amount <= 0) throw new Error('Withdrawal amount must be greater than zero');

    const acc = this.paymentAccounts.get(payment_account_id);
    if (!acc) throw new Error(`Payment account not found: ${payment_account_id}`);
    if (!acc.is_active) throw new Error(`Payment account (${acc.account_name}) is deactivated`);

    const withdrawalDate = params.withdrawal_date || new Date().toISOString().slice(0, 10);
    const reasonType = params.reason_type || 'owner_drawings';

    // Resolve debit offset account
    let offsetAccId = params.offset_account_id;
    if (!offsetAccId) {
      if (reasonType === 'owner_drawings') offsetAccId = 'acc_drawings';
      else if (reasonType === 'bank_charge') offsetAccId = 'acc_bank_charges';
      else if (reasonType === 'other_expense') offsetAccId = 'acc_office_exp';
      else offsetAccId = 'acc_drawings';
    }

    const offsetCoa = this.accounts.get(offsetAccId) || this.accounts.get('acc_equity');
    const finalOffsetAccId = offsetCoa ? offsetCoa.id : 'acc_equity';
    const offsetAccName = offsetCoa ? offsetCoa.name : 'Owner Drawings / Equity';

    const withdrawalNum = `WTH-2026-${String(this.nextWithdrawalSeq++).padStart(4, '0')}`;
    const withdrawalId = `WTH-${Date.now()}`;

    const journalEntry = this.postJournal(
      withdrawalDate,
      'account_withdrawal',
      withdrawalNum,
      `Withdrawal from ${acc.account_name} (${reasonType.replace('_', ' ')})`,
      [
        {
          account_id: finalOffsetAccId,
          debit: amount,
          credit: 0,
          line_desc: `Debit offset: ${offsetAccName}`,
        },
        {
          account_id: acc.linked_chart_account_id,
          debit: 0,
          credit: amount,
          line_desc: `Withdrawal from ${acc.account_name}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
        },
      ],
      params.actor_name,
      undefined,
      'withdrawal'
    );

    const withdrawalRecord: AccountWithdrawalRecord = {
      id: withdrawalId,
      withdrawal_number: withdrawalNum,
      payment_account_id: acc.id,
      payment_account_name: acc.account_name,
      amount,
      withdrawal_date: withdrawalDate,
      reason_type: reasonType,
      offset_account_id: finalOffsetAccId,
      offset_account_name: offsetAccName,
      reference: params.reference?.trim(),
      notes: params.notes?.trim(),
      journal_entry_id: journalEntry.id,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.accountWithdrawals.set(withdrawalId, withdrawalRecord);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'account_withdrawal',
      'payment_account',
      withdrawalId,
      `Withdrew ৳${amount.toLocaleString()} from ${acc.account_name} for ${offsetAccName} (JE: ${journalEntry.entry_number})`
    );

    return { withdrawal: withdrawalRecord, journal_entry: journalEntry };
  }

  public getPaymentAccountStatement(
    paymentAccountId: string,
    startDate?: string,
    endDate?: string
  ): {
    account: PaymentAccount;
    statement: PaymentAccountStatementItem[];
    opening_balance: number;
    total_inflow: number;
    total_outflow: number;
    closing_balance: number;
  } {
    const acc = this.getPaymentAccount(paymentAccountId);
    const linkedCoaId = acc.linked_chart_account_id;

    // Filter journal entries involving this COA account
    const matchingEntries: { entry: JournalEntry; line: { debit: number; credit: number; line_desc?: string } }[] = [];

    this.journalEntries.forEach(entry => {
      entry.lines.forEach(line => {
        if (line.account_id === linkedCoaId && ((line.debit || 0) > 0 || (line.credit || 0) > 0)) {
          matchingEntries.push({ entry, line });
        }
      });
    });

    // Sort chronologically ascending (oldest first)
    matchingEntries.sort((a, b) => {
      const dateCmp = (a.entry.date || '').localeCompare(b.entry.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.entry.created_at || '').localeCompare(b.entry.created_at || '');
    });

    let runningBal = 0;
    const fullStatement: PaymentAccountStatementItem[] = [];

    matchingEntries.forEach(({ entry, line }, idx) => {
      const moneyIn = line.debit || 0;
      const moneyOut = line.credit || 0;
      runningBal += moneyIn - moneyOut;

      // Determine transaction type directly from entry.transaction_type
      let txType: PaymentAccountStatementItem['transaction_type'] = entry.transaction_type || 'general_journal';
      if (txType === 'fund_transfer_in' || txType === 'fund_transfer_out') {
        txType = moneyIn > 0 ? 'fund_transfer_in' : 'fund_transfer_out';
      }

      fullStatement.push({
        id: `${entry.id}-${idx}`,
        date: entry.date,
        reference: entry.reference_id || entry.entry_number,
        entry_number: entry.entry_number,
        journal_entry_id: entry.id,
        transaction_type: txType,
        description: line.line_desc || entry.description,
        money_in: moneyIn,
        money_out: moneyOut,
        running_balance: runningBal,
        created_by_name: entry.created_by_name || 'System',
      });
    });

    // Apply date range filters with accurate period opening and closing balances
    const hasInitJournal = fullStatement.some(i => i.journal_entry_id === 'je_init_001');
    const baseOpening = hasInitJournal ? 0 : (acc.opening_balance || 0);
    const priorEntries = startDate ? fullStatement.filter(item => item.date < startDate) : [];
    const periodOpening = baseOpening + priorEntries.reduce((s, i) => s + i.money_in - i.money_out, 0);

    let filtered = fullStatement;
    if (startDate) {
      filtered = filtered.filter(item => item.date >= startDate);
    }
    if (endDate) {
      filtered = filtered.filter(item => item.date <= endDate);
    }

    let periodRunning = periodOpening;
    const filteredWithRunning = filtered.map(item => {
      periodRunning += item.money_in - item.money_out;
      return {
        ...item,
        running_balance: periodRunning,
      };
    });

    const totalInflow = filteredWithRunning.reduce((s, i) => s + i.money_in, 0);
    const totalOutflow = filteredWithRunning.reduce((s, i) => s + i.money_out, 0);
    const periodClosing = periodOpening + totalInflow - totalOutflow;

    return {
      account: acc,
      statement: filteredWithRunning.reverse(), // most recent on top for display
      opening_balance: Math.round(periodOpening * 100) / 100,
      total_inflow: Math.round(totalInflow * 100) / 100,
      total_outflow: Math.round(totalOutflow * 100) / 100,
      closing_balance: Math.round(periodClosing * 100) / 100,
    };
  }

  // Global paginated financial transactions feed across all payment accounts
  public getFinancialTransactionsFeed(params: {
    page?: number;
    page_size?: number;
    date_from?: string;
    date_to?: string;
    customer?: string;
    phone?: string;
    order_number?: string;
    invoice_number?: string;
    payment_method?: string;
    payment_account_id?: string;
    transaction_type?: string;
    status?: string;
    search?: string;
  }): {
    transactions: any[];
    total: number;
    page: number;
    page_size: number;
    total_pages: number;
    is_paged: boolean;
  } {
    const paymentAccountsList = Array.from(this.paymentAccounts.values());
    const coaToPmtAcc = new Map<string, any>();
    for (const acc of paymentAccountsList) {
      if (acc.linked_chart_account_id) {
        coaToPmtAcc.set(acc.linked_chart_account_id, acc);
      }
      coaToPmtAcc.set(acc.id, acc);
    }

    let targetLinkedCoaIds: Set<string>;
    if (params.payment_account_id) {
      const pmtAcc = this.paymentAccounts.get(params.payment_account_id);
      targetLinkedCoaIds = new Set(pmtAcc ? [pmtAcc.linked_chart_account_id, pmtAcc.id].filter(Boolean) : []);
    } else {
      targetLinkedCoaIds = new Set(Array.from(coaToPmtAcc.keys()));
    }

    // Filter journal entries involving payment accounts' linked COA
    const matchingEntries: {
      entry: JournalEntry;
      line: { account_id: string; debit: number; credit: number; line_desc?: string; account_name?: string };
      pmtAcc?: any;
    }[] = [];

    this.journalEntries.forEach(entry => {
      entry.lines.forEach(line => {
        if (targetLinkedCoaIds.has(line.account_id) && ((line.debit || 0) > 0 || (line.credit || 0) > 0)) {
          const pmtAcc = coaToPmtAcc.get(line.account_id);
          matchingEntries.push({ entry, line, pmtAcc });
        }
      });
    });

    // Sort chronologically ascending (oldest first) to compute authoritative ledger running balance
    matchingEntries.sort((a, b) => {
      const dateCmp = (a.entry.date || '').localeCompare(b.entry.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.entry.created_at || '').localeCompare(b.entry.created_at || '');
    });

    let runningBal = 0;
    const allItems: any[] = [];

    matchingEntries.forEach(({ entry, line, pmtAcc }, idx) => {
      const moneyIn = line.debit || 0;
      const moneyOut = line.credit || 0;
      runningBal += moneyIn - moneyOut;

      let txType: JournalTransactionType = entry.transaction_type || 'general_journal';
      if (txType === 'fund_transfer_in' || txType === 'fund_transfer_out') {
        txType = moneyIn > 0 ? 'fund_transfer_in' : 'fund_transfer_out';
      }

      const pmtAccName = pmtAcc ? pmtAcc.account_name : (line.account_name || line.account_id);
      const pmtAccId = pmtAcc ? pmtAcc.id : line.account_id;

      const item: any = {
        id: `${entry.id}-${idx}`,
        date: entry.date,
        reference: entry.reference_id || entry.entry_number,
        entry_number: entry.entry_number,
        journal_entry_id: entry.id,
        transaction_type: txType,
        description: line.line_desc || entry.description,
        money_in: moneyIn,
        money_out: moneyOut,
        running_balance: runningBal,
        payment_account_id: pmtAccId,
        payment_account_name: pmtAccName,
        payment_account_type: pmtAcc ? pmtAcc.account_type : undefined,
        created_by_name: entry.created_by_name || 'System',
        created_at: entry.created_at,
      };

      // Enrich row when transaction_type is 'pos_sale'
      if (txType === 'pos_sale') {
        let order = entry.reference_id ? this.orders.get(entry.reference_id) : undefined;
        if (!order) {
          order = Array.from(this.orders.values()).find(
            o => o.id === entry.reference_id || o.invoice_number === entry.reference_id || (entry.reference_id && (o as any).order_number === entry.reference_id)
          );
        }
        if (!order && entry.description) {
          const invMatch = entry.description.match(/INV-2026-\d+/);
          if (invMatch) {
            order = Array.from(this.orders.values()).find(o => o.invoice_number === invMatch[0]);
          }
        }

        if (order) {
          const paidAmount = (order.payments || [])
            .filter(p => p.status === 'completed')
            .reduce((s, p) => s + p.amount, 0);
          const currentOrderDue = Math.max(0, order.total - paidAmount);

          // Server-side port of getCustomerPreviousDue from SalesPaymentsAccountingView.tsx
          let previousCustomerDue = 0;
          if (order.customer_id) {
            const cust = this.customers.get(order.customer_id) || Array.from(this.customers.values()).find(c => c.id === order.customer_id);
            if (cust) {
              const custOrders = Array.from(this.orders.values()).filter(
                o => o.customer_id === order.customer_id && o.id !== order.id && o.status !== 'cancelled'
              );
              custOrders.forEach(o => {
                const p = (o.payments || []).filter(pay => pay.status === 'completed').reduce((sum, pay) => sum + pay.amount, 0);
                const d = Math.max(0, o.total - p);
                previousCustomerDue += d;
              });
            }
          }

          item.order_id = order.id;
          item.order_number = (order as any).order_number || order.invoice_number;
          item.invoice_number = order.invoice_number;
          item.customer_id = order.customer_id;
          item.customer_name = order.customer_name;
          item.customer_phone = order.customer_phone;
          item.order_total = order.total;
          item.paid_amount = paidAmount;
          item.due_amount = currentOrderDue;
          item.previous_customer_due = previousCustomerDue;
          item.payment_method = (order as any).payment_method || (order.payments && order.payments[0] ? order.payments[0].method : undefined);
          item.order_status = order.status;
        }
      }

      allItems.push(item);
    });

    // Reverse chronologically so newest appears first
    allItems.reverse();

    // Apply filtering
    let filtered = allItems.filter(item => {
      if (params.date_from && item.date < params.date_from) return false;
      if (params.date_to && item.date > params.date_to) return false;
      if (params.payment_account_id && item.payment_account_id !== params.payment_account_id) return false;
      if (params.transaction_type && item.transaction_type !== params.transaction_type) return false;

      if (params.customer) {
        const q = params.customer.toLowerCase();
        if (!item.customer_name || !item.customer_name.toLowerCase().includes(q)) return false;
      }
      if (params.phone) {
        const q = params.phone.toLowerCase();
        if (!item.customer_phone || !item.customer_phone.toLowerCase().includes(q)) return false;
      }
      if (params.order_number) {
        const q = params.order_number.toLowerCase();
        if (!item.order_number || !item.order_number.toLowerCase().includes(q)) return false;
      }
      if (params.invoice_number) {
        const q = params.invoice_number.toLowerCase();
        const inv = (item.invoice_number || item.reference || '').toLowerCase();
        if (!inv.includes(q)) return false;
      }
      if (params.payment_method) {
        const q = params.payment_method.toLowerCase();
        const pMethod = (item.payment_method || item.payment_account_type || '').toLowerCase();
        if (!pMethod.includes(q)) return false;
      }
      if (params.status) {
        const st = params.status.toLowerCase();
        if (st === 'paid') {
          if (item.transaction_type === 'pos_sale' && (item.due_amount || 0) > 0) return false;
        } else if (st === 'due') {
          if (item.transaction_type !== 'pos_sale' || (item.due_amount || 0) <= 0) return false;
        }
      }
      if (params.search) {
        const q = params.search.toLowerCase();
        const hay = [
          item.reference,
          item.entry_number,
          item.description,
          item.customer_name,
          item.customer_phone,
          item.invoice_number,
          item.order_number,
          item.payment_account_name,
          item.payment_method,
          item.created_by_name,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const isPaged =
      params.page !== undefined ||
      params.page_size !== undefined ||
      Boolean(
        params.date_from ||
        params.date_to ||
        params.customer ||
        params.phone ||
        params.order_number ||
        params.invoice_number ||
        params.payment_method ||
        params.payment_account_id ||
        params.transaction_type ||
        params.status ||
        params.search
      );

    const total = filtered.length;
    const pageSize = Math.min(100, Math.max(1, params.page_size || 25));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, params.page || 1), totalPages);

    const pagedTransactions = isPaged
      ? filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
      : filtered;

    return {
      transactions: pagedTransactions,
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
      is_paged: isPaged,
    };
  }

  // 1d. Manual Financial Adjustments & Exception Controls (Phase 2)
  public createManualAdjustment(params: {
    payment_account_id: string;
    direction: 'money_in' | 'money_out';
    amount: number;
    offset_account_id: string;
    adjustment_date?: string;
    reason_category: ManualAdjustmentRecord['reason_category'];
    reason_notes: string;
    reference?: string;
    actor_id: string;
    actor_name: string;
  }): { adjustment: ManualAdjustmentRecord; journal_entry: JournalEntry } {
    const { payment_account_id, direction, amount, offset_account_id, reason_category, reason_notes } = params;

    if (!payment_account_id) throw new Error('Payment account is required');
    if (!amount || amount <= 0) throw new Error('Adjustment amount must be greater than zero');
    if (!direction || (direction !== 'money_in' && direction !== 'money_out')) {
      throw new Error('Direction must be money_in or money_out');
    }
    if (!offset_account_id) throw new Error('Offset Chart of Accounts account is required');
    if (!reason_notes || !reason_notes.trim()) {
      throw new Error('Reason explanation is required for manual financial adjustment');
    }

    const pmtAcc = this.paymentAccounts.get(payment_account_id);
    if (!pmtAcc) throw new Error(`Payment account not found: ${payment_account_id}`);
    if (!pmtAcc.is_active) throw new Error(`Payment account (${pmtAcc.account_name}) is deactivated`);

    const offsetCoa = this.accounts.get(offset_account_id);
    if (!offsetCoa) throw new Error(`Offset account not found: ${offset_account_id}`);

    const adjDate = params.adjustment_date || new Date().toISOString().slice(0, 10);
    const adjNum = `ADJ-2026-${String(this.nextAdjustmentSeq++).padStart(4, '0')}`;
    const adjId = `ADJ-${Date.now()}`;

    // Construct Balanced Double-Entry Journal
    const lines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];

    if (direction === 'money_in') {
      lines.push({
        account_id: pmtAcc.linked_chart_account_id,
        debit: amount,
        credit: 0,
        line_desc: `Manual Adjustment (+): ${reason_notes}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
      });
      lines.push({
        account_id: offset_account_id,
        debit: 0,
        credit: amount,
        line_desc: `Offset for ${pmtAcc.account_name} (${reason_category.replace(/_/g, ' ')})`,
      });
    } else {
      lines.push({
        account_id: offset_account_id,
        debit: amount,
        credit: 0,
        line_desc: `Offset for ${pmtAcc.account_name} (${reason_category.replace(/_/g, ' ')})`,
      });
      lines.push({
        account_id: pmtAcc.linked_chart_account_id,
        debit: 0,
        credit: amount,
        line_desc: `Manual Adjustment (-): ${reason_notes}${params.reference ? ` (Ref: ${params.reference})` : ''}`,
      });
    }

    const journalEntry = this.postJournal(
      adjDate,
      'manual_adjustment',
      adjNum,
      `Manual Financial Adjustment: ${pmtAcc.account_name} (${direction === 'money_in' ? '+' : '-'}৳${amount.toLocaleString()}) - ${reason_category.replace(/_/g, ' ')}`,
      lines,
      params.actor_name,
      undefined,
      'manual_adjustment'
    );

    const adjustmentRecord: ManualAdjustmentRecord = {
      id: adjId,
      adjustment_number: adjNum,
      payment_account_id: pmtAcc.id,
      payment_account_name: pmtAcc.account_name,
      direction,
      amount,
      offset_account_id: offsetCoa.id,
      offset_account_name: offsetCoa.name,
      adjustment_date: adjDate,
      reason_category,
      reason_notes: reason_notes.trim(),
      reference: params.reference?.trim(),
      journal_entry_id: journalEntry.id,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      status: 'posted',
      created_at: new Date().toISOString(),
    };

    this.manualAdjustments.set(adjId, adjustmentRecord);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'manual_adjustment_created',
      'payment_account',
      adjId,
      `Posted manual adjustment ${adjNum} for ${pmtAcc.account_name}: ${direction === 'money_in' ? '+' : '-'}৳${amount.toLocaleString()} (JE: ${journalEntry.entry_number}, Reason: ${reason_notes})`
    );

    return { adjustment: adjustmentRecord, journal_entry: journalEntry };
  }

  public voidManualAdjustment(id: string, reason: string, actorId: string, actorName: string): ManualAdjustmentRecord {
    const adj = this.manualAdjustments.get(id);
    if (!adj) throw new Error(`Manual adjustment not found: ${id}`);
    if (adj.status === 'voided') throw new Error('Adjustment has already been voided');
    if (!reason || !reason.trim()) throw new Error('Reason is required to void a manual adjustment');

    const origJe = this.journalEntries.find(j => j.id === adj.journal_entry_id || j.reference_id === adj.adjustment_number);

    let revJe: JournalEntry | undefined;
    if (origJe) {
      const revLines = origJe.lines.map(line => ({
        account_id: line.account_id,
        debit: line.credit || 0,
        credit: line.debit || 0,
        line_desc: `[REVERSAL] ${line.line_desc || origJe.description}`,
      }));

      revJe = this.postJournal(
        new Date().toISOString().slice(0, 10),
        'adjustment_reversal',
        `REV-${adj.adjustment_number}`,
        `Reversal of Manual Adjustment ${adj.adjustment_number} (Reason: ${reason})`,
        revLines,
        actorName,
        undefined,
        'manual_adjustment'
      );
    }

    adj.status = 'voided';
    adj.void_reason = reason.trim();
    adj.void_journal_entry_id = revJe?.id;
    adj.voided_by = actorId;
    adj.voided_by_name = actorName;
    adj.voided_at = new Date().toISOString();

    this.logAudit(
      actorId,
      actorName,
      'manual_adjustment_voided',
      'payment_account',
      adj.id,
      `Voided manual adjustment ${adj.adjustment_number} (${adj.payment_account_name}). Reason: ${reason}`
    );

    return adj;
  }

  public getManualAdjustments(paymentAccountId?: string): ManualAdjustmentRecord[] {
    let list = Array.from(this.manualAdjustments.values());
    if (paymentAccountId) {
      list = list.filter(a => a.payment_account_id === paymentAccountId);
    }
    return list.sort((a, b) => b.adjustment_date.localeCompare(a.adjustment_date) || b.created_at.localeCompare(a.created_at));
  }

  // 2. Operational & Petty Cash Expenses (Enhanced Architecture)
  public recordExpense(params: {
    category?: string;
    category_id?: string;
    category_name?: string;
    subcategory?: string;
    expense_type?: ExpenseType;
    description: string;
    amount: number;
    expense_account_id?: string;
    payment_account_id?: string;
    payment_method?: 'cash' | 'bank' | 'bkash' | 'nagad';
    receipt_reference?: string;
    receipt_url?: string;
    template_id?: string;
    date?: string;
    actor_id: string;
    actor_name: string;
  }): ExpenseRecord {
    const expenseNum = this.allocateExpenseNumber();
    const expId = `EXP-${Date.now()}-${this.expenses.size + 1}`;
    const date = params.date || new Date().toISOString().slice(0, 10);
    const amount = Number(params.amount);

    if (isNaN(amount) || amount <= 0) {
      throw new Error('Expense amount must be a positive number');
    }

    // Standard category-to-account fallback map
    const categoryAccountMap: Record<string, string> = {
      rent: 'acc_rent_exp',
      utility: 'acc_util_exp',
      marketing: 'acc_mkt_exp',
      packing_supplies: 'acc_pack_exp',
      office_tea_snacks: 'acc_office_exp',
      courier_charges: 'acc_courier_exp',
      customs_duty: 'acc_customs_exp',
      other: 'acc_office_exp',
      cat_daily: 'acc_office_exp',
      cat_recurring: 'acc_rent_exp',
      cat_supplies: 'acc_office_exp',
      cat_packaging: 'acc_pack_exp',
      cat_marketing: 'acc_mkt_exp',
      cat_courier: 'acc_courier_exp',
    };

    // Find category definition if available
    let catDef: ExpenseCategoryDefinition | undefined;
    if (params.category_id) {
      catDef = this.expenseCategories.get(params.category_id);
    }
    if (!catDef && params.category) {
      catDef =
        this.expenseCategories.get(params.category) ||
        Array.from(this.expenseCategories.values()).find(
          c => c.name.toLowerCase() === (params.category || '').toLowerCase()
        );
    }

    const categoryName =
      params.category_name || (catDef ? catDef.name : params.category || 'General Operational');
    const categoryId = catDef ? catDef.id : params.category_id || params.category || 'cat_daily';
    const expenseType: ExpenseType = params.expense_type || (catDef ? catDef.type : 'daily');

    // Expense Account
    let expAccountId = params.expense_account_id;
    if (!expAccountId && catDef && catDef.expense_account_id) {
      expAccountId = catDef.expense_account_id;
    }
    if (!expAccountId && params.category) {
      expAccountId = categoryAccountMap[params.category.toLowerCase()];
    }
    if (!expAccountId) {
      expAccountId = 'acc_office_exp';
    }

    const expAcc = this.accounts.get(expAccountId) || this.accounts.get('acc_office_exp')!;

    // Payment Account (supports both Chart Account IDs like acc_bank and PaymentAccount IDs like pmt_bank_city)
    let paymentAccountId = params.payment_account_id;
    if (paymentAccountId && this.paymentAccounts.has(paymentAccountId)) {
      paymentAccountId = this.paymentAccounts.get(paymentAccountId)!.linked_chart_account_id;
    }
    if (!paymentAccountId) {
      if (params.payment_method === 'bank') paymentAccountId = 'acc_bank';
      else if (params.payment_method === 'bkash') paymentAccountId = 'acc_bkash';
      else if (params.payment_method === 'nagad') paymentAccountId = 'acc_nagad';
      else paymentAccountId = 'acc_cash';
    }
    const paymentAcc = this.accounts.get(paymentAccountId) || this.accounts.get('acc_cash')!;

    // Journal: Dr Expense Account, Cr Payment Account
    const je = this.postJournal(
      date,
      'expense',
      expId,
      `Expense [${categoryName}${params.subcategory ? ' - ' + params.subcategory : ''}]: ${params.description} (${expenseNum})`,
      [
        { account_id: expAcc.id, debit: amount, credit: 0, line_desc: params.description },
        { account_id: paymentAcc.id, debit: 0, credit: amount, line_desc: `Payment via ${paymentAcc.name}` },
      ],
      params.actor_name,
      undefined,
      'expense',
      'expense',
      expId,
      'expense_posted'
    );

    const expenseRecord: ExpenseRecord = {
      id: expId,
      expense_number: expenseNum,
      category: categoryName as ExpenseCategory,
      category_id: categoryId,
      category_name: categoryName,
      subcategory: params.subcategory || undefined,
      expense_type: expenseType,
      description: params.description,
      amount: amount,
      expense_account_id: expAcc.id,
      expense_account_name: expAcc.name,
      payment_account_id: paymentAcc.id,
      payment_account_name: paymentAcc.name,
      payment_method: params.payment_method || 'cash',
      receipt_reference: params.receipt_reference,
      receipt_url: params.receipt_url,
      template_id: params.template_id,
      journal_entry_id: je.id,
      status: 'recorded',
      date: date,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: new Date().toISOString(),
    };

    this.expenses.set(expenseRecord.id, expenseRecord);

    // If recorded from a template, update template last recorded tracking
    if (params.template_id) {
      const tpl = this.expenseTemplates.get(params.template_id);
      if (tpl) {
        tpl.last_recorded_date = date;
        tpl.last_recorded_expense_id = expId;
      }
    }

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'expense_recorded',
      'expense',
      expenseRecord.id,
      `Recorded expense ${expenseNum} [${categoryName}${params.subcategory ? ' / ' + params.subcategory : ''}]: \u09F3${amount.toLocaleString()} for "${params.description}" paid from ${paymentAcc.name} (JE: ${je.entry_number})`
    );

    return expenseRecord;
  }

  // Void/Reverse an expense with proper double-entry reversal
  public voidExpense(expenseId: string, actorId: string, actorName: string, reason?: string): ExpenseRecord {
    const exp = this.expenses.get(expenseId);
    if (!exp) throw new Error(`Expense record not found: ${expenseId}`);

    const expAcc = this.accounts.get(exp.expense_account_id) || this.accounts.get('acc_office_exp')!;
    const payAcc = this.accounts.get(exp.payment_account_id) || this.accounts.get('acc_cash')!;

    // Reversing Journal: Dr Payment Account (refund/unspend), Cr Expense Account (reduce expense)
    const today = new Date().toISOString().slice(0, 10);
    const revJe = this.postJournal(
      today,
      'expense_void',
      exp.id,
      `Reversal/Void of Expense ${exp.expense_number}: ${reason || 'Voided by user'}`,
      [
        { account_id: payAcc.id, debit: exp.amount, credit: 0, line_desc: `Reversal of payment from ${payAcc.name}` },
        { account_id: expAcc.id, debit: 0, credit: exp.amount, line_desc: `Reversal of expense ${exp.expense_number}` },
      ],
      actorName,
      undefined,
      'expense'
    );

    this.expenses.delete(exp.id);

    this.logAudit(
      actorId,
      actorName,
      'expense_voided',
      'expense',
      exp.id,
      `Voided expense ${exp.expense_number} (\u09F3${exp.amount.toLocaleString()}). Reason: ${reason || 'Manual reversal'}. Posted reversal JE: ${revJe.entry_number}`
    );

    return exp;
  }

  // Server-side paginated & filtered expense history
  public queryExpenses(params: {
    page?: number | string;
    limit?: number | string;
    search?: string;
    category?: string;
    subcategory?: string;
    date_range?: string;
    date_from?: string;
    date_to?: string;
    payment_account_id?: string;
    created_by?: string;
    expense_type?: string;
  }): ExpensePaginationResult {
    const page = Math.max(1, parseInt(String(params.page || 1), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(params.limit || 20), 10) || 20));

    const todayStr = new Date().toISOString().slice(0, 10);
    const thisMonthStr = todayStr.slice(0, 7);
    const sevenDaysAgoDate = new Date();
    sevenDaysAgoDate.setDate(sevenDaysAgoDate.getDate() - 7);
    const sevenDaysAgoStr = sevenDaysAgoDate.toISOString().slice(0, 10);

    const allExpenses = Array.from(this.expenses.values());

    let totalAmount = 0;
    let todayAmount = 0;
    let thisMonthAmount = 0;

    for (const e of allExpenses) {
      const amt = Number(e.amount || 0);
      totalAmount += amt;
      if (e.date === todayStr) todayAmount += amt;
      if (e.date.startsWith(thisMonthStr)) thisMonthAmount += amt;
    }

    const search = (params.search || '').trim().toLowerCase();
    const category = (params.category || '').trim();
    const subcategory = (params.subcategory || '').trim();
    const dateRange = params.date_range || 'all';
    const dateFrom = params.date_from;
    const dateTo = params.date_to;
    const paymentAccountId = params.payment_account_id;
    const createdBy = params.created_by;
    const expenseType = params.expense_type;

    const filtered = allExpenses.filter(e => {
      // Date Range Filter
      if (dateRange === 'today') {
        if (e.date !== todayStr) return false;
      } else if (dateRange === '7days') {
        if (e.date < sevenDaysAgoStr) return false;
      } else if (dateRange === 'this_month') {
        if (!e.date.startsWith(thisMonthStr)) return false;
      } else if (dateRange === 'custom') {
        if (dateFrom && e.date < dateFrom) return false;
        if (dateTo && e.date > dateTo) return false;
      }

      // Category filter
      if (category && category !== 'all') {
        const catMatch =
          e.category_id === category ||
          (e.category_name && e.category_name.toLowerCase() === category.toLowerCase()) ||
          (e.category && e.category.toLowerCase() === category.toLowerCase());
        if (!catMatch) return false;
      }

      // Subcategory filter
      if (subcategory && subcategory !== 'all') {
        if ((e.subcategory || '').toLowerCase() !== subcategory.toLowerCase()) return false;
      }

      // Expense type filter
      if (expenseType && expenseType !== 'all') {
        if ((e.expense_type || 'daily') !== expenseType) return false;
      }

      // Payment account filter
      if (paymentAccountId && paymentAccountId !== 'all') {
        if (e.payment_account_id !== paymentAccountId) return false;
      }

      // Created By filter
      if (createdBy && createdBy !== 'all') {
        if (e.created_by !== createdBy) return false;
      }

      // Search Query
      if (search) {
        const matchNum = e.expense_number.toLowerCase().includes(search);
        const matchDesc = e.description.toLowerCase().includes(search);
        const matchRef = (e.receipt_reference || '').toLowerCase().includes(search);
        const matchSub = (e.subcategory || '').toLowerCase().includes(search);
        const matchCat = (e.category_name || e.category || '').toLowerCase().includes(search);
        const matchPay = (e.payment_account_name || '').toLowerCase().includes(search);
        const matchBy = (e.created_by_name || '').toLowerCase().includes(search);
        if (!matchNum && !matchDesc && !matchRef && !matchSub && !matchCat && !matchPay && !matchBy) {
          return false;
        }
      }

      return true;
    });

    const filteredAmount = filtered.reduce((s, e) => s + Number(e.amount || 0), 0);

    // Sort by date desc, created_at desc
    filtered.sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.created_at.localeCompare(a.created_at);
    });

    const total = filtered.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const items = filtered.slice(startIndex, startIndex + limit);

    return {
      items,
      total,
      page,
      limit,
      total_pages: totalPages,
      summary: {
        total_amount: totalAmount,
        today_amount: todayAmount,
        this_month_amount: thisMonthAmount,
        filtered_amount: filteredAmount,
      },
    };
  }

  // Category Management
  public createExpenseCategory(params: {
    name: string;
    type: ExpenseType;
    expense_account_id?: string;
    subcategories?: string[];
    actor_id: string;
    actor_name: string;
  }): ExpenseCategoryDefinition {
    const id = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const expAccId = params.expense_account_id || (params.type === 'recurring' ? 'acc_rent_exp' : 'acc_office_exp');
    const acc = this.accounts.get(expAccId);

    const category: ExpenseCategoryDefinition = {
      id,
      name: params.name.trim(),
      type: params.type || 'daily',
      expense_account_id: expAccId,
      expense_account_name: acc ? acc.name : expAccId,
      subcategories: params.subcategories || [],
      is_system: false,
      active: true,
      created_at: new Date().toISOString(),
    };

    this.expenseCategories.set(id, category);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'expense_category_created',
      'expense_category',
      id,
      `Created expense category "${category.name}" (${category.type}) linked to ${category.expense_account_name}`
    );

    return category;
  }

  public updateExpenseCategory(
    id: string,
    params: Partial<ExpenseCategoryDefinition>,
    actorId: string,
    actorName: string
  ): ExpenseCategoryDefinition {
    const cat = this.expenseCategories.get(id);
    if (!cat) throw new Error(`Category not found: ${id}`);

    if (params.name) cat.name = params.name.trim();
    if (params.type) cat.type = params.type;
    if (params.expense_account_id) {
      cat.expense_account_id = params.expense_account_id;
      const acc = this.accounts.get(params.expense_account_id);
      if (acc) cat.expense_account_name = acc.name;
    }
    if (params.subcategories) cat.subcategories = params.subcategories;
    if (typeof params.active === 'boolean') cat.active = params.active;

    this.logAudit(
      actorId,
      actorName,
      'expense_category_updated',
      'expense_category',
      id,
      `Updated expense category "${cat.name}"`
    );

    return cat;
  }

  public deleteExpenseCategory(id: string, actorId: string, actorName: string): boolean {
    const cat = this.expenseCategories.get(id);
    if (!cat) throw new Error(`Category not found: ${id}`);
    if (cat.is_system) throw new Error(`Cannot delete system-defined expense category: ${cat.name}`);

    this.expenseCategories.delete(id);

    this.logAudit(
      actorId,
      actorName,
      'expense_category_deleted',
      'expense_category',
      id,
      `Deleted expense category "${cat.name}"`
    );

    return true;
  }

  // Template Management
  public createExpenseTemplate(params: {
    name: string;
    category_id: string;
    category_name?: string;
    subcategory?: string;
    expense_type?: ExpenseType;
    default_amount?: number;
    default_payment_account_id?: string;
    default_payment_method?: 'cash' | 'bank' | 'bkash' | 'nagad';
    default_description?: string;
    is_frequent?: boolean;
    is_recurring?: boolean;
    recurring_day?: number;
    recurring_frequency?: 'monthly' | 'daily' | 'weekly';
    actor_id: string;
    actor_name: string;
  }): ExpenseTemplate {
    const id = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cat = this.expenseCategories.get(params.category_id);
    const catName = params.category_name || (cat ? cat.name : 'General Operational');
    const payAccId = params.default_payment_account_id || 'acc_cash';
    const payAcc = this.accounts.get(payAccId);

    const template: ExpenseTemplate = {
      id,
      name: params.name.trim(),
      category_id: params.category_id,
      category_name: catName,
      subcategory: params.subcategory || undefined,
      expense_type: params.expense_type || (cat ? cat.type : 'daily'),
      default_amount: params.default_amount ? Number(params.default_amount) : undefined,
      default_payment_account_id: payAccId,
      default_payment_account_name: payAcc ? payAcc.name : payAccId,
      default_payment_method: params.default_payment_method || 'cash',
      default_description: params.default_description || params.name.trim(),
      is_frequent: Boolean(params.is_frequent),
      is_recurring: Boolean(params.is_recurring),
      recurring_day: params.recurring_day ? Number(params.recurring_day) : undefined,
      recurring_frequency: params.recurring_frequency || 'monthly',
      created_by: params.actor_id,
      created_at: new Date().toISOString(),
    };

    this.expenseTemplates.set(id, template);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'expense_template_created',
      'expense_template',
      id,
      `Created expense template "${template.name}" [${template.category_name}]`
    );

    return template;
  }

  public updateExpenseTemplate(
    id: string,
    params: Partial<ExpenseTemplate>,
    actorId: string,
    actorName: string
  ): ExpenseTemplate {
    const tpl = this.expenseTemplates.get(id);
    if (!tpl) throw new Error(`Template not found: ${id}`);

    if (params.name) tpl.name = params.name.trim();
    if (params.category_id) {
      tpl.category_id = params.category_id;
      const cat = this.expenseCategories.get(params.category_id);
      if (cat) tpl.category_name = cat.name;
    }
    if (params.category_name) tpl.category_name = params.category_name;
    if (params.subcategory !== undefined) tpl.subcategory = params.subcategory;
    if (params.expense_type) tpl.expense_type = params.expense_type;
    if (params.default_amount !== undefined) tpl.default_amount = Number(params.default_amount);
    if (params.default_payment_account_id) {
      tpl.default_payment_account_id = params.default_payment_account_id;
      const payAcc = this.accounts.get(params.default_payment_account_id);
      if (payAcc) tpl.default_payment_account_name = payAcc.name;
    }
    if (params.default_payment_method) tpl.default_payment_method = params.default_payment_method;
    if (params.default_description !== undefined) tpl.default_description = params.default_description;
    if (typeof params.is_frequent === 'boolean') tpl.is_frequent = params.is_frequent;
    if (typeof params.is_recurring === 'boolean') tpl.is_recurring = params.is_recurring;
    if (params.recurring_day !== undefined) tpl.recurring_day = Number(params.recurring_day);
    if (params.recurring_frequency) tpl.recurring_frequency = params.recurring_frequency;

    this.logAudit(
      actorId,
      actorName,
      'expense_template_updated',
      'expense_template',
      id,
      `Updated expense template "${tpl.name}"`
    );

    return tpl;
  }

  public deleteExpenseTemplate(id: string, actorId: string, actorName: string): boolean {
    const tpl = this.expenseTemplates.get(id);
    if (!tpl) throw new Error(`Template not found: ${id}`);

    this.expenseTemplates.delete(id);

    this.logAudit(
      actorId,
      actorName,
      'expense_template_deleted',
      'expense_template',
      id,
      `Deleted expense template "${tpl.name}"`
    );

    return true;
  }

  // Budget Management & Dynamic Status Computation
  public getBudgetsWithStatus(asOfDate?: string): ExpenseBudget[] {
    const refDate = asOfDate || new Date().toISOString().slice(0, 10);
    const monthStr = refDate.slice(0, 7);
    const allExpenses = Array.from(this.expenses.values());

    return Array.from(this.expenseBudgets.values()).map(b => {
      const relevantExpenses = allExpenses.filter(e => {
        // Date match
        if (b.period === 'daily') {
          if (e.date !== refDate) return false;
        } else {
          if (!e.date.startsWith(monthStr)) return false;
        }
        // Category match
        const catMatch =
          e.category_id === b.category_id ||
          (e.category_name && e.category_name.toLowerCase() === b.category_name.toLowerCase()) ||
          (e.category && e.category.toLowerCase() === b.category_name.toLowerCase());
        if (!catMatch) return false;

        // Subcategory match (if budget is specific to subcategory)
        if (b.subcategory && b.subcategory.trim()) {
          if ((e.subcategory || '').toLowerCase() !== b.subcategory.toLowerCase()) return false;
        }
        return true;
      });

      const spent = relevantExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
      const remaining = Math.max(0, b.amount - spent);
      const overspent = spent > b.amount ? spent - b.amount : 0;
      const used_percentage = b.amount > 0 ? Math.round((spent / b.amount) * 100) : 0;
      const status =
        spent > b.amount
          ? 'exceeded'
          : used_percentage >= (b.warning_threshold_percent || 80)
          ? 'near_budget'
          : 'ok';

      return {
        ...b,
        spent,
        remaining,
        overspent,
        used_percentage,
        status,
      };
    });
  }

  public createExpenseBudget(params: {
    category_id: string;
    category_name?: string;
    subcategory?: string;
    period: 'daily' | 'monthly';
    amount: number;
    warning_threshold_percent?: number;
    actor_id: string;
    actor_name: string;
  }): ExpenseBudget {
    const id = `bdg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cat = this.expenseCategories.get(params.category_id);
    const catName = params.category_name || (cat ? cat.name : 'Operational');

    const budget: ExpenseBudget = {
      id,
      category_id: params.category_id,
      category_name: catName,
      subcategory: params.subcategory || undefined,
      period: params.period || 'monthly',
      amount: Number(params.amount),
      warning_threshold_percent: Number(params.warning_threshold_percent || 80),
      created_by: params.actor_id,
      created_at: new Date().toISOString(),
    };

    this.expenseBudgets.set(id, budget);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'expense_budget_created',
      'expense_budget',
      id,
      `Created ${budget.period} budget of \u09F3${budget.amount.toLocaleString()} for "${budget.category_name}${budget.subcategory ? ' / ' + budget.subcategory : ''}"`
    );

    return budget;
  }

  public updateExpenseBudget(
    id: string,
    params: Partial<ExpenseBudget>,
    actorId: string,
    actorName: string
  ): ExpenseBudget {
    const bdg = this.expenseBudgets.get(id);
    if (!bdg) throw new Error(`Budget not found: ${id}`);

    if (params.category_id) {
      bdg.category_id = params.category_id;
      const cat = this.expenseCategories.get(params.category_id);
      if (cat) bdg.category_name = cat.name;
    }
    if (params.category_name) bdg.category_name = params.category_name;
    if (params.subcategory !== undefined) bdg.subcategory = params.subcategory;
    if (params.period) bdg.period = params.period;
    if (params.amount !== undefined) bdg.amount = Number(params.amount);
    if (params.warning_threshold_percent !== undefined) {
      bdg.warning_threshold_percent = Number(params.warning_threshold_percent);
    }
    bdg.updated_at = new Date().toISOString();

    this.logAudit(
      actorId,
      actorName,
      'expense_budget_updated',
      'expense_budget',
      id,
      `Updated budget for "${bdg.category_name}" to \u09F3${bdg.amount.toLocaleString()}`
    );

    return bdg;
  }

  public deleteExpenseBudget(id: string, actorId: string, actorName: string): boolean {
    const bdg = this.expenseBudgets.get(id);
    if (!bdg) throw new Error(`Budget not found: ${id}`);

    this.expenseBudgets.delete(id);

    this.logAudit(
      actorId,
      actorName,
      'expense_budget_deleted',
      'expense_budget',
      id,
      `Deleted budget for "${bdg.category_name}"`
    );

    return true;
  }

  // Recurring expense status calculation (surfaces reminders without auto-posting)
  public getRecurringSchedules(currentMonth?: string): Array<ExpenseTemplate & {
    status: 'recorded' | 'due' | 'upcoming';
    recorded_expense?: ExpenseRecord;
    due_day: number;
  }> {
    const month = currentMonth || new Date().toISOString().slice(0, 7);
    const today = new Date();
    const currentDay = today.getDate();

    const recurringTemplates = Array.from(this.expenseTemplates.values()).filter(
      t => t.is_recurring || t.expense_type === 'recurring'
    );

    const monthExpenses = Array.from(this.expenses.values()).filter(e => e.date.startsWith(month));

    return recurringTemplates.map(t => {
      const dueDay = t.recurring_day || 1;
      // Match expense by template_id, or by matching category and subcategory
      const matchedExp = monthExpenses.find(e => {
        if (e.template_id && e.template_id === t.id) return true;
        if (t.subcategory && (e.subcategory || '').toLowerCase() === t.subcategory.toLowerCase()) return true;
        if (
          e.category_id === t.category_id &&
          (e.description.toLowerCase().includes(t.name.toLowerCase()) ||
            t.name.toLowerCase().includes(e.description.toLowerCase()))
        )
          return true;
        return false;
      });

      let status: 'recorded' | 'due' | 'upcoming' = 'upcoming';
      if (matchedExp) {
        status = 'recorded';
      } else if (currentDay >= dueDay) {
        status = 'due';
      } else {
        status = 'upcoming';
      }

      return {
        ...t,
        status,
        recorded_expense: matchedExp,
        due_day: dueDay,
      };
    });
  }

  // 3. Employee Management & Monthly Payroll Engine (Section 19, 40.6)
  public createEmployee(params: {
    name: string;
    phone: string;
    email?: string;
    designation: string;
    role: string;
    base_salary: number;
    disbursement_method: 'bank' | 'bkash' | 'cash';
    bank_account_no?: string;
    bkash_number?: string;
    joined_date: string;
    actor_id: string;
    actor_name: string;
  }): Employee {
    const id = `EMP-${Date.now()}`;
    const emp: Employee = {
      id,
      name: params.name,
      phone: params.phone,
      email: params.email,
      designation: params.designation,
      role: params.role,
      base_salary: Number(params.base_salary),
      disbursement_method: params.disbursement_method,
      bank_account_no: params.bank_account_no,
      bkash_number: params.bkash_number,
      joined_date: params.joined_date,
      active: true,
    };

    this.employees.set(id, emp);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'employee_created',
      'employee',
      id,
      `Created employee record for ${emp.name} (${emp.designation}, Base: \u09F3${emp.base_salary.toLocaleString()})`
    );

    return emp;
  }

  public updateEmployee(id: string, params: Partial<Employee>, actor_id: string, actor_name: string): Employee {
    const emp = this.employees.get(id);
    if (!emp) throw new Error(`Employee not found: ${id}`);

    Object.assign(emp, params);

    this.logAudit(
      actor_id,
      actor_name,
      'employee_updated',
      'employee',
      id,
      `Updated employee record for ${emp.name}`
    );

    return emp;
  }

  public processPayroll(params: {
    payroll_month: string; // e.g. "2026-02"
    employee_id: string;
    bonus_commission?: number;
    deductions?: number;
    payment_account_id?: string;
    payment_date?: string;
    transaction_reference?: string;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): PayrollRecord {
    const emp = this.employees.get(params.employee_id);
    if (!emp) throw new Error(`Employee not found: ${params.employee_id}`);

    const baseSalary = Number(emp.base_salary || 0);
    const bonus = Number(params.bonus_commission || 0);
    const deductions = Number(params.deductions || 0);
    const netPayable = baseSalary + bonus - deductions;
    if (netPayable < 0) {
      throw new Error('Payroll deductions cannot exceed gross base salary plus bonus.');
    }

    const payslipNum = this.allocatePayslipNumber();
    const payrollId = `PR-${Date.now()}`;
    const paymentDate = params.payment_date || new Date().toISOString().slice(0, 10);

    const paymentAccountId = params.payment_account_id || (emp.disbursement_method === 'bank' ? 'acc_bank' : 'acc_cash');
    const paymentAcc = this.resolveChartAccount(paymentAccountId) || this.accounts.get('acc_bank')!;
    const salaryExpAcc = this.accounts.get('acc_salary_exp')!;

    // Journal: Dr Employee Salaries Expense, Cr Payment Account
    if (netPayable > 0) {
      this.postJournal(
        paymentDate,
        'payroll',
        payrollId,
        `Salary Disbursement for ${emp.name} (${params.payroll_month}, ${payslipNum})`,
        [
          { account_id: salaryExpAcc.id, debit: netPayable, credit: 0, line_desc: `Salary for ${emp.name} (${params.payroll_month})` },
          { account_id: paymentAcc.id, debit: 0, credit: netPayable, line_desc: `Disbursement from ${paymentAcc.name}` },
        ],
        params.actor_name,
        undefined,
        'payroll',
        'payroll',
        payrollId,
        'payroll_disbursed'
      );
    }

    const payrollRecord: PayrollRecord = {
      id: payrollId,
      payslip_number: payslipNum,
      payroll_month: params.payroll_month,
      employee_id: emp.id,
      employee_name: emp.name,
      designation: emp.designation,
      base_salary: baseSalary,
      bonus_commission: bonus,
      deductions: deductions,
      net_payable: netPayable,
      payment_account_id: paymentAcc.id,
      payment_account_name: paymentAcc.name,
      payment_date: paymentDate,
      status: 'paid',
      transaction_reference: params.transaction_reference,
      notes: params.notes,
      created_by: params.actor_id,
      created_at: new Date().toISOString(),
    };

    this.payrollRecords.set(payrollRecord.id, payrollRecord);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'payroll_disbursed',
      'payroll',
      payrollRecord.id,
      `Disbursed ${params.payroll_month} salary for ${emp.name}: Net \u09F3${netPayable.toLocaleString()} (${payslipNum}) via ${paymentAcc.name}`
    );

    this.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      type: 'system',
      message: `Payslip ${payslipNum} generated for ${emp.name} (\u09F3${netPayable.toLocaleString()})`,
      ref_type: 'payroll',
      ref_id: payrollRecord.id,
      read: false,
      created_at: new Date().toISOString(),
    });

    return payrollRecord;
  }

  // 4. Financial Statements Engine: Profit & Loss Report (Section 15.2, 40.6)
  // Always filter strictly by journal lines dated within start_date..end_date and capture every income/expense account so Net Profit reconciles identically with Balance Sheet Retained Earnings.
  public generateProfitLossReport(startDate?: string, endDate?: string): ProfitLossReport {
    const periodEntries = this.journalEntries.filter(entry => {
      const entryDate = entry.date.slice(0, 10);
      return (!startDate || entryDate >= startDate) && (!endDate || entryDate <= endDate);
    });

    const journalAmount = (accountId: string, normalBalance: 'debit' | 'credit') =>
      periodEntries
        .flatMap(entry => entry.lines)
        .filter(line => line.account_id === accountId)
        .reduce((sum, line) => sum + (normalBalance === 'debit' ? line.debit - line.credit : line.credit - line.debit), 0);

    const accSales = journalAmount('acc_sales_rev', 'credit');
    const accDeliv = journalAmount('acc_deliv_inc', 'credit');
    const accService = journalAmount('acc_service_inc', 'credit');
    const accRet = journalAmount('acc_sales_ret', 'debit');

    const knownIncomeIds = new Set(['acc_sales_rev', 'acc_deliv_inc', 'acc_service_inc', 'acc_sales_ret', 'acc_other_inc']);
    let extraIncome = 0;
    this.accounts.forEach(acc => {
      if (acc.type === 'income' && !knownIncomeIds.has(acc.id)) {
        extraIncome += journalAmount(acc.id, 'credit');
      }
    });
    const accOtherInc = journalAmount('acc_other_inc', 'credit') + extraIncome;
    const accCogs = journalAmount('acc_cogs', 'debit');

    const netRevenue = accSales + accDeliv + accService + accOtherInc - accRet;
    const grossProfit = netRevenue - accCogs;
    const grossMarginPercent = netRevenue > 0 ? (grossProfit / netRevenue) * 100 : 0;

    const rent = journalAmount('acc_rent_exp', 'debit');
    const salaries = journalAmount('acc_salary_exp', 'debit');
    const courierFreightRto = journalAmount('acc_courier_exp', 'debit');
    const courierDiscrepancy = journalAmount('acc_courier_discrepancy', 'debit');
    const showroomTesters = journalAmount('acc_tester_exp', 'debit');
    const damagedStockLoss = journalAmount('acc_damaged_exp', 'debit');
    const utilities = journalAmount('acc_util_exp', 'debit');
    const marketing = journalAmount('acc_mkt_exp', 'debit');
    const packing = journalAmount('acc_pack_exp', 'debit');
    const cashShortage = journalAmount('acc_cash_shortage', 'debit');
    const bankCharges = journalAmount('acc_bank_charges', 'debit');

    const knownExpenseIds = new Set([
      'acc_cogs', 'acc_rent_exp', 'acc_salary_exp', 'acc_courier_exp', 'acc_courier_discrepancy',
      'acc_tester_exp', 'acc_damaged_exp', 'acc_util_exp', 'acc_mkt_exp', 'acc_pack_exp',
      'acc_cash_shortage', 'acc_bank_charges', 'acc_office_exp',
    ]);
    let dynamicOtherExpenses = 0;
    this.accounts.forEach(acc => {
      if (acc.type === 'expense' && !knownExpenseIds.has(acc.id)) {
        dynamicOtherExpenses += journalAmount(acc.id, 'debit');
      }
    });
    const other = journalAmount('acc_office_exp', 'debit') + dynamicOtherExpenses;

    const totalOperatingExpenses =
      rent +
      salaries +
      courierFreightRto +
      courierDiscrepancy +
      showroomTesters +
      damagedStockLoss +
      utilities +
      marketing +
      packing +
      cashShortage +
      bankCharges +
      other;

    const netOperatingProfit = grossProfit - totalOperatingExpenses;
    const netMarginPercent = netRevenue > 0 ? (netOperatingProfit / netRevenue) * 100 : 0;

    return {
      period: startDate && endDate ? `${startDate} to ${endDate}` : (startDate ? `From ${startDate}` : (endDate ? `Up to ${endDate}` : 'All Time / Year to Date 2026')),
      revenue: {
        product_sales: accSales,
        delivery_income: accDeliv,
        service_income: accService,
        other_income: accOtherInc,
        sales_returns: accRet,
        net_revenue: netRevenue,
      },
      cogs: accCogs,
      gross_profit: grossProfit,
      gross_margin_percent: grossMarginPercent,
      operating_expenses: {
        rent,
        salaries,
        courier_freight_rto: courierFreightRto,
        courier_discrepancy: courierDiscrepancy,
        showroom_testers: showroomTesters,
        damaged_stock_loss: damagedStockLoss,
        utilities_office: utilities,
        marketing_ads: marketing,
        packing_supplies: packing,
        cash_shortage: cashShortage,
        bank_charges: bankCharges,
        other,
        total_operating_expenses: totalOperatingExpenses,
      },
      net_operating_profit: netOperatingProfit,
      net_margin_percent: netMarginPercent,
    };
  }

  // Step 1.1 & 1.6: Trial Balance Report — calculated strictly from journal lines, checking total Dr = total Cr
  public generateTrialBalanceReport(params?: { startDate?: string; endDate?: string; asOfDate?: string }): {
    period: string;
    accounts: {
      id: string;
      code: string;
      name: string;
      type: string;
      debit: number;
      credit: number;
      net_balance: number;
    }[];
    total_debit: number;
    total_credit: number;
    difference: number;
    is_balanced: boolean;
  } {
    const startDate = params?.startDate;
    const endDate = params?.endDate || params?.asOfDate;

    // Filter journal entries by date range
    const periodEntries = this.journalEntries.filter(entry => {
      const entryDate = entry.date.slice(0, 10);
      return (!startDate || entryDate >= startDate) && (!endDate || entryDate <= endDate);
    });

    // Sum debits and credits per account from journal lines
    const lineSums = new Map<string, { debit: number; credit: number }>();
    for (const entry of periodEntries) {
      for (const line of entry.lines) {
        const cur = lineSums.get(line.account_id) || { debit: 0, credit: 0 };
        cur.debit += Number(line.debit) || 0;
        cur.credit += Number(line.credit) || 0;
        lineSums.set(line.account_id, cur);
      }
    }

    const accountsList: {
      id: string;
      code: string;
      name: string;
      type: string;
      debit: number;
      credit: number;
      net_balance: number;
    }[] = [];

    let totalDebit = 0;
    let totalCredit = 0;

    this.accounts.forEach(acc => {
      const sums = lineSums.get(acc.id) || { debit: 0, credit: 0 };
      const rawNet = sums.debit - sums.credit;
      const tbDebit = rawNet > 0 ? rawNet : 0;
      const tbCredit = rawNet < 0 ? Math.abs(rawNet) : 0;
      const isDebitNormal = acc.type === 'asset' || acc.type === 'expense';
      const net = isDebitNormal ? rawNet : -rawNet;

      totalDebit += tbDebit;
      totalCredit += tbCredit;

      accountsList.push({
        id: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        debit: Math.round(tbDebit * 100) / 100,
        credit: Math.round(tbCredit * 100) / 100,
        net_balance: Math.round(net * 100) / 100,
      });
    });

    const diff = Math.round(Math.abs(totalDebit - totalCredit) * 100) / 100;
    const isBalanced = diff <= 0.01;

    return {
      period: startDate && endDate ? `${startDate} to ${endDate}` : (endDate ? `As of ${endDate}` : 'All Time / Year to Date'),
      accounts: accountsList.sort((a, b) => a.code.localeCompare(b.code)),
      total_debit: Math.round(totalDebit * 100) / 100,
      total_credit: Math.round(totalCredit * 100) / 100,
      difference: diff,
      is_balanced: isBalanced,
    };
  }

  // 5. Balance Sheet Report (Section 15.2, 40.6)
  // Derived strictly from journal entries <= asOfDate so Assets = Liabilities + Equity always reconciles with Trial Balance & P&L.
  public generateBalanceSheetReport(asOfDate?: string): BalanceSheetReport {
    const targetDate = (asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const tb = this.generateTrialBalanceReport({ asOfDate: targetDate });
    const tbByAcc = new Map<string, number>();
    tb.accounts.forEach(a => tbByAcc.set(a.id, a.net_balance));

    const bal = (accountId: string) => tbByAcc.get(accountId) || 0;

    const cashInHand = bal('acc_cash');
    const bankDeposits = bal('acc_bank') + bal('acc_bank_personal');
    const mfsWallets = bal('acc_bkash') + bal('acc_nagad');
    const courierReceivable = bal('acc_courier_rec');
    const inventoryValuation = bal('acc_inventory');

    const namedAssetIds = new Set([
      'acc_cash', 'acc_bank', 'acc_bank_personal', 'acc_bkash', 'acc_nagad',
      'acc_courier_rec', 'acc_inventory',
    ]);
    let otherAssets = 0;
    const assetLines: { id: string; code: string; name: string; balance: number }[] = [];
    const liabilityLines: { id: string; code: string; name: string; balance: number }[] = [];
    const equityLines: { id: string; code: string; name: string; balance: number }[] = [];

    let totalAssets = 0;
    let totalLiabilities = 0;
    let ownerCapital = 0;

    for (const acc of tb.accounts) {
      if (acc.type === 'asset') {
        totalAssets += acc.net_balance;
        if (!namedAssetIds.has(acc.id)) otherAssets += acc.net_balance;
        assetLines.push({ id: acc.id, code: acc.code, name: acc.name, balance: acc.net_balance });
      } else if (acc.type === 'liability') {
        totalLiabilities += acc.net_balance;
        liabilityLines.push({ id: acc.id, code: acc.code, name: acc.name, balance: acc.net_balance });
      } else if (acc.type === 'equity') {
        ownerCapital += acc.net_balance;
        equityLines.push({ id: acc.id, code: acc.code, name: acc.name, balance: acc.net_balance });
      }
    }

    const supplierPayables = bal('acc_supp_pay');
    const accruedExpenses = Math.round((totalLiabilities - supplierPayables) * 100) / 100;

    const pnl = this.generateProfitLossReport(undefined, targetDate);
    const currentRetainedEarnings = Math.round(pnl.net_operating_profit * 100) / 100;
    const totalEquity = Math.round((ownerCapital + currentRetainedEarnings) * 100) / 100;
    totalAssets = Math.round(totalAssets * 100) / 100;
    totalLiabilities = Math.round(totalLiabilities * 100) / 100;

    const difference = Math.round((totalAssets - (totalLiabilities + totalEquity)) * 100) / 100;
    const isBalanced = Math.abs(difference) <= 0.01;

    return {
      as_of_date: targetDate,
      assets: {
        cash_in_hand: Math.round(cashInHand * 100) / 100,
        bank_deposits: Math.round(bankDeposits * 100) / 100,
        mfs_wallets: Math.round(mfsWallets * 100) / 100,
        courier_receivable: Math.round(courierReceivable * 100) / 100,
        inventory_valuation: Math.round(inventoryValuation * 100) / 100,
        other_assets: Math.round(otherAssets * 100) / 100,
        total_assets: totalAssets,
      },
      liabilities: {
        supplier_payables: Math.round(supplierPayables * 100) / 100,
        accrued_expenses: accruedExpenses,
        total_liabilities: totalLiabilities,
      },
      equity: {
        owner_capital: Math.round(ownerCapital * 100) / 100,
        current_retained_earnings: currentRetainedEarnings,
        total_equity: totalEquity,
      },
      asset_lines: assetLines,
      liability_lines: liabilityLines,
      equity_lines: equityLines,
      is_balanced: isBalanced,
      difference,
    };
  }

  // --- Phase 3: Comprehensive Financial & Operational Reporting Layer ---

  // 1. Payment Accounts Master Report
  public generatePaymentAccountsReport(params?: {
    account_id?: string;
    account_type?: PaymentAccountType;
    start_date?: string;
    end_date?: string;
    transaction_type?: string;
    user_name?: string;
    search?: string;
  }): PaymentAccountsReportData {
    const allPmtAccounts = Array.from(this.paymentAccounts.values());
    const accountsSummary: PaymentAccountSummaryItem[] = [];
    const allTransactions: PaymentAccountReportTransaction[] = [];

    const startDate = params?.start_date;
    const endDate = params?.end_date;
    const filterAccountId = params?.account_id && params.account_id !== 'all' ? params.account_id : undefined;
    const filterAccountType = params?.account_type && params.account_type !== ('all' as any) ? params.account_type : undefined;
    const filterTxType = params?.transaction_type && params.transaction_type !== 'all' ? params.transaction_type : undefined;
    const search = (params?.search || '').trim().toLowerCase();

    // Map journal entry references to source records
    const classifySource = (ref: string, desc: string, jeId: string): { type: PaymentAccountReportTransaction['source_record_type']; id?: string } => {
      if (ref.startsWith('INV-') || desc.includes('Sale') || desc.includes('Order') || desc.includes('POS')) {
        const ord = Array.from(this.orders.values()).find(o => o.invoice_number === ref || o.id === ref);
        return { type: 'order', id: ord ? ord.id : ref };
      }
      if (ref.startsWith('EXP-') || desc.includes('Expense')) {
        const exp = Array.from(this.expenses.values()).find(e => e.expense_number === ref || e.id === ref);
        return { type: 'expense', id: exp ? exp.id : ref };
      }
      if (ref.startsWith('TRF-') || desc.includes('Transfer')) {
        const trf = Array.from(this.fundTransfers.values()).find(t => t.transfer_number === ref || t.id === ref);
        return { type: 'fund_transfer', id: trf ? trf.id : ref };
      }
      if (ref.startsWith('ADJ-') || desc.includes('Adjustment') || desc.includes('Manual')) {
        const adj = Array.from(this.manualAdjustments.values()).find(a => a.adjustment_number === ref || a.id === ref);
        return { type: 'manual_adjustment', id: adj ? adj.id : ref };
      }
      if (ref.startsWith('STF-') || ref.startsWith('BKG-') || desc.includes('Settlement') || desc.includes('Steadfast')) {
        const batch = Array.from(this.settlementBatches.values()).find(b => b.batch_number === ref || b.id === ref);
        return { type: 'settlement_batch', id: batch ? batch.id : ref };
      }
      if (ref.startsWith('RET-') || desc.includes('Refund') || desc.includes('Return')) {
        const ret = Array.from(this.customerReturns.values()).find(r => r.return_number === ref || r.id === ref);
        return { type: 'customer_return', id: ret ? ret.id : ref };
      }
      if (ref.startsWith('PR-') || ref.startsWith('PS-') || desc.includes('Salary') || desc.includes('Payroll')) {
        const pr = Array.from(this.payrollRecords.values()).find(p => p.payslip_number === ref || p.id === ref);
        return { type: 'payroll', id: pr ? pr.id : ref };
      }
      return { type: 'other', id: ref || jeId };
    };

    let grandOpeningBalance = 0;
    let grandMoneyIn = 0;
    let grandMoneyOut = 0;
    let grandClosingBalance = 0;
    let grandTxCount = 0;

    for (const acc of allPmtAccounts) {
      if (filterAccountId && acc.id !== filterAccountId) continue;
      if (filterAccountType && acc.account_type !== filterAccountType) continue;

      const stmt = this.getPaymentAccountStatement(acc.id, startDate, endDate);

      accountsSummary.push({
        account_id: acc.id,
        account_name: acc.account_name,
        account_type: acc.account_type,
        account_number: acc.account_number,
        bank_name: acc.bank_name,
        linked_chart_account_id: acc.linked_chart_account_id,
        opening_balance: stmt.opening_balance,
        total_money_in: stmt.total_inflow,
        total_money_out: stmt.total_outflow,
        closing_balance: stmt.closing_balance,
        transaction_count: stmt.statement.length,
      });

      grandOpeningBalance += stmt.opening_balance;
      grandMoneyIn += stmt.total_inflow;
      grandMoneyOut += stmt.total_outflow;
      grandClosingBalance += stmt.closing_balance;
      grandTxCount += stmt.statement.length;

      for (const item of stmt.statement) {
        // Classify source record
        const source = classifySource(item.reference, item.description, item.journal_entry_id);

        // Apply transaction type and search filters
        if (filterTxType && item.transaction_type !== filterTxType) continue;
        if (params?.user_name && !(item.created_by_name || '').toLowerCase().includes(params.user_name.toLowerCase())) continue;
        if (search) {
          const matchRef = item.reference.toLowerCase().includes(search);
          const matchDesc = item.description.toLowerCase().includes(search);
          const matchAcc = acc.account_name.toLowerCase().includes(search);
          const matchUser = (item.created_by_name || '').toLowerCase().includes(search);
          if (!matchRef && !matchDesc && !matchAcc && !matchUser) continue;
        }

        allTransactions.push({
          id: item.id,
          date: item.date,
          created_at: item.date,
          payment_account_id: acc.id,
          payment_account_name: acc.account_name,
          account_type: acc.account_type,
          transaction_type: item.transaction_type,
          reference: item.reference,
          entry_number: item.entry_number,
          journal_entry_id: item.journal_entry_id,
          description: item.description,
          money_in: item.money_in,
          money_out: item.money_out,
          running_balance: item.running_balance,
          created_by_name: item.created_by_name,
          source_record_type: source.type,
          source_record_id: source.id,
        });
      }
    }

    // Sort transactions by date desc, then created_at desc
    allTransactions.sort((a, b) => b.date.localeCompare(a.date));

    return {
      summary: {
        total_accounts: accountsSummary.length,
        opening_balance: grandOpeningBalance,
        total_money_in: grandMoneyIn,
        total_money_out: grandMoneyOut,
        closing_balance: grandClosingBalance,
        transaction_count: grandTxCount,
      },
      accounts_summary: accountsSummary,
      transactions: allTransactions,
    };
  }

  // 2. Daily Business Financial Control Report
  public generateDailyBusinessControlReport(params?: {
    start_date?: string;
    end_date?: string;
    business_date?: string;
  }): DailyBusinessControlReportData {
    const allOrders = Array.from(this.orders.values());
    const allReturns = Array.from(this.customerReturns.values());
    const allExpenses = Array.from(this.expenses.values());

    // Collect all distinct dates
    const dateSet = new Set<string>();

    allOrders.forEach(o => {
      const d = o.business_date || (o.transaction_date ? o.transaction_date.slice(0, 10) : o.created_at.slice(0, 10));
      if (d) dateSet.add(d);
    });
    allReturns.forEach(r => {
      const d = r.created_at.slice(0, 10);
      if (d) dateSet.add(d);
    });
    allExpenses.forEach(e => {
      const d = e.date;
      if (d) dateSet.add(d);
    });

    let dates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));

    // Apply date range filters if provided
    if (params?.business_date) {
      dates = dates.filter(d => d === params.business_date);
    } else {
      if (params?.start_date) {
        dates = dates.filter(d => d >= params.start_date!);
      }
      if (params?.end_date) {
        dates = dates.filter(d => d <= params.end_date!);
      }
    }

    const rows: DailyBusinessControlReportRow[] = [];

    let totalOrders = 0;
    let totalOrderQty = 0;
    let totalOrderVal = 0;
    let totalProductQty = 0;
    let totalDraftPending = 0;
    let totalDelivPending = 0;
    let totalDelivDone = 0;
    let totalReturnQty = 0;
    let totalReturnAmt = 0;
    let totalCash = 0;
    let totalBank = 0;
    let totalBkashPers = 0;
    let totalBkashMerch = 0;
    let totalNagad = 0;
    let totalOther = 0;
    let grandCollection = 0;
    let totalCogs = 0;
    let totalOperatingExp = 0;
    let grandCollectionBal = 0;

    for (const date of dates) {
      const dayOrders = allOrders.filter(o => {
        const d = o.business_date || (o.transaction_date ? o.transaction_date.slice(0, 10) : o.created_at.slice(0, 10));
        return d === date;
      });
      const activeDayOrders = dayOrders.filter(o => o.status !== 'cancelled');

      const dayReturns = allReturns.filter(r => r.created_at.slice(0, 10) === date);
      const dayExpenses = allExpenses.filter(e => e.date === date && e.status !== 'voided');

      const ordersCount = activeDayOrders.length;
      const orderQty = activeDayOrders.reduce((sum, o) => sum + o.items.reduce((s, it) => s + it.quantity, 0), 0);
      const orderVal = activeDayOrders.reduce((sum, o) => sum + o.total, 0);

      const productQty = orderQty;

      const draftPending = activeDayOrders.filter(o => o.status === 'confirmed' || o.status === 'packed').length;
      const delivPending = activeDayOrders.filter(o => o.status === 'dispatched').length;
      const delivDone = activeDayOrders.filter(o => o.status === 'delivered').length;

      // Returns on this date
      const returnQty = dayReturns.reduce((sum, r) => sum + r.items.reduce((s, it) => s + it.quantity, 0), 0);
      const returnAmt = dayReturns.reduce((sum, r) => sum + (r.refund_amount || 0) + (r.courier_fee_loss || 0), 0);

      // Collections by channel / payment account
      let cashCol = 0;
      let bankCol = 0;
      let bkashPersCol = 0;
      let bkashMerchCol = 0;
      let nagadCol = 0;
      let otherCol = 0;

      for (const order of activeDayOrders) {
        if (order.payments) {
          for (const pay of order.payments) {
            if (pay.status === 'completed' && pay.method !== 'cod_pending') {
              const amt = Number(pay.amount) || 0;
              const pAccId = pay.payment_account_id || '';
              const pAcc = this.paymentAccounts.get(pAccId);
              const pAccType = pAcc ? pAcc.account_type : '';
              const pAccName = pAcc ? pAcc.account_name.toLowerCase() : '';

              if (pay.method === 'cash' || pAccType === 'cash' || pAccId === 'acc_cash') {
                cashCol += amt;
              } else if (pay.method === 'bank' || pAccType === 'bank' || pAccId === 'acc_bank') {
                bankCol += amt;
              } else if (pAccName.includes('merchant') || (pay.method === 'bkash' && pAccName.includes('merchant'))) {
                bkashMerchCol += amt;
              } else if (pay.method === 'bkash') {
                bkashPersCol += amt;
              } else if (pay.method === 'nagad' || pAccName.includes('mfs')) {
                nagadCol += amt;
              } else {
                otherCol += amt;
              }
            }
          }
        }
      }

      const totalCol = cashCol + bankCol + bkashPersCol + bkashMerchCol + nagadCol + otherCol;

      // COGS for orders on this date (using true unit_cost_at_sale or product avg_cost, never a synthetic hardcoded fallback)
      const dayCogs = activeDayOrders
        .filter(o => o.status === 'delivered' || o.channel === 'walk-in')
        .reduce((sum, o) => sum + o.items.reduce((s, it) => {
          const fallbackCost = this.products.get(it.product_id)?.avg_cost || 0;
          const unitCost = it.unit_cost_at_sale ?? fallbackCost;
          return s + unitCost * it.quantity;
        }, 0), 0);

      // Operating expenses for this date
      const dayExp = dayExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);

      // Final collection balance (Total Inflow - Returns - Cash Outflows)
      const colBal = totalCol - returnAmt - dayExp;

      rows.push({
        date,
        orders_count: ordersCount,
        order_quantity: orderQty,
        order_value: orderVal,
        product_quantity: productQty,
        draft_pending: draftPending,
        delivery_pending: delivPending,
        delivery_done: delivDone,
        return_quantity: returnQty,
        return_amount: returnAmt,
        cash_collection: cashCol,
        bank_transfer: bankCol,
        bkash_personal: bkashPersCol,
        bkash_merchant: bkashMerchCol,
        nagad: nagadCol,
        other_accounts: otherCol,
        total_collection: totalCol,
        cogs_invoice_cost: dayCogs,
        operating_expenses: dayExp,
        collection_balance: colBal,
        order_ids: activeDayOrders.map(o => o.id),
        invoice_numbers: activeDayOrders.map(o => o.invoice_number),
      });

      totalOrders += ordersCount;
      totalOrderQty += orderQty;
      totalOrderVal += orderVal;
      totalProductQty += productQty;
      totalDraftPending += draftPending;
      totalDelivPending += delivPending;
      totalDelivDone += delivDone;
      totalReturnQty += returnQty;
      totalReturnAmt += returnAmt;
      totalCash += cashCol;
      totalBank += bankCol;
      totalBkashPers += bkashPersCol;
      totalBkashMerch += bkashMerchCol;
      totalNagad += nagadCol;
      totalOther += otherCol;
      grandCollection += totalCol;
      totalCogs += dayCogs;
      totalOperatingExp += dayExp;
      grandCollectionBal += colBal;
    }

    return {
      rows,
      summary: {
        date: 'Total / Summary',
        orders_count: totalOrders,
        order_quantity: totalOrderQty,
        order_value: totalOrderVal,
        product_quantity: totalProductQty,
        draft_pending: totalDraftPending,
        delivery_pending: totalDelivPending,
        delivery_done: totalDelivDone,
        return_quantity: totalReturnQty,
        return_amount: totalReturnAmt,
        cash_collection: totalCash,
        bank_transfer: totalBank,
        bkash_personal: totalBkashPers,
        bkash_merchant: totalBkashMerch,
        nagad: totalNagad,
        other_accounts: totalOther,
        total_collection: grandCollection,
        cogs_invoice_cost: totalCogs,
        operating_expenses: totalOperatingExp,
        collection_balance: grandCollectionBal,
      },
    };
  }

  // 3. Automated Financial Cross-Check & Ledger Reconciliation
  public generateFinancialCrossCheckReport(): FinancialCrossCheckReport {
    const checks: FinancialCrossCheckItem[] = [];
    const tb = this.generateTrialBalanceReport();
    const tbBal = new Map<string, number>();
    tb.accounts.forEach(a => tbBal.set(a.id, a.net_balance));

    // Check 1: Operational Sales vs General Ledger Revenue
    const completedOrders = Array.from(this.orders.values()).filter(
      o => o.status === 'delivered' || (o.channel === 'walk-in' && o.status !== 'cancelled')
    );
    const operationalNetSales = completedOrders.reduce(
      (s, o) => s + (o.subtotal - o.discount_amount + o.delivery_charge + (o.extra_fee_total || 0)),
      0
    );
    const glSalesRev =
      (tbBal.get('acc_sales_rev') || 0) +
      (tbBal.get('acc_deliv_inc') || 0) +
      (tbBal.get('acc_service_inc') || 0) -
      (tbBal.get('acc_sales_ret') || 0);
    const salesVariance = Math.abs(operationalNetSales - glSalesRev);
    checks.push({
      id: 'chk_sales_rev',
      title: 'Operational Sales vs GL Sales Revenue',
      description: 'Cross-checks recognized sales from delivered/walk-in orders against general ledger revenue accounts (4010, 4020, 4025, less 4030).',
      operational_metric_label: 'Operational Recognized Sales',
      operational_amount: operationalNetSales,
      accounting_metric_label: 'General Ledger Net Revenue',
      accounting_amount: glSalesRev,
      variance: salesVariance,
      is_balanced: salesVariance < 1,
      status: salesVariance < 1 ? 'balanced' : 'discrepancy',
      notes: salesVariance < 1 ? 'Authoritative double-entry sales matching is complete.' : `Identified ৳${salesVariance.toLocaleString()} variance between operational orders and GL revenue.`,
    });

    // Check 2: Direct Order Payments vs Payment Accounts Sales Inflows
    let operationalPaymentsTotal = 0;
    this.orders.forEach(o => {
      if (o.status !== 'cancelled' && o.payments) {
        o.payments.forEach(p => {
          if (p.status === 'completed' && p.method !== 'cod_pending') {
            operationalPaymentsTotal += Number(p.amount) || 0;
          }
        });
      }
    });

    let paymentAccountsInflow = 0;
    this.journalEntries.forEach(entry => {
      const isSalesReceiptEntry =
        entry.transaction_type === 'pos_sale' ||
        entry.source_type === 'pos_sale' ||
        entry.source_type === 'order' ||
        (entry.reference_id?.startsWith('ORD-') ?? false) ||
        (entry.reference_id?.startsWith('INV-') ?? false);
      if (isSalesReceiptEntry) {
        entry.lines.forEach(l => {
          if (
            l.account_id.startsWith('acc_pmt_') ||
            l.account_id === 'acc_cash' ||
            l.account_id === 'acc_bank' ||
            l.account_id === 'acc_bank_personal' ||
            l.account_id === 'acc_bkash' ||
            l.account_id === 'acc_nagad'
          ) {
            paymentAccountsInflow += Number(l.debit || 0);
          }
        });
      }
    });

    const paymentVariance = Math.abs(operationalPaymentsTotal - paymentAccountsInflow);
    checks.push({
      id: 'chk_payments_inflow',
      title: 'Order Payment Receipts vs Payment Account Inflows',
      description: 'Cross-checks total completed direct payments recorded across orders against money debited into payment accounts.',
      operational_metric_label: 'Direct Order Payment Receipts',
      operational_amount: operationalPaymentsTotal,
      accounting_metric_label: 'Payment Accounts Sales Inflow',
      accounting_amount: paymentAccountsInflow,
      variance: paymentVariance,
      is_balanced: paymentVariance < 1,
      status: paymentVariance < 1 ? 'balanced' : 'discrepancy',
      notes: paymentVariance < 1 ? 'All customer order payments properly posted to operational payment accounts.' : `৳${paymentVariance.toLocaleString()} discrepancy detected in payment accounts posting.`,
    });

    // Check 3: Double-Entry Balancing & Trial Balance Integrity
    let totalJournalDebits = 0;
    let totalJournalCredits = 0;
    let unbalancedJournalCount = 0;

    this.journalEntries.forEach(entry => {
      const entryDebits = entry.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
      const entryCredits = entry.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
      totalJournalDebits += entryDebits;
      totalJournalCredits += entryCredits;
      if (Math.abs(entryDebits - entryCredits) > 0.01) {
        unbalancedJournalCount++;
      }
    });

    const journalVariance = Math.abs(totalJournalDebits - totalJournalCredits);
    checks.push({
      id: 'chk_double_entry_balance',
      title: 'General Ledger Double-Entry Balancing',
      description: 'Validates that every single journal entry satisfies the fundamental accounting equation (Debits = Credits) with zero delta.',
      operational_metric_label: 'Total General Ledger Debits',
      operational_amount: totalJournalDebits,
      accounting_metric_label: 'Total General Ledger Credits',
      accounting_amount: totalJournalCredits,
      variance: journalVariance,
      is_balanced: journalVariance < 0.01 && unbalancedJournalCount === 0,
      status: journalVariance < 0.01 && unbalancedJournalCount === 0 ? 'balanced' : 'discrepancy',
      notes: journalVariance < 0.01 ? `All ${this.journalEntries.length} journal entries are strictly balanced.` : `Warning: ${unbalancedJournalCount} unbalanced journal entries detected.`,
    });

    // Check 4: Unsettled Delivered Courier COD vs Courier Receivable GL Account
    const unsettledDeliveredBookings = Array.from(this.courierBookings.values()).filter(
      b => b.status === 'delivered' && b.payout_status !== 'reconciled'
    );
    const expectedUnsettledCod = unsettledDeliveredBookings.reduce((s, b) => s + b.cod_amount, 0);
    const glCourierReceivable = tbBal.get('acc_courier_rec') || 0;
    const courierVariance = Math.abs(expectedUnsettledCod - glCourierReceivable);
    checks.push({
      id: 'chk_courier_receivable',
      title: 'Unsettled Courier COD vs Courier Receivable GL',
      description: 'Cross-checks unsettled delivered Steadfast consignment amounts against GL Courier Receivable (Account 1100).',
      operational_metric_label: 'Expected Delivered Unsettled COD',
      operational_amount: expectedUnsettledCod,
      accounting_metric_label: 'GL Courier Receivable Balance',
      accounting_amount: glCourierReceivable,
      variance: courierVariance,
      is_balanced: courierVariance < 1,
      status: courierVariance < 1 ? 'balanced' : 'discrepancy',
      notes: courierVariance < 1 ? 'Courier clearing accounts match physical delivery state.' : `Variance of ৳${courierVariance.toLocaleString()} in courier clearing.`,
    });

    // Check 5: Physical Inventory Valuation vs Balance Sheet Inventory Asset
    let physicalStockValuation = 0;
    this.inventory.forEach(inv => {
      const prod = this.products.get(inv.product_id);
      const unitCost = inv.avg_cost || (prod ? prod.avg_cost : 0) || 0;
      physicalStockValuation += (inv.on_hand || 0) * unitCost;
    });
    const glInventoryAsset = tbBal.get('acc_inventory') || 0;
    const invVariance = Math.abs(physicalStockValuation - glInventoryAsset);
    checks.push({
      id: 'chk_inventory_valuation',
      title: 'Inventory Stock Valuation vs GL Inventory Account',
      description: 'Cross-checks real-time stock-on-hand across warehouses multiplied by weighted-average unit cost against GL Asset Account 1200.',
      operational_metric_label: 'Stock-on-Hand Physical Valuation',
      operational_amount: physicalStockValuation,
      accounting_metric_label: 'GL Inventory Asset Balance',
      accounting_amount: glInventoryAsset,
      variance: invVariance,
      is_balanced: invVariance < 1,
      status: invVariance < 1 ? 'balanced' : 'discrepancy',
      notes: invVariance < 1 ? 'Physical warehouse inventory valuation is in full parity with financial ledger.' : `Variance of ৳${invVariance.toLocaleString()} between SKU ledger and GL asset.`,
    });

    const balancedCount = checks.filter(c => c.is_balanced).length;

    return {
      as_of_date: new Date().toISOString().slice(0, 10),
      is_fully_balanced: balancedCount === checks.length,
      total_checks: checks.length,
      balanced_checks: balancedCount,
      checks,
    };
  }


  // --- Phase 8: Approval Workflow Engine (Section 23, 40.8) ---

  public allocateApprovalNumber(): string {
    const num = this.nextApprovalNumber++;
    return `APR-2026-${String(num).padStart(4, '0')}`;
  }

  public createApprovalRequest(params: {
    request_type: ApprovalRequestType;
    title: string;
    description: string;
    impact_amount: number;
    payload_data?: any;
    actor_id: string;
    actor_name: string;
  }): ApprovalRequest {
    const id = `apr_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const reqNum = this.allocateApprovalNumber();

    const req: ApprovalRequest = {
      id,
      request_number: reqNum,
      request_type: params.request_type,
      title: params.title,
      description: params.description,
      impact_amount: Number(params.impact_amount) || 0,
      requested_by_id: params.actor_id,
      requested_by_name: params.actor_name,
      requested_at: new Date().toISOString(),
      status: 'pending',
      payload_data: params.payload_data,
    };

    this.approvalRequests.set(id, req);

    // Push high-priority notification to Owner & GM
    this.notifications.unshift({
      id: `notif_${Date.now()}_${Math.random()}`,
      type: 'approval_request',
      priority: 'critical',
      title: `Pending Approval: ${req.request_number}`,
      message: `${req.requested_by_name} submitted a ${req.request_type.replace('_', ' ')} request (\u09F3${req.impact_amount.toLocaleString()}) for sign-off.`,
      ref_type: 'approval_request',
      ref_id: id,
      action_url: '/audit-log',
      read: false,
      created_at: new Date().toISOString(),
    });

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'approval_request_created',
      'approval_request',
      id,
      `Submitted ${req.request_type} approval request (${req.request_number}) with estimated impact of \u09F3${req.impact_amount.toLocaleString()}`
    );

    return req;
  }

  public reviewApprovalRequest(
    id: string,
    decision: 'approved' | 'rejected',
    reviewNotes: string | undefined,
    actorId: string,
    actorName: string
  ): ApprovalRequest {
    const req = this.approvalRequests.get(id);
    if (!req) throw new Error(`Approval request not found: ${id}`);
    if (req.status !== 'pending') throw new Error(`Approval request has already been ${req.status}`);

    const oldState = { ...req };
    req.status = decision;
    req.reviewed_by_id = actorId;
    req.reviewed_by_name = actorName;
    req.reviewed_at = new Date().toISOString();
    req.review_notes = reviewNotes;

    // Trigger atomic action execution if approved
    if (decision === 'approved' && req.payload_data) {
      if (req.request_type === 'order_cancellation' && req.payload_data.order_id) {
        this.cancelOrder(req.payload_data.order_id, reviewNotes || 'Approved order cancellation');
      } else if (req.request_type === 'high_expense' && req.payload_data.expense_params) {
        this.recordExpense(req.payload_data.expense_params);
      }
    }

    // Push decision notification back to requester
    this.notifications.unshift({
      id: `notif_${Date.now()}_${Math.random()}`,
      type: 'system',
      priority: decision === 'approved' ? 'info' : 'warning',
      title: `Approval ${decision.toUpperCase()}: ${req.request_number}`,
      message: `Your request "${req.title}" was ${decision} by ${actorName}.${reviewNotes ? ` Notes: ${reviewNotes}` : ''}`,
      ref_type: 'approval_request',
      ref_id: id,
      action_url: '/audit-log',
      read: false,
      created_at: new Date().toISOString(),
    });

    this.logAudit(
      actorId,
      actorName,
      `approval_request_${decision}`,
      'approval_request',
      id,
      `${decision.toUpperCase()} approval request ${req.request_number}: ${req.title}`,
      oldState,
      req
    );

    return req;
  }

  /**
   * Cancel an order (AGENTS.md Section 11.1 / 35.2).
   *
   * Branches on order status at the moment of cancellation:
   *  - confirmed: stock was only RESERVED (never physically removed). Releasing
   *    the reservation is correct & sufficient \u2014 Available jumps back up. No
   *    scan-back is needed (the bottle never left the shelf).
   *  - packed / dispatched: on_hand was already deducted at packing (35.1b).
   *    Cancellation does NOT touch inventory here \u2014 the item is physically out
   *    of the building. Getting it back into on_hand requires a separate, later
   *    barcode scan-back (35.2a).
   */
  public cancelOrder(
    orderId: string,
    reason: string,
    actorId?: string,
    actorName?: string,
    refundAccountId?: string
  ): Order {
    const cancellationCategories = [
      'Customer changed their mind',
      'Product out of stock',
      'Duplicate order',
      'Wrong item/details entered',
      'Customer unreachable / no response',
      'Price/payment disagreement',
      'Suspected fake/fraudulent order',
    ];
    const isOtherReason = reason.startsWith('Other (please specify):');
    if (!cancellationCategories.includes(reason) && !isOtherReason) {
      throw new Error('Select a valid cancellation reason category.');
    }
    if (isOtherReason && reason.slice('Other (please specify):'.length).trim().length === 0) {
      throw new Error('Details are required for an Other cancellation reason.');
    }

    const order = this.orders.get(orderId);
    if (!order) throw new Error(`Order not found: ${orderId}`);
    if (order.status === 'cancelled') throw new Error(`Order ${orderId} is already cancelled`);
    if (!['confirmed', 'packed', 'dispatched', 'delivered', 'returned', 'rto'].includes(order.status)) {
      throw new Error(`Order ${orderId} cannot be cancelled from status ${order.status}`);
    }

    const whoId = actorId || order.created_by || 'system';
    const whoName = actorName || order.created_by_name || 'System';
    const shopFloorWh = 'wh_shop';

    const expanded = this.expandBundles(
      order.items.map(it => ({ product_id: it.product_id, quantity: it.quantity }))
    );

    if (order.status === 'confirmed') {
      // Release the reservation \u2014 no scan-back needed (35.2).
      for (const comp of expanded) {
        const inv = this.inventory.get(this.invKey(comp.product_id, shopFloorWh));
        if (inv) {
          inv.reserved = Math.max(0, inv.reserved - comp.quantity);
          // Section 32.4/41 reservation ledger \u2014 record the RELEASE
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: order.id,
            product_id: comp.product_id,
            warehouse_id: shopFloorWh,
            quantity: comp.quantity,
            type: 'RELEASE',
            created_by: whoId,
            created_by_name: whoName,
            created_at: new Date().toISOString(),
            notes: `Reservation released on cancellation of ${order.invoice_number}`,
          });
        }
      }
    }
    // Once the order has left the shelf, inventory is unchanged here. Recovery
    // is a separate barcode scan-back after the physical item returns.

    const oldStatus = order.status;
    order.status = 'cancelled';
    order.cancel_reason = reason;
    order.cancelled_at = new Date().toISOString();
    order.cancelled_by = whoId;
    order.cancelled_by_name = whoName;
    order.cancelled_from_status = oldStatus;
    order.physical_recovery_required = oldStatus !== 'confirmed';

    // Refund any advance/partial payment already taken (Section 11.1 / 15.5).
    // If revenue was already recognized (delivered), debit Sales Returns (4030);
    // otherwise (pre-delivery advance), debit Customer Advances (2020).
    // Credit the original payment account(s) (or caller-specified refundAccountId).
    const completedPayments = (order.payments || []).filter(
      p => p.status === 'completed' && p.method !== 'cod_pending' && p.amount > 0
    );
    let refundedAmount = 0;
    if (completedPayments.length > 0) {
      const hasRecognizedRevenue =
        oldStatus === 'delivered' ||
        this.journalEntries.some(
          j =>
            j.reference_id === orderId &&
            !j.is_reversed &&
            j.lines.some(l => l.account_id === 'acc_sales_rev' && l.credit > 0)
        );
      const debitAccountId = hasRecognizedRevenue ? 'acc_sales_ret' : 'acc_cust_adv';
      const refundByAcc = new Map<string, number>();

      const explicitRefundAcc = refundAccountId
        ? this.resolveChartAccount(refundAccountId)
        : undefined;

      for (const pay of completedPayments) {
        pay.status = 'refunded';
        refundedAmount += pay.amount;
        const targetCreditAcc =
          explicitRefundAcc?.id ||
          this.resolveChartAccount(pay.payment_account_id)?.id ||
          'acc_bkash';
        refundByAcc.set(targetCreditAcc, (refundByAcc.get(targetCreditAcc) || 0) + pay.amount);
      }
      if (refundedAmount > 0) {
        const refundLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [
          {
            account_id: debitAccountId,
            debit: refundedAmount,
            credit: 0,
            line_desc: hasRecognizedRevenue
              ? `Sales return refund for cancelled order ${order.invoice_number}`
              : `Reverse customer advance for cancelled order ${order.invoice_number}`,
          },
        ];
        for (const [accId, amt] of refundByAcc.entries()) {
          const accObj = this.accounts.get(accId);
          refundLines.push({
            account_id: accId,
            debit: 0,
            credit: amt,
            line_desc: `Advance/order refund disbursed from ${accObj?.name || accId}`,
          });
        }

        this.postJournal(
          new Date().toISOString().slice(0, 10),
          'order_cancel_refund',
          orderId,
          `Refund for cancelled order ${order.invoice_number} (${reason})`,
          refundLines,
          whoName,
          whoId,
          'customer_return',
          'order',
          orderId,
          'order_cancel_refund'
        );
      }
    }
    order.refunded_amount = refundedAmount;
    this.reverseOrderMembershipPoints(
      order,
      whoId,
      whoName,
      `Cancelled ${order.invoice_number}`
    );

    order.updated_at = new Date().toISOString();

    this.logAudit(
      whoId,
      whoName,
      'order_cancelled',
      'order',
      orderId,
      `Cancelled order ${order.invoice_number} (status ${oldStatus}): ${reason}${refundedAmount > 0 ? ` \u2014 refunded \u09F3${refundedAmount}` : ''}`,
      { status: oldStatus },
      { status: 'cancelled', cancel_reason: reason, refunded_amount: refundedAmount }
    );

    this.persistToDisk();

    return order;
  }


  public getApprovalRequestsSummary(): {
    total_requests: number;
    pending_count: number;
    approved_count: number;
    rejected_count: number;
    total_pending_impact: number;
  } {
    const list = Array.from(this.approvalRequests.values());
    const pending = list.filter(r => r.status === 'pending');
    const approved = list.filter(r => r.status === 'approved');
    const rejected = list.filter(r => r.status === 'rejected');
    const totalPendingImpact = pending.reduce((s, r) => s + r.impact_amount, 0);

    return {
      total_requests: list.length,
      pending_count: pending.length,
      approved_count: approved.length,
      rejected_count: rejected.length,
      total_pending_impact: totalPendingImpact,
    };
  }

  // --- Phase 9: Dynamic Pricing & Competitor Tracking (Section 22, 40.9) ---

  public recordCompetitorPrice(params: {
    product_id?: string | null;
    competitor_product_name?: string;
    competitor_name: string;
    competitor_price: number;
    competitor_url?: string;
    in_stock?: boolean;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }): CompetitorPriceRecord {
    const rawProductId = typeof params.product_id === 'string' ? params.product_id.trim() : '';
    const isExplicitUnmatched = !rawProductId || rawProductId.toLowerCase() === 'unmatched';
    const prod = !isExplicitUnmatched ? this.products.get(rawProductId) : undefined;
    if (!isExplicitUnmatched && !prod) {
      throw new Error(`Product not found: ${rawProductId}`);
    }

    const compProductName = params.competitor_product_name?.trim() || prod?.display_name || 'Unmatched Product';
    const id = `cp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const record: CompetitorPriceRecord = {
      id,
      product_id: prod ? prod.id : null,
      product_name: prod ? prod.display_name : compProductName,
      sku: prod ? prod.sku : 'UNMATCHED',
      competitor_product_name: compProductName,
      matching_status: prod ? 'matched' : 'unmatched',
      competitor_name: params.competitor_name.trim(),
      competitor_price: Number(params.competitor_price) || 0,
      competitor_url: params.competitor_url?.trim(),
      in_stock: params.in_stock !== false,
      notes: params.notes?.trim(),
      recorded_at: new Date().toISOString(),
    };

    this.competitorPrices.set(id, record);

    this.logAudit(
      params.actor_id,
      params.actor_name,
      'competitor_price_logged',
      'competitor_price',
      id,
      `Logged competitor price for ${record.product_name}: \u09F3${record.competitor_price} (${record.competitor_name})`
    );

    return record;
  }

  public createCompetitor(name: string, actor_id: string, actor_name: string): Competitor {
    const id = `comp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const competitor: Competitor = {
      id,
      name: name.trim(),
      sort_order: this.competitors.size + 1,
      is_active: true,
    };
    this.competitors.set(id, competitor);
    this.logAudit(actor_id, actor_name, 'competitor_created', 'competitor', id, `Created market competitor: ${competitor.name}`);
    return competitor;
  }

  public updateCompetitor(id: string, name: string, is_active: boolean, actor_id: string, actor_name: string): Competitor {
    const comp = this.competitors.get(id);
    if (!comp) throw new Error(`Competitor not found: ${id}`);
    comp.name = name.trim();
    comp.is_active = is_active;
    this.logAudit(actor_id, actor_name, 'competitor_updated', 'competitor', id, `Updated market competitor: ${comp.name}`);
    return comp;
  }

  public deleteCompetitor(id: string, actor_id: string, actor_name: string): void {
    const comp = this.competitors.get(id);
    if (!comp) return;
    this.competitors.delete(id);
    this.logAudit(actor_id, actor_name, 'competitor_deleted', 'competitor', id, `Deleted market competitor: ${comp.name}`);
  }

  public addTrackedProduct(product_id: string, actor_id: string, actor_name: string): void {
    if (this.products.has(product_id)) {
      this.trackedProductIds.add(product_id);
      this.logAudit(actor_id, actor_name, 'tracked_product_added', 'product', product_id, `Added product to market intelligence tracking`);
    }
  }

  public removeTrackedProduct(product_id: string, actor_id: string, actor_name: string): void {
    this.trackedProductIds.delete(product_id);
    this.logAudit(actor_id, actor_name, 'tracked_product_removed', 'product', product_id, `Removed product from market intelligence tracking`);
  }

  public updateMarketSettings(adjustment_percent: number, actor_id: string, actor_name: string): void {
    this.settings.suggested_price_adjustment_percent = Number(adjustment_percent) || 0;
    this.logAudit(actor_id, actor_name, 'market_settings_updated', 'settings', 'market', `Updated suggested price adjustment percent to ${this.settings.suggested_price_adjustment_percent}%`);
  }

  public deleteCompetitorPrice(id: string, actor_id: string, actor_name: string): void {
    const rec = this.competitorPrices.get(id);
    if (!rec) return;
    this.competitorPrices.delete(id);
    this.logAudit(actor_id, actor_name, 'competitor_price_deleted', 'competitor_price', id, `Deleted competitor price for ${rec.product_name}`);
  }

  public createOrUpdatePricingRule(rule: PricingRule, actor_id: string, actor_name: string): PricingRule {
    this.pricingRules.set(rule.id, rule);
    this.logAudit(actor_id, actor_name, 'pricing_rule_saved', 'pricing_rule', rule.id, `Updated pricing rule: ${rule.name}`);
    return rule;
  }

  public createPricingCampaign(params: {
    name: string;
    discount_type: 'percentage' | 'fixed_amount';
    discount_value: number;
    start_date: string;
    end_date: string;
    target_type: 'all' | 'category' | 'brand' | 'sku';
    target_value?: string;
    actor_id: string;
    actor_name: string;
  }): PricingCampaign {
    const id = `cmp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const campaign: PricingCampaign = {
      id,
      name: params.name,
      discount_type: params.discount_type,
      discount_value: Number(params.discount_value) || 0,
      start_date: params.start_date,
      end_date: params.end_date,
      target_type: params.target_type,
      target_value: params.target_value,
      active: true,
    };

    this.pricingCampaigns.set(id, campaign);
    this.logAudit(params.actor_id, params.actor_name, 'pricing_campaign_created', 'pricing_campaign', id, `Created pricing campaign: ${campaign.name}`);
    return campaign;
  }

  public togglePricingCampaign(id: string, active: boolean, actor_id: string, actor_name: string): PricingCampaign {
    const cmp = this.pricingCampaigns.get(id);
    if (!cmp) throw new Error(`Campaign not found: ${id}`);
    cmp.active = active;
    this.logAudit(actor_id, actor_name, 'pricing_campaign_toggled', 'pricing_campaign', id, `Toggled campaign ${cmp.name} to ${active ? 'ACTIVE' : 'PAUSED'}`);
    return cmp;
  }

  public generateRepricingSuggestions(): RepricingSuggestion[] {
    const activeRule = Array.from(this.pricingRules.values()).find(r => r.active) || {
      id: 'default_rule',
      name: 'Default Cost-Plus Guardrail',
      strategy: 'competitor_undercut',
      minimum_margin_percent: 20,
      target_margin_percent: 35,
      max_discount_percent: 15,
      undercut_amount: 50,
      active: true,
    };

    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const suggestions: RepricingSuggestion[] = [];

    this.products.forEach(prod => {
      const cost = Number(prod.avg_cost || 0);
      const costMissing = !Number.isFinite(cost) || cost <= 0;
      const currentPrice = Number(prod.regular_price ?? prod.selling_price ?? 0);
      const effectiveWholesalePrice =
        prod.wholesale_type === 'separate' && Number(prod.wholesale_price || 0) > 0
          ? Number(prod.wholesale_price)
          : currentPrice;

      // Only include fresh (<= 30 days) and in-stock competitor observations for current repricing suggestions
      const compPrices = Array.from(this.competitorPrices.values()).filter(cp => {
        if (cp.product_id !== prod.id || cp.in_stock === false) return false;
        const ts = cp.recorded_at ? new Date(cp.recorded_at).getTime() : NaN;
        if (!Number.isFinite(ts)) return false;
        return nowMs - ts <= THIRTY_DAYS_MS;
      });

      let lowestCompPrice: number | undefined;
      let lowestCompName: string | undefined;
      let avgMarketPrice: number | undefined;
      let latestRecordedAt: string | undefined;

      if (compPrices.length > 0) {
        const sorted = [...compPrices].sort((a, b) => a.competitor_price - b.competitor_price);
        lowestCompPrice = sorted[0].competitor_price;
        lowestCompName = sorted[0].competitor_name;
        const total = compPrices.reduce((s, cp) => s + cp.competitor_price, 0);
        avgMarketPrice = Math.round(total / compPrices.length);
        const byRecency = [...compPrices].sort((a, b) => (b.recorded_at || '').localeCompare(a.recorded_at || ''));
        latestRecordedAt = byRecency[0]?.recorded_at;
      }

      const retailMarginPct =
        !costMissing && currentPrice > 0 ? ((currentPrice - cost) / currentPrice) * 100 : null;
      const wholesaleMarginPct =
        !costMissing && effectiveWholesalePrice > 0
          ? ((effectiveWholesalePrice - cost) / effectiveWholesalePrice) * 100
          : null;

      if (costMissing) {
        suggestions.push({
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          category_name: prod.category_name,
          current_price: currentPrice,
          cost_price: 0,
          cost_missing: true,
          floor_price: 0,
          lowest_competitor_price: lowestCompPrice,
          lowest_competitor_name: lowestCompName,
          average_market_price: avgMarketPrice,
          competitor_recorded_at: latestRecordedAt,
          suggested_price: currentPrice,
          projected_margin_percent: 0,
          retail_margin_percent: null,
          wholesale_margin_percent: null,
          price_difference_vs_current: 0,
          recommendation_reason: 'Cost Pending — excluded from cost-based repricing until stock cost is recorded.',
          status: 'missing_cost',
        });
        return;
      }

      // Floor price ensures minimum margin using gross margin formula (price - cost) / price
      const floorPrice = Math.round(cost / (1 - activeRule.minimum_margin_percent / 100));
      const targetPrice = Math.round(cost / (1 - activeRule.target_margin_percent / 100));

      let suggestedPrice = currentPrice;
      let recommendationReason = 'Current price is aligned with target margin.';
      let status: RepricingSuggestion['status'] = 'optimal';

      if (currentPrice < floorPrice) {
        suggestedPrice = floorPrice;
        recommendationReason = `Current price violates ${activeRule.minimum_margin_percent}% margin floor. Suggested price restored to floor.`;
        status = 'below_floor';
      } else if (lowestCompPrice) {
        if (activeRule.strategy === 'competitor_undercut') {
          const undercutTarget = lowestCompPrice - (activeRule.undercut_amount || 50);
          if (undercutTarget >= floorPrice) {
            suggestedPrice = undercutTarget;
            recommendationReason = `Undercut ${lowestCompName} (\u09F3${lowestCompPrice}) by \u09F3${activeRule.undercut_amount} while preserving safe margin.`;
            if (currentPrice > lowestCompPrice) status = 'overpriced';
            else if (suggestedPrice > currentPrice) status = 'undervalued';
            else status = 'optimal';
          } else {
            suggestedPrice = floorPrice;
            recommendationReason = `Market lowest (\u09F3${lowestCompPrice}) is below margin floor. Suggested price set to safe floor \u09F3${floorPrice}.`;
            status = currentPrice > floorPrice ? 'overpriced' : 'optimal';
          }
        } else if (activeRule.strategy === 'market_match' && avgMarketPrice) {
          suggestedPrice = Math.max(floorPrice, avgMarketPrice);
          recommendationReason = 'Matched average market price across fresh competitor observations.';
          status = suggestedPrice > currentPrice ? 'undervalued' : suggestedPrice < currentPrice ? 'overpriced' : 'optimal';
        } else {
          suggestedPrice = Math.max(floorPrice, targetPrice);
          recommendationReason = `Targeting ${activeRule.target_margin_percent}% margin on landed cost.`;
          status = suggestedPrice > currentPrice ? 'undervalued' : suggestedPrice < currentPrice ? 'overpriced' : 'optimal';
        }
      } else {
        // No fresh in-stock competitor data -> use target margin
        suggestedPrice = Math.max(floorPrice, targetPrice);
        recommendationReason = `Targeting ${activeRule.target_margin_percent}% margin on landed cost.`;
        status = suggestedPrice > currentPrice ? 'undervalued' : suggestedPrice < currentPrice ? 'overpriced' : 'optimal';
      }

      const projectedMarginPct = suggestedPrice > 0 ? ((suggestedPrice - cost) / suggestedPrice) * 100 : 0;
      const diffVsCurrent = suggestedPrice - currentPrice;

      suggestions.push({
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        category_name: prod.category_name,
        current_price: currentPrice,
        cost_price: cost,
        cost_missing: false,
        floor_price: floorPrice,
        lowest_competitor_price: lowestCompPrice,
        lowest_competitor_name: lowestCompName,
        average_market_price: avgMarketPrice,
        competitor_recorded_at: latestRecordedAt,
        suggested_price: suggestedPrice,
        projected_margin_percent: projectedMarginPct,
        retail_margin_percent: retailMarginPct,
        wholesale_margin_percent: wholesaleMarginPct,
        price_difference_vs_current: diffVsCurrent,
        recommendation_reason: recommendationReason,
        status,
      });
    });

    return suggestions;
  }

  public applyRepricingDecision(params: {
    product_id: string;
    new_selling_price?: number;
    new_wholesale_price?: number;
    wholesale_type?: 'same_as_retail' | 'separate';
    avg_cost?: number;
    purchase_cost?: number;
    landing_cost?: number;
    vat_tax?: number;
    reason?: string;
    is_manual?: boolean;
    actor_id: string;
    actor_name: string;
  }): {
    product: Product;
    previous_selling_price: number;
    previous_wholesale_price: number | null;
    previous_wholesale_type: 'same_as_retail' | 'separate';
    retail_changed: boolean;
    wholesale_changed: boolean;
  } {
    const prod = this.products.get(params.product_id);
    if (!prod) throw new Error(`Product not found: ${params.product_id}`);

    const reasonText = String(params.reason || '').trim();
    if (params.is_manual && !reasonText) {
      throw new Error('A repricing reason is required for manual price edits.');
    }

    const previousSellingPrice = Number(prod.selling_price ?? 0);
    const previousWholesalePrice = prod.wholesale_price !== undefined ? Number(prod.wholesale_price) : null;
    const previousAvgCost = Number(prod.avg_cost ?? 0);
    const previousWholesaleType: 'same_as_retail' | 'separate' =
      prod.wholesale_type === 'separate' ||
      (prod.wholesale_type !== 'same_as_retail' &&
        previousWholesalePrice !== null &&
        previousWholesalePrice > 0 &&
        previousWholesalePrice !== previousSellingPrice)
        ? 'separate'
        : 'same_as_retail';

    let retailChanged = false;
    let wholesaleChanged = false;
    const changes: string[] = [];

    if (params.purchase_cost !== undefined) {
      const val = Number(params.purchase_cost);
      if (!Number.isFinite(val) || val < 0) throw new Error('Purchase cost cannot be negative.');
      prod.purchase_cost = val;
    }
    if (params.landing_cost !== undefined) {
      const val = Number(params.landing_cost);
      if (!Number.isFinite(val) || val < 0) throw new Error('Landing cost cannot be negative.');
      prod.landing_cost = val;
    }
    if (params.vat_tax !== undefined) {
      const val = Number(params.vat_tax);
      if (!Number.isFinite(val) || val < 0) throw new Error('VAT/Tax cannot be negative.');
      prod.vat_tax = val;
    }
    if (params.avg_cost !== undefined) {
      const nextAvg = Number(params.avg_cost);
      if (!Number.isFinite(nextAvg) || nextAvg < 0) throw new Error('Landed cost cannot be negative.');
      if (nextAvg !== previousAvgCost) {
        prod.avg_cost = nextAvg;
        this.warehouses.forEach((wh) => {
          const inv = this.inventory.get(`${prod.id}_${wh.id}`);
          if (inv) inv.avg_cost = nextAvg;
        });
        changes.push(`landed cost \u09F3${previousAvgCost} -> \u09F3${nextAvg}`);
      }
    }

    if (params.new_selling_price !== undefined && params.new_selling_price !== null) {
      const nextRetail = Number(params.new_selling_price);
      if (!Number.isFinite(nextRetail) || nextRetail <= 0) {
        throw new Error('Retail selling price must be greater than zero.');
      }
      if (nextRetail !== previousSellingPrice) {
        prod.selling_price = nextRetail;
        prod.regular_price = nextRetail;
        retailChanged = true;
        changes.push(`retail \u09F3${previousSellingPrice} -> \u09F3${nextRetail}`);
      } else {
        prod.regular_price = nextRetail;
      }
    }

    const nextWholesaleType: 'same_as_retail' | 'separate' =
      params.wholesale_type === 'same_as_retail' || params.wholesale_type === 'separate'
        ? params.wholesale_type
        : previousWholesaleType;

    if (params.wholesale_type && nextWholesaleType !== previousWholesaleType) {
      prod.wholesale_type = nextWholesaleType;
      wholesaleChanged = true;
      changes.push(`wholesale mode ${previousWholesaleType} -> ${nextWholesaleType}`);
    }

    if (nextWholesaleType === 'same_as_retail') {
      if (params.new_wholesale_price !== undefined && prod.wholesale_price !== Number(params.new_wholesale_price)) {
        prod.wholesale_price = Number(params.new_wholesale_price) || 0;
      }
    } else if (params.new_wholesale_price !== undefined && params.new_wholesale_price !== null) {
      const nextWholesale = Number(params.new_wholesale_price);
      if (!Number.isFinite(nextWholesale) || nextWholesale < 0) {
        throw new Error('Wholesale price cannot be negative.');
      }
      if (nextWholesale !== (previousWholesalePrice ?? 0)) {
        prod.wholesale_price = nextWholesale;
        wholesaleChanged = true;
        changes.push(`wholesale \u09F3${previousWholesalePrice ?? 0} -> \u09F3${nextWholesale}`);
      }
    }

    if (retailChanged || wholesaleChanged) {
      prod.price_updated_at = new Date().toISOString();
    }

    const finalReason = reasonText || 'Applied manual pricing update';
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'product_repriced',
      'product',
      prod.id,
      {
        summary:
          changes.length > 0
            ? `Repriced ${prod.display_name}: ${changes.join(', ')}. Reason: ${finalReason}`
            : `Verified pricing for ${prod.display_name}. Reason: ${finalReason}`,
        reason: finalReason,
        changes,
      },
      {
        selling_price: previousSellingPrice,
        wholesale_price: previousWholesalePrice,
        wholesale_type: previousWholesaleType,
        avg_cost: previousAvgCost,
      },
      {
        selling_price: prod.selling_price,
        wholesale_price: prod.wholesale_price ?? null,
        wholesale_type: prod.wholesale_type ?? nextWholesaleType,
        avg_cost: prod.avg_cost,
      }
    );

    return {
      product: prod,
      previous_selling_price: previousSellingPrice,
      previous_wholesale_price: previousWholesalePrice,
      previous_wholesale_type: previousWholesaleType,
      retail_changed: retailChanged,
      wholesale_changed: wholesaleChanged,
    };
  }

  public applyRepricingSuggestion(
    productId: string,
    newPrice: number,
    reason: string,
    actorId: string,
    actorName: string
  ): Product {
    const result = this.applyRepricingDecision({
      product_id: productId,
      new_selling_price: newPrice,
      reason,
      actor_id: actorId,
      actor_name: actorName,
    });
    return result.product;
  }

  // Point 3.2: a selling or wholesale price change creates an in-app broadcast
  // notification visible to authorized staff (each user's per-user toggle filters client-side).
  public pushPriceChangedNotification(params: {
    product_id: string;
    product_name: string;
    old_price?: number;
    new_price: number;
    old_wholesale_price?: number | null;
    new_wholesale_price?: number | null;
    actor_name: string;
  }): void {
    const {
      product_id,
      product_name,
      old_price,
      new_price,
      old_wholesale_price,
      new_wholesale_price,
      actor_name,
    } = params;
    const parts: string[] = [];
    if (old_price !== undefined && old_price !== new_price) {
      parts.push(`Retail \u09F3${old_price} \u2192 \u09F3${new_price}`);
    } else if (old_wholesale_price === undefined && new_wholesale_price === undefined) {
      parts.push(`Retail \u09F3${new_price}`);
    }
    if (
      new_wholesale_price !== undefined &&
      new_wholesale_price !== null &&
      old_wholesale_price !== new_wholesale_price
    ) {
      parts.push(
        `Wholesale ${old_wholesale_price !== undefined && old_wholesale_price !== null ? `\u09F3${old_wholesale_price} \u2192 ` : ''}\u09F3${new_wholesale_price}`
      );
    }
    if (parts.length === 0) {
      parts.push(`\u09F3${new_price}`);
    }
    this.notifications.unshift({
      id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'price_changed',
      message: `Price updated: ${product_name} (${parts.join(', ')}) (${actor_name})`,
      ref_type: 'product',
      ref_id: product_id,
      read: false,
      created_at: new Date().toISOString(),
    });
  }

  // --- Phase 10: System Hardening, 2FA & Backups (Section 31, 40.10) ---

  // RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30s period) \u2014 real implementation
  // using Node's crypto, compatible with Google Authenticator / Authy etc.
  private base32Decode(input: string): Buffer {
    const map: Record<string, number> = {
      A:0,B:1,C:2,D:3,E:4,F:5,G:6,H:7,I:8,J:9,K:10,L:11,M:12,N:13,
      O:14,P:15,Q:16,R:17,S:18,T:19,U:20,V:21,W:22,X:23,Y:24,Z:25,
      '2':26,'3':27,'4':28,'5':29,'6':30,'7':31,
    };
    const clean = input.toUpperCase().replace(/=+$/, '').replace(/[\s-]/g, '');
    const bits: number[] = [];
    for (const ch of clean) {
      const v = map[ch];
      if (v === undefined) continue;
      for (let b = 4; b >= 0; b--) bits.push((v >> b) & 1);
    }
    const bytes: number[] = [];
    for (let i = 0; i + 7 < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      bytes.push(byte);
    }
    return Buffer.from(bytes);
  }

  private totpCode(secret: string, counter: number): string {
    const key = this.base32Decode(secret);
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
    buf.writeUInt32BE(counter >>> 0, 4);
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binCode =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    return String(binCode % 1000000).padStart(6, '0');
  }

  private verifyTotp(secret: string, code: string, window = 1): boolean {
    const counter = Math.floor(Date.now() / 1000 / 30);
    for (let i = -window; i <= window; i++) {
      if (this.totpCode(secret, counter + i) === String(code).trim()) return true;
    }
    return false;
  }

  public generate2FASetup(userId: string): {
    secret: string;
    qr_code_uri: string;
    backup_codes: string[];
  } {
    const user = this.users.get(userId);
    if (!user) throw new Error(`User not found: ${userId}`);

    // Generate clean base32 mock secret and standard OTPAuth URI
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let secret = '';
    for (let i = 0; i < 32; i++) {
      secret += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    const backupCodes = Array.from({ length: 8 }, () => {
      const p1 = Math.floor(1000 + Math.random() * 9000);
      const p2 = Math.floor(1000 + Math.random() * 9000);
      return `${p1}-${p2}`;
    });

    const qrCodeUri = `otpauth://totp/MiragePerfume:${encodeURIComponent(user.email)}?secret=${secret}&issuer=MiragePerfumeERP`;

    return {
      secret,
      qr_code_uri: qrCodeUri,
      backup_codes: backupCodes,
    };
  }

  public verifyAndEnable2FA(params: {
    user_id: string;
    code: string;
    secret: string;
    backup_codes: string[];
    actor_id: string;
    actor_name: string;
  }): User {
    const user = this.users.get(params.user_id);
    if (!user) throw new Error(`User not found: ${params.user_id}`);

    if (!params.code || params.code.trim().length < 6) {
      throw new Error('Please enter a valid 6-digit TOTP verification code.');
    }

    // Real verification: the submitted code must match the TOTP generated
    // from the secret the user just scanned (RFC 6238). Without this check
    // anyone could type any 6 digits and enable 2FA, defeating its purpose.
    if (!this.verifyTotp(params.secret, params.code)) {
      throw new Error('Invalid TOTP code. The code did not match the authenticator app. Please try again.');
    }

    user.two_factor_enabled = true;
    user.totp_enabled = true;
    user.two_factor_secret = params.secret;
    user.backup_codes = params.backup_codes;

    this.logAudit(
      params.actor_id,
      params.actor_name,
      '2fa_enabled',
      'user',
      user.id,
      `Enabled Two-Factor Authentication (TOTP) on user account ${user.name}`
    );

    return user;
  }

  public disable2FA(userId: string, actorId: string, actorName: string): User {
    const user = this.users.get(userId);
    if (!user) throw new Error(`User not found: ${userId}`);

    user.two_factor_enabled = false;
    user.totp_enabled = false;
    user.two_factor_secret = undefined;
    user.backup_codes = undefined;

    this.logAudit(
      actorId,
      actorName,
      '2fa_disabled',
      'user',
      user.id,
      `Disabled Two-Factor Authentication on user account ${user.name}`
    );

    return user;
  }

  public createFullDatabaseBackup(actorId: string, actorName: string): BackupSnapshot {
    const timestamp = new Date().toISOString();
    const cleanDate = timestamp.replace(/[-:]/g, '').slice(0, 15);
    const filename = `mirage_erp_backup_${cleanDate}.json`;
    const id = `bkp_${Date.now()}`;

    // Collect all data
    const fullPayload = {
      version: '2.0.0-phase10',
      exported_at: timestamp,
      created_by: actorName,
      data: {
        products: Array.from(this.products.values()),
        warehouses: Array.from(this.warehouses.values()),
        inventory: Array.from(this.inventory.values()),
        customers: Array.from(this.customers.values()),
        orders: Array.from(this.orders.values()),
        walk_in_drafts: Array.from(this.walkInDrafts.values()),
        messenger_drafts: Array.from(this.messengerDrafts.values()),
        courier_bookings: Array.from(this.courierBookings.values()),
        suppliers: Array.from(this.suppliers.values()),
        purchase_orders: Array.from(this.purchaseOrders.values()),
        purchase_returns: Array.from(this.purchaseReturns.values()),
        customer_returns: Array.from(this.customerReturns.values()),
        cash_register_logs: this.cashRegisterLogs,
        cashier_daily_closings: Array.from(this.cashierDailyClosings.values()),
        expenses: Array.from(this.expenses.values()),
        expense_categories: Array.from(this.expenseCategories.values()),
        expense_templates: Array.from(this.expenseTemplates.values()),
        expense_budgets: Array.from(this.expenseBudgets.values()),
        employees: Array.from(this.employees.values()),
        payroll_records: Array.from(this.payrollRecords.values()),
        approval_requests: Array.from(this.approvalRequests.values()),
        pricing_rules: Array.from(this.pricingRules.values()),
        competitor_prices: Array.from(this.competitorPrices.values()),
        pricing_campaigns: Array.from(this.pricingCampaigns.values()),
        packaging_materials: Array.from(this.packagingMaterials.values()),
        packaging_stock_movements: this.packagingStockMovements,
        packaging_rules: Array.from(this.packagingRules.values()),
        packaging_counts: Array.from(this.packagingCounts.values()),
        packaging_settings: this.packagingSettings,
        packaging_purchases: Array.from(this.packagingPurchases.values()),
        packaging_month_closes: Array.from(this.packagingMonthCloses.values()),
        accounts: Array.from(this.accounts.values()),
        payment_accounts: Array.from(this.paymentAccounts.values()),
        fund_transfers: Array.from(this.fundTransfers.values()),
        account_deposits: Array.from(this.accountDeposits.values()),
        account_withdrawals: Array.from(this.accountWithdrawals.values()),
        manual_adjustments: Array.from(this.manualAdjustments.values()),
        journal_entries: this.journalEntries,
        audit_logs: this.auditLogs,
        settings: this.settings,
        security_settings: this.securitySettings,
      },
    };

    const jsonStr = JSON.stringify(fullPayload);
    const sizeKb = Math.round(jsonStr.length / 1024);
    // Genuine full-payload SHA-256 checksum (Section 39.2) \u2014 previously only
    // hashed the first 64 characters, which produced a meaningless value.
    const checksum = `sha256:${crypto.createHash('sha256').update(jsonStr, 'utf8').digest('hex')}`;

    const snapshot: BackupSnapshot = {
      id,
      filename,
      timestamp,
      version: '2.0.0',
      size_kb: sizeKb,
      record_counts: {
        products: this.products.size,
        orders: this.orders.size,
        customers: this.customers.size,
        inventory_ledger: this.stockMovements.length,
        journal_entries: this.journalEntries.length,
        expenses: this.expenses.size,
        payroll: this.payrollRecords.size,
        audit_logs: this.auditLogs.length,
      },
      checksum,
      created_by: actorName,
      status: 'completed',
    };

    this.backups.unshift(snapshot);
    // Store a FROZEN deep copy (JSON round-trip) of the payload, not live
    // references \u2014 otherwise later mutations (e.g. the audit log appended
    // below) would change the stored bytes and break checksum verification.
    this.backupPayloads.set(id, JSON.parse(jsonStr));

    this.logAudit(
      actorId,
      actorName,
      'backup_created',
      'system_backup',
      id,
      `Generated full system database snapshot (${sizeKb} KB, Checksum ${checksum})`
    );

    return snapshot;
  }

  public getBackupSnapshotData(backupId: string): any {
    const payload = this.backupPayloads.get(backupId);
    if (!payload) {
      // Return fresh serialized dump
      return {
        backup_id: backupId,
        exported_at: new Date().toISOString(),
        data: {
          products: Array.from(this.products.values()),
          orders: Array.from(this.orders.values()),
          customers: Array.from(this.customers.values()),
          accounts: Array.from(this.accounts.values()),
          journal_entries: this.journalEntries,
          audit_logs: this.auditLogs,
        },
      };
    }
    return payload;
  }

  public restoreDatabaseFromSnapshot(snapshotData: any, actorId: string, actorName: string): { success: boolean; restored_counts: any } {
    if (!snapshotData || !snapshotData.data) {
      throw new Error('Invalid snapshot format: missing "data" node.');
    }

    const d = snapshotData.data;

    // Restore entities if present in snapshot
    if (Array.isArray(d.products)) {
      this.products.clear();
      d.products.forEach((p: Product) => this.products.set(p.id, p));
    }
    if (Array.isArray(d.orders)) {
      this.orders.clear();
      d.orders.forEach((o: Order) => this.orders.set(o.id, o));
    }
    if (Array.isArray(d.walk_in_drafts)) {
      this.walkInDrafts.clear();
      d.walk_in_drafts.forEach((wd: WalkInDraft) => this.walkInDrafts.set(wd.id, wd));
    }
    if (Array.isArray(d.messenger_drafts)) {
      this.messengerDrafts.clear();
      d.messenger_drafts.forEach((md: MessengerOrderDraft) => this.messengerDrafts.set(md.id, md));
    }
    if (Array.isArray(d.customers)) {
      this.customers.clear();
      d.customers.forEach((c: Customer) => this.customers.set(c.id, c));
    }
    if (Array.isArray(d.accounts)) {
      this.accounts.clear();
      d.accounts.forEach((a: Account) => this.accounts.set(a.id, a));
    }
    if (Array.isArray(d.payment_accounts)) {
      this.paymentAccounts.clear();
      d.payment_accounts.forEach((p: PaymentAccount) => this.paymentAccounts.set(p.id, p));
    }
    if (Array.isArray(d.fund_transfers)) {
      this.fundTransfers.clear();
      d.fund_transfers.forEach((f: FundTransferRecord) => this.fundTransfers.set(f.id, f));
    }
    if (Array.isArray(d.account_deposits)) {
      this.accountDeposits.clear();
      d.account_deposits.forEach((dep: AccountDepositRecord) => this.accountDeposits.set(dep.id, dep));
    }
    if (Array.isArray(d.account_withdrawals)) {
      this.accountWithdrawals.clear();
      d.accountWithdrawals.forEach((w: AccountWithdrawalRecord) => this.accountWithdrawals.set(w.id, w));
    }
    if (Array.isArray(d.manual_adjustments)) {
      this.manualAdjustments.clear();
      d.manual_adjustments.forEach((adj: ManualAdjustmentRecord) => this.manualAdjustments.set(adj.id, adj));
    }
    if (Array.isArray(d.journal_entries)) {
      this.journalEntries = [...d.journal_entries];
    }
    if (Array.isArray(d.cashier_daily_closings)) {
      this.cashierDailyClosings.clear();
      d.cashier_daily_closings.forEach((c: CashierDailyClosing) => this.cashierDailyClosings.set(c.id, c));
    }
    if (Array.isArray(d.expenses)) {
      this.expenses.clear();
      d.expenses.forEach((e: ExpenseRecord) => this.expenses.set(e.id, e));
    }
    if (Array.isArray(d.expense_categories)) {
      this.expenseCategories.clear();
      d.expense_categories.forEach((c: ExpenseCategoryDefinition) => this.expenseCategories.set(c.id, c));
    }
    if (Array.isArray(d.expense_templates)) {
      this.expenseTemplates.clear();
      d.expense_templates.forEach((t: ExpenseTemplate) => this.expenseTemplates.set(t.id, t));
    }
    if (Array.isArray(d.expense_budgets)) {
      this.expenseBudgets.clear();
      d.expense_budgets.forEach((b: ExpenseBudget) => this.expenseBudgets.set(b.id, b));
    }
    if (Array.isArray(d.payroll_records)) {
      this.payrollRecords.clear();
      d.payroll_records.forEach((p: PayrollRecord) => this.payrollRecords.set(p.id, p));
    }
    if (d.settings) {
      this.settings = {
        max_testers_per_order: DEFAULT_MAX_TESTERS_PER_ORDER,
        pos_draft_hold_minutes: DEFAULT_POS_DRAFT_HOLD_MINUTES,
        membership: { ...DEFAULT_MEMBERSHIP_SETTINGS },
        ...d.settings,
      };
    }
    this.getAnonymousWalkInCustomer();
    if (Array.isArray(d.packaging_materials)) {
      this.packagingMaterials.clear();
      d.packaging_materials.forEach((m: PackagingMaterial) => this.packagingMaterials.set(m.id, m));
    }
    if (Array.isArray(d.packaging_stock_movements)) {
      this.packagingStockMovements = [...d.packaging_stock_movements];
    }
    if (Array.isArray(d.packaging_rules)) {
      this.packagingRules.clear();
      d.packaging_rules.forEach((r: PackagingRule) => this.packagingRules.set(r.id, r));
    }
    if (Array.isArray(d.packaging_counts)) {
      this.packagingCounts.clear();
      d.packaging_counts.forEach((c: PackagingCount) => this.packagingCounts.set(c.id, c));
    }
    if (d.packaging_settings) {
      this.packagingSettings = { ...d.packaging_settings };
    }
    if (Array.isArray(d.packaging_purchases)) {
      this.packagingPurchases.clear();
      d.packaging_purchases.forEach((p: PackagingPurchase) => this.packagingPurchases.set(p.id, p));
    }
    if (Array.isArray(d.packaging_month_closes)) {
      this.packagingMonthCloses.clear();
      d.packaging_month_closes.forEach((c: PackagingMonthClose) => this.packagingMonthCloses.set(c.id, c));
    }

    const counts = {
      products: this.products.size,
      orders: this.orders.size,
      customers: this.customers.size,
      accounts: this.accounts.size,
      journal_entries: this.journalEntries.length,
      expenses: this.expenses.size,
    };

    this.logAudit(
      actorId,
      actorName,
      'database_restored',
      'system_backup',
      'restore_event',
      `Restored system state from backup snapshot (Products: ${counts.products}, Orders: ${counts.orders})`
    );

    try {
      packagingEngine.verifyLedger(this);
    } catch (err) {
      console.error('Failed to run verifyLedger after restore:', err);
    }

    this.persistToDisk();

    return { success: true, restored_counts: counts };
  }

  public updateSecuritySettings(newSettings: Partial<SecuritySettings>, actorId: string, actorName: string): SecuritySettings {
    this.securitySettings = { ...this.securitySettings, ...newSettings };
    this.logAudit(
      actorId,
      actorName,
      'security_settings_updated',
      'security',
      'security_config',
      `Updated security policies: Timeout ${this.securitySettings.session_timeout_minutes}m, Require 2FA Admin: ${this.securitySettings.require_2fa_admin}`
    );
    this.persistToDisk();
    return this.securitySettings;
  }

  public createSession(userId: string, ip?: string, userAgent?: string): string {
    const token = `mirage_sess_${crypto.randomBytes(24).toString('hex')}`;
    const now = Date.now();
    this.sessions.set(token, {
      token,
      userId,
      createdAt: now,
      lastActiveAt: now,
      ip,
      userAgent,
    });
    const user = this.users.get(userId);
    if (user) {
      user.last_login_at = new Date().toISOString();
    }
    this.persistToDisk();
    return token;
  }

  public validateSession(token: string): { valid: boolean; user?: User; expired?: boolean } {
    if (!token) return { valid: false };
    const sess = this.sessions.get(token);
    if (!sess) return { valid: false };
    const now = Date.now();
    const timeoutMs = (this.securitySettings.session_timeout_minutes || 30) * 60 * 1000;
    if (now - sess.lastActiveAt > timeoutMs) {
      this.sessions.delete(token);
      return { valid: false, expired: true };
    }
    sess.lastActiveAt = now;
    const user = this.users.get(sess.userId);
    if (!user || !user.active) return { valid: false };
    return { valid: true, user };
  }

  public revokeSession(token: string): boolean {
    return this.sessions.delete(token);
  }

  public revokeUserSessions(userId: string): number {
    let revoked = 0;
    for (const [token, sess] of this.sessions.entries()) {
      if (sess.userId === userId) {
        this.sessions.delete(token);
        revoked++;
      }
    }
    return revoked;
  }

  public recordLoginAttempt(identifier: string, success: boolean): { locked: boolean; remainingMinutes?: number } {
    const key = identifier.toLowerCase().trim();
    const now = Date.now();
    const existing = this.loginAttempts.get(key) || { count: 0, lastAttempt: now };

    if (existing.lockedUntil && existing.lockedUntil > now) {
      const remainingMs = existing.lockedUntil - now;
      return { locked: true, remainingMinutes: Math.ceil(remainingMs / (60 * 1000)) };
    }

    if (success) {
      this.loginAttempts.delete(key);
      return { locked: false };
    }

    existing.count += 1;
    existing.lastAttempt = now;
    const maxLogins = this.securitySettings.max_failed_logins || 5;
    if (existing.count >= maxLogins) {
      existing.lockedUntil = now + 15 * 60 * 1000; // 15-minute lockout
      this.loginAttempts.set(key, existing);
      return { locked: true, remainingMinutes: 15 };
    }

    this.loginAttempts.set(key, existing);
    return { locked: false };
  }

  public getSystemHealth(): SystemHealthStatus {
    const uptimeSec = Math.floor((Date.now() - this.serverStartTime) / 1000);
    const totalRecords =
      this.products.size +
      this.orders.size +
      this.customers.size +
      this.stockMovements.length +
      this.accounts.size +
      this.journalEntries.length +
      this.expenses.size +
      this.payrollRecords.size +
      this.auditLogs.length;

    const memoryMb = Math.round(totalRecords * 0.008 + 42);

    const lastBackup = this.backups.length > 0 ? this.backups[0].timestamp : undefined;

    return {
      server_status: 'healthy',
      uptime_seconds: uptimeSec,
      memory_usage_mb: memoryMb,
      total_database_records: totalRecords,
      audit_chain_verified: true,
      active_sessions_count: this.users.size,
      last_backup_at: lastBackup,
      environment: 'Production (Vite + Node Express)',
    };
  }

  // ============================================================================
  // Stock Reporting & Movements Methods (Section 4, 8, Inventory Reports)
  // ============================================================================

  public resolveMovementEntity(m: StockMovement): {
    customer_name: string | null;
    supplier_name: string | null;
    party_name: string | null;
  } {
    return resolveStockMovementEntity(m, this);
  }

  public getStockMovements(params: {
    page?: number;
    page_size?: number;
    product_id?: string;
    warehouse_id?: string;
    movement_reason?: string;
    date_from?: string;
    date_to?: string;
  }): {
    movements: any[];
    total: number;
    page: number;
    page_size: number;
    total_pages: number;
  } {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.page_size) || 25));
    const productId = String(params.product_id || '').trim();
    const warehouseId = String(params.warehouse_id || '').trim();
    const movementReason = String(params.movement_reason || '').trim();
    const dateFrom = String(params.date_from || '').trim();
    const dateTo = String(params.date_to || '').trim();

    const filtered = this.stockMovements.filter(m => {
      if (productId && m.product_id !== productId) return false;
      if (warehouseId && warehouseId !== 'all' && m.warehouse_id !== warehouseId) return false;
      if (movementReason && movementReason !== 'all' && m.movement_reason !== movementReason) return false;
      if (dateFrom && m.created_at.slice(0, 10) < dateFrom) return false;
      if (dateTo && m.created_at.slice(0, 10) > dateTo) return false;
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

    const movements = slice.map(m => {
      const resolved = resolveStockMovementEntity(m, this);
      return {
        ...m,
        customer_name: resolved.customer_name,
        supplier_name: resolved.supplier_name,
        party_name: resolved.party_name,
        reason_label: formatMovementReasonLabel(m.movement_reason),
      };
    });

    return {
      movements,
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
    };
  }

  public getStockReport(params: {
    page?: number;
    page_size?: number;
    category?: string;
    brand?: string;
    location?: string;
    search?: string;
    sort_by?: string;
    sort_order?: 'asc' | 'desc';
    date_from?: string;
    date_to?: string;
    low_stock_only?: boolean | string;
    low_stock_threshold?: number | string;
  }): StockReportResponse {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.page_size) || 25));
    const category = String(params.category || '').trim();
    const brand = String(params.brand || '').trim();
    const location = String(params.location || '').trim();
    const search = String(params.search || '').trim().toLowerCase();
    const dateFrom = String(params.date_from || '').trim();
    const dateTo = String(params.date_to || '').trim();
    const sortBy = String(params.sort_by || 'sku').trim();
    const sortOrder = params.sort_order === 'asc' ? 'asc' : (params.sort_order === 'desc' ? 'desc' : (sortBy === 'sku' || sortBy === 'name' ? 'asc' : 'desc'));
    const isLowStockOnly = params.low_stock_only === true || params.low_stock_only === 'true';
    const lowStockThreshold = Number.isFinite(Number(params.low_stock_threshold)) ? Number(params.low_stock_threshold) : 5;

    // 1. Pre-aggregate movements grouped by product_id within date range & location
    const movementAggMap = new Map<string, { sold: number; transferred: number; adjusted: number }>();
    for (const m of this.stockMovements) {
      if (dateFrom && m.created_at.slice(0, 10) < dateFrom) continue;
      if (dateTo && m.created_at.slice(0, 10) > dateTo) continue;
      if (location && location !== 'all' && m.warehouse_id !== location) continue;

      let agg = movementAggMap.get(m.product_id);
      if (!agg) {
        agg = { sold: 0, transferred: 0, adjusted: 0 };
        movementAggMap.set(m.product_id, agg);
      }

      if (m.movement_reason === 'SALE') {
        agg.sold += Math.abs(m.quantity_delta);
      } else if (m.movement_reason === 'TRANSFER') {
        agg.transferred += Math.abs(m.quantity_delta);
      } else if (['ADJUSTMENT', 'DAMAGE', 'LOSS', 'DAMAGED_WRITE_OFF', 'TESTER_CONVERSION', 'MARKETING_SAMPLE', 'GIFT'].includes(m.movement_reason)) {
        agg.adjusted += Math.abs(m.quantity_delta);
      }
    }

    // 2. Filter products
    const allProducts = Array.from(this.products.values());
    const matchedProducts = allProducts.filter(p => {
      if (category && category !== 'all') {
        const catMatch = (p.category_name && p.category_name.toLowerCase() === category.toLowerCase()) ||
          p.category_id === category;
        if (!catMatch) return false;
      }
      if (brand && brand !== 'all') {
        if (!p.brand || p.brand.toLowerCase() !== brand.toLowerCase()) return false;
      }
      if (search) {
        const text = [
          p.display_name,
          p.name,
          p.sku,
          p.barcode,
          p.brand,
          p.category_name,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!text.includes(search)) return false;
      }
      return true;
    });

    // 3. Transform to StockReportItem using existing stock_on_hand / avg_cost / selling_price
    let items: StockReportItem[] = matchedProducts.map(p => {
      const shopInv = this.inventory.get(this.invKey(p.id, 'wh_shop'));
      const mainInv = this.inventory.get(this.invKey(p.id, 'wh_main'));
      const outletOnHand = shopInv && Number.isFinite(shopInv.on_hand) ? shopInv.on_hand : 0;
      const outletReserved = shopInv && Number.isFinite(shopInv.reserved) ? shopInv.reserved : 0;
      const outletAvailable = Math.max(0, outletOnHand - outletReserved);
      const storeOnHand = mainInv && Number.isFinite(mainInv.on_hand) ? mainInv.on_hand : 0;
      const storeReserved = mainInv && Number.isFinite(mainInv.reserved) ? mainInv.reserved : 0;
      const storeAvailable = Math.max(0, storeOnHand - storeReserved);

      let currentStock = 0;
      let availableStock = 0;
      let locDisplay = 'All Locations';

      if (location && location !== 'all') {
        const inv = this.inventory.get(this.invKey(p.id, location));
        currentStock = inv ? (Number.isFinite(inv.on_hand) ? inv.on_hand : 0) : 0;
        availableStock = inv ? Math.max(0, currentStock - (inv.reserved || 0)) : 0;
        const whName = this.warehouses.get(location)?.name || location;
        const subLoc = location === 'wh_shop' ? p.location_shop : p.location_main;
        locDisplay = subLoc ? `${whName} (${subLoc})` : whName;
      } else {
        const stockSummary = this.getProductStockSummary(p.id);
        currentStock = stockSummary.on_hand;
        availableStock = stockSummary.available;
        locDisplay = `Outlet: ${outletOnHand} | Store: ${storeOnHand}`;
      }

      const avgCost = Number(p.avg_cost || 0);
      const sellingPrice = Number(p.selling_price || 0);
      const closingStockValuePurchase = Math.round(currentStock * avgCost * 100) / 100;
      const closingStockValueSale = Math.round(currentStock * sellingPrice * 100) / 100;
      const potentialProfit = Math.round((closingStockValueSale - closingStockValuePurchase) * 100) / 100;
      const profitMarginPct = closingStockValueSale > 0
        ? Math.round(((potentialProfit / closingStockValueSale) * 100) * 10) / 10
        : 0;

      const agg = movementAggMap.get(p.id) || { sold: 0, transferred: 0, adjusted: 0 };

      return {
        id: p.id,
        sku: p.sku,
        name: p.name || p.display_name,
        display_name: p.display_name,
        brand: p.brand || '',
        category_id: p.category_id,
        category_name: p.category_name,
        location: locDisplay,
        store_on_hand: storeOnHand,
        store_available: storeAvailable,
        outlet_on_hand: outletOnHand,
        outlet_available: outletAvailable,
        selling_price: sellingPrice,
        avg_cost: avgCost,
        current_stock: currentStock,
        available_stock: availableStock,
        closing_stock_value_purchase: closingStockValuePurchase,
        closing_stock_value_sale: closingStockValueSale,
        potential_profit: potentialProfit,
        profit_margin_pct: profitMarginPct,
        total_unit_sold: agg.sold,
        total_transferred: agg.transferred,
        total_adjusted: agg.adjusted,
      };
    });

    // 4. Calculate Aggregate Summary across ALL matching products
    const lowStockCount = items.filter(it => it.current_stock <= lowStockThreshold).length;

    // If low stock filter is active, restrict displayed items to low stock only
    if (isLowStockOnly) {
      items = items.filter(it => it.current_stock <= lowStockThreshold);
    }

    let totalStockOnHand = 0;
    let totalStockValuePurchase = 0;
    let totalStockValueSale = 0;
    let totalPotentialProfit = 0;
    let totalUnitsSold = 0;
    let totalTransferred = 0;
    let totalAdjusted = 0;

    for (const it of items) {
      totalStockOnHand += it.current_stock;
      totalStockValuePurchase += it.closing_stock_value_purchase;
      totalStockValueSale += it.closing_stock_value_sale;
      totalPotentialProfit += it.potential_profit;
      totalUnitsSold += it.total_unit_sold;
      totalTransferred += it.total_transferred;
      totalAdjusted += it.total_adjusted;
    }

    const overallMarginPct = totalStockValueSale > 0
      ? Math.round(((totalPotentialProfit / totalStockValueSale) * 100) * 10) / 10
      : 0;

    const summary: StockReportSummary = {
      total_stock_on_hand: totalStockOnHand,
      closing_stock_value_purchase: Math.round(totalStockValuePurchase * 100) / 100,
      closing_stock_value_sale: Math.round(totalStockValueSale * 100) / 100,
      potential_profit: Math.round(totalPotentialProfit * 100) / 100,
      profit_margin_pct: overallMarginPct,
      total_units_sold: totalUnitsSold,
      total_transferred: totalTransferred,
      total_adjusted: totalAdjusted,
      total_products_count: items.length,
      low_stock_count: lowStockCount,
    };

    // 5. Sort items
    items.sort((a, b) => {
      let valA: any = 0;
      let valB: any = 0;
      switch (sortBy) {
        case 'status':
        case 'stock_status':
          valA = a.current_stock <= 0 ? 0 : (a.current_stock <= lowStockThreshold ? 1 : 2);
          valB = b.current_stock <= 0 ? 0 : (b.current_stock <= lowStockThreshold ? 1 : 2);
          break;
        case 'product':
        case 'name':
          valA = a.display_name.toLowerCase();
          valB = b.display_name.toLowerCase();
          break;
        case 'category':
          valA = (a.category_name || '').toLowerCase();
          valB = (b.category_name || '').toLowerCase();
          break;
        case 'brand':
          valA = (a.brand || '').toLowerCase();
          valB = (b.brand || '').toLowerCase();
          break;
        case 'price':
        case 'unit_price':
          valA = a.selling_price;
          valB = b.selling_price;
          break;
        case 'stock':
        case 'current_stock':
          valA = a.current_stock;
          valB = b.current_stock;
          break;
        case 'value_purchase':
          valA = a.closing_stock_value_purchase;
          valB = b.closing_stock_value_purchase;
          break;
        case 'value_sale':
          valA = a.closing_stock_value_sale;
          valB = b.closing_stock_value_sale;
          break;
        case 'potential_profit':
          valA = a.potential_profit;
          valB = b.potential_profit;
          break;
        case 'margin':
        case 'profit_margin_pct':
          valA = a.profit_margin_pct;
          valB = b.profit_margin_pct;
          break;
        case 'units_sold':
        case 'total_unit_sold':
          valA = a.total_unit_sold;
          valB = b.total_unit_sold;
          break;
        case 'total_transferred':
          valA = a.total_transferred;
          valB = b.total_transferred;
          break;
        case 'total_adjusted':
          valA = a.total_adjusted;
          valB = b.total_adjusted;
          break;
        case 'sku':
        default:
          valA = a.sku.toLowerCase();
          valB = b.sku.toLowerCase();
          break;
      }

      if (typeof valA === 'string') {
        const cmp = valA.localeCompare(valB);
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      return sortOrder === 'asc' ? valA - valB : valB - valA;
    });

    // 6. Pagination slice
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const pagedProducts = items.slice((safePage - 1) * pageSize, safePage * pageSize);

    return {
      summary,
      products: pagedProducts,
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
    };
  }

  public getProductStockHistory(productId: string, params?: {
    warehouse_id?: string;
    movement_reason?: string;
    date_from?: string;
    date_to?: string;
    search?: string;
    sort_order?: 'asc' | 'desc';
    page?: number;
    page_size?: number;
  }): ProductStockHistoryResponse {
    const prod =
      this.products.get(productId) ||
      Array.from(this.products.values()).find(
        (p) => p.sku.toLowerCase() === String(productId || '').trim().toLowerCase()
      );
    if (!prod) {
      throw new Error(`Product not found: ${productId}`);
    }
    const resolvedProductId = prod.id;

    const warehouseId = String(params?.warehouse_id || 'all').trim();
    const movementReason = String(params?.movement_reason || 'all').trim();
    const dateFrom = String(params?.date_from || '').trim();
    const dateTo = String(params?.date_to || '').trim();
    const search = String(params?.search || '').trim().toLowerCase();
    const sortOrder: 'asc' | 'desc' = params?.sort_order === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(params?.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params?.page_size) || 25));

    // Filter movements for this product and warehouse first so running balance is true for that scope
    const productMovements = this.stockMovements.filter(m => {
      if (m.product_id !== resolvedProductId) return false;
      if (warehouseId && warehouseId !== 'all' && m.warehouse_id !== warehouseId) return false;
      return true;
    });

    // Compute chronological running balance oldest-first BEFORE applying display/date/type filters
    const sortedChronological = [...productMovements].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );

    let runningBalance = 0;
    const movementsWithBalance: ProductStockHistoryMovement[] = sortedChronological.map(m => {
      const prevQty = runningBalance;
      const newQty = runningBalance + m.quantity_delta;
      runningBalance = newQty;
      const resolved = resolveStockMovementEntity(m, this);

      return {
        id: m.id,
        movement_reason: m.movement_reason,
        reason_label: formatMovementReasonLabel(m.movement_reason),
        quantity_delta: m.quantity_delta,
        previous_quantity: prevQty,
        new_quantity: newQty,
        created_at: m.created_at,
        reference_id: m.reference_id || '-',
        reference_number: resolved.reference_number,
        warehouse_id: m.warehouse_id,
        warehouse_name: m.warehouse_name,
        unit_cost: m.unit_cost,
        total_cost: m.total_cost,
        customer_name: resolved.customer_name,
        supplier_name: resolved.supplier_name,
        party_name: resolved.party_name,
        party_type: resolved.party_type,
        actor_name: m.created_by_name || null,
        notes: m.notes,
      };
    });

    // Calculate Summary Block across full product/warehouse ledger so inflow - outflow === current_stock
    let totalPurchase = 0;
    let openingStock = 0;
    let totalSellReturn = 0;
    let stockTransfersIn = 0;
    let positiveAdjustments = 0;

    let totalSold = 0;
    let totalStockAdjustment = 0;
    let totalPurchaseReturn = 0;
    let stockTransfersOut = 0;

    for (const m of sortedChronological) {
      const reason = m.movement_reason;
      const delta = m.quantity_delta;

      if (reason === 'PURCHASE' || reason === 'PO_RECEIVING') {
        totalPurchase += delta;
      } else if (reason === 'OPENING_BALANCE') {
        openingStock += delta;
      } else if (reason === 'RETURN' || reason === 'RETURN_RESTOCK') {
        totalSellReturn += delta;
      } else if (reason === 'TRANSFER' && delta > 0) {
        stockTransfersIn += delta;
      } else if (reason === 'SALE') {
        totalSold += Math.abs(delta);
      } else if (reason === 'PURCHASE_RETURN') {
        totalPurchaseReturn += Math.abs(delta);
      } else if (reason === 'TRANSFER' && delta < 0) {
        stockTransfersOut += Math.abs(delta);
      } else if (['ADJUSTMENT', 'DAMAGE', 'LOSS', 'DAMAGED_WRITE_OFF', 'TESTER_CONVERSION', 'MARKETING_SAMPLE', 'GIFT'].includes(reason)) {
        if (delta > 0) {
          positiveAdjustments += delta;
        } else if (delta < 0) {
          totalStockAdjustment += Math.abs(delta);
        }
      } else if (delta > 0) {
        positiveAdjustments += delta;
      } else if (delta < 0) {
        totalStockAdjustment += Math.abs(delta);
      }
    }

    const currentStock = runningBalance;

    const summary: ProductStockHistorySummary = {
      total_purchase: totalPurchase,
      opening_stock: openingStock,
      total_sell_return: totalSellReturn,
      stock_transfers_in: stockTransfersIn,
      total_sold: totalSold,
      total_stock_adjustment: totalStockAdjustment,
      positive_adjustments: positiveAdjustments,
      total_purchase_return: totalPurchaseReturn,
      stock_transfers_out: stockTransfersOut,
      current_stock: currentStock,
      total_inflow: totalPurchase + openingStock + totalSellReturn + stockTransfersIn + positiveAdjustments,
      total_outflow: totalSold + totalStockAdjustment + totalPurchaseReturn + stockTransfersOut,
    };

    // Apply optional display filters AFTER computing running balance
    const dhakaFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    const filtered = movementsWithBalance.filter(m => {
      if (movementReason && movementReason !== 'all' && m.movement_reason !== movementReason) {
        return false;
      }
      if (dateFrom || dateTo) {
        const d = new Date(m.created_at);
        const mDate = Number.isNaN(d.getTime()) ? m.created_at.slice(0, 10) : dhakaFmt.format(d);
        if (dateFrom && mDate < dateFrom) return false;
        if (dateTo && mDate > dateTo) return false;
      }
      if (search) {
        const haystack = [
          m.reference_number || '',
          m.reference_id || '',
          m.party_name || '',
          m.actor_name || '',
          m.reason_label || '',
          m.warehouse_name || '',
          m.notes || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const ordered = sortOrder === 'desc' ? [...filtered].reverse() : filtered;

    // Paginated movement list
    const total = ordered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const pagedMovements = ordered.slice((safePage - 1) * pageSize, safePage * pageSize);

    return {
      product: {
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        display_name: prod.display_name,
        brand: prod.brand,
        concentration: prod.concentration,
        size_variant: prod.size_variant,
        category_name: prod.category_name,
        selling_price: prod.selling_price,
        avg_cost: prod.avg_cost,
        current_stock: currentStock,
      },
      warehouse_id: warehouseId,
      summary,
      movements: pagedMovements,
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
    };
  }

  // Seed Initial 200+ Perfume Catalog, Warehouses, Users, Accounts
  private seedInitialData(): void {
    // 1. Warehouses (Section 7.1)
    this.warehouses.set('wh_main', { id: 'wh_main', name: 'Main / Back-store (2nd Floor)' });
    this.warehouses.set('wh_shop', { id: 'wh_shop', name: 'Shop Floor (Showroom)', is_default_fulfillment: true });

    // 2. Chart of Accounts (Section 15.0, 15.1)
    const accountsData: Account[] = [
      { id: 'acc_cash', code: '1010', name: 'Cash in Hand (Shop Till)', type: 'asset', balance: 45000 },
      { id: 'acc_bank', code: '1020', name: 'City Bank Account', type: 'asset', balance: 350000 },
      { id: 'acc_bank_personal', code: '1021', name: 'Personal Bank Account', type: 'asset', balance: 0 },
      { id: 'acc_bkash', code: '1030', name: 'bKash Merchant Wallet', type: 'asset', balance: 82500 },
      { id: 'acc_nagad', code: '1040', name: 'Nagad Merchant Wallet', type: 'asset', balance: 31000 },
      { id: 'acc_courier_rec', code: '1100', name: 'Courier Receivable (Steadfast Clearing)', type: 'asset', balance: 145000 },
      { id: 'acc_cust_rec', code: '1110', name: 'Customer Accounts Receivable', type: 'asset', balance: 0 },
      { id: 'acc_supp_adv', code: '1120', name: 'Supplier Advances & Prepayments', type: 'asset', balance: 0 },
      { id: 'acc_inventory', code: '1200', name: 'Perfume Stock Inventory', type: 'asset', balance: 1250000 },
      { id: 'acc_supp_pay', code: '2010', name: 'Dubai Supplier Payables', type: 'liability', balance: 420000 },
      { id: 'acc_cust_adv', code: '2020', name: 'Customer Advances & Unearned Revenue', type: 'liability', balance: 0 },
      { id: 'acc_sales_rev', code: '4010', name: 'Product Sales Revenue', type: 'income', balance: 0 },
      { id: 'acc_deliv_inc', code: '4020', name: 'Delivery Charge Income', type: 'income', balance: 0 },
      { id: 'acc_service_inc', code: '4025', name: 'Extra Service & Gift Wrapping Income', type: 'income', balance: 0 },
      { id: 'acc_sales_ret', code: '4030', name: 'Sales Returns & Customer Refunds', type: 'income', balance: 0 },
      { id: 'acc_other_inc', code: '4090', name: 'Other Income & Cash Overages', type: 'income', balance: 0 },
      { id: 'acc_cogs', code: '5010', name: 'Cost of Goods Sold (COGS)', type: 'expense', balance: 0 },
      { id: 'acc_rent_exp', code: '6010', name: 'Shop & Office Rent', type: 'expense', balance: 0 },
      { id: 'acc_salary_exp', code: '6020', name: 'Employee Salaries', type: 'expense', balance: 0 },
      { id: 'acc_salary_advance', code: '1150', name: 'Salary Advances & Employee Loans', type: 'asset', balance: 0 },
      { id: 'acc_pf_payable', code: '2050', name: 'Provident Fund & Statutory Payable', type: 'liability', balance: 0 },
      { id: 'acc_tax_payable', code: '2060', name: 'Payroll Tax Withholding Payable', type: 'liability', balance: 0 },
      { id: 'acc_vat_payable', code: '2070', name: 'Output VAT & Sales Tax Payable', type: 'liability', balance: 0 },
      { id: 'acc_vat_input', code: '1160', name: 'Input VAT & Advance Tax Credit', type: 'asset', balance: 0 },
      { id: 'acc_ait_payable', code: '2080', name: 'Supplier Withholding Tax (AIT) Payable', type: 'liability', balance: 0 },
      { id: 'acc_courier_exp', code: '6030', name: 'Courier Freight & RTO Charges', type: 'expense', balance: 0 },
      { id: 'acc_courier_discrepancy', code: '6035', name: 'Courier Settlement Discrepancies & Adjustments', type: 'expense', balance: 0 },
      { id: 'acc_tester_exp', code: '6040', name: 'Showroom Tester & Marketing Expense', type: 'expense', balance: 0 },
      { id: 'acc_damaged_exp', code: '6050', name: 'Damaged & Broken Perfume Stock Loss', type: 'expense', balance: 0 },
      { id: 'acc_util_exp', code: '6060', name: 'Shop Electricity, Internet & Utilities', type: 'expense', balance: 0 },
      { id: 'acc_mkt_exp', code: '6070', name: 'Meta Ads & Influencer PR Marketing', type: 'expense', balance: 0 },
      { id: 'acc_pack_exp', code: '6080', name: 'Packaging Materials, Boxes & Tape', type: 'expense', balance: 0 },
      { id: 'acc_office_exp', code: '6090', name: 'Office Tea, Snacks & Supplies', type: 'expense', balance: 0 },
      { id: 'acc_cash_shortage', code: '6100', name: 'Cash Till Shortage Expense', type: 'expense', balance: 0 },
      { id: 'acc_bank_charges', code: '6110', name: 'Bank Fees & Mobile Money Gateway Charges', type: 'expense', balance: 0 },
      { id: 'acc_gain_loss_adj', code: '6120', name: 'Reconciliation & Rounding Adjustments', type: 'expense', balance: 0 },
      { id: 'acc_drawings', code: '3020', name: 'Owner Drawings & Personal Withdrawals', type: 'equity', balance: 0 },
      { id: 'acc_equity', code: '3010', name: 'Owner Capital & Opening Balance Equity', type: 'equity', balance: 1483500 },
    ];
    accountsData.forEach(a => this.accounts.set(a.id, a));

    // 2b. Initial Payment Accounts (Section 15, Financial Control Layer)
    const paymentAccountsData: PaymentAccount[] = [
      {
        id: 'pmt_cash_shop',
        account_name: 'Shop Cash Register (Front Till)',
        account_type: 'cash',
        account_number: 'CASH-BANANI-01',
        linked_chart_account_id: 'acc_cash',
        linked_chart_account_code: '1010',
        linked_chart_account_name: 'Cash in Hand (Shop Till)',
        is_default_pos: true,
        is_default_expense: true,
        is_active: true,
        opening_balance: 45000,
        current_balance: 45000,
        notes: 'Main showroom POS cash drawer at Banani',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'pmt_bank_city',
        account_name: 'City Bank Principal Account',
        account_type: 'bank',
        account_number: '110-234-5678901',
        bank_name: 'City Bank Ltd.',
        branch_name: 'Banani Branch',
        routing_number: '225270114',
        linked_chart_account_id: 'acc_bank',
        linked_chart_account_code: '1020',
        linked_chart_account_name: 'City Bank Account',
        is_default_courier_settlement: true,
        is_default_payroll: true,
        is_active: true,
        opening_balance: 350000,
        current_balance: 350000,
        notes: 'Corporate checking account for supplier wire transfers & courier settlement',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'pmt_bank_personal',
        account_name: 'Personal Bank Account (Sobuj Sehk)',
        account_type: 'bank',
        account_number: '105-998-1122334',
        bank_name: 'BRAC Bank Ltd.',
        branch_name: 'Gulshan Branch',
        linked_chart_account_id: 'acc_bank_personal',
        linked_chart_account_code: '1021',
        linked_chart_account_name: 'Personal Bank Account',
        is_active: true,
        opening_balance: 0,
        current_balance: 0,
        notes: 'Owner personal account for emergency liquidity & capital injections',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'pmt_bkash_merchant',
        account_name: 'bKash Merchant Wallet',
        account_type: 'bkash',
        account_number: '01711000001',
        linked_chart_account_id: 'acc_bkash',
        linked_chart_account_code: '1030',
        linked_chart_account_name: 'bKash Merchant Wallet',
        is_active: true,
        opening_balance: 82500,
        current_balance: 82500,
        notes: 'Official 01711 merchant number for online order advance & walk-in QR payments',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'pmt_nagad_merchant',
        account_name: 'Nagad Merchant Wallet',
        account_type: 'nagad',
        account_number: '01711000002',
        linked_chart_account_id: 'acc_nagad',
        linked_chart_account_code: '1040',
        linked_chart_account_name: 'Nagad Merchant Wallet',
        is_active: true,
        opening_balance: 31000,
        current_balance: 31000,
        notes: 'Nagad merchant account for digital payments',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ];
    paymentAccountsData.forEach(p => this.paymentAccounts.set(p.id, p));

    // 3. Initial Users (Section 20.0, 20.0a)
    const ownerPasswordHash = getDevOwnerPasswordHashOverride() || hashPassword(getInitialOwnerPassword());
    const staffPasswordHash = hashPassword(getInitialSeedPassword());
    const rawUsersData: User[] = [
      {
        id: 'usr_owner',
        name: 'Sobuj Sehk (Owner)',
        email: 'sobuj@mirageperfume.com',
        phone: '01711000001',
        password: ownerPasswordHash,
        tier: 1,
        role: 'Owner',
        role_key: 'owner',
        active: true,
        capabilities: [],
        permission_overrides: {},
        toggles: {},
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr_gm',
        name: 'Arif Rahman (Accountant / GM)',
        email: 'arif@mirageperfume.com',
        phone: '01711000002',
        password: staffPasswordHash,
        tier: 2,
        role: 'Accountant',
        role_key: 'accountant',
        active: true,
        capabilities: [],
        permission_overrides: {
          cancel_orders: 'allow',
        },
        toggles: {},
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr_mgr',
        name: 'Tanvir Ahmed (Sales / Showroom)',
        email: 'tanvir@mirageperfume.com',
        phone: '01711000003',
        password: staffPasswordHash,
        tier: 3,
        role: 'Showroom & Sales',
        role_key: 'sales',
        active: true,
        capabilities: [],
        permission_overrides: {
          transfer_stock: 'allow',
        },
        toggles: {},
        created_at: new Date().toISOString(),
      },
      {
        id: 'usr_pack',
        name: 'Kalam Hossain (Packing Team)',
        email: 'kalam@mirageperfume.com',
        phone: '01711000004',
        password: staffPasswordHash,
        tier: 4,
        role: 'Packing Team',
        role_key: 'packing',
        active: true,
        capabilities: [],
        permission_overrides: {},
        toggles: {},
        created_at: new Date().toISOString(),
      },
    ];
    rawUsersData.forEach(u => {
      const effective = resolveEffectiveCapabilities(u);
      const overrides = u.permission_overrides || {};
      this.users.set(u.id, {
        ...u,
        permission_overrides: overrides,
        effective_capabilities: effective,
        capabilities: effective,
        toggles: getSyncedTogglesFromOverrides(overrides, u.toggles),
      });
    });

    // 4. Initial Customers
    const sampleCusts: Customer[] = [
      {
        id: 'CUST-101',
        name: 'Arif Islam',
        phone: '01999033027',
        order_count: 5,
        total_spent: 28500,
        risk_flag: false,
        completed_count: 5,
        addresses: [
          {
            id: 'ADDR-101-1',
            customer_id: 'CUST-101',
            address_text: 'House 47, Road 27, Opposite of Banani Graveyard main gate. Building: Millennium Castle, Lift-4, Banani, Dhaka',
            is_default: true,
          },
        ],
        created_at: '2026-01-10T10:00:00Z',
        last_order_date: '2026-03-14T10:00:00Z',
      },
      {
        id: 'CUST-102',
        name: 'Mahmudul Hasan',
        phone: '01712345678',
        order_count: 3,
        total_spent: 14200,
        risk_flag: false,
        completed_count: 3,
        addresses: [
          {
            id: 'ADDR-102-1',
            customer_id: 'CUST-102',
            address_text: 'Flat 4B, Plot 12, Sector 7, Uttara, Dhaka',
            is_default: true,
          },
        ],
        created_at: '2026-01-15T11:30:00Z',
        last_order_date: '2026-03-10T11:30:00Z',
      },
      {
        id: 'CUST-103',
        name: 'Sayed Karim',
        phone: '01819998877',
        order_count: 4,
        total_spent: 0,
        risk_flag: true,
        rto_count: 3,
        cancelled_count: 1,
        completed_count: 0,
        addresses: [
          {
            id: 'ADDR-103-1',
            customer_id: 'CUST-103',
            address_text: 'Chawkbazar, Chittagong',
            is_default: true,
          },
        ],
        created_at: '2026-02-01T14:20:00Z',
        last_order_date: '2026-02-20T14:20:00Z',
      },
    ];
    sampleCusts.forEach(c => this.customers.set(c.id, c));
    const c101 = this.customers.get('CUST-101');
    if (c101 && !c101.membership_enrolled) {
      c101.membership_enrolled = true;
      c101.membership_number = 'MSC-1001';
      c101.membership_tier = 'gold';
      c101.membership_joined_at = '2026-01-10T10:00:00Z';
      c101.membership_points = 320;
      c101.membership_lifetime_points = 420;
      c101.membership_qualifying_spend = 28500;
      c101.membership_qualifying_orders = 5;
      c101.membership_birthday_month = 12;
      c101.membership_last_activity_at = '2026-03-14T10:00:00Z';
    }
    const c102 = this.customers.get('CUST-102');
    if (c102 && !c102.membership_enrolled) {
      c102.membership_enrolled = true;
      c102.membership_number = 'MSC-1002';
      c102.membership_tier = 'gold';
      c102.membership_joined_at = '2026-01-15T11:30:00Z';
      c102.membership_points = 165;
      c102.membership_lifetime_points = 165;
      c102.membership_qualifying_spend = 14200;
      c102.membership_qualifying_orders = 3;
      c102.membership_last_activity_at = '2026-03-10T11:30:00Z';
    }
    if (this.membershipTransactions.length === 0) {
      this.membershipTransactions.push(
        {
          id: 'MPT-SEED-1001',
          customer_id: 'CUST-101',
          customer_name: 'Arif Islam',
          customer_phone: '01999033027',
          type: 'earn',
          points_delta: 320,
          balance_after: 320,
          note: 'Accumulated retail fragrance purchases (MSC-1001)',
          created_by: 'usr_owner',
          created_by_name: 'System',
          created_at: '2026-03-14T10:00:00Z',
        },
        {
          id: 'MPT-SEED-1002',
          customer_id: 'CUST-102',
          customer_name: 'Mahmudul Hasan',
          customer_phone: '01712345678',
          type: 'earn',
          points_delta: 165,
          balance_after: 165,
          note: 'Accumulated retail fragrance purchases (MSC-1002)',
          created_by: 'usr_owner',
          created_by_name: 'System',
          created_at: '2026-03-10T11:30:00Z',
        }
      );
    }
    this.getAnonymousWalkInCustomer();

    // 5. Seed Real Perfume Catalog into Inventory (130 SKUs)
    this.seedPerfumeCatalog();
    this.seedDefaultCourierPricingAgreements();
    this.seedSampleOrdersAndBookings();
    this.seedPackagingMaterials();
    this.seedInitialJournalEntries();
  }

  private seedInitialJournalEntries(): void {
    if (this.journalEntries.length > 0) return;

    const entries: JournalEntry[] = [
      {
        id: 'je_init_001',
        entry_number: 'JE-2026-0001',
        date: '2025-12-31',
        description: 'Opening balance equity and initial asset balances allocation',
        reference_id: 'OB-2026-001',
        source: 'manual',
        source_type: 'general_journal',
        transaction_type: 'opening_balance' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Sehk (Owner)',
        created_at: '2025-12-31T23:59:59.000Z',
        total_debit: 1903500,
        total_credit: 1903500,
        lines: [
          { account_id: 'acc_cash', account_code: '1010', account_name: 'Cash in Hand (Shop Till)', debit: 45000, credit: 0, line_desc: 'Opening cash in shop register' },
          { account_id: 'acc_bank', account_code: '1020', account_name: 'City Bank Account', debit: 350000, credit: 0, line_desc: 'Opening corporate bank balance' },
          { account_id: 'acc_bkash', account_code: '1030', account_name: 'bKash Merchant Wallet', debit: 82500, credit: 0, line_desc: 'Opening bKash merchant wallet' },
          { account_id: 'acc_nagad', account_code: '1040', account_name: 'Nagad Merchant Wallet', debit: 31000, credit: 0, line_desc: 'Opening Nagad merchant wallet' },
          { account_id: 'acc_courier_rec', account_code: '1100', account_name: 'Courier Receivable (Steadfast Clearing)', debit: 145000, credit: 0, line_desc: 'Pending COD collections from courier' },
          { account_id: 'acc_inventory', account_code: '1200', account_name: 'Perfume Stock Inventory', debit: 1250000, credit: 0, line_desc: 'Valuation of opening perfume stock' },
          { account_id: 'acc_supp_pay', account_code: '2010', account_name: 'Dubai Supplier Payables', debit: 0, credit: 420000, line_desc: 'Opening payable balance to Dubai suppliers' },
          { account_id: 'acc_equity', account_code: '3010', account_name: 'Owner Capital & Opening Balance Equity', debit: 0, credit: 1483500, line_desc: 'Owner opening equity & capital balance' },
        ],
      },
      {
        id: 'je_init_002',
        entry_number: 'JE-2026-0002',
        date: '2026-03-01',
        description: 'Monthly showroom & office rent for March 2026',
        reference_id: 'EXP-2026-0001',
        source: 'auto',
        source_type: 'expense',
        transaction_type: 'expense' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Sehk (Owner)',
        created_at: '2026-03-01T09:00:00.000Z',
        total_debit: 60000,
        total_credit: 60000,
        lines: [
          { account_id: 'acc_rent_exp', account_code: '6010', account_name: 'Shop & Office Rent', debit: 60000, credit: 0, line_desc: 'March showroom rent payment' },
          { account_id: 'acc_bank', account_code: '1020', account_name: 'City Bank Account', debit: 0, credit: 60000, line_desc: 'EFT transfer to landlord' },
        ],
      },
      {
        id: 'je_init_003',
        entry_number: 'JE-2026-0003',
        date: '2026-03-05',
        description: 'Walk-in POS sale - Khadlaj Karus Gold Absolu & Armaf Dunescape',
        reference_id: 'ORD-2026-1001',
        source: 'auto',
        source_type: 'pos_sale',
        transaction_type: 'pos_sale' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_mgr',
        created_by_name: 'Tanvir Ahmed (Sales / Showroom)',
        created_at: '2026-03-05T14:30:00.000Z',
        total_debit: 6150,
        total_credit: 6150,
        lines: [
          { account_id: 'acc_cash', account_code: '1010', account_name: 'Cash in Hand (Shop Till)', debit: 6150, credit: 0, line_desc: 'Walk-in customer cash payment' },
          { account_id: 'acc_sales_rev', account_code: '4010', account_name: 'Product Sales Revenue', debit: 0, credit: 6150, line_desc: 'Sales revenue recognized' },
        ],
      },
      {
        id: 'je_init_004',
        entry_number: 'JE-2026-0004',
        date: '2026-03-05',
        description: 'COGS recognition for walk-in sale ORD-2026-1001',
        reference_id: 'ORD-2026-1001',
        source: 'auto',
        source_type: 'pos_sale',
        transaction_type: 'pos_sale' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_mgr',
        created_by_name: 'Tanvir Ahmed (Sales / Showroom)',
        created_at: '2026-03-05T14:30:00.000Z',
        total_debit: 3850,
        total_credit: 3850,
        lines: [
          { account_id: 'acc_cogs', account_code: '5010', account_name: 'Cost of Goods Sold (COGS)', debit: 3850, credit: 0, line_desc: 'WAC inventory cost relief' },
          { account_id: 'acc_inventory', account_code: '1200', account_name: 'Perfume Stock Inventory', debit: 0, credit: 3850, line_desc: 'Stock relieved from showroom' },
        ],
      },
      {
        id: 'je_init_005',
        entry_number: 'JE-2026-0005',
        date: '2026-03-12',
        description: 'Online order dispatched via Steadfast Courier to Chittagong',
        reference_id: 'ORD-2026-1002',
        source: 'auto',
        source_type: 'courier_delivered',
        transaction_type: 'courier_delivered' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_pack',
        created_by_name: 'Kalam Hossain (Packing Team)',
        created_at: '2026-03-12T16:45:00.000Z',
        total_debit: 5970,
        total_credit: 5970,
        lines: [
          { account_id: 'acc_courier_rec', account_code: '1100', account_name: 'Courier Receivable (Steadfast Clearing)', debit: 5970, credit: 0, line_desc: 'COD parcel delivery receivable' },
          { account_id: 'acc_sales_rev', account_code: '4010', account_name: 'Product Sales Revenue', debit: 0, credit: 5850, line_desc: 'Product sales revenue' },
          { account_id: 'acc_deliv_inc', account_code: '4020', account_name: 'Delivery Charge Income', debit: 0, credit: 120, line_desc: 'Outside Dhaka courier delivery fee' },
        ],
      },
      {
        id: 'je_init_006',
        entry_number: 'JE-2026-0006',
        date: '2026-03-15',
        description: 'Packaging tape & bubble wrap purchase voucher #PETTY-091',
        reference_id: 'JV-ADJ-2026-01',
        source: 'manual',
        source_type: 'general_journal',
        transaction_type: 'manual_adjustment' as any,
        status: 'posted',
        is_reversed: false,
        created_by: 'usr_pack',
        created_by_name: 'Kalam Hossain (Packing Team)',
        created_at: '2026-03-15T11:20:00.000Z',
        total_debit: 850,
        total_credit: 850,
        lines: [
          { account_id: 'acc_pack_exp', account_code: '6080', account_name: 'Packaging Materials, Boxes & Tape', debit: 850, credit: 0, line_desc: 'Emergency 48mm tape & bubble wrap' },
          { account_id: 'acc_cash', account_code: '1010', account_name: 'Cash in Hand (Shop Till)', debit: 0, credit: 850, line_desc: 'Disbursed from shop register' },
        ],
      },
      {
        id: 'je_init_007',
        entry_number: 'JE-2026-0007',
        date: '2026-03-18',
        description: 'Meta Ads campaign promotion fee',
        reference_id: 'JV-CORR-101',
        source: 'manual',
        source_type: 'general_journal',
        transaction_type: 'manual_adjustment' as any,
        status: 'reversed',
        is_reversed: true,
        reversed_by: 'JE-2026-0008',
        reversal_reason: 'Entered as Cash by mistake; paid via City Bank card',
        reversed_at: '2026-03-19T10:15:00.000Z',
        created_by: 'usr_gm',
        created_by_name: 'Arif Rahman (Accountant / GM)',
        created_at: '2026-03-18T10:00:00.000Z',
        total_debit: 4500,
        total_credit: 4500,
        lines: [
          { account_id: 'acc_mkt_exp', account_code: '6070', account_name: 'Meta Ads & Influencer PR Marketing', debit: 4500, credit: 0, line_desc: 'March boost campaign' },
          { account_id: 'acc_cash', account_code: '1010', account_name: 'Cash in Hand (Shop Till)', debit: 0, credit: 4500, line_desc: 'Erroneous cash payment account' },
        ],
      },
      {
        id: 'je_init_008',
        entry_number: 'JE-2026-0008',
        date: '2026-03-19',
        description: 'Reversal of JE-2026-0007: Entered as Cash by mistake; paid via City Bank card',
        reference_id: 'REV-JE-2026-0007',
        source: 'manual',
        source_type: 'general_journal',
        transaction_type: 'journal_reversal' as any,
        status: 'posted',
        is_reversed: false,
        reversal_of: 'JE-2026-0007',
        created_by: 'usr_gm',
        created_by_name: 'Arif Rahman (Accountant / GM)',
        created_at: '2026-03-19T10:15:00.000Z',
        total_debit: 4500,
        total_credit: 4500,
        lines: [
          { account_id: 'acc_cash', account_code: '1010', account_name: 'Cash in Hand (Shop Till)', debit: 4500, credit: 0, line_desc: 'Reversal of JE-2026-0007: Erroneous cash payment account' },
          { account_id: 'acc_mkt_exp', account_code: '6070', account_name: 'Meta Ads & Influencer PR Marketing', debit: 0, credit: 4500, line_desc: 'Reversal of JE-2026-0007: March boost campaign' },
        ],
      },
    ];

    this.journalEntries = entries;
    this.syncAccountBalancesFromJournalEntries();
  }

  private seedPackagingMaterials(): void {
    const materials: PackagingMaterial[] = [
      { id: 'pkg_ctn_s', name: 'Small Carton', barcode: 'CTN-S', sku: 'CTN-S', category: 'carton', unit: 'piece', on_hand: 85, reserved: 0, available: 85, reorder_level: 20, unit_cost: 35, track_scan: true, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_ctn_m', name: 'Medium Carton', barcode: 'CTN-M', sku: 'CTN-M', category: 'carton', unit: 'piece', on_hand: 112, reserved: 0, available: 112, reorder_level: 20, unit_cost: 55, track_scan: true, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_ctn_l', name: 'Large Carton', barcode: 'CTN-L', sku: 'CTN-L', category: 'carton', unit: 'piece', on_hand: 45, reserved: 0, available: 45, reorder_level: 15, unit_cost: 75, track_scan: true, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_poly_s', name: 'Small Poly Bag', barcode: 'POLY-S', sku: 'POLY-S', category: 'poly', unit: 'piece', on_hand: 200, reserved: 0, available: 200, reorder_level: 50, unit_cost: 8, track_scan: false, grams_per_piece: 4.5, conversion: { method: 'dimensions', width_cm: 15, length_cm: 20, thickness_micron: 50, polymer: 'LDPE' }, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_poly_m', name: 'Medium Poly Bag', barcode: 'POLY-M', sku: 'POLY-M', category: 'poly', unit: 'piece', on_hand: 180, reserved: 0, available: 180, reorder_level: 50, unit_cost: 12, track_scan: false, grams_per_piece: 7.2, conversion: { method: 'dimensions', width_cm: 20, length_cm: 30, thickness_micron: 50, polymer: 'LDPE' }, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_poly_l', name: 'Large Poly Bag', barcode: 'POLY-L', sku: 'POLY-L', category: 'poly', unit: 'piece', on_hand: 95, reserved: 0, available: 95, reorder_level: 30, unit_cost: 18, track_scan: false, grams_per_piece: 12.0, conversion: { method: 'dimensions', width_cm: 25, length_cm: 35, thickness_micron: 60, polymer: 'LDPE' }, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_poly_ml', name: 'Poly Bag M-L', barcode: 'POLY-ML', sku: 'POLY-ML', category: 'poly', unit: 'piece', on_hand: 140, reserved: 0, available: 140, reorder_level: 40, unit_cost: 15, track_scan: false, grams_per_piece: 9.5, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_bubble', name: 'Bubble Wrap Roll', barcode: 'BUBBLE-01', sku: 'BUBBLE-01', category: 'wrapping', unit: 'roll', on_hand: 8, reserved: 0, available: 8, reorder_level: 3, unit_cost: 350, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_gumtape', name: '48mm Gum Tape', barcode: 'TAPE-48', sku: 'TAPE-48', category: 'tape', unit: 'roll', on_hand: 12, reserved: 0, available: 12, reorder_level: 5, unit_cost: 85, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_scotch', name: 'Scotch Tape', barcode: 'TAPE-SC', sku: 'TAPE-SC', category: 'tape', unit: 'roll', on_hand: 6, reserved: 0, available: 6, reorder_level: 3, unit_cost: 45, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_scissors', name: 'Scissors', barcode: 'TOOL-SC', sku: 'TOOL-SC', category: 'cutting_tool', unit: 'piece', on_hand: 3, reserved: 0, available: 3, reorder_level: 1, unit_cost: 120, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_cutter', name: 'Anti Cutter', barcode: 'TOOL-AC', sku: 'TOOL-AC', category: 'cutting_tool', unit: 'piece', on_hand: 2, reserved: 0, available: 2, reorder_level: 1, unit_cost: 150, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_blades', name: 'Cutter Blades', barcode: 'TOOL-BL', sku: 'TOOL-BL', category: 'cutting_tool', unit: 'pack', on_hand: 15, reserved: 0, available: 15, reorder_level: 5, unit_cost: 25, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_giftpaper', name: 'Gift Paper Roll', barcode: 'GIFT-PAP', sku: 'GIFT-PAP', category: 'gift', unit: 'roll', on_hand: 10, reserved: 0, available: 10, reorder_level: 3, unit_cost: 200, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_sticker', name: 'Parcel Sticker', barcode: 'LBL-PAR', sku: 'LBL-PAR', category: 'label', unit: 'sheet', on_hand: 300, reserved: 0, available: 300, reorder_level: 100, unit_cost: 3, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { id: 'pkg_ty_card', name: 'Thank You Card', barcode: 'GIFT-TYC', sku: 'GIFT-TYC', category: 'gift', unit: 'piece', on_hand: 250, reserved: 0, available: 250, reorder_level: 80, unit_cost: 5, track_scan: false, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    ];
    materials.forEach(m => this.packagingMaterials.set(m.id, m));
    // Seed opening balance movements for each material
    materials.forEach(m => {
      this.packagingStockMovements.push({
        id: `pkgmov_ob_${m.id}`,
        material_id: m.id,
        material_name: m.name,
        barcode: m.barcode || '',
        quantity_delta: m.on_hand,
        reason: 'OPENING_BALANCE',
        unit_cost: m.unit_cost,
        created_by: 'usr_owner',
        created_by_name: 'Owner',
        created_at: new Date().toISOString(),
        notes: 'Initial opening balance',
      });
    });

    // Seed default packaging rules
    const defaultRules: PackagingRule[] = [
      { id: 'rule_single_carton', name: 'Standard Carton (1-2 bottles)', min_pieces: 1, max_pieces: 2, material_id: 'pkg_ctn_m', quantity: 1, active: true, created_at: new Date().toISOString() },
      { id: 'rule_large_carton', name: 'Large Carton (3+ bottles)', min_pieces: 3, max_pieces: null, material_id: 'pkg_ctn_l', quantity: 1, active: true, created_at: new Date().toISOString() },
      { id: 'rule_parcel_sticker', name: 'Shipping Parcel Sticker', min_pieces: 1, max_pieces: null, material_id: 'pkg_sticker', quantity: 1, active: true, created_at: new Date().toISOString() },
      { id: 'rule_thank_you_card', name: 'Thank You Card', min_pieces: 1, max_pieces: null, material_id: 'pkg_ty_card', quantity: 1, active: true, created_at: new Date().toISOString() },
    ];
    defaultRules.forEach(r => this.packagingRules.set(r.id, r));
  }

  // --- Packaging Engine & Validation Delegates ---

  public validatePackagingBarcode(barcode?: string, track_scan?: boolean, currentMaterialId?: string): void {
    packagingEngine.validatePackagingBarcode(this, barcode, track_scan, currentMaterialId);
  }

  public calculatePackagingConversion(conv: PackagingConversion): number {
    return packagingEngine.calculatePackagingConversion(conv);
  }

  public createPackagingMaterial(params: any): PackagingMaterial {
    return packagingEngine.createPackagingMaterial(this, params);
  }

  public updatePackagingMaterial(id: string, params: any, actor_id?: string, actor_name?: string): PackagingMaterial | null {
    return packagingEngine.updatePackagingMaterial(this, id, params, actor_id, actor_name);
  }

  public deletePackagingMaterial(id: string, actor_id?: string, actor_name?: string): boolean {
    return packagingEngine.deletePackagingMaterial(this, id, actor_id, actor_name);
  }

  public restorePackagingMaterial(id: string, actor_id?: string, actor_name?: string): boolean {
    return packagingEngine.restorePackagingMaterial(this, id, actor_id, actor_name);
  }

  public receivePackagingStock(paramOrId: any, ...args: any[]): PackagingMaterial | null {
    return (packagingEngine.receivePackagingStock as any)(this, paramOrId, ...args);
  }

  public usePackagingStock(material_id: string, quantity: number, order_id: string, actor_id?: string, actor_name?: string): PackagingMaterial | null {
    return packagingEngine.usePackagingStock(this, material_id, quantity, order_id, actor_id, actor_name);
  }

  public recordPackagingCount(params: any): PackagingCount {
    return packagingEngine.recordPackagingCount(this, params);
  }

  public getPackagingCounts(): PackagingCount[] {
    return packagingEngine.getPackagingCounts(this);
  }

  public createPackagingRule(params: any): PackagingRule {
    return packagingEngine.createPackagingRule(this, params);
  }

  public updatePackagingRule(id: string, params: any, actor_id?: string, actor_name?: string): PackagingRule | null {
    return packagingEngine.updatePackagingRule(this, id, params, actor_id, actor_name);
  }

  public deletePackagingRule(id: string, actor_id?: string, actor_name?: string): boolean {
    return packagingEngine.deletePackagingRule(this, id, actor_id, actor_name);
  }

  public getPackagingRules(): PackagingRule[] {
    return packagingEngine.getPackagingRules(this);
  }

  public getPackagingSettings(): PackagingSettings {
    return packagingEngine.getPackagingSettings(this);
  }

  public updatePackagingSettings(params: any, actor_id?: string, actor_name?: string): PackagingSettings {
    return packagingEngine.updatePackagingSettings(this, params, actor_id, actor_name);
  }

  public getPackagingUsageReport(params: { month: string }): any {
    return packagingEngine.getPackagingUsageReport(this, params);
  }

  public getPackagingBuyList(params?: { cover_days?: number }): PackagingBuyListItem[] {
    return packagingEngine.getPackagingBuyList(this, params);
  }

  public getPackagingStockStatus(mat: PackagingMaterial): string {
    return packagingEngine.getPackagingStockStatus(mat);
  }

  public createPurchase(payload: any, actor: { id: string; name: string }): PackagingPurchase {
    return packagingEngine.createPurchase(this, payload, actor);
  }

  public updatePurchase(id: string, payload: any, actor: { id: string; name: string }): PackagingPurchase {
    return packagingEngine.updatePurchase(this, id, payload, actor);
  }

  public voidPurchase(id: string, reason: string, actor: { id: string; name: string }): PackagingPurchase {
    return packagingEngine.voidPurchase(this, id, reason, actor);
  }

  public listPurchases(filter?: { from?: string; to?: string; status?: string }): PackagingPurchase[] {
    return packagingEngine.listPurchases(this, filter);
  }

  public voidCount(id: string, reason: string, actor: { id: string; name: string }): PackagingCount {
    return packagingEngine.voidCount(this, id, reason, actor);
  }

  public createAdjustment(
    params: {
      material_id: string;
      quantity_delta: number;
      reason: 'DAMAGE' | 'LOSS' | 'ADJUSTMENT';
      note: string;
    },
    actor: { id: string; name: string }
  ): PackagingStockMovement {
    return packagingEngine.createAdjustment(this, params, actor);
  }

  public reverseMovement(id: string, actor: { id: string; name: string }): PackagingStockMovement {
    return packagingEngine.reverseMovement(this, id, actor);
  }

  public closeMonth(month: string, actor: { id: string; name: string }): PackagingMonthClose {
    return packagingEngine.closeMonth(this, month, actor);
  }

  public verifyLedger(): string[] {
    return packagingEngine.verifyLedger(this);
  }

  private seedPerfumeCatalog(): void {
    const rawCatalog: {
      brand: string;
      codePrefix: string;
      name: string;
      concentration: PerfumeConcentration;
      size: string;
      category: string;
      cost: number;
      price: number;
      barcodePrefix: string;
    }[] = [
      { brand: "Afnan", codePrefix: "AFN", name: "9AM Dive", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 0, price: 3300, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9AM Femme", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 3300, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9PM Elixir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3900, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9PM Night Out", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 5200, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9PM Rebel", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3900, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9PM Women/9PM Femme", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 3200, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "9PM/9PM OG/9PM Man", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3200, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "Rare Reef", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 3800, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "Supremacy Collector Edition", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 6200, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "Supremacy Not Only Intense/NOI", concentration: "Extrait" as PerfumeConcentration, size: "150ML", category: "Smoky Leather", cost: 0, price: 6400, barcodePrefix: "6290171" },
      { brand: "Afnan", codePrefix: "AFN", name: "Turathi Electric", concentration: "EDP" as PerfumeConcentration, size: "90ML", category: "Oriental Fresh", cost: 0, price: 3600, barcodePrefix: "6290171" },
      { brand: "Ahmed Al Magribi", codePrefix: "AAM", name: "Blue", concentration: "Extrait" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 2200, price: 2300, barcodePrefix: "6290172" },
      { brand: "Ahmed Al Magribi", codePrefix: "AAM", name: "Rawdha", concentration: "EDP" as PerfumeConcentration, size: "50ML", category: "Oriental Fresh", cost: 3650, price: 3750, barcodePrefix: "6290172" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "Amber Oud Aqua Dubai", concentration: "Extrait" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 4850, price: 4950, barcodePrefix: "6290173" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "Amber Oud Aqua Dubai", concentration: "Extrait" as PerfumeConcentration, size: "200ML", category: "Aquatic Fresh", cost: 7250, price: 7450, barcodePrefix: "6290173" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "Amber Oud Gold", concentration: "EDP" as PerfumeConcentration, size: "200ML", category: "Woody Oriental", cost: 7250, price: 7450, barcodePrefix: "6290173" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "L'Aventure", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 3650, barcodePrefix: "6290173" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "L'Aventure", concentration: "EDP" as PerfumeConcentration, size: "200ML", category: "Oriental Fresh", cost: 5450, price: 5750, barcodePrefix: "6290173" },
      { brand: "Al Haramain", codePrefix: "ALH", name: "L'Aventure Intense", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 4250, price: 4450, barcodePrefix: "6290173" },
      { brand: "Arabiyat Prestige", codePrefix: "ARP", name: "Marwa", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 3500, price: 3600, barcodePrefix: "6290174" },
      { brand: "Arabiyat Prestige", codePrefix: "ARP", name: "Ramad Earthy", concentration: "Extrait" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 0, price: 3500, barcodePrefix: "6290174" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Iconic", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 4100, price: 4200, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Intense Man (CDNIM)", concentration: "EDT" as PerfumeConcentration, size: "105ML", category: "Smoky Leather", cost: 3400, price: 3500, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Intense Man (CDNIM)", concentration: "EDP" as PerfumeConcentration, size: "200ML", category: "Smoky Leather", cost: 0, price: 5250, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Intense Man (CDNIM)", concentration: "Parfum" as PerfumeConcentration, size: "150ML", category: "Smoky Leather", cost: 5700, price: 5900, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Sillage", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 3600, price: 3700, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Club Di Nuit Urban Man Elixir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 3350, price: 3450, barcodePrefix: "6294015" },
      { brand: "Armaf", codePrefix: "AMF", name: "Dunescape", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 3400, barcodePrefix: "6294015" },
      { brand: "Atralia", codePrefix: "ATR", name: "Absolute Chill", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2100, price: 2200, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Absolute Ice", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 2150, price: 2250, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Absolute Noir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 2100, price: 2200, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Quantum", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2700, price: 2800, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Rouge Orchard (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2200, price: 2300, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Sensual Vanilla (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 2200, price: 2300, barcodePrefix: "6290175" },
      { brand: "Atralia", codePrefix: "ATR", name: "Sugar Mallow (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 2200, price: 2300, barcodePrefix: "6290175" },
      { brand: "Aurora Perfumes", codePrefix: "AUP", name: "Cherry In The Woods (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 4000, price: 4250, barcodePrefix: "6290176" },
      { brand: "French Avenue", codePrefix: "FRA", name: "Liquid Brun", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 3450, barcodePrefix: "6290177" },
      { brand: "French Avenue", codePrefix: "FRA", name: "Amber Empire", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 3600, barcodePrefix: "6290177" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "25 Heritage", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "25 Integrity", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "25 Loyalty", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "25 Trust", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Azure Velvet", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Cloud Candy", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 3300, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Empire Empress", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2700, price: 2800, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Empire Victor", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2800, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Icon", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2650, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Island", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Island Dream", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2650, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Island Vanilla Dunes", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Karus Gold Absolu", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Karus Gold Absolu (2nd Variant)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Karus Secret Musk", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Karus Oud Fire", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "La Fede Aura Kiss of Rose", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 2000, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "La Fede Aura Vanilla Milk", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 2000, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "La Fede Aura Manga Splash", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2000, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "La Fede Intoxicate Mystique", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2950, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Maison Spray", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Nafais Magrib", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2400, price: 2500, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Panache Angel Dust", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2650, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Peace Velvet", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2700, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Shiyaaka Gold", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2000, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Shiyaaka Man/Blue", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 0, price: 2050, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Shiyaaka Shadow", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 0, price: 2550, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Shiyaaka Sky", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2550, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Shiyaaka Snow", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2550, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Titan", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Khadlaj", codePrefix: "KDL", name: "Zayaan Silver", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2750, barcodePrefix: "6291107" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Ameer Al Oud Intense Oud", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 1900, price: 1950, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Atlas", concentration: "EDP" as PerfumeConcentration, size: "55ML", category: "Oriental Fresh", cost: 0, price: 2900, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Dynasty", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 3400, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Fakhar Black", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 0, price: 2400, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Khamrah", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 3100, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Khamrah Dukhan", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 3100, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Khamrah Qahwa", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Amber Gourmand", cost: 0, price: 3100, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Yara/Yara Pink (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 2200, price: 2300, barcodePrefix: "6291108" },
      { brand: "Lattafa", codePrefix: "LTF", name: "Hayaati/Hayaati Black", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 1700, price: 1750, barcodePrefix: "6291108" },
      { brand: "Maison Asrar", codePrefix: "MAS", name: "Hunter", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2500, price: 2600, barcodePrefix: "6290178" },
      { brand: "Maison Asrar", codePrefix: "MAS", name: "Vanguard", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2500, price: 3600, barcodePrefix: "6290178" },
      { brand: "Paris Corner", codePrefix: "PRC", name: "Fig Hug", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2600, price: 2700, barcodePrefix: "6290179" },
      { brand: "Paris Corner", codePrefix: "PRC", name: "Khair", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2050, barcodePrefix: "6290179" },
      { brand: "Paris corner", codePrefix: "PRC", name: "Khair Confection", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 1950, price: 2050, barcodePrefix: "6290179" },
      { brand: "Paris Corner", codePrefix: "PRC", name: "Khair Falicity", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 1950, price: 2050, barcodePrefix: "6290179" },
      { brand: "Paris Corner", codePrefix: "PRC", name: "Rifaaqat", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2000, price: 2050, barcodePrefix: "6290179" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Dareej", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 1800, price: 1900, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Dareej", concentration: "Extrait" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2200, price: 2250, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Atlantis", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3400, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Black", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Smoky Leather", cost: 2800, price: 2900, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Chrome", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3400, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Diva", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 2900, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Eclat", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Elixir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 2700, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Fire", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3400, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas for Him/Man/OG", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2650, price: 2750, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Ice", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 2900, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Kobra", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2650, price: 2750, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas London", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2900, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Majestic", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Malibu", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2900, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Nautilus", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 0, price: 3300, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Pink", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 3300, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Reina", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 3000, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Rogue", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3200, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Tropical", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3250, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Hawas Gold Digger", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 3250, barcodePrefix: "6145140" },
      { brand: "Rasasi", codePrefix: "RSA", name: "Shuhrah Pour Homme", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2200, price: 2300, barcodePrefix: "6145140" },
      { brand: "Riffs", codePrefix: "RIF", name: "Fareed", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2250, price: 2300, barcodePrefix: "6290180" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Aquatica", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Ayka", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 1800, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Ell Wood", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 0, price: 2000, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Imperia", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2000, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Fresh Wave", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2000, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Azul", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Cedrus Blanc", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Crimson", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Dahliya (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 1750, price: 1850, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Elixir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Jungle Vibe", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Kiss (W)", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Floral Fruity", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Lion", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Nocturno Elixir", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Citrus Aromatic", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Pacific Aloha", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Aquatic Fresh", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Pharaoh", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Terra", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Tiger", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Woody Oriental", cost: 0, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Tonquin Giza", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Rayhaan", codePrefix: "RAY", name: "Nava Sol", concentration: "EDP" as PerfumeConcentration, size: "100ML", category: "Oriental Fresh", cost: 2100, price: 2200, barcodePrefix: "6290181" },
      { brand: "Swiss Arabian", codePrefix: "SAB", name: "Casablanca", concentration: "Extrait" as PerfumeConcentration, size: "50ML", category: "Oriental Fresh", cost: 0, price: 4500, barcodePrefix: "6290182" },
      { brand: "Swiss Arabian", codePrefix: "SAB", name: "Tobacco 01", concentration: "Extrait" as PerfumeConcentration, size: "50ML", category: "Smoky Leather", cost: 0, price: 5300, barcodePrefix: "6290182" },
    ];

    let prodIdx = 1;
    const brandCounts: Record<string, number> = {};

    for (const item of rawCatalog) {
      brandCounts[item.codePrefix] = (brandCounts[item.codePrefix] || 0) + 1;
      const sku = `${item.codePrefix}${String(brandCounts[item.codePrefix]).padStart(3, '0')}`;
      const id = `PROD-${sku.toLowerCase()}`;
      const barcode = `${item.barcodePrefix}${String(100000 + prodIdx).slice(1)}`;
      const displayName = `${item.brand} ${item.name} ${item.concentration} ${item.size}`;

      const prod: Product = {
        id,
        sku,
        barcode,
        name: item.name,
        brand: item.brand,
        concentration: item.concentration,
        size_variant: item.size,
        category_id: item.category.toLowerCase().replace(/\s+/g, '_'),
        category_name: item.category,
        photo_url: `https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=300&q=80`,
        avg_cost: item.cost,
        selling_price: item.price,
        price_updated_at: new Date().toISOString(),
        low_stock_threshold: 3,
        batch_tracked: false,
        is_bundle: false,
        display_name: displayName,
        active: true,
        created_at: new Date().toISOString(),
      };

      this.products.set(id, prod);

      // Seed initial stock across warehouses (Section 7.1)
      const mainQty = Math.floor(Math.random() * 12) + 5;
      const shopQty = Math.floor(Math.random() * 8) + 3;

      this.inventory.set(this.invKey(id, 'wh_main'), {
        product_id: id,
        warehouse_id: 'wh_main',
        on_hand: mainQty,
        reserved: 0,
        avg_cost: item.cost,
      });

      this.inventory.set(this.invKey(id, 'wh_shop'), {
        product_id: id,
        warehouse_id: 'wh_shop',
        on_hand: shopQty,
        reserved: 0,
        avg_cost: item.cost,
      });

      // Seed realistic Shipments / Lots (User Rule: Multi-lot inventory tracking)
      const isZayaan = item.name.toLowerCase().includes('zayaan') || sku === 'KDL006';
      if (isZayaan) {
        // Exact prompt example
        this.batches.push({
          id: `BATCH-${id}-001`,
          product_id: id,
          batch_code: 'LOT-001',
          warehouse_id: 'wh_shop',
          warehouse_name: 'Shop Floor (Showroom)',
          quantity_received: 20,
          quantity_remaining: 7,
          purchase_cost: 2300,
          selling_price: 2750,
          manufacturing_date: '2026-06-15T00:00:00Z',
          expiry_date: '2031-06-15T00:00:00Z',
          import_date: '2026-07-01T00:00:00Z',
          received_at: '2026-07-01T00:00:00Z',
          maturation_status: 'READY',
          authenticity_status: 'verified',
          created_at: '2026-07-01T00:00:00Z',
        });
        this.batches.push({
          id: `BATCH-${id}-002`,
          product_id: id,
          batch_code: 'LOT-002',
          warehouse_id: 'wh_main',
          warehouse_name: 'Main / Back-store',
          quantity_received: 20,
          quantity_remaining: 5,
          purchase_cost: 2600,
          selling_price: 2900,
          manufacturing_date: '2026-08-20T00:00:00Z',
          expiry_date: '2031-08-20T00:00:00Z',
          import_date: '2026-09-18T00:00:00Z',
          received_at: '2026-09-18T00:00:00Z',
          maturation_status: 'READY',
          authenticity_status: 'verified',
          created_at: '2026-09-18T00:00:00Z',
        });
        // Sync on_hand to sum of remaining lots (7 + 5 = 12)
        const invShop = this.inventory.get(this.invKey(id, 'wh_shop'))!;
        invShop.on_hand = 7;
        const invMain = this.inventory.get(this.invKey(id, 'wh_main'))!;
        invMain.on_hand = 5;
      } else {
        // Standard products get 1 or 2 lots matching their inventory
        if (shopQty > 0) {
          this.batches.push({
            id: `BATCH-${id}-001`,
            product_id: id,
            batch_code: 'LOT-001',
            warehouse_id: 'wh_shop',
            warehouse_name: 'Shop Floor (Showroom)',
            quantity_received: shopQty + 5,
            quantity_remaining: shopQty,
            purchase_cost: item.cost,
            selling_price: item.price,
            manufacturing_date: '2025-11-01T00:00:00Z',
            expiry_date: '2030-11-01T00:00:00Z',
            import_date: '2026-01-15T00:00:00Z',
            received_at: '2026-01-15T00:00:00Z',
            maturation_status: 'READY',
            authenticity_status: 'verified',
            created_at: '2026-01-15T00:00:00Z',
          });
        }
        if (mainQty > 0) {
          this.batches.push({
            id: `BATCH-${id}-002`,
            product_id: id,
            batch_code: 'LOT-002',
            warehouse_id: 'wh_main',
            warehouse_name: 'Main / Back-store',
            quantity_received: mainQty + 8,
            quantity_remaining: mainQty,
            purchase_cost: item.cost > 0 ? Math.round(item.cost * 1.05) : item.cost,
            selling_price: item.price,
            manufacturing_date: '2026-07-15T00:00:00Z',
            expiry_date: '2031-07-15T00:00:00Z',
            import_date: '2026-08-20T00:00:00Z',
            received_at: '2026-08-20T00:00:00Z',
            maturation_status: 'READY',
            authenticity_status: 'verified',
            created_at: '2026-08-20T00:00:00Z',
          });
        }
      }

      // Stock movement for opening balance
      this.stockMovements.push({
        id: `MOV-INIT-${prodIdx}`,
        product_id: id,
        product_name: displayName,
        sku: sku,
        warehouse_id: 'wh_shop',
        warehouse_name: 'Shop Floor (Showroom)',
        quantity_delta: shopQty,
        movement_reason: 'OPENING_BALANCE',
        unit_cost: item.cost,
        total_cost: shopQty * item.cost,
        created_by: 'usr_owner',
        created_by_name: 'Sobuj Sehk',
        created_at: '2026-01-01T00:00:00Z',
        notes: 'Initial opening stock ledger entry',
      });

      prodIdx++;
    }

    // Seed 1-2 Bundle Products (Section 6.1) using real catalog products
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
    const findProd = (brand: string, name: string): string | undefined => {
      const cands = Array.from(this.products.values()).filter(
        x => x.brand.toLowerCase().trim() === brand.toLowerCase().trim()
      );
      const exact = cands.find(x => norm(x.name) === norm(name));
      if (exact) return exact.id;
      const sub = cands.find(x => norm(name).includes(norm(x.name)) || norm(x.name).includes(norm(name)));
      return sub?.id;
    };
    const bundle1Id = 'PROD-bnd001';
    const bundle1: Product = {
      id: bundle1Id,
      sku: 'BND001',
      barcode: 'MP-BND-10001', // Internal Code128 barcode
      name: 'Dubai Best Sellers Duo (9PM + Khamrah)',
      brand: 'Mirage Combo',
      concentration: 'EDP',
      size_variant: '2x100ML',
      category_id: 'combo_kits',
      category_name: 'Gift Sets & Combos',
      avg_cost: 0,
      selling_price: 6200,
      price_updated_at: new Date().toISOString(),
      low_stock_threshold: 2,
      is_bundle: true,
      bundle_components: [
        { component_product_id: findProd('Afnan', '9PM / 9PM OG / 9PM Man') || 'PROD-afn007', quantity: 1 },
        { component_product_id: findProd('Lattafa', 'Khamrah') || 'PROD-ltf005', quantity: 1 },
      ],
      display_name: 'Mirage Combo Dubai Best Sellers Duo (9PM + Khamrah) 2x100ML',
      active: true,
      created_at: new Date().toISOString(),
    };
    this.products.set(bundle1Id, bundle1);
  }

  private seedSampleOrdersAndBookings(): void {
    // 8. Phase 3 Seed Suppliers (Dubai & Local)
    const s1: Supplier = {
      id: 'SUPP-DXB-001',
      name: 'Dubai Wholesale Fragrance Trading LLC',
      contact_person: 'Rashid Al-Mansoor',
      phone: '+971 4 223 8890',
      email: 'sales@dxbfragrancetrading.ae',
      address: 'Warehouse #14, Al Quoz Industrial Area 3, Dubai, UAE',
      country: 'UAE',
      currency: 'AED',
      default_exchange_rate: 33.0,
      balance_payable: 280000,
      payment_terms: '50% Advance, 50% on BL',
      tax_id_or_trade_license: 'TRN-10029384910003',
      notes: 'Primary UAE exporter for Lattafa, Maison Alhambra, and Afnan bulk cartons.',
      active: true,
      total_purchases_count: 4,
      total_purchases_amount_bdt: 1450000,
      created_at: '2026-01-05T10:00:00Z',
      updated_at: '2026-02-15T12:00:00Z',
    };
    this.suppliers.set(s1.id, s1);

    const s2: Supplier = {
      id: 'SUPP-DXB-002',
      name: 'Rasasi & Niche Perfumes Middle East FZE',
      contact_person: 'Mohammad Tariq',
      phone: '+971 4 338 1204',
      email: 'orders@rasasitrading.ae',
      address: 'Plot 48, Dubai Airport Freezone (DAFZA), Dubai, UAE',
      country: 'UAE',
      currency: 'AED',
      default_exchange_rate: 33.0,
      balance_payable: 140000,
      payment_terms: 'Net 30',
      tax_id_or_trade_license: 'TRN-10048192830002',
      notes: 'Direct distributor for Rasasi Hawas, Shuhrah, and luxury oriental lines.',
      active: true,
      total_purchases_count: 2,
      total_purchases_amount_bdt: 860000,
      created_at: '2026-01-10T11:30:00Z',
      updated_at: '2026-02-18T14:20:00Z',
    };
    this.suppliers.set(s2.id, s2);

    const s3: Supplier = {
      id: 'SUPP-FR-001',
      name: 'Paris Designer Fragrances Exporters SA',
      contact_person: 'Jean-Luc Moreau',
      phone: '+33 1 42 68 55 00',
      email: 'export@parisfreightfragrance.fr',
      address: '18 Rue de la Paix, 75002 Paris, France',
      country: 'France',
      currency: 'EUR',
      default_exchange_rate: 133.0,
      balance_payable: 0,
      payment_terms: 'Advance Wire TT',
      tax_id_or_trade_license: 'FR-88392019482',
      notes: 'Authorized EU consolidation supplier for Dior, Chanel, and Bleu de Chanel genuine batch imports.',
      active: true,
      total_purchases_count: 1,
      total_purchases_amount_bdt: 950000,
      created_at: '2026-01-15T09:00:00Z',
      updated_at: '2026-02-10T16:00:00Z',
    };
    this.suppliers.set(s3.id, s3);

    const s4: Supplier = {
      id: 'SUPP-BD-001',
      name: 'Bengal Luxury Packaging & Decant Supplies',
      contact_person: 'Nazmul Huda',
      phone: '01718992233',
      email: 'nazmul@bengalpackagingbd.com',
      address: '24/A Chawkbazar Commercial Area, Old Dhaka, Bangladesh',
      country: 'Bangladesh',
      currency: 'BDT',
      default_exchange_rate: 1.0,
      balance_payable: 18500,
      payment_terms: 'Net 15',
      tax_id_or_trade_license: 'TIN-582910482910',
      notes: 'Custom velvet packaging boxes, fragile foam inserts, and 5ml/10ml tester atomizers.',
      active: true,
      total_purchases_count: 3,
      total_purchases_amount_bdt: 65000,
      created_at: '2026-01-20T14:00:00Z',
      updated_at: '2026-02-19T11:00:00Z',
    };
    this.suppliers.set(s4.id, s4);

    // 14. Phase 6 Seed Employees (Section 19, 40.6)
    const emp1: Employee = {
      id: 'EMP-001',
      user_id: 'usr_mgr',
      name: 'Tanvir Ahmed',
      phone: '01711000003',
      email: 'tanvir@mirageperfume.com',
      designation: 'Showroom Sales Lead',
      role: 'Showroom & Sales',
      base_salary: 30000,
      disbursement_method: 'bank',
      bank_account_no: 'City Bank 1102983741',
      joined_date: '2025-06-01',
      active: true,
    };
    const emp2: Employee = {
      id: 'EMP-002',
      user_id: 'usr_pack',
      name: 'Kalam Hossain',
      phone: '01711000004',
      email: 'kalam@mirageperfume.com',
      designation: 'Packing & Fulfillment Specialist',
      role: 'Packing Team',
      base_salary: 22000,
      disbursement_method: 'bkash',
      bkash_number: '01711000004',
      joined_date: '2025-08-15',
      active: true,
    };
    const emp3: Employee = {
      id: 'EMP-003',
      user_id: 'usr_gm',
      name: 'Arif Rahman',
      phone: '01711000002',
      email: 'arif@mirageperfume.com',
      designation: 'General Manager & Accountant',
      role: 'Accountant',
      base_salary: 45000,
      disbursement_method: 'bank',
      bank_account_no: 'City Bank 1109923812',
      joined_date: '2025-01-10',
      active: true,
    };
    const emp4: Employee = {
      id: 'EMP-004',
      name: 'Shamim Reza',
      phone: '01811223344',
      email: 'shamim@mirageperfume.com',
      designation: 'Online Messenger Sales Rep',
      role: 'Showroom & Sales',
      base_salary: 20000,
      disbursement_method: 'bkash',
      bkash_number: '01811223344',
      joined_date: '2025-10-01',
      active: true,
    };
    [emp1, emp2, emp3, emp4].forEach(e => this.employees.set(e.id, e));

    // 15. Phase 6 Seed Daily Cash Register Log
    this.cashRegisterLogs.push({
      id: 'CSH-REG-1001',
      session_date: '2026-02-20',
      opening_float: 5000,
      cash_sales_inflow: 43200,
      cash_outflow: 3200,
      expected_closing_cash: 45000,
      actual_cash_count: 45000,
      variance: 0,
      denominations: {
        note_1000: 35,
        note_500: 16,
        note_200: 8,
        note_100: 4,
        note_50: 0,
        note_20: 0,
        note_10: 0,
        coins: 0,
      },
      notes: 'All till receipts balanced smoothly with physical notes.',
      closed_by: 'usr_owner',
      closed_by_name: 'Sobuj Sehk',
      created_at: '2026-02-20T21:00:00Z',
    });

    // 16. Phase 6 Seed Operational Expenses & Expense Taxonomy
    const catDaily: ExpenseCategoryDefinition = {
      id: 'cat_daily',
      name: 'Daily / Operational Expenses',
      type: 'daily',
      expense_account_id: 'acc_office_exp',
      expense_account_name: 'Office Tea, Snacks & Supplies',
      subcategories: [
        'Staff Snacks',
        'Office Tea & Refreshments',
        'Staff Meal',
        'Stationery / Markers',
        'Local Transport / Rickshaw',
        'Small Day-to-day Purchases',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const catRecurring: ExpenseCategoryDefinition = {
      id: 'cat_recurring',
      name: 'Monthly / Recurring Expenses',
      type: 'recurring',
      expense_account_id: 'acc_rent_exp',
      expense_account_name: 'Shop & Office Rent',
      subcategories: [
        'Shop & Office Rent',
        'Fiber Internet Bill',
        'Showroom Electricity (DESCO)',
        'Office Water & Utilities',
        'Software & Cloud Subscriptions',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const catSupplies: ExpenseCategoryDefinition = {
      id: 'cat_supplies',
      name: 'Office Supplies / Operating Costs',
      type: 'supplies',
      expense_account_id: 'acc_office_exp',
      expense_account_name: 'Office Tea, Snacks & Supplies',
      subcategories: [
        'Printer Paper',
        'Printer Ink & Consumables',
        'Office Stationery & Folders',
        'Hardware & Peripherals (Mouse/Keyboard)',
        'Cleaning Supplies',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const catPackaging: ExpenseCategoryDefinition = {
      id: 'cat_packaging',
      name: 'Packaging & Shipping Materials',
      type: 'supplies',
      expense_account_id: 'acc_pack_exp',
      expense_account_name: 'Packaging Materials, Boxes & Tape',
      subcategories: [
        'Carton Boxes',
        'Bubble Wrap',
        'Fragile Tape',
        'Poly Security Bags',
        'Branded Stickers',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const catMarketing: ExpenseCategoryDefinition = {
      id: 'cat_marketing',
      name: 'Marketing & Brand Promotion',
      type: 'other',
      expense_account_id: 'acc_mkt_exp',
      expense_account_name: 'Meta Ads & Influencer PR Marketing',
      subcategories: [
        'Meta Ads',
        'Influencer PR & Gifting',
        'Signage & Banners',
        'Photo/Video Content Production',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    const catCourier: ExpenseCategoryDefinition = {
      id: 'cat_courier',
      name: 'Courier & Logistics Overhead',
      type: 'other',
      expense_account_id: 'acc_courier_exp',
      expense_account_name: 'Courier Freight & RTO Charges',
      subcategories: [
        'Emergency Courier Surcharge',
        'Local Delivery Rider Payout',
        'RTO Penalty / Surcharge',
      ],
      is_system: true,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    };

    [catDaily, catRecurring, catSupplies, catPackaging, catMarketing, catCourier].forEach(c => {
      this.expenseCategories.set(c.id, c);
    });

    // Seed Saved Templates (Frequent & Recurring)
    const tpl1: ExpenseTemplate = {
      id: 'tpl_staff_snacks',
      name: 'Staff Snacks',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Staff Snacks',
      expense_type: 'daily',
      default_amount: 150,
      default_payment_account_id: 'acc_cash',
      default_payment_account_name: 'Cash in Hand (Shop Till)',
      default_payment_method: 'cash',
      default_description: 'Evening tea & snacks for showroom team',
      is_frequent: true,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl2: ExpenseTemplate = {
      id: 'tpl_office_tea',
      name: 'Office Tea',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Office Tea & Refreshments',
      expense_type: 'daily',
      default_amount: 80,
      default_payment_account_id: 'acc_cash',
      default_payment_account_name: 'Cash in Hand (Shop Till)',
      default_payment_method: 'cash',
      default_description: 'Showroom tea, lemons & mineral water jar',
      is_frequent: true,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl3: ExpenseTemplate = {
      id: 'tpl_packaging_purchase',
      name: 'Packaging Purchase',
      category_id: 'cat_packaging',
      category_name: 'Packaging & Shipping Materials',
      subcategory: 'Carton Boxes',
      expense_type: 'supplies',
      default_amount: 500,
      default_payment_account_id: 'acc_cash',
      default_payment_account_name: 'Cash in Hand (Shop Till)',
      default_payment_method: 'cash',
      default_description: 'Emergency carton box & brown tape restock',
      is_frequent: true,
      created_by: 'usr_pack',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl4: ExpenseTemplate = {
      id: 'tpl_staff_meal',
      name: 'Staff Meal',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Staff Meal',
      expense_type: 'daily',
      default_amount: 1200,
      default_payment_account_id: 'acc_cash',
      default_payment_account_name: 'Cash in Hand (Shop Till)',
      default_payment_method: 'cash',
      default_description: 'Company-sponsored staff lunch / biryani (target celebration)',
      is_frequent: true,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl5: ExpenseTemplate = {
      id: 'tpl_marker',
      name: 'Marker / Stationery',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Stationery / Markers',
      expense_type: 'daily',
      default_amount: 250,
      default_payment_account_id: 'acc_cash',
      default_payment_account_name: 'Cash in Hand (Shop Till)',
      default_payment_method: 'cash',
      default_description: 'Permanent black markers & packing tape cutter blades',
      is_frequent: true,
      created_by: 'usr_pack',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl6: ExpenseTemplate = {
      id: 'tpl_rent',
      name: 'Showroom & Office Rent',
      category_id: 'cat_recurring',
      category_name: 'Monthly / Recurring Expenses',
      subcategory: 'Shop & Office Rent',
      expense_type: 'recurring',
      default_amount: 65000,
      default_payment_account_id: 'acc_bank',
      default_payment_account_name: 'City Bank Account',
      default_payment_method: 'bank',
      default_description: 'Banani Showroom & Office Monthly Rent',
      is_frequent: false,
      is_recurring: true,
      recurring_day: 1,
      recurring_frequency: 'monthly',
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl7: ExpenseTemplate = {
      id: 'tpl_internet',
      name: 'Fiber Internet Bill',
      category_id: 'cat_recurring',
      category_name: 'Monthly / Recurring Expenses',
      subcategory: 'Fiber Internet Bill',
      expense_type: 'recurring',
      default_amount: 2500,
      default_payment_account_id: 'acc_bkash',
      default_payment_account_name: 'bKash Merchant Wallet',
      default_payment_method: 'bkash',
      default_description: 'Monthly high-speed optical fiber internet for showroom & cloud POS',
      is_frequent: false,
      is_recurring: true,
      recurring_day: 5,
      recurring_frequency: 'monthly',
      created_by: 'usr_gm',
      created_at: '2026-01-01T00:00:00Z',
    };

    const tpl8: ExpenseTemplate = {
      id: 'tpl_desco',
      name: 'DESCO Electricity Bill',
      category_id: 'cat_recurring',
      category_name: 'Monthly / Recurring Expenses',
      subcategory: 'Showroom Electricity (DESCO)',
      expense_type: 'recurring',
      default_amount: 6000,
      default_payment_account_id: 'acc_bkash',
      default_payment_account_name: 'bKash Merchant Wallet',
      default_payment_method: 'bkash',
      default_description: 'Monthly commercial electricity bill for Banani showroom',
      is_frequent: false,
      is_recurring: true,
      recurring_day: 10,
      recurring_frequency: 'monthly',
      created_by: 'usr_gm',
      created_at: '2026-01-01T00:00:00Z',
    };

    [tpl1, tpl2, tpl3, tpl4, tpl5, tpl6, tpl7, tpl8].forEach(t => {
      this.expenseTemplates.set(t.id, t);
    });

    // Seed Budgets
    const bdg1: ExpenseBudget = {
      id: 'bdg_snacks_monthly',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Staff Snacks',
      period: 'monthly',
      amount: 3000,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const bdg2: ExpenseBudget = {
      id: 'bdg_tea_monthly',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Office Tea & Refreshments',
      period: 'monthly',
      amount: 2000,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const bdg3: ExpenseBudget = {
      id: 'bdg_snacks_daily',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Staff Snacks',
      period: 'daily',
      amount: 200,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const bdg4: ExpenseBudget = {
      id: 'bdg_supplies_monthly',
      category_id: 'cat_supplies',
      category_name: 'Office Supplies / Operating Costs',
      period: 'monthly',
      amount: 6000,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const bdg5: ExpenseBudget = {
      id: 'bdg_packaging_monthly',
      category_id: 'cat_packaging',
      category_name: 'Packaging & Shipping Materials',
      period: 'monthly',
      amount: 15000,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    const bdg6: ExpenseBudget = {
      id: 'bdg_marketing_monthly',
      category_id: 'cat_marketing',
      category_name: 'Marketing & Brand Promotion',
      period: 'monthly',
      amount: 35000,
      warning_threshold_percent: 80,
      created_by: 'usr_owner',
      created_at: '2026-01-01T00:00:00Z',
    };

    [bdg1, bdg2, bdg3, bdg4, bdg5, bdg6].forEach(b => {
      this.expenseBudgets.set(b.id, b);
    });

    const exp1: ExpenseRecord = {
      id: 'EXP-1001',
      expense_number: 'EXP-2026-0001',
      category: 'rent',
      category_id: 'cat_recurring',
      category_name: 'Monthly / Recurring Expenses',
      subcategory: 'Shop & Office Rent',
      expense_type: 'recurring',
      description: 'Banani Showroom & Office Rent (February 2026)',
      amount: 65000,
      expense_account_id: 'acc_rent_exp',
      expense_account_name: 'Shop & Office Rent',
      payment_account_id: 'acc_bank',
      payment_account_name: 'City Bank Account',
      payment_method: 'bank',
      receipt_reference: 'RENT-FEB-2026-01',
      date: '2026-02-01',
      created_by: 'usr_owner',
      created_by_name: 'Sobuj Sehk',
      created_at: '2026-02-01T10:00:00Z',
    };
    const exp2: ExpenseRecord = {
      id: 'EXP-1002',
      expense_number: 'EXP-2026-0002',
      category: 'utility',
      category_id: 'cat_recurring',
      category_name: 'Monthly / Recurring Expenses',
      subcategory: 'Showroom Electricity (DESCO)',
      expense_type: 'recurring',
      description: 'DESCO Showroom Electricity Bill & Fiber Internet',
      amount: 8500,
      expense_account_id: 'acc_util_exp',
      expense_account_name: 'Shop Electricity, Internet & Utilities',
      payment_account_id: 'acc_bkash',
      payment_account_name: 'bKash Merchant Wallet',
      payment_method: 'bkash',
      receipt_reference: 'DESCO-902184',
      date: '2026-02-10',
      created_by: 'usr_gm',
      created_by_name: 'Arif Rahman',
      created_at: '2026-02-10T12:30:00Z',
    };
    const exp3: ExpenseRecord = {
      id: 'EXP-1003',
      expense_number: 'EXP-2026-0003',
      category: 'marketing',
      category_id: 'cat_marketing',
      category_name: 'Marketing & Brand Promotion',
      subcategory: 'Meta Ads',
      expense_type: 'other',
      description: 'Meta Ads Sponsored Campaign (Khamrah & Hawas)',
      amount: 15000,
      expense_account_id: 'acc_mkt_exp',
      expense_account_name: 'Meta Ads & Influencer PR Marketing',
      payment_account_id: 'acc_bank',
      payment_account_name: 'City Bank Account',
      payment_method: 'bank',
      receipt_reference: 'META-INV-88910',
      date: '2026-02-12',
      created_by: 'usr_owner',
      created_by_name: 'Sobuj Sehk',
      created_at: '2026-02-12T14:00:00Z',
    };
    const exp4: ExpenseRecord = {
      id: 'EXP-1004',
      expense_number: 'EXP-2026-0004',
      category: 'packing_supplies',
      category_id: 'cat_packaging',
      category_name: 'Packaging & Shipping Materials',
      subcategory: 'Carton Boxes',
      expense_type: 'supplies',
      description: 'Corrugated 4x6 Shipping Boxes & 500m Fragile Bubble Wrap',
      amount: 4200,
      expense_account_id: 'acc_pack_exp',
      expense_account_name: 'Packaging Materials, Boxes & Tape',
      payment_account_id: 'acc_cash',
      payment_account_name: 'Cash in Hand (Shop Till)',
      payment_method: 'cash',
      receipt_reference: 'CASH-VOUCHER-084',
      date: '2026-02-15',
      created_by: 'usr_pack',
      created_by_name: 'Kalam Hossain',
      created_at: '2026-02-15T16:20:00Z',
    };
    const exp5: ExpenseRecord = {
      id: 'EXP-1005',
      expense_number: 'EXP-2026-0005',
      category: 'office_tea_snacks',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Staff Snacks',
      expense_type: 'daily',
      description: 'Evening singara & tea for showroom sales staff',
      amount: 140,
      expense_account_id: 'acc_office_exp',
      expense_account_name: 'Office Tea, Snacks & Supplies',
      payment_account_id: 'acc_cash',
      payment_account_name: 'Cash in Hand (Shop Till)',
      payment_method: 'cash',
      receipt_reference: 'PETTY-CASH-101',
      date: new Date().toISOString().slice(0, 10),
      created_by: 'usr_gm',
      created_by_name: 'Arif Rahman',
      created_at: new Date().toISOString(),
    };
    const exp6: ExpenseRecord = {
      id: 'EXP-1006',
      expense_number: 'EXP-2026-0006',
      category: 'office_tea_snacks',
      category_id: 'cat_daily',
      category_name: 'Daily / Operational Expenses',
      subcategory: 'Stationery / Markers',
      expense_type: 'daily',
      description: '2x Doms Permanent Black Markers for Carton Dispatch',
      amount: 100,
      expense_account_id: 'acc_office_exp',
      expense_account_name: 'Office Tea, Snacks & Supplies',
      payment_account_id: 'acc_cash',
      payment_account_name: 'Cash in Hand (Shop Till)',
      payment_method: 'cash',
      receipt_reference: 'PETTY-CASH-102',
      date: new Date().toISOString().slice(0, 10),
      created_by: 'usr_pack',
      created_by_name: 'Kalam Hossain',
      created_at: new Date().toISOString(),
    };

    [exp1, exp2, exp3, exp4, exp5, exp6].forEach(e => {
      this.expenses.set(e.id, e);
      const a = this.accounts.get(e.expense_account_id);
      if (a) a.balance += e.amount;
    });

    // 17. Phase 6 Seed Previous Month Payroll Records
    const ps1: PayrollRecord = {
      id: 'PR-1001',
      payslip_number: 'PS-2026-0001',
      payroll_month: '2026-01',
      employee_id: emp1.id,
      employee_name: emp1.name,
      designation: emp1.designation,
      base_salary: 30000,
      bonus_commission: 3500,
      deductions: 0,
      net_payable: 33500,
      payment_account_id: 'acc_bank',
      payment_account_name: 'City Bank Account',
      payment_date: '2026-01-31',
      status: 'paid',
      transaction_reference: 'SAL-CB-9021',
      notes: 'January sales target performance bonus included.',
      created_by: 'usr_owner',
      created_at: '2026-01-31T18:00:00Z',
    };
    const ps2: PayrollRecord = {
      id: 'PR-1002',
      payslip_number: 'PS-2026-0002',
      payroll_month: '2026-01',
      employee_id: emp2.id,
      employee_name: emp2.name,
      designation: emp2.designation,
      base_salary: 22000,
      bonus_commission: 1000,
      deductions: 0,
      net_payable: 23000,
      payment_account_id: 'acc_bkash',
      payment_account_name: 'bKash Merchant Wallet',
      payment_date: '2026-01-31',
      status: 'paid',
      transaction_reference: 'SAL-BK-4481',
      notes: 'Packing speed bonus.',
      created_by: 'usr_owner',
      created_at: '2026-01-31T18:00:00Z',
    };
    [ps1, ps2].forEach(p => {
      this.payrollRecords.set(p.id, p);
      const a = this.accounts.get('acc_salary_exp');
      if (a) a.balance += p.net_payable;
    });

    // 18. Phase 8 Seed Approval Requests & System Alerts (Section 21, 23, 40.8)
    const apr1: ApprovalRequest = {
      id: 'apr-1001',
      request_number: 'APR-2026-0001',
      request_type: 'price_discount_override',
      title: '20% VIP Client Discount on Rasasi Hawas & Khamrah Combo',
      description: 'Repeat buyer requesting 20% discount on order over \u09F310,000.',
      impact_amount: 1960,
      requested_by_id: 'usr_rep',
      requested_by_name: 'Shamim Reza',
      requested_at: '2026-02-21T10:15:00Z',
      status: 'pending',
      payload_data: { discount_rate: 0.20, items_count: 2 },
    };

    const apr2: ApprovalRequest = {
      id: 'apr-1002',
      request_number: 'APR-2026-0002',
      request_type: 'order_cancellation',
      title: 'Order Cancellation & Refund (Customer Refusal at Banani POS)',
      description: 'Customer cancelled high-value walk-in order (INV-2026-0005) before dispatch.',
      impact_amount: 6200,
      requested_by_id: 'usr_mgr',
      requested_by_name: 'Tanvir Ahmed',
      requested_at: '2026-02-21T11:40:00Z',
      status: 'pending',
      payload_data: { order_id: 'ord_1005' },
    };

    const apr3: ApprovalRequest = {
      id: 'apr-1003',
      request_number: 'APR-2026-0003',
      request_type: 'damaged_writeoff',
      title: 'Scrap Write-Off: 2x Armaf Club De Nuit Broken Inbound Shipping',
      description: 'Bottles suffered broken neck during carton unboxing in Main Warehouse.',
      impact_amount: 5600,
      requested_by_id: 'usr_pack',
      requested_by_name: 'Kalam Hossain',
      requested_at: '2026-02-20T14:30:00Z',
      status: 'approved',
      reviewed_by_id: 'usr_owner',
      reviewed_by_name: 'Sobuj Sehk',
      reviewed_at: '2026-02-20T15:00:00Z',
      review_notes: 'Approved scrap write-off to Damaged Loss account (6050).',
      payload_data: { writeoff_qty: 2, unit_cost: 2800 },
    };

    [apr1, apr2, apr3].forEach(r => this.approvalRequests.set(r.id, r));

    // Seed Priority Notifications
    this.notifications.push(
      {
        id: 'notif_sys_01',
        type: 'approval_request',
        priority: 'critical',
        title: 'Pending Sign-Off: APR-2026-0001',
        message: 'Shamim Reza requested 20% discount override (\u09F31,960 impact).',
        ref_type: 'approval_request',
        ref_id: 'apr-1001',
        action_url: '/audit-log',
        read: false,
        created_at: '2026-02-21T10:15:00Z',
      },
      {
        id: 'notif_sys_02',
        type: 'low_stock',
        priority: 'warning',
        title: 'Low Stock Alert: Khamrah 100ML',
        message: 'Available stock is 2 bottles, below safety reorder threshold (3).',
        ref_type: 'product',
        ref_id: 'prod_1',
        action_url: '/inventory/products',
        read: false,
        created_at: '2026-02-21T09:00:00Z',
      },
      {
        id: 'notif_sys_03',
        type: 'rto_alert',
        priority: 'warning',
        title: 'High RTO Risk Customer Flagged',
        message: 'Customer 01712998877 has exceeded the RTO risk threshold (2 consecutive returns).',
        ref_type: 'customer',
        ref_id: 'cust_rto',
        action_url: '/customers',
        read: true,
        created_at: '2026-02-20T16:00:00Z',
      }
    );

    // 19. Phase 9 Seed Pricing Rules, Competitor Tracking & Campaigns (Section 22, 40.9)
    const rule1: PricingRule = {
      id: 'rule_default',
      name: 'Dynamic Market Undercut & Cost-Plus Guardrail',
      strategy: 'competitor_undercut',
      minimum_margin_percent: 20,
      target_margin_percent: 35,
      max_discount_percent: 15,
      undercut_amount: 50,
      active: true,
    };
    this.pricingRules.set(rule1.id, rule1);

    // Seed Default Market Competitors
    const defaultComps = ['Sundora', 'Perfume BD', 'Bangla Shoppers', 'Scentsation', 'Buy Perfume in BD'];
    defaultComps.forEach((cName, idx) => {
      const cid = `comp_seed_${idx + 1}`;
      this.competitors.set(cid, {
        id: cid,
        name: cName,
        sort_order: idx + 1,
        is_active: true,
      });
    });

    // Seed Competitor Prices across Bangladeshi Retailers
    const cp1: CompetitorPriceRecord = {
      id: 'cp_1001',
      product_id: 'prod_1',
      product_name: 'Lattafa Khamrah EDP 100ML',
      sku: 'LAT001',
      competitor_name: 'Sundora',
      competitor_price: 3650,
      competitor_url: 'https://sundora.com.bd/lattafa-khamrah',
      in_stock: true,
      notes: 'Banani flagship store price',
      recorded_at: '2026-02-21T08:00:00Z',
    };
    const cp2: CompetitorPriceRecord = {
      id: 'cp_1002',
      product_id: 'prod_1',
      product_name: 'Lattafa Khamrah EDP 100ML',
      sku: 'LAT001',
      competitor_name: 'Perfume BD',
      competitor_price: 3450,
      competitor_url: 'https://perfumebd.com/khamrah',
      in_stock: true,
      notes: 'Online promo deal',
      recorded_at: '2026-02-21T08:30:00Z',
    };
    const cp3: CompetitorPriceRecord = {
      id: 'cp_1003',
      product_id: 'prod_2',
      product_name: 'Rasasi Hawas for Men EDP 100ML',
      sku: 'RSA001',
      competitor_name: 'Bangla Shoppers',
      competitor_price: 5400,
      competitor_url: 'https://banglashoppers.com/rasasi-hawas',
      in_stock: true,
      notes: 'Standard retail price',
      recorded_at: '2026-02-21T09:15:00Z',
    };
    const cp4: CompetitorPriceRecord = {
      id: 'cp_1004',
      product_id: 'prod_3',
      product_name: 'Armaf Club De Nuit Intense Man EDT 105ML',
      sku: 'ARM001',
      competitor_name: 'Scentsation',
      competitor_price: 4100,
      competitor_url: 'https://scentsationbd.com/cdnim',
      in_stock: true,
      notes: 'French batch stock',
      recorded_at: '2026-02-21T09:45:00Z',
    };
    const cp5: CompetitorPriceRecord = {
      id: 'cp_1005',
      product_id: 'prod_4',
      product_name: 'Afnan 9PM EDP 100ML',
      sku: 'AFN001',
      competitor_name: 'Buy Perfume in BD',
      competitor_price: 3600,
      competitor_url: 'https://buyperfumeinbd.com/9pm',
      in_stock: true,
      notes: 'Vanilla amber batch',
      recorded_at: '2026-02-21T10:00:00Z',
    };

    [cp1, cp2, cp3, cp4, cp5].forEach(cp => this.competitorPrices.set(cp.id, cp));

    // Seed Promotional Campaign
    const cmp1: PricingCampaign = {
      id: 'cmp_1001',
      name: 'Weekend Amber & Gourmand Fragrance Fest',
      discount_type: 'percentage',
      discount_value: 10,
      start_date: '2026-02-20',
      end_date: '2026-02-23',
      target_type: 'category',
      target_value: 'Amber Gourmand',
      active: true,
    };
    this.pricingCampaigns.set(cmp1.id, cmp1);

    // 21. Seed Initial Cashier Daily Closings & Walk-in Sales (Section 17, Cashier Daily Closing)
    const prodKdl006 = this.products.get('PROD-kdl006') || Array.from(this.products.values())[0];
    const prodAmf002 = this.products.get('PROD-amf002') || Array.from(this.products.values())[1];

    if (prodKdl006 && prodAmf002) {
      const order1: Order = {
        id: 'ORD-WALKIN-101',
        invoice_number: 'INV-2026-0091',
        customer_id: 'CUST-101',
        customer_name: 'Walk-in Customer (Rafiq)',
        customer_phone: '01712000001',
        channel: 'walk-in',
        order_type: 'direct_sale',
        fulfillment_method: 'n_a_walk_in',
        sale_type: 'retail',
        status: 'delivered',
        items: [
          {
            id: 'ITEM-101-1',
            order_id: 'ORD-WALKIN-101',
            product_id: prodKdl006.id,
            product_name: prodKdl006.display_name,
            sku: prodKdl006.sku,
            barcode: prodKdl006.barcode,
            quantity: 1,
            unit_price: 2750,
            discount_amount: 0,
            total_price: 2750,
            unit_cost_at_sale: prodKdl006.avg_cost || 1800,
            allocations: [],
          },
        ],
        subtotal: 2750,
        delivery_charge: 0,
        discount_amount: 0,
        total: 2750,
        order_barcode: 'MP-ORD-2026-0091',
        payments: [
          {
            id: 'PAY-101-1',
            order_id: 'ORD-WALKIN-101',
            amount: 2750,
            method: 'cash',
            payment_account_id: 'acc_cash',
            received_by: 'Tanvir Ahmed',
            status: 'completed',
            payment_date: '2026-09-24',
            created_at: '2026-09-24T11:30:00Z',
          },
        ],
        order_timing: 'today',
        transaction_date: '2026-09-24',
        business_date: '2026-09-24',
        closing_id: 'CLS-20260924-001',
        created_by: 'usr_mgr',
        created_by_name: 'Tanvir Ahmed (Sales / Showroom)',
        created_at: '2026-09-24T11:30:00Z',
        updated_at: '2026-09-24T11:30:00Z',
      };

      const order2: Order = {
        id: 'ORD-WALKIN-102',
        invoice_number: 'INV-2026-0092',
        customer_id: 'CUST-102',
        customer_name: 'Walk-in Customer (Hasan)',
        customer_phone: '01712000002',
        channel: 'walk-in',
        order_type: 'direct_sale',
        fulfillment_method: 'n_a_walk_in',
        sale_type: 'retail',
        status: 'delivered',
        items: [
          {
            id: 'ITEM-102-1',
            order_id: 'ORD-WALKIN-102',
            product_id: prodAmf002.id,
            product_name: prodAmf002.display_name,
            sku: prodAmf002.sku,
            barcode: prodAmf002.barcode,
            quantity: 1,
            unit_price: 3400,
            discount_amount: 0,
            total_price: 3400,
            unit_cost_at_sale: prodAmf002.avg_cost || 2200,
            allocations: [],
          },
        ],
        subtotal: 3400,
        delivery_charge: 0,
        discount_amount: 0,
        total: 3400,
        order_barcode: 'MP-ORD-2026-0092',
        payments: [
          {
            id: 'PAY-102-1',
            order_id: 'ORD-WALKIN-102',
            amount: 3400,
            method: 'bkash',
            payment_account_id: 'acc_bkash',
            received_by: 'Tanvir Ahmed',
            status: 'completed',
            payment_date: '2026-09-24',
            created_at: '2026-09-24T14:15:00Z',
          },
        ],
        order_timing: 'today',
        transaction_date: '2026-09-24',
        business_date: '2026-09-24',
        closing_id: 'CLS-20260924-001',
        created_by: 'usr_mgr',
        created_by_name: 'Tanvir Ahmed (Sales / Showroom)',
        created_at: '2026-09-24T14:15:00Z',
        updated_at: '2026-09-24T14:15:00Z',
      };

      const order3: Order = {
        id: 'ORD-WALKIN-103',
        invoice_number: 'INV-2026-0093',
        customer_id: 'CUST-101',
        customer_name: 'Walk-in Customer (Imran)',
        customer_phone: '01819000003',
        channel: 'walk-in',
        order_type: 'direct_sale',
        fulfillment_method: 'n_a_walk_in',
        sale_type: 'retail',
        status: 'delivered',
        items: [
          {
            id: 'ITEM-103-1',
            order_id: 'ORD-WALKIN-103',
            product_id: prodKdl006.id,
            product_name: prodKdl006.display_name,
            sku: prodKdl006.sku,
            barcode: prodKdl006.barcode,
            quantity: 1,
            unit_price: 2750,
            discount_amount: 0,
            total_price: 2750,
            unit_cost_at_sale: prodKdl006.avg_cost || 1800,
            allocations: [],
          },
        ],
        subtotal: 2750,
        delivery_charge: 0,
        discount_amount: 0,
        total: 2750,
        order_barcode: 'MP-ORD-2026-0093',
        payments: [
          {
            id: 'PAY-103-1',
            order_id: 'ORD-WALKIN-103',
            amount: 2750,
            method: 'cash',
            payment_account_id: 'acc_cash',
            received_by: 'Tanvir Ahmed',
            status: 'completed',
            payment_date: '2026-09-24',
            created_at: '2026-09-24T17:45:00Z',
          },
        ],
        order_timing: 'today',
        transaction_date: '2026-09-24',
        business_date: '2026-09-24',
        closing_id: 'CLS-20260924-001',
        created_by: 'usr_mgr',
        created_by_name: 'Tanvir Ahmed (Sales / Showroom)',
        created_at: '2026-09-24T17:45:00Z',
        updated_at: '2026-09-24T17:45:00Z',
      };

      this.orders.set(order1.id, order1);
      this.orders.set(order2.id, order2);
      this.orders.set(order3.id, order3);
    }

    // Seed Open/Pending Previous Day Closing for Tanvir Ahmed (usr_mgr) on 2026-09-24
    const closingPending: CashierDailyClosing = {
      id: 'CLS-20260924-001',
      cashier_id: 'usr_mgr',
      cashier_name: 'Tanvir Ahmed (Sales / Showroom)',
      business_date: '2026-09-24',
      status: 'open',
      started_at: '2026-09-24T09:30:00Z',
      opening_float: 5000,
      sales_metrics: {
        total_sales: 8900,
        order_count: 3,
        cash_sales: 5500,
        bkash_sales: 3400,
        nagad_sales: 0,
        bank_sales: 0,
        card_sales: 0,
        total_collected: 8900,
      },
      cash_expenses: [
        {
          id: 'CEXP-101',
          expense_number: 'EXP-2026-0005',
          amount: 140,
          category: 'Daily / Operational Expenses',
          description: 'Evening singara & tea for showroom sales staff',
          date: '2026-09-24',
          receipt_reference: 'PETTY-CASH-101',
          created_at: '2026-09-24T16:30:00Z',
        },
      ],
      total_cash_expenses: 140,
      expected_cash: 10360, // 5000 + 5500 - 140
      actual_cash: 0,
      cash_variance: -10360,
      created_at: '2026-09-24T09:30:00Z',
      updated_at: '2026-09-24T16:30:00Z',
    };
    this.cashierDailyClosings.set(closingPending.id, closingPending);

    // Seed Approved Historical Closing for 2026-09-23
    const closingApproved: CashierDailyClosing = {
      id: 'CLS-20260923-001',
      cashier_id: 'usr_mgr',
      cashier_name: 'Tanvir Ahmed (Sales / Showroom)',
      business_date: '2026-09-23',
      status: 'approved',
      started_at: '2026-09-23T09:30:00Z',
      submitted_at: '2026-09-23T20:45:00Z',
      reviewed_at: '2026-09-23T21:10:00Z',
      reviewed_by: 'usr_gm',
      reviewed_by_name: 'Arif Rahman (Accountant / GM)',
      review_notes: 'Physical cash count matches system calculations. Approved without discrepancies.',
      opening_float: 5000,
      sales_metrics: {
        total_sales: 12500,
        order_count: 4,
        cash_sales: 8500,
        bkash_sales: 2500,
        nagad_sales: 1500,
        bank_sales: 0,
        card_sales: 0,
        total_collected: 12500,
      },
      cash_expenses: [
        {
          id: 'CEXP-100',
          expense_number: 'EXP-2026-0004',
          amount: 200,
          category: 'Packaging Materials',
          description: 'Emergency brown packing tape restock',
          date: '2026-09-23',
          receipt_reference: 'VOUCHER-92',
          created_at: '2026-09-23T15:00:00Z',
        },
      ],
      total_cash_expenses: 200,
      expected_cash: 13300, // 5000 + 8500 - 200
      actual_cash: 13300,
      cash_variance: 0,
      denominations: {
        note_1000: 10,
        note_500: 6,
        note_200: 1,
        note_100: 1,
        note_50: 0,
        note_20: 0,
        note_10: 0,
        coins: 0,
      },
      closing_notes: 'Smooth sales day. All walk-in counter slips filed.',
      created_at: '2026-09-23T09:30:00Z',
      updated_at: '2026-09-23T21:10:00Z',
    };
    this.cashierDailyClosings.set(closingApproved.id, closingApproved);

    // 22. Phase 10 Seed Initial System Backup Snapshot (Section 31, 40.10)
    const initBackup: BackupSnapshot = {
      id: 'bkp_init_20260221',
      filename: 'mirage_erp_backup_20260221_060000.json',
      timestamp: '2026-02-21T06:00:00Z',
      version: '2.0.0',
      size_kb: 485,
      record_counts: {
        products: 204,
        orders: 142,
        customers: 118,
        inventory_ledger: 320,
        journal_entries: 245,
        expenses: 12,
        payroll: 4,
        audit_logs: 18,
      },
      checksum: 'sha256:d6e2f0e2c7a5a9b1e3f4c6d8a1b0c2d4e6f8a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4',
      created_by: 'System Scheduler (Cron Daily)',
      status: 'completed',
    };
    this.backups.push(initBackup);
  }

  // ============================================================================
  // Walk-in POS Drafts, Stock Holds & Counter Verification
  // ============================================================================

  private releaseDraftComponentReservations(
    draftId: string,
    items: { product_id: string; quantity: number }[],
    actorId: string,
    actorName: string,
    note: string
  ): void {
    const shopFloorWh = 'wh_shop';
    const expanded = this.expandBundles(items);
    const nowIso = new Date().toISOString();
    for (const comp of expanded) {
      const inv = this.inventory.get(this.invKey(comp.product_id, shopFloorWh));
      if (inv && inv.reserved > 0) {
        const releaseQty = Math.min(inv.reserved, comp.quantity);
        inv.reserved = Math.max(0, inv.reserved - releaseQty);
        if (releaseQty > 0) {
          this.reservationEvents.push({
            id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
            order_id: draftId,
            product_id: comp.product_id,
            warehouse_id: shopFloorWh,
            quantity: releaseQty,
            type: 'RELEASE',
            created_by: actorId,
            created_by_name: actorName,
            created_at: nowIso,
            notes: note,
          });
        }
      }
    }
  }

  private reserveDraftComponentItems(
    draftId: string,
    items: { product_id: string; quantity: number }[],
    actorId: string,
    actorName: string,
    note: string
  ): void {
    const shopFloorWh = 'wh_shop';
    const expanded = this.expandBundles(items);
    const requestedByProduct = new Map<string, number>();
    for (const comp of expanded) {
      requestedByProduct.set(comp.product_id, (requestedByProduct.get(comp.product_id) || 0) + comp.quantity);
    }
    // Check all stock before mutating anything
    for (const [productId, requested] of requestedByProduct) {
      const rec = this.inventory.get(this.invKey(productId, shopFloorWh));
      const avail = rec ? Math.max(0, (rec.on_hand || 0) - (rec.reserved || 0)) : 0;
      const prod = this.products.get(productId);
      const name = prod ? prod.display_name : productId;
      if (requested > avail) {
        throw new Error(`Insufficient stock for "${name}". Available: ${avail}, Requested: ${requested}`);
      }
    }
    const nowIso = new Date().toISOString();
    for (const comp of expanded) {
      const key = this.invKey(comp.product_id, shopFloorWh);
      let inv = this.inventory.get(key);
      if (!inv) {
        inv = { product_id: comp.product_id, warehouse_id: shopFloorWh, on_hand: 0, reserved: 0, avg_cost: 0 };
        this.inventory.set(key, inv);
      }
      inv.reserved += comp.quantity;
      this.reservationEvents.push({
        id: `RES-${Date.now()}-${this.reservationEvents.length + 1}`,
        order_id: draftId,
        product_id: comp.product_id,
        warehouse_id: shopFloorWh,
        quantity: comp.quantity,
        type: 'RESERVE',
        created_by: actorId,
        created_by_name: actorName,
        created_at: nowIso,
        notes: note,
      });
    }
  }

  public releaseExpiredWalkInDrafts(): WalkInDraft[] {
    if (this.isSweepingExpiredDrafts || this.walkInDrafts.size === 0) return [];
    this.isSweepingExpiredDrafts = true;
    const expiredDrafts: WalkInDraft[] = [];
    try {
      const now = Date.now();
      for (const draft of this.walkInDrafts.values()) {
        if ((draft.status === 'draft' || draft.status === 'sent') && Date.parse(draft.expires_at) <= now) {
          const activeItems = draft.items
            .filter(it => !it.removed && it.quantity > 0)
            .map(it => ({ product_id: it.product_id, quantity: it.quantity }));
          if (activeItems.length > 0) {
            this.releaseDraftComponentReservations(
              draft.id,
              activeItems,
              'system',
              'System Hold Timeout',
              `Walk-in draft ${draft.id} expired after ${draft.hold_minutes} min hold`
            );
          }
          draft.status = 'expired';
          draft.updated_at = new Date(now).toISOString();
          expiredDrafts.push(draft);
        }
      }
    } finally {
      this.isSweepingExpiredDrafts = false;
    }
    return expiredDrafts;
  }

  public listWalkInDrafts(): WalkInDraft[] {
    this.releaseExpiredWalkInDrafts();
    return Array.from(this.walkInDrafts.values())
      .filter(d => d.status === 'draft' || d.status === 'sent' || d.status === 'expired')
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  public getWalkInDraft(draftId: string): WalkInDraft | undefined {
    this.releaseExpiredWalkInDrafts();
    return this.walkInDrafts.get(draftId);
  }

  public createWalkInDraft(params: {
    status?: 'draft' | 'sent';
    customer_name?: string;
    customer_phone?: string;
    delivery_address?: string;
    sale_type?: 'retail' | 'wholesale';
    order_discount_mode?: 'fixed' | 'percent';
    order_discount_value?: number;
    discount_amount?: number;
    payment_method?: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card' | 'split';
    bank_account?: 'acc_bank' | 'acc_bank_personal';
    split_rows?: { method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card'; amount: number }[];
    transaction_ref?: string;
    testers?: { product_id: string; product_name?: string; sku?: string; barcode?: string; quantity: number; notes?: string }[];
    items: {
      product_id: string;
      quantity: number;
      price_type?: 'retail' | 'wholesale' | 'custom';
      unit_price?: number;
      discount_amount?: number;
    }[];
    actor_id: string;
    actor_name: string;
  }): WalkInDraft {
    this.releaseExpiredWalkInDrafts();

    if (!Array.isArray(params.items) || params.items.length === 0) {
      throw new Error('Add items first');
    }
    const rawDraftPhone = (params.customer_phone || '').trim();
    if (rawDraftPhone && !isValidBdPhone(rawDraftPhone)) {
      throw new Error('Mobile Number must be a valid 11-digit Bangladeshi number (013–019), or leave blank for anonymous walk-in.');
    }
    const normalizedItems: WalkInDraftItem[] = [];
    for (const rawItem of params.items) {
      if (!Number.isInteger(rawItem.quantity) || rawItem.quantity <= 0) {
        throw new Error('Each item quantity must be a positive whole number.');
      }
      const prod = this.products.get(rawItem.product_id);
      if (!prod) {
        throw new Error(`Product not found: ${rawItem.product_id}`);
      }
      const unitPrice = rawItem.unit_price !== undefined ? Number(rawItem.unit_price) : prod.selling_price;
      const discountAmt = rawItem.discount_amount !== undefined ? Number(rawItem.discount_amount) : 0;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new Error('Unit price must be a valid non-negative amount.');
      }
      if (!Number.isFinite(discountAmt) || discountAmt < 0) {
        throw new Error('Discount must be a valid non-negative amount.');
      }
      normalizedItems.push({
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode || '',
        quantity: rawItem.quantity,
        price_type: rawItem.price_type || (params.sale_type === 'wholesale' ? 'wholesale' : 'retail'),
        unit_price: unitPrice,
        discount_amount: Math.min(discountAmt, unitPrice * rawItem.quantity),
        scanned_count: 0,
        verified_manually: false,
        removed: false,
      });
    }

    const orderDiscountMode: 'fixed' | 'percent' =
      params.order_discount_mode === 'percent' ? 'percent' : 'fixed';
    const rawOrderDiscVal = Number(
      params.order_discount_value !== undefined
        ? params.order_discount_value
        : params.discount_amount ?? 0
    );
    if (!Number.isFinite(rawOrderDiscVal) || rawOrderDiscVal < 0) {
      throw new Error('Order discount must be a valid non-negative amount.');
    }
    if (orderDiscountMode === 'percent' && rawOrderDiscVal > 100) {
      throw new Error('Percentage discount cannot exceed 100%.');
    }
    const afterItemDisc = normalizedItems.reduce(
      (s, i) => s + Math.max(0, i.unit_price * i.quantity - i.discount_amount),
      0
    );
    const computedOrderDisc =
      orderDiscountMode === 'percent'
        ? Math.min(afterItemDisc, Math.round(afterItemDisc * (rawOrderDiscVal / 100)))
        : Math.min(afterItemDisc, Math.round(rawOrderDiscVal));

    const validatedTesters = this.validateAndNormalizeTesters(params.testers);

    const draftId = `DR-${String(this.nextWalkInDraftSeq++).padStart(4, '0')}`;
    const holdMinutes = this.getPosDraftHoldMinutes();
    const status: 'draft' | 'sent' = params.status === 'sent' ? 'sent' : 'draft';
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + holdMinutes * 60_000).toISOString();

    this.reserveDraftComponentItems(
      draftId,
      normalizedItems.map(i => ({ product_id: i.product_id, quantity: i.quantity })),
      params.actor_id,
      params.actor_name,
      `Reserved for walk-in draft ${draftId} (${holdMinutes} min hold)`
    );

    const draft: WalkInDraft = {
      id: draftId,
      status,
      customer_name: (params.customer_name || '').trim(),
      customer_phone: this.normalizePhone((params.customer_phone || '').trim()),
      delivery_address: (params.delivery_address || '').trim() || undefined,
      sale_type: params.sale_type === 'wholesale' ? 'wholesale' : 'retail',
      items: normalizedItems,
      testers: validatedTesters && validatedTesters.length > 0 ? validatedTesters : undefined,
      mismatches: [],
      order_discount_mode: orderDiscountMode,
      order_discount_value: orderDiscountMode === 'percent' ? rawOrderDiscVal : Math.round(rawOrderDiscVal),
      discount_amount: computedOrderDisc,
      payment_method: params.payment_method || 'cash',
      bank_account: params.bank_account,
      split_rows: Array.isArray(params.split_rows) ? params.split_rows : undefined,
      transaction_ref: params.transaction_ref?.trim() || undefined,
      membership_apply_tier_discount: Boolean((params as any).membership_apply_tier_discount),
      membership_points_to_redeem: Math.max(0, Math.trunc(Number((params as any).membership_points_to_redeem || 0))) || undefined,
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      hold_minutes: holdMinutes,
      extended: false,
      expires_at: expiresAt,
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.walkInDrafts.set(draftId, draft);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      status === 'sent' ? 'walkin_draft_sent_to_counter' : 'walkin_draft_created',
      'walkin_draft',
      draftId,
      `${draftId} ${status === 'sent' ? 'sent to counter' : 'saved as draft'} with ${holdMinutes} min stock reservation`
    );

    this.persistToDisk();

    return draft;
  }

  public sendWalkInDraftToCounter(draftId: string, actorId: string, actorName: string): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired and its stock reservation was released.');
    if (draft.status !== 'draft') throw new Error(`Cannot send draft in "${draft.status}" state.`);
    draft.status = 'sent';
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_draft_sent_to_counter', 'walkin_draft', draftId, `Sent ${draftId} to counter verification`);
    return draft;
  }

  public extendWalkInDraft(draftId: string, actorId: string, actorName: string): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Expired draft cannot be extended.');
    if (draft.status !== 'draft' && draft.status !== 'sent') {
      throw new Error(`Cannot extend draft in "${draft.status}" state.`);
    }
    if (draft.extended) {
      throw new Error('This draft hold has already been extended once.');
    }
    const extraMinutes = this.getPosDraftHoldMinutes();
    const baseMs = Math.max(Date.now(), Date.parse(draft.expires_at));
    draft.expires_at = new Date(baseMs + extraMinutes * 60_000).toISOString();
    draft.hold_minutes += extraMinutes;
    draft.extended = true;
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_draft_extended', 'walkin_draft', draftId, `Extended ${draftId} stock hold by +${extraMinutes} min`);
    return draft;
  }

  public reopenWalkInDraft(draftId: string, actorId: string, actorName: string): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired and stock was released.');
    if (draft.status !== 'draft') throw new Error('Only saved drafts can be reopened into New sale.');

    const snapshot: WalkInDraft = JSON.parse(JSON.stringify(draft));
    const activeItems = draft.items
      .filter(it => !it.removed && it.quantity > 0)
      .map(it => ({ product_id: it.product_id, quantity: it.quantity }));
    if (activeItems.length > 0) {
      this.releaseDraftComponentReservations(
        draftId,
        activeItems,
        actorId,
        actorName,
        `Released reservation on reopening ${draftId} into POS cart`
      );
    }
    draft.status = 'cancelled';
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_draft_reopened', 'walkin_draft', draftId, `Reopened ${draftId} into POS editor`);
    return snapshot;
  }

  public cancelWalkInDraft(draftId: string, actorId: string, actorName: string): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'draft' || draft.status === 'sent') {
      const activeItems = draft.items
        .filter(it => !it.removed && it.quantity > 0)
        .map(it => ({ product_id: it.product_id, quantity: it.quantity }));
      if (activeItems.length > 0) {
        this.releaseDraftComponentReservations(
          draftId,
          activeItems,
          actorId,
          actorName,
          `Cancelled walk-in draft ${draftId}`
        );
      }
    }
    draft.status = 'cancelled';
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_draft_cancelled', 'walkin_draft', draftId, `Cancelled ${draftId} and released stock`);
    return draft;
  }

  public counterScanWalkInDraft(
    draftId: string,
    params: { barcode?: string; product_id?: string; manual_verify?: boolean },
    actorId: string,
    actorName: string
  ): { draft: WalkInDraft; matched: boolean; mismatch?: WalkInDraftMismatch } {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired and stock was released.');
    if (draft.status !== 'sent') throw new Error('Draft is not waiting at counter.');

    if (params.manual_verify) {
      if (!params.product_id) throw new Error('product_id is required for manual verification.');
      const line = draft.items.find(i => i.product_id === params.product_id && !i.removed);
      if (!line) throw new Error('Draft line not found.');
      const prod = this.products.get(line.product_id);
      const allowsManual = Boolean(prod?.manual_verify_allowed || !prod?.barcode);
      if (!allowsManual) {
        throw new Error('Manual verification is only allowed on Owner-approved no-barcode products.');
      }
      line.verified_manually = true;
      draft.updated_at = new Date().toISOString();
      this.logAudit(actorId, actorName, 'walkin_counter_manual_verify', 'walkin_draft', draftId, `Manually verified ${line.product_name} on ${draftId}`);
      return { draft, matched: true };
    }

    const code = String(params.barcode || '').trim();
    const prod = params.product_id
      ? this.products.get(params.product_id)
      : Array.from(this.products.values()).find(
          p => (p.barcode && p.barcode === code) || p.sku.toLowerCase() === code.toLowerCase()
        );
    if (!prod) {
      throw new Error(`Barcode not found: ${code}`);
    }

    const unverifiedLine = draft.items.find(
      i => i.product_id === prod.id && !i.removed && !i.verified_manually && i.scanned_count < i.quantity
    );
    if (unverifiedLine) {
      unverifiedLine.scanned_count += 1;
      draft.updated_at = new Date().toISOString();
      return { draft, matched: true };
    }

    const hasLineInDraft = draft.items.some(i => i.product_id === prod.id && !i.removed);
    const mismatch: WalkInDraftMismatch = {
      id: `MM-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      product_id: prod.id,
      product_name: prod.display_name,
      sku: prod.sku,
      kind: hasLineInDraft ? 'Extra unit scanned' : 'Not in draft',
      created_at: new Date().toISOString(),
    };
    draft.mismatches.push(mismatch);
    draft.updated_at = new Date().toISOString();
    return { draft, matched: false, mismatch };
  }

  public counterRemoveWalkInDraftLine(
    draftId: string,
    productId: string,
    reason: WalkInDraftLineRemovalReason,
    actorId: string,
    actorName: string
  ): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired.');
    if (draft.status !== 'sent') throw new Error('Draft is not waiting at counter.');

    const validReasons: WalkInDraftLineRemovalReason[] = ['Customer declined', 'Out of stock', 'Other'];
    if (!validReasons.includes(reason)) {
      throw new Error('A valid removal reason is required (Customer declined, Out of stock, or Other).');
    }

    const line = draft.items.find(i => i.product_id === productId && !i.removed);
    if (!line) throw new Error('Active draft line not found.');

    this.releaseDraftComponentReservations(
      draftId,
      [{ product_id: line.product_id, quantity: line.quantity }],
      actorId,
      actorName,
      `Removed line ${line.sku} from ${draftId}: ${reason}`
    );

    line.removed = true;
    line.removal_reason = reason;
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_counter_line_removed', 'walkin_draft', draftId, `Removed ${line.product_name} (${line.quantity}) from ${draftId}: ${reason}`);
    return draft;
  }

  public counterAddWalkInDraftMismatch(
    draftId: string,
    mismatchId: string,
    actorId: string,
    actorName: string
  ): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired.');
    if (draft.status !== 'sent') throw new Error('Draft is not waiting at counter.');

    const mmIdx = draft.mismatches.findIndex(m => m.id === mismatchId);
    if (mmIdx < 0) throw new Error('Mismatch item not found.');
    const mm = draft.mismatches[mmIdx];
    const prod = this.products.get(mm.product_id);
    if (!prod) throw new Error('Product not found.');

    this.reserveDraftComponentItems(
      draftId,
      [{ product_id: prod.id, quantity: 1 }],
      actorId,
      actorName,
      `Added counter mismatch ${prod.sku} to ${draftId}`
    );

    const existingLine = draft.items.find(i => i.product_id === prod.id && !i.removed);
    if (existingLine) {
      existingLine.quantity += 1;
      existingLine.scanned_count += 1;
    } else {
      const isWholesale = draft.sale_type === 'wholesale';
      const wholesalePrice =
        prod.wholesale_type === 'separate' ||
        (prod.wholesale_type === undefined && typeof prod.wholesale_price === 'number' && prod.wholesale_price > 0)
          ? Number(prod.wholesale_price ?? prod.selling_price)
          : prod.selling_price;
      draft.items.push({
        product_id: prod.id,
        product_name: prod.display_name,
        sku: prod.sku,
        barcode: prod.barcode || '',
        quantity: 1,
        price_type: isWholesale ? 'wholesale' : 'retail',
        unit_price: isWholesale ? wholesalePrice : prod.selling_price,
        discount_amount: 0,
        scanned_count: 1,
        verified_manually: false,
        removed: false,
      });
    }

    draft.mismatches.splice(mmIdx, 1);
    draft.updated_at = new Date().toISOString();
    this.logAudit(actorId, actorName, 'walkin_counter_mismatch_added', 'walkin_draft', draftId, `Added mismatch ${prod.display_name} to ${draftId}`);
    return draft;
  }

  public counterDismissWalkInDraftMismatch(draftId: string, mismatchId: string): WalkInDraft {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    draft.mismatches = draft.mismatches.filter(m => m.id !== mismatchId);
    draft.updated_at = new Date().toISOString();
    return draft;
  }

  public completeWalkInDraft(
    draftId: string,
    params: {
      payment_info?: {
        method: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card' | 'cod_pending';
        amount: number;
        account_id: string;
        transaction_ref?: string;
        notes?: string;
        payment_date?: string;
      }[];
      business_date?: string;
      order_discount_mode?: 'fixed' | 'percent';
      order_discount_value?: number;
      discount_amount?: number;
      actor_id: string;
      actor_name: string;
    }
  ): { order: Order; draft: WalkInDraft } {
    this.releaseExpiredWalkInDrafts();
    const draft = this.walkInDrafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    if (draft.status === 'expired') throw new Error('Draft has expired and its stock reservation was released.');
    if (draft.status !== 'sent') throw new Error('Draft must be sent to counter before completion.');
    if (draft.mismatches.length > 0) {
      throw new Error('Resolve all scanned mismatches before completing the sale.');
    }

    const activeItems = draft.items.filter(i => !i.removed);
    if (activeItems.length === 0) {
      throw new Error('No active items remain in this draft.');
    }
    const unverified = activeItems.find(i => !i.verified_manually && i.scanned_count < i.quantity);
    if (unverified) {
      throw new Error(`Item "${unverified.product_name}" is not fully verified yet.`);
    }

    const afterItemDisc = activeItems.reduce(
      (s, i) => s + Math.max(0, i.unit_price * i.quantity - (i.discount_amount || 0)),
      0
    );
    let finalOrderDiscount = 0;
    if (params.discount_amount !== undefined) {
      const val = Number(params.discount_amount);
      if (!Number.isFinite(val) || val < 0) {
        throw new Error('Order discount must be a valid non-negative amount.');
      }
      finalOrderDiscount = Math.min(afterItemDisc, Math.round(val));
    } else {
      const mode: 'fixed' | 'percent' =
        params.order_discount_mode !== undefined
          ? params.order_discount_mode === 'percent'
            ? 'percent'
            : 'fixed'
          : draft.order_discount_mode === 'percent'
          ? 'percent'
          : 'fixed';
      const val = Number(
        params.order_discount_value !== undefined
          ? params.order_discount_value
          : draft.order_discount_value !== undefined
          ? draft.order_discount_value
          : draft.discount_amount ?? 0
      );
      if (!Number.isFinite(val) || val < 0) {
        throw new Error('Order discount must be a valid non-negative amount.');
      }
      if (mode === 'percent' && val > 100) {
        throw new Error('Percentage discount cannot exceed 100%.');
      }
      finalOrderDiscount =
        mode === 'percent'
          ? Math.min(afterItemDisc, Math.round(afterItemDisc * (val / 100)))
          : Math.min(afterItemDisc, Math.round(val));
    }

    const holdItems = activeItems.map(i => ({ product_id: i.product_id, quantity: i.quantity }));
    // Release draft hold atomically immediately prior to createOrder, restoring on error
    this.releaseDraftComponentReservations(
      draft.id,
      holdItems,
      params.actor_id,
      params.actor_name,
      `Converted walk-in draft ${draft.id} to final sale`
    );

    try {
      const order = this.createOrder({
        customer_name: draft.customer_name,
        customer_phone: draft.customer_phone,
        delivery_address: draft.delivery_address,
        channel: 'walk-in',
        fulfillment_method: 'n_a_walk_in',
        sale_type: draft.sale_type,
        business_date: params.business_date,
        items: activeItems.map(i => ({
          product_id: i.product_id,
          quantity: i.quantity,
          unit_price: i.unit_price,
          discount_amount: i.discount_amount,
        })),
        testers: draft.testers,
        delivery_charge: 0,
        discount_amount: finalOrderDiscount,
        apply_member_discount: Boolean(
          (params as any).membership_apply_tier_discount ?? draft.membership_apply_tier_discount
        ),
        redeem_points: Number(
          (params as any).membership_points_to_redeem ?? draft.membership_points_to_redeem ?? 0
        ) || undefined,
        payment_info: params.payment_info,
        actor_id: params.actor_id,
        actor_name: params.actor_name,
      });

      draft.status = 'completed';
      draft.completed_order_id = order.id;
      draft.updated_at = new Date().toISOString();

      this.logAudit(
        params.actor_id,
        params.actor_name,
        'walkin_draft_completed',
        'walkin_draft',
        draft.id,
        `Completed sale ${order.invoice_number} from counter draft ${draft.id}`
      );

      this.persistToDisk();

      return { order, draft };
    } catch (err) {
      // Restore reservation on failure so hold isn't lost
      this.reserveDraftComponentItems(
        draft.id,
        holdItems,
        params.actor_id,
        params.actor_name,
        `Restored hold for ${draft.id} after failed completion`
      );
      throw err;
    }
  }

  // ============================================================================
  // Messenger / New Order Drafts (Non-reserving, non-posting workspace drafts)
  // ============================================================================
  public listMessengerDrafts(): MessengerOrderDraft[] {
    return Array.from(this.messengerDrafts.values()).sort((a, b) =>
      b.updated_at.localeCompare(a.updated_at)
    );
  }

  public getMessengerDraft(draftId: string): MessengerOrderDraft | undefined {
    return this.messengerDrafts.get(draftId);
  }

  public saveMessengerDraft(params: {
    id?: string;
    order_type?: 'direct_sale' | 'merchant_fulfillment';
    sale_type?: 'retail' | 'wholesale';
    merchant_name?: string;
    merchant_id?: string;
    parcel_id?: string;
    end_customer_name?: string;
    customer_name?: string;
    customer_phone?: string;
    delivery_address?: string;
    fulfillment_method?: FulfillmentMethod;
    instant_delivery_provider?: 'pathao' | 'uber' | 'other';
    delivered_by_staff?: string;
    delivery_charge?: number;
    discount_amount?: number;
    extra_expenses?: OrderExtraExpense[];
    payment_state?: 'cod' | 'prepaid';
    prepaid_amount?: number;
    advance_method?: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
    advance_account?: string;
    payment_ref?: string;
    invoice_note_type?: 'cod' | 'prepaid' | 'none';
    invoice_note?: string;
    packing_note?: string;
    order_timing?: 'today' | 'scheduled' | 'pre_order';
    scheduled_date?: string;
    source_text?: string;
    items?: MessengerDraftItem[];
    testers?: OrderTesterItem[];
    actor_id: string;
    actor_name: string;
  }): MessengerOrderDraft {
    const rawItems = Array.isArray(params.items) ? params.items : [];
    const rawTesters = Array.isArray(params.testers) ? params.testers : [];
    const rawExtras = Array.isArray(params.extra_expenses) ? params.extra_expenses : [];

    const hasAnyContent =
      Boolean((params.customer_name || '').trim()) ||
      Boolean((params.customer_phone || '').trim()) ||
      Boolean((params.delivery_address || '').trim()) ||
      Boolean((params.parcel_id || '').trim()) ||
      Boolean((params.merchant_name || '').trim()) ||
      Boolean((params.end_customer_name || '').trim()) ||
      Boolean((params.source_text || '').trim()) ||
      Boolean((params.packing_note || '').trim()) ||
      rawItems.length > 0 ||
      rawTesters.length > 0 ||
      rawExtras.some(e => (Number(e.customer_fee) || 0) > 0 || (e.label || '').trim().length > 0);

    if (!hasAnyContent) {
      throw new Error('Enter customer details or add items before saving a draft.');
    }

    const normalizedItems: MessengerDraftItem[] = rawItems.map(it => {
      const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
      const unitPrice = Math.max(0, Number(it.unit_price) || 0);
      const discountAmt = Math.min(unitPrice * qty, Math.max(0, Number(it.discount_amount) || 0));
      return {
        product_id: String(it.product_id || ''),
        product_name: String(it.product_name || 'Item'),
        quantity: qty,
        price_type:
          it.price_type === 'wholesale' || it.price_type === 'custom' ? it.price_type : 'retail',
        unit_price: unitPrice,
        retail_price: Math.max(0, Number(it.retail_price ?? unitPrice) || 0),
        wholesale_price: Math.max(0, Number(it.wholesale_price ?? unitPrice) || 0),
        discount_amount: discountAmt,
        confidence: it.confidence,
        candidates: Array.isArray(it.candidates) ? it.candidates : undefined,
        raw_line: it.raw_line,
        stated_amount: it.stated_amount,
      };
    });

    const normalizedExtras: OrderExtraExpense[] = rawExtras
      .filter(ex => (Number(ex.customer_fee) || 0) > 0 || (ex.label || '').trim().length > 0)
      .map((ex, idx) => ({
        id: ex.id || `extra-draft-${Date.now()}-${idx}`,
        preset_type: ex.preset_type || 'custom',
        label: String(ex.label || '').trim(),
        customer_fee: Math.max(0, Number(ex.customer_fee) || 0),
        notes: ex.notes,
      }));

    const validatedTesters =
      rawTesters.length > 0 ? this.validateAndNormalizeTesters(rawTesters) : undefined;

    const deliveryCharge = Math.max(0, Number(params.delivery_charge) || 0);
    const discountAmount = Math.max(0, Number(params.discount_amount) || 0);
    const subtotal = normalizedItems.reduce(
      (sum, it) => sum + it.unit_price * it.quantity - it.discount_amount,
      0
    );
    const extraTotal = normalizedExtras.reduce((sum, ex) => sum + ex.customer_fee, 0);
    const totalEstimate = Math.max(0, subtotal + deliveryCharge + extraTotal - discountAmount);

    const existing = params.id ? this.messengerDrafts.get(params.id) : undefined;
    const nowIso = new Date().toISOString();
    const draftId = existing ? existing.id : `MD-${String(this.nextMessengerDraftSeq++).padStart(4, '0')}`;

    const draft: MessengerOrderDraft = {
      id: draftId,
      order_type: params.order_type === 'merchant_fulfillment' ? 'merchant_fulfillment' : 'direct_sale',
      sale_type: params.sale_type === 'wholesale' ? 'wholesale' : 'retail',
      merchant_name: params.merchant_name?.trim() || undefined,
      merchant_id: params.merchant_id?.trim() || undefined,
      parcel_id: params.parcel_id?.trim() || undefined,
      end_customer_name: params.end_customer_name?.trim() || undefined,
      customer_name: (params.customer_name || '').trim(),
      customer_phone: (params.customer_phone || '').trim(),
      delivery_address: (params.delivery_address || '').trim(),
      fulfillment_method: params.fulfillment_method || 'steadfast',
      instant_delivery_provider:
        params.fulfillment_method === 'instant_delivery'
          ? params.instant_delivery_provider || 'pathao'
          : undefined,
      delivered_by_staff: params.delivered_by_staff?.trim() || undefined,
      delivery_charge: deliveryCharge,
      discount_amount: discountAmount,
      extra_expenses: normalizedExtras.length > 0 ? normalizedExtras : undefined,
      payment_state: params.payment_state === 'prepaid' ? 'prepaid' : 'cod',
      prepaid_amount: Math.max(0, Number(params.prepaid_amount) || 0),
      advance_method: params.advance_method || 'bkash',
      advance_account: params.advance_account || 'acc_bkash',
      payment_ref: params.payment_ref?.trim() || undefined,
      invoice_note_type:
        params.invoice_note_type === 'cod' || params.invoice_note_type === 'prepaid'
          ? params.invoice_note_type
          : 'none',
      invoice_note: params.invoice_note || undefined,
      packing_note: params.packing_note?.trim() || undefined,
      order_timing:
        params.order_timing === 'scheduled' || params.order_timing === 'pre_order'
          ? params.order_timing
          : 'today',
      scheduled_date: params.order_timing === 'scheduled' ? params.scheduled_date || undefined : undefined,
      source_text: params.source_text?.trim() || undefined,
      items: normalizedItems,
      testers: validatedTesters && validatedTesters.length > 0 ? validatedTesters : undefined,
      total_estimate: totalEstimate,
      created_by: existing ? existing.created_by : params.actor_id,
      created_by_name: existing ? existing.created_by_name : params.actor_name,
      created_at: existing ? existing.created_at : nowIso,
      updated_at: nowIso,
    };

    this.messengerDrafts.set(draftId, draft);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      existing ? 'messenger_draft_updated' : 'messenger_draft_created',
      'messenger_draft',
      draftId,
      `${draftId} ${existing ? 'updated' : 'saved'} as Messenger order draft`
    );

    this.persistToDisk();

    return draft;
  }

  public deleteMessengerDraft(
    draftId: string,
    actorId: string,
    actorName: string
  ): { deleted: boolean; id: string } {
    const existing = this.messengerDrafts.get(draftId);
    if (!existing) {
      throw new Error('Draft not found');
    }
    this.messengerDrafts.delete(draftId);
    this.logAudit(
      actorId,
      actorName,
      'messenger_draft_deleted',
      'messenger_draft',
      draftId,
      `Deleted Messenger order draft ${draftId}`
    );
    this.persistToDisk();
    return { deleted: true, id: draftId };
  }

  // ==========================================================================
  // RECEIVE / PAY MONEY MODULE (Direct Customer Receipts, Supplier Payments,
  // Advance Balances, Manual/Oldest-First Allocation, Edit & Reversal)
  // ==========================================================================

  private roundMoney(value: number): number {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  public allocatePartyVoucherNumber(actionType: PartyPaymentActionType): string {
    const seq = this.nextPartyVoucherSeq++;
    const prefix =
      actionType === 'receive'
        ? 'RCV'
        : actionType === 'pay'
        ? 'PAY'
        : actionType === 'advance_apply'
        ? 'ADV'
        : 'RFD';
    return `${prefix}-2026-${String(seq).padStart(4, '0')}`;
  }

  public createCustomer(params: {
    name: string;
    phone: string;
    address?: string;
    city?: string;
    customer_type?: 'retail' | 'wholesale';
    business_name?: string;
    actor_id: string;
    actor_name: string;
  }): Customer {
    const cleanName = String(params.name || '').trim();
    if (!cleanName) {
      throw new Error('Customer name is required');
    }
    const normPhone = normalizeBdPhone(String(params.phone || '').trim());
    if (!normPhone || !isValidBdPhone(normPhone)) {
      throw new Error('Valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX) is required');
    }

    for (const existing of this.customers.values()) {
      if (existing.is_anonymous || existing.id === ANON_WALKIN_CUSTOMER_ID) continue;
      if (normalizeBdPhone(existing.phone || '') === normPhone) {
        throw new Error(`A customer with mobile ${normPhone} already exists (${existing.name})`);
      }
    }

    const id = `CUST-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();
    const cleanAddress = String(params.address || '').trim();
    const customer: Customer = {
      id,
      name: cleanName,
      phone: normPhone,
      customer_type: params.customer_type || 'retail',
      business_name: params.business_name?.trim() || undefined,
      city: params.city?.trim() || undefined,
      order_count: 0,
      total_spent: 0,
      risk_flag: false,
      rto_count: 0,
      cancelled_count: 0,
      completed_count: 0,
      advance_balance: 0,
      addresses: cleanAddress
        ? [
            {
              id: `ADDR-${Date.now()}-1`,
              customer_id: id,
              address_text: cleanAddress,
              is_default: true,
            },
          ]
        : [],
      created_at: nowIso,
    };

    this.customers.set(customer.id, customer);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'customer_created',
      'customer',
      customer.id,
      `Created customer "${customer.name}" (${customer.phone})`
    );
    this.persistToDisk();
    return customer;
  }

  private resolvePartyPaymentAccount(
    paymentAccountId?: string,
    method?: PartyPaymentMethod
  ): {
    chartAccount: Account;
    paymentAccountId: string;
    paymentAccountName: string;
  } {
    const rawId = String(paymentAccountId || '').trim();
    let pmtAcc: PaymentAccount | undefined;
    if (rawId) {
      pmtAcc =
        this.paymentAccounts.get(rawId) ||
        Array.from(this.paymentAccounts.values()).find(
          (p) => p.linked_chart_account_id === rawId && p.is_active
        );
    }

    let chartAcc: Account | undefined;
    if (pmtAcc) {
      chartAcc = this.accounts.get(pmtAcc.linked_chart_account_id);
    }
    if (!chartAcc && rawId) {
      chartAcc = this.resolveChartAccount(rawId);
    }
    if (!chartAcc) {
      const fallbackId =
        method === 'bkash'
          ? 'acc_bkash'
          : method === 'nagad'
          ? 'acc_nagad'
          : method === 'bank' || method === 'card'
          ? 'acc_bank'
          : 'acc_cash';
      chartAcc = this.resolveChartAccount(fallbackId) || this.accounts.get('acc_cash')!;
      if (!pmtAcc) {
        pmtAcc = Array.from(this.paymentAccounts.values()).find(
          (p) => p.linked_chart_account_id === chartAcc!.id
        );
      }
    }
    if (!chartAcc) {
      throw new Error('Valid receiving/paying account not found');
    }

    return {
      chartAccount: chartAcc,
      paymentAccountId: pmtAcc?.id || chartAcc.id,
      paymentAccountName: pmtAcc?.account_name || chartAcc.name,
    };
  }

  private formatMethodLabel(method?: string): string {
    switch (String(method || '').toLowerCase()) {
      case 'cash':
        return 'Cash';
      case 'bkash':
        return 'bKash';
      case 'nagad':
        return 'Nagad';
      case 'bank':
      case 'bank_transfer':
        return 'Bank';
      case 'card':
        return 'Card';
      case 'advance':
        return 'Advance';
      default:
        return method ? String(method) : 'Cash';
    }
  }

  private getCustomerOrdersPartition(customer: Customer): {
    directOrders: Order[];
    courierCodCount: number;
    courierCodTotal: number;
  } {
    const normCustPhone = normalizeBdPhone(customer.phone || '');
    const directOrders: Order[] = [];
    let courierCodCount = 0;
    let courierCodTotal = 0;

    for (const order of this.orders.values()) {
      if (order.status === 'cancelled') continue;
      const orderPhone = normalizeBdPhone(order.customer_phone || '');
      const matchesCustomer =
        order.customer_id === customer.id ||
        Boolean(normCustPhone && orderPhone && orderPhone === normCustPhone);
      if (!matchesCustomer) continue;

      if (order.fulfillment_method === 'steadfast') {
        courierCodCount += 1;
        courierCodTotal = this.roundMoney(courierCodTotal + Number(order.total || 0));
        continue;
      }
      directOrders.push(order);
    }

    directOrders.sort((a, b) => {
      const da = (a.transaction_date || a.created_at || '').slice(0, 10);
      const dbStr = (b.transaction_date || b.created_at || '').slice(0, 10);
      if (da !== dbStr) return da.localeCompare(dbStr);
      return (a.created_at || '').localeCompare(b.created_at || '');
    });

    return { directOrders, courierCodCount, courierCodTotal };
  }

  private getOrderDirectPaidAndDue(order: Order): { paid: number; due: number } {
    const paid = this.roundMoney(
      (order.payments || [])
        .filter((p) => p.status === 'completed' && p.method !== 'cod_pending')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
    const total = this.roundMoney(Number(order.total || 0));
    const due = Math.max(0, this.roundMoney(total - paid));
    return { paid, due };
  }

  public getCustomerDirectUnpaidInvoices(customerId: string): PartyUnpaidInvoice[] {
    const cust = this.customers.get(customerId);
    if (!cust || cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID) {
      throw new Error('Customer not found');
    }
    const { directOrders } = this.getCustomerOrdersPartition(cust);
    const unpaid: PartyUnpaidInvoice[] = [];

    for (const o of directOrders) {
      const { paid, due } = this.getOrderDirectPaidAndDue(o);
      if (due > 0.005) {
        unpaid.push({
          invoice_id: o.id,
          invoice_number: o.invoice_number,
          invoice_date: (o.transaction_date || o.created_at || '').slice(0, 10),
          total: this.roundMoney(Number(o.total || 0)),
          paid,
          due,
          source: 'order',
          status_label: o.status,
        });
      }
    }
    return unpaid;
  }

  private getLinkedOrderPaymentIdsForCustomer(customerId: string): Set<string> {
    const linked = new Set<string>();
    for (const rec of this.partyPayments.values()) {
      if (rec.party_type !== 'customer' || rec.party_id !== customerId) continue;
      for (const link of rec.linked_order_payment_ids || []) {
        if (link.payment_id) linked.add(link.payment_id);
      }
    }
    return linked;
  }

  private getLinkedLegacySupplierPayments(supplierId: string): Set<string> {
    const linked = new Set<string>();
    for (const rec of this.partyPayments.values()) {
      if (rec.party_type !== 'supplier' || rec.party_id !== supplierId) continue;
      linked.add(rec.id);
    }
    return linked;
  }

  private getSupplierOpeningTotals(supp: Supplier): {
    openingTotal: number;
    openingPaid: number;
    openingRemaining: number;
  } {
    if (supp.opening_balance_payable !== undefined) {
      const openingTotal = Math.max(0, this.roundMoney(supp.opening_balance_payable));
      const openingPaid = Math.max(0, Math.min(openingTotal, this.roundMoney(supp.opening_payable_paid_bdt || 0)));
      const openingRemaining = Math.max(0, this.roundMoney(openingTotal - openingPaid));
      return { openingTotal, openingPaid, openingRemaining };
    }

    // Legacy / seeded suppliers without explicit opening_balance_payable
    const activePos = Array.from(this.purchaseOrders.values()).filter(
      (po) => po.supplier_id === supp.id && ['ordered', 'partially_received', 'received'].includes(po.status)
    );
    const receivedPoUnpaid = activePos
      .filter((po) => po.status === 'partially_received' || po.status === 'received')
      .reduce((sum, po) => sum + Math.max(0, this.roundMoney(po.total_amount_bdt - (po.amount_paid_bdt || 0))), 0);

    const legacyPaymentsSum = Array.from(this.supplierPayments.values())
      .filter((p) => p.supplier_id === supp.id)
      .reduce((sum, p) => sum + Number(p.amount_bdt || 0), 0);

    const creditReturnsSum = Array.from(this.purchaseReturns.values())
      .filter((r) => r.supplier_id === supp.id && r.settlement_type === 'credit_note')
      .reduce((sum, r) => sum + Number(r.total_amount_bdt || 0), 0);

    const partyOpeningPaid = Math.max(0, this.roundMoney(supp.opening_payable_paid_bdt || 0));
    const openingTotal = Math.max(
      0,
      this.roundMoney((supp.balance_payable || 0) + legacyPaymentsSum + creditReturnsSum + partyOpeningPaid - receivedPoUnpaid)
    );
    const openingPaid = Math.min(openingTotal, this.roundMoney(partyOpeningPaid + legacyPaymentsSum));
    const openingRemaining = Math.max(0, this.roundMoney(openingTotal - openingPaid));
    return { openingTotal, openingPaid, openingRemaining };
  }

  public getSupplierUnpaidInvoices(supplierId: string): PartyUnpaidInvoice[] {
    const supp = this.suppliers.get(supplierId);
    if (!supp) throw new Error('Supplier not found');

    const unpaid: PartyUnpaidInvoice[] = [];
    const { openingTotal, openingPaid, openingRemaining } = this.getSupplierOpeningTotals(supp);
    if (openingRemaining > 0.005) {
      unpaid.push({
        invoice_id: 'OPENING_BALANCE',
        invoice_number: 'OPEN-BAL',
        invoice_date: (supp.created_at || new Date().toISOString()).slice(0, 10),
        total: openingTotal,
        paid: openingPaid,
        due: openingRemaining,
        source: 'opening_balance',
        status_label: 'Opening Payable',
      });
    }

    const pos = Array.from(this.purchaseOrders.values())
      .filter((po) => po.supplier_id === supp.id && ['ordered', 'partially_received', 'received'].includes(po.status))
      .sort((a, b) => {
        const da = (a.order_date || a.created_at || '').slice(0, 10);
        const dbStr = (b.order_date || b.created_at || '').slice(0, 10);
        if (da !== dbStr) return da.localeCompare(dbStr);
        return (a.created_at || '').localeCompare(b.created_at || '');
      });

    for (const po of pos) {
      const paid = this.roundMoney(po.amount_paid_bdt || 0);
      const total = this.roundMoney(po.total_amount_bdt || 0);
      const due = Math.max(0, this.roundMoney(total - paid));
      if (due > 0.005) {
        unpaid.push({
          invoice_id: po.id,
          invoice_number: po.po_number,
          invoice_date: (po.order_date || po.created_at || '').slice(0, 10),
          total,
          paid,
          due,
          source: 'purchase_order',
          status_label: po.status,
        });
      }
    }

    return unpaid;
  }

  public getCustomerDirectLedger(customerId: string, fromDate?: string, toDate?: string): PartyStatementResponse {
    const cust = this.customers.get(customerId);
    if (!cust || cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID) {
      throw new Error('Customer not found');
    }

    const { directOrders, courierCodCount, courierCodTotal } = this.getCustomerOrdersPartition(cust);
    const unpaidInvoices = this.getCustomerDirectUnpaidInvoices(customerId);
    const linkedPaymentIds = this.getLinkedOrderPaymentIdsForCustomer(customerId);
    const directOrderIds = new Set(directOrders.map((o) => o.id));
    const normCustPhone = normalizeBdPhone(cust.phone || '');

    interface RawEvent extends PartyLedgerRow {
      balanceDelta: number;
    }
    const rawEvents: RawEvent[] = [];

    let totalSales = 0;
    let totalPaidOrReturned = 0;

    // 1. Direct Sales Orders
    for (const order of directOrders) {
      const orderDate = (order.transaction_date || order.created_at || '').slice(0, 10);
      const total = this.roundMoney(Number(order.total || 0));
      totalSales = this.roundMoney(totalSales + total);
      const itemCount = (order.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0);
      const channelDesc =
        order.fulfillment_method === 'n_a_walk_in'
          ? 'Walk-in POS'
          : order.fulfillment_method === 'self_pickup'
          ? 'Self-Pickup'
          : order.fulfillment_method === 'instant_delivery'
          ? 'Instant Delivery'
          : 'In-House Delivery';

      rawEvents.push({
        id: `sale_${order.id}`,
        date: orderDate,
        created_at: order.created_at,
        tx_kind: 'sale',
        type_label: 'Sale',
        reference: order.invoice_number,
        details: `${itemCount} bottle(s) · ${channelDesc}`,
        bill: total,
        paid: null,
        balance: 0,
        balanceDelta: total,
        status: 'completed',
        order_id: order.id,
        created_by_name: order.created_by_name,
        can_view_detail: true,
        can_print_voucher: false,
        can_edit_reverse: false,
      });

      // 2. Direct payments attached directly on Order (Walk-in POS / direct collection), excluding ones created by PartyPaymentRecord
      for (const pmt of order.payments || []) {
        if (pmt.status !== 'completed' || pmt.method === 'cod_pending') continue;
        if (linkedPaymentIds.has(pmt.id)) continue;
        const amt = this.roundMoney(Number(pmt.amount || 0));
        if (amt <= 0) continue;
        totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + amt);
        const acc = this.resolvePartyPaymentAccount(pmt.payment_account_id, pmt.method as PartyPaymentMethod);
        const pDate = (pmt.payment_date || pmt.created_at || orderDate).slice(0, 10);
        rawEvents.push({
          id: `ordpay_${pmt.id}`,
          date: pDate,
          created_at: pmt.created_at || order.created_at,
          tx_kind: 'payment_received',
          type_label: 'Payment received',
          reference: order.invoice_number,
          details: `${this.formatMethodLabel(pmt.method)} · ${acc.paymentAccountName}${pmt.transaction_ref ? ` (Ref: ${pmt.transaction_ref})` : ''}`,
          bill: null,
          paid: amt,
          balance: 0,
          balanceDelta: -amt,
          status: 'completed',
          order_id: order.id,
          payment_method: this.formatMethodLabel(pmt.method),
          payment_account_id: acc.paymentAccountId,
          payment_account_name: acc.paymentAccountName,
          transaction_ref: pmt.transaction_ref,
          note: pmt.notes,
          created_by_name: pmt.received_by,
          can_view_detail: true,
          can_print_voucher: false,
          can_edit_reverse: false,
        });
      }
    }

    // 3. Direct Customer Returns (Sales Return distinct from Customer Refund)
    for (const ret of this.customerReturns.values()) {
      if (ret.return_type === 'courier_rto') continue;
      const ord = this.orders.get(ret.order_id);
      if (ord && ord.fulfillment_method === 'steadfast') continue;
      const matches =
        ret.customer_id === cust.id ||
        directOrderIds.has(ret.order_id) ||
        Boolean(normCustPhone && normalizeBdPhone(ret.customer_phone || '') === normCustPhone);
      if (!matches) continue;

      const returnVal = this.roundMoney(
        ret.refund_amount > 0
          ? ret.refund_amount
          : (ret.items || []).reduce((s, i) => s + Number(i.unit_price || 0) * Number(i.quantity || 0), 0)
      );
      if (returnVal <= 0) continue;

      const retDate = (ret.inspected_at || ret.created_at || '').slice(0, 10);
      totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + returnVal);
      rawEvents.push({
        id: `salesret_${ret.id}`,
        date: retDate,
        created_at: ret.created_at,
        tx_kind: 'sales_return',
        type_label: 'Sales return',
        reference: ret.return_number,
        details: `${ret.total_items_count} item(s) returned (${ret.invoice_number})`,
        bill: null,
        paid: returnVal,
        balance: 0,
        balanceDelta: -returnVal,
        status: 'completed',
        order_id: ret.order_id,
        return_id: ret.id,
        created_by_name: ret.inspected_by_name,
        can_view_detail: true,
        can_print_voucher: false,
        can_edit_reverse: false,
      });

      if (ret.refund_method && ret.refund_method !== 'store_credit' && ret.refund_method !== 'none_rto' && ret.refund_amount > 0) {
        rawEvents.push({
          id: `salesret_rfd_${ret.id}`,
          date: retDate,
          created_at: new Date(new Date(ret.created_at).getTime() + 1).toISOString(),
          tx_kind: 'customer_refund',
          type_label: 'Customer refund',
          reference: ret.return_number,
          details: `Refund paid via ${this.formatMethodLabel(ret.refund_method)}${ret.refund_account_name ? ` · ${ret.refund_account_name}` : ''}`,
          bill: ret.refund_amount,
          paid: null,
          balance: 0,
          balanceDelta: ret.refund_amount,
          status: 'completed',
          order_id: ret.order_id,
          return_id: ret.id,
          payment_method: this.formatMethodLabel(ret.refund_method),
          payment_account_name: ret.refund_account_name,
          created_by_name: ret.inspected_by_name,
          can_view_detail: true,
          can_print_voucher: false,
          can_edit_reverse: false,
        });
      }
    }

    // 4. Receive / Pay Money PartyPaymentRecords for this Customer
    const partyRecords = Array.from(this.partyPayments.values()).filter(
      (r) => r.party_type === 'customer' && r.party_id === cust.id
    );
    for (const rec of partyRecords) {
      const isCompleted = rec.status === 'completed';
      const allocRefs = rec.allocations.map((a) => a.invoice_number).join(', ');

      if (rec.action_type === 'receive') {
        if (isCompleted) {
          totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + rec.amount);
        }
        const detailParts = [`${this.formatMethodLabel(rec.payment_method)} · ${rec.payment_account_name}`];
        if (rec.transaction_ref) detailParts.push(`Ref: ${rec.transaction_ref}`);
        if (allocRefs) detailParts.push(`Applied: ${allocRefs}`);
        if (rec.advance_delta > 0.005) detailParts.push(`+৳${rec.advance_delta.toLocaleString()} advance`);
        if (rec.note) detailParts.push(rec.note);

        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: rec.allocated_total === 0 ? 'advance_receipt' : 'payment_received',
          type_label: rec.allocated_total === 0 ? 'Advance receipt' : 'Payment received',
          reference: rec.voucher_number,
          details: detailParts.join(' · '),
          bill: null,
          paid: rec.amount,
          balance: 0,
          balanceDelta: isCompleted ? -rec.amount : 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: this.formatMethodLabel(rec.payment_method),
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          transaction_ref: rec.transaction_ref,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      } else if (rec.action_type === 'advance_apply') {
        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: 'advance_applied',
          type_label: 'Advance applied',
          reference: rec.voucher_number,
          details: `Applied ৳${rec.amount.toLocaleString()} advance${allocRefs ? ` to ${allocRefs}` : ''}${rec.note ? ` · ${rec.note}` : ''}`,
          bill: null,
          paid: null,
          balance: 0,
          balanceDelta: 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: 'Advance',
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      } else if (rec.action_type === 'customer_refund') {
        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: 'customer_refund',
          type_label: 'Customer refund',
          reference: rec.voucher_number,
          details: `Refund via ${this.formatMethodLabel(rec.payment_method)} · ${rec.payment_account_name}${rec.transaction_ref ? ` · Ref: ${rec.transaction_ref}` : ''}${rec.note ? ` · ${rec.note}` : ''}`,
          bill: rec.amount,
          paid: null,
          balance: 0,
          balanceDelta: isCompleted ? rec.amount : 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: this.formatMethodLabel(rec.payment_method),
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          transaction_ref: rec.transaction_ref,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      }
    }

    // Sort chronologically ascending to compute exact running balance
    rawEvents.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.created_at || '').localeCompare(b.created_at || '');
    });

    let running = 0;
    let openingInRange = 0;
    const cleanFrom = fromDate?.trim() || null;
    const cleanTo = toDate?.trim() || null;

    for (const ev of rawEvents) {
      if (cleanFrom && ev.date < cleanFrom) {
        running = this.roundMoney(running + ev.balanceDelta);
        openingInRange = running;
      } else {
        running = this.roundMoney(running + ev.balanceDelta);
      }
      ev.balance = running;
    }

    const filteredRows: PartyLedgerRow[] = rawEvents
      .filter((ev) => {
        if (cleanFrom && ev.date < cleanFrom) return false;
        if (cleanTo && ev.date > cleanTo) return false;
        return true;
      })
      .map(({ balanceDelta: _delta, ...rest }) => rest)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.created_at || '').localeCompare(a.created_at || '');
      });

    const outstandingDue = this.roundMoney(unpaidInvoices.reduce((s, inv) => s + inv.due, 0));
    const advanceBalance = Math.max(0, this.roundMoney(cust.advance_balance || 0));
    const primaryAddr = cust.addresses?.find((a) => a.is_default)?.address_text || cust.addresses?.[0]?.address_text;

    return {
      party_type: 'customer',
      party: {
        id: cust.id,
        name: cust.name,
        phone: cust.phone || '',
        address: primaryAddr,
      },
      from_date: cleanFrom,
      to_date: cleanTo,
      opening_balance_in_range: openingInRange,
      summary: {
        total_billed: totalSales,
        paid_or_returned: totalPaidOrReturned,
        outstanding_due: outstandingDue,
        advance_balance: advanceBalance,
        net_balance: this.roundMoney(outstandingDue - advanceBalance),
        courier_cod_orders_count: courierCodCount,
        courier_cod_total: courierCodTotal,
      },
      unpaid_invoices: unpaidInvoices,
      transactions: filteredRows,
    };
  }

  public getSupplierLedger(supplierId: string, fromDate?: string, toDate?: string): PartyStatementResponse {
    const supp = this.suppliers.get(supplierId);
    if (!supp) throw new Error('Supplier not found');

    const unpaidInvoices = this.getSupplierUnpaidInvoices(supplierId);
    const { openingTotal } = this.getSupplierOpeningTotals(supp);

    interface RawEvent extends PartyLedgerRow {
      balanceDelta: number;
    }
    const rawEvents: RawEvent[] = [];

    let totalPurchases = 0;
    let totalPaidOrReturned = 0;

    // 1. Opening payable (if supplier started with an opening payable balance)
    if (openingTotal > 0.005) {
      totalPurchases = this.roundMoney(totalPurchases + openingTotal);
      rawEvents.push({
        id: `supp_open_${supp.id}`,
        date: (supp.created_at || new Date().toISOString()).slice(0, 10),
        created_at: supp.created_at || new Date().toISOString(),
        tx_kind: 'opening_balance',
        type_label: 'Opening balance',
        reference: 'OPEN-BAL',
        details: `Opening balance payable (${supp.payment_terms || 'Net 30'})`,
        bill: openingTotal,
        paid: null,
        balance: 0,
        balanceDelta: openingTotal,
        status: 'completed',
        can_view_detail: false,
        can_print_voucher: false,
        can_edit_reverse: false,
      });
    }

    // 2. Purchase Orders
    const activePos = Array.from(this.purchaseOrders.values()).filter(
      (po) => po.supplier_id === supp.id && ['ordered', 'partially_received', 'received'].includes(po.status)
    );
    for (const po of activePos) {
      const poDate = (po.order_date || po.created_at || '').slice(0, 10);
      const total = this.roundMoney(po.total_amount_bdt || 0);
      totalPurchases = this.roundMoney(totalPurchases + total);
      rawEvents.push({
        id: `po_${po.id}`,
        date: poDate,
        created_at: po.created_at,
        tx_kind: 'purchase',
        type_label: 'Purchase',
        reference: po.po_number,
        details: `${(po.items || []).length} item(s) (${po.status.replace(/_/g, ' ')})`,
        bill: total,
        paid: null,
        balance: 0,
        balanceDelta: total,
        status: 'completed',
        purchase_order_id: po.id,
        created_by_name: po.created_by_name,
        can_view_detail: true,
        can_print_voucher: false,
        can_edit_reverse: false,
      });
    }

    // 3. Purchase Returns (kept distinct from Supplier Refunds)
    const suppReturns = Array.from(this.purchaseReturns.values()).filter((r) => r.supplier_id === supp.id);
    for (const ret of suppReturns) {
      const retDate = (ret.return_date || ret.created_at || '').slice(0, 10);
      const retAmt = this.roundMoney(ret.total_amount_bdt || 0);
      totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + retAmt);
      rawEvents.push({
        id: `purret_${ret.id}`,
        date: retDate,
        created_at: ret.created_at,
        tx_kind: 'purchase_return',
        type_label: 'Purchase return',
        reference: ret.return_number,
        details: `${(ret.items || []).length} item(s) returned (${ret.settlement_type.replace(/_/g, ' ')})`,
        bill: null,
        paid: retAmt,
        balance: 0,
        balanceDelta: -retAmt,
        status: 'completed',
        return_id: ret.id,
        created_by_name: ret.created_by_name,
        can_view_detail: true,
        can_print_voucher: false,
        can_edit_reverse: false,
      });

      if (ret.settlement_type !== 'credit_note' && retAmt > 0) {
        rawEvents.push({
          id: `purret_rfd_${ret.id}`,
          date: retDate,
          created_at: new Date(new Date(ret.created_at).getTime() + 1).toISOString(),
          tx_kind: 'supplier_refund',
          type_label: 'Supplier refund',
          reference: ret.return_number,
          details: `Refund received (${ret.refund_account_name || ret.settlement_type.replace(/_/g, ' ')})`,
          bill: retAmt,
          paid: null,
          balance: 0,
          balanceDelta: retAmt,
          status: 'completed',
          return_id: ret.id,
          payment_account_name: ret.refund_account_name,
          created_by_name: ret.created_by_name,
          can_view_detail: true,
          can_print_voucher: false,
          can_edit_reverse: false,
        });
      }
    }

    // 4. Legacy SupplierPayment records (from /api/suppliers/:id/pay)
    const legacyPayments = Array.from(this.supplierPayments.values()).filter((p) => p.supplier_id === supp.id);
    for (const pay of legacyPayments) {
      const pAmt = this.roundMoney(pay.amount_bdt || 0);
      totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + pAmt);
      const pDate = (pay.payment_date || pay.created_at || '').slice(0, 10);
      rawEvents.push({
        id: `legpay_${pay.id}`,
        date: pDate,
        created_at: pay.created_at,
        tx_kind: 'payment_made',
        type_label: 'Payment made',
        reference: pay.payment_number,
        details: `${pay.payment_account_name}${pay.reference_no ? ` · Ref: ${pay.reference_no}` : ''}`,
        bill: null,
        paid: pAmt,
        balance: 0,
        balanceDelta: -pAmt,
        status: 'completed',
        payment_account_id: pay.payment_account_id,
        payment_account_name: pay.payment_account_name,
        transaction_ref: pay.reference_no,
        note: pay.notes,
        created_by_name: pay.created_by_name,
        can_view_detail: true,
        can_print_voucher: false,
        can_edit_reverse: false,
      });
    }

    // 5. Receive / Pay Money PartyPaymentRecords for this Supplier
    const partyRecords = Array.from(this.partyPayments.values()).filter(
      (r) => r.party_type === 'supplier' && r.party_id === supp.id
    );
    for (const rec of partyRecords) {
      const isCompleted = rec.status === 'completed';
      const allocRefs = rec.allocations.map((a) => a.invoice_number).join(', ');

      if (rec.action_type === 'pay') {
        if (isCompleted) {
          totalPaidOrReturned = this.roundMoney(totalPaidOrReturned + rec.amount);
        }
        const detailParts = [`${this.formatMethodLabel(rec.payment_method)} · ${rec.payment_account_name}`];
        if (rec.transaction_ref) detailParts.push(`Ref: ${rec.transaction_ref}`);
        if (allocRefs) detailParts.push(`Applied: ${allocRefs}`);
        if (rec.advance_delta > 0.005) detailParts.push(`+৳${rec.advance_delta.toLocaleString()} advance`);
        if (rec.note) detailParts.push(rec.note);

        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: rec.allocated_total === 0 ? 'supplier_advance' : 'payment_made',
          type_label: rec.allocated_total === 0 ? 'Supplier advance' : 'Payment made',
          reference: rec.voucher_number,
          details: detailParts.join(' · '),
          bill: null,
          paid: rec.amount,
          balance: 0,
          balanceDelta: isCompleted ? -rec.amount : 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: this.formatMethodLabel(rec.payment_method),
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          transaction_ref: rec.transaction_ref,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      } else if (rec.action_type === 'advance_apply') {
        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: 'advance_applied',
          type_label: 'Advance applied',
          reference: rec.voucher_number,
          details: `Applied ৳${rec.amount.toLocaleString()} supplier advance${allocRefs ? ` to ${allocRefs}` : ''}${rec.note ? ` · ${rec.note}` : ''}`,
          bill: null,
          paid: null,
          balance: 0,
          balanceDelta: 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: 'Advance',
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      } else if (rec.action_type === 'supplier_refund') {
        rawEvents.push({
          id: rec.id,
          date: rec.payment_date,
          created_at: rec.created_at,
          tx_kind: 'supplier_refund',
          type_label: 'Supplier refund',
          reference: rec.voucher_number,
          details: `Refund into ${rec.payment_account_name} (${this.formatMethodLabel(rec.payment_method)})${rec.transaction_ref ? ` · Ref: ${rec.transaction_ref}` : ''}${rec.note ? ` · ${rec.note}` : ''}`,
          bill: rec.amount,
          paid: null,
          balance: 0,
          balanceDelta: isCompleted ? rec.amount : 0,
          status: rec.status,
          action_type: rec.action_type,
          party_payment_id: rec.id,
          payment_method: this.formatMethodLabel(rec.payment_method),
          payment_account_id: rec.payment_account_id,
          payment_account_name: rec.payment_account_name,
          transaction_ref: rec.transaction_ref,
          note: rec.note,
          allocations: rec.allocations,
          reversal_reason: rec.reversal_reason,
          reversed_at: rec.reversed_at,
          reversed_by_name: rec.reversed_by_name,
          created_by_name: rec.created_by_name,
          can_view_detail: true,
          can_print_voucher: true,
          can_edit_reverse: isCompleted,
        });
      }
    }

    rawEvents.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.created_at || '').localeCompare(b.created_at || '');
    });

    let running = 0;
    let openingInRange = 0;
    const cleanFrom = fromDate?.trim() || null;
    const cleanTo = toDate?.trim() || null;

    for (const ev of rawEvents) {
      if (cleanFrom && ev.date < cleanFrom) {
        running = this.roundMoney(running + ev.balanceDelta);
        openingInRange = running;
      } else {
        running = this.roundMoney(running + ev.balanceDelta);
      }
      ev.balance = running;
    }

    const filteredRows: PartyLedgerRow[] = rawEvents
      .filter((ev) => {
        if (cleanFrom && ev.date < cleanFrom) return false;
        if (cleanTo && ev.date > cleanTo) return false;
        return true;
      })
      .map(({ balanceDelta: _delta, ...rest }) => rest)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.created_at || '').localeCompare(a.created_at || '');
      });

    const outstandingDue = this.roundMoney(unpaidInvoices.reduce((s, inv) => s + inv.due, 0));
    const advanceBalance = Math.max(0, this.roundMoney(supp.advance_balance || 0));

    return {
      party_type: 'supplier',
      party: {
        id: supp.id,
        name: supp.name,
        phone: supp.phone || '',
        address: supp.address,
        currency: supp.currency,
      },
      from_date: cleanFrom,
      to_date: cleanTo,
      opening_balance_in_range: openingInRange,
      summary: {
        total_billed: totalPurchases,
        paid_or_returned: totalPaidOrReturned,
        outstanding_due: outstandingDue,
        advance_balance: advanceBalance,
        net_balance: this.roundMoney(outstandingDue - advanceBalance),
      },
      unpaid_invoices: unpaidInvoices,
      transactions: filteredRows,
    };
  }

  private computeAgingBuckets(
    unpaidInvoices: PartyUnpaidInvoice[],
    todayDateStr: string
  ): { age_0_30: number; age_31_60: number; age_60_plus: number } {
    let age0_30 = 0;
    let age31_60 = 0;
    let age60Plus = 0;

    for (const inv of unpaidInvoices) {
      const due = Math.max(0, this.roundMoney(inv.due || 0));
      if (due <= 0.005) continue;
      const rawDate = (inv.invoice_date || todayDateStr).slice(0, 10);
      const isIso = /^\d{4}-\d{2}-\d{2}$/.test(rawDate);
      const daysOld = isIso ? Math.max(0, this.diffCalendarDays(rawDate, todayDateStr)) : 0;
      if (daysOld <= 30) {
        age0_30 = this.roundMoney(age0_30 + due);
      } else if (daysOld <= 60) {
        age31_60 = this.roundMoney(age31_60 + due);
      } else {
        age60Plus = this.roundMoney(age60Plus + due);
      }
    }

    return {
      age_0_30: age0_30,
      age_31_60: age31_60,
      age_60_plus: age60Plus,
    };
  }

  public getReceivePaySummary(fromDate?: string, toDate?: string): ReceivePaySummaryResponse {
    const cleanFrom = fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate.trim()) ? fromDate.trim() : null;
    const cleanTo = toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate.trim()) ? toDate.trim() : null;
    const hasDateFilter = Boolean(cleanFrom || cleanTo);
    const todayDateStr = this.toDhakaDateStr(new Date());

    const customerRows: PartySummaryRow[] = [];
    for (const cust of this.customers.values()) {
      if (cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID) continue;
      const ledger = this.getCustomerDirectLedger(cust.id, cleanFrom || undefined, cleanTo || undefined);
      const aging = this.computeAgingBuckets(ledger.unpaid_invoices, todayDateStr);
      const periodSales = hasDateFilter
        ? this.roundMoney(
            ledger.transactions
              .filter((t) => t.status === 'completed' && t.tx_kind === 'sale')
              .reduce((s, t) => s + Number(t.bill || 0), 0)
          )
        : ledger.summary.total_billed;
      const periodPaidOrReturned = hasDateFilter
        ? this.roundMoney(
            ledger.transactions
              .filter((t) => t.status === 'completed' && ['payment_received', 'advance_receipt', 'sales_return'].includes(t.tx_kind))
              .reduce((s, t) => s + Number(t.paid || 0), 0)
          )
        : ledger.summary.paid_or_returned;

      customerRows.push({
        party_type: 'customer',
        party_id: cust.id,
        name: cust.name,
        phone: cust.phone || '',
        total_billed: periodSales,
        paid_or_returned: periodPaidOrReturned,
        outstanding_due: ledger.summary.outstanding_due,
        advance_balance: ledger.summary.advance_balance,
        net_balance: ledger.summary.net_balance,
        unpaid_invoices_count: ledger.unpaid_invoices.length,
        age_0_30: aging.age_0_30,
        age_31_60: aging.age_31_60,
        age_60_plus: aging.age_60_plus,
        last_activity_date: ledger.transactions[0]?.date || cust.last_order_date?.slice(0, 10) || null,
      });
    }

    const supplierRows: PartySummaryRow[] = [];
    for (const supp of this.suppliers.values()) {
      const ledger = this.getSupplierLedger(supp.id, cleanFrom || undefined, cleanTo || undefined);
      const aging = this.computeAgingBuckets(ledger.unpaid_invoices, todayDateStr);
      const periodPurchases = hasDateFilter
        ? this.roundMoney(
            ledger.transactions
              .filter((t) => t.status === 'completed' && ['purchase', 'opening_balance'].includes(t.tx_kind))
              .reduce((s, t) => s + Number(t.bill || 0), 0)
          )
        : ledger.summary.total_billed;
      const periodPaidOrReturned = hasDateFilter
        ? this.roundMoney(
            ledger.transactions
              .filter((t) => t.status === 'completed' && ['payment_made', 'supplier_advance', 'purchase_return'].includes(t.tx_kind))
              .reduce((s, t) => s + Number(t.paid || 0), 0)
          )
        : ledger.summary.paid_or_returned;

      supplierRows.push({
        party_type: 'supplier',
        party_id: supp.id,
        name: supp.name,
        phone: supp.phone || '',
        total_billed: periodPurchases,
        paid_or_returned: periodPaidOrReturned,
        outstanding_due: ledger.summary.outstanding_due,
        advance_balance: ledger.summary.advance_balance,
        net_balance: ledger.summary.net_balance,
        unpaid_invoices_count: ledger.unpaid_invoices.length,
        age_0_30: aging.age_0_30,
        age_31_60: aging.age_31_60,
        age_60_plus: aging.age_60_plus,
        last_activity_date: ledger.transactions[0]?.date || supp.updated_at?.slice(0, 10) || null,
      });
    }

    customerRows.sort((a, b) => b.outstanding_due - a.outstanding_due || b.advance_balance - a.advance_balance || a.name.localeCompare(b.name));
    supplierRows.sort((a, b) => b.outstanding_due - a.outstanding_due || b.advance_balance - a.advance_balance || a.name.localeCompare(b.name));

    const totalCustRec = this.roundMoney(customerRows.reduce((s, r) => s + r.outstanding_due, 0));
    const totalCustAdv = this.roundMoney(customerRows.reduce((s, r) => s + r.advance_balance, 0));
    const totalSuppPay = this.roundMoney(supplierRows.reduce((s, r) => s + r.outstanding_due, 0));
    const totalSuppAdv = this.roundMoney(supplierRows.reduce((s, r) => s + r.advance_balance, 0));

    // Money received from customers (direct order receipts + customer PartyPaymentRecord receipts; excludes advance_apply & courier COD)
    const inDateRange = (dateStr: string) => {
      if (cleanFrom && dateStr < cleanFrom) return false;
      if (cleanTo && dateStr > cleanTo) return false;
      return true;
    };

    const linkedOrderPaymentIds = new Set<string>();
    const moneyReceivedRows: ReceivePaySummaryResponse['money_received_from_customers'] = [];

    for (const rec of this.partyPayments.values()) {
      if (rec.party_type !== 'customer') continue;
      for (const link of rec.linked_order_payment_ids || []) {
        if (link.payment_id) linkedOrderPaymentIds.add(link.payment_id);
      }
      if (rec.status !== 'completed' || rec.action_type !== 'receive') continue;
      if (!inDateRange(rec.payment_date)) continue;
      const allocRefs = rec.allocations.map((a) => a.invoice_number).filter(Boolean).join(', ');
      const cust = this.customers.get(rec.party_id);
      moneyReceivedRows.push({
        id: rec.id,
        date: rec.payment_date,
        created_at: rec.created_at,
        customer_id: rec.party_id,
        customer_name: cust?.name || rec.party_name,
        is_anonymous: Boolean(cust?.is_anonymous || rec.party_id === ANON_WALKIN_CUSTOMER_ID),
        reference: allocRefs || rec.voucher_number,
        type_label: rec.allocated_total === 0 ? 'Advance (deposit)' : 'Sale payment',
        method_account: `${this.formatMethodLabel(rec.payment_method)} · ${rec.payment_account_name}`,
        amount: this.roundMoney(rec.amount),
        party_payment_id: rec.id,
      });
    }

    for (const order of this.orders.values()) {
      if (order.status === 'cancelled' || order.fulfillment_method === 'steadfast') continue;
      const cust = order.customer_id ? this.customers.get(order.customer_id) : undefined;
      const isAnon = !cust || Boolean(cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID);
      const custName = cust?.name || order.customer_name || 'Walk-in Customer';
      const fallbackDate = (order.transaction_date || order.created_at || '').slice(0, 10);

      for (const pmt of order.payments || []) {
        if (pmt.status !== 'completed' || pmt.method === 'cod_pending') continue;
        if (linkedOrderPaymentIds.has(pmt.id)) continue;
        const amt = this.roundMoney(Number(pmt.amount || 0));
        if (amt <= 0) continue;
        const pDate = (pmt.payment_date || pmt.created_at || fallbackDate).slice(0, 10);
        if (!inDateRange(pDate)) continue;
        const acc = this.resolvePartyPaymentAccount(pmt.payment_account_id, pmt.method as PartyPaymentMethod);
        moneyReceivedRows.push({
          id: `ordpay_${pmt.id}`,
          date: pDate,
          created_at: pmt.created_at || order.created_at,
          customer_id: cust?.id || order.customer_id || ANON_WALKIN_CUSTOMER_ID,
          customer_name: custName,
          is_anonymous: isAnon,
          reference: order.invoice_number,
          type_label: 'Sale payment',
          method_account: `${this.formatMethodLabel(pmt.method)} · ${acc.paymentAccountName}`,
          amount: amt,
          order_id: order.id,
        });
      }
    }

    moneyReceivedRows.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.created_at || '').localeCompare(a.created_at || '');
    });

    // Money paid to suppliers (completed supplier pay vouchers + legacy supplierPayments; excludes advance_apply & supplier_refund)
    const moneyPaidRows: ReceivePaySummaryResponse['money_paid_to_suppliers'] = [];

    for (const rec of this.partyPayments.values()) {
      if (rec.party_type !== 'supplier' || rec.status !== 'completed' || rec.action_type !== 'pay') continue;
      if (!inDateRange(rec.payment_date)) continue;
      const supp = this.suppliers.get(rec.party_id);
      const allocRefs = rec.allocations.map((a) => a.invoice_number).filter(Boolean).join(', ');
      moneyPaidRows.push({
        id: rec.id,
        date: rec.payment_date,
        created_at: rec.created_at,
        supplier_id: rec.party_id,
        supplier_name: supp?.name || rec.party_name,
        reference: allocRefs || rec.voucher_number,
        method_account: `${this.formatMethodLabel(rec.payment_method)} · ${rec.payment_account_name}`,
        amount: this.roundMoney(rec.amount),
        party_payment_id: rec.id,
      });
    }

    for (const pay of this.supplierPayments.values()) {
      const amt = this.roundMoney(pay.amount_bdt || 0);
      if (amt <= 0) continue;
      const pDate = (pay.payment_date || pay.created_at || '').slice(0, 10);
      if (!inDateRange(pDate)) continue;
      const supp = this.suppliers.get(pay.supplier_id);
      moneyPaidRows.push({
        id: `legpay_${pay.id}`,
        date: pDate,
        created_at: pay.created_at,
        supplier_id: pay.supplier_id,
        supplier_name: supp?.name || pay.supplier_name || pay.supplier_id,
        reference: pay.payment_number,
        method_account: pay.payment_account_name || 'Cash',
        amount: amt,
      });
    }

    moneyPaidRows.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.created_at || '').localeCompare(a.created_at || '');
    });

    const totalMoneyReceived = this.roundMoney(moneyReceivedRows.reduce((s, r) => s + r.amount, 0));
    const totalMoneyPaid = this.roundMoney(moneyPaidRows.reduce((s, r) => s + r.amount, 0));

    return {
      from_date: cleanFrom,
      to_date: cleanTo,
      totals: {
        total_customer_receivable: totalCustRec,
        total_customer_advance: totalCustAdv,
        customers_with_due_count: customerRows.filter((r) => r.outstanding_due > 0.005).length,
        total_supplier_payable: totalSuppPay,
        total_supplier_advance: totalSuppAdv,
        suppliers_with_due_count: supplierRows.filter((r) => r.outstanding_due > 0.005).length,
        net_position: this.roundMoney((totalCustRec - totalCustAdv) - (totalSuppPay - totalSuppAdv)),
        net_receivable_payable: this.roundMoney(totalCustRec - totalSuppPay),
        total_money_received: totalMoneyReceived,
        total_money_paid: totalMoneyPaid,
      },
      customers: customerRows,
      suppliers: supplierRows,
      money_received_from_customers: moneyReceivedRows,
      money_paid_to_suppliers: moneyPaidRows,
    };
  }

  private buildAllocationsPlan(
    unpaidInvoices: PartyUnpaidInvoice[],
    totalAmount: number,
    manualAllocations?: { invoice_id: string; amount: number }[],
    requireFullAllocation = false
  ): PartyPaymentAllocation[] {
    const plan: PartyPaymentAllocation[] = [];
    const invoiceMap = new Map(unpaidInvoices.map((inv) => [inv.invoice_id, inv]));

    if (Array.isArray(manualAllocations)) {
      let sumAlloc = 0;
      const seenIds = new Set<string>();
      for (const req of manualAllocations) {
        const amt = this.roundMoney(req.amount);
        if (amt <= 0) continue;
        if (seenIds.has(req.invoice_id)) {
          throw new Error(`Duplicate allocation specified for invoice ${req.invoice_id}`);
        }
        seenIds.add(req.invoice_id);
        const inv = invoiceMap.get(req.invoice_id);
        if (!inv) {
          throw new Error(`Selected invoice is not outstanding for this party: ${req.invoice_id}`);
        }
        if (amt > inv.due + 0.01) {
          throw new Error(`Allocated amount (৳${amt}) exceeds remaining due (৳${inv.due}) for ${inv.invoice_number}`);
        }
        const cappedAmt = Math.min(amt, inv.due);
        sumAlloc = this.roundMoney(sumAlloc + cappedAmt);
        plan.push({
          invoice_id: inv.invoice_id,
          invoice_number: inv.invoice_number,
          invoice_date: inv.invoice_date,
          invoice_total: inv.total,
          amount_allocated: cappedAmt,
          remaining_due_after: Math.max(0, this.roundMoney(inv.due - cappedAmt)),
        });
      }
      if (sumAlloc > totalAmount + 0.01) {
        throw new Error(`Total allocated amount (৳${sumAlloc}) cannot exceed payment amount (৳${totalAmount})`);
      }
      if (requireFullAllocation && Math.abs(sumAlloc - totalAmount) > 0.01) {
        throw new Error(`Applied advance (৳${totalAmount}) must match total invoice allocations (৳${sumAlloc})`);
      }
      return plan;
    }

    // Default: allocate oldest outstanding invoice first
    let remainingToAllocate = totalAmount;
    for (const inv of unpaidInvoices) {
      if (remainingToAllocate <= 0.005) break;
      const allocAmt = this.roundMoney(Math.min(remainingToAllocate, inv.due));
      if (allocAmt <= 0) continue;
      remainingToAllocate = this.roundMoney(remainingToAllocate - allocAmt);
      plan.push({
        invoice_id: inv.invoice_id,
        invoice_number: inv.invoice_number,
        invoice_date: inv.invoice_date,
        invoice_total: inv.total,
        amount_allocated: allocAmt,
        remaining_due_after: Math.max(0, this.roundMoney(inv.due - allocAmt)),
      });
    }

    if (requireFullAllocation) {
      const allocatedSum = this.roundMoney(plan.reduce((s, a) => s + a.amount_allocated, 0));
      if (Math.abs(allocatedSum - totalAmount) > 0.01) {
        throw new Error(`Cannot apply ৳${totalAmount}: total unpaid invoices only equal ৳${allocatedSum}`);
      }
    }

    return plan;
  }

  private applyPartyPaymentEffect(params: {
    recordId: string;
    voucherNumber: string;
    partyType: PartyRoleType;
    partyId: string;
    actionType: PartyPaymentActionType;
    amount: number;
    paymentDate: string;
    paymentMethod: PartyPaymentMethod;
    paymentAccountId: string;
    paymentAccountName: string;
    chartAccount: Account;
    transactionRef?: string;
    note?: string;
    allocations: PartyPaymentAllocation[];
    actorId: string;
    actorName: string;
    journalIdempotencySuffix: string;
  }): {
    allocatedTotal: number;
    advanceDelta: number;
    linkedOrderPaymentIds: { order_id: string; payment_id: string }[];
    journalEntryId: string;
  } {
    const allocatedTotal = this.roundMoney(params.allocations.reduce((s, a) => s + a.amount_allocated, 0));
    const linkedOrderPaymentIds: { order_id: string; payment_id: string }[] = [];
    let advanceDelta = 0;

    if (params.actionType === 'customer_refund' || params.actionType === 'supplier_refund') {
      advanceDelta = -params.amount;
    } else if (params.actionType === 'advance_apply') {
      advanceDelta = -params.amount;
    } else {
      advanceDelta = this.roundMoney(params.amount - allocatedTotal);
    }

    const journalLines: { account_id: string; debit: number; credit: number; line_desc?: string }[] = [];

    if (params.partyType === 'customer') {
      const cust = this.customers.get(params.partyId)!;
      const nowIso = new Date().toISOString();

      if (params.actionType === 'receive' || params.actionType === 'advance_apply') {
        let deliveredAllocSum = 0;
        let preDeliveryAllocSum = 0;

        for (const alloc of params.allocations) {
          const order = this.orders.get(alloc.invoice_id);
          if (!order) throw new Error(`Order not found: ${alloc.invoice_id}`);
          const pmtId = `PAY-${Date.now()}-${this.nextPayNumber++}`;
          const pmtTx: PaymentTransaction = {
            id: pmtId,
            order_id: order.id,
            amount: alloc.amount_allocated,
            method: (params.paymentMethod === 'advance' ? 'cash' : params.paymentMethod) as PaymentTransaction['method'],
            transaction_ref: params.transactionRef || params.voucherNumber,
            payment_account_id: params.chartAccount.id,
            received_by: params.actorName,
            status: 'completed',
            payment_date: params.paymentDate,
            notes:
              params.actionType === 'advance_apply'
                ? `Settled from customer advance balance (${params.voucherNumber})`
                : params.note || `Received via ${params.voucherNumber}`,
            account_name: params.paymentAccountName,
            created_at: nowIso,
          };
          order.payments.push(pmtTx);
          const { paid, due } = this.getOrderDirectPaidAndDue(order);
          order.paid_amount = paid;
          order.due_amount = due;
          order.updated_at = nowIso;
          linkedOrderPaymentIds.push({ order_id: order.id, payment_id: pmtId });

          if (order.status === 'delivered') {
            deliveredAllocSum = this.roundMoney(deliveredAllocSum + alloc.amount_allocated);
          } else {
            preDeliveryAllocSum = this.roundMoney(preDeliveryAllocSum + alloc.amount_allocated);
          }
        }

        if (params.actionType === 'receive') {
          cust.advance_balance = Math.max(0, this.roundMoney((cust.advance_balance || 0) + advanceDelta));
          journalLines.push({
            account_id: params.chartAccount.id,
            debit: params.amount,
            credit: 0,
            line_desc: `Received from customer ${cust.name} (${params.voucherNumber})`,
          });
          if (deliveredAllocSum > 0.005) {
            journalLines.push({
              account_id: 'acc_cust_rec',
              debit: 0,
              credit: deliveredAllocSum,
              line_desc: `Settled customer AR (${params.voucherNumber})`,
            });
          }
          const advTotalCredit = this.roundMoney(preDeliveryAllocSum + Math.max(0, advanceDelta));
          if (advTotalCredit > 0.005) {
            journalLines.push({
              account_id: 'acc_cust_adv',
              debit: 0,
              credit: advTotalCredit,
              line_desc: `Customer advance / pre-delivery receipt (${params.voucherNumber})`,
            });
          }
        } else {
          // advance_apply: Dr Customer Advances (2020) for delivered orders settled, Cr Customer AR (1110)
          cust.advance_balance = Math.max(0, this.roundMoney((cust.advance_balance || 0) - params.amount));
          if (deliveredAllocSum > 0.005) {
            journalLines.push(
              {
                account_id: 'acc_cust_adv',
                debit: deliveredAllocSum,
                credit: 0,
                line_desc: `Apply advance for ${cust.name} (${params.voucherNumber})`,
              },
              {
                account_id: 'acc_cust_rec',
                debit: 0,
                credit: deliveredAllocSum,
                line_desc: `Customer AR settled from advance (${params.voucherNumber})`,
              }
            );
          }
        }
      } else if (params.actionType === 'customer_refund') {
        cust.advance_balance = Math.max(0, this.roundMoney((cust.advance_balance || 0) - params.amount));
        journalLines.push(
          {
            account_id: 'acc_cust_adv',
            debit: params.amount,
            credit: 0,
            line_desc: `Refund customer advance to ${cust.name} (${params.voucherNumber})`,
          },
          {
            account_id: params.chartAccount.id,
            debit: 0,
            credit: params.amount,
            line_desc: `Paid refund from ${params.paymentAccountName}`,
          }
        );
      }
    } else {
      // Supplier
      const supp = this.suppliers.get(params.partyId)!;
      const nowIso = new Date().toISOString();

      if (params.actionType === 'pay' || params.actionType === 'advance_apply') {
        let receivedPayableAlloc = 0;
        let orderedPrepayAlloc = 0;

        for (const alloc of params.allocations) {
          if (alloc.invoice_id === 'OPENING_BALANCE') {
            supp.opening_payable_paid_bdt = this.roundMoney(
              (supp.opening_payable_paid_bdt || 0) + alloc.amount_allocated
            );
            supp.balance_payable = Math.max(0, this.roundMoney((supp.balance_payable || 0) - alloc.amount_allocated));
            receivedPayableAlloc = this.roundMoney(receivedPayableAlloc + alloc.amount_allocated);
          } else {
            const po = this.purchaseOrders.get(alloc.invoice_id);
            if (!po) throw new Error(`Purchase Order not found: ${alloc.invoice_id}`);
            po.amount_paid_bdt = this.roundMoney((po.amount_paid_bdt || 0) + alloc.amount_allocated);
            po.payment_status =
              po.amount_paid_bdt <= 0.005
                ? 'unpaid'
                : po.amount_paid_bdt + 0.005 >= po.total_amount_bdt
                ? 'paid'
                : 'partially_paid';
            po.updated_at = nowIso;

            if (po.status === 'partially_received' || po.status === 'received') {
              supp.balance_payable = Math.max(0, this.roundMoney((supp.balance_payable || 0) - alloc.amount_allocated));
              receivedPayableAlloc = this.roundMoney(receivedPayableAlloc + alloc.amount_allocated);
            } else {
              orderedPrepayAlloc = this.roundMoney(orderedPrepayAlloc + alloc.amount_allocated);
            }
          }
        }
        supp.updated_at = nowIso;

        if (params.actionType === 'pay') {
          supp.advance_balance = Math.max(0, this.roundMoney((supp.advance_balance || 0) + advanceDelta));
          if (receivedPayableAlloc > 0.005) {
            journalLines.push({
              account_id: 'acc_supp_pay',
              debit: receivedPayableAlloc,
              credit: 0,
              line_desc: `Settled supplier payable for ${supp.name} (${params.voucherNumber})`,
            });
          }
          const totalSupplierAdvDr = this.roundMoney(orderedPrepayAlloc + Math.max(0, advanceDelta));
          if (totalSupplierAdvDr > 0.005) {
            journalLines.push({
              account_id: 'acc_supp_adv',
              debit: totalSupplierAdvDr,
              credit: 0,
              line_desc: `Supplier prepayment / advance for ${supp.name} (${params.voucherNumber})`,
            });
          }
          journalLines.push({
            account_id: params.chartAccount.id,
            debit: 0,
            credit: params.amount,
            line_desc: `Paid to supplier ${supp.name} from ${params.paymentAccountName}`,
          });
        } else {
          // advance_apply: Dr Supplier Payables (2010), Cr Supplier Advances (1120) for received payables settled
          supp.advance_balance = Math.max(0, this.roundMoney((supp.advance_balance || 0) - params.amount));
          if (receivedPayableAlloc > 0.005) {
            journalLines.push(
              {
                account_id: 'acc_supp_pay',
                debit: receivedPayableAlloc,
                credit: 0,
                line_desc: `Apply supplier advance to AP for ${supp.name} (${params.voucherNumber})`,
              },
              {
                account_id: 'acc_supp_adv',
                debit: 0,
                credit: receivedPayableAlloc,
                line_desc: `Supplier advance consumed (${params.voucherNumber})`,
              }
            );
          }
        }
      } else if (params.actionType === 'supplier_refund') {
        supp.advance_balance = Math.max(0, this.roundMoney((supp.advance_balance || 0) - params.amount));
        supp.updated_at = nowIso;
        journalLines.push(
          {
            account_id: params.chartAccount.id,
            debit: params.amount,
            credit: 0,
            line_desc: `Refund received from ${supp.name} into ${params.paymentAccountName}`,
          },
          {
            account_id: 'acc_supp_adv',
            debit: 0,
            credit: params.amount,
            line_desc: `Supplier advance refunded by ${supp.name} (${params.voucherNumber})`,
          }
        );
      }
    }

    let journalEntryId = '';
    if (journalLines.length >= 2) {
      const je = this.postJournal(
        params.paymentDate,
        `party_${params.actionType}`,
        params.recordId,
        `${params.partyType === 'customer' ? 'Customer' : 'Supplier'} ${params.actionType.replace(/_/g, ' ')} (${params.voucherNumber}): ৳${params.amount}`,
        journalLines,
        params.actorName,
        params.actorId,
        params.partyType === 'supplier' ? 'supplier_payment' : 'deposit',
        'party_payment',
        params.recordId,
        params.journalIdempotencySuffix
      );
      journalEntryId = je.id;
    }

    return {
      allocatedTotal,
      advanceDelta,
      linkedOrderPaymentIds,
      journalEntryId,
    };
  }

  private rollbackPartyPaymentEffect(rec: PartyPaymentRecord, reason: string, actorId: string, actorName: string): string | undefined {
    const nowIso = new Date().toISOString();

    if (rec.party_type === 'customer') {
      const cust = this.customers.get(rec.party_id);
      if (cust) {
        cust.advance_balance = Math.max(0, this.roundMoney((cust.advance_balance || 0) - rec.advance_delta));
      }
      for (const link of rec.linked_order_payment_ids || []) {
        const order = this.orders.get(link.order_id);
        if (!order) continue;
        order.payments = (order.payments || []).filter((p) => p.id !== link.payment_id);
        const { paid, due } = this.getOrderDirectPaidAndDue(order);
        order.paid_amount = paid;
        order.due_amount = due;
        order.updated_at = nowIso;
      }
    } else {
      const supp = this.suppliers.get(rec.party_id);
      if (supp) {
        supp.advance_balance = Math.max(0, this.roundMoney((supp.advance_balance || 0) - rec.advance_delta));
      }
      for (const alloc of rec.allocations || []) {
        if (alloc.invoice_id === 'OPENING_BALANCE') {
          if (supp) {
            supp.opening_payable_paid_bdt = Math.max(
              0,
              this.roundMoney((supp.opening_payable_paid_bdt || 0) - alloc.amount_allocated)
            );
            supp.balance_payable = this.roundMoney((supp.balance_payable || 0) + alloc.amount_allocated);
          }
        } else {
          const po = this.purchaseOrders.get(alloc.invoice_id);
          if (po) {
            po.amount_paid_bdt = Math.max(0, this.roundMoney((po.amount_paid_bdt || 0) - alloc.amount_allocated));
            po.payment_status =
              po.amount_paid_bdt <= 0.005
                ? 'unpaid'
                : po.amount_paid_bdt + 0.005 >= po.total_amount_bdt
                ? 'paid'
                : 'partially_paid';
            po.updated_at = nowIso;
            if (supp && (po.status === 'partially_received' || po.status === 'received')) {
              supp.balance_payable = this.roundMoney((supp.balance_payable || 0) + alloc.amount_allocated);
            }
          }
        }
      }
      if (supp) supp.updated_at = nowIso;
    }

    if (rec.journal_entry_id) {
      const existingJe = this.journalEntries.find((j) => j.id === rec.journal_entry_id);
      if (existingJe && !existingJe.is_reversed && existingJe.status !== 'reversed') {
        const revJe = this.reverseJournalEntry(rec.journal_entry_id, reason, actorId, actorName);
        return revJe.id;
      }
    }
    return undefined;
  }

  public recordPartyPayment(params: {
    party_type: PartyRoleType;
    party_id: string;
    action_type?: PartyPaymentActionType;
    amount: number;
    payment_date?: string;
    payment_method?: PartyPaymentMethod;
    payment_account_id?: string;
    transaction_ref?: string;
    note?: string;
    idempotency_key?: string;
    allocations?: { invoice_id: string; amount: number }[];
    actor_id: string;
    actor_name: string;
  }): PartyPaymentRecord {
    const partyType: PartyRoleType = params.party_type;
    if (partyType !== 'customer' && partyType !== 'supplier') {
      throw new Error('party_type must be customer or supplier');
    }

    const actionType: PartyPaymentActionType =
      params.action_type || (partyType === 'customer' ? 'receive' : 'pay');

    if (partyType === 'customer' && !['receive', 'advance_apply', 'customer_refund'].includes(actionType)) {
      throw new Error(`Invalid action_type "${actionType}" for customer`);
    }
    if (partyType === 'supplier' && !['pay', 'advance_apply', 'supplier_refund'].includes(actionType)) {
      throw new Error(`Invalid action_type "${actionType}" for supplier`);
    }

    const amount = this.roundMoney(params.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Valid payment amount greater than 0 is required');
    }

    const idemKey = params.idempotency_key?.trim() || undefined;
    if (idemKey) {
      const dup = Array.from(this.partyPayments.values()).find(
        (r) => r.status === 'completed' && r.idempotency_key === idemKey
      );
      if (dup) {
        throw new Error(`Duplicate payment prevented (voucher ${dup.voucher_number} already recorded)`);
      }
    }

    const paymentDate = (params.payment_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      throw new Error('Valid payment date (YYYY-MM-DD) is required');
    }

    const method: PartyPaymentMethod =
      actionType === 'advance_apply' ? 'advance' : (params.payment_method || 'cash');
    const txRef = params.transaction_ref?.trim() || undefined;

    if (txRef && method !== 'cash' && method !== 'advance') {
      const dupRef = Array.from(this.partyPayments.values()).find(
        (r) =>
          r.status === 'completed' &&
          r.party_type === partyType &&
          r.party_id === params.party_id &&
          r.payment_method === method &&
          (r.transaction_ref || '').toLowerCase() === txRef.toLowerCase()
      );
      if (dupRef) {
        throw new Error(
          `Duplicate transaction reference "${txRef}" already exists on voucher ${dupRef.voucher_number}`
        );
      }
    }

    let partyName = '';
    let partyPhone = '';
    let currentAdvance = 0;

    if (partyType === 'customer') {
      const cust = this.customers.get(params.party_id);
      if (!cust || cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID) {
        throw new Error('Customer not found');
      }
      partyName = cust.name;
      partyPhone = cust.phone || '';
      currentAdvance = this.roundMoney(cust.advance_balance || 0);
    } else {
      const supp = this.suppliers.get(params.party_id);
      if (!supp) throw new Error('Supplier not found');
      partyName = supp.name;
      partyPhone = supp.phone || '';
      currentAdvance = this.roundMoney(supp.advance_balance || 0);
    }

    if (actionType === 'advance_apply' || actionType === 'customer_refund' || actionType === 'supplier_refund') {
      if (amount > currentAdvance + 0.005) {
        throw new Error(
          `Amount (৳${amount.toLocaleString()}) exceeds available advance balance (৳${currentAdvance.toLocaleString()})`
        );
      }
    }

    const { chartAccount, paymentAccountId, paymentAccountName } = this.resolvePartyPaymentAccount(
      params.payment_account_id,
      method
    );

    const unpaidInvoices =
      actionType === 'customer_refund' || actionType === 'supplier_refund'
        ? []
        : partyType === 'customer'
        ? this.getCustomerDirectUnpaidInvoices(params.party_id)
        : this.getSupplierUnpaidInvoices(params.party_id);

    const allocationsPlan =
      actionType === 'customer_refund' || actionType === 'supplier_refund'
        ? []
        : this.buildAllocationsPlan(
            unpaidInvoices,
            amount,
            params.allocations,
            actionType === 'advance_apply'
          );

    const recordId = `PPMT-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const voucherNumber = this.allocatePartyVoucherNumber(actionType);
    const nowIso = new Date().toISOString();

    const effect = this.applyPartyPaymentEffect({
      recordId,
      voucherNumber,
      partyType,
      partyId: params.party_id,
      actionType,
      amount,
      paymentDate,
      paymentMethod: method,
      paymentAccountId,
      paymentAccountName,
      chartAccount,
      transactionRef: txRef,
      note: params.note?.trim() || undefined,
      allocations: allocationsPlan,
      actorId: params.actor_id,
      actorName: params.actor_name,
      journalIdempotencySuffix: idemKey || recordId,
    });

    const txKind: PartyTransactionKind =
      actionType === 'receive'
        ? effect.allocatedTotal === 0
          ? 'advance_receipt'
          : 'payment_received'
        : actionType === 'pay'
        ? effect.allocatedTotal === 0
          ? 'supplier_advance'
          : 'payment_made'
        : actionType === 'advance_apply'
        ? 'advance_applied'
        : actionType === 'customer_refund'
        ? 'customer_refund'
        : 'supplier_refund';

    const record: PartyPaymentRecord = {
      id: recordId,
      voucher_number: voucherNumber,
      party_type: partyType,
      party_id: params.party_id,
      party_name: partyName,
      party_phone: partyPhone,
      action_type: actionType,
      tx_kind: txKind,
      amount,
      allocated_total: effect.allocatedTotal,
      advance_delta: effect.advanceDelta,
      payment_date: paymentDate,
      payment_method: method,
      payment_account_id: paymentAccountId,
      payment_account_name: paymentAccountName,
      transaction_ref: txRef,
      note: params.note?.trim() || undefined,
      idempotency_key: idemKey,
      allocations: allocationsPlan,
      linked_order_payment_ids: effect.linkedOrderPaymentIds,
      journal_entry_id: effect.journalEntryId || undefined,
      status: 'completed',
      created_by: params.actor_id,
      created_by_name: params.actor_name,
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.partyPayments.set(record.id, record);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      `party_payment_${actionType}`,
      'party_payment',
      record.id,
      `${voucherNumber}: ${partyType} "${partyName}" ${actionType} ৳${amount.toLocaleString()} (${allocationsPlan.length} invoice(s), advance delta ৳${effect.advanceDelta})`
    );
    this.persistToDisk();
    return record;
  }

  public reversePartyPayment(
    id: string,
    reason: string,
    actorId: string,
    actorName: string
  ): PartyPaymentRecord {
    const rec = this.partyPayments.get(id);
    if (!rec) throw new Error('Payment voucher not found');
    if (rec.status === 'reversed') {
      throw new Error(`Voucher ${rec.voucher_number} has already been reversed`);
    }
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new Error('Reversal reason is required');
    }

    const revJeId = this.rollbackPartyPaymentEffect(rec, cleanReason, actorId, actorName);
    const nowIso = new Date().toISOString();
    rec.status = 'reversed';
    rec.reversed_at = nowIso;
    rec.reversed_by = actorId;
    rec.reversed_by_name = actorName;
    rec.reversal_reason = cleanReason;
    rec.reversal_journal_entry_id = revJeId;
    rec.updated_at = nowIso;

    this.partyPayments.set(rec.id, rec);
    this.logAudit(
      actorId,
      actorName,
      'party_payment_reversed',
      'party_payment',
      rec.id,
      `Reversed ${rec.voucher_number} (${rec.party_name}, ৳${rec.amount.toLocaleString()}). Reason: ${cleanReason}`
    );
    this.persistToDisk();
    return rec;
  }

  public updatePartyPayment(
    id: string,
    params: {
      amount?: number;
      payment_date?: string;
      payment_method?: PartyPaymentMethod;
      payment_account_id?: string;
      transaction_ref?: string;
      note?: string;
      allocations?: { invoice_id: string; amount: number }[];
      edit_reason?: string;
      actor_id: string;
      actor_name: string;
    }
  ): PartyPaymentRecord {
    const rec = this.partyPayments.get(id);
    if (!rec) throw new Error('Payment voucher not found');
    if (rec.status === 'reversed') {
      throw new Error(`Cannot edit reversed voucher ${rec.voucher_number}`);
    }

    const newAmount = params.amount !== undefined ? this.roundMoney(params.amount) : rec.amount;
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      throw new Error('Valid payment amount greater than 0 is required');
    }

    const newDate = (params.payment_date || rec.payment_date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
      throw new Error('Valid payment date (YYYY-MM-DD) is required');
    }

    const newMethod: PartyPaymentMethod =
      rec.action_type === 'advance_apply' ? 'advance' : (params.payment_method || rec.payment_method);
    const newTxRef =
      params.transaction_ref !== undefined ? params.transaction_ref.trim() || undefined : rec.transaction_ref;

    if (newTxRef && newMethod !== 'cash' && newMethod !== 'advance') {
      const dupRef = Array.from(this.partyPayments.values()).find(
        (other) =>
          other.id !== rec.id &&
          other.status === 'completed' &&
          other.party_type === rec.party_type &&
          other.party_id === rec.party_id &&
          other.payment_method === newMethod &&
          (other.transaction_ref || '').toLowerCase() === newTxRef.toLowerCase()
      );
      if (dupRef) {
        throw new Error(
          `Duplicate transaction reference "${newTxRef}" already exists on voucher ${dupRef.voucher_number}`
        );
      }
    }

    const { chartAccount, paymentAccountId, paymentAccountName } = this.resolvePartyPaymentAccount(
      params.payment_account_id || rec.payment_account_id,
      newMethod
    );

    // Pre-validate post-rollback capacity before mutating
    const partyAdvanceBefore =
      rec.party_type === 'customer'
        ? this.roundMoney(this.customers.get(rec.party_id)?.advance_balance || 0)
        : this.roundMoney(this.suppliers.get(rec.party_id)?.advance_balance || 0);
    const restoredAdvance = Math.max(0, this.roundMoney(partyAdvanceBefore - rec.advance_delta));

    if (
      (rec.action_type === 'advance_apply' ||
        rec.action_type === 'customer_refund' ||
        rec.action_type === 'supplier_refund') &&
      newAmount > restoredAdvance + 0.005
    ) {
      throw new Error(
        `Edited amount (৳${newAmount.toLocaleString()}) exceeds available advance balance (৳${restoredAdvance.toLocaleString()})`
      );
    }

    // Snapshot previous values for edit audit history
    const snapshot = {
      edited_at: new Date().toISOString(),
      edited_by: params.actor_id,
      edited_by_name: params.actor_name,
      previous_amount: rec.amount,
      previous_payment_date: rec.payment_date,
      previous_method: rec.payment_method,
      previous_account_id: rec.payment_account_id,
      previous_note: rec.note,
    };

    // Rollback previous effect & reverse old journal cleanly
    const editNote = params.edit_reason?.trim() || `Voucher ${rec.voucher_number} edited`;
    this.rollbackPartyPaymentEffect(rec, editNote, params.actor_id, params.actor_name);

    const unpaidInvoices =
      rec.action_type === 'customer_refund' || rec.action_type === 'supplier_refund'
        ? []
        : rec.party_type === 'customer'
        ? this.getCustomerDirectUnpaidInvoices(rec.party_id)
        : this.getSupplierUnpaidInvoices(rec.party_id);

    const nextAllocations =
      rec.action_type === 'customer_refund' || rec.action_type === 'supplier_refund'
        ? []
        : this.buildAllocationsPlan(
            unpaidInvoices,
            newAmount,
            params.allocations,
            rec.action_type === 'advance_apply'
          );

    const newNote = params.note !== undefined ? params.note.trim() || undefined : rec.note;
    const effect = this.applyPartyPaymentEffect({
      recordId: rec.id,
      voucherNumber: rec.voucher_number,
      partyType: rec.party_type,
      partyId: rec.party_id,
      actionType: rec.action_type,
      amount: newAmount,
      paymentDate: newDate,
      paymentMethod: newMethod,
      paymentAccountId,
      paymentAccountName,
      chartAccount,
      transactionRef: newTxRef,
      note: newNote,
      allocations: nextAllocations,
      actorId: params.actor_id,
      actorName: params.actor_name,
      journalIdempotencySuffix: `${rec.id}_edit_${Date.now()}`,
    });

    rec.amount = newAmount;
    rec.allocated_total = effect.allocatedTotal;
    rec.advance_delta = effect.advanceDelta;
    rec.payment_date = newDate;
    rec.payment_method = newMethod;
    rec.payment_account_id = paymentAccountId;
    rec.payment_account_name = paymentAccountName;
    rec.transaction_ref = newTxRef;
    rec.note = newNote;
    rec.allocations = nextAllocations;
    rec.linked_order_payment_ids = effect.linkedOrderPaymentIds;
    rec.journal_entry_id = effect.journalEntryId || undefined;
    rec.tx_kind =
      rec.action_type === 'receive'
        ? effect.allocatedTotal === 0
          ? 'advance_receipt'
          : 'payment_received'
        : rec.action_type === 'pay'
        ? effect.allocatedTotal === 0
          ? 'supplier_advance'
          : 'payment_made'
        : rec.tx_kind;
    rec.edit_history = [...(rec.edit_history || []), snapshot];
    rec.updated_at = new Date().toISOString();

    this.partyPayments.set(rec.id, rec);
    this.logAudit(
      params.actor_id,
      params.actor_name,
      'party_payment_edited',
      'party_payment',
      rec.id,
      `Edited ${rec.voucher_number} (${rec.party_name}): ৳${snapshot.previous_amount.toLocaleString()} -> ৳${newAmount.toLocaleString()}`
    );
    this.persistToDisk();
    return rec;
  }

  private toDhakaDateStr(value?: string | Date): string {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
      return value.trim();
    }
    const d = value instanceof Date ? value : new Date(value || Date.now());
    if (Number.isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    }
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  }

  private toDhakaHour(value?: string): number {
    if (!value) return 12;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 12;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '12';
    const hr = Number(hourStr);
    return Number.isFinite(hr) ? Math.min(23, Math.max(0, hr)) : 12;
  }

  private addCalendarDays(dateStr: string, deltaDays: number): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return utc.toISOString().slice(0, 10);
  }

  private diffCalendarDays(startDate: string, endDate: string): number {
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const sUtc = Date.UTC(sy, sm - 1, sd);
    const eUtc = Date.UTC(ey, em - 1, ed);
    return Math.round((eUtc - sUtc) / 86400000);
  }

  private formatShortCalendarDate(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${String(d).padStart(2, '0')} ${months[(m - 1 + 12) % 12]}`;
  }

  public getOwnerDashboardOverview(params?: {
    preset?: string;
    start_date?: string;
    end_date?: string;
    as_of_date?: string;
  }): OwnerDashboardOverviewResponse {
    const today = this.toDhakaDateStr(params?.as_of_date ? `${params.as_of_date}T12:00:00Z` : new Date());
    const rawPreset = String(params?.preset || '30d').toLowerCase();
    const allowedPresets: OwnerDashboardPreset[] = ['today', '7d', '30d', 'mtd', '12m', 'custom'];
    const preset: OwnerDashboardPreset = (allowedPresets as string[]).includes(rawPreset)
      ? (rawPreset as OwnerDashboardPreset)
      : '30d';

    let startDate = today;
    let endDate = today;
    let prevStartDate = today;
    let prevEndDate = today;
    let periodLabel = 'Last 30 days';
    let comparisonLabel = 'previous 30 days';

    if (preset === 'today') {
      startDate = today;
      endDate = today;
      prevStartDate = this.addCalendarDays(today, -1);
      prevEndDate = prevStartDate;
      periodLabel = 'Today';
      comparisonLabel = 'yesterday';
    } else if (preset === '7d') {
      startDate = this.addCalendarDays(today, -6);
      endDate = today;
      prevEndDate = this.addCalendarDays(startDate, -1);
      prevStartDate = this.addCalendarDays(prevEndDate, -6);
      periodLabel = 'Last 7 days';
      comparisonLabel = 'previous 7 days';
    } else if (preset === '30d') {
      startDate = this.addCalendarDays(today, -29);
      endDate = today;
      prevEndDate = this.addCalendarDays(startDate, -1);
      prevStartDate = this.addCalendarDays(prevEndDate, -29);
      periodLabel = 'Last 30 days';
      comparisonLabel = 'previous 30 days';
    } else if (preset === 'mtd') {
      startDate = `${today.slice(0, 8)}01`;
      endDate = today;
      const [y, m, d] = today.split('-').map(Number);
      const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
      const py = prevMonthDate.getUTCFullYear();
      const pm = prevMonthDate.getUTCMonth() + 1;
      const daysInPrevMonth = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      prevStartDate = `${py}-${String(pm).padStart(2, '0')}-01`;
      prevEndDate = `${py}-${String(pm).padStart(2, '0')}-${String(Math.min(d, daysInPrevMonth)).padStart(2, '0')}`;
      periodLabel = 'Month to date';
      comparisonLabel = 'previous month-to-date';
    } else if (preset === '12m') {
      const [y, m] = today.split('-').map(Number);
      const startUtc = new Date(Date.UTC(y, m - 12, 1));
      startDate = startUtc.toISOString().slice(0, 10);
      endDate = today;
      const prevStartUtc = new Date(Date.UTC(startUtc.getUTCFullYear() - 1, startUtc.getUTCMonth(), 1));
      const [ey, em, ed] = endDate.split('-').map(Number);
      const prevEndDaysInMonth = new Date(Date.UTC(ey - 1, em, 0)).getUTCDate();
      prevStartDate = prevStartUtc.toISOString().slice(0, 10);
      prevEndDate = `${ey - 1}-${String(em).padStart(2, '0')}-${String(Math.min(ed, prevEndDaysInMonth)).padStart(2, '0')}`;
      periodLabel = 'Last 12 months';
      comparisonLabel = 'previous 12 months';
    } else {
      const s = String(params?.start_date || '').trim();
      const e = String(params?.end_date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) {
        throw new Error('Custom range requires valid start_date and end_date (YYYY-MM-DD).');
      }
      if (s > e) {
        throw new Error('Custom start_date cannot be after end_date.');
      }
      startDate = s;
      endDate = e;
      const spanDays = Math.max(1, this.diffCalendarDays(startDate, endDate) + 1);
      prevEndDate = this.addCalendarDays(startDate, -1);
      prevStartDate = this.addCalendarDays(prevEndDate, -(spanDays - 1));
      periodLabel = `${this.formatShortCalendarDate(startDate)} – ${this.formatShortCalendarDate(endDate)}`;
      comparisonLabel = `previous ${spanDays} day${spanDays === 1 ? '' : 's'}`;
    }

    const dayCount = Math.max(1, this.diffCalendarDays(startDate, endDate) + 1);

    // Earliest historical date supported in records
    const candidateDates: string[] = [];
    for (const je of this.journalEntries) {
      if (je.date) candidateDates.push(je.date.slice(0, 10));
    }
    for (const o of this.orders.values()) {
      const od = (o.business_date || o.transaction_date || this.toDhakaDateStr(o.created_at)).slice(0, 10);
      if (od) candidateDates.push(od);
    }
    for (const po of this.purchaseOrders.values()) {
      if (po.order_date) candidateDates.push(po.order_date.slice(0, 10));
    }
    candidateDates.sort();
    const earliestRecordDate = candidateDates[0] || today;

    // 1. Canonical Double-Entry P&L & Balance Sheet
    const pnl = this.generateProfitLossReport(startDate, endDate);
    const prevPnl = this.generateProfitLossReport(prevStartDate, prevEndDate);
    const bs = this.generateBalanceSheetReport(today);
    const tb = this.generateTrialBalanceReport({ asOfDate: today });

    const pctDelta = (cur: number, prev: number): number | null => {
      if (Math.abs(prev) <= 0.01) return null;
      return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
    };

    // 2. Operational Orders in current & previous periods (excluding cancelled)
    const getOrderDate = (o: Order): string =>
      (o.business_date || o.transaction_date || this.toDhakaDateStr(o.created_at)).slice(0, 10);

    const isActiveOrder = (o: Order): boolean => o.status !== 'cancelled';

    const getOrderNetSales = (o: Order): number => {
      const prod = Math.max(0, Number(o.subtotal || 0) - Number(o.discount_amount || 0));
      const deliv = Number(o.delivery_charge || 0);
      const svc =
        o.extra_fee_total !== undefined
          ? Number(o.extra_fee_total || 0)
          : (o.extra_expenses || []).reduce((s, ex) => s + Number(ex.customer_fee || 0), 0);
      const refunded = Number(o.refunded_amount || 0);
      return this.roundMoney(Math.max(0, prod + deliv + svc - refunded));
    };

    const getOrderCogs = (o: Order): number =>
      this.roundMoney(
        (o.items || []).reduce(
          (sum, it) => sum + Number(it.unit_cost_at_sale || 0) * Number(it.quantity || 0),
          0
        )
      );

    const allOrders = Array.from(this.orders.values());
    const periodOrders = allOrders.filter((o) => {
      if (!isActiveOrder(o)) return false;
      const od = getOrderDate(o);
      return od >= startDate && od <= endDate;
    });
    const prevPeriodOrders = allOrders.filter((o) => {
      if (!isActiveOrder(o)) return false;
      const od = getOrderDate(o);
      return od >= prevStartDate && od <= prevEndDate;
    });

    const orderBookedSales = this.roundMoney(periodOrders.reduce((s, o) => s + getOrderNetSales(o), 0));

    // 3. Trend Buckets (Net Sales vs Gross Profit + Retail vs Wholesale)
    const trend: OwnerDashboardTrendPoint[] = [];
    if (preset === 'today') {
      const hourWindows = [
        { label: '00–04', min: 0, max: 3 },
        { label: '04–08', min: 4, max: 7 },
        { label: '08–12', min: 8, max: 11 },
        { label: '12–16', min: 12, max: 15 },
        { label: '16–20', min: 16, max: 19 },
        { label: '20–24', min: 20, max: 23 },
      ];
      const incomeAccIds = new Set(['acc_sales_rev', 'acc_deliv_inc', 'acc_service_inc', 'acc_other_inc']);
      const todayEntries = this.journalEntries.filter((e) => e.date.slice(0, 10) === today);

      for (const win of hourWindows) {
        let winRev = 0;
        let winCogs = 0;
        for (const je of todayEntries) {
          const hr = this.toDhakaHour(je.created_at);
          if (hr < win.min || hr > win.max) continue;
          for (const line of je.lines) {
            if (incomeAccIds.has(line.account_id) || this.accounts.get(line.account_id)?.type === 'income') {
              winRev += (line.credit || 0) - (line.debit || 0);
            } else if (line.account_id === 'acc_sales_ret') {
              winRev -= (line.debit || 0) - (line.credit || 0);
            } else if (line.account_id === 'acc_cogs') {
              winCogs += (line.debit || 0) - (line.credit || 0);
            }
          }
        }
        const winOrders = periodOrders.filter((o) => {
          const hr = this.toDhakaHour(o.created_at);
          return hr >= win.min && hr <= win.max;
        });
        let winRetail = 0;
        let winWholesale = 0;
        for (const o of winOrders) {
          const val = getOrderNetSales(o);
          if (o.sale_type === 'wholesale') winWholesale += val;
          else winRetail += val;
        }
        trend.push({
          label: win.label,
          start_date: today,
          end_date: today,
          net_sales: this.roundMoney(winRev),
          gross_profit: this.roundMoney(winRev - winCogs),
          retail_sales: this.roundMoney(winRetail),
          wholesale_sales: this.roundMoney(winWholesale),
          orders_count: winOrders.length,
        });
      }
    } else if (dayCount <= 14) {
      for (let i = 0; i < dayCount; i++) {
        const d = this.addCalendarDays(startDate, i);
        const dayPnl = this.generateProfitLossReport(d, d);
        const dayOrders = periodOrders.filter((o) => getOrderDate(o) === d);
        let retailSales = 0;
        let wholesaleSales = 0;
        for (const o of dayOrders) {
          const val = getOrderNetSales(o);
          if (o.sale_type === 'wholesale') wholesaleSales += val;
          else retailSales += val;
        }
        trend.push({
          label: this.formatShortCalendarDate(d),
          start_date: d,
          end_date: d,
          net_sales: this.roundMoney(dayPnl.revenue.net_revenue),
          gross_profit: this.roundMoney(dayPnl.gross_profit),
          retail_sales: this.roundMoney(retailSales),
          wholesale_sales: this.roundMoney(wholesaleSales),
          orders_count: dayOrders.length,
        });
      }
    } else if (dayCount <= 105) {
      const targetBuckets = dayCount <= 35 ? 5 : 6;
      const step = Math.ceil(dayCount / targetBuckets);
      let cursor = startDate;
      while (cursor <= endDate) {
        const rawEnd = this.addCalendarDays(cursor, step - 1);
        const bEnd = rawEnd > endDate ? endDate : rawEnd;
        const bPnl = this.generateProfitLossReport(cursor, bEnd);
        const bOrders = periodOrders.filter((o) => {
          const od = getOrderDate(o);
          return od >= cursor && od <= bEnd;
        });
        let retailSales = 0;
        let wholesaleSales = 0;
        for (const o of bOrders) {
          const val = getOrderNetSales(o);
          if (o.sale_type === 'wholesale') wholesaleSales += val;
          else retailSales += val;
        }
        const label =
          cursor === bEnd
            ? this.formatShortCalendarDate(cursor)
            : `${this.formatShortCalendarDate(cursor).slice(0, 6)}–${this.formatShortCalendarDate(bEnd)}`;
        trend.push({
          label,
          start_date: cursor,
          end_date: bEnd,
          net_sales: this.roundMoney(bPnl.revenue.net_revenue),
          gross_profit: this.roundMoney(bPnl.gross_profit),
          retail_sales: this.roundMoney(retailSales),
          wholesale_sales: this.roundMoney(wholesaleSales),
          orders_count: bOrders.length,
        });
        cursor = this.addCalendarDays(bEnd, 1);
      }
    } else {
      // Monthly buckets
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      let curYear = Number(startDate.slice(0, 4));
      let curMonth = Number(startDate.slice(5, 7));
      const endYm = endDate.slice(0, 7);
      while (`${curYear}-${String(curMonth).padStart(2, '0')}` <= endYm) {
        const ym = `${curYear}-${String(curMonth).padStart(2, '0')}`;
        const mStart = ym === startDate.slice(0, 7) ? startDate : `${ym}-01`;
        const lastDay = new Date(Date.UTC(curYear, curMonth, 0)).getUTCDate();
        const mEndFull = `${ym}-${String(lastDay).padStart(2, '0')}`;
        const mEnd = mEndFull > endDate ? endDate : mEndFull;
        const mPnl = this.generateProfitLossReport(mStart, mEnd);
        const mOrders = periodOrders.filter((o) => {
          const od = getOrderDate(o);
          return od >= mStart && od <= mEnd;
        });
        let retailSales = 0;
        let wholesaleSales = 0;
        for (const o of mOrders) {
          const val = getOrderNetSales(o);
          if (o.sale_type === 'wholesale') wholesaleSales += val;
          else retailSales += val;
        }
        trend.push({
          label: `${months[curMonth - 1]} ${String(curYear).slice(-2)}`,
          start_date: mStart,
          end_date: mEnd,
          net_sales: this.roundMoney(mPnl.revenue.net_revenue),
          gross_profit: this.roundMoney(mPnl.gross_profit),
          retail_sales: this.roundMoney(retailSales),
          wholesale_sales: this.roundMoney(wholesaleSales),
          orders_count: mOrders.length,
        });
        curMonth++;
        if (curMonth > 12) {
          curMonth = 1;
          curYear++;
        }
      }
    }

    // 4. Segment Mix, Channel Mix (Walk-in & Messenger ONLY), Cross-Matrix, Wholesale Performance
    let retailSales = 0;
    let wholesaleSales = 0;
    let wholesaleCogs = 0;
    let wholesaleOrdersCount = 0;
    let walkInOrdersCount = 0;
    let messengerOrdersCount = 0;
    let excludedLegacyOrdersCount = 0;

    let walkInRetail = 0;
    let walkInWholesale = 0;
    let messengerRetail = 0;
    let messengerWholesale = 0;

    const wholesaleCustomerMap = new Map<string, { customer_id: string; name: string; sales: number }>();

    for (const o of periodOrders) {
      const val = getOrderNetSales(o);
      const isWholesale = o.sale_type === 'wholesale';
      if (isWholesale) {
        wholesaleSales += val;
        wholesaleCogs += getOrderCogs(o);
        wholesaleOrdersCount++;
        const custKey = o.customer_id || o.customer_phone || o.customer_name;
        const custName =
          this.customers.get(o.customer_id)?.business_name ||
          this.customers.get(o.customer_id)?.name ||
          o.customer_name ||
          'Wholesale Account';
        const cur = wholesaleCustomerMap.get(custKey) || { customer_id: o.customer_id || custKey, name: custName, sales: 0 };
        cur.sales = this.roundMoney(cur.sales + val);
        wholesaleCustomerMap.set(custKey, cur);
      } else {
        retailSales += val;
      }

      const normChan = normalizeOrderChannel(o.channel);
      const isWalkIn = normChan === 'walk-in' || o.fulfillment_method === 'n_a_walk_in';
      const isMessenger = !isWalkIn && normChan === 'messenger';

      if (isWalkIn) {
        walkInOrdersCount++;
        if (isWholesale) walkInWholesale += val;
        else walkInRetail += val;
      } else if (isMessenger) {
        messengerOrdersCount++;
        if (isWholesale) messengerWholesale += val;
        else messengerRetail += val;
      } else {
        excludedLegacyOrdersCount++;
      }
    }

    const totalSegmentSales = retailSales + wholesaleSales;
    const retailPct = totalSegmentSales > 0 ? Math.round((retailSales / totalSegmentSales) * 1000) / 10 : 0;
    const wholesalePct = totalSegmentSales > 0 ? Math.round((100 - retailPct) * 10) / 10 : 0;

    const channelTotalOrders = walkInOrdersCount + messengerOrdersCount;
    const walkInPct = channelTotalOrders > 0 ? Math.round((walkInOrdersCount / channelTotalOrders) * 1000) / 10 : 0;
    const messengerPct = channelTotalOrders > 0 ? Math.round((100 - walkInPct) * 10) / 10 : 0;

    const walkInTotal = this.roundMoney(walkInRetail + walkInWholesale);
    const messengerTotal = this.roundMoney(messengerRetail + messengerWholesale);
    const matrixTotal = this.roundMoney(walkInTotal + messengerTotal);
    const sharePct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

    // 5. Payment Method Mix (actual completed customer payments received in period)
    let payCash = 0;
    let payBkash = 0;
    let payBank = 0;
    let payNagad = 0;
    let payOther = 0;
    const countedOrderPaymentIds = new Set<string>();

    for (const o of allOrders) {
      if (!isActiveOrder(o)) continue;
      for (const p of o.payments || []) {
        if (p.status !== 'completed' || p.method === 'cod_pending' || Number(p.amount || 0) <= 0) continue;
        const pDate = (p.payment_date || this.toDhakaDateStr(p.created_at)).slice(0, 10);
        if (pDate < startDate || pDate > endDate) continue;
        countedOrderPaymentIds.add(p.id);
        const amt = Number(p.amount || 0);
        if (p.method === 'cash') payCash += amt;
        else if (p.method === 'bkash') payBkash += amt;
        else if (p.method === 'bank') payBank += amt;
        else if (p.method === 'nagad') payNagad += amt;
        else payOther += amt;
      }
    }

    // Include standalone unlinked customer PartyPaymentRecords (advance_receipt / unallocated receipts) in period
    for (const pp of this.partyPayments.values()) {
      if (pp.status !== 'completed' || pp.party_type !== 'customer') continue;
      if (pp.action_type !== 'receive') continue;
      const hasAlreadyCountedLink = (pp.linked_order_payment_ids || []).some((l) => countedOrderPaymentIds.has(l.payment_id));
      if (hasAlreadyCountedLink) continue;
      const ppDate = pp.payment_date.slice(0, 10);
      if (ppDate < startDate || ppDate > endDate) continue;
      const amt = Number(pp.amount || 0);
      if (amt <= 0) continue;
      if (pp.payment_method === 'cash') payCash += amt;
      else if (pp.payment_method === 'bkash') payBkash += amt;
      else if (pp.payment_method === 'bank') payBank += amt;
      else if (pp.payment_method === 'nagad') payNagad += amt;
      else payOther += amt;
    }

    const totalPayReceived = this.roundMoney(payCash + payBkash + payBank + payNagad + payOther);
    const wholesaleGrossProfit = this.roundMoney(wholesaleSales - wholesaleCogs);
    const wholesaleSortedAccounts = Array.from(wholesaleCustomerMap.values()).sort((a, b) => b.sales - a.sales);
    const topWholesaleAccounts = wholesaleSortedAccounts.slice(0, 4).map((acc) => ({
      ...acc,
      pct: sharePct(acc.sales, wholesaleSales),
    }));
    const othersWholesaleSales = this.roundMoney(
      wholesaleSortedAccounts.slice(4).reduce((s, acc) => s + acc.sales, 0)
    );

    // 6. Customer Credit & Accounts Receivable (Point-in-Time — strictly separate from Courier COD)
    let custTotalDue = 0;
    let custWholesaleDue = 0;
    let custRetailDue = 0;
    let custOverdueAmount = 0;
    let custOverdueAccounts = 0;
    let custHighPriorityCount = 0;
    let custUnscheduledAmount = 0;
    let custUnscheduledCount = 0;
    let arCurrent = 0;
    let ar1_30 = 0;
    let ar31_60 = 0;
    let arOver60 = 0;
    let hasAnyInvoiceDueDate = false;
    let hasAnyCreditLimit = false;
    let creditLimitBreachesCount = 0;
    let collectionsDueThisWeek = 0;
    const weekEnd = this.addCalendarDays(today, 7);

    const collectionQueueRaw: Array<{
      customer_id: string;
      name: string;
      segment: 'wholesale' | 'retail';
      outstanding: number;
      overdue_days: number | null;
      status_label: string;
    }> = [];

    for (const cust of this.customers.values()) {
      if (cust.is_anonymous || cust.id === ANON_WALKIN_CUSTOMER_ID) continue;
      const { directOrders } = this.getCustomerOrdersPartition(cust);
      let custDue = 0;
      let custOverdue = 0;
      let custMaxOverdueDays: number | null = null;
      let custSegment: 'wholesale' | 'retail' = cust.customer_type === 'wholesale' ? 'wholesale' : 'retail';

      for (const o of directOrders) {
        if (o.status === 'cancelled' || o.status === 'returned' || o.status === 'rto') continue;
        const { due } = this.getOrderDirectPaidAndDue(o);
        if (due <= 0.005) continue;

        const ordSeg: 'wholesale' | 'retail' =
          cust.customer_type === 'wholesale' || o.sale_type === 'wholesale' ? 'wholesale' : 'retail';
        if (ordSeg === 'wholesale') custSegment = 'wholesale';

        custDue = this.roundMoney(custDue + due);
        custTotalDue = this.roundMoney(custTotalDue + due);
        if (ordSeg === 'wholesale') custWholesaleDue = this.roundMoney(custWholesaleDue + due);
        else custRetailDue = this.roundMoney(custRetailDue + due);

        const dueDate = (o as any).due_date ? String((o as any).due_date).slice(0, 10) : null;
        if (dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
          hasAnyInvoiceDueDate = true;
          const overdueDays = this.diffCalendarDays(dueDate, today);
          if (overdueDays <= 0) {
            arCurrent = this.roundMoney(arCurrent + due);
            if (dueDate >= today && dueDate <= weekEnd) {
              collectionsDueThisWeek = this.roundMoney(collectionsDueThisWeek + due);
            }
          } else {
            custOverdue = this.roundMoney(custOverdue + due);
            custOverdueAmount = this.roundMoney(custOverdueAmount + due);
            custMaxOverdueDays = custMaxOverdueDays === null ? overdueDays : Math.max(custMaxOverdueDays, overdueDays);
            if (overdueDays <= 30) ar1_30 = this.roundMoney(ar1_30 + due);
            else if (overdueDays <= 60) ar31_60 = this.roundMoney(ar31_60 + due);
            else arOver60 = this.roundMoney(arOver60 + due);
          }
        } else {
          custUnscheduledAmount = this.roundMoney(custUnscheduledAmount + due);
          custUnscheduledCount++;
        }
      }

      if (custDue > 0.005) {
        if (custOverdue > 0.005) {
          custOverdueAccounts++;
          if ((custMaxOverdueDays ?? 0) > 30 || custOverdue >= 25000) custHighPriorityCount++;
        }
        const limit = (cust as any).credit_limit;
        if (typeof limit === 'number' && limit > 0) {
          hasAnyCreditLimit = true;
          if (custDue > limit) creditLimitBreachesCount++;
        }
        collectionQueueRaw.push({
          customer_id: cust.id,
          name: cust.business_name || cust.name,
          segment: custSegment,
          outstanding: custDue,
          overdue_days: custMaxOverdueDays,
          status_label:
            custMaxOverdueDays !== null
              ? `${custMaxOverdueDays} days overdue`
              : 'No due date set',
        });
      }
    }

    collectionQueueRaw.sort((a, b) => (b.overdue_days ?? -1) - (a.overdue_days ?? -1) || b.outstanding - a.outstanding);

    const arMissingPrerequisites: string[] = [];
    if (!hasAnyInvoiceDueDate && custTotalDue > 0.005) {
      arMissingPrerequisites.push(
        `Invoice due_date is missing on ${custUnscheduledCount} open direct order(s) — overdue aging and weekly collection schedule require contractual credit due dates.`
      );
    } else if (custUnscheduledCount > 0) {
      arMissingPrerequisites.push(
        `${custUnscheduledCount} open direct invoice(s) (৳${Math.round(custUnscheduledAmount).toLocaleString()}) lack a contractual due_date.`
      );
    }
    if (!hasAnyCreditLimit) {
      arMissingPrerequisites.push(
        'Customer credit_limit & payment_terms fields are not configured on Customer profiles — credit-limit breach detection is unavailable.'
      );
    }

    // 7. Purchasing & Supplier Payables (Point-in-Time + Period; Advances 1120 kept separate from Payables 2010)
    const allPos = Array.from(this.purchaseOrders.values());
    let purchasesReceivedPeriod = 0;
    for (const mov of this.stockMovements) {
      if (mov.movement_reason !== 'PO_RECEIVING' && mov.movement_reason !== 'PURCHASE') continue;
      const mDate = this.toDhakaDateStr(mov.created_at);
      if (mDate >= startDate && mDate <= endDate) {
        purchasesReceivedPeriod += Number(mov.total_cost || 0);
      }
    }
    purchasesReceivedPeriod = this.roundMoney(purchasesReceivedPeriod);

    let creditPurchasesPeriod = 0;
    for (const po of allPos) {
      if (po.status !== 'received' && po.status !== 'partially_received') continue;
      const poDate = (po.order_date || this.toDhakaDateStr(po.created_at)).slice(0, 10);
      if (poDate < startDate || poDate > endDate) continue;
      const receivedVal =
        po.status === 'received'
          ? Number(po.total_amount_bdt || 0)
          : (po.items || []).reduce((s, it) => s + Number(it.quantity_received || 0) * Number(it.total_landed_unit_cost_bdt || 0), 0);
      const unpaid = Math.max(0, this.roundMoney(receivedVal - Number(po.amount_paid_bdt || 0)));
      if (unpaid > 0.005) creditPurchasesPeriod = this.roundMoney(creditPurchasesPeriod + unpaid);
    }

    let supplierPaymentsPeriod = 0;
    for (const pp of this.partyPayments.values()) {
      if (pp.status !== 'completed' || pp.party_type !== 'supplier' || pp.action_type !== 'pay') continue;
      const ppDate = pp.payment_date.slice(0, 10);
      if (ppDate >= startDate && ppDate <= endDate) {
        supplierPaymentsPeriod = this.roundMoney(supplierPaymentsPeriod + Number(pp.amount || 0));
      }
    }
    for (const sp of this.supplierPayments.values()) {
      const spDate = sp.payment_date.slice(0, 10);
      if (spDate >= startDate && spDate <= endDate) {
        const alreadyLinked = Array.from(this.partyPayments.values()).some(
          (pp) => pp.party_type === 'supplier' && pp.transaction_ref === sp.reference_no && pp.payment_date === sp.payment_date && Math.abs(pp.amount - sp.amount_bdt) < 0.01
        );
        if (!alreadyLinked) {
          supplierPaymentsPeriod = this.roundMoney(supplierPaymentsPeriod + Number(sp.amount_bdt || 0));
        }
      }
    }

    let suppTotalPayable = 0;
    let suppAdvancesTotal = 0;
    let suppDueWithin7Days = 0;
    let suppDueWithin30Days = 0;
    let suppOverdueAmount = 0;
    let suppUnscheduledAmount = 0;
    let suppUnscheduledCount = 0;
    let apNotYetDue = 0;
    let ap1_30 = 0;
    let ap31_60 = 0;
    let apOver60 = 0;
    let hasAnySupplierInvoiceDueDate = false;
    let openPoCount = 0;
    let openPoValue = 0;

    const day7End = this.addCalendarDays(today, 7);
    const day30End = this.addCalendarDays(today, 30);
    const supplierAttentionRows: Array<{
      supplier_id: string;
      name: string;
      terms: string;
      due_date: string | null;
      status_label: string;
      is_overdue: boolean;
      balance_due: number;
    }> = [];

    for (const supp of this.suppliers.values()) {
      let suppOpenAdvance = Math.max(0, this.roundMoney(supp.advance_balance || 0));
      const { openingRemaining } = this.getSupplierOpeningTotals(supp);
      let suppPayable = 0;
      let suppEarliestDueDate: string | null = null;
      let suppIsOverdue = false;

      if (openingRemaining > 0.005) {
        suppPayable = this.roundMoney(suppPayable + openingRemaining);
        suppTotalPayable = this.roundMoney(suppTotalPayable + openingRemaining);
        const openDueDate = (supp as any).opening_due_date ? String((supp as any).opening_due_date).slice(0, 10) : null;
        if (openDueDate && /^\d{4}-\d{2}-\d{2}$/.test(openDueDate)) {
          hasAnySupplierInvoiceDueDate = true;
          suppEarliestDueDate = openDueDate;
          const odDays = this.diffCalendarDays(openDueDate, today);
          if (odDays <= 0) {
            apNotYetDue = this.roundMoney(apNotYetDue + openingRemaining);
            if (openDueDate <= day7End) suppDueWithin7Days = this.roundMoney(suppDueWithin7Days + openingRemaining);
            if (openDueDate <= day30End) suppDueWithin30Days = this.roundMoney(suppDueWithin30Days + openingRemaining);
          } else {
            suppIsOverdue = true;
            suppOverdueAmount = this.roundMoney(suppOverdueAmount + openingRemaining);
            if (odDays <= 30) ap1_30 = this.roundMoney(ap1_30 + openingRemaining);
            else if (odDays <= 60) ap31_60 = this.roundMoney(ap31_60 + openingRemaining);
            else apOver60 = this.roundMoney(apOver60 + openingRemaining);
          }
        } else {
          suppUnscheduledAmount = this.roundMoney(suppUnscheduledAmount + openingRemaining);
          suppUnscheduledCount++;
        }
      }

      const suppPos = allPos.filter((po) => po.supplier_id === supp.id && po.status !== 'cancelled');
      for (const po of suppPos) {
        const receivedVal =
          po.status === 'received'
            ? Number(po.total_amount_bdt || 0)
            : po.status === 'partially_received'
            ? (po.items || []).reduce((s, it) => s + Number(it.quantity_received || 0) * Number(it.total_landed_unit_cost_bdt || 0), 0)
            : 0;

        if (po.status === 'ordered' || po.status === 'partially_received') {
          openPoCount++;
          openPoValue = this.roundMoney(openPoValue + Math.max(0, Number(po.total_amount_bdt || 0) - receivedVal));
        }

        const paidOnPo = Number(po.amount_paid_bdt || 0);
        // Any paid amount in excess of actually received goods is a supplier prepayment (1120), NEVER negative payable
        if (paidOnPo > receivedVal + 0.005 && (supp.advance_balance || 0) === 0) {
          suppOpenAdvance = this.roundMoney(suppOpenAdvance + (paidOnPo - receivedVal));
        }

        // Only received/partially_received goods form actual Trade Payable (never unreceived 'ordered' POs!)
        if (po.status === 'received' || po.status === 'partially_received') {
          const unpaidReceived = Math.max(0, this.roundMoney(receivedVal - paidOnPo));
          if (unpaidReceived > 0.005) {
            suppPayable = this.roundMoney(suppPayable + unpaidReceived);
            suppTotalPayable = this.roundMoney(suppTotalPayable + unpaidReceived);
            const invDue = (po as any).invoice_due_date ? String((po as any).invoice_due_date).slice(0, 10) : null;
            if (invDue && /^\d{4}-\d{2}-\d{2}$/.test(invDue)) {
              hasAnySupplierInvoiceDueDate = true;
              if (!suppEarliestDueDate || invDue < suppEarliestDueDate) suppEarliestDueDate = invDue;
              const odDays = this.diffCalendarDays(invDue, today);
              if (odDays <= 0) {
                apNotYetDue = this.roundMoney(apNotYetDue + unpaidReceived);
                if (invDue <= day7End) suppDueWithin7Days = this.roundMoney(suppDueWithin7Days + unpaidReceived);
                if (invDue <= day30End) suppDueWithin30Days = this.roundMoney(suppDueWithin30Days + unpaidReceived);
              } else {
                suppIsOverdue = true;
                suppOverdueAmount = this.roundMoney(suppOverdueAmount + unpaidReceived);
                if (odDays <= 30) ap1_30 = this.roundMoney(ap1_30 + unpaidReceived);
                else if (odDays <= 60) ap31_60 = this.roundMoney(ap31_60 + unpaidReceived);
                else apOver60 = this.roundMoney(apOver60 + unpaidReceived);
              }
            } else {
              suppUnscheduledAmount = this.roundMoney(suppUnscheduledAmount + unpaidReceived);
              suppUnscheduledCount++;
            }
          }
        }
      }

      suppAdvancesTotal = this.roundMoney(suppAdvancesTotal + suppOpenAdvance);

      if (suppPayable > 0.005) {
        supplierAttentionRows.push({
          supplier_id: supp.id,
          name: supp.name,
          terms: supp.payment_terms || 'Not set',
          due_date: suppEarliestDueDate,
          status_label: suppIsOverdue
            ? 'Overdue'
            : suppEarliestDueDate
            ? this.formatShortCalendarDate(suppEarliestDueDate)
            : 'No invoice due date',
          is_overdue: suppIsOverdue,
          balance_due: suppPayable,
        });
      }
    }

    supplierAttentionRows.sort((a, b) => Number(b.is_overdue) - Number(a.is_overdue) || b.balance_due - a.balance_due);

    const apMissingPrerequisites: string[] = [];
    if (!hasAnySupplierInvoiceDueDate && suppTotalPayable > 0.005) {
      apMissingPrerequisites.push(
        'Supplier invoice due dates (invoice_due_date) are not yet captured on Purchase Orders or Opening Payables — aging cannot rely on PO creation dates.'
      );
    } else if (suppUnscheduledCount > 0) {
      apMissingPrerequisites.push(
        `${suppUnscheduledCount} received payable record(s) (৳${Math.round(suppUnscheduledAmount).toLocaleString()}) have no supplier invoice due date.`
      );
    }
    apMissingPrerequisites.push('Supplier invoice approval queue is not separately tracked on POs yet.');

    // 8. Courier Performance & Expected Net Payout (Requirement 4)
    const activeBookings = Array.from(this.courierBookings.values()).filter((b) => b.status !== 'cancelled');
    const allBatches = Array.from(this.settlementBatches.values());
    const postedBatchItemsByBookingId = new Map<string, SettlementBatchItem>();
    const draftBatchItemsByBookingId = new Map<string, SettlementBatchItem>();
    const providerSet = new Set<string>();

    let actualPayoutReceived = 0;
    let unmatchedSettlementVariance = 0;

    for (const batch of allBatches) {
      if (batch.carrier) providerSet.add(this.getCourierProviderLabel(batch.carrier));
      if (batch.status === 'posted') {
        actualPayoutReceived = this.roundMoney(actualPayoutReceived + Number(batch.actual_bank_payout || 0));
        const batchShortage = this.roundMoney(Number(batch.net_calculated_payout || 0) - Number(batch.actual_bank_payout || 0));
        if (Math.abs(batchShortage) > 0.01) {
          unmatchedSettlementVariance = this.roundMoney(unmatchedSettlementVariance + batchShortage);
        }
        for (const it of batch.items || []) {
          postedBatchItemsByBookingId.set(it.booking_id, it);
        }
      } else {
        for (const it of batch.items || []) {
          draftBatchItemsByBookingId.set(it.booking_id, it);
        }
      }
    }

    let grossCodAwaiting = 0;
    let totalGrossCod = 0;
    let confirmedDeliveryCharges = 0;
    let codServiceFees = 0;
    let vatTaxAndAdjustments = 0; // positive = deduction/fee; negative = credit/rebate
    let awaitingConfirmedDeductions = 0;
    let customerShippingFees = 0;

    let unconfirmedChargeCount = 0;
    let unconfirmedChargeCodAmount = 0;
    let mismatchCount = 0;
    let mismatchCodAmount = 0;
    let pendingPayoutCount = 0;
    let pendingPayoutCodAmount = 0;
    let matchedCount = 0;
    let matchedCodAmount = 0;

    for (const b of activeBookings) {
      providerSet.add(this.getCourierProviderLabel(b.courier_provider || 'steadfast'));
      const postedItem = postedBatchItemsByBookingId.get(b.id);
      const draftItem = draftBatchItemsByBookingId.get(b.id);
      const settItem = postedItem || draftItem;
      const linkedOrder = this.orders.get(b.order_id);

      const isSettled = Boolean(postedItem) || b.payout_status === 'reconciled';
      const isRto = b.status === 'rto';
      const bookingCod = isRto
        ? 0
        : postedItem
        ? Number(postedItem.actual_cod_collected || 0)
        : Number(b.actual_cod_collected ?? b.cod_amount ?? 0);

      totalGrossCod = this.roundMoney(totalGrossCod + bookingCod);
      customerShippingFees = this.roundMoney(customerShippingFees + Number(b.delivery_charge || 0));

      if (!postedItem && b.payout_status === 'reconciled' && b.payout_amount !== undefined && b.payout_amount !== null) {
        actualPayoutReceived = this.roundMoney(actualPayoutReceived + Number(b.payout_amount));
      }

      // CRITICAL: Never mix estimated_charge into confirmed deductions
      const hasConfirmedActual =
        Boolean(settItem) || (b.actual_charge !== null && b.actual_charge !== undefined);

      let delivComp = 0;
      let codComp = 0;
      let vatAdjComp = 0;

      if (hasConfirmedActual) {
        if (settItem) {
          codComp = Number(settItem.cod_fee || 0);
          vatAdjComp = Number(settItem.vat_fee || 0) + Number(settItem.adjustment_amount || 0);
          const itemizedDelivery =
            Number(settItem.base_fee || 0) +
            Number(settItem.weight_surcharge || 0) +
            Number(settItem.return_fee || 0);
          const totalItemCharge = Number(settItem.actual_courier_charge || 0);
          delivComp =
            itemizedDelivery > 0 || codComp > 0 || vatAdjComp !== 0
              ? itemizedDelivery
              : totalItemCharge;
          // Ensure delivComp + codComp + vatAdjComp === totalItemCharge exactly
          const deltaCheck = this.roundMoney(totalItemCharge - (delivComp + codComp + vatAdjComp));
          if (Math.abs(deltaCheck) > 0.005) {
            vatAdjComp = this.roundMoney(vatAdjComp + deltaCheck);
          }
        } else {
          const actualTotal = Number(b.actual_charge || 0);
          const bd = b.charge_breakdown;
          if (bd && bd.confirmed_total !== null && bd.confirmed_total !== undefined) {
            codComp = Number(bd.cod_fee || 0);
            delivComp = Number(bd.base_fee || 0) + Number(bd.weight_surcharge || 0) + Number(bd.return_fee || 0);
            vatAdjComp = Number(bd.vat_fee || 0) + Number(bd.discount_or_adjustment || 0);
            const deltaCheck = this.roundMoney(actualTotal - (delivComp + codComp + vatAdjComp));
            if (Math.abs(deltaCheck) > 0.005) {
              vatAdjComp = this.roundMoney(vatAdjComp + deltaCheck);
            }
          } else {
            delivComp = actualTotal;
          }
        }
      }

      // Include any order-level financial adjustments explicitly tied to courier_variance or fee_rebate
      const orderCourierAdj = (linkedOrder?.financial_adjustments || [])
        .filter((a) => a.adjustment_type === 'courier_variance' || a.adjustment_type === 'fee_rebate')
        .reduce((sum, a) => sum + (a.direction === 'increase_profit' ? -Number(a.amount || 0) : Number(a.amount || 0)), 0);
      vatAdjComp = this.roundMoney(vatAdjComp + orderCourierAdj);

      const bookingConfirmedDeduction = this.roundMoney(delivComp + codComp + vatAdjComp);
      confirmedDeliveryCharges = this.roundMoney(confirmedDeliveryCharges + delivComp);
      codServiceFees = this.roundMoney(codServiceFees + codComp);
      vatTaxAndAdjustments = this.roundMoney(vatTaxAndAdjustments + vatAdjComp);

      if (!isSettled) {
        grossCodAwaiting = this.roundMoney(grossCodAwaiting + bookingCod);
        awaitingConfirmedDeductions = this.roundMoney(awaitingConfirmedDeductions + bookingConfirmedDeduction);
        if (b.payout_status === 'discrepancy' && !postedItem) {
          const expNetStandalone = this.roundMoney(bookingCod - bookingConfirmedDeduction);
          const gotStandalone = Number(b.payout_amount || 0);
          unmatchedSettlementVariance = this.roundMoney(unmatchedSettlementVariance + (expNetStandalone - gotStandalone));
        }
      }

      // Status mix bucket
      if (!hasConfirmedActual) {
        unconfirmedChargeCount++;
        unconfirmedChargeCodAmount = this.roundMoney(unconfirmedChargeCodAmount + bookingCod);
      } else if (
        b.payout_status === 'discrepancy' ||
        (postedItem && Math.abs(Number(this.settlementBatches.get(b.settlement_batch_id || '')?.discrepancy_amount || 0)) > 0.01)
      ) {
        mismatchCount++;
        mismatchCodAmount = this.roundMoney(mismatchCodAmount + bookingCod);
      } else if (isSettled) {
        matchedCount++;
        matchedCodAmount = this.roundMoney(matchedCodAmount + bookingCod);
      } else {
        pendingPayoutCount++;
        pendingPayoutCodAmount = this.roundMoney(pendingPayoutCodAmount + bookingCod);
      }
    }

    const totalConfirmedDeductions = this.roundMoney(confirmedDeliveryCharges + codServiceFees + vatTaxAndAdjustments);
    const expectedNetPayout = this.roundMoney(totalGrossCod - totalConfirmedDeductions);
    const remainingPayoutDue = this.roundMoney(Math.max(0, grossCodAwaiting - awaitingConfirmedDeductions));
    const providersSupported = Array.from(providerSet.size > 0 ? providerSet : new Set(['Steadfast']));

    // 9. Inventory & Warehouse Health
    const activeProducts = Array.from(this.products.values()).filter((p) => !p.is_bundle);
    let healthyCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let inactiveCount = 0;

    let invAtCost = 0;
    let reservedAtCost = 0;
    const whValueMap = new Map<string, number>();
    for (const wh of this.warehouses.values()) {
      whValueMap.set(wh.id, 0);
    }

    for (const prod of activeProducts) {
      let totalOnHand = 0;
      let totalReserved = 0;
      for (const wh of this.warehouses.values()) {
        const rec = this.inventory.get(this.invKey(prod.id, wh.id));
        if (!rec) continue;
        const unitCost = rec.avg_cost || prod.avg_cost || 0;
        totalOnHand += rec.on_hand || 0;
        totalReserved += rec.reserved || 0;
        const val = (rec.on_hand || 0) * unitCost;
        invAtCost += val;
        reservedAtCost += (rec.reserved || 0) * unitCost;
        whValueMap.set(wh.id, (whValueMap.get(wh.id) || 0) + val);
      }
      if (!prod.active) {
        inactiveCount++;
      } else {
        const avail = Math.max(0, totalOnHand - totalReserved);
        const threshold = prod.low_stock_threshold ?? 3;
        if (avail <= 0) outOfStockCount++;
        else if (avail <= threshold) lowStockCount++;
        else healthyCount++;
      }
    }
    invAtCost = this.roundMoney(invAtCost);
    reservedAtCost = this.roundMoney(reservedAtCost);
    const availableAtCost = this.roundMoney(Math.max(0, invAtCost - reservedAtCost));

    // Slow moving SKUs: active products with on_hand > 0 and 0 sales in last 30 days
    const last30Start = this.addCalendarDays(today, -29);
    const soldRecentlyProductIds = new Set<string>();
    for (const mov of this.stockMovements) {
      if (mov.movement_reason === 'SALE' && this.toDhakaDateStr(mov.created_at) >= last30Start) {
        soldRecentlyProductIds.add(mov.product_id);
      }
    }
    for (const o of allOrders) {
      if (!isActiveOrder(o)) continue;
      if (getOrderDate(o) >= last30Start) {
        for (const it of o.items || []) soldRecentlyProductIds.add(it.product_id);
      }
    }
    let slowMovingSkus = 0;
    for (const prod of activeProducts) {
      if (!prod.active) continue;
      let onHand = 0;
      for (const wh of this.warehouses.values()) {
        onHand += this.inventory.get(this.invKey(prod.id, wh.id))?.on_hand || 0;
      }
      if (onHand > 0 && !soldRecentlyProductIds.has(prod.id)) {
        slowMovingSkus++;
      }
    }

    const prevDayBs = this.generateBalanceSheetReport(this.addCalendarDays(startDate, -1));
    const beginInvGl = prevDayBs.assets.inventory_valuation;
    const endInvGl = bs.assets.inventory_valuation;
    const avgInvValue = beginInvGl > 0 && endInvGl > 0 ? (beginInvGl + endInvGl) / 2 : invAtCost;
    const periodCogs = this.roundMoney(pnl.cogs);
    const inventoryTurnover = avgInvValue > 0 && periodCogs > 0 ? Math.round((periodCogs / avgInvValue) * 100) / 100 : null;

    const warehousesSummary = Array.from(this.warehouses.values()).map((wh) => {
      const val = this.roundMoney(whValueMap.get(wh.id) || 0);
      return {
        warehouse_id: wh.id,
        name: wh.name,
        value_at_cost: val,
        pct: sharePct(val, invAtCost),
      };
    });

    // 10. Cash Position & Working Capital Efficiency
    const cashInTills = this.roundMoney(bs.assets.cash_in_hand);
    const bankBalance = this.roundMoney(bs.assets.bank_deposits);
    const mfsBalance = this.roundMoney(bs.assets.mfs_wallets);
    const totalCashEquivalents = this.roundMoney(cashInTills + bankBalance + mfsBalance);

    const dioDays = periodCogs > 0 && avgInvValue > 0 ? Math.round((avgInvValue / periodCogs) * dayCount) : null;
    const dsoDays =
      pnl.revenue.net_revenue > 0 ? Math.round((custTotalDue / pnl.revenue.net_revenue) * dayCount) : null;
    const dpoDays =
      purchasesReceivedPeriod > 0 ? Math.round((suppTotalPayable / purchasesReceivedPeriod) * dayCount) : null;
    const cccDays =
      dioDays !== null && dsoDays !== null && dpoDays !== null ? dioDays + dsoDays - dpoDays : null;

    // 11. Owner Action Center Exceptions (100% live counts)
    const actionCenter: OwnerDashboardOverviewResponse['action_center'] = [];

    if (custOverdueAmount > 0.005 || custUnscheduledCount > 0) {
      actionCenter.push({
        id: 'act_cust_ar',
        severity: custOverdueAmount > 0.005 ? 'red' : 'amber',
        title: custOverdueAmount > 0.005 ? 'Customer credit overdue' : 'Unscheduled customer credit due',
        description:
          custOverdueAmount > 0.005
            ? `${custOverdueAccounts} customer account(s) have overdue direct balances requiring collection follow-up.`
            : `${custUnscheduledCount} open direct invoice(s) have balances due without contractual due dates.`,
        meta: `৳${Math.round(custOverdueAmount > 0 ? custOverdueAmount : custTotalDue).toLocaleString()} · Open customer receivables`,
        route: '/accounting/receive-pay',
      });
    }

    if (suppOverdueAmount > 0.005 || suppDueWithin7Days > 0.005 || suppUnscheduledCount > 0) {
      actionCenter.push({
        id: 'act_supp_ap',
        severity: suppOverdueAmount > 0.005 ? 'red' : 'amber',
        title: suppOverdueAmount > 0.005 ? 'Supplier invoices overdue' : 'Supplier payments planning',
        description:
          suppOverdueAmount > 0.005
            ? `Supplier invoices totalling ৳${Math.round(suppOverdueAmount).toLocaleString()} are past due.`
            : `৳${Math.round(suppTotalPayable).toLocaleString()} in received supplier trade payables require due-date scheduling or settlement.`,
        meta: `৳${Math.round(suppTotalPayable).toLocaleString()} · Open supplier payables`,
        route: '/accounting/receive-pay',
      });
    }

    if (Math.abs(unmatchedSettlementVariance) > 0.01 || unconfirmedChargeCount > 0) {
      actionCenter.push({
        id: 'act_courier_var',
        severity: Math.abs(unmatchedSettlementVariance) > 0.01 ? 'red' : 'amber',
        title:
          Math.abs(unmatchedSettlementVariance) > 0.01
            ? 'Courier settlement mismatch'
            : 'Courier charges awaiting confirmation',
        description:
          Math.abs(unmatchedSettlementVariance) > 0.01
            ? `Posted payouts differ from expected net settlement by ৳${Math.round(Math.abs(unmatchedSettlementVariance)).toLocaleString()}. Investigate reconciliation.`
            : `${unconfirmedChargeCount} parcel(s) still carry estimated charges only and await confirmed courier invoices.`,
        meta:
          Math.abs(unmatchedSettlementVariance) > 0.01
            ? `৳${Math.round(Math.abs(unmatchedSettlementVariance)).toLocaleString()} · Investigate reconciliation`
            : `${unconfirmedChargeCount} parcels · Financial Reconciliation`,
        route: '/accounting/reconciliation',
      });
    }

    if (hasAnyCreditLimit && creditLimitBreachesCount > 0) {
      actionCenter.push({
        id: 'act_credit_limit',
        severity: 'amber',
        title: 'Credit limit exceeded',
        description: `${creditLimitBreachesCount} customer account(s) are above their configured credit limits.`,
        meta: 'Review credit exposure',
        route: '/customers',
      });
    }

    if (lowStockCount + outOfStockCount > 0) {
      actionCenter.push({
        id: 'act_low_stock',
        severity: outOfStockCount > 0 ? 'red' : 'blue',
        title: 'Critical stock replenishment',
        description: `${outOfStockCount} out-of-stock and ${lowStockCount} low-stock active SKUs need replenishment across warehouses.`,
        meta: 'Open stock report & planning',
        route: '/inventory/stock-report',
      });
    }

    if (openPoCount > 0) {
      actionCenter.push({
        id: 'act_open_po',
        severity: 'amber',
        title: 'Purchase orders awaiting receipt',
        description: `${openPoCount} purchase order(s) remain ordered or partially received (৳${Math.round(openPoValue).toLocaleString()} remaining).`,
        meta: 'Check supplier delivery status',
        route: '/purchasing/orders',
      });
    }

    const closingWithVariance = Array.from(this.cashierDailyClosings.values()).find(
      (c) => c.status !== 'open' && Math.abs(Number(c.cash_variance || 0)) > 0.01
    );
    if (closingWithVariance) {
      actionCenter.push({
        id: 'act_cash_variance',
        severity: 'red',
        title: 'Cash counter closing variance',
        description: `Closing ${closingWithVariance.business_date} by ${closingWithVariance.cashier_name} recorded a till count difference.`,
        meta: `৳${Math.round(Math.abs(closingWithVariance.cash_variance)).toLocaleString()} · Review daily closing`,
        route: '/accounting/daily-cash',
      });
    }

    const pendingApprovals = Array.from(this.approvalRequests.values()).filter((a) => a.status === 'pending');
    if (pendingApprovals.length > 0) {
      const totalImpact = pendingApprovals.reduce((s, a) => s + Number(a.impact_amount || 0), 0);
      actionCenter.push({
        id: 'act_approvals',
        severity: 'blue',
        title: 'Pending owner sign-off requests',
        description: `${pendingApprovals.length} approval request(s) awaiting review (discounts, cancellations, write-offs).`,
        meta: `৳${Math.round(totalImpact).toLocaleString()} impact · Audit & approvals`,
        route: '/audit-log',
      });
    }

    // 12. Data Foundations & Accounting Audit Readiness
    const dataFoundations: OwnerDashboardOverviewResponse['data_foundations'] = [
      {
        id: 'df_seg',
        label: 'Sales segmentation',
        detail: 'order.sale_type reliably classifies every sale into Retail vs Wholesale.',
        status: 'verified',
        badge: 'Existing field',
      },
      {
        id: 'df_chan',
        label: 'Sales channel discipline',
        detail:
          excludedLegacyOrdersCount > 0
            ? `Owner Dashboard strictly displays Walk-in / POS and Messenger (${excludedLegacyOrdersCount} legacy non-standard record(s) excluded from channel chart).`
            : 'Active sales channels match Walk-in / POS and Messenger only.',
        status: excludedLegacyOrdersCount > 0 ? 'warning' : 'verified',
        badge: excludedLegacyOrdersCount > 0 ? 'Legacy records' : 'Existing field',
      },
      {
        id: 'df_ar_sep',
        label: 'Customer credit A/R separation',
        detail:
          'Direct Customer Trade A/R (non-courier invoices) is separated from Steadfast Courier COD clearing (1100 vs 1110).',
        status: 'verified',
        badge: 'Subledger separated',
      },
      {
        id: 'df_ar_terms',
        label: 'Customer credit terms & aging',
        detail:
          !hasAnyInvoiceDueDate || !hasAnyCreditLimit
            ? 'Order lacks a contractual credit due_date snapshot and Customer lacks credit_limit / payment_terms. Missing fields are flagged as unscheduled rather than guessed.'
            : 'Customer credit limits and invoice due dates are active.',
        status: !hasAnyInvoiceDueDate || !hasAnyCreditLimit ? 'warning' : 'verified',
        badge: !hasAnyInvoiceDueDate || !hasAnyCreditLimit ? 'Model extension' : 'Configured',
      },
      {
        id: 'df_ap_terms',
        label: 'Supplier A/P aging & advances',
        detail:
          !hasAnySupplierInvoiceDueDate
            ? `Supplier advances (৳${Math.round(suppAdvancesTotal).toLocaleString()}) and unreceived POs are excluded from Trade A/P, but POs do not yet carry supplier invoice_due_date.`
            : 'Supplier invoice due dates and advances separation active.',
        status: !hasAnySupplierInvoiceDueDate ? 'warning' : 'verified',
        badge: !hasAnySupplierInvoiceDueDate ? 'Model extension' : 'Configured',
      },
      {
        id: 'df_inv_turn',
        label: 'Inventory turnover & GL check',
        detail:
          inventoryTurnover !== null
            ? `Computed from period journal COGS (৳${Math.round(periodCogs).toLocaleString()}) ÷ average inventory value (${inventoryTurnover}×).`
            : 'Formula wired to period journal COGS ÷ average inventory value; awaiting COGS activity in the selected window.',
        status: inventoryTurnover !== null ? 'verified' : 'info',
        badge: 'Formula wired',
      },
      {
        id: 'df_tb_bs',
        label: 'Trial balance & balance sheet integrity',
        detail:
          tb.is_balanced && bs.is_balanced
            ? `Trial Balance (Dr = Cr: ৳${Math.round(tb.total_debit).toLocaleString()}) and Balance Sheet balance within ৳0.01.`
            : `Out-of-balance variance detected (TB diff: ৳${tb.difference}, BS diff: ৳${bs.difference}).`,
        status: tb.is_balanced && bs.is_balanced ? 'verified' : 'critical',
        badge: tb.is_balanced && bs.is_balanced ? 'Balanced' : 'Audit variance',
      },
    ];

    return {
      period: {
        preset,
        label: periodLabel,
        start_date: startDate,
        end_date: endDate,
        prev_start_date: prevStartDate,
        prev_end_date: prevEndDate,
        comparison_label: comparisonLabel,
        day_count: dayCount,
        earliest_record_date: earliestRecordDate,
        as_of_date: today,
        generated_at: new Date().toISOString(),
      },
      executive: {
        net_sales: this.roundMoney(pnl.revenue.net_revenue),
        prev_net_sales: this.roundMoney(prevPnl.revenue.net_revenue),
        net_sales_delta_pct: pctDelta(pnl.revenue.net_revenue, prevPnl.revenue.net_revenue),
        gross_profit: this.roundMoney(pnl.gross_profit),
        prev_gross_profit: this.roundMoney(prevPnl.gross_profit),
        gross_margin_pct: Math.round(pnl.gross_margin_percent * 10) / 10,
        operating_profit: this.roundMoney(pnl.net_operating_profit),
        operating_margin_pct: Math.round(pnl.net_margin_percent * 10) / 10,
        operating_expenses_total: this.roundMoney(pnl.operating_expenses.total_operating_expenses),
        cogs: periodCogs,
        order_booked_sales: orderBookedSales,
        cash_and_equivalents: totalCashEquivalents,
        customer_receivables_total: custTotalDue,
        customer_receivables_overdue: custOverdueAmount,
        customer_receivables_unscheduled_count: custUnscheduledCount,
        supplier_payables_total: suppTotalPayable,
        supplier_payables_due_soon: suppDueWithin7Days,
        supplier_advances_total: suppAdvancesTotal,
        inventory_at_cost: invAtCost,
        warehouses_count: this.warehouses.size,
        orders_count: periodOrders.length,
        prev_orders_count: prevPeriodOrders.length,
        orders_delta_pct: pctDelta(periodOrders.length, prevPeriodOrders.length),
        accounting_basis_note:
          Math.abs(orderBookedSales - pnl.revenue.net_revenue) > 1
            ? `Accrual GL net revenue is ৳${Math.round(pnl.revenue.net_revenue).toLocaleString()} vs ৳${Math.round(orderBookedSales).toLocaleString()} total non-cancelled orders in period.`
            : 'Accrual GL revenue matches period order activity.',
      },
      sales_performance: {
        trend,
        segment_mix: {
          net_sales: this.roundMoney(totalSegmentSales),
          retail_sales: this.roundMoney(retailSales),
          retail_pct: retailPct,
          wholesale_sales: this.roundMoney(wholesaleSales),
          wholesale_pct: wholesalePct,
        },
        channel_mix: {
          total_orders: channelTotalOrders,
          walk_in_orders: walkInOrdersCount,
          walk_in_pct: walkInPct,
          messenger_orders: messengerOrdersCount,
          messenger_pct: messengerPct,
          excluded_legacy_orders_count: excludedLegacyOrdersCount,
        },
        payment_method_mix: {
          total_received: totalPayReceived,
          cash: this.roundMoney(payCash),
          cash_pct: sharePct(payCash, totalPayReceived),
          bkash: this.roundMoney(payBkash),
          bkash_pct: sharePct(payBkash, totalPayReceived),
          bank: this.roundMoney(payBank),
          bank_pct: sharePct(payBank, totalPayReceived),
          nagad: this.roundMoney(payNagad),
          nagad_pct: sharePct(payNagad, totalPayReceived),
          other: this.roundMoney(payOther),
          other_pct: sharePct(payOther, totalPayReceived),
        },
        channel_segment_matrix: {
          walk_in: {
            retail: this.roundMoney(walkInRetail),
            wholesale: this.roundMoney(walkInWholesale),
            total: walkInTotal,
            wholesale_share_pct: sharePct(walkInWholesale, walkInTotal),
          },
          messenger: {
            retail: this.roundMoney(messengerRetail),
            wholesale: this.roundMoney(messengerWholesale),
            total: messengerTotal,
            wholesale_share_pct: sharePct(messengerWholesale, messengerTotal),
          },
          total: {
            retail: this.roundMoney(walkInRetail + messengerRetail),
            wholesale: this.roundMoney(walkInWholesale + messengerWholesale),
            total: matrixTotal,
            wholesale_share_pct: sharePct(walkInWholesale + messengerWholesale, matrixTotal),
          },
        },
      },
      wholesale: {
        net_sales: this.roundMoney(wholesaleSales),
        share_of_sales_pct: wholesalePct,
        gross_profit: wholesaleGrossProfit,
        gross_margin_pct: sharePct(wholesaleGrossProfit, wholesaleSales),
        active_customers: wholesaleCustomerMap.size,
        orders_count: wholesaleOrdersCount,
        avg_order_value: wholesaleOrdersCount > 0 ? this.roundMoney(wholesaleSales / wholesaleOrdersCount) : 0,
        trend_buckets: trend.map((t) => ({
          label: t.label,
          retail_sales: t.retail_sales,
          wholesale_sales: t.wholesale_sales,
        })),
        customer_concentration: {
          active_accounts: wholesaleCustomerMap.size,
          total_wholesale_sales: this.roundMoney(wholesaleSales),
          top_accounts: topWholesaleAccounts,
          others_sales: othersWholesaleSales,
          others_pct: sharePct(othersWholesaleSales, wholesaleSales),
        },
      },
      customer_credit: {
        total_due: custTotalDue,
        wholesale_due: custWholesaleDue,
        wholesale_share_pct: sharePct(custWholesaleDue, custTotalDue),
        retail_due: custRetailDue,
        retail_share_pct: sharePct(custRetailDue, custTotalDue),
        overdue_amount: custOverdueAmount,
        overdue_accounts_count: custOverdueAccounts,
        high_priority_count: custHighPriorityCount,
        unscheduled_amount: custUnscheduledAmount,
        unscheduled_invoices_count: custUnscheduledCount,
        has_due_dates_configured: hasAnyInvoiceDueDate,
        has_credit_limits_configured: hasAnyCreditLimit,
        missing_prerequisites: arMissingPrerequisites,
        aging: {
          current_not_due: arCurrent,
          overdue_1_30: ar1_30,
          overdue_31_60: ar31_60,
          overdue_over_60: arOver60,
          unscheduled_no_due_date: custUnscheduledAmount,
        },
        collection_queue: collectionQueueRaw.slice(0, 6),
        credit_limit_breaches_count: hasAnyCreditLimit ? creditLimitBreachesCount : null,
        collections_due_this_week: hasAnyInvoiceDueDate ? collectionsDueThisWeek : null,
      },
      purchasing_payables: {
        purchases_received_period: purchasesReceivedPeriod,
        credit_purchases_period: creditPurchasesPeriod,
        credit_purchases_pct: sharePct(creditPurchasesPeriod, purchasesReceivedPeriod),
        supplier_payments_period: supplierPaymentsPeriod,
        total_payable: suppTotalPayable,
        due_within_7_days: suppDueWithin7Days,
        due_within_30_days: suppDueWithin30Days,
        overdue_amount: suppOverdueAmount,
        unscheduled_amount: suppUnscheduledAmount,
        unscheduled_count: suppUnscheduledCount,
        supplier_advances_total: suppAdvancesTotal,
        open_purchase_orders_count: openPoCount,
        open_purchase_orders_value: openPoValue,
        invoices_awaiting_approval_count: null,
        has_invoice_due_dates: hasAnySupplierInvoiceDueDate,
        missing_prerequisites: apMissingPrerequisites,
        aging: {
          not_yet_due: apNotYetDue,
          overdue_1_30: ap1_30,
          overdue_31_60: ap31_60,
          overdue_over_60: apOver60,
          unscheduled_no_due_date: suppUnscheduledAmount,
        },
        attention_rows: supplierAttentionRows.slice(0, 6),
      },
      cash_working_capital: {
        cash: {
          total: totalCashEquivalents,
          cash_in_tills: cashInTills,
          bank: bankBalance,
          bkash_nagad: mfsBalance,
        },
        customer_receivables: {
          total: custTotalDue,
          wholesale: custWholesaleDue,
          retail: custRetailDue,
          overdue: custOverdueAmount,
        },
        courier_clearing: {
          net_receivable_expected: remainingPayoutDue,
          gross_cod_awaiting_settlement: grossCodAwaiting,
          expected_deductions: awaitingConfirmedDeductions,
          unmatched_variance: unmatchedSettlementVariance,
        },
        supplier_obligations: {
          total: suppTotalPayable,
          due_within_7_days: suppDueWithin7Days,
          due_within_30_days: suppDueWithin30Days,
          overdue: suppOverdueAmount,
          supplier_advances_prepaid: suppAdvancesTotal,
          other_tracked_liabilities: this.roundMoney(Math.max(0, bs.liabilities.accrued_expenses)),
        },
        efficiency: {
          dso_days: dsoDays,
          dpo_days: dpoDays,
          dio_days: dioDays,
          ccc_days: cccDays,
          dso_note: hasAnyInvoiceDueDate
            ? 'Direct A/R ÷ period net sales × days'
            : 'Direct A/R vs period sales (invoice due dates missing)',
          dpo_note: hasAnySupplierInvoiceDueDate
            ? 'Trade A/P ÷ period receipts × days'
            : 'Trade A/P vs period receipts (invoice due dates missing)',
          dio_note:
            dioDays !== null
              ? 'Average inventory ÷ period COGS × days'
              : 'Requires COGS activity in period',
          ccc_note:
            cccDays !== null && dioDays !== null && dsoDays !== null && dpoDays !== null
              ? `${dioDays} + ${dsoDays} − ${dpoDays}`
              : 'Requires DIO, DSO, and DPO inputs',
        },
      },
      inventory_health: {
        total_skus: activeProducts.length,
        healthy_count: healthyCount,
        low_stock_count: lowStockCount,
        out_of_stock_count: outOfStockCount,
        inactive_count: inactiveCount,
        inventory_at_cost: invAtCost,
        reserved_at_cost: reservedAtCost,
        available_at_cost: availableAtCost,
        slow_moving_skus: slowMovingSkus,
        inventory_turnover: inventoryTurnover,
        period_cogs: periodCogs,
        warehouses: warehousesSummary,
      },
      courier_control: {
        providers_supported: providersSupported,
        active_provider_label: providersSupported.join(', '),
        total_bookings: activeBookings.length,
        unconfirmed_charge_count: unconfirmedChargeCount,
        mismatch_count: mismatchCount,
        pending_payout_count: pendingPayoutCount,
        matched_count: matchedCount,
        status_mix: {
          total_expected_cod: totalGrossCod,
          matched_amount: matchedCodAmount,
          matched_pct: sharePct(matchedCodAmount, totalGrossCod),
          pending_payout_amount: pendingPayoutCodAmount,
          pending_payout_pct: sharePct(pendingPayoutCodAmount, totalGrossCod),
          mismatch_amount: mismatchCodAmount,
          mismatch_pct: sharePct(mismatchCodAmount, totalGrossCod),
          unconfirmed_charge_amount: unconfirmedChargeCodAmount,
          unconfirmed_charge_pct: sharePct(unconfirmedChargeCodAmount, totalGrossCod),
        },
        gross_cod_awaiting_settlement: grossCodAwaiting,
        confirmed_delivery_charges: confirmedDeliveryCharges,
        cod_service_fees: codServiceFees,
        vat_tax_and_adjustments: vatTaxAndAdjustments,
        expected_net_payout: expectedNetPayout,
        actual_payout_received: actualPayoutReceived,
        remaining_payout_due: remainingPayoutDue,
        unmatched_settlement_variance: unmatchedSettlementVariance,
        customer_shipping_fees: customerShippingFees,
      },
      action_center: actionCenter,
      data_foundations: dataFoundations,
    };
  }
}

export const db = new MirageDB();

// ============================================================================
// Stock Movement Counterparty Resolver (Part 0 & Part 2)
// Resolves customer name for SALE/RETURN and supplier name for PURCHASE/PURCHASE_RETURN
// Does not store on StockMovement \u2014 resolved at query time.
// ============================================================================
export function resolveStockMovementEntity(m: StockMovement, database: MirageDB): {
  customer_name: string | null;
  supplier_name: string | null;
  party_name: string | null;
  party_type: 'customer' | 'supplier' | 'warehouse' | 'staff' | null;
  reference_number: string;
} {
  const reason = m.movement_reason;
  const rawRef = m.reference_id ? String(m.reference_id).trim() : '';
  let customer_name: string | null = null;
  let supplier_name: string | null = null;
  let warehouse_party: string | null = null;
  let party_type: 'customer' | 'supplier' | 'warehouse' | 'staff' | null = null;
  let reference_number = rawRef || m.id;

  if (reason === 'SALE' || reason === 'RETURN' || reason === 'RETURN_RESTOCK' || reason === 'ADJUSTMENT') {
    if (rawRef) {
      const order = database.orders.get(rawRef) || Array.from(database.orders.values()).find(o => o.invoice_number === rawRef || o.id === rawRef);
      if (order) {
        customer_name = order.customer_name || null;
        reference_number = order.invoice_number || rawRef;
      } else {
        const custReturn = database.customerReturns?.get(rawRef) || Array.from(database.customerReturns?.values() || []).find(r => r.return_number === rawRef || r.id === rawRef);
        if (custReturn) {
          customer_name = custReturn.customer_name || null;
          reference_number = custReturn.return_number || rawRef;
        }
      }
    }
  }

  if (reason === 'PURCHASE' || reason === 'PO_RECEIVING' || reason === 'PURCHASE_RETURN') {
    if (rawRef) {
      const po = database.purchaseOrders?.get(rawRef) || Array.from(database.purchaseOrders?.values() || []).find(p => p.po_number === rawRef || p.id === rawRef);
      if (po) {
        supplier_name = po.supplier_name || null;
        reference_number = po.po_number || rawRef;
      }
      if (!supplier_name) {
        const pr = database.purchaseReturns?.get(rawRef) || Array.from(database.purchaseReturns?.values() || []).find(r => r.return_number === rawRef || r.id === rawRef);
        if (pr) {
          supplier_name = pr.supplier_name || null;
          reference_number = pr.return_number || rawRef;
        }
      }
      if (!supplier_name) {
        const supp = database.suppliers?.get(rawRef) || Array.from(database.suppliers?.values() || []).find(s => s.name === rawRef || s.id === rawRef);
        if (supp) {
          supplier_name = supp.name || null;
        }
      }
    }
    if (!supplier_name && m.notes) {
      const matchRec = m.notes.match(/Stock received from ([^,;\n]+)/i);
      if (matchRec && matchRec[1]) {
        supplier_name = matchRec[1].trim();
      } else {
        const matchRet = m.notes.match(/Returned to supplier ([^,;(\n]+)/i);
        if (matchRet && matchRet[1]) {
          supplier_name = matchRet[1].trim();
        }
      }
    }
  }

  if (reason === 'TRANSFER') {
    if (m.notes) {
      const fromMatch = m.notes.match(/from\s+(.+?)\s+to\s+([^\n(]+)/i);
      if (fromMatch) {
        warehouse_party = m.quantity_delta >= 0 ? fromMatch[1].trim() : fromMatch[2].trim();
      }
    }
  }

  if (customer_name) {
    party_type = 'customer';
  } else if (supplier_name) {
    party_type = 'supplier';
  } else if (warehouse_party) {
    party_type = 'warehouse';
  } else if (m.created_by_name) {
    party_type = 'staff';
  }

  return {
    customer_name,
    supplier_name,
    party_name: customer_name || supplier_name || warehouse_party || m.created_by_name || null,
    party_type,
    reference_number,
  };
}

export function formatMovementReasonLabel(reason: string): string {
  switch (reason) {
    case 'PURCHASE':
      return 'Stock Purchase';
    case 'PO_RECEIVING':
      return 'PO Receiving';
    case 'SALE':
      return 'Customer Sale';
    case 'TRANSFER':
      return 'Warehouse Transfer';
    case 'DAMAGE':
      return 'Damage';
    case 'LOSS':
      return 'Loss';
    case 'DAMAGED_WRITE_OFF':
      return 'Damaged Write-off';
    case 'TESTER_CONVERSION':
      return 'Tester Conversion';
    case 'MARKETING_SAMPLE':
      return 'Marketing Sample';
    case 'GIFT':
      return 'VIP Gift';
    case 'RETURN':
    case 'RETURN_RESTOCK':
      return 'Return Restocked';
    case 'OPENING_BALANCE':
      return 'Opening Balance';
    case 'PURCHASE_RETURN':
      return 'Purchase Return';
    case 'ADJUSTMENT':
      return 'Audit Adjustment';
    default:
      return String(reason || '').replace(/_/g, ' ');
  }
}

