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
  ArrowUpDown,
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
  PAGE_SIZE_OPTIONS,
  buildOrdersSyncSignature,
} from './orderHelpers';

const PAYMENT_STATUS_OPTIONS: OrderPaymentStatus[] = [
  'Paid',
  'Partially Paid',
  'Due',
  'Refunded',
  'Partially Refunded',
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
  { key: 'date', label: 'Date', align: 'left', width: 100, stickyLeft: true, sortable: true },
  { key: 'customer', label: 'Customer & Address', align: 'left', width: 160 },
  { key: 'channel', label: 'Sales Channel', align: 'center', width: 90 },
  { key: 'status', label: 'Order Status', align: 'center', width: 100 },
  { key: 'items', label: 'Items', align: 'center', width: 70 },
  { key: 'payment_status', label: 'Payment Status', align: 'center', width: 95 },
  { key: 'payment_method', label: 'Payment Method', align: 'left', width: 90 },
  { key: 'payment_summary', label: 'Payment Summary', align: 'right', width: 115, sortable: true },
  { key: 'cod', label: 'COD', align: 'right', width: 70, sortable: true },
  { key: 'consignment', label: 'Consignment', align: 'left', width: 115 },
  { key: 'customer_profile', label: 'Customer Profile', align: 'left', width: 110 },
  { key: 'created_by', label: 'Created By', align: 'left', width: 105 },
];

const FINANCIAL_EXTRA_COLUMNS: ColumnDefinition[] = [
  { key: 'fin_revenue', label: 'Product Revenue', align: 'right', width: 112 },
  { key: 'fin_cogs', label: 'COGS', align: 'right', width: 96 },
  { key: 'fin_shipping_fee', label: 'Customer Shipping Fee', align: 'right', width: 122 },
  { key: 'fin_actual_courier', label: 'Actual Courier Charge', align: 'right', width: 124 },
  { key: 'fin_cod_fee', label: 'COD Service Fee', align: 'right', width: 108 },
  { key: 'fin_vat_tax', label: 'VAT / Tax', align: 'right', width: 92 },
  { key: 'fin_other_adj', label: 'Other Courier Adj.', align: 'right', width: 128 },
  { key: 'fin_expected_payout', label: 'Expected Net Payout', align: 'right', width: 126 },
  { key: 'fin_actual_payout', label: 'Actual Payout Received', align: 'right', width: 128 },
  { key: 'fin_settlement_variance', label: 'Settlement Variance', align: 'right', width: 118 },
  { key: 'fin_settlement_status', label: 'Settlement Status', align: 'center', width: 118 },
  { key: 'fin_net_profit', label: 'Net Profit', align: 'right', width: 106 },
  { key: 'fin_margin', label: 'Margin %', align: 'right', width: 84 },
];

const QUICK_ACTIONS_COLUMN: ColumnDefinition = {
  key: 'quick_actions',
  label: 'Quick Actions',
  align: 'center',
  width: 132,
};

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
      'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  },
  packed: {
    label: 'Packed',
    badgeClass:
      'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  dispatched: {
    label: 'Dispatched',
    badgeClass:
      'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  },
  delivered: {
    label: 'Delivered',
    badgeClass:
      'bg-[#ECFDF3] text-[#065F46] border-[#A7F3D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass:
      'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
  rto: {
    label: 'RTO',
    badgeClass:
      'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
  returned: {
    label: 'RTO',
    badgeClass:
      'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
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
  if (completed.length === 0) return 'Pending collection';
  return completed
    .map((p) => `${String(p.method).toUpperCase()}: ৳${Number(p.amount).toLocaleString()}`)
    .join(' + ');
}

function formatMoney(val: number): string {
  const rounded = Math.round(Number(val || 0));
  if (rounded < 0) return `-৳${Math.abs(rounded).toLocaleString()}`;
  return `৳${rounded.toLocaleString()}`;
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

  // View mode: Operational vs Owner-only Financial
  const [viewMode, setViewMode] = useState<'operational' | 'financial'>('operational');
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
  const [serverPageSize, setServerPageSize] = useState(25);
  const effectivePageSize = serverPageSize === 0 ? 100000 : serverPageSize;
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [pageRefreshKey, setPageRefreshKey] = useState(0);
  const ordersSyncKey = useMemo(() => buildOrdersSyncSignature(orders), [orders]);

  // Filters & Sorting
  const [activeTab, setActiveTab] = useState<
    'all' | 'confirmed' | 'packed' | 'dispatched' | 'delivered' | 'cancelled' | 'rto'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRangeFilter, setDateRangeFilter] = useState<
    'all' | 'today' | 'yesterday' | '7days' | '30days' | 'custom'
  >('all');
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | OrderChannel>('all');
  const [orderTypeFilter, setOrderTypeFilter] = useState<
    'all' | 'direct_sale' | 'merchant_fulfillment'
  >('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<
    'all' | FulfillmentMethod | 'courier:pathao' | 'courier:carrybee'
  >('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | OrderPaymentStatus>('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<
    'all' | OrderPaymentMethodLabel
  >('all');
  const [customerTierFilter, setCustomerTierFilter] = useState<
    'all' | 'New' | 'Returning' | 'Regular' | 'VIP' | 'High Risk' | 'Review' | 'Unrated'
  >('all');
  const [sortBy, setSortBy] = useState<'date' | 'invoice' | 'paid' | 'cod'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [currentPage, setCurrentPage] = useState(1);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [bookingOrderIds, setBookingOrderIds] = useState<Set<string>>(new Set());
  const [toastSuccess, setToastSuccess] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);
  const [isAddSaleModalOpen, setIsAddSaleModalOpen] = useState(false);

  // Popovers
  const [showFiltersPopover, setShowFiltersPopover] = useState(false);
  const [showColumnsPopover, setShowColumnsPopover] = useState(false);
  const [openItemsBreakdownOrderId, setOpenItemsBreakdownOrderId] = useState<string | null>(null);
  const filtersPopoverRef = useRef<HTMLDivElement>(null);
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
      if (filtersPopoverRef.current && !filtersPopoverRef.current.contains(target)) {
        setShowFiltersPopover(false);
      }
      if (columnsPopoverRef.current && !columnsPopoverRef.current.contains(target)) {
        setShowColumnsPopover(false);
      }
      setOpenItemsBreakdownOrderId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFiltersPopover(false);
        setShowColumnsPopover(false);
        setOpenItemsBreakdownOrderId(null);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  useEffect(() => {
    if (!canViewFinancials && viewMode === 'financial') {
      setViewMode('operational');
    }
  }, [canViewFinancials, viewMode]);

  const getDateRangeBounds = () => {
    const now = new Date();
    const toDhakaString = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);

    const todayStr = toDhakaString(now);

    if (dateRangeFilter === 'today') return { date_from: todayStr, date_to: todayStr };
    if (dateRangeFilter === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = toDhakaString(yesterday);
      return { date_from: yStr, date_to: yStr };
    }
    if (dateRangeFilter === '7days') {
      const past7 = new Date(now);
      past7.setDate(past7.getDate() - 7);
      return { date_from: toDhakaString(past7), date_to: todayStr };
    }
    if (dateRangeFilter === '30days') {
      const past30 = new Date(now);
      past30.setDate(past30.getDate() - 30);
      return { date_from: toDhakaString(past30), date_to: todayStr };
    }
    if (dateRangeFilter === 'custom') {
      return { date_from: customDateFrom, date_to: customDateTo };
    }
    return { date_from: '', date_to: '' };
  };

  // Fetch orders from API
  useEffect(() => {
    if (!currentUser?.id) return;
    const controller = new AbortController();
    const { date_from, date_to } = getDateRangeBounds();

    const params = new URLSearchParams({
      page: String(currentPage),
      page_size: String(effectivePageSize),
    });

    if (activeTab !== 'all') params.set('status', activeTab);
    if (channelFilter !== 'all') params.set('channel', channelFilter);
    if (orderTypeFilter !== 'all') params.set('order_type', orderTypeFilter);
    if (fulfillmentFilter === 'courier:pathao') {
      params.set('courier_provider', 'pathao');
    } else if (fulfillmentFilter === 'courier:carrybee') {
      params.set('courier_provider', 'carrybee');
    } else if (fulfillmentFilter !== 'all') {
      params.set('fulfillment_method', fulfillmentFilter);
    }
    if (paymentStatusFilter !== 'all') params.set('payment_status', paymentStatusFilter);
    if (paymentMethodFilter !== 'all') params.set('payment_method', paymentMethodFilter);
    if (date_from) params.set('date_from', date_from);
    if (date_to) params.set('date_to', date_to);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    setIsLoadingOrders(true);
    setFetchError(null);
    apiFetch(`/api/orders?${params.toString()}`, { signal: controller.signal })
      .then((res) => parseJsonResponse(res, 'Failed to load orders'))
      .then((result) => {
        if (controller.signal.aborted) return;
        setPageOrders(result.orders || []);
        setServerTotal(result.total || 0);
        setServerTotalPages(result.total_pages || 1);
        setServerStatusCounts(result.status_counts || {});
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
    dateRangeFilter,
    customDateFrom,
    customDateTo,
    channelFilter,
    orderTypeFilter,
    fulfillmentFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    effectivePageSize,
    currentPage,
    searchQuery,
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
      const roleLabel =
        (u.role_key && ROLE_LABELS[u.role_key]) || u.role || '';
      if (roleLabel) map.set(u.id, roleLabel);
    }
    return map;
  }, [users]);

  const rfmByOrderId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeCustomerRfm>>();
    const customerById = new Map(customers.map((c) => [c.id, c]));
    for (const ord of pageOrders) {
      const phoneTail = String(ord.customer_phone || '').replace(/\D/g, '').slice(-11);
      const cust =
        (ord.customer_id && customerById.get(ord.customer_id)) ||
        (phoneTail ? customers.find((c) => c.phone.replace(/\D/g, '').slice(-11) === phoneTail) : undefined) || {
          id: ord.customer_id,
          name: ord.customer_name,
          phone: ord.customer_phone,
        };
      map.set(ord.id, computeCustomerRfm(cust, orders));
    }
    return map;
  }, [pageOrders, customers, orders]);

  const displayedOrders = useMemo(() => {
    const filtered =
      customerTierFilter === 'all'
        ? [...pageOrders]
        : pageOrders.filter((ord) => {
            const rfm = rfmByOrderId.get(ord.id);
            if (!rfm) return false;
            if (
              customerTierFilter === 'High Risk' ||
              customerTierFilter === 'Review' ||
              customerTierFilter === 'Unrated'
            ) {
              return rfm.reliability_status === customerTierFilter;
            }
            return rfm.relationship_tier === customerTierFilter;
          });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'invoice') {
        cmp = String(a.invoice_number || '').localeCompare(String(b.invoice_number || ''));
      } else if (sortBy === 'paid') {
        const pa = computeOrderPaymentSummary(a, customerReturns).received;
        const pb = computeOrderPaymentSummary(b, customerReturns).received;
        cmp = pa - pb;
      } else if (sortBy === 'cod') {
        const ba = bookingsByOrderId.get(a.id);
        const bb = bookingsByOrderId.get(b.id);
        const codA = isCourierFulfillmentOrder(a, Boolean(ba)) && a.status !== 'cancelled'
          ? Number(a.courier_cod_amount ?? ba?.cod_amount ?? computeOrderPaymentSummary(a, customerReturns).dueAmount)
          : 0;
        const codB = isCourierFulfillmentOrder(b, Boolean(bb)) && b.status !== 'cancelled'
          ? Number(b.courier_cod_amount ?? bb?.cod_amount ?? computeOrderPaymentSummary(b, customerReturns).dueAmount)
          : 0;
        cmp = codA - codB;
      } else {
        cmp = String(a.created_at || '').localeCompare(String(b.created_at || ''));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [pageOrders, customerTierFilter, rfmByOrderId, sortBy, sortDir, customerReturns, bookingsByOrderId]);

  const financialSummaryTotals = useMemo(() => {
    if (!canViewFinancials || effectiveViewMode !== 'financial') return null;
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
  }, [canViewFinancials, effectiveViewMode, displayedOrders, bookingsByOrderId, customerReturns]);

  const activeOperationalColumns = useMemo(
    () => OPERATIONAL_COLUMNS.filter((c) => visibleColumns[c.key]),
    [visibleColumns]
  );

  const stickyLeftOffsets = useMemo(() => {
    let acc = 0;
    const offsets: Record<string, number> = {};
    for (const col of activeOperationalColumns) {
      if (col.stickyLeft) {
        offsets[col.key] = acc;
        acc += col.width;
      }
    }
    return offsets;
  }, [activeOperationalColumns]);

  const activeTableColumns = useMemo(() => {
    const cols: ColumnDefinition[] = [...activeOperationalColumns];
    if (canViewFinancials && effectiveViewMode === 'financial') {
      cols.push(...FINANCIAL_EXTRA_COLUMNS);
    }
    cols.push(QUICK_ACTIONS_COLUMN);
    return cols;
  }, [activeOperationalColumns, canViewFinancials, effectiveViewMode]);

  const totalTableMinWidth = useMemo(
    () => activeTableColumns.reduce((sum, col) => sum + col.width, 0),
    [activeTableColumns]
  );

  const lastStickyKey = useMemo(() => {
    const stickies = activeOperationalColumns.filter((c) => c.stickyLeft);
    return stickies.length > 0 ? stickies[stickies.length - 1].key : null;
  }, [activeOperationalColumns]);

  const counts = {
    all: Object.values(serverStatusCounts).reduce((s, n) => s + Number(n || 0), 0) || serverTotal,
    confirmed: serverStatusCounts.confirmed || 0,
    packed: serverStatusCounts.packed || 0,
    dispatched: serverStatusCounts.dispatched || 0,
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
      setSortDir('desc');
    }
  };

  // Bulk selections
  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedOrderIds(displayedOrders.map((o) => o.id));
    } else {
      setSelectedOrderIds([]);
    }
  };

  const handleSelectOne = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const getSelectedOrders = (): Order[] => {
    const map = new Map<string, Order>();
    orders.forEach((o) => map.set(o.id, o));
    pageOrders.forEach((o) => map.set(o.id, o));
    return selectedOrderIds.map((id) => map.get(id)).filter((o): o is Order => Boolean(o));
  };

  const selectedOrdersList = getSelectedOrders();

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
      setSelectedOrderIds([]);
      setPageRefreshKey((v) => v + 1);
      if (successCount > 0) showToast(`Booked ${successCount} order(s) to Steadfast Courier.`);
      if (errors.length > 0) showToast(`Errors on ${errors.length} order(s): ${errors.slice(0, 2).join('; ')}`, true);
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const handleBulkPrintStickers = () => {
    const targets = selectedOrdersList.filter(
      (o) => (o.fulfillment_method === 'steadfast' || !o.fulfillment_method) && isOrderBooked(o)
    );
    targets.forEach((target) => {
      generateShippingLabelPdf(target, {
        business_name: settings?.company_name || 'Mirage Perfume Bangladesh',
        business_phone: settings?.phone || '',
      });
    });
  };

  const handleBulkPrintInvoices = () => {
    const targets = selectedOrdersList.filter((o) => o.order_type !== 'merchant_fulfillment');
    targets.forEach((target) => {
      generateInvoicePdf(target, {
        business_name: settings?.company_name || 'Mirage Perfume Bangladesh',
        business_phone: settings?.phone || '',
        business_address: settings?.address || '',
      });
    });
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

  const handleExportCsv = () => {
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
      const rows = displayedOrders.map((order) => {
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
      a.download = `orders_financial_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    // Operational CSV export (13 approved business-data columns, no internal profit/cost fields)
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
    const rows = displayedOrders.map((ord) => {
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
        pay.paymentStatus,
        pay.paymentMethod,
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
    a.download = `orders_operational_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeDetailedFilterCount =
    (channelFilter !== 'all' ? 1 : 0) +
    (orderTypeFilter !== 'all' ? 1 : 0) +
    (fulfillmentFilter !== 'all' ? 1 : 0) +
    (paymentStatusFilter !== 'all' ? 1 : 0) +
    (paymentMethodFilter !== 'all' ? 1 : 0) +
    (customerTierFilter !== 'all' ? 1 : 0);

  const hiddenColumnsCount = OPERATIONAL_COLUMNS.filter((c) => !visibleColumns[c.key]).length;

  return (
    <div
      className="space-y-3.5 erp-page-workspace bg-[#F7F8FA] dark:bg-[var(--bg)] text-[#202B38] dark:text-[var(--text)]"
      id="all-orders-view"
    >
      {/* Header Banner */}
      <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold text-[#202B38] dark:text-[var(--text)] leading-snug">
            All Sales &amp; Orders
          </h1>
          <p className="text-[12px] font-normal text-[#667085] dark:text-[var(--text-secondary)] mt-0.5">
            Operational orders ledger across Walk-in POS, Messenger, Website, WhatsApp, Phone, and multi-courier fulfillment.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canViewFinancials && (
            <div className="inline-flex p-0.5 rounded-lg bg-[#F8FAFC] dark:bg-[var(--surface-sunken)] border border-[#E5E7EB] dark:border-[var(--border)]">
              <button
                type="button"
                onClick={() => setViewMode('operational')}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                  effectiveViewMode === 'operational'
                    ? 'bg-[#193653] text-white dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)]'
                    : 'text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] dark:hover:text-[var(--text)]'
                }`}
              >
                Operational View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('financial')}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                  effectiveViewMode === 'financial'
                    ? 'bg-[#193653] text-white dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)]'
                    : 'text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] dark:hover:text-[var(--text)]'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5" />
                Financial View (Owner)
              </button>
            </div>
          )}

          <div className="text-[12px] font-num whitespace-nowrap bg-[#F8FAFC] dark:bg-[var(--surface-sunken)] border border-[#E5E7EB] dark:border-[var(--border)] px-3 py-1.5 rounded-lg font-medium text-[#202B38] dark:text-[var(--text)]">
            {serverTotal} Orders
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-[#E5E7EB] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] text-[#202B38] dark:text-[var(--text)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
            title="Export visible orders to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#667085]" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddSaleModalOpen(true)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-[#193653] text-white hover:bg-[#142b42] dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Sale
          </button>
        </div>
      </div>

      {/* Feedback Toasts */}
      {toastSuccess && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#ECFDF3] dark:bg-emerald-500/10 border border-[#A7F3D0] dark:border-emerald-500/25 text-[#065F46] dark:text-emerald-300 rounded-xl text-[12px] font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastSuccess}</span>
          </div>
          <button type="button" onClick={() => setToastSuccess(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(toastError || fetchError) && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FEF2F2] dark:bg-rose-500/10 border border-[#FECACA] dark:border-rose-500/25 text-[#991B1B] dark:text-rose-300 rounded-xl text-[12px] font-medium">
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
            className="px-2.5 py-1 rounded bg-[#991B1B] text-white text-[11px] hover:opacity-90 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Owner-Only Financial Summary KPI Strip */}
      {canViewFinancials && effectiveViewMode === 'financial' && financialSummaryTotals && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)]">
            <div className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-muted)]">
              Recognized Sales (Page)
            </div>
            <div className="text-[16px] font-semibold text-[#202B38] dark:text-[var(--text)] font-num mt-0.5">
              ৳{Math.round(financialSummaryTotals.revenue).toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)]">
            <div className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-muted)]">
              Product COGS
            </div>
            <div className="text-[16px] font-semibold text-[#202B38] dark:text-[var(--text)] font-num mt-0.5">
              ৳{Math.round(financialSummaryTotals.cogs).toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)]">
            <div className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-muted)]">
              Confirmed Courier Cost
            </div>
            <div className="text-[16px] font-semibold text-[#92400E] dark:text-amber-400 font-num mt-0.5">
              ৳{Math.round(financialSummaryTotals.courierActual).toLocaleString()}
            </div>
            {financialSummaryTotals.pendingCourierCount > 0 && (
              <div className="text-[11px] text-[#667085] dark:text-[var(--text-muted)]">
                {financialSummaryTotals.pendingCourierCount} pending actual fee
              </div>
            )}
          </div>
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)]">
            <div className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-muted)]">
              Net Adjustments
            </div>
            <div className="text-[16px] font-semibold text-[#202B38] dark:text-[var(--text)] font-num mt-0.5">
              {financialSummaryTotals.adjustments >= 0 ? '+' : ''}৳
              {Math.round(financialSummaryTotals.adjustments).toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)]">
            <div className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-muted)]">
              Net Contribution Profit
            </div>
            <div
              className={`text-[16px] font-semibold font-num mt-0.5 ${
                financialSummaryTotals.netProfit >= 0
                  ? 'text-[#065F46] dark:text-emerald-400'
                  : 'text-[#991B1B] dark:text-rose-400'
              }`}
            >
              ৳{Math.round(financialSummaryTotals.netProfit).toLocaleString()}
            </div>
          </div>
        </div>
      )}

      {/* Status Tabs & Filters */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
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
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 border ${
                activeTab === tab.id
                  ? 'bg-[#193653] text-white border-[#193653] dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)] dark:border-[var(--accent)]'
                  : 'bg-[#FFFFFF] dark:bg-[var(--surface)] text-[#475467] dark:text-[var(--text-secondary)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] border-[#E5E7EB] dark:border-[var(--border)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded font-num text-[11px] leading-none ${
                  activeTab === tab.id
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F3F4F6] text-[#475467] dark:bg-[var(--surface-sunken)] dark:text-[var(--text-muted)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Floating Bulk Action Bar */}
        {selectedOrderIds.length > 0 && (
          <div className="rounded-xl border border-[#193653] dark:border-[var(--accent)] bg-[#FFFFFF] dark:bg-[var(--surface)] p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#193653] text-white text-[11px] font-semibold font-num">
                {selectedOrderIds.length}
              </span>
              <span className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)]">
                {selectedOrderIds.length === 1 ? '1 order selected' : `${selectedOrderIds.length} orders selected`}
              </span>
              <button
                type="button"
                onClick={() => setSelectedOrderIds([])}
                className="text-[12px] text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] underline cursor-pointer ml-1"
              >
                Deselect all
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {bulkTargetCounts.book > 0 && (
                <button
                  type="button"
                  onClick={handleBulkBook}
                  disabled={isProcessingBulk}
                  className="erp-btn-primary text-[12px] flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isProcessingBulk ? 'Booking...' : `Book Steadfast (${bulkTargetCounts.book})`}</span>
                </button>
              )}

              <button type="button" onClick={handleBulkPrintInvoices} className="erp-btn-secondary text-[12px] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                <span>Print Invoices</span>
              </button>

              <button type="button" onClick={handleBulkPrintStickers} className="erp-btn-secondary text-[12px] flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5" />
                <span>Print Stickers</span>
              </button>

              <button
                type="button"
                onClick={() => generateOrderSheetPdf(selectedOrdersList, courierBookings, 'Order History Summary Sheet')}
                className="erp-btn-secondary text-[12px] flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Summary Sheet</span>
              </button>
            </div>
          </div>
        )}

        {/* Filter Controls Bar */}
        <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={dateRangeFilter}
              onChange={(e) => {
                setDateRangeFilter(e.target.value as any);
                setCurrentPage(1);
              }}
              className="erp-select text-[12px] font-medium"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="7days">Past 7 Days</option>
              <option value="30days">Past 30 Days</option>
              <option value="custom">Custom Range</option>
            </select>

            {dateRangeFilter === 'custom' && (
              <div className="flex items-center gap-1.5 text-[12px]">
                <input
                  type="date"
                  value={customDateFrom}
                  onChange={(e) => {
                    setCustomDateFrom(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="erp-input text-[12px] py-1 font-num"
                />
                <span className="text-[#667085]">to</span>
                <input
                  type="date"
                  value={customDateTo}
                  onChange={(e) => {
                    setCustomDateTo(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="erp-input text-[12px] py-1 font-num"
                />
              </div>
            )}

            <select
              value={channelFilter}
              onChange={(e) => {
                setChannelFilter(e.target.value as any);
                setCurrentPage(1);
              }}
              className="erp-select text-[12px] font-medium"
            >
              <option value="all">All Channels</option>
              {(Object.keys(SALES_CHANNEL_LABELS) as OrderChannel[]).map((ch) => (
                <option key={ch} value={ch}>
                  {SALES_CHANNEL_LABELS[ch]}
                </option>
              ))}
            </select>

            <select
              value={paymentStatusFilter}
              onChange={(e) => {
                setPaymentStatusFilter(e.target.value as any);
                setCurrentPage(1);
              }}
              className="erp-select text-[12px] font-medium"
            >
              <option value="all">All Payment Statuses</option>
              {PAYMENT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            {/* More Filters Popover */}
            <div className="relative" ref={filtersPopoverRef}>
              <button
                type="button"
                onClick={() => setShowFiltersPopover(!showFiltersPopover)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer ${
                  activeDetailedFilterCount > 0
                    ? 'bg-[#193653] text-white border-[#193653] dark:bg-[var(--accent)] dark:text-[var(--accent-contrast)]'
                    : 'bg-[#FFFFFF] dark:bg-[var(--surface)] text-[#475467] dark:text-[var(--text-secondary)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] border-[#E5E7EB] dark:border-[var(--border)]'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>More Filters</span>
                {activeDetailedFilterCount > 0 && (
                  <span className="px-1.5 rounded-full bg-white/25 text-[11px] font-semibold font-num">
                    {activeDetailedFilterCount}
                  </span>
                )}
                <ChevronDown className={`w-3 h-3 transition-transform ${showFiltersPopover ? 'rotate-180' : ''}`} />
              </button>

              {showFiltersPopover && (
                <div className="absolute left-0 top-full mt-1 z-50 bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl shadow-lg p-3.5 w-72 space-y-3">
                  <div className="text-[11px] uppercase font-semibold text-[#475467] dark:text-[var(--text-secondary)] tracking-wider">
                    Fulfillment, Payment &amp; Customer Profile
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#202B38] dark:text-[var(--text)] mb-1">
                      Fulfillment / Courier
                    </label>
                    <select
                      value={fulfillmentFilter}
                      onChange={(e) => {
                        setFulfillmentFilter(e.target.value as any);
                        setCurrentPage(1);
                      }}
                      className="erp-select text-[12px] w-full"
                    >
                      <option value="all">All Fulfillment Methods</option>
                      <option value="steadfast">Steadfast Courier</option>
                      <option value="courier:pathao">Pathao Courier</option>
                      <option value="courier:carrybee">CarryBee Courier</option>
                      <option value="in_house">In-house Delivery</option>
                      <option value="self_pickup">Self Pickup</option>
                      <option value="instant_delivery">Instant Local Rider</option>
                      <option value="n_a_walk_in">Walk-in Showroom</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#202B38] dark:text-[var(--text)] mb-1">
                      Payment Method
                    </label>
                    <select
                      value={paymentMethodFilter}
                      onChange={(e) => {
                        setPaymentMethodFilter(e.target.value as any);
                        setCurrentPage(1);
                      }}
                      className="erp-select text-[12px] w-full"
                    >
                      <option value="all">All Payment Methods</option>
                      {PAYMENT_METHOD_OPTIONS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#202B38] dark:text-[var(--text)] mb-1">
                      Order Model
                    </label>
                    <select
                      value={orderTypeFilter}
                      onChange={(e) => {
                        setOrderTypeFilter(e.target.value as any);
                        setCurrentPage(1);
                      }}
                      className="erp-select text-[12px] w-full"
                    >
                      <option value="all">All Order Models</option>
                      <option value="direct_sale">Direct Sale (Mirage)</option>
                      <option value="merchant_fulfillment">Dropship Fulfillment</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#202B38] dark:text-[var(--text)] mb-1">
                      Customer Profile &amp; Reliability
                    </label>
                    <select
                      value={customerTierFilter}
                      onChange={(e) => {
                        setCustomerTierFilter(e.target.value as any);
                        setCurrentPage(1);
                      }}
                      className="erp-select text-[12px] w-full"
                    >
                      <option value="all">All Customer Profiles</option>
                      <option value="New">New</option>
                      <option value="Returning">Returning</option>
                      <option value="Regular">Regular</option>
                      <option value="VIP">VIP</option>
                      <option value="Review">Delivery: Review</option>
                      <option value="High Risk">Delivery: High Risk</option>
                      <option value="Unrated">Delivery: Unrated</option>
                    </select>
                  </div>

                  <div className="pt-2 border-t border-[#E5E7EB] dark:border-[var(--border)] flex justify-between items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setChannelFilter('all');
                        setOrderTypeFilter('all');
                        setFulfillmentFilter('all');
                        setPaymentStatusFilter('all');
                        setPaymentMethodFilter('all');
                        setCustomerTierFilter('all');
                        setCurrentPage(1);
                      }}
                      className="text-[12px] text-[#667085] hover:text-[#202B38] dark:text-[var(--text-secondary)] underline cursor-pointer"
                    >
                      Reset all
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowFiltersPopover(false)}
                      className="erp-btn-primary text-[12px]"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Column Visibility Control */}
            <div className="relative" ref={columnsPopoverRef}>
              <button
                type="button"
                onClick={() => setShowColumnsPopover(!showColumnsPopover)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border border-[#E5E7EB] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] text-[#475467] dark:text-[var(--text-secondary)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] cursor-pointer"
                title="Show or hide table columns"
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>Columns</span>
                {hiddenColumnsCount > 0 && (
                  <span className="px-1.5 rounded bg-[#F3F4F6] text-[#374151] text-[11px] font-num">
                    {OPERATIONAL_COLUMNS.length - hiddenColumnsCount}/{OPERATIONAL_COLUMNS.length}
                  </span>
                )}
              </button>

              {showColumnsPopover && (
                <div className="absolute left-0 top-full mt-1 z-50 bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl shadow-lg p-3 w-64 space-y-2">
                  <div className="flex items-center justify-between pb-1.5 border-b border-[#E5E7EB] dark:border-[var(--border)]">
                    <span className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-secondary)]">
                      Operational Columns ({OPERATIONAL_COLUMNS.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setVisibleColumns(DEFAULT_VISIBLE_COLUMNS)}
                      className="text-[11px] font-medium text-[#193653] dark:text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {OPERATIONAL_COLUMNS.map((col) => (
                      <label
                        key={col.key}
                        className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] cursor-pointer text-[12px] text-[#202B38] dark:text-[var(--text)]"
                      >
                        <span className="flex items-center gap-2">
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
                            className="rounded border-[#E5E7EB] text-[#193653] w-3.5 h-3.5 cursor-pointer"
                          />
                          <span>{col.label}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                refreshAll();
                setPageRefreshKey((v) => v + 1);
              }}
              className="p-1.5 rounded-lg border border-[#E5E7EB] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] text-[#667085] cursor-pointer"
              title="Refresh Orders"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOrders ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Search */}
          <div className="relative ml-auto">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search invoice, customer, phone, consignment..."
              className="erp-input pl-7 w-60 sm:w-72 text-[12px]"
            />
            <Search className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 top-2.5" />
          </div>
        </div>
      </div>

      {/* UNIFIED ORDERS TABLE (13 Operational Columns + Owner Financial Columns when Financial View active + Quick Actions Utility Column) */}
      <div className="dense-table-container bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl overflow-hidden">
        <div className="dense-table-scroll overflow-x-auto overflow-y-auto max-h-[72vh] w-full">
          <table
            className="w-full min-w-[1890px] table-fixed border-separate border-spacing-0 text-left"
            style={{ minWidth: `${totalTableMinWidth}px` }}
          >
            <colgroup>
              {activeTableColumns.map((col) => (
                <col key={col.key} style={{ width: `${col.width}px` }} />
              ))}
            </colgroup>

            <thead>
              <tr className="h-[40px] bg-[#F8FAFC] dark:bg-[var(--surface-sunken)]">
                {activeTableColumns.map((col) => {
                  const isSticky = Boolean(col.stickyLeft);
                  const stickyOffset = isSticky ? stickyLeftOffsets[col.key] ?? 0 : undefined;
                  const isLastSticky = col.key === lastStickyKey;

                  const sortKey =
                    col.key === 'invoice'
                      ? 'invoice'
                      : col.key === 'date'
                      ? 'date'
                      : col.key === 'payment_summary'
                      ? 'paid'
                      : col.key === 'cod'
                      ? 'cod'
                      : null;

                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={`sticky top-0 ${
                        isSticky ? 'z-30' : 'z-20'
                      } bg-[#F8FAFC] dark:bg-[var(--surface-sunken)] px-[11px] py-2 border-b border-[#E5E7EB] dark:border-[var(--border)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475467] dark:text-[var(--text-secondary)] whitespace-nowrap select-none ${alignClass(
                        col.align
                      )} ${
                        isLastSticky
                          ? 'border-r border-[#E5E7EB] dark:border-[var(--border)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]'
                          : ''
                      }`}
                      style={isSticky ? { left: `${stickyOffset}px` } : undefined}
                    >
                      {col.key === 'invoice' ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            onChange={handleSelectAll}
                            checked={
                              displayedOrders.length > 0 &&
                              selectedOrderIds.length === displayedOrders.length
                            }
                            disabled={displayedOrders.length === 0}
                            className="rounded border-[#E5E7EB] text-[#193653] cursor-pointer w-3.5 h-3.5 shrink-0"
                            title="Select all on this page"
                          />
                          <button
                            type="button"
                            onClick={() => toggleSort('invoice')}
                            className="inline-flex items-center gap-1 hover:text-[#202B38] dark:hover:text-[var(--text)] cursor-pointer text-[11px] font-semibold uppercase tracking-[0.04em]"
                          >
                            <span>{col.label}</span>
                            <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </div>
                      ) : sortKey ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(sortKey)}
                          className={`inline-flex items-center gap-1 hover:text-[#202B38] dark:hover:text-[var(--text)] cursor-pointer text-[11px] font-semibold uppercase tracking-[0.04em] ${
                            col.align === 'right' ? 'flex-row-reverse ml-auto' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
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
                    colSpan={activeTableColumns.length}
                    className="p-10 text-center text-[12px] text-[#667085] dark:text-[var(--text-secondary)]"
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
                      'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300',
                  };
                  const items = order.items || [];
                  const totalQty = items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
                  const itemsTooltip =
                    items.length > 0
                      ? items.map((it) => `${it.product_name} ×${it.quantity}`).join(', ')
                      : 'No items';

                  const paySummary = computeOrderPaymentSummary(order, customerReturns);
                  const payStatusTone =
                    paySummary.paymentStatus === 'Paid'
                      ? 'bg-[#ECFDF3] text-[#065F46] border-[#A7F3D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : paySummary.paymentStatus === 'Due' || paySummary.paymentStatus === 'Refunded'
                      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      : 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';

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

                  const rfm = rfmByOrderId.get(order.id);
                  const relStatus = rfm?.reliability_status || 'Unrated';
                  const relationshipTier = rfm?.relationship_tier || 'New';
                  const rfmScore = rfm?.total_score ?? 0;

                  const reliabilityBadgeClass =
                    relStatus === 'Reliable'
                      ? 'bg-[#ECFDF3] text-[#065F46] border-[#A7F3D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : relStatus === 'Review'
                      ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      : relStatus === 'High Risk'
                      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      : 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

                  const relationshipTextClass =
                    relationshipTier === 'VIP'
                      ? 'text-[#193653] dark:text-[var(--accent)] font-semibold'
                      : 'text-[#202B38] dark:text-[var(--text)] font-medium';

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
                    ? 'bg-[#EEF2F6] dark:bg-[var(--surface-hover)]'
                    : 'bg-[#FFFFFF] dark:bg-[var(--surface)] group-hover:bg-[#F5F7FA] dark:group-hover:bg-[var(--surface-hover)]';

                  const cellBaseClass =
                    'px-[11px] py-2.5 border-b border-[#E5E7EB] dark:border-[var(--border)] align-middle';

                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className={`group cursor-pointer min-h-[60px] transition-colors ${
                        isSelected
                          ? 'bg-[#EEF2F6] dark:bg-[var(--surface-hover)]'
                          : 'bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {/* 1. Invoice No. */}
                      {visibleColumns.invoice && (
                        <td
                          className={`${cellBaseClass} sticky z-10 ${stickyRowBg} ${
                            lastStickyKey === 'invoice'
                              ? 'border-r border-[#E5E7EB] dark:border-[var(--border)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]'
                              : ''
                          }`}
                          style={{ left: `${stickyLeftOffsets.invoice ?? 0}px` }}
                        >
                          <div className="flex items-center gap-2">
                            <span onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleSelectOne(order.id)}
                                className="rounded border-[#E5E7EB] text-[#193653] cursor-pointer w-3.5 h-3.5"
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[12px] font-semibold font-num text-[#193653] dark:text-[var(--accent)] hover:underline truncate">
                                {order.invoice_number}
                              </div>
                              {order.order_type === 'merchant_fulfillment' && (
                                <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                                  <Building2 className="w-2.5 h-2.5" />
                                  Dropship
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                      )}

                      {/* 2. Date */}
                      {visibleColumns.date && (
                        <td
                          className={`${cellBaseClass} sticky z-10 ${stickyRowBg} ${
                            lastStickyKey === 'date'
                              ? 'border-r border-[#E5E7EB] dark:border-[var(--border)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]'
                              : ''
                          }`}
                          style={{ left: `${stickyLeftOffsets.date ?? 0}px` }}
                        >
                          <div className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] font-num leading-[1.35] whitespace-nowrap">
                            {datePrimary}
                          </div>
                          <div className="text-[11px] font-normal text-[#667085] dark:text-[var(--text-muted)] font-num leading-[1.35] whitespace-nowrap">
                            {timeSecondary}
                          </div>
                        </td>
                      )}

                      {/* 3. Customer & Address */}
                      {visibleColumns.customer && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRfmDrawerOrder(order);
                          }}
                        >
                          <div className="min-w-0 cursor-pointer">
                            <div className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] hover:text-[#193653] truncate leading-[1.35]">
                              {order.customer_name}
                            </div>
                            <div className="text-[11px] font-normal text-[#667085] dark:text-[var(--text-muted)] font-num leading-[1.35] truncate">
                              {order.customer_phone || '—'}
                            </div>
                            <div
                              className="text-[11px] font-normal text-[#667085] dark:text-[var(--text-muted)] leading-[1.35] truncate"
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
                          title={order.channel_source ? `${channelLabel} (${order.channel_source})` : channelLabel}
                        >
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 whitespace-nowrap">
                            {channelLabel}
                          </span>
                        </td>
                      )}

                      {/* 5. Order Status */}
                      {visibleColumns.status && (
                        <td className={`${cellBaseClass} text-center`}>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border whitespace-nowrap ${statusCfg.badgeClass}`}
                          >
                            {statusCfg.label}
                          </span>
                        </td>
                      )}

                      {/* 6. Items (Count primary value + hover/click breakdown) */}
                      {visibleColumns.items && (
                        <td
                          className={`${cellBaseClass} text-center relative`}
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
                            className="inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[12px] font-medium font-num text-[#202B38] dark:text-[var(--text)] hover:bg-[#F3F4F6] dark:hover:bg-[var(--surface-sunken)] border border-transparent hover:border-[#E5E7EB] cursor-pointer whitespace-nowrap"
                          >
                            {totalQty} {totalQty === 1 ? 'Item' : 'Items'}
                          </button>

                          {openItemsBreakdownOrderId === order.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute left-1/2 -translate-x-1/2 top-full mt-1 z-50 w-72 bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-lg shadow-lg p-2.5 text-left"
                            >
                              <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#E5E7EB] dark:border-[var(--border)]">
                                <span className="text-[11px] font-semibold uppercase text-[#475467] dark:text-[var(--text-secondary)]">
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
                                        <div className="text-[#667085] dark:text-[var(--text-muted)] font-num">
                                          {it.sku}
                                        </div>
                                      </div>
                                      <div className="shrink-0 font-num text-right text-[#202B38] dark:text-[var(--text)]">
                                        <div>×{it.quantity}</div>
                                        <div className="text-[#667085]">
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
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border whitespace-nowrap ${payStatusTone}`}
                          >
                            {paySummary.paymentStatus}
                          </span>
                        </td>
                      )}

                      {/* 8. Payment Method */}
                      {visibleColumns.payment_method && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          title={
                            paySummary.paymentMethod === 'Multiple'
                              ? getPaymentMethodBreakdownTooltip(order)
                              : paySummary.paymentMethod
                          }
                        >
                          <span className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] whitespace-nowrap">
                            {paySummary.paymentMethod}
                          </span>
                        </td>
                      )}

                      {/* 9. Payment Summary (Paid & Due) */}
                      {visibleColumns.payment_summary && (
                        <td className={`${cellBaseClass} text-right font-num`}>
                          <div className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] leading-[1.35] whitespace-nowrap">
                            Paid: ৳{Math.round(paySummary.received).toLocaleString()}
                          </div>
                          <div
                            className={`text-[11px] leading-[1.35] whitespace-nowrap ${
                              paySummary.dueAmount > 0.01
                                ? 'text-[#991B1B] dark:text-rose-400 font-medium'
                                : 'text-[#667085] dark:text-[var(--text-muted)] font-normal'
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
                            <span className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] whitespace-nowrap">
                              ৳{Math.round(rawCod).toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-[12px] text-[#667085] dark:text-[var(--text-muted)]">—</span>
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
                              <div className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] flex items-center gap-1 leading-[1.35]">
                                <Truck className="w-3 h-3 text-[#667085] shrink-0" />
                                <span className="truncate">{courierName}</span>
                              </div>
                              {consignmentRef ? (
                                <div className="flex items-center gap-1 mt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOrder(order)}
                                    className="text-[11px] font-num font-medium text-[#193653] dark:text-[var(--accent)] hover:underline truncate cursor-pointer text-left"
                                    title={`Open shipment & tracking details (${consignmentRef})`}
                                  >
                                    {consignmentRef}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(consignmentRef);
                                      showToast(`Consignment ${consignmentRef} copied!`);
                                    }}
                                    className="p-0.5 text-[#667085] hover:text-[#193653] cursor-pointer shrink-0"
                                    title="Copy consignment reference"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="text-[11px] text-[#667085] dark:text-[var(--text-muted)] leading-[1.35]">
                                  Not booked
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[12px] text-[#667085] dark:text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      )}

                      {/* 12. Customer Profile (Relationship · Value · Delivery Reliability) */}
                      {visibleColumns.customer_profile && (
                        <td
                          className={`${cellBaseClass} text-left`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRfmDrawerOrder(order);
                          }}
                        >
                          <button
                            type="button"
                            className="inline-flex items-center gap-1.5 text-left cursor-pointer group/rfm max-w-full"
                            title="Open Customer Profile & RFM Breakdown"
                          >
                            <span className={`text-[12px] whitespace-nowrap ${relationshipTextClass}`}>
                              {relationshipTier}
                            </span>
                            <span className="text-[#667085]">·</span>
                            <span className="text-[12px] font-medium font-num text-[#202B38] dark:text-[var(--text)] whitespace-nowrap">
                              {rfmScore}/100
                            </span>
                            <span className="text-[#667085]">·</span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium border whitespace-nowrap ${reliabilityBadgeClass}`}
                            >
                              {relStatus}
                            </span>
                          </button>
                        </td>
                      )}

                      {/* 13. Created By */}
                      {visibleColumns.created_by && (
                        <td className={`${cellBaseClass} text-left`} title={creatorTooltip}>
                          <div className="text-[12px] font-medium text-[#202B38] dark:text-[var(--text)] truncate leading-[1.35]">
                            {order.created_by_name || 'System'}
                          </div>
                        </td>
                      )}

                      {/* OWNER-ONLY ADDITIONAL FINANCIAL COLUMNS (when Financial View is active) */}
                      {financialMetrics && (
                        <>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] font-medium text-[#202B38] dark:text-[var(--text)]`}>
                            {formatMoney(financialMetrics.product_sales)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] text-[#667085] dark:text-[var(--text-secondary)]`}>
                            {formatMoney(financialMetrics.product_cost_cogs)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] text-[#202B38] dark:text-[var(--text)]`}>
                            {formatMoney(financialMetrics.delivery_income)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px]`}>
                            {financialMetrics.courier_fee_confirmed &&
                            financialMetrics.actual_courier_charge !== null ? (
                              <span className="font-medium text-[#202B38] dark:text-[var(--text)]">
                                {formatMoney(financialMetrics.actual_courier_charge)}
                              </span>
                            ) : isCourier ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                                title={`Estimated: ৳${Math.round(financialMetrics.estimated_courier_charge).toLocaleString()}`}
                              >
                                Est {formatMoney(financialMetrics.estimated_courier_charge)}
                              </span>
                            ) : (
                              <span className="text-[#667085] dark:text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_cod_fee !== null
                              ? formatMoney(financialMetrics.courier_cod_fee)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_vat_fee !== null
                              ? formatMoney(financialMetrics.courier_vat_fee)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.courier_other_adjustments !== null
                              ? formatMoney(financialMetrics.courier_other_adjustments)
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] font-medium text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.expected_net_payout !== null
                              ? formatMoney(financialMetrics.expected_net_payout)
                              : isCourier
                              ? 'Pending'
                              : '—'}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] font-medium text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.actual_payout_received !== null ? (
                              formatMoney(financialMetrics.actual_payout_received)
                            ) : financialMetrics.settlement_batch_number ? (
                              <span
                                className="text-[11px] text-[#92400E] dark:text-amber-300"
                                title={`Batch ${financialMetrics.settlement_batch_number} variance: ৳${financialMetrics.settlement_batch_discrepancy ?? 0}`}
                              >
                                In Batch
                              </span>
                            ) : isCourier ? (
                              <span className="text-[11px] text-[#667085] dark:text-[var(--text-muted)]">Pending</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px]`}>
                            {financialMetrics.settlement_variance !== null ? (
                              <span
                                className={`font-medium ${
                                  financialMetrics.settlement_variance === 0
                                    ? 'text-[#065F46] dark:text-emerald-400'
                                    : financialMetrics.settlement_variance > 0
                                    ? 'text-[#1E40AF] dark:text-blue-400'
                                    : 'text-[#991B1B] dark:text-rose-400'
                                }`}
                              >
                                {financialMetrics.settlement_variance > 0 ? '+' : ''}
                                {formatMoney(financialMetrics.settlement_variance)}
                              </span>
                            ) : financialMetrics.settlement_batch_discrepancy !== null &&
                              financialMetrics.settlement_batch_discrepancy !== undefined ? (
                              <span className="text-[11px] text-[#92400E] dark:text-amber-300">
                                Batch {formatMoney(financialMetrics.settlement_batch_discrepancy)}
                              </span>
                            ) : (
                              <span className="text-[#667085] dark:text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                          <td className={`${cellBaseClass} text-center`}>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border whitespace-nowrap ${
                                financialMetrics.settlement_status === 'Settled'
                                  ? 'bg-[#ECFDF3] text-[#065F46] border-[#A7F3D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                                  : financialMetrics.settlement_status === 'Discrepancy' ||
                                    financialMetrics.settlement_status === 'Cancelled'
                                  ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                                  : financialMetrics.settlement_status === 'Draft Batch'
                                  ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                  : 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {financialMetrics.settlement_status}
                            </span>
                          </td>
                          <td
                            className={`${cellBaseClass} text-right font-num text-[12px] font-semibold ${
                              financialMetrics.net_contribution_profit >= 0
                                ? 'text-[#065F46] dark:text-emerald-400'
                                : 'text-[#991B1B] dark:text-rose-400'
                            }`}
                          >
                            {formatMoney(financialMetrics.net_contribution_profit)}
                          </td>
                          <td className={`${cellBaseClass} text-right font-num text-[12px] font-medium text-[#202B38] dark:text-[var(--text)]`}>
                            {financialMetrics.margin_percent.toFixed(1)}%
                          </td>
                        </>
                      )}

                      {/* Quick Actions Utility Column (separate from 13 business columns) */}
                      <td
                        className={`${cellBaseClass} text-center whitespace-nowrap`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="p-1.5 rounded-md text-[#667085] hover:text-[#193653] hover:bg-[#F3F4F6] dark:hover:bg-[var(--surface-hover)] cursor-pointer"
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
                            className="p-1.5 rounded-md text-[#667085] hover:text-[#193653] hover:bg-[#F3F4F6] dark:hover:bg-[var(--surface-hover)] cursor-pointer"
                            title={
                              order.order_type === 'merchant_fulfillment'
                                ? 'Print Merchant Sticker'
                                : 'Print Invoice'
                            }
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          {canBookSteadfast && (
                            <button
                              type="button"
                              onClick={(e) => handleBookSingle(e, order)}
                              disabled={bookingOrderIds.has(order.id) || isProcessingBulk}
                              className="p-1.5 rounded-md text-[#1E40AF] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] cursor-pointer disabled:opacity-50"
                              title={
                                bookingOrderIds.has(order.id)
                                  ? 'Booking with Steadfast...'
                                  : 'Book Steadfast Courier'
                              }
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canDeliverDirect && (
                            <button
                              type="button"
                              onClick={(e) => openDeliverModal(e, order)}
                              className="p-1.5 rounded-md text-[#065F46] bg-[#ECFDF3] hover:bg-[#D1FAE5] border border-[#A7F3D0] cursor-pointer"
                              title="Mark as Delivered & Recognize Revenue"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canAdjustFinancials && (
                            <button
                              type="button"
                              onClick={() => setFinancialAdjOrder(order)}
                              className="p-1.5 rounded-md text-[#667085] hover:text-[#193653] hover:bg-[#F3F4F6] dark:hover:bg-[var(--surface-hover)] cursor-pointer"
                              title="Owner Financial Adjustment"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canCancelOrders &&
                            order.status !== 'cancelled' &&
                            order.status !== 'delivered' &&
                            order.status !== 'returned' && (
                              <button
                                type="button"
                                onClick={() => setCancellationTarget(order)}
                                className="p-1.5 rounded-md text-[#667085] hover:text-[#991B1B] hover:bg-[#FEF2F2] cursor-pointer"
                                title="Cancel Order"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination Footer */}
      {displayedOrders.length > 0 && (
        <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E5E7EB] dark:border-[var(--border)] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12px] text-[#667085] dark:text-[var(--text-secondary)] font-num whitespace-nowrap">
            Showing {(currentPage - 1) * effectivePageSize + 1}–
            {Math.min(currentPage * effectivePageSize, serverTotal)} of {serverTotal}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="p-1.5 rounded-lg border border-[#E5E7EB] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] disabled:opacity-30 transition-colors cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-[12px] font-num text-[#202B38] dark:text-[var(--text)] px-2 font-medium">
              Page {currentPage} of {serverTotalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage(Math.min(serverTotalPages, currentPage + 1))}
              disabled={currentPage >= serverTotalPages}
              className="p-1.5 rounded-lg border border-[#E5E7EB] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] hover:bg-[#F5F7FA] dark:hover:bg-[var(--surface-hover)] disabled:opacity-30 transition-colors cursor-pointer"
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
              className="erp-select text-[12px] ml-2"
              aria-label="Orders per page"
            >
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 0 ? 'All' : `${opt} / page`}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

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

            <div className="grid grid-cols-2 gap-3">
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
