import React, { useEffect, useMemo, useState } from 'react';
import {
  Package,
  MapPin,
  Layers,
  Scale,
  ShieldAlert,
  Boxes,
  Copy,
  Check,
  Scan,
  AlertTriangle,
  Warehouse as WarehouseIcon,
  ZoomIn,
  ZoomOut,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { BarcodeSvg } from '../common/BarcodeSvg';
import { OrderItem, Product, ProductBatch, Warehouse } from '../../types';

interface PackingProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: OrderItem | null;
  product: Product | null;
  allProducts: Product[];
  batches: ProductBatch[];
  warehouses: Warehouse[];
  scannedQty: number;
  packingNote?: string;
  orderInvoiceNumber?: string;
}

export const ProductThumbnail: React.FC<{
  photoUrl?: string;
  alt: string;
  sizeClass?: string;
  iconClass?: string;
}> = ({ photoUrl, alt, sizeClass = 'w-14 h-14', iconClass = 'w-6 h-6' }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  if (photoUrl && !imgError) {
    return (
      <img
        src={photoUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-lg object-cover border border-[var(--border)] bg-[var(--surface-sunken)] shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-center text-[var(--text-muted)] shrink-0`}
      aria-label={alt}
    >
      <Package className={iconClass} />
    </div>
  );
};

export const PackingProductModal: React.FC<PackingProductModalProps> = ({
  isOpen,
  onClose,
  item,
  product,
  allProducts,
  batches,
  warehouses,
  scannedQty,
  packingNote,
  orderInvoiceNumber,
}) => {
  const [zoomPhoto, setZoomPhoto] = useState(false);
  const [copiedCode, setCopiedCode] = useState<'barcode' | 'sku' | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setZoomPhoto(false);
      setCopiedCode(null);
    }
  }, [isOpen, item?.product_id]);

  const productName = product?.display_name || item?.product_name || 'Product Details';
  const sku = product?.sku || item?.sku || '';
  const barcode = product?.barcode || item?.barcode || '';
  const orderQty = item?.quantity || 1;
  const remainingToScan = Math.max(0, orderQty - scannedQty);
  const isVerified = scannedQty >= orderQty;

  // Resolve warehouse stock rows with shelf locations
  const warehouseRows = useMemo(() => {
    const stockLevels = product?.stock_by_warehouse || [];
    const byId = new Map(stockLevels.map(w => [w.warehouse_id, w]));

    const knownWarehouses: Warehouse[] =
      warehouses.length > 0
        ? warehouses
        : [
            { id: 'wh_shop', name: 'Shop Floor', is_default_fulfillment: true },
            { id: 'wh_main', name: 'Main / Back-Store' },
          ];

    // Include any extra warehouses present in stock_by_warehouse
    const extraIds: Warehouse[] = stockLevels
      .filter(s => !knownWarehouses.some(w => w.id === s.warehouse_id))
      .map(s => ({ id: s.warehouse_id, name: s.warehouse_name || s.warehouse_id }));

    return [...knownWarehouses, ...extraIds].map(wh => {
      const level = byId.get(wh.id);
      const shelfLocation =
        wh.id === 'wh_shop'
          ? product?.location_shop
          : wh.id === 'wh_main'
            ? product?.location_main
            : undefined;
      return {
        warehouse_id: wh.id,
        warehouse_name: level?.warehouse_name || wh.name,
        is_default: Boolean(wh.is_default_fulfillment || wh.id === 'wh_shop'),
        shelf_location: shelfLocation?.trim() || '',
        on_hand: level?.on_hand ?? 0,
        reserved: level?.reserved ?? 0,
        available: level?.available ?? 0,
      };
    });
  }, [product, warehouses]);

  // Smart pick-from recommendation based on remaining quantity to pack and on-hand stock
  const pickGuidance = useMemo(() => {
    const needed = Math.max(1, remainingToScan || orderQty);
    const shopRow = warehouseRows.find(w => w.warehouse_id === 'wh_shop' || w.is_default);
    const mainRow = warehouseRows.find(w => w.warehouse_id === 'wh_main');
    const anyWithStock = warehouseRows.find(w => w.on_hand >= needed) || warehouseRows.find(w => w.on_hand > 0);

    if (shopRow && shopRow.on_hand >= needed) {
      return {
        tone: 'green' as const,
        headline: `Pick ${needed} unit(s) from ${shopRow.warehouse_name}`,
        detail: shopRow.shelf_location
          ? `Go to Shelf ${shopRow.shelf_location} (${shopRow.on_hand} on hand)`
          : `No shelf code assigned yet on ${shopRow.warehouse_name} (${shopRow.on_hand} on hand)`,
      };
    }

    if (mainRow && mainRow.on_hand >= needed) {
      return {
        tone: 'amber' as const,
        headline: `Shop Floor short (${shopRow?.on_hand ?? 0} on hand) — Pull from ${mainRow.warehouse_name}`,
        detail: mainRow.shelf_location
          ? `Main Store Location: ${mainRow.shelf_location} (${mainRow.on_hand} on hand)`
          : `Check ${mainRow.warehouse_name} (${mainRow.on_hand} on hand · shelf unassigned)`,
      };
    }

    if (anyWithStock) {
      return {
        tone: 'amber' as const,
        headline: `Check ${anyWithStock.warehouse_name} (${anyWithStock.on_hand} on hand)`,
        detail: anyWithStock.shelf_location
          ? `Location: ${anyWithStock.shelf_location}`
          : 'Shelf code not set — verify bottle & batch visually',
      };
    }

    return {
      tone: 'muted' as const,
      headline: 'Check Physical Shelf / Stock Count',
      detail:
        shopRow?.shelf_location || mainRow?.shelf_location
          ? `Assigned shelves — Shop: ${shopRow?.shelf_location || '—'} · Main: ${mainRow?.shelf_location || '—'}`
          : 'No warehouse shelf location assigned on this product yet.',
    };
  }, [warehouseRows, remainingToScan, orderQty]);

  // Active FIFO batches for this product
  const activeBatches = useMemo(() => {
    if (!product?.id) return [];
    return batches
      .filter(b => b.product_id === product.id && b.quantity_remaining > 0)
      .sort((a, b) => {
        const da = new Date(a.received_at || a.import_date || a.created_at).getTime();
        const db = new Date(b.received_at || b.import_date || b.created_at).getTime();
        return da - db;
      });
  }, [batches, product?.id]);

  // Bundle components resolved with locations
  const bundleComponents = useMemo(() => {
    if (!product?.is_bundle || !product.bundle_components?.length) return [];
    return product.bundle_components.map(comp => {
      const compProd = allProducts.find(p => p.id === comp.component_product_id);
      return {
        ...comp,
        product: compProd || null,
        totalQtyNeeded: comp.quantity * orderQty,
      };
    });
  }, [product, allProducts, orderQty]);

  // Physical weight & handling specs
  const perUnitWeight = product?.gross_weight && product.gross_weight > 0 ? product.gross_weight : null;
  const totalItemWeight = perUnitWeight ? perUnitWeight * orderQty : null;

  const sizeUpper = (product?.size_variant || '').toUpperCase();
  const isHeavyOrLarge =
    Boolean(product?.is_bundle) ||
    (perUnitWeight !== null && perUnitWeight >= 500) ||
    sizeUpper.includes('150') ||
    sizeUpper.includes('200') ||
    orderQty >= 2;

  const handleCopy = async (kind: 'barcode' | 'sku', text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedCode(kind);
      setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  if (!item) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <div className="flex items-center gap-2 flex-wrap">
          <span>Packing Product Inspector</span>
          {orderInvoiceNumber && (
            <span className="text-[11px] font-num font-semibold px-2 py-0.5 rounded bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--accent)]">
              {orderInvoiceNumber}
            </span>
          )}
        </div>
      }
      subtitle={undefined}
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <div className="text-xs font-num">
            {isVerified ? (
              <span className="inline-flex items-center gap-1.5 font-bold text-[var(--status-green)]">
                <CheckCircle2 className="w-4 h-4" />
                Verified ({scannedQty} / {orderQty})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-amber)]">
                <Scan className="w-4 h-4" />
                Packed {scannedQty} / {orderQty} ({remainingToScan} remaining)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Identity & Visual Bottle Verification */}
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <div className="relative shrink-0">
            <ProductThumbnail
              photoUrl={product?.photo_url}
              alt={productName}
              sizeClass={zoomPhoto ? 'w-52 h-52 sm:w-60 sm:h-60' : 'w-28 h-28 sm:w-32 sm:h-32'}
              iconClass="w-10 h-10"
            />
            {product?.photo_url && (
              <button
                type="button"
                onClick={() => setZoomPhoto(z => !z)}
                className="mt-1.5 w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                {zoomPhoto ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
                <span>{zoomPhoto ? 'Normal Size' : 'Zoom'}</span>
              </button>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-2.5">
            <div>
              <h4 className="text-lg sm:text-xl font-bold text-[var(--text)] leading-snug">
                {productName}
              </h4>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs font-medium text-[var(--text-secondary)]">
                {[product?.brand, product?.concentration, product?.size_variant, product?.gender]
                  .filter(Boolean)
                  .map((val, idx) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span className={idx === 1 ? 'text-[var(--accent)] font-semibold' : ''}>{val}</span>
                    </React.Fragment>
                  ))}
                {product?.is_bundle && (
                  <>
                    {(product?.brand || product?.concentration || product?.size_variant || product?.gender) && (
                      <span aria-hidden="true">·</span>
                    )}
                    <span className="font-bold text-[var(--status-amber)]">Combo / Bundle</span>
                  </>
                )}
              </div>
            </div>

            {/* Order Quantity + SKU / Barcode quick strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Qty to Pack
                </div>
                <div className="text-base font-num font-bold text-[var(--text)] mt-0.5">
                  {orderQty} unit{orderQty === 1 ? '' : 's'}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>SKU</span>
                  {sku && (
                    <button
                      type="button"
                      onClick={() => handleCopy('sku', sku)}
                      className="text-[var(--accent)] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                    >
                      {copiedCode === 'sku' ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                    </button>
                  )}
                </div>
                <div className="text-xs font-num font-semibold text-[var(--text)] mt-1 truncate">
                  {sku || '—'}
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Barcode</span>
                  {barcode && (
                    <button
                      type="button"
                      onClick={() => handleCopy('barcode', barcode)}
                      className="text-[var(--accent)] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                    >
                      {copiedCode === 'barcode' ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                    </button>
                  )}
                </div>
                <div className="text-xs font-num font-semibold text-[var(--text)] mt-1 truncate">
                  {barcode || 'No barcode'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Smart Pick Guidance Banner */}
        <div
          className={`p-3 rounded-xl border flex items-start gap-2.5 ${
            pickGuidance.tone === 'green'
              ? 'bg-[color-mix(in_srgb,var(--status-green)_10%,var(--surface))] border-[color-mix(in_srgb,var(--status-green)_32%,transparent)]'
              : pickGuidance.tone === 'amber'
                ? 'bg-[color-mix(in_srgb,var(--status-amber)_10%,var(--surface))] border-[color-mix(in_srgb,var(--status-amber)_35%,transparent)]'
                : 'bg-[var(--surface-sunken)] border-[var(--border)]'
          }`}
        >
          <MapPin
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              pickGuidance.tone === 'green'
                ? 'text-[var(--status-green)]'
                : pickGuidance.tone === 'amber'
                  ? 'text-[var(--status-amber)]'
                  : 'text-[var(--text-muted)]'
            }`}
          />
          <div className="text-xs">
            <div className="font-bold text-[var(--text)]">{pickGuidance.headline}</div>
            <div className="text-[var(--text-secondary)] mt-0.5 font-medium">{pickGuidance.detail}</div>
          </div>
        </div>

        {/* Warehouse Shelf Locations & Live Stock */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            <WarehouseIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Warehouse Locations &amp; Stock</span>
          </div>
          <div className="border border-[var(--border)] rounded-xl overflow-x-auto">
            <table className="w-full min-w-[480px] text-xs">
              <thead>
                <tr className="bg-[var(--surface-sunken)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] text-left">
                  <th className="px-3 py-2">Warehouse</th>
                  <th className="px-3 py-2">Shelf / Bin Location</th>
                  <th className="px-3 py-2 text-right font-num">On Hand</th>
                  <th className="px-3 py-2 text-right font-num">Reserved</th>
                  <th className="px-3 py-2 text-right font-num">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] bg-[var(--card)]">
                {warehouseRows.map(row => (
                  <tr key={row.warehouse_id}>
                    <td className="px-3 py-2 font-semibold text-[var(--text)]">
                      <span>{row.warehouse_name}</span>
                      {row.is_default && (
                        <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] text-[var(--accent)]">
                          Primary
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {row.shelf_location ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] border border-[color-mix(in_srgb,var(--accent)_28%,transparent)] text-[var(--accent)] font-num font-bold">
                          <MapPin className="w-3 h-3" />
                          {row.shelf_location}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Not assigned</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-num font-bold text-[var(--text)]">
                      {row.on_hand}
                    </td>
                    <td className="px-3 py-2 text-right font-num text-[var(--text-secondary)]">
                      {row.reserved}
                    </td>
                    <td className="px-3 py-2 text-right font-num font-semibold text-[var(--status-green)]">
                      {row.available}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bundle Components Breakdown (if combo product) */}
        {bundleComponents.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--status-amber)]">
              <Boxes className="w-3.5 h-3.5" />
              <span>Bundle Contents ({bundleComponents.length} Components to Pack)</span>
            </div>
            <div className="border border-[color-mix(in_srgb,var(--status-amber)_30%,var(--border))] rounded-xl divide-y divide-[var(--border)] bg-[var(--card)] overflow-hidden">
              {bundleComponents.map((comp, idx) => (
                <div key={idx} className="px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ProductThumbnail
                      photoUrl={comp.product?.photo_url}
                      alt={comp.product?.display_name || comp.component_product_id}
                      sizeClass="w-10 h-10"
                      iconClass="w-4 h-4"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text)] truncate">
                        {comp.product?.display_name || comp.component_product_id}
                      </div>
                      <div className="text-[11px] font-num text-[var(--text-secondary)] flex flex-wrap items-center gap-2 mt-0.5">
                        {comp.product?.sku && <span>SKU: {comp.product.sku}</span>}
                        {comp.product?.location_shop && (
                          <span className="text-[var(--accent)] font-semibold">
                            Shop: {comp.product.location_shop}
                          </span>
                        )}
                        {comp.product?.location_main && (
                          <span>Main: {comp.product.location_main}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-num font-bold text-[var(--text)]">
                      Pack {comp.totalQtyNeeded} unit{comp.totalQtyNeeded === 1 ? '' : 's'}
                    </div>
                    <div className="text-[10px] font-num text-[var(--text-muted)]">
                      ({comp.quantity}/bundle)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Order Batch Allocation & Active FIFO Batches */}
        {((item.allocations && item.allocations.length > 0) || item.batch_code || activeBatches.length > 0) && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                {item.allocations && item.allocations.length > 0
                  ? 'Assigned Order Batch Lots'
                  : 'Available Stock Batches (FIFO Pick Order)'}
              </span>
            </div>

            {item.allocations && item.allocations.length > 0 ? (
              <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)] bg-[var(--card)]">
                {item.allocations.map((alloc, i) => (
                  <div key={i} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-num font-bold text-[var(--text)]">{alloc.batch_code}</span>
                      {alloc.location && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-sunken)] border border-[var(--border)] font-num text-[11px] text-[var(--accent)] font-semibold">
                          Loc: {alloc.location}
                        </span>
                      )}
                      {alloc.maturation_status === 'MATURING' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--status-amber)_12%,transparent)] text-[var(--status-amber)] text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          Maturing Batch
                        </span>
                      )}
                    </div>
                    <span className="font-num font-bold text-[var(--text)]">Qty: {alloc.quantity}</span>
                  </div>
                ))}
              </div>
            ) : item.batch_code ? (
              <div className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs font-num font-semibold text-[var(--text)]">
                Batch: {item.batch_code}
              </div>
            ) : (
              <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)] bg-[var(--card)] max-h-40 overflow-y-auto">
                {activeBatches.slice(0, 5).map(b => (
                  <div key={b.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-num font-bold text-[var(--text)]">{b.batch_code}</span>
                        {b.warehouse_name && (
                          <span className="text-[11px] text-[var(--text-secondary)]">{b.warehouse_name}</span>
                        )}
                        {b.location && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--surface-sunken)] border border-[var(--border)] font-num text-[10px] text-[var(--accent)] font-semibold">
                            {b.location}
                          </span>
                        )}
                        {b.maturation_status === 'MATURING' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--status-amber)_12%,transparent)] text-[var(--status-amber)] text-[10px] font-bold">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            Maturing
                          </span>
                        )}
                      </div>
                      {(b.expiry_date || b.best_before_date) && (
                        <div className="text-[10px] font-num text-[var(--text-muted)] mt-0.5">
                          Best Before: {b.expiry_date || b.best_before_date}
                        </div>
                      )}
                    </div>
                    <span className="font-num font-bold text-[var(--text)] shrink-0">
                      {b.quantity_remaining} left
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Packing Protection, Weight & Special Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <Scale className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Weight &amp; Box Sizing</span>
            </div>
            <div className="text-xs text-[var(--text)] font-num font-semibold">
              {perUnitWeight
                ? `${perUnitWeight} g / unit (${totalItemWeight} g for Qty ${orderQty})`
                : 'Gross weight not set (est. ~350 g / bottle)'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {isHeavyOrLarge
                ? 'Recommended: Heavy cushioning + Medium/Large box'
                : 'Recommended: Standard 100ml box with neck & base wrap'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-amber)]" />
              <span>Handling &amp; Verification</span>
            </div>
            <div className="text-xs font-semibold text-[var(--text)]">
              Glass Perfume Bottle — Double Bubble Wrap &amp; Fragile Seal
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {product?.manual_verify_allowed
                ? 'Manual verification approved by Owner if factory barcode is missing.'
                : 'Scan bottle/box barcode to verify exact SKU & size before sealing.'}
            </div>
          </div>
        </div>

        {packingNote && (
          <div className="p-3 rounded-xl bg-[color-mix(in_srgb,var(--status-amber)_12%,var(--surface))] border border-[color-mix(in_srgb,var(--status-amber)_35%,transparent)] text-xs">
            <div className="flex items-center gap-1.5 font-bold uppercase text-[10px] text-[var(--status-amber)]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Order Packing Note</span>
            </div>
            <p className="mt-1 font-medium text-[var(--text)] whitespace-pre-wrap">{packingNote}</p>
          </div>
        )}

        {/* Scannable Barcode Reference */}
        {barcode && (
          <div className="p-3 rounded-xl border border-[var(--border)] bg-white flex flex-col items-center justify-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Reference Barcode ({barcode})
            </div>
            <BarcodeSvg value={barcode} height={42} width={1.6} displayValue={true} />
          </div>
        )}
      </div>
    </Modal>
  );
};
