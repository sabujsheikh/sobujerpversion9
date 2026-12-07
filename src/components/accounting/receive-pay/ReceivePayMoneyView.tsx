import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Plus,
  Printer,
  Eye,
  Edit3,
  ChevronDown,
  Search,
  Wallet,
  Check,
  LayoutList,
  ArrowDownLeft,
  ArrowUpRight,
  Truck,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAuth } from '../../../context/AuthContext';
import { apiFetch, parseJsonResponse } from '../../../lib/fetchAuth';
import {
  generatePartyStatementPdf,
  generatePaymentVoucherPdf,
  generateReceivePaySummaryPdf,
} from '../../../lib/partyStatementPdf';
import { QuickCustomerModal } from './QuickCustomerModal';
import { ReceivePayModal } from './ReceivePayModal';
import { TransactionDetailModal } from './TransactionDetailModal';
import { SupplierFormModal } from '../../purchasing/SupplierFormModal';
import type {
  Customer,
  PartyLedgerRow,
  PartyPaymentActionType,
  PartyPaymentRecord,
  PartyRoleType,
  PartyStatementResponse,
  PartyTransactionKind,
  ReceivePaySummaryResponse,
  Supplier,
} from '../../../types';

type ActiveTab = 'customer' | 'supplier' | 'summary';

const fmtNum = (val: number | null | undefined): string =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtBucket = (val: number | null | undefined): string => {
  const num = Number(val || 0);
  return Math.abs(num) > 0.005 ? fmtNum(num) : '-';
};

const TYPE_LABEL_CLASSES: Record<PartyTransactionKind, string> = {
  opening_balance: 'text-slate-600 dark:text-slate-300 font-medium',
  sale: 'text-blue-600 dark:text-blue-400 font-medium',
  payment_received: 'text-emerald-600 dark:text-emerald-400 font-medium',
  advance_receipt: 'text-blue-600 dark:text-blue-400 font-medium',
  advance_applied: 'text-cyan-600 dark:text-cyan-400 font-medium',
  sales_return: 'text-amber-600 dark:text-amber-400 font-medium',
  customer_refund: 'text-rose-600 dark:text-rose-400 font-medium',
  purchase: 'text-blue-600 dark:text-blue-400 font-medium',
  payment_made: 'text-emerald-600 dark:text-emerald-400 font-medium',
  supplier_advance: 'text-blue-600 dark:text-blue-400 font-medium',
  purchase_return: 'text-amber-600 dark:text-amber-400 font-medium',
  supplier_refund: 'text-rose-600 dark:text-rose-400 font-medium',
};

export const ReceivePayMoneyView: React.FC = () => {
  const { customers, suppliers, paymentAccounts, refreshAll } = useApp();
  const { can } = useAuth();
  const canManageAccounts = can('manage_accounts') || can('manage_accounting');

  const [activeTab, setActiveTab] = useState<ActiveTab>('customer');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');

  // Searchable party dropdown state
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Date range filters (Party ledger)
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Date range & search filters (Summary tab)
  const [summaryFromDate, setSummaryFromDate] = useState('');
  const [summaryToDate, setSummaryToDate] = useState('');
  const [onlyWithDueOrAdvance, setOnlyWithDueOrAdvance] = useState(true);

  // Transaction table filters
  const [txFilterText, setTxFilterText] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('all');

  // Statement & Summary data
  const [statement, setStatement] = useState<PartyStatementResponse | null>(null);
  const [loadingStatement, setLoadingStatement] = useState(false);
  const [statementError, setStatementError] = useState('');

  const [summaryData, setSummaryData] = useState<ReceivePaySummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summarySearch, setSummarySearch] = useState('');

  // Modals
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [showNewSupplierModal, setShowNewSupplierModal] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentModalAction, setPaymentModalAction] = useState<PartyPaymentActionType>('receive');
  const [preselectedInvoiceId, setPreselectedInvoiceId] = useState<string | null>(null);

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailRow, setDetailRow] = useState<PartyLedgerRow | null>(null);
  const [detailInitialMode, setDetailInitialMode] = useState<'view' | 'edit' | 'reverse'>('view');

  // Close party combobox on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Auto-select initial customer/supplier if empty and records exist
  useEffect(() => {
    if (!selectedCustomerId && customers.length > 0) {
      setSelectedCustomerId(customers[0].id);
    }
  }, [customers, selectedCustomerId]);

  useEffect(() => {
    if (!selectedSupplierId && suppliers.length > 0) {
      const withPayable = suppliers.find((s) => (s.balance_payable || 0) > 0);
      setSelectedSupplierId((withPayable || suppliers[0]).id);
    }
  }, [suppliers, selectedSupplierId]);

  const currentPartyType: PartyRoleType = activeTab === 'supplier' ? 'supplier' : 'customer';
  const currentPartyId = activeTab === 'supplier' ? selectedSupplierId : selectedCustomerId;

  const loadStatement = useCallback(
    async (partyType: PartyRoleType, partyId: string, from?: string, to?: string) => {
      if (!partyId) {
        setStatement(null);
        return;
      }
      setLoadingStatement(true);
      setStatementError('');
      try {
        const qs = new URLSearchParams();
        if (from) qs.set('from', from);
        if (to) qs.set('to', to);
        const queryStr = qs.toString() ? `?${qs.toString()}` : '';
        const res = await apiFetch(
          `/api/finance/receive-pay/party/${partyType}/${encodeURIComponent(partyId)}${queryStr}`
        );
        const data = await parseJsonResponse<PartyStatementResponse>(res);
        setStatement(data);
      } catch (err: any) {
        setStatementError(err.message || 'Failed to load party ledger');
      } finally {
        setLoadingStatement(false);
      }
    },
    []
  );

  const loadSummary = useCallback(async (from?: string, to?: string) => {
    setLoadingSummary(true);
    setStatementError('');
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const res = await apiFetch(`/api/finance/receive-pay/summary${queryStr}`);
      const data = await parseJsonResponse<ReceivePaySummaryResponse>(res);
      setSummaryData(data);
    } catch (err: any) {
      setStatementError(err.message || 'Failed to load summary');
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'summary') {
      loadSummary(summaryFromDate, summaryToDate);
    } else if (currentPartyId) {
      loadStatement(currentPartyType, currentPartyId, fromDate, toDate);
    } else {
      setStatement(null);
    }
  }, [
    activeTab,
    currentPartyType,
    currentPartyId,
    fromDate,
    toDate,
    summaryFromDate,
    summaryToDate,
    loadStatement,
    loadSummary,
  ]);

  const handleAfterMutation = async (_record?: PartyPaymentRecord) => {
    await refreshAll();
    if (activeTab === 'summary') {
      await loadSummary(summaryFromDate, summaryToDate);
    } else if (currentPartyId) {
      await loadStatement(currentPartyType, currentPartyId, fromDate, toDate);
    }
  };

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const selectedSupplierObj = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) || null,
    [suppliers, selectedSupplierId]
  );

  const partyOptions = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (activeTab === 'supplier') {
      return suppliers
        .filter((s) => s.active !== false)
        .filter(
          (s) =>
            !q ||
            s.name.toLowerCase().includes(q) ||
            (s.phone || '').toLowerCase().includes(q)
        )
        .map((s) => ({
          id: s.id,
          name: s.name,
          phone: s.phone || '',
          sub: (s.balance_payable || 0) > 0 ? `Payable ৳${fmtNum(s.balance_payable)}` : '',
        }));
    }
    return customers
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
      )
      .map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone || '',
        sub: (c.advance_balance || 0) > 0 ? `Adv ৳${fmtNum(c.advance_balance)}` : '',
      }));
  }, [activeTab, customers, suppliers, partySearch]);

  const filteredTransactions = useMemo(() => {
    if (!statement) return [];
    const q = txFilterText.trim().toLowerCase();
    return statement.transactions.filter((row) => {
      if (txTypeFilter !== 'all' && row.tx_kind !== txTypeFilter) return false;
      if (!q) return true;
      return (
        row.date.toLowerCase().includes(q) ||
        row.type_label.toLowerCase().includes(q) ||
        row.reference.toLowerCase().includes(q) ||
        row.details.toLowerCase().includes(q) ||
        (row.transaction_ref || '').toLowerCase().includes(q) ||
        (row.note || '').toLowerCase().includes(q)
      );
    });
  }, [statement, txFilterText, txTypeFilter]);

  const openPaymentModal = (action: PartyPaymentActionType, invoiceId?: string | null) => {
    setPaymentModalAction(action);
    setPreselectedInvoiceId(invoiceId || null);
    setPaymentModalOpen(true);
  };

  const openDetailModal = (row: PartyLedgerRow, mode: 'view' | 'edit' | 'reverse' = 'view') => {
    setDetailRow(row);
    setDetailInitialMode(mode);
    setDetailModalOpen(true);
  };

  const handlePrintVoucherRow = async (row: PartyLedgerRow) => {
    if (!statement) return;
    if (row.party_payment_id) {
      try {
        const res = await apiFetch(`/api/finance/receive-pay/${encodeURIComponent(row.party_payment_id)}`);
        const rec = await parseJsonResponse<PartyPaymentRecord>(res);
        generatePaymentVoucherPdf({
          voucher_number: rec.voucher_number,
          party_type: rec.party_type,
          party_name: rec.party_name,
          party_phone: rec.party_phone || statement.party.phone,
          payment_date: rec.payment_date,
          type_label: row.type_label,
          amount: rec.amount,
          payment_method: rec.payment_method,
          payment_account_name: rec.payment_account_name,
          transaction_ref: rec.transaction_ref,
          note: rec.note,
          allocations: rec.allocations,
          status: rec.status,
          reversal_reason: rec.reversal_reason,
          created_by_name: rec.created_by_name,
        });
        return;
      } catch {
        // fallback to row fields below
      }
    }
    generatePaymentVoucherPdf({
      voucher_number: row.reference,
      party_type: statement.party_type,
      party_name: statement.party.name,
      party_phone: statement.party.phone,
      payment_date: row.date,
      type_label: row.type_label,
      amount: row.paid ?? row.bill ?? 0,
      payment_method: row.payment_method,
      payment_account_name: row.payment_account_name,
      transaction_ref: row.transaction_ref,
      note: row.note || row.details,
      allocations: row.allocations,
      status: row.status,
      reversal_reason: row.reversal_reason,
      created_by_name: row.created_by_name,
    });
  };

  const filteredSummaryCustomers = useMemo(() => {
    if (!summaryData) return [];
    const q = summarySearch.trim().toLowerCase();
    return summaryData.customers.filter((c) => {
      if (onlyWithDueOrAdvance && c.outstanding_due <= 0.005 && c.advance_balance <= 0.005) {
        return false;
      }
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q);
    });
  }, [summaryData, summarySearch, onlyWithDueOrAdvance]);

  const filteredSummarySuppliers = useMemo(() => {
    if (!summaryData) return [];
    const q = summarySearch.trim().toLowerCase();
    return summaryData.suppliers.filter((s) => {
      if (onlyWithDueOrAdvance && s.outstanding_due <= 0.005 && s.advance_balance <= 0.005) {
        return false;
      }
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || (s.phone || '').toLowerCase().includes(q);
    });
  }, [summaryData, summarySearch, onlyWithDueOrAdvance]);

  const customerSummaryTotals = useMemo(() => {
    return filteredSummaryCustomers.reduce(
      (acc, r) => ({
        sales: acc.sales + r.total_billed,
        paid: acc.paid + r.paid_or_returned,
        due: acc.due + r.outstanding_due,
        advance: acc.advance + r.advance_balance,
        age0_30: acc.age0_30 + (r.age_0_30 || 0),
        age31_60: acc.age31_60 + (r.age_31_60 || 0),
        age60_plus: acc.age60_plus + (r.age_60_plus || 0),
      }),
      { sales: 0, paid: 0, due: 0, advance: 0, age0_30: 0, age31_60: 0, age60_plus: 0 }
    );
  }, [filteredSummaryCustomers]);

  const supplierSummaryTotals = useMemo(() => {
    return filteredSummarySuppliers.reduce(
      (acc, r) => ({
        purchases: acc.purchases + r.total_billed,
        paid: acc.paid + r.paid_or_returned,
        due: acc.due + r.outstanding_due,
        age0_30: acc.age0_30 + (r.age_0_30 || 0),
        age31_60: acc.age31_60 + (r.age_31_60 || 0),
        age60_plus: acc.age60_plus + (r.age_60_plus || 0),
      }),
      { purchases: 0, paid: 0, due: 0, age0_30: 0, age31_60: 0, age60_plus: 0 }
    );
  }, [filteredSummarySuppliers]);

  const moneyReceivedRows = useMemo(
    () => summaryData?.money_received_from_customers || [],
    [summaryData]
  );

  const moneyPaidRows = useMemo(
    () => summaryData?.money_paid_to_suppliers || [],
    [summaryData]
  );

  const totalMoneyReceived = useMemo(() => {
    if (summaryData?.totals.total_money_received !== undefined) {
      return summaryData.totals.total_money_received;
    }
    return moneyReceivedRows.reduce((s, r) => s + r.amount, 0);
  }, [summaryData, moneyReceivedRows]);

  const totalMoneyPaid = useMemo(() => {
    if (summaryData?.totals.total_money_paid !== undefined) {
      return summaryData.totals.total_money_paid;
    }
    return moneyPaidRows.reduce((s, r) => s + r.amount, 0);
  }, [summaryData, moneyPaidRows]);

  const netReceivablePayable = useMemo(() => {
    if (!summaryData) return 0;
    return (
      summaryData.totals.net_receivable_payable ??
      summaryData.totals.total_customer_receivable - summaryData.totals.total_supplier_payable
    );
  }, [summaryData]);

  const selectedLabel =
    activeTab === 'supplier'
      ? selectedSupplierObj
        ? `${selectedSupplierObj.name}${selectedSupplierObj.phone ? ` · ${selectedSupplierObj.phone}` : ''}`
        : ''
      : selectedCustomerObj
      ? `${selectedCustomerObj.name}${selectedCustomerObj.phone ? ` · ${selectedCustomerObj.phone}` : ''}`
      : '';

  return (
    <div className="erp-page-workspace max-w-[1160px] mx-auto space-y-4">
      {/* Top Header & Party Controls Card */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-[var(--text)] tracking-tight">
            Receive / Pay Money
          </h1>

          {/* Customer | Supplier | Summary pill switcher */}
          <div
            role="tablist"
            aria-label="Receive Pay View Mode"
            className="inline-flex items-center rounded-full border border-[#6366f1]/70 dark:border-indigo-500/60 bg-[var(--card)] overflow-hidden divide-x divide-[#6366f1]/35 dark:divide-indigo-500/35"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'customer'}
              onClick={() => {
                setActiveTab('customer');
                setDropdownOpen(false);
                setPartySearch('');
                setTxTypeFilter('all');
                setTxFilterText('');
              }}
              className={`px-4 py-1.5 text-xs transition-colors cursor-pointer ${
                activeTab === 'customer'
                  ? 'bg-[#6366f1]/10 dark:bg-indigo-500/20 text-[#4f46e5] dark:text-indigo-300 font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)] font-medium'
              }`}
            >
              Customer
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'supplier'}
              onClick={() => {
                setActiveTab('supplier');
                setDropdownOpen(false);
                setPartySearch('');
                setTxTypeFilter('all');
                setTxFilterText('');
              }}
              className={`px-4 py-1.5 text-xs transition-colors cursor-pointer ${
                activeTab === 'supplier'
                  ? 'bg-[#6366f1]/10 dark:bg-indigo-500/20 text-[#4f46e5] dark:text-indigo-300 font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)] font-medium'
              }`}
            >
              Supplier
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'summary'}
              onClick={() => {
                setActiveTab('summary');
                setDropdownOpen(false);
              }}
              className={`px-4 py-1.5 text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'summary'
                  ? 'bg-[#6366f1]/10 dark:bg-indigo-500/20 text-[#4f46e5] dark:text-indigo-300 font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              Summary
            </button>
          </div>
        </div>

        {/* Party Selector Row (Customer / Supplier tabs only) */}
        {activeTab !== 'summary' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 min-w-[260px] max-w-2xl">
              {/* Searchable Party Combobox */}
              <div ref={dropdownRef} className="relative flex-1">
                <button
                  type="button"
                  onClick={() => setDropdownOpen((o) => !o)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs bg-[var(--surface)] border border-[var(--border)] rounded-lg text-left hover:border-[#3b82f6] focus:outline-none focus:border-[#3b82f6] transition-colors cursor-pointer"
                >
                  <span
                    className={`truncate ${
                      selectedLabel ? 'text-[var(--text)] font-medium' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {selectedLabel ||
                      (activeTab === 'supplier' ? 'Select supplier...' : 'Select customer...')}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-[var(--card)] border border-[var(--border)] rounded-lg shadow-lg overflow-hidden">
                    <div className="p-2 border-b border-[var(--border)] bg-[var(--surface-sunken)]">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoFocus
                          value={partySearch}
                          onChange={(e) => setPartySearch(e.target.value)}
                          placeholder={
                            activeTab === 'supplier'
                              ? 'Search supplier by name or phone...'
                              : 'Search customer by name or phone...'
                          }
                          className="erp-input w-full pl-8 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border)]/60">
                      {partyOptions.length === 0 ? (
                        <div className="p-3 text-center text-xs text-[var(--text-muted)]">
                          No matching {activeTab === 'supplier' ? 'suppliers' : 'customers'}
                        </div>
                      ) : (
                        partyOptions.map((opt) => {
                          const isSelected = opt.id === currentPartyId;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                if (activeTab === 'supplier') setSelectedSupplierId(opt.id);
                                else setSelectedCustomerId(opt.id);
                                setDropdownOpen(false);
                                setPartySearch('');
                              }}
                              className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--surface-hover)] cursor-pointer transition-colors ${
                                isSelected ? 'bg-[var(--surface-sunken)] font-semibold' : ''
                              }`}
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                <div className="min-w-0">
                                  <div className="text-[var(--text)] truncate">{opt.name}</div>
                                  {opt.phone && (
                                    <div className="text-[10px] text-[var(--text-muted)] font-num">
                                      {opt.phone}
                                    </div>
                                  )}
                                </div>
                              </div>
                              {opt.sub && (
                                <span className="text-[10px] text-[var(--text-muted)] font-num shrink-0">
                                  {opt.sub}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* + New Button */}
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'supplier') setShowNewSupplierModal(true);
                  else setShowNewCustomerModal(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New
              </button>
            </div>

            {/* Primary Receive / Pay CTA */}
            {canManageAccounts && (
              <button
                type="button"
                disabled={!currentPartyId}
                onClick={() =>
                  openPaymentModal(activeTab === 'supplier' ? 'pay' : 'receive', null)
                }
                className={`px-4 py-2 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed shrink-0 ${
                  activeTab === 'supplier'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#10b981] hover:bg-[#059669]'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                {activeTab === 'supplier' ? 'Pay Money' : 'Receive Money'}
              </button>
            )}
          </div>
        )}
      </div>

      {statementError && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs">
          {statementError}
        </div>
      )}

      {/* ==================== SUMMARY TAB ==================== */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          {/* Card 1: All customers & suppliers */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  All customers &amp; suppliers
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Who owes you and whom you owe, in one place
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                    From
                  </label>
                  <input
                    type="date"
                    aria-label="Summary from date"
                    value={summaryFromDate}
                    onChange={(e) => setSummaryFromDate(e.target.value)}
                    className="erp-input py-1.5 text-xs font-num"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                    To
                  </label>
                  <input
                    type="date"
                    aria-label="Summary to date"
                    value={summaryToDate}
                    onChange={(e) => setSummaryToDate(e.target.value)}
                    className="erp-input py-1.5 text-xs font-num"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSummaryFromDate('');
                    setSummaryToDate('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text)] cursor-pointer transition-colors"
                >
                  All
                </button>
                <button
                  type="button"
                  disabled={!summaryData}
                  onClick={() =>
                    summaryData &&
                    generateReceivePaySummaryPdf(summaryData, {
                      onlyWithDueOrAdvance,
                      search: summarySearch,
                    })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">Customers owe you</div>
                <div className="text-lg font-bold text-rose-600 dark:text-rose-400 font-num mt-0.5">
                  {fmtNum(summaryData?.totals.total_customer_receivable || 0)}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">You owe suppliers</div>
                <div className="text-lg font-bold text-rose-600 dark:text-rose-400 font-num mt-0.5">
                  {fmtNum(summaryData?.totals.total_supplier_payable || 0)}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">Customer advance</div>
                <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-num mt-0.5">
                  {fmtNum(summaryData?.totals.total_customer_advance || 0)}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">
                  Net (receivable − payable)
                </div>
                <div
                  className={`text-lg font-bold font-num mt-0.5 ${
                    netReceivablePayable < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {fmtNum(netReceivablePayable)}
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Customers & Suppliers Aging Tables (Stacked Vertically) */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={summarySearch}
                  onChange={(e) => setSummarySearch(e.target.value)}
                  placeholder="Search name or phone..."
                  className="erp-input w-full pl-8 py-1.5 text-xs"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithDueOrAdvance}
                  onChange={(e) => setOnlyWithDueOrAdvance(e.target.checked)}
                  className="rounded border-[var(--border)] text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Only with due / advance</span>
              </label>
            </div>

            {loadingSummary && !summaryData ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                Loading summary...
              </div>
            ) : (
              <>
                {/* Customers Table */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      Customers{' '}
                      <span className="font-normal text-[var(--text-muted)] font-num">
                        ({filteredSummaryCustomers.length})
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Direct sales only (Courier COD excluded)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                          <th className="py-2 pr-3 font-semibold">Name</th>
                          <th className="py-2 px-3 font-semibold">Phone</th>
                          <th className="py-2 px-3 font-semibold text-right">Sales</th>
                          <th className="py-2 px-3 font-semibold text-right">Paid / returned</th>
                          <th className="py-2 px-3 font-semibold text-right">Due</th>
                          <th className="py-2 px-3 font-semibold text-right">Advance</th>
                          <th className="py-2 px-3 font-semibold text-right">0-30 days</th>
                          <th className="py-2 px-3 font-semibold text-right">31-60 days</th>
                          <th className="py-2 pl-3 font-semibold text-right">60+ days</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]/60">
                        {filteredSummaryCustomers.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-6 text-center text-[var(--text-muted)]">
                              No customer balances found
                            </td>
                          </tr>
                        ) : (
                          filteredSummaryCustomers.map((c) => (
                            <tr
                              key={c.party_id}
                              className="hover:bg-[var(--surface-hover)]/40 transition-colors"
                            >
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomerId(c.party_id);
                                    setActiveTab('customer');
                                  }}
                                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer text-left"
                                >
                                  {c.name}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 font-num text-[var(--text)] whitespace-nowrap">
                                {c.phone || 'Not configured'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text)] whitespace-nowrap">
                                {fmtNum(c.total_billed)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text)] whitespace-nowrap">
                                {fmtNum(c.paid_or_returned)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num font-semibold whitespace-nowrap ${
                                  c.outstanding_due > 0.005
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[var(--text)]'
                                }`}
                              >
                                {fmtNum(c.outstanding_due)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text)] whitespace-nowrap">
                                {fmtNum(c.advance_balance)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(c.age_0_30)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(c.age_31_60)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(c.age_60_plus)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {filteredSummaryCustomers.length > 0 && (
                        <tfoot>
                          <tr className="border-t border-[var(--border)] font-bold text-[var(--text)]">
                            <td className="py-2.5 pr-3">Total</td>
                            <td className="py-2.5 px-3"></td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(customerSummaryTotals.sales)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(customerSummaryTotals.paid)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(customerSummaryTotals.due)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(customerSummaryTotals.advance)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(customerSummaryTotals.age0_30)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(customerSummaryTotals.age31_60)}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(customerSummaryTotals.age60_plus)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>

                {/* Suppliers Table */}
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    Suppliers{' '}
                    <span className="font-normal text-[var(--text-muted)] font-num">
                      ({filteredSummarySuppliers.length})
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                          <th className="py-2 pr-3 font-semibold">Name</th>
                          <th className="py-2 px-3 font-semibold">Phone</th>
                          <th className="py-2 px-3 font-semibold text-right">Purchases</th>
                          <th className="py-2 px-3 font-semibold text-right">Paid / returned</th>
                          <th className="py-2 px-3 font-semibold text-right">Due</th>
                          <th className="py-2 px-3 font-semibold text-right">0-30 days</th>
                          <th className="py-2 px-3 font-semibold text-right">31-60 days</th>
                          <th className="py-2 pl-3 font-semibold text-right">60+ days</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]/60">
                        {filteredSummarySuppliers.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-6 text-center text-[var(--text-muted)]">
                              No supplier balances found
                            </td>
                          </tr>
                        ) : (
                          filteredSummarySuppliers.map((s) => (
                            <tr
                              key={s.party_id}
                              className="hover:bg-[var(--surface-hover)]/40 transition-colors"
                            >
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSupplierId(s.party_id);
                                    setActiveTab('supplier');
                                  }}
                                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer text-left"
                                >
                                  {s.name}
                                </button>
                                {s.advance_balance > 0.005 && (
                                  <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-num">
                                    Adv {fmtNum(s.advance_balance)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-num text-[var(--text)] whitespace-nowrap">
                                {s.phone || '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text)] whitespace-nowrap">
                                {fmtNum(s.total_billed)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text)] whitespace-nowrap">
                                {fmtNum(s.paid_or_returned)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num font-semibold whitespace-nowrap ${
                                  s.outstanding_due > 0.005
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[var(--text)]'
                                }`}
                              >
                                {fmtNum(s.outstanding_due)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(s.age_0_30)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(s.age_31_60)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-num text-[var(--text-muted)] whitespace-nowrap">
                                {fmtBucket(s.age_60_plus)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {filteredSummarySuppliers.length > 0 && (
                        <tfoot>
                          <tr className="border-t border-[var(--border)] font-bold text-[var(--text)]">
                            <td className="py-2.5 pr-3">Total</td>
                            <td className="py-2.5 px-3"></td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(supplierSummaryTotals.purchases)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(supplierSummaryTotals.paid)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtNum(supplierSummaryTotals.due)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(supplierSummaryTotals.age0_30)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(supplierSummaryTotals.age31_60)}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-num whitespace-nowrap">
                              {fmtBucket(supplierSummaryTotals.age60_plus)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Card 3: Money received from customers */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  Money received from customers{' '}
                  <span className="font-normal text-[var(--text-muted)] font-num">
                    ({moneyReceivedRows.length})
                  </span>
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Payments on invoices and advances taken in the selected dates. Money used from a
                  customer&apos;s advance is not counted again.
                </p>
              </div>
              <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-num">
                {fmtNum(totalMoneyReceived)}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-semibold">Date</th>
                    <th className="py-2 px-3 font-semibold">Customer</th>
                    <th className="py-2 px-3 font-semibold">Reference</th>
                    <th className="py-2 px-3 font-semibold">Type</th>
                    <th className="py-2 px-3 font-semibold">Method / Account</th>
                    <th className="py-2 pl-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60">
                  {moneyReceivedRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                        No customer receipts in the selected dates
                      </td>
                    </tr>
                  ) : (
                    moneyReceivedRows.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-[var(--surface-hover)]/40 transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-num whitespace-nowrap text-[var(--text)]">
                          {row.date}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {!row.is_anonymous && row.customer_id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCustomerId(row.customer_id);
                                setActiveTab('customer');
                              }}
                              className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer text-left"
                            >
                              {row.customer_name}
                            </button>
                          ) : (
                            <span className="text-blue-600 dark:text-blue-400 font-medium">
                              {row.customer_name}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-num text-[var(--text)] whitespace-nowrap">
                          {row.reference}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text)] whitespace-nowrap">
                          {row.type_label}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text)] whitespace-nowrap">
                          {row.method_account}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-num font-bold text-[var(--text)] whitespace-nowrap">
                          {fmtNum(row.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Card 4: Money paid to suppliers */}
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  Money paid to suppliers{' '}
                  <span className="font-normal text-[var(--text-muted)] font-num">
                    ({moneyPaidRows.length})
                  </span>
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Payments made on purchases in the selected dates.
                </p>
              </div>
              <div className="text-lg font-bold text-rose-600 dark:text-rose-400 font-num">
                {fmtNum(totalMoneyPaid)}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-semibold">Date</th>
                    <th className="py-2 px-3 font-semibold">Supplier</th>
                    <th className="py-2 px-3 font-semibold">Purchase</th>
                    <th className="py-2 px-3 font-semibold">Method / Account</th>
                    <th className="py-2 pl-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60">
                  {moneyPaidRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                        No supplier payments in the selected dates
                      </td>
                    </tr>
                  ) : (
                    moneyPaidRows.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-[var(--surface-hover)]/40 transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-num whitespace-nowrap text-[var(--text)]">
                          {row.date}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSupplierId(row.supplier_id);
                              setActiveTab('supplier');
                            }}
                            className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer text-left"
                          >
                            {row.supplier_name}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-num text-[var(--text)] whitespace-nowrap">
                          {row.reference}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text)] whitespace-nowrap">
                          {row.method_account}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-num font-bold text-[var(--text)] whitespace-nowrap">
                          {fmtNum(row.amount)}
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

      {/* ==================== CUSTOMER / SUPPLIER LEDGER VIEW ==================== */}
      {activeTab !== 'summary' && (
        <>
          {!currentPartyId ? (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
              Select a {activeTab} above or click <span className="font-semibold">+ New</span> to begin.
            </div>
          ) : loadingStatement && !statement ? (
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
              Loading ledger...
            </div>
          ) : statement ? (
            <>
              {/* Selected Party Header + Date Filter + 4 KPI Cards */}
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {statement.party.name}
                      </h2>
                      {activeTab === 'customer' &&
                        (statement.summary.courier_cod_orders_count || 0) > 0 && (
                          <span
                            title="Steadfast COD orders are reconciled separately in Courier Reconciliation and excluded from direct cash receipts."
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]"
                          >
                            <Truck className="w-3 h-3" />
                            {statement.summary.courier_cod_orders_count} Courier COD orders tracked separately
                          </span>
                        )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-num">
                      {statement.party.phone || 'No phone on record'}
                      {statement.party.address ? ` · ${statement.party.address}` : ''}
                    </div>
                  </div>

                  {/* Date Range Filter & Print Statement */}
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                        From
                      </label>
                      <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                        className="erp-input py-1.5 text-xs font-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                        To
                      </label>
                      <input
                        type="date"
                        value={toDate}
                        onChange={(e) => setToDate(e.target.value)}
                        className="erp-input py-1.5 text-xs font-num"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFromDate('');
                        setToDate('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text)] cursor-pointer transition-colors"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => generatePartyStatementPdf(statement)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Statement
                    </button>
                  </div>
                </div>

                {/* 4 Financial KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {activeTab === 'supplier' ? 'Total purchases' : 'Total sales'}
                    </div>
                    <div className="text-base sm:text-[17px] font-bold text-[var(--text)] font-num mt-0.5">
                      {fmtNum(statement.summary.total_billed)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Paid / returned</div>
                    <div className="text-base sm:text-[17px] font-bold text-[var(--text)] font-num mt-0.5">
                      {fmtNum(statement.summary.paid_or_returned)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {activeTab === 'supplier' ? 'Due (you owe them)' : 'Due (they owe you)'}
                    </div>
                    <div className="text-base sm:text-[17px] font-bold text-rose-600 dark:text-rose-400 font-num mt-0.5">
                      {fmtNum(statement.summary.outstanding_due)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--card)] shadow-2xs px-4 py-3 flex flex-col justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)]">Advance balance</div>
                      <div className="text-base sm:text-[17px] font-bold text-emerald-600 dark:text-emerald-400 font-num mt-0.5">
                        {fmtNum(statement.summary.advance_balance)}
                      </div>
                    </div>
                    {canManageAccounts && statement.summary.advance_balance > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {statement.summary.outstanding_due > 0 && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal('advance_apply', null)}
                            className="px-2 py-0.5 rounded bg-cyan-600/15 hover:bg-cyan-600/25 text-cyan-700 dark:text-cyan-300 border border-cyan-600/25 text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <ArrowDownLeft className="w-3 h-3" />
                            Apply advance
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openPaymentModal(
                              activeTab === 'supplier' ? 'supplier_refund' : 'customer_refund',
                              null
                            )
                          }
                          className="px-2 py-0.5 rounded bg-rose-600/15 hover:bg-rose-600/25 text-rose-700 dark:text-rose-300 border border-rose-600/25 text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <ArrowUpRight className="w-3 h-3" />
                          {activeTab === 'supplier' ? 'Record refund' : 'Refund'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Unpaid Invoices Card */}
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-semibold text-[var(--text)]">Unpaid invoices</span>{' '}
                    <span className="text-[var(--text-muted)]">
                      (money is applied to the oldest first)
                    </span>
                  </div>
                  {statement.unpaid_invoices.length > 0 && (
                    <span className="text-[11px] text-[var(--text-muted)] font-num">
                      {statement.unpaid_invoices.length} open
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                        <th className="py-2 pr-3 font-semibold">Date</th>
                        <th className="py-2 px-3 font-semibold">Reference</th>
                        <th className="py-2 px-3 font-semibold text-right">Total</th>
                        <th className="py-2 pl-3 font-semibold text-right">Due</th>
                        {canManageAccounts && statement.unpaid_invoices.length > 0 && (
                          <th className="py-2 pl-3 font-semibold text-right w-20"></th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/70">
                      {statement.unpaid_invoices.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-[var(--text-muted)]">
                            Nothing due ✓
                          </td>
                        </tr>
                      ) : (
                        statement.unpaid_invoices.map((inv) => (
                          <tr key={inv.invoice_id} className="hover:bg-[var(--surface-hover)]/40">
                            <td className="py-2 pr-3 text-[var(--text)] font-num whitespace-nowrap">
                              {inv.invoice_date || '-'}
                            </td>
                            <td className="py-2 px-3 text-[var(--text)] font-medium font-num">
                              {inv.invoice_number}
                            </td>
                            <td className="py-2 px-3 text-right text-[var(--text)] font-num">
                              {fmtNum(inv.total)}
                            </td>
                            <td className="py-2 pl-3 text-right font-semibold text-[var(--text)] font-num">
                              {fmtNum(inv.due)}
                            </td>
                            {canManageAccounts && (
                              <td className="py-2 pl-3 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPaymentModal(
                                      activeTab === 'supplier' ? 'pay' : 'receive',
                                      inv.invoice_id
                                    )
                                  }
                                  className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[10px] font-medium text-[var(--text)] cursor-pointer"
                                >
                                  Settle
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* All Transactions Table Card */}
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text)]">All transactions</h3>
                    <span className="text-[11px] text-[var(--text-muted)] font-num">
                      ({filteredTransactions.length})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={txTypeFilter}
                      onChange={(e) => setTxTypeFilter(e.target.value)}
                      className="erp-select py-1.5 text-xs"
                    >
                      <option value="all">All Types</option>
                      {activeTab === 'customer' ? (
                        <>
                          <option value="sale">Sale</option>
                          <option value="payment_received">Payment received</option>
                          <option value="advance_receipt">Advance receipt</option>
                          <option value="advance_applied">Advance applied</option>
                          <option value="sales_return">Sale return</option>
                          <option value="customer_refund">Customer refund</option>
                        </>
                      ) : (
                        <>
                          <option value="opening_balance">Opening balance</option>
                          <option value="purchase">Purchase</option>
                          <option value="payment_made">Payment made</option>
                          <option value="supplier_advance">Supplier advance</option>
                          <option value="advance_applied">Advance applied</option>
                          <option value="purchase_return">Purchase return</option>
                          <option value="supplier_refund">Supplier refund</option>
                        </>
                      )}
                    </select>
                    <input
                      type="text"
                      value={txFilterText}
                      onChange={(e) => setTxFilterText(e.target.value)}
                      placeholder="Filter..."
                      className="erp-input py-1.5 text-xs w-48"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                        <th className="py-2 pr-3 font-semibold">Date</th>
                        <th className="py-2 px-3 font-semibold">Type</th>
                        <th className="py-2 px-3 font-semibold">Reference</th>
                        <th className="py-2 px-3 font-semibold">Details</th>
                        <th className="py-2 px-3 font-semibold text-right">Bill</th>
                        <th className="py-2 px-3 font-semibold text-right">Paid</th>
                        <th className="py-2 px-3 font-semibold text-right">Balance</th>
                        <th className="py-2 pl-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/70">
                      {filteredTransactions.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                            No transactions
                          </td>
                        </tr>
                      ) : (
                        filteredTransactions.map((row) => {
                          const isReversed = row.status === 'reversed';
                          const typeClass =
                            TYPE_LABEL_CLASSES[row.tx_kind] || 'text-[var(--text)] font-medium';
                          return (
                            <tr
                              key={row.id}
                              className={`hover:bg-[var(--surface-hover)]/45 transition-colors ${
                                isReversed ? 'opacity-60' : ''
                              }`}
                            >
                              <td className="py-2.5 pr-3 font-num whitespace-nowrap text-[var(--text)]">
                                {row.date}
                              </td>
                              <td className={`py-2.5 px-3 whitespace-nowrap ${typeClass}`}>
                                <span>{row.type_label}</span>
                                {isReversed && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                    Reversed
                                  </span>
                                )}
                              </td>
                              <td
                                className={`py-2.5 px-3 font-num text-[var(--text)] max-w-[160px] truncate ${
                                  isReversed ? 'line-through' : ''
                                }`}
                                title={row.reference}
                              >
                                {row.reference}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-[var(--text-muted)] max-w-[240px] truncate ${
                                  isReversed ? 'line-through' : ''
                                }`}
                                title={row.details}
                              >
                                {row.details}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num text-[var(--text)] ${
                                  isReversed ? 'line-through' : ''
                                }`}
                              >
                                {row.bill !== null ? fmtNum(row.bill) : ''}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num text-[var(--text)] ${
                                  isReversed ? 'line-through' : ''
                                }`}
                              >
                                {row.paid !== null ? fmtNum(row.paid) : ''}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num font-semibold text-[var(--text)]">
                                {fmtNum(row.balance)}
                              </td>
                              <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {row.can_print_voucher && (
                                    <button
                                      type="button"
                                      title="Print Voucher"
                                      onClick={() => handlePrintVoucherRow(row)}
                                      className="w-7 h-7 rounded-full border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer transition-colors"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="View Details"
                                    onClick={() => openDetailModal(row, 'view')}
                                    className="w-7 h-7 rounded-full border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer transition-colors"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  {row.can_edit_reverse && canManageAccounts && !isReversed && (
                                    <button
                                      type="button"
                                      title="Edit / Reverse"
                                      onClick={() => openDetailModal(row, 'edit')}
                                      className="w-7 h-7 rounded-full border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer transition-colors"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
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
            </>
          ) : null}
        </>
      )}

      {/* Quick Customer Modal */}
      <QuickCustomerModal
        isOpen={showNewCustomerModal}
        onClose={() => setShowNewCustomerModal(false)}
        onSuccess={async (created: Customer) => {
          await refreshAll();
          setSelectedCustomerId(created.id);
          setActiveTab('customer');
        }}
      />

      {/* Quick Supplier Modal (native SupplierFormModal) */}
      <SupplierFormModal
        isOpen={showNewSupplierModal}
        onClose={() => setShowNewSupplierModal(false)}
        onSuccess={async (created: Supplier) => {
          await refreshAll();
          setSelectedSupplierId(created.id);
          setActiveTab('supplier');
        }}
      />

      {/* Receive / Pay Money Modal */}
      {statement && (
        <ReceivePayModal
          isOpen={paymentModalOpen}
          onClose={() => setPaymentModalOpen(false)}
          partyType={statement.party_type}
          partyId={statement.party.id}
          partyName={statement.party.name}
          actionType={paymentModalAction}
          totalDue={statement.summary.outstanding_due}
          advanceBalance={statement.summary.advance_balance}
          unpaidInvoices={statement.unpaid_invoices}
          paymentAccounts={paymentAccounts}
          preselectedInvoiceId={preselectedInvoiceId}
          onSuccess={handleAfterMutation}
        />
      )}

      {/* Transaction Detail / Edit / Reverse Modal */}
      {statement && (
        <TransactionDetailModal
          isOpen={detailModalOpen}
          onClose={() => setDetailModalOpen(false)}
          row={detailRow}
          partyType={statement.party_type}
          partyName={statement.party.name}
          partyPhone={statement.party.phone}
          paymentAccounts={paymentAccounts}
          canManageAccounts={canManageAccounts}
          initialMode={detailInitialMode}
          onUpdated={handleAfterMutation}
        />
      )}
    </div>
  );
};
