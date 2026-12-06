import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ClipboardCheck,
  Plus,
  Search,
  Scan,
  Save,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Building2,
  RefreshCw,
  ArrowRight,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { StockCheckSession, StockCheckItem } from '../../types';
import { PageHeader } from '../common/PageHeader';
import { sound } from '../../lib/audio';

type RowFilter = 'all' | 'uncounted' | 'counted' | 'variances';

export const StockCheckView: React.FC = () => {
  const {
    stockChecks,
    warehouses,
    createStockCheckSession,
    updateStockCheckSession,
    finalizeStockCheckSession,
    cancelStockCheckSession,
    fetchStockChecks,
    setActivePath,
  } = useApp();
  const { can } = useAuth();

  const [selectedWarehouse, setSelectedWarehouse] = useState<'wh_main' | 'wh_shop'>('wh_main');
  const [newNotes, setNewNotes] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftItems, setDraftItems] = useState<StockCheckItem[]>([]);
  const [draftNotes, setDraftNotes] = useState('');
  const [dirty, setDirty] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [scanCode, setScanCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const scanInputRef = useRef<HTMLInputElement | null>(null);

  const activeSession: StockCheckSession | null = useMemo(() => {
    if (selectedId) {
      const found = stockChecks.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return stockChecks.find((s) => s.status === 'draft') || stockChecks[0] || null;
  }, [stockChecks, selectedId]);

  useEffect(() => {
    if (activeSession) {
      setDraftItems(activeSession.items.map((it) => ({ ...it })));
      setDraftNotes(activeSession.notes || '');
      setDirty(false);
      setConfirmFinalize(false);
      setConfirmCancel(false);
    } else {
      setDraftItems([]);
      setDraftNotes('');
      setDirty(false);
    }
  }, [activeSession?.id, activeSession?.status, activeSession?.completed_at]);

  const isDraft = activeSession?.status === 'draft';
  const canAdjust = can('adjust_stock');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return draftItems.filter((it) => {
      if (rowFilter === 'uncounted' && it.counted_qty !== null) return false;
      if (rowFilter === 'counted' && it.counted_qty === null) return false;
      if (rowFilter === 'variances' && (it.counted_qty === null || it.variance === 0)) return false;
      if (!q) return true;
      return (
        it.sku.toLowerCase().includes(q) ||
        it.product_name.toLowerCase().includes(q) ||
        (it.barcode && it.barcode.toLowerCase().includes(q))
      );
    });
  }, [draftItems, rowFilter, searchQuery]);

  const summaryStats = useMemo(() => {
    const total = draftItems.length;
    const counted = draftItems.filter((it) => it.counted_qty !== null).length;
    const varianceSkus = draftItems.filter((it) => it.counted_qty !== null && it.variance !== 0).length;
    const netUnits = draftItems.reduce((s, it) => s + (it.counted_qty !== null ? it.variance : 0), 0);
    const netValue = Math.round(
      draftItems.reduce((s, it) => s + (it.counted_qty !== null ? it.variance_value : 0), 0) * 100
    ) / 100;
    return { total, counted, varianceSkus, netUnits, netValue };
  }, [draftItems]);

  const handleStartNewCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const created = await createStockCheckSession({
        warehouse_id: selectedWarehouse,
        notes: newNotes.trim() || undefined,
      });
      setSelectedId(created.id);
      setNewNotes('');
      sound.playSuccessBeep();
      setSuccessMsg(`Started ${created.check_number} for ${created.warehouse_name} (${created.items.length} SKUs).`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to start stock check session');
      sound.playErrorBuzzer();
    } finally {
      setBusy(false);
    }
  };

  const updateItemCount = (productId: string, rawVal: string) => {
    if (!isDraft || !canAdjust) return;
    setDraftItems((prev) =>
      prev.map((it) => {
        if (it.product_id !== productId) return it;
        if (rawVal.trim() === '') {
          return { ...it, counted_qty: null, variance: 0, variance_value: 0 };
        }
        const parsed = Math.max(0, Math.floor(Number(rawVal)));
        if (!Number.isFinite(parsed)) return it;
        const variance = parsed - it.system_on_hand;
        return {
          ...it,
          counted_qty: parsed,
          variance,
          variance_value: Math.round(variance * it.unit_cost * 100) / 100,
        };
      })
    );
    setDirty(true);
  };

  const updateItemReason = (productId: string, reason: string) => {
    if (!isDraft || !canAdjust) return;
    setDraftItems((prev) =>
      prev.map((it) => (it.product_id === productId ? { ...it, reason } : it))
    );
    setDirty(true);
  };

  const handleFillRemainingMatched = () => {
    if (!isDraft || !canAdjust) return;
    setDraftItems((prev) =>
      prev.map((it) =>
        it.counted_qty !== null
          ? it
          : { ...it, counted_qty: it.system_on_hand, variance: 0, variance_value: 0 }
      )
    );
    setDirty(true);
    setSuccessMsg('Marked remaining uncounted SKUs as matching system on-hand. Review & Save or Finalize.');
  };

  const handleBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanCode.trim().toUpperCase();
    if (!code || !isDraft || !canAdjust) return;
    const target = draftItems.find(
      (it) =>
        (it.barcode && it.barcode.toUpperCase() === code) ||
        it.sku.toUpperCase() === code
    );
    if (!target) {
      sound.playErrorBuzzer();
      setErrorMsg(`No SKU or barcode matching "${scanCode.trim()}" in this stock check.`);
      setScanCode('');
      return;
    }
    const nextQty = (target.counted_qty ?? 0) + 1;
    setDraftItems((prev) =>
      prev.map((it) => {
        if (it.product_id !== target.product_id) return it;
        const variance = nextQty - it.system_on_hand;
        return {
          ...it,
          counted_qty: nextQty,
          variance,
          variance_value: Math.round(variance * it.unit_cost * 100) / 100,
        };
      })
    );
    setDirty(true);
    setErrorMsg(null);
    sound.playSuccessBeep();
    setSuccessMsg(`Counted ${target.sku} (${target.product_name}): ${nextQty}`);
    setScanCode('');
    scanInputRef.current?.focus();
  };

  const handleSaveDraft = async (): Promise<StockCheckSession | null> => {
    if (!activeSession || !isDraft) return null;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await updateStockCheckSession(activeSession.id, {
        counts: draftItems.map((it) => ({
          product_id: it.product_id,
          counted_qty: it.counted_qty,
          reason: it.reason,
        })),
        notes: draftNotes,
      });
      setDirty(false);
      sound.playSuccessBeep();
      setSuccessMsg(`Saved draft ${updated.check_number}.`);
      return updated;
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save stock check');
      sound.playErrorBuzzer();
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async () => {
    if (!activeSession || !isDraft) return;
    setConfirmFinalize(false);
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (dirty) {
        await updateStockCheckSession(activeSession.id, {
          counts: draftItems.map((it) => ({
            product_id: it.product_id,
            counted_qty: it.counted_qty,
            reason: it.reason,
          })),
          notes: draftNotes,
        });
      }
      const finalized = await finalizeStockCheckSession(activeSession.id);
      setDirty(false);
      sound.playSuccessBeep();
      setSuccessMsg(
        `Finalized ${finalized.check_number}: inventory adjusted & GL variance entries posted.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Cannot finalize stock check');
      sound.playErrorBuzzer();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDraft = async () => {
    if (!activeSession || !isDraft) return;
    setConfirmCancel(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      const cancelled = await cancelStockCheckSession(activeSession.id);
      setSuccessMsg(`Cancelled draft ${cancelled.check_number}.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to cancel draft');
    } finally {
      setBusy(false);
    }
  };

  const getWarehouseLabel = (id: string) =>
    warehouses.find((w) => w.id === id)?.name || (id === 'wh_main' ? 'Main Store' : 'Shop Floor (Outlet)');

  return (
    <div className="space-y-4 erp-page-workspace pb-8">
      <PageHeader
        eyebrow="Inventory Control"
        title="Weekly Stock Check & Adjustment"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchStockChecks()}
              className="erp-btn-secondary text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePath('/inventory/stock-report')}
              className="erp-btn-secondary text-xs"
            >
              <span>Stock Report</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

      {errorMsg && (
        <div className="p-3 rounded-xl bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-red)_30%,transparent)] text-[var(--status-red)] text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] text-[var(--status-green)] text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Start New Weekly Stock Check Card */}
      {canAdjust && (
        <form
          onSubmit={handleStartNewCheck}
          className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 flex flex-col md:flex-row md:items-end gap-3"
        >
          <div className="w-full md:w-64">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Location to Count
            </label>
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value as 'wh_main' | 'wh_shop')}
              className="erp-select w-full text-xs"
            >
              <option value="wh_main">Main Store (wh_main) — {getWarehouseLabel('wh_main')}</option>
              <option value="wh_shop">Outlet / Shop Floor (wh_shop) — {getWarehouseLabel('wh_shop')}</option>
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Weekly Cycle / Notes (Optional)
            </label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="e.g. Friday weekly cycle count — Store racks A-D"
              className="erp-input w-full text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="erp-btn-primary text-xs shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Start Weekly Stock Check</span>
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Sessions List */}
        <div className="lg:col-span-3 bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text)]">Check Sessions</span>
            <span className="text-xs font-num text-[var(--text-muted)]">{stockChecks.length}</span>
          </div>
          <div className="divide-y divide-[var(--border)] max-h-[540px] overflow-y-auto">
            {stockChecks.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                No weekly stock checks started yet.
              </div>
            ) : (
              stockChecks.map((sess) => {
                const isSel = activeSession?.id === sess.id;
                return (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => setSelectedId(sess.id)}
                    className={`w-full px-3.5 py-3 text-left cursor-pointer transition-colors border-l-2 ${
                      isSel
                        ? 'border-l-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,var(--card))]'
                        : 'border-l-transparent hover:bg-[var(--surface-sunken)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-num font-bold text-xs text-[var(--accent)]">
                        {sess.check_number}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded uppercase ${
                          sess.status === 'completed'
                            ? 'bg-[color-mix(in_srgb,var(--status-green)_14%,transparent)] text-[var(--status-green)]'
                            : sess.status === 'cancelled'
                            ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)]'
                            : 'bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] text-[var(--status-amber)]'
                        }`}
                      >
                        {sess.status}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[var(--text)] mt-1 flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                      <span className="truncate">{sess.warehouse_name}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-num mt-0.5 flex items-center justify-between">
                      <span>{new Date(sess.created_at).toLocaleDateString('en-GB')}</span>
                      <span>
                        Var: {sess.total_variance_units > 0 ? `+${sess.total_variance_units}` : sess.total_variance_units}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Count Sheet */}
        <div className="lg:col-span-9">
          {activeSession ? (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 space-y-4">
              {/* Session Summary Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <ClipboardCheck className="w-4 h-4 text-[var(--accent)]" />
                    <h2 className="text-sm font-bold text-[var(--text)] font-num">
                      {activeSession.check_number}
                    </h2>
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text)]">
                      {activeSession.warehouse_name}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold rounded uppercase ${
                        activeSession.status === 'completed'
                          ? 'bg-[color-mix(in_srgb,var(--status-green)_14%,transparent)] text-[var(--status-green)]'
                          : activeSession.status === 'cancelled'
                          ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)]'
                          : 'bg-[color-mix(in_srgb,var(--status-amber)_16%,transparent)] text-[var(--status-amber)]'
                      }`}
                    >
                      {activeSession.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-1 font-num">
                    Started by {activeSession.created_by_name} on {new Date(activeSession.created_at).toLocaleString()}
                    {activeSession.completed_at && activeSession.completed_by_name
                      ? ` · ${activeSession.status === 'completed' ? 'Finalized' : 'Cancelled'} by ${activeSession.completed_by_name}`
                      : ''}
                  </div>
                </div>

                {/* Live KPI Strip */}
                <div className="flex items-center gap-4 text-xs font-num">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Counted</div>
                    <div className="font-bold text-[var(--text)]">
                      {summaryStats.counted} / {summaryStats.total}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Net Units</div>
                    <div
                      className={`font-bold ${
                        summaryStats.netUnits < 0
                          ? 'text-[var(--status-red)]'
                          : summaryStats.netUnits > 0
                          ? 'text-[var(--status-green)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {summaryStats.netUnits > 0 ? `+${summaryStats.netUnits}` : summaryStats.netUnits}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Variance Value</div>
                    <div
                      className={`font-bold ${
                        summaryStats.netValue < 0
                          ? 'text-[var(--status-red)]'
                          : summaryStats.netValue > 0
                          ? 'text-[var(--status-green)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {summaryStats.netValue < 0 ? '-' : summaryStats.netValue > 0 ? '+' : ''}
                      &#2547;{Math.abs(summaryStats.netValue).toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              {/* Scanner & Filter Toolbar */}
              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                {isDraft && canAdjust && (
                  <form onSubmit={handleBarcodeScan} className="flex items-center gap-2 flex-1">
                    <div className="flex-1 flex items-center gap-2 px-2.5 min-h-[36px] bg-[var(--surface-sunken)] border border-[var(--accent)] rounded-lg">
                      <Scan className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <input
                        ref={scanInputRef}
                        type="text"
                        value={scanCode}
                        onChange={(e) => setScanCode(e.target.value)}
                        placeholder="Scan barcode or SKU (+1 physical count)..."
                        className="flex-1 min-w-0 bg-transparent py-1 text-xs font-num text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-hidden"
                      />
                    </div>
                    <button type="submit" className="erp-btn-primary text-xs shrink-0">
                      +1 Count
                    </button>
                  </form>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter SKU or name..."
                      className="erp-input pl-8 w-44 text-xs"
                    />
                  </div>
                  <div className="flex rounded-lg border border-[var(--border)] overflow-hidden text-[11px] font-semibold">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'uncounted', label: 'Uncounted' },
                        { id: 'counted', label: 'Counted' },
                        { id: 'variances', label: 'Variances' },
                      ] as { id: RowFilter; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRowFilter(tab.id)}
                        className={`px-2.5 py-1.5 cursor-pointer ${
                          rowFilter === tab.id
                            ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Action Strip for Draft Sessions */}
              {isDraft && canAdjust && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleFillRemainingMatched}
                      className="erp-btn-secondary text-[11px]"
                    >
                      Mark Uncounted = System Qty
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveDraft()}
                      className="erp-btn-secondary text-[11px]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{dirty ? 'Save Draft *' : 'Save Draft'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {confirmCancel ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCancelDraft()}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--status-red)] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Confirm Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(false)}
                          className="erp-btn-secondary text-[11px]"
                        >
                          Back
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCancel(true)}
                        className="erp-btn-secondary text-[11px] text-[var(--status-red)]"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel Check</span>
                      </button>
                    )}

                    {confirmFinalize ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleFinalize()}
                          className="px-3 py-1.5 rounded-lg bg-[var(--status-green)] text-white text-[11px] font-bold cursor-pointer"
                        >
                          {busy ? 'Posting...' : 'Confirm & Post GL Adjustments'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmFinalize(false)}
                          className="erp-btn-secondary text-[11px]"
                        >
                          Back
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || summaryStats.counted < summaryStats.total}
                        title={
                          summaryStats.counted < summaryStats.total
                            ? 'Count all SKUs (or click Mark Uncounted = System Qty) before finalizing'
                            : 'Adjust inventory and post GL variance journals'
                        }
                        onClick={() => setConfirmFinalize(true)}
                        className="erp-btn-primary text-[11px] disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Finalize & Post Adjustments</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Dense Count Table */}
              <div className="dense-table-container">
                <div className="dense-table-scroll overflow-x-auto max-h-[520px]">
                  <table className="dense-table w-full min-w-[880px]">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Perfume Product</th>
                        <th className="text-right">System On-Hand</th>
                        <th className="text-right">Reserved</th>
                        <th className="text-right">Physical Count</th>
                        <th className="text-right">Variance</th>
                        <th className="text-right">Value Impact</th>
                        <th>Adjustment Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItems.map((it) => {
                        const hasCount = it.counted_qty !== null && it.counted_qty !== undefined;
                        const belowReserved = hasCount && it.counted_qty! < it.system_reserved;
                        return (
                          <tr key={it.product_id}>
                            <td className="font-num font-bold text-[var(--accent)]">{it.sku}</td>
                            <td>
                              <div className="font-medium text-[var(--text)]">{it.product_name}</div>
                              {it.barcode && (
                                <div className="text-[10px] font-num text-[var(--text-muted)]">{it.barcode}</div>
                              )}
                            </td>
                            <td className="text-right font-num font-semibold">{it.system_on_hand}</td>
                            <td className="text-right font-num text-[var(--status-amber)]">{it.system_reserved}</td>
                            <td className="text-right">
                              {isDraft && canAdjust ? (
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={hasCount ? it.counted_qty! : ''}
                                  onChange={(e) => updateItemCount(it.product_id, e.target.value)}
                                  placeholder="—"
                                  className={`w-20 px-2 py-1 text-right text-xs font-num font-bold rounded border bg-[var(--surface-sunken)] focus:outline-hidden ${
                                    belowReserved
                                      ? 'border-[var(--status-red)] text-[var(--status-red)]'
                                      : 'border-[var(--border)] text-[var(--text)] focus:border-[var(--accent)]'
                                  }`}
                                />
                              ) : (
                                <span className="font-num font-bold">{hasCount ? it.counted_qty : '—'}</span>
                              )}
                            </td>
                            <td className="text-right font-num font-bold">
                              {!hasCount ? (
                                <span className="text-[var(--text-muted)]">—</span>
                              ) : it.variance === 0 ? (
                                <span className="text-[var(--text-muted)]">0</span>
                              ) : (
                                <span
                                  className={
                                    it.variance < 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
                                  }
                                >
                                  {it.variance > 0 ? `+${it.variance}` : it.variance}
                                </span>
                              )}
                            </td>
                            <td className="text-right font-num">
                              {!hasCount || it.variance === 0 ? (
                                <span className="text-[var(--text-muted)]">—</span>
                              ) : (
                                <span
                                  className={
                                    it.variance_value < 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
                                  }
                                >
                                  {it.variance_value < 0 ? '-' : '+'}&#2547;
                                  {Math.abs(it.variance_value).toLocaleString()}
                                </span>
                              )}
                            </td>
                            <td>
                              {isDraft && canAdjust ? (
                                <input
                                  type="text"
                                  value={it.reason || ''}
                                  onChange={(e) => updateItemReason(it.product_id, e.target.value)}
                                  placeholder={it.variance !== 0 ? 'Reason required for audit...' : 'Optional note'}
                                  className="w-full min-w-[140px] px-2 py-1 text-xs rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] focus:border-[var(--accent)] focus:outline-hidden"
                                />
                              ) : (
                                <span className="text-xs text-[var(--text-secondary)]">{it.reason || '—'}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-10 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-[var(--accent)] mx-auto" />
              <div className="text-sm font-bold text-[var(--text)]">No Stock Check Selected</div>
              <p className="text-xs text-[var(--text-secondary)]">
                Choose Main Store or Outlet above and click Start Weekly Stock Check to begin counting.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
