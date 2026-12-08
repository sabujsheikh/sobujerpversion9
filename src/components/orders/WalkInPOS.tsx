import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Printer, Receipt, CheckCircle2, Camera, Download, Image as ImageIcon, Check, AlertTriangle, Award, ScanBarcode } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { Product, Order, WalkInDraft, WalkInDraftLineRemovalReason, DuplicateOrderMatch, MembershipSettings, MembershipTierKey } from '../../types';
import { InvoiceModal } from './InvoiceModal';
import { Modal } from '../common/Modal';
import { generateInvoicePdf } from '../../lib/invoicePdf';
import { copyInvoiceToClipboard, saveInvoiceAsImage } from '../../lib/invoiceCapture';
import {
  TesterPickerModal,
  SelectedTester,
  DEFAULT_MAX_TESTERS_PER_ORDER,
  getTotalTesterQty,
} from './TesterPicker';
import {
  convertBengaliDigits,
  getBdPhoneValidationError,
  isValidBdPhone,
  normalizeBdPhone,
} from '../../lib/phone';
import {
  HidBarcodeBuffer,
  findProductByBarcodeOrSku,
  normalizeScannedCode,
  ScanLookupResult,
} from '../../lib/barcodeScanner';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';

type PosViewMode = 'new' | 'drafts' | 'counter';
type OrderDiscountMode = 'fixed' | 'percent';
type PaymentMethodChoice = 'cash' | 'bkash' | 'nagad' | 'bank' | 'card' | 'split';
type SplitMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';

interface SplitRow {
  id: string;
  method: SplitMethod;
  amount: string;
}

interface CartLine {
  product: Product;
  quantity: number;
  verifiedCount: number;
  priceType: 'retail' | 'wholesale' | 'custom';
  unitPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  discount: number;
}

const PAYMENT_OPTIONS: { value: PaymentMethodChoice; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bkash', label: 'bKash' },
  { value: 'nagad', label: 'Nagad' },
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'split', label: 'Split' },
];

const SPLIT_METHOD_OPTIONS: { value: SplitMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bkash', label: 'bKash' },
  { value: 'nagad', label: 'Nagad' },
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
];

const REMOVAL_REASONS: WalkInDraftLineRemovalReason[] = [
  'Customer declined',
  'Out of stock',
  'Other',
];

const DEFAULT_HOLD_MINUTES = 45;

const requiresBarcodeVerification = (prod?: Pick<Product, 'barcode'> | null): boolean =>
  Boolean(prod?.barcode && prod.barcode.trim().length > 0);

const formatCurrency = (n: number): string =>
  `\u09F3${Math.round(n).toLocaleString('en-US')}`;

const formatShortDate = (iso?: string): string => {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const initialSplitRows = (): SplitRow[] => [
  { id: 'split-1', method: 'cash', amount: '' },
  { id: 'split-2', method: 'bkash', amount: '' },
];

const createLocalSplitId = (idx: number): string => `split-${Date.now()}-${idx}`;

export const WalkInPOS: React.FC = () => {
  const appCtx = useApp() as any;
  const products: Product[] = appCtx?.products || [];
  const customers = appCtx?.customers || [];
  const settings = appCtx?.settings || null;
  const unclosedCashierDays = appCtx?.unclosedCashierDays || [];
  const walkInDrafts: WalkInDraft[] = appCtx?.walkInDrafts || [];
  const isPosWorkspaceMode = Boolean(appCtx?.isPosWorkspaceMode);
  const setActivePath = appCtx?.setActivePath || (() => {});
  const createOrder = appCtx?.createOrder;
  const createWalkInDraft = appCtx?.createWalkInDraft;
  const sendWalkInDraftToCounter = appCtx?.sendWalkInDraftToCounter;
  const extendWalkInDraft = appCtx?.extendWalkInDraft;
  const reopenWalkInDraft = appCtx?.reopenWalkInDraft;
  const cancelWalkInDraft = appCtx?.cancelWalkInDraft;
  const counterScanWalkInDraft = appCtx?.counterScanWalkInDraft;
  const counterRemoveWalkInDraftLine = appCtx?.counterRemoveWalkInDraftLine;
  const counterAddWalkInDraftMismatch = appCtx?.counterAddWalkInDraftMismatch;
  const counterDismissWalkInDraftMismatch = appCtx?.counterDismissWalkInDraftMismatch;
  const completeWalkInDraft = appCtx?.completeWalkInDraft;
  const checkDuplicateOrders = appCtx?.checkDuplicateOrders;
  const resolveOrderPrices = appCtx?.resolveOrderPrices;

  const { currentUser } = useAuth();
  const [resolvedPriceMap, setResolvedPriceMap] = useState<
    Record<
      string,
      {
        selling_price: number;
        wholesale_price: number;
        wholesale_type: 'same_as_retail' | 'separate';
        effective_wholesale_price: number;
      }
    >
  >({});

  useEffect(() => {
    if (typeof resolveOrderPrices !== 'function') return;
    let cancelled = false;
    resolveOrderPrices()
      .then((map: any) => {
        if (!cancelled && map && typeof map === 'object') {
          setResolvedPriceMap(map);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [resolveOrderPrices, products.length]);

  const holdMinutes = settings?.pos_draft_hold_minutes ?? DEFAULT_HOLD_MINUTES;
  const maxTestersPerOrder = settings?.max_testers_per_order ?? DEFAULT_MAX_TESTERS_PER_ORDER;

  const [view, setView] = useState<PosViewMode>('new');
  const [counterDraftId, setCounterDraftId] = useState<string | null>(null);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showProductSug, setShowProductSug] = useState<boolean>(false);
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState<boolean>(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [customerName, setCustomerName] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('mirage_pos_cust_name') || '';
      return saved === 'Walk-in Customer' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('mirage_pos_cust_phone') || '';
      return saved === '01700000000' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [deliveryAddress, setDeliveryAddress] = useState<string>(() => {
    try {
      return sessionStorage.getItem('mirage_pos_cust_address') || '';
    } catch {
      return '';
    }
  });
  const [showCustSug, setShowCustSug] = useState<boolean>(false);
  const [phoneTouched, setPhoneTouched] = useState<boolean>(false);
  const custBoxRef = useRef<HTMLDivElement | null>(null);
  const [lastAddedProductId, setLastAddedProductId] = useState<string | null>(null);
  const cartItemRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [cart, setCart] = useState<CartLine[]>(() => {
    try {
      const saved = sessionStorage.getItem('mirage_pos_cart');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((it: any) => ({
        ...it,
        verifiedCount:
          typeof it?.verifiedCount === 'number' && Number.isFinite(it.verifiedCount)
            ? Math.max(0, Math.min(it.quantity || 0, Math.trunc(it.verifiedCount)))
            : 0,
      }));
    } catch {
      return [];
    }
  });
  const cartRef = useRef<CartLine[]>(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  const updateCart = useCallback((updater: React.SetStateAction<CartLine[]>) => {
    const next = typeof updater === 'function' ? updater(cartRef.current) : updater;
    cartRef.current = next;
    setCart(next);
  }, []);

  const [selectedTesters, setSelectedTesters] = useState<SelectedTester[]>(() => {
    try {
      const saved = sessionStorage.getItem('mirage_pos_testers');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isTesterModalOpen, setIsTesterModalOpen] = useState<boolean>(false);

  const [wholesaleMode, setWholesaleMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('mirage_pos_wholesale') === 'true';
    } catch {
      return false;
    }
  });
  const [confirmWholesale, setConfirmWholesale] = useState<boolean>(false);

  const [orderDiscountMode, setOrderDiscountMode] = useState<OrderDiscountMode>(() => {
    try {
      return sessionStorage.getItem('mirage_pos_order_disc_mode') === 'percent' ? 'percent' : 'fixed';
    } catch {
      return 'fixed';
    }
  });
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(() => {
    try {
      const raw = Number(sessionStorage.getItem('mirage_pos_order_disc_val') || '0');
      return Number.isFinite(raw) && raw >= 0 ? raw : 0;
    } catch {
      return 0;
    }
  });
  const [counterDiscountMode, setCounterDiscountMode] = useState<OrderDiscountMode>('fixed');
  const [counterDiscountValue, setCounterDiscountValue] = useState<number>(0);

  const [enrollMembership, setEnrollMembership] = useState<boolean>(false);
  const [memberBirthdayMonth, setMemberBirthdayMonth] = useState<string>('');
  const [applyMemberDiscount, setApplyMemberDiscount] = useState<boolean>(false);
  const [redeemPointsInput, setRedeemPointsInput] = useState<number>(0);
  const [counterApplyMemberDiscount, setCounterApplyMemberDiscount] = useState<boolean>(false);
  const [counterRedeemPoints, setCounterRedeemPoints] = useState<number>(0);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodChoice>('cash');
  const [bankAccount, setBankAccount] = useState<'acc_bank' | 'acc_bank_personal'>('acc_bank');
  const [splitRows, setSplitRows] = useState<SplitRow[]>(initialSplitRows);
  const [transactionRef, setTransactionRef] = useState<string>('');

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateOrderMatch[]>([]);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState<boolean>(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState<boolean>(false);
  const [showCompleteConfirmModal, setShowCompleteConfirmModal] = useState<boolean>(false);
  const [showPrintChoiceModal, setShowPrintChoiceModal] = useState<boolean>(false);
  const [isCapturingInvoice, setIsCapturingInvoice] = useState<boolean>(false);
  const [invoiceCaptureToast, setInvoiceCaptureToast] = useState<string | null>(null);

  const [removeLinePrompt, setRemoveLinePrompt] = useState<{
    draftId: string;
    productId: string;
    productName: string;
  } | null>(null);
  const [removeLineReason, setRemoveLineReason] = useState<WalkInDraftLineRemovalReason>('Customer declined');

  const computeScannerListening = () => {
    if (typeof document === 'undefined') return true;
    const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    return hasFocus && document.visibilityState === 'visible';
  };
  const [scannerListening, setScannerListening] = useState<boolean>(computeScannerListening);

  const [mobileNavHeight, setMobileNavHeight] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const navEl = document.getElementById('mobile-bottom-nav');
    if (navEl) return navEl.getBoundingClientRect().height;
    return window.innerWidth < 768 ? 54 : 0;
  });

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem('mirage_pos_cart', JSON.stringify(cart));
      sessionStorage.setItem('mirage_pos_cust_name', customerName);
      sessionStorage.setItem('mirage_pos_cust_phone', customerPhone);
      sessionStorage.setItem('mirage_pos_cust_address', deliveryAddress);
      sessionStorage.setItem('mirage_pos_wholesale', String(wholesaleMode));
      sessionStorage.setItem('mirage_pos_testers', JSON.stringify(selectedTesters));
      sessionStorage.setItem('mirage_pos_order_disc_mode', orderDiscountMode);
      sessionStorage.setItem('mirage_pos_order_disc_val', String(orderDiscountValue));
    } catch {
      // ignore storage quota errors
    }
  }, [cart, customerName, customerPhone, deliveryAddress, wholesaleMode, selectedTesters, orderDiscountMode, orderDiscountValue]);

  useEffect(() => {
    setDuplicateAcknowledged(false);
    if (!checkDuplicateOrders || !isValidBdPhone(customerPhone)) {
      setDuplicateMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const matches = await checkDuplicateOrders({
          customer_phone: normalizeBdPhone(customerPhone),
          items: cart.map(it => ({ product_id: it.product.id, quantity: it.quantity })),
        });
        if (!cancelled) {
          setDuplicateMatches(Array.isArray(matches) ? matches : []);
        }
      } catch {
        if (!cancelled) setDuplicateMatches([]);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerPhone, cart, checkDuplicateOrders]);

  useEffect(() => {
    const handleFocus = () => setScannerListening(document.visibilityState === 'visible');
    const handleBlur = () => setScannerListening(false);
    const handleVisibility = () => setScannerListening(computeScannerListening());

    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    const measureNav = () => {
      const navEl = document.getElementById('mobile-bottom-nav');
      if (navEl) {
        setMobileNavHeight(navEl.getBoundingClientRect().height);
      } else {
        setMobileNavHeight(window.innerWidth < 768 ? 54 : 0);
      }
    };
    measureNav();
    window.addEventListener('resize', measureNav);
    const navEl = document.getElementById('mobile-bottom-nav');
    const ro = navEl && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureNav) : null;
    if (ro && navEl) ro.observe(navEl);
    return () => {
      window.removeEventListener('resize', measureNav);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowProductSug(false);
      }
      if (custBoxRef.current && !custBoxRef.current.contains(e.target as Node)) {
        setShowCustSug(false);
      }
    };
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, []);

  const wholesalePriceFor = useCallback(
    (prod: Product): number => {
      const resolved = resolvedPriceMap[prod.id];
      if (resolved && typeof resolved.effective_wholesale_price === 'number') {
        return resolved.effective_wholesale_price;
      }
      if (
        prod.wholesale_type === 'separate' ||
        (prod.wholesale_type === undefined &&
          typeof prod.wholesale_price === 'number' &&
          prod.wholesale_price > 0 &&
          prod.wholesale_price !== (prod.selling_price ?? 0))
      ) {
        return typeof prod.wholesale_price === 'number' ? prod.wholesale_price : prod.selling_price;
      }
      return prod.selling_price;
    },
    [resolvedPriceMap]
  );

  const productAvailableQty = useCallback((prod: Product): number => {
    if (typeof prod.stock_available === 'number') return prod.stock_available;
    return Math.max(0, (prod.stock_on_hand ?? 0) - (prod.stock_reserved ?? 0));
  }, []);

  const playScanTone = useCallback((kind: 'success' | 'error') => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = kind === 'success' ? 880 : 220;
      gain.gain.value = 0.1;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const durationSec = kind === 'success' ? 0.08 : 0.2;
      osc.start();
      osc.stop(ctx.currentTime + durationSec);
      osc.onended = () => {
        ctx.close().catch(() => {});
      };
    } catch {
      // Web Audio unavailable
    }
  }, []);

  const setSaleMode = useCallback(
    (wholesale: boolean) => {
      setWholesaleMode(wholesale);
      if (wholesale) {
        setEnrollMembership(false);
        setApplyMemberDiscount(false);
        setRedeemPointsInput(0);
      }
      updateCart(prev =>
        prev.map(it => {
          const resolvedWp = resolvedPriceMap[it.product.id]?.effective_wholesale_price;
          const nextWp = typeof resolvedWp === 'number' ? resolvedWp : it.wholesalePrice;
          return {
            ...it,
            wholesalePrice: nextWp,
            priceType: wholesale ? 'wholesale' : 'retail',
            unitPrice: wholesale ? nextWp : it.retailPrice,
          };
        })
      );
      if (wholesale && typeof resolveOrderPrices === 'function') {
        resolveOrderPrices()
          .then((map: any) => {
            if (!map || typeof map !== 'object') return;
            setResolvedPriceMap(map);
            updateCart(prev =>
              prev.map(it => {
                const resolvedWp = map[it.product.id]?.effective_wholesale_price;
                if (typeof resolvedWp !== 'number') return it;
                return {
                  ...it,
                  wholesalePrice: resolvedWp,
                  unitPrice: it.priceType === 'wholesale' ? resolvedWp : it.unitPrice,
                };
              })
            );
          })
          .catch(() => {});
      }
    },
    [updateCart, resolvedPriceMap, resolveOrderPrices]
  );

  const addProductToCart = useCallback(
    (prod: Product, scannedCode?: string, opts?: { viaScan?: boolean }): ScanLookupResult => {
      setErrorMsg('');
      const viaScan = Boolean(opts?.viaScan);
      const avail = productAvailableQty(prod);
      const currentCart = cartRef.current;
      const existing = currentCart.find(c => c.product.id === prod.id);
      const currentQty = existing ? existing.quantity : 0;
      const currentVerified = existing ? (existing.verifiedCount ?? 0) : 0;

      // If scanned physically/via camera while unverified units exist in cart, verify one unit first without inflating qty
      if (viaScan && existing && currentVerified < currentQty) {
        const nextVerified = Math.min(currentQty, currentVerified + 1);
        updateCart(prev =>
          prev.map(it =>
            it.product.id === prod.id ? { ...it, verifiedCount: nextVerified } : it
          )
        );
        setLastAddedProductId(prod.id);
        setTimeout(() => {
          const rowEl = cartItemRowRefs.current.get(prod.id);
          if (rowEl) {
            rowEl.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
          }
        }, 50);
        window.setTimeout(() => setLastAddedProductId(null), 3000);
        const verifyMsg = `Verified ${prod.display_name} (${nextVerified}/${currentQty})`;
        showToast(verifyMsg);
        return {
          ok: true,
          code: scannedCode || prod.barcode || prod.sku,
          product: prod,
          productName: prod.display_name,
          message: verifyMsg,
        };
      }

      if (avail - currentQty < 1) {
        const msg = `No available stock for ${prod.sku}`;
        showToast(msg);
        return {
          ok: false,
          code: scannedCode || prod.barcode || prod.sku,
          product: prod,
          productName: prod.display_name,
          message: msg,
        };
      }

      const retailPrice = prod.selling_price || 0;
      const wholesalePrice = wholesalePriceFor(prod);
      const mode: 'retail' | 'wholesale' = wholesaleMode ? 'wholesale' : 'retail';
      const unitPrice = mode === 'wholesale' ? wholesalePrice : retailPrice;

      if (existing) {
        updateCart(prev =>
          prev.map(it =>
            it.product.id === prod.id
              ? {
                  ...it,
                  quantity: it.quantity + 1,
                  verifiedCount: viaScan ? (it.verifiedCount ?? 0) + 1 : (it.verifiedCount ?? 0),
                }
              : it
          )
        );
      } else {
        updateCart(prev => [
          ...prev,
          {
            product: prod,
            quantity: 1,
            verifiedCount: viaScan ? 1 : 0,
            priceType: mode,
            unitPrice,
            retailPrice,
            wholesalePrice,
            discount: 0,
          },
        ]);
      }

      if (!viaScan && requiresBarcodeVerification(prod)) {
        showToast(`Scan barcode: ${prod.display_name}`);
      }

      setLastAddedProductId(prod.id);
      setTimeout(() => {
        const rowEl = cartItemRowRefs.current.get(prod.id);
        if (rowEl) {
          rowEl.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        }
      }, 50);
      window.setTimeout(() => setLastAddedProductId(null), 3000);

      return {
        ok: true,
        code: scannedCode || prod.barcode || prod.sku,
        product: prod,
        productName: prod.display_name,
        message: `Added ${prod.display_name} (×${currentQty + 1})`,
      };
    },
    [productAvailableQty, wholesalePriceFor, wholesaleMode, showToast, updateCart]
  );

  const counterDraft = useMemo(
    () => (counterDraftId ? walkInDrafts.find(d => d.id === counterDraftId) || null : null),
    [walkInDrafts, counterDraftId]
  );

  const handleScanCode = useCallback(
    async (rawCode: string): Promise<ScanLookupResult> => {
      const code = normalizeScannedCode(rawCode);
      if (!code) {
        return { ok: false, code: '', message: 'Empty barcode' };
      }

      const matched = findProductByBarcodeOrSku(products, code);
      if (!matched) {
        playScanTone('error');
        const msg = `Barcode not found: ${code}`;
        showToast(msg);
        return { ok: false, code, message: msg };
      }

      if (view === 'counter' && counterDraft) {
        if (!counterScanWalkInDraft) {
          return { ok: false, code, product: matched, productName: matched.display_name, message: 'Counter scan unavailable' };
        }
        try {
          setErrorMsg('');
          const scanPayloadCode = matched.barcode || code;
          const result = await counterScanWalkInDraft(counterDraft.id, { barcode: scanPayloadCode });
          if (result?.matched === false) {
            playScanTone('error');
            const msg = `Mismatch recorded for ${matched.display_name}`;
            showToast(msg);
            return { ok: false, code, product: matched, productName: matched.display_name, message: msg };
          }
          playScanTone('success');
          const msg = `Verified ${matched.display_name}`;
          showToast(msg);
          return { ok: true, code, product: matched, productName: matched.display_name, message: msg };
        } catch (err: any) {
          playScanTone('error');
          const msg = err?.message || 'Scan failed';
          showToast(msg);
          return { ok: false, code, product: matched, productName: matched.display_name, message: msg };
        }
      }

      if (showPrintChoiceModal) {
        setShowPrintChoiceModal(false);
        setCompletedOrder(null);
      }

      const res = addProductToCart(matched, code, { viaScan: true });
      playScanTone(res.ok ? 'success' : 'error');
      return res;
    },
    [
      products,
      view,
      counterDraft,
      counterScanWalkInDraft,
      addProductToCart,
      playScanTone,
      showToast,
      showPrintChoiceModal,
    ]
  );

  const handleScanRef = useRef(handleScanCode);
  handleScanRef.current = handleScanCode;

  const isHidBlockedByModalRef = useRef(false);
  isHidBlockedByModalRef.current = Boolean(
    isCameraScannerOpen ||
      isTesterModalOpen ||
      confirmWholesale ||
      removeLinePrompt ||
      showInvoiceModal ||
      showCompleteConfirmModal
  );

  // Always-ready USB HID Keyboard-Wedge Barcode Scanner Listener
  useEffect(() => {
    let prefix = '';
    let suffixKey: 'Enter' | 'Tab' = 'Enter';
    try {
      prefix = localStorage.getItem('mirage_pos_scanner_prefix') || '';
      const savedSuffix = localStorage.getItem('mirage_pos_scanner_suffix');
      if (savedSuffix === 'Tab') suffixKey = 'Tab';
    } catch {
      // ignore storage errors
    }

    const scannerBuffer = new HidBarcodeBuffer({ prefix, suffixKey });

    const handleDocKeyDown = (e: KeyboardEvent) => {
      if (isHidBlockedByModalRef.current) {
        scannerBuffer.reset();
        return;
      }

      const { scannedCode, shouldPreventDefault } = scannerBuffer.handleKeyDown(
        e,
        document.activeElement
      );

      if (shouldPreventDefault) {
        e.preventDefault();
        e.stopPropagation();
      }

      if (scannedCode) {
        void handleScanRef.current(scannedCode);
      }
    };

    const handleWindowBlur = () => scannerBuffer.reset();

    document.addEventListener('keydown', handleDocKeyDown, true);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      scannerBuffer.reset();
      document.removeEventListener('keydown', handleDocKeyDown, true);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  const matchingProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const exactCodeMatch = findProductByBarcodeOrSku(products, searchQuery);
    return products.filter(p => {
      if (exactCodeMatch && p.id === exactCodeMatch.id) return true;
      const displayName = (p.display_name || '').toLowerCase();
      const name = (p.name || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();
      return (
        barcode === q ||
        sku.includes(q) ||
        displayName.includes(q) ||
        name.includes(q) ||
        brand.includes(q) ||
        `${brand} ${name}`.includes(q)
      );
    });
  }, [products, searchQuery]);

  const nonAnonCustomers = useMemo(
    () =>
      (customers || []).filter(
        (c: any) => !c.is_anonymous && c.id !== 'cust_walkin_anon' && c.name !== 'Anonymous Walk-in'
      ),
    [customers]
  );

  const matchingCustomers = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q) return [];
    const phoneQ = normalizeBdPhone(q) || convertBengaliDigits(q).replace(/\D/g, '');
    return nonAnonCustomers
      .filter(
        (c: any) =>
          (c.name || '').toLowerCase().includes(q) ||
          (phoneQ.length > 0 && normalizeBdPhone(c.phone || '').includes(phoneQ))
      )
      .slice(0, 6);
  }, [nonAnonCustomers, customerName]);

  const matchedCustomerByPhone = useMemo(() => {
    if (!isValidBdPhone(customerPhone)) return null;
    const norm = normalizeBdPhone(customerPhone);
    return (
      nonAnonCustomers.find((c: any) => {
        const cNorm = normalizeBdPhone(c.phone || '');
        return cNorm && cNorm === norm;
      }) || null
    );
  }, [nonAnonCustomers, customerPhone]);

  const phoneNoteText = useMemo(() => {
    const trimmed = customerPhone.trim();
    if (!trimmed) return 'Blank = anonymous walk-in sale.';
    if (!isValidBdPhone(trimmed)) return '';
    const norm = normalizeBdPhone(trimmed);
    const prefix = trimmed !== norm ? `Normalized: ${norm} · ` : '';
    if (matchedCustomerByPhone) {
      const count = matchedCustomerByPhone.order_count || 0;
      const lastDate = formatShortDate(matchedCustomerByPhone.last_order_date);
      return lastDate
        ? `${prefix}Returning customer: ${count} orders, last purchase ${lastDate}`
        : `${prefix}Returning customer: ${count} orders`;
    }
    return `${prefix}No existing customer match`;
  }, [customerPhone, matchedCustomerByPhone]);

  const liveDrafts = useMemo(
    () =>
      walkInDrafts.filter(
        d => (d.status === 'draft' || d.status === 'sent') && Date.parse(d.expires_at) > nowTs
      ),
    [walkInDrafts, nowTs]
  );

  const visibleDrafts = useMemo(
    () =>
      walkInDrafts
        .filter(d => d.status === 'draft' || d.status === 'sent' || d.status === 'expired')
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    [walkInDrafts]
  );

  const counterActiveLines = useMemo(
    () => (counterDraft ? counterDraft.items.filter(i => !i.removed) : []),
    [counterDraft]
  );

  const isCounterLineOk = useCallback(
    (line: WalkInDraft['items'][number]) =>
      Boolean(line.removed || line.verified_manually || line.scanned_count >= line.quantity),
    []
  );

  const allCounterOk = useMemo(() => {
    if (!counterDraft) return false;
    if (counterDraft.status === 'expired' || Date.parse(counterDraft.expires_at) <= nowTs) return false;
    if (counterActiveLines.length === 0) return false;
    if (counterDraft.mismatches.length > 0) return false;
    return counterDraft.items.every(isCounterLineOk);
  }, [counterDraft, counterActiveLines.length, isCounterLineOk]);

  const membershipSettings: MembershipSettings | null =
    appCtx?.membershipDashboard?.settings || settings?.membership || null;
  const membershipEnabled = Boolean(membershipSettings?.enabled);

  const counterMatchedCustomer = useMemo(() => {
    const raw = counterDraft?.customer_phone || '';
    if (!isValidBdPhone(raw)) return null;
    const norm = normalizeBdPhone(raw);
    return (
      nonAnonCustomers.find((c: any) => {
        const cNorm = normalizeBdPhone(c.phone || '');
        return cNorm && cNorm === norm;
      }) || null
    );
  }, [nonAnonCustomers, counterDraft?.customer_phone]);

  const activeMemberCustomer =
    view === 'counter' ? counterMatchedCustomer : matchedCustomerByPhone;
  const activeIsWholesale =
    view === 'counter' ? counterDraft?.sale_type === 'wholesale' : wholesaleMode;
  const isActiveEnrolledMember = Boolean(
    membershipEnabled &&
      !activeIsWholesale &&
      activeMemberCustomer &&
      activeMemberCustomer.membership_enrolled &&
      activeMemberCustomer.customer_type !== 'wholesale'
  );
  const canEnrollInPos = Boolean(
    membershipEnabled &&
      view === 'new' &&
      !wholesaleMode &&
      isValidBdPhone(customerPhone) &&
      customerName.trim().length > 0 &&
      (!matchedCustomerByPhone ||
        (!matchedCustomerByPhone.membership_enrolled &&
          matchedCustomerByPhone.customer_type !== 'wholesale'))
  );

  const computeEffectiveTier = useCallback(
    (cust: any): MembershipTierKey => {
      if (!cust || !membershipSettings) return 'silver';
      const spend = Number(cust.membership_qualifying_spend ?? cust.total_spent ?? 0);
      const orders = Number(cust.membership_qualifying_orders ?? cust.completed_count ?? 0);
      if (spend >= membershipSettings.platinum_spend_threshold) return 'platinum';
      if (
        spend >= membershipSettings.gold_spend_threshold ||
        orders >= membershipSettings.gold_orders_threshold
      ) {
        return 'gold';
      }
      return (cust.membership_tier as MembershipTierKey) || 'silver';
    },
    [membershipSettings]
  );

  const effectiveMemberTier: MembershipTierKey = useMemo(() => {
    if (isActiveEnrolledMember && activeMemberCustomer) {
      return computeEffectiveTier(activeMemberCustomer);
    }
    if (canEnrollInPos && enrollMembership && matchedCustomerByPhone) {
      return computeEffectiveTier(matchedCustomerByPhone);
    }
    return 'silver';
  }, [
    isActiveEnrolledMember,
    activeMemberCustomer,
    canEnrollInPos,
    enrollMembership,
    matchedCustomerByPhone,
    computeEffectiveTier,
  ]);

  const activeTotals = useMemo(() => {
    const gross =
      view === 'counter' && counterDraft
        ? counterDraft.items.filter(i => !i.removed).reduce((s, i) => s + i.unit_price * i.quantity, 0)
        : cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const itemDisc =
      view === 'counter' && counterDraft
        ? counterDraft.items.filter(i => !i.removed).reduce((s, i) => s + (i.discount_amount || 0), 0)
        : cart.reduce((s, i) => s + i.discount, 0);
    const afterItemDisc = Math.max(0, gross - itemDisc);
    const dMode = view === 'counter' ? counterDiscountMode : orderDiscountMode;
    const dVal = view === 'counter' ? counterDiscountValue : orderDiscountValue;
    const cleanVal = Number.isFinite(dVal) && dVal > 0 ? dVal : 0;
    const orderDisc =
      dMode === 'percent'
        ? Math.min(afterItemDisc, Math.round(afterItemDisc * (Math.min(100, cleanVal) / 100)))
        : Math.min(afterItemDisc, Math.round(cleanVal));
    const afterManualDisc = Math.max(0, afterItemDisc - orderDisc);

    const wantsMemberDiscount =
      view === 'counter' ? counterApplyMemberDiscount : applyMemberDiscount;
    const canApplyTierDiscount =
      membershipEnabled &&
      !activeIsWholesale &&
      wantsMemberDiscount &&
      (isActiveEnrolledMember || (canEnrollInPos && enrollMembership));
    const tierDiscountPercent =
      canApplyTierDiscount && membershipSettings
        ? effectiveMemberTier === 'platinum'
          ? membershipSettings.platinum_discount_percent
          : effectiveMemberTier === 'gold'
          ? membershipSettings.gold_discount_percent
          : 0
        : 0;
    const memberDisc =
      tierDiscountPercent > 0 && afterManualDisc > 0
        ? Math.min(afterManualDisc, Math.round((afterManualDisc * tierDiscountPercent) / 100))
        : 0;
    const afterMemberDisc = Math.max(0, afterManualDisc - memberDisc);

    const maxRedeemByBill =
      membershipSettings && afterMemberDisc > 0
        ? Math.floor((afterMemberDisc * membershipSettings.max_redeem_bill_percent) / 100)
        : 0;
    const availableMemberPoints = isActiveEnrolledMember
      ? Math.max(0, Math.floor(activeMemberCustomer?.membership_points || 0))
      : 0;
    const maxRedeemablePoints = Math.min(availableMemberPoints, maxRedeemByBill);

    const rawRequestedPts =
      view === 'counter' ? counterRedeemPoints : redeemPointsInput;
    const requestedPts = isActiveEnrolledMember
      ? Math.max(0, Math.trunc(Number(rawRequestedPts) || 0))
      : 0;

    let redeemValidationError = '';
    if (requestedPts > 0 && membershipSettings) {
      if (requestedPts < membershipSettings.min_redeem_points) {
        redeemValidationError = `Minimum ${membershipSettings.min_redeem_points} pts required to redeem.`;
      } else if (requestedPts > availableMemberPoints) {
        redeemValidationError = `Only ${availableMemberPoints} pts available.`;
      } else if (requestedPts > maxRedeemByBill) {
        redeemValidationError = `Max ${membershipSettings.max_redeem_bill_percent}% of net bill (${maxRedeemByBill} pts).`;
      }
    }

    const pointsRedeemDisc =
      requestedPts > 0 && !redeemValidationError
        ? Math.min(afterMemberDisc, requestedPts)
        : 0;

    const disc = itemDisc + orderDisc + memberDisc + pointsRedeemDisc;
    const totalDue = Math.max(0, afterMemberDisc - pointsRedeemDisc);

    const earnsMembership =
      membershipEnabled &&
      !activeIsWholesale &&
      (isActiveEnrolledMember || (canEnrollInPos && enrollMembership));
    const earnRate =
      earnsMembership && membershipSettings
        ? effectiveMemberTier === 'platinum'
          ? membershipSettings.platinum_earn_rate
          : effectiveMemberTier === 'gold'
          ? membershipSettings.gold_earn_rate
          : membershipSettings.silver_earn_rate
        : 0;
    const estimatedEarnPoints =
      earnsMembership && earnRate > 0 ? Math.floor((totalDue / 100) * earnRate) : 0;

    return {
      gross,
      itemDisc,
      orderDisc,
      memberDisc,
      tierDiscountPercent,
      pointsRedeemDisc,
      disc,
      totalDue,
      maxRedeemByBill,
      availableMemberPoints,
      maxRedeemablePoints,
      redeemValidationError,
      estimatedEarnPoints,
    };
  }, [
    view,
    counterDraft,
    cart,
    orderDiscountMode,
    orderDiscountValue,
    counterDiscountMode,
    counterDiscountValue,
    counterApplyMemberDiscount,
    applyMemberDiscount,
    counterRedeemPoints,
    redeemPointsInput,
    membershipEnabled,
    membershipSettings,
    activeIsWholesale,
    isActiveEnrolledMember,
    activeMemberCustomer,
    canEnrollInPos,
    enrollMembership,
    effectiveMemberTier,
  ]);

  const roundedTotalDue = Math.round(activeTotals.totalDue);
  const splitSum = useMemo(
    () => splitRows.reduce((s, r) => s + Math.max(0, Math.round(Number(r.amount) || 0)), 0),
    [splitRows]
  );
  const splitRemaining = roundedTotalDue - splitSum;
  const hasActiveItems =
    view === 'counter' ? counterActiveLines.length > 0 : cart.length > 0;
  const isSplitMismatch = paymentMethod === 'split' && hasActiveItems && splitSum !== roundedTotalDue;

  const totalTesterCount = useMemo(() => getTotalTesterQty(selectedTesters), [selectedTesters]);

  const unverifiedUnitsCount = useMemo(
    () =>
      cart.reduce(
        (sum, it) =>
          requiresBarcodeVerification(it.product)
            ? sum + Math.max(0, it.quantity - (it.verifiedCount ?? 0))
            : sum,
        0
      ),
    [cart]
  );
  const hasUnverifiedCartItems = unverifiedUnitsCount > 0;

  const updateCartQty = (idx: number, delta: number) => {
    setErrorMsg('');
    const item = cartRef.current[idx];
    if (!item) return;
    const nextQty = item.quantity + delta;
    if (nextQty < 1) {
      updateCart(prev => prev.filter((_, i) => i !== idx));
      return;
    }
    if (delta > 0) {
      const avail = productAvailableQty(item.product);
      if (avail - item.quantity < delta) {
        showToast('No available stock');
        return;
      }
      if (requiresBarcodeVerification(item.product)) {
        showToast(`Scan barcode: ${item.product.display_name}`);
      }
    }
    updateCart(prev =>
      prev.map((it, i) =>
        i === idx
          ? {
              ...it,
              quantity: nextQty,
              verifiedCount: Math.min(it.verifiedCount ?? 0, nextQty),
            }
          : it
      )
    );
  };

  const setCartLineMode = (idx: number, mode: 'R' | 'W') => {
    setErrorMsg('');
    updateCart(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const nextType = mode === 'W' ? 'wholesale' : 'retail';
        const nextPrice = mode === 'W' ? it.wholesalePrice : it.retailPrice;
        return { ...it, priceType: nextType, unitPrice: nextPrice };
      })
    );
  };

  const setCartLinePrice = (idx: number, val: number) => {
    setErrorMsg('');
    const clean = Math.max(0, Number.isFinite(val) ? val : 0);
    updateCart(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        let nextType: 'retail' | 'wholesale' | 'custom' = 'custom';
        if (clean === it.retailPrice) nextType = 'retail';
        else if (clean === it.wholesalePrice) nextType = 'wholesale';
        return { ...it, priceType: nextType, unitPrice: clean };
      })
    );
  };

  const setCartLineDiscount = (idx: number, val: number) => {
    setErrorMsg('');
    const clean = Math.max(0, Number.isFinite(val) ? val : 0);
    updateCart(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        return { ...it, discount: Math.min(clean, it.unitPrice * it.quantity) };
      })
    );
  };

  const clearNewSaleSession = useCallback(() => {
    updateCart([]);
    setSelectedTesters([]);
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setWholesaleMode(false);
    setOrderDiscountMode('fixed');
    setOrderDiscountValue(0);
    setEnrollMembership(false);
    setMemberBirthdayMonth('');
    setApplyMemberDiscount(false);
    setRedeemPointsInput(0);
    setPaymentMethod('cash');
    setBankAccount('acc_bank');
    setSplitRows(initialSplitRows());
    setTransactionRef('');
    setPhoneTouched(false);
    setShowCompleteConfirmModal(false);
    setErrorMsg('');
    try {
      sessionStorage.removeItem('mirage_pos_cart');
      sessionStorage.removeItem('mirage_pos_cust_name');
      sessionStorage.removeItem('mirage_pos_cust_phone');
      sessionStorage.removeItem('mirage_pos_cust_address');
      sessionStorage.removeItem('mirage_pos_wholesale');
      sessionStorage.removeItem('mirage_pos_testers');
      sessionStorage.removeItem('mirage_pos_order_disc_mode');
      sessionStorage.removeItem('mirage_pos_order_disc_val');
    } catch {
      // ignore
    }
  }, [updateCart]);

  const handleClearCartItems = useCallback(() => {
    updateCart([]);
    setSelectedTesters([]);
    setErrorMsg('');
    showToast('Cart cleared');
  }, [updateCart, showToast]);

  const buildPaymentInfoPayload = (dueAmount: number) => {
    const accountMap: Record<SplitMethod, string> = {
      cash: 'acc_cash',
      bkash: 'acc_bkash',
      nagad: 'acc_nagad',
      bank: bankAccount,
      card: 'acc_card',
    };
    const paymentInfo: any[] = [];
    if (paymentMethod === 'split') {
      splitRows.forEach(row => {
        const amt = Math.max(0, Math.round(Number(row.amount) || 0));
        if (amt > 0) {
          paymentInfo.push({
            method: row.method,
            amount: amt,
            account_id: accountMap[row.method],
            transaction_ref: transactionRef.trim() || undefined,
          });
        }
      });
    } else if (dueAmount > 0) {
      paymentInfo.push({
        method: paymentMethod,
        amount: Math.round(dueAmount),
        account_id: accountMap[paymentMethod],
        transaction_ref: transactionRef.trim() || undefined,
      });
    }
    return paymentInfo;
  };

  const handleSaveOrSendDraft = async (targetStatus: 'draft' | 'sent') => {
    if (cart.length === 0) {
      showToast('Add items first');
      return;
    }
    const phoneErr = getBdPhoneValidationError(customerPhone, { required: false });
    if (phoneErr) {
      setPhoneTouched(true);
      setErrorMsg(phoneErr);
      return;
    }
    if (!createWalkInDraft) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const normalizedPhone = customerPhone.trim() ? normalizeBdPhone(customerPhone) : '';
      const draft = await createWalkInDraft({
        status: targetStatus,
        customer_name: customerName.trim(),
        customer_phone: normalizedPhone,
        delivery_address: deliveryAddress.trim() || undefined,
        sale_type: wholesaleMode ? 'wholesale' : 'retail',
        order_discount_mode: orderDiscountMode,
        order_discount_value: orderDiscountValue,
        discount_amount: activeTotals.orderDisc,
        payment_method: paymentMethod,
        bank_account: bankAccount,
        split_rows:
          paymentMethod === 'split'
            ? splitRows.map(r => ({ method: r.method, amount: Math.max(0, Math.round(Number(r.amount) || 0)) }))
            : undefined,
        transaction_ref: transactionRef.trim() || undefined,
        membership_apply_tier_discount: isActiveEnrolledMember && applyMemberDiscount,
        membership_points_to_redeem:
          isActiveEnrolledMember && redeemPointsInput > 0
            ? Math.trunc(redeemPointsInput)
            : undefined,
        testers: selectedTesters.length > 0 ? selectedTesters : undefined,
        items: cart.map(it => ({
          product_id: it.product.id,
          quantity: it.quantity,
          price_type: it.priceType,
          unit_price: it.unitPrice,
          discount_amount: it.discount,
        })),
      });
      clearNewSaleSession();
      showToast(
        `${draft.id}${targetStatus === 'sent' ? ' sent to counter.' : ' saved.'} Stock reserved for ${draft.hold_minutes} minutes.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save draft.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReopenDraft = async (draft: WalkInDraft) => {
    if (!reopenWalkInDraft) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const snap: WalkInDraft = await reopenWalkInDraft(draft.id);
      const nextCart: CartLine[] = [];
      for (const item of snap.items.filter(i => !i.removed)) {
        const prod = products.find(p => p.id === item.product_id);
        if (prod) {
          nextCart.push({
            product: prod,
            quantity: item.quantity,
            verifiedCount: Math.min(item.quantity, item.scanned_count || 0),
            priceType: item.price_type,
            unitPrice: item.unit_price,
            retailPrice: prod.selling_price || item.unit_price,
            wholesalePrice: wholesalePriceFor(prod),
            discount: item.discount_amount || 0,
          });
        }
      }
      updateCart(nextCart);
      setCustomerName(snap.customer_name || '');
      setCustomerPhone(snap.customer_phone || '');
      setDeliveryAddress(snap.delivery_address || '');
      setWholesaleMode(snap.sale_type === 'wholesale');
      setOrderDiscountMode(snap.order_discount_mode === 'percent' ? 'percent' : 'fixed');
      setOrderDiscountValue(snap.order_discount_value ?? snap.discount_amount ?? 0);
      setPaymentMethod(snap.payment_method || 'cash');
      if (snap.bank_account) setBankAccount(snap.bank_account);
      if (snap.split_rows && snap.split_rows.length >= 2) {
        setSplitRows(
          snap.split_rows.map((r, idx) => ({
            id: createLocalSplitId(idx),
            method: r.method,
            amount: String(r.amount || ''),
          }))
        );
      } else {
        setSplitRows(initialSplitRows());
      }
      setTransactionRef(snap.transaction_ref || '');
      setEnrollMembership(false);
      setMemberBirthdayMonth('');
      setApplyMemberDiscount(Boolean(snap.membership_apply_tier_discount));
      setRedeemPointsInput(snap.membership_points_to_redeem || 0);
      setSelectedTesters(
        (snap.testers || []).map(t => ({
          product_id: t.product_id,
          product_name: t.product_name,
          sku: t.sku,
          barcode: t.barcode,
          quantity: t.quantity,
          notes: t.notes,
        }))
      );
      setView('new');
    } catch (err: any) {
      showToast(err.message || 'Could not reopen draft.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenCounter = (draft: WalkInDraft) => {
    setErrorMsg('');
    setCounterDraftId(draft.id);
    setCounterDiscountMode(draft.order_discount_mode === 'percent' ? 'percent' : 'fixed');
    setCounterDiscountValue(draft.order_discount_value ?? draft.discount_amount ?? 0);
    setCounterApplyMemberDiscount(Boolean(draft.membership_apply_tier_discount));
    setCounterRedeemPoints(draft.membership_points_to_redeem || 0);
    setPaymentMethod(draft.payment_method || 'cash');
    if (draft.bank_account) setBankAccount(draft.bank_account);
    if (draft.split_rows && draft.split_rows.length >= 2) {
      setSplitRows(
        draft.split_rows.map((r, idx) => ({
          id: createLocalSplitId(idx),
          method: r.method,
          amount: r.amount ? String(r.amount) : '',
        }))
      );
    } else {
      setSplitRows(initialSplitRows());
    }
    setTransactionRef(draft.transaction_ref || '');
    setView('counter');
  };

  const handleCompleteSale = async () => {
    setErrorMsg('');
    if (view === 'new') {
      if (cart.length === 0) return;
      if (hasUnverifiedCartItems) {
        setErrorMsg(
          'Barcode verification is mandatory for every item. Scan all unverified units using the scanner or camera before completing the sale.'
        );
        return;
      }
      const phoneErr = getBdPhoneValidationError(customerPhone, { required: false });
      if (phoneErr) {
        setPhoneTouched(true);
        setErrorMsg(phoneErr);
        return;
      }
      if (paymentMethod === 'split' && splitSum !== roundedTotalDue) {
        setErrorMsg('Split amounts must add up to the total due.');
        return;
      }
      if (activeTotals.redeemValidationError) {
        setErrorMsg(activeTotals.redeemValidationError);
        return;
      }
      if (duplicateMatches.length > 0 && !duplicateAcknowledged) {
        setErrorMsg('Recent matching order found for this phone. Confirm below to proceed.');
        return;
      }
      if (!createOrder) return;
      setShowCompleteConfirmModal(true);
    } else if (view === 'counter' && counterDraft) {
      if (!allCounterOk) return;
      if (activeTotals.redeemValidationError) {
        setErrorMsg(activeTotals.redeemValidationError);
        return;
      }
      if (paymentMethod === 'split' && splitSum !== roundedTotalDue) {
        setErrorMsg('Split amounts must add up to the total due.');
        return;
      }
      if (!completeWalkInDraft) return;
      setShowCompleteConfirmModal(true);
    }
  };

  const executeConfirmedSale = async () => {
    if (isSubmitting) return;
    setErrorMsg('');
    if (view === 'new') {
      if (cart.length === 0 || hasUnverifiedCartItems || !createOrder) {
        setShowCompleteConfirmModal(false);
        return;
      }
      setIsSubmitting(true);
      try {
        const normalizedPhone = customerPhone.trim() ? normalizeBdPhone(customerPhone) : '';
        const order = await createOrder({
          customer_name: customerName.trim(),
          customer_phone: normalizedPhone,
          delivery_address: deliveryAddress.trim() || undefined,
          channel: 'walk-in',
          fulfillment_method: 'n_a_walk_in',
          sale_type: wholesaleMode ? 'wholesale' : 'retail',
          items: cart.map(it => ({
            product_id: it.product.id,
            quantity: it.quantity,
            unit_price: it.unitPrice,
            discount_amount: it.discount,
          })),
          testers: selectedTesters.length > 0 ? selectedTesters : undefined,
          delivery_charge: 0,
          discount_amount: activeTotals.orderDisc,
          enroll_membership: canEnrollInPos && enrollMembership ? true : undefined,
          birthday_month:
            canEnrollInPos && enrollMembership && memberBirthdayMonth
              ? Number(memberBirthdayMonth)
              : undefined,
          apply_member_discount:
            (isActiveEnrolledMember || (canEnrollInPos && enrollMembership)) && applyMemberDiscount
              ? true
              : undefined,
          redeem_points:
            isActiveEnrolledMember && activeTotals.pointsRedeemDisc > 0
              ? activeTotals.pointsRedeemDisc
              : undefined,
          payment_info: buildPaymentInfoPayload(roundedTotalDue),
        });
        setShowCompleteConfirmModal(false);
        clearNewSaleSession();
        setCompletedOrder(order);
        setShowPrintChoiceModal(true);
        showToast(`Sale completed (${order.invoice_number}).`);
      } catch (err: any) {
        setShowCompleteConfirmModal(false);
        setErrorMsg(err.message || 'Failed to complete sale.');
      } finally {
        setIsSubmitting(false);
      }
    } else if (view === 'counter' && counterDraft) {
      if (!allCounterOk || !completeWalkInDraft) {
        setShowCompleteConfirmModal(false);
        return;
      }
      setIsSubmitting(true);
      try {
        const result = await completeWalkInDraft(counterDraft.id, {
          payment_info: buildPaymentInfoPayload(roundedTotalDue),
          order_discount_mode: counterDiscountMode,
          order_discount_value: counterDiscountValue,
          discount_amount: activeTotals.orderDisc,
          membership_apply_tier_discount: Boolean(counterApplyMemberDiscount),
          membership_points_to_redeem:
            isActiveEnrolledMember && activeTotals.pointsRedeemDisc > 0
              ? activeTotals.pointsRedeemDisc
              : 0,
        });
        setShowCompleteConfirmModal(false);
        setCounterDraftId(null);
        setCounterDiscountMode('fixed');
        setCounterDiscountValue(0);
        setCounterApplyMemberDiscount(false);
        setCounterRedeemPoints(0);
        setView('drafts');
        setSplitRows(initialSplitRows());
        setPaymentMethod('cash');
        setTransactionRef('');
        setCompletedOrder(result.order);
        setShowPrintChoiceModal(true);
        showToast(`Sale completed from ${counterDraft.id}. Reservation released, stock deducted.`);
      } catch (err: any) {
        setShowCompleteConfirmModal(false);
        setErrorMsg(err.message || 'Failed to complete sale from draft.');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmRemoveLine = async () => {
    if (!removeLinePrompt || !counterRemoveWalkInDraftLine) return;
    setIsSubmitting(true);
    try {
      await counterRemoveWalkInDraftLine(
        removeLinePrompt.draftId,
        removeLinePrompt.productId,
        removeLineReason
      );
      setRemoveLinePrompt(null);
      showToast('Line removed and reservation released.');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove line.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const completeDisabled =
    isSubmitting ||
    Boolean(activeTotals.redeemValidationError) ||
    (view === 'new'
      ? cart.length === 0 ||
        hasUnverifiedCartItems ||
        isSplitMismatch ||
        (duplicateMatches.length > 0 && !duplicateAcknowledged)
      : view === 'counter'
      ? !allCounterOk || isSplitMismatch
      : true);

  const renderRightRail = (mode: 'new' | 'counter') => {
    const isReadOnly = mode === 'counter';
    const railName = isReadOnly ? counterDraft?.customer_name || '' : customerName;
    const railPhone = isReadOnly ? counterDraft?.customer_phone || '' : customerPhone;
    const railAddress = isReadOnly ? counterDraft?.delivery_address || '' : deliveryAddress;

    const railPhoneError =
      !isReadOnly && phoneTouched && railPhone.trim()
        ? getBdPhoneValidationError(railPhone, { required: false })
        : null;

    const railPhoneNote = (() => {
      const trimmed = railPhone.trim();
      if (!trimmed) return 'Blank = anonymous walk-in sale.';
      if (!isValidBdPhone(trimmed)) return '';
      if (isReadOnly) {
        const norm = normalizeBdPhone(trimmed);
        const found = nonAnonCustomers.find((c: any) => {
          const cNorm = normalizeBdPhone(c.phone || '');
          return cNorm && cNorm === norm;
        });
        if (found) {
          const lastDate = formatShortDate(found.last_order_date);
          return lastDate
            ? `Returning customer: ${found.order_count || 0} orders, last purchase ${lastDate}`
            : `Returning customer: ${found.order_count || 0} orders`;
        }
        return 'No existing customer match';
      }
      return phoneNoteText;
    })();

    const railDiscountMode = isReadOnly ? counterDiscountMode : orderDiscountMode;
    const railDiscountValue = isReadOnly ? counterDiscountValue : orderDiscountValue;

    const switchRailDiscountMode = (nextMode: OrderDiscountMode) => {
      setErrorMsg('');
      const setterMode = isReadOnly ? setCounterDiscountMode : setOrderDiscountMode;
      const setterVal = isReadOnly ? setCounterDiscountValue : setOrderDiscountValue;
      setterMode(nextMode);
      if (nextMode === 'percent' && railDiscountValue > 100) {
        setterVal(0);
      }
    };

    const updateRailDiscountValue = (raw: string) => {
      setErrorMsg('');
      const cleaned =
        railDiscountMode === 'percent'
          ? raw.replace(/[^0-9.]/g, '')
          : raw.replace(/[^0-9]/g, '');
      const num = cleaned === '' ? 0 : Number(cleaned);
      const valid = Number.isFinite(num) && num >= 0 ? num : 0;
      const bounded = railDiscountMode === 'percent' ? Math.min(100, valid) : valid;
      if (isReadOnly) setCounterDiscountValue(bounded);
      else setOrderDiscountValue(bounded);
    };

    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-[14px] flex flex-col gap-[14px] min-w-0 h-full">
        <div ref={!isReadOnly ? custBoxRef : undefined} className="relative">
          <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
            Customer name
          </label>
          <input
            type="text"
            placeholder="Optional"
            value={railName}
            readOnly={isReadOnly}
            onFocus={() => {
              if (!isReadOnly && matchingCustomers.length > 0) setShowCustSug(true);
            }}
            onChange={e => {
              if (isReadOnly) return;
              setCustomerName(e.target.value);
              setShowCustSug(true);
            }}
            className={`h-[44px] w-full border border-[var(--border)] rounded-lg px-3 py-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1 ${
              isReadOnly ? 'bg-[var(--surface-sunken)]' : 'bg-[var(--surface)]'
            }`}
          />
          {!isReadOnly && showCustSug && matchingCustomers.length > 0 && (
            <div className="absolute left-0 right-0 top-[70px] bg-[var(--surface)] border border-[var(--border)] rounded-lg shadow-lg z-10 max-h-[220px] overflow-auto">
              {matchingCustomers.map((c: any) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCustomerName(c.name || '');
                    setCustomerPhone(c.phone || '');
                    if (c.addresses?.[0]?.address_text) {
                      setDeliveryAddress(c.addresses[0].address_text);
                    }
                    setShowCustSug(false);
                  }}
                  className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 border-t first:border-t-0 border-[var(--border)] hover:bg-[var(--surface-sunken)] cursor-pointer"
                >
                  <span className="text-[13px] font-medium text-[var(--text)] truncate">
                    {c.name}
                  </span>
                  <span className="text-[12px] text-[var(--text-secondary)] tabular-nums shrink-0">
                    {c.phone}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
            Phone number
          </label>
          <input
            type="text"
            inputMode="text"
            placeholder="01XXXXXXXXX (blank = anonymous walk-in)"
            value={railPhone}
            readOnly={isReadOnly}
            onChange={e => {
              if (isReadOnly) return;
              const nextVal = e.target.value;
              setCustomerPhone(nextVal);
              if (!nextVal.trim() || isValidBdPhone(nextVal)) {
                setPhoneTouched(false);
              }
              setApplyMemberDiscount(false);
              setRedeemPointsInput(0);
              setEnrollMembership(false);
              if (errorMsg) setErrorMsg('');
            }}
            onBlur={() => {
              if (isReadOnly) return;
              setPhoneTouched(true);
              if (isValidBdPhone(railPhone)) {
                const norm = normalizeBdPhone(railPhone);
                if (norm && norm !== railPhone) {
                  setCustomerPhone(norm);
                }
              }
            }}
            className={`h-[44px] w-full border rounded-lg px-3 py-0 text-[14px] text-[var(--text)] tabular-nums placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1 ${
              railPhoneError ? 'border-[var(--status-red)]' : 'border-[var(--border)]'
            } ${isReadOnly ? 'bg-[var(--surface-sunken)]' : 'bg-[var(--surface)]'}`}
          />
          {railPhoneError ? (
            <div className="text-[12px] text-[var(--status-red)] mt-1 min-h-[16px]">
              {railPhoneError}
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)] mt-1 min-h-[16px]">
              {railPhoneNote}
            </div>
          )}
        </div>

        {membershipEnabled && !activeIsWholesale && (isActiveEnrolledMember || canEnrollInPos) && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Award className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="text-[12px] font-semibold text-[var(--text)] truncate">
                  Mirage Scent Club
                </span>
              </div>
              {isActiveEnrolledMember && activeMemberCustomer && (
                <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                  {effectiveMemberTier} · {activeMemberCustomer.membership_number}
                </span>
              )}
            </div>

            {isActiveEnrolledMember && activeMemberCustomer ? (
              <>
                <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] tabular-nums">
                  <span>Available points</span>
                  <span className="font-semibold text-[var(--text)]">
                    {(activeMemberCustomer.membership_points || 0).toLocaleString()} pts ({formatCurrency(activeMemberCustomer.membership_points || 0)})
                  </span>
                </div>

                {activeMemberCustomer.membership_birthday_month === new Date().getMonth() + 1 && membershipSettings && (
                  <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-1">
                    Birthday month perk eligible: up to {formatCurrency(
                      effectiveMemberTier === 'platinum'
                        ? membershipSettings.platinum_birthday_voucher
                        : effectiveMemberTier === 'gold'
                        ? membershipSettings.gold_birthday_voucher
                        : membershipSettings.silver_birthday_voucher
                    )} gift voucher.
                  </div>
                )}

                {membershipSettings &&
                  (effectiveMemberTier === 'gold' || effectiveMemberTier === 'platinum') && (
                    <label className="flex items-center justify-between gap-2 text-[12px] text-[var(--text)] cursor-pointer select-none pt-0.5">
                      <span className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={isReadOnly ? counterApplyMemberDiscount : applyMemberDiscount}
                          onChange={e => {
                            setErrorMsg('');
                            if (isReadOnly) setCounterApplyMemberDiscount(e.target.checked);
                            else setApplyMemberDiscount(e.target.checked);
                          }}
                          className="rounded border-[var(--border)] accent-[var(--accent)]"
                        />
                        <span>
                          Apply {effectiveMemberTier === 'platinum' ? `Platinum ${membershipSettings.platinum_discount_percent}%` : `Gold ${membershipSettings.gold_discount_percent}%`} discount
                        </span>
                      </span>
                      {activeTotals.memberDisc > 0 && (
                        <span className="font-semibold text-emerald-600 tabular-nums">
                          −{formatCurrency(activeTotals.memberDisc)}
                        </span>
                      )}
                    </label>
                  )}

                {membershipSettings && activeTotals.availableMemberPoints >= membershipSettings.min_redeem_points && (
                  <div className="pt-1 border-t border-[var(--border)] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Redeem pts (1 pt = ৳1)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          const maxPts = activeTotals.maxRedeemablePoints;
                          if (isReadOnly) setCounterRedeemPoints(maxPts);
                          else setRedeemPointsInput(maxPts);
                        }}
                        disabled={activeTotals.maxRedeemablePoints < membershipSettings.min_redeem_points}
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline disabled:opacity-40 cursor-pointer"
                      >
                        Use max ({activeTotals.maxRedeemablePoints})
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={activeTotals.maxRedeemablePoints}
                      aria-label="Redeem membership points"
                      value={(isReadOnly ? counterRedeemPoints : redeemPointsInput) || ''}
                      placeholder={`Min ${membershipSettings.min_redeem_points} pts`}
                      onChange={e => {
                        setErrorMsg('');
                        const val = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                        if (isReadOnly) setCounterRedeemPoints(val);
                        else setRedeemPointsInput(val);
                      }}
                      className="h-[36px] w-full border border-[var(--border)] rounded-lg px-2.5 text-[13px] bg-[var(--surface)] text-[var(--text)] tabular-nums"
                    />
                    {activeTotals.redeemValidationError && (
                      <div className="text-[11px] text-[var(--status-red)]">
                        {activeTotals.redeemValidationError}
                      </div>
                    )}
                  </div>
                )}

                {activeTotals.estimatedEarnPoints > 0 && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                    Estimated earn: +{activeTotals.estimatedEarnPoints} pts
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[12px] text-[var(--text)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enrollMembership}
                    onChange={e => setEnrollMembership(e.target.checked)}
                    className="rounded border-[var(--border)] accent-[var(--accent)]"
                  />
                  <span>Enroll in Mirage Scent Club (Free)</span>
                </label>
                {enrollMembership && (
                  <div className="space-y-1.5 pl-5">
                    <select
                      aria-label="Member birthday month"
                      value={memberBirthdayMonth}
                      onChange={e => setMemberBirthdayMonth(e.target.value)}
                      className="h-[34px] w-full border border-[var(--border)] rounded-lg px-2 text-[12px] bg-[var(--surface)] text-[var(--text)]"
                    >
                      <option value="">Birthday month (optional)</option>
                      {[
                        'January',
                        'February',
                        'March',
                        'April',
                        'May',
                        'June',
                        'July',
                        'August',
                        'September',
                        'October',
                        'November',
                        'December',
                      ].map((m, idx) => (
                        <option key={m} value={String(idx + 1)}>
                          {m}
                        </option>
                      ))}
                    </select>
                    {activeTotals.estimatedEarnPoints > 0 && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                        First-sale earn: +{activeTotals.estimatedEarnPoints} pts ({effectiveMemberTier})
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <details open={Boolean(railAddress)}>
          <summary className="min-h-[44px] flex items-center cursor-pointer text-[var(--text-secondary)] text-[13px] select-none">
            Add address (optional)
          </summary>
          <input
            type="text"
            placeholder="House, road, area"
            value={railAddress}
            readOnly={isReadOnly}
            onChange={e => {
              if (isReadOnly) return;
              setDeliveryAddress(e.target.value);
            }}
            className={`h-[44px] w-full border border-[var(--border)] rounded-lg px-3 py-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1 ${
              isReadOnly ? 'bg-[var(--surface-sunken)]' : 'bg-[var(--surface)]'
            }`}
          />
        </details>

        <div>
          <span className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
            Payment method
          </span>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {PAYMENT_OPTIONS.map(opt => {
              const active = paymentMethod === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setPaymentMethod(opt.value);
                  }}
                  className={`h-[38px] sm:h-[44px] px-1.5 border rounded-lg text-[13px] sm:text-[14px] font-medium cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1 ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {paymentMethod === 'bank' && (
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                type="button"
                onClick={() => setBankAccount('acc_bank')}
                className={`h-[40px] px-2 border rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
                  bankAccount === 'acc_bank'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                Business Bank
              </button>
              <button
                type="button"
                onClick={() => setBankAccount('acc_bank_personal')}
                className={`h-[40px] px-2 border rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
                  bankAccount === 'acc_bank_personal'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                Personal Bank
              </button>
            </div>
          )}

          {paymentMethod === 'split' && (
            <div>
              <div className="grid gap-2 mt-2">
                {splitRows.map((row, idx) => (
                  <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] gap-1.5 sm:gap-2">
                    <select
                      aria-label={`Split method ${idx + 1}`}
                      value={row.method}
                      onChange={e => {
                        const val = e.target.value as SplitMethod;
                        setSplitRows(prev =>
                          prev.map((r, i) => (i === idx ? { ...r, method: val } : r))
                        );
                      }}
                      className="min-w-0 h-[38px] sm:h-[40px] w-full border border-[var(--border)] rounded-lg px-2 bg-[var(--surface)] text-[var(--text)] text-[13px] sm:text-[14px] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1"
                    >
                      {SPLIT_METHOD_OPTIONS.map(m => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`Split amount ${idx + 1}`}
                      placeholder="Amount"
                      value={row.amount}
                      onChange={e => {
                        const cleaned = e.target.value.replace(/[^0-9]/g, '');
                        setSplitRows(prev =>
                          prev.map((r, i) => (i === idx ? { ...r, amount: cleaned } : r))
                        );
                      }}
                      className="min-w-0 h-[38px] sm:h-[40px] w-full border border-[var(--border)] rounded-lg px-2.5 py-0 bg-[var(--surface)] text-[var(--text)] text-[13px] sm:text-[14px] tabular-nums placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1"
                    />
                    <button
                      type="button"
                      aria-label="Remove payment row"
                      disabled={splitRows.length <= 2}
                      onClick={() =>
                        setSplitRows(prev => prev.filter((_, i) => i !== idx))
                      }
                      className="w-[36px] h-[38px] sm:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg cursor-pointer text-[var(--text-secondary)] hover:text-[var(--status-red)] disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed shrink-0"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={splitRows.length >= 5}
                onClick={() =>
                  setSplitRows(prev => {
                    const used = new Set(prev.map(r => r.method));
                    const nextMethod =
                      SPLIT_METHOD_OPTIONS.find(o => !used.has(o.value))?.value || 'cash';
                    return [...prev, { id: createLocalSplitId(prev.length), method: nextMethod, amount: '' }];
                  })
                }
                className="mt-2 h-[36px] px-2.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
              >
                + Add payment
              </button>
              <div
                className="text-[12px] mt-1 min-h-[16px] tabular-nums"
                style={{
                  color: splitRemaining === 0 ? 'var(--text-muted)' : 'var(--status-amber)',
                }}
              >
                {splitRemaining === 0 ? 'Fully paid' : `Remaining ${formatCurrency(splitRemaining)}`}
              </div>
            </div>
          )}

          {paymentMethod !== 'cash' && paymentMethod !== 'split' && (
            <input
              type="text"
              placeholder="Transaction Ref ID (optional)"
              value={transactionRef}
              onChange={e => setTransactionRef(e.target.value)}
              className="mt-2 h-[40px] w-full border border-[var(--border)] rounded-lg px-3 py-0 bg-[var(--surface)] text-[var(--text)] text-[14px] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1"
            />
          )}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Overall discount
            </span>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex">
                <button
                  type="button"
                  aria-label="Fixed overall discount"
                  aria-pressed={railDiscountMode === 'fixed'}
                  onClick={() => switchRailDiscountMode('fixed')}
                  className={`w-[34px] sm:w-[36px] h-[36px] border border-[var(--border)] rounded-l-lg text-[13px] font-medium cursor-pointer transition-colors ${
                    railDiscountMode === 'fixed'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  ৳
                </button>
                <button
                  type="button"
                  aria-label="Percentage overall discount"
                  aria-pressed={railDiscountMode === 'percent'}
                  onClick={() => switchRailDiscountMode('percent')}
                  className={`w-[34px] sm:w-[36px] h-[36px] border border-l-0 border-[var(--border)] rounded-r-lg text-[13px] font-medium cursor-pointer transition-colors ${
                    railDiscountMode === 'percent'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  %
                </button>
              </div>
              <input
                type="text"
                inputMode={railDiscountMode === 'percent' ? 'decimal' : 'numeric'}
                aria-label="Overall discount"
                placeholder="0"
                value={railDiscountValue === 0 ? '0' : String(railDiscountValue)}
                onChange={e => updateRailDiscountValue(e.target.value)}
                className="w-[76px] sm:w-[88px] h-[36px] border border-[var(--border)] rounded-lg px-2 py-0 text-right tabular-nums text-[14px] bg-[var(--surface)] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1"
              />
            </div>
          </div>
          <div className="flex justify-between py-[3px] text-[14px] text-[var(--text)]">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatCurrency(activeTotals.gross)}</span>
          </div>
          {activeTotals.memberDisc > 0 && (
            <div className="flex justify-between py-[3px] text-[13px] text-emerald-700 dark:text-emerald-400">
              <span>Member discount ({activeTotals.tierDiscountPercent}%)</span>
              <span className="tabular-nums">−{formatCurrency(activeTotals.memberDisc)}</span>
            </div>
          )}
          {activeTotals.pointsRedeemDisc > 0 && (
            <div className="flex justify-between py-[3px] text-[13px] text-emerald-700 dark:text-emerald-400">
              <span>Points redeemed ({activeTotals.pointsRedeemDisc} pts)</span>
              <span className="tabular-nums">−{formatCurrency(activeTotals.pointsRedeemDisc)}</span>
            </div>
          )}
          <div className="flex justify-between py-[3px] text-[14px] text-[var(--text)]">
            <span>Discount</span>
            <span className="tabular-nums">−{formatCurrency(activeTotals.disc)}</span>
          </div>
          <div className="flex justify-between text-[18px] font-bold border-t border-[var(--border)] mt-1.5 pt-2.5 text-[var(--text)]">
            <span>Total due</span>
            <span className="tabular-nums">{formatCurrency(activeTotals.totalDue)}</span>
          </div>
        </div>

        {!isReadOnly && duplicateMatches.length > 0 && (
          <div className="p-2.5 rounded-lg border border-[color-mix(in_srgb,var(--status-amber)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-amber)_10%,var(--surface))] space-y-1.5 text-[11px]">
            <div className="flex items-start gap-1.5 font-semibold text-[var(--status-amber)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {duplicateMatches.length} recent order{duplicateMatches.length > 1 ? 's' : ''} for this phone (
                {duplicateMatches[0].invoice_number} · {formatCurrency(duplicateMatches[0].total)})
              </span>
            </div>
            <label className="flex items-center gap-2 text-[11px] font-medium text-[var(--text)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={duplicateAcknowledged}
                onChange={e => setDuplicateAcknowledged(e.target.checked)}
                className="rounded border-[var(--border)] accent-[var(--accent)]"
              />
              <span>Proceed anyway — create separate sale</span>
            </label>
          </div>
        )}

        <div className="text-[12px] min-h-[16px] text-[var(--status-red)]" role={errorMsg || isSplitMismatch ? 'alert' : undefined}>
          {isSplitMismatch ? 'Split amounts must add up to the total due.' : errorMsg}
        </div>

        <button
          type="button"
          onClick={handleCompleteSale}
          disabled={completeDisabled}
          className="hidden min-[901px]:block w-full h-[48px] px-3.5 border rounded-lg text-[15px] font-semibold cursor-pointer bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)] disabled:border-[var(--border)] disabled:cursor-not-allowed transition-colors tabular-nums"
        >
          Complete sale ({formatCurrency(activeTotals.totalDue)})
        </button>

        {mode === 'new' ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSaveOrSendDraft('draft')}
              className="h-[44px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)]"
            >
              Save as draft
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSaveOrSendDraft('sent')}
              className="h-[44px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)]"
            >
              Send to counter
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setView('drafts');
              setCounterDraftId(null);
              setErrorMsg('');
            }}
            className="w-full h-[44px] px-3.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)]"
          >
            Return to salesman
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid="walkin-pos-root"
      data-pos-workspace-mode={isPosWorkspaceMode ? 'true' : 'false'}
      className={`${
        isPosWorkspaceMode ? 'w-full max-w-none' : 'max-w-[1280px] mx-auto'
      } overflow-x-hidden px-2.5 sm:px-3 pt-2.5 sm:pt-3 pb-[calc(9.5rem+env(safe-area-inset-bottom))] min-[901px]:p-4 text-[14px] leading-[1.45] text-[var(--text)]`}
      style={{ fontFamily: 'var(--font-sans)' }}
    >
      {/* Top Bar (.bar) */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap mb-2.5 sm:mb-3">
        <h1 className="text-[16px] sm:text-[18px] font-semibold m-0 text-[var(--text)]">
          Walk-in Order POS
        </h1>
        <span
          className={`w-[10px] h-[10px] rounded-full inline-block shrink-0 ${
            scannerListening ? 'bg-[var(--green)]' : 'bg-[var(--text-muted)]'
          }`}
          aria-label={
            scannerListening
              ? 'Scanner listening'
              : 'Scanner paused: click anywhere on the page'
          }
          title={
            scannerListening
              ? 'Scanner listening'
              : 'Scanner paused: click anywhere on the page'
          }
        />
        <span className="flex-1 min-w-[8px]" />
        <button
          type="button"
          onClick={() => {
            if (wholesaleMode) {
              setSaleMode(false);
            } else {
              setConfirmWholesale(true);
            }
          }}
          className={`h-[36px] sm:h-[42px] px-2.5 sm:px-3.5 border rounded-lg text-[12px] sm:text-[14px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
            wholesaleMode
              ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
          }`}
        >
          Wholesale
        </button>
        <button
          type="button"
          onClick={() => {
            if (cart.length === 0) {
              showToast('Add items first');
              return;
            }
            setShowInvoiceModal(true);
          }}
          className="h-[36px] sm:h-[42px] px-2.5 sm:px-3.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[12px] sm:text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] transition-colors whitespace-nowrap"
        >
          Invoice Preview
        </button>
        <button
          type="button"
          onClick={() => setActivePath('/accounting/daily-closing?tab=closing')}
          className="h-[36px] sm:h-[42px] px-2.5 sm:px-3.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[12px] sm:text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] transition-colors whitespace-nowrap"
        >
          {unclosedCashierDays.length > 0 ? 'Closing Due' : 'Closing'}
        </button>
      </div>

      {/* Tabs (.tabs) */}
      <div className="flex gap-2 mb-2.5 sm:mb-3">
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            setShowCompleteConfirmModal(false);
            setView('new');
          }}
          className={`h-[38px] sm:h-[42px] px-3 sm:px-3.5 border rounded-lg text-[13px] sm:text-[14px] font-medium cursor-pointer transition-colors ${
            view === 'new'
              ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
          }`}
        >
          New sale
        </button>
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            setShowCompleteConfirmModal(false);
            setView('drafts');
          }}
          className={`h-[38px] sm:h-[42px] px-3 sm:px-3.5 border rounded-lg text-[13px] sm:text-[14px] font-medium cursor-pointer transition-colors tabular-nums ${
            view === 'drafts'
              ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
          }`}
        >
          Pending Sales ({liveDrafts.length})
        </button>
      </div>

      {/* VIEW 1: NEW SALE */}
      {view === 'new' && (
        <div className="grid grid-cols-1 min-[901px]:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_390px] gap-3 sm:gap-4 items-stretch">
          <div className="@container min-w-0 overflow-hidden bg-[var(--surface)] border border-[var(--border)] rounded-xl p-2.5 sm:p-[14px] h-full flex flex-col">
            <div className="flex gap-2 flex-wrap mb-2.5 sm:mb-3">
              <div ref={searchBoxRef} className="flex-[1_1_100%] sm:flex-[1_1_220px] min-w-0 relative">
                <input
                  type="text"
                  placeholder="Search product name, brand or SKU"
                  autoComplete="off"
                  value={searchQuery}
                  onFocus={() => {
                    if (searchQuery.trim()) setShowProductSug(true);
                  }}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    setShowProductSug(Boolean(e.target.value.trim()));
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const exactOrFirst =
                        findProductByBarcodeOrSku(products, searchQuery) || matchingProducts[0];
                      if (exactOrFirst) {
                        e.preventDefault();
                        addProductToCart(exactOrFirst);
                        setSearchQuery('');
                        setShowProductSug(false);
                      }
                    }
                  }}
                  className="h-[40px] sm:h-[44px] w-full border border-[var(--border)] rounded-lg px-3 py-0 bg-[var(--surface)] text-[var(--text)] text-[14px] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent-secondary)] focus-visible:outline-offset-1"
                />
                {showProductSug && searchQuery.trim() !== '' && (
                  <div className="sug absolute left-0 right-0 top-[44px] sm:top-[48px] bg-[var(--surface)] border border-[var(--border)] rounded-lg shadow-lg z-10 max-h-[260px] overflow-auto">
                    {matchingProducts.length > 0 ? (
                      matchingProducts.map(p => (
                        <div
                          key={p.id}
                          onClick={() => {
                            addProductToCart(p);
                            setSearchQuery('');
                            setShowProductSug(false);
                          }}
                          className="px-3 py-2 flex justify-between items-center gap-2 cursor-pointer border-t first:border-t-0 border-[var(--border)] hover:bg-[var(--surface-sunken)]"
                        >
                          <span className="text-[13px] sm:text-[14px] text-[var(--text)] truncate min-w-0">{p.display_name}</span>
                          <span className="text-[12px] sm:text-[13px] text-[var(--text-secondary)] tabular-nums shrink-0">
                            {p.sku} · {productAvailableQty(p)} available
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="px-3 py-2.5 text-[var(--text-secondary)]">No product found</div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                title="Add free tester to order"
                onClick={() => setIsTesterModalOpen(true)}
                className="flex-1 sm:flex-none h-[40px] sm:h-[44px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] sm:text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] transition-colors tabular-nums shrink-0 flex items-center justify-center"
              >
                {totalTesterCount > 0 ? `Tester (${totalTesterCount})` : 'Tester'}
              </button>

              <button
                type="button"
                title="Scan barcode continuously using phone camera"
                onClick={() => setIsCameraScannerOpen(true)}
                className="flex-1 sm:flex-none h-[40px] sm:h-[44px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] sm:text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] transition-colors flex items-center justify-center gap-1.5 shrink-0"
              >
                <Camera className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                <span>Scan with Camera</span>
              </button>
            </div>

            {cart.length === 0 && selectedTesters.length === 0 ? (
              <div className="text-center text-[var(--text-secondary)] py-10 sm:py-12 text-[13px] sm:text-[14px]">
                Order list is empty. Search above or scan a product barcode to add items.
              </div>
            ) : (
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 pb-1.5 mb-1 border-b border-[var(--border)]">
                  <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {cart.reduce((s, it) => s + it.quantity, 0)} item
                    {cart.reduce((s, it) => s + it.quantity, 0) === 1 ? '' : 's'} in order
                  </span>
                  <button
                    type="button"
                    onClick={handleClearCartItems}
                    className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--status-red)] cursor-pointer"
                  >
                    Clear cart
                  </button>
                </div>

                <div className="hidden @[580px]:grid @[580px]:grid-cols-[minmax(120px,1.7fr)_96px_minmax(76px,0.9fr)_minmax(76px,0.85fr)_minmax(76px,0.85fr)_36px] gap-2 items-center text-[12px] text-[var(--text-secondary)] py-2 border-b border-[var(--border)]">
                  <span className="min-w-0">Item</span>
                  <span>Qty</span>
                  <span>Price</span>
                  <span>Discount (৳)</span>
                  <span className="text-right">Total</span>
                  <span />
                </div>

                <div className="max-h-[360px] overflow-y-auto overflow-x-hidden pr-0.5 space-y-1">
                  {cart.map((item, idx) => {
                    const lineTotal = item.unitPrice * item.quantity - item.discount;
                    const avail = productAvailableQty(item.product);
                    const isNewlyAdded = lastAddedProductId === item.product.id;
                    const needsBarcode = requiresBarcodeVerification(item.product);
                    const verifiedCount = Math.min(item.quantity, item.verifiedCount ?? 0);
                    const isLineVerified = !needsBarcode || verifiedCount >= item.quantity;
                    return (
                      <div
                        key={item.product.id}
                        ref={el => {
                          if (el) cartItemRowRefs.current.set(item.product.id, el);
                          else cartItemRowRefs.current.delete(item.product.id);
                        }}
                        className={`grid grid-cols-2 @[580px]:grid-cols-[minmax(120px,1.7fr)_96px_minmax(76px,0.9fr)_minmax(76px,0.85fr)_minmax(76px,0.85fr)_36px] [grid-template-areas:'n_n'_'q_p'_'d_t'] @[580px]:[grid-template-areas:none] gap-1.5 sm:gap-2 items-center py-2 px-1.5 sm:px-2 border-b border-[var(--border)] relative transition-colors duration-300 ${
                          isNewlyAdded
                            ? 'bg-[var(--accent)]/[0.08] ring-1 ring-[var(--accent)]/30 rounded-lg'
                            : !isLineVerified
                            ? 'bg-amber-500/[0.06] border-l-2 border-l-amber-500 rounded-r-lg'
                            : ''
                        }`}
                      >
                        <div className="[grid-area:n] @[580px]:[grid-area:auto] pr-10 @[580px]:pr-0 min-w-0">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <b className="font-semibold text-[var(--text)] break-words min-w-0 text-[13px] sm:text-[14px]">
                              {item.product.display_name}
                            </b>
                            {needsBarcode && (
                              isLineVerified ? (
                                <span
                                  data-testid={`pos-line-verified-${item.product.id}`}
                                  title={`Barcode verified (${verifiedCount}/${item.quantity})`}
                                  aria-label={`Barcode verified (${verifiedCount}/${item.quantity})`}
                                  className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {item.quantity > 1 && (
                                    <span className="text-[11px] font-medium tabular-nums">
                                      {verifiedCount}/{item.quantity}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span
                                  data-testid={`pos-line-unverified-${item.product.id}`}
                                  title={`Scan barcode (${verifiedCount}/${item.quantity})`}
                                  aria-label={`Scan barcode (${verifiedCount}/${item.quantity})`}
                                  className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                                >
                                  <ScanBarcode className="w-3.5 h-3.5" />
                                  <span className="text-[11px] font-semibold tabular-nums">
                                    {verifiedCount}/{item.quantity}
                                  </span>
                                </span>
                              )
                            )}
                          </div>
                          <div className="text-[11px] sm:text-[12px] text-[var(--text-secondary)] tabular-nums">
                            SKU: {item.product.sku} · {avail} available
                          </div>
                        </div>

                        <div className="[grid-area:q] @[580px]:[grid-area:auto] min-w-0">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => updateCartQty(idx, -1)}
                              aria-label={`Decrease quantity for ${item.product.display_name}`}
                              className="w-8 h-[38px] @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg text-[14px] cursor-pointer shrink-0"
                            >
                              −
                            </button>
                            <span className="min-w-[22px] text-center tabular-nums text-[13px] sm:text-[14px]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(idx, 1)}
                              aria-label={`Increase quantity for ${item.product.display_name}`}
                              className="w-8 h-[38px] @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg text-[14px] cursor-pointer shrink-0"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="[grid-area:p] @[580px]:[grid-area:auto] min-w-0">
                          <span className="@[580px]:hidden block text-[10px] font-medium text-[var(--text-secondary)] mb-0.5">
                            Price (৳)
                          </span>
                          {wholesaleMode && (
                            <div className="flex mb-1">
                              <button
                                type="button"
                                onClick={() => setCartLineMode(idx, 'R')}
                                className={`flex-1 h-[36px] @[580px]:h-[34px] border border-[var(--border)] rounded-l-lg text-[13px] cursor-pointer ${
                                  item.priceType === 'retail'
                                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                                    : 'bg-[var(--surface)] text-[var(--text)]'
                                }`}
                              >
                                R
                              </button>
                              <button
                                type="button"
                                onClick={() => setCartLineMode(idx, 'W')}
                                className={`flex-1 h-[36px] @[580px]:h-[34px] border border-l-0 border-[var(--border)] rounded-r-lg text-[13px] cursor-pointer ${
                                  item.priceType === 'wholesale'
                                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)]'
                                    : 'bg-[var(--surface)] text-[var(--text)]'
                                }`}
                              >
                                W
                              </button>
                            </div>
                          )}
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Price for ${item.product.display_name}`}
                            value={String(item.unitPrice)}
                            onChange={e => {
                              const cleaned = e.target.value.replace(/[^0-9]/g, '');
                              setCartLinePrice(idx, Number(cleaned || 0));
                            }}
                            className="min-w-0 w-full h-[38px] @[580px]:h-[40px] border border-[var(--border)] rounded-lg px-2 py-0 text-right tabular-nums bg-[var(--surface)] text-[var(--text)] text-[13px] sm:text-[14px]"
                          />
                        </div>

                        <div className="[grid-area:d] @[580px]:[grid-area:auto] min-w-0">
                          <span className="@[580px]:hidden block text-[10px] font-medium text-[var(--text-secondary)] mb-0.5">
                            Discount (৳)
                          </span>
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Discount for ${item.product.display_name}`}
                            value={String(item.discount)}
                            onChange={e => {
                              const cleaned = e.target.value.replace(/[^0-9]/g, '');
                              setCartLineDiscount(idx, Number(cleaned || 0));
                            }}
                            className="min-w-0 w-full h-[38px] @[580px]:h-[40px] border border-[var(--border)] rounded-lg px-2 py-0 text-right tabular-nums bg-[var(--surface)] text-[var(--text)] text-[13px] sm:text-[14px]"
                          />
                        </div>

                        <div className="[grid-area:t] @[580px]:[grid-area:auto] min-w-0 self-end @[580px]:self-center text-right font-semibold tabular-nums text-[var(--text)] whitespace-nowrap pb-1 @[580px]:pb-0 text-[13px] sm:text-[14px]">
                          <span className="@[580px]:hidden block text-[10px] font-normal text-[var(--text-secondary)]">
                            Line total
                          </span>
                          {formatCurrency(lineTotal)}
                        </div>

                        <button
                          type="button"
                          aria-label="Remove"
                          onClick={() => updateCart(prev => prev.filter((_, i) => i !== idx))}
                          className="absolute right-1 top-2 @[580px]:static w-8 h-[34px] @[580px]:w-9 @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg cursor-pointer text-[var(--text-secondary)] hover:text-[var(--status-red)] justify-self-end"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}

                  {selectedTesters.map((tester, tIdx) => (
                    <div
                      key={`${tester.product_id}-${tIdx}`}
                      className="grid grid-cols-2 @[580px]:grid-cols-[minmax(120px,1.7fr)_96px_minmax(76px,0.9fr)_minmax(76px,0.85fr)_minmax(76px,0.85fr)_36px] [grid-template-areas:'n_n'_'q_p'_'d_t'] @[580px]:[grid-template-areas:none] gap-1.5 sm:gap-2 items-center py-2 px-1.5 sm:px-2 border-b border-[var(--border)] relative"
                    >
                      <div className="[grid-area:n] @[580px]:[grid-area:auto] pr-10 @[580px]:pr-0 min-w-0">
                        <b className="font-semibold text-[var(--text)] text-[13px] sm:text-[14px] break-words">{tester.product_name}</b>{' '}
                        <span
                          className="text-[11px] sm:text-[12px] px-1.5 py-0.5 rounded-md inline-block"
                          style={{ background: 'var(--greenSoft)', color: 'var(--green)' }}
                        >
                          FREE TESTER
                        </span>
                        <div className="text-[11px] sm:text-[12px] text-[var(--text-secondary)] tabular-nums">
                          SKU: {tester.sku}
                        </div>
                      </div>

                      <div className="[grid-area:q] @[580px]:[grid-area:auto] min-w-0">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTesters(prev =>
                                prev
                                  .map((t, i) =>
                                    i === tIdx ? (t.quantity > 1 ? { ...t, quantity: t.quantity - 1 } : null) : t
                                  )
                                  .filter((t): t is SelectedTester => t !== null)
                              )
                            }
                            className="w-8 h-[38px] @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg text-[14px] cursor-pointer shrink-0"
                          >
                            −
                          </button>
                          <span className="min-w-[22px] text-center tabular-nums text-[13px] sm:text-[14px]">{tester.quantity}</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (totalTesterCount + 1 > maxTestersPerOrder) {
                                showToast(`Maximum ${maxTestersPerOrder} testers per order`);
                                return;
                              }
                              setSelectedTesters(prev =>
                                prev.map((t, i) => (i === tIdx ? { ...t, quantity: t.quantity + 1 } : t))
                              );
                            }}
                            className="w-8 h-[38px] @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg text-[14px] cursor-pointer shrink-0"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="[grid-area:p] @[580px]:[grid-area:auto] text-[13px] text-[var(--green)] font-medium text-right @[580px]:text-left">
                        Free (৳0)
                      </div>
                      <div className="hidden @[580px]:block [grid-area:d] @[580px]:[grid-area:auto] text-[var(--text-muted)] text-right">
                        —
                      </div>
                      <div className="hidden @[580px]:block [grid-area:t] @[580px]:[grid-area:auto] self-center text-right font-semibold tabular-nums text-[var(--green)] whitespace-nowrap">
                        Free (৳0)
                      </div>
                      <button
                        type="button"
                        aria-label="Remove tester"
                        onClick={() => setSelectedTesters(prev => prev.filter((_, i) => i !== tIdx))}
                        className="absolute right-1 top-2 @[580px]:static w-8 h-[34px] @[580px]:w-9 @[580px]:h-[40px] border border-[var(--border)] bg-[var(--surface)] rounded-lg cursor-pointer text-[var(--text-secondary)] hover:text-[var(--status-red)] justify-self-end"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {renderRightRail('new')}
        </div>
      )}

      {/* VIEW 2: PENDING SALES */}
      {view === 'drafts' && (
        <div className="grid gap-3">
          <div className="text-[13px] text-[var(--text-secondary)] px-1">
            Active negotiation drafts and counter queues across salespeople. Stock is temporarily reserved.
          </div>
          {visibleDrafts.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-[14px] text-center text-[var(--text-secondary)] py-12">
              No pending sales.
            </div>
          ) : (
            visibleDrafts.map(d => {
              const left = Math.round((Date.parse(d.expires_at) - nowTs) / 60000);
              const exp = d.status === 'expired' || left <= 0;
              const activeItems = d.items.filter(i => !i.removed);
              const totalUnits = activeItems.reduce((a, i) => a + i.quantity, 0);
              const afterItemDisc = activeItems.reduce(
                (a, i) => a + Math.max(0, i.unit_price * i.quantity - (i.discount_amount || 0)),
                0
              );
              const draftOrderDisc =
                d.order_discount_mode === 'percent'
                  ? Math.min(
                      afterItemDisc,
                      Math.round(afterItemDisc * (Math.min(100, Math.max(0, d.order_discount_value || 0)) / 100))
                    )
                  : Math.min(afterItemDisc, Math.max(0, Math.round(d.discount_amount ?? d.order_discount_value ?? 0)));
              const draftTotal = Math.max(0, afterItemDisc - draftOrderDisc);

              return (
                <div
                  key={d.id}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 grid grid-cols-1 min-[901px]:grid-cols-[1fr_auto] gap-3 items-center"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <b className="font-semibold text-[var(--text)] text-[15px] tabular-nums">{d.id}</b>
                      {exp ? (
                        <span
                          className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block font-medium"
                          style={{
                            background: 'color-mix(in srgb, var(--status-red) 12%, transparent)',
                            color: 'var(--status-red)',
                          }}
                        >
                          Expired (Stock Released)
                        </span>
                      ) : d.status === 'sent' ? (
                        <span
                          className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block font-medium"
                          style={{
                            background: 'color-mix(in srgb, var(--status-amber) 12%, transparent)',
                            color: 'var(--status-amber)',
                          }}
                        >
                          Waiting at Counter
                        </span>
                      ) : (
                        <span className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-medium">
                          Active Pending Draft
                        </span>
                      )}
                      <span className="text-[12px] text-[var(--text-secondary)] ml-auto tabular-nums">
                        Salesperson: <strong className="text-[var(--text)]">{d.created_by_name || 'Staff'}</strong>
                      </span>
                    </div>

                    <div className="text-[14px] font-medium text-[var(--text)]">
                      {d.customer_name ? `Customer: ${d.customer_name}` : 'Walk-in Customer'}
                      {d.customer_phone ? ` · ${d.customer_phone}` : ''}
                    </div>

                    <div className="text-[13px] text-[var(--text-secondary)] bg-[var(--surface-sunken)] p-2 rounded-lg space-y-1">
                      <div className="font-medium text-[var(--text)]">Products ({totalUnits} units total):</div>
                      <ul className="list-disc list-inside space-y-0.5 text-[12px]">
                        {activeItems.map((item, idx) => (
                          <li key={idx} className="truncate">
                            {item.product_name} × {item.quantity} ({formatCurrency(item.unit_price * item.quantity - (item.discount_amount || 0))})
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="text-[12px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                      <span>Total: <strong className="text-[var(--text)]">{formatCurrency(draftTotal)}</strong></span>
                      <span>Updated: {formatShortDate(d.updated_at || d.created_at)}</span>
                      <span style={{ color: left < 10 ? 'var(--status-red)' : 'inherit' }} className="font-medium">
                        {exp ? 'Expired' : `${left} min remaining`}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 flex-wrap justify-start min-[901px]:justify-end shrink-0">
                    {!exp && d.status === 'draft' && (
                      <>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleReopenDraft(d)}
                          className="min-h-[40px] px-3.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] shadow-sm"
                        >
                          Resume / Edit
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={async () => {
                            if (!sendWalkInDraftToCounter) return;
                            try {
                              await sendWalkInDraftToCounter(d.id);
                              showToast('Sent to counter.');
                            } catch (err: any) {
                              showToast(err.message || 'Failed to send');
                            }
                          }}
                          className="min-h-[40px] px-3.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] shadow-sm"
                        >
                          Send to counter
                        </button>
                      </>
                    )}
                    {!exp && d.status === 'sent' && (
                      <button
                        type="button"
                        onClick={() => handleOpenCounter(d)}
                        className="min-h-[40px] px-4 border border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)] rounded-lg text-[13px] font-semibold cursor-pointer shadow-sm"
                      >
                        Open at counter
                      </button>
                    )}
                    {!exp && !d.extended && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={async () => {
                          if (!extendWalkInDraft) return;
                          try {
                            await extendWalkInDraft(d.id);
                            showToast(`Hold extended by ${holdMinutes} minutes.`);
                          } catch (err: any) {
                            showToast(err.message || 'Failed to extend hold');
                          }
                        }}
                        className="min-h-[40px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] tabular-nums"
                      >
                        +{holdMinutes} min
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={async () => {
                        if (!cancelWalkInDraft) return;
                        try {
                          await cancelWalkInDraft(d.id);
                          showToast('Draft cancelled. Stock released.');
                        } catch (err: any) {
                          showToast(err.message || 'Failed to cancel draft');
                        }
                      }}
                      className="min-h-[40px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] text-[var(--status-red)]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VIEW 3: COUNTER VERIFICATION */}
      {view === 'counter' && counterDraft && (
        <div className="grid grid-cols-1 min-[901px]:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_390px] gap-4 items-stretch">
          <div className="min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-[14px] h-full flex flex-col">
            <div className="flex items-start justify-between gap-2 flex-wrap mb-2">
              <div>
                <b className="font-semibold text-[var(--text)]">
                  Counter verification · {counterDraft.id}
                </b>
                <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                  Scan each physical item. Payment unlocks only when every line is verified and no mismatch is left.
                </div>
              </div>
              <button
                type="button"
                title="Scan barcode continuously using phone camera"
                onClick={() => setIsCameraScannerOpen(true)}
                className="h-[38px] px-3 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] transition-colors flex items-center gap-1.5 shrink-0"
              >
                <Camera className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                <span>Scan with Camera</span>
              </button>
            </div>

            {counterDraft.items.map(line => {
              const prod = products.find(p => p.id === line.product_id);
              const allowsManual = Boolean(prod?.manual_verify_allowed || !prod?.barcode);
              const ok = isCounterLineOk(line);

              return (
                <div
                  key={line.product_id}
                  className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-3 border-b border-[var(--border)]"
                >
                  <div className="min-w-0">
                    <div>
                      <b className="font-semibold text-[var(--text)]">{line.product_name}</b> ×{' '}
                      <span className="tabular-nums">{line.quantity}</span>
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {allowsManual
                        ? 'No barcode, manual verification allowed (Owner-approved product)'
                        : `Scanned ${line.scanned_count} of ${line.quantity}`}
                    </div>
                  </div>

                  <div className="flex gap-1.5 items-center flex-wrap justify-start sm:justify-end">
                    {line.removed ? (
                      <span className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
                        Removed: {line.removal_reason || 'Customer declined'}
                      </span>
                    ) : line.verified_manually ? (
                      <span
                        className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block"
                        style={{ background: 'var(--greenSoft)', color: 'var(--green)' }}
                      >
                        Verified manually
                      </span>
                    ) : ok ? (
                      <span
                        className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block"
                        style={{ background: 'var(--greenSoft)', color: 'var(--green)' }}
                      >
                        Verified
                      </span>
                    ) : (
                      <span
                        className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block"
                        style={{
                          background: 'color-mix(in srgb, var(--status-amber) 12%, transparent)',
                          color: 'var(--status-amber)',
                        }}
                      >
                        Waiting for scan
                      </span>
                    )}

                    {!ok && allowsManual && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={async () => {
                          if (!counterScanWalkInDraft) return;
                          try {
                            await counterScanWalkInDraft(counterDraft.id, {
                              product_id: line.product_id,
                              manual_verify: true,
                            });
                          } catch (err: any) {
                            showToast(err.message || 'Manual verification failed');
                          }
                        }}
                        className="h-[36px] px-2.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)]"
                      >
                        Mark verified
                      </button>
                    )}

                    {!ok && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          setRemoveLineReason('Customer declined');
                          setRemoveLinePrompt({
                            draftId: counterDraft.id,
                            productId: line.product_id,
                            productName: line.product_name,
                          });
                        }}
                        className="h-[36px] px-2.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)]"
                      >
                        Remove line
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {counterDraft.mismatches.map(mm => (
              <div
                key={mm.id}
                className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-3 border-b border-[var(--border)]"
              >
                <div className="min-w-0">
                  <b className="font-semibold text-[var(--text)]">{mm.product_name}</b>
                  <div className="text-[12px] text-[var(--text-secondary)]">{mm.kind}</div>
                </div>
                <div className="flex gap-1.5 items-center flex-wrap justify-start sm:justify-end">
                  <span
                    className="text-[12px] px-2.5 py-[3px] rounded-lg inline-block"
                    style={{
                      background: 'color-mix(in srgb, var(--status-red) 12%, transparent)',
                      color: 'var(--status-red)',
                    }}
                  >
                    Mismatch
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      if (!counterAddWalkInDraftMismatch) return;
                      try {
                        await counterAddWalkInDraftMismatch(counterDraft.id, mm.id);
                      } catch (err: any) {
                        showToast(err.message || 'Could not add to draft');
                      }
                    }}
                    className="h-[36px] px-2.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)]"
                  >
                    Add to draft
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      if (!counterDismissWalkInDraftMismatch) return;
                      try {
                        await counterDismissWalkInDraftMismatch(counterDraft.id, mm.id);
                      } catch (err: any) {
                        showToast(err.message || 'Could not set aside mismatch');
                      }
                    }}
                    className="h-[36px] px-2.5 border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] rounded-lg text-[14px] font-medium cursor-pointer hover:bg-[var(--surface-hover)]"
                  >
                    Set aside
                  </button>
                </div>
              </div>
            ))}
          </div>

          {renderRightRail('counter')}
        </div>
      )}

      {/* Mobile Bottom Bar (.mbar): hidden above 900px and hidden in drafts view, placed directly above MobileBottomNav */}
      {view !== 'drafts' && (
        <div
          className="min-[901px]:hidden fixed left-0 right-0 bg-[var(--surface)] border-t border-[var(--border)] px-3 py-2.5 flex items-center gap-3 z-20"
          style={{
            bottom:
              mobileNavHeight > 0
                ? `${mobileNavHeight}px`
                : 'env(safe-area-inset-bottom)',
          }}
        >
          <div className="flex-1 font-bold text-[16px] tabular-nums text-[var(--text)]">
            Total {formatCurrency(activeTotals.totalDue)}
          </div>
          <button
            type="button"
            onClick={handleCompleteSale}
            disabled={completeDisabled}
            className="h-[44px] min-w-[150px] px-3.5 border rounded-lg text-[14px] font-medium cursor-pointer bg-[var(--accent)] text-[var(--accent-contrast)] border-[var(--accent)] disabled:bg-[var(--surface-sunken)] disabled:text-[var(--text-muted)] disabled:border-[var(--border)] disabled:cursor-not-allowed"
          >
            Complete sale
          </button>
        </div>
      )}

      {/* Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-[90px] bg-[var(--text)] text-[var(--surface)] px-4 py-2.5 rounded-lg text-[13px] z-30 max-w-[90vw]"
        >
          {toastMsg}
        </div>
      )}

      {/* Remove Line Reason Modal */}
      {removeLinePrompt && (
        <Modal
          isOpen={true}
          onClose={() => setRemoveLinePrompt(null)}
          title="Remove line from counter draft"
          size="sm"
        >
          <div className="space-y-4 p-2">
            <p className="text-[13px] text-[var(--text-secondary)]">
              Select why <b className="text-[var(--text)]">{removeLinePrompt.productName}</b> is being removed. Reserved stock will be released immediately.
            </p>
            <div className="space-y-2">
              {REMOVAL_REASONS.map(reason => (
                <label
                  key={reason}
                  className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] cursor-pointer text-[13px]"
                >
                  <input
                    type="radio"
                    name="removal-reason"
                    checked={removeLineReason === reason}
                    onChange={() => setRemoveLineReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemoveLinePrompt(null)}
                className="h-[36px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmRemoveLine}
                className="h-[36px] px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[13px] font-medium cursor-pointer disabled:opacity-50"
              >
                Confirm remove
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Enable Wholesale Confirm Modal */}
      {confirmWholesale && (
        <Modal
          isOpen={true}
          onClose={() => setConfirmWholesale(false)}
          title="Enable Wholesale Mode?"
          size="sm"
        >
          <div className="space-y-4 p-2">
            <p className="text-xs text-[var(--text-secondary)]">
              Switching to Wholesale will apply wholesale pricing rules to all items in the order list.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmWholesale(false)}
                className="px-3 py-1.5 rounded border text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleMode(true);
                  setConfirmWholesale(false);
                }}
                className="px-3 py-1.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
              >
                Enable Wholesale
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Tester Picker Modal */}
      <TesterPickerModal
        isOpen={isTesterModalOpen}
        onClose={() => setIsTesterModalOpen(false)}
        selectedTesters={selectedTesters}
        onChange={setSelectedTesters}
        maxTesters={maxTestersPerOrder}
      />

      {/* Invoice Preview Modal */}
      {showInvoiceModal && cart.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white text-black rounded-2xl shadow-2xl max-w-2xl w-full my-4 overflow-hidden border border-gray-200 flex flex-col max-h-[94vh] relative">
            {invoiceCaptureToast && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-lg flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>{invoiceCaptureToast}</span>
              </div>
            )}

            <div className="px-3 sm:px-4 py-2.5 bg-gray-900 text-white flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
              <div className="text-xs font-bold text-gray-200">Invoice Preview</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isCapturingInvoice}
                  onClick={async () => {
                    setIsCapturingInvoice(true);
                    const res = await copyInvoiceToClipboard('walkin-invoice-preview-doc');
                    setIsCapturingInvoice(false);
                    if (res.success) {
                      setInvoiceCaptureToast(res.message || 'Invoice screenshot copied!');
                      setTimeout(() => setInvoiceCaptureToast(null), 2500);
                    }
                  }}
                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold rounded-md flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3 h-3" />
                  <span>{isCapturingInvoice ? '...' : 'Copy Screenshot'}</span>
                </button>
                <button
                  type="button"
                  disabled={isCapturingInvoice}
                  onClick={async () => {
                    setIsCapturingInvoice(true);
                    const ok = await saveInvoiceAsImage(
                      'walkin-invoice-preview-doc',
                      `Mirage-Invoice-Preview-${Date.now()}.png`
                    );
                    setIsCapturingInvoice(false);
                    if (ok) {
                      setInvoiceCaptureToast('Invoice image downloaded!');
                      setTimeout(() => setInvoiceCaptureToast(null), 2500);
                    }
                  }}
                  className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold rounded-md flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Save Image</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tempOrder = {
                      id: 'draft',
                      order_number: 'DRAFT',
                      invoice_number: `DFT-${Date.now().toString().slice(-5)}`,
                      channel: 'walk-in',
                      customer_name: customerName.trim() || 'Walk-in Customer',
                      customer_phone: customerPhone.trim(),
                      items: cart.map((it, idx) => ({
                        id: `item-${idx}`,
                        order_id: 'draft',
                        product_id: it.product.id,
                        product_name: it.product.display_name,
                        sku: it.product.sku,
                        barcode: it.product.barcode || '',
                        quantity: it.quantity,
                        unit_price: it.unitPrice,
                        discount_amount: it.discount,
                        total_price: it.unitPrice * it.quantity - it.discount,
                      })),
                      testers: selectedTesters.length > 0 ? selectedTesters : undefined,
                      subtotal: activeTotals.gross,
                      discount_amount: activeTotals.disc,
                      delivery_charge: 0,
                      total: activeTotals.totalDue,
                      status: 'pending',
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    } as unknown as Order;
                    generateInvoicePdf(tempOrder, {
                      business_name: settings?.business_name || 'Mirage Perfumes',
                      business_phone: settings?.phone || '+880 1994 505 935',
                      business_address: settings?.address || 'Dhaka, Bangladesh',
                    });
                  }}
                  className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] font-semibold rounded-md flex items-center gap-1 cursor-pointer border border-gray-700"
                >
                  <Download className="w-3 h-3" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] font-semibold rounded-md flex items-center gap-1 cursor-pointer border border-gray-700"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="text-gray-400 hover:text-white p-1 rounded-md cursor-pointer ml-0.5"
                >
                  <span className="text-base leading-none font-bold">&times;</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-white p-5 sm:p-7">
              <div id="walkin-invoice-preview-doc" className="w-full bg-white space-y-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h1 className="text-2xl font-serif font-black text-black">MIRAGE</h1>
                    <p className="text-[12px] text-gray-700">Perfumes</p>
                  </div>
                  <div className="text-right font-serif italic font-black text-xl text-black">
                    Mirage Perfumes
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 text-[12px] pt-1">
                  <div>
                    <div className="font-bold text-gray-600">From</div>
                    <div className="font-bold text-black">{settings?.business_name || 'Mirage Perfumes'}</div>
                    <div className="text-gray-800">{settings?.address || 'Dhaka, Bangladesh'}</div>
                    <div className="text-gray-800">{settings?.phone || '+880 1994 505 935'}</div>
                  </div>
                  <div>
                    <div className="font-bold text-gray-600">Bill To</div>
                    <div className="font-bold text-black">{customerName || 'Walk-in Customer'}</div>
                    {customerPhone && <div className="text-gray-800 tabular-nums">{customerPhone}</div>}
                  </div>
                  <div>
                    <div className="font-bold text-gray-600">Date</div>
                    <div className="font-medium text-black">
                      {new Date().toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full min-w-[440px] text-left text-[12px] border-collapse">
                  <thead>
                    <tr className="bg-black text-white font-bold">
                      <th className="py-2 px-2.5 text-left">Item</th>
                      <th className="py-2 px-2.5 text-center w-14">Qty</th>
                      <th className="py-2 px-2.5 text-right w-24">Price</th>
                      <th className="py-2 px-2.5 text-right w-24">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cart.map((it, idx) => {
                      const lineTotal = it.unitPrice * it.quantity - it.discount;
                      return (
                        <tr key={idx} className="border-b border-gray-100">
                          <td className="py-2.5 px-2.5 font-medium text-gray-900">
                            {it.product.display_name}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-gray-800 tabular-nums">
                            {it.quantity}
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-gray-800 tabular-nums whitespace-nowrap">
                            {it.unitPrice.toLocaleString()} BDT
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-medium text-gray-900 tabular-nums whitespace-nowrap">
                            {lineTotal.toLocaleString()} BDT
                          </td>
                        </tr>
                      );
                    })}
                    {selectedTesters.map((tester, tIdx) => (
                      <tr key={`pt-${tIdx}`} className="border-b border-gray-100 bg-emerald-50/40">
                        <td className="py-2 px-2.5 font-medium text-gray-900">
                          {tester.product_name} (Free Tester)
                        </td>
                        <td className="py-2 px-2.5 text-center text-gray-800 tabular-nums">
                          {tester.quantity}
                        </td>
                        <td className="py-2 px-2.5 text-right text-emerald-700">Free (৳0)</td>
                        <td className="py-2 px-2.5 text-right font-medium text-emerald-700">0 BDT</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <div className="flex justify-end">
                  <div className="w-full sm:w-56 space-y-1 text-[12px] tabular-nums">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{activeTotals.gross.toLocaleString()} BDT</span>
                    </div>
                    {activeTotals.disc > 0 && (
                      <div className="flex justify-between">
                        <span>Discount</span>
                        <span>−{activeTotals.disc.toLocaleString()} BDT</span>
                      </div>
                    )}
                    <div className="flex justify-between pt-2 font-bold border-t-2 border-black">
                      <span>Total Due</span>
                      <span>{activeTotals.totalDue.toLocaleString()} BDT</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 bg-white border-t border-gray-200 flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowInvoiceModal(false);
                  handleCompleteSale();
                }}
                disabled={completeDisabled}
                className="w-full sm:w-auto px-6 py-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Confirm & Place Order ({formatCurrency(activeTotals.totalDue)})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Completed Sale Print Destination Choice */}
      {showPrintChoiceModal && completedOrder && (
        <Modal
          isOpen={true}
          onClose={() => {
            setShowPrintChoiceModal(false);
            setCompletedOrder(null);
          }}
          title="Sale Completed Successfully — Select Printer"
          size="sm"
        >
          <div className="space-y-4 p-3 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <p className="text-sm font-semibold text-[var(--text)]">
              Order #{completedOrder.invoice_number} created successfully!
            </p>
            {(completedOrder.membership_points_earned || completedOrder.membership_points_redeemed || completedOrder.membership_discount_amount) ? (
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-1.5 tabular-nums">
                Scent Club: {completedOrder.membership_points_earned ? `+${completedOrder.membership_points_earned} pts earned` : ''}
                {completedOrder.membership_points_redeemed ? `${completedOrder.membership_points_earned ? ' · ' : ''}${completedOrder.membership_points_redeemed} pts redeemed` : ''}
                {completedOrder.membership_discount_amount ? ` · Tier saved ${formatCurrency(completedOrder.membership_discount_amount)}` : ''}
              </div>
            ) : null}
            <p className="text-xs text-[var(--text-secondary)]">
              Choose how you want to print this order:
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  window.print();
                  setShowPrintChoiceModal(false);
                  setCompletedOrder(null);
                }}
                className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-xs font-bold flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <Receipt className="w-5 h-5 text-[var(--accent)]" />
                <span>POS Print (Thermal)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  generateInvoicePdf(completedOrder, {
                    business_name: settings?.business_name || 'MIRAGE PERFUME',
                    business_phone: settings?.phone || '+8801999033027',
                    business_address: settings?.address || 'Banani, Dhaka, Bangladesh',
                  });
                  setShowPrintChoiceModal(false);
                  setCompletedOrder(null);
                }}
                className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-xs font-bold flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-5 h-5 text-[var(--accent-secondary)]" />
                <span>Invoice Print (A4)</span>
              </button>
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowPrintChoiceModal(false);
                  setCompletedOrder(null);
                }}
                className="text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
              >
                Skip Printing (New Sale)
              </button>
            </div>
          </div>
        </Modal>
      )}

      {completedOrder && !showPrintChoiceModal && (
        <InvoiceModal
          order={completedOrder}
          isOpen={showInvoiceModal}
          onClose={() => {
            setShowInvoiceModal(false);
            setCompletedOrder(null);
          }}
        />
      )}

      {showCompleteConfirmModal && (
        <Modal
          isOpen={true}
          onClose={() => {
            if (!isSubmitting) setShowCompleteConfirmModal(false);
          }}
          title="Double-Verify Sale Before Completion"
          size="md"
        >
          <div className="space-y-3 p-1.5 sm:p-2" data-testid="pos-double-verify-modal">
            <div className="p-2.5 rounded-lg border border-amber-500/45 bg-amber-500/10 flex items-start gap-2 text-[12px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="font-medium">
                Verify items, quantities, payment method, and total amount before confirming.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[12px] bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg p-2.5">
              <div className="min-w-0">
                <div className="text-[var(--text-secondary)]">Customer</div>
                <div className="font-semibold text-[var(--text)] truncate">
                  {(view === 'counter' ? counterDraft?.customer_name : customerName)?.trim() || 'Walk-in Customer'}
                </div>
                {(view === 'counter' ? counterDraft?.customer_phone : customerPhone)?.trim() && (
                  <div className="text-[var(--text-secondary)] tabular-nums truncate">
                    {normalizeBdPhone((view === 'counter' ? counterDraft?.customer_phone : customerPhone) || '') ||
                      (view === 'counter' ? counterDraft?.customer_phone : customerPhone)}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[var(--text-secondary)]">Payment</div>
                <div className="font-semibold text-[var(--text)] truncate">
                  {paymentMethod === 'split'
                    ? 'Split Payment'
                    : paymentMethod === 'bank'
                    ? bankAccount === 'acc_bank_personal'
                      ? 'Personal Bank'
                      : 'Business Bank'
                    : PAYMENT_OPTIONS.find(o => o.value === paymentMethod)?.label || paymentMethod}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {activeIsWholesale ? 'Wholesale' : 'Retail'}
                </div>
              </div>
            </div>

            <div className="border border-[var(--border)] rounded-lg divide-y divide-[var(--border)] max-h-[220px] overflow-y-auto overflow-x-hidden">
              {view === 'counter' && counterDraft
                ? counterActiveLines.map(line => (
                    <div key={line.product_id} className="px-3 py-2 flex items-center justify-between gap-2 text-[13px]">
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text)] truncate">{line.product_name}</div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          {line.verified_manually ? 'Verified manually' : `Barcode verified (${line.scanned_count}/${line.quantity})`}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-[12px] text-[var(--text-secondary)]">× {line.quantity}</div>
                        <div className="font-semibold text-[var(--text)]">
                          {formatCurrency(line.unit_price * line.quantity - (line.discount_amount || 0))}
                        </div>
                      </div>
                    </div>
                  ))
                : cart.map(it => {
                    const needsBc = requiresBarcodeVerification(it.product);
                    return (
                      <div key={it.product.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[13px]">
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)] truncate">{it.product.display_name}</div>
                          <div className={`text-[11px] tabular-nums ${needsBc ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-secondary)]'}`}>
                            {needsBc
                              ? `Barcode verified (${Math.min(it.quantity, it.verifiedCount ?? 0)}/${it.quantity})`
                              : 'No barcode'}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-[12px] text-[var(--text-secondary)]">× {it.quantity}</div>
                          <div className="font-semibold text-[var(--text)]">
                            {formatCurrency(it.unitPrice * it.quantity - it.discount)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              {view === 'new' &&
                selectedTesters.map((t, idx) => (
                  <div key={`cv-tester-${idx}`} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[12px] bg-emerald-500/5">
                    <span className="text-[var(--text)] truncate">{t.product_name} (Free Tester)</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium tabular-nums shrink-0">
                      × {t.quantity} · Free
                    </span>
                  </div>
                ))}
            </div>

            <div className="bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg px-3 py-2 space-y-1 text-[13px] tabular-nums">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Subtotal</span>
                <span>{formatCurrency(activeTotals.gross)}</span>
              </div>
              {activeTotals.disc > 0 && (
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Discount</span>
                  <span>−{formatCurrency(activeTotals.disc)}</span>
                </div>
              )}
              <div className="flex justify-between text-[16px] font-bold text-[var(--text)] pt-1 border-t border-[var(--border)]">
                <span>Total Due</span>
                <span>{formatCurrency(activeTotals.totalDue)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowCompleteConfirmModal(false)}
                className="h-[40px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={executeConfirmedSale}
                className="flex-1 sm:flex-none justify-center h-[40px] px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[13px] font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1.5 tabular-nums"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{isSubmitting ? 'Completing...' : `Confirm & Complete Sale (${formatCurrency(activeTotals.totalDue)})`}</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      <CameraBarcodeScannerModal
        isOpen={isCameraScannerOpen}
        onClose={() => setIsCameraScannerOpen(false)}
        onScan={handleScanCode}
        title={
          view === 'counter' && counterDraft
            ? `Verify ${counterDraft.id} with Camera`
            : 'Scan Barcode with Camera'
        }
      />
    </div>
  );
};
