import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle } from 'lucide-react';
import { Order, OrderFinancialAdjustment } from '../../types';
import { Modal } from '../common/Modal';
import { useApp } from '../../context/AppContext';

interface OrderFinancialAdjustmentModalProps {
  order: Order | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (updatedOrder: Order) => void;
}

const ADJUSTMENT_TYPES: Array<{ value: OrderFinancialAdjustment['adjustment_type']; label: string }> = [
  { value: 'courier_variance', label: 'Courier Variance / Freight Adjustment' },
  { value: 'cost_adjustment', label: 'Product Cost / COGS Adjustment' },
  { value: 'fee_rebate', label: 'Fee Rebate / Customer Post-Sale Credit' },
  { value: 'rounding_correction', label: 'Rounding / Settlement Correction' },
  { value: 'other_adjustment', label: 'Other Audited Financial Adjustment' },
];

const OFFSET_ACCOUNTS = [
  { id: 'acc_courier_rec', label: 'Courier Receivable [1100]' },
  { id: 'acc_cust_rec', label: 'Customer Receivable [1110]' },
  { id: 'acc_bank', label: 'City Bank Account [1020]' },
  { id: 'acc_cash', label: 'Cash in Hand / Till [1010]' },
  { id: 'acc_bkash', label: 'bKash Merchant Wallet [1030]' },
  { id: 'acc_courier_discrepancy', label: 'Courier Discrepancy [6035]' },
  { id: 'acc_damaged_loss', label: 'Damaged / Spoiled Stock Loss [6040]' },
];

export const OrderFinancialAdjustmentModal: React.FC<OrderFinancialAdjustmentModalProps> = ({
  order,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { createOrderFinancialAdjustment } = useApp();
  const [adjustmentType, setAdjustmentType] = useState<OrderFinancialAdjustment['adjustment_type']>('courier_variance');
  const [direction, setDirection] = useState<'increase_profit' | 'decrease_profit'>('decrease_profit');
  const [amount, setAmount] = useState<string>('');
  const [offsetAccountId, setOffsetAccountId] = useState<string>('acc_courier_rec');
  const [reason, setReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!order || !isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMsg('Enter a positive adjustment amount in BDT.');
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('Audit reason is mandatory for financial adjustments.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await createOrderFinancialAdjustment(order.id, {
        adjustment_type: adjustmentType,
        direction,
        amount: numericAmount,
        offset_account_id: offsetAccountId,
        reason: reason.trim(),
      });
      setAmount('');
      setReason('');
      onSuccess?.(res.order);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to post financial adjustment');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={() => { if (!isSubmitting) onClose(); }}
      size="md"
      title={`Audited Financial Adjustment: ${order.invoice_number}`}
      subtitle={`${order.customer_name} · Order Total ৳${Number(order.total || 0).toLocaleString()}`}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        <div className="p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border)] flex items-start gap-2 text-[11px] text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <span>
            Owner-only double-entry adjustment. Posts directly to General Ledger against{' '}
            <strong className="text-[var(--text)]">Gain/Loss &amp; Order Adjustment [6120]</strong> (or{' '}
            <strong className="text-[var(--text)]">Courier Discrepancy [6035]</strong>) and logs an immutable audit entry.
          </span>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Adjustment Type
            </label>
            <select
              value={adjustmentType}
              onChange={(e) => setAdjustmentType(e.target.value as any)}
              className="erp-select w-full"
            >
              {ADJUSTMENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Profit Impact Direction
            </label>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as any)}
              className="erp-select w-full"
            >
              <option value="decrease_profit">Decrease Net Profit (Expense / Loss)</option>
              <option value="increase_profit">Increase Net Profit (Recovery / Rebate)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Amount (৳) *
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 50"
              className="erp-input w-full tabular-nums font-bold"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Offset GL Account
            </label>
            <select
              value={offsetAccountId}
              onChange={(e) => setOffsetAccountId(e.target.value)}
              className="erp-select w-full"
            >
              {OFFSET_ACCOUNTS.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Audit Reason *
          </label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Mandatory audit explanation for this order adjustment..."
            className="erp-input w-full resize-none"
            required
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="erp-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !amount || !reason.trim()}
            className="erp-btn-primary"
          >
            {isSubmitting ? 'Posting Journal...' : 'Post Audited Adjustment'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
