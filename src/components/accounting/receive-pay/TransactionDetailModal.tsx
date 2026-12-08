import React, { useState, useEffect, useMemo } from 'react';
import { Printer, Edit3, RotateCcw, CheckCircle2, AlertTriangle, History } from 'lucide-react';
import { Modal } from '../../common/Modal';
import { apiFetch, parseJsonResponse } from '../../../lib/fetchAuth';
import { generatePaymentVoucherPdf } from '../../../lib/partyStatementPdf';
import type {
  PartyLedgerRow,
  PartyPaymentMethod,
  PartyPaymentRecord,
  PartyRoleType,
  PaymentAccount,
} from '../../../types';

interface TransactionDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  row: PartyLedgerRow | null;
  partyType: PartyRoleType;
  partyName: string;
  partyPhone?: string;
  paymentAccounts: PaymentAccount[];
  canManageAccounts: boolean;
  initialMode?: 'view' | 'edit' | 'reverse';
  onUpdated: (record: PartyPaymentRecord) => void;
}

const fmtNum = (val: number | null | undefined) =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
  isOpen,
  onClose,
  row,
  partyType,
  partyName,
  partyPhone,
  paymentAccounts,
  canManageAccounts,
  initialMode = 'view',
  onUpdated,
}) => {
  const [record, setRecord] = useState<PartyPaymentRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'view' | 'edit' | 'reverse'>(initialMode);
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit form fields
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editMethod, setEditMethod] = useState<PartyPaymentMethod>('cash');
  const [editAccountId, setEditAccountId] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editReason, setEditReason] = useState('');

  // Reverse form
  const [reverseReason, setReverseReason] = useState('');

  const activeAccounts = useMemo(
    () => paymentAccounts.filter((a) => a.is_active),
    [paymentAccounts]
  );

  useEffect(() => {
    if (!isOpen || !row) return;
    setErrorMsg('');
    setSaving(false);
    setReverseReason('');
    setEditReason('');
    setMode(row.party_payment_id ? initialMode : 'view');

    if (!row.party_payment_id) {
      setRecord(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    apiFetch(`/api/finance/receive-pay/${encodeURIComponent(row.party_payment_id)}`)
      .then((res) => parseJsonResponse<PartyPaymentRecord>(res))
      .then((rec) => {
        if (cancelled) return;
        setRecord(rec);
        setEditAmount(String(rec.amount));
        setEditDate(rec.payment_date);
        setEditMethod(rec.payment_method);
        setEditAccountId(rec.payment_account_id);
        setEditRef(rec.transaction_ref || '');
        setEditNote(rec.note || '');
      })
      .catch((err: any) => {
        if (!cancelled) setErrorMsg(err.message || 'Failed to load transaction details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, row?.id, row?.party_payment_id, initialMode]);

  if (!row) return null;

  const isVoucher = Boolean(row.party_payment_id);
  const isReversed = (record?.status || row.status) === 'reversed';
  const canEditOrReverse = isVoucher && canManageAccounts && !isReversed && row.can_edit_reverse;

  const handlePrint = () => {
    if (record) {
      generatePaymentVoucherPdf({
        voucher_number: record.voucher_number,
        party_type: record.party_type,
        party_name: record.party_name,
        party_phone: record.party_phone || partyPhone,
        payment_date: record.payment_date,
        type_label: row.type_label,
        amount: record.amount,
        payment_method: record.payment_method,
        payment_account_name: record.payment_account_name,
        transaction_ref: record.transaction_ref,
        note: record.note,
        allocations: record.allocations,
        status: record.status,
        reversal_reason: record.reversal_reason,
        created_by_name: record.created_by_name,
      });
      return;
    }

    generatePaymentVoucherPdf({
      voucher_number: row.reference,
      party_type: partyType,
      party_name: partyName,
      party_phone: partyPhone,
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

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record || saving) return;
    const amt = Number(editAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Amount must be greater than 0');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const isApplyAdv = record.action_type === 'advance_apply';
      const res = await apiFetch(`/api/finance/receive-pay/${encodeURIComponent(record.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amt,
          payment_date: editDate,
          payment_method: isApplyAdv ? 'advance' : editMethod,
          payment_account_id: isApplyAdv ? undefined : editAccountId,
          transaction_ref:
            !isApplyAdv && editMethod !== 'cash' ? editRef.trim() : '',
          note: editNote.trim(),
          edit_reason: editReason.trim() || undefined,
        }),
      });
      const updated = await parseJsonResponse<PartyPaymentRecord>(res);
      setRecord(updated);
      setMode('view');
      onUpdated(updated);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update transaction');
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record || saving) return;
    if (!reverseReason.trim()) {
      setErrorMsg('Please provide a reason for reversing this transaction');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const res = await apiFetch(
        `/api/finance/receive-pay/${encodeURIComponent(record.id)}/reverse`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: reverseReason.trim() }),
        }
      );
      const reversed = await parseJsonResponse<PartyPaymentRecord>(res);
      setRecord(reversed);
      setMode('view');
      onUpdated(reversed);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to reverse transaction');
    } finally {
      setSaving(false);
    }
  };

  const displayAmount = record ? record.amount : (row.paid ?? row.bill ?? 0);
  const displayAllocations = record?.allocations || row.allocations || [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${row.type_label} — ${record?.voucher_number || row.reference}`}
      subtitle={`${partyName}${partyPhone ? ` · ${partyPhone}` : ''}`}
      size="lg"
    >
      <div className="space-y-4 text-xs">
        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-[var(--text-muted)]">Loading voucher details...</div>
        ) : (
          <>
            {/* Status & Header Summary */}
            <div className="p-3.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm text-[var(--text)] font-num">
                    {record?.voucher_number || row.reference}
                  </span>
                  {isReversed ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                      <AlertTriangle className="w-3 h-3" /> Reversed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                      <CheckCircle2 className="w-3 h-3" /> Completed
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Date: <span className="font-num text-[var(--text)]">{record?.payment_date || row.date}</span>
                  {(record?.created_by_name || row.created_by_name) && (
                    <> · Recorded by <span className="text-[var(--text)]">{record?.created_by_name || row.created_by_name}</span></>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Amount
                </div>
                <div className={`text-lg font-bold font-num ${isReversed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text)]'}`}>
                  ৳{fmtNum(displayAmount)}
                </div>
              </div>
            </div>

            {isReversed && (record?.reversal_reason || row.reversal_reason) && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs space-y-0.5">
                <div className="font-semibold">Reversal Reason: {record?.reversal_reason || row.reversal_reason}</div>
                {(record?.reversed_by_name || row.reversed_by_name) && (
                  <div className="text-[11px] opacity-85">
                    Reversed by {record?.reversed_by_name || row.reversed_by_name}
                    {(record?.reversed_at || row.reversed_at) ? ` on ${(record?.reversed_at || row.reversed_at || '').slice(0, 10)}` : ''}
                  </div>
                )}
              </div>
            )}

            {/* Edit Mode Form */}
            {mode === 'edit' && record && (
              <form onSubmit={handleSaveEdit} className="p-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--surface)] space-y-3">
                <div className="font-semibold text-[var(--text)]">Edit Voucher</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Amount *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      className="erp-input w-full font-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Date *</label>
                    <input
                      type="date"
                      required
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="erp-input w-full font-num"
                    />
                  </div>
                  {record.action_type !== 'advance_apply' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Paid by</label>
                        <select
                          value={editMethod}
                          onChange={(e) => setEditMethod(e.target.value as PartyPaymentMethod)}
                          className="erp-select w-full"
                        >
                          <option value="cash">Cash</option>
                          <option value="bkash">bKash</option>
                          <option value="nagad">Nagad</option>
                          <option value="bank">Bank</option>
                          <option value="card">Card</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Account</label>
                        <select
                          value={editAccountId}
                          onChange={(e) => setEditAccountId(e.target.value)}
                          className="erp-select w-full"
                        >
                          {activeAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.account_name} [{acc.account_number}]
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </div>

                {record.action_type !== 'advance_apply' && editMethod !== 'cash' && (
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Transaction Reference</label>
                    <input
                      type="text"
                      value={editRef}
                      onChange={(e) => setEditRef(e.target.value)}
                      placeholder="TrxID / Reference"
                      className="erp-input w-full"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Note</label>
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      className="erp-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Edit Reason</label>
                    <input
                      type="text"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      placeholder="Why was this voucher updated?"
                      className="erp-input w-full"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setMode('view')}
                    className="erp-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="erp-btn-primary"
                  >
                    {saving ? 'Updating...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}

            {/* Reverse Confirmation Form */}
            {mode === 'reverse' && record && (
              <form onSubmit={handleReverse} className="p-4 rounded-lg border border-rose-500/40 bg-rose-500/5 space-y-3">
                <div className="font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reverse Voucher {record.voucher_number}
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  This will restore invoice due balances, reverse any advance adjustment, update the payment account, and post a reversing journal entry.
                </p>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text)] mb-1">
                    Reversal Reason *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    placeholder="e.g. Wrong customer selected / duplicate receipt"
                    className="erp-input w-full"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('view')}
                    className="erp-btn-secondary"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Reversing...' : 'Confirm Reversal'}
                  </button>
                </div>
              </form>
            )}

            {/* View Details */}
            {mode === 'view' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Method</div>
                  <div className="font-medium text-[var(--text)] capitalize mt-0.5">
                    {record?.payment_method || row.payment_method || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Account</div>
                  <div className="font-medium text-[var(--text)] mt-0.5 truncate">
                    {record?.payment_account_name || row.payment_account_name || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Trx Ref</div>
                  <div className="font-medium text-[var(--text)] mt-0.5 font-num truncate">
                    {record?.transaction_ref || row.transaction_ref || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Advance Effect</div>
                  <div className="font-medium text-[var(--text)] mt-0.5 font-num">
                    {record
                      ? record.advance_delta > 0
                        ? `+৳${fmtNum(record.advance_delta)}`
                        : record.advance_delta < 0
                        ? `-৳${fmtNum(Math.abs(record.advance_delta))}`
                        : '৳0.00'
                      : '-'}
                  </div>
                </div>
                {(record?.note || row.note || row.details) && (
                  <div className="col-span-2 sm:col-span-4 pt-2 border-t border-[var(--border)]">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Details / Note</div>
                    <div className="text-[var(--text)] mt-0.5">
                      {record?.note || row.note || row.details}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Invoice Allocations Breakdown */}
            {displayAllocations.length > 0 && (
              <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-[var(--surface-sunken)] border-b border-[var(--border)] font-semibold text-[var(--text)]">
                  Invoice Allocation Breakdown
                </div>
                <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)] bg-[var(--surface)]">
                      <th className="py-2 px-3 font-medium">Invoice / Ref</th>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium text-right">Total</th>
                      <th className="py-2 px-3 font-medium text-right">Allocated</th>
                      <th className="py-2 px-3 font-medium text-right">Due After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {displayAllocations.map((a) => (
                      <tr key={a.invoice_id}>
                        <td className="py-2 px-3 font-medium text-[var(--text)] font-num">{a.invoice_number}</td>
                        <td className="py-2 px-3 text-[var(--text-muted)] font-num">{a.invoice_date || '-'}</td>
                        <td className="py-2 px-3 text-right font-num">৳{fmtNum(a.invoice_total)}</td>
                        <td className="py-2 px-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 font-num">
                          ৳{fmtNum(a.amount_allocated)}
                        </td>
                        <td className="py-2 px-3 text-right font-num">৳{fmtNum(a.remaining_due_after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {/* Edit Audit History */}
            {record?.edit_history && record.edit_history.length > 0 && (
              <div className="border border-[var(--border)] rounded-lg p-3 bg-[var(--surface)] space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text)]">
                  <History className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Edit History ({record.edit_history.length})
                </div>
                <div className="space-y-1 text-[11px] text-[var(--text-muted)]">
                  {record.edit_history.map((h, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 py-1 border-t border-[var(--border)]/60">
                      <span>
                        {h.edited_by_name} changed from <span className="font-num text-[var(--text)]">৳{fmtNum(h.previous_amount)}</span> ({h.previous_method}, {h.previous_payment_date})
                      </span>
                      <span className="font-num">{h.edited_at.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
              <div className="flex items-center gap-2">
                {row.can_print_voucher && (
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="erp-btn-secondary inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Voucher
                  </button>
                )}
                {canEditOrReverse && mode === 'view' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMode('edit')}
                      className="erp-btn-secondary inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('reverse')}
                      className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reverse
                    </button>
                  </>
                )}
              </div>

              <button type="button" onClick={onClose} className="erp-btn-secondary">
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
