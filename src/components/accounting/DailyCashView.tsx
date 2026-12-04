import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/fetchAuth';
import {
  Coins,
  DollarSign,
  Plus,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Calendar,
  User,
  ArrowDownRight,
  ArrowUpRight,
  ShieldCheck,
  RefreshCw,
  X,
  Clock,
  Filter,
  Check,
  Building2,
  Smartphone,
  Truck,
  Layers,
  ArrowLeft,
} from 'lucide-react';
import { CashierCashExpense } from '../../types';

export const DailyCashView: React.FC = () => {
  const {
    cashRegisterLogs,
    accounts,
    reconcileDailyCashRegister,
    cashierClosings,
    activeCashierClosing,
    unclosedCashierDays,
    startCashierBusinessDay,
    addCashierCashExpense,
    submitCashierDailyClosing,
    reviewCashierDailyClosing,
    orders,
    activePath,
    previousPath,
    setActivePath,
    goBack,
    refreshAll,
  } = useApp();
  const { currentUser, can, tier, sessionToken } = useAuth();

  // Determine initial sub-tab from path
  const [subTab, setSubTab] = useState<'till' | 'closing' | 'reconciliation'>(() => {
    if (activePath.includes('daily-closing') || activePath.includes('cashier-closing') || activePath.includes('tab=closing')) return 'closing';
    if (activePath.includes('reconciliation') || activePath.includes('tab=reconciliation')) return 'reconciliation';
    return 'till';
  });

  useEffect(() => {
    if (activePath.includes('daily-closing') || activePath.includes('cashier-closing') || activePath.includes('tab=closing')) {
      setSubTab('closing');
    } else if (activePath.includes('reconciliation') || activePath.includes('tab=reconciliation')) {
      setSubTab('reconciliation');
    }
  }, [activePath]);

  // ==========================================
  // 1. TODAY'S TILL STATE & LOGIC
  // ==========================================
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const safeLogs = Array.isArray(cashRegisterLogs) ? cashRegisterLogs : [];
  const cashAccount = safeAccounts.find((a) => a.id === 'acc_cash');
  const expectedInDrawer = cashAccount ? cashAccount.balance : 0;

  // Denominations
  const [denom1000, setDenom1000] = useState<number>(0);
  const [denom500, setDenom500] = useState<number>(0);
  const [denom200, setDenom200] = useState<number>(0);
  const [denom100, setDenom100] = useState<number>(0);
  const [denom50, setDenom50] = useState<number>(0);
  const [denom20, setDenom20] = useState<number>(0);
  const [denom10, setDenom10] = useState<number>(0);
  const [denomCoins, setDenomCoins] = useState<number>(0);

  const calculatedDenomTotal = useMemo(() => {
    return (
      (denom1000 || 0) * 1000 +
      (denom500 || 0) * 500 +
      (denom200 || 0) * 200 +
      (denom100 || 0) * 100 +
      (denom50 || 0) * 50 +
      (denom20 || 0) * 20 +
      (denom10 || 0) * 10 +
      (denomCoins || 0)
    );
  }, [denom1000, denom500, denom200, denom100, denom50, denom20, denom10, denomCoins]);

  const [countedInput, setCountedInput] = useState<string>('');
  const [showDenomBreakdown, setShowDenomBreakdown] = useState<boolean>(false);
  const [tillNotes, setTillNotes] = useState('');
  const [isSubmittingTill, setIsSubmittingTill] = useState(false);
  const [tillSuccessMsg, setTillSuccessMsg] = useState('');
  const [tillErrorMsg, setTillErrorMsg] = useState('');

  // Counted amount: if denomination counter has been touched (> 0), use that; else parsed input
  const activeCountedAmount = calculatedDenomTotal > 0 ? calculatedDenomTotal : (countedInput === '' ? null : parseFloat(countedInput) || 0);
  const hasCount = activeCountedAmount !== null;
  const variance = hasCount ? activeCountedAmount - expectedInDrawer : 0;

  const handleSaveTillCount = async () => {
    if (!hasCount) {
      setTillErrorMsg('Please enter a counted amount.');
      return;
    }
    setIsSubmittingTill(true);
    setTillErrorMsg('');
    setTillSuccessMsg('');
    try {
      const denoms = {
        note_1000: denom1000,
        note_500: denom500,
        note_200: denom200,
        note_100: denom100,
        note_50: denom50,
        note_20: denom20,
        note_10: denom10,
        coins: denomCoins,
      };
      await reconcileDailyCashRegister({
        date: new Date().toISOString().slice(0, 10),
        opening_float: 5000,
        expected_closing_cash: expectedInDrawer,
        cash_sales_inflow: 0,
        actual_cash_count: activeCountedAmount,
        variance,
        denominations: denoms,
        notes: tillNotes,
      });
      setTillSuccessMsg('Till count recorded successfully.');
      setTimeout(() => setTillSuccessMsg(''), 3000);
    } catch (err: any) {
      setTillErrorMsg(err.message || 'Failed to record till count.');
    } finally {
      setIsSubmittingTill(false);
    }
  };

  // ==========================================
  // 2. CLOSE THE DAY STATE & LOGIC
  // ==========================================
  const canManageClosing = Boolean(
    currentUser && (
      tier === 1 ||
      tier === 2 ||
      can('manage_accounts') ||
      can('manage_accounting') ||
      currentUser.capabilities?.includes('manage_accounts') ||
      currentUser.capabilities?.includes('manage_accounting')
    )
  );

  const currentClosing = useMemo(() => {
    if (activeCashierClosing && (activeCashierClosing.status === 'open' || activeCashierClosing.status === 'rejected')) {
      return activeCashierClosing;
    }
    if (unclosedCashierDays && unclosedCashierDays.length > 0) return unclosedCashierDays[0];
    return (
      cashierClosings.find(
        (c) => c.cashier_id === currentUser?.id && (c.status === 'open' || c.status === 'rejected')
      ) ||
      null
    );
  }, [activeCashierClosing, unclosedCashierDays, cashierClosings, currentUser]);

  const [openingFloatClosing, setOpeningFloatClosing] = useState<number>(5000);
  const [closingActualCash, setClosingActualCash] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [managerSignOff, setManagerSignOff] = useState<boolean>(false);
  const [closingError, setClosingError] = useState<string>('');
  const [closingSuccess, setClosingSuccess] = useState<string>('');
  const [isSubmittingClosing, setIsSubmittingClosing] = useState(false);
  const [isStartingDay, setIsStartingDay] = useState(false);

  const handleStartDay = async () => {
    setIsStartingDay(true);
    setClosingError('');
    setClosingSuccess('');
    try {
      await startCashierBusinessDay({
        opening_float: Number.isFinite(openingFloatClosing) ? openingFloatClosing : 0,
      });
      setClosingSuccess("Today's cashier shift started.");
      setTimeout(() => setClosingSuccess(''), 3000);
    } catch (err: any) {
      setClosingError(err.message || 'Failed to start business day.');
    } finally {
      setIsStartingDay(false);
    }
  };

  // Quick expenses for today
  const [expenseAmount, setExpenseAmount] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<string>('Tea & Refreshments');
  const [expenseDesc, setExpenseDesc] = useState<string>('');
  const [showExpenseRow, setShowExpenseRow] = useState<boolean>(false);

  const handleAddClosingExpense = async () => {
    const amt = parseFloat(expenseAmount);
    if (!amt || amt <= 0) return;
    if (!currentClosing?.id) {
      setClosingError('No active business day found to add expense.');
      return;
    }
    try {
      await addCashierCashExpense(currentClosing.id, {
        amount: amt,
        category: expenseCategory,
        description: expenseDesc || expenseCategory,
      });
      setExpenseAmount('');
      setExpenseDesc('');
      setShowExpenseRow(false);
    } catch (err: any) {
      setClosingError(err.message || 'Failed to add expense');
    }
  };

  const handleSubmitDayClose = async (e: React.FormEvent) => {
    e.preventDefault();
    const actualCashVal = parseFloat(closingActualCash);
    if (isNaN(actualCashVal)) {
      setClosingError('Please enter the physical cash count.');
      return;
    }
    if (!currentClosing?.id) {
      setClosingError('No active business day found to close.');
      return;
    }
    setIsSubmittingClosing(true);
    setClosingError('');
    setClosingSuccess('');
    try {
      await submitCashierDailyClosing(currentClosing.id, {
        actual_cash: actualCashVal,
        denominations: {
          note_1000: denom1000,
          note_500: denom500,
          note_200: denom200,
          note_100: denom100,
          note_50: denom50,
          note_20: denom20,
          note_10: denom10,
          coins: denomCoins,
        },
        closing_notes: closingNotes,
      });
      setClosingSuccess('Day successfully closed.');
      setClosingActualCash('');
      setClosingNotes('');
      setTimeout(() => setClosingSuccess(''), 4000);
    } catch (err: any) {
      setClosingError(err.message || 'Failed to submit daily closing.');
    } finally {
      setIsSubmittingClosing(false);
    }
  };

  // ==========================================
  // 3. RECONCILIATION STATE & LOGIC
  // ==========================================
  const [reconData, setReconData] = useState<any>(null);
  const [isLoadingRecon, setIsLoadingRecon] = useState(false);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [showReconFilters, setShowReconFilters] = useState<boolean>(false);
  const [reconFilterType, setReconFilterType] = useState<'all' | 'unmatched' | 'matched'>('unmatched');

  const fetchReconciliation = async () => {
    setIsLoadingRecon(true);
    try {
      const headers = sessionToken ? { Authorization: `Bearer ${sessionToken}`, 'x-session-token': sessionToken } : {};
      const res = await apiFetch('/api/accounting/reconciliation', { headers });
      if (res.ok) {
        const data = await res.json();
        setReconData(data);
      }
    } catch (err) {
      console.error('Failed to load reconciliation items', err);
    } finally {
      setIsLoadingRecon(false);
    }
  };

  useEffect(() => {
    if (subTab === 'reconciliation') {
      fetchReconciliation();
    }
  }, [subTab]);

  const handleMarkMatched = (id: string) => {
    setMatchedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const rawReconBookings = Array.isArray(reconData?.bookings) ? reconData.bookings : [];
  const filteredBookings = rawReconBookings.filter((b: any) => {
    const isMatched = matchedIds.has(b.id) || b.status === 'delivered';
    if (reconFilterType === 'unmatched') return !isMatched;
    if (reconFilterType === 'matched') return isMatched;
    return true;
  });

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Page Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (goBack && previousPath) {
                goBack();
              } else {
                setActivePath(
                  previousPath ||
                    (activePath.includes('daily-closing') || activePath.includes('cashier-closing')
                      ? '/orders/walk-in'
                      : '/dashboard')
                );
              }
            }}
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] border border-[var(--border)] bg-[var(--surface)] transition-colors cursor-pointer"
            title="Go back"
            aria-label="Go back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h1 className="text-lg font-bold tracking-tight text-[var(--text)]">Daily Cash</h1>
        </div>

        {/* Primary Action Button (Desktop header) */}
        {subTab === 'till' && (
          <button
            type="button"
            onClick={handleSaveTillCount}
            disabled={isSubmittingTill || !hasCount}
            className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
          >
            {isSubmittingTill ? 'Saving...' : 'Save Till Count'}
          </button>
        )}
      </div>

      {/* Segmented Control Sub-Tabs */}
      <div className="inline-flex p-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl w-full sm:w-auto overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setSubTab('till')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
            subTab === 'till'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Today's Till
        </button>
        <button
          type="button"
          onClick={() => setSubTab('closing')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
            subTab === 'closing'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Close the Day
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reconciliation')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
            subTab === 'reconciliation'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Reconciliation
        </button>
      </div>

      {/* ========================================================= */}
      {/* SUB-TAB 1: TODAY'S TILL */}
      {/* ========================================================= */}
      {subTab === 'till' && (
        <div className="space-y-4 md:space-y-6">
          {tillSuccessMsg && (
            <div className="p-3 bg-[var(--greenSoft)] text-[var(--green)] border border-[var(--border)] rounded-xl text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{tillSuccessMsg}</span>
            </div>
          )}

          {tillErrorMsg && (
            <div className="p-3 bg-[var(--redSoft)] text-[var(--red)] border border-[var(--border)] rounded-xl text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              <span>{tillErrorMsg}</span>
            </div>
          )}

          {/* Primary Cash Book Card: Expected vs Counted vs Variance */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              {/* Expected in Drawer */}
              <div>
                <span className="text-xs font-medium text-[var(--text-muted)]">Expected in drawer</span>
                <div className="text-2xl md:text-3xl font-bold text-[var(--text)] mt-1 font-mono">
                  ৳{expectedInDrawer.toLocaleString()}
                </div>
              </div>

              {/* Counted Amount Input */}
              <div>
                <span className="text-xs font-medium text-[var(--text-muted)]">Counted amount</span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Enter physical count..."
                    value={calculatedDenomTotal > 0 ? calculatedDenomTotal : countedInput}
                    onChange={(e) => {
                      setCountedInput(e.target.value);
                      if (calculatedDenomTotal > 0) {
                        setDenom1000(0);
                        setDenom500(0);
                        setDenom200(0);
                        setDenom100(0);
                        setDenom50(0);
                        setDenom20(0);
                        setDenom10(0);
                        setDenomCoins(0);
                      }
                    }}
                    className="w-full h-[40px] px-3 py-0 text-sm bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] font-mono focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDenomBreakdown(!showDenomBreakdown)}
                    className="px-2.5 py-2 text-xs font-semibold bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    {showDenomBreakdown ? 'Simple' : 'Denominations'}
                  </button>
                </div>
              </div>

              {/* Automatic Variance */}
              <div>
                <span className="text-xs font-medium text-[var(--text-muted)]">Variance</span>
                <div className="text-2xl md:text-3xl font-bold mt-1 font-mono">
                  {!hasCount ? (
                    <span className="text-[var(--text-muted)]">—</span>
                  ) : variance === 0 ? (
                    <span className="text-[var(--green)]">৳0 (Matched)</span>
                  ) : variance < 0 ? (
                    <span className="text-[var(--red)]">-৳{Math.abs(variance).toLocaleString()} (Short)</span>
                  ) : (
                    <span className="text-[var(--accent-secondary)]">+৳{variance.toLocaleString()} (Excess)</span>
                  )}
                </div>
              </div>
            </div>

            {/* Optional Denominations Counter Box */}
            {showDenomBreakdown && (
              <div className="pt-4 border-t border-[var(--border)] space-y-3">
                <h2 className="text-sm font-bold text-[var(--text)]">Physical Denomination Counter</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  {[
                    { label: '৳1,000', val: denom1000, set: setDenom1000 },
                    { label: '৳500', val: denom500, set: setDenom500 },
                    { label: '৳200', val: denom200, set: setDenom200 },
                    { label: '৳100', val: denom100, set: setDenom100 },
                    { label: '৳50', val: denom50, set: setDenom50 },
                    { label: '৳20', val: denom20, set: setDenom20 },
                    { label: '৳10', val: denom10, set: setDenom10 },
                    { label: 'Coins', val: denomCoins, set: setDenomCoins },
                  ].map((d, i) => (
                    <div key={i} className="flex items-center justify-between p-2 bg-[var(--surface-sunken)] rounded-lg border border-[var(--border)]">
                      <span className="font-semibold text-[var(--text-muted)]">{d.label}</span>
                      <input
                        type="number"
                        min="0"
                        value={d.val || ''}
                        onChange={(e) => d.set(parseInt(e.target.value) || 0)}
                        className="w-16 h-[32px] text-right px-2 py-0 bg-[var(--card)] border border-[var(--border)] rounded text-xs font-mono text-[var(--text)]"
                      />
                    </div>
                  ))}
                </div>
                <div className="text-right text-xs font-mono font-bold text-[var(--text)]">
                  Total Denominations Count: ৳{calculatedDenomTotal.toLocaleString()}
                </div>
              </div>
            )}

            <div className="pt-2">
              <input
                type="text"
                placeholder="Optional till notes..."
                value={tillNotes}
                onChange={(e) => setTillNotes(e.target.value)}
                className="w-full h-[40px] px-3 py-0 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
              />
            </div>
          </div>

          {/* Past Till Logs Table */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">Recent Till Reconciliations</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4 text-right">Expected</th>
                    <th className="py-2.5 px-4 text-right">Actual Count</th>
                    <th className="py-2.5 px-4 text-right">Variance</th>
                    <th className="py-2.5 px-4">Verified By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {safeLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No till reconciliations recorded yet.
                      </td>
                    </tr>
                  ) : (
                    safeLogs.slice(0, 10).map((log, idx) => (
                      <tr
                        key={log.id || idx}
                        className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                          idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                        }`}
                      >
                        <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">{log.session_date}</td>
                        <td className="py-2 px-4 font-mono text-right text-[var(--text)]">
                          ৳{(log.expected_closing_cash || 0).toLocaleString()}
                        </td>
                        <td className="py-2 px-4 font-mono text-right text-[var(--text)]">
                          ৳{(log.actual_cash_count || 0).toLocaleString()}
                        </td>
                        <td className="py-2 px-4 font-mono text-right">
                          {log.variance === 0 ? (
                            <span className="text-[var(--green)]">৳0</span>
                          ) : log.variance < 0 ? (
                            <span className="text-[var(--red)]">-৳{Math.abs(log.variance).toLocaleString()}</span>
                          ) : (
                            <span className="text-[var(--accent-secondary)]">+৳{log.variance.toLocaleString()}</span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text-muted)]">{log.closed_by_name || 'System'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 2: CLOSE THE DAY */}
      {/* ========================================================= */}
      {subTab === 'closing' && (
        <div className="space-y-4 md:space-y-6">
          {closingSuccess && (
            <div className="p-3 bg-[var(--greenSoft)] text-[var(--green)] border border-[var(--border)] rounded-xl text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{closingSuccess}</span>
            </div>
          )}

          {closingError && (
            <div className="p-3 bg-[var(--redSoft)] text-[var(--red)] border border-[var(--border)] rounded-xl text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              <span>{closingError}</span>
            </div>
          )}

          {!currentClosing && (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">No Open Cashier Shift</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Start today&apos;s business day with your opening till float before submitting a closing.
                </p>
              </div>
              <div className="flex items-end gap-2">
                <div>
                  <label className="text-xs font-medium text-[var(--text-muted)] block">Opening Float (৳)</label>
                  <input
                    type="number"
                    min="0"
                    value={openingFloatClosing}
                    onChange={(e) => setOpeningFloatClosing(Number(e.target.value) || 0)}
                    className="w-32 mt-1 h-[36px] px-3 py-0 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] font-mono focus:outline-hidden"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleStartDay}
                  disabled={isStartingDay}
                  className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isStartingDay ? 'Starting...' : 'Start Shift'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Left 2 Cols: Single-Column Day Close Form */}
            <form onSubmit={handleSubmitDayClose} className="lg:col-span-2 bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs space-y-4">
              <h2 className="text-sm font-bold text-[var(--text)]">Daily Shift & Register Closing</h2>

              <div className="space-y-3">
                <div>
                  <span className="text-xs font-medium text-[var(--text-muted)]">Closing Date</span>
                  <div className="text-sm font-bold text-[var(--text)] font-mono mt-0.5">
                    {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-[var(--text-muted)] block">Physical Cash In Till (৳)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="Enter final cash count..."
                    value={closingActualCash}
                    onChange={(e) => setClosingActualCash(e.target.value)}
                    className="w-full mt-1 h-[40px] px-3 py-0 text-sm bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] font-mono focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-[var(--text-muted)] block">Closing Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Cash discrepancies, handover instructions..."
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
                  />
                </div>

                {/* Manager Sign-Off Toggle: Only rendered for Tier 1/2 or manager permission */}
                {canManageClosing && (
                  <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-[var(--text)] block">Manager Sign-Off</span>
                      <span className="text-xs text-[var(--text-muted)]">Review & approve register closing balance</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={managerSignOff}
                      onChange={(e) => setManagerSignOff(e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Submit Button (Desktop header/form) */}
              <button
                type="submit"
                disabled={isSubmittingClosing}
                className="w-full py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
              >
                {isSubmittingClosing ? 'Submitting...' : 'Submit Closing'}
              </button>
            </form>

            {/* Right 1 Col: Quick Expenses for Shift */}
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text)]">Shift Cash Outflows</h2>
                <button
                  type="button"
                  onClick={() => setShowExpenseRow(!showExpenseRow)}
                  className="text-xs text-[var(--accent)] hover:underline font-semibold cursor-pointer"
                >
                  {showExpenseRow ? 'Cancel' : '+ Add Expense'}
                </button>
              </div>

              {showExpenseRow && (
                <div className="p-3 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg space-y-2">
                  <input
                    type="number"
                    placeholder="Amount (৳)..."
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    className="w-full h-[34px] px-2.5 py-0 text-xs bg-[var(--card)] border border-[var(--border)] rounded text-[var(--text)] font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Description (tea, snack, courier)..."
                    value={expenseDesc}
                    onChange={(e) => setExpenseDesc(e.target.value)}
                    className="w-full h-[34px] px-2.5 py-0 text-xs bg-[var(--card)] border border-[var(--border)] rounded text-[var(--text)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddClosingExpense}
                    className="w-full py-1.5 bg-[var(--text)] text-[var(--card)] text-xs font-semibold rounded cursor-pointer"
                  >
                    Save Outflow
                  </button>
                </div>
              )}

              <div className="text-xs text-[var(--text-muted)]">
                Recorded shift outflows are subtracted from the expected closing balance automatically.
              </div>
            </div>
          </div>

          {/* Past Closings List */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">Shift Closing History</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4 text-right">Actual Cash</th>
                    <th className="py-2.5 px-4 text-center">Approval</th>
                    <th className="py-2.5 px-4">Closed By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {cashierClosings.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No cashier closings recorded yet.
                      </td>
                    </tr>
                  ) : (
                    cashierClosings.slice(0, 10).map((c, idx) => (
                      <tr
                        key={c.id || idx}
                        className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                          idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                        }`}
                      >
                        <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">{c.business_date}</td>
                        <td className="py-2 px-4 font-mono text-right text-[var(--text)]">৳{(c.actual_cash || 0).toLocaleString()}</td>
                        <td className="py-2 px-4 text-center">
                          <span className={`text-xs font-semibold ${c.status === 'approved' ? 'text-[var(--green)]' : 'text-[var(--text-muted)]'}`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text-muted)]">{c.cashier_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Fixed Full-Width Button for Close the Day */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 p-3 bg-[var(--card)] border-t border-[var(--border)] z-40">
            <button
              type="button"
              onClick={handleSubmitDayClose}
              disabled={isSubmittingClosing}
              className="w-full py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-bold rounded-xl shadow-lg cursor-pointer"
            >
              {isSubmittingClosing ? 'Submitting...' : 'Submit Closing'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 3: RECONCILIATION */}
      {/* ========================================================= */}
      {subTab === 'reconciliation' && (
        <div className="space-y-4 md:space-y-6">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowReconFilters(!showReconFilters)}
              className="px-3 py-1.5 border border-[var(--border)] text-xs font-semibold rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>

            <button
              type="button"
              onClick={fetchReconciliation}
              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
              title="Refresh reconciliation items"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRecon ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {showReconFilters && (
            <div className="p-3 bg-[var(--card)] border border-[var(--border)] rounded-xl flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Show:</span>
              <select
                value={reconFilterType}
                onChange={(e) => setReconFilterType(e.target.value as any)}
                className="px-2.5 py-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-xs text-[var(--text)]"
              >
                <option value="unmatched">Unmatched Only</option>
                <option value="matched">Matched Only</option>
                <option value="all">All Items</option>
              </select>
            </div>
          )}

          {/* Table of Unmatched / Reconcilable Items */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[var(--border)] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text)]">Courier & COD Settlement Matching</h2>
              <span className="text-xs font-mono text-[var(--text-muted)]">{filteredBookings.length} records</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                    <th className="py-2.5 px-4">Invoice / Booking</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4 text-right">Expected COD</th>
                    <th className="py-2.5 px-4 text-right">Courier Fee</th>
                    <th className="py-2.5 px-4 text-right">Net Payable</th>
                    <th className="py-2.5 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No unmatched items. All settlements matched.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b: any, idx: number) => {
                      const isMatched = matchedIds.has(b.id) || b.status === 'delivered';
                      return (
                        <tr
                          key={b.id || idx}
                          className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                            idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                          }`}
                        >
                          <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">
                            {b.invoice_number || b.consignment_no || b.order_id}
                          </td>
                          <td className="py-2 px-4 text-xs text-[var(--text)]">{b.customer_name || 'Customer'}</td>
                          <td className="py-2 px-4 font-mono text-right text-[var(--text)]">
                            ৳{(b.expected_cod || 0).toLocaleString()}
                          </td>
                          <td className="py-2 px-4 font-mono text-right text-[var(--text-muted)]">
                            ৳{(b.actual_courier_charge || b.customer_delivery_charge || 0).toLocaleString()}
                          </td>
                          <td className="py-2 px-4 font-mono text-right text-[var(--text)] font-semibold">
                            ৳{(b.net_payout || (b.expected_cod - (b.actual_courier_charge || 0))).toLocaleString()}
                          </td>
                          <td className="py-2 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleMarkMatched(b.id)}
                              className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition-colors ${
                                isMatched
                                  ? 'bg-[var(--greenSoft)] text-[var(--green)]'
                                  : 'bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)]'
                              }`}
                            >
                              {isMatched ? 'Matched' : 'Mark Matched'}
                            </button>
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
    </div>
  );
};
