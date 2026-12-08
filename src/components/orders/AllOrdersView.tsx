import React, { useEffect, useMemo, useState, useRef } from 'react';
import {
  Search,
  Printer,
  Truck,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Building2,
  X,
  ChevronDown,
  FileText,
  Filter,
  Send,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Plus,
  Download,
  DollarSign,
  SlidersHorizontal,
  PackageCheck,
  Eye,
  XCircle,
  Columns3,
  MoreHorizontal,
  CheckSquare,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  CourierProviderId,
  FulfillmentMethod,
  Order,
  OrderChannel,
  OrderPaymentMethodLabel,
  OrderPaymentStatus,
} from '../../types';
import { ROLE_LABELS, hasEffectiveCapability } from '../../lib/permissions';
import { computeCustomerRfm } from '../../lib/customerRfm';
import {
  COURIER_PROVIDER_LABELS,
  SALES_CHANNEL_LABELS,
  computeOrderFinancialMetrics,
  computeOrderPaymentSummary,
  getFulfillmentDisplayLabel,
  getSalesChannelLabel,
  normalizeOrderChannel,
} from '../../lib/orderFinancials';
import { Modal } from '../common/Modal';
import { InvoiceModal } from './InvoiceModal';
import { EditOrderModal } from './EditOrderModal';
import { MerchantStickerModal } from '../packing/MerchantStickerModal';
import { OrderWorkspaceModal } from './OrderWorkspaceModal';
import { CancelOrderModal } from './CancelOrderModal';
import { ManualSaleModal } from './ManualSaleModal';
import { CustomerRfmDrawer } from './CustomerRfmDrawer';
import { OrderFinancialAdjustmentModal } from './OrderFinancialAdjustmentModal';
import { generateShippingLabelPdf } from '../../lib/labelPdf';
import { generateInvoicePdf } from '../../lib/invoicePdf';
import { generateOrderSheetPdf } from '../../lib/orderSheetPdf';
import { apiFetch, parseJsonResponse } from '../../lib/fetchAuth';
import {
  ALL_ORDERS_PAGE_SIZE_OPTIONS,
  buildOrdersSyncSignature,
  isEligibleCustomerProfile,
  shortInvoiceRef,
} from './orderHelpers';

const PAYMENT_STATUS_OPTIONS: { value: OrderPaymentStatus; label: string }[] = [
  { value: 'Paid', label: 'Paid' },
  { value: 'Partially Paid', label: 'Partial' },
  { value: 'Due', label: 'Due' },
  { value: 'Refunded', label: 'Refunded' },
  { value: 'Partially Refunded', label: 'Partially Refunded' },
];

const PAYMENT_METHOD_OPTIONS: OrderPaymentMethodLabel[] = [
  'Cash',
  'bKash',
  'Nagad',
  'Bank',
  'Card',
  'Multiple',
  'COD',
];

type OperationalColumnKey =
  | 'invoice'
  | 'date'
  | 'customer'
  | 'channel'
  | 'status'
  | 'items'
  | 'payment_status'
  | 'payment_method'
  | 'payment_summary'
  | 'cod'
  | 'consignment'
  | 'customer_profile'
  | 'created_by';

interface ColumnDefinition {
  key: string;
  label: string;
  align: 'left' | 'center' | 'right';
  width: number;
  stickyLeft?: boolean;
  sortable?: boolean;
}

const OPERATIONAL_COLUMNS: (ColumnDefinition & { key: OperationalColumnKey })[] = [
  { key: 'invoice', label: 'Invoice No.', align: 'left', width: 90, stickyLeft: true, sortable: true },
  { key: 'date', label: 'Date', align: 'left', width: 96, stickyLeft: true, sortable: true },
  { key: 'customer', label: 'Customer & Address', align: 'left', width: 152 },
  { key: 'channel', label: 'Sales Channel', align: 'center', width: 86 },
  { key: 'status', label: 'Order Status', align: 'center', width: 94 },
  { key: 'items', label: 'Items', align: 'center', width: 66 },
  { key: 'payment_status', label: 'Payment Status', align: 'center', width: 92 },
  { key: 'payment_method', label: 'Payment Method', align: 'left', width: 86 },
  { key: 'payment_summary', label: 'Payment Summary', align: 'right', width: 112, sortable: true },
  { key: 'cod', label: 'COD', align: 'right', width: 66, sortable: true },
  { key: 'consignment', label: 'Consignment', align: 'left', width: 110 },
  { key: 'customer_profile', label: 'Customer Profile', align: 'left', width: 110 },
  { key: 'created_by', label: 'Created By', align: 'left', width: 102 },
];

const FINANCIAL_EXTRA_COLUMNS: ColumnDefinition[] = [
  { key: 'fin_revenue', label: 'Product Revenue', align: 'right', width: 104 },
  { key: 'fin_cogs', label: 'COGS', align: 'right', width: 84 },
  { key: 'fin_shipping_fee', label: 'Customer Shipping Fee', align: 'right', width: 114 },
  { key: 'fin_actual_courier', label: 'Actual Courier Charge', align: 'right', width: 114 },
  { key: 'fin_cod_fee', label: 'COD Service Fee', align: 'right', width: 96 },
  { key: 'fin_vat_tax', label: 'VAT / Tax', align: 'right', width: 80 },
  { key: 'fin_other_adj', label: 'Other Courier Adj.', align: 'right', width: 110 },
  { key: 'fin_expected_payout', label: 'Expected Net Payout', align: 'right', width: 114 },
  { key: 'fin_actual_payout', label: 'Actual Payout Received', align: 'right', width: 116 },
  { key: 'fin_settlement_variance', label: 'Settlement Variance', align: 'right', width: 108 },
  { key: 'fin_settlement_status', label: 'Settlement Status', align: 'center', width: 106 },
  { key: 'fin_net_profit', label: 'Net Profit', align: 'right', width: 98 },
  { key: 'fin_margin', label: 'Margin %', align: 'right', width: 78 },
];

const QUICK_ACTIONS_COLUMN: ColumnDefinition = {
  key: 'quick_actions',
  label: 'Quick Actions',
  align: 'center',
  width: 82,
};

const SELECTION_COL_WIDTH = 28;
const COL_VISIBILITY_STORAGE_KEY = 'mirage_all_orders_visible_cols_v2';

const DEFAULT_VISIBLE_COLUMNS: Record<OperationalColumnKey, boolean> = {
  invoice: true,
  date: true,
  customer: true,
  channel: true,
  status: true,
  items: true,
  payment_status: true,
  payment_method: true,
  payment_summary: true,
  cod: true,
  consignment: true,
  customer_profile: true,
  created_by: true,
};

const ORDER_STATUS_DISPLAY: Record<string, { label: string; badgeClass: string }> = {
  confirmed: {
    label: 'Confirmed',
    badgeClass:
      'bg-[#EDF4FB] text-[#245A8D] border-[#D7E6F5] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  },
  packed: {
    label: 'Packed',
    badgeClass:
      'bg-[#EDF4FB] text-[#245A8D] border-[#D7E6F5] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  dispatched: {
    label: 'Dispatched',
    badgeClass:
      'bg-[#EDF4FB] text-[#245A8D] border-[#D7E6F5] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  },
  delivered: {
    label: 'Delivered',
    badgeClass:
      'bg-[#EAF6EF] text-[#16794B] border-[#CBEBD8] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass:
      'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
  rto: {
    label: 'RTO',
    badgeClass:
      'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
  returned: {
    label: 'RTO',
    badgeClass:
      'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
};

const SORT_LABELS: Record<'date' | 'invoice' | 'paid' | 'cod', string> = {
  date: 'Date',
  invoice: 'Invoice No.',
  paid: 'Payment Summary',
  cod: 'COD',
};

function alignClass(align: 'left' | 'center' | 'right'): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatTwoLineDate(iso?: string): { primary: string; secondary: string } {
  if (!iso) return { primary: '—', secondary: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { primary: iso, secondary: '' };
  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(d);
  const day = dateParts.find((p) => p.type === 'day')?.value || '';
  const monthIdx = Number(dateParts.find((p) => p.type === 'month')?.value || 1) - 1;
  const year = dateParts.find((p) => p.type === 'year')?.value || '';
  const primary = `${day} ${SHORT_MONTHS[monthIdx] || 'Jan'} ${year}`;
  const secondary = d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return { primary, secondary };
}

function getDhakaDayKey(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function getOrderAddressDisplay(order: Order): { text: string; isWalkIn: boolean } {
  const isWalkIn =
    order.fulfillment_method === 'n_a_walk_in' ||
    normalizeOrderChannel(order.channel) === 'walk-in';
  const raw = String(order.delivery_address_text || '').trim();
  if (raw) {
    return { text: raw, isWalkIn };
  }
  if (isWalkIn) {
    return { text: 'Mirage Showroom (Walk-in)', isWalkIn: true };
  }
  if (order.fulfillment_method === 'self_pickup') {
    return { text: 'Mirage Showroom (Self-Pickup)', isWalkIn: false };
  }
  return { text: '—', isWalkIn: false };
}

function isCourierFulfillmentOrder(order: Order, hasBooking: boolean): boolean {
  if (order.order_type === 'merchant_fulfillment') return true;
  if (order.fulfillment_method === 'steadfast') return true;
  if (order.courier_booked || hasBooking) return true;
  if (
    order.courier_provider &&
    ['steadfast', 'pathao', 'carrybee'].includes(order.courier_provider)
  ) {
    return true;
  }
  return false;
}

function formatCourierProviderName(order: Order): string {
  const provider = (order.courier_provider || 'steadfast') as CourierProviderId;
  return COURIER_PROVIDER_LABELS[provider] || 'Steadfast';
}

function getPaymentMethodBreakdownTooltip(order: Order): string {
  const completed = (order.payments || []).filter(
    (p) => p.status === 'completed' && p.method !== 'cod_pending' && Number(p.amount || 0) > 0
  );
  if (completed.length === 0) return 'Pending collection / COD';
  return completed
    .map((p) => `${String(p.method).toUpperCase()}: ৳${Number(p.amount).toLocaleString()}`)
    .join(' + ');
}

function hasCompletedPayment(order: Order): boolean {
  if ((order.payments || []).some((p) => p.status === 'completed' && p.method !== 'cod_pending' && Number(p.amount || 0) > 0)) {
    return true;
  }
  return normalizeOrderChannel(order.channel) === 'walk-in' && Number(order.paid_amount || 0) > 0;
}

function formatMoney(val: number): string {
  const rounded = Math.round(Number(val || 0));
  if (rounded < 0) return `-৳${Math.abs(rounded).toLocaleString()}`;
  return `৳${rounded.toLocaleString()}`;
}

function formatPaymentStatusDisplay(status: OrderPaymentStatus): string {
  return status === 'Partially Paid' ? 'Partial' : status;
}

interface ServerFinancialKpis {
  revenue: number;
  cogs: number;
  courierActual: number;
  pendingCourierCount: number;
  adjustments: number;
  netProfit: number;
}

export const AllOrdersView: React.FC = () => {
  const {
    orders,
    customers,
    courierBookings,
    users = [],
    cancelOrder,
    deliverOrder,
    refreshAll,
    settings,
    customerReturns,
    bookCourier,
  } = useApp();
  const { currentUser, can } = useAuth();

  const canViewFinancials = hasEffectiveCapability(currentUser, 'view_order_financials');
  const canAdjustFinancials = hasEffectiveCapability(currentUser, 'adjust_order_financials');
  const canCancelOrders = can('cancel_orders');

  // Owner / authorized users default automatically to Financial View; non-authorized remain strictly Operational
  const hasUserToggledViewRef = useRef(false);
  const [viewMode, setViewMode] = useState<'operational' | 'financial'>(() =>
    canViewFinancials ? 'financial' : 'operational'
  );

  useEffect(() => {
    if (!canViewFinancials) {
      hasUserToggledViewRef.current = false;
      setViewMode('operational');
    } else if (!hasUserToggledViewRef.current) {
      setViewMode('financial');
    }
  }, [canViewFinancials]);

  const effectiveViewMode = canViewFinancials ? viewMode : 'operational';

  // Column visibility state (persisted locally)
  const [visibleColumns, setVisibleColumns] = useState<Record<OperationalColumnKey, boolean>>(() => {
    try {
      const saved = localStorage.getItem(COL_VISIBILITY_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_VISIBLE_COLUMNS, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_VISIBLE_COLUMNS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(COL_VISIBILITY_STORAGE_KEY, JSON.stringify(visibleColumns));
    } catch {
      // ignore storage errors
    }
  }, [visibleColumns]);

  // Server paginated data
  const [pageOrders, setPageOrders] = useState<Order[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverStatusCounts, setServerStatusCounts] = useState<Record<string, number>>({});
  const [serverFinancialKpis, setServerFinancialKpis] = useState<ServerFinancialKpis | null>(null);
  const [serverPageSize, setServerPageSize] = useState(25);
  const effectivePageSize = serverPageSize === 0 ? 100000 : serverPageSize;
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [pageRefreshKey, setPageRefreshKey] = useState(0);
  const ordersSyncKey = useMemo(() => buildOrdersSyncSignature(orders), [orders]);

  // Status Tabs (ONLY All Time, Delivered, Cancelled, RTO)
  const [activeTab, setActiveTab] = useState<'all' | 'delivered' | 'cancelled' | 'rto'>('all');

  // 11 Immediate Advanced Filters + Search
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locationFilter, setLocationFilter] = useState<'' | 'showroom' | 'wh_main' | 'online'>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | OrderChannel>('all');
  const [customerQueryFilter, setCustomerQueryFilter] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | 'confirmed' | 'packed' | 'dispatched' | 'delivered' | 'cancelled' | 'rto'
  >('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | OrderPaymentStatus>('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<'all' | OrderPaymentMethodLabel>('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<
    'all' | FulfillmentMethod | 'courier:pathao' | 'courier:carrybee'
  >('all');
  const [createdByFilter, setCreatedByFilter] = useState('');
  const [customerTierFilter, setCustomerTierFilter] = useState<
    'all' | 'New' | 'Returning' | 'Regular' | 'VIP' | 'High Risk' | 'Review' | 'Unrated'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Immediate Sorting
  const [sortBy, setSortBy] = useState<'date' | 'invoice' | 'paid' | 'cod'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Pagination & Explicit Select Mode
  const [currentPage, setCurrentPage] = useState(1);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const selectedOrdersCacheRef = useRef<Map<string, Order>>(new Map());
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [bookingOrderIds, setBookingOrderIds] = useState<Set<string>>(new Set());
  const [toastSuccess, setToastSuccess] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);
  const [isAddSaleModalOpen, setIsAddSaleModalOpen] = useState(false);

  // Popovers & Row Menus
  const [showColumnsPopover, setShowColumnsPopover] = useState(false);
  const [openItemsBreakdownOrderId, setOpenItemsBreakdownOrderId] = useState<string | null>(null);
  const [openActionsMenuOrderId, setOpenActionsMenuOrderId] = useState<string | null>(null);
  const columnsPopoverRef = useRef<HTMLDivElement>(null);

  // Drawers & Modals
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [rfmDrawerOrder, setRfmDrawerOrder] = useState<Order | null>(null);
  const [financialAdjOrder, setFinancialAdjOrder] = useState<Order | null>(null);
  const [deliverTargetOrder, setDeliverTargetOrder] = useState<Order | null>(null);
  const [deliverCollectAmount, setDeliverCollectAmount] = useState<string>('0');
  const [deliverPayMethod, setDeliverPayMethod] = useState<'cash' | 'bkash' | 'nagad' | 'bank'>('cash');
  const [deliverPayAccount, setDeliverPayAccount] = useState<string>('acc_cash');
  const [deliverRef, setDeliverRef] = useState<string>('');
  const [deliverNotes, setDeliverNotes] = useState<string>('');
  const [isDelivering, setIsDelivering] = useState(false);

  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [activeInvoiceOrder, setActiveInvoiceOrder] = useState<Order | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [showMerchantStickerModal, setShowMerchantStickerModal] = useState(false);
  const [merchantStickerOrder, setMerchantStickerOrder] = useState<Order | null>(null);
  const [cancellationTarget, setCancellationTarget] = useState<Order | null>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (columnsPopoverRef.current && !columnsPopoverRef.current.contains(target)) {
        setShowColumnsPopover(false);
      }
      setOpenItemsBreakdownOrderId(null);
      setOpenActionsMenuOrderId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowColumnsPopover(false);
        setOpenItemsBreakdownOrderId(null);
        setOpenActionsMenuOrderId(null);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Fetch orders from API (all filters & sorting sent to server)
  useEffect(() => {
    if (!currentUser?.id) return;
    const controller = new AbortController();

    const params = new URLSearchParams({
      page: String(currentPage),
      page_size: String(effectivePageSize),
      sort_by: sortBy,
      sort_dir: sortDir,
    });

    if (activeTab !== 'all') params.set('status', activeTab);
    if (orderStatusFilter !== 'all') params.set('order_status', orderStatusFilter);
    if (locationFilter) params.set('business_location', locationFilter);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    if (channelFilter !== 'all') params.set('channel', channelFilter);
    if (customerQueryFilter.trim()) params.set('customer', customerQueryFilter.trim());
    if (fulfillmentFilter === 'courier:pathao') {
      params.set('courier_provider', 'pathao');
    } else if (fulfillmentFilter === 'courier:carrybee') {
      params.set('courier_provider', 'carrybee');
    } else if (fulfillmentFilter !== 'all') {
      params.set('fulfillment_method', fulfillmentFilter);
    }
    if (paymentStatusFilter !== 'all') params.set('payment_status', paymentStatusFilter);
    if (paymentMethodFilter !== 'all') params.set('payment_method', paymentMethodFilter);
    if (createdByFilter) params.set('created_by', createdByFilter);
    if (customerTierFilter !== 'all') params.set('customer_profile', customerTierFilter);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    setIsLoadingOrders(true);
    setFetchError(null);
    apiFetch(`/api/orders?${params.toString()}`, { signal: controller.signal })
      .then((res) => parseJsonResponse(res, 'Failed to load orders'))
      .then((result) => {
        if (controller.signal.aborted) return;
        const incoming: Order[] = result.orders || [];
        incoming.forEach((o) => {
          if (selectedOrdersCacheRef.current.has(o.id)) {
            selectedOrdersCacheRef.current.set(o.id, o);
          }
        });
        setPageOrders(incoming);
        setServerTotal(result.total ?? incoming.length);
        setServerTotalPages(result.total_pages || 1);
        setServerStatusCounts(result.status_counts || {});
        setServerFinancialKpis(result.financial_kpis || null);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          const msg = err?.message || 'Failed to load orders.';
          if (!msg.includes('Authentication required')) {
            console.error('Failed to fetch all orders:', err);
          }
          setFetchError(msg);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingOrders(false);
      });

    return () => controller.abort();
  }, [
    currentUser?.id,
    activeTab,
    orderStatusFilter,
    locationFilter,
    dateFrom,
    dateTo,
    channelFilter,
    customerQueryFilter,
    fulfillmentFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    createdByFilter,
    customerTierFilter,
    searchQuery,
    sortBy,
    sortDir,
    effectivePageSize,
    currentPage,
    pageRefreshKey,
    ordersSyncKey,
  ]);

  const bookingsByOrderId = useMemo(() => {
    const map = new Map<string, (typeof courierBookings)[number]>();
    for (const b of courierBookings) {
      map.set(b.order_id, b);
    }
    return map;
  }, [courierBookings]);

  const userRoleLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users || []) {
      const roleLabel = (u.role_key && ROLE_LABELS[u.role_key]) || u.role || '';
      if (roleLabel) map.set(u.id, roleLabel);
    }
    return map;
  }, [users]);

  const employeeOptions = useMemo(() => {
    const map = new Map<string, { value: string; label: string }>();
    for (const u of users || []) {
      if (u.name) {
        map.set(u.name.toLowerCase(), { value: u.name, label: u.name });
      }
    }
    for (const o of [...orders, ...pageOrders]) {
      const name = String(o.created_by_name || '').trim();
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), { value: name, label: name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [users, orders, pageOrders]);

  const customerMatchByOrderId = useMemo(() => {
    const map = new Map<string, (typeof customers)[number] | undefined>();
    const customerById = new Map(customers.map((c) => [c.id, c]));
    for (const ord of pageOrders) {
      const phoneTail = String(ord.customer_phone || '').replace(/\D/g, '').slice(-11);
      const cust =
        (ord.customer_id && customerById.get(ord.customer_id)) ||
        (phoneTail ? customers.find((c) => c.phone.replace(/\D/g, '').slice(-11) === phoneTail) : undefined);
      map.set(ord.id, cust);
    }
    return map;
  }, [pageOrders, customers]);

  const rfmByOrderId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeCustomerRfm>>();
    for (const ord of pageOrders) {
      const matched = customerMatchByOrderId.get(ord.id);
      const cust = matched || {
        id: ord.customer_id,
        name: ord.customer_name,
        phone: ord.customer_phone,
      };
      map.set(ord.id, computeCustomerRfm(cust, orders));
    }
    return map;
  }, [pageOrders, customerMatchByOrderId, orders]);

  // Client-side safety filter & sort (aligns identically with backend so interactive filtering/sorting works immediately even with cached/mocked pages)
  const displayedOrders = useMemo(() => {
    const filtered = pageOrders.filter((ord) => {
      if (activeTab === 'delivered' && ord.status !== 'delivered') return false;
      if (activeTab === 'cancelled' && ord.status !== 'cancelled') return false;
      if (activeTab === 'rto' && ord.status !== 'rto' && ord.status !== 'returned') return false;

      if (orderStatusFilter !== 'all') {
        if (orderStatusFilter === 'rto') {
          if (ord.status !== 'rto' && ord.status !== 'returned') return false;
        } else if (ord.status !== orderStatusFilter) {
          return false;
        }
      }

      if (locationFilter) {
        const isWalkIn =
          normalizeOrderChannel(ord.channel) === 'walk-in' || ord.fulfillment_method === 'n_a_walk_in';
        if (locationFilter === 'showroom' && !isWalkIn) return false;
        if (locationFilter === 'wh_main' && ord.fulfillment_warehouse_id !== 'wh_main') return false;
        if (locationFilter === 'online' && isWalkIn) return false;
      }

      if (dateFrom || dateTo) {
        const dayKey = getDhakaDayKey(ord.created_at);
        if (dateFrom && dayKey && dayKey < dateFrom) return false;
        if (dateTo && dayKey && dayKey > dateTo) return false;
      }

      if (channelFilter !== 'all') {
        const normReq = normalizeOrderChannel(channelFilter);
        const normOrd = normalizeOrderChannel(ord.channel);
        if (normReq === 'walk-in') {
          if (normOrd !== 'walk-in' && ord.fulfillment_method !== 'n_a_walk_in') return false;
        } else if (normOrd !== normReq) {
          return false;
        }
      }

      if (customerQueryFilter.trim()) {
        const cq = customerQueryFilter.trim().toLowerCase();
        const hay = [ord.customer_name, ord.customer_phone, ord.end_customer_name]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(cq)) return false;
      }

      if (fulfillmentFilter !== 'all') {
        if (fulfillmentFilter === 'courier:pathao' && ord.courier_provider !== 'pathao') return false;
        if (fulfillmentFilter === 'courier:carrybee' && ord.courier_provider !== 'carrybee') return false;
        if (
          fulfillmentFilter !== 'courier:pathao' &&
          fulfillmentFilter !== 'courier:carrybee'
        ) {
          if (fulfillmentFilter === 'steadfast') {
            if (ord.channel === 'walk-in' || ord.fulfillment_method === 'n_a_walk_in') return false;
            if (ord.fulfillment_method && ord.fulfillment_method !== 'steadfast') return false;
            if (ord.order_type === 'merchant_fulfillment') return false;
          } else if (ord.fulfillment_method !== fulfillmentFilter) {
            return false;
          }
        }
      }

      if (paymentStatusFilter !== 'all' || paymentMethodFilter !== 'all') {
        const ps = computeOrderPaymentSummary(ord, customerReturns);
        if (paymentStatusFilter !== 'all' && ps.paymentStatus !== paymentStatusFilter) return false;
        if (paymentMethodFilter !== 'all' && ps.paymentMethod.toLowerCase() !== paymentMethodFilter.toLowerCase()) {
          return false;
        }
      }

      if (createdByFilter) {
        const target = createdByFilter.toLowerCase();
        if (
          String(ord.created_by_name || '').toLowerCase() !== target &&
          String(ord.created_by || '').toLowerCase() !== target
        ) {
          return false;
        }
      }

      if (customerTierFilter !== 'all') {
        const rfm = rfmByOrderId.get(ord.id);
        if (!rfm) return false;
        if (
          customerTierFilter === 'High Risk' ||
          customerTierFilter === 'Review' ||
          customerTierFilter === 'Unrated'
        ) {
          if (rfm.reliability_status !== customerTierFilter) return false;
        } else if (rfm.relationship_tier !== customerTierFilter) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const searchable = [
          ord.invoice_number,
          shortInvoiceRef(ord.invoice_number),
          ord.customer_name,
          ord.customer_phone,
          ord.delivery_address_text,
          ord.courier_tracking_code,
          ord.courier_consignment_id,
          ord.merchant_name,
          ord.merchant_id,
          ord.parcel_id,
          ord.end_customer_name,
          ord.created_by_name,
          ...(ord.items || []).flatMap((it) => [it.product_name, it.sku]),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!searchable.includes(q)) return false;
      }

      return true;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'invoice') {
        const seqA = Number(String(a.invoice_number || '').split('-').pop());
        const seqB = Number(String(b.invoice_number || '').split('-').pop());
        if (Number.isFinite(seqA) && Number.isFinite(seqB)) {
          cmp = seqA - seqB;
        } else {
          cmp = String(a.invoice_number || '').localeCompare(String(b.invoice_number || ''));
        }
      } else if (sortBy === 'paid') {
        const pa = computeOrderPaymentSummary(a, customerReturns).received;
        const pb = computeOrderPaymentSummary(b, customerReturns).received;
        cmp = pa - pb;
      } else if (sortBy === 'cod') {
        const ba = bookingsByOrderId.get(a.id);
        const bb = bookingsByOrderId.get(b.id);
        const codA =
          isCourierFulfillmentOrder(a, Boolean(ba)) && a.status !== 'cancelled'
            ? Number(a.courier_cod_amount ?? ba?.cod_amount ?? computeOrderPaymentSummary(a, customerReturns).dueAmount)
            : 0;
        const codB =
          isCourierFulfillmentOrder(b, Boolean(bb)) && b.status !== 'cancelled'
            ? Number(b.courier_cod_amount ?? bb?.cod_amount ?? computeOrderPaymentSummary(b, customerReturns).dueAmount)
            : 0;
        cmp = codA - codB;
      } else {
        cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [
    pageOrders,
    activeTab,
    orderStatusFilter,
    locationFilter,
    dateFrom,
    dateTo,
    channelFilter,
    customerQueryFilter,
    fulfillmentFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    createdByFilter,
    customerTierFilter,
    searchQuery,
    rfmByOrderId,
    sortBy,
    sortDir,
    customerReturns,
    bookingsByOrderId,
  ]);

  const financialSummaryTotals = useMemo(() => {
    if (!canViewFinancials || effectiveViewMode !== 'financial') return null;
    if (serverFinancialKpis) return serverFinancialKpis;
    return displayedOrders.reduce(
      (acc, ord) => {
        const booking = bookingsByOrderId.get(ord.id);
        const m = ord.financial_summary || computeOrderFinancialMetrics(ord, booking, customerReturns);
        acc.revenue += m.product_sales + m.delivery_income + m.service_income;
        acc.cogs += m.product_cost_cogs;
        acc.courierActual += m.courier_fee_confirmed && m.actual_courier_charge !== null ? m.actual_courier_charge : 0;
        acc.pendingCourierCount += m.courier_fee_confirmed ? 0 : 1;
        acc.adjustments += m.adjustments_net;
        acc.netProfit += m.net_contribution_profit;
        return acc;
      },
      { revenue: 0, cogs: 0, courierActual: 0, pendingCourierCount: 0, adjustments: 0, netProfit: 0 }
    );
  }, [canViewFinancials, effectiveViewMode, serverFinancialKpis, displayedOrders, bookingsByOrderId, customerReturns]);

  const activeOperationalColumns = useMemo(
    () => OPERATIONAL_COLUMNS.filter((c) => visibleColumns[c.key]),
    [visibleColumns]
  );

  const stickyLeftOffsets = useMemo(() => {
    let acc = selectMode ? SELECTION_COL_WIDTH : 0;
    const offsets: Record<string, number> = {};
    for (const col of activeOperationalColumns) {
      if (col.stickyLeft) {
        offsets[col.key] = acc;
        acc += col.width;
      }
    }
    return offsets;
  }, [activeOperationalColumns, selectMode]);

  const activeTableColumns = useMemo(() => {
    const cols: ColumnDefinition[] = [...activeOperationalColumns];
    if (canViewFinancials && effectiveViewMode === 'financial') {
      cols.push(...FINANCIAL_EXTRA_COLUMNS);
    }
    cols.push(QUICK_ACTIONS_COLUMN);
    return cols;
  }, [activeOperationalColumns, canViewFinancials, effectiveViewMode]);

  const totalTableMinWidth = useMemo(
    () =>
      (selectMode ? SELECTION_COL_WIDTH : 0) +
      activeTableColumns.reduce((sum, col) => sum + col.width, 0),
    [activeTableColumns, selectMode]
  );

  const lastStickyKey = useMemo(() => {
    const stickies = activeOperationalColumns.filter((c) => c.stickyLeft);
    return stickies.length > 0 ? stickies[stickies.length - 1].key : null;
  }, [activeOperationalColumns]);

  const counts = {
    all: Object.values(serverStatusCounts).reduce((s, n) => s + Number(n || 0), 0) || serverTotal,
    delivered: serverStatusCounts.delivered || 0,
    cancelled: serverStatusCounts.cancelled || 0,
    rto: (serverStatusCounts.rto || 0) + (serverStatusCounts.returned || 0),
  };

  const isOrderBooked = (order: Order) =>
    Boolean(
      order.courier_booked ||
        order.courier_tracking_code ||
        bookingsByOrderId.has(order.id)
    );

  const toggleSort = (key: 'date' | 'invoice' | 'paid' | 'cod') => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
    setCurrentPage(1);
  };

  // Explicit Selection Mode handlers
  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedOrderIds([]);
        selectedOrdersCacheRef.current.clear();
      }
      return next;
    });
  };

  const cancelSelectionMode = () => {
    setSelectMode(false);
    setSelectedOrderIds([]);
    selectedOrdersCacheRef.current.clear();
  };

  const currentPageOrderIds = useMemo(() => displayedOrders.map((o) => o.id), [displayedOrders]);
  const allCurrentPageSelected =
    displayedOrders.length > 0 && currentPageOrderIds.every((id) => selectedOrderIds.includes(id));

  const handleSelectAllPage = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const next = new Set(selectedOrderIds);
      for (const ord of displayedOrders) {
        next.add(ord.id);
        selectedOrdersCacheRef.current.set(ord.id, ord);
      }
      setSelectedOrderIds(Array.from(next));
    } else {
      const pageSet = new Set(currentPageOrderIds);
      currentPageOrderIds.forEach((id) => selectedOrdersCacheRef.current.delete(id));
      setSelectedOrderIds((prev) => prev.filter((id) => !pageSet.has(id)));
    }
  };

  const handleSelectOne = (order: Order) => {
    setSelectedOrderIds((prev) => {
      if (prev.includes(order.id)) {
        selectedOrdersCacheRef.current.delete(order.id);
        return prev.filter((x) => x !== order.id);
      }
      selectedOrdersCacheRef.current.set(order.id, order);
      return [...prev, order.id];
    });
  };

  const getSelectedOrders = (): Order[] => {
    const map = new Map<string, Order>();
    selectedOrdersCacheRef.current.forEach((o, id) => map.set(id, o));
    orders.forEach((o) => map.set(o.id, o));
    pageOrders.forEach((o) => map.set(o.id, o));
    return selectedOrderIds.map((id) => map.get(id)).filter((o): o is Order => Boolean(o));
  };

  const selectedOrdersList = getSelectedOrders();
  const currentPageSelectedCount = currentPageOrderIds.filter((id) => selectedOrderIds.includes(id)).length;
  const hasCrossPageSelection = selectedOrderIds.length > currentPageSelectedCount;

  const bulkTargetCounts = {
    book: selectedOrdersList.filter(
      (o) =>
        (o.fulfillment_method === 'steadfast' || !o.fulfillment_method) &&
        (!o.courier_provider || o.courier_provider === 'steadfast') &&
        ['confirmed', 'packed'].includes(o.status) &&
        !isOrderBooked(o)
    ).length,
    stickers: selectedOrdersList.filter(
      (o) => (o.fulfillment_method === 'steadfast' || !o.fulfillment_method) && isOrderBooked(o)
    ).length,
  };

  const showToast = (msg: string, isError = false) => {
    if (isError) {
      setToastError(msg);
      setTimeout(() => setToastError(null), 5000);
    } else {
      setToastSuccess(msg);
      setTimeout(() => setToastSuccess(null), 4000);
    }
  };

  const handleBookSingle = async (e: React.MouseEvent, order: Order) => {
    e.stopPropagation();
    if (bookingOrderIds.has(order.id) || isProcessingBulk) return;
    setBookingOrderIds((prev) => new Set(prev).add(order.id));
    try {
      const booked = await bookCourier(order.id);
      const tracking = booked.courier_tracking_code || booked.courier_consignment_id || 'booked';
      showToast(`${order.invoice_number} booked with Steadfast (${tracking}).`);
      await refreshAll();
      setPageRefreshKey((v) => v + 1);
    } catch (err: any) {
      showToast(`Failed to book ${order.invoice_number}: ${err.message || 'Courier API error'}`, true);
    } finally {
      setBookingOrderIds((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  };

  const handleBulkBook = async () => {
    const targets = selectedOrdersList.filter(
      (o) =>
        (o.fulfillment_method === 'steadfast' || !o.fulfillment_method) &&
        (!o.courier_provider || o.courier_provider === 'steadfast') &&
        ['confirmed', 'packed'].includes(o.status) &&
        !isOrderBooked(o)
    );
    if (targets.length === 0) return;
    setIsProcessingBulk(true);
    let successCount = 0;
    const errors: string[] = [];
    try {
      for (const target of targets) {
        try {
          await bookCourier(target.id);
          successCount++;
        } catch (err: any) {
          errors.push(`${target.invoice_number}: ${err.message}`);
        }
      }
      await refreshAll();
      cancelSelectionMode();
      setPageRefreshKey((v) => v + 1);
      if (successCount > 0) showToast(`Booked ${successCount} order(s) to Steadfast Courier.`);
      if (errors.length > 0) showToast(`Errors on ${errors.length} order(s): ${errors.slice(0, 2).join('; ')}`, true);
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const handleBulkPrintInvoices = () => {
    const targets = selectedOrdersList.filter((o) => o.order_type !== 'merchant_fulfillment');
    if (targets.length === 0) {
      showToast('No direct-sale invoices in the current selection.', true);
      return;
    }
    targets.forEach((target) => {
      generateInvoicePdf(target, {
        business_name: settings?.company_name || 'Mirage Perfume Bangladesh',
        business_phone: settings?.phone || '',
        business_address: settings?.address || '',
      });
    });
    const skipped = selectedOrdersList.length - targets.length;
    showToast(
      skipped > 0
        ? `Generated ${targets.length} invoice PDF(s) (${skipped} dropship order skipped).`
        : `Generated ${targets.length} invoice PDF(s).`
    );
  };

  const handleBulkPrintPackingSlips = () => {
    if (selectedOrdersList.length === 0) return;
    generateOrderSheetPdf(selectedOrdersList, courierBookings, 'Packing & Dispatch Slips');
    showToast(`Generated packing slip sheet for ${selectedOrdersList.length} order(s).`);
  };

  const handleConfirmCancellation = async (orderId: string, reason: string, refundAccountId?: string) => {
    const updated = await cancelOrder(orderId, reason, refundAccountId);
    setSelectedOrder(updated);
    await refreshAll();
    setPageRefreshKey((v) => v + 1);
  };

  const openDeliverModal = (e: React.MouseEvent, order: Order) => {
    e.stopPropagation();
    const ps = computeOrderPaymentSummary(order, customerReturns);
    setDeliverTargetOrder(order);
    setDeliverCollectAmount(String(ps.dueAmount));
    setDeliverPayMethod('cash');
    setDeliverPayAccount('acc_cash');
    setDeliverRef('');
    setDeliverNotes('');
  };

  const handleConfirmDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliverTargetOrder) return;
    setIsDelivering(true);
    try {
      const updated = await deliverOrder(deliverTargetOrder.id, {
        collect_amount: Number(deliverCollectAmount || 0),
        payment_method: deliverPayMethod,
        payment_account_id: deliverPayAccount,
        transaction_ref: deliverRef.trim() || undefined,
        notes: deliverNotes.trim() || undefined,
      });
      showToast(`${updated.invoice_number} marked as Delivered.`);
      setDeliverTargetOrder(null);
      await refreshAll();
      setPageRefreshKey((v) => v + 1);
    } catch (err: any) {
      showToast(err?.message || 'Failed to mark order as delivered', true);
    } finally {
      setIsDelivering(false);
    }
  };

  const handleExportCsv = (targetOrders: Order[] = displayedOrders, customFilename?: string) => {
    if (targetOrders.length === 0) {
      showToast('No orders to export.', true);
      return;
    }

    if (canViewFinancials && effectiveViewMode === 'financial') {
      const headers = [
        'Invoice No.',
        'Date',
        'Customer',
        'Sales Channel',
        'Order Status',
        'Product Revenue (BDT)',
        'COGS (BDT)',
        'Customer Shipping Fee (BDT)',
        'Actual Courier Charge (BDT)',
        'COD Service Fee (BDT)',
        'VAT / Tax (BDT)',
        'Other Courier Adjustments (BDT)',
        'Expected Net Payout (BDT)',
        'Actual Payout Received (BDT)',
        'Settlement Variance (BDT)',
        'Settlement Status',
        'Net Profit (BDT)',
        'Margin %',
      ];
      const rows = targetOrders.map((order) => {
        const booking = bookingsByOrderId.get(order.id);
        const metrics = order.financial_summary || computeOrderFinancialMetrics(order, booking, customerReturns);
        const { primary, secondary } = formatTwoLineDate(order.created_at);
        return [
          order.invoice_number,
          `${primary} ${secondary}`,
          order.customer_name,
          getSalesChannelLabel(order.channel, order.channel_source),
          order.status,
          metrics.product_sales.toFixed(2),
          metrics.product_cost_cogs.toFixed(2),
          metrics.delivery_income.toFixed(2),
          metrics.courier_fee_confirmed && metrics.actual_courier_charge !== null
            ? metrics.actual_courier_charge.toFixed(2)
            : 'Pending',
          metrics.courier_cod_fee !== null ? metrics.courier_cod_fee.toFixed(2) : '—',
          metrics.courier_vat_fee !== null ? metrics.courier_vat_fee.toFixed(2) : '—',
          metrics.courier_other_adjustments !== null ? metrics.courier_other_adjustments.toFixed(2) : '—',
          metrics.expected_net_payout !== null ? metrics.expected_net_payout.toFixed(2) : 'Pending',
          metrics.actual_payout_received !== null ? metrics.actual_payout_received.toFixed(2) : 'Pending',
          metrics.settlement_variance !== null ? metrics.settlement_variance.toFixed(2) : '—',
          metrics.settlement_status,
          metrics.net_contribution_profit.toFixed(2),
          `${metrics.margin_percent}%`,
        ];
      });
      const csv = [
        headers.join(','),
        ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = customFilename || `orders_financial_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      'Invoice No.',
      'Date',
      'Customer',
      'Phone',
      'Delivery Address',
      'Sales Channel',
      'Order Status',
      'Items Count',
      'Items Breakdown',
      'Payment Status',
      'Payment Method',
      'Paid (BDT)',
      'Due (BDT)',
      'COD (BDT)',
      'Courier',
      'Consignment Ref',
      'Customer Relationship',
      'Customer Value',
      'Delivery Reliability',
      'Created By',
    ];
    const rows = targetOrders.map((ord) => {
      const rfm = rfmByOrderId.get(ord.id);
      const pay = computeOrderPaymentSummary(ord, customerReturns);
      const booking = bookingsByOrderId.get(ord.id);
      const isCourier = isCourierFulfillmentOrder(ord, Boolean(booking));
      const consignment = isCourier
        ? ord.courier_tracking_code || booking?.consignment_no || booking?.booking_id || ord.parcel_id || ''
        : '';
      const rawCod = Number(ord.courier_cod_amount ?? booking?.cod_amount ?? pay.dueAmount);
      const codDisplay = isCourier && ord.status !== 'cancelled' && rawCod > 0 ? rawCod.toFixed(2) : '—';
      const { primary, secondary } = formatTwoLineDate(ord.created_at);
      const totalQty = (ord.items || []).reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      const breakdown = (ord.items || []).map((it) => `${it.product_name} ×${it.quantity}`).join('; ');
      return [
        ord.invoice_number,
        `${primary} ${secondary}`,
        ord.customer_name,
        ord.customer_phone,
        getOrderAddressDisplay(ord).text,
        getSalesChannelLabel(ord.channel, ord.channel_source),
        ORDER_STATUS_DISPLAY[ord.status]?.label || ord.status,
        `${totalQty} ${totalQty === 1 ? 'Item' : 'Items'}`,
        breakdown,
        formatPaymentStatusDisplay(pay.paymentStatus),
        hasCompletedPayment(ord) ? pay.paymentMethod : '—',
        pay.received.toFixed(2),
        pay.dueAmount.toFixed(2),
        codDisplay,
        isCourier ? formatCourierProviderName(ord) : '—',
        consignment || '—',
        rfm?.relationship_tier || 'New',
        rfm ? `${rfm.total_score}/100` : '0/100',
        rfm?.reliability_status || 'Unrated',
        ord.created_by_name || 'System',
      ];
    });
    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = customFilename || `orders_operational_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeFilterCount =
    (locationFilter ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0) +
    (channelFilter !== 'all' ? 1 : 0) +
    (customerQueryFilter.trim() ? 1 : 0) +
    (orderStatusFilter !== 'all' ? 1 : 0) +
    (paymentStatusFilter !== 'all' ? 1 : 0) +
    (paymentMethodFilter !== 'all' ? 1 : 0) +
    (fulfillmentFilter !== 'all' ? 1 : 0) +
    (createdByFilter ? 1 : 0) +
    (customerTierFilter !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const handleClearAllFilters = () => {
    setLocationFilter('');
    setDateFrom('');
    setDateTo('');
    setChannelFilter('all');
    setCustomerQueryFilter('');
    setOrderStatusFilter('all');
    setPaymentStatusFilter('all');
    setPaymentMethodFilter('all');
    setFulfillmentFilter('all');
    setCreatedByFilter('');
    setCustomerTierFilter('all');
    setSearchQuery('');
    setActiveTab('all');
    setCurrentPage(1);
  };

  const hiddenColumnsCount = OPERATIONAL_COLUMNS.filter((c) => !visibleColumns[c.key]).length;
  const displayTotalCount =
    activeFilterCount > 0 || customerTierFilter !== 'all'
      ? Math.min(serverTotal, displayedOrders.length === pageOrders.length ? serverTotal : displayedOrders.length)
      : serverTotal;
  const pageStart = displayTotalCount === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1;
  const pageEnd =
    displayTotalCount === 0
      ? 0
      : Math.min(pageStart + displayedOrders.length - 1, displayTotalCount);

  return (
    <div
      className="space-y-[10px] erp-page-workspace bg-[#F5F7FA] dark:bg-[var(--bg)] text-[#202B38] dark:text-[var(--text)]"
      id="all-orders-view"
    >
      {/* Page Header */}
      <div className="flex items-start justify-between gap-3.5 flex-wrap pb-0.5">
        <div>
          <h1 className="text-[19px] font-semibold tracking-[-0.025em] text-[#202B38] dark:text-[var(--text)] leading-tight">
            All Sales &amp; Orders
          </h1>
          <p className="text-[11.5px] font-normal text-[#667085] dark:text-[var(--text-secondary)] mt-1">
            Complete historical sales ledger across Walk-in POS, Messenger, Website, WhatsApp and other sales channels.
          </p>
        </div>

        <div className="flex items-center gap-[7px] flex-wrap">
          {canViewFinancials && (
            <div className="inline-flex p-[3px] rounded-[8px] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] border border-[#E4E8EE] dark:border-[var(--border)]">
              <button
                type="button"
                onClick={() => {
                  hasUserToggledViewRef.current = true;
                  setViewMode('operational');
                }}
                className={`px-[9px] py-[6px] rounded-[6px] text-[11px] transition-colors cursor-pointer ${
                  effectiveViewMode === 'operational'
                    ? 'bg-[#193653] text-white font-semibold dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)]'
                    : 'text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] dark:hover:text-[var(--text)]'
                }`}
              >
                Operational View
              </button>
              <button
                type="button"
                onClick={() => {
                  hasUserToggledViewRef.current = true;
                  setViewMode('financial');
                }}
                className={`px-[9px] py-[6px] rounded-[6px] text-[11px] transition-colors cursor-pointer flex items-center gap-1 ${
                  effectiveViewMode === 'financial'
                    ? 'bg-[#193653] text-white font-semibold dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)]'
                    : 'text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] dark:hover:text-[var(--text)]'
                }`}
              >
                <DollarSign className="w-3 h-3" />
                <span>Financial View (Owner)</span>
              </button>
            </div>
          )}

          <div className="border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] rounded-[7px] px-[10px] py-[7px] text-[#344054] dark:text-[var(--text)] text-[11.5px] font-medium font-num whitespace-nowrap">
            {serverTotal} Orders
          </div>

          <button
            type="button"
            onClick={() => handleExportCsv()}
            className="border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded-[7px] px-[10px] py-[7px] text-[#344054] dark:text-[var(--text)] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            title="Export visible orders to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#667085]" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddSaleModalOpen(true)}
            className="border border-[#193653] bg-[#193653] hover:bg-[#244A6D] dark:bg-[var(--accent)] dark:border-[var(--accent)] dark:text-[var(--accent-contrast)] text-white rounded-[7px] px-[10px] py-[7px] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Sale</span>
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {toastSuccess && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#EAF6EF] dark:bg-emerald-500/10 border border-[#CBEBD8] dark:border-emerald-500/25 text-[#16794B] dark:text-emerald-300 rounded-[8px] text-[11.5px] font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastSuccess}</span>
          </div>
          <button type="button" onClick={() => setToastSuccess(null)} className="p-0.5 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(toastError || fetchError) && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#FFF0EF] dark:bg-rose-500/10 border border-[#FAD5D3] dark:border-rose-500/25 text-[#AD3535] dark:text-rose-300 rounded-[8px] text-[11.5px] font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{toastError || fetchError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setToastError(null);
              setPageRefreshKey((v) => v + 1);
            }}
            className="px-2.5 py-1 rounded bg-[#AD3535] text-white text-[11px] hover:opacity-90 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Owner-Only Financial Summary KPI Strip (5 cards matching prototype) */}
      {canViewFinancials && effectiveViewMode === 'financial' && financialSummaryTotals && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] px-[11px] py-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <div className="text-[9px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] tracking-[0.02em]">
              Recognized Sales (Filtered)
            </div>
            <div className="text-[15px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-[3px]">
              {formatMoney(financialSummaryTotals.revenue)}
            </div>
          </div>
          <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] px-[11px] py-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <div className="text-[9px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] tracking-[0.02em]">
              Product COGS
            </div>
            <div className="text-[15px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-[3px]">
              {formatMoney(financialSummaryTotals.cogs)}
            </div>
          </div>
          <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] px-[11px] py-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <div className="text-[9px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] tracking-[0.02em]">
              Confirmed Courier Cost
            </div>
            <div className="text-[15px] font-bold text-[#946200] dark:text-amber-400 font-num mt-[3px]">
              {formatMoney(financialSummaryTotals.courierActual)}
            </div>
          </div>
          <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] px-[11px] py-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <div className="text-[9px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] tracking-[0.02em]">
              Pending Courier Fees
            </div>
            <div className="text-[15px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-[3px]">
              {financialSummaryTotals.pendingCourierCount} records
            </div>
          </div>
          <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] px-[11px] py-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <div className="text-[9px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] tracking-[0.02em]">
              Net Contribution
            </div>
            <div
              className={`text-[15px] font-bold font-num mt-[3px] ${
                financialSummaryTotals.netProfit >= 0
                  ? 'text-[#16794B] dark:text-emerald-400'
                  : 'text-[#AD3535] dark:text-rose-400'
              }`}
            >
              {formatMoney(financialSummaryTotals.netProfit)}
            </div>
          </div>
        </div>
      )}

      {/* Status Tabs: ONLY All Time, Delivered, Cancelled, RTO */}
      <div className="flex items-center gap-[6px] overflow-x-auto pb-0.5 scrollbar-thin">
        {(
          [
            { id: 'all', label: 'All Time', count: counts.all },
            { id: 'delivered', label: 'Delivered', count: counts.delivered },
            { id: 'cancelled', label: 'Cancelled', count: counts.cancelled },
            { id: 'rto', label: 'RTO', count: counts.rto },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setCurrentPage(1);
            }}
            className={`flex-none border rounded-[7px] px-[10px] py-[7px] text-[11.5px] font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[#193653] border-[#193653] text-white dark:bg-[var(--accent)] dark:border-[var(--accent)] dark:text-[var(--accent-contrast)]'
                : 'bg-[#FFFFFF] border-[#E4E8EE] text-[#536273] hover:bg-[#F8FAFC] dark:bg-[var(--surface)] dark:border-[var(--border)] dark:text-[var(--text-secondary)] dark:hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span>{tab.label}</span>
            <strong
              className={`text-[10.5px] font-num rounded-[5px] px-[5px] py-[2px] leading-none ${
                activeTab === tab.id
                  ? 'bg-white/20 text-white'
                  : 'bg-[#F0F2F5] text-[#667085] dark:bg-[var(--surface-sunken)] dark:text-[var(--text-muted)]'
              }`}
            >
              {tab.count}
            </strong>
          </button>
        ))}
      </div>

      {/* Collapsible Advanced Filter Card */}
      <section className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-visible">
        <div
          onClick={() => setFiltersOpen((prev) => !prev)}
          className="h-[39px] px-3 flex items-center justify-between cursor-pointer select-none"
        >
          <button
            type="button"
            className="inline-flex items-center gap-2 text-[11.5px] font-semibold text-[#344054] dark:text-[var(--text)] cursor-pointer"
          >
            <span className="h-[19px] w-[19px] rounded-[5px] bg-[#EDF3F7] dark:bg-[var(--surface-sunken)] text-[#193653] dark:text-[var(--accent)] grid place-items-center">
              <Filter className="w-2.5 h-2.5" />
            </span>
            <span>Filters</span>
            <span className="text-[10.5px] font-normal text-[#7B8794] dark:text-[var(--text-muted)]">
              {activeFilterCount > 0 ? `${activeFilterCount} active` : 'All records'}
            </span>
          </button>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#667085] transition-transform duration-150 ${
              filtersOpen ? 'rotate-180' : ''
            }`}
          />
        </div>

        {filtersOpen && (
          <div className="border-t border-[#EEF1F5] dark:border-[var(--border)] p-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-2.5">
            <div className="min-w-0">
              <label
                htmlFor="filter-location"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Business Location
              </label>
              <select
                id="filter-location"
                value={locationFilter}
                onChange={(e) => {
                  setLocationFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="">All locations</option>
                <option value="showroom">Showroom / Retail</option>
                <option value="wh_main">Main Warehouse</option>
                <option value="online">Online</option>
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-date-from"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Date From
              </label>
              <input
                id="filter-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] font-num text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-date-to"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Date To
              </label>
              <input
                id="filter-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] font-num text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-channel"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Sales Channel
              </label>
              <select
                id="filter-channel"
                value={channelFilter}
                onChange={(e) => {
                  setChannelFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All channels</option>
                {(Object.keys(SALES_CHANNEL_LABELS) as OrderChannel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {SALES_CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-customer"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Customer
              </label>
              <input
                id="filter-customer"
                type="text"
                value={customerQueryFilter}
                onChange={(e) => {
                  setCustomerQueryFilter(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Name or phone number"
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-order-status"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Order Status
              </label>
              <select
                id="filter-order-status"
                value={orderStatusFilter}
                onChange={(e) => {
                  setOrderStatusFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All statuses</option>
                <option value="confirmed">Confirmed</option>
                <option value="packed">Packed</option>
                <option value="dispatched">Dispatched</option>
                <option value="delivered">Delivered</option>
                <option value="cancelled">Cancelled</option>
                <option value="rto">RTO</option>
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-payment-status"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Payment Status
              </label>
              <select
                id="filter-payment-status"
                value={paymentStatusFilter}
                onChange={(e) => {
                  setPaymentStatusFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All payment statuses</option>
                {PAYMENT_STATUS_OPTIONS.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-payment-method"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Payment Method
              </label>
              <select
                id="filter-payment-method"
                value={paymentMethodFilter}
                onChange={(e) => {
                  setPaymentMethodFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All methods</option>
                {PAYMENT_METHOD_OPTIONS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-courier"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Courier / Fulfillment
              </label>
              <select
                id="filter-courier"
                value={fulfillmentFilter}
                onChange={(e) => {
                  setFulfillmentFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All methods</option>
                <option value="steadfast">Steadfast</option>
                <option value="courier:pathao">Pathao</option>
                <option value="courier:carrybee">CarryBee</option>
                <option value="in_house">In-house Delivery</option>
                <option value="self_pickup">Self Pickup</option>
                <option value="instant_delivery">Instant Local Rider</option>
                <option value="n_a_walk_in">Walk-in Pickup</option>
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-created-by"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Created By
              </label>
              <select
                id="filter-created-by"
                value={createdByFilter}
                onChange={(e) => {
                  setCreatedByFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="">All employees</option>
                {employeeOptions.map((emp) => (
                  <option key={emp.value} value={emp.value}>
                    {emp.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="filter-profile"
                className="block text-[10.5px] font-semibold text-[#475467] dark:text-[var(--text-secondary)] mb-1"
              >
                Customer Reliability
              </label>
              <select
                id="filter-profile"
                value={customerTierFilter}
                onChange={(e) => {
                  setCustomerTierFilter(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-[31px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[6px] px-2 text-[11px] text-[#344054] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
              >
                <option value="all">All profiles</option>
                <option value="Reliable">Reliable</option>
                <option value="Review">Review</option>
                <option value="High Risk">High Risk</option>
                <option value="Unrated">Unrated</option>
                <option value="VIP">Tier: VIP</option>
                <option value="Regular">Tier: Regular</option>
                <option value="Returning">Tier: Returning</option>
                <option value="New">Tier: New</option>
              </select>
            </div>

            <div className="col-span-full flex items-center justify-between pt-0.5">
              <span className="text-[10.5px] text-[#7B8794] dark:text-[var(--text-muted)]">
                Changes apply immediately. No Apply button.
              </span>
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="text-[11px] font-semibold text-[#193653] dark:text-[var(--accent)] hover:underline cursor-pointer px-1 py-1"
              >
                Clear all filters
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Toolbar */}
      <section className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] px-[10px] py-[8px] min-h-[47px] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-[6px] flex-wrap">
          <span className="text-[10.8px] text-[#667085] dark:text-[var(--text-secondary)] mr-0.5 whitespace-nowrap font-num">
            Showing {pageStart}–{pageEnd} of {displayTotalCount}
          </span>

          <button
            type="button"
            onClick={() => {
              refreshAll();
              setPageRefreshKey((v) => v + 1);
            }}
            className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            title="Refresh Orders"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingOrders ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={toggleSelectMode}
            className={`h-[30px] border rounded-[6px] px-[9px] text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              selectMode
                ? 'bg-[#193653] border-[#193653] text-white dark:bg-[var(--accent)] dark:border-[var(--accent)] dark:text-[var(--accent-contrast)]'
                : 'border-[#9AABBA] text-[#193653] bg-[#F3F6F9] hover:bg-[#E9EFF5] dark:bg-[var(--surface-sunken)] dark:border-[var(--border)] dark:text-[var(--text)]'
            }`}
          >
            <CheckSquare className="w-3 h-3" />
            <span>{selectMode ? 'Selection Mode' : 'Select'}</span>
          </button>

          {/* Contextual Bulk Selection Bar */}
          {selectedOrderIds.length > 0 && (
            <div className="flex items-center gap-[6px] flex-wrap pl-1">
              <span className="text-[10.8px] text-[#193653] dark:text-[var(--accent)] font-semibold px-1 font-num">
                {selectedOrderIds.length} selected
                {hasCrossPageSelection ? ` (${currentPageSelectedCount} on page)` : ''}
              </span>

              {bulkTargetCounts.book > 0 && (
                <button
                  type="button"
                  onClick={handleBulkBook}
                  disabled={isProcessingBulk}
                  className="h-[30px] border border-[#193653] bg-[#193653] text-white rounded-[6px] px-[9px] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3 h-3" />
                  <span>{isProcessingBulk ? 'Booking...' : `Book Steadfast (${bulkTargetCounts.book})`}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleBulkPrintInvoices}
                className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                <span>Print Invoices</span>
              </button>

              <button
                type="button"
                onClick={handleBulkPrintPackingSlips}
                className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3 h-3" />
                <span>Packing Slips</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleExportCsv(
                    selectedOrdersList,
                    `mirage-selected-orders-${new Date().toISOString().slice(0, 10)}.csv`
                  )
                }
                className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Export Selected</span>
              </button>

              <button
                type="button"
                onClick={cancelSelectionMode}
                className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text)] inline-flex items-center cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Columns Visibility Control */}
          <div className="relative" ref={columnsPopoverRef}>
            <button
              type="button"
              onClick={() => setShowColumnsPopover((prev) => !prev)}
              className="h-[30px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded-[6px] px-[9px] text-[11px] text-[#475467] dark:text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              title="Show or hide table columns"
            >
              <Columns3 className="w-3 h-3" />
              <span>Columns</span>
              {hiddenColumnsCount > 0 && (
                <span className="px-1 rounded bg-[#F0F2F5] text-[#344054] text-[10px] font-num">
                  {OPERATIONAL_COLUMNS.length - hiddenColumnsCount}/{OPERATIONAL_COLUMNS.length}
                </span>
              )}
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {showColumnsPopover && (
              <div className="absolute left-0 top-[34px] z-40 bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] shadow-[0_8px_28px_rgba(16,24,40,0.13)] p-[9px] w-[210px] max-w-[calc(100vw-2rem)]">
                <div className="flex items-center justify-between px-1 mb-1.5 pb-1 border-b border-[#EEF1F5] dark:border-[var(--border)]">
                  <h4 className="text-[11.5px] font-semibold text-[#202B38] dark:text-[var(--text)] m-0">
                    Visible columns
                  </h4>
                  <button
                    type="button"
                    onClick={() => setVisibleColumns(DEFAULT_VISIBLE_COLUMNS)}
                    className="text-[10.5px] font-semibold text-[#193653] dark:text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {OPERATIONAL_COLUMNS.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-[7px] px-1 py-[5px] text-[10.8px] text-[#475467] dark:text-[var(--text-secondary)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(visibleColumns[col.key])}
                        disabled={col.key === 'invoice'}
                        onChange={(e) =>
                          setVisibleColumns((prev) => ({
                            ...prev,
                            [col.key]: e.target.checked,
                          }))
                        }
                        className="w-3.5 h-3.5 accent-[#193653] cursor-pointer"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-auto sm:ml-auto">
          <Search className="w-3.5 h-3.5 text-[#8B96A4] absolute left-[9px] top-[8px] pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search invoice, customer, phone, consignment..."
            className="h-[30px] w-full sm:w-[250px] border border-[#D8DEE7] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface-sunken)] rounded-[7px] pl-[27px] pr-[9px] text-[11px] text-[#202B38] dark:text-[var(--text)] outline-none focus:border-[#8AA0B7]"
          />
        </div>
      </section>

      {/* Operational / Owner Financial Table Card */}
      <section className="dense-table-container bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[10px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
        <div className="dense-table-scroll overflow-x-auto overflow-y-auto max-h-[72vh] w-full">
          <table
            className="w-full min-w-[1270px] table-fixed border-separate border-spacing-0 text-left"
            style={totalTableMinWidth > 1270 ? { minWidth: `${totalTableMinWidth}px` } : undefined}
          >
            <colgroup>
              {selectMode && <col style={{ width: `${SELECTION_COL_WIDTH}px` }} />}
              {activeTableColumns.map((col) => (
                <col key={col.key} style={{ width: `${col.width}px` }} />
              ))}
            </colgroup>

            <thead>
              <tr className="h-[39px] bg-[#F8FAFC] dark:bg-[var(--surface-sunken)]">
                {selectMode && (
                  <th
                    scope="col"
                    className="sticky top-0 md:left-0 z-30 bg-[#F8FAFC] dark:bg-[var(--surface-sunken)] border-b border-r border-[#EDF0F4] dark:border-[var(--border)] text-center px-1"
                  >
                    <input
                      type="checkbox"
                      onChange={handleSelectAllPage}
                      checked={allCurrentPageSelected}
                      disabled={displayedOrders.length === 0}
                      className="w-[13px] h-[13px] accent-[#193653] cursor-pointer"
                      title="Select all on this page"
                    />
                  </th>
                )}

                {activeTableColumns.map((col) => {
                  const isSticky = Boolean(col.stickyLeft);
                  const stickyOffset = isSticky ? stickyLeftOffsets[col.key] ?? 0 : undefined;
                  const isLastSticky = col.key === lastStickyKey;

                  const colSortKey: 'invoice' | 'date' | 'paid' | 'cod' | null =
                    col.key === 'invoice'
                      ? 'invoice'
                      : col.key === 'date'
                      ? 'date'
                      : col.key === 'payment_summary'
                      ? 'paid'
                      : col.key === 'cod'
                      ? 'cod'
                      : null;

                  const isActiveSort = colSortKey !== null && sortBy === colSortKey;

                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={`sticky top-0 ${
                        isSticky ? 'z-30 max-md:!left-auto' : 'z-20'
                      } bg-[#F8FAFC] dark:bg-[var(--surface-sunken)] px-[7px] py-[8px] h-[39px] border-b border-[#DFE5EC] dark:border-[var(--border)] ${
                        col.key !== 'quick_actions'
                          ? 'border-r border-[#EDF0F4] dark:border-[var(--border)]'
                          : ''
                      } text-[9.5px] font-semibold uppercase tracking-[0.02em] leading-[1.15] text-[#667085] dark:text-[var(--text-secondary)] whitespace-normal select-none ${alignClass(
                        col.align
                      )} ${
                        isLastSticky ? 'md:shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]' : ''
                      }`}
                      style={isSticky ? { left: `${stickyOffset}px` } : undefined}
                    >
                      {colSortKey ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(colSortKey)}
                          className={`inline-flex items-center gap-1 hover:text-[#202B38] dark:hover:text-[var(--text)] cursor-pointer text-[9.5px] font-semibold uppercase tracking-[0.02em] ${
                            col.align === 'right' ? 'flex-row-reverse ml-auto' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          <span
                            className={`text-[10px] ${
                              isActiveSort ? 'text-[#193653] dark:text-[var(--accent)]' : 'text-[#A1AAB6]'
                            }`}
                          >
                            {isActiveSort ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                          </span>
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {displayedOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeTableColumns.length + (selectMode ? 1 : 0)}
                    className="p-10 text-center text-[11.5px] text-[#667085] dark:text-[var(--text-secondary)]"
                  >
                    No orders match the selected filters.
                  </td>
                </tr>
              ) : (
                displayedOrders.map((order) => {
                  const isSelected = selectedOrderIds.includes(order.id);
                  const { primary: datePrimary, secondary: timeSecondary } = formatTwoLineDate(
                    order.created_at
                  );
                  const addressInfo = getOrderAddressDisplay(order);
                  const channelLabel = getSalesChannelLabel(order.channel, order.channel_source);
                  const statusCfg = ORDER_STATUS_DISPLAY[order.status] || {
                    label: order.status,
                    badgeClass:
                      'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300',
                  };
                  const items = order.items || [];
                  const totalQty = items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
                  const itemsTooltip =
                    items.length > 0
                      ? items.map((it) => `${it.product_name} ×${it.quantity}`).join(', ')
                      : 'No items';

                  const paySummary = computeOrderPaymentSummary(order, customerReturns);
                  const payStatusLabel = formatPaymentStatusDisplay(paySummary.paymentStatus);
                  const payStatusTone =
                    paySummary.paymentStatus === 'Paid'
                      ? 'bg-[#EAF6EF] text-[#16794B] border-[#CBEBD8] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : paySummary.paymentStatus === 'Due'
                      ? 'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      : paySummary.paymentStatus === 'Refunded'
                      ? 'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      : 'bg-[#FFF5DF] text-[#946200] border-[#F6DFB0] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';

                  const paidMethodText = hasCompletedPayment(order) ? paySummary.paymentMethod : '—';
                  const paidMethodTooltip =
                    paySummary.paymentMethod === 'Multiple'
                      ? getPaymentMethodBreakdownTooltip(order)
                      : paidMethodText === '—'
                      ? 'Pending collection / COD'
                      : paySummary.paymentMethod;

                  const booking = bookingsByOrderId.get(order.id);
                  const isCourier = isCourierFulfillmentOrder(order, Boolean(booking));
                  const courierName = formatCourierProviderName(order);
                  const consignmentRef = isCourier
                    ? order.courier_tracking_code ||
                      booking?.consignment_no ||
                      booking?.booking_id ||
                      order.parcel_id ||
                      ''
                    : '';

                  const rawCod = Number(
                    order.courier_cod_amount ?? booking?.cod_amount ?? paySummary.dueAmount
                  );
                  const hasCodDue = isCourier && order.status !== 'cancelled' && rawCod > 0;

                  const matchedCustomer = customerMatchByOrderId.get(order.id);
                  const profileEligible = isEligibleCustomerProfile(order, matchedCustomer);

                  const rfm = rfmByOrderId.get(order.id);
                  const relStatus = rfm?.reliability_status || 'Unrated';
                  const relationshipTier = rfm?.relationship_tier || 'New';
                  const rfmScore = rfm?.total_score ?? 0;

                  const reliabilityBadgeClass =
                    relStatus === 'Reliable'
                      ? 'bg-[#EAF6EF] text-[#16794B] border-[#CBEBD8] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : relStatus === 'Review'
                      ? 'bg-[#FFF5DF] text-[#946200] border-[#F6DFB0] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      : relStatus === 'High Risk'
                      ? 'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      : 'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

                  const creatorRole = userRoleLookup.get(order.created_by);
                  const creatorTooltip = creatorRole
                    ? `${order.created_by_name} (${creatorRole})`
                    : order.created_by_name || 'System';

                  const isBooked = isOrderBooked(order);
                  const canDeliverDirect =
                    ['confirmed', 'packed'].includes(order.status) &&
                    (order.fulfillment_method === 'in_house' ||
                      order.fulfillment_method === 'self_pickup' ||
                      order.fulfillment_method === 'instant_delivery');
                  const canBookSteadfast =
                    ['confirmed', 'packed'].includes(order.status) &&
                    (!order.fulfillment_method || order.fulfillment_method === 'steadfast') &&
                    (!order.courier_provider || order.courier_provider === 'steadfast') &&
                    !isBooked;

                  const financialMetrics =
                    canViewFinancials && effectiveViewMode === 'financial'
                      ? order.financial_summary ||
                        computeOrderFinancialMetrics(order, booking, customerReturns)
                      : null;

                  const stickyRowBg = isSelected
                    ? 'bg-[#EDF3F7] dark:bg-[var(--surface-hover)]'
                    : 'bg-[#FFFFFF] dark:bg-[var(--surface)] group-hover:bg-[#FAFBFD] dark:group-hover:bg-[var(--surface-hover)]';

                  const cellBaseClass =
                    'h-[66px] px-[7px] py-[7px] border-b border-[#EDF0F4] dark:border-[var(--border)] align-middle text-[10.8px] text-[#344054] dark:text-[var(--text)]';

                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className={`group cursor-pointer h-[66px] transition-colors ${
                        isSelected
                          ? 'bg-[#EDF3F7] dark:bg-[var(--surface-hover)]'
                          : 'bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#FAFBFD] dark:hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {selectMode && (
                        <td
                          className={`${cellBaseClass} md:sticky md:left-0 z-10 text-center px-1 ${stickyRowBg}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleSelectOne(order)}
                            className="w-[13px] h-[13px] accent-[#193653] cursor-pointer"
                          />
                        </td>
                      )}

                      {/* 1. Invoice No. */}
                      {visibleColumns.invoice && (
                        <td
                          className={`${cellBaseClass} md:sticky z-10 ${stickyRowBg} ${
                            lastStickyKey === 'invoice'
                              ? 'border-r border-[#EDF0F4] dark:border-[var(--border)] md:shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]'
                              : ''
                          }`}
                          style={{ left: `${stickyLeftOffsets.invoice ?? 0}px` }}
                        >
                          <div className="min-w-0">
                            <span
                              title={order.invoice_number}
                              className="text-[11.5px] font-bold font-num text-[#193653] dark:text-[var(--accent)] hover:underline whitespace-nowrap"
                            >
                              {shortInvoiceRef(order.invoice_number)}
                            </span>
                            {order.order_type === 'merchant_fulfillment' && (
                              <div>
                                <span className="inline-flex items-center gap-0.5 mt-0.5 px-1 py-[1px] rounded text-[9px] font-semibold bg-[#F0F2F5] text-[#536273] border border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                                  <Building2 className="w-2.5 h-2.5" />
                                  Dropship
                                </span>
                              </div>
                            )}
                          </div>
                        </td>
                      )}

                      {/* 2. Date */}
                      {visibleColumns.date && (
                        <td
                          className={`${cellBaseClass} md:sticky z-10 ${stickyRowBg} ${
                            lastStickyKey === 'date'
                              ? 'border-r border-[#EDF0F4] dark:border-[var(--border)] md:shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]'
                              : ''
                          }`}
                          style={{ left: `${stickyLeftOffsets.date ?? 0}px` }}
                        >
                          <div className="text-[10.8px] font-medium text-[#344054] dark:text-[var(--text)] font-num leading-tight whitespace-nowrap">
                            {datePrimary}
                          </div>
                          <span className="block text-[10px] font-normal text-[#84909E] dark:text-[var(--text-muted)] font-num mt-0.5 whitespace-nowrap">
                            {timeSecondary}
                          </span>
                        </td>
                      )}

                      {/* 3. Customer & Address */}
                      {visibleColumns.customer && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          onClick={(e) => {
                            if (profileEligible) {
                              e.stopPropagation();
                              setRfmDrawerOrder(order);
                            }
                          }}
                        >
                          <div className="min-w-0">
                            <div
                              className={`text-[10.8px] font-semibold leading-tight truncate ${
                                profileEligible
                                  ? 'text-[#273444] dark:text-[var(--text)] hover:text-[#193653] hover:underline cursor-pointer'
                                  : 'text-[#273444] dark:text-[var(--text)]'
                              }`}
                              title={
                                profileEligible
                                  ? 'Open customer profile'
                                  : 'Anonymous walk-in customer'
                              }
                            >
                              {order.customer_name}
                            </div>
                            <div className="text-[9.8px] text-[#7B8794] dark:text-[var(--text-muted)] font-num truncate mt-0.5 leading-tight">
                              {order.customer_phone || '—'}
                            </div>
                            <div
                              className="text-[9.8px] text-[#7B8794] dark:text-[var(--text-muted)] truncate mt-0.5 leading-tight"
                              title={addressInfo.text}
                            >
                              {addressInfo.text}
                            </div>
                          </div>
                        </td>
                      )}

                      {/* 4. Sales Channel */}
                      {visibleColumns.channel && (
                        <td
                          className={`${cellBaseClass} text-center`}
                          title={
                            order.channel_source ? `${channelLabel} (${order.channel_source})` : channelLabel
                          }
                        >
                          <span className="font-medium text-[#475467] dark:text-[var(--text-secondary)] whitespace-nowrap">
                            {channelLabel}
                          </span>
                        </td>
                      )}

                      {/* 5. Order Status */}
                      {visibleColumns.status && (
                        <td className={`${cellBaseClass} text-center`}>
                          <span
                            className={`inline-flex items-center justify-center rounded-[5px] px-[6px] py-[3px] text-[9.8px] font-semibold border whitespace-nowrap ${statusCfg.badgeClass}`}
                          >
                            {statusCfg.label}
                          </span>
                        </td>
                      )}

                      {/* 6. Items */}
                      {visibleColumns.items && (
                        <td
                          className={`${cellBaseClass} text-center relative overflow-visible`}
                          title={itemsTooltip}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenItemsBreakdownOrderId((prev) =>
                              prev === order.id ? null : order.id
                            );
                          }}
                        >
                          <button
                            type="button"
                            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-[5px] text-[10.8px] font-semibold font-num text-[#344054] dark:text-[var(--text)] hover:bg-[#F0F2F5] dark:hover:bg-[var(--surface-sunken)] cursor-pointer whitespace-nowrap"
                          >
                            {totalQty} {totalQty === 1 ? 'Item' : 'Items'}
                          </button>

                          {openItemsBreakdownOrderId === order.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute left-1/2 -translate-x-1/2 top-full mt-1 z-50 w-72 max-w-[calc(100vw-2rem)] bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] shadow-[0_8px_28px_rgba(16,24,40,0.13)] p-2.5 text-left"
                            >
                              <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#EEF1F5] dark:border-[var(--border)]">
                                <span className="text-[10.5px] font-semibold uppercase text-[#475467] dark:text-[var(--text-secondary)]">
                                  Items Breakdown ({totalQty})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOpenItemsBreakdownOrderId(null)}
                                  className="text-[#667085] hover:text-[#202B38] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {items.length === 0 ? (
                                <div className="text-[11px] text-[#667085] py-1">No line items recorded.</div>
                              ) : (
                                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                  {items.map((it, idx) => (
                                    <div
                                      key={it.id || `${it.product_id}_${idx}`}
                                      className="flex items-start justify-between gap-2 text-[11px] leading-snug"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-medium text-[#202B38] dark:text-[var(--text)] truncate">
                                          {it.product_name}
                                        </div>
                                        <div className="text-[#667085] dark:text-[var(--text-muted)] font-num text-[10px]">
                                          {it.sku}
                                        </div>
                                      </div>
                                      <div className="shrink-0 font-num text-right text-[#202B38] dark:text-[var(--text)]">
                                        <div>×{it.quantity}</div>
                                        <div className="text-[#667085] text-[10px]">
                                          ৳{Number(it.unit_price || 0).toLocaleString()}
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      )}

                      {/* 7. Payment Status */}
                      {visibleColumns.payment_status && (
                        <td className={`${cellBaseClass} text-center`}>
                          <span
                            className={`inline-flex items-center justify-center rounded-[5px] px-[6px] py-[3px] text-[9.8px] font-semibold border whitespace-nowrap ${payStatusTone}`}
                          >
                            {payStatusLabel}
                          </span>
                        </td>
                      )}

                      {/* 8. Payment Method */}
                      {visibleColumns.payment_method && (
                        <td className={`${cellBaseClass} text-left`} title={paidMethodTooltip}>
                          <span className="text-[10.8px] font-medium text-[#344054] dark:text-[var(--text)] whitespace-nowrap">
                            {paidMethodText}
                          </span>
                        </td>
                      )}

                      {/* 9. Payment Summary (Paid & Due stacked vertically) */}
                      {visibleColumns.payment_summary && (
                        <td className={`${cellBaseClass} text-right font-num`}>
                          <div className="text-[10.8px] font-semibold text-[#263546] dark:text-[var(--text)] leading-tight whitespace-nowrap">
                            Paid: ৳{Math.round(paySummary.received).toLocaleString()}
                          </div>
                          <div
                            className={`text-[9.8px] leading-tight mt-0.5 whitespace-nowrap ${
                              paySummary.dueAmount > 0.01
                                ? 'text-[#AD3535] dark:text-rose-400 font-semibold'
                                : 'text-[#84909E] dark:text-[var(--text-muted)] font-normal'
                            }`}
                          >
                            Due: ৳{Math.round(paySummary.dueAmount).toLocaleString()}
                          </div>
                        </td>
                      )}

                      {/* 10. COD */}
                      {visibleColumns.cod && (
                        <td
                          className={`${cellBaseClass} text-right font-num`}
                          title={
                            !isCourier
                              ? 'COD not applicable for non-courier fulfillment'
                              : hasCodDue
                              ? `Courier COD to collect: ৳${Math.round(rawCod).toLocaleString()}`
                              : 'Prepaid / No COD collection required'
                          }
                        >
                          {hasCodDue ? (
                            <span className="text-[10.8px] font-semibold text-[#263546] dark:text-[var(--text)] whitespace-nowrap">
                              ৳{Math.round(rawCod).toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-[10.8px] text-[#84909E] dark:text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      )}

                      {/* 11. Consignment */}
                      {visibleColumns.consignment && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          onClick={(e) => {
                            if (isCourier) e.stopPropagation();
                          }}
                        >
                          {isCourier ? (
                            <div className="min-w-0">
                              <div className="text-[10.8px] font-semibold text-[#202B38] dark:text-[var(--text)] flex items-center gap-1 leading-tight">
                                <Truck className="w-3 h-3 text-[#667085] shrink-0" />
                                <span className="truncate">{courierName}</span>
                              </div>
                              {consignmentRef ? (
                                <div className="flex items-center gap-1 mt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOrder(order)}
                                    className="text-[10px] font-num font-medium text-[#193653] dark:text-[var(--accent)] hover:underline truncate cursor-pointer text-left"
                                    title={`Open shipment & tracking details (${consignmentRef})`}
                                  >
                                    {consignmentRef}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(consignmentRef);
                                      showToast(`Consignment ${consignmentRef} copied.`);
                                    }}
                                    className="p-0.5 text-[#667085] hover:text-[#193653] cursor-pointer shrink-0"
                                    title="Copy consignment reference"
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="block text-[10px] text-[#84909E] dark:text-[var(--text-muted)] mt-0.5 leading-tight">
                                  Not booked
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10.8px] text-[#84909E] dark:text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      )}

                      {/* 12. Customer Profile (Relationship / RFM Score / Reliability stacked vertically) */}
                      {visibleColumns.customer_profile && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          onClick={(e) => {
                            if (profileEligible) {
                              e.stopPropagation();
                              setRfmDrawerOrder(order);
                            }
                          }}
                        >
                          {profileEligible ? (
                            <button
                              type="button"
                              className="flex flex-col items-start gap-[2px] leading-[1.1] text-left cursor-pointer group/rfm max-w-full"
                              title="Open Customer Profile & RFM Breakdown"
                            >
                              <span
                                className={`text-[10px] font-semibold whitespace-nowrap group-hover/rfm:underline ${
                                  relationshipTier === 'VIP'
                                    ? 'text-[#193653] dark:text-[var(--accent)]'
                                    : 'text-[#344054] dark:text-[var(--text)]'
                                }`}
                              >
                                {relationshipTier}
                              </span>
                              <span className="text-[9.8px] font-num text-[#667085] dark:text-[var(--text-secondary)] whitespace-nowrap">
                                {rfmScore}/100
                              </span>
                              <span
                                className={`inline-flex items-center justify-center rounded-[5px] px-[5px] py-[2px] text-[9.5px] font-semibold border whitespace-nowrap ${reliabilityBadgeClass}`}
                              >
                                {relStatus}
                              </span>
                            </button>
                          ) : (
                            <div
                              className="flex flex-col items-start gap-[2px] leading-[1.1] text-left"
                              title="Anonymous walk-in customer"
                            >
                              <span className="text-[10px] font-semibold text-[#344054] dark:text-[var(--text)] whitespace-nowrap">
                                {relationshipTier}
                              </span>
                              <span className="text-[9.8px] font-num text-[#667085] dark:text-[var(--text-secondary)] whitespace-nowrap">
                                {rfmScore}/100
                              </span>
                              <span
                                className={`inline-flex items-center justify-center rounded-[5px] px-[5px] py-[2px] text-[9.5px] font-semibold border whitespace-nowrap ${reliabilityBadgeClass}`}
                              >
                                {relStatus}
                              </span>
                            </div>
                          )}
                        </td>
                      )}

                      {/* 13. Created By */}
                      {visibleColumns.created_by && (
                        <td className={`${cellBaseClass} text-left`} title={creatorTooltip}>
                          <div className="text-[10.5px] font-medium text-[#344054] dark:text-[var(--text)] truncate leading-tight">
                            {order.created_by_name || 'System'}
                          </div>
                        </td>
                      )}

                      {/* OWNER-ONLY ADDITIONAL FINANCIAL COLUMNS (when Financial View is active) */}
                      {financialMetrics && (
                        <>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] font-semibold text-[#202B38] dark:text-[var(--text)]`}>
                            {formatMoney(financialMetrics.product_sales)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] text-[#667085] dark:text-[var(--text-secondary)]`}>
                            {formatMoney(financialMetrics.product_cost_cogs)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] text-[#344054] dark:text-[var(--text)]`}>
                            {formatMoney(financialMetrics.delivery_income)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px]`}>
                            {financialMetrics.courier_fee_confirmed &&
                            financialMetrics.actual_courier_charge !== null ? (
                              <span className="font-medium text-[#202B38] dark:text-[var(--text)]">
                                {formatMoney(financialMetrics.actual_courier_charge)}
                              </span>
                            ) : isCourier ? (
                              <span
                                className="inline-flex items-center px-1.5 py-[2px] rounded-[5px] text-[9.5px] font-semibold bg-[#FFF5DF] text-[#946200] border border-[#F6DFB0] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                                title={`Estimated: ৳${Math.round(financialMetrics.estimated_courier_charge).toLocaleString()}`}
                              >
                                Est {formatMoney(financialMetrics.estimated_courier_charge)}
                              </span>
                            ) : (
                              <span className="text-[#84909E] dark:text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] text-[#344054] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_cod_fee !== null && financialMetrics.courier_cod_fee !== 0
                              ? formatMoney(financialMetrics.courier_cod_fee)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] text-[#344054] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_vat_fee !== null && financialMetrics.courier_vat_fee !== 0
                              ? formatMoney(financialMetrics.courier_vat_fee)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] text-[#344054] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_other_adjustments !== null &&
                            financialMetrics.courier_other_adjustments !== 0
                              ? formatMoney(financialMetrics.courier_other_adjustments)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] font-semibold text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.expected_net_payout !== null
                              ? formatMoney(financialMetrics.expected_net_payout)
                              : isCourier
                              ? 'Pending'
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] font-semibold text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.actual_payout_received !== null ? (
                              formatMoney(financialMetrics.actual_payout_received)
                            ) : financialMetrics.settlement_batch_number ? (
                              <span
                                className="text-[10px] text-[#946200] dark:text-amber-300"
                                title={`Batch ${financialMetrics.settlement_batch_number} variance: ৳${financialMetrics.settlement_batch_discrepancy ?? 0}`}
                              >
                                In Batch
                              </span>
                            ) : isCourier ? (
                              <span className="text-[10px] text-[#84909E] dark:text-[var(--text-muted)]">Pending</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px]`}>
                            {financialMetrics.settlement_variance !== null ? (
                              <span
                                className={`font-semibold ${
                                  financialMetrics.settlement_variance === 0
                                    ? 'text-[#16794B] dark:text-emerald-400'
                                    : financialMetrics.settlement_variance > 0
                                    ? 'text-[#245A8D] dark:text-blue-400'
                                    : 'text-[#AD3535] dark:text-rose-400'
                                }`}
                              >
                                {financialMetrics.settlement_variance > 0 ? '+' : ''}
                                {formatMoney(financialMetrics.settlement_variance)}
                              </span>
                            ) : financialMetrics.settlement_batch_discrepancy !== null &&
                              financialMetrics.settlement_batch_discrepancy !== undefined ? (
                              <span className="text-[10px] text-[#946200] dark:text-amber-300">
                                Batch {formatMoney(financialMetrics.settlement_batch_discrepancy)}
                              </span>
                            ) : (
                              <span className="text-[#84909E] dark:text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-center`}>
                            <span
                              className={`inline-flex items-center justify-center px-[6px] py-[3px] rounded-[5px] text-[9.8px] font-semibold border whitespace-nowrap ${
                                financialMetrics.settlement_status === 'Settled'
                                  ? 'bg-[#EAF6EF] text-[#16794B] border-[#CBEBD8] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                                  : financialMetrics.settlement_status === 'Discrepancy' ||
                                    financialMetrics.settlement_status === 'Cancelled'
                                  ? 'bg-[#FFF0EF] text-[#AD3535] border-[#FAD5D3] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                  : financialMetrics.settlement_status === 'Draft Batch'
                                  ? 'bg-[#FFF5DF] text-[#946200] border-[#F6DFB0] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                  : 'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {financialMetrics.settlement_status}
                            </span>
                          </td>
                          <td
                            className={`${cellBaseClass} text-right font-num text-[10.5px] font-bold ${
                              financialMetrics.net_contribution_profit >= 0
                                ? 'text-[#16794B] dark:text-emerald-400'
                                : 'text-[#AD3535] dark:text-rose-400'
                            }`}
                          >
                            {formatMoney(financialMetrics.net_contribution_profit)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[10.5px] font-medium text-[#344054] dark:text-[var(--text)]`}>
                            {financialMetrics.margin_percent.toFixed(1)}%
                          </td>
                        </>
                      )}

                      {/* Quick Actions Utility Column (3 compact buttons: View, Print, Overflow) */}
                      <td
                        className={`${cellBaseClass} text-center whitespace-nowrap relative overflow-visible`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="w-[22px] h-[23px] rounded-[5px] text-[#667085] hover:text-[#193653] hover:bg-[#EEF2F6] dark:hover:bg-[var(--surface-hover)] grid place-items-center cursor-pointer"
                            title="View Order Details & Payment"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (order.order_type === 'merchant_fulfillment') {
                                setMerchantStickerOrder(order);
                                setShowMerchantStickerModal(true);
                              } else {
                                setActiveInvoiceOrder(order);
                                setShowInvoiceModal(true);
                              }
                            }}
                            className="w-[22px] h-[23px] rounded-[5px] text-[#667085] hover:text-[#193653] hover:bg-[#EEF2F6] dark:hover:bg-[var(--surface-hover)] grid place-items-center cursor-pointer"
                            title={
                              order.order_type === 'merchant_fulfillment'
                                ? 'Print Merchant Sticker'
                                : 'Print Invoice'
                            }
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenActionsMenuOrderId((prev) =>
                                prev === order.id ? null : order.id
                              )
                            }
                            className="w-[22px] h-[23px] rounded-[5px] text-[#667085] hover:text-[#193653] hover:bg-[#EEF2F6] dark:hover:bg-[var(--surface-hover)] grid place-items-center cursor-pointer"
                            title="More actions"
                            aria-label={`More actions for ${order.invoice_number}`}
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {openActionsMenuOrderId === order.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-2 top-[52px] z-50 w-44 bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] shadow-[0_8px_28px_rgba(16,24,40,0.13)] py-1 text-left"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenActionsMenuOrderId(null);
                                setEditingOrder(order);
                                setShowEditModal(true);
                              }}
                              className="w-full px-3 py-1.5 text-[11px] text-[#344054] dark:text-[var(--text)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#667085]" />
                              <span>Edit Order</span>
                            </button>

                            {canBookSteadfast && (
                              <button
                                type="button"
                                disabled={bookingOrderIds.has(order.id) || isProcessingBulk}
                                onClick={(e) => {
                                  setOpenActionsMenuOrderId(null);
                                  handleBookSingle(e, order);
                                }}
                                className="w-full px-3 py-1.5 text-[11px] text-[#245A8D] dark:text-blue-300 hover:bg-[#EDF4FB] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>
                                  {bookingOrderIds.has(order.id) ? 'Booking...' : 'Book Steadfast'}
                                </span>
                              </button>
                            )}

                            {canDeliverDirect && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  setOpenActionsMenuOrderId(null);
                                  openDeliverModal(e, order);
                                }}
                                className="w-full px-3 py-1.5 text-[11px] text-[#16794B] dark:text-emerald-300 hover:bg-[#EAF6EF] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer"
                              >
                                <PackageCheck className="w-3.5 h-3.5" />
                                <span>Mark Delivered</span>
                              </button>
                            )}

                            {isBooked && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionsMenuOrderId(null);
                                  generateShippingLabelPdf(order, {
                                    business_name: settings?.company_name || 'Mirage Perfume Bangladesh',
                                    business_phone: settings?.phone || '',
                                  });
                                }}
                                className="w-full px-3 py-1.5 text-[11px] text-[#344054] dark:text-[var(--text)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer"
                              >
                                <Truck className="w-3.5 h-3.5 text-[#667085]" />
                                <span>Print Shipping Label</span>
                              </button>
                            )}

                            {canAdjustFinancials && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionsMenuOrderId(null);
                                  setFinancialAdjOrder(order);
                                }}
                                className="w-full px-3 py-1.5 text-[11px] text-[#344054] dark:text-[var(--text)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5 text-[#667085]" />
                                <span>Financial Adjustment</span>
                              </button>
                            )}

                            {canCancelOrders &&
                              order.status !== 'cancelled' &&
                              order.status !== 'delivered' &&
                              order.status !== 'returned' &&
                              order.status !== 'rto' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionsMenuOrderId(null);
                                    setCancellationTarget(order);
                                  }}
                                  className="w-full px-3 py-1.5 text-[11px] text-[#AD3535] dark:text-rose-300 hover:bg-[#FFF0EF] dark:hover:bg-[var(--surface-hover)] flex items-center gap-2 cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Cancel Order</span>
                                </button>
                              )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer (inside table card matching prototype) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-[11px] py-[9px] border-t border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] text-[10.8px] text-[#667085] dark:text-[var(--text-secondary)]">
          <div className="font-num whitespace-nowrap">
            Showing {pageStart}–{pageEnd} of {displayTotalCount} orders
          </div>

          <div className="flex items-center gap-[7px]">
            <button
              type="button"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              className="border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded-[6px] px-[7px] py-[4px] text-[#536273] dark:text-[var(--text)] disabled:opacity-35 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-num text-[#344054] dark:text-[var(--text)] font-medium px-1">
              Page {currentPage} of {serverTotalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage(Math.min(serverTotalPages, currentPage + 1))}
              disabled={currentPage >= serverTotalPages}
              className="border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] rounded-[6px] px-[7px] py-[4px] text-[#536273] dark:text-[var(--text)] disabled:opacity-35 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <select
              value={serverPageSize}
              onChange={(e) => {
                setServerPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-[27px] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[6px] px-1.5 text-[#475467] dark:text-[var(--text)] bg-[#FFFFFF] dark:bg-[var(--surface)] text-[10.5px] font-num ml-1"
              aria-label="Orders per page"
            >
              {ALL_ORDERS_PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 0 ? 'All' : `${opt} / page`}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Immediate Sort & Filter Notice */}
      <div className="flex items-center justify-between px-0.5 text-[9.8px] text-[#84909E] dark:text-[var(--text-muted)]">
        <span>Filters and sorting update immediately.</span>
        <span className="font-num">
          Sorted by {SORT_LABELS[sortBy]} {sortDir === 'asc' ? '↑' : '↓'}
        </span>
      </div>

      {/* Direct Delivery & Collection Modal */}
      {deliverTargetOrder && (
        <Modal
          open={Boolean(deliverTargetOrder)}
          onClose={() => {
            if (!isDelivering) setDeliverTargetOrder(null);
          }}
          size="sm"
          title={`Mark Delivered: ${deliverTargetOrder.invoice_number}`}
          subtitle={`${deliverTargetOrder.customer_name} · ${getFulfillmentDisplayLabel(deliverTargetOrder)}`}
        >
          <form onSubmit={handleConfirmDeliver} className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Marks order delivered, recognizes revenue &amp; COGS, clears any pre-delivery advances [2020], and moves any unpaid balance to Customer Receivable [1110].
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Collect Cash / Payment (৳)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={deliverCollectAmount}
                  onChange={(e) => setDeliverCollectAmount(e.target.value)}
                  className="erp-input w-full font-num font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Method
                </label>
                <select
                  value={deliverPayMethod}
                  onChange={(e) => {
                    const m = e.target.value as any;
                    setDeliverPayMethod(m);
                    if (m === 'cash') setDeliverPayAccount('acc_cash');
                    else if (m === 'bkash') setDeliverPayAccount('acc_bkash');
                    else if (m === 'nagad') setDeliverPayAccount('acc_nagad');
                    else setDeliverPayAccount('acc_bank');
                  }}
                  className="erp-select w-full"
                >
                  <option value="cash">Cash</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Deposit Account
              </label>
              <select
                value={deliverPayAccount}
                onChange={(e) => setDeliverPayAccount(e.target.value)}
                className="erp-select w-full"
              >
                <option value="acc_cash">Cash in Hand / Till [1010]</option>
                <option value="acc_bkash">bKash Merchant [1030]</option>
                <option value="acc_nagad">Nagad Merchant [1035]</option>
                <option value="acc_bank">City Bank Account [1020]</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Delivery / Transaction Notes (optional)
              </label>
              <input
                type="text"
                value={deliverNotes}
                onChange={(e) => setDeliverNotes(e.target.value)}
                placeholder="Handed over by staff / self-pickup verified"
                className="erp-input w-full"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setDeliverTargetOrder(null)} className="erp-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={isDelivering} className="erp-btn-primary">
                {isDelivering ? 'Confirming...' : 'Confirm Delivery'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Customer RFM Slide-Over Drawer */}
      <CustomerRfmDrawer
        open={Boolean(rfmDrawerOrder)}
        order={rfmDrawerOrder}
        onClose={() => setRfmDrawerOrder(null)}
        onSelectOrder={(ord) => {
          setRfmDrawerOrder(null);
          setSelectedOrder(ord);
        }}
      />

      {/* Owner-Only Order Financial Adjustment Modal */}
      {canAdjustFinancials && (
        <OrderFinancialAdjustmentModal
          order={financialAdjOrder}
          isOpen={Boolean(financialAdjOrder)}
          onClose={() => setFinancialAdjOrder(null)}
          onSuccess={(updated) => {
            showToast(`Financial adjustment posted for ${updated.invoice_number}.`);
            if (selectedOrder?.id === updated.id) setSelectedOrder(updated);
            setPageRefreshKey((v) => v + 1);
          }}
        />
      )}

      {/* Shared Order Workspace Modal */}
      {selectedOrder && (
        <OrderWorkspaceModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onCancelOrder={(order) => setCancellationTarget(order)}
          onEditOrder={(order) => {
            setEditingOrder(order);
            setShowEditModal(true);
          }}
          onViewInvoice={(order) => {
            setActiveInvoiceOrder(order);
            setShowInvoiceModal(true);
          }}
          onPrintMerchantSticker={(order) => {
            setMerchantStickerOrder(order);
            setShowMerchantStickerModal(true);
          }}
        />
      )}

      {/* Cancel Order Modal */}
      {cancellationTarget && (
        <CancelOrderModal
          order={cancellationTarget}
          isOpen={true}
          onClose={() => setCancellationTarget(null)}
          onConfirm={handleConfirmCancellation}
        />
      )}

      {/* Edit Order Modal */}
      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          isOpen={showEditModal}
          onClose={() => {
            setShowEditModal(false);
            setEditingOrder(null);
          }}
          onOrderUpdated={(updated) => setSelectedOrder(updated)}
        />
      )}

      {/* Invoice Modal */}
      {activeInvoiceOrder && (
        <InvoiceModal
          order={activeInvoiceOrder}
          isOpen={showInvoiceModal}
          onClose={() => setShowInvoiceModal(false)}
        />
      )}

      {/* Merchant Dropship Sticker Modal */}
      {merchantStickerOrder && (
        <MerchantStickerModal
          order={merchantStickerOrder}
          isOpen={showMerchantStickerModal}
          onClose={() => {
            setShowMerchantStickerModal(false);
            setMerchantStickerOrder(null);
          }}
        />
      )}

      {/* Manual & Historical Sale Modal */}
      {isAddSaleModalOpen && (
        <ManualSaleModal
          isOpen={isAddSaleModalOpen}
          onClose={() => setIsAddSaleModalOpen(false)}
          onSuccess={() => {
            refreshAll();
            setPageRefreshKey((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};
