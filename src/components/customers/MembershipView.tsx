import React, { useState, useMemo, useEffect } from 'react';
import {
  Award,
  Plus,
  Search,
  RefreshCw,
  Sliders,
  Gift,
  Coins,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Calendar,
  Edit3,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { Customer, MembershipSettings, MembershipTierKey } from '../../types';
import { PageHeader } from '../common/PageHeader';
import { Modal } from '../common/Modal';

type MembershipTab = 'members' | 'ledger' | 'rules';
type TierFilter = 'all' | MembershipTierKey;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const TIER_LABEL: Record<MembershipTierKey, string> = {
  silver: 'Silver · Scent Club',
  gold: 'Gold · Connoisseur',
  platinum: 'Platinum · Privé',
};

const TIER_COLOR: Record<MembershipTierKey, string> = {
  silver: 'text-[var(--text-secondary)]',
  gold: 'text-amber-600 dark:text-amber-400',
  platinum: 'text-[var(--accent)]',
};

export const MembershipView: React.FC = () => {
  const {
    membershipDashboard,
    customers,
    fetchMembershipDashboard,
    enrollCustomerMembership,
    updateMemberProfile,
    adjustMemberPoints,
    updateMembershipSettings,
    setActivePath,
  } = useApp();
  const { can } = useAuth();

  const canManageMembers = can('manage_customers') || can('create_edit_orders');
  const canEditRules = can('system_settings') || can('manage_customers');
  const canAdjustPoints = can('manage_customers') || can('manage_accounts');

  const [activeTab, setActiveTab] = useState<MembershipTab>('members');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Enroll Modal state
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollMode, setEnrollMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [enrollBirthdayMonth, setEnrollBirthdayMonth] = useState<string>('');
  const [welcomeBonus, setWelcomeBonus] = useState<string>('0');
  const [enrollNotes, setEnrollNotes] = useState('');

  // Points Adjust Modal state
  const [adjustTarget, setAdjustTarget] = useState<Customer | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('50');
  const [adjustType, setAdjustType] = useState<'bonus' | 'adjust' | 'expire'>('bonus');
  const [adjustNote, setAdjustNote] = useState('');

  // Edit Member Modal state
  const [editTarget, setEditTarget] = useState<Customer | null>(null);
  const [editBirthdayMonth, setEditBirthdayMonth] = useState<string>('');
  const [editNotes, setEditNotes] = useState('');

  // Rules Form state
  const [rulesForm, setRulesForm] = useState<MembershipSettings | null>(
    membershipDashboard?.settings || null
  );

  useEffect(() => {
    if (membershipDashboard?.settings) {
      setRulesForm({ ...membershipDashboard.settings });
    }
  }, [membershipDashboard?.settings]);

  const members = membershipDashboard?.members || [];
  const transactions = membershipDashboard?.recent_transactions || [];
  const rules = membershipDashboard?.settings;
  const summary = membershipDashboard?.summary;

  const nonEnrolledRetailCustomers = useMemo(
    () =>
      (customers || [])
        .filter(
          (c) =>
            !c.is_anonymous &&
            c.id !== 'cust_walkin_anon' &&
            !c.membership_enrolled &&
            c.customer_type !== 'wholesale' &&
            Boolean(c.phone)
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [customers]
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (tierFilter !== 'all' && (m.membership_tier || 'silver') !== tierFilter) return false;
      if (!q) return true;
      const hay = [m.name, m.phone, m.membership_number, m.city, m.membership_notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [members, tierFilter, searchQuery]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter((tx) =>
      [tx.customer_name, tx.customer_phone, tx.invoice_number, tx.note, tx.type]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [transactions, searchQuery]);

  const currentMonth = new Date().getMonth() + 1;

  const handleRefresh = async () => {
    setBusy(true);
    setBanner(null);
    try {
      await fetchMembershipDashboard();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to refresh membership data.' });
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const bm = enrollBirthdayMonth ? Number(enrollBirthdayMonth) : undefined;
      const bonus = Number(welcomeBonus) > 0 ? Math.floor(Number(welcomeBonus)) : undefined;
      const enrolled = await enrollCustomerMembership(
        enrollMode === 'existing'
          ? {
              customer_id: selectedExistingId,
              birthday_month: bm,
              welcome_bonus_points: bonus,
              notes: enrollNotes,
            }
          : {
              name: newName,
              phone: newPhone,
              birthday_month: bm,
              welcome_bonus_points: bonus,
              notes: enrollNotes,
            }
      );
      setShowEnrollModal(false);
      setSelectedExistingId('');
      setNewName('');
      setNewPhone('');
      setEnrollBirthdayMonth('');
      setWelcomeBonus('0');
      setEnrollNotes('');
      setBanner({
        kind: 'success',
        text: `Enrolled ${enrolled.name} (${enrolled.membership_number}) into Mirage Scent Club.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Could not enroll customer.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const parsedDelta = Math.trunc(Number(adjustDelta));
      const signedDelta = adjustType === 'expire' ? -Math.abs(parsedDelta) : parsedDelta;
      const tx = await adjustMemberPoints({
        customer_id: adjustTarget.id,
        points_delta: signedDelta,
        type: adjustType,
        note: adjustNote,
      });
      setAdjustTarget(null);
      setAdjustDelta('50');
      setAdjustNote('');
      setBanner({
        kind: 'success',
        text: `Updated ${tx.customer_name}: ${tx.points_delta > 0 ? '+' : ''}${tx.points_delta} pts (balance ${tx.balance_after} pts).`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to adjust points.' });
    } finally {
      setBusy(false);
    }
  };

  const handleEditMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const updated = await updateMemberProfile(editTarget.id, {
        birthday_month: editBirthdayMonth ? Number(editBirthdayMonth) : null,
        membership_notes: editNotes,
      });
      setEditTarget(null);
      setBanner({
        kind: 'success',
        text: `Updated membership profile for ${updated.name}.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to update member profile.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rulesForm) return;
    setBusy(true);
    setBanner(null);
    try {
      await updateMembershipSettings(rulesForm);
      setBanner({
        kind: 'success',
        text: 'Mirage Scent Club tier thresholds and points rules updated.',
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to update membership rules.' });
    } finally {
      setBusy(false);
    }
  };

  const getNextTierProgress = (m: Customer) => {
    const tier = m.membership_tier || 'silver';
    const spend = m.membership_qualifying_spend ?? m.total_spent ?? 0;
    const goldThreshold = rules?.gold_spend_threshold ?? 15000;
    const platThreshold = rules?.platinum_spend_threshold ?? 45000;
    if (tier === 'platinum') {
      return { pct: 100, caption: 'Top VIP Tier Reached' };
    }
    if (tier === 'gold') {
      const rem = Math.max(0, platThreshold - spend);
      const pct = platThreshold > 0 ? Math.min(100, Math.round((spend / platThreshold) * 100)) : 100;
      return {
        pct,
        caption: rem > 0 ? `\u09F3${rem.toLocaleString()} to Platinum` : 'Eligible for Platinum',
      };
    }
    const rem = Math.max(0, goldThreshold - spend);
    const pct = goldThreshold > 0 ? Math.min(100, Math.round((spend / goldThreshold) * 100)) : 100;
    return {
      pct,
      caption: rem > 0 ? `\u09F3${rem.toLocaleString()} to Gold` : 'Eligible for Gold',
    };
  };

  return (
    <div className="erp-page-workspace space-y-4 pb-8">
      <PageHeader
        eyebrow="Outlet Loyalty · Mirage Scent Club"
        title="Outlet Membership"
        desc="Cardless phone-based retail membership with Silver, Gold & Platinum tiers, redeemable points, and Walk-In POS perks."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canManageMembers && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setEnrollMode(nonEnrolledRetailCustomers.length > 0 ? 'existing' : 'new');
                  setSelectedExistingId(nonEnrolledRetailCustomers[0]?.id || '');
                  setShowEnrollModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-95 cursor-pointer shadow-xs"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Enroll Member
              </button>
            )}
          </div>
        }
      />

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
            banner.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Enrolled Members</div>
          <div className="mt-1 text-lg sm:text-2xl font-bold text-[var(--text)] tabular-nums">
            {summary?.total_members ?? members.length}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
            {summary?.repeat_members_count ?? 0} repeat buyers (2+ visits)
          </div>
        </div>

        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Tier Breakdown</div>
          <div className="mt-1 text-base sm:text-xl font-bold text-[var(--text)] tabular-nums">
            {summary?.platinum_count ?? 0} Platinum · {summary?.gold_count ?? 0} Gold
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
            {summary?.silver_count ?? 0} Silver base members
          </div>
        </div>

        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Active Points Liability</div>
          <div className="mt-1 text-lg sm:text-2xl font-bold text-[var(--accent)] tabular-nums">
            {(summary?.total_active_points ?? 0).toLocaleString()} pts
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            Redeem value: &#2547;{(summary?.total_points_value_bdt ?? 0).toLocaleString()}
          </div>
        </div>

        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Member Retail Spend</div>
          <div className="mt-1 text-lg sm:text-2xl font-bold text-[var(--text)] tabular-nums">
            &#2547;{Math.round(summary?.member_revenue_total ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
            {rules?.enabled === false ? 'Program Paused' : `Max redeem ${rules?.max_redeem_bill_percent ?? 20}% per bill`}
          </div>
        </div>
      </div>

      {/* Navigation Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 bg-[var(--card)] border border-[var(--border)] rounded-xl p-2 sm:p-2.5">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-sunken)] rounded-lg w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('members')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'members'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            Members ({members.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <Coins className="w-3.5 h-3.5 shrink-0" />
            Points Ledger ({transactions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'rules'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            Tier Rules &amp; Perks
          </button>
        </div>

        {activeTab !== 'rules' && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {activeTab === 'members' && (
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-sunken)] rounded-lg">
                {(['all', 'silver', 'gold', 'platinum'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTierFilter(tf)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize cursor-pointer transition-colors ${
                      tierFilter === tf
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            )}
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone, MSC-ID..."
                className="pl-8 pr-3 py-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        )}
      </div>

      {/* TAB 1: MEMBERS DIRECTORY */}
      {activeTab === 'members' && (
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden">
          {filteredMembers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Award className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
              <div className="text-sm font-semibold text-[var(--text)]">No members matched</div>
              <p className="text-xs text-[var(--text-secondary)]">
                Enroll retail outlet customers using their phone number so they earn points and repeat perks.
              </p>
            </div>
          ) : (
            <div className="dense-table-scroll overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-sunken)] text-[11px] font-semibold text-[var(--text-secondary)]">
                    <th className="py-2.5 px-4">Member</th>
                    <th className="py-2.5 px-3">Tier &amp; Progress</th>
                    <th className="py-2.5 px-3 text-right">Qualifying Spend</th>
                    <th className="py-2.5 px-3 text-right">Visits</th>
                    <th className="py-2.5 px-3 text-right">Points Balance</th>
                    <th className="py-2.5 px-3">Birthday</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-xs">
                  {filteredMembers.map((m) => {
                    const tier = m.membership_tier || 'silver';
                    const progress = getNextTierProgress(m);
                    const isBdayMonth = m.membership_birthday_month === currentMonth;
                    return (
                      <tr key={m.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[var(--text)]">{m.name}</div>
                          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {m.membership_number || 'MSC-PENDING'} · {m.phone}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className={`font-semibold ${TIER_COLOR[tier]}`}>{TIER_LABEL[tier]}</div>
                          <div className="mt-1 flex items-center gap-2">
                            <div className="w-24 h-1.5 rounded-full bg-[var(--surface-sunken)] overflow-hidden">
                              <div
                                className="h-full bg-[var(--accent)] rounded-full"
                                style={{ width: `${progress.pct}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                              {progress.caption}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-[var(--text)] tabular-nums">
                          &#2547;{Math.round(m.membership_qualifying_spend ?? m.total_spent ?? 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right text-[var(--text)] tabular-nums">
                          {m.membership_qualifying_orders ?? m.completed_count ?? m.order_count ?? 0}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="font-bold text-[var(--accent)] tabular-nums">
                            {(m.membership_points || 0).toLocaleString()} pts
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                            Value &#2547;{(m.membership_points || 0).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[var(--text-secondary)]">
                          {m.membership_birthday_month ? (
                            <span className={isBdayMonth ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>
                              {MONTHS[m.membership_birthday_month - 1]}
                              {isBdayMonth ? ' · Birthday Month' : ''}
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">Not set</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canAdjustPoints && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget(m);
                                  setAdjustType('bonus');
                                  setAdjustDelta('50');
                                  setAdjustNote('');
                                }}
                                className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-sunken)] text-[11px] font-medium text-[var(--text)] cursor-pointer"
                              >
                                <Gift className="w-3 h-3 inline mr-1" />
                                Points
                              </button>
                            )}
                            {canManageMembers && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditTarget(m);
                                  setEditBirthdayMonth(
                                    m.membership_birthday_month ? String(m.membership_birthday_month) : ''
                                  );
                                  setEditNotes(m.membership_notes || '');
                                }}
                                className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-sunken)] text-[11px] font-medium text-[var(--text)] cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3 inline mr-1" />
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setActivePath(`/customers/profile?customer_id=${encodeURIComponent(m.id)}`)
                              }
                              className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-sunken)] text-[11px] font-medium text-[var(--text)] cursor-pointer"
                            >
                              Profile <ExternalLink className="w-3 h-3 inline ml-0.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: POINTS LEDGER */}
      {activeTab === 'ledger' && (
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden">
          {filteredTransactions.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-secondary)]">
              No membership points transactions recorded yet.
            </div>
          ) : (
            <div className="dense-table-scroll overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-sunken)] text-[11px] font-semibold text-[var(--text-secondary)]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">Member</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Note / Reference</th>
                    <th className="py-2.5 px-3 text-right">Points Delta</th>
                    <th className="py-2.5 px-3 text-right">Balance After</th>
                    <th className="py-2.5 px-4">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-xs">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                      <td className="py-2.5 px-4 text-[var(--text-secondary)] tabular-nums">
                        {tx.created_at.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[var(--text)]">{tx.customer_name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {tx.customer_phone}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 uppercase font-semibold text-[11px] text-[var(--text-secondary)]">
                        {tx.type}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text)]">
                        {tx.note}
                        {tx.invoice_number ? ` · ${tx.invoice_number}` : ''}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-bold tabular-nums ${
                          tx.points_delta >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {tx.points_delta > 0 ? `+${tx.points_delta}` : tx.points_delta} pts
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-[var(--text)] tabular-nums">
                        {tx.balance_after.toLocaleString()} pts
                      </td>
                      <td className="py-2.5 px-4 text-[var(--text-secondary)]">
                        {tx.created_by_name}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TIER RULES & SETTINGS */}
      {activeTab === 'rules' && rulesForm && (
        <form
          onSubmit={handleSaveRules}
          className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">
                Mirage Scent Club Program Rules
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Configure tier thresholds, earn rates, instant member discounts, and redemption limits for outlet &amp; retail customers.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rulesForm.enabled}
                disabled={!canEditRules}
                onChange={(e) => setRulesForm({ ...rulesForm, enabled: e.target.checked })}
                className="rounded border-[var(--border)] accent-[var(--accent)]"
              />
              Membership Program Enabled
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] space-y-3">
              <div className="text-xs font-bold text-[var(--text)]">Silver · Scent Club</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Qualifies immediately on 1st retail purchase with mobile number.
              </div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Earn rate (pts per &#2547;100)
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  disabled={!canEditRules}
                  value={rulesForm.silver_earn_rate}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, silver_earn_rate: Number(e.target.value) })
                  }
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Birthday voucher (&#2547;)
                <input
                  type="number"
                  min="0"
                  disabled={!canEditRules}
                  value={rulesForm.silver_birthday_voucher}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, silver_birthday_voucher: Number(e.target.value) })
                  }
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
            </div>

            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] space-y-3">
              <div className="text-xs font-bold text-amber-600 dark:text-amber-400">
                Gold · Connoisseur
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Spend (&#2547;)
                  <input
                    type="number"
                    min="0"
                    disabled={!canEditRules}
                    value={rulesForm.gold_spend_threshold}
                    onChange={(e) =>
                      setRulesForm({ ...rulesForm, gold_spend_threshold: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Or orders
                  <input
                    type="number"
                    min="1"
                    disabled={!canEditRules}
                    value={rulesForm.gold_orders_threshold}
                    onChange={(e) =>
                      setRulesForm({ ...rulesForm, gold_orders_threshold: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Earn / &#2547;100
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    disabled={!canEditRules}
                    value={rulesForm.gold_earn_rate}
                    onChange={(e) =>
                      setRulesForm({ ...rulesForm, gold_earn_rate: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Member Disc (%)
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="20"
                    disabled={!canEditRules}
                    value={rulesForm.gold_discount_percent}
                    onChange={(e) =>
                      setRulesForm({ ...rulesForm, gold_discount_percent: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Birthday voucher (&#2547;)
                <input
                  type="number"
                  min="0"
                  disabled={!canEditRules}
                  value={rulesForm.gold_birthday_voucher}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, gold_birthday_voucher: Number(e.target.value) })
                  }
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
            </div>

            <div className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] space-y-3">
              <div className="text-xs font-bold text-[var(--accent)]">Platinum · Privé</div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Qualifying Spend Threshold (&#2547;)
                <input
                  type="number"
                  min="0"
                  disabled={!canEditRules}
                  value={rulesForm.platinum_spend_threshold}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, platinum_spend_threshold: Number(e.target.value) })
                  }
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Earn / &#2547;100
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    disabled={!canEditRules}
                    value={rulesForm.platinum_earn_rate}
                    onChange={(e) =>
                      setRulesForm({ ...rulesForm, platinum_earn_rate: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Member Disc (%)
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="25"
                    disabled={!canEditRules}
                    value={rulesForm.platinum_discount_percent}
                    onChange={(e) =>
                      setRulesForm({
                        ...rulesForm,
                        platinum_discount_percent: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Birthday voucher (&#2547;)
                <input
                  type="number"
                  min="0"
                  disabled={!canEditRules}
                  value={rulesForm.platinum_birthday_voucher}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      platinum_birthday_voucher: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--border)]">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Minimum Redeemable Points (pts)
              <input
                type="number"
                min="1"
                disabled={!canEditRules}
                value={rulesForm.min_redeem_points}
                onChange={(e) =>
                  setRulesForm({ ...rulesForm, min_redeem_points: Number(e.target.value) })
                }
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Max Bill Covered by Points (%)
              <input
                type="number"
                min="1"
                max="50"
                disabled={!canEditRules}
                value={rulesForm.max_redeem_bill_percent}
                onChange={(e) =>
                  setRulesForm({ ...rulesForm, max_redeem_bill_percent: Number(e.target.value) })
                }
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Inactivity Expiry Window (months)
              <input
                type="number"
                min="1"
                disabled={!canEditRules}
                value={rulesForm.points_expiry_months}
                onChange={(e) =>
                  setRulesForm({ ...rulesForm, points_expiry_months: Number(e.target.value) })
                }
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
              />
            </label>
          </div>

          {canEditRules && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-95 cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Saving...' : 'Save Membership Rules'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* ENROLL MEMBER MODAL */}
      {showEnrollModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowEnrollModal(false)}
          title="Enroll Outlet Member (Mirage Scent Club)"
          size="md"
        >
          <form onSubmit={handleEnrollSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--surface-sunken)] rounded-lg w-full sm:w-fit">
              <button
                type="button"
                onClick={() => setEnrollMode('existing')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  enrollMode === 'existing'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Existing Customer ({nonEnrolledRetailCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setEnrollMode('new')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  enrollMode === 'new'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                New Walk-In Customer
              </button>
            </div>

            {enrollMode === 'existing' ? (
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Select Retail Customer
                <select
                  required
                  value={selectedExistingId}
                  onChange={(e) => setSelectedExistingId(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
                >
                  <option value="">Choose a customer...</option>
                  {nonEnrolledRetailCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone} (Spent &#2547;{Math.round(c.total_spent || 0).toLocaleString()})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Customer Name
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Nusrat Jahan"
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Mobile Number
                  <input
                    type="text"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Birthday Month (optional)
                <select
                  value={enrollBirthdayMonth}
                  onChange={(e) => setEnrollBirthdayMonth(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
                >
                  <option value="">Not specified</option>
                  {MONTHS.map((m, idx) => (
                    <option key={m} value={String(idx + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Welcome Bonus Points (optional)
                <input
                  type="number"
                  min="0"
                  value={welcomeBonus}
                  onChange={(e) => setWelcomeBonus(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Fragrance Preference / Member Note (optional)
              <input
                type="text"
                value={enrollNotes}
                onChange={(e) => setEnrollNotes(e.target.value)}
                placeholder="e.g. Prefers Oud & Amber niche scents"
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
                className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy ? 'Enrolling...' : 'Enroll Member'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADJUST POINTS MODAL */}
      {adjustTarget && (
        <Modal
          isOpen={true}
          onClose={() => setAdjustTarget(null)}
          title={`Adjust Points · ${adjustTarget.name}`}
          size="sm"
        >
          <form onSubmit={handleAdjustSubmit} className="space-y-3">
            <div className="p-3 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-xs flex justify-between">
              <span className="text-[var(--text-secondary)]">{adjustTarget.membership_number}</span>
              <span className="font-bold text-[var(--accent)] tabular-nums">
                Current: {(adjustTarget.membership_points || 0).toLocaleString()} pts
              </span>
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Transaction Type
              <select
                value={adjustType}
                onChange={(e) => setAdjustType(e.target.value as any)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
              >
                <option value="bonus">Bonus Points (+)</option>
                <option value="adjust">Manual Adjustment (+/-)</option>
                <option value="expire">Expire Inactivity Points (-)</option>
              </select>
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Points Delta
              <input
                type="number"
                required
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabular-nums"
              />
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Reason / Note (required)
              <input
                type="text"
                required
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="e.g. Birthday month gift / Goodwill correction"
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Applying...' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* EDIT MEMBER MODAL */}
      {editTarget && (
        <Modal
          isOpen={true}
          onClose={() => setEditTarget(null)}
          title={`Edit Member · ${editTarget.name}`}
          size="sm"
        >
          <form onSubmit={handleEditMemberSubmit} className="space-y-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              <Calendar className="w-3.5 h-3.5 inline mr-1" />
              Birthday Month
              <select
                value={editBirthdayMonth}
                onChange={(e) => setEditBirthdayMonth(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
              >
                <option value="">Not specified</option>
                {MONTHS.map((m, idx) => (
                  <option key={m} value={String(idx + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Member Notes
              <textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
