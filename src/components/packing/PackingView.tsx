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
  Minus,
  Plus,
  ChevronDown,
  Usb,
  BellRing,
  Volume2,
  VolumeX,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Order, OrderItem, Product } from '../../types';
import { Modal } from '../common/Modal';
import { InvoiceModal } from '../orders/InvoiceModal';
import { ShippingLabelModal } from './ShippingLabelModal';
import { MerchantStickerModal } from './MerchantStickerModal';
import { AddressStickerModal } from './AddressStickerModal';
import { ProductThumbnail, PackingProductModal } from './PackingProductModal';
import { sound } from '../../lib/audio';

type HandoffStage = 'packed' | 'booked' | 'label_printed' | 'instant_ready' | 'ready';
type ChannelFilter = 'all' | 'steadfast' | 'instant_delivery' | 'local' | 'merchant';
type TimingFilter = 'all' | 'today';
type StageFilter = 'all' | HandoffStage;

const lineKeyOf = (it: OrderItem, idx: number): string =>
  it.id ? `${it.id}::${idx}` : `${it.product_id}::${idx}`;

export const PackingView: React.FC = () => {
  const {
    orders,
    products,
    batches,
    warehouses,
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
    acknowledgeInstantOrder,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'station' | 'handoff'>('station');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [inspectedItem, setInspectedItem] = useState<OrderItem | null>(null);
  const [inspectedLineKey, setInspectedLineKey] = useState<string | null>(null);
  const [scanInput, setScanInput] = useState<string>('');
  const [identifiedLines, setIdentifiedLines] = useState<Record<string, boolean>>({});
  const [scannedItems, setScannedItems] = useState<Record<string, number>>({});
  const [lastScannedKey, setLastScannedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [instantMuted, setInstantMuted] = useState<boolean>(false);

  // Barcode scanner connection status & test mode
  const [scannerConnected, setScannerConnected] = useState<boolean>(false);
  const [scannerLabel, setScannerLabel] = useState<string | null>(null);
  const [scannerInputFocused, setScannerInputFocused] = useState<boolean>(false);
  const [isTestingScanner, setIsTestingScanner] = useState<boolean>(false);

  // Station queue filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [timingFilter, setTimingFilter] = useState<TimingFilter>('all');

  // Inline confirmation states (no window.confirm / window.alert)
  const [confirmBatchDispatch, setConfirmBatchDispatch] = useState<boolean>(false);
  const [isBatchBooking, setIsBatchBooking] = useState<boolean>(false);

  // Post-pack quick action banner so operators can book/print immediately without switching tabs
  const [lastPackedOrder, setLastPackedOrder] = useState<Order | null>(null);
  const [quickActionBusy, setQuickActionBusy] = useState<boolean>(false);

  // Optional parcel specs (collapsed by default so main packing flow stays clean)
  const [showParcelOptions, setShowParcelOptions] = useState<boolean>(false);
  const [packageWeight, setPackageWeight] = useState<number>(450);
  const [boxSize, setBoxSize] = useState<string>('Medium Box');

  // Modals
  const [showInvoiceModal, setShowInvoiceModal] = useState<boolean>(false);
  const [showShippingLabelModal, setShowShippingLabelModal] = useState<boolean>(false);
  const [labelOrder, setLabelOrder] = useState<Order | null>(null);
  const [labelAutoPrint, setLabelAutoPrint] = useState<boolean>(false);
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
  const [isRetryingAll, setIsRetryingAll] = useState<boolean>(false);
  const [manualBookOrder, setManualBookOrder] = useState<Order | null>(null);
  const [manualCid, setManualCid] = useState<string>('');
  const [manualTracking, setManualTracking] = useState<string>('');
  const [manualCharge, setManualCharge] = useState<string>('');
  const [manualNotes, setManualNotes] = useState<string>('');
  const [manualBusy, setManualBusy] = useState<boolean>(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const handoffScannerRef = useRef<HTMLInputElement | null>(null);
  const lastHardwareScanRef = useRef<{ code: string; at: number } | null>(null);
  const scanKeyTimesRef = useRef<number[]>([]);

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

  const unacknowledgedInstantOrders = useMemo(
    () =>
      pendingOrders.filter(
        o => o.fulfillment_method === 'instant_delivery' && !o.instant_acknowledged_at
      ),
    [pendingOrders]
  );

  useEffect(() => {
    if (unacknowledgedInstantOrders.length > 0 && !instantMuted) {
      sound.startInstantOrderLoop(4500);
    } else {
      sound.stopInstantOrderLoop();
    }
    return () => {
      sound.stopInstantOrderLoop();
    };
  }, [unacknowledgedInstantOrders.length, instantMuted]);

  const filteredPending = useMemo(() => {
    const list = pendingOrders.filter(o => {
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
    const priorityOf = (o: Order) => {
      if (o.fulfillment_method === 'instant_delivery' && !o.instant_acknowledged_at) return 0;
      if (o.repack_required) return 1;
      if (o.fulfillment_method === 'instant_delivery') return 2;
      return 3;
    };
    return [...list].sort((a, b) => {
      const pa = priorityOf(a);
      const pb = priorityOf(b);
      if (pa !== pb) return pa - pb;
      return a.created_at.localeCompare(b.created_at);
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

  const productLookup = useMemo(() => {
    const byId = new Map<string, Product>();
    const bySku = new Map<string, Product>();
    const byBarcode = new Map<string, Product>();
    products.forEach(p => {
      if (p.id) byId.set(p.id, p);
      if (p.sku) bySku.set(p.sku.trim().toUpperCase(), p);
      if (p.barcode) byBarcode.set(p.barcode.trim().toUpperCase(), p);
    });
    return { byId, bySku, byBarcode };
  }, [products]);

  const resolveProduct = (ref?: { product_id?: string; sku?: string; barcode?: string } | null): Product | null => {
    if (!ref) return null;
    if (ref.product_id && productLookup.byId.has(ref.product_id)) {
      return productLookup.byId.get(ref.product_id) || null;
    }
    if (ref.sku) {
      const hit = productLookup.bySku.get(ref.sku.trim().toUpperCase());
      if (hit) return hit;
    }
    if (ref.barcode) {
      const hit = productLookup.byBarcode.get(ref.barcode.trim().toUpperCase());
      if (hit) return hit;
    }
    return null;
  };

  useEffect(() => {
    if (selectedOrder) {
      barcodeInputRef.current?.focus();
      setIdentifiedLines({});
      setScannedItems({});
      setLastScannedKey(null);
      setInspectedItem(null);
      setInspectedLineKey(null);
      setErrorMsg(null);
      setShowParcelOptions(false);
      lastHardwareScanRef.current = null;
      scanKeyTimesRef.current = [];
      const totalBottles = selectedOrder.items.reduce((s, i) => s + i.quantity, 0);
      const estimatedItemsWeight = selectedOrder.items.reduce((sum, it) => {
        const prod = resolveProduct(it);
        const unitWeight = prod?.gross_weight && prod.gross_weight > 0 ? prod.gross_weight : 350;
        return sum + unitWeight * it.quantity;
      }, 0);
      setPackageWeight(Math.round(estimatedItemsWeight + 100));
      setBoxSize(totalBottles === 1 ? 'Small Box (100ml)' : totalBottles <= 3 ? 'Medium Box' : 'Large Gift Box');
    } else {
      setInspectedItem(null);
      setInspectedLineKey(null);
    }
  }, [selectedOrder?.id]);

  // Detect USB/HID/Serial barcode scanner devices on mount & USB connect/disconnect events
  const probeHardwareScanners = async (): Promise<{ found: boolean; label: string | null }> => {
    try {
      const nav = navigator as any;
      if (nav.hid?.getDevices) {
        const devices = await nav.hid.getDevices();
        if (Array.isArray(devices) && devices.length > 0) {
          const name = devices[0]?.productName || 'USB HID Scanner';
          return { found: true, label: name };
        }
      }
      if (nav.serial?.getPorts) {
        const ports = await nav.serial.getPorts();
        if (Array.isArray(ports) && ports.length > 0) {
          return { found: true, label: 'Serial Barcode Scanner' };
        }
      }
      if (nav.usb?.getDevices) {
        const usbDevices = await nav.usb.getDevices();
        if (Array.isArray(usbDevices) && usbDevices.length > 0) {
          const name = usbDevices[0]?.productName || 'USB Scanner';
          return { found: true, label: name };
        }
      }
    } catch {
      // Browser restricts permissioned USB enumeration; keyboard-wedge burst detection handles it live
    }
    return { found: false, label: null };
  };

  useEffect(() => {
    let active = true;
    const syncHardware = async () => {
      const res = await probeHardwareScanners();
      if (!active) return;
      if (res.found) {
        setScannerConnected(true);
        setScannerLabel(res.label);
      }
    };
    syncHardware();

    const nav = navigator as any;
    const onConnect = () => {
      syncHardware();
    };
    const onDisconnect = async () => {
      const res = await probeHardwareScanners();
      if (!active) return;
      if (!res.found) {
        setScannerConnected(false);
        setScannerLabel(null);
      }
    };

    nav.usb?.addEventListener?.('connect', onConnect);
    nav.usb?.addEventListener?.('disconnect', onDisconnect);
    nav.hid?.addEventListener?.('connect', onConnect);
    nav.hid?.addEventListener?.('disconnect', onDisconnect);
    nav.serial?.addEventListener?.('connect', onConnect);
    nav.serial?.addEventListener?.('disconnect', onDisconnect);

    return () => {
      active = false;
      nav.usb?.removeEventListener?.('connect', onConnect);
      nav.usb?.removeEventListener?.('disconnect', onDisconnect);
      nav.hid?.removeEventListener?.('connect', onConnect);
      nav.hid?.removeEventListener?.('disconnect', onDisconnect);
      nav.serial?.removeEventListener?.('connect', onConnect);
      nav.serial?.removeEventListener?.('disconnect', onDisconnect);
    };
  }, []);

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

  const handleOpenManualBookModal = (order: Order) => {
    setManualBookOrder(order);
    setManualCid('');
    setManualTracking(order.courier_tracking_code || '');
    setManualCharge(order.delivery_charge ? String(order.delivery_charge) : '');
    setManualNotes('');
    setManualError(null);
  };

  const handleSubmitManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualBookOrder) return;
    if (!manualCid.trim() || !manualTracking.trim()) {
      setManualError('Both Steadfast Portal Consignment ID and Tracking Code are required.');
      return;
    }
    setManualBusy(true);
    setManualError(null);
    try {
      const updated = await manualBookCourier(manualBookOrder.id, {
        consignment_id: manualCid.trim(),
        tracking_code: manualTracking.trim(),
        actual_charge: manualCharge.trim() ? Number(manualCharge) : undefined,
        notes: manualNotes.trim() || undefined,
      });
      sound.playSuccessBeep();
      setManualBookOrder(null);
      if (lastPackedOrder?.id === updated.id) {
        setLastPackedOrder(updated);
      }
      setFlowMsg(`Manual Steadfast tracking (${updated.courier_tracking_code}) saved for ${updated.invoice_number}.`);
      setSuccessMsg(`Manual tracking (${updated.courier_tracking_code}) saved for ${updated.invoice_number}.`);
    } catch (err: any) {
      setManualError(err.message || 'Failed to save manual tracking');
      sound.playErrorBuzzer();
    } finally {
      setManualBusy(false);
    }
  };

  const handleSelectOrder = (order: Order) => {
    setSelectedOrder(order);
    setSuccessMsg(null);
    if (order.fulfillment_method === 'instant_delivery' && !order.instant_acknowledged_at) {
      void acknowledgeInstantOrder(order.id).catch(() => {});
    }
  };

  const checkAllCompleted = (order: Order, nextCounts: Record<string, number>) =>
    order.items.length > 0 &&
    order.items.every((it, idx) => (nextCounts[lineKeyOf(it, idx)] || 0) >= it.quantity);

  const processBarcodeCode = (rawInput: string, fromHardwareBurst = false) => {
    const raw = rawInput.trim();
    if (!raw) return;

    const trimmed = raw.toUpperCase();
    const now = Date.now();

    // Detect and ignore rapid hardware duplicate-trigger bounce (<400ms on identical code)
    if (
      lastHardwareScanRef.current &&
      lastHardwareScanRef.current.code === trimmed &&
      now - lastHardwareScanRef.current.at < 400
    ) {
      setScanInput('');
      barcodeInputRef.current?.focus();
      return;
    }
    lastHardwareScanRef.current = { code: trimmed, at: now };

    if (fromHardwareBurst) {
      setScannerConnected(true);
      setScannerLabel(prev => prev || 'USB / HID Scanner');
    }

    // Scanner hardware check mode: accept any barcode to confirm scanner works without changing order counts
    if (isTestingScanner) {
      setScannerConnected(true);
      setScannerLabel(prev => prev || (fromHardwareBurst ? 'USB / HID Scanner' : 'Barcode Input Verified'));
      setIsTestingScanner(false);
      setErrorMsg(null);
      sound.playSuccessBeep();
      setSuccessMsg(`Scanner connected (${raw}). Ready to pack.`);
      setScanInput('');
      barcodeInputRef.current?.focus();
      return;
    }

    // 1. Switch to order if scan matches an invoice number or order barcode
    const matchedOrder = pendingOrders.find(
      o => o.invoice_number.toUpperCase() === trimmed || o.order_barcode?.toUpperCase() === trimmed
    );
    if (matchedOrder) {
      setSelectedOrder(matchedOrder);
      if (matchedOrder.fulfillment_method === 'instant_delivery' && !matchedOrder.instant_acknowledged_at) {
        void acknowledgeInstantOrder(matchedOrder.id).catch(() => {});
      }
      sound.playSuccessBeep();
      setSuccessMsg(`Loaded ${matchedOrder.invoice_number}`);
      setScanInput('');
      return;
    }

    if (!selectedOrder) {
      setErrorMsg(`Select an order or scan an invoice barcode first.`);
      sound.playErrorBuzzer();
      setScanInput('');
      return;
    }

    // 2. Match item in selected order (prefer unidentified lines first, then incomplete, then any match)
    const matchesQuery = (it: OrderItem) => {
      const prod = resolveProduct(it);
      const b = (it.barcode || prod?.barcode || '').toUpperCase();
      const s = (it.sku || prod?.sku || '').toUpperCase();
      const n = (prod?.display_name || it.product_name || '').toUpperCase();
      return (b && b === trimmed) || (s && s === trimmed) || n.includes(trimmed);
    };

    const indexedItems = selectedOrder.items.map((it, idx) => ({
      item: it,
      key: lineKeyOf(it, idx),
    }));

    const matchedEntry =
      indexedItems.find(({ item, key }) => !identifiedLines[key] && matchesQuery(item)) ||
      indexedItems.find(({ item, key }) => (scannedItems[key] || 0) < item.quantity && matchesQuery(item)) ||
      indexedItems.find(({ item }) => matchesQuery(item));

    if (!matchedEntry) {
      setErrorMsg(`"${raw}" does not match any item in ${selectedOrder.invoice_number}.`);
      sound.playErrorBuzzer();
      setScanInput('');
      barcodeInputRef.current?.focus();
      return;
    }

    const { item: matchedItem, key } = matchedEntry;
    const currentCount = scannedItems[key] || 0;
    const isIdentified = Boolean(identifiedLines[key]);
    setLastScannedKey(key);

    // Single-unit item: 1 scan completes the line
    if (matchedItem.quantity <= 1) {
      if (currentCount >= 1) {
        setErrorMsg(null);
        setSuccessMsg(`${matchedItem.product_name} already verified (1 / 1).`);
      } else {
        const nextCounts = { ...scannedItems, [key]: 1 };
        setIdentifiedLines(prev => ({ ...prev, [key]: true }));
        setScannedItems(nextCounts);
        setErrorMsg(null);
        sound.playSuccessBeep();
        setSuccessMsg(
          checkAllCompleted(selectedOrder, nextCounts)
            ? 'All items verified.'
            : `${matchedItem.product_name} verified (1 / 1).`
        );
      }
      setScanInput('');
      barcodeInputRef.current?.focus();
      return;
    }

    // Multi-quantity item (2+ pcs): Scan Once identifies SKU at 1/N; never auto-increment on repeat barcode scans
    if (!isIdentified) {
      const nextCounts = { ...scannedItems, [key]: 1 };
      setIdentifiedLines(prev => ({ ...prev, [key]: true }));
      setScannedItems(nextCounts);
      setErrorMsg(null);
      sound.playSuccessBeep();
      setSuccessMsg(
        `Identified ${matchedItem.product_name} (1 / ${matchedItem.quantity}) — confirm remaining ${matchedItem.quantity - 1} with +1 as you pack.`
      );
    } else {
      sound.playErrorBuzzer();
      setErrorMsg(
        currentCount >= matchedItem.quantity
          ? `${matchedItem.product_name} is already at ${matchedItem.quantity} / ${matchedItem.quantity}.`
          : `${matchedItem.product_name} is already identified — press +1 on the row as you place each bottle.`
      );
    }

    setScanInput('');
    barcodeInputRef.current?.focus();
  };

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const now = performance.now();
    if (e.key === 'Enter') {
      const times = scanKeyTimesRef.current;
      let isFastBurst = false;
      if (times.length >= 4) {
        let totalGap = 0;
        for (let i = 1; i < times.length; i++) {
          totalGap += times[i] - times[i - 1];
        }
        const avgGap = totalGap / (times.length - 1);
        if (avgGap <= 55) {
          isFastBurst = true;
        }
      }
      scanKeyTimesRef.current = [];
      if (isFastBurst) {
        setScannerConnected(true);
        setScannerLabel(prev => prev || 'USB / HID Scanner');
      }
      return;
    }
    if (e.key.length === 1) {
      const times = scanKeyTimesRef.current;
      if (times.length > 0 && now - times[times.length - 1] > 250) {
        scanKeyTimesRef.current = [now];
      } else {
        scanKeyTimesRef.current.push(now);
      }
    }
  };

  const handleScanBarcode = (e: React.FormEvent) => {
    e.preventDefault();
    const times = scanKeyTimesRef.current;
    let isFastBurst = false;
    if (times.length >= 4) {
      let totalGap = 0;
      for (let i = 1; i < times.length; i++) {
        totalGap += times[i] - times[i - 1];
      }
      isFastBurst = totalGap / (times.length - 1) <= 55;
    }
    scanKeyTimesRef.current = [];
    processBarcodeCode(scanInput, isFastBurst);
  };

  // Global HID keyboard-wedge listener so scans work on Station even when focus drifted outside the box
  useEffect(() => {
    if (activeTab !== 'station') return;
    let buffer = '';
    let lastAt = 0;
    let isBurst = false;

    const onWindowKeyDown = (ev: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl === barcodeInputRef.current) return;
      if (
        activeEl &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)
      ) {
        return;
      }
      if (showInvoiceModal || showShippingLabelModal || showMerchantStickerModal || showAddressStickerModal || Boolean(inspectedItem)) {
        return;
      }

      const now = performance.now();
      if (ev.key === 'Enter') {
        if (isBurst && buffer.length >= 4) {
          ev.preventDefault();
          const captured = buffer;
          buffer = '';
          isBurst = false;
          processBarcodeCode(captured, true);
        } else {
          buffer = '';
          isBurst = false;
        }
        return;
      }

      if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        if (now - lastAt <= 55 && buffer.length > 0) {
          isBurst = true;
          buffer += ev.key;
        } else {
          buffer = ev.key;
          isBurst = false;
        }
        lastAt = now;
      }
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  });

  const handleCheckScanner = async () => {
    if (isTestingScanner) {
      setIsTestingScanner(false);
      return;
    }
    setErrorMsg(null);
    const res = await probeHardwareScanners();
    if (res.found) {
      setScannerConnected(true);
      setScannerLabel(res.label);
      sound.playSuccessBeep();
      setSuccessMsg(`Scanner connected (${res.label}).`);
      barcodeInputRef.current?.focus();
      return;
    }
    setIsTestingScanner(true);
    setSuccessMsg(null);
    setTimeout(() => barcodeInputRef.current?.focus(), 30);
  };

  const handleIncrementLine = (it: OrderItem, key: string) => {
    if (!selectedOrder || !identifiedLines[key]) return;
    const current = scannedItems[key] || 0;
    if (current >= it.quantity) return;
    const nextVal = current + 1;
    const nextCounts = { ...scannedItems, [key]: nextVal };
    setScannedItems(nextCounts);
    setLastScannedKey(key);
    setErrorMsg(null);
    if (nextVal === it.quantity) {
      sound.playSuccessBeep();
      if (checkAllCompleted(selectedOrder, nextCounts)) {
        setSuccessMsg('All items verified.');
      }
    }
  };

  const handleDecrementLine = (it: OrderItem, key: string) => {
    if (!selectedOrder) return;
    const current = scannedItems[key] || 0;
    if (current <= 0) return;
    const nextVal = current - 1;
    const nextCounts = { ...scannedItems, [key]: nextVal };
    setScannedItems(nextCounts);
    if (nextVal === 0) {
      setIdentifiedLines(prev => ({ ...prev, [key]: false }));
    }
    setLastScannedKey(key);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const isOrderFullyScanned = Boolean(
    selectedOrder &&
      selectedOrder.items.length > 0 &&
      selectedOrder.items.every((it, idx) => (scannedItems[lineKeyOf(it, idx)] || 0) === it.quantity)
  );

  // 1-Click: Complete Packing -> Book to Steadfast (if Steadfast) -> Directly Print Label
  const handleCompletePacking = async () => {
    if (!selectedOrder || !isOrderFullyScanned) return;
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
      });

      if (packed.fulfillment_method === 'steadfast') {
        try {
          const booked = packed.courier_booked ? packed : await bookCourier(packed.id);
          sound.playSuccessBeep();
          setLastPackedOrder(booked);
          setLabelAutoPrint(true);
          setLabelOrder(booked);
          setShowShippingLabelModal(true);
          setSuccessMsg(
            `${booked.invoice_number} packed, booked (${booked.courier_tracking_code}), and printing label.`
          );
          setSelectedOrder(nextOrder);
        } catch (bookErr: any) {
          sound.playErrorBuzzer();
          setLastPackedOrder(packed);
          setSelectedOrder(nextOrder);
          setErrorMsg(
            `${packed.invoice_number} packed, but Steadfast booking failed: ${bookErr.message || 'Unknown error'}`
          );
        }
        return;
      }

      if (packed.fulfillment_method === 'instant_delivery') {
        sound.playSuccessBeep();
        setLastPackedOrder(packed);
        setAddressStickerOrder(packed);
        setShowAddressStickerModal(true);
        setSuccessMsg(`${packed.invoice_number} packed.`);
        setSelectedOrder(nextOrder);
        return;
      }

      sound.playSuccessBeep();
      setLastPackedOrder(packed);
      setSuccessMsg(`${packed.invoice_number} packed.`);
      setSelectedOrder(nextOrder);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to complete packing');
      sound.playErrorBuzzer();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Post-pack 1-click Steadfast book & print label from Station
  const handleQuickBookAndPrint = async (order: Order) => {
    setQuickActionBusy(true);
    setErrorMsg(null);
    try {
      const target = order.courier_booked ? order : await bookCourier(order.id);
      sound.playSuccessBeep();
      setLastPackedOrder(target);
      setLabelAutoPrint(true);
      setLabelOrder(target);
      setShowShippingLabelModal(true);
      setSuccessMsg(
        `${target.invoice_number} booked (${target.courier_tracking_code}). Printing label.`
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

  const handleRetrySingleCourier = async (order: Order) => {
    setDispatchingId(order.id);
    setQuickActionBusy(true);
    setTrackErrorMsg(null);
    setErrorMsg(null);
    try {
      const updated = await retryCourierBooking(order.id);
      sound.playSuccessBeep();
      if (lastPackedOrder?.id === updated.id) {
        setLastPackedOrder(updated);
      }
      setFlowMsg(
        `${order.invoice_number} retried & booked (${updated.courier_tracking_code}). Print thermal label next.`
      );
      setSuccessMsg(`${order.invoice_number} retried & booked (${updated.courier_tracking_code}).`);
    } catch (err: any) {
      const msg = err.message || 'Steadfast retry failed';
      setTrackErrorMsg(msg);
      setErrorMsg(msg);
      sound.playErrorBuzzer();
    } finally {
      setDispatchingId(null);
      setQuickActionBusy(false);
    }
  };

  const handleRetryAllCourier = async () => {
    setIsRetryingAll(true);
    setTrackErrorMsg(null);
    try {
      const result = await retryAllCourierBookings();
      if (result.succeeded > 0) {
        sound.playSuccessBeep();
        setFlowMsg(`Retried queue: ${result.succeeded} booked${result.failed > 0 ? `, ${result.failed} still pending` : ''}.`);
      } else if (result.failed > 0) {
        sound.playErrorBuzzer();
        setTrackErrorMsg(`Steadfast API still unreachable (${result.failed} queued). Use Enter Portal Tracking or Address Sticker as fallback.`);
      }
    } catch (err: any) {
      sound.playErrorBuzzer();
      setTrackErrorMsg(err.message || 'Retry failed');
    } finally {
      setIsRetryingAll(false);
    }
  };

  const handleBookAllUnbooked = async () => {
    const unbooked = filteredPacked.filter(o => stageOf(o) === 'packed' && o.fulfillment_method === 'steadfast');
    if (unbooked.length === 0) return;
    setIsBatchBooking(true);
    setTrackErrorMsg(null);
    try {
      const res = await bulkBookCourier(unbooked.map(o => o.id));
      const bookedCount = res.booked_count || 0;
      const alreadyCount = res.already_booked_count || 0;
      const failures = (res.results || [])
        .filter((r: any) => r.status === 'error')
        .map((r: any) => `${r.invoice || r.order_id}: ${r.error || 'failed'}`);
      if (bookedCount > 0 || alreadyCount > 0) {
        sound.playSuccessBeep();
        setFlowMsg(
          `Booked ${bookedCount} Steadfast consignment(s)${alreadyCount > 0 ? ` (${alreadyCount} already booked)` : ''}.`
        );
      }
      if (failures.length > 0) {
        sound.playErrorBuzzer();
        setTrackErrorMsg(failures.join(' | '));
      }
    } catch (err: any) {
      sound.playErrorBuzzer();
      setTrackErrorMsg(err.message || 'Bulk Steadfast booking failed');
    } finally {
      setIsBatchBooking(false);
    }
  };

  const handlePrintLabel = (order: Order) => {
    if (!order.courier_booked || !order.courier_tracking_code) {
      setTrackErrorMsg(`Book ${order.invoice_number} with Steadfast before printing the thermal label.`);
      sound.playErrorBuzzer();
      return;
    }
    setLabelAutoPrint(false);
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
    <div className="space-y-4 erp-page-workspace">
      {/* Header Bar */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Package className="w-5 h-5 text-[var(--accent)] shrink-0" />
          <h1 className="text-base font-bold text-[var(--text)] tracking-tight">Packing</h1>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setActiveTab('station')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'station'
                ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span className="font-num">Station ({pendingOrders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('handoff')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'handoff'
                ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span className="font-num">Handoff ({packedOrders.length})</span>
          </button>
        </div>
      </div>

      {unacknowledgedInstantOrders.length > 0 && (
        <div
          role="alert"
          className="bg-[color-mix(in_srgb,var(--status-red)_10%,var(--card))] border border-[var(--status-red)] rounded-xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <BellRing className="w-4 h-4 text-[var(--status-red)] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-[var(--status-red)]">
                {unacknowledgedInstantOrders.length} Urgent 1-Hour Instant Delivery Order
                {unacknowledgedInstantOrders.length > 1 ? 's' : ''} Waiting
              </div>
              <div className="text-[var(--text-secondary)] mt-0.5 font-num">
                {unacknowledgedInstantOrders
                  .slice(0, 3)
                  .map(o => `${o.invoice_number} (${o.customer_name})`)
                  .join(' · ')}
                {unacknowledgedInstantOrders.length > 3
                  ? ` +${unacknowledgedInstantOrders.length - 3} more`
                  : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('station');
                handleSelectOrder(unacknowledgedInstantOrders[0]);
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--status-red)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Open Order
            </button>
            <button
              type="button"
              onClick={() => {
                void acknowledgeInstantOrder(unacknowledgedInstantOrders[0].id).catch(() => {});
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              Acknowledge
            </button>
            <button
              type="button"
              onClick={() => setInstantMuted(m => !m)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer flex items-center gap-1"
            >
              {instantMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{instantMuted ? 'Unmute Alert' : 'Mute Alert'}</span>
            </button>
          </div>
        </div>
      )}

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
                  <>
                    {!liveLastPackedOrder.courier_booked && liveLastPackedOrder.courier_booking_state === 'retry_queued' ? (
                      <>
                        <span className="px-2 py-1 rounded bg-[color-mix(in_srgb,var(--status-red)_12%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_30%,transparent)] text-[11px] font-bold">
                          Steadfast Offline · Queued
                        </span>
                        <button
                          type="button"
                          disabled={quickActionBusy}
                          onClick={() => handleRetrySingleCourier(liveLastPackedOrder)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-90 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${quickActionBusy ? 'animate-spin' : ''}`} />
                          <span>Retry Steadfast</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenManualBookModal(liveLastPackedOrder)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Enter Portal Tracking</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenAddressSticker(liveLastPackedOrder)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Address Sticker</span>
                        </button>
                      </>
                    ) : (
                      <>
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
                        {!liveLastPackedOrder.courier_booked && (
                          <button
                            type="button"
                            onClick={() => handleOpenManualBookModal(liveLastPackedOrder)}
                            className="px-3 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1.5"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Enter Portal Tracking</span>
                          </button>
                        )}
                      </>
                    )}
                  </>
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

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Clean Packing Queue */}
            <div className="lg:col-span-4 bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-[var(--border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text)]">Queue</span>
                  <span className="text-xs font-num font-semibold text-[var(--text-secondary)]">
                    {filteredPending.length} / {pendingOrders.length}
                  </span>
                </div>

                {/* Search + Timing */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 px-2.5 min-h-[34px] bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg focus-within:border-[var(--accent)]">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Invoice, name, phone..."
                      className="flex-1 min-w-0 bg-transparent py-1.5 text-xs leading-normal text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-hidden"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex rounded-lg border border-[var(--border)] overflow-hidden text-[11px] font-semibold shrink-0">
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
                      { id: 'local', label: 'Local' },
                      { id: 'merchant', label: 'Dropship' },
                    ] as { id: ChannelFilter; label: string }[]
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChannelFilter(tab.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                        channelFilter === tab.id
                          ? 'bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface))] text-[var(--accent)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)] hover:text-[var(--text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean Hairline Queue List */}
              <div className="divide-y divide-[var(--border)] max-h-[620px] overflow-y-auto">
                {filteredPending.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
                    No orders to pack
                  </div>
                ) : (
                  filteredPending.map(order => {
                    const isSelected = selectedOrder?.id === order.id;
                    const isInstant = order.fulfillment_method === 'instant_delivery';
                    const isUnackInstant = isInstant && !order.instant_acknowledged_at;
                    const totalBottles = order.items.reduce((s, i) => s + i.quantity, 0);

                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => handleSelectOrder(order)}
                        className={`w-full px-3.5 py-3 text-left cursor-pointer transition-colors flex flex-col gap-1 border-l-2 ${
                          isUnackInstant
                            ? 'border-l-[var(--status-red)] bg-[color-mix(in_srgb,var(--status-red)_7%,var(--card))] hover:bg-[color-mix(in_srgb,var(--status-red)_11%,var(--card))]'
                            : order.repack_required
                            ? 'border-l-[var(--status-amber)] bg-[color-mix(in_srgb,var(--status-amber)_7%,var(--card))] hover:bg-[color-mix(in_srgb,var(--status-amber)_11%,var(--card))]'
                            : isInstant
                            ? 'border-l-[var(--status-amber)] bg-[color-mix(in_srgb,var(--status-amber)_5%,var(--card))] hover:bg-[var(--surface-sunken)]'
                            : isSelected
                            ? 'border-l-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,var(--card))]'
                            : 'border-l-transparent bg-[var(--card)] hover:bg-[var(--surface-sunken)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-num font-bold text-xs text-[var(--accent)]">
                              {order.invoice_number}
                            </span>
                            {order.repack_required && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[var(--status-amber)] text-white">
                                RE-PACK
                              </span>
                            )}
                            {order.courier_rebook_required && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[color-mix(in_srgb,var(--status-red)_14%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_32%,transparent)]">
                                RE-BOOK
                              </span>
                            )}
                            {isInstant && (
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                  isUnackInstant
                                    ? 'bg-[var(--status-red)] text-white'
                                    : 'bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] text-[var(--status-amber)] border border-[color-mix(in_srgb,var(--status-amber)_35%,transparent)]'
                                }`}
                              >
                                {isUnackInstant ? 'URGENT 1-HR' : '1-HR INSTANT'}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-medium text-[var(--text-secondary)] shrink-0">
                            {formatFulfillmentLabel(order)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--text)] truncate">
                            {order.customer_name}
                          </span>
                          <span className="text-xs font-num font-semibold text-[var(--text-secondary)] shrink-0">
                            {totalBottles} pcs
                          </span>
                        </div>

                        {order.order_type === 'merchant_fulfillment' && (
                          <div className="text-[11px] text-[var(--status-green)] font-medium truncate">
                            Dropship{order.merchant_name ? ` · ${order.merchant_name}` : ''}
                            {order.parcel_id ? ` · ${order.parcel_id}` : ''}
                          </div>
                        )}

                        {order.packing_note && (
                          <div className="text-[11px] text-[var(--status-amber)] font-medium line-clamp-1 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span className="truncate">{order.packing_note}</span>
                          </div>
                        )}

                        {order.testers && order.testers.length > 0 && (
                          <div className="text-[11px] text-[var(--status-green)] font-medium font-num">
                            +{order.testers.reduce((s, t) => s + t.quantity, 0)} sample
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Focused Packing Station */}
            <div className="lg:col-span-8">
              {selectedOrder ? (
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-5 space-y-4">
                  {/* Minimal Order Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[var(--border)] pb-3.5 gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-num font-bold text-sm text-[var(--accent)]">
                          {selectedOrder.invoice_number}
                        </span>
                        <h3 className="text-base font-bold text-[var(--text)] truncate">
                          {selectedOrder.customer_name}
                        </h3>
                        {selectedOrder.repack_required && (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-[var(--status-amber)] text-white uppercase">
                            Re-Pack Required
                          </span>
                        )}
                        {selectedOrder.courier_rebook_required && (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-[var(--status-red)] text-white uppercase">
                            Re-Book Steadfast
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] font-num mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{selectedOrder.customer_phone}</span>
                        <span>·</span>
                        <span>{formatFulfillmentLabel(selectedOrder)}</span>
                        {selectedOrder.order_type === 'merchant_fulfillment' && (
                          <>
                            <span>·</span>
                            <span className="text-[var(--status-green)] font-semibold">
                              {selectedOrder.merchant_name || 'Dropship'}
                              {selectedOrder.parcel_id ? ` (${selectedOrder.parcel_id})` : ''}
                            </span>
                          </>
                        )}
                        {selectedOrder.delivery_address_text && (
                          <>
                            <span>·</span>
                            <span className="truncate max-w-xs" title={selectedOrder.delivery_address_text}>
                              {selectedOrder.delivery_address_text}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {selectedOrder.order_type === 'merchant_fulfillment' ? (
                        <button
                          type="button"
                          onClick={() => handleOpenMerchantSticker(selectedOrder)}
                          className="px-3 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          <span>Sticker</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowInvoiceModal(true)}
                          className="px-3 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Invoice</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Modified-After-Packing Alert Banner */}
                  {(selectedOrder.repack_required || selectedOrder.courier_rebook_required) && (
                    <div className="px-3.5 py-2.5 bg-[color-mix(in_srgb,var(--status-amber)_12%,var(--surface))] border border-[color-mix(in_srgb,var(--status-amber)_40%,transparent)] rounded-lg text-xs space-y-1">
                      <div className="font-bold text-[var(--status-amber)] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Order Edited After Packing — Re-Verify All Bottles</span>
                      </div>
                      {selectedOrder.edit_diff_summary && selectedOrder.edit_diff_summary.length > 0 && (
                        <ul className="list-disc pl-5 text-[11px] text-[var(--text-secondary)] space-y-0.5 font-num">
                          {selectedOrder.edit_diff_summary.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      )}
                      {selectedOrder.courier_rebook_required && (
                        <div className="text-[11px] font-semibold text-[var(--status-red)] pt-0.5">
                          Previous Steadfast consignment #{selectedOrder.previous_consignment_id || 'N/A'} ({selectedOrder.previous_tracking_code || 'N/A'}) is invalidated — re-book Steadfast after re-packing.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Packing Note (only when present) */}
                  {selectedOrder.packing_note && (
                    <div className="px-3.5 py-2.5 bg-[color-mix(in_srgb,var(--status-amber)_10%,var(--surface))] border border-[color-mix(in_srgb,var(--status-amber)_35%,transparent)] rounded-lg flex items-start gap-2 text-xs text-[var(--text)]">
                      <AlertTriangle className="w-4 h-4 text-[var(--status-amber)] shrink-0 mt-0.5" />
                      <p className="font-medium whitespace-pre-wrap leading-relaxed">
                        {selectedOrder.packing_note}
                      </p>
                    </div>
                  )}

                  {/* Feedback Banners */}
                  {errorMsg && (
                    <div className="px-3.5 py-2.5 bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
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
                    <div className="px-3.5 py-2.5 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_28%,transparent)] rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{successMsg}</span>
                      </div>
                      <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Barcode Scanner Connection Status + Clean Input */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 font-medium">
                        <Usb
                          className={`w-3.5 h-3.5 ${
                            scannerConnected
                              ? 'text-[var(--status-green)]'
                              : isTestingScanner
                              ? 'text-[var(--status-amber)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        {scannerConnected ? (
                          <span className="text-[var(--status-green)] font-semibold">
                            Scanner connected ({scannerLabel || 'USB / HID'})
                          </span>
                        ) : isTestingScanner ? (
                          <span className="text-[var(--status-amber)] font-semibold">
                            Scan any barcode now to test...
                          </span>
                        ) : (
                          <span className="text-[var(--text-secondary)]">
                            {scannerInputFocused ? 'Scanner ready' : 'Scanner not connected / click box'}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleCheckScanner}
                        className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer shrink-0"
                      >
                        {isTestingScanner ? 'Cancel test' : 'Check scanner'}
                      </button>
                    </div>

                    <form
                      onSubmit={handleScanBarcode}
                      className={`flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 min-h-[44px] bg-[var(--surface-sunken)] border rounded-lg transition-colors focus-within:bg-[var(--card)] ${
                        isTestingScanner ? 'border-[var(--status-amber)]' : 'border-[var(--accent)]'
                      }`}
                    >
                      <Scan className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <input
                        ref={barcodeInputRef}
                        type="text"
                        value={scanInput}
                        onChange={e => setScanInput(e.target.value)}
                        onKeyDown={handleScannerKeyDown}
                        onFocus={() => setScannerInputFocused(true)}
                        onBlur={() => setScannerInputFocused(false)}
                        placeholder={isTestingScanner ? 'Scan any barcode now...' : 'Scan barcode or SKU...'}
                        className="flex-1 min-w-0 bg-transparent py-1 text-sm leading-normal font-num font-semibold text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-hidden"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-md hover:opacity-90 cursor-pointer shrink-0"
                      >
                        Verify
                      </button>
                    </form>
                  </div>

                  {/* Line Items Verification List */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                      <span>Items ({selectedOrder.items.length})</span>
                      <span className="font-num text-[var(--text)]">
                        {selectedOrder.items.reduce(
                          (s, it, idx) => s + (scannedItems[lineKeyOf(it, idx)] || 0),
                          0
                        )}{' '}
                        / {selectedOrder.items.reduce((s, i) => s + i.quantity, 0)} verified
                      </span>
                    </div>

                    <div className="border border-[var(--border)] rounded-lg overflow-hidden divide-y divide-[var(--border)]">
                      {selectedOrder.items.map((it, idx) => {
                        const key = lineKeyOf(it, idx);
                        const packedCount = scannedItems[key] || 0;
                        const isIdentified = Boolean(identifiedLines[key]);
                        const isComplete = packedCount >= it.quantity;
                        const isMultiQty = it.quantity > 1;
                        const isHighlighted = lastScannedKey === key && !isComplete;
                        const remaining = Math.max(0, it.quantity - packedCount);

                        const matchedProduct = resolveProduct(it);
                        const shopLoc = matchedProduct?.location_shop?.trim();
                        const mainLoc = matchedProduct?.location_main?.trim();
                        const allocLoc = it.allocations?.find(a => a.location)?.location;

                        return (
                          <div
                            key={key}
                            className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                              isComplete
                                ? 'bg-[color-mix(in_srgb,var(--status-green)_8%,var(--surface))]'
                                : isHighlighted
                                ? 'bg-[color-mix(in_srgb,var(--accent)_5%,var(--card))]'
                                : 'bg-[var(--card)]'
                            }`}
                          >
                            {/* Clickable Photo + Name + Quiet Metadata */}
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedItem(it);
                                setInspectedLineKey(key);
                              }}
                              className="flex-1 min-w-0 flex items-center gap-3.5 text-left group cursor-pointer focus:outline-none"
                            >
                              <ProductThumbnail
                                photoUrl={matchedProduct?.photo_url}
                                alt={matchedProduct?.display_name || it.product_name}
                                sizeClass="w-14 h-14 sm:w-16 sm:h-16"
                                iconClass="w-6 h-6"
                              />

                              <div className="min-w-0 flex-1">
                                <div className="text-[15px] sm:text-base font-bold text-[var(--text)] leading-snug group-hover:text-[var(--accent)] transition-colors">
                                  {matchedProduct?.display_name || it.product_name}
                                </div>

                                <div className="font-num text-xs text-[var(--text-secondary)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span>{it.sku || matchedProduct?.sku || '—'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{it.barcode || matchedProduct?.barcode || 'No barcode'}</span>
                                  {shopLoc && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[var(--accent)] font-semibold">Shop {shopLoc}</span>
                                    </>
                                  )}
                                  {mainLoc && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>Main {mainLoc}</span>
                                    </>
                                  )}
                                  {!shopLoc && !mainLoc && allocLoc && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[var(--accent)] font-semibold">{allocLoc}</span>
                                    </>
                                  )}
                                  {matchedProduct?.is_bundle && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[var(--status-amber)] font-semibold">
                                        Combo ({matchedProduct.bundle_components?.length || 0})
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </button>

                            {/* Right Side: Single-unit check OR Scan-Once + Per-Unit Stepper */}
                            <div className="flex items-center justify-end gap-3 shrink-0">
                              {isMultiQty ? (
                                isIdentified ? (
                                  <div className="flex items-center gap-3">
                                    <div className="text-right">
                                      <div
                                        className={`text-[11px] font-num font-semibold ${
                                          isComplete ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'
                                        }`}
                                      >
                                        {isComplete ? 'Verified' : `${remaining} left`}
                                      </div>
                                    </div>

                                    <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] overflow-hidden">
                                      <button
                                        type="button"
                                        onClick={() => handleDecrementLine(it, key)}
                                        disabled={packedCount <= 0}
                                        aria-label={`Decrease packed quantity for ${it.product_name}`}
                                        className="w-9 h-9 flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                      >
                                        <Minus className="w-4 h-4" />
                                      </button>
                                      <span className="min-w-[3.4rem] px-2 text-center font-num font-bold text-sm text-[var(--text)]">
                                        {packedCount} / {it.quantity}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleIncrementLine(it, key)}
                                        disabled={packedCount >= it.quantity}
                                        aria-label={`Increase packed quantity for ${it.product_name}`}
                                        className="w-9 h-9 flex items-center justify-center bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-opacity"
                                      >
                                        <Plus className="w-4 h-4" />
                                      </button>
                                    </div>

                                    <div
                                      className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                        isComplete
                                          ? 'bg-[var(--status-green)] text-white'
                                          : 'bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-3">
                                    <div className="text-right">
                                      <div className="font-num font-bold text-sm text-[var(--text)]">
                                        0 / {it.quantity}
                                      </div>
                                      <div className="text-[11px] text-[var(--text-muted)] font-medium">
                                        Scan once
                                      </div>
                                    </div>
                                    <div className="w-6 h-6 rounded-full flex items-center justify-center bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]">
                                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </div>
                                  </div>
                                )
                              ) : (
                                <div className="flex items-center gap-3">
                                  <span className="font-num font-bold text-sm text-[var(--text)]">
                                    {packedCount} / {it.quantity}
                                  </span>
                                  <div
                                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                      isComplete
                                        ? 'bg-[var(--status-green)] text-white'
                                        : 'bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]'
                                    }`}
                                  >
                                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Included Samples / Testers */}
                  {selectedOrder.testers && selectedOrder.testers.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--status-green)]">
                        <Gift className="w-3.5 h-3.5" />
                        <span>Samples ({selectedOrder.testers.length})</span>
                      </div>
                      <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg bg-[var(--card)] overflow-hidden">
                        {selectedOrder.testers.map((t, idx) => {
                          const testerProd = resolveProduct({ product_id: t.product_id, sku: t.sku, barcode: t.barcode });
                          const testerAsItem: OrderItem = {
                            id: t.id || `sample-${idx}`,
                            order_id: selectedOrder.id,
                            product_id: t.product_id || testerProd?.id || `sample-${idx}`,
                            product_name: testerProd?.display_name || t.product_name,
                            sku: t.sku || testerProd?.sku || '',
                            barcode: t.barcode || testerProd?.barcode || '',
                            quantity: t.quantity,
                            unit_price: 0,
                            discount_amount: 0,
                            total_price: 0,
                            unit_cost_at_sale: 0,
                          };
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setInspectedItem(testerAsItem);
                                setInspectedLineKey(null);
                              }}
                              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-sunken)]/60 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <ProductThumbnail
                                  photoUrl={testerProd?.photo_url}
                                  alt={t.product_name}
                                  sizeClass="w-10 h-10"
                                  iconClass="w-4 h-4"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-[var(--text)] leading-snug truncate">
                                    {testerProd?.display_name || t.product_name}
                                  </div>
                                  <div className="text-xs font-num text-[var(--text-secondary)] flex flex-wrap items-center gap-x-2 mt-0.5">
                                    <span>{t.sku || testerProd?.sku || 'Sample'}</span>
                                    {testerProd?.location_shop && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-[var(--accent)] font-semibold">
                                          Shop {testerProd.location_shop}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span className="font-num font-bold text-xs text-[var(--text)] shrink-0">
                                ×{t.quantity}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Optional Collapsed Parcel Specs + Primary Complete CTA */}
                  <div className="pt-1 space-y-3">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setShowParcelOptions(v => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        <span className="font-num">
                          Parcel options ({packageWeight}g · {boxSize})
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${showParcelOptions ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>

                    {showParcelOptions && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                            Weight (g)
                          </label>
                          <input
                            type="number"
                            value={packageWeight}
                            onChange={e => setPackageWeight(Number(e.target.value))}
                            className="w-full px-3 py-1.5 text-xs font-num font-semibold bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                            Box Size
                          </label>
                          <select
                            value={boxSize}
                            onChange={e => setBoxSize(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs font-medium bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                          >
                            <option value="Small Box (100ml)">Small Box (1 Bottle)</option>
                            <option value="Medium Box">Medium Box (2-3 Bottles)</option>
                            <option value="Large Gift Box">Large Box / Combo</option>
                          </select>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleCompletePacking}
                      disabled={!isOrderFullyScanned || isSubmitting}
                      className="w-full py-3 bg-[var(--accent)] text-[var(--accent-contrast)] text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 transition-opacity"
                    >
                      {selectedOrder.fulfillment_method === 'steadfast' ? (
                        <Printer className="w-4 h-4" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      <span>
                        {isSubmitting
                          ? selectedOrder.fulfillment_method === 'steadfast'
                            ? 'Packing, Booking & Preparing Label...'
                            : 'Completing...'
                          : isOrderFullyScanned
                          ? selectedOrder.fulfillment_method === 'steadfast'
                            ? 'Complete Packing, Book & Print Label'
                            : selectedOrder.fulfillment_method === 'instant_delivery'
                            ? 'Complete Packing & Print Sticker'
                            : 'Complete Packing'
                          : `Verify All Items (${selectedOrder.items.reduce(
                              (s, it, idx) => s + (scannedItems[lineKeyOf(it, idx)] || 0),
                              0
                            )} / ${selectedOrder.items.reduce((s, i) => s + i.quantity, 0)})`}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-10 text-center space-y-3">
                  <Scan className="w-8 h-8 text-[var(--accent)] mx-auto" />
                  <div className="text-sm font-bold text-[var(--text)]">Select or scan an order</div>
                  {filteredPending.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectOrder(filteredPending[0])}
                      className="px-4 py-2 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                    >
                      Load {filteredPending[0].invoice_number}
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

          {courierRetryQueue.length > 0 && (
            <div className="p-3 bg-[color-mix(in_srgb,var(--status-amber)_10%,var(--card))] border border-[var(--status-amber)] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[var(--status-amber)] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[var(--status-amber)]">
                    Steadfast API Outage Queue: {courierRetryQueue.length} order{courierRetryQueue.length > 1 ? 's' : ''} awaiting booking
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Retry API booking when Steadfast recovers, or enter tracking manually from Steadfast Web Portal / print an Address Sticker.
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={isRetryingAll}
                onClick={handleRetryAllCourier}
                className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRetryingAll ? 'animate-spin' : ''}`} />
                <span>{isRetryingAll ? 'Retrying...' : `Retry All Failed (${courierRetryQueue.length})`}</span>
              </button>
            </div>
          )}

          {/* Operations & Scanner Bar */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Global Tracking Verification Gun */}
              <form onSubmit={handleGlobalVerifySubmit} className="flex-1 flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 px-3 min-h-[36px] bg-[var(--surface-sunken)] border border-[var(--accent)] rounded-lg focus-within:bg-[var(--card)]">
                  <Scan className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <input
                    ref={handoffScannerRef}
                    type="text"
                    value={globalVerifyInput}
                    onChange={e => setGlobalVerifyInput(e.target.value)}
                    placeholder="Global Handoff Scanner: scan Steadfast tracking barcode to verify label..."
                    className="flex-1 min-w-0 bg-transparent py-1.5 text-xs leading-normal font-num text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-hidden"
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
              <div className="flex-1 flex items-center gap-2 px-2.5 min-h-[34px] bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg focus-within:border-[var(--accent)]">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <input
                  type="text"
                  value={dispatchSearch}
                  onChange={e => setDispatchSearch(e.target.value)}
                  placeholder="Filter queue by invoice, customer, phone, or tracking code..."
                  className="flex-1 min-w-0 bg-transparent py-1.5 text-xs leading-normal text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-hidden"
                />
                {dispatchSearch && (
                  <button
                    type="button"
                    onClick={() => setDispatchSearch('')}
                    className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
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
              <div className="dense-table-scroll overflow-x-auto">
                <table className="dense-table w-full min-w-[850px]">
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
                                  <>
                                    {order.courier_booking_state === 'retry_queued' ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleRetrySingleCourier(order)}
                                          disabled={busy}
                                          title={order.courier_last_error || 'Retry Steadfast API booking'}
                                          className="px-2.5 py-1 bg-[var(--status-amber)] hover:opacity-90 text-white text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                        >
                                          <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                                          <span>{busy ? 'Retrying...' : 'Retry Steadfast'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenManualBookModal(order)}
                                          className="px-2.5 py-1 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[11px] font-semibold rounded cursor-pointer border border-[var(--border)] flex items-center gap-1"
                                        >
                                          <KeyRound className="w-3 h-3" />
                                          <span>Portal Tracking</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenAddressSticker(order)}
                                          className="px-2.5 py-1 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[11px] font-semibold rounded cursor-pointer border border-[var(--border)] flex items-center gap-1"
                                        >
                                          <MapPin className="w-3 h-3" />
                                          <span>Address Sticker</span>
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleBook(order)}
                                          disabled={busy}
                                          className="px-2.5 py-1 bg-[var(--accent)] hover:opacity-90 text-[var(--accent-contrast)] text-[11px] font-semibold rounded cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                        >
                                          <Send className="w-3 h-3" />
                                          <span>{busy ? 'Booking...' : 'Book Steadfast'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenManualBookModal(order)}
                                          className="px-2 py-1 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] text-[11px] font-semibold rounded cursor-pointer border border-[var(--border)] flex items-center gap-1"
                                          title="Enter tracking number manually from Steadfast Web Portal"
                                        >
                                          <KeyRound className="w-3 h-3" />
                                          <span>Portal Entry</span>
                                        </button>
                                      </>
                                    )}
                                  </>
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
          autoPrint={labelAutoPrint}
          onPrint={handleLabelPrinted}
          onClose={() => {
            setShowShippingLabelModal(false);
            setLabelAutoPrint(false);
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

      {/* Packing Product Inspector Modal */}
      {inspectedItem && (
        <PackingProductModal
          isOpen={Boolean(inspectedItem)}
          onClose={() => {
            setInspectedItem(null);
            setInspectedLineKey(null);
          }}
          item={inspectedItem}
          product={resolveProduct(inspectedItem)}
          allProducts={products}
          batches={batches}
          warehouses={warehouses}
          scannedQty={
            inspectedLineKey
              ? scannedItems[inspectedLineKey] || 0
              : inspectedItem.quantity
          }
          packingNote={selectedOrder?.packing_note}
          orderInvoiceNumber={selectedOrder?.invoice_number}
        />
      )}
      {/* Manual Steadfast Portal Tracking Entry Modal */}
      {manualBookOrder && (
        <Modal
          open={Boolean(manualBookOrder)}
          onClose={() => setManualBookOrder(null)}
          size="md"
          title={`Manual Steadfast Tracking: ${manualBookOrder.invoice_number}`}
          subtitle="Fallback when Steadfast API is unreachable — enter tracking details booked via Steadfast Web Portal."
        >
          <form onSubmit={handleSubmitManualBooking} className="space-y-3 text-xs">
            {manualError && (
              <div className="p-2.5 rounded-lg bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)] border border-[color-mix(in_srgb,var(--status-red)_28%,transparent)] font-semibold">
                {manualError}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Steadfast Tracking Code *
              </label>
              <input
                type="text"
                value={manualTracking}
                onChange={e => setManualTracking(e.target.value)}
                placeholder="e.g. SF-PORTAL-99812"
                className="erp-input w-full font-num font-bold"
                required
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Consignment ID *
                </label>
                <input
                  type="text"
                  value={manualCid}
                  onChange={e => setManualCid(e.target.value)}
                  placeholder="e.g. 10442290"
                  className="erp-input w-full font-num"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Carrier Charge (BDT, optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={manualCharge}
                  onChange={e => setManualCharge(e.target.value)}
                  className="erp-input w-full font-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={manualNotes}
                onChange={e => setManualNotes(e.target.value)}
                placeholder="Booked via Steadfast web portal during API outage"
                className="erp-input w-full"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setManualBookOrder(null)}
                className="erp-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={manualBusy}
                className="erp-btn-primary"
              >
                {manualBusy ? 'Saving...' : 'Save Portal Tracking'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
