import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ExtraExpensePreset, OrderExtraExpense } from '../../types';

export const EXTRA_EXPENSE_PRESETS: {
  value: ExtraExpensePreset;
  label: string;
}[] = [
  { value: 'gift_wrapping', label: 'Gift Wrapping' },
  { value: 'special_packaging', label: 'Special Packaging' },
  { value: 'rush_fee', label: 'Rush Fee' },
  { value: 'custom', label: 'Custom Entry' },
];

export function presetDefaultLabel(preset: ExtraExpensePreset): string {
  const found = EXTRA_EXPENSE_PRESETS.find((p) => p.value === preset);
  if (!found || preset === 'custom') return '';
  return found.label;
}

export function createExtraExpenseRow(
  preset: ExtraExpensePreset = 'gift_wrapping'
): OrderExtraExpense {
  return {
    id: `extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    preset_type: preset,
    label: preset === 'custom' ? '' : presetDefaultLabel(preset),
    customer_fee: 0,
  };
}

interface ExtraExpensesEditorProps {
  expenses: OrderExtraExpense[];
  onChange: (next: OrderExtraExpense[]) => void;
  compact?: boolean;
  error?: string;
}

export const ExtraExpensesEditor: React.FC<ExtraExpensesEditorProps> = ({
  expenses,
  onChange,
  compact = false,
  error,
}) => {
  const totalAmount = expenses.reduce(
    (sum, item) => sum + Math.max(0, Number(item.customer_fee) || 0),
    0
  );

  const handleAddRow = (preset: ExtraExpensePreset = 'gift_wrapping') => {
    onChange([...expenses, createExtraExpenseRow(preset)]);
  };

  const handleUpdateRow = (index: number, patch: Partial<OrderExtraExpense>) => {
    onChange(
      expenses.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  };

  const handlePresetChange = (index: number, nextPreset: ExtraExpensePreset) => {
    const label = nextPreset === 'custom' ? '' : presetDefaultLabel(nextPreset);
    handleUpdateRow(index, { preset_type: nextPreset, label });
  };

  const handleRemoveRow = (index: number) => {
    onChange(expenses.filter((_, idx) => idx !== index));
  };

  return (
    <div
      className={`border border-[var(--border)] bg-[var(--surface-sunken)] rounded-xl ${
        compact ? 'p-2.5 space-y-1.5' : 'p-3.5 space-y-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`font-semibold text-[var(--text)] truncate ${
              compact ? 'text-[11px]' : 'text-xs'
            }`}
          >
            Other Expense
          </span>
          {totalAmount > 0 && (
            <span className="text-[10px] font-mono tabular-nums font-semibold text-[var(--text-secondary)] whitespace-nowrap">
              ৳{totalAmount.toLocaleString()}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => handleAddRow('gift_wrapping')}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[10px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-3 h-3" />
          <span>Add</span>
        </button>
      </div>

      {error && (
        <div className="text-[11px] font-medium text-[var(--status-red)]">
          {error}
        </div>
      )}

      {expenses.length > 0 && (
        <div className="space-y-1.5">
          {expenses.map((row, idx) => (
            <div
              key={row.id || idx}
              className="flex items-center gap-1.5"
            >
              <select
                value={row.preset_type}
                onChange={(e) =>
                  handlePresetChange(idx, e.target.value as ExtraExpensePreset)
                }
                className={`px-2 py-0 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium ${
                  compact ? 'h-[32px] text-[11px]' : 'h-[36px] text-xs'
                } ${row.preset_type === 'custom' ? 'w-32 shrink-0' : 'flex-1 min-w-0'}`}
              >
                {EXTRA_EXPENSE_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>

              {row.preset_type === 'custom' && (
                <input
                  type="text"
                  value={row.label}
                  onChange={(e) => handleUpdateRow(idx, { label: e.target.value })}
                  placeholder="Label"
                  className={`flex-1 min-w-0 px-2 py-0 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] ${
                    compact ? 'h-[32px] text-[11px]' : 'h-[36px] text-xs'
                  }`}
                />
              )}

              <div className="relative w-24 shrink-0">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-[var(--text-secondary)]">
                  ৳
                </span>
                <input
                  type="number"
                  min="0"
                  value={row.customer_fee}
                  onChange={(e) =>
                    handleUpdateRow(idx, {
                      customer_fee: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  placeholder="0"
                  className={`w-full pl-5 pr-2 py-0 rounded-md border border-[var(--border)] bg-[var(--surface)] font-mono tabular-nums font-semibold text-[var(--text)] text-right ${
                    compact ? 'h-[32px] text-[11px]' : 'h-[36px] text-xs'
                  }`}
                />
              </div>

              <button
                type="button"
                onClick={() => handleRemoveRow(idx)}
                className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--status-red)] hover:bg-[var(--surface)] cursor-pointer shrink-0"
                aria-label="Remove other expense"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
