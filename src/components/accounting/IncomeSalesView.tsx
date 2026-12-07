import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  TrendingUp,
  Download,
  Search,
  Filter,
  ShieldAlert,
  RotateCcw,
  CheckCircle2,
  Calendar,
  RefreshCw,
  Store,
  Globe,
} from 'lucide-react';
import { Order, OrderChannel } from '../../types';
import {
  getSalesChannelLabel,
  normalizeOrderChannel,
  SALES_CHANNEL_LABELS,
} from '../../lib/orderFinancials';

export const IncomeSalesView: React.FC = () => {
  const { orders, customerReturns, activePath } = useApp();
  const { currentUser, can, tier, sessionToken } = useAuth();

  const [subTab, setSubTab] = useState<'overview' | 'ledger'>(() => {
    if (activePath.includes('sales-payments')) return 'ledger';
    return 'overview';
  });

  const canAccessSalesFinancialLedger = Boolean(
    currentUser && (
      tier === 1 ||
      tier === 2 ||
      can('view_sales_financial_ledger') ||
      currentUser.capabilities?.includes('view_sales_financial_ledger') ||
      currentUser.toggles?.['view_sales_financial_ledger'] === true
    )
  );

  const safeOrders: Order[] = Array.isArray(orders) ? orders : [];
  const safeReturns = Array.isArray(customerReturns) ? customerReturns : [];

  // ==========================================
  // 1. INCOME OVERVIEW CALCULATIONS
  // ==========================================
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const lastMonthDate = new Date(currentYear, currentMonth - 1, 1);
  const lastMonthYear = lastMonthDate.getFullYear();
  const lastMonthNum = lastMonthDate.getMonth();

  const { thisMonthTotal, lastMonthTotal, channelTotals, onlineTotal, showroomTotal } = useMemo(() => {
    let thisMonth = 0;
    let lastMonth = 0;
    const totals: Record<OrderChannel, number> = {
      'walk-in': 0,
      messenger: 0,
      website: 0,
      whatsapp: 0,
      phone: 0,
      other: 0,
    };

    for (const ord of safeOrders) {
      if (ord.status === 'cancelled') continue;
      const d = new Date(ord.created_at || (ord as any).date || '');
      const ordYear = d.getFullYear();
      const ordMonth = d.getMonth();
      const val = Number(ord.total) || 0;
      const normalized = normalizeOrderChannel(ord.channel);

      if (ordYear === currentYear && ordMonth === currentMonth) {
        thisMonth += val;
        totals[normalized] += val;
      } else if (ordYear === lastMonthYear && ordMonth === lastMonthNum) {
        lastMonth += val;
      }
    }

    const showroom = totals['walk-in'];
    const online = thisMonth - showroom;

    return {
      thisMonthTotal: thisMonth,
      lastMonthTotal: lastMonth,
      channelTotals: totals,
      onlineTotal: online,
      showroomTotal: showroom,
    };
  }, [safeOrders, currentYear, currentMonth, lastMonthYear, lastMonthNum]);

  // Delta calculation vs last month
  const monthDeltaPercent = useMemo(() => {
    if (lastMonthTotal === 0) return thisMonthTotal > 0 ? 100 : 0;
    return Math.round(((thisMonthTotal - lastMonthTotal) / lastMonthTotal) * 100);
  }, [thisMonthTotal, lastMonthTotal]);

  const onlinePercent = thisMonthTotal > 0 ? Math.round((onlineTotal / thisMonthTotal) * 100) : 50;
  const showroomPercent = thisMonthTotal > 0 ? 100 - onlinePercent : 50;

  // Filter state for Overview
  const [searchOverview, setSearchOverview] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | OrderChannel>('all');
  const [showFilters, setShowFilters] = useState(false);

  const filteredOverviewOrders = useMemo(() => {
    return safeOrders.filter((o) => {
      if (o.status === 'cancelled') return false;
      if (channelFilter !== 'all' && normalizeOrderChannel(o.channel) !== channelFilter) return false;
      if (searchOverview.trim()) {
        const q = searchOverview.toLowerCase();
        const matchInv = (o.invoice_number || '').toLowerCase().includes(q);
        const matchCust = (o.customer_name || '').toLowerCase().includes(q);
        const matchPhone = (o.customer_phone || '').toLowerCase().includes(q);
        if (!matchInv && !matchCust && !matchPhone) return false;
      }
      return true;
    });
  }, [safeOrders, channelFilter, searchOverview]);

  // ==========================================
  // 2. SALES FINANCIAL LEDGER STATE & LOGIC
  // ==========================================
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'all' | 'sales' | 'returns'>('all');

  const filteredLedgerRows = useMemo(() => {
    const rows: Array<{
      id: string;
      date: string;
      ref: string;
      type: 'Sale' | 'Return';
      customer: string;
      channel: string;
      grossAmount: number;
      netAmount: number;
    }> = [];

    if (ledgerTypeFilter !== 'returns') {
      for (const ord of safeOrders) {
        if (ord.status === 'cancelled') continue;
        rows.push({
          id: `ord-${ord.id}`,
          date: (ord.created_at || '').slice(0, 10),
          ref: ord.invoice_number,
          type: 'Sale',
          customer: ord.customer_name || 'Walk-in Customer',
          channel: getSalesChannelLabel(ord.channel, ord.channel_source),
          grossAmount: ord.total,
          netAmount: ord.total,
        });
      }
    }

    if (ledgerTypeFilter !== 'sales') {
      for (const ret of safeReturns) {
        rows.push({
          id: `ret-${ret.id}`,
          date: (ret.created_at || '').slice(0, 10),
          ref: ret.return_number || ret.invoice_number,
          type: 'Return',
          customer: ret.customer_name || 'Customer',
          channel: 'Customer Return',
          grossAmount: ret.refund_amount || 0,
          netAmount: -(ret.refund_amount || 0),
        });
      }
    }

    return rows
      .filter((r) => {
        if (!ledgerSearch.trim()) return true;
        const q = ledgerSearch.toLowerCase();
        return (
          r.ref.toLowerCase().includes(q) ||
          r.customer.toLowerCase().includes(q) ||
          r.channel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [safeOrders, safeReturns, ledgerTypeFilter, ledgerSearch]);

  const handleExportCsv = () => {
    const headers = ['Date', 'Reference', 'Type', 'Customer', 'Channel', 'Amount (BDT)'];
    const rows = filteredLedgerRows.map((r) => [
      r.date,
      `"${r.ref}"`,
      r.type,
      `"${r.customer}"`,
      `"${r.channel}"`,
      r.netAmount.toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `income_sales_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Page Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold tracking-tight text-[var(--text)]">Income & Sales</h1>

        {subTab === 'ledger' && canAccessSalesFinancialLedger && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 border border-[var(--border)] text-xs font-semibold rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {/* Segmented Control Sub-Tabs */}
      <div className="inline-flex p-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl w-full sm:w-auto overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setSubTab('overview')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
            subTab === 'overview'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Income Overview
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ledger')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-1 sm:flex-initial ${
            subTab === 'ledger'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          Sales Financial Ledger
        </button>
      </div>

      {/* ========================================================= */}
      {/* SUB-TAB 1: INCOME OVERVIEW (Unrestricted) */}
      {/* ========================================================= */}
      {subTab === 'overview' && (
        <div className="space-y-4 md:space-y-6">
          {/* Top Monthly Revenue & Delta Hero */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 md:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <div>
                <span className="text-xs font-medium text-[var(--text-muted)]">This Month</span>
                <div className="text-2xl md:text-3xl font-bold text-[var(--text)] font-mono mt-0.5">
                  ৳{thisMonthTotal.toLocaleString()}
                </div>
              </div>

              {/* Single-line delta vs last month */}
              <div className="text-xs font-bold font-mono">
                {monthDeltaPercent >= 0 ? (
                  <span className="text-[var(--green)]">+{monthDeltaPercent}% vs last month</span>
                ) : (
                  <span className="text-[var(--red)]">{monthDeltaPercent}% vs last month</span>
                )}
              </div>
            </div>

            {/* Inline Channel Split (Remote / Digital vs Walk-in Showroom + 6-Channel Chips) */}
            <div className="space-y-3 pt-2 border-t border-[var(--border)]">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[var(--text)]">Remote &amp; Online ({onlinePercent}%)</span>
                <span className="text-[var(--text)]">Walk-in Showroom ({showroomPercent}%)</span>
              </div>
              <div className="h-3 w-full bg-[var(--surface-sunken)] rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${onlinePercent}%` }}
                  className="bg-[var(--accent)] transition-all"
                  title={`Remote & Online: ৳${onlineTotal.toLocaleString()}`}
                />
                <div
                  style={{ width: `${showroomPercent}%` }}
                  className="bg-[var(--accent-secondary)] opacity-85 transition-all"
                  title={`Showroom: ৳${showroomTotal.toLocaleString()}`}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                <span>৳{onlineTotal.toLocaleString()}</span>
                <span>৳{showroomTotal.toLocaleString()}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                {(Object.keys(SALES_CHANNEL_LABELS) as OrderChannel[]).map((ch) => (
                  <div key={ch} className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {SALES_CHANNEL_LABELS[ch]}
                    </div>
                    <div className="text-xs font-bold text-[var(--text)] tabular-nums mt-0.5">
                      ৳{(channelTotals[ch] || 0).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="Search invoice #, customer name, phone..."
                value={searchOverview}
                onChange={(e) => setSearchOverview(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className="px-3 py-1.5 border border-[var(--border)] text-xs font-semibold rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>
          </div>

          {showFilters && (
            <div className="p-3 bg-[var(--card)] border border-[var(--border)] rounded-xl flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Channel:</span>
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value as any)}
                className="px-2.5 py-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded text-xs text-[var(--text)]"
              >
                <option value="all">All Channels</option>
                {(Object.keys(SALES_CHANNEL_LABELS) as OrderChannel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {SALES_CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Orders Income Table */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Invoice #</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Channel</th>
                    <th className="py-2.5 px-4 text-right">Total (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredOverviewOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No income orders recorded yet.
                      </td>
                    </tr>
                  ) : (
                    filteredOverviewOrders.slice(0, 20).map((ord, idx) => (
                      <tr
                        key={ord.id || idx}
                        className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                          idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                        }`}
                      >
                        <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">
                          {(ord.created_at || '').slice(0, 10)}
                        </td>
                        <td className="py-2 px-4 font-mono text-xs font-bold text-[var(--text)]">
                          {ord.invoice_number}
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text)]">
                          {ord.customer_name || 'Walk-in Customer'}
                        </td>
                        <td className="py-2 px-4 text-xs text-[var(--text-muted)]">
                          {getSalesChannelLabel(ord.channel, ord.channel_source)}
                        </td>
                        <td className="py-2 px-4 font-mono text-right text-[var(--text)] font-semibold">
                          ৳{ord.total.toLocaleString()}
                        </td>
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
      {/* SUB-TAB 2: SALES FINANCIAL LEDGER (Permission Gated) */}
      {/* ========================================================= */}
      {subTab === 'ledger' && (
        <div>
          {!canAccessSalesFinancialLedger ? (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-8 text-center space-y-3 max-w-lg mx-auto my-8">
              <div className="w-10 h-10 rounded-full bg-[var(--redSoft)] text-[var(--red)] flex items-center justify-center mx-auto">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-bold text-[var(--text)]">Access Restricted</h2>
              <div className="text-xs text-[var(--text-muted)]">
                The Sales Financial Ledger is restricted to Owner (Tier 1), Accountant (Tier 2), or staff explicitly granted the view_sales_financial_ledger permission toggle.
              </div>
            </div>
          ) : (
            <div className="space-y-4 md:space-y-6">
              {/* Filter controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    placeholder="Search ledger reference, customer, channel..."
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
                  />
                </div>

                <select
                  value={ledgerTypeFilter}
                  onChange={(e) => setLedgerTypeFilter(e.target.value as any)}
                  className="px-2.5 py-1.5 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                >
                  <option value="all">All Transactions</option>
                  <option value="sales">Sales Only</option>
                  <option value="returns">Returns Only</option>
                </select>
              </div>

              {/* Transaction Table */}
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                        <th className="py-2.5 px-4">Date</th>
                        <th className="py-2.5 px-4">Reference</th>
                        <th className="py-2.5 px-4">Type</th>
                        <th className="py-2.5 px-4">Customer</th>
                        <th className="py-2.5 px-4">Channel</th>
                        <th className="py-2.5 px-4 text-right">Net Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredLedgerRows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-sm text-[var(--text-muted)]">
                            No ledger transactions found.
                          </td>
                        </tr>
                      ) : (
                        filteredLedgerRows.slice(0, 30).map((row, idx) => (
                          <tr
                            key={row.id || idx}
                            className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                              idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                            }`}
                          >
                            <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">{row.date}</td>
                            <td className="py-2 px-4 font-mono text-xs font-bold text-[var(--text)]">{row.ref}</td>
                            <td className="py-2 px-4 text-xs">
                              <span
                                className={`font-semibold ${
                                  row.type === 'Sale' ? 'text-[var(--green)]' : 'text-[var(--red)]'
                                }`}
                              >
                                {row.type}
                              </span>
                            </td>
                            <td className="py-2 px-4 text-xs text-[var(--text)]">{row.customer}</td>
                            <td className="py-2 px-4 text-xs text-[var(--text-muted)]">{row.channel}</td>
                            <td className="py-2 px-4 font-mono text-right text-xs font-bold">
                              {row.netAmount >= 0 ? (
                                <span className="text-[var(--text)]">৳{row.netAmount.toLocaleString()}</span>
                              ) : (
                                <span className="text-[var(--red)]">-৳{Math.abs(row.netAmount).toLocaleString()}</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
