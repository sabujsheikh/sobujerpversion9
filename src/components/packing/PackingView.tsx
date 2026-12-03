import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Package,
  Scan,
  CheckCircle2,
  AlertCircle,
  Truck,
  Printer,
  Check,
  Search,
  ShieldCheck,
  FileText,
  AlertTriangle,
  Gift,
  Scale,
  Send,
  BadgeCheck,
  ClipboardCheck,
  Tag,
  Building2,
  MapPin,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Order } from '../../types';
import { InvoiceModal } from '../orders/InvoiceModal';
import { ShippingLabelModal } from './ShippingLabelModal';
import { MerchantStickerModal } from './MerchantStickerModal';
import { AddressStickerModal } from './AddressStickerModal';
import { sound } from '../../lib/audio';

type HandoffStage = 'packed' | 'booked' | 'label_printed' | 'instant_ready' | 'ready';
type ChannelFilter = 'all' | 'steadfast' | 'instant_delivery' | 'local' | 'merchant';
type TimingFilter = 'all' | 'today';
type StageFilter = 'all' | HandoffStage;

export const PackingView: React.FC = () => {
  const { orders, packOrder, bookCourier, recordLabelPrinted, verifyTrackingBarcode, dispatchOrder } = useApp();

  const [activeTab, setActiveTab] = useState<'station' | 'handoff'>('station');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [scanInput, setScanInput] = useState<string>('');
  const [scannedItems, setScannedItems] = useState<Record<string, number>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Station queue filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [timingFilter, setTimingFilter] = useState<TimingFilter>('all');

  // Inline confirmation states (no window.confirm / window.alert)
  const [confirmOverrideId, setConfirmOverrideId] = useState<string | null>(null);
  const [confirmBatchDispatch, setConfirmBatchDispatch] = useState<boolean>(false);
  const [isBatchBooking, setIsBatchBooking] = useState<boolean>(false);

  // Post-pack quick action banner so operators can book/print immediately without switching tabs
  const [lastPackedOrder, setLastPackedOrder] = useState<Order | null>(null);
  const [quickActionBusy, setQuickActionBusy] = useState<boolean>(false);

  // QA Checklist state
  const [bubbleWrapChecked, setBubbleWrapChecked] = useState<boolean>(true);
  const [fragileStickerChecked, setFragileStickerChecked] = useState<boolean>(true);
  const [freeGiftChecked, setFreeGiftChecked] = useState<boolean>(false);
  const [packageWeight, setPackageWeight] = useState<number>(450);
  const [boxSize, setBoxSize] = useState<string>('Medium Box');
  const [qaNotes, setQaNotes] = useState<string>('');

  // Modals
  const [showInvoiceModal, setShowInvoiceModal] = useState<boolean>(false);
  const [showShippingLabelModal, setShowShippingLabelModal] = useState<boolean>(false);
  const [labelOrder, setLabelOrder] = useState<Order | null>(null);
  const [showMerchantStickerModal, setShowMerchantStickerModal] = useState<boolean>(false);
  const [merchantStickerOrder, setMerchantStickerOrder] = useState<Order | null>(null);
  const [showAddressStickerModal, setShowAddressStickerModal] = useState<boolean>(false);
  const [addressStickerOrder, setAddressStickerOrder] = useState<Order | null>(null);

  // Dispatch / Courier Handoff Tab state
  const [dispatchSearch, setDispatchSearch] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [globalVerifyInput, setGlobalVerifyInput] = useState<string>('');
  const [selectedForBatchDispatch, setSelectedForBatchDispatch] = useState<string[]>([]);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [flowMsg, setFlowMsg] = useState<string | null>(null);
  const [trackErrorMsg, setTrackErrorMsg] = useState<string | null>(null);
  const [trackScanInputs, setTrackScanInputs] = useState<Record<string, string>>({});

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const handoffScannerRef = useRef<HTMLInputElement | null>(null);

  const pendingOrders = useMemo(
    () => orders.filter(o => o.status === 'confirmed'),
    [orders]
  );
  const packedOrders = useMemo(
    () => orders.filter(o => o.status === 'packed'),
    [orders]
  );

  // Keep lastPackedOrder synchronized with latest store state if updated (e.g. after booking/label)
  const liveLastPackedOrder = useMemo(() => {
    if (!lastPackedOrder) return null;
    return orders.find(o => o.id === lastPackedOrder.id) || null;
  }, [orders, lastPackedOrder]);

  const stageOf = (o: Order): HandoffStage => {
    if (o.fulfillment_method === 'instant_delivery') return 'instant_ready';
    if (!o.courier_booked) return 'packed';
    if (!o.label_printed) return 'booked';
    if (!o.tracking_verified) return 'label_printed';
    return 'ready';
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const filteredPending = useMemo(() => {
    return pendingOrders.filter(o => {
      if (timingFilter === 'today' && o.created_at.slice(0, 10) !== todayIso) return false;
      if (channelFilter === 'steadfast' && o.fulfillment_method !== 'steadfast') return false;
      if (channelFilter === 'instant_delivery' && o.fulfillment_method !== 'instant_delivery') return false;
      if (channelFilter === 'local' && !['local_delivery', 'in_house_delivery', 'self_pickup'].includes(o.fulfillment_method)) return false;
      if (channelFilter === 'merchant' && o.order_type !== 'merchant_fulfillment') return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        o.invoice_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_phone.includes(q) ||
        (o.parcel_id && o.parcel_id.toLowerCase().includes(q)) ||
        (o.merchant_name && o.merchant_name.toLowerCase().includes(q))
      );
    });
  }, [pendingOrders, timingFilter, channelFilter, searchQuery, todayIso]);

  const filteredPacked = useMemo(() => {
    return packedOrders.filter(o => {
      if (stageFilter !== 'all' && stageOf(o) !== stageFilter) return false;
      if (!dispatchSearch.trim()) return true;
      const q = dispatchSearch.toLowerCase();
      return (
        o.invoice_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_phone.includes(q) ||
        (o.courier_tracking_code && o.courier_tracking_code.toLowerCase().includes(q)) ||
        (o.parcel_id && o.parcel_id.toLowerCase().includes(q))
      );
    });
  }, [packedOrders, stageFilter, dispatchSearch]);

  const handoffCounts = useMemo(() => {
    const counts: Record<HandoffStage, number> = {
      packed: 0,
      booked: 0,
      label_printed: 0,
      instant_ready: 0,
      ready: 0,
    };
    packedOrders.forEach(o => {
      counts[stageOf(o)] += 1;
    });
    return counts;
  }, [packedOrders]);

  useEffect(() => {
    if (selectedOrder) {
      barcodeInputRef.current?.focus();
      setScannedItems({});
      setConfirmOverrideId(null);
      setErrorMsg(null);
      const totalBottles = selectedOrder.items.reduce((s, i) => s + i.quantity, 0);
      setPackageWeight(totalBottles * 350 + 100);
      setBoxSize(totalBottles === 1 ? 'Small Box (100ml)' : totalBottles <= 3 ? 'Medium Box' : 'Large Gift Box');
      setFreeGiftChecked(selectedOrder.total >= 5000 || Boolean(selectedOrder.testers && selectedOrder.testers.length > 0));
      setQaNotes('');
    }
  }, [selectedOrder?.id]);

  useEffect(() => {
    if (activeTab === 'handoff') {
      setTimeout(() => handoffScannerRef.current?.focus(), 60);
    } else if (selectedOrder) {
      setTimeout(() => barcodeInputRef.current?.focus(), 60);
    }
  }, [activeTab]);

  // Keep selectedOrder valid if it gets packed/cancelled externally
  useEffect(() => {
    if (selectedOrder && !pendingOrders.some(o => o.id === selectedOrder.id)) {
      setSelectedOrder(null);
    }
  }, [pendingOrders, selectedOrder?.id]);

  // Prune batch selection when queue changes
  useEffect(() => {
    setSelectedForBatchDispatch(prev =>
      prev.filter(id => {
        const ord = packedOrders.find(o => o.id === id);
        if (!ord) return false;
        const st = stageOf(ord);
        return st === 'ready' || st === 'instant_ready';
      })
    );
  }, [packedOrders]);

  const handleOpenMerchantSticker = (order: Order) => {
    setMerchantStickerOrder(order);
    setShowMerchantStickerModal(true);
  };

  const handleOpenAddressSticker = (order: Order) => {
    setAddressStickerOrder(order);
    setShowAddressStickerModal(true);
  };

  const handleSelectOrder = (order: Order) => {
    setSelectedOrder(order);
    setSuccessMsg(null);
  };

  const handleScanBarcode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;

    const trimmed = scanInput.trim().toUpperCase();

    // 1. Switch to order if scan matches an invoice number or order barcode
    const matchedOrder = pendingOrders.find(
      o => o.invoice_number.toUpperCase() === trimmed || o.order_barcode?.toUpperCase() === trimmed
    );
    if (matchedOrder) {
      setSelectedOrder(matchedOrder);
      sound.playSuccessBeep();
      setSuccessMsg(`Loaded ${matchedOrder.invoice_number}`);
      setScanInput('');
      return;
    }

    if (!selectedOrder) {
      setErrorMsg(`Select an order or scan an invoice barcode first (scanned "${scanInput}").`);
      sound.playErrorBuzzer();
      setScanInput('');
      return;
    }

    // 2. Match item in selected order (prefer unfulfilled line if multiple exist)
    const matchedItem = selectedOrder.items.find(
      it =>
        (scannedItems[it.product_id] || 0) < it.quantity &&
        (it.barcode.toUpperCase() === trimmed ||
          it.sku.toUpperCase() === trimmed ||
          it.product_name.toUpperCase().includes(trimmed))
    ) || selectedOrder.items.find(
      it =>
        it.barcode.toUpperCase() === trimmed ||
        it.sku.toUpperCase() === trimmed ||
        it.product_name.toUpperCase().includes(trimmed)
    );

    if (matchedItem) {
      const currentCount = scannedItems[matchedItem.product_id] || 0;
      if (currentCount + 1 > matchedItem.quantity) {
        setErrorMsg(`All ${matchedItem.quantity} unit(s) of ${matchedItem.product_name} are already verified.`);
        sound.playErrorBuzzer();
      } else {
        const newCount = currentCount + 1;
        setScannedItems(prev => ({
          ...prev,
          [matchedItem.product_id]: newCount,
        }));
        setErrorMsg(null);
        sound.playSuccessBeep();

        const allCompleted = selectedOrder.items.every(it => {
          const count = it.product_id === matchedItem.product_id ? newCount : (scannedItems[it.product_id] || 0);
          return count >= it.quantity;
        });

        if (allCompleted) {
          setSuccessMsg(`All ${selectedOrder.items.length} line(s) verified. Ready to seal.`);
        }
      }
    } else {
      setErrorMsg(`Barcode "${scanInput}" does not match any item in ${selectedOrder.invoice_number}.`);
      sound.playErrorBuzzer();
    }

    setScanInput('');
    barcodeInputRef.current?.focus();
  };

  const isOrderFullyScanned =
    selectedOrder &&
    selectedOrder.items.every(it => (scannedItems[it.product_id] || 0) >= it.quantity);

  const handleCompletePacking = async () => {
    if (!selectedOrder) return;
    const completedId = selectedOrder.id;
    const currentIdx = filteredPending.findIndex(o => o.id === completedId);
    const nextOrder =
      filteredPending.find((o, idx) => idx > currentIdx && o.id !== completedId) ||
      filteredPending.find(o => o.id !== completedId) ||
      null;

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const packed = await packOrder(completedId, {
        package_weight_grams: packageWeight,
        box_size: boxSize,
        qa_notes: qaNotes.trim() || undefined,
      });

      sound.playSuccessBeep();
      setLastPackedOrder(packed);
      setSuccessMsg(`${packed.invoice_number} packed and stock deducted.`);
      setSelectedOrder(nextOrder);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to complete packing');
      sound.playErrorBuzzer();
    } finally {
      setIsSubmitting(false);
    }
  };

  const applySupervisorOverride = () => {
    if (!selectedOrder) return;
    const autoScanned: Record<string, number> = {};
    selectedOrder.items.forEach(it => {
      autoScanned[it.product_id] = it.quantity;
    });
    setScannedItems(autoScanned);
    setConfirmOverrideId(null);
    setErrorMsg(null);
    sound.playSuccessBeep();
    setSuccessMsg('Supervisor override applied. All line quantities verified.');
  };

  // Post-pack 1-click Steadfast book & print label from Station
  const handleQuickBookAndPrint = async (order: Order) => {
    setQuickActionBusy(true);
    setErrorMsg(null);
    try {
      const target = order.courier_booked ? order : await bookCourier(order.id);
      sound.playSuccessBeep();
      setLastPackedOrder(target);
      setLabelOrder(target);
      setShowShippingLabelModal(true);
      setSuccessMsg(
        `${target.invoice_number} booked (${target.courier_tracking_code}). Label ready to print.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Courier booking failed');
      sound.playErrorBuzzer();
    } finally {
      setQuickActionBusy(false);
    }
  };

  const handleQuickInstantHandover = async (order: Order) => {
    setQuickActionBusy(true);
    setErrorMsg(null);
    try {
      await dispatchOrder(order.id);
      sound.playSuccessBeep();
      setSuccessMsg(`${order.invoice_number} handed over to rider.`);
      setLastPackedOrder(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Rider handover failed');
      sound.playErrorBuzzer();
    } finally {
      setQuickActionBusy(false);
    }
  };

  // ---- Courier Handoff workflow handlers ----
  const handleBook = async (order: Order) => {
    setDispatchingId(order.id);
    setTrackErrorMsg(null);
    try {
      const updated = await bookCourier(order.id);
      sound.playSuccessBeep();
      setFlowMsg(
        `${order.invoice_number} booked (Consignment #${updated.courier_consignment_id}, Tracking: ${updated.courier_tracking_code}). Print thermal label next.`
      );
    } catch (err: any) {
      setTrackErrorMsg(err.message || 'Booking failed');
      sound.playErrorBuzzer();
    } finally {
      setDispatchingId(null);
    }
  };

  const handleBookAllUnbooked = async () => {
    const unbooked = filteredPacked.filter(o => stageOf(o) === 'packed' && o.fulfillment_method === 'steadfast');
    if (unbooked.length === 0) return;
    setIsBatchBooking(true);
    setTrackErrorMsg(null);
    let successCount = 0;
    const failures: string[] = [];
    for (const order of unbooked) {
      try {
        await bookCourier(order.id);
        successCount++;
      } catch (err: any) {
        failures.push(`${order.invoice_number}: ${err.message || 'failed'}`);
      }
    }
    setIsBatchBooking(false);
    if (successCount > 0) {
      sound.playSuccessBeep();
      setFlowMsg(`Booked ${successCount} Steadfast consignment(s).`);
    }
    if (failures.length > 0) {
      sound.playErrorBuzzer();
      setTrackErrorMsg(failures.join(' | '));
    }
  };

  const handlePrintLabel = (order: Order) => {
    if (!order.courier_booked || !order.courier_tracking_code) {
      setTrackErrorMsg(`Book ${order.invoice_number} with Steadfast before printing the thermal label.`);
      sound.playErrorBuzzer();
      return;
    }
    setLabelOrder(order);
    setShowShippingLabelModal(true);
  };

  const handleLabelPrinted = async (order: Order) => {
    setDispatchingId(order.id);
    setTrackErrorMsg(null);
    try {
      await recordLabelPrinted(order.id);
      sound.playSuccessBeep();
      setFlowMsg(`${order.invoice_number} thermal label recorded as attached. Scan tracking barcode to verify.`);
    } catch (err: any) {
      setTrackErrorMsg(err.message || 'Failed to record label print');
      sound.playErrorBuzzer();
    } finally {
      setDispatchingId(null);
    }
  };

  const handleVerifyTracking = async (order: Order, scannedBarcode: string) => {
    if (!scannedBarcode.trim()) return;
    setDispatchingId(order.id);
    setTrackErrorMsg(null);
    try {
      const updated = await verifyTrackingBarcode(order.id, scannedBarcode.trim());
      sound.playSuccessBeep();
      setFlowMsg(`${order.invoice_number} tracking verified (${updated.courier_tracking_code}). Ready to dispatch.`);
    } catch (err: any) {
      setTrackErrorMsg(err.message || 'Tracking verification failed');
      sound.playErrorBuzzer();
    } finally {
      setDispatchingId(null);
    }
  };

  const handleGlobalVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = globalVerifyInput.trim();
    if (!code) return;
    const upper = code.toUpperCase();
    setTrackErrorMsg(null);

    const matched = packedOrders.find(
      o =>
        (o.courier_tracking_code && o.courier_tracking_code.toUpperCase() === upper) ||
        (o.courier_consignment_id && o.courier_consignment_id.toUpperCase() === upper) ||
        o.invoice_number.toUpperCase() === upper
    );

    if (!matched) {
      setTrackErrorMsg(`No packed parcel matched code "${code}".`);
      sound.playErrorBuzzer();
      setGlobalVerifyInput('');
      return;
    }

    const st = stageOf(matched);
    if (st === 'label_printed') {
      await handleVerifyTracking(matched, code);
      setGlobalVerifyInput('');
      handoffScannerRef.current?.focus();
      return;
    }

    if (st === 'booked') {
      setTrackErrorMsg(`${matched.invoice_number} must have its thermal label printed and attached before verification.`);
      sound.playErrorBuzzer();
    } else if (st === 'packed') {
      setTrackErrorMsg(`${matched.invoice_number} has not been booked with Steadfast yet.`);
      sound.playErrorBuzzer();
    } else if (st === 'ready') {
      setFlowMsg(`${matched.invoice_number} is already verified and ready for dispatch.`);
      sound.playSuccessBeep();
    } else if (st === 'instant_ready') {
      setFlowMsg(`${matched.invoice_number} is an Instant Delivery parcel ready for rider handover.`);
      sound.playSuccessBeep();
    }
    setDispatchSearch(matched.invoice_number);
    setGlobalVerifyInput('');
  };

  const handleDispatch = async (order: Order) => {
    setDispatchingId(order.id);
    setTrackErrorMsg(null);
    try {
      const updated = await dispatchOrder(order.id);
      sound.playSuccessBeep();
      setFlowMsg(
        `${order.invoice_number} dispatched${updated.courier_tracking_code ? ` (${updated.courier_tracking_code})` : ''}.`
      );
    } catch (err: any) {
      setTrackErrorMsg(err.message || 'Dispatch failed');
      sound.playErrorBuzzer();
    } finally {
      setDispatchingId(null);
    }
  };

  const handleBatchDispatch = async () => {
    if (selectedForBatchDispatch.length === 0) return;
    setConfirmBatchDispatch(false);
    setTrackErrorMsg(null);
    let dispatchedCount = 0;
    const errors: string[] = [];

    for (const orderId of selectedForBatchDispatch) {
      try {
        await dispatchOrder(orderId);
        dispatchedCount++;
      } catch (err: any) {
        errors.push(`${orderId}: ${err.message || 'Dispatch failed'}`);
      }
    }
    setSelectedForBatchDispatch([]);
    if (dispatchedCount > 0) {
      sound.playSuccessBeep();
      setFlowMsg(`Dispatched ${dispatchedCount} parcel(s).`);
    }
    if (errors.length > 0) {
      sound.playErrorBuzzer();
      setTrackErrorMsg(errors.join(' | '));
    }
  };

  const readyDispatchableIds = useMemo(
    () =>
      filteredPacked
        .filter(o => {
          const st = stageOf(o);
          return st === 'ready' || st === 'instant_ready';
        })
        .map(o => o.id),
    [filteredPacked]
  );

  const unbookedSteadfastCount = useMemo(
    () => filteredPacked.filter(o => stageOf(o) === 'packed' && o.fulfillment_method === 'steadfast').length,
    [filteredPacked]
  );

  const formatFulfillmentLabel = (o: Order) => {
    if (o.fulfillment_method === 'steadfast') return 'Steadfast';
    if (o.fulfillment_method === 'instant_delivery') {
      return `Instant${o.instant_delivery_provider ? ` · ${o.instant_delivery_provider}` : ''}`;
    }
    if (o.fulfillment_method === 'self_pickup') return 'Self Pickup';
    return 'Local Delivery';
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Header Bar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[var(--text)] leading-tight">
              Packing & Courier Handoff
            </h1>
            <div className="text-xs text-[var(--text-secondary)] font-num mt-0.5">
              {pendingOrders.length} awaiting packing · {packedOrders.length} in handoff queue
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('station')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 border ${
              activeTab === 'station'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span className="font-num">Packing Station ({pendingOrders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('handoff')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 border ${
              activeTab === 'handoff'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] border-[var(--border)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span className="font-num">Courier Handoff ({packedOrders.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'station' ? (
        <div className="space-y-4">
          {/* Post-Pack Instant Action Strip — avoids switching tabs after every order */}
          {liveLastPackedOrder && liveLastPackedOrder.status === 'packed' && (
            <div className="bg-[var(--card)] border border-[color-mix(in_srgb,var(--status-green)_35%,var(--border))] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[var(--status-green)] shrink-0" />
                <div className="text-xs">
                  <span className="font-bold text-[var(--text)] font-num">{liveLastPackedOrder.invoice_number}</span>
                  <span className="text-[var(--text-secondary)] ml-2">
                    {liveLastPackedOrder.customer_name} · Packed
                    {liveLastPackedOrder.courier_tracking_code ? ` · ${liveLastPackedOrder.courier_tracking_code}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex items-center flex-wrap gap-2">
                {liveLastPackedOrder.fulfillment_method === 'steadfast' && (
                  <button
                    type="button"
                    disabled={quickActionBusy}
                    onClick={() => handleQuickBookAndPrint(liveLastPackedOrder)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-90 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {liveLastPackedOrder.courier_booked ? (
                      <>
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print 4x6 Label</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5" />
                        <span>{quickActionBusy ? 'Booking...' : 'Book Steadfast & Print Label'}</span>
                      </>
                    )}
                  </button>
                )}

                {liveLastPackedOrder.fulfillment_method === 'instant_delivery' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenAddressSticker(liveLastPackedOrder)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Address Sticker</span>
                    </button>
                    <button
                      type="button"
                      disabled={quickActionBusy}
                      onClick={() => handleQuickInstantHandover(liveLastPackedOrder)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--status-green)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>{quickActionBusy ? 'Dispatching...' : 'Hand Over to Rider'}</span>
                    </button>
                  </>
                )}

                {liveLastPackedOrder.order_type === 'merchant_fulfillment' && (
                  <button
                    type="button"
                    onClick={() => handleOpenMerchantSticker(liveLastPackedOrder)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>Merchant Sticker</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('handoff')}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
                >
                  Open Handoff Queue
                </button>

                <button
                  type="button"
                  onClick={() => setLastPackedOrder(null)}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Dismiss packed notification"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Confirmed Orders Queue */}
            <div className="lg:col-span-5">
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Packing Queue
                  </h2>
                  <span className="text-xs font-num font-semibold text-[var(--status-amber)]">
                    {filteredPending.length} / {pendingOrders.length}
                  </span>
                </div>

                {/* Search + Timing */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Invoice, name, phone, parcel ID..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex rounded-lg border border-[var(--border)] overflow-hidden text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setTimingFilter('all')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        timingFilter === 'all'
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                          : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimingFilter('today')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        timingFilter === 'today'
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                          : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Today
                    </button>
                  </div>
                </div>

                {/* Channel Filter Bar */}
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'steadfast', label: 'Steadfast' },
                      { id: 'instant_delivery', label: 'Instant' },
                      { id: 'local', label: 'Local / Pickup' },
                      { id: 'merchant', label: 'Dropship' },
                    ] as { id: ChannelFilter; label: string }[]
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChannelFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                        channelFilter === tab.id
                          ? 'bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--surface-sunken)] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Queue List */}
                <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                  {filteredPending.length === 0 ? (
                    <div className="p-8 text-center bg-[var(--surface-sunken)] rounded-lg border border-dashed border-[var(--border)]">
                      <Package className="w-7 h-7 text-[var(--text-muted)] mx-auto mb-2" />
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {pendingOrders.length === 0 ? 'No confirmed orders awaiting packing' : 'No orders match active filters'}
                      </p>
                    </div>
                  ) : (
                    filteredPending.map(order => {
                      const isSelected = selectedOrder?.id === order.id;
                      const totalBottles = order.items.reduce((s, i) => s + i.quantity, 0);

                      return (
                        <button
                          key={order.id}
                          type="button"
                          onClick={() => handleSelectOrder(order)}
                          className={`w-full p-3 text-left rounded-lg border cursor-pointer transition-colors flex flex-col gap-1.5 ${
                            isSelected
                              ? 'bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))] border-[var(--accent)]'
                              : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-sunken)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-num font-bold text-xs text-[var(--accent)]">
                              {order.invoice_number}
                            </span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded border border-[color-mix(in_srgb,var(--status-teal)_28%,transparent)] bg-[color-mix(in_srgb,var(--status-teal)_10%,transparent)] text-[var(--status-teal)]">
                              {formatFulfillmentLabel(order)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-bold text-[var(--text)] truncate">{order.customer_name}</div>
                            <div className="text-[11px] font-num text-[var(--text-secondary)] shrink-0">{order.customer_phone}</div>
                          </div>

                          {order.order_type === 'merchant_fulfillment' && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_25%,transparent)] inline-flex items-center gap-1">
                                <Building2 className="w-2.5 h-2.5" />
                                Dropship{order.merchant_name ? `: ${order.merchant_name}` : ''}
                                {order.parcel_id ? ` · ${order.parcel_id}` : ''}
                              </span>
                            </div>
                          )}

                          <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1">
                            {order.delivery_address_text || 'Self pickup at store'}
                          </div>

                          {order.packing_note && (
                            <div className="p-2 rounded bg-[color-mix(in_srgb,var(--status-amber)_12%,var(--surface))] border border-[color-mix(in_srgb,var(--status-amber)_35%,transparent)] text-[11px]">
                              <div className="flex items-center gap-1 font-bold uppercase text-[10px] text-[var(--status-amber)]">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Packing Note</span>
                              </div>
                              <p className="mt-0.5 font-medium text-[var(--text)] whitespace-pre-wrap leading-tight">
                                {order.packing_note}
                              </p>
                            </div>
                          )}

                          {order.testers && order.testers.length > 0 && (
                            <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--status-green)]">
                              <Gift className="w-3 h-3" />
                              <span className="font-num">{order.testers.reduce((s, t) => s + t.quantity, 0)} sample(s) included</span>
                            </div>
                          )}

                          <div className="pt-1.5 border-t border-[var(--border)] flex items-center justify-between text-xs">
                            <span className="font-num font-medium text-[var(--text-secondary)]">
                              {totalBottles} unit(s) · {order.items.length} SKU
                            </span>
                            <span className="font-num font-bold text-[var(--text)]">
                              &#2547;{order.total.toLocaleString()}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Right: Active Packing Verification Station */}
            <div className="lg:col-span-7">
              {selectedOrder ? (
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-5 space-y-4">
                  {/* Station Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between border-b border-[var(--border)] pb-3.5 gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-num font-bold text-sm text-[var(--accent)]">
                          {selectedOrder.invoice_number}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-secondary)]">
                          {formatFulfillmentLabel(selectedOrder)}
                        </span>
                        {selectedOrder.order_type === 'merchant_fulfillment' && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[color-mix(in_srgb,var(--status-green)_12%,transparent)] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_28%,transparent)] inline-flex items-center gap-1">
                            <Building2 className="w-3 h-3" />
                            {selectedOrder.merchant_name || 'Dropship'}
                            {selectedOrder.parcel_id ? ` (${selectedOrder.parcel_id})` : ''}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[var(--text)] mt-1">
                        {selectedOrder.customer_name}
                      </h3>
                      <div className="text-xs text-[var(--text-secondary)] font-num mt-0.5">
                        {selectedOrder.customer_phone} · Total &#2547;{selectedOrder.total.toLocaleString()}
                        {selectedOrder.due_amount > 0 ? ` · Due &#2547;${selectedOrder.due_amount.toLocaleString()}` : ' · Prepaid'}
                      </div>
                    </div>

                    <div className="flex items-center flex-wrap gap-2">
                      {selectedOrder.order_type === 'merchant_fulfillment' ? (
                        <button
                          type="button"
                          onClick={() => handleOpenMerchantSticker(selectedOrder)}
                          className="px-3 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Tag className="w-3.5 h-3.5 text-[var(--accent-secondary)]" />
                          <span>Merchant Sticker</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowInvoiceModal(true)}
                          className="px-3 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View Invoice</span>
                        </button>
                      )}

                      {confirmOverrideId === selectedOrder.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={applySupervisorOverride}
                            className="px-2.5 py-1.5 bg-[var(--status-amber)] text-white text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                          >
                            Confirm Override
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmOverrideId(null)}
                            className="px-2 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-medium text-[var(--text-secondary)] rounded-lg cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmOverrideId(selectedOrder.id)}
                          className="px-3 py-1.5 bg-[color-mix(in_srgb,var(--status-amber)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-amber)_28%,transparent)] text-xs font-semibold text-[var(--status-amber)] rounded-lg hover:bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] flex items-center gap-1.5 cursor-pointer"
                          title="Verify all items without scanning"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Override</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Packing Note */}
                  {selectedOrder.packing_note && (
                    <div className="p-3 bg-[color-mix(in_srgb,var(--status-amber)_12%,var(--surface))] border border-[color-mix(in_srgb,var(--status-amber)_40%,transparent)] rounded-lg space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--status-amber)]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Packing Note</span>
                      </div>
                      <p className="text-xs font-semibold text-[var(--text)] whitespace-pre-wrap leading-relaxed">
                        {selectedOrder.packing_note}
                      </p>
                    </div>
                  )}

                  {/* Feedback Banners */}
                  {errorMsg && (
                    <div className="p-3 bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{errorMsg}</span>
                      </div>
                      <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {successMsg && (
                    <div className="p-3 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{successMsg}</span>
                      </div>
                      <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Barcode Scanner Input */}
                  <form onSubmit={handleScanBarcode} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                      <span className="flex items-center gap-1 uppercase tracking-wider text-[var(--accent)]">
                        <Scan className="w-3.5 h-3.5" />
                        <span>Barcode Scan Verification</span>
                      </span>
                      <span className="text-[var(--text-muted)]">Bottle barcode, SKU, or invoice</span>
                    </div>

                    <div className="relative">
                      <input
                        ref={barcodeInputRef}
                        type="text"
                        value={scanInput}
                        onChange={e => setScanInput(e.target.value)}
                        placeholder="Scan barcode or SKU and press Enter..."
                        className="w-full pl-3.5 pr-24 py-2.5 text-sm font-num font-semibold bg-[var(--surface-sunken)] border border-[var(--accent)] rounded-lg text-[var(--text)] focus:bg-[var(--card)] focus:outline-hidden"
                      />
                      <button
                        type="submit"
                        className="absolute right-1.5 top-1.5 px-3.5 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-md hover:opacity-90 cursor-pointer"
                      >
                        Verify
                      </button>
                    </div>
                  </form>

                  {/* Line Items Verification List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold uppercase text-[var(--text-secondary)]">
                      <span>Order Items ({selectedOrder.items.length} SKU)</span>
                      <span className="font-num text-[var(--accent)]">
                        {(Object.values(scannedItems) as number[]).reduce((s, c) => s + c, 0)} /{' '}
                        {selectedOrder.items.reduce((s, i) => s + i.quantity, 0)} Verified
                      </span>
                    </div>

                    <div className="border border-[var(--border)] rounded-lg overflow-hidden divide-y divide-[var(--border)]">
                      {selectedOrder.items.map((it, idx) => {
                        const scanned = scannedItems[it.product_id] || 0;
                        const isMatched = scanned >= it.quantity;

                        return (
                          <div
                            key={idx}
                            className={`px-3.5 py-2.5 flex items-center justify-between text-xs ${
                              isMatched
                                ? 'bg-[color-mix(in_srgb,var(--status-green)_8%,var(--surface))]'
                                : 'bg-[var(--card)]'
                            }`}
                          >
                            <div className="pr-4">
                              <div className="font-semibold text-[var(--text)] text-xs">{it.product_name}</div>
                              <div className="font-num text-[11px] text-[var(--text-secondary)] mt-0.5 flex items-center gap-2">
                                <span>SKU: <strong className="text-[var(--text)]">{it.sku}</strong></span>
                                <span>·</span>
                                <span>Barcode: <strong className="text-[var(--text)]">{it.barcode}</strong></span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-num font-bold text-sm text-[var(--text)]">
                                {scanned} / {it.quantity}
                              </span>
                              <div
                                className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                  isMatched
                                    ? 'bg-[var(--status-green)] text-white'
                                    : 'bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Free Testers / Samples */}
                  {selectedOrder.testers && selectedOrder.testers.length > 0 && (
                    <div className="p-3 bg-[color-mix(in_srgb,var(--status-green)_8%,var(--surface))] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] rounded-lg space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-[var(--status-green)]">
                        <div className="flex items-center gap-1.5">
                          <Gift className="w-3.5 h-3.5" />
                          <span>Include Samples ({selectedOrder.testers.length})</span>
                        </div>
                        <span className="text-[10px] font-semibold">No scan required</span>
                      </div>
                      <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded bg-[var(--card)]">
                        {selectedOrder.testers.map((t, idx) => (
                          <div key={idx} className="px-2.5 py-2 flex items-center justify-between text-xs">
                            <div>
                              <div className="font-semibold text-[var(--text)]">{t.product_name}</div>
                              <div className="text-[10px] font-num text-[var(--text-secondary)]">
                                {t.sku ? `SKU: ${t.sku}` : 'Sample Vial'}
                              </div>
                            </div>
                            <span className="font-num font-bold text-xs px-2 py-0.5 rounded bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text)]">
                              Qty: {t.quantity}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Packaging QA Checklist & Parcel Specs */}
                  <div className="p-3.5 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="flex items-center gap-2 bg-[var(--card)] px-2.5 py-2 border border-[var(--border)] rounded-md text-xs font-medium text-[var(--text)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bubbleWrapChecked}
                          onChange={e => setBubbleWrapChecked(e.target.checked)}
                          className="rounded text-[var(--accent)] focus:ring-0"
                        />
                        <span>Double Bubble Wrap</span>
                      </label>

                      <label className="flex items-center gap-2 bg-[var(--card)] px-2.5 py-2 border border-[var(--border)] rounded-md text-xs font-medium text-[var(--text)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={fragileStickerChecked}
                          onChange={e => setFragileStickerChecked(e.target.checked)}
                          className="rounded text-[var(--accent)] focus:ring-0"
                        />
                        <span>Fragile Sticker</span>
                      </label>

                      <label className="flex items-center gap-2 bg-[var(--card)] px-2.5 py-2 border border-[var(--border)] rounded-md text-xs font-medium text-[var(--text)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={freeGiftChecked}
                          onChange={e => setFreeGiftChecked(e.target.checked)}
                          className="rounded text-[var(--accent)] focus:ring-0"
                        />
                        <span>Sample Included</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[var(--text-secondary)] mb-1">
                          Weight (Grams)
                        </label>
                        <div className="relative">
                          <Scale className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
                          <input
                            type="number"
                            value={packageWeight}
                            onChange={e => setPackageWeight(Number(e.target.value))}
                            className="w-full pl-8 pr-2.5 py-1.5 text-xs font-num font-semibold bg-[var(--card)] border border-[var(--border)] rounded-md text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[var(--text-secondary)] mb-1">
                          Box Size
                        </label>
                        <select
                          value={boxSize}
                          onChange={e => setBoxSize(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-medium bg-[var(--card)] border border-[var(--border)] rounded-md text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                        >
                          <option value="Small Box (100ml)">Small Box (1 Bottle)</option>
                          <option value="Medium Box">Medium Box (2-3 Bottles)</option>
                          <option value="Large Gift Box">Large Box / Combo</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[var(--text-secondary)] mb-1">
                          QA Note (Optional)
                        </label>
                        <input
                          type="text"
                          value={qaNotes}
                          onChange={e => setQaNotes(e.target.value)}
                          placeholder="Batch / seal notes"
                          className="w-full px-2.5 py-1.5 text-xs bg-[var(--card)] border border-[var(--border)] rounded-md text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Complete Packing CTA */}
                  <button
                    type="button"
                    onClick={handleCompletePacking}
                    disabled={!isOrderFullyScanned || isSubmitting}
                    className="w-full py-3 bg-[var(--accent)] text-[var(--accent-contrast)] text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 transition-opacity"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {isSubmitting
                        ? 'Deducting Stock & Sealing Parcel...'
                        : isOrderFullyScanned
                        ? 'Complete Packing & Deduct Stock'
                        : 'Scan All Items to Complete Packing'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-12 text-center space-y-4">
                  <div className="w-12 h-12 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-full flex items-center justify-center mx-auto text-[var(--accent)]">
                    <Scan className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[var(--text)]">Select or Scan Next Order</h4>
                    <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto mt-1">
                      Choose an order from the queue or scan an invoice barcode to load verification items.
                    </p>
                  </div>
                  {filteredPending.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectOrder(filteredPending[0])}
                      className="px-4 py-2 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                    >
                      Load Next Order ({filteredPending[0].invoice_number})
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Courier Handoff Tab */
        <div className="space-y-4">
          {/* Stage Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {(
              [
                { stage: 'packed', label: 'Awaiting Booking', count: handoffCounts.packed, color: 'var(--text-secondary)' },
                { stage: 'booked', label: 'Label Pending', count: handoffCounts.booked, color: 'var(--status-amber)' },
                { stage: 'label_printed', label: 'Verify Tracking', count: handoffCounts.label_printed, color: 'var(--status-teal)' },
                { stage: 'ready', label: 'Courier Ready', count: handoffCounts.ready, color: 'var(--status-green)' },
                { stage: 'instant_ready', label: 'Instant Rider Ready', count: handoffCounts.instant_ready, color: 'var(--accent)' },
              ] as { stage: HandoffStage; label: string; count: number; color: string }[]
            ).map(card => {
              const active = stageFilter === card.stage;
              return (
                <button
                  key={card.stage}
                  type="button"
                  onClick={() => setStageFilter(active ? 'all' : card.stage)}
                  className={`text-left bg-[var(--card)] border rounded-xl p-3.5 cursor-pointer transition-colors ${
                    active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_5%,var(--card))]' : 'border-[var(--border)] hover:bg-[var(--surface-sunken)]'
                  }`}
                >
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">{card.label}</div>
                  <div className="text-xl font-bold font-num mt-1" style={{ color: card.color }}>
                    {card.count}
                  </div>
                </button>
              );
            })}
          </div>

          {flowMsg && (
            <div className="p-3 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{flowMsg}</span>
              </div>
              <button type="button" onClick={() => setFlowMsg(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {trackErrorMsg && (
            <div className="p-3 bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{trackErrorMsg}</span>
              </div>
              <button type="button" onClick={() => setTrackErrorMsg(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Operations & Scanner Bar */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Global Tracking Verification Gun */}
              <form onSubmit={handleGlobalVerifySubmit} className="flex-1 flex items-center gap-2">
                <div className="relative flex-1">
                  <Scan className="w-4 h-4 text-[var(--accent)] absolute left-3 top-2.5" />
                  <input
                    ref={handoffScannerRef}
                    type="text"
                    value={globalVerifyInput}
                    onChange={e => setGlobalVerifyInput(e.target.value)}
                    placeholder="Global Handoff Scanner: scan Steadfast tracking barcode to verify label..."
                    className="w-full pl-9 pr-3 py-2 text-xs font-num bg-[var(--surface-sunken)] border border-[var(--accent)] rounded-lg text-[var(--text)] focus:bg-[var(--card)] focus:outline-hidden"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-2 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer shrink-0"
                >
                  Verify Scan
                </button>
              </form>

              {/* Batch Operations */}
              <div className="flex items-center flex-wrap gap-2">
                {unbookedSteadfastCount > 0 && (
                  <button
                    type="button"
                    disabled={isBatchBooking}
                    onClick={handleBookAllUnbooked}
                    className="px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span className="font-num">
                      {isBatchBooking ? 'Booking...' : `Book Unbooked (${unbookedSteadfastCount})`}
                    </span>
                  </button>
                )}

                {readyDispatchableIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedForBatchDispatch.length === readyDispatchableIds.length) {
                        setSelectedForBatchDispatch([]);
                      } else {
                        setSelectedForBatchDispatch(readyDispatchableIds);
                      }
                    }}
                    className="px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-secondary)] text-xs font-semibold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer font-num"
                  >
                    {selectedForBatchDispatch.length === readyDispatchableIds.length
                      ? 'Clear Selection'
                      : `Select Ready (${readyDispatchableIds.length})`}
                  </button>
                )}

                {selectedForBatchDispatch.length > 0 && (
                  confirmBatchDispatch ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleBatchDispatch}
                        className="px-3.5 py-2 bg-[var(--status-green)] text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer font-num"
                      >
                        Confirm Dispatch ({selectedForBatchDispatch.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBatchDispatch(false)}
                        className="px-2.5 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-medium text-[var(--text-secondary)] rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmBatchDispatch(true)}
                      className="px-3.5 py-2 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center gap-1.5 font-num"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Dispatch Selected ({selectedForBatchDispatch.length})</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Search & Stage Filter Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={dispatchSearch}
                  onChange={e => setDispatchSearch(e.target.value)}
                  placeholder="Filter queue by invoice, customer, phone, or tracking code..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                />
                {dispatchSearch && (
                  <button
                    type="button"
                    onClick={() => setDispatchSearch('')}
                    className="absolute right-2 top-2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                    aria-label="Clear filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: `All (${packedOrders.length})` },
                    { id: 'packed', label: 'To Book' },
                    { id: 'booked', label: 'Label Pending' },
                    { id: 'label_printed', label: 'Verify Scan' },
                    { id: 'ready', label: 'Ready' },
                    { id: 'instant_ready', label: 'Instant Rider' },
                  ] as { id: StageFilter; label: string }[]
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStageFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer border ${
                      stageFilter === tab.id
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                        : 'bg-[var(--surface-sunken)] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Table of Packed Orders */}
            <div className="dense-table-container">
              <div className="overflow-x-auto">
                <table className="dense-table">
                  <thead>
                    <tr>
                      <th className="w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            readyDispatchableIds.length > 0 &&
                            readyDispatchableIds.every(id => selectedForBatchDispatch.includes(id))
                          }
                          disabled={readyDispatchableIds.length === 0}
                          onChange={e => {
                            if (e.target.checked) {
                              setSelectedForBatchDispatch(readyDispatchableIds);
                            } else {
                              setSelectedForBatchDispatch([]);
                            }
                          }}
                          className="rounded text-[var(--accent)]"
                        />
                      </th>
                      <th>Invoice</th>
                      <th>Customer</th>
                      <th>Tracking / Channel</th>
                      <th>Handoff Stage</th>
                      <th className="text-right">Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPacked.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[var(--text-secondary)]">
                          No packed parcels match the active filter.
                        </td>
                      </tr>
                    ) : (
                      filteredPacked.map(order => {
                        const stage = stageOf(order);
                        const busy = dispatchingId === order.id;
                        const canDispatch = stage === 'ready' || stage === 'instant_ready';
                        const trackInput = trackScanInputs[order.id] || '';
                        return (
                          <tr key={order.id} className="align-top">
                            <td className="text-center">
                              <input
                                type="checkbox"
                                checked={selectedForBatchDispatch.includes(order.id)}
                                disabled={!canDispatch}
                                title={canDispatch ? 'Select to dispatch' : 'Complete booking, label & verification first'}
                                onChange={e => {
                                  if (e.target.checked) {
                                    setSelectedForBatchDispatch(prev => [...prev, order.id]);
                                  } else {
                                    setSelectedForBatchDispatch(prev => prev.filter(id => id !== order.id));
                                  }
                                }}
                                className="rounded text-[var(--accent)]"
                              />
                            </td>
                            <td>
                              <div className="font-num font-bold text-[var(--accent)]">{order.invoice_number}</div>
                              <div className="text-[11px] text-[var(--text-muted)] font-num">
                                {new Date(order.created_at).toLocaleDateString('en-GB')}
                              </div>
                            </td>
                            <td>
                              <div className="font-semibold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                                <span>{order.customer_name}</span>
                                {order.order_type === 'merchant_fulfillment' && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color-mix(in_srgb,var(--accent)_25%,transparent)]">
                                    <Building2 className="w-2.5 h-2.5" />
                                    <span>Dropship</span>
                                  </span>
                                )}
                              </div>
                              <div className="font-num text-[11px] text-[var(--text-secondary)]">{order.customer_phone}</div>
                              {order.order_type === 'merchant_fulfillment' && (order.merchant_name || order.parcel_id) && (
                                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                                  {order.merchant_name && <span>{order.merchant_name}</span>}
                                  {order.merchant_name && order.parcel_id && <span> · </span>}
                                  {order.parcel_id && <span className="font-num">PID: {order.parcel_id}</span>}
                                </div>
                              )}
                              {order.items.length > 0 && (
                                <div className="text-[11px] text-[var(--text-muted)] mt-0.5 font-num">
                                  {order.items.reduce((s, i) => s + i.quantity, 0)} unit(s) · {order.packed_by_name || 'Staff'}
                                </div>
                              )}
                            </td>
                            <td>
                              {order.fulfillment_method === 'instant_delivery' ? (
                                <div>
                                  <div className="font-semibold text-[var(--status-teal)]">
                                    {order.instant_delivery_provider?.toUpperCase() || 'INSTANT'}
                                  </div>
                                  <div className="text-[11px] text-[var(--text-muted)]">Address sticker</div>
                                </div>
                              ) : order.courier_tracking_code ? (
                                <div>
                                  <div className="font-num font-bold text-[var(--status-teal)]">{order.courier_tracking_code}</div>
                                  <div className="text-[11px] text-[var(--text-muted)] font-num">
                                    CID: {order.courier_consignment_id || '\u2014'}
                                  </div>
                                </div>
                              ) : (
                                <div className="text-[11px] text-[var(--text-muted)]">Not booked</div>
                              )}
                            </td>
                            <td>
                              {stage === 'packed' && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
                                  Awaiting Booking
                                </span>
                              )}
                              {stage === 'booked' && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border border-[color-mix(in_srgb,var(--status-amber)_30%,transparent)] bg-[color-mix(in_srgb,var(--status-amber)_10%,transparent)] text-[var(--status-amber)]">
                                  Label Pending
                                </span>
                              )}
                              {stage === 'label_printed' && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border border-[color-mix(in_srgb,var(--status-teal)_30%,transparent)] bg-[color-mix(in_srgb,var(--status-teal)_10%,transparent)] text-[var(--status-teal)]">
                                  Verify Tracking
                                </span>
                              )}
                              {stage === 'instant_ready' && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border border-[color-mix(in_srgb,var(--status-teal)_30%,transparent)] bg-[color-mix(in_srgb,var(--status-teal)_10%,transparent)] text-[var(--status-teal)]">
                                  Rider Ready
                                </span>
                              )}
                              {stage === 'ready' && (
                                <div>
                                  <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)]">
                                    Ready to Dispatch
                                  </span>
                                  {order.tracking_verified_by && (
                                    <div className="text-[10px] text-[var(--text-muted)] mt-1">
                                      Verified by {order.tracking_verified_by}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="text-right font-num font-bold text-[var(--text)]">
                              &#2547;{order.total.toLocaleString()}
                            </td>
                            <td>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {stage === 'packed' && order.fulfillment_method === 'steadfast' && (
                                  <button
                                    type="button"
                                    onClick={() => handleBook(order)}
                                    disabled={busy}
                                    className="px-2.5 py-1 bg-[var(--accent)] hover:opacity-90 text-[var(--accent-contrast)] text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>{busy ? 'Booking...' : 'Book Steadfast'}</span>
                                  </button>
                                )}

                                {stage === 'instant_ready' && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddressSticker(order)}
                                    className="px-2.5 py-1 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[11px] font-semibold rounded cursor-pointer border border-[var(--border)] flex items-center gap-1"
                                  >
                                    <MapPin className="w-3 h-3" />
                                    <span>Address Sticker</span>
                                  </button>
                                )}

                                {stage === 'booked' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handlePrintLabel(order)}
                                      disabled={busy}
                                      className="px-2.5 py-1 bg-[var(--accent)] hover:opacity-90 text-[var(--accent-contrast)] text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <Printer className="w-3 h-3" />
                                      <span>Print 4x6 Label</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleLabelPrinted(order)}
                                      disabled={busy}
                                      className="px-2.5 py-1 bg-[color-mix(in_srgb,var(--status-teal)_12%,transparent)] hover:bg-[color-mix(in_srgb,var(--status-teal)_20%,transparent)] text-[var(--status-teal)] text-[11px] font-semibold rounded cursor-pointer border border-[color-mix(in_srgb,var(--status-teal)_28%,transparent)] flex items-center gap-1 disabled:opacity-50"
                                      title="Mark physical label attached"
                                    >
                                      <ClipboardCheck className="w-3 h-3" />
                                      <span>Attached</span>
                                    </button>
                                  </>
                                )}

                                {stage === 'label_printed' && (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={trackInput}
                                      onChange={e => setTrackScanInputs(prev => ({ ...prev, [order.id]: e.target.value }))}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter' && trackInput.trim()) {
                                          e.preventDefault();
                                          handleVerifyTracking(order, trackInput);
                                          setTrackScanInputs(prev => ({ ...prev, [order.id]: '' }));
                                        }
                                      }}
                                      disabled={busy}
                                      placeholder="Tracking code..."
                                      className="w-32 px-2 py-1 text-[11px] font-num bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleVerifyTracking(order, trackInput);
                                        setTrackScanInputs(prev => ({ ...prev, [order.id]: '' }));
                                      }}
                                      disabled={busy || !trackInput.trim()}
                                      className="px-2 py-1 bg-[var(--status-green)] hover:opacity-90 text-white text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <BadgeCheck className="w-3 h-3" />
                                      <span>Verify</span>
                                    </button>
                                  </div>
                                )}

                                {canDispatch && (
                                  <button
                                    type="button"
                                    onClick={() => handleDispatch(order)}
                                    disabled={busy}
                                    className="px-2.5 py-1 bg-[var(--status-green)] hover:opacity-90 text-white text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <Truck className="w-3 h-3" />
                                    <span>
                                      {busy
                                        ? 'Dispatching...'
                                        : stage === 'instant_ready'
                                        ? 'Hand Over to Rider'
                                        : 'Dispatch'}
                                    </span>
                                  </button>
                                )}

                                {order.order_type === 'merchant_fulfillment' && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenMerchantSticker(order)}
                                    className="px-2.5 py-1 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[11px] font-semibold rounded cursor-pointer border border-[var(--border)] flex items-center gap-1"
                                  >
                                    <Tag className="w-3 h-3" />
                                    <span>Merchant Sticker</span>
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
        </div>
      )}

      {/* Invoice Modal */}
      {selectedOrder && (
        <InvoiceModal
          order={selectedOrder}
          isOpen={showInvoiceModal}
          onClose={() => setShowInvoiceModal(false)}
        />
      )}

      {/* 4x6 Thermal Shipping Label Modal */}
      {labelOrder && (
        <ShippingLabelModal
          order={labelOrder}
          isOpen={showShippingLabelModal}
          onPrint={handleLabelPrinted}
          onClose={() => {
            setShowShippingLabelModal(false);
            setLabelOrder(null);
          }}
        />
      )}

      {/* 100x100mm Dropship Fulfillment Thermal Sticker Modal */}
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

      {addressStickerOrder && (
        <AddressStickerModal
          order={addressStickerOrder}
          isOpen={showAddressStickerModal}
          onClose={() => {
            setShowAddressStickerModal(false);
            setAddressStickerOrder(null);
          }}
        />
      )}
    </div>
  );
};
