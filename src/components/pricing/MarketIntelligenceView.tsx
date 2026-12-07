import React, { useState, useMemo } from 'react';
import { PageHeader } from '../common/PageHeader';
import {
  Building,
  Search,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  X,
  RefreshCw,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { CompetitorPriceRecord } from '../../types';

type DateRangePreset = '7d' | '30d' | '90d' | 'custom' | 'all';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const MarketIntelligenceView: React.FC = () => {
  const {
    products,
    competitorPrices,
    recordCompetitorPrice,
    deleteCompetitorPrice,
    focusProductInPricing,
  } = useApp();
  const { can } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [competitorFilter, setCompetitorFilter] = useState<string>('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [matchFilter, setMatchFilter] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  // Competitor Price Modal
  const [showCompModal, setShowCompModal] = useState(false);
  const [compProductId, setCompProductId] = useState<string>(products[0]?.id || 'unmatched');
  const [compProductName, setCompProductName] = useState<string>('');
  const [compName, setCompName] = useState('Sundora');
  const [customCompName, setCustomCompName] = useState('');
  const [compPrice, setCompPrice] = useState<string>('');
  const [compUrl, setCompUrl] = useState('');
  const [compInStock, setCompInStock] = useState(true);
  const [compNotes, setCompNotes] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const productsById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const isRecordMatched = (cp: CompetitorPriceRecord): boolean => {
    if (cp.matching_status === 'unmatched') return false;
    if (!cp.product_id) return false;
    return productsById.has(cp.product_id);
  };

  // Active unique competitors
  const activeCompetitors = useMemo(() => {
    const set = new Set<string>();
    competitorPrices.forEach((cp) => {
      if (cp.competitor_name) set.add(cp.competitor_name);
    });
    return Array.from(set).sort();
  }, [competitorPrices]);

  const unmatchedCount = useMemo(
    () => competitorPrices.filter((cp) => !isRecordMatched(cp)).length,
    [competitorPrices, productsById]
  );

  const recent7dCount = useMemo(() => {
    const now = Date.now();
    return competitorPrices.filter((cp) => {
      const d = cp.recorded_at ? new Date(cp.recorded_at).getTime() : NaN;
      return Number.isFinite(d) && now - d <= 7 * 86400000;
    }).length;
  }, [competitorPrices]);

  const filteredCompetitors = useMemo(() => {
    const now = Date.now();
    const q = searchTerm.trim().toLowerCase();

    return competitorPrices.filter((cp) => {
      const matchedProd = cp.product_id ? productsById.get(cp.product_id) : undefined;
      const compProdLabel = String(cp.competitor_product_name || cp.product_name || '').toLowerCase();
      const matchedName = String(matchedProd?.display_name || cp.product_name || '').toLowerCase();
      const compNameStr = String(cp.competitor_name || '').toLowerCase();
      const cpSku = String(matchedProd?.sku || cp.sku || '').toLowerCase();

      const matchesSearch =
        !q ||
        compProdLabel.includes(q) ||
        matchedName.includes(q) ||
        compNameStr.includes(q) ||
        cpSku.includes(q);
      if (!matchesSearch) return false;

      if (competitorFilter !== 'all' && cp.competitor_name !== competitorFilter) return false;

      const matched = isRecordMatched(cp);
      if (matchFilter === 'matched' && !matched) return false;
      if (matchFilter === 'unmatched' && matched) return false;

      if (stockFilter === 'in_stock' && cp.in_stock === false) return false;
      if (stockFilter === 'out_of_stock' && cp.in_stock !== false) return false;

      const ts = cp.recorded_at ? new Date(cp.recorded_at).getTime() : NaN;
      if (datePreset === '7d') {
        if (!Number.isFinite(ts) || now - ts > 7 * 86400000) return false;
      } else if (datePreset === '30d') {
        if (!Number.isFinite(ts) || now - ts > 30 * 86400000) return false;
      } else if (datePreset === '90d') {
        if (!Number.isFinite(ts) || now - ts > 90 * 86400000) return false;
      } else if (datePreset === 'custom') {
        const dayStr = cp.recorded_at ? cp.recorded_at.slice(0, 10) : '';
        if (customFrom && dayStr < customFrom) return false;
        if (customTo && dayStr > customTo) return false;
      }

      return true;
    });
  }, [
    competitorPrices,
    productsById,
    searchTerm,
    competitorFilter,
    matchFilter,
    stockFilter,
    datePreset,
    customFrom,
    customTo,
  ]);

  const openModal = () => {
    setModalError(null);
    setCompProductId(products[0]?.id || 'unmatched');
    setCompProductName('');
    setCompPrice('');
    setCompUrl('');
    setCompInStock(true);
    setCompNotes('');
    setShowCompModal(true);
  };

  const handleLogCompetitorPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const parsedPrice = Number(compPrice);
    const resolvedCompName = compName === 'Other' ? customCompName.trim() : compName.trim();
    if (!resolvedCompName) {
      setModalError('Competitor name is required.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setModalError('Observed competitor price must be greater than zero.');
      return;
    }
    if (compProductId === 'unmatched' && !compProductName.trim()) {
      setModalError('Enter the competitor product title when logging an unmatched product.');
      return;
    }

    setIsSubmitting(true);
    try {
      await recordCompetitorPrice({
        product_id: compProductId === 'unmatched' ? null : compProductId,
        competitor_product_name: compProductName.trim() || undefined,
        competitor_name: resolvedCompName,
        competitor_price: parsedPrice,
        competitor_url: compUrl.trim() || undefined,
        in_stock: compInStock,
        notes: compNotes.trim() || undefined,
      });
      setShowCompModal(false);
    } catch (err: any) {
      setModalError(err.message || 'Failed to log competitor price');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setPageError(null);
    try {
      await deleteCompetitorPrice(id);
      setConfirmDeleteId(null);
    } catch (err: any) {
      setPageError(err.message || 'Failed to delete competitor observation');
    }
  };

  const nowMs = Date.now();

  return (
    <div className="erp-page-workspace space-y-5" id="market-intelligence-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow="Product & Pricing"
          title="Market Intelligence"
          desc="Competitor price observations, catalog matching, availability tracking, and historical comparisons"
        />
        {can('manage_pricing') && (
          <button
            onClick={openModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[var(--accent)] text-white hover:opacity-90 shadow-2xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Log Competitor Price
          </button>
        )}
      </div>

      {pageError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-lg border text-xs font-semibold"
          style={{
            background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
            borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
            color: 'var(--status-red)',
          }}
        >
          <span>{pageError}</span>
          <button onClick={() => setPageError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Active Competitors</span>
            <Building className="w-4 h-4 text-[var(--status-teal)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-teal)] tabular-nums">
            {activeCompetitors.length} retailers
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Tracked market sources</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Tracked Price Records</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--status-green)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--text)] tabular-nums">
            {competitorPrices.length} records
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            Showing {filteredCompetitors.length} matching current filters
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Recently Updated</span>
            <RefreshCw className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--accent)] tabular-nums">
            {recent7dCount} records
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Recorded within 7 days</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Unmatched Products</span>
            <AlertTriangle className="w-4 h-4 text-[var(--status-amber)]" />
          </div>
          <div
            data-testid="unmatched-products-kpi"
            className={`text-2xl font-bold tabular-nums ${
              unmatchedCount > 0 ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'
            }`}
          >
            {unmatchedCount} items
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            {unmatchedCount > 0
              ? 'Not linked to a Mirage catalog SKU'
              : 'All tracked records matched to catalog'}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search competitor, SKU, or product..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by competitor"
              value={competitorFilter}
              onChange={(e) => setCompetitorFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Competitors</option>
              {activeCompetitors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <select
                aria-label="Filter by date range"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
              >
                <option value="all">All Historical Records</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
                <option value="custom">Custom Date Range</option>
              </select>
            </div>

            <select
              aria-label="Filter by matching status"
              value={matchFilter}
              onChange={(e) => setMatchFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Match Statuses</option>
              <option value="matched">Matched Only</option>
              <option value="unmatched">Unmatched Only</option>
            </select>

            <select
              aria-label="Filter by availability"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
            >
              <option value="all">All Availability</option>
              <option value="in_stock">In Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border)] text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">Observation Date Range:</span>
            <label className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              From
              <input
                type="date"
                aria-label="Custom date from"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              To
              <input
                type="date"
                aria-label="Custom date to"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
              />
            </label>
          </div>
        )}
      </div>

      {/* Competitor Data Table */}
      <div className="dense-table-container">
        <div className="dense-table-scroll overflow-x-auto">
          <table className="dense-table w-full min-w-[1120px]">
            <thead className="bg-[var(--surface-sunken)] border-b border-[var(--border)] text-[11px] text-[var(--text-muted)] uppercase font-bold tracking-wider">
              <tr>
                <th className="px-3.5 py-2.5 text-left">Competitor</th>
                <th className="px-3.5 py-2.5 text-left">Competitor Product</th>
                <th className="px-3.5 py-2.5 text-left">Matched Mirage Product / SKU</th>
                <th className="px-3.5 py-2.5 text-right">Competitor Price</th>
                <th className="px-3.5 py-2.5 text-right">Price Difference</th>
                <th className="px-3.5 py-2.5 text-left">Source URL</th>
                <th className="px-3.5 py-2.5 text-left">Observation Date</th>
                <th className="px-3.5 py-2.5 text-center">Availability</th>
                <th className="px-3.5 py-2.5 text-center">Matching Status</th>
                <th className="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredCompetitors.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-xs text-[var(--text-muted)]">
                    No competitor price records found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredCompetitors.map((cp) => {
                  const prod = cp.product_id ? productsById.get(cp.product_id) : undefined;
                  const matched = Boolean(prod && cp.matching_status !== 'unmatched');
                  const mirageRetail = prod ? Number(prod.selling_price || 0) : null;
                  const priceDiff = mirageRetail !== null ? cp.competitor_price - mirageRetail : null;
                  const recordedTs = cp.recorded_at ? new Date(cp.recorded_at).getTime() : NaN;
                  const isStale = Number.isFinite(recordedTs) && nowMs - recordedTs > THIRTY_DAYS_MS;

                  return (
                    <tr key={cp.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                      <td className="px-3.5 py-2.5 font-bold text-[var(--text)] whitespace-nowrap">
                        {cp.competitor_name}
                      </td>

                      <td className="px-3.5 py-2.5 text-[var(--text)]">
                        <div className="font-medium">{cp.competitor_product_name || cp.product_name}</div>
                        {cp.notes && (
                          <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{cp.notes}</div>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5">
                        {prod ? (
                          <div>
                            <div className="font-semibold text-[var(--text)]">{prod.display_name}</div>
                            <div className="text-[10px] text-[var(--text-muted)] font-mono tabular-nums">
                              {prod.sku} &bull; Mirage Retail &#2547;{prod.selling_price.toLocaleString()}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--status-amber)] font-semibold">
                            Not linked to Mirage SKU
                          </span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[var(--status-teal)] text-xs tabular-nums whitespace-nowrap">
                        &#2547;{(cp.competitor_price ?? 0).toLocaleString()}
                      </td>

                      <td className="px-3.5 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {priceDiff === null ? (
                          <span className="text-[var(--text-muted)]">&mdash;</span>
                        ) : priceDiff === 0 ? (
                          <span className="font-semibold text-[var(--text-secondary)]">Matched (&#2547;0)</span>
                        ) : priceDiff > 0 ? (
                          <span className="font-semibold text-[var(--status-green)]">
                            +&#2547;{priceDiff.toLocaleString()} higher
                          </span>
                        ) : (
                          <span className="font-semibold text-[var(--status-red)]">
                            -&#2547;{Math.abs(priceDiff).toLocaleString()} lower
                          </span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-[var(--text-muted)] text-[11px] max-w-[180px] truncate">
                        {cp.competitor_url ? (
                          <a
                            href={cp.competitor_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline font-semibold"
                          >
                            Source Link <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span>Manual Entry</span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-[var(--text-muted)] text-[11px] font-mono tabular-nums whitespace-nowrap">
                        <div>
                          {cp.recorded_at
                            ? new Date(cp.recorded_at).toLocaleDateString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : '\u2014'}
                        </div>
                        {isStale && (
                          <span className="text-[10px] text-[var(--text-muted)]">Historical (&gt;30d)</span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                        {cp.in_stock !== false ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-green)_12%,transparent)] text-[var(--status-green)]">
                            In Stock
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-red)_12%,transparent)] text-[var(--status-red)]">
                            Out of Stock
                          </span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                        {matched ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-green)_12%,transparent)] text-[var(--status-green)]">
                            MATCHED
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-amber)_14%,transparent)] text-[var(--status-amber)]">
                            UNMATCHED
                          </span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {prod && (
                            <button
                              type="button"
                              onClick={() => focusProductInPricing(prod.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
                              title="Open in Product Price List"
                            >
                              Price List <ArrowUpRight className="w-3 h-3 text-[var(--accent)]" />
                            </button>
                          )}
                          {can('manage_pricing') &&
                            (confirmDeleteId === cp.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(cp.id)}
                                  className="px-2 py-1 text-[10px] font-bold rounded bg-[var(--status-red)] text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[10px] font-semibold rounded border border-[var(--border)] text-[var(--text)] cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(cp.id)}
                                className="p-1.5 text-[var(--status-red)] hover:bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] rounded transition-colors cursor-pointer"
                                title="Delete Record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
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

      {/* Log Competitor Price Modal */}
      {showCompModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Building className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Log Competitor Observation</h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Record observed competitor price, availability, and product match
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCompModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleLogCompetitorPrice} className="p-5 space-y-4">
              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Matched Mirage ERP Product</label>
                <select
                  value={compProductId}
                  onChange={(e) => setCompProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                >
                  <option value="unmatched">-- Unmatched (Not Linked to Catalog Yet) --</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">
                  Competitor Product Title {compProductId === 'unmatched' ? '*' : '(optional)'}
                </label>
                <input
                  type="text"
                  placeholder="Exact title shown on competitor store..."
                  value={compProductName}
                  onChange={(e) => setCompProductName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Competitor Name *</label>
                  <select
                    value={compName}
                    onChange={(e) => setCompName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                  >
                    <option value="Sundora">Sundora</option>
                    <option value="Perfume BD">Perfume BD</option>
                    <option value="Bangla Shoppers">Bangla Shoppers</option>
                    <option value="Scentsation">Scentsation</option>
                    <option value="Buy Perfume in BD">Buy Perfume in BD</option>
                    <option value="Other">Other Retailer</option>
                  </select>
                  {compName === 'Other' && (
                    <input
                      type="text"
                      placeholder="Enter competitor store name"
                      value={customCompName}
                      onChange={(e) => setCustomCompName(e.target.value)}
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Observed Price (&#2547;) *</label>
                  <input
                    type="number"
                    min="1"
                    value={compPrice}
                    onChange={(e) => setCompPrice(e.target.value)}
                    placeholder="e.g. 3450"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--status-teal)] font-mono font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Source URL</label>
                  <input
                    type="url"
                    placeholder="https://sundora.com.bd/..."
                    value={compUrl}
                    onChange={(e) => setCompUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-mono text-[11px]"
                  />
                </div>

                <label className="flex items-center gap-2 pt-4 cursor-pointer font-semibold text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={compInStock}
                    onChange={(e) => setCompInStock(e.target.checked)}
                    className="rounded border-[var(--border)] text-[var(--accent)]"
                  />
                  Competitor item is In Stock
                </label>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Notes / Observations</label>
                <input
                  type="text"
                  placeholder="e.g. Flash sale observation..."
                  value={compNotes}
                  onChange={(e) => setCompNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-red)]"
                  style={{
                    background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
                  }}
                >
                  {modalError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowCompModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-[var(--accent)] text-white text-xs font-bold rounded-lg hover:opacity-90 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Saving...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
