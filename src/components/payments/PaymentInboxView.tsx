import React, { useState, useMemo } from 'react';
import { PageHeader } from '../common/PageHeader';
import {
  Inbox,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldAlert,
  Eye,
  RotateCcw,
  Check,
  Building2,
  Smartphone,
  Filter,
  X,
} from 'lucide-react';

interface DemoNotification {
  id: string;
  source: string;
  amount_bdt: number | null;
  trx_id: string | null;
  masked_sender: string | null;
  received_at: string;
  channel?: 'Bangla QR' | 'bKash' | 'Nagad' | 'Bank Transfer' | 'Other';
  status: 'unchecked' | 'needs_review' | 'checked';
  note?: string;
}

const INITIAL_DEMO_NOTIFICATIONS: DemoNotification[] = [
  {
    id: 'DEMO-PAY-101',
    source: 'The City Bank - Bangla QR Alert',
    amount_bdt: 2750,
    trx_id: 'BQ99887721',
    masked_sender: '017****8921',
    received_at: '2026-11-26T10:15:00.000Z',
    channel: 'Bangla QR',
    status: 'checked',
    note: 'ORD-2026-001',
  },
  {
    id: 'DEMO-PAY-102',
    source: 'Eastern Bank Ltd (EBL) SMS/Email Gateway',
    amount_bdt: 3400,
    trx_id: 'EBL8821094',
    masked_sender: '****3321',
    received_at: '2026-11-26T09:42:00.000Z',
    channel: 'Bank Transfer',
    status: 'unchecked',
  },
  {
    id: 'DEMO-PAY-103',
    source: 'BRAC Bank Corporate Payment Alert',
    amount_bdt: 6250,
    trx_id: 'BRAC556102',
    masked_sender: '019****4412',
    received_at: '2026-11-26T08:20:00.000Z',
    channel: 'bKash',
    status: 'unchecked',
  },
  {
    id: 'DEMO-PAY-104',
    source: 'The City Bank - Bangla QR Alert',
    amount_bdt: null,
    trx_id: null,
    masked_sender: null,
    received_at: '2026-11-25T22:10:00.000Z',
    channel: undefined,
    status: 'needs_review',
    note: 'Unmatched template or incomplete QR payload',
  },
  {
    id: 'DEMO-PAY-105',
    source: 'Dutch-Bangla Bank (DBBL) Alert',
    amount_bdt: 4500,
    trx_id: 'DBBL772019',
    masked_sender: '018****1199',
    received_at: '2026-11-25T18:05:00.000Z',
    channel: 'Nagad',
    status: 'checked',
    note: 'ORD-2026-042',
  },
  {
    id: 'DEMO-PAY-106',
    source: 'Bank Notification (Generic Gateway)',
    amount_bdt: 1850,
    trx_id: 'GEN993821',
    masked_sender: null,
    received_at: '2026-11-25T14:30:00.000Z',
    channel: undefined,
    status: 'unchecked',
  },
];

export const PaymentInboxView: React.FC = () => {
  const [notifications, setNotifications] = useState<DemoNotification[]>(INITIAL_DEMO_NOTIFICATIONS);
  const [filter, setFilter] = useState<'all' | 'unchecked' | 'needs_review' | 'checked'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedNotif, setSelectedNotif] = useState<DemoNotification | null>(null);

  // Summary counts
  const stats = useMemo(() => {
    const all = notifications.length;
    const unchecked = notifications.filter(n => n.status === 'unchecked').length;
    const needsReview = notifications.filter(n => n.status === 'needs_review').length;
    const checked = notifications.filter(n => n.status === 'checked').length;
    return { all, unchecked, needsReview, checked };
  }, [notifications]);

  // Filtered list
  const filteredNotifications = useMemo(() => {
    return notifications.filter(n => {
      if (filter === 'unchecked' && n.status !== 'unchecked') return false;
      if (filter === 'needs_review' && n.status !== 'needs_review') return false;
      if (filter === 'checked' && n.status !== 'checked') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchTrx = n.trx_id?.toLowerCase().includes(q) || false;
        const matchSource = n.source.toLowerCase().includes(q);
        const matchSender = n.masked_sender?.toLowerCase().includes(q) || false;
        const matchChannel = n.channel?.toLowerCase().includes(q) || false;
        if (!matchTrx && !matchSource && !matchSender && !matchChannel) return false;
      }
      return true;
    });
  }, [notifications, filter, searchQuery]);

  const handleToggleChecked = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setNotifications(prev =>
      prev.map(n => {
        if (n.id === id) {
          const newStatus = n.status === 'checked' ? 'unchecked' : 'checked';
          const updated = { ...n, status: newStatus as any };
          if (selectedNotif?.id === id) {
            setSelectedNotif(updated);
          }
          return updated;
        }
        return n;
      })
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Page Header with DEMO badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[var(--text)] tracking-tight">Payment Inbox</h1>
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-mono">
              DEMO
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Bank payment notifications & transaction verification inbox
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
            <input
              type="text"
              placeholder="Search ref ID, bank, sender..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-1.5 bg-[var(--surface)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] w-64 shadow-2xs"
            />
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          onClick={() => setFilter('all')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            filter === 'all'
              ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-transparent shadow-md'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--text-secondary)]/40'
          }`}
        >
          <div className="text-[11px] font-medium opacity-80 uppercase tracking-wide">All Notifications</div>
          <div className="text-xl font-bold font-num mt-1">{stats.all}</div>
        </button>

        <button
          onClick={() => setFilter('unchecked')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            filter === 'unchecked'
              ? 'bg-amber-600 text-white border-transparent shadow-md'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-amber-500/40'
          }`}
        >
          <div className="text-[11px] font-medium opacity-80 uppercase tracking-wide">Unchecked</div>
          <div className="text-xl font-bold font-num mt-1">{stats.unchecked}</div>
        </button>

        <button
          onClick={() => setFilter('needs_review')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            filter === 'needs_review'
              ? 'bg-rose-600 text-white border-transparent shadow-md'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-rose-500/40'
          }`}
        >
          <div className="text-[11px] font-medium opacity-80 uppercase tracking-wide">Needs Review</div>
          <div className="text-xl font-bold font-num mt-1">{stats.needsReview}</div>
        </button>

        <button
          onClick={() => setFilter('checked')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            filter === 'checked'
              ? 'bg-teal-700 text-white border-transparent shadow-md'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-teal-600/40'
          }`}
        >
          <div className="text-[11px] font-medium opacity-80 uppercase tracking-wide">Checked</div>
          <div className="text-xl font-bold font-num mt-1">{stats.checked}</div>
        </button>
      </div>

      {/* Main Table / List Container */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xs overflow-hidden">
        {/* Filter Bar inside table header */}
        <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Inbox className="w-4 h-4 text-[var(--accent)]" />
            <span className="text-xs font-bold text-[var(--text)] uppercase tracking-wide">
              Bank Transaction Alerts ({filteredNotifications.length})
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-[var(--text-secondary)] mr-1">Filter:</span>
            {(['all', 'unchecked', 'needs_review', 'checked'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  filter === f
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-2xs'
                    : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] border border-[var(--border)]'
                }`}
              >
                {f.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {/* Notifications Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-sunken)]/50 text-[var(--text-secondary)] font-semibold text-[11px] uppercase tracking-wider">
                <th className="py-2.5 px-4">Notification Source / Bank</th>
                <th className="py-2.5 px-4">Channel</th>
                <th className="py-2.5 px-4 text-right">Amount (BDT)</th>
                <th className="py-2.5 px-4">Transaction / Ref ID</th>
                <th className="py-2.5 px-4">Sender / Account</th>
                <th className="py-2.5 px-4">Received Time</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredNotifications.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-[var(--text-secondary)]">
                    No payment notifications found matching the current filter.
                  </td>
                </tr>
              ) : (
                filteredNotifications.map(n => (
                  <tr
                    key={n.id}
                    onClick={() => setSelectedNotif(n)}
                    className="hover:bg-[var(--surface-hover)] transition-colors cursor-pointer group"
                  >
                    <td className="py-3 px-4 font-medium text-[var(--text)] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                      <div>
                        <div>{n.source}</div>
                        {n.note && <div className="text-[10px] text-[var(--text-secondary)] font-mono">{n.note}</div>}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      {n.channel ? (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20">
                          {n.channel}
                        </span>
                      ) : (
                        <span className="text-[11px] text-[var(--text-secondary)] italic">Bank Notification</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right font-bold font-num text-[var(--text)]">
                      {n.amount_bdt !== null ? `৳${n.amount_bdt.toLocaleString()}` : '—'}
                    </td>

                    <td className="py-3 px-4 font-mono font-medium text-[var(--text)]">
                      {n.trx_id || <span className="text-[var(--text-secondary)] italic">Unparsed</span>}
                    </td>

                    <td className="py-3 px-4 font-mono text-[var(--text-secondary)]">
                      {n.masked_sender || '—'}
                    </td>

                    <td className="py-3 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                      {new Date(n.received_at).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {n.status === 'checked' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30">
                          <CheckCircle2 className="w-3 h-3" /> Checked
                        </span>
                      ) : n.status === 'needs_review' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                          <ShieldAlert className="w-3 h-3" /> Needs Review
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          <Clock className="w-3 h-3" /> Unchecked
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={e => handleToggleChecked(n.id, e)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            n.status === 'checked'
                              ? 'bg-[var(--surface-hover)] text-[var(--text)] hover:bg-[var(--border)]'
                              : 'bg-teal-600 hover:bg-teal-700 text-white shadow-2xs'
                          }`}
                          title={n.status === 'checked' ? 'Reopen as unchecked' : 'Mark as checked'}
                        >
                          {n.status === 'checked' ? 'Reopen' : 'Mark Checked'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail Modal / Drawer */}
      {selectedNotif && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Inbox className="w-5 h-5 text-[var(--accent)]" />
                <h3 className="font-bold text-[var(--text)]">Notification Details</h3>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-mono">
                  DEMO
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotif(null)}
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Notification ID</span>
                  <span className="font-mono font-medium text-[var(--text)]">{selectedNotif.id}</span>
                </div>

                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Review Status</span>
                  <span className="font-semibold capitalize text-[var(--text)]">{selectedNotif.status.replace('_', ' ')}</span>
                </div>

                <div className="col-span-2">
                  <span className="text-[var(--text-secondary)] block text-[11px]">Bank / Source</span>
                  <span className="font-medium text-[var(--text)]">{selectedNotif.source}</span>
                </div>

                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Amount Received</span>
                  <span className="text-base font-bold font-num text-[var(--text)]">
                    {selectedNotif.amount_bdt !== null ? `৳${selectedNotif.amount_bdt.toLocaleString()} BDT` : '—'}
                  </span>
                </div>

                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Transaction / Ref ID</span>
                  <span className="font-mono font-bold text-[var(--text)]">{selectedNotif.trx_id || 'Unparsed'}</span>
                </div>

                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Payment Channel</span>
                  <span className="font-medium text-[var(--text)]">
                    {selectedNotif.channel ? (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20">
                        {selectedNotif.channel}
                      </span>
                    ) : (
                      <span className="italic text-[var(--text-secondary)]">Bank Notification (Channel Unknown)</span>
                    )}
                  </span>
                </div>

                <div>
                  <span className="text-[var(--text-secondary)] block text-[11px]">Masked Sender / Account</span>
                  <span className="font-mono text-[var(--text)]">{selectedNotif.masked_sender || '—'}</span>
                </div>

                <div className="col-span-2">
                  <span className="text-[var(--text-secondary)] block text-[11px]">Received Timestamp</span>
                  <span className="font-mono text-[var(--text)]">{new Date(selectedNotif.received_at).toLocaleString()}</span>
                </div>

                {selectedNotif.note && (
                  <div className="col-span-2 p-3 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
                    <span className="text-[var(--text-secondary)] block text-[11px] mb-0.5">Note / Reference</span>
                    <span className="font-mono text-xs text-[var(--text)]">{selectedNotif.note}</span>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-200">
                <strong>Demo Note:</strong> Marking as Checked is a manual review action only. It does not automatically confirm payment, clear orders, or link transactions.
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface-sunken)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedNotif(null)}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => handleToggleChecked(selectedNotif.id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer shadow-2xs ${
                  selectedNotif.status === 'checked' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                {selectedNotif.status === 'checked' ? 'Reopen as Unchecked' : 'Mark as Checked'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
