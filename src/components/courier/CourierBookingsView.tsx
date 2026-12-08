import React, { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import {
  Truck,
  Search,
  AlertCircle,
  Clock,
  RefreshCw,
  Plus,
  Scale,
  Terminal,
  Settings2,
  Play,
  Copy,
  Eye,
  Check,
  Zap,
  Package,
  Pencil,
  AlertTriangle,
  History,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
  Wallet,
  ArrowUpRight,
  Lock,
  CheckCircle2,
  X,
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { apiFetch, parseJsonResponse, tryParseJsonResponse } from "../../lib/fetchAuth";
import { COURIER_PROVIDER_LABELS } from "../../lib/orderFinancials";
import {
  CourierBooking,
  CourierBookingStatus,
  CourierWebhookLog,
  CourierRetryEntry,
  CourierProviderId,
  CourierProviderDescriptor,
  CourierPricingAgreement,
  CourierReturnRequest,
  CourierConnectionState,
} from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Modal } from "../common/Modal";
import { CourierSettlementBatchesTab } from "./CourierSettlementBatchesTab";
import { CustomerReturnsView } from "../returns/CustomerReturnsView";

const LazyCourierOverviewAnalytics = React.lazy(() =>
  import("./CourierOverviewAnalytics").then((m) => ({
    default: m.CourierOverviewAnalytics,
  }))
);

export type CourierSection =
  | "overview"
  | "shipments"
  | "settlements"
  | "charge_reconciliation"
  | "returns_rto"
  | "settings";

const PATH_TO_SECTION: Record<string, CourierSection> = {
  "/courier": "overview",
  "/courier/overview": "overview",
  "/courier/bookings": "shipments",
  "/courier/tracking": "shipments",
  "/courier/settlements": "settlements",
  "/courier/charge-reconciliation": "charge_reconciliation",
  "/courier/reconciliation": "charge_reconciliation",
  "/courier/rto": "returns_rto",
  "/courier/settings": "settings",
};

const SECTION_TO_PATH: Record<CourierSection, string> = {
  overview: "/courier/overview",
  shipments: "/courier/bookings",
  settlements: "/courier/settlements",
  charge_reconciliation: "/courier/charge-reconciliation",
  returns_rto: "/courier/rto",
  settings: "/courier/settings",
};

const SECTION_TITLES: Record<CourierSection, string> = {
  overview: "Overview",
  shipments: "Shipments",
  settlements: "COD & Settlements",
  charge_reconciliation: "Charge Reconciliation",
  returns_rto: "Returns & RTO",
  settings: "Courier Settings",
};

function getConnectionMeta(state?: CourierConnectionState) {
  switch (state) {
    case "live_connected":
      return {
        label: "Live Connected",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        bannerClass:
          "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200",
        desc: "Authenticated with Steadfast V1 live merchant gateway.",
      };
    case "simulation":
      return {
        label: "Simulation Mode",
        badgeClass:
          "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        bannerClass:
          "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200",
        desc: "Running in internal ERP simulation mode. No live Steadfast merchant calls or real consignments are sent.",
      };
    case "error":
      return {
        label: "Error",
        badgeClass:
          "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
        bannerClass:
          "bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200",
        desc: "Live Steadfast API health check reported an error.",
      };
    case "disconnected":
    default:
      return {
        label: "Disconnected",
        badgeClass:
          "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
        bannerClass:
          "bg-slate-500/10 border-slate-500/30 text-slate-800 dark:text-slate-200",
        desc: "Live mode is selected, but valid Steadfast Api-Key and Secret-Key are not configured yet.",
      };
  }
}

export const CourierBookingsView: React.FC<{
  embeddedMode?: boolean;
  initialSection?: CourierSection;
}> = ({ embeddedMode = false, initialSection = "overview" }) => {
  const {
    orders,
    courierBookings,
    courierRetryQueue,
    reconciliationSummary,
    courierWebhookLogs,
    courierApiConfig,
    activePath,
    setActivePath,
    syncCourierStatus,
    refreshCourierBookingStatus,
    reconcileCourierPayout,
    calculateCourierCharge,
    syncAllCourierBookings,
    bookCourier,
    bulkBookCourier,
    retryCourierBooking,
    retryAllCourierBookings,
    manualBookCourier,
    simulateCourierWebhook,
    updateCourierApiConfig,
    testCourierApiConnection,
    fetchCourierHealth,
    fetchCourierReturnRequests,
    createCourierReturnRequest,
    syncCourierReturnRequests,
    fetchCourierPayments,
    toggleCourierProvider,
    updateCourierActualChargeManual,
    resolveCourierChargeConflict,
    refreshAll,
    accounts,
  } = useApp();
  const { currentUser, can } = useAuth();

  const canManageSettings = can("manage_courier") || can("system_settings");
  const canManageReturns = can("manage_courier") || can("process_returns");
  const isOwner = currentUser?.role === "Owner";

  const [localSection, setLocalSection] = useState<CourierSection>(initialSection);

  const activeSection: CourierSection = useMemo(() => {
    if (embeddedMode) return localSection;
    const mapped = PATH_TO_SECTION[activePath] || initialSection;
    if (mapped === "settings" && !canManageSettings) return "overview";
    return mapped;
  }, [embeddedMode, localSection, activePath, initialSection, canManageSettings]);

  const navigateSection = (sec: CourierSection) => {
    if (sec === "settings" && !canManageSettings) return;
    if (embeddedMode) {
      setLocalSection(sec);
    } else {
      setActivePath(SECTION_TO_PATH[sec]);
    }
  };

  // Global feedback banner (avoids window.alert)
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const showSuccess = (text: string) => setFeedback({ type: "success", text });
  const showError = (text: string) => setFeedback({ type: "error", text });

  // Filters (default Steadfast-first)
  const [searchTerm, setSearchTerm] = useState("");
  const [providerFilter, setProviderFilter] = useState<"all" | CourierProviderId>("steadfast");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [payoutFilter, setPayoutFilter] = useState<string>("all");
  const [chargeFilter, setChargeFilter] = useState<string>("all");

  // Selection & Bulk Booking
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isBulkBooking, setIsBulkBooking] = useState(false);
  const [bulkResultSummary, setBulkResultSummary] = useState<any>(null);
  const [bookingOrderId, setBookingOrderId] = useState<string | null>(null);
  const [refreshingBookingId, setRefreshingBookingId] = useState<string | null>(null);

  // Modals & Working State
  const [selectedBooking, setSelectedBooking] = useState<CourierBooking | null>(null);
  const [isReconcileModalOpen, setIsReconcileModalOpen] = useState(false);
  const [isCalcModalOpen, setIsCalcModalOpen] = useState(false);
  const [isSyncingBatch, setIsSyncingBatch] = useState(false);

  // Manual Actual Charge Modal State
  const [isManualChargeModalOpen, setIsManualChargeModalOpen] = useState(false);
  const [editingChargeBooking, setEditingChargeBooking] = useState<CourierBooking | null>(null);
  const [manualChargeValue, setManualChargeValue] = useState<number>(70);
  const [manualChargeNotes, setManualChargeNotes] = useState<string>("");
  const [isSavingManualCharge, setIsSavingManualCharge] = useState(false);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);

  // Outage Retry Queue & Manual Portal Tracking Entry State
  const [isRetryingAllQueue, setIsRetryingAllQueue] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);
  const [manualPortalEntry, setManualPortalEntry] = useState<CourierRetryEntry | null>(null);
  const [portalCid, setPortalCid] = useState("");
  const [portalTracking, setPortalTracking] = useState("");
  const [portalCharge, setPortalCharge] = useState("");
  const [portalNotes, setPortalNotes] = useState("");
  const [isSavingPortal, setIsSavingPortal] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  // Webhook Simulator State
  const [isSimulatorModalOpen, setIsSimulatorModalOpen] = useState(false);
  const [simConsignment, setSimConsignment] = useState("");
  const [simStatus, setSimStatus] = useState("delivered");
  const [simActualCharge, setSimActualCharge] = useState<number>(70);
  const [simCod, setSimCod] = useState<number>(3370);
  const [simNotes, setSimNotes] = useState("Delivered via local delivery rider");
  const [simResponse, setSimResponse] = useState<any>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  // Webhook Detail Modal State
  const [selectedLog, setSelectedLog] = useState<CourierWebhookLog | null>(null);
  const [copiedLogId, setCopiedLogId] = useState<string | null>(null);

  // Steadfast Health & Balance
  const [healthSnapshot, setHealthSnapshot] = useState<any>(null);
  const [isRefreshingHealth, setIsRefreshingHealth] = useState(false);

  // Steadfast Payments / Payouts Lookup
  const [paymentsData, setPaymentsData] = useState<any>(null);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);

  // Steadfast Return Requests (/create_return_request & /get_return_request)
  const [returnRequests, setReturnRequests] = useState<CourierReturnRequest[]>([]);
  const [loadingReturnRequests, setLoadingReturnRequests] = useState(false);
  const [syncingReturnRequests, setSyncingReturnRequests] = useState(false);
  const [creatingReturnRequest, setCreatingReturnRequest] = useState(false);
  const [retIdentifierType, setRetIdentifierType] = useState<"consignment_id" | "invoice" | "tracking_code">("consignment_id");
  const [retIdentifierValue, setRetIdentifierValue] = useState("");
  const [retReason, setRetReason] = useState("");

  // Carrier Config State — NEVER initialize fake demo keys or overwrite secrets with masked placeholders
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [secretKeyInput, setSecretKeyInput] = useState("");
  const [webhookSecretInput, setWebhookSecretInput] = useState("");
  const [baseUrl, setBaseUrl] = useState(
    courierApiConfig?.base_url || "https://portal.steadfast.com.bd/api/v1"
  );
  const [isLiveMode, setIsLiveMode] = useState(Boolean(courierApiConfig?.is_live));
  const [webhookEnabled, setWebhookEnabled] = useState(courierApiConfig?.webhook_enabled ?? true);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(courierApiConfig?.auto_sync_enabled ?? false);
  const [autoSyncInterval, setAutoSyncInterval] = useState(
    courierApiConfig?.auto_sync_interval_minutes || 30
  );
  const [configTestResult, setConfigTestResult] = useState<any>(null);
  const [isTestingConfig, setIsTestingConfig] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [togglingProvider, setTogglingProvider] = useState<string | null>(null);

  useEffect(() => {
    if (courierApiConfig) {
      if (courierApiConfig.base_url) setBaseUrl(courierApiConfig.base_url);
      setIsLiveMode(Boolean(courierApiConfig.is_live));
      if (courierApiConfig.webhook_enabled !== undefined) {
        setWebhookEnabled(courierApiConfig.webhook_enabled);
      }
      if (courierApiConfig.auto_sync_enabled !== undefined) {
        setAutoSyncEnabled(courierApiConfig.auto_sync_enabled);
      }
      if (courierApiConfig.auto_sync_interval_minutes) {
        setAutoSyncInterval(courierApiConfig.auto_sync_interval_minutes);
      }
    }
  }, [courierApiConfig]);

  // Reconciliation form state
  const [reconPayoutAmount, setReconPayoutAmount] = useState<number>(0);
  const [reconActualCharge, setReconActualCharge] = useState<number>(70);
  const [reconAccountId, setReconAccountId] = useState<string>("acc_bank");
  const [reconNotes, setReconNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Rate calculator state
  const [calcAddress, setCalcAddress] = useState<string>("");
  const [calcWeight, setCalcWeight] = useState<number>(500);
  const [calcResult, setCalcResult] = useState<{ zone: string; actualFee: number } | null>(null);

  // Multi-Courier Providers & Pricing Agreements State
  const [providersList, setProvidersList] = useState<CourierProviderDescriptor[]>([]);
  const [pricingAgreements, setPricingAgreements] = useState<CourierPricingAgreement[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);
  const [isAgreementModalOpen, setIsAgreementModalOpen] = useState(false);
  const [editingAgreement, setEditingAgreement] = useState<CourierPricingAgreement | null>(null);
  const [agreementForm, setAgreementForm] = useState({
    provider: "steadfast" as CourierProviderId,
    effective_from: new Date().toISOString().slice(0, 10),
    effective_to: "",
    inside_dhaka_base: 70,
    sub_dhaka_base: 100,
    outside_dhaka_base: 120,
    base_weight_grams: 1000,
    extra_kg_fee_inside: 20,
    extra_kg_fee_outside: 30,
    cod_fee_percent: 1,
    vat_percent: 0,
    rto_charge_percent: 100,
    active: true,
    notes: "",
  });
  const [savingAgreement, setSavingAgreement] = useState(false);
  const [agreementError, setAgreementError] = useState<string | null>(null);

  const loadProvidersAndTariffs = useCallback(async () => {
    setLoadingProviders(true);
    try {
      const [provRes, agrRes] = await Promise.all([
        apiFetch("/api/courier/providers"),
        apiFetch("/api/courier/pricing-agreements"),
      ]);
      const [provData, agrData] = await Promise.all([
        tryParseJsonResponse<CourierProviderDescriptor[]>(provRes),
        tryParseJsonResponse<CourierPricingAgreement[]>(agrRes),
      ]);
      if (Array.isArray(provData)) {
        setProvidersList(provData);
      }
      if (Array.isArray(agrData)) {
        setPricingAgreements(agrData);
      }
    } catch (err) {
      console.error("Failed to fetch providers & tariffs:", err);
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  const loadHealth = useCallback(
    async (refreshBalance = false) => {
      setIsRefreshingHealth(true);
      try {
        const snap = await fetchCourierHealth(refreshBalance);
        setHealthSnapshot(snap);
        if (refreshBalance) {
          showSuccess(
            snap.connection_state === "live_connected"
              ? `Connected to Steadfast V1${snap.balance != null ? ` · Balance: ৳${Number(snap.balance).toLocaleString()}` : ""}`
              : `Gateway status: ${getConnectionMeta(snap.connection_state).label}`
          );
        }
      } catch (err: any) {
        if (refreshBalance) showError(err.message || "Health check failed");
      } finally {
        setIsRefreshingHealth(false);
      }
    },
    [fetchCourierHealth]
  );

  const loadReturnRequests = useCallback(async () => {
    setLoadingReturnRequests(true);
    try {
      const data = await fetchCourierReturnRequests();
      setReturnRequests(Array.isArray(data) ? data : []);
    } catch {
      // non-blocking
    } finally {
      setLoadingReturnRequests(false);
    }
  }, [fetchCourierReturnRequests]);

  useEffect(() => {
    if (!currentUser) return;
    loadProvidersAndTariffs();
    loadHealth(false);
  }, [currentUser, loadProvidersAndTariffs, loadHealth]);

  useEffect(() => {
    if (!currentUser) return;
    if (activeSection === "returns_rto") {
      loadReturnRequests();
    }
  }, [currentUser, activeSection, loadReturnRequests]);

  // Metrics & Financial Separation
  const totalBookings = courierBookings.length;
  const deliveredBookings = courierBookings.filter((b) => b.status === "delivered");
  const rtoBookings = courierBookings.filter((b) => b.status === "rto");
  const activeBookings = courierBookings.filter((b) =>
    ["in_transit", "booked", "pending"].includes(b.status)
  );
  const hasShipments = totalBookings > 0;
  const deliverySuccessRate = hasShipments
    ? Math.round((deliveredBookings.length / totalBookings) * 100)
    : null;
  const rtoRate = hasShipments ? Math.round((rtoBookings.length / totalBookings) * 100) : null;

  const confirmedBookings = courierBookings.filter((b) => b.actual_charge != null);
  const hasConfirmedCharges = confirmedBookings.length > 0;
  const pendingActualCount = courierBookings.filter((b) => b.actual_charge == null).length;
  const conflictCount = courierBookings.filter((b) => b.pending_api_conflict != null).length;

  const sameDayDeliveredCount = deliveredBookings.filter((b) => {
    if (!b.created_at || !b.updated_at) return false;
    return new Date(b.created_at).toDateString() === new Date(b.updated_at).toDateString();
  }).length;
  const sameDayRate =
    deliveredBookings.length > 0
      ? Math.round((sameDayDeliveredCount / deliveredBookings.length) * 100)
      : 0;

  const totalActualCourier = confirmedBookings.reduce((sum, b) => sum + (b.actual_charge || 0), 0);
  const totalCustDeliveryConfirmed = confirmedBookings.reduce((sum, b) => sum + b.delivery_charge, 0);
  const netDeliveryVariance = hasConfirmedCharges
    ? reconciliationSummary?.net_delivery_variance ?? totalCustDeliveryConfirmed - totalActualCourier
    : null;
  const courierReceivable = accounts.find((a) => a.id === "acc_courier_rec")?.balance || 0;
  const operationalUnsettledCod = courierBookings
    .filter((b) => b.status === "delivered" && b.payout_status !== "reconciled")
    .reduce((s, b) => s + (b.actual_cod_collected ?? b.cod_amount ?? 0), 0);
  const glOperationalMismatch = Math.abs(courierReceivable - operationalUnsettledCod) >= 1;

  const expectedCodTotal =
    reconciliationSummary?.total_cod_expected ??
    courierBookings.reduce((s, b) => s + (b.cod_amount || 0), 0);
  const actualCodCollected =
    reconciliationSummary?.total_cod_collected ??
    deliveredBookings.reduce((s, b) => s + (b.cod_amount ?? 0), 0);
  const expectedNetPayout =
    reconciliationSummary?.expected_net_payout ?? Math.max(0, actualCodCollected - totalActualCourier);
  const actualReceivedPayout =
    reconciliationSummary?.actual_received_payout ??
    courierBookings
      .filter((b) => b.payout_status === "reconciled")
      .reduce((s, b) => s + (b.payout_amount || 0), 0);
  const outstandingPayout =
    reconciliationSummary?.outstanding_payout ??
    Math.max(0, expectedNetPayout - actualReceivedPayout);
  const settlementDiscrepancy = reconciliationSummary?.settlement_discrepancy ?? 0;

  // Ready-to-Book Steadfast Queue (confirmed/packed external steadfast orders not yet booked)
  const readyForSteadfastOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.status === "confirmed" || o.status === "packed") &&
          o.fulfillment_method === "steadfast" &&
          !o.courier_booked &&
          !o.courier_consignment_id
      ),
    [orders]
  );

  const filteredBookings = useMemo(() => {
    return courierBookings.filter((b) => {
      const bProvider = b.courier_provider || "steadfast";
      if (providerFilter !== "all" && bProvider !== providerFilter) return false;
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (zoneFilter !== "all" && b.delivery_zone !== zoneFilter) return false;
      if (payoutFilter !== "all" && b.payout_status !== payoutFilter) return false;
      if (chargeFilter === "confirmed" && b.actual_charge == null) return false;
      if (chargeFilter === "pending" && b.actual_charge != null) return false;
      if (chargeFilter === "conflict" && !b.pending_api_conflict) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchInv = b.invoice_number.toLowerCase().includes(q);
        const matchCons = (b.consignment_no || "").toLowerCase().includes(q);
        const matchCust = b.customer_name.toLowerCase().includes(q);
        const matchPhone = b.customer_phone.includes(q);
        if (!matchInv && !matchCons && !matchCust && !matchPhone) return false;
      }
      return true;
    });
  }, [courierBookings, providerFilter, statusFilter, zoneFilter, payoutFilter, chargeFilter, searchTerm]);

  const effectiveConnectionState: CourierConnectionState =
    healthSnapshot?.connection_state || courierApiConfig?.connection_state || "simulation";
  const connectionMeta = getConnectionMeta(effectiveConnectionState);
  const currentBalance =
    healthSnapshot?.balance !== undefined ? healthSnapshot.balance : courierApiConfig?.last_balance;

  const enabledProvidersMap = courierApiConfig?.enabled_providers || {
    steadfast: true,
    pathao: false,
    carrybee: false,
  };

  // Handlers
  const handleToggleSelectOrder = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const handleBulkBookSelected = async () => {
    if (selectedOrderIds.length === 0) return;
    setIsBulkBooking(true);
    setBulkResultSummary(null);
    try {
      const res = await bulkBookCourier(selectedOrderIds);
      setBulkResultSummary(res);
      setSelectedOrderIds([]);
      showSuccess(
        `Bulk Steadfast booking finished: ${res.booked_count} booked${
          res.already_booked_count ? `, ${res.already_booked_count} already booked` : ""
        }${res.failed_count ? `, ${res.failed_count} failed` : ""}.`
      );
    } catch (err: any) {
      showError(err.message || "Bulk Steadfast booking failed");
    } finally {
      setIsBulkBooking(false);
    }
  };

  const handleSingleBookOrder = async (orderId: string) => {
    setBookingOrderId(orderId);
    try {
      const updated = await bookCourier(orderId);
      showSuccess(
        `Booked ${updated.invoice_number} with Steadfast (CID: ${updated.courier_consignment_id}, Tracking: ${updated.courier_tracking_code}).`
      );
    } catch (err: any) {
      showError(err.message || "Steadfast booking failed");
    } finally {
      setBookingOrderId(null);
    }
  };

  const handleRefreshSingleStatus = async (booking: CourierBooking) => {
    setRefreshingBookingId(booking.id);
    try {
      const res = await refreshCourierBookingStatus(booking.id, true);
      if (selectedBooking && selectedBooking.id === booking.id && res.booking) {
        setSelectedBooking(res.booking);
      }
      showSuccess(
        res.updated
          ? `Updated tracking for ${booking.consignment_no}: ${res.booking.status} (${res.booking.carrier_status_raw || "synced"}).`
          : `Checked ${booking.consignment_no} — status unchanged (${booking.status}).`
      );
    } catch (err: any) {
      showError(err.message || "Failed to refresh tracking status");
    } finally {
      setRefreshingBookingId(null);
    }
  };

  const handleBatchSync = async () => {
    setIsSyncingBatch(true);
    try {
      const res = await syncAllCourierBookings();
      showSuccess(
        `Steadfast sync complete: ${res.total_checked} checked, ${res.updated_count} updated${
          res.skipped_cooldown ? `, ${res.skipped_cooldown} skipped (cooldown)` : ""
        }${res.stopped_for_rate_limit ? " — paused on rate limit (429)." : "."}`
      );
    } catch (err: any) {
      showError(err.message || "Failed to sync with Steadfast API");
    } finally {
      setIsSyncingBatch(false);
    }
  };

  const handleFetchPayments = async () => {
    setLoadingPayments(true);
    setPaymentsError(null);
    try {
      const res = await fetchCourierPayments();
      setPaymentsData(res);
    } catch (err: any) {
      setPaymentsError(err.message || "Failed to fetch Steadfast payouts");
    } finally {
      setLoadingPayments(false);
    }
  };

  const handleCreateReturnRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retIdentifierValue.trim()) {
      showError("Please enter a Consignment ID, Invoice Number, or Tracking Code.");
      return;
    }
    setCreatingReturnRequest(true);
    try {
      const payload: any = { reason: retReason.trim() || undefined };
      payload[retIdentifierType] = retIdentifierValue.trim();
      const created = await createCourierReturnRequest(payload);
      setRetIdentifierValue("");
      setRetReason("");
      await loadReturnRequests();
      showSuccess(
        `Steadfast return request created (${created.invoice || created.consignment_id || created.tracking_code}) · Status: ${created.status}`
      );
    } catch (err: any) {
      showError(err.message || "Failed to create Steadfast return request");
    } finally {
      setCreatingReturnRequest(false);
    }
  };

  const handleSyncReturnRequests = async () => {
    setSyncingReturnRequests(true);
    try {
      const res = await syncCourierReturnRequests();
      setReturnRequests(Array.isArray(res.items) ? res.items : []);
      showSuccess(`Synchronized ${res.synced_count} return request(s) from Steadfast.`);
    } catch (err: any) {
      showError(err.message || "Failed to sync Steadfast return requests");
    } finally {
      setSyncingReturnRequests(false);
    }
  };

  const handleToggleProvider = async (providerId: CourierProviderId, nextEnabled: boolean) => {
    setTogglingProvider(providerId);
    try {
      await toggleCourierProvider(providerId, nextEnabled);
      await loadProvidersAndTariffs();
      showSuccess(
        `${COURIER_PROVIDER_LABELS[providerId]} is now ${nextEnabled ? "enabled" : "disabled"}.`
      );
    } catch (err: any) {
      showError(err.message || "Failed to update provider status");
    } finally {
      setTogglingProvider(null);
    }
  };

  const handleOpenManualChargeModal = (booking: CourierBooking) => {
    setEditingChargeBooking(booking);
    setManualChargeValue(booking.actual_charge ?? booking.estimated_charge ?? 70);
    setManualChargeNotes(
      booking.actual_charge != null
        ? "Manual adjustment based on Steadfast courier invoice"
        : "Initial confirmed carrier charge entered manually"
    );
    setIsManualChargeModalOpen(true);
  };

  const handleSaveManualCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChargeBooking) return;
    setIsSavingManualCharge(true);
    try {
      const updated = await updateCourierActualChargeManual(
        editingChargeBooking.id,
        Number(manualChargeValue),
        manualChargeNotes
      );
      if (selectedBooking && selectedBooking.id === editingChargeBooking.id) {
        setSelectedBooking(updated);
      }
      setIsManualChargeModalOpen(false);
      setEditingChargeBooking(null);
      showSuccess(`Recorded confirmed actual fee ৳${updated.actual_charge} for ${updated.consignment_no}.`);
    } catch (err: any) {
      showError(err.message || "Failed to update courier charge");
    } finally {
      setIsSavingManualCharge(false);
    }
  };

  const handleResolveConflict = async (bookingId: string, resolution: "accept_api" | "keep_manual") => {
    setIsResolvingConflict(true);
    try {
      const updated = await resolveCourierChargeConflict(
        bookingId,
        resolution,
        `Resolved conflict by selecting ${resolution === "accept_api" ? "Steadfast API" : "Manual entry"}`
      );
      if (selectedBooking && selectedBooking.id === bookingId) {
        setSelectedBooking(updated);
      }
      showSuccess(`Resolved charge conflict on ${updated.consignment_no}.`);
    } catch (err: any) {
      showError(err.message || "Failed to resolve conflict");
    } finally {
      setIsResolvingConflict(false);
    }
  };

  const handleOpenReconcile = (booking: CourierBooking) => {
    setSelectedBooking(booking);
    const effectiveActual = booking.actual_charge ?? booking.estimated_charge ?? 70;
    setReconActualCharge(effectiveActual);
    setReconPayoutAmount(booking.cod_amount - effectiveActual);
    setReconNotes(`COD Payout Settlement for Consignment ${booking.consignment_no}`);
    setIsReconcileModalOpen(true);
  };

  const handleExecuteReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBooking) return;
    setIsSubmitting(true);
    try {
      if (selectedBooking.actual_charge == null) {
        await updateCourierActualChargeManual(
          selectedBooking.id,
          Number(reconActualCharge),
          "Confirmed during payout reconciliation settlement"
        );
      }
      await reconcileCourierPayout(
        selectedBooking.id,
        reconPayoutAmount,
        reconAccountId,
        reconNotes
      );
      setIsReconcileModalOpen(false);
      await refreshAll();
      showSuccess(`Reconciled COD payout for ${selectedBooking.consignment_no}.`);
    } catch (err: any) {
      showError(err.message || "Reconciliation failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCalculateRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calcAddress) return;
    try {
      const res = await calculateCourierCharge(calcAddress, calcWeight);
      setCalcResult(res);
    } catch (err: any) {
      showError(err.message || "Rate calculation failed");
    }
  };

  const handleOpenSimulator = () => {
    const firstActive =
      courierBookings.find((b) => b.status === "in_transit" || b.status === "booked") ||
      courierBookings[0];
    if (firstActive) {
      setSimConsignment(firstActive.consignment_no);
      setSimCod(firstActive.cod_amount);
      setSimActualCharge(firstActive.actual_charge ?? firstActive.estimated_charge ?? 70);
    }
    setSimResponse(null);
    setIsSimulatorModalOpen(true);
  };

  const handleTriggerSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simConsignment) return;
    setIsSimulating(true);
    setSimResponse(null);
    try {
      const res = await simulateCourierWebhook({
        consignment_no: simConsignment,
        status: simStatus,
        actual_charge: Number(simActualCharge),
        cod_amount: Number(simCod),
        notes: simNotes,
      });
      setSimResponse(res);
    } catch (err: any) {
      showError(err.message || "Simulation error");
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    try {
      const payload: Record<string, any> = {
        base_url: baseUrl.trim() || "https://portal.steadfast.com.bd/api/v1",
        is_live: isLiveMode,
        webhook_enabled: webhookEnabled,
        auto_sync_enabled: autoSyncEnabled,
        auto_sync_interval_minutes: Number(autoSyncInterval),
      };
      // Only transmit new secret values; never send masked '••••' placeholders
      if (apiKeyInput.trim() && !apiKeyInput.includes("••••")) {
        payload.api_key = apiKeyInput.trim();
      }
      if (secretKeyInput.trim() && !secretKeyInput.includes("••••")) {
        payload.secret_key = secretKeyInput.trim();
      }
      if (webhookSecretInput.trim() && !webhookSecretInput.includes("••••")) {
        payload.webhook_secret = webhookSecretInput.trim();
      }
      await updateCourierApiConfig(payload);
      setApiKeyInput("");
      setSecretKeyInput("");
      setWebhookSecretInput("");
      await loadHealth(false);
      showSuccess("Steadfast API configuration & webhook settings saved securely.");
    } catch (err: any) {
      showError(err.message || "Failed to save configuration");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTestingConfig(true);
    setConfigTestResult(null);
    try {
      const res = await testCourierApiConnection();
      setConfigTestResult(res);
      await loadHealth(false);
    } catch (err: any) {
      setConfigTestResult({ success: false, message: err.message });
    } finally {
      setIsTestingConfig(false);
    }
  };

  const handleOpenCreateAgreement = (providerId: CourierProviderId = "steadfast") => {
    setEditingAgreement(null);
    setAgreementForm({
      provider: providerId,
      effective_from: new Date().toISOString().slice(0, 10),
      effective_to: "",
      inside_dhaka_base: 70,
      sub_dhaka_base: 100,
      outside_dhaka_base: 120,
      base_weight_grams: 1000,
      extra_kg_fee_inside: 20,
      extra_kg_fee_outside: 30,
      cod_fee_percent: 1,
      vat_percent: 0,
      rto_charge_percent: 100,
      active: true,
      notes: "",
    });
    setAgreementError(null);
    setIsAgreementModalOpen(true);
  };

  const handleOpenEditAgreement = (agr: CourierPricingAgreement) => {
    setEditingAgreement(agr);
    setAgreementForm({
      provider: agr.provider,
      effective_from: agr.effective_from,
      effective_to: agr.effective_to || "",
      inside_dhaka_base: agr.inside_dhaka_base,
      sub_dhaka_base: agr.sub_dhaka_base,
      outside_dhaka_base: agr.outside_dhaka_base,
      base_weight_grams: agr.base_weight_grams,
      extra_kg_fee_inside: agr.extra_kg_fee_inside,
      extra_kg_fee_outside: agr.extra_kg_fee_outside,
      cod_fee_percent: agr.cod_fee_percent,
      vat_percent: agr.vat_percent,
      rto_charge_percent: agr.rto_charge_percent,
      active: agr.active,
      notes: agr.notes || "",
    });
    setAgreementError(null);
    setIsAgreementModalOpen(true);
  };

  const handleSaveAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgreement(true);
    setAgreementError(null);
    try {
      const payload = {
        ...agreementForm,
        effective_to: agreementForm.effective_to.trim() || null,
        inside_dhaka_base: Number(agreementForm.inside_dhaka_base),
        sub_dhaka_base: Number(agreementForm.sub_dhaka_base),
        outside_dhaka_base: Number(agreementForm.outside_dhaka_base),
        base_weight_grams: Number(agreementForm.base_weight_grams),
        extra_kg_fee_inside: Number(agreementForm.extra_kg_fee_inside),
        extra_kg_fee_outside: Number(agreementForm.extra_kg_fee_outside),
        cod_fee_percent: Number(agreementForm.cod_fee_percent),
        vat_percent: Number(agreementForm.vat_percent),
        rto_charge_percent: Number(agreementForm.rto_charge_percent),
      };
      const url = editingAgreement
        ? `/api/courier/pricing-agreements/${editingAgreement.id}`
        : "/api/courier/pricing-agreements";
      const method = editingAgreement ? "PUT" : "POST";
      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await parseJsonResponse(res, "Failed to save tariff agreement");
      await loadProvidersAndTariffs();
      setIsAgreementModalOpen(false);
    } catch (err: any) {
      setAgreementError(err.message || "Error saving tariff agreement");
    } finally {
      setSavingAgreement(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLogId(id);
    setTimeout(() => setCopiedLogId(null), 2000);
  };

  const isSameDay = (b: CourierBooking) => {
    if (b.status !== "delivered" || !b.created_at || !b.updated_at) return false;
    return new Date(b.created_at).toDateString() === new Date(b.updated_at).toDateString();
  };

  return (
    <div className="space-y-3 erp-page-workspace" id="courier-bookings-view">
      {!embeddedMode && (
        <PageHeader
          title={SECTION_TITLES[activeSection]}
          className="!mb-1"
          actions={
            <>
              <button
                type="button"
                onClick={handleBatchSync}
                disabled={isSyncingBatch}
                className="erp-btn-secondary"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingBatch ? "animate-spin" : ""}`} />
                {isSyncingBatch ? "Syncing..." : "Sync Active"}
              </button>
              <button
                type="button"
                onClick={() => setIsCalcModalOpen(true)}
                className="erp-btn-primary"
              >
                <Scale className="w-3.5 h-3.5" />
                Rate Estimator
              </button>
            </>
          }
        />
      )}

      {/* Global inline feedback banner */}
      {feedback && (
        <div
          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
              : feedback.type === "error"
              ? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
              : "bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-75 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ============================================================
          SECTION 1: OVERVIEW
         ============================================================ */}
      {activeSection === "overview" && (
        <div className="space-y-3">
          {/* Compact Steadfast Gateway Status Strip */}
          <div className="px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                {effectiveConnectionState === "live_connected" ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                )}
                <span>Steadfast V1</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${connectionMeta.badgeClass}`}>
                  {connectionMeta.label}
                </span>
              </div>

              <span className="hidden sm:inline text-[var(--border)]">|</span>

              <span className="text-[11px] text-[var(--text-muted)]">
                Webhook:{" "}
                <strong className={webhookEnabled ? "text-[var(--status-green)]" : "text-[var(--text-secondary)]"}>
                  {webhookEnabled ? "Enabled" : "Disabled"}
                </strong>
              </span>

              <span className="hidden sm:inline text-[var(--border)]">|</span>

              <span className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1 font-num">
                <Wallet className="w-3 h-3 text-[var(--accent)]" />
                Balance:{" "}
                <strong className="text-[var(--text)]">
                  {currentBalance !== null && currentBalance !== undefined
                    ? `৳${Number(currentBalance).toLocaleString()}`
                    : effectiveConnectionState === "live_connected"
                    ? "Check Balance"
                    : "Simulation / N/A"}
                </strong>
              </span>

              {(healthSnapshot?.last_health_check_at || courierApiConfig?.last_health_check_at) && (
                <>
                  <span className="hidden md:inline text-[var(--border)]">|</span>
                  <span className="text-[11px] text-[var(--text-muted)] font-num">
                    Checked:{" "}
                    {new Date(
                      healthSnapshot?.last_health_check_at || courierApiConfig?.last_health_check_at || ""
                    ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </>
              )}

              {courierApiConfig?.using_demo_credentials && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                  Demo keys blocked in Live Mode
                </span>
              )}

              {(healthSnapshot?.last_error || courierApiConfig?.last_error) && effectiveConnectionState === "error" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25">
                  {healthSnapshot?.last_error || courierApiConfig?.last_error}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => loadHealth(true)}
                disabled={isRefreshingHealth}
                className="erp-btn-secondary py-1.5 px-2.5 text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingHealth ? "animate-spin" : ""}`} />
                {isRefreshingHealth ? "Checking..." : "Check Health & Balance"}
              </button>

              {canManageSettings && (
                <button
                  type="button"
                  onClick={() => navigateSection("settings")}
                  className="erp-btn-primary py-1.5 px-2.5 text-xs"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  Configure Gateway
                </button>
              )}
            </div>
          </div>

          {/* Operational & Financial Separation KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Active Shipments</div>
              <div className="text-lg font-bold font-num text-[var(--text)] leading-tight">{activeBookings.length}</div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{totalBookings} total · {readyForSteadfastOrders.length} ready</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Delivered Rate</div>
              <div className={`text-lg font-bold font-num leading-tight ${hasShipments ? "text-[var(--status-green)]" : "text-[var(--text-muted)]"}`}>
                {deliverySuccessRate !== null ? `${deliverySuccessRate}%` : "—"}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                {hasShipments ? `${deliveredBookings.length} delivered · ${sameDayRate}% same-day` : "No shipments yet"}
              </div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Returns / RTO</div>
              <div className={`text-lg font-bold font-num leading-tight ${rtoBookings.length > 0 ? "text-[var(--status-red)]" : "text-[var(--text)]"}`}>
                {rtoBookings.length}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                {rtoRate !== null ? `${rtoRate}% RTO rate` : "No shipments yet"}
              </div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Expected vs Collected COD</div>
              <div className="text-sm font-bold font-num text-[var(--text)] leading-tight mt-0.5">
                ৳{actualCodCollected.toLocaleString()}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  / ৳{expectedCodTotal.toLocaleString()}
                </span>
              </div>
              <div
                className="text-[10px] text-[var(--text-muted)] flex flex-wrap items-center gap-1 mt-0.5 leading-tight"
                title={
                  glOperationalMismatch
                    ? `GL Account 1100 (Courier Receivable) balance is ৳${courierReceivable.toLocaleString()}, while unsettled operational delivered COD is ৳${operationalUnsettledCod.toLocaleString()}.`
                    : undefined
                }
              >
                <span>GL 1100: ৳{courierReceivable.toLocaleString()}</span>
                {glOperationalMismatch && (
                  <span className="inline-flex items-center gap-0.5 px-1 py-px rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                    ≠ Op. ৳{operationalUnsettledCod.toLocaleString()}
                  </span>
                )}
              </div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Outstanding Payout</div>
              <div className="text-lg font-bold font-num text-[var(--accent)] leading-tight">৳{outstandingPayout.toLocaleString()}</div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">Received: ৳{actualReceivedPayout.toLocaleString()}</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Delivery Variance</div>
              <div
                className={`text-lg font-bold font-num leading-tight ${
                  netDeliveryVariance === null
                    ? "text-[var(--text-muted)]"
                    : netDeliveryVariance >= 0
                    ? "text-[var(--status-green)]"
                    : "text-[var(--status-red)]"
                }`}
              >
                {netDeliveryVariance !== null
                  ? `${netDeliveryVariance >= 0 ? "+" : "-"}৳${Math.abs(netDeliveryVariance).toLocaleString()}`
                  : "—"}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                {!hasConfirmedCharges
                  ? pendingActualCount > 0
                    ? `${pendingActualCount} awaiting actual fee`
                    : "No confirmed charges"
                  : pendingActualCount > 0
                  ? `${pendingActualCount} pending actual fee`
                  : "All charges confirmed"}
              </div>
            </div>
          </div>

          {/* Analytics & Performance (Lazy-loaded 4-chart section below 6 KPI cards) */}
          <Suspense
            fallback={
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-xs text-[var(--text-muted)] text-center">
                Loading Analytics &amp; Performance charts...
              </div>
            }
          >
            <LazyCourierOverviewAnalytics
              dataVersionKey={`${courierBookings.length}:${reconciliationSummary?.actual_received_payout ?? 0}:${reconciliationSummary?.total_actual_courier_charges ?? 0}:${deliveredBookings.length}:${rtoBookings.length}`}
            />
          </Suspense>

          {/* Retry Queue & Charge Alerts */}
          {(conflictCount > 0 || pendingActualCount > 0 || courierRetryQueue.length > 0 || readyForSteadfastOrders.length > 0) && (
            <div className="space-y-2.5">
              {readyForSteadfastOrders.length > 0 && (
                <div className="p-3 bg-[var(--surface)] border border-[var(--border)] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                    <Package className="w-4 h-4 text-[var(--accent)]" />
                    <span>{readyForSteadfastOrders.length} Steadfast order(s) ready for booking / bulk dispatch.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateSection("shipments")}
                    className="erp-btn-primary text-[11px]"
                  >
                    Open Shipments &amp; Bulk Book
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {courierRetryQueue.length > 0 && (
                <div className="p-3 bg-[color-mix(in_srgb,var(--status-red)_8%,var(--surface))] border border-[color-mix(in_srgb,var(--status-red)_32%,transparent)] rounded-xl space-y-2.5 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[var(--status-red)] font-bold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Steadfast Failed / Outage Retry Queue ({courierRetryQueue.length})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {retryFeedback && (
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {retryFeedback}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={isRetryingAllQueue}
                        onClick={async () => {
                          setIsRetryingAllQueue(true);
                          setRetryFeedback(null);
                          try {
                            const res = await retryAllCourierBookings();
                            setRetryFeedback(`Retried: ${res.succeeded} succeeded, ${res.failed} failed`);
                          } catch (err: any) {
                            setRetryFeedback(err.message || "Retry failed");
                          } finally {
                            setIsRetryingAllQueue(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-bold hover:opacity-90 cursor-pointer flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isRetryingAllQueue ? "animate-spin" : ""}`} />
                        <span>{isRetryingAllQueue ? "Retrying..." : "Retry All"}</span>
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--border)] bg-[var(--surface)] rounded-lg border border-[var(--border)]">
                    {courierRetryQueue.map((entry) => {
                      const ord = orders.find((o) => o.id === entry.order_id);
                      const busy = retryingOrderId === entry.order_id;
                      return (
                        <div key={entry.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text)] font-num">
                              {entry.invoice_number} {ord ? `· ${ord.customer_name}` : ""}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              Attempts: {entry.attempt_count} · {entry.last_error}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setRetryingOrderId(entry.order_id);
                                setRetryFeedback(null);
                                try {
                                  const updated = await retryCourierBooking(entry.order_id);
                                  setRetryFeedback(`${entry.invoice_number} booked (${updated.courier_tracking_code}).`);
                                } catch (err: any) {
                                  setRetryFeedback(`${entry.invoice_number}: ${err.message || "Retry failed"}`);
                                } finally {
                                  setRetryingOrderId(null);
                                }
                              }}
                              className="px-2 py-1 rounded bg-[var(--status-amber)] text-white text-[11px] font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                            >
                              {busy ? "Retrying..." : "Retry"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManualPortalEntry(entry);
                                setPortalCid("");
                                setPortalTracking("");
                                setPortalCharge(ord?.delivery_charge ? String(ord.delivery_charge) : "");
                                setPortalNotes("");
                                setPortalError(null);
                              }}
                              className="px-2 py-1 rounded bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text)] text-[11px] font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
                            >
                              Manual Portal Entry
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(conflictCount > 0 || pendingActualCount > 0) && (
                <div className="flex flex-col sm:flex-row gap-2">
                  {conflictCount > 0 && (
                    <div className="flex-1 p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-semibold">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{conflictCount} Steadfast API Charge Conflict(s) require review.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setChargeFilter("conflict");
                          navigateSection("charge_reconciliation");
                        }}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                  {pendingActualCount > 0 && (
                    <div className="flex-1 p-2.5 bg-blue-500/10 border border-blue-500/30 rounded-xl flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400 font-semibold">
                        <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{pendingActualCount} shipment(s) have pending actual carrier charges.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setChargeFilter("pending");
                          navigateSection("charge_reconciliation");
                        }}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Review Charges
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          SECTION 2: SHIPMENTS (Ready Bulk Queue + Shipments Table)
         ============================================================ */}
      {activeSection === "shipments" && (
        <div className="space-y-4">
          {/* Ready for Steadfast Booking Queue */}
          {readyForSteadfastOrders.length > 0 && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-[var(--accent)]" />
                    Ready for Steadfast Booking ({readyForSteadfastOrders.length})
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Select unbooked Steadfast orders to book in one bulk batch (Steadfast V1 bulk-order, up to 500 parcels per request).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedOrderIds(
                        selectedOrderIds.length === readyForSteadfastOrders.length
                          ? []
                          : readyForSteadfastOrders.map((o) => o.id)
                      )
                    }
                    className="erp-btn-secondary text-[11px]"
                  >
                    {selectedOrderIds.length === readyForSteadfastOrders.length ? "Clear All" : "Select All"}
                  </button>
                  <button
                    type="button"
                    disabled={selectedOrderIds.length === 0 || isBulkBooking}
                    onClick={handleBulkBookSelected}
                    className="erp-btn-primary text-[11px] disabled:opacity-50"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {isBulkBooking
                      ? "Booking..."
                      : `Bulk Book Steadfast (${selectedOrderIds.length})`}
                  </button>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto border border-[var(--border)] rounded-lg divide-y divide-[var(--border)]">
                {readyForSteadfastOrders.map((order) => {
                  const checked = selectedOrderIds.includes(order.id);
                  const busy = bookingOrderId === order.id;
                  return (
                    <div
                      key={order.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[var(--surface-sunken)]/60"
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleSelectOrder(order.id)}
                          className="rounded cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="font-bold font-num text-[var(--text)]">
                            {order.invoice_number} · {order.customer_name}
                            <span className="ml-2 text-[10px] font-normal uppercase px-1.5 py-0.2 rounded bg-[var(--surface-sunken)] border border-[var(--border)]">
                              {order.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {order.customer_phone} · {order.delivery_address_text || "—"}
                          </div>
                        </div>
                      </label>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-num font-bold text-[var(--text)]">
                          COD ৳{(order.due_amount ?? order.total).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSingleBookOrder(order.id)}
                          className="erp-btn-secondary text-[11px] px-2.5 py-1"
                        >
                          {busy ? "Booking..." : "Book Single"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {bulkResultSummary && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-[11px] space-y-1">
                  <div className="font-bold text-[var(--text)]">
                    Last Bulk Batch Summary: {bulkResultSummary.booked_count} booked,{" "}
                    {bulkResultSummary.already_booked_count} already booked,{" "}
                    {bulkResultSummary.failed_count} failed
                  </div>
                  {(bulkResultSummary.results || [])
                    .filter((r: any) => r.status === "error")
                    .map((r: any, i: number) => (
                      <div key={i} className="text-[var(--status-red)]">
                        • {r.invoice || r.order_id}: {r.error}
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] sm:flex-none">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Consignment, order #, customer..."
                className="erp-input pl-8 w-full sm:w-64"
              />
            </div>

            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value as any)}
              className="erp-select"
            >
              <option value="steadfast">Steadfast (Default)</option>
              <option value="all">All Couriers</option>
              <option value="pathao" disabled={!enabledProvidersMap.pathao}>
                Pathao {!enabledProvidersMap.pathao ? "(Disabled)" : ""}
              </option>
              <option value="carrybee" disabled={!enabledProvidersMap.carrybee}>
                CarryBee {!enabledProvidersMap.carrybee ? "(Disabled)" : ""}
              </option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="erp-select"
            >
              <option value="all">All Parcel States</option>
              <option value="pending">Pending</option>
              <option value="booked">Booked / In Review</option>
              <option value="in_transit">In Transit</option>
              <option value="delivered">Delivered</option>
              <option value="rto">RTO / Returned</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="erp-select"
            >
              <option value="all">All Delivery Zones</option>
              <option value="inside_dhaka">Inside Dhaka</option>
              <option value="sub_dhaka">Sub-Dhaka</option>
              <option value="outside_dhaka">Outside Dhaka</option>
            </select>

            <select
              value={payoutFilter}
              onChange={(e) => setPayoutFilter(e.target.value)}
              className="erp-select"
            >
              <option value="all">All Payout States</option>
              <option value="pending">Pending Settlement</option>
              <option value="reconciled">Settled / Reconciled</option>
              <option value="discrepancy">Discrepancy</option>
            </select>

            <span className="ml-auto text-[11px] text-[var(--text-muted)] font-num">
              {filteredBookings.length} shipment(s)
            </span>
          </div>

          {/* Shipments Dense Table */}
          <div className="dense-table-container">
            <div className="dense-table-scroll overflow-x-auto max-h-[70vh]">
              <table className="dense-table w-full min-w-[1080px]">
                <thead>
                  <tr>
                    <th>Order &amp; Consignment</th>
                    <th>Customer &amp; Address</th>
                    <th>Booked / Sync</th>
                    <th>Parcel State</th>
                    <th className="text-right">COD Amount</th>
                    <th className="text-center">Cust Fee</th>
                    <th className="text-center">Actual Fee</th>
                    <th className="text-center">Payout</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-[var(--text-muted)]">
                        No shipments found matching your criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((booking) => {
                      const hasActual = booking.actual_charge != null;
                      const sameDay = isSameDay(booking);
                      const isSteadfast = (booking.courier_provider || "steadfast") === "steadfast";
                      const refreshing = refreshingBookingId === booking.id;
                      return (
                        <tr
                          key={booking.id}
                          className="dense-table-row-clickable"
                          onClick={() => setSelectedBooking(booking)}
                        >
                          <td>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[var(--text)] font-num">{booking.invoice_number}</span>
                              <span className="text-[9px] px-1.5 py-0.2 rounded-full font-bold bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-secondary)]">
                                {COURIER_PROVIDER_LABELS[booking.courier_provider || "steadfast"] || "Steadfast"}
                              </span>
                            </div>
                            <div className="tabular-nums text-[10px] text-[var(--accent)] font-semibold flex items-center gap-1 mt-0.5">
                              <span>{booking.consignment_no}</span>
                              {booking.booking_id && booking.booking_id !== booking.consignment_no && (
                                <span className="text-[9px] text-[var(--text-muted)]">CID:{booking.booking_id}</span>
                              )}
                              <span className="text-[9px] px-1 rounded bg-[var(--surface-sunken)] text-[var(--text-muted)]">
                                {booking.package_weight_grams}g
                              </span>
                            </div>
                          </td>

                          <td className="max-w-[210px]">
                            <div className="font-semibold text-[var(--text)] truncate">{booking.customer_name}</div>
                            <div className="font-num text-[10px] text-[var(--text-muted)]">{booking.customer_phone}</div>
                            <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                              {booking.delivery_address}
                            </div>
                          </td>

                          <td>
                            <div className="font-num text-[10px] text-[var(--text-muted)]">
                              {new Date(booking.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                            </div>
                            {booking.last_synced_at && (
                              <div className="font-num text-[9px] text-[var(--text-muted)]">
                                Synced {new Date(booking.last_synced_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              </div>
                            )}
                            {sameDay && (
                              <span className="pill-teal inline-flex items-center rounded-full px-1.5 py-0.2 text-[8px] font-bold border mt-0.5">
                                Same-Day
                              </span>
                            )}
                          </td>

                          <td>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-bold border ${
                                booking.status === "delivered"
                                  ? "pill-green"
                                  : booking.status === "rto" || booking.status === "cancelled"
                                  ? "pill-red"
                                  : "pill-teal"
                              }`}
                            >
                              {booking.status.replace("_", " ")}
                            </span>
                            {booking.carrier_status_raw && (
                              <div className="text-[9px] text-[var(--text-muted)] font-mono mt-0.5">
                                {booking.carrier_status_raw}
                              </div>
                            )}
                          </td>

                          <td className="text-right font-bold font-num text-[var(--text)]">
                            ৳{booking.cod_amount.toLocaleString()}
                          </td>

                          <td className="text-center font-num text-[11px]">
                            ৳{booking.delivery_charge}
                          </td>

                          <td className="text-center font-num text-[11px]">
                            {hasActual ? (
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="font-bold text-[var(--text)]">৳{booking.actual_charge}</span>
                                <span className="text-[8px] font-bold uppercase px-1 py-0.2 rounded bg-[var(--surface-sunken)] border border-[var(--border)]">
                                  {booking.courier_charge_source === "steadfast_api" ? "API" : "Manual"}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[9px] text-amber-700 dark:text-amber-400 font-semibold">
                                Pending (Est ৳{booking.estimated_charge ?? 70})
                              </span>
                            )}
                          </td>

                          <td className="text-center">
                            {booking.payout_status === "reconciled" ? (
                              <span className="pill-green inline-flex items-center rounded-full px-1.5 py-0.2 text-[8px] font-bold border">
                                Settled
                              </span>
                            ) : booking.payout_status === "discrepancy" ? (
                              <span className="pill-red inline-flex items-center rounded-full px-1.5 py-0.2 text-[8px] font-bold border">
                                Discrepancy
                              </span>
                            ) : (
                              <span className="pill-amber inline-flex items-center rounded-full px-1.5 py-0.2 text-[8px] font-bold border">
                                Pending
                              </span>
                            )}
                          </td>

                          <td className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {isSteadfast && (
                                <button
                                  type="button"
                                  disabled={refreshing}
                                  onClick={() => handleRefreshSingleStatus(booking)}
                                  className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                  title="Check live tracking status from Steadfast"
                                >
                                  <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                                  <span>Track</span>
                                </button>
                              )}
                              {booking.payout_status !== "reconciled" && booking.status === "delivered" && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReconcile(booking)}
                                  className="erp-btn-primary text-[10px] px-2 py-0.5"
                                >
                                  Reconcile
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
        </div>
      )}

      {/* ============================================================
          SECTION 3: COD & SETTLEMENTS
         ============================================================ */}
      {activeSection === "settlements" && (
        <div className="space-y-4">
          {/* Separated COD & Payout Financial Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Expected COD</div>
              <div className="text-base font-bold font-num text-[var(--text)] mt-0.5">
                ৳{expectedCodTotal.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">All courier bookings</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Actual COD Collected</div>
              <div className="text-base font-bold font-num text-[var(--status-green)] mt-0.5">
                ৳{actualCodCollected.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">Confirmed delivered only</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Confirmed Courier Charges</div>
              <div className="text-base font-bold font-num text-amber-600 dark:text-amber-400 mt-0.5">
                ৳{totalActualCourier.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">Verified carrier fees</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Expected Net Payout</div>
              <div className="text-base font-bold font-num text-[var(--text)] mt-0.5">
                ৳{expectedNetPayout.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">Collected COD − Carrier Fees</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Actual Received Payout</div>
              <div className="text-base font-bold font-num text-emerald-600 dark:text-emerald-400 mt-0.5">
                ৳{actualReceivedPayout.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">Outstanding: ৳{outstandingPayout.toLocaleString()}</div>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Settlement Discrepancy</div>
              <div className={`text-base font-bold font-num mt-0.5 ${settlementDiscrepancy !== 0 ? "text-rose-600 dark:text-rose-400" : "text-[var(--text)]"}`}>
                {settlementDiscrepancy > 0 ? "+" : ""}৳{settlementDiscrepancy.toLocaleString()}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">GL 6035 variance</div>
            </div>
          </div>

          {/* Steadfast Payouts / Payments Lookup Panel (GET /payments) */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[var(--accent)]" />
                  Steadfast Payouts &amp; Disbursements Feed (GET /payments)
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Fetch settled payment statements directly from Steadfast Merchant API before posting bank deposit batches.
                </p>
              </div>
              <button
                type="button"
                onClick={handleFetchPayments}
                disabled={loadingPayments}
                className="erp-btn-secondary text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPayments ? "animate-spin" : ""}`} />
                {loadingPayments ? "Loading..." : "Fetch Steadfast Payouts"}
              </button>
            </div>

            {paymentsError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {paymentsError}
              </div>
            )}

            {paymentsData && (
              <div className="space-y-2">
                {paymentsData.message && (
                  <div className="text-[11px] text-[var(--text-muted)]">{paymentsData.message}</div>
                )}
                {Array.isArray(paymentsData.payments) && paymentsData.payments.length > 0 ? (
                  <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
                    <table className="dense-table w-full text-xs">
                      <thead>
                        <tr>
                          <th>Payment ID</th>
                          <th>Method</th>
                          <th>Status</th>
                          <th className="text-right">COD Amount</th>
                          <th className="text-right">Charges</th>
                          <th className="text-right">Net Payout</th>
                          <th>Paid / Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paymentsData.payments.map((p: any, idx: number) => (
                          <tr key={p.payment_id || idx}>
                            <td className="font-mono font-bold">#{p.payment_id}</td>
                            <td>{p.method || "—"}</td>
                            <td>{p.status_label || "—"}</td>
                            <td className="text-right font-num">৳{Number(p.amount || 0).toLocaleString()}</td>
                            <td className="text-right font-num text-amber-600">৳{Number(p.charges || 0).toLocaleString()}</td>
                            <td className="text-right font-num font-bold text-emerald-600">৳{Number(p.total || 0).toLocaleString()}</td>
                            <td className="font-num text-[11px] text-[var(--text-muted)]">
                              {p.paid_at || p.created_at || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-muted)] italic">
                    No Steadfast payout records returned ({paymentsData.mode === "simulation" ? "Simulation Mode" : "Empty"}).
                  </div>
                )}
              </div>
            )}
          </div>

          <CourierSettlementBatchesTab />
        </div>
      )}

      {/* ============================================================
          SECTION 4: CHARGE RECONCILIATION
         ============================================================ */}
      {activeSection === "charge_reconciliation" && (
        <div className="space-y-4">
          {/* Itemized Fee Totals Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Cust Charged</div>
              <div className="text-sm font-bold font-num mt-0.5">
                ৳{(reconciliationSummary?.total_customer_delivery_charged ?? totalCustDeliveryConfirmed).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Base Fee</div>
              <div className="text-sm font-bold font-num mt-0.5">
                ৳{(reconciliationSummary?.total_base_fee ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Weight Surcharge</div>
              <div className="text-sm font-bold font-num mt-0.5">
                ৳{(reconciliationSummary?.total_weight_surcharge ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">COD Fee + VAT</div>
              <div className="text-sm font-bold font-num mt-0.5">
                ৳{((reconciliationSummary?.total_cod_fee ?? 0) + (reconciliationSummary?.total_vat_fee ?? 0)).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Return / RTO Fee</div>
              <div className="text-sm font-bold font-num mt-0.5">
                ৳{(reconciliationSummary?.total_return_fee ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Confirmed Actual</div>
              <div className="text-sm font-bold font-num text-amber-600 dark:text-amber-400 mt-0.5">
                ৳{totalActualCourier.toLocaleString()}
              </div>
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Net Variance</div>
              <div className={`text-sm font-bold font-num mt-0.5 ${netDeliveryVariance >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {netDeliveryVariance >= 0 ? "+" : ""}৳{netDeliveryVariance.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Charge State Sub-Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "all", label: `All Shipments (${courierBookings.length})` },
              { id: "pending", label: `Pending Actual Charge (${pendingActualCount})` },
              { id: "conflict", label: `API Conflicts (${conflictCount})` },
              { id: "confirmed", label: `Confirmed Charges (${confirmedBookings.length})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setChargeFilter(pill.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                  chargeFilter === pill.id
                    ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                    : "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text)]"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="dense-table-container">
            <div className="dense-table-scroll overflow-x-auto max-h-[65vh]">
              <table className="dense-table w-full min-w-[1040px]">
                <thead>
                  <tr>
                    <th>Invoice / Consignment</th>
                    <th>Status</th>
                    <th className="text-right">Customer Fee</th>
                    <th className="text-right">Base</th>
                    <th className="text-right">Wt / COD / VAT</th>
                    <th className="text-right">Return / Adj</th>
                    <th className="text-right">Confirmed Actual</th>
                    <th className="text-right">Variance</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-[var(--text-muted)]">
                        No shipments match this charge reconciliation filter.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b) => {
                      const bd = b.charge_breakdown;
                      const hasActual = b.actual_charge != null;
                      return (
                        <tr key={b.id} className="dense-table-row-clickable" onClick={() => setSelectedBooking(b)}>
                          <td>
                            <div className="font-bold font-num text-[var(--text)]">{b.invoice_number}</div>
                            <div className="text-[10px] font-num text-[var(--accent)]">{b.consignment_no}</div>
                          </td>
                          <td>
                            <span className="text-[10px] uppercase font-bold">{b.status}</span>
                          </td>
                          <td className="text-right font-num">৳{b.delivery_charge}</td>
                          <td className="text-right font-num text-[var(--text-muted)]">
                            {bd ? `৳${bd.base_fee}` : "—"}
                          </td>
                          <td className="text-right font-num text-[var(--text-muted)]">
                            {bd ? `৳${bd.weight_surcharge + bd.cod_fee + bd.vat_fee}` : "—"}
                          </td>
                          <td className="text-right font-num text-[var(--text-muted)]">
                            {bd ? `৳${(bd.return_fee || 0) + (bd.discount_or_adjustment || 0)}` : "—"}
                          </td>
                          <td className="text-right font-num">
                            {hasActual ? (
                              <div className="flex items-center justify-end gap-1">
                                <span className="font-bold text-[var(--text)]">৳{b.actual_charge}</span>
                                <span className="text-[8px] px-1 rounded bg-[var(--surface-sunken)] border border-[var(--border)] uppercase font-bold">
                                  {b.courier_charge_source === "steadfast_api" ? "API" : "Manual"}
                                </span>
                                {b.pending_api_conflict && (
                                  <span className="text-[8px] px-1 rounded bg-amber-500 text-white font-bold">
                                    Conflict
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[10px] text-amber-600 font-semibold">
                                Pending (Est ৳{b.estimated_charge ?? 70})
                              </span>
                            )}
                          </td>
                          <td className="text-right font-num font-bold">
                            {hasActual && b.variance != null ? (
                              <span className={b.variance >= 0 ? "text-emerald-600" : "text-rose-600"}>
                                {b.variance >= 0 ? "+" : ""}৳{b.variance}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[var(--text-muted)] italic">Pending</span>
                            )}
                          </td>
                          <td className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {b.pending_api_conflict ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedBooking(b)}
                                  className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-500 text-white hover:bg-amber-600 cursor-pointer"
                                >
                                  Resolve
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenManualChargeModal(b)}
                                  className="px-2 py-0.5 text-[10px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] cursor-pointer"
                                >
                                  {hasActual ? "Adjust Fee" : "Confirm Fee"}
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
        </div>
      )}

      {/* ============================================================
          SECTION 5: RETURNS & RTO (Steadfast Return Requests + Warehouse Intake)
         ============================================================ */}
      {activeSection === "returns_rto" && (
        <div className="space-y-5">
          {/* Steadfast Return Request API Panel */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-[var(--accent)]" />
                  Steadfast Return Requests (/create_return_request &amp; /get_return_request)
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Submit return/pickup requests directly to Steadfast and synchronize active return progress.
                </p>
              </div>
              {canManageReturns && (
                <button
                  type="button"
                  onClick={handleSyncReturnRequests}
                  disabled={syncingReturnRequests}
                  className="erp-btn-secondary text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingReturnRequests ? "animate-spin" : ""}`} />
                  {syncingReturnRequests ? "Syncing..." : "Sync Return Progress"}
                </button>
              )}
            </div>

            {canManageReturns && (
              <form onSubmit={handleCreateReturnRequest} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Identifier Type
                  </label>
                  <select
                    value={retIdentifierType}
                    onChange={(e) => setRetIdentifierType(e.target.value as any)}
                    className="erp-select w-full"
                  >
                    <option value="consignment_id">Consignment ID</option>
                    <option value="invoice">Invoice Number</option>
                    <option value="tracking_code">Tracking Code</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Steadfast Reference *
                  </label>
                  <input
                    type="text"
                    value={retIdentifierValue}
                    onChange={(e) => setRetIdentifierValue(e.target.value)}
                    placeholder="e.g. 1424107 or INV-..."
                    className="erp-input w-full font-num"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Reason (Optional)
                  </label>
                  <input
                    type="text"
                    value={retReason}
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="Customer unreachable / refused parcel"
                    className="erp-input w-full"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={creatingReturnRequest}
                    className="erp-btn-primary w-full justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {creatingReturnRequest ? "Submitting..." : "Create Return Request"}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
              <table className="dense-table w-full text-xs">
                <thead>
                  <tr>
                    <th>Steadfast Return ID</th>
                    <th>Invoice / CID / Tracking</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Mode</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingReturnRequests ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                        Loading Steadfast return requests...
                      </td>
                    </tr>
                  ) : returnRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                        No Steadfast return requests recorded yet.
                      </td>
                    </tr>
                  ) : (
                    returnRequests.map((rr) => (
                      <tr key={rr.id}>
                        <td className="font-mono font-bold">{rr.steadfast_return_id ?? rr.id}</td>
                        <td className="font-num">
                          {rr.invoice || "—"} · CID: {rr.consignment_id || "—"} · {rr.tracking_code || "—"}
                        </td>
                        <td>
                          <span className="pill-amber inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize">
                            {rr.status}
                          </span>
                        </td>
                        <td className="text-[var(--text-muted)] max-w-xs truncate">{rr.reason || "—"}</td>
                        <td className="uppercase text-[10px] font-bold">{rr.source}</td>
                        <td className="font-num text-[11px] text-[var(--text-muted)]">
                          {new Date(rr.created_at).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Embedded Warehouse Return Intake & RTO Restocking */}
          <CustomerReturnsView embedded />
        </div>
      )}

      {/* ============================================================
          SECTION 6: COURIER SETTINGS (Steadfast Auth, Webhooks, Future Providers, Tariffs)
         ============================================================ */}
      {activeSection === "settings" && canManageSettings && (
        <div className="space-y-5">
          {/* Steadfast API Configuration + Webhook Docs */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                    <Settings2 className="w-4 h-4 text-[var(--accent)]" />
                    Steadfast Courier V1 API &amp; Webhook Credentials
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Secrets are encrypted at rest on the server and masked in the UI. Leave credential fields blank to preserve saved secrets.
                  </p>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${connectionMeta.badgeClass}`}>
                  {connectionMeta.label}
                </span>
              </div>

              <form onSubmit={handleSaveConfig} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-4 p-2.5 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)]">
                    <label className="flex items-center gap-2 font-semibold text-[var(--text)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isLiveMode}
                        onChange={(e) => setIsLiveMode(e.target.checked)}
                        className="rounded"
                      />
                      Enable Live Steadfast V1 Mode (disables simulation)
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-[var(--text)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={webhookEnabled}
                        onChange={(e) => setWebhookEnabled(e.target.checked)}
                        className="rounded"
                      />
                      Enable Webhook Callbacks
                    </label>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Steadfast Base URL
                    </label>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      className="erp-input w-full font-num"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Api-Key
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={
                        courierApiConfig?.has_api_key
                          ? `Saved (${courierApiConfig.api_key}) — type to replace`
                          : "Enter Steadfast Api-Key"
                      }
                      className="erp-input w-full font-num"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Secret-Key
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={secretKeyInput}
                      onChange={(e) => setSecretKeyInput(e.target.value)}
                      placeholder={
                        courierApiConfig?.has_secret_key
                          ? `Saved (${courierApiConfig.secret_key}) — type to replace`
                          : "Enter Steadfast Secret-Key"
                      }
                      className="erp-input w-full font-num"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Webhook Bearer Secret Token
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={webhookSecretInput}
                      onChange={(e) => setWebhookSecretInput(e.target.value)}
                      placeholder={
                        courierApiConfig?.has_webhook_secret
                          ? `Saved (${courierApiConfig.webhook_secret}) — type to replace`
                          : "Bearer token configured in Steadfast Webhook Portal"
                      }
                      className="erp-input w-full font-num"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Fallback Auto-Sync Interval (Minutes)
                    </label>
                    <input
                      type="number"
                      min="5"
                      max="120"
                      value={autoSyncInterval}
                      onChange={(e) => setAutoSyncInterval(Number(e.target.value))}
                      className="erp-input w-full font-num"
                    />
                  </div>

                  <div className="flex items-center pt-5">
                    <label className="flex items-center gap-2 font-semibold text-[var(--text)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSyncEnabled}
                        onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                        className="rounded"
                      />
                      Enable Fallback Status Auto-Sync
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={isTestingConfig}
                    className="erp-btn-secondary"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {isTestingConfig ? "Testing..." : "Test Connection & Fetch Balance"}
                  </button>

                  <button
                    type="submit"
                    disabled={isSavingConfig}
                    className="erp-btn-primary"
                  >
                    {isSavingConfig ? "Saving..." : "Save Steadfast Settings"}
                  </button>
                </div>

                {configTestResult && (
                  <div
                    className={`p-3 rounded-lg border text-xs ${
                      configTestResult.success
                        ? "bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] border-[color-mix(in_srgb,var(--status-green)_25%,transparent)] text-[var(--status-green)]"
                        : "bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] border-[color-mix(in_srgb,var(--status-red)_25%,transparent)] text-[var(--status-red)]"
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1.5">
                      {configTestResult.success ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                      {configTestResult.message}
                    </div>
                  </div>
                )}
              </form>
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Steadfast Webhook Spec
                </h4>
                <button
                  type="button"
                  onClick={handleOpenSimulator}
                  className="erp-btn-secondary text-[11px] px-2.5 py-1"
                >
                  <Play className="w-3 h-3" />
                  Simulate
                </button>
              </div>
              <div className="text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed">
                <p>
                  Configure Steadfast to push real-time delivery &amp; tracking events to:
                </p>
                <div className="p-2 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] font-mono text-[10px] break-all">
                  POST /api/webhooks/steadfast
                </div>
                <p className="text-[11px]">
                  Verified with constant-time Bearer token check (<code>Authorization: Bearer &lt;token&gt;</code>) and idempotent duplicate event handling.
                </p>
                <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] font-mono text-[10px] space-y-1">
                  <div className="font-bold text-[var(--text)]">Supported Notifications:</div>
                  <div>• delivery_status (delivered, partial_delivered, cancelled, in_review, pending)</div>
                  <div>• tracking_update (tracking_message)</div>
                </div>
              </div>
            </div>
          </div>

          {/* Providers Priority Matrix (Steadfast Active, Pathao & CarryBee Disabled / Coming Soon) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {providersList.map((prov) => {
              const isPrimary = prov.id === "steadfast";
              const isEnabled = prov.enabled;
              return (
                <div
                  key={prov.id}
                  className={`bg-[var(--surface)] border rounded-2xl p-4 shadow-xs space-y-2.5 ${
                    isPrimary ? "border-[var(--accent)]/50" : "border-[var(--border)] opacity-85"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-sm text-[var(--text)] flex items-center gap-2">
                      <Truck className="w-4 h-4 text-[var(--accent)]" />
                      <span>{prov.name}</span>
                    </div>
                    {isPrimary ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                        Active Default
                      </span>
                    ) : isEnabled ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                        Enabled (Manual)
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-slate-500/15 text-slate-600 dark:text-slate-300 border border-slate-500/30">
                        Disabled · Coming Soon
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">{prov.status_note}</p>
                  {prov.active_agreement && (
                    <div className="p-2.5 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] text-[11px] space-y-1 tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Tariff:</span>
                        <span className="font-bold text-[var(--text)]">v{prov.active_agreement.version}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Inside / Sub / Outside:</span>
                        <span className="font-semibold">
                          ৳{prov.active_agreement.inside_dhaka_base} / ৳{prov.active_agreement.sub_dhaka_base} / ৳{prov.active_agreement.outside_dhaka_base}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    {!isPrimary ? (
                      isOwner ? (
                        <button
                          type="button"
                          disabled={togglingProvider === prov.id}
                          onClick={() => handleToggleProvider(prov.id, !isEnabled)}
                          className="erp-btn-secondary text-[11px]"
                        >
                          <Lock className="w-3 h-3" />
                          {togglingProvider === prov.id
                            ? "Updating..."
                            : isEnabled
                            ? "Disable Provider"
                            : "Enable (Owner)"}
                        </button>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Owner activation required
                        </span>
                      )
                    ) : (
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                        Primary Live Integration
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenCreateAgreement(prov.id)}
                      className="erp-btn-secondary text-[11px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tariff
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Effective-Dated Tariff Agreements Table */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--text)]">Effective-Dated Courier Tariff Agreements</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Bookings lock an immutable tariff snapshot at booking time; updating rules never alters historical bookings.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={loadProvidersAndTariffs} className="erp-btn-secondary text-xs">
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingProviders ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenCreateAgreement("steadfast")}
                  className="erp-btn-primary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Tariff
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="dense-table w-full min-w-[900px]">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Version &amp; Window</th>
                    <th className="text-right">Inside</th>
                    <th className="text-right">Sub</th>
                    <th className="text-right">Outside</th>
                    <th className="text-right">Extra Kg</th>
                    <th className="text-right">COD % / VAT % / RTO %</th>
                    <th className="text-center">Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pricingAgreements.map((agr) => (
                    <tr key={agr.id}>
                      <td className="font-bold text-[var(--text)]">{agr.provider_label}</td>
                      <td className="tabular-nums text-xs">
                        v{agr.version} · {agr.effective_from} → {agr.effective_to || "Ongoing"}
                      </td>
                      <td className="text-right tabular-nums">৳{agr.inside_dhaka_base}</td>
                      <td className="text-right tabular-nums">৳{agr.sub_dhaka_base}</td>
                      <td className="text-right tabular-nums">৳{agr.outside_dhaka_base}</td>
                      <td className="text-right tabular-nums">
                        ৳{agr.extra_kg_fee_inside} / ৳{agr.extra_kg_fee_outside}
                      </td>
                      <td className="text-right tabular-nums">
                        {agr.cod_fee_percent}% / {agr.vat_percent}% / {agr.rto_charge_percent}%
                      </td>
                      <td className="text-center">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${agr.active ? "pill-green" : "pill-gray"}`}>
                          {agr.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenEditAgreement(agr)}
                          className="erp-btn-secondary text-[11px] px-2 py-1"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inbound Webhook Activity Logs */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-sm font-bold text-[var(--text)]">
                  Inbound Webhook Activity Stream ({courierWebhookLogs.length})
                </h3>
              </div>
              <button type="button" onClick={handleOpenSimulator} className="erp-btn-secondary text-xs">
                <Play className="w-3.5 h-3.5" />
                Simulate Webhook
              </button>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="dense-table w-full min-w-[850px]">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Event Type</th>
                    <th>Consignment / Invoice</th>
                    <th className="text-center">Status</th>
                    <th className="text-center">Result</th>
                    <th>Notes</th>
                    <th className="text-center">Payload</th>
                  </tr>
                </thead>
                <tbody>
                  {courierWebhookLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-[var(--text-muted)]">
                        No webhook callbacks logged yet.
                      </td>
                    </tr>
                  ) : (
                    courierWebhookLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="font-num text-[11px] text-[var(--text-muted)]">
                          {new Date(log.received_at).toLocaleString()}
                        </td>
                        <td className="font-num text-[11px]">{log.event_type}</td>
                        <td className="font-num">
                          <div className="font-bold">{log.consignment_no}</div>
                          {log.invoice_number && <div className="text-[10px] text-[var(--accent)]">{log.invoice_number}</div>}
                        </td>
                        <td className="text-center text-xs">{log.courier_status}</td>
                        <td className="text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                              log.processing_status === "success"
                                ? "pill-green"
                                : log.processing_status === "error"
                                ? "pill-red"
                                : "pill-gray"
                            }`}
                          >
                            {log.processing_status}
                          </span>
                        </td>
                        <td className="max-w-xs truncate text-[11px] text-[var(--text-muted)]">
                          {log.processing_notes || "—"}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="erp-btn-secondary p-1"
                            title="View JSON Payload"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          MODALS (Consignment Detail + Tracking History, Reconcile, Manual Charge, Webhook Payload, Simulator, Rate Calc, Manual Portal, Tariff)
         ============================================================ */}
      {selectedBooking && !isReconcileModalOpen && (
        <Modal
          open={!!selectedBooking}
          onClose={() => setSelectedBooking(null)}
          size="lg"
          title={`Consignment: ${selectedBooking.consignment_no}`}
          subtitle={`Linked Order ${selectedBooking.invoice_number} · ${selectedBooking.customer_name}`}
        >
          <div className="space-y-4 text-xs">
            {selectedBooking.pending_api_conflict && (
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2.5">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Steadfast API Charge Conflict Detected</span>
                </div>
                <p className="text-[11px] text-[var(--text)] leading-relaxed">
                  Steadfast API reported <strong>৳{selectedBooking.pending_api_conflict.api_charge}</strong>, while manual staff entry is <strong>৳{selectedBooking.pending_api_conflict.manual_charge}</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(selectedBooking.id, "accept_api")}
                    disabled={isResolvingConflict}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[var(--accent)] text-white cursor-pointer flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept API (৳{selectedBooking.pending_api_conflict.api_charge})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(selectedBooking.id, "keep_manual")}
                    disabled={isResolvingConflict}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg border border-[var(--border)] bg-[var(--surface)] cursor-pointer"
                  >
                    Keep Manual (৳{selectedBooking.pending_api_conflict.manual_charge})
                  </button>
                </div>
              </div>
            )}

            {/* Financial Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">COD Amount</div>
                <div className="text-base font-bold font-num text-[var(--accent)]">৳{selectedBooking.cod_amount.toLocaleString()}</div>
              </div>
              <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Customer Fee</div>
                <div className="text-base font-bold font-num">৳{selectedBooking.delivery_charge}</div>
              </div>
              <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Actual Steadfast</div>
                {selectedBooking.actual_charge != null ? (
                  <div className="text-base font-bold font-num">৳{selectedBooking.actual_charge}</div>
                ) : (
                  <div className="text-xs font-bold text-amber-600">Pending (Est ৳{selectedBooking.estimated_charge ?? 70})</div>
                )}
              </div>
              <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Variance</div>
                {selectedBooking.actual_charge != null && selectedBooking.variance != null ? (
                  <div className={`text-base font-bold font-num ${selectedBooking.variance >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {selectedBooking.variance >= 0 ? "+" : ""}৳{selectedBooking.variance}
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-muted)] italic">Pending Fee</div>
                )}
              </div>
            </div>

            {/* Tracking History Timeline */}
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Tracking Status &amp; Event History</span>
                </div>
                {(selectedBooking.courier_provider || "steadfast") === "steadfast" && (
                  <button
                    type="button"
                    disabled={refreshingBookingId === selectedBooking.id}
                    onClick={() => handleRefreshSingleStatus(selectedBooking)}
                    className="erp-btn-secondary text-[11px] px-2.5 py-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingBookingId === selectedBooking.id ? "animate-spin" : ""}`} />
                    Refresh Live Status
                  </button>
                )}
              </div>
              {selectedBooking.tracking_history && selectedBooking.tracking_history.length > 0 ? (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selectedBooking.tracking_history.map((ev) => (
                    <div key={ev.id} className="p-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between text-[11px]">
                      <div>
                        <span className="font-bold uppercase">{ev.status}</span>
                        {ev.carrier_status && <span className="ml-1.5 font-mono text-[10px] text-[var(--text-muted)]">({ev.carrier_status})</span>}
                        {ev.message && <div className="text-[10px] text-[var(--text-muted)]">{ev.message}</div>}
                      </div>
                      <div className="text-right text-[10px] text-[var(--text-muted)] font-num">
                        <div>{new Date(ev.timestamp).toLocaleString()}</div>
                        <div className="uppercase">{ev.source}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-muted)]">
                  Current status: <strong className="capitalize">{selectedBooking.status}</strong>. Click "Refresh Live Status" to query Steadfast.
                </div>
              )}
            </div>

            {/* Tariff Snapshot */}
            {selectedBooking.charge_breakdown && (
              <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] space-y-1.5 text-[11px] tabular-nums">
                <div className="font-bold text-[var(--text)]">Tariff Snapshot Breakdown</div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  <div><span className="text-[var(--text-muted)] block">Base</span><strong>৳{selectedBooking.charge_breakdown.base_fee}</strong></div>
                  <div><span className="text-[var(--text-muted)] block">Weight</span><strong>৳{selectedBooking.charge_breakdown.weight_surcharge}</strong></div>
                  <div><span className="text-[var(--text-muted)] block">COD Fee</span><strong>৳{selectedBooking.charge_breakdown.cod_fee}</strong></div>
                  <div><span className="text-[var(--text-muted)] block">VAT</span><strong>৳{selectedBooking.charge_breakdown.vat_fee}</strong></div>
                  <div><span className="text-[var(--text-muted)] block">Return</span><strong>৳{selectedBooking.charge_breakdown.return_fee}</strong></div>
                  <div><span className="text-[var(--text-muted)] block">Est. Total</span><strong>৳{selectedBooking.charge_breakdown.estimated_total}</strong></div>
                </div>
              </div>
            )}

            {/* Manual Fallback & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => handleOpenManualChargeModal(selectedBooking)}
                className="erp-btn-secondary text-xs"
              >
                <Pencil className="w-3.5 h-3.5" />
                {selectedBooking.actual_charge != null ? "Adjust Actual Charge" : "Enter Confirmed Charge"}
              </button>

              {selectedBooking.status === "delivered" && selectedBooking.payout_status !== "reconciled" && (
                <button
                  type="button"
                  onClick={() => handleOpenReconcile(selectedBooking)}
                  className="erp-btn-primary text-xs"
                >
                  Reconcile Payout
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Reconciliation Modal */}
      {isReconcileModalOpen && selectedBooking && (
        <Modal
          open={isReconcileModalOpen}
          onClose={() => setIsReconcileModalOpen(false)}
          size="md"
          title={`Reconcile Courier COD Payout: ${selectedBooking.consignment_no}`}
          subtitle={`Order ${selectedBooking.invoice_number} · COD: ৳${selectedBooking.cod_amount.toLocaleString()}`}
        >
          <form onSubmit={handleExecuteReconciliation} className="space-y-4 text-xs">
            {selectedBooking.actual_charge == null ? (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2">
                <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Steadfast Actual Charge is Pending</span>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Confirmed Carrier Charge (BDT) *
                  </label>
                  <input
                    type="number"
                    value={reconActualCharge}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setReconActualCharge(val);
                      setReconPayoutAmount(selectedBooking.cod_amount - val);
                    }}
                    className="erp-input w-full font-num font-bold text-sm"
                    required
                    min="0"
                  />
                </div>
              </div>
            ) : (
              <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl flex items-center justify-between text-xs">
                <div>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Confirmed Carrier Fee</div>
                  <div className="font-bold font-num text-sm">৳{selectedBooking.actual_charge}</div>
                </div>
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded font-bold bg-[var(--surface)] border border-[var(--border)]">
                  {selectedBooking.courier_charge_source === "steadfast_api" ? "Steadfast API" : "Manual Entry"}
                </span>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Net Payout Received (BDT)
              </label>
              <input
                type="number"
                value={reconPayoutAmount}
                onChange={(e) => setReconPayoutAmount(Number(e.target.value))}
                className="erp-input w-full font-num font-bold text-sm"
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Deposit Account
              </label>
              <select
                value={reconAccountId}
                onChange={(e) => setReconAccountId(e.target.value)}
                className="erp-select w-full"
              >
                <option value="acc_bank">City Bank Account (acc_bank)</option>
                <option value="acc_cash">Cash in Hand Till (acc_cash)</option>
                <option value="acc_bkash">bKash Merchant Wallet (acc_bkash)</option>
                <option value="acc_nagad">Nagad Merchant Wallet (acc_nagad)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Audit Notes
              </label>
              <textarea
                rows={2}
                value={reconNotes}
                onChange={(e) => setReconNotes(e.target.value)}
                className="erp-input w-full resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setIsReconcileModalOpen(false)} className="erp-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={isSubmitting} className="erp-btn-primary">
                {isSubmitting ? "Settling..." : "Post Reconciliation Journal"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Manual Actual Charge Modal */}
      {isManualChargeModalOpen && editingChargeBooking && (
        <Modal
          open={isManualChargeModalOpen}
          onClose={() => {
            setIsManualChargeModalOpen(false);
            setEditingChargeBooking(null);
          }}
          size="md"
          title={`Record Actual Courier Charge: ${editingChargeBooking.consignment_no}`}
          subtitle={`Order ${editingChargeBooking.invoice_number} · Customer Billed: ৳${editingChargeBooking.delivery_charge}`}
        >
          <form onSubmit={handleSaveManualCharge} className="space-y-4 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Confirmed Actual Carrier Charge (BDT) *
              </label>
              <input
                type="number"
                value={manualChargeValue}
                onChange={(e) => setManualChargeValue(Number(e.target.value))}
                className="erp-input w-full font-num font-bold text-base"
                required
                min="0"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Adjustment Reason / Audit Notes
              </label>
              <textarea
                rows={2}
                value={manualChargeNotes}
                onChange={(e) => setManualChargeNotes(e.target.value)}
                className="erp-input w-full resize-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => {
                  setIsManualChargeModalOpen(false);
                  setEditingChargeBooking(null);
                }}
                className="erp-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={isSavingManualCharge} className="erp-btn-primary">
                {isSavingManualCharge ? "Saving..." : "Save Actual Charge"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Webhook Payload Modal */}
      {selectedLog && (
        <Modal
          open={!!selectedLog}
          onClose={() => setSelectedLog(null)}
          size="lg"
          title={`Webhook Payload: ${selectedLog.consignment_no}`}
          subtitle={`Received ${new Date(selectedLog.received_at).toLocaleString()}`}
        >
          <div className="space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Raw JSON Body</span>
              <button
                type="button"
                onClick={() => handleCopy(JSON.stringify(selectedLog.raw_payload, null, 2), selectedLog.id)}
                className="erp-btn-secondary text-[11px] py-1 px-2.5"
              >
                {copiedLogId === selectedLog.id ? <Check className="w-3 h-3 text-[var(--status-green)]" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLogId === selectedLog.id ? "Copied" : "Copy Payload"}</span>
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] font-num text-[11px] overflow-x-auto max-h-80">
              {JSON.stringify(selectedLog.raw_payload, null, 2)}
            </pre>
          </div>
        </Modal>
      )}

      {/* Webhook Simulator Modal */}
      {isSimulatorModalOpen && (
        <Modal
          open={isSimulatorModalOpen}
          onClose={() => setIsSimulatorModalOpen(false)}
          size="md"
          title="Steadfast Inbound Webhook Simulator"
          subtitle="Trigger simulated Steadfast status webhook callbacks in the ERP"
        >
          <form onSubmit={handleTriggerSimulation} className="space-y-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Target Consignment Number
              </label>
              <input
                type="text"
                value={simConsignment}
                onChange={(e) => setSimConsignment(e.target.value)}
                className="erp-input w-full font-num font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Simulated Status
                </label>
                <select value={simStatus} onChange={(e) => setSimStatus(e.target.value)} className="erp-select w-full">
                  <option value="delivered">delivered</option>
                  <option value="partial_delivered">partial_delivered</option>
                  <option value="in_transit">in_transit</option>
                  <option value="rto">rto / returned</option>
                  <option value="cancelled">cancelled</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Actual Delivery Fee (BDT)
                </label>
                <input
                  type="number"
                  value={simActualCharge}
                  onChange={(e) => setSimActualCharge(Number(e.target.value))}
                  className="erp-input w-full font-num"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                COD Collected (BDT)
              </label>
              <input
                type="number"
                value={simCod}
                onChange={(e) => setSimCod(Number(e.target.value))}
                className="erp-input w-full font-num"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Tracking Notes
              </label>
              <input
                type="text"
                value={simNotes}
                onChange={(e) => setSimNotes(e.target.value)}
                className="erp-input w-full"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setIsSimulatorModalOpen(false)} className="erp-btn-secondary">
                Close
              </button>
              <button type="submit" disabled={isSimulating} className="erp-btn-primary">
                {isSimulating ? "Sending..." : "Trigger Simulated Webhook"}
              </button>
            </div>
            {simResponse && (
              <div className="p-3 bg-[var(--surface-sunken)] rounded-xl border border-[var(--border)] font-num text-[11px]">
                <div className="font-bold text-[var(--status-green)]">Webhook Processed</div>
                <div>Status: {simResponse.status} | Booking ID: {simResponse.booking_id}</div>
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Rate Estimator Modal */}
      {isCalcModalOpen && (
        <Modal
          open={isCalcModalOpen}
          onClose={() => setIsCalcModalOpen(false)}
          size="md"
          title="Steadfast Delivery Zone & Rate Estimator"
          subtitle="Compute estimated freight from active tariff agreement"
        >
          <form onSubmit={handleCalculateRate} className="space-y-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Customer Destination Address
              </label>
              <textarea
                rows={2}
                value={calcAddress}
                onChange={(e) => setCalcAddress(e.target.value)}
                placeholder="e.g. Banani, Dhaka or Agrabad, Chittagong..."
                className="erp-input w-full resize-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Estimated Parcel Weight (Grams)
              </label>
              <input
                type="number"
                value={calcWeight}
                onChange={(e) => setCalcWeight(Number(e.target.value))}
                className="erp-input w-full font-num"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setIsCalcModalOpen(false)} className="erp-btn-secondary">
                Close
              </button>
              <button type="submit" className="erp-btn-primary">
                Calculate Rate
              </button>
            </div>
            {calcResult && (
              <div className="p-3 bg-[var(--surface-sunken)] rounded-xl border border-[var(--border)] space-y-1">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Calculation Result</div>
                <div className="text-base font-bold text-[var(--accent)] font-num">৳{calcResult.actualFee} Estimated Freight</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Zone: <span className="font-semibold capitalize">{calcResult.zone.replace("_", " ")}</span>
                </div>
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Manual Portal Tracking Entry Modal (Outage Fallback) */}
      {manualPortalEntry && (
        <Modal
          open={Boolean(manualPortalEntry)}
          onClose={() => setManualPortalEntry(null)}
          size="md"
          title={`Manual Steadfast Portal Tracking: ${manualPortalEntry.invoice_number}`}
          subtitle="Record tracking booked manually on Steadfast portal during API downtime."
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!portalCid.trim() || !portalTracking.trim()) {
                setPortalError("Both Consignment ID and Tracking Code are required.");
                return;
              }
              setIsSavingPortal(true);
              setPortalError(null);
              try {
                const updated = await manualBookCourier(manualPortalEntry.order_id, {
                  consignment_id: portalCid.trim(),
                  tracking_code: portalTracking.trim(),
                  actual_charge: portalCharge.trim() ? Number(portalCharge) : undefined,
                  notes: portalNotes.trim() || undefined,
                });
                setRetryFeedback(`Saved manual tracking (${updated.courier_tracking_code}) for ${manualPortalEntry.invoice_number}.`);
                setManualPortalEntry(null);
              } catch (err: any) {
                setPortalError(err.message || "Failed to save manual portal booking");
              } finally {
                setIsSavingPortal(false);
              }
            }}
            className="space-y-3 text-xs"
          >
            {portalError && (
              <div className="p-2.5 rounded-lg bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)] font-semibold">
                {portalError}
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Tracking Code *
              </label>
              <input
                type="text"
                value={portalTracking}
                onChange={(e) => setPortalTracking(e.target.value)}
                className="erp-input w-full font-num font-bold"
                required
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Consignment ID *
                </label>
                <input
                  type="text"
                  value={portalCid}
                  onChange={(e) => setPortalCid(e.target.value)}
                  className="erp-input w-full font-num"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Carrier Charge (BDT, optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={portalCharge}
                  onChange={(e) => setPortalCharge(e.target.value)}
                  className="erp-input w-full font-num"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Notes
              </label>
              <input
                type="text"
                value={portalNotes}
                onChange={(e) => setPortalNotes(e.target.value)}
                className="erp-input w-full"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setManualPortalEntry(null)} className="erp-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={isSavingPortal} className="erp-btn-primary">
                {isSavingPortal ? "Saving..." : "Save Portal Tracking"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Tariff Agreement Create / Edit Modal */}
      {isAgreementModalOpen && (
        <Modal
          open={isAgreementModalOpen}
          onClose={() => setIsAgreementModalOpen(false)}
          size="lg"
          title={editingAgreement ? `Edit Tariff Agreement (v${editingAgreement.version})` : "New Courier Pricing Agreement"}
          subtitle="Effective-dated tariff rules lock immutable charge snapshots on new bookings."
        >
          <form onSubmit={handleSaveAgreement} className="space-y-3 text-xs">
            {agreementError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 font-semibold">
                {agreementError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Provider</label>
                <select
                  value={agreementForm.provider}
                  disabled={Boolean(editingAgreement)}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, provider: e.target.value as CourierProviderId }))}
                  className="erp-select w-full"
                >
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao" disabled={!enabledProvidersMap.pathao}>
                    Pathao {!enabledProvidersMap.pathao ? "(Disabled)" : ""}
                  </option>
                  <option value="carrybee" disabled={!enabledProvidersMap.carrybee}>
                    CarryBee {!enabledProvidersMap.carrybee ? "(Disabled)" : ""}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Effective From</label>
                <input
                  type="date"
                  value={agreementForm.effective_from}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, effective_from: e.target.value }))}
                  className="erp-input w-full tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Effective To</label>
                <input
                  type="date"
                  value={agreementForm.effective_to}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, effective_to: e.target.value }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Inside Dhaka (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={agreementForm.inside_dhaka_base}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, inside_dhaka_base: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Sub-Dhaka (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={agreementForm.sub_dhaka_base}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, sub_dhaka_base: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Outside Dhaka (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={agreementForm.outside_dhaka_base}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, outside_dhaka_base: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Base Weight (g)</label>
                <input
                  type="number"
                  min={100}
                  value={agreementForm.base_weight_grams}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, base_weight_grams: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Extra Kg In (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={agreementForm.extra_kg_fee_inside}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, extra_kg_fee_inside: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Extra Kg Out (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={agreementForm.extra_kg_fee_outside}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, extra_kg_fee_outside: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">COD %</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={agreementForm.cod_fee_percent}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, cod_fee_percent: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">VAT %</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={agreementForm.vat_percent}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, vat_percent: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">RTO %</label>
                <input
                  type="number"
                  step="1"
                  min={0}
                  value={agreementForm.rto_charge_percent}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, rto_charge_percent: Number(e.target.value) }))}
                  className="erp-input w-full tabular-nums"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                placeholder="Agreement notes..."
                value={agreementForm.notes}
                onChange={(e) => setAgreementForm((prev) => ({ ...prev, notes: e.target.value }))}
                className="erp-input flex-1"
              />
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreementForm.active}
                  onChange={(e) => setAgreementForm((prev) => ({ ...prev, active: e.target.checked }))}
                  className="rounded"
                />
                Active
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setIsAgreementModalOpen(false)} className="erp-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={savingAgreement} className="erp-btn-primary">
                {savingAgreement ? "Saving..." : editingAgreement ? "Update Tariff" : "Create Tariff"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
