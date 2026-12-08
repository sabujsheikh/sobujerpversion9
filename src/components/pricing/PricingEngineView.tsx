import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  ShieldCheck,
  X,
  Percent,
  Plus,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Edit3,
  AlertTriangle,
  Package,
  Boxes,
  Clock,
  CheckCircle2,
  Trash2,
  PencilLine,
  Upload,
  Barcode as BarcodeIcon,
  Image as ImageIcon,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  Product,
  PerfumeConcentration,
  PerfumeType,
  BundleComponent,
} from '../../types';

const CONCENTRATIONS: PerfumeConcentration[] = [
  'EDP',
  'EDT',
  'Extrait',
  'Parfum',
  'Cologne',
  'Attar',
  'Concentrated Oil',
];
const PERFUME_TYPES: PerfumeType[] = ['Middle Eastern', 'Western', 'Niche'];
const GENDERS = ['Men', 'Women', 'Unisex'] as const;

type PricingStatusFilter =
  | 'all'
  | 'recently_repriced'
  | 'missing_cost'
  | 'out_of_stock'
  | 'low_stock';

type StockStatusFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';

type SortKey =
  | 'sku'
  | 'brand'
  | 'name'
  | 'concentration'
  | 'size'
  | 'gender'
  | 'shop_avail'
  | 'main_avail'
  | 'reserved'
  | 'total_avail'
  | 'avg_cost'
  | 'retail_price'
  | 'wholesale_price'
  | 'retail_margin'
  | 'wholesale_margin'
  | 'last_updated';

interface PriceListRow {
  product: Product;
  shopAvail: number;
  mainAvail: number;
  reserved: number;
  totalAvail: number;
  threshold: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  isRecentlyRepriced: boolean;
  purchaseCost: number;
  landingCost: number;
  vatTax: number;
  avgCost: number;
  costMissing: boolean;
  retailPrice: number;
  wholesaleType: 'same_as_retail' | 'separate';
  effectiveWholesalePrice: number;
  retailMarginPct: number | null;
  retailProfit: number | null;
  wholesaleMarginPct: number | null;
  wholesaleProfit: number | null;
}

const formatMarginPct = (pct: number | null): string =>
  pct === null || !Number.isFinite(pct) ? 'Cost Pending' : `${pct.toFixed(1)}%`;

const formatProfitTaka = (profit: number | null): string => {
  if (profit === null || !Number.isFinite(profit)) return 'Cost Pending';
  const rounded = Math.round(profit);
  const absFormatted = Math.abs(rounded).toLocaleString();
  return rounded >= 0 ? `+\u09F3${absFormatted}` : `-\u09F3${absFormatted}`;
};

const getWarehouseAvailable = (p: Product, warehouseId: string): number => {
  const byWh = p.stock_by_warehouse?.find((w) => w.warehouse_id === warehouseId);
  if (!byWh) return 0;
  return Math.max(0, Number(byWh.available ?? byWh.on_hand - byWh.reserved) || 0);
};

const getEffectiveWholesaleType = (p: Product): 'same_as_retail' | 'separate' => {
  if (p.wholesale_type === 'separate' || p.wholesale_type === 'same_as_retail') {
    return p.wholesale_type;
  }
  return typeof p.wholesale_price === 'number' &&
    p.wholesale_price > 0 &&
    p.wholesale_price !== (p.selling_price ?? 0)
    ? 'separate'
    : 'same_as_retail';
};

export const PricingEngineView: React.FC = () => {
  const {
    products,
    pricingCampaigns,
    settings,
    applyRepricing,
    createProduct,
    updateProduct,
    focusedPricingProductId,
    clearFocusedPricingProduct,
  } = useApp();
  const { currentUser, can } = useAuth();

  const isOwner = currentUser?.tier === 1 || currentUser?.role_key === 'owner';
  const canViewCost = can('view_cost_margin');
  const canEditPrices = can('manage_pricing') || can('edit_product_prices');
  const canEditMetadata = can('create_edit_products') || can('manage_pricing');
  const canCreateProduct = can('create_edit_products') && canEditPrices;

  const [searchTerm, setSearchTerm] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<StockStatusFilter>('all');
  const [pricingFilter, setPricingFilter] = useState<PricingStatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('sku');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  // Synced top + bottom horizontal scrollbar refs
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const isSyncingScrollRef = useRef(false);
  const [tableScrollWidth, setTableScrollWidth] = useState<number>(1380);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState<boolean>(false);

  // Text-selection guard for row click
  const rowPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // Add / Edit Product Modal state
  const [productFormState, setProductFormState] = useState<{
    mode: 'create' | 'edit';
    product?: Product;
  } | null>(null);

  // Row View Modal state (stores product ID so it stays live after updates)
  const [viewProductId, setViewProductId] = useState<string | null>(null);

  // Reprice / Edit Price Modal state
  const [repriceTarget, setRepriceTarget] = useState<{
    row: PriceListRow;
    readOnly?: boolean;
  } | null>(null);

  const highlightHours = settings?.price_highlight_duration_hours ?? 48;

  useEffect(() => {
    if (!focusedPricingProductId) return;
    const target = products.find((p) => p.id === focusedPricingProductId);
    if (target) {
      setSearchTerm(target.sku || target.display_name || target.name);
      setBrandFilter('all');
      setStockFilter('all');
      setPricingFilter('all');
      setHighlightedProductId(target.id);
    }
    clearFocusedPricingProduct();
  }, [focusedPricingProductId, products, clearFocusedPricingProduct]);

  useEffect(() => {
    if (!highlightedProductId) return;
    const t = window.setTimeout(() => {
      const el = rowRefs.current.get(highlightedProductId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    const clearT = window.setTimeout(() => setHighlightedProductId(null), 6000);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(clearT);
    };
  }, [highlightedProductId]);

  // Escape closes whichever top-most modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (repriceTarget) {
        setRepriceTarget(null);
      } else if (productFormState) {
        setProductFormState(null);
      } else if (viewProductId) {
        setViewProductId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [repriceTarget, productFormState, viewProductId]);

  const rows: PriceListRow[] = useMemo(() => {
    const nowMs = Date.now();
    const highlightMs = highlightHours * 3600000;

    return products.map((p) => {
      const shopAvail = getWarehouseAvailable(p, 'wh_shop');
      const mainAvail = getWarehouseAvailable(p, 'wh_main');
      const totalAvail =
        p.stock_by_warehouse && p.stock_by_warehouse.length > 0
          ? p.stock_by_warehouse.reduce(
              (sum, wh) => sum + Math.max(0, Number(wh.available ?? wh.on_hand - wh.reserved) || 0),
              0
            )
          : Math.max(0, Number(p.stock_available ?? 0));
      const reserved = Math.max(0, Number(p.stock_reserved ?? 0));
      const threshold = Number(p.low_stock_threshold ?? 3);
      const isOutOfStock = totalAvail <= 0;
      const isLowStock = totalAvail > 0 && totalAvail <= threshold;

      const updatedTs = p.price_updated_at ? new Date(p.price_updated_at).getTime() : NaN;
      const isRecentlyRepriced = Number.isFinite(updatedTs) && nowMs - updatedTs <= highlightMs;

      const purchaseCost = Number(p.purchase_cost || 0);
      const landingCost = Number(p.landing_cost || 0);
      const vatTax = Number(p.vat_tax || 0);
      const avgCost = Number(p.avg_cost || 0);
      const costMissing = !Number.isFinite(avgCost) || avgCost <= 0;
      const retailPrice = Number(p.selling_price || 0);
      const wholesaleType = getEffectiveWholesaleType(p);
      const storedWholesale = Number(p.wholesale_price || 0);
      const effectiveWholesalePrice =
        wholesaleType === 'separate' && storedWholesale > 0 ? storedWholesale : retailPrice;

      const retailProfit = !costMissing && retailPrice > 0 ? retailPrice - avgCost : null;
      const wholesaleProfit =
        !costMissing && effectiveWholesalePrice > 0 ? effectiveWholesalePrice - avgCost : null;
      const retailMarginPct =
        !costMissing && retailPrice > 0 ? ((retailPrice - avgCost) / retailPrice) * 100 : null;
      const wholesaleMarginPct =
        !costMissing && effectiveWholesalePrice > 0
          ? ((effectiveWholesalePrice - avgCost) / effectiveWholesalePrice) * 100
          : null;

      return {
        product: p,
        shopAvail,
        mainAvail,
        reserved,
        totalAvail,
        threshold,
        isOutOfStock,
        isLowStock,
        isRecentlyRepriced,
        purchaseCost,
        landingCost,
        vatTax,
        avgCost,
        costMissing,
        retailPrice,
        wholesaleType,
        effectiveWholesalePrice,
        retailMarginPct,
        retailProfit,
        wholesaleMarginPct,
        wholesaleProfit,
      };
    });
  }, [products, highlightHours]);

  const viewRow = useMemo(
    () => (viewProductId ? rows.find((r) => r.product.id === viewProductId) || null : null),
    [rows, viewProductId]
  );

  const brandsList = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort();
  }, [products]);

  const kpis = useMemo(() => {
    return {
      totalCount: rows.length,
      recentlyRepricedCount: rows.filter((r) => r.isRecentlyRepriced).length,
      missingCostCount: rows.filter((r) => r.costMissing).length,
      outOfStockCount: rows.filter((r) => r.isOutOfStock).length,
      lowStockCount: rows.filter((r) => r.isLowStock).length,
    };
  }, [rows]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      const p = r.product;
      const matchesSearch =
        !q ||
        String(p.sku || '').toLowerCase().includes(q) ||
        String(p.brand || '').toLowerCase().includes(q) ||
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.display_name || '').toLowerCase().includes(q) ||
        String(p.barcode || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;

      if (stockFilter === 'out_of_stock' && !r.isOutOfStock) return false;
      if (stockFilter === 'low_stock' && !r.isLowStock) return false;
      if (stockFilter === 'in_stock' && (r.isOutOfStock || r.isLowStock)) return false;

      if (pricingFilter === 'recently_repriced' && !r.isRecentlyRepriced) return false;
      if (pricingFilter === 'missing_cost' && !r.costMissing) return false;
      if (pricingFilter === 'out_of_stock' && !r.isOutOfStock) return false;
      if (pricingFilter === 'low_stock' && !r.isLowStock) return false;

      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      const cmpStr = (x?: string, y?: string) =>
        String(x || '').localeCompare(String(y || ''), undefined, { sensitivity: 'base' }) * mul;
      const cmpNum = (x: number | null, y: number | null) => {
        const nx = x === null ? -Infinity : x;
        const ny = y === null ? -Infinity : y;
        return (nx - ny) * mul;
      };

      switch (sortKey) {
        case 'sku':
          return cmpStr(a.product.sku, b.product.sku);
        case 'brand':
          return cmpStr(a.product.brand, b.product.brand);
        case 'name':
          return cmpStr(a.product.name || a.product.display_name, b.product.name || b.product.display_name);
        case 'concentration':
          return cmpStr(a.product.concentration, b.product.concentration);
        case 'size':
          return cmpStr(a.product.size_variant, b.product.size_variant);
        case 'gender':
          return cmpStr(a.product.gender, b.product.gender);
        case 'shop_avail':
          return cmpNum(a.shopAvail, b.shopAvail);
        case 'main_avail':
          return cmpNum(a.mainAvail, b.mainAvail);
        case 'reserved':
          return cmpNum(a.reserved, b.reserved);
        case 'total_avail':
          return cmpNum(a.totalAvail, b.totalAvail);
        case 'avg_cost':
          return cmpNum(a.costMissing ? null : a.avgCost, b.costMissing ? null : b.avgCost);
        case 'retail_price':
          return cmpNum(a.retailPrice, b.retailPrice);
        case 'wholesale_price':
          return cmpNum(a.effectiveWholesalePrice, b.effectiveWholesalePrice);
        case 'retail_margin':
          return cmpNum(a.retailMarginPct, b.retailMarginPct);
        case 'wholesale_margin':
          return cmpNum(a.wholesaleMarginPct, b.wholesaleMarginPct);
        case 'last_updated':
          return cmpStr(a.product.price_updated_at, b.product.price_updated_at);
        default:
          return 0;
      }
    });

    return sorted;
  }, [rows, searchTerm, brandFilter, stockFilter, pricingFilter, sortKey, sortDir]);

  // Keep synced top horizontal scrollbar width updated with the table's real scrollWidth
  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const measure = () => {
      const sw = el.scrollWidth;
      const cw = el.clientWidth;
      setTableScrollWidth(sw);
      setHasHorizontalOverflow(sw > cw + 2);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
    }
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      if (ro) ro.disconnect();
    };
  }, [filteredAndSortedRows.length, canViewCost]);

  const handleTopScroll = () => {
    if (isSyncingScrollRef.current) return;
    if (!topScrollRef.current || !tableScrollRef.current) return;
    isSyncingScrollRef.current = true;
    tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  };

  const handleTableScroll = () => {
    if (isSyncingScrollRef.current) return;
    if (!topScrollRef.current || !tableScrollRef.current) return;
    isSyncingScrollRef.current = true;
    topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  };

  const nudgeHorizontalScroll = (delta: number) => {
    const el = tableScrollRef.current;
    if (!el) return;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[var(--accent)] inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[var(--accent)] inline ml-1" />
    );
  };

  const handleRowMouseDown = (e: React.MouseEvent<HTMLTableRowElement>) => {
    rowPointerDownRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleRowClick = (e: React.MouseEvent<HTMLTableRowElement>, productId: string) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, label, [data-no-row-click]')) {
      return;
    }
    const down = rowPointerDownRef.current;
    rowPointerDownRef.current = null;
    const isSyntheticZeroClick = e.detail === 0 && e.clientX === 0 && e.clientY === 0;
    if (down && !isSyntheticZeroClick) {
      const dx = Math.abs(e.clientX - down.x);
      const dy = Math.abs(e.clientY - down.y);
      if (dx > 5 || dy > 5) {
        return;
      }
    }
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      const sel = window.getSelection();
      if (sel && sel.type === 'Range' && sel.toString().trim().length > 0) {
        return;
      }
    }
    setViewProductId(productId);
  };

  const frozenCols = {
    sku: 'freeze-col md:left-0',
    brand: 'freeze-col md:left-[72px]',
    name: 'freeze-col md:left-[184px]',
    conc: 'freeze-col md:left-[390px]',
    size: 'freeze-col freeze-divider md:left-[446px]',
  };

  const thSortCls = 'cursor-pointer hover:text-[var(--text)]';

  return (
    <div
      className="erp-page-workspace flex flex-col gap-2 min-w-0 w-full md:h-[calc(100vh-106px)] md:overflow-hidden"
      id="pricing-engine-view"
    >
      {/* Compact Fixed Header Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-[var(--text)]">
            Product Price List
          </h1>
          <span className="text-[11px] text-[var(--text-muted)]">
            Product &amp; Pricing &bull; Catalog, cost breakdown, margin &amp; manual pricing
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreateProduct && (
            <button
              type="button"
              onClick={() => setProductFormState({ mode: 'create' })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-[var(--accent)] text-white hover:opacity-90 shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Product
            </button>
          )}
        </div>
      </div>

      {pageError && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-red)]"
          style={{
            background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
            borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
          }}
        >
          <span>{pageError}</span>
          <button onClick={() => setPageError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {pageSuccess && (
        <div
          role="status"
          className="shrink-0 flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-green)]"
          style={{
            background: 'color-mix(in srgb, var(--status-green) 10%, transparent)',
            borderColor: 'color-mix(in srgb, var(--status-green) 28%, transparent)',
          }}
        >
          <span>{pageSuccess}</span>
          <button onClick={() => setPageSuccess(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Slim Compact KPI Strip */}
      <div className="shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 shadow-2xs">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
              <Package className="w-3 h-3 text-[var(--accent)] shrink-0" />
              Catalog Products
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {kpis.outOfStockCount} out &bull; {kpis.lowStockCount} low
            </div>
          </div>
          <div className="text-sm font-bold text-[var(--text)] tabular-nums shrink-0">
            {kpis.totalCount} SKUs
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 shadow-2xs">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
              <Clock className="w-3 h-3 text-[var(--status-teal)] shrink-0" />
              Recently Repriced
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              Within {highlightHours}h window
            </div>
          </div>
          <div className="text-sm font-bold text-[var(--status-teal)] tabular-nums shrink-0">
            {kpis.recentlyRepricedCount} SKUs
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 shadow-2xs">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
              {canViewCost ? (
                <ShieldCheck className="w-3 h-3 text-[var(--status-red)] shrink-0" />
              ) : (
                <Percent className="w-3 h-3 text-[var(--accent-secondary)] shrink-0" />
              )}
              {canViewCost ? 'Missing Cost (Pending)' : 'Active Campaigns'}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {canViewCost ? 'Pending receiving / opening' : 'Promotional modifiers'}
            </div>
          </div>
          <div className="text-sm font-bold text-[var(--text)] tabular-nums shrink-0">
            {canViewCost
              ? `${kpis.missingCostCount} SKUs`
              : `${pricingCampaigns.filter((c) => c.active).length} active`}
          </div>
        </div>
      </div>

      {/* Compact Filter & Quick-View Bar (explicit h-8 controls prevent vertical clipping) */}
      <div className="shrink-0 bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2.5 py-2 shadow-2xs flex flex-col gap-2">
        <div className="flex flex-col lg:flex-row gap-2 items-stretch lg:items-center justify-between">
          <div className="relative w-full lg:w-80">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search SKU, brand, product name, or barcode..."
              className="pricing-filter-control w-full h-8 pl-8 pr-2.5 border border-[var(--border)] rounded-md bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Filter by brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="pricing-filter-control h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Brands</option>
              {brandsList.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by stock status"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as StockStatusFilter)}
              className="pricing-filter-control h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Stock Statuses</option>
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>

            <select
              aria-label="Filter by pricing status"
              value={pricingFilter}
              onChange={(e) => setPricingFilter(e.target.value as PricingStatusFilter)}
              className="pricing-filter-control h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Products</option>
              <option value="recently_repriced">Recently Repriced</option>
              <option value="missing_cost">Missing Cost</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="low_stock">Low Stock</option>
            </select>
          </div>
        </div>

        {/* Quick View Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--border)]">
          {(
            [
              ['all', `All Products (${kpis.totalCount})`],
              ['recently_repriced', `Recently Repriced (${kpis.recentlyRepricedCount})`],
              ...(canViewCost ? [['missing_cost', `Missing Cost (${kpis.missingCostCount})`] as const] : []),
              ['out_of_stock', `Out of Stock (${kpis.outOfStockCount})`],
              ['low_stock', `Low Stock (${kpis.lowStockCount})`],
            ] as [PricingStatusFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPricingFilter(key)}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                pricingFilter === key
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Excel-Grade Spreadsheet Price List: Fills Remaining Viewport Height, Frozen Header + Left 5 Columns */}
      <div className="dense-table-container flex-1 min-h-0 flex flex-col">
        {/* Synced Top Horizontal Scrollbar */}
        <div
          ref={topScrollRef}
          onScroll={handleTopScroll}
          data-testid="pricing-table-top-scroll"
          className={`shrink-0 w-full overflow-x-auto overflow-y-hidden border-b border-[var(--border)] bg-[var(--surface-sunken)] ${
            hasHorizontalOverflow ? 'block' : 'hidden'
          }`}
          style={{ height: '12px' }}
        >
          <div style={{ width: `${tableScrollWidth}px`, height: '1px' }} />
        </div>

        <div
          ref={tableScrollRef}
          onScroll={handleTableScroll}
          data-testid="pricing-table-scroll"
          className="dense-table-scroll flex-1 min-h-0 overflow-x-auto overflow-y-auto max-md:max-h-[70vh]"
        >
          <table
            className="pricing-sheet-table w-full"
            style={{ minWidth: `${canViewCost ? 1360 : 1090}px` }}
          >
            {/* Pixel-locked colgroup guarantees exact freeze-pane alignment on all viewports; Last col absorbs any extra width */}
            <colgroup>
              <col style={{ width: '72px' }} />
              <col style={{ width: '112px' }} />
              <col style={{ width: '206px' }} />
              <col style={{ width: '56px' }} />
              <col style={{ width: '62px' }} />
              <col style={{ width: '68px' }} />
              <col style={{ width: '78px' }} />
              <col style={{ width: '78px' }} />
              <col style={{ width: '70px' }} />
              <col style={{ width: '74px' }} />
              {canViewCost && <col style={{ width: '98px' }} />}
              <col style={{ width: '86px' }} />
              <col style={{ width: '98px' }} />
              {canViewCost && <col style={{ width: '94px' }} />}
              {canViewCost && <col style={{ width: '98px' }} />}
              <col style={{ minWidth: '142px' }} />
            </colgroup>
            <thead>
              <tr>
                {/* Frozen Corner Headers (z-index: 40; NEVER move horizontally or vertically) */}
                <th
                  className={`${thSortCls} ${frozenCols.sku} text-left`}
                  onClick={() => toggleSort('sku')}
                >
                  SKU {renderSortIcon('sku')}
                </th>
                <th
                  className={`${thSortCls} ${frozenCols.brand} text-left`}
                  onClick={() => toggleSort('brand')}
                >
                  Brand {renderSortIcon('brand')}
                </th>
                <th
                  className={`${thSortCls} ${frozenCols.name} text-left`}
                  onClick={() => toggleSort('name')}
                >
                  Product Name {renderSortIcon('name')}
                </th>
                <th
                  className={`${thSortCls} ${frozenCols.conc} text-left`}
                  onClick={() => toggleSort('concentration')}
                >
                  Conc. {renderSortIcon('concentration')}
                </th>
                <th
                  className={`${thSortCls} ${frozenCols.size} text-left`}
                  onClick={() => toggleSort('size')}
                >
                  Size {renderSortIcon('size')}
                </th>

                {/* Vertically Sticky, Horizontally Scrollable Headers (z-index: 20; slide cleanly UNDER frozen corner headers) */}
                <th
                  className={`${thSortCls} text-left`}
                  onClick={() => toggleSort('gender')}
                >
                  Gender {renderSortIcon('gender')}
                </th>
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('shop_avail')}
                >
                  <span className="block">Shop Floor</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Available {renderSortIcon('shop_avail')}
                  </span>
                </th>
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('main_avail')}
                >
                  <span className="block">Main Store</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Available {renderSortIcon('main_avail')}
                  </span>
                </th>
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('reserved')}
                >
                  <span className="block">Total</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Reserved {renderSortIcon('reserved')}
                  </span>
                </th>
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('total_avail')}
                >
                  <span className="block">Total</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Available {renderSortIcon('total_avail')}
                  </span>
                </th>
                {canViewCost && (
                  <th
                    className={`${thSortCls} text-right`}
                    onClick={() => toggleSort('avg_cost')}
                  >
                    <span className="block">Avg Landed</span>
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Cost {renderSortIcon('avg_cost')}
                    </span>
                  </th>
                )}
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('retail_price')}
                >
                  <span className="block">Retail</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Price {renderSortIcon('retail_price')}
                  </span>
                </th>
                <th
                  className={`${thSortCls} text-right`}
                  onClick={() => toggleSort('wholesale_price')}
                >
                  <span className="block">Wholesale</span>
                  <span className="inline-flex items-center justify-end gap-0.5">
                    Price {renderSortIcon('wholesale_price')}
                  </span>
                </th>
                {canViewCost && (
                  <th
                    className={`${thSortCls} text-right`}
                    onClick={() => toggleSort('retail_margin')}
                  >
                    <span className="block">Retail</span>
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Margin % {renderSortIcon('retail_margin')}
                    </span>
                  </th>
                )}
                {canViewCost && (
                  <th
                    className={`${thSortCls} text-right`}
                    onClick={() => toggleSort('wholesale_margin')}
                  >
                    <span className="block">Wholesale</span>
                    <span className="inline-flex items-center justify-end gap-0.5">
                      Margin % {renderSortIcon('wholesale_margin')}
                    </span>
                  </th>
                )}
                <th
                  className={`${thSortCls} text-left`}
                  onClick={() => toggleSort('last_updated')}
                >
                  <span className="block">Last Price</span>
                  <span className="inline-flex items-center gap-0.5">
                    Update {renderSortIcon('last_updated')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="text-xs select-text">
              {filteredAndSortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canViewCost ? 16 : 13}
                    className="px-4 py-12 text-center text-xs text-[var(--text-muted)]"
                  >
                    No products match the active search or filter criteria.
                  </td>
                </tr>
              ) : (
                filteredAndSortedRows.map((row) => {
                  const p = row.product;
                  const isHighlighted = highlightedProductId === p.id;
                  const rowBgClass = isHighlighted
                    ? 'bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface))]'
                    : row.isOutOfStock
                    ? 'bg-[color-mix(in_srgb,var(--status-red)_7%,var(--surface))]'
                    : row.isLowStock
                    ? 'bg-[color-mix(in_srgb,var(--status-amber)_7%,var(--surface))]'
                    : row.isRecentlyRepriced
                    ? 'bg-[color-mix(in_srgb,var(--status-teal)_7%,var(--surface))]'
                    : 'bg-[var(--surface)]';

                  const frozenTdBg = `${rowBgClass} group-hover:bg-[var(--surface-hover)]`;

                  return (
                    <tr
                      key={p.id}
                      data-product-id={p.id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(p.id, el);
                        else rowRefs.current.delete(p.id);
                      }}
                      onMouseDown={handleRowMouseDown}
                      onClick={(e) => handleRowClick(e, p.id)}
                      className={`group dense-table-row-clickable hover:bg-[var(--surface-hover)] transition-colors cursor-pointer ${rowBgClass}`}
                    >
                      {/* Frozen Left 5 Columns (z-index: 10; scroll vertically under thead, stay fixed horizontally) */}
                      <td
                        className={`font-mono font-bold text-[var(--accent)] whitespace-nowrap tabular-nums ${frozenCols.sku} ${frozenTdBg} ${
                          row.isRecentlyRepriced ? 'border-l-4 border-l-[var(--accent)]' : ''
                        }`}
                      >
                        {p.sku}
                      </td>
                      <td
                        className={`font-medium text-[var(--text)] whitespace-normal break-words leading-snug ${frozenCols.brand} ${frozenTdBg}`}
                      >
                        {p.brand}
                      </td>
                      <td
                        className={`whitespace-normal break-words leading-snug ${frozenCols.name} ${frozenTdBg}`}
                      >
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="font-semibold text-[var(--text)]">
                            {p.perfume_name || p.name || p.display_name}
                          </span>
                          {p.is_bundle && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-[color-mix(in_srgb,var(--accent-secondary)_14%,transparent)] text-[var(--accent-secondary)]">
                              Bundle
                            </span>
                          )}
                          {row.isRecentlyRepriced && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-[color-mix(in_srgb,var(--status-teal)_16%,transparent)] text-[var(--status-teal)]">
                              Price Updated
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`text-[var(--text-secondary)] whitespace-nowrap ${frozenCols.conc} ${frozenTdBg}`}
                      >
                        {p.concentration || '\u2014'}
                      </td>
                      <td
                        className={`text-[var(--text-secondary)] whitespace-nowrap tabular-nums ${frozenCols.size} ${frozenTdBg}`}
                      >
                        {p.size_variant || '\u2014'}
                      </td>

                      {/* Scrollable Right Columns */}
                      <td className="text-[var(--text-secondary)] whitespace-nowrap">
                        {p.gender || '\u2014'}
                      </td>
                      <td className="text-right font-mono tabular-nums text-[var(--text)] whitespace-nowrap">
                        {row.shopAvail}
                      </td>
                      <td className="text-right font-mono tabular-nums text-[var(--text)] whitespace-nowrap">
                        {row.mainAvail}
                      </td>
                      <td className="text-right font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                        {row.reserved}
                      </td>
                      <td className="text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            row.isOutOfStock
                              ? 'text-[var(--status-red)]'
                              : row.isLowStock
                              ? 'text-[var(--status-amber)]'
                              : 'text-[var(--text)]'
                          }
                        >
                          {row.totalAvail}
                        </span>
                      </td>

                      {canViewCost && (
                        <td className="text-right font-mono tabular-nums whitespace-nowrap">
                          {row.costMissing ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-amber)_14%,transparent)] text-[var(--status-amber)]">
                              Cost Pending
                            </span>
                          ) : (
                            <span className="text-[var(--text-secondary)]">
                              &#2547;{row.avgCost.toLocaleString()}
                            </span>
                          )}
                        </td>
                      )}

                      <td className="text-right font-mono font-bold text-[var(--text)] tabular-nums whitespace-nowrap">
                        &#2547;{row.retailPrice.toLocaleString()}
                      </td>

                      <td className="text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-[var(--text)]">
                          &#2547;{row.effectiveWholesalePrice.toLocaleString()}
                        </div>
                        <div className="text-[9px] text-[var(--text-muted)] leading-none">
                          {row.wholesaleType === 'same_as_retail' ? 'Same as Retail' : 'Separate'}
                        </div>
                      </td>

                      {canViewCost && (
                        <td className="text-right font-mono tabular-nums whitespace-nowrap">
                          {row.retailMarginPct === null ? (
                            <span className="text-[10px] text-[var(--status-amber)] font-semibold">
                              Cost Pending
                            </span>
                          ) : (
                            <div className="leading-tight">
                              <div
                                className={`font-bold ${
                                  row.retailMarginPct <= 0
                                    ? 'text-[var(--status-red)]'
                                    : 'text-[var(--status-green)]'
                                }`}
                              >
                                {formatMarginPct(row.retailMarginPct)}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {formatProfitTaka(row.retailProfit)}
                              </div>
                            </div>
                          )}
                        </td>
                      )}

                      {canViewCost && (
                        <td className="text-right font-mono tabular-nums whitespace-nowrap">
                          {row.wholesaleMarginPct === null ? (
                            <span className="text-[10px] text-[var(--status-amber)] font-semibold">
                              Cost Pending
                            </span>
                          ) : (
                            <div className="leading-tight">
                              <div
                                className={`font-bold ${
                                  row.wholesaleMarginPct <= 0
                                    ? 'text-[var(--status-red)]'
                                    : 'text-[var(--status-green)]'
                                }`}
                              >
                                {formatMarginPct(row.wholesaleMarginPct)}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {formatProfitTaka(row.wholesaleProfit)}
                              </div>
                            </div>
                          )}
                        </td>
                      )}

                      <td className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums whitespace-nowrap">
                        <div className="flex items-center justify-between gap-2">
                          <span>
                            {p.price_updated_at
                              ? new Date(p.price_updated_at).toLocaleDateString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : '\u2014'}
                          </span>
                          {(canEditMetadata || canEditPrices) && (
                            <button
                              type="button"
                              data-no-row-click
                              onClick={() => setProductFormState({ mode: 'edit', product: p })}
                              aria-label={`Edit ${p.display_name}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] font-sans text-[10px] font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer shrink-0"
                            >
                              <PencilLine className="w-3 h-3" />
                              Edit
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

      {/* Product Row View Modal */}
      {viewRow && (
        <ProductPricingViewModal
          row={viewRow}
          canViewCost={canViewCost}
          canEditPrices={canEditPrices}
          canEditMetadata={canEditMetadata}
          onClose={() => setViewProductId(null)}
          onEditProduct={() => {
            const target = viewRow.product;
            setViewProductId(null);
            setProductFormState({ mode: 'edit', product: target });
          }}
          onReprice={() => {
            const targetRow = viewRow;
            setViewProductId(null);
            setRepriceTarget({ row: targetRow });
          }}
        />
      )}

      {/* Add / Edit Product 3-Section Modal */}
      {productFormState && (
        <ProductFormModal
          mode={productFormState.mode}
          initialProduct={productFormState.product}
          products={products}
          isOwner={isOwner}
          canEditPrices={canEditPrices}
          canViewCost={canViewCost}
          onClose={() => setProductFormState(null)}
          onSubmitCreate={async (payload) => {
            const created = await createProduct(payload);
            setProductFormState(null);
            setPageSuccess(
              `Created ${created.display_name} (${created.sku}) with selling price \u09F3${created.selling_price.toLocaleString()}.`
            );
          }}
          onSubmitEdit={async (id, payload) => {
            const updated = await updateProduct(id, payload);
            setProductFormState(null);
            setPageSuccess(`Updated ${updated.display_name} (${updated.sku}).`);
          }}
        />
      )}

      {/* Reprice / Edit Prices + Confirmation Modal */}
      {repriceTarget && (
        <RepriceConfirmationModal
          row={repriceTarget.row}
          readOnly={Boolean(repriceTarget.readOnly)}
          canViewCost={canViewCost}
          onClose={() => setRepriceTarget(null)}
          onConfirm={async (payload) => {
            await applyRepricing(payload);
            setRepriceTarget(null);
            setPageSuccess(`Updated pricing for ${repriceTarget.row.product.display_name}.`);
          }}
        />
      )}
    </div>
  );
};

/* -------------------- Product View / Details Modal -------------------- */
const ProductPricingViewModal: React.FC<{
  row: PriceListRow;
  canViewCost: boolean;
  canEditPrices: boolean;
  canEditMetadata: boolean;
  onClose: () => void;
  onEditProduct: () => void;
  onReprice: () => void;
}> = ({
  row,
  canViewCost,
  canEditPrices,
  canEditMetadata,
  onClose,
  onEditProduct,
  onReprice,
}) => {
  const p = row.product;
  const stockBadge = row.isOutOfStock
    ? { label: 'Out of Stock', cls: 'bg-[color-mix(in_srgb,var(--status-red)_12%,transparent)] text-[var(--status-red)]' }
    : row.isLowStock
    ? { label: 'Low Stock', cls: 'bg-[color-mix(in_srgb,var(--status-amber)_14%,transparent)] text-[var(--status-amber)]' }
    : { label: 'In Stock', cls: 'bg-[color-mix(in_srgb,var(--status-green)_12%,transparent)] text-[var(--status-green)]' };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="pricing-product-view-modal"
    >
      <div
        className="bg-[var(--card)] border border-[var(--border)] w-full max-w-3xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-[var(--text)]">{p.display_name}</h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${stockBadge.cls}`}>
                {stockBadge.label}
              </span>
              {row.isRecentlyRepriced && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-teal)_15%,transparent)] text-[var(--status-teal)]">
                  Price Updated
                </span>
              )}
              {p.is_bundle && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[color-mix(in_srgb,var(--accent-secondary)_14%,transparent)] text-[var(--accent-secondary)]">
                  Bundle
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5">
              SKU: {p.sku} &bull; Barcode: {p.barcode || 'Not assigned (optional)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Identity & Image */}
          <div className="flex flex-col sm:flex-row gap-4">
            {p.photo_url ? (
              <img
                src={p.photo_url}
                alt={p.display_name}
                className="w-28 h-28 rounded-xl object-cover border border-[var(--border)] shrink-0"
              />
            ) : (
              <div className="w-28 h-28 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] flex items-center justify-center shrink-0">
                <Package className="w-8 h-8 text-[var(--text-muted)]" />
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 flex-1">
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Brand</div>
                <div className="font-semibold text-[var(--text)]">{p.brand}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Product Name</div>
                <div className="font-semibold text-[var(--text)]">{p.perfume_name || p.name}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Barcode</div>
                <div className="font-mono text-[var(--text)]">{p.barcode || '\u2014'}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Concentration / Size</div>
                <div className="text-[var(--text)]">{p.concentration} &bull; {p.size_variant}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Gender / Type</div>
                <div className="text-[var(--text)]">
                  {p.gender || '\u2014'} {p.perfume_type ? `• ${p.perfume_type}` : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Category / Weight</div>
                <div className="text-[var(--text)]">
                  {p.category_name || 'General'}
                  {p.gross_weight ? ` • ${p.gross_weight}g` : ''}
                </div>
              </div>
            </div>
          </div>

          {/* Pricing & Cost Summary */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-3.5 space-y-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
              Pricing &amp; Margin Summary
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Retail Price</div>
                <div className="text-sm font-mono font-bold text-[var(--text)] tabular-nums">
                  &#2547;{row.retailPrice.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Wholesale Price</div>
                <div className="text-sm font-mono font-bold text-[var(--text)] tabular-nums">
                  &#2547;{row.effectiveWholesalePrice.toLocaleString()}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {row.wholesaleType === 'same_as_retail' ? 'Same as Retail' : 'Separate Price'}
                </div>
              </div>
              {canViewCost && (
                <div>
                  <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Total Landed Cost</div>
                  <div className="text-sm font-mono font-bold tabular-nums">
                    {row.costMissing ? (
                      <span className="text-[var(--status-amber)]">Cost Pending</span>
                    ) : (
                      `\u09F3${row.avgCost.toLocaleString()}`
                    )}
                  </div>
                  {(row.purchaseCost > 0 || row.landingCost > 0 || row.vatTax > 0) && (
                    <div className="text-[10px] text-[var(--text-muted)] font-mono">
                      Buy &#2547;{row.purchaseCost.toLocaleString()} + Land &#2547;{row.landingCost.toLocaleString()} + VAT &#2547;{row.vatTax.toLocaleString()}
                    </div>
                  )}
                </div>
              )}
              {canViewCost && (
                <div>
                  <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Retail / Wholesale Margin
                  </div>
                  <div className="text-xs font-mono font-bold tabular-nums space-y-0.5">
                    <div>
                      <span className="text-[10px] text-[var(--text-muted)] font-sans mr-1">Retail:</span>
                      <span
                        className={
                          row.retailMarginPct !== null && row.retailMarginPct <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {row.costMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(row.retailProfit)} (${formatMarginPct(row.retailMarginPct)})`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[var(--text-muted)] font-sans mr-1">Wholesale:</span>
                      <span
                        className={
                          row.wholesaleMarginPct !== null && row.wholesaleMarginPct <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {row.costMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(row.wholesaleProfit)} (${formatMarginPct(row.wholesaleMarginPct)})`}
                      </span>
                    </div>
                  </div>
                </div>
              )}
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Last Price Update</div>
                <div className="font-mono text-[var(--text-secondary)] tabular-nums">
                  {p.price_updated_at
                    ? new Date(p.price_updated_at).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })
                    : '\u2014'}
                </div>
              </div>
            </div>
          </div>

          {/* Inventory & Warehouse Stock */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-3.5 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
              Warehouse Availability &amp; Inventory Rules
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans font-bold uppercase text-[var(--text-muted)]">Shop Floor Avail</div>
                <div className="font-bold text-[var(--text)]">{row.shopAvail}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans font-bold uppercase text-[var(--text-muted)]">Main Store Avail</div>
                <div className="font-bold text-[var(--text)]">{row.mainAvail}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans font-bold uppercase text-[var(--text-muted)]">Reserved / Total Avail</div>
                <div className="font-bold text-[var(--text)]">
                  {row.reserved} res / {row.totalAvail} avail
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans font-bold uppercase text-[var(--text-muted)]">Low-Stock Alert</div>
                <div className="font-sans font-semibold text-[var(--text)]">
                  Threshold {row.threshold}
                </div>
              </div>
            </div>
          </div>

          {/* Notes & Accords */}
          {(p.top_notes?.length || p.heart_notes?.length || p.base_notes?.length || p.main_accords?.length) ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Top Notes</div>
                <div className="text-[var(--text-secondary)] mt-0.5">{p.top_notes?.join(', ') || '\u2014'}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Heart Notes</div>
                <div className="text-[var(--text-secondary)] mt-0.5">{p.heart_notes?.join(', ') || '\u2014'}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Base Notes</div>
                <div className="text-[var(--text-secondary)] mt-0.5">{p.base_notes?.join(', ') || '\u2014'}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Main Accords</div>
                <div className="text-[var(--text-secondary)] mt-0.5">{p.main_accords?.join(', ') || '\u2014'}</div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface-sunken)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {(canEditMetadata || canEditPrices) && (
              <button
                type="button"
                onClick={onEditProduct}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <PencilLine className="w-3.5 h-3.5 text-[var(--accent)]" />
                Edit Product
              </button>
            )}
            {canEditPrices && (
              <button
                type="button"
                onClick={onReprice}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[var(--accent)]" />
                Reprice
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-bold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------- 3-Section Add / Edit Product Modal -------------------- */
const ProductFormModal: React.FC<{
  mode: 'create' | 'edit';
  initialProduct?: Product;
  products: Product[];
  isOwner: boolean;
  canEditPrices: boolean;
  canViewCost: boolean;
  onClose: () => void;
  onSubmitCreate: (payload: any) => Promise<void>;
  onSubmitEdit: (id: string, payload: any) => Promise<void>;
}> = ({
  mode,
  initialProduct,
  products,
  isOwner,
  canEditPrices,
  canViewCost,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
}) => {
  const isEdit = mode === 'edit' && Boolean(initialProduct);

  const [brand, setBrand] = useState(initialProduct?.brand || '');
  const [name, setName] = useState(initialProduct?.perfume_name || initialProduct?.name || '');
  const [sku, setSku] = useState(initialProduct?.sku || '');
  const [concentration, setConcentration] = useState<PerfumeConcentration>(
    initialProduct?.concentration || 'EDP'
  );
  const [sizeVariant, setSizeVariant] = useState(initialProduct?.size_variant || '100ML');
  const [gender, setGender] = useState<'Men' | 'Women' | 'Unisex' | ''>(
    initialProduct?.gender || ''
  );
  const [perfumeType, setPerfumeType] = useState<PerfumeType | ''>(
    initialProduct?.perfume_type || ''
  );
  const [categoryName, setCategoryName] = useState(initialProduct?.category_name || 'General');
  const [barcode, setBarcode] = useState(initialProduct?.barcode || '');
  const [photoUrl, setPhotoUrl] = useState(initialProduct?.photo_url || '');
  const [grossWeight, setGrossWeight] = useState(
    initialProduct?.gross_weight ? String(initialProduct.gross_weight) : ''
  );
  const [topNotesText, setTopNotesText] = useState((initialProduct?.top_notes || []).join(', '));
  const [heartNotesText, setHeartNotesText] = useState((initialProduct?.heart_notes || []).join(', '));
  const [baseNotesText, setBaseNotesText] = useState((initialProduct?.base_notes || []).join(', '));
  const [mainAccordsText, setMainAccordsText] = useState((initialProduct?.main_accords || []).join(', '));
  const [manualVerifyAllowed, setManualVerifyAllowed] = useState(
    Boolean(initialProduct?.manual_verify_allowed)
  );

  // Bundle builder option
  const [isBundle, setIsBundle] = useState(Boolean(initialProduct?.is_bundle));
  const [bundleComponents, setBundleComponents] = useState<BundleComponent[]>(
    initialProduct?.bundle_components || []
  );

  // Section 2: Inventory Information (low stock threshold only; batch tracking stays true under the hood)
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(initialProduct?.low_stock_threshold ?? 3)
  );

  // Section 3: Pricing & Cost Information
  const initialPurchaseCost = Number(initialProduct?.purchase_cost ?? 0);
  const initialLandingCost = Number(initialProduct?.landing_cost ?? 0);
  const initialVatTax = Number(initialProduct?.vat_tax ?? 0);
  const initialAvgCost = Number(initialProduct?.avg_cost ?? 0);

  const [purchaseCost, setPurchaseCost] = useState(
    initialPurchaseCost > 0 ? String(initialPurchaseCost) : ''
  );
  const [landingCost, setLandingCost] = useState(
    initialLandingCost > 0 ? String(initialLandingCost) : ''
  );
  const [vatTax, setVatTax] = useState(
    initialVatTax > 0 ? String(initialVatTax) : ''
  );
  const [totalLandedCost, setTotalLandedCost] = useState(
    initialAvgCost > 0 ? String(initialAvgCost) : ''
  );

  const initialWholesaleType = initialProduct
    ? getEffectiveWholesaleType(initialProduct)
    : 'same_as_retail';
  const initialRetailNum = Number(initialProduct?.selling_price ?? 0);
  const initialWholesaleNum =
    initialWholesaleType === 'separate' && Number(initialProduct?.wholesale_price ?? 0) > 0
      ? Number(initialProduct?.wholesale_price)
      : initialRetailNum;

  const [sellingPrice, setSellingPrice] = useState(
    initialProduct ? String(initialRetailNum) : ''
  );
  const [wholesaleType, setWholesaleType] = useState<'same_as_retail' | 'separate'>(
    initialWholesaleType
  );
  const [wholesalePrice, setWholesalePrice] = useState(
    initialProduct ? String(initialWholesaleNum) : ''
  );

  // Price confirmation step when prices/costs change in edit mode
  const [confirmPriceStep, setConfirmPriceStep] = useState(false);
  const [priceChangeReason, setPriceChangeReason] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const parseCsvNotes = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const addBundleRow = () => {
    const firstProd = products.find((p) => !p.is_bundle && p.id !== initialProduct?.id);
    if (!firstProd) return;
    setBundleComponents((prev) => [
      ...prev,
      { component_product_id: firstProd.id, quantity: 1 },
    ]);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const updateBreakdownField = (
    field: 'purchase' | 'landing' | 'vat',
    nextVal: string
  ) => {
    const nextP = field === 'purchase' ? nextVal : purchaseCost;
    const nextL = field === 'landing' ? nextVal : landingCost;
    const nextV = field === 'vat' ? nextVal : vatTax;
    if (field === 'purchase') setPurchaseCost(nextVal);
    if (field === 'landing') setLandingCost(nextVal);
    if (field === 'vat') setVatTax(nextVal);

    const anyEntered =
      nextP.trim() !== '' || nextL.trim() !== '' || nextV.trim() !== '';
    if (anyEntered) {
      const sum =
        (Math.max(0, Number(nextP) || 0)) +
        (Math.max(0, Number(nextL) || 0)) +
        (Math.max(0, Number(nextV) || 0));
      setTotalLandedCost(String(sum));
    } else {
      setTotalLandedCost('');
    }
  };

  const parsedPurchaseCost = purchaseCost.trim() === '' ? 0 : Math.max(0, Number(purchaseCost) || 0);
  const parsedLandingCost = landingCost.trim() === '' ? 0 : Math.max(0, Number(landingCost) || 0);
  const parsedVatTax = vatTax.trim() === '' ? 0 : Math.max(0, Number(vatTax) || 0);
  const hasBreakdownInput =
    purchaseCost.trim() !== '' || landingCost.trim() !== '' || vatTax.trim() !== '';
  const hasAnyCostInput = totalLandedCost.trim() !== '' || hasBreakdownInput;

  const avgCostNum =
    totalLandedCost.trim() !== ''
      ? Math.max(0, Number(totalLandedCost) || 0)
      : hasBreakdownInput
      ? parsedPurchaseCost + parsedLandingCost + parsedVatTax
      : 0;
  const costMissing = !Number.isFinite(avgCostNum) || avgCostNum <= 0;

  const retailNum = Number(sellingPrice);
  const effectiveWholesaleNum =
    wholesaleType === 'separate' ? Number(wholesalePrice) || 0 : retailNum;

  const pricesChangedInEdit =
    isEdit &&
    canEditPrices &&
    (retailNum !== initialRetailNum ||
      wholesaleType !== initialWholesaleType ||
      effectiveWholesaleNum !== initialWholesaleNum ||
      (canViewCost &&
        (avgCostNum !== initialAvgCost ||
          parsedPurchaseCost !== initialPurchaseCost ||
          parsedLandingCost !== initialLandingCost ||
          parsedVatTax !== initialVatTax)));

  const buildPayload = () => ({
    brand: brand.trim(),
    name: name.trim(),
    sku: sku.trim() || undefined,
    concentration,
    size_variant: sizeVariant.trim() || '100ML',
    gender: gender || undefined,
    perfume_type: perfumeType || undefined,
    category_name: categoryName.trim() || 'General',
    barcode: isEdit ? barcode.trim() : barcode.trim() || undefined,
    photo_url: isEdit ? photoUrl.trim() : photoUrl.trim() || undefined,
    gross_weight: grossWeight ? Number(grossWeight) : undefined,
    top_notes: parseCsvNotes(topNotesText),
    heart_notes: parseCsvNotes(heartNotesText),
    base_notes: parseCsvNotes(baseNotesText),
    main_accords: parseCsvNotes(mainAccordsText),
    manual_verify_allowed: isOwner ? manualVerifyAllowed : undefined,
    is_bundle: isBundle,
    bundle_components: isBundle ? bundleComponents : [],
    low_stock_threshold: Number(lowStockThreshold) || 3,
    batch_tracked: isEdit ? (initialProduct?.batch_tracked ?? true) : true,
    ...(canViewCost && (isEdit || hasAnyCostInput)
      ? {
          purchase_cost: parsedPurchaseCost,
          landing_cost: parsedLandingCost,
          vat_tax: parsedVatTax,
          avg_cost: avgCostNum,
        }
      : {}),
    ...(canEditPrices
      ? {
          selling_price: retailNum,
          wholesale_type: wholesaleType,
          wholesale_price: effectiveWholesaleNum,
        }
      : {}),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedBrand = brand.trim();
    const trimmedName = name.trim();
    const trimmedSku = sku.trim();
    const trimmedBarcode = barcode.trim();

    if (!trimmedBrand || !trimmedName) {
      setError('Brand and Product Name are required.');
      return;
    }
    if (canEditPrices && (!Number.isFinite(retailNum) || retailNum <= 0)) {
      setError('Retail Price must be greater than zero.');
      return;
    }
    if (canEditPrices && wholesaleType === 'separate') {
      const wsNum = Number(wholesalePrice);
      if (!Number.isFinite(wsNum) || wsNum <= 0) {
        setError('Enter a valid Separate Wholesale Price.');
        return;
      }
    }

    if (trimmedSku) {
      const dupSku = products.find(
        (p) =>
          p.id !== initialProduct?.id &&
          p.active !== false &&
          p.sku.trim().toLowerCase() === trimmedSku.toLowerCase()
      );
      if (dupSku) {
        setError(`SKU "${trimmedSku}" is already assigned to ${dupSku.display_name}.`);
        return;
      }
    }
    if (trimmedBarcode) {
      const dupBarcode = products.find(
        (p) =>
          p.id !== initialProduct?.id &&
          p.active !== false &&
          p.barcode &&
          p.barcode.trim().toLowerCase() === trimmedBarcode.toLowerCase()
      );
      if (dupBarcode) {
        setError(
          `Barcode "${trimmedBarcode}" is already assigned to ${dupBarcode.display_name} (${dupBarcode.sku}).`
        );
        return;
      }
    }

    if (isBundle && bundleComponents.length === 0) {
      setError('Add at least one component SKU for a bundle product.');
      return;
    }

    // If prices or cost changed during Edit Product, show summary confirmation step
    if (pricesChangedInEdit && !confirmPriceStep) {
      setConfirmPriceStep(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildPayload();
      if (isEdit && initialProduct) {
        await onSubmitEdit(initialProduct.id, {
          ...payload,
          ...(pricesChangedInEdit
            ? { price_change_reason: priceChangeReason.trim() || 'Manual pricing update' }
            : {}),
        });
      } else {
        await onSubmitCreate(payload);
      }
    } catch (err: any) {
      setError(err.message || (isEdit ? 'Failed to update product' : 'Failed to create product'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputCls =
    'w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-xs text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]';

  const projRetailProfit = !costMissing && retailNum > 0 ? retailNum - avgCostNum : null;
  const projRetailMargin =
    !costMissing && retailNum > 0 ? ((retailNum - avgCostNum) / retailNum) * 100 : null;
  const projWsProfit =
    !costMissing && effectiveWholesaleNum > 0 ? effectiveWholesaleNum - avgCostNum : null;
  const projWsMargin =
    !costMissing && effectiveWholesaleNum > 0
      ? ((effectiveWholesaleNum - avgCostNum) / effectiveWholesaleNum) * 100
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="pricing-product-form-modal"
    >
      <div
        className="bg-[var(--card)] border border-[var(--border)] w-full max-w-4xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">
              {confirmPriceStep
                ? 'Confirm Product & Price Update'
                : isEdit
                ? `Edit Product: ${initialProduct?.display_name}`
                : 'Add New Product'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {confirmPriceStep
                ? 'Review cost, selling price, and projected margin before saving'
                : 'Manage product details, landed cost breakdown, and retail/wholesale pricing'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          {confirmPriceStep && isEdit ? (
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] divide-y divide-[var(--border)]">
                {canViewCost && (
                  <div className="px-3.5 py-2.5 flex justify-between items-center">
                    <span className="text-[var(--text-secondary)]">Total Landed Cost</span>
                    <span className="font-mono font-bold text-[var(--text)]">
                      {initialAvgCost > 0 ? `\u09F3${initialAvgCost.toLocaleString()}` : 'Pending'} &rarr;{' '}
                      {costMissing ? 'Cost Pending' : `\u09F3${avgCostNum.toLocaleString()}`}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2.5 flex justify-between items-center">
                  <span className="text-[var(--text-secondary)]">Retail Price</span>
                  <span className="font-mono font-bold text-[var(--text)]">
                    &#2547;{initialRetailNum.toLocaleString()} &rarr; &#2547;{retailNum.toLocaleString()}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between items-center">
                  <span className="text-[var(--text-secondary)]">
                    Wholesale Price ({wholesaleType === 'same_as_retail' ? 'Same as Retail' : 'Separate'})
                  </span>
                  <span className="font-mono font-bold text-[var(--text)]">
                    &#2547;{initialWholesaleNum.toLocaleString()} &rarr; &#2547;{effectiveWholesaleNum.toLocaleString()}
                  </span>
                </div>
                {canViewCost && (
                  <div className="px-3.5 py-2.5 flex justify-between items-center">
                    <span className="text-[var(--text-secondary)]">Projected Retail / Wholesale Margin</span>
                    <span className="font-mono font-bold text-[var(--text)]">
                      <span
                        className={
                          projRetailMargin !== null && projRetailMargin <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {costMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projRetailProfit)} (${formatMarginPct(projRetailMargin)})`}
                      </span>
                      {' / '}
                      <span
                        className={
                          projWsMargin !== null && projWsMargin <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {costMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projWsProfit)} (${formatMarginPct(projWsMargin)})`}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Note / Reason (optional)
                </label>
                <input
                  type="text"
                  value={priceChangeReason}
                  onChange={(e) => setPriceChangeReason(e.target.value)}
                  placeholder="Optional note for audit trail (defaults to Manual pricing update)"
                  className={inputCls}
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-red)]"
                  style={{
                    background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-5 space-y-6 overflow-y-auto flex-1">
              {/* Section 1: Product Information */}
              <section className="space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                    1. Product Information
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isBundle}
                      onChange={(e) => setIsBundle(e.target.checked)}
                      className="rounded border-[var(--border)]"
                    />
                    Bundle / Combo Product
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Brand *</label>
                    <input
                      required
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="e.g. Khadlaj"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Product Name *</label>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Karus Gold Absolu"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">SKU</label>
                    <input
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      placeholder="Auto-generated if blank"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Concentration</label>
                    <select
                      value={concentration}
                      onChange={(e) => setConcentration(e.target.value as PerfumeConcentration)}
                      className={inputCls}
                    >
                      {CONCENTRATIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Size</label>
                    <input
                      value={sizeVariant}
                      onChange={(e) => setSizeVariant(e.target.value)}
                      placeholder="100ML"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Gender</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as any)}
                      className={inputCls}
                    >
                      <option value="">&#8212;</option>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Perfume Type</label>
                    <select
                      value={perfumeType}
                      onChange={(e) => setPerfumeType(e.target.value as any)}
                      className={inputCls}
                    >
                      <option value="">&#8212;</option>
                      {PERFUME_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Barcode (Optional) & Product Image (URL or Upload) side-by-side */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]">
                  <div>
                    <label className="flex items-center gap-1.5 font-semibold text-[var(--text)] mb-1">
                      <BarcodeIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Barcode <span className="text-[10px] font-normal text-[var(--text-muted)]">(Optional)</span>
                    </label>
                    <input
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      placeholder="Scan or enter barcode (optional; auto if blank)"
                      className={`${inputCls} bg-[var(--surface)] font-mono`}
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 font-semibold text-[var(--text)] mb-1">
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Product Image <span className="text-[10px] font-normal text-[var(--text-muted)]">(URL or Upload)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      {photoUrl && (
                        <img
                          src={photoUrl}
                          alt=""
                          className="w-8 h-8 rounded object-cover border border-[var(--border)] shrink-0"
                        />
                      )}
                      <input
                        value={photoUrl}
                        onChange={(e) => setPhotoUrl(e.target.value)}
                        placeholder="https://... image link"
                        className={`${inputCls} bg-[var(--surface)] flex-1`}
                      />
                      <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[11px] font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Category</label>
                    <input
                      value={categoryName}
                      onChange={(e) => setCategoryName(e.target.value)}
                      placeholder="e.g. Amber Gourmand"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Gross Weight (g)</label>
                    <input
                      value={grossWeight}
                      onChange={(e) => setGrossWeight(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="e.g. 250"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Top Notes (comma separated)</label>
                    <input
                      value={topNotesText}
                      onChange={(e) => setTopNotesText(e.target.value)}
                      placeholder="Bergamot, Saffron"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Heart Notes</label>
                    <input
                      value={heartNotesText}
                      onChange={(e) => setHeartNotesText(e.target.value)}
                      placeholder="Rose, Jasmine"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Base Notes</label>
                    <input
                      value={baseNotesText}
                      onChange={(e) => setBaseNotesText(e.target.value)}
                      placeholder="Oud, Amber, Vanilla"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Main Accords</label>
                    <input
                      value={mainAccordsText}
                      onChange={(e) => setMainAccordsText(e.target.value)}
                      placeholder="Woody, Sweet"
                      className={inputCls}
                    />
                  </div>
                </div>

                {isBundle && (
                  <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--text)] flex items-center gap-1.5">
                        <Boxes className="w-4 h-4 text-[var(--accent)]" />
                        Bundle Components
                      </span>
                      <button
                        type="button"
                        onClick={addBundleRow}
                        className="px-2.5 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                      >
                        + Add Component
                      </button>
                    </div>
                    {bundleComponents.map((comp, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-stretch sm:items-center">
                        <select
                          value={comp.component_product_id}
                          onChange={(e) => {
                            setBundleComponents((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      component_product_id: e.target.value,
                                    }
                                  : row
                              )
                            );
                          }}
                          className={`${inputCls} sm:col-span-8`}
                        >
                          {products
                            .filter((p) => !p.is_bundle && p.id !== initialProduct?.id)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.display_name} ({p.sku})
                              </option>
                            ))}
                        </select>
                        <div className="flex items-center gap-2 sm:contents">
                          <input
                            type="number"
                            min="1"
                            value={comp.quantity}
                            onChange={(e) =>
                              setBundleComponents((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) } : row
                                )
                              )
                            }
                            className={`${inputCls} flex-1 sm:col-span-3`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBundleComponents((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="sm:col-span-1 p-2 sm:p-1 text-[var(--status-red)] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {isOwner && (
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={manualVerifyAllowed}
                      onChange={(e) => setManualVerifyAllowed(e.target.checked)}
                      className="rounded border-[var(--border)]"
                    />
                    Allow Owner-approved manual counter verification (no-barcode item)
                  </label>
                )}
              </section>

              {/* Section 2: Inventory Information */}
              <section className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] border-b border-[var(--border)] pb-1.5">
                  2. Inventory Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block font-semibold text-[var(--text)] mb-1">Low Stock Threshold</label>
                    <input
                      type="number"
                      min="0"
                      value={lowStockThreshold}
                      onChange={(e) => setLowStockThreshold(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </section>

              {/* Section 3: Pricing Information */}
              <section className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] border-b border-[var(--border)] pb-1.5">
                  3. Pricing Information
                </h3>

                {canViewCost && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]">
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        Buying Cost (&#2547;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        data-testid="input-purchase-cost"
                        value={purchaseCost}
                        onChange={(e) => updateBreakdownField('purchase', e.target.value)}
                        placeholder="e.g. 2000"
                        className={`${inputCls} bg-[var(--surface)] font-mono font-bold`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        Landing Cost (&#2547;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        data-testid="input-landing-cost"
                        value={landingCost}
                        onChange={(e) => updateBreakdownField('landing', e.target.value)}
                        placeholder="e.g. 250"
                        className={`${inputCls} bg-[var(--surface)] font-mono font-bold`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        VAT &amp; Tax (&#2547;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        data-testid="input-vat-tax"
                        value={vatTax}
                        onChange={(e) => updateBreakdownField('vat', e.target.value)}
                        placeholder="e.g. 150"
                        className={`${inputCls} bg-[var(--surface)] font-mono font-bold`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--text)] mb-1">
                        Total Landed Cost (&#2547;)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        data-testid="input-total-landed-cost"
                        value={totalLandedCost}
                        onChange={(e) => setTotalLandedCost(e.target.value)}
                        placeholder="Auto or enter total"
                        className={`${inputCls} bg-[var(--surface)] font-mono font-bold`}
                      />
                      <div className="text-[10px] text-[var(--text-muted)] mt-1">
                        {hasBreakdownInput
                          ? `Buy + Land + VAT = \u09F3${(parsedPurchaseCost + parsedLandingCost + parsedVatTax).toLocaleString()}`
                          : costMissing
                          ? 'Cost Pending until entered'
                          : `Current cost: \u09F3${avgCostNum.toLocaleString()}`}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div className="space-y-2">
                    <label className="block font-semibold text-[var(--text)] mb-1">Retail Price (&#2547;) *</label>
                    <input
                      type="number"
                      required={canEditPrices}
                      disabled={!canEditPrices}
                      min="1"
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                      placeholder="e.g. 3400"
                      className={`${inputCls} font-mono font-bold disabled:opacity-60`}
                    />
                    {canViewCost && (
                      <div
                        data-testid="live-retail-margin"
                        className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between text-[11px]"
                      >
                        <span className="text-[var(--text-muted)] font-semibold">Retail Margin</span>
                        {costMissing || !Number.isFinite(retailNum) || retailNum <= 0 ? (
                          <span className="text-[var(--status-amber)] font-semibold">
                            {costMissing ? 'Cost Pending' : 'Enter retail price'}
                          </span>
                        ) : (
                          <span
                            className={`font-mono font-bold ${
                              (projRetailMargin ?? 0) <= 0
                                ? 'text-[var(--status-red)]'
                                : 'text-[var(--status-green)]'
                            }`}
                          >
                            {formatProfitTaka(projRetailProfit)} ({formatMarginPct(projRetailMargin)})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block font-semibold text-[var(--text)] mb-1">Wholesale Pricing Mode</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!canEditPrices}
                        onClick={() => setWholesaleType('same_as_retail')}
                        className={`py-1.5 px-2 rounded-lg border font-semibold cursor-pointer disabled:opacity-60 ${
                          wholesaleType === 'same_as_retail'
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                            : 'bg-[var(--surface-sunken)] text-[var(--text)] border-[var(--border)]'
                        }`}
                      >
                        Same as Retail
                      </button>
                      <button
                        type="button"
                        disabled={!canEditPrices}
                        onClick={() => setWholesaleType('separate')}
                        className={`py-1.5 px-2 rounded-lg border font-semibold cursor-pointer disabled:opacity-60 ${
                          wholesaleType === 'separate'
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                            : 'bg-[var(--surface-sunken)] text-[var(--text)] border-[var(--border)]'
                        }`}
                      >
                        Separate Price
                      </button>
                    </div>
                    {wholesaleType === 'separate' ? (
                      <input
                        type="number"
                        min="1"
                        required={canEditPrices}
                        disabled={!canEditPrices}
                        value={wholesalePrice}
                        onChange={(e) => setWholesalePrice(e.target.value)}
                        placeholder="Wholesale Price (&#2547;)"
                        className={`${inputCls} font-mono font-bold disabled:opacity-60`}
                      />
                    ) : (
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Uses Retail Price (&#2547;{sellingPrice ? Number(sellingPrice).toLocaleString() : '\u2014'})
                      </div>
                    )}
                    {canViewCost && (
                      <div
                        data-testid="live-wholesale-margin"
                        className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between text-[11px]"
                      >
                        <span className="text-[var(--text-muted)] font-semibold">Wholesale Margin</span>
                        {costMissing || effectiveWholesaleNum <= 0 ? (
                          <span className="text-[var(--status-amber)] font-semibold">
                            {costMissing ? 'Cost Pending' : 'Enter wholesale price'}
                          </span>
                        ) : (
                          <span
                            className={`font-mono font-bold ${
                              (projWsMargin ?? 0) <= 0
                                ? 'text-[var(--status-red)]'
                                : 'text-[var(--status-green)]'
                            }`}
                          >
                            {formatProfitTaka(projWsProfit)} ({formatMarginPct(projWsMargin)})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-red)]"
                  style={{
                    background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}

          <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface-sunken)] flex justify-end gap-2 shrink-0">
            {confirmPriceStep ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirmPriceStep(false);
                }}
                className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] cursor-pointer"
              >
                Back to Edit
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting
                ? 'Saving...'
                : confirmPriceStep
                ? 'Confirm & Save Changes'
                : pricesChangedInEdit
                ? 'Review Price & Save'
                : isEdit
                ? 'Save Changes'
                : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* -------------------- Reprice & Confirmation Modal -------------------- */
const RepriceConfirmationModal: React.FC<{
  row: PriceListRow;
  readOnly: boolean;
  canViewCost: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    product_id: string;
    new_selling_price: number;
    new_wholesale_price: number;
    wholesale_type: 'same_as_retail' | 'separate';
    avg_cost?: number;
    purchase_cost?: number;
    landing_cost?: number;
    vat_tax?: number;
    reason: string;
    is_manual: boolean;
  }) => Promise<void>;
}> = ({ row, readOnly, canViewCost, onClose, onConfirm }) => {
  const [purchaseCost, setPurchaseCost] = useState<string>(
    row.purchaseCost > 0 ? String(row.purchaseCost) : ''
  );
  const [landingCost, setLandingCost] = useState<string>(
    row.landingCost > 0 ? String(row.landingCost) : ''
  );
  const [vatTax, setVatTax] = useState<string>(
    row.vatTax > 0 ? String(row.vatTax) : ''
  );
  const [totalLandedCost, setTotalLandedCost] = useState<string>(
    row.avgCost > 0 ? String(row.avgCost) : ''
  );
  const [newRetailPrice, setNewRetailPrice] = useState<string>(String(row.retailPrice));
  const [wholesaleType, setWholesaleType] = useState<'same_as_retail' | 'separate'>(
    row.wholesaleType
  );
  const [newWholesalePrice, setNewWholesalePrice] = useState<string>(
    String(row.effectiveWholesalePrice)
  );
  const [reason, setReason] = useState<string>('');
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateCostPart = (field: 'purchase' | 'landing' | 'vat', val: string) => {
    const nextP = field === 'purchase' ? val : purchaseCost;
    const nextL = field === 'landing' ? val : landingCost;
    const nextV = field === 'vat' ? val : vatTax;
    if (field === 'purchase') setPurchaseCost(val);
    if (field === 'landing') setLandingCost(val);
    if (field === 'vat') setVatTax(val);

    if (nextP.trim() !== '' || nextL.trim() !== '' || nextV.trim() !== '') {
      const sum =
        (Math.max(0, Number(nextP) || 0)) +
        (Math.max(0, Number(nextL) || 0)) +
        (Math.max(0, Number(nextV) || 0));
      setTotalLandedCost(String(sum));
    } else {
      setTotalLandedCost('');
    }
  };

  const parsedPurchase = purchaseCost.trim() === '' ? 0 : Math.max(0, Number(purchaseCost) || 0);
  const parsedLanding = landingCost.trim() === '' ? 0 : Math.max(0, Number(landingCost) || 0);
  const parsedVat = vatTax.trim() === '' ? 0 : Math.max(0, Number(vatTax) || 0);
  const parsedAvgCost =
    totalLandedCost.trim() !== ''
      ? Math.max(0, Number(totalLandedCost) || 0)
      : parsedPurchase + parsedLanding + parsedVat;
  const projectedCostMissing = !Number.isFinite(parsedAvgCost) || parsedAvgCost <= 0;

  const parsedRetail = Number(newRetailPrice) || 0;
  const parsedWholesale =
    wholesaleType === 'same_as_retail' ? parsedRetail : Number(newWholesalePrice) || 0;

  const projectedRetailProfit =
    !projectedCostMissing && parsedRetail > 0 ? parsedRetail - parsedAvgCost : null;
  const projectedRetailMargin =
    !projectedCostMissing && parsedRetail > 0
      ? ((parsedRetail - parsedAvgCost) / parsedRetail) * 100
      : null;
  const projectedWholesaleProfit =
    !projectedCostMissing && parsedWholesale > 0 ? parsedWholesale - parsedAvgCost : null;
  const projectedWholesaleMargin =
    !projectedCostMissing && parsedWholesale > 0
      ? ((parsedWholesale - parsedAvgCost) / parsedWholesale) * 100
      : null;

  const handleProceedToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!Number.isFinite(parsedRetail) || parsedRetail <= 0) {
      setError('Retail price must be greater than zero.');
      return;
    }
    if (wholesaleType === 'separate' && (!Number.isFinite(parsedWholesale) || parsedWholesale <= 0)) {
      setError('Separate wholesale price must be greater than zero.');
      return;
    }
    setStep('confirm');
  };

  const handleAuthorize = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await onConfirm({
        product_id: row.product.id,
        new_selling_price: parsedRetail,
        new_wholesale_price: parsedWholesale,
        wholesale_type: wholesaleType,
        ...(canViewCost
          ? {
              avg_cost: parsedAvgCost,
              purchase_cost: parsedPurchase,
              landing_cost: parsedLanding,
              vat_tax: parsedVat,
            }
          : {}),
        reason: reason.trim() || 'Manual pricing update',
        is_manual: true,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to update price');
      setStep('edit');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-[var(--card)] border border-[var(--border)] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[var(--text)]">
              {readOnly
                ? 'Product Pricing Breakdown'
                : step === 'confirm'
                ? 'Confirm Price Authorization'
                : 'Edit Cost & Pricing'}
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              {row.product.display_name} &bull; {row.product.sku}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {step === 'edit' && !readOnly ? (
            <form onSubmit={handleProceedToConfirm} className="space-y-4">
              {canViewCost && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)]">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                      Buying Cost
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={purchaseCost}
                      onChange={(e) => updateCostPart('purchase', e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-mono font-bold text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                      Landing Cost
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={landingCost}
                      onChange={(e) => updateCostPart('landing', e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-mono font-bold text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                      VAT &amp; Tax
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={vatTax}
                      onChange={(e) => updateCostPart('vat', e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-mono font-bold text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">
                      Landed Cost
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={totalLandedCost}
                      onChange={(e) => setTotalLandedCost(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-mono font-bold text-[var(--text)]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text)] mb-1">
                    New Retail Price (&#2547;) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    data-testid="reprice-retail-input"
                    value={newRetailPrice}
                    onChange={(e) => setNewRetailPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] font-mono font-bold text-[var(--text)]"
                  />
                  <div className="text-[10px] text-[var(--text-muted)] mt-1">
                    Previous: &#2547;{row.retailPrice.toLocaleString()}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[var(--text)] mb-1">Wholesale Pricing Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setWholesaleType('same_as_retail')}
                      className={`py-1.5 px-2 rounded-lg border font-semibold cursor-pointer ${
                        wholesaleType === 'same_as_retail'
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--surface-sunken)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      Same as Retail
                    </button>
                    <button
                      type="button"
                      onClick={() => setWholesaleType('separate')}
                      className={`py-1.5 px-2 rounded-lg border font-semibold cursor-pointer ${
                        wholesaleType === 'separate'
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--surface-sunken)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      Separate Price
                    </button>
                  </div>
                  {wholesaleType === 'separate' && (
                    <input
                      type="number"
                      min="1"
                      required
                      value={newWholesalePrice}
                      onChange={(e) => setNewWholesalePrice(e.target.value)}
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] font-mono font-bold text-[var(--text)]"
                    />
                  )}
                </div>
              </div>

              {canViewCost && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      Retail Gross Margin
                    </div>
                    <div className="mt-1 font-mono font-bold text-[var(--text)]">
                      <span
                        className={
                          projectedRetailMargin !== null && projectedRetailMargin <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {projectedCostMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projectedRetailProfit)} (${formatMarginPct(projectedRetailMargin)})`}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      Wholesale Gross Margin
                    </div>
                    <div className="mt-1 font-mono font-bold text-[var(--text)]">
                      <span
                        className={
                          projectedWholesaleMargin !== null && projectedWholesaleMargin <= 0
                            ? 'text-[var(--status-red)]'
                            : 'text-[var(--status-green)]'
                        }
                      >
                        {projectedCostMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projectedWholesaleProfit)} (${formatMarginPct(projectedWholesaleMargin)})`}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[var(--text)] mb-1">
                  Reason (optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Optional note for cost/price update..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
                />
              </div>

              {error && (
                <div role="alert" className="px-3 py-2 rounded-lg text-xs font-semibold text-[var(--status-red)] bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white font-bold cursor-pointer"
                >
                  Review &amp; Confirm Changes
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4" data-testid="reprice-confirmation-dialog">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {canViewCost && (
                  <div className="px-3.5 py-2.5 flex justify-between items-center">
                    <span className="text-[var(--text-secondary)]">Total Landed Cost</span>
                    <span className="font-mono font-bold text-[var(--text)]">
                      {row.costMissing ? 'Pending' : `\u09F3${row.avgCost.toLocaleString()}`} &rarr;{' '}
                      {projectedCostMissing ? 'Cost Pending' : `\u09F3${parsedAvgCost.toLocaleString()}`}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2.5 flex justify-between items-center">
                  <span className="text-[var(--text-secondary)]">Retail Price</span>
                  <span className="font-mono font-bold text-[var(--text)]">
                    &#2547;{row.retailPrice.toLocaleString()} &rarr; &#2547;{parsedRetail.toLocaleString()}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between items-center">
                  <span className="text-[var(--text-secondary)]">Wholesale Price ({wholesaleType === 'same_as_retail' ? 'Same as Retail' : 'Separate'})</span>
                  <span className="font-mono font-bold text-[var(--text)]">
                    &#2547;{row.effectiveWholesalePrice.toLocaleString()} &rarr; &#2547;{parsedWholesale.toLocaleString()}
                  </span>
                </div>
                {canViewCost && (
                  <>
                    <div className="px-3.5 py-2.5 flex justify-between items-center">
                      <span className="text-[var(--text-secondary)]">Retail Gross Margin</span>
                      <span className="font-mono font-bold text-[var(--text)]">
                        {projectedCostMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projectedRetailProfit)} (${formatMarginPct(projectedRetailMargin)})`}
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 flex justify-between items-center">
                      <span className="text-[var(--text-secondary)]">Wholesale Gross Margin</span>
                      <span className="font-mono font-bold text-[var(--text)]">
                        {projectedCostMissing
                          ? 'Cost Pending'
                          : `${formatProfitTaka(projectedWholesaleProfit)} (${formatMarginPct(projectedWholesaleMargin)})`}
                      </span>
                    </div>
                  </>
                )}
                <div className="px-3.5 py-2.5 flex justify-between items-start gap-4">
                  <span className="text-[var(--text-secondary)] shrink-0">Reason</span>
                  <span className="text-right font-medium text-[var(--text)]">
                    {reason.trim() || 'Manual pricing update'}
                  </span>
                </div>
              </div>

              {error && (
                <div role="alert" className="px-3 py-2 rounded-lg text-xs font-semibold text-[var(--status-red)] bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setStep('edit')}
                    className="px-4 py-2 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] cursor-pointer"
                  >
                    Back to Edit
                  </button>
                )}
                {readOnly ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white font-bold cursor-pointer"
                  >
                    Close
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleAuthorize}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-white font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isSubmitting ? 'Authorizing...' : 'Confirm & Authorize Price'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
