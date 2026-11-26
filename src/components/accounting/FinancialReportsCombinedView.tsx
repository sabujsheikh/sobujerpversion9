import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FinancialReportsView } from './FinancialReportsView';
import { TaxView } from './TaxView';
import { BarChart3, Receipt } from 'lucide-react';

export const FinancialReportsCombinedView: React.FC = () => {
  const { activePath } = useApp();

  const [subTab, setSubTab] = useState<'reports' | 'tax'>(() => {
    if (activePath.includes('/tax') || activePath.includes('/vat') || activePath.includes('tab=tax')) {
      return 'tax';
    }
    return 'reports';
  });

  useEffect(() => {
    if (activePath.includes('/tax') || activePath.includes('/vat') || activePath.includes('tab=tax')) {
      setSubTab('tax');
    } else if (activePath.includes('/reports') || activePath.includes('/pnl')) {
      setSubTab('reports');
    }
  }, [activePath]);

  return (
    <div className="space-y-4" id="financial-reports-combined-view">
      {/* Sub-tab Navigation */}
      <div className="inline-flex p-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-xl overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
            subTab === 'reports'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Financial Statements & Reports
        </button>
        <button
          type="button"
          onClick={() => setSubTab('tax')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
            subTab === 'tax'
              ? 'bg-[var(--card)] text-[var(--text)] shadow-xs'
              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          Tax & VAT (NBR)
        </button>
      </div>

      {/* Sub-tab View */}
      {subTab === 'reports' ? <FinancialReportsView /> : <TaxView hideNavTabs />}
    </div>
  );
};
