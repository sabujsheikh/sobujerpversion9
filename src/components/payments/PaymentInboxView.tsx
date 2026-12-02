import React, { useState, useMemo } from 'react';
import {
  Inbox,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldAlert,
  Building2,
  Smartphone,
  Star,
  Tag,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpDown,
  ExternalLink,
  Check,
  X,
  FileText,
  DollarSign,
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
  is_starred?: boolean;
  note?: string;
  raw_payload?: string;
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
    is_starred: true,
    note: 'ORD-2026-001 (Khadlaj Karus Gold Absolu)',
    raw_payload: 'BANGLA_QR_INSTANT_PAYMENT_NOTIF // TRX: BQ99887721 // AMT: 2750.00 BDT // CUST: 017****8921 // MERCHANT: MIRAGE PERFUMES',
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
    is_starred: false,
    raw_payload: 'EBL_NOTIFICATION: Credit Card/Account Transfer 3,400.00 BDT credited. Ref: EBL8821094. Sender A/C: ****3321.',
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
    is_starred: true,
    raw_payload: 'BKASH_MERCHANT_PAYMENT_WEBHOOK // TXNID: BRAC556102 // AMOUNT: 6250 BDT // SENDER: 019****4412 // FEE: 93.75 BDT',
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
    is_starred: false,
    note: 'Unmatched template or incomplete QR payload',
    raw_payload: 'QR_UNKNOWN_PAYLOAD_FORMAT // RAW_STREAM: 0x992817A_ERR_PARSE_TIMEOUT // MANUAL INSPECTION REQUIRED',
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
    is_starred: false,
    note: 'ORD-2026-042',
    raw_payload: 'NAGAD_API_PAYMENT_SUCCESS // TXN: DBBL772019 // AMT: 4500 BDT // ACC: 018****1199 // TIMESTAMP: 2026-11-25 18:05:00',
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
    is_starred: false,
    raw_payload: 'GENERIC_GATEWAY_CREDIT_ALERT // REF: GEN993821 // AMT: 1850.00 // PENDING VERIFICATION',
  },
];

export const PaymentInboxView: React.FC = () => {
  const [notifications, setNotifications] = useState<DemoNotification[]>(INITIAL_DEMO_NOTIFICATIONS);
  const [selectedTab, setSelectedTab] = useState<'primary' | 'unchecked' | 'needs_review' | 'starred' | 'checked'>('primary');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedNotifId, setSelectedNotifId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Filter notifications based on tab & search
  const filteredNotifications = useMemo(() => {
    return notifications.filter(n => {
      if (selectedTab === 'unchecked' && n.status !== 'unchecked') return false;
      if (selectedTab === 'needs_review' && n.status !== 'needs_review') return false;
      if (selectedTab === 'starred' && !n.is_starred) return false;
      if (selectedTab === 'checked' && n.status !== 'checked') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchTrx = n.trx_id?.toLowerCase().includes(q) || false;
        const matchSource = n.source.toLowerCase().includes(q);
        const matchSender = n.masked_sender?.toLowerCase().includes(q) || false;
        const matchChannel = n.channel?.toLowerCase().includes(q) || false;
        const matchNote = n.note?.toLowerCase().includes(q) || false;
        if (!matchTrx && !matchSource && !matchSender && !matchChannel && !matchNote) return false;
      }
      return true;
    });
  }, [notifications, selectedTab, searchQuery]);

  const selectedNotif = useMemo(() => {
    return notifications.find(n => n.id === selectedNotifId) || null;
  }, [notifications, selectedNotifId]);

  const counts = useMemo(() => {
    return {
      primary: notifications.length,
      unchecked: notifications.filter(n => n.status === 'unchecked').length,
      needs_review: notifications.filter(n => n.status === 'needs_review').length,
      starred: notifications.filter(n => n.is_starred).length,
      checked: notifications.filter(n => n.status === 'checked').length,
    };
  }, [notifications]);

  const handleToggleStarred = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, is_starred: !n.is_starred } : n))
    );
  };

  const handleToggleStatus = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setNotifications(prev =>
      prev.map(n => {
        if (n.id === id) {
          const nextStatus = n.status === 'checked' ? 'unchecked' : 'checked';
          return { ...n, status: nextStatus };
        }
        return n;
      })
    );
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredNotifications.map(n => n.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleSelectOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  const handleMarkSelectedChecked = () => {
    if (selectedIds.length === 0) return;
    setNotifications(prev =>
      prev.map(n => (selectedIds.includes(n.id) ? { ...n, status: 'checked' } : n))
    );
    setSelectedIds([]);
  };

  const handleMarkSelectedUnchecked = () => {
    if (selectedIds.length === 0) return;
    setNotifications(prev =>
      prev.map(n => (selectedIds.includes(n.id) ? { ...n, status: 'unchecked' } : n))
    );
    setSelectedIds([]);
  };

  return (
    <div className="max-w-[1600px] mx-auto space-y-3 font-sans pb-10">
      {/* Gmail-style Top Utility Toolbar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 shadow-xs">
        {/* Search Bar */}
        <div className="flex-1 max-w-2xl relative">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              placeholder="Search mail in payment inbox (ref ID, bank, amount, sender)..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-9 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] placeholder-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer p-0.5 rounded-full"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 text-[10px] font-mono font-bold">
            DEMO GATEWAY
          </span>
          <button
            type="button"
            onClick={() => {
              setNotifications([...INITIAL_DEMO_NOTIFICATIONS]);
              setSelectedIds([]);
            }}
            className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
            title="Refresh inbox"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Gmail-inspired Layout: Left Sidebar + Right Main Panel (or Detail View) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Left Mailbox Navigation Sidebar (3 Cols) */}
        <div className="lg:col-span-3 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 space-y-1 shadow-xs">
          <div className="px-3 py-2 text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
            Payment Streams
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedTab('primary');
              setSelectedNotifId(null);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              selectedTab === 'primary' && !selectedNotifId
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Inbox className="w-4 h-4 text-[var(--accent)]" />
              <span>Primary Inbox</span>
            </div>
            <span className="font-mono text-[11px] font-bold">{counts.primary}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTab('unchecked');
              setSelectedNotifId(null);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              selectedTab === 'unchecked' && !selectedNotifId
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-amber-500" />
              <span>Unchecked</span>
            </div>
            {counts.unchecked > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-amber-500/20 text-amber-700 dark:text-amber-300">
                {counts.unchecked}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTab('needs_review');
              setSelectedNotifId(null);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              selectedTab === 'needs_review' && !selectedNotifId
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              <span>Needs Review</span>
            </div>
            {counts.needs_review > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-rose-500/20 text-rose-700 dark:text-rose-300">
                {counts.needs_review}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTab('starred');
              setSelectedNotifId(null);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              selectedTab === 'starred' && !selectedNotifId
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              <span>Starred</span>
            </div>
            <span className="font-mono text-[11px] font-bold">{counts.starred}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedTab('checked');
              setSelectedNotifId(null);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              selectedTab === 'checked' && !selectedNotifId
                ? 'bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-[var(--accent)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-teal-600" />
              <span>Checked / Cleared</span>
            </div>
            <span className="font-mono text-[11px] font-bold">{counts.checked}</span>
          </button>

          <div className="pt-3 mt-3 border-t border-[var(--border)] px-3 space-y-2">
            <div className="text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
              Connected Channels
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text)] py-1">
              <span className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Bangla QR Gateway
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-500" title="Connected" />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text)] py-1">
              <span className="flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[var(--accent)]" /> bKash / Nagad API
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-500" title="Connected" />
            </div>
          </div>
        </div>

        {/* Right Mailbox List or Email Detail View (9 Cols) */}
        <div className="lg:col-span-9 bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-xs overflow-hidden">
          {selectedNotif ? (
            /* Gmail Email Thread Reading View */
            <div className="divide-y divide-[var(--border)] animate-in fade-in duration-150">
              {/* Thread Action Bar */}
              <div className="px-4 py-3 bg-[var(--surface-sunken)] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedNotifId(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-xs font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Back to Inbox</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(selectedNotif.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer shadow-2xs ${
                      selectedNotif.status === 'checked'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-teal-600 hover:bg-teal-700'
                    }`}
                  >
                    {selectedNotif.status === 'checked' ? 'Mark as Unchecked' : 'Mark as Checked'}
                  </button>
                </div>
              </div>

              {/* Thread Header */}
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text)] tracking-tight">
                      {selectedNotif.source}
                    </h2>
                    <div className="text-xs text-[var(--text-secondary)] mt-1 flex items-center gap-2">
                      <span>From: <strong>bank-gateway@mirageerp.internal</strong></span>
                      <span>·</span>
                      <span>{new Date(selectedNotif.received_at).toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {selectedNotif.status === 'checked' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Checked
                      </span>
                    ) : selectedNotif.status === 'needs_review' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                        <ShieldAlert className="w-3.5 h-3.5" /> Needs Review
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        <Clock className="w-3.5 h-3.5" /> Unchecked
                      </span>
                    )}
                  </div>
                </div>

                {/* Extracted Structured Transaction Card */}
                <div className="p-4 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-semibold">Amount BDT</span>
                    <span className="text-base font-bold font-num text-[var(--text)]">
                      {selectedNotif.amount_bdt !== null ? `৳${selectedNotif.amount_bdt.toLocaleString()}` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-semibold">Transaction / Ref ID</span>
                    <span className="font-mono font-bold text-[var(--text)]">{selectedNotif.trx_id || 'Unparsed'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-semibold">Channel</span>
                    <span className="font-semibold text-[var(--accent)]">{selectedNotif.channel || 'Bangla QR / Bank'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-semibold">Sender Account</span>
                    <span className="font-mono text-[var(--text)]">{selectedNotif.masked_sender || '—'}</span>
                  </div>
                </div>

                {/* Raw Gateway Payload / Email Body */}
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
                    Raw Bank Gateway / SMS Payload
                  </div>
                  <div className="p-4 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl font-mono text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed">
                    {selectedNotif.raw_payload || `NOTIFICATION ID: ${selectedNotif.id}\nSOURCE: ${selectedNotif.source}\nTIMESTAMP: ${selectedNotif.received_at}\nSTATUS: VERIFIED SECURE GATEWAY`}
                  </div>
                </div>

                {selectedNotif.note && (
                  <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-900 dark:text-blue-200">
                    <strong>Reference / Order Note:</strong> {selectedNotif.note}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Gmail Email List View */
            <div>
              {/* List Action Bar */}
              <div className="px-4 py-2.5 bg-[var(--surface-sunken)] border-b border-[var(--border)] flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filteredNotifications.length > 0 && selectedIds.length === filteredNotifications.length}
                      onChange={e => handleSelectAll(e.target.checked)}
                      className="rounded border-[var(--border)] text-[var(--accent)] focus:ring-[var(--accent)] w-4 h-4 cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {selectedIds.length > 0 ? `${selectedIds.length} selected` : 'Select All'}
                    </span>
                  </label>

                  {selectedIds.length > 0 && (
                    <div className="flex items-center gap-1.5 ml-2">
                      <button
                        type="button"
                        onClick={handleMarkSelectedChecked}
                        className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold cursor-pointer shadow-2xs"
                      >
                        Mark Checked
                      </button>
                      <button
                        type="button"
                        onClick={handleMarkSelectedUnchecked}
                        className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-[11px] font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
                      >
                        Mark Unchecked
                      </button>
                    </div>
                  )}
                </div>

                <div className="text-xs text-[var(--text-secondary)] font-mono">
                  Showing {filteredNotifications.length} of {notifications.length} alerts
                </div>
              </div>

              {/* Email Rows Table */}
              <div className="divide-y divide-[var(--border)]">
                {filteredNotifications.length === 0 ? (
                  <div className="py-16 text-center space-y-2 text-[var(--text-secondary)]">
                    <Inbox className="w-8 h-8 mx-auto opacity-40" />
                    <p className="text-xs font-semibold text-[var(--text)]">No payment notifications in this view</p>
                    <p className="text-[11px]">All payment gateway messages have been processed or filtered.</p>
                  </div>
                ) : (
                  filteredNotifications.map(n => {
                    const isSelected = selectedIds.includes(n.id);
                    const isUnchecked = n.status === 'unchecked';
                    const isNeedsReview = n.status === 'needs_review';

                    return (
                      <div
                        key={n.id}
                        onClick={() => setSelectedNotifId(n.id)}
                        className={`group px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isUnchecked
                            ? 'bg-[color-mix(in_srgb,var(--surface)_50%,var(--surface-sunken))] font-semibold'
                            : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
                        } ${isSelected ? 'bg-[color-mix(in_srgb,var(--accent)_8%,var(--surface))]' : ''}`}
                      >
                        {/* Left: Checkbox + Star + Sender */}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            onClick={e => handleToggleSelectOne(n.id, e)}
                            className="rounded border-[var(--border)] text-[var(--accent)] focus:ring-[var(--accent)] w-4 h-4 cursor-pointer shrink-0"
                          />

                          <button
                            type="button"
                            onClick={e => handleToggleStarred(n.id, e)}
                            className="text-[var(--text-secondary)] hover:text-amber-400 cursor-pointer shrink-0 p-0.5"
                            title={n.is_starred ? 'Starred' : 'Not starred'}
                          >
                            <Star
                              className={`w-4 h-4 ${
                                n.is_starred ? 'text-amber-400 fill-amber-400' : 'opacity-40 hover:opacity-100'
                              }`}
                            />
                          </button>

                          <div className="min-w-0 flex items-center gap-3 flex-1">
                            <span className={`text-xs truncate ${isUnchecked ? 'font-bold text-[var(--text)]' : 'text-[var(--text)]'}`}>
                              {n.source}
                            </span>
                            <span className="text-[11px] text-[var(--text-secondary)] truncate hidden sm:inline">
                              {n.note || n.trx_id || 'Bangla QR / Bank Transfer'}
                            </span>
                          </div>
                        </div>

                        {/* Right: Amount + Status Badge + Date */}
                        <div className="flex items-center gap-3 shrink-0">
                          {n.amount_bdt !== null ? (
                            <span className="text-xs font-mono font-bold text-[var(--text)]">
                              ৳{n.amount_bdt.toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-[11px] text-rose-600 font-medium">Unparsed</span>
                          )}

                          {n.status === 'checked' ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/35 hidden md:inline-block">
                              Checked
                            </span>
                          ) : n.status === 'needs_review' ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35 hidden md:inline-block">
                              Review
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 hidden md:inline-block">
                              Unchecked
                            </span>
                          )}

                          <span className="text-[11px] font-mono text-[var(--text-secondary)] whitespace-nowrap">
                            {new Date(n.received_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>

                          <button
                            type="button"
                            onClick={e => handleToggleStatus(n.id, e)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-lg hover:bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:text-[var(--text)]"
                            title={n.status === 'checked' ? 'Mark unchecked' : 'Mark checked'}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
