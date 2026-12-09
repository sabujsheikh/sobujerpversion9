import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { PageHeader } from '../common/PageHeader';
import {
  Search,
  Plus,
  Trash2,
  ExternalLink,
  X,
  Settings,
  Check,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Link2,
  PackagePlus,
  RotateCcw,
  ArrowUpRight,
  Edit3,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, parseJsonResponse } from '../../lib/fetchAuth';
import styles from './MarketIntelligenceView.module.css';
import {
  MarketCompetitor,
  MarketCompetitorPrice,
  MarketIntelligenceWorkspaceResponse,
  MarketAvailability,
  MarketMatchStatus,
  calculateClientPriceDiffPercent,
  calculateClientSuggestedPrice,
  formatSignedPercent,
  getObservationPrice,
  isObservationAvailable,
  isObservationMatched,
  isValidClientSourceUrl,
  normalizeClientObservationDate,
} from './marketIntelligenceTypes';

type DateRangeFilter = 'all' | '7d' | '30d' | '90d';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function isWithinDateRange(obs: MarketCompetitorPrice, range: DateRangeFilter): boolean {
  if (range === 'all') return true;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const dateStr = obs.recorded_at || obs.observation_date;
  if (!dateStr) return false;
  const ms = Date.parse(dateStr);
  if (!Number.isFinite(ms)) return false;
  const cutoff = Date.now() - days * 86400 * 1000;
  return ms >= cutoff;
}

export const MarketIntelligenceView: React.FC = () => {
  const {
    products,
    competitorPrices: contextCompetitorPrices,
    settings,
    focusProductInPricing,
    recordCompetitorPrice: contextRecordCompetitorPrice,
    deleteCompetitorPrice: contextDeleteCompetitorPrice,
  } = useApp();
  const { can } = useAuth();
  const canManage = can('manage_pricing');

  // Authoritative Market Intelligence workspace state (isolated from shared AppContext)
  const [apiLoaded, setApiLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [workspaceData, setWorkspaceData] = useState<MarketIntelligenceWorkspaceResponse | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<DateRangeFilter>('all');

  // Inline competitor header management
  const [renamingCompId, setRenamingCompId] = useState<string | null>(null);
  const [renamingCompValue, setRenamingCompValue] = useState('');
  const [openMenuCompId, setOpenMenuCompId] = useState<string | null>(null);
  const [draggedCompId, setDraggedCompId] = useState<string | null>(null);
  const [showAddCompBar, setShowAddCompBar] = useState(false);
  const [quickCompName, setQuickCompName] = useState('');
  const [showInactiveModal, setShowInactiveModal] = useState(false);

  // Track Products Modal
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [trackSearchInput, setTrackSearchInput] = useState('');
  const [debouncedTrackSearch, setDebouncedTrackSearch] = useState('');

  // Global Settings Modal
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [adjPercentInput, setAdjPercentInput] = useState('0');
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Log / Edit Competitor Price Modal
  const [showLogModal, setShowLogModal] = useState(false);
  const [editingObsId, setEditingObsId] = useState<string | null>(null);
  const [logMatchStatus, setLogMatchStatus] = useState<MarketMatchStatus>('matched');
  const [logProductId, setLogProductId] = useState<string>('');
  const [logProductInput, setLogProductInput] = useState<string>('');
  const [debouncedLogProductSearch, setDebouncedLogProductSearch] = useState<string>('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [highlightedProductIdx, setHighlightedProductIdx] = useState<number>(0);
  const [logCompetitorId, setLogCompetitorId] = useState<string>('');
  const [logCustomCompName, setLogCustomCompName] = useState<string>('');
  const [logCompProductName, setLogCompProductName] = useState<string>('');
  const [logPrice, setLogPrice] = useState<string>('');
  const [logDate, setLogDate] = useState<string>(todayIsoDate());
  const [logSourceLink, setLogSourceLink] = useState<string>('');
  const [logAvailability, setLogAvailability] = useState<MarketAvailability>('available');
  const [logNotes, setLogNotes] = useState<string>('');
  const [logModalError, setLogModalError] = useState<string | null>(null);
  const [isSubmittingLog, setIsSubmittingLog] = useState(false);
  const productSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Fetch isolated Market Intelligence workspace
  const loadWorkspace = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsLoading(true);
    try {
      const res = await apiFetch('/api/pricing/market-intelligence');
      if (!res || !res.ok) {
        if (res && res.status >= 500) {
          setPageError(`Failed to load Market Intelligence (HTTP ${res.status})`);
        }
        return;
      }
      const data = await parseJsonResponse<MarketIntelligenceWorkspaceResponse>(
        res,
        'Failed to load Market Intelligence'
      );
      setWorkspaceData(data);
      setApiLoaded(true);
      setPageError(null);
    } catch {
      // Fallback gracefully to AppContext observations (e.g., unit tests without server)
    } finally {
      if (showSpinner) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(false);
  }, [loadWorkspace]);

  // Debounce product search inputs (150ms)
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedLogProductSearch(logProductInput.trim().toLowerCase());
      setHighlightedProductIdx(0);
    }, 150);
    return () => window.clearTimeout(t);
  }, [logProductInput]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedTrackSearch(trackSearchInput.trim().toLowerCase());
    }, 150);
    return () => window.clearTimeout(t);
  }, [trackSearchInput]);

  // Close competitor action dropdown on outside click
  useEffect(() => {
    if (!openMenuCompId) return;
    const handler = () => setOpenMenuCompId(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [openMenuCompId]);

  const productsById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  // Resolved workspace (API-backed or fallback from context)
  const resolvedCompetitors: MarketCompetitor[] = useMemo(() => {
    if (workspaceData) {
      return [...workspaceData.competitors].sort(
        (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)
      );
    }
    const seen = new Map<string, MarketCompetitor>();
    (contextCompetitorPrices || []).forEach((cp, idx) => {
      const name = (cp.competitor_name || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          id: cp.competitor_id || `fallback_comp_${idx}`,
          name,
          sort_order: seen.size + 1,
          is_active: true,
        });
      }
    });
    return Array.from(seen.values());
  }, [workspaceData, contextCompetitorPrices]);

  const activeCompetitors = useMemo(
    () => resolvedCompetitors.filter((c) => c.is_active !== false),
    [resolvedCompetitors]
  );

  const inactiveCompetitors = useMemo(
    () => resolvedCompetitors.filter((c) => c.is_active === false),
    [resolvedCompetitors]
  );

  const resolvedObservations: MarketCompetitorPrice[] = useMemo(() => {
    if (workspaceData) {
      return workspaceData.competitor_prices;
    }
    return (contextCompetitorPrices || []).map((cp) => ({
      ...cp,
      tracked_product_id: cp.product_id,
      price: cp.competitor_price,
      observation_date: normalizeClientObservationDate(cp),
      source_link: cp.competitor_url,
      availability: cp.in_stock === false ? 'out_of_stock' : 'available',
      match_status:
        cp.matching_status === 'unmatched' || !cp.product_id ? 'unmatched' : 'matched',
    }));
  }, [workspaceData, contextCompetitorPrices]);

  const trackedProductIdSet = useMemo(() => {
    if (workspaceData) {
      return new Set(workspaceData.tracked_product_ids);
    }
    // Fallback mode (only when API is unavailable): only products with existing matched observations
    const set = new Set<string>();
    resolvedObservations.forEach((obs) => {
      if (obs.product_id && isObservationMatched(obs)) {
        set.add(obs.product_id);
      }
    });
    return set;
  }, [workspaceData, resolvedObservations]);

  const adjustmentPercent = workspaceData
    ? workspaceData.suggested_price_adjustment_percent
    : Number(settings?.suggested_price_adjustment_percent ?? 0);

  const trackedProducts = useMemo(() => {
    return products.filter((p) => trackedProductIdSet.has(p.id));
  }, [products, trackedProductIdSet]);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    trackedProducts.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort();
  }, [trackedProducts]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    trackedProducts.forEach((p) => {
      if (p.category_name) set.add(p.category_name);
    });
    return Array.from(set).sort();
  }, [trackedProducts]);

  // Date-filtered observations
  const dateFilteredObservations = useMemo(() => {
    return resolvedObservations.filter((obs) => isWithinDateRange(obs, dateRangeFilter));
  }, [resolvedObservations, dateRangeFilter]);

  // Latest observation per tracked product + competitor (within active date filter)
  const latestMatrix = useMemo(() => {
    const map = new Map<string, Map<string, MarketCompetitorPrice>>(); // product_id -> (comp_id_or_lower_name -> obs)
    for (const obs of dateFilteredObservations) {
      if (!isObservationMatched(obs)) continue;
      const pid = obs.tracked_product_id || obs.product_id;
      if (!pid) continue;
      if (!map.has(pid)) map.set(pid, new Map());
      const compMap = map.get(pid)!;

      const compKey = obs.competitor_id || obs.competitor_name.trim().toLowerCase();
      const existing = compMap.get(compKey);
      const obsOrderKey = `${normalizeClientObservationDate(obs)}|${obs.recorded_at || ''}`;
      const existingOrderKey = existing
        ? `${normalizeClientObservationDate(existing)}|${existing.recorded_at || ''}`
        : '';
      if (!existing || obsOrderKey > existingOrderKey) {
        compMap.set(compKey, obs);
      }
    }
    return map;
  }, [dateFilteredObservations]);

  // Filtered tracked products for matrix rows
  const filteredTrackedProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return trackedProducts.filter((p) => {
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (categoryFilter !== 'all' && p.category_name !== categoryFilter) return false;
      if (!q) return true;
      if (
        p.display_name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      ) {
        return true;
      }
      // Also match if any cell observation for this product matches query
      const compMap = latestMatrix.get(p.id);
      if (compMap) {
        for (const obs of compMap.values()) {
          if (
            (obs.competitor_product_name || '').toLowerCase().includes(q) ||
            (obs.competitor_name || '').toLowerCase().includes(q)
          ) {
            return true;
          }
        }
      }
      return false;
    });
  }, [trackedProducts, searchTerm, brandFilter, categoryFilter, latestMatrix]);

  // Unmatched observations matching search & date filters
  const unmatchedObservations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return dateFilteredObservations.filter((obs) => {
      if (isObservationMatched(obs) && obs.product_id && productsById.has(obs.product_id)) {
        return false;
      }
      if (!q) return true;
      return (
        (obs.competitor_product_name || '').toLowerCase().includes(q) ||
        (obs.competitor_name || '').toLowerCase().includes(q) ||
        (obs.notes || '').toLowerCase().includes(q)
      );
    });
  }, [dateFilteredObservations, productsById, searchTerm]);

  // Debounced product search candidates for Log Modal
  const logProductCandidates = useMemo(() => {
    const q = debouncedLogProductSearch;
    if (!q) return products.slice(0, 40);
    return products
      .filter(
        (p) =>
          (p.display_name || '').toLowerCase().includes(q) ||
          (p.name || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [products, debouncedLogProductSearch]);

  // Debounced product search candidates for Track Products Modal
  const trackProductCandidates = useMemo(() => {
    const q = debouncedTrackSearch;
    if (!q) return products.slice(0, 60);
    return products
      .filter(
        (p) =>
          (p.display_name || '').toLowerCase().includes(q) ||
          (p.name || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [products, debouncedTrackSearch]);

  // Helper to resolve observation for a cell (comp.id or comp.name fallback)
  const getCellObservation = (
    compMap: Map<string, MarketCompetitorPrice> | undefined,
    comp: MarketCompetitor
  ): MarketCompetitorPrice | undefined => {
    if (!compMap) return undefined;
    return compMap.get(comp.id) || compMap.get(comp.name.trim().toLowerCase());
  };

  // --- API Mutations ---
  const handleAddCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickCompName.trim();
    if (!clean) return;
    setPageError(null);
    try {
      const res = await apiFetch('/api/pricing/competitors-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean }),
      });
      await parseJsonResponse(res, 'Failed to add competitor');
      setQuickCompName('');
      setShowAddCompBar(false);
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to add competitor');
    }
  };

  const handleSaveRenameCompetitor = async (comp: MarketCompetitor) => {
    const clean = renamingCompValue.trim();
    setRenamingCompId(null);
    if (!clean || clean === comp.name) return;
    setPageError(null);
    try {
      const res = await apiFetch(`/api/pricing/competitors-meta/${comp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean }),
      });
      await parseJsonResponse(res, 'Failed to rename competitor');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to rename competitor');
    }
  };

  const handleToggleCompetitorActive = async (comp: MarketCompetitor, active: boolean) => {
    setPageError(null);
    setOpenMenuCompId(null);
    try {
      const res = await apiFetch(`/api/pricing/competitors-meta/${comp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: active }),
      });
      await parseJsonResponse(res, 'Failed to update competitor status');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to update competitor status');
    }
  };

  const handleDeleteCompetitor = async (comp: MarketCompetitor) => {
    setOpenMenuCompId(null);
    setPageError(null);
    try {
      const res = await apiFetch(`/api/pricing/competitors-meta/${comp.id}`, {
        method: 'DELETE',
      });
      await parseJsonResponse(res, 'Failed to delete competitor');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to delete competitor');
    }
  };

  const persistCompetitorOrder = async (newActiveOrder: MarketCompetitor[]) => {
    const orderedIds = [
      ...newActiveOrder.map((c) => c.id),
      ...inactiveCompetitors.map((c) => c.id),
    ];
    // Optimistic update
    if (workspaceData) {
      const orderLookup = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      setWorkspaceData({
        ...workspaceData,
        competitors: workspaceData.competitors.map((c) => ({
          ...c,
          sort_order: orderLookup.get(c.id) ?? c.sort_order,
        })),
      });
    }
    try {
      const res = await apiFetch('/api/pricing/competitors-meta/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ordered_ids: orderedIds }),
      });
      await parseJsonResponse(res, 'Failed to reorder competitors');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to reorder competitors');
      await loadWorkspace();
    }
  };

  const handleMoveCompetitor = async (compId: string, direction: -1 | 1) => {
    setOpenMenuCompId(null);
    const idx = activeCompetitors.findIndex((c) => c.id === compId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= activeCompetitors.length) return;
    const copy = [...activeCompetitors];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    await persistCompetitorOrder(copy);
  };

  const handleDropCompetitor = async (targetCompId: string) => {
    if (!draggedCompId || draggedCompId === targetCompId) {
      setDraggedCompId(null);
      return;
    }
    const fromIdx = activeCompetitors.findIndex((c) => c.id === draggedCompId);
    const toIdx = activeCompetitors.findIndex((c) => c.id === targetCompId);
    setDraggedCompId(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...activeCompetitors];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    await persistCompetitorOrder(copy);
  };

  const handleTrackProduct = async (productId: string) => {
    setPageError(null);
    try {
      const res = await apiFetch('/api/pricing/tracked-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: productId }),
      });
      await parseJsonResponse(res, 'Failed to track product');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to track product');
    }
  };

  const handleUntrackProduct = async (productId: string) => {
    setPageError(null);
    try {
      const res = await apiFetch(`/api/pricing/tracked-products/${productId}`, {
        method: 'DELETE',
      });
      await parseJsonResponse(res, 'Failed to untrack product');
      await loadWorkspace();
    } catch (err: any) {
      setPageError(err.message || 'Failed to untrack product');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError(null);
    const val = Number(adjPercentInput);
    if (!Number.isFinite(val)) {
      setSettingsError('Enter a valid number (e.g. -2, 0, 5).');
      return;
    }
    setIsSavingSettings(true);
    try {
      const res = await apiFetch('/api/pricing/market-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suggested_price_adjustment_percent: val }),
      });
      await parseJsonResponse(res, 'Failed to save adjustment setting');
      if (workspaceData) {
        setWorkspaceData({
          ...workspaceData,
          suggested_price_adjustment_percent: val,
        });
      }
      setShowSettingsModal(false);
      await loadWorkspace();
    } catch (err: any) {
      setSettingsError(err.message || 'Failed to save adjustment setting');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // --- Log / Edit Modal Handlers ---
  const openLogModalForCreate = (prefillProductId?: string, prefillCompId?: string) => {
    setEditingObsId(null);
    setLogModalError(null);
    const prod = prefillProductId ? productsById.get(prefillProductId) : undefined;
    setLogMatchStatus('matched');
    setLogProductId(prod?.id || '');
    setLogProductInput(prod ? prod.display_name : '');
    setShowProductDropdown(false);
    setLogCompetitorId(prefillCompId || activeCompetitors[0]?.id || 'custom');
    setLogCustomCompName('');
    setLogCompProductName(prod ? prod.display_name : '');
    setLogPrice('');
    setLogDate(todayIsoDate());
    setLogSourceLink('');
    setLogAvailability('available');
    setLogNotes('');
    setShowLogModal(true);
  };

  const openLogModalForEdit = (obs: MarketCompetitorPrice) => {
    setEditingObsId(obs.id);
    setLogModalError(null);
    const matched = isObservationMatched(obs) && Boolean(obs.product_id && productsById.get(obs.product_id));
    const prod = matched && obs.product_id ? productsById.get(obs.product_id) : undefined;
    setLogMatchStatus(matched ? 'matched' : 'unmatched');
    setLogProductId(prod?.id || '');
    setLogProductInput(prod ? prod.display_name : '');
    setShowProductDropdown(false);

    const matchedComp = resolvedCompetitors.find(
      (c) =>
        (obs.competitor_id && c.id === obs.competitor_id) ||
        c.name.trim().toLowerCase() === obs.competitor_name.trim().toLowerCase()
    );
    setLogCompetitorId(matchedComp?.id || 'custom');
    setLogCustomCompName(matchedComp ? '' : obs.competitor_name);
    setLogCompProductName(obs.competitor_product_name || obs.product_name || '');
    setLogPrice(String(getObservationPrice(obs) || ''));
    setLogDate(normalizeClientObservationDate(obs) || todayIsoDate());
    setLogSourceLink(obs.source_link || obs.competitor_url || '');
    setLogAvailability(isObservationAvailable(obs) ? 'available' : 'out_of_stock');
    setLogNotes(obs.notes || '');
    setShowLogModal(true);
  };

  const handleSelectLogProduct = (prod: (typeof products)[number]) => {
    setLogProductId(prod.id);
    setLogProductInput(prod.display_name);
    if (!logCompProductName.trim()) {
      setLogCompProductName(prod.display_name);
    }
    setShowProductDropdown(false);
  };

  const submitLogObservation = async (keepOpenForAnother: boolean) => {
    setLogModalError(null);

    if (logMatchStatus === 'matched' && !logProductId) {
      setLogModalError('Please select a Mirage product or switch status to Unmatched.');
      return;
    }

    const selectedComp =
      logCompetitorId && logCompetitorId !== 'custom'
        ? resolvedCompetitors.find((c) => c.id === logCompetitorId)
        : undefined;
    const resolvedCompName = selectedComp ? selectedComp.name : logCustomCompName.trim();
    if (!resolvedCompName) {
      setLogModalError('Please select or enter a competitor name.');
      return;
    }

    const numericPrice = Number(logPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setLogModalError('Price must be greater than 0.');
      return;
    }

    const cleanUrl = logSourceLink.trim();
    if (cleanUrl && !isValidClientSourceUrl(cleanUrl)) {
      setLogModalError('Source link must start with http:// or https://');
      return;
    }

    const cleanCompProdName =
      logCompProductName.trim() ||
      (logMatchStatus === 'matched' && logProductId
        ? productsById.get(logProductId)?.display_name || ''
        : '');
    if (!cleanCompProdName) {
      setLogModalError('Competitor product name is required.');
      return;
    }

    const payload = {
      product_id: logMatchStatus === 'matched' ? logProductId : null,
      tracked_product_id: logMatchStatus === 'matched' ? logProductId : null,
      competitor_id: selectedComp?.id,
      competitor_name: resolvedCompName,
      competitor_product_name: cleanCompProdName,
      price: numericPrice,
      competitor_price: numericPrice,
      observation_date: logDate || todayIsoDate(),
      source_link: cleanUrl || undefined,
      competitor_url: cleanUrl || undefined,
      availability: logAvailability,
      in_stock: logAvailability === 'available',
      match_status: logMatchStatus,
      notes: logNotes.trim() || undefined,
    };

    setIsSubmittingLog(true);
    try {
      if (apiLoaded || typeof window === 'undefined' || !contextRecordCompetitorPrice) {
        const endpoint = editingObsId
          ? `/api/pricing/competitors/${editingObsId}`
          : '/api/pricing/competitors';
        const method = editingObsId ? 'PUT' : 'POST';
        const res = await apiFetch(endpoint, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        await parseJsonResponse(res, 'Failed to save competitor price');
        await loadWorkspace();
      } else {
        // Fallback when API endpoint is absent in mocked test environment
        await contextRecordCompetitorPrice({
          product_id: payload.product_id || '',
          competitor_name: payload.competitor_name,
          competitor_price: payload.competitor_price,
          competitor_url: payload.competitor_url,
          in_stock: payload.in_stock,
          notes: payload.notes,
        });
      }

      if (keepOpenForAnother && !editingObsId) {
        setLogProductId('');
        setLogProductInput('');
        setLogCompProductName('');
        setLogPrice('');
        setLogSourceLink('');
        setLogNotes('');
        setLogAvailability('available');
        window.setTimeout(() => productSearchInputRef.current?.focus(), 20);
      } else {
        setShowLogModal(false);
      }
    } catch (err: any) {
      setLogModalError(err.message || 'Failed to save competitor price');
    } finally {
      setIsSubmittingLog(false);
    }
  };

  const handleDeleteObservation = async (obsId: string) => {
    setLogModalError(null);
    setPageError(null);
    try {
      if (apiLoaded) {
        const res = await apiFetch(`/api/pricing/competitors/${obsId}`, {
          method: 'DELETE',
        });
        await parseJsonResponse(res, 'Failed to delete observation');
        await loadWorkspace();
      } else if (contextDeleteCompetitorPrice) {
        await contextDeleteCompetitorPrice(obsId);
      }
      setShowLogModal(false);
    } catch (err: any) {
      const msg = err.message || 'Failed to delete observation';
      if (showLogModal) setLogModalError(msg);
      else setPageError(msg);
    }
  };

  const selectedLogProduct = logProductId ? productsById.get(logProductId) : undefined;

  return (
    <div className={`erp-page-workspace ${styles.workspace}`} id="market-intelligence-matrix-view">
      {/* Header & Compact Actions */}
      <PageHeader
        eyebrow="Product & Pricing"
        title="Market Intelligence"
        actions={
          canManage ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setTrackSearchInput('');
                  setShowTrackModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <PackagePlus className="w-3.5 h-3.5 text-[var(--accent)]" />
                Track Product
              </button>
              <button
                type="button"
                onClick={() => setShowAddCompBar((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--status-teal)]" />
                Add Competitor
              </button>
              {inactiveCompetitors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowInactiveModal(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  Inactive ({inactiveCompetitors.length})
                </button>
              )}
              <button
                type="button"
                aria-label="Global suggested price settings"
                onClick={() => {
                  setAdjPercentInput(String(adjustmentPercent));
                  setSettingsError(null);
                  setShowSettingsModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
                title="Suggested Price Rule Settings"
              >
                <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span className={styles.tabular}>
                  {adjustmentPercent > 0 ? `+${adjustmentPercent}%` : `${adjustmentPercent}%`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openLogModalForCreate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Competitor Price
              </button>
            </>
          ) : undefined
        }
      />

      {/* Quick Inline Add Competitor Bar */}
      {showAddCompBar && canManage && (
        <form
          onSubmit={handleAddCompetitor}
          className="flex flex-wrap items-center gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3"
        >
          <input
            type="text"
            value={quickCompName}
            onChange={(e) => setQuickCompName(e.target.value)}
            placeholder="Competitor store name..."
            autoFocus
            className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[var(--accent)] text-white cursor-pointer"
          >
            Add Column
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddCompBar(false);
              setQuickCompName('');
            }}
            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border)] text-[var(--text-muted)] cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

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
          <button type="button" onClick={() => setPageError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Active Competitors</div>
          <div className={`text-xl font-bold text-[var(--status-teal)] mt-0.5 ${styles.tabular}`}>
            {activeCompetitors.length}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Tracked Products</div>
          <div className={`text-xl font-bold text-[var(--text)] mt-0.5 ${styles.tabular}`}>
            {trackedProducts.length}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Adjustment Rule</div>
          <div className={`text-xl font-bold text-[var(--status-green)] mt-0.5 ${styles.tabular}`}>
            {adjustmentPercent > 0 ? `+${adjustmentPercent}%` : `${adjustmentPercent}%`}
          </div>
        </div>
        <div
          data-testid="unmatched-products-kpi"
          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3"
        >
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">Unmatched Observations</div>
          <div
            className={`text-xl font-bold mt-0.5 ${styles.tabular} ${
              unmatchedObservations.length > 0 ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'
            }`}
          >
            {unmatchedObservations.length}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex flex-col sm:flex-row gap-2.5 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search product, SKU, brand, competitor..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Filter by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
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
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Categories</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date range"
            value={dateRangeFilter}
            onChange={(e) => setDateRangeFilter(e.target.value as DateRangeFilter)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Dates</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>
        </div>
      </div>

      {/* Main Comparison Matrix */}
      <div className={styles.matrixCard} data-testid="market-matrix-container">
        {isLoading ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            Loading Market Intelligence...
          </div>
        ) : (
          <div className={styles.matrixScroll} data-testid="market-matrix-scroll">
            <table className={styles.matrixTable}>
              <thead>
                <tr>
                  {/* Sticky Left: Own Product */}
                  <th className={styles.ownHeaderCell}>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text)]">
                      Own Product
                    </div>
                  </th>

                  {/* Dynamic Competitor Columns */}
                  {activeCompetitors.map((comp, idx) => (
                    <th
                      key={comp.id}
                      className={`${styles.compHeaderCell} ${
                        draggedCompId === comp.id ? styles.compHeaderDragging : ''
                      }`}
                      draggable={canManage && renamingCompId !== comp.id}
                      onDragStart={() => setDraggedCompId(comp.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => void handleDropCompetitor(comp.id)}
                      onDragEnd={() => setDraggedCompId(null)}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="min-w-0 flex-1">
                          {renamingCompId === comp.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                aria-label={`Rename ${comp.name}`}
                                value={renamingCompValue}
                                onChange={(e) => setRenamingCompValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSaveRenameCompetitor(comp);
                                  } else if (e.key === 'Escape') {
                                    setRenamingCompId(null);
                                  }
                                }}
                                autoFocus
                                className="w-full px-1.5 py-0.5 text-xs rounded border border-[var(--accent)] bg-[var(--surface)] text-[var(--text)] font-bold"
                              />
                              <button
                                type="button"
                                aria-label="Save competitor name"
                                onClick={() => void handleSaveRenameCompetitor(comp)}
                                className="p-0.5 text-[var(--status-green)] cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (!canManage) return;
                                setRenamingCompId(comp.id);
                                setRenamingCompValue(comp.name);
                              }}
                              className="text-left font-bold text-[var(--text)] hover:text-[var(--accent)] transition-colors cursor-pointer break-words"
                              title={canManage ? 'Click to rename competitor' : comp.name}
                            >
                              {comp.name}
                            </button>
                          )}
                        </div>

                        {canManage && renamingCompId !== comp.id && (
                          <div className="relative flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Move ${comp.name} left`}
                              disabled={idx === 0}
                              onClick={() => void handleMoveCompetitor(comp.id, -1)}
                              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                              title="Move left"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${comp.name} right`}
                              disabled={idx === activeCompetitors.length - 1}
                              onClick={() => void handleMoveCompetitor(comp.id, 1)}
                              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                              title="Move right"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Actions for ${comp.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuCompId((prev) => (prev === comp.id ? null : comp.id));
                              }}
                              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>

                            {openMenuCompId === comp.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-6 z-50 w-36 rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg py-1 text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuCompId(null);
                                    setRenamingCompId(comp.id);
                                    setRenamingCompValue(comp.name);
                                  }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)] text-[var(--text)] cursor-pointer"
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleCompetitorActive(comp, false)}
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)] text-[var(--status-amber)] cursor-pointer"
                                >
                                  Deactivate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCompetitor(comp)}
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)] text-[var(--status-red)] cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </th>
                  ))}

                  {/* Sticky Right: My Price | Price Diff (%) | Suggested Price */}
                  <th className={styles.summaryHeaderCell}>
                    <div className={styles.summaryGrid}>
                      <div className="text-right text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        My Price
                      </div>
                      <div className="text-right text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Price Diff (%)
                      </div>
                      <div className="text-right text-[10px] font-bold uppercase tracking-wider text-[var(--status-green)]">
                        Suggested Price
                      </div>
                    </div>
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredTrackedProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={2 + activeCompetitors.length}
                      className="px-6 py-12 text-center text-xs text-[var(--text-muted)]"
                    >
                      <div className="font-semibold text-[var(--text)] mb-2">
                        {trackedProducts.length === 0
                          ? 'No tracked products yet'
                          : 'No tracked products match your filters'}
                      </div>
                      {canManage && trackedProducts.length === 0 && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowTrackModal(true)}
                            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold cursor-pointer"
                          >
                            Track Product
                          </button>
                          <button
                            type="button"
                            onClick={() => openLogModalForCreate()}
                            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer"
                          >
                            Log Competitor Price
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredTrackedProducts.map((prod) => {
                    const compMap = latestMatrix.get(prod.id);
                    const myPrice = Number(prod.selling_price || 0);

                    // Collect active competitor observations for this product
                    const activeRowObservations: MarketCompetitorPrice[] = [];
                    activeCompetitors.forEach((comp) => {
                      const obs = getCellObservation(compMap, comp);
                      if (obs) activeRowObservations.push(obs);
                    });

                    const { suggestedPrice, marketAverage } = calculateClientSuggestedPrice(
                      activeRowObservations,
                      adjustmentPercent
                    );
                    const aggregateDiffPct =
                      marketAverage !== null
                        ? calculateClientPriceDiffPercent(marketAverage, myPrice)
                        : null;

                    return (
                      <tr key={prod.id} className={styles.matrixRow}>
                        {/* Sticky Left: Own Product */}
                        <td className={styles.ownBodyCell}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className={styles.productTitle}>{prod.display_name}</div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1 text-[10px] text-[var(--text-muted)]">
                                <span className="font-mono font-semibold text-[var(--text-secondary)]">
                                  {prod.sku}
                                </span>
                                <span>&bull;</span>
                                <span>{prod.brand}</span>
                                <span>&bull;</span>
                                <span>{prod.concentration}</span>
                                <span>{prod.size_variant}</span>
                              </div>
                            </div>

                            {canManage && apiLoaded && (
                              <button
                                type="button"
                                onClick={() => void handleUntrackProduct(prod.id)}
                                className="p-1 text-[var(--text-muted)] hover:text-[var(--status-red)] rounded cursor-pointer shrink-0"
                                title="Remove from Market Intelligence"
                                aria-label={`Untrack ${prod.display_name}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="mt-1.5">
                            <button
                              type="button"
                              onClick={() => focusProductInPricing(prod.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              Price List
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>

                        {/* Competitor Matrix Cells */}
                        {activeCompetitors.map((comp) => {
                          const obs = getCellObservation(compMap, comp);
                          if (!obs) {
                            return (
                              <td key={comp.id} className={styles.compBodyCell}>
                                {canManage ? (
                                  <button
                                    type="button"
                                    onClick={() => openLogModalForCreate(prod.id, comp.id)}
                                    className={styles.emptyCellBtn}
                                    aria-label={`Log price for ${prod.display_name} at ${comp.name}`}
                                  >
                                    <span className="text-[11px] font-mono">&mdash;</span>
                                    <span className="text-[10px] font-semibold">+ Log</span>
                                  </button>
                                ) : (
                                  <div className="py-5 text-center text-[var(--text-muted)] font-mono">
                                    &mdash;
                                  </div>
                                )}
                              </td>
                            );
                          }

                          const obsPrice = getObservationPrice(obs);
                          const cellDiffPct = calculateClientPriceDiffPercent(obsPrice, myPrice);
                          const available = isObservationAvailable(obs);
                          const matched = isObservationMatched(obs);
                          const obsDate = normalizeClientObservationDate(obs);
                          const sourceUrl = obs.source_link || obs.competitor_url;

                          return (
                            <td key={comp.id} className={styles.compBodyCell}>
                              <div
                                role={canManage ? 'button' : undefined}
                                tabIndex={canManage ? 0 : undefined}
                                onClick={() => {
                                  if (canManage) openLogModalForEdit(obs);
                                }}
                                onKeyDown={(e) => {
                                  if (canManage && (e.key === 'Enter' || e.key === ' ')) {
                                    e.preventDefault();
                                    openLogModalForEdit(obs);
                                  }
                                }}
                                className={styles.cellCard}
                              >
                                <div className="text-[11px] font-semibold text-[var(--text)] leading-snug break-words">
                                  {obs.competitor_product_name || obs.product_name}
                                </div>

                                <div className="flex items-baseline justify-between gap-2">
                                  <span
                                    className={`text-sm font-bold text-[var(--text)] ${styles.tabular}`}
                                  >
                                    ৳{obsPrice.toLocaleString()}
                                  </span>
                                  <span
                                    className={`text-[11px] font-bold ${styles.tabular} ${
                                      cellDiffPct === null
                                        ? 'text-[var(--text-muted)]'
                                        : cellDiffPct > 0
                                        ? 'text-[var(--status-green)]'
                                        : cellDiffPct < 0
                                        ? 'text-[var(--status-red)]'
                                        : 'text-[var(--text-muted)]'
                                    }`}
                                  >
                                    {formatSignedPercent(cellDiffPct)}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                                  <span className={styles.tabular}>{obsDate}</span>
                                  {sourceUrl && (
                                    <a
                                      href={sourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-[var(--accent)] hover:underline inline-flex items-center"
                                      title="Open source link"
                                      aria-label="Open source link"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                      available
                                        ? 'bg-[color-mix(in_srgb,var(--status-green)_14%,transparent)] text-[var(--status-green)]'
                                        : 'bg-[color-mix(in_srgb,var(--status-red)_14%,transparent)] text-[var(--status-red)]'
                                    }`}
                                  >
                                    {available ? 'In Stock' : 'Out of Stock'}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                      matched
                                        ? 'bg-[color-mix(in_srgb,var(--status-teal)_14%,transparent)] text-[var(--status-teal)]'
                                        : 'bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] text-[var(--status-amber)]'
                                    }`}
                                  >
                                    {matched ? 'MATCHED' : 'UNMATCHED'}
                                  </span>
                                </div>
                              </div>
                            </td>
                          );
                        })}

                        {/* Sticky Right: My Price | Price Diff (%) | Suggested Price */}
                        <td className={styles.summaryBodyCell}>
                          <div className={styles.summaryGrid}>
                            <div className="text-right">
                              <div className={`text-xs font-bold text-[var(--text)] ${styles.tabular}`}>
                                ৳{myPrice.toLocaleString()}
                              </div>
                            </div>

                            <div className="text-right">
                              <span
                                className={`text-xs font-bold ${styles.tabular} ${
                                  aggregateDiffPct === null
                                    ? 'text-[var(--text-muted)]'
                                    : aggregateDiffPct > 0
                                    ? 'text-[var(--status-green)]'
                                    : aggregateDiffPct < 0
                                    ? 'text-[var(--status-red)]'
                                    : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {formatSignedPercent(aggregateDiffPct)}
                              </span>
                            </div>

                            <div className={suggestedPrice !== null ? styles.suggestedPill : styles.suggestedPillNa}>
                              {suggestedPrice !== null ? (
                                <span
                                  className={`text-xs font-extrabold text-[var(--status-green)] ${styles.tabular}`}
                                >
                                  ৳{suggestedPrice.toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-xs font-bold text-[var(--text-muted)]">N/A</span>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unmatched Observations Section */}
      {unmatchedObservations.length > 0 && (
        <div
          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden"
          data-testid="unmatched-observations-section"
        >
          <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text)]">
              <AlertTriangle className="w-4 h-4 text-[var(--status-amber)]" />
              <span>Unmatched Observations ({unmatchedObservations.length})</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                  <th className="px-4 py-2 text-left font-bold">Competitor</th>
                  <th className="px-4 py-2 text-left font-bold">Competitor Product Name</th>
                  <th className="px-4 py-2 text-right font-bold">Price</th>
                  <th className="px-4 py-2 text-left font-bold">Date</th>
                  <th className="px-4 py-2 text-left font-bold">Availability</th>
                  <th className="px-4 py-2 text-left font-bold">Status</th>
                  <th className="px-4 py-2 text-left font-bold">Link</th>
                  {canManage && <th className="px-4 py-2 text-right font-bold">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {unmatchedObservations.map((obs) => {
                  const available = isObservationAvailable(obs);
                  const sourceUrl = obs.source_link || obs.competitor_url;
                  const obsPrice = getObservationPrice(obs);
                  return (
                    <tr key={obs.id} className="hover:bg-[var(--surface-hover)]">
                      <td className="px-4 py-2.5 font-semibold text-[var(--text)]">
                        {obs.competitor_name}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text)]">
                        {obs.competitor_product_name || obs.product_name}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-bold ${styles.tabular}`}>
                        ৳{obsPrice.toLocaleString()}
                      </td>
                      <td className={`px-4 py-2.5 text-[var(--text-muted)] ${styles.tabular}`}>
                        {normalizeClientObservationDate(obs)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            available
                              ? 'bg-[color-mix(in_srgb,var(--status-green)_14%,transparent)] text-[var(--status-green)]'
                              : 'bg-[color-mix(in_srgb,var(--status-red)_14%,transparent)] text-[var(--status-red)]'
                          }`}
                        >
                          {available ? 'In Stock' : 'Out of Stock'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] text-[var(--status-amber)]">
                          UNMATCHED
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {sourceUrl ? (
                          <a
                            href={sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[var(--accent)] hover:underline inline-flex items-center"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          <span className="text-[var(--text-muted)]">&mdash;</span>
                        )}
                      </td>
                      {canManage && (
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openLogModalForEdit(obs)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border)] text-[var(--accent)] font-semibold hover:bg-[var(--surface-sunken)] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Match
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteObservation(obs.id)}
                              className="p-1 text-[var(--status-red)] hover:bg-[var(--surface-sunken)] rounded cursor-pointer"
                              aria-label="Delete observation"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* --- Log / Edit Competitor Price Modal --- */}
      {showLogModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <h3 className="text-sm font-bold text-[var(--text)]">
                {editingObsId ? 'Edit Competitor Price' : 'Log Competitor Price'}
              </h3>
              <button
                type="button"
                onClick={() => setShowLogModal(false)}
                aria-label="Close"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitLogObservation(false);
              }}
              className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto"
            >
              {/* Match Status Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLogMatchStatus('matched')}
                  className={`py-1.5 px-3 rounded-lg border font-bold cursor-pointer ${
                    logMatchStatus === 'matched'
                      ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]'
                      : 'border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  Matched to ERP Product
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLogMatchStatus('unmatched');
                    setLogProductId('');
                  }}
                  className={`py-1.5 px-3 rounded-lg border font-bold cursor-pointer ${
                    logMatchStatus === 'unmatched'
                      ? 'border-[var(--status-amber)] bg-[color-mix(in_srgb,var(--status-amber)_12%,transparent)] text-[var(--status-amber)]'
                      : 'border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  Unmatched Item
                </button>
              </div>

              {/* Searchable Product Selector */}
              {logMatchStatus === 'matched' && (
                <div className="relative">
                  <label className="block font-bold text-[var(--text)] mb-1">
                    Own Product *
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      ref={productSearchInputRef}
                      type="text"
                      aria-label="Search own product"
                      value={logProductInput}
                      onFocus={() => setShowProductDropdown(true)}
                      onChange={(e) => {
                        setLogProductInput(e.target.value);
                        setShowProductDropdown(true);
                        if (selectedLogProduct && e.target.value !== selectedLogProduct.display_name) {
                          setLogProductId('');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (!showProductDropdown || logProductCandidates.length === 0) return;
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setHighlightedProductIdx((i) =>
                            Math.min(i + 1, logProductCandidates.length - 1)
                          );
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setHighlightedProductIdx((i) => Math.max(i - 1, 0));
                        } else if (e.key === 'Enter') {
                          e.preventDefault();
                          const picked = logProductCandidates[highlightedProductIdx];
                          if (picked) handleSelectLogProduct(picked);
                        }
                      }}
                      placeholder="Search product name, SKU, brand, barcode..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
                    />
                  </div>

                  {selectedLogProduct && (
                    <div className="mt-1 flex items-center justify-between px-2.5 py-1 rounded bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] text-[11px] font-semibold text-[var(--text)]">
                      <span>
                        {selectedLogProduct.display_name} ({selectedLogProduct.sku})
                      </span>
                      <span className={styles.tabular}>
                        My Price: ৳{selectedLogProduct.selling_price.toLocaleString()}
                      </span>
                    </div>
                  )}

                  {showProductDropdown && (
                    <div
                      role="listbox"
                      aria-label="Product search results"
                      className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-md divide-y divide-[var(--border)]"
                    >
                      {logProductCandidates.length === 0 ? (
                        <div className="px-3 py-2 text-[var(--text-muted)]">No matching products</div>
                      ) : (
                        logProductCandidates.map((p, idx) => (
                          <button
                            key={p.id}
                            type="button"
                            role="option"
                            aria-selected={logProductId === p.id}
                            onClick={() => handleSelectLogProduct(p)}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                              idx === highlightedProductIdx
                                ? 'bg-[var(--surface-hover)]'
                                : 'hover:bg-[var(--surface-hover)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--text)] truncate">
                                {p.display_name}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {p.sku} &bull; {p.brand}
                              </div>
                            </div>
                            <span className={`font-bold text-[var(--text)] shrink-0 ${styles.tabular}`}>
                              ৳{p.selling_price.toLocaleString()}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Competitor *</label>
                  <select
                    aria-label="Select competitor"
                    value={logCompetitorId}
                    onChange={(e) => setLogCompetitorId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                  >
                    {resolvedCompetitors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.is_active === false ? ' (Inactive)' : ''}
                      </option>
                    ))}
                    <option value="custom">+ Add New Competitor</option>
                  </select>
                  {logCompetitorId === 'custom' && (
                    <input
                      type="text"
                      aria-label="New competitor name"
                      value={logCustomCompName}
                      onChange={(e) => setLogCustomCompName(e.target.value)}
                      placeholder="Competitor store name..."
                      className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Price (৳) *</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    aria-label="Competitor price"
                    value={logPrice}
                    onChange={(e) => setLogPrice(e.target.value)}
                    placeholder="e.g. 2650"
                    className={`w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-bold ${styles.tabular}`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">
                  Competitor Product Name *
                </label>
                <input
                  type="text"
                  aria-label="Competitor product name"
                  value={logCompProductName}
                  onChange={(e) => setLogCompProductName(e.target.value)}
                  placeholder="Product title as listed by competitor..."
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Observation Date</label>
                  <input
                    type="date"
                    aria-label="Observation date"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] ${styles.tabular}`}
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Availability</label>
                  <select
                    aria-label="Availability"
                    value={logAvailability}
                    onChange={(e) => setLogAvailability(e.target.value as MarketAvailability)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                  >
                    <option value="available">Available (In Stock)</option>
                    <option value="out_of_stock">Out of Stock</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Source Link</label>
                <div className="relative">
                  <Link2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="url"
                    aria-label="Source link"
                    value={logSourceLink}
                    onChange={(e) => setLogSourceLink(e.target.value)}
                    placeholder="https://..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Notes</label>
                <input
                  type="text"
                  aria-label="Notes"
                  value={logNotes}
                  onChange={(e) => setLogNotes(e.target.value)}
                  placeholder="Optional note..."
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
                <div>
                  {editingObsId && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteObservation(editingObsId)}
                      className="px-3 py-1.5 rounded-lg border border-[var(--status-red)] text-[var(--status-red)] font-bold hover:bg-[color-mix(in_srgb,var(--status-red)_8%,transparent)] cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLogModal(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text)] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  {!editingObsId && (
                    <button
                      type="button"
                      disabled={isSubmittingLog}
                      onClick={() => void submitLogObservation(true)}
                      className="px-3.5 py-1.5 rounded-lg border border-[var(--accent)] text-[var(--accent)] font-bold hover:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] cursor-pointer disabled:opacity-50"
                    >
                      Save &amp; Add Another
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isSubmittingLog}
                    className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingLog
                      ? 'Saving...'
                      : editingObsId
                      ? 'Update Observation'
                      : 'Save Observation'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- Track Products Modal --- */}
      {showTrackModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <h3 className="text-sm font-bold text-[var(--text)]">Track Products</h3>
              <button
                type="button"
                onClick={() => setShowTrackModal(false)}
                aria-label="Close"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={trackSearchInput}
                  onChange={(e) => setTrackSearchInput(e.target.value)}
                  placeholder="Search ERP products by name, SKU, brand, barcode..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)]"
                />
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg">
                {trackProductCandidates.map((p) => {
                  const isTracked = trackedProductIdSet.has(p.id);
                  return (
                    <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text)] truncate">
                          {p.display_name}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {p.sku} &bull; {p.brand} &bull; ৳{p.selling_price.toLocaleString()}
                        </div>
                      </div>
                      {isTracked ? (
                        <button
                          type="button"
                          onClick={() => void handleUntrackProduct(p.id)}
                          className="px-2.5 py-1 rounded border border-[var(--border)] text-[var(--text-muted)] font-semibold hover:text-[var(--status-red)] cursor-pointer shrink-0"
                        >
                          Untrack
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleTrackProduct(p.id)}
                          className="px-2.5 py-1 rounded bg-[var(--accent)] text-white font-bold cursor-pointer shrink-0"
                        >
                          Track
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- Inactive Competitors Modal --- */}
      {showInactiveModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <h3 className="text-sm font-bold text-[var(--text)]">Inactive Competitors</h3>
              <button
                type="button"
                onClick={() => setShowInactiveModal(false)}
                aria-label="Close"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2 max-h-72 overflow-y-auto">
              {inactiveCompetitors.length === 0 ? (
                <div className="text-[var(--text-muted)]">No inactive competitors.</div>
              ) : (
                inactiveCompetitors.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)]"
                  >
                    <span className="font-bold text-[var(--text)]">{c.name}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleCompetitorActive(c, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--status-green)] text-white font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Activate
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCompetitor(c)}
                        className="p-1 text-[var(--status-red)] cursor-pointer"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- Global Suggested Price Settings Modal --- */}
      {showSettingsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl text-xs">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <h3 className="text-sm font-bold text-[var(--text)]">Suggested Price Settings</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                aria-label="Close"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveSettings(e)} className="p-5 space-y-4">
              <div>
                <label className="block font-bold text-[var(--text)] mb-1">
                  Global Adjustment (%)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    aria-label="Suggested price adjustment percentage"
                    value={adjPercentInput}
                    onChange={(e) => setAdjPercentInput(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-bold ${styles.tabular}`}
                  />
                  <span className="font-bold text-[var(--text-muted)]">%</span>
                </div>
              </div>

              {settingsError && (
                <div role="alert" className="text-[var(--status-red)] font-semibold">
                  {settingsError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text)] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSettings}
                  className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingSettings ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
