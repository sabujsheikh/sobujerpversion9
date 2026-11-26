import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  PaymentAccount,
  PaymentAccountType,
  FundTransferRecord,
  PaymentAccountStatementItem,
  Account,
  ManualAdjustmentRecord,
} from '../../types';
import {
  Wallet,
  Building2,
  Smartphone,
  Coins,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Search,
  RefreshCw,
  Eye,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  X,
  FileText,
  Calendar,
  Lock,
  Unlock,
  Filter,
  MoreVertical,
  Check,
  Download,
} from 'lucide-react';

export const PaymentsView: React.FC = () => {
  const {
    paymentAccounts,
    fundTransfers,
    manualAdjustments,
    accounts,
    fetchPaymentAccounts,
    fetchPaymentAccountStatement,
    createPaymentAccount,
    updatePaymentAccount,
    togglePaymentAccountActive,
    transferFunds,
    depositFunds,
    withdrawFunds,
    fetchFundTransfers,
    fetchManualAdjustments,
    createManualAdjustment,
    voidManualAdjustment,
    refreshAll,
  } = useApp();

  const { currentUser, can, tier } = useAuth();
  const isFinanceAdmin = tier === 1 || can('manage_accounts') || can('view_full_accounting_pnl');

  // Account selected for statement drill-down
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    return paymentAccounts[0]?.id || '';
  });

  useEffect(() => {
    if (!selectedAccountId && paymentAccounts.length > 0) {
      setSelectedAccountId(paymentAccounts[0].id);
    }
  }, [paymentAccounts, selectedAccountId]);

  // Statement Data State
  const [statementData, setStatementData] = useState<{
    account: PaymentAccount;
    statement: PaymentAccountStatementItem[];
    opening_balance: number;
    total_inflow: number;
    total_outflow: number;
    closing_balance: number;
  } | null>(null);
  const [loadingStatement, setLoadingStatement] = useState<boolean>(false);
  const [statementSearch, setStatementSearch] = useState<string>('');

  // Modals state
  const [showTransferModal, setShowTransferModal] = useState<boolean>(false);
  const [showAccountModal, setShowAccountModal] = useState<boolean>(false);
  const [editingAccount, setEditingAccount] = useState<PaymentAccount | null>(null);

  // Transfer form state
  const [transferFromId, setTransferFromId] = useState<string>('');
  const [transferToId, setTransferToId] = useState<string>('');
  const [transferAmount, setTransferAmount] = useState<string>('');
  const [transferDate, setTransferDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [transferFee, setTransferFee] = useState<string>('');
  const [transferRef, setTransferRef] = useState<string>('');
  const [transferNotes, setTransferNotes] = useState<string>('');

  // Manual Adjustment Modal state (accessed via Kebab Menu on card)
  const [showAdjustmentModal, setShowAdjustmentModal] = useState<boolean>(false);
  const [adjustAccountId, setAdjustAccountId] = useState<string>('');
  const [adjustDirection, setAdjustDirection] = useState<'money_in' | 'money_out'>('money_in');
  const [adjustAmount, setAdjustAmount] = useState<string>('');
  const [adjustDate, setAdjustDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [adjustReasonCategory, setAdjustReasonCategory] = useState<ManualAdjustmentRecord['reason_category']>('gateway_sync_correction');
  const [adjustReasonNotes, setAdjustReasonNotes] = useState<string>('');
  const [adjustReference, setAdjustReference] = useState<string>('');

  // Account creation form state
  const [formName, setFormName] = useState<string>('');
  const [formType, setFormType] = useState<PaymentAccountType>('bank');
  const [formNumber, setFormNumber] = useState<string>('');
  const [formBankName, setFormBankName] = useState<string>('');
  const [formBranchName, setFormBranchName] = useState<string>('');
  const [formLinkedCoaId, setFormLinkedCoaId] = useState<string>('acc_bank');
  const [formOpeningBal, setFormOpeningBal] = useState<string>('0');

  // Kebab menu dropdown tracker
  const [openKebabId, setOpenKebabId] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Close kebab when clicking outside
  useEffect(() => {
    const handleClick = () => setOpenKebabId(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  // Load statement when selectedAccountId changes
  const loadStatement = async (accountId: string) => {
    if (!accountId) return;
    setLoadingStatement(true);
    try {
      const data = await fetchPaymentAccountStatement(accountId);
      setStatementData(data);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Failed to load account statement' });
    } finally {
      setLoadingStatement(false);
    }
  };

  useEffect(() => {
    if (selectedAccountId) {
      loadStatement(selectedAccountId);
    }
  }, [selectedAccountId]);

  // Execute Transfer
  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(transferAmount);
    if (!transferFromId || !transferToId || isNaN(amt) || amt <= 0) {
      setFeedbackMsg({ type: 'error', text: 'Please fill in all required transfer fields with a valid amount.' });
      return;
    }
    if (transferFromId === transferToId) {
      setFeedbackMsg({ type: 'error', text: 'Source and destination accounts must be different.' });
      return;
    }

    setIsSubmitting(true);
    try {
      await transferFunds({
        from_account_id: transferFromId,
        to_account_id: transferToId,
        amount: amt,
        fee_amount: parseFloat(transferFee) || 0,
        reference: transferRef.trim() || undefined,
        notes: transferNotes.trim() || undefined,
        transfer_date: transferDate,
      });
      setShowTransferModal(false);
      setTransferAmount('');
      setTransferFee('');
      setTransferRef('');
      setTransferNotes('');
      setFeedbackMsg({ type: 'success', text: 'Funds transferred successfully.' });
      if (selectedAccountId) loadStatement(selectedAccountId);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Transfer failed.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Execute Manual Adjustment
  const handleExecuteAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(adjustAmount);
    if (!adjustAccountId || isNaN(amt) || amt <= 0 || !adjustReasonNotes.trim()) {
      setFeedbackMsg({ type: 'error', text: 'Please enter a valid amount and reason.' });
      return;
    }

    setIsSubmitting(true);
    try {
      await createManualAdjustment({
        payment_account_id: adjustAccountId,
        direction: adjustDirection,
        amount: amt,
        offset_account_id: 'acc_gain_loss_adj',
        adjustment_date: adjustDate,
        reason_category: adjustReasonCategory,
        reason_notes: adjustReasonNotes.trim(),
        reference: adjustReference.trim() || undefined,
      });
      setShowAdjustmentModal(false);
      setAdjustAmount('');
      setAdjustReasonNotes('');
      setFeedbackMsg({ type: 'success', text: 'Adjustment recorded successfully.' });
      if (selectedAccountId) loadStatement(selectedAccountId);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Adjustment failed.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Save Account (Create or Update)
  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formNumber.trim()) {
      setFeedbackMsg({ type: 'error', text: 'Account name and number are required.' });
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingAccount) {
        await updatePaymentAccount(editingAccount.id, {
          account_name: formName.trim(),
          account_type: formType,
          account_number: formNumber.trim(),
          bank_name: formBankName.trim() || undefined,
          branch_name: formBranchName.trim() || undefined,
          linked_chart_account_id: formLinkedCoaId,
        });
        setFeedbackMsg({ type: 'success', text: 'Account updated successfully.' });
      } else {
        await createPaymentAccount({
          account_name: formName.trim(),
          account_type: formType,
          account_number: formNumber.trim(),
          bank_name: formBankName.trim() || undefined,
          branch_name: formBranchName.trim() || undefined,
          linked_chart_account_id: formLinkedCoaId,
          opening_balance: parseFloat(formOpeningBal) || 0,
        });
        setFeedbackMsg({ type: 'success', text: 'Account created successfully.' });
      }
      setShowAccountModal(false);
      setEditingAccount(null);
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Failed to save account.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filtered statement rows
  const statementRows = useMemo(() => {
    const list = statementData?.statement || [];
    if (!statementSearch.trim()) return list;
    const q = statementSearch.toLowerCase();
    return list.filter(
      (it) =>
        it.description.toLowerCase().includes(q) ||
        (it.reference && it.reference.toLowerCase().includes(q)) ||
        (it.entry_number && it.entry_number.toLowerCase().includes(q))
    );
  }, [statementData, statementSearch]);

  const selectedAccount = paymentAccounts.find((a) => a.id === selectedAccountId);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Page Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold tracking-tight text-[var(--text)]">Payment Accounts</h1>

        <div className="flex items-center gap-2">
          {isFinanceAdmin && (
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setFormName('');
                setFormNumber('');
                setFormBankName('');
                setFormBranchName('');
                setFormOpeningBal('0');
                setShowAccountModal(true);
              }}
              className="px-3 py-2 border border-[var(--border)] text-xs font-semibold rounded-lg text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Account</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setTransferFromId(paymentAccounts[0]?.id || '');
              setTransferToId(paymentAccounts[1]?.id || '');
              setShowTransferModal(true);
            }}
            className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Transfer Funds</span>
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedbackMsg.type === 'success'
              ? 'bg-[var(--greenSoft)] text-[var(--green)] border-[var(--border)]'
              : 'bg-[var(--redSoft)] text-[var(--red)] border-[var(--border)]'
          }`}
        >
          <span>{feedbackMsg.text}</span>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="cursor-pointer">
            &times;
          </button>
        </div>
      )}

      {/* Top Row of Account Cards (One per Bank/MFS/Cash account) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {paymentAccounts.map((acc) => {
          const isSelected = acc.id === selectedAccountId;
          return (
            <div
              key={acc.id}
              onClick={() => setSelectedAccountId(acc.id)}
              className={`p-4 rounded-xl border transition-all cursor-pointer relative flex flex-col justify-between ${
                isSelected
                  ? 'bg-[var(--card)] border-[var(--accent)] shadow-sm ring-1 ring-[var(--accent)]'
                  : 'bg-[var(--card)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <div className="flex items-start justify-between gap-1">
                <span className="text-xs font-bold text-[var(--text)] truncate">{acc.account_name}</span>

                {/* Kebab Menu (⋮) on Each Account Card */}
                {isFinanceAdmin && (
                  <div
                    className="relative"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenKebabId(openKebabId === acc.id ? null : acc.id);
                    }}
                  >
                    <button
                      type="button"
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] rounded cursor-pointer"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>

                    {openKebabId === acc.id && (
                      <div className="absolute right-0 top-6 w-36 bg-[var(--surface)] border border-[var(--border)] rounded-lg shadow-xl py-1 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustAccountId(acc.id);
                            setShowAdjustmentModal(true);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[var(--surface-hover)] text-[var(--text)]"
                        >
                          Manual Adjustment
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAccount(acc);
                            setFormName(acc.account_name);
                            setFormNumber(acc.account_number);
                            setFormType(acc.account_type);
                            setFormBankName(acc.bank_name || '');
                            setFormBranchName(acc.branch_name || '');
                            setFormLinkedCoaId(acc.linked_chart_account_id);
                            setShowAccountModal(true);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[var(--surface-hover)] text-[var(--text)]"
                        >
                          Edit Details
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePaymentAccountActive(acc.id, !acc.is_active)}
                          className="w-full text-left px-3 py-1.5 hover:bg-[var(--surface-hover)] text-[var(--text)]"
                        >
                          {acc.is_active ? 'Lock / Deactivate' : 'Unlock / Activate'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-2">
                <div className="text-xl font-bold font-mono text-[var(--text)]">
                  ৳{(acc.current_balance || 0).toLocaleString()}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Account Statement View (Drill-Down) */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">
              {selectedAccount ? `${selectedAccount.account_name} Statement` : 'Account Statement'}
            </h2>
          </div>

          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search statement items..."
              value={statementSearch}
              onChange={(e) => setStatementSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] bg-[var(--surface-sunken)]">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4 text-right">Money In</th>
                <th className="py-2.5 px-4 text-right">Money Out</th>
                <th className="py-2.5 px-4 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loadingStatement ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[var(--text-muted)]">
                    Loading account statement...
                  </td>
                </tr>
              ) : statementRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[var(--text-muted)]">
                    No transactions recorded yet.
                  </td>
                </tr>
              ) : (
                statementRows.map((row, idx) => (
                  <tr
                    key={row.id || idx}
                    className={`h-11 transition-colors hover:bg-[var(--surface-hover)] ${
                      idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : ''
                    }`}
                  >
                    <td className="py-2 px-4 font-mono text-xs text-[var(--text)]">{row.date}</td>
                    <td className="py-2 px-4 text-xs text-[var(--text)]">{row.description}</td>
                    <td className="py-2 px-4 font-mono text-xs text-[var(--text-muted)]">{row.reference || '—'}</td>
                    <td className="py-2 px-4 font-mono text-right text-xs">
                      {row.money_in > 0 ? (
                        <span className="text-[var(--green)]">+৳{row.money_in.toLocaleString()}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-4 font-mono text-right text-xs">
                      {row.money_out > 0 ? (
                        <span className="text-[var(--red)]">-৳{row.money_out.toLocaleString()}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-4 font-mono text-right text-xs font-semibold text-[var(--text)]">
                      ৳{row.running_balance.toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Fixed Full-Width Button for Transfer Funds */}
      <div className="sm:hidden fixed bottom-0 left-0 right-0 p-3 bg-[var(--card)] border-t border-[var(--border)] z-40">
        <button
          type="button"
          onClick={() => {
            setTransferFromId(paymentAccounts[0]?.id || '');
            setTransferToId(paymentAccounts[1]?.id || '');
            setShowTransferModal(true);
          }}
          className="w-full py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-bold rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2"
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>Transfer Funds</span>
        </button>
      </div>

      {/* Transfer Funds Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleExecuteTransfer}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">Transfer Funds</h2>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Source Account</label>
                <select
                  value={transferFromId}
                  onChange={(e) => setTransferFromId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                >
                  {paymentAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_name} (৳{a.current_balance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Destination Account</label>
                <select
                  value={transferToId}
                  onChange={(e) => setTransferToId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                >
                  {paymentAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_name} (৳{a.current_balance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Transfer Amount (৳)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs font-mono text-[var(--text)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Gateway Fee (৳)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00 (optional)"
                  value={transferFee}
                  onChange={(e) => setTransferFee(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs font-mono text-[var(--text)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Reference / Note</label>
                <input
                  type="text"
                  placeholder="Txn ID, memo..."
                  value={transferRef}
                  onChange={(e) => setTransferRef(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2 border border-[var(--border)] rounded-lg text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Transferring...' : 'Execute Transfer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Adjustment Modal (Kebab Menu) */}
      {showAdjustmentModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleExecuteAdjustment}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">Manual Balance Adjustment</h2>
              <button
                type="button"
                onClick={() => setShowAdjustmentModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Direction</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('money_in')}
                    className={`py-1.5 rounded-lg border text-xs font-semibold ${
                      adjustDirection === 'money_in'
                        ? 'bg-[var(--greenSoft)] text-[var(--green)] border-[var(--green)]'
                        : 'border-[var(--border)] text-[var(--text-muted)]'
                    }`}
                  >
                    Money In (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('money_out')}
                    className={`py-1.5 rounded-lg border text-xs font-semibold ${
                      adjustDirection === 'money_out'
                        ? 'bg-[var(--redSoft)] text-[var(--red)] border-[var(--red)]'
                        : 'border-[var(--border)] text-[var(--text-muted)]'
                    }`}
                  >
                    Money Out (-)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Amount (৳)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs font-mono text-[var(--text)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Reason / Explanation</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Audit reason for balance correction..."
                  value={adjustReasonNotes}
                  onChange={(e) => setAdjustReasonNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdjustmentModal(false)}
                className="px-4 py-2 border border-[var(--border)] rounded-lg text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Saving...' : 'Post Adjustment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Account Create/Edit Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAccount}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--text)]">
                {editingAccount ? 'Edit Account' : 'New Payment Account'}
              </h2>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Account Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. City Bank Primary"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Account Type</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as any)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)]"
                >
                  <option value="bank">Bank Account</option>
                  <option value="bkash">bKash Merchant</option>
                  <option value="nagad">Nagad Merchant</option>
                  <option value="cash">Cash in Hand</option>
                  <option value="petty_cash">Petty Cash</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text)] block mb-1">Account / Wallet Number</label>
                <input
                  type="text"
                  required
                  placeholder="01XXXXXXXXX / A/C number"
                  value={formNumber}
                  onChange={(e) => setFormNumber(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs font-mono text-[var(--text)]"
                />
              </div>

              {!editingAccount && (
                <div>
                  <label className="text-xs font-semibold text-[var(--text)] block mb-1">Opening Balance (৳)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={formOpeningBal}
                    onChange={(e) => setFormOpeningBal(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-xs font-mono text-[var(--text)]"
                  />
                </div>
              )}
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="px-4 py-2 border border-[var(--border)] rounded-lg text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Saving...' : 'Save Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
