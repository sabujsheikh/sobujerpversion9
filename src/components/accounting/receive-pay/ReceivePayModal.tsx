import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../../common/Modal';
import { apiFetch, parseJsonResponse } from '../../../lib/fetchAuth';
import type {
  PartyPaymentActionType,
  PartyPaymentMethod,
  PartyPaymentRecord,
  PartyRoleType,
  PartyUnpaidInvoice,
  PaymentAccount,
} from '../../../types';

interface ReceivePayModalProps {
  isOpen: boolean;
  onClose: () => void;
  partyType: PartyRoleType;
  partyId: string;
  partyName: string;
  actionType: PartyPaymentActionType;
  totalDue: number;
  advanceBalance: number;
  unpaidInvoices: PartyUnpaidInvoice[];
  paymentAccounts: PaymentAccount[];
  preselectedInvoiceId?: string | null;
  onSuccess: (record: PartyPaymentRecord) => void;
}

const fmtNum = (val: number) =>
  Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const ReceivePayModal: React.FC<ReceivePayModalProps> = ({
  isOpen,
  onClose,
  partyType,
  partyId,
  partyName,
  actionType,
  totalDue,
  advanceBalance,
  unpaidInvoices,
  paymentAccounts,
  preselectedInvoiceId,
  onSuccess,
}) => {
  const activeAccounts = useMemo(
    () => paymentAccounts.filter((a) => a.is_active),
    [paymentAccounts]
  );

  const isApplyAdvance = actionType === 'advance_apply';
  const isRefund = actionType === 'customer_refund' || actionType === 'supplier_refund';
  const isCashFlow = !isApplyAdvance;

  const [amountStr, setAmountStr] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [paidBy, setPaidBy] = useState<PartyPaymentMethod>('cash');
  const [accountId, setAccountId] = useState<string>('');
  const [transactionRef, setTransactionRef] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [allocationMode, setAllocationMode] = useState<'auto' | 'manual'>('auto');
  const [manualAmounts, setManualAmounts] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const pickAccountForMethod = (method: PartyPaymentMethod): string => {
    const matchByType = activeAccounts.find((a) => {
      if (method === 'cash') return a.account_type === 'cash';
      if (method === 'bkash') return a.account_type === 'bkash';
      if (method === 'nagad') return a.account_type === 'nagad';
      if (method === 'bank' || method === 'card') return a.account_type === 'bank';
      return false;
    });
    return matchByType?.id || activeAccounts[0]?.id || 'pmt_cash_shop';
  };

  useEffect(() => {
    if (!isOpen) return;
    const today = new Date().toISOString().slice(0, 10);
    setPaymentDate(today);
    setTransactionRef('');
    setNote('');
    setErrorMsg('');
    setSubmitting(false);
    setIdempotencyKey(`rp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

    const defaultMethod: PartyPaymentMethod = isApplyAdvance
      ? 'advance'
      : partyType === 'supplier'
      ? 'bank'
      : 'cash';
    setPaidBy(defaultMethod);
    setAccountId(pickAccountForMethod(defaultMethod));

    if (isRefund) {
      setAmountStr(advanceBalance > 0 ? String(advanceBalance) : '');
      setAllocationMode('auto');
      setManualAmounts({});
    } else if (isApplyAdvance) {
      const maxApplicable = Math.min(advanceBalance, totalDue);
      setAmountStr(maxApplicable > 0 ? String(maxApplicable) : '');
      setAllocationMode('auto');
      setManualAmounts({});
    } else if (preselectedInvoiceId) {
      const target = unpaidInvoices.find((i) => i.invoice_id === preselectedInvoiceId);
      if (target) {
        setAmountStr(String(target.due));
        setAllocationMode('manual');
        setManualAmounts({ [target.invoice_id]: String(target.due) });
      } else {
        setAmountStr('');
        setAllocationMode('auto');
        setManualAmounts({});
      }
    } else {
      setAmountStr('');
      setAllocationMode('auto');
      setManualAmounts({});
    }
  }, [isOpen, partyType, actionType, preselectedInvoiceId]);

  const parsedAmount = useMemo(() => {
    const num = Number(amountStr);
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
  }, [amountStr]);

  const autoAllocatedPreview = useMemo(() => {
    const result: Record<string, number> = {};
    if (isRefund || parsedAmount <= 0) return result;
    let rem = parsedAmount;
    for (const inv of unpaidInvoices) {
      if (rem <= 0.005) break;
      const take = Math.round(Math.min(rem, inv.due) * 100) / 100;
      if (take > 0) {
        result[inv.invoice_id] = take;
        rem = Math.round((rem - take) * 100) / 100;
      }
    }
    return result;
  }, [isRefund, parsedAmount, unpaidInvoices]);

  const manualAllocatedSum = useMemo(() => {
    return Object.values(manualAmounts).reduce((s, raw) => {
      const n = Number(raw);
      return s + (Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0);
    }, 0);
  }, [manualAmounts]);

  const effectiveAllocatedTotal = useMemo(() => {
    if (isRefund) return 0;
    if (allocationMode === 'auto') {
      return Object.values(autoAllocatedPreview).reduce((s, v) => s + v, 0);
    }
    return Math.round(manualAllocatedSum * 100) / 100;
  }, [isRefund, allocationMode, autoAllocatedPreview, manualAllocatedSum]);

  const overflowToAdvance = useMemo(() => {
    if (isRefund || isApplyAdvance) return 0;
    return Math.max(0, Math.round((parsedAmount - effectiveAllocatedTotal) * 100) / 100);
  }, [isRefund, isApplyAdvance, parsedAmount, effectiveAllocatedTotal]);

  const handleMethodChange = (nextMethod: PartyPaymentMethod) => {
    setPaidBy(nextMethod);
    setAccountId(pickAccountForMethod(nextMethod));
  };

  const handleFullShortcut = () => {
    if (isRefund) {
      setAmountStr(String(advanceBalance));
      return;
    }
    if (isApplyAdvance) {
      const maxApp = Math.round(Math.min(advanceBalance, totalDue) * 100) / 100;
      setAmountStr(String(maxApp));
      return;
    }
    setAmountStr(String(totalDue));
  };

  const handleToggleManualInvoice = (inv: PartyUnpaidInvoice, checked: boolean) => {
    const next = { ...manualAmounts };
    if (!checked) {
      delete next[inv.invoice_id];
    } else {
      const remainingToAssign =
        parsedAmount > 0
          ? Math.max(0, Math.round((parsedAmount - manualAllocatedSum) * 100) / 100)
          : inv.due;
      const fillAmt = Math.min(inv.due, remainingToAssign > 0 ? remainingToAssign : inv.due);
      next[inv.invoice_id] = String(Math.round(fillAmt * 100) / 100);
      if (!amountStr || parsedAmount === 0) {
        setAmountStr(String(Math.round((manualAllocatedSum + fillAmt) * 100) / 100));
      }
    }
    setManualAmounts(next);
  };

  const handleManualInvoiceAmountChange = (inv: PartyUnpaidInvoice, raw: string) => {
    const next = { ...manualAmounts };
    if (raw === '' || Number(raw) <= 0) {
      delete next[inv.invoice_id];
    } else {
      const num = Math.min(inv.due, Math.max(0, Number(raw)));
      next[inv.invoice_id] = String(num);
    }
    setManualAmounts(next);
  };

  const modalTitle =
    actionType === 'receive'
      ? 'Receive Money from Customer'
      : actionType === 'pay'
      ? 'Pay Money to Supplier'
      : actionType === 'advance_apply'
      ? 'Apply Advance Balance'
      : actionType === 'customer_refund'
      ? 'Refund Customer Advance'
      : 'Receive Supplier Refund';

  const accountLabel =
    actionType === 'receive' || actionType === 'supplier_refund'
      ? 'Receiving Account'
      : 'Paying Account';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (parsedAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than 0');
      return;
    }
    if ((isApplyAdvance || isRefund) && parsedAmount > advanceBalance + 0.005) {
      setErrorMsg(`Amount cannot exceed available advance balance (৳${fmtNum(advanceBalance)})`);
      return;
    }
    if (isApplyAdvance && parsedAmount > totalDue + 0.005) {
      setErrorMsg(`Amount cannot exceed total unpaid due (৳${fmtNum(totalDue)})`);
      return;
    }

    let allocationsPayload: { invoice_id: string; amount: number }[] | undefined;
    if (!isRefund && allocationMode === 'manual') {
      const entries = Object.entries(manualAmounts)
        .map(([invoice_id, val]) => ({
          invoice_id,
          amount: Math.round(Number(val) * 100) / 100,
        }))
        .filter((x) => Number.isFinite(x.amount) && x.amount > 0);
      const sum = entries.reduce((s, x) => s + x.amount, 0);
      if (sum > parsedAmount + 0.01) {
        setErrorMsg(`Allocated invoice total (৳${fmtNum(sum)}) exceeds payment amount (৳${fmtNum(parsedAmount)})`);
        return;
      }
      if (isApplyAdvance && Math.abs(sum - parsedAmount) > 0.01) {
        setErrorMsg(`When applying advance, selected invoice allocations (৳${fmtNum(sum)}) must equal ৳${fmtNum(parsedAmount)}`);
        return;
      }
      allocationsPayload = entries;
    }

    setSubmitting(true);
    setErrorMsg('');

    try {
      const res = await apiFetch('/api/finance/receive-pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          party_type: partyType,
          party_id: partyId,
          action_type: actionType,
          amount: parsedAmount,
          payment_date: paymentDate,
          payment_method: isApplyAdvance ? 'advance' : paidBy,
          payment_account_id: isCashFlow ? accountId : undefined,
          transaction_ref: isCashFlow && paidBy !== 'cash' ? transactionRef.trim() || undefined : undefined,
          note: note.trim() || undefined,
          idempotency_key: idempotencyKey,
          allocations: allocationsPayload,
        }),
      });
      const created = await parseJsonResponse<PartyPaymentRecord>(res);
      onSuccess(created);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={modalTitle} subtitle={partyName} size="md">
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs">
            {errorMsg}
          </div>
        )}

        {/* Amount * + Full due */}
        <div>
          <label className="block text-xs font-medium text-[var(--text)] mb-1.5">
            Amount *
          </label>
          <div className="flex items-stretch">
            <input
              type="number"
              step="0.01"
              min="0.01"
              autoFocus
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              className="erp-input flex-1 rounded-r-none font-num text-sm py-2"
            />
            <button
              type="button"
              onClick={handleFullShortcut}
              disabled={isRefund || isApplyAdvance ? advanceBalance <= 0 : totalDue <= 0}
              className="px-3.5 border border-l-0 border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-medium rounded-r-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isRefund ? 'Full advance' : isApplyAdvance ? 'Max apply' : 'Full due'}
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="font-num">
              {isRefund
                ? `Available advance: ${fmtNum(advanceBalance)}`
                : isApplyAdvance
                ? `Available advance: ${fmtNum(advanceBalance)} · Total due: ${fmtNum(totalDue)}`
                : `Total due: ${fmtNum(totalDue)}`}
            </span>
            {overflowToAdvance > 0.005 && (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium font-num">
                +৳{fmtNum(overflowToAdvance)} credited to Advance balance
              </span>
            )}
          </div>
        </div>

        {/* Date | Paid by */}
        <div className={`grid grid-cols-1 ${isCashFlow ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <label className="block text-xs font-medium text-[var(--text)] mb-1.5">Date</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="erp-input w-full py-2 font-num"
            />
          </div>

          {isCashFlow && (
            <div>
              <label className="block text-xs font-medium text-[var(--text)] mb-1.5">
                {actionType === 'supplier_refund' ? 'Received via' : 'Paid by'}
              </label>
              <select
                value={paidBy}
                onChange={(e) => handleMethodChange(e.target.value as PartyPaymentMethod)}
                className="erp-select w-full py-2"
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="bank">Bank</option>
                <option value="card">Card</option>
              </select>
            </div>
          )}
        </div>

        {/* Receiving / Paying Account */}
        {isCashFlow && (
          <div>
            <label className="block text-xs font-medium text-[var(--text)] mb-1.5">
              {accountLabel}
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="erp-select w-full py-2"
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.account_name} [{acc.account_number}]
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Conditional Transaction Reference */}
        {isCashFlow && paidBy !== 'cash' && (
          <div>
            <label className="block text-xs font-medium text-[var(--text)] mb-1.5">
              Transaction Reference
            </label>
            <input
              type="text"
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="e.g. bKash TrxID / Bank TT Ref"
              className="erp-input w-full py-2"
            />
          </div>
        )}

        {/* Invoice Allocation Selector (Auto oldest-first vs Manual) */}
        {!isRefund && unpaidInvoices.length > 0 && (
          <div className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--surface-sunken)]/50">
            <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold text-[var(--text)]">
                  Invoice Allocation
                </div>
                <div className="text-[10px] text-[var(--text-muted)] font-num">
                  Allocated ৳{fmtNum(effectiveAllocatedTotal)}
                  {overflowToAdvance > 0 ? ` · Advance ৳${fmtNum(overflowToAdvance)}` : ''}
                </div>
              </div>
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden text-[11px]">
                <button
                  type="button"
                  onClick={() => setAllocationMode('auto')}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${
                    allocationMode === 'auto'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Oldest first
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (allocationMode === 'auto') {
                      const prefill: Record<string, string> = {};
                      Object.entries(autoAllocatedPreview).forEach(([id, v]) => {
                        prefill[id] = String(v);
                      });
                      setManualAmounts(prefill);
                    }
                    setAllocationMode('manual');
                  }}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${
                    allocationMode === 'manual'
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Select invoices
                </button>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border)]">
              {unpaidInvoices.map((inv) => {
                const autoAmt = autoAllocatedPreview[inv.invoice_id] || 0;
                const isChecked =
                  allocationMode === 'manual'
                    ? Number(manualAmounts[inv.invoice_id] || 0) > 0
                    : autoAmt > 0;
                return (
                  <div
                    key={inv.invoice_id}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-[var(--surface)]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {allocationMode === 'manual' && (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => handleToggleManualInvoice(inv, e.target.checked)}
                          className="rounded border-[var(--border)] cursor-pointer"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text)] truncate font-num">
                          {inv.invoice_number}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] font-num">
                          {inv.invoice_date} · Due: ৳{fmtNum(inv.due)}
                        </div>
                      </div>
                    </div>

                    {allocationMode === 'manual' ? (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={inv.due}
                        value={manualAmounts[inv.invoice_id] ?? ''}
                        onChange={(e) => handleManualInvoiceAmountChange(inv, e.target.value)}
                        placeholder="0.00"
                        className="erp-input w-24 py-1 text-right font-num text-[11px]"
                      />
                    ) : (
                      <span
                        className={`font-num font-semibold ${
                          autoAmt > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {autoAmt > 0 ? `৳${fmtNum(autoAmt)}` : '-'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Note */}
        <div>
          <label className="block text-xs font-medium text-[var(--text)] mb-1.5">Note</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional remark"
            className="erp-input w-full py-2"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] font-medium cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer transition-colors disabled:opacity-50"
          >
            {submitting ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
