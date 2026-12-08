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
  Settings,
  Edit3,
  Check,
  Sliders,
  Store,
  Tag,
  HelpCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { CompetitorPriceRecord, Competitor } from '../../types';

export const MarketIntelligenceView: React.FC = () => {
  const {
    products,
    competitorPrices,
    competitorsMeta,
    settings,
    recordCompetitorPrice,
    deleteCompetitorPrice,
    createCompetitor,
    updateCompetitor,
    deleteCompetitor,
    updateMarketSettings,
    focusProductInPricing,
  } = useApp();
  const { can } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [pageError, setPageError] = useState<string | null>(null);

  // Modals state
  const [showLogModal, setShowLogModal] = useState(false);
  const [showManageCompsModal, setShowManageCompsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Log Price Form state
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || '');
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [targetCompetitorId, setTargetCompetitorId] = useState<string>('');
  const [customCompetitorName, setCustomCompetitorName] = useState('');
  const [compPrice, setCompPrice] = useState<string>('');
  const [compUrl, setCompUrl] = useState('');
  const [compInStock, setCompInStock] = useState(true);
  const [compNotes, setCompNotes] = useState('');
  const [logModalError, setLogModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Manage Competitors Form state
  const [newCompName, setNewCompName] = useState('');
  const [editingCompId, setEditingCompId] = useState<string | null>(null);
  const [editingCompName, setEditingCompName] = useState('');
  const [manageError, setManageError] = useState<string | null>(null);

  // Global Settings Form state
  const [adjPercentInput, setAdjPercentInput] = useState<string>(
    String(settings?.suggested_price_adjustment_percent ?? 0)
  );
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const productsById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const activeCompetitors = useMemo(() => {
    return (competitorsMeta || []).filter((c) => c.is_active !== false).sort((a, b) => a.sort_order - b.sort_order);
  }, [competitorsMeta]);

  // Latest competitor price observation per product per competitor
  const latestPriceMatrix = useMemo(() => {
    const map = new Map<string, Map<string, CompetitorPriceRecord>>(); // productId -> (competitorName -> record)
    competitorPrices.forEach((cp) => {
      if (!cp.product_id) return;
      if (!map.has(cp.product_id)) {
        map.set(cp.product_id, new Map());
      }
      const compMap = map.get(cp.product_id)!;
      const compName = cp.competitor_name;
      const existing = compMap.get(compName);
      if (!existing || (cp.recorded_at && existing.recorded_at && cp.recorded_at > existing.recorded_at)) {
        compMap.set(compName, cp);
      }
    });
    return map;
  }, [competitorPrices]);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort();
  }, [products]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category_name) set.add(p.category_name);
    });
    return Array.from(set).sort();
  }, [products]);

  // Filtered products for matrix table
  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !q ||
        p.display_name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q);
      if (!matchSearch) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (categoryFilter !== 'all' && p.category_name !== categoryFilter) return false;
      return true;
    });
  }, [products, searchTerm, brandFilter, categoryFilter]);

  // Unmatched competitor records count
  const unmatchedCount = useMemo(() => {
    return competitorPrices.filter((cp) => !cp.product_id || !productsById.has(cp.product_id)).length;
  }, [competitorPrices, productsById]);

  // Filterable product list for Log Modal searchable selector
  const logableProducts = useMemo(() => {
    const q = productSearchQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 50);
    return products.filter(
      (p) =>
        p.display_name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [products, productSearchQuery]);

  const handleOpenLogModal = (productId?: string, competitorName?: string) => {
    setLogModalError(null);
    setSelectedProductId(productId || products[0]?.id || '');
    setProductSearchQuery('');
    setTargetCompetitorId(competitorName || activeCompetitors[0]?.name || '');
    setCustomCompetitorName('');
    setCompPrice('');
    setCompUrl('');
    setCompInStock(true);
    setCompNotes('');
    setShowLogModal(true);
  };

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogModalError(null);

    const parsedPrice = Number(compPrice);
    const resolvedCompName =
      targetCompetitorId === 'custom' ? customCompetitorName.trim() : targetCompetitorId.trim();

    if (!resolvedCompName) {
      setLogModalError('Please select or specify a competitor store name.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setLogModalError('Please enter a valid observed competitor price.');
      return;
    }

    setIsSubmitting(true);
    try {
      await recordCompetitorPrice({
        product_id: selectedProductId,
        competitor_name: resolvedCompName,
        competitor_price: parsedPrice,
        competitor_url: compUrl.trim() || undefined,
        in_stock: compInStock,
        notes: compNotes.trim() || undefined,
      });
      setShowLogModal(false);
    } catch (err: any) {
      setLogModalError(err.message || 'Failed to record competitor price');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateCompetitorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManageError(null);
    if (!newCompName.trim()) {
      setManageError('Competitor name cannot be empty.');
      return;
    }
    try {
      await createCompetitor(newCompName.trim());
      setNewCompName('');
    } catch (err: any) {
      setManageError(err.message || 'Failed to add competitor');
    }
  };

  const handleUpdateCompetitorSubmit = async (id: string) => {
    setManageError(null);
    if (!editingCompName.trim()) return;
    try {
      const comp = activeCompetitors.find((c) => c.id === id);
      await updateCompetitor(id, editingCompName.trim(), comp?.is_active ?? true);
      setEditingCompId(null);
    } catch (err: any) {
      setManageError(err.message || 'Failed to update competitor');
    }
  };

  const handleToggleActiveCompetitor = async (comp: Competitor) => {
    try {
      await updateCompetitor(comp.id, comp.name, !comp.is_active);
    } catch (err: any) {
      setManageError(err.message || 'Failed to toggle competitor status');
    }
  };

  const handleDeleteCompetitorSubmit = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this competitor?')) return;
    try {
      await deleteCompetitor(id);
    } catch (err: any) {
      setManageError(err.message || 'Failed to delete competitor');
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    const val = Number(adjPercentInput);
    if (!Number.isFinite(val)) {
      setSettingsError('Please enter a valid adjustment percentage.');
      return;
    }
    try {
      await updateMarketSettings(val);
      setShowSettingsModal(false);
    } catch (err: any) {
      setSettingsError(err.message || 'Failed to save market settings');
    }
  };

  const adjustmentPercent = settings?.suggested_price_adjustment_percent ?? 0;

  return (
    <div className="erp-page-workspace space-y-5" id="market-intelligence-matrix-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow="Product & Pricing"
          title="Market Intelligence & Competitor Matrix"
          desc="Cross-tab competitor price analysis, automated suggested pricing, and real-time market positioning"
        />
        <div className="flex flex-wrap items-center gap-2">
          {can('manage_pricing') && (
            <>
              <button
                type="button"
                onClick={() => setShowManageCompsModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer shadow-2xs"
              >
                <Store className="w-4 h-4 text-[var(--status-teal)]" />
                Manage Competitors ({activeCompetitors.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdjPercentInput(String(adjustmentPercent));
                  setShowSettingsModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer shadow-2xs"
              >
                <Sliders className="w-4 h-4 text-[var(--accent)]" />
                Global Settings ({adjustmentPercent > 0 ? `+${adjustmentPercent}%` : `${adjustmentPercent}%`})
              </button>
              <button
                type="button"
                onClick={() => handleOpenLogModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[var(--accent)] text-white hover:opacity-90 shadow-2xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Log Competitor Price
              </button>
            </>
          )}
        </div>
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

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Active Competitors</span>
            <Building className="w-4 h-4 text-[var(--status-teal)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-teal)] tabular-nums">
            {activeCompetitors.length} stores
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Configured in matrix columns</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Catalog Products Tracked</span>
            <Tag className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--text)] tabular-nums">
            {filteredProducts.length} items
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Total {products.length} registered SKUs</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Suggested Price Strategy</span>
            <Sliders className="w-4 h-4 text-[var(--status-green)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-green)] tabular-nums">
            Market Avg {adjustmentPercent >= 0 ? `+${adjustmentPercent}%` : `${adjustmentPercent}%`}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Global repricing adjustment rule</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Unmatched Observations</span>
            <AlertTriangle className="w-4 h-4 text-[var(--status-amber)]" />
          </div>
          <div
            className={`text-2xl font-bold tabular-nums ${
              unmatchedCount > 0 ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'
            }`}
          >
            {unmatchedCount} records
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            {unmatchedCount > 0 ? 'Review unlinked price logs' : 'All price records mapped'}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search perfume name, brand, SKU..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Filter by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Brands</option>
            {availableBrands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Categories</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Competitor Pricing Matrix Table */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto max-h-[700px]">
          <table className="w-full text-xs border-collapse min-w-[1200px]">
            <thead className="bg-[var(--surface-sunken)] sticky top-0 z-20 border-b border-[var(--border)] text-[11px] text-[var(--text-muted)] uppercase font-bold tracking-wider">
              <tr>
                {/* Sticky First Column Header: Product Information */}
                <th className="sticky left-0 z-30 bg-[var(--surface-sunken)] px-4 py-3 text-left min-w-[280px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                  Mirage Product & Catalog SKU
                </th>

                {/* Middle Columns: Competitors */}
                {activeCompetitors.map((comp) => (
                  <th key={comp.id} className="px-4 py-3 text-center min-w-[150px] border-l border-[var(--border)]">
                    <div className="font-bold text-[var(--text)] truncate max-w-[140px] mx-auto" title={comp.name}>
                      {comp.name}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-normal lowercase">Observed Price</div>
                  </th>
                ))}

                {/* Sticky Last Column Header: My Price & Suggested Analysis */}
                <th className="sticky right-0 z-30 bg-[var(--surface-sunken)] px-4 py-3 text-right min-w-[260px] border-l border-[var(--border)] shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                  My Price vs Suggested
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border)]">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={2 + activeCompetitors.length}
                    className="px-4 py-16 text-center text-xs text-[var(--text-muted)]"
                  >
                    No products found matching your search or filters.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((prod) => {
                  const compMap = latestPriceMatrix.get(prod.id) || new Map<string, CompetitorPriceRecord>();
                  
                  // Calculate market average of observed in-stock competitor prices
                  const observedPrices: number[] = [];
                  compMap.forEach((rec) => {
                    if (rec.in_stock !== false && Number.isFinite(rec.competitor_price) && rec.competitor_price > 0) {
                      observedPrices.push(rec.competitor_price);
                    }
                  });

                  const marketAvg =
                    observedPrices.length > 0
                      ? observedPrices.reduce((a, b) => a + b, 0) / observedPrices.length
                      : null;

                  const myPrice = Number(prod.selling_price || 0);
                  const suggestedPrice =
                    marketAvg !== null
                      ? Math.round(marketAvg * (1 + adjustmentPercent / 100))
                      : myPrice;

                  const priceDiff = marketAvg !== null ? myPrice - marketAvg : null;

                  return (
                    <tr key={prod.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                      {/* Sticky First Column: Product Info */}
                      <td className="sticky left-0 z-10 bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-4 py-3 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                        <div className="font-bold text-[var(--text)] line-clamp-1">{prod.display_name}</div>
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[var(--text-muted)]">
                          <span className="font-mono font-semibold">{prod.sku}</span>
                          <span>&bull;</span>
                          <span>{prod.brand}</span>
                          <span>&bull;</span>
                          <span>{prod.concentration}</span>
                          <span>{prod.size_variant}</span>
                        </div>
                      </td>

                      {/* Competitor Price Cells */}
                      {activeCompetitors.map((comp) => {
                        const obs = compMap.get(comp.name);
                        return (
                          <td
                            key={comp.id}
                            className="px-4 py-3 text-center border-l border-[var(--border)] align-middle"
                          >
                            {obs ? (
                              <div className="space-y-1">
                                <div className="font-mono font-bold text-[var(--status-teal)] text-xs tabular-nums">
                                  ৳{obs.competitor_price.toLocaleString()}
                                </div>
                                <div className="flex items-center justify-center gap-1.5 text-[10px]">
                                  {obs.in_stock !== false ? (
                                    <span className="text-[var(--status-green)] font-semibold">In Stock</span>
                                  ) : (
                                    <span className="text-[var(--status-red)] font-semibold">Out of Stock</span>
                                  )}
                                  {obs.competitor_url && (
                                    <a
                                      href={obs.competitor_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[var(--accent)] hover:underline inline-flex items-center"
                                      title="Open Competitor Link"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-1">
                                <span className="text-[var(--text-muted)] font-mono">&mdash;</span>
                                {can('manage_pricing') && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenLogModal(prod.id, comp.name)}
                                    className="text-[10px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                                  >
                                    + Log Price
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* Sticky Last Column: My Price, Comparison, Suggested Price */}
                      <td className="sticky right-0 z-10 bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-4 py-3 text-right border-l border-[var(--border)] shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-[10px] text-[var(--text-muted)]">My Price:</span>
                            <span className="font-mono font-bold text-[var(--text)] tabular-nums text-xs">
                              ৳{myPrice.toLocaleString()}
                            </span>
                            <button
                              type="button"
                              onClick={() => focusProductInPricing(prod.id)}
                              className="text-[var(--accent)] hover:underline"
                              title="Edit in Product Price List"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="flex items-center justify-end gap-2 text-[11px]">
                            <span className="text-[10px] text-[var(--text-muted)]">Suggested:</span>
                            <span className="font-mono font-bold text-[var(--status-green)] tabular-nums">
                              ৳{suggestedPrice.toLocaleString()}
                            </span>
                          </div>

                          {priceDiff !== null && (
                            <div className="text-[10px] font-semibold tabular-nums">
                              {priceDiff === 0 ? (
                                <span className="text-[var(--text-muted)]">At market average</span>
                              ) : priceDiff > 0 ? (
                                <span className="text-[var(--status-amber)]">
                                  +৳{priceDiff.toLocaleString()} vs avg
                                </span>
                              ) : (
                                <span className="text-[var(--status-teal)]">
                                  -৳{Math.abs(priceDiff).toLocaleString()} vs avg
                                </span>
                              )}
                            </div>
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

      {/* --- Log Competitor Price Modal --- */}
      {showLogModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Building className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Log Competitor Price Observation</h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Search catalog product and record competitor retail pricing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLogModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleLogSubmit} className="p-5 space-y-4">
              {/* Searchable Product Selector */}
              <div className="space-y-1.5">
                <label className="block font-bold text-[var(--text)]">Select Mirage Product *</label>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    placeholder="Search by perfume name, SKU, brand, or barcode..."
                    value={productSearchQuery}
                    onChange={(e) => setProductSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] text-xs mb-2"
                  />
                </div>
                <select
                  size={4}
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold font-mono text-xs"
                >
                  {logableProducts.map((p) => (
                    <option key={p.id} value={p.id} className="py-1 px-2">
                      {p.display_name} [{p.sku}] — ৳{p.selling_price.toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Competitor Store *</label>
                  <select
                    value={targetCompetitorId}
                    onChange={(e) => setTargetCompetitorId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                  >
                    <option value="">-- Select Competitor Store --</option>
                    {activeCompetitors.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    <option value="custom">+ Add Other Retailer</option>
                  </select>
                  {targetCompetitorId === 'custom' && (
                    <input
                      type="text"
                      placeholder="Enter competitor store name..."
                      value={customCompetitorName}
                      onChange={(e) => setCustomCompetitorName(e.target.value)}
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Observed Price (৳) *</label>
                  <input
                    type="number"
                    min="1"
                    value={compPrice}
                    onChange={(e) => setCompPrice(e.target.value)}
                    placeholder="e.g. 3650"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--status-teal)] font-mono font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Source URL</label>
                  <input
                    type="url"
                    placeholder="https://..."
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
                <label className="block font-bold text-[var(--text)] mb-1">Notes / Remarks</label>
                <input
                  type="text"
                  placeholder="e.g. Flash sale observation, tester unit..."
                  value={compNotes}
                  onChange={(e) => setCompNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              {logModalError && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-lg border text-xs font-semibold text-[var(--status-red)]"
                  style={{
                    background: 'color-mix(in srgb, var(--status-red) 10%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--status-red) 28%, transparent)',
                  }}
                >
                  {logModalError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowLogModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-[var(--accent)] text-white text-xs font-bold rounded-lg hover:opacity-90 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Saving...' : 'Save Observation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- Manage Competitors Modal --- */}
      {showManageCompsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-[var(--status-teal)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Manage Competitor Columns</h3>
                  <p className="text-xs text-[var(--text-muted)]">Add, rename, activate or delete competitors</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManageCompsModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Add New Competitor */}
              <form onSubmit={handleCreateCompetitorSubmit} className="flex gap-2">
                <input
                  type="text"
                  placeholder="New competitor store name..."
                  value={newCompName}
                  onChange={(e) => setNewCompName(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] text-xs"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[var(--accent)] text-white font-bold rounded-lg hover:opacity-90 cursor-pointer"
                >
                  Add Store
                </button>
              </form>

              {manageError && (
                <div className="px-3 py-2 rounded-lg border border-[var(--status-red)] text-[var(--status-red)] bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] font-semibold">
                  {manageError}
                </div>
              )}

              {/* Competitors List */}
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {(competitorsMeta || []).map((comp) => (
                  <div
                    key={comp.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)]"
                  >
                    <div className="flex items-center gap-2 flex-1">
                      {editingCompId === comp.id ? (
                        <input
                          type="text"
                          value={editingCompName}
                          onChange={(e) => setEditingCompName(e.target.value)}
                          className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] flex-1 text-xs"
                        />
                      ) : (
                        <div>
                          <div className="font-bold text-[var(--text)]">{comp.name}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Status: {comp.is_active !== false ? 'Active' : 'Deactivated'}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {editingCompId === comp.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateCompetitorSubmit(comp.id)}
                            className="p-1 text-[var(--status-green)] hover:bg-[color-mix(in_srgb,var(--status-green)_12%,transparent)] rounded cursor-pointer"
                            title="Save"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCompId(null)}
                            className="p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] rounded cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCompId(comp.id);
                              setEditingCompName(comp.name);
                            }}
                            className="p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] rounded cursor-pointer"
                            title="Rename"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActiveCompetitor(comp)}
                            className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                              comp.is_active !== false
                                ? 'bg-[color-mix(in_srgb,var(--status-green)_15%,transparent)] text-[var(--status-green)]'
                                : 'bg-[color-mix(in_srgb,var(--text-muted)_15%,transparent)] text-[var(--text-muted)]'
                            } cursor-pointer`}
                          >
                            {comp.is_active !== false ? 'Active' : 'Inactive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCompetitorSubmit(comp.id)}
                            className="p-1.5 text-[var(--status-red)] hover:bg-[color-mix(in_srgb,var(--status-red)_12%,transparent)] rounded cursor-pointer"
                            title="Delete Competitor"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowManageCompsModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- Global Market Settings Modal --- */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Global Suggested Pricing Settings</h3>
                  <p className="text-xs text-[var(--text-muted)]">Configure automated market pricing adjustment rule</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSettingsSubmit} className="p-5 space-y-4">
              <div>
                <label className="block font-bold text-[var(--text)] mb-1">
                  Suggested Price Adjustment Percentage (%)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    value={adjPercentInput}
                    onChange={(e) => setAdjPercentInput(e.target.value)}
                    placeholder="e.g. -2 or 0 or 5"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-mono font-bold"
                  />
                  <span className="font-bold text-[var(--text-secondary)]">%</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                  Example: Enter <span className="font-mono font-semibold">-2</span> to price 2% below market average (undercut strategy), or <span className="font-mono font-semibold">0</span> to match market average exactly.
                </p>
              </div>

              {settingsError && (
                <div className="px-3 py-2 rounded-lg border border-[var(--status-red)] text-[var(--status-red)] bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] font-semibold">
                  {settingsError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[var(--accent)] text-white font-bold rounded-lg hover:opacity-90 shadow-sm cursor-pointer"
                >
                  Save Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
