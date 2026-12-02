import React, { useMemo, useRef, useState } from 'react';
import { Gift, Plus, Search, AlertCircle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { OFFICIAL_TESTERS, TesterItem } from '../../lib/testerTypes';

export const DEFAULT_MAX_TESTERS_PER_ORDER = 5;

export interface SelectedTester {
  product_id: string;
  product_name: string;
  sku?: string;
  barcode?: string;
  quantity: number;
  notes?: string;
}

export function getTotalTesterQty(testers: SelectedTester[]): number {
  return testers.reduce((sum, t) => sum + Math.max(0, Number(t.quantity) || 0), 0);
}

export interface TesterTriggerButtonProps {
  onClick: () => void;
  testerCount?: number;
  maxTesters?: number;
  className?: string;
  title?: string;
}

export const TesterTriggerButton: React.FC<TesterTriggerButtonProps> = ({
  onClick,
  testerCount = 0,
  maxTesters = DEFAULT_MAX_TESTERS_PER_ORDER,
  className = '',
  title = 'Add free tester / sample vial',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] cursor-pointer transition-colors ${className}`}
      title={title}
    >
      <Plus className="w-3 h-3 text-[var(--accent)]" />
      <span>Tester</span>
      {testerCount > 0 && (
        <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[9px] font-mono bg-[color-mix(in_srgb,var(--status-green)_15%,var(--surface))] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)]">
          {testerCount}/{maxTesters}
        </span>
      )}
    </button>
  );
};

export interface TesterPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTesters: SelectedTester[];
  onChange: (next: SelectedTester[]) => void;
  maxTesters?: number;
}

export const TesterPickerModal: React.FC<TesterPickerModalProps> = ({
  isOpen,
  onClose,
  selectedTesters,
  onChange,
  maxTesters = DEFAULT_MAX_TESTERS_PER_ORDER,
}) => {
  const [testerSearch, setTesterSearch] = useState<string>('');
  const [limitError, setLimitError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totalSelected = useMemo(() => getTotalTesterQty(selectedTesters), [selectedTesters]);
  const remainingQuota = Math.max(0, maxTesters - totalSelected);

  const matchingTesterProducts = useMemo(() => {
    const query = testerSearch.trim().toLowerCase();
    if (!query) return OFFICIAL_TESTERS;

    return OFFICIAL_TESTERS.filter(t => {
      const name = t.name.toLowerCase();
      const sku = (t.sku || '').toLowerCase();
      const brand = (t.brand || '').toLowerCase();
      const id = (t.id || '').toLowerCase();
      return name.includes(query) || sku.includes(query) || brand.includes(query) || id === query;
    });
  }, [testerSearch]);

  const handleClose = () => {
    setTesterSearch('');
    setLimitError(null);
    onClose();
  };

  const handleAddTester = (tester: TesterItem) => {
    if (totalSelected + 1 > maxTesters) {
      setLimitError(`Maximum ${maxTesters} free testers allowed per order.`);
      return;
    }

    const existingIdx = selectedTesters.findIndex(
      t => t.product_id === tester.id || t.product_name === tester.name
    );
    if (existingIdx >= 0) {
      onChange(
        selectedTesters.map((t, idx) =>
          idx === existingIdx ? { ...t, quantity: t.quantity + 1 } : t
        )
      );
    } else {
      onChange([
        ...selectedTesters,
        {
          product_id: tester.id,
          product_name: tester.name,
          sku: tester.sku,
          quantity: 1,
        },
      ]);
    }
    setTesterSearch('');
    setLimitError(null);
    onClose();
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && matchingTesterProducts.length === 1) {
      e.preventDefault();
      handleAddTester(matchingTesterProducts[0]);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-2">
          <Gift className="w-4 h-4 text-[var(--status-green)]" />
          <span>Add Free Tester / Sample</span>
        </div>
      }
      subtitle={`Search and select fragrance for complimentary sample vial (৳0 — max ${maxTesters} per order)`}
      size="md"
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]">
          <span className="text-[var(--text-secondary)]">Order tester allowance</span>
          <span
            className={`font-mono font-bold ${
              remainingQuota === 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
            }`}
          >
            {totalSelected} / {maxTesters} selected
          </span>
        </div>

        {limitError && (
          <div className="p-2 rounded-lg bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-red)_30%,transparent)] text-[var(--status-red)] text-xs flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{limitError}</span>
          </div>
        )}

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={testerSearch}
            onChange={e => {
              setTesterSearch(e.target.value);
              setLimitError(null);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search tester by fragrance name, brand, SKU or barcode..."
            className="w-full h-[44px] sm:h-10 pl-9 pr-3 text-sm sm:text-xs bg-[var(--surface)] border border-[var(--border)] rounded-lg text-[var(--text)] placeholder:text-[var(--text-secondary)] focus:outline-hidden focus:ring-1 focus:ring-[var(--accent)]"
            autoFocus
          />
        </div>

        <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg bg-[var(--surface)]">
          {matchingTesterProducts.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--text-secondary)]">
              {testerSearch.trim()
                ? `No products found matching "${testerSearch}"`
                : 'No fragrances available in catalog.'}
            </div>
          ) : (
            matchingTesterProducts.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleAddTester(t)}
                disabled={totalSelected >= maxTesters}
                className="w-full min-h-[48px] text-left p-2.5 hover:bg-[var(--surface-hover)] flex items-center justify-between text-xs cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="min-w-0 pr-3">
                  <div className="font-bold text-[var(--text)] truncate">{t.name}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 mt-0.5 tabular-nums">
                    {t.sku && <span>SKU: {t.sku}</span>}
                    {t.brand && <span>· Brand: {t.brand}</span>}
                  </div>
                </div>
                <span className="shrink-0 px-2.5 py-1.5 text-[11px] font-bold rounded bg-[color-mix(in_srgb,var(--status-green)_15%,var(--surface))] text-[var(--status-green)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)]">
                  + Add Tester
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] text-[var(--text-secondary)] pt-1">
          <span>Free tester vials have ৳0 selling price and do not affect stock or order total</span>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
};
