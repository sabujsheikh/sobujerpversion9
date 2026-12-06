import React, { useState, useMemo } from 'react';
import { PageHeader } from '../common/PageHeader';
import {
  Zap,
  Search,
  ShieldCheck,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  X,
  Building,
  Percent,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { RepricingSuggestion, PricingRule } from '../../types';

export const PricingEngineView: React.FC = () => {
  const {
    repricingSuggestions,
    pricingRules,
    pricingCampaigns,
    savePricingRule,
    applyRepricing,
  } = useApp();
  const { can } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [competitorFilter, setCompetitorFilter] = useState<'all' | 'with_comp' | 'without_comp'>('all');

  const activeRule = pricingRules[0] || {
    id: 'rule_default',
    name: 'Dynamic Market Undercut & Cost-Plus Guardrail',
    strategy: 'competitor_undercut',
    minimum_margin_percent: 20,
    target_margin_percent: 35,
    max_discount_percent: 15,
    undercut_amount: 50,
    active: true,
  };

  const [showRuleModal, setShowRuleModal] = useState(false);
  const [minMargin, setMinMargin] = useState<number>(activeRule.minimum_margin_percent);
  const [targetMargin, setTargetMargin] = useState<number>(activeRule.target_margin_percent);
  const [maxDiscount, setMaxDiscount] = useState<number>(activeRule.max_discount_percent);
  const [undercutAmount, setUndercutAmount] = useState<number>(activeRule.undercut_amount);
  const [strategy, setStrategy] = useState<any>(activeRule.strategy);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [applyingProductId, setApplyingProductId] = useState<string | null>(null);

  // Unique brands list for filter
  const brandsList = useMemo(() => {
    const set = new Set<string>();
    repricingSuggestions.forEach(s => {
      // Extract brand or use sku prefix
      if (s.sku) set.add(s.sku.slice(0, 3));
    });
    return Array.from(set);
  }, [repricingSuggestions]);

  const filteredSuggestions = repricingSuggestions.filter((s) => {
    const pName = String(s.product_name || '').toLowerCase();
    const pSku = String(s.sku || '').toLowerCase();
    const matchesSearch =
      pName.includes(searchTerm.toLowerCase()) ||
      pSku.includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' ? true : s.status === statusFilter;
    const matchesBrand = brandFilter === 'all' ? true : pSku.startsWith(brandFilter.toLowerCase());
    const matchesComp =
      competitorFilter === 'all'
        ? true
        : competitorFilter === 'with_comp'
        ? Boolean(s.lowest_competitor_price)
        : !s.lowest_competitor_price;

    return matchesSearch && matchesStatus && matchesBrand && matchesComp;
  });

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await savePricingRule({
        ...activeRule,
        strategy,
        minimum_margin_percent: Number(minMargin),
        target_margin_percent: Number(targetMargin),
        max_discount_percent: Number(maxDiscount),
        undercut_amount: Number(undercutAmount),
      });
      setShowRuleModal(false);
    } catch (err: any) {
      alert(err.message || 'Failed to save pricing rule');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyReprice = async (s: RepricingSuggestion) => {
    if (!window.confirm(`Authorize and apply new price of ৳${s.suggested_price.toLocaleString()} for ${s.product_name}?`)) {
      return;
    }
    setApplyingProductId(s.product_id);
    try {
      await applyRepricing(s.product_id, s.suggested_price, s.recommendation_reason);
    } catch (err: any) {
      alert(err.message || 'Failed to apply repricing');
    } finally {
      setApplyingProductId(null);
    }
  };

  return (
    <div className="erp-page-workspace space-y-6" id="pricing-engine-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow="Pricing Engine"
          title="Pricing Decisions & Actions"
          desc="Weighted-average landed costs, minimum price guardrails, and authorized price review"
        />
        {can('manage_pricing') && (
          <button
            onClick={() => setShowRuleModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-hover)] shadow-2xs cursor-pointer"
          >
            <Sliders className="w-4 h-4 text-[var(--accent)]" />
            Configure Margin Guardrails
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Margin Floor Guardrail</span>
            <ShieldCheck className="w-4 h-4 text-[var(--status-green)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--text)]">
            {activeRule.minimum_margin_percent}% Min Floor
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            Target: <span className="font-bold text-[var(--accent)]">{activeRule.target_margin_percent}%</span>
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Repricing Opportunities</span>
            <Zap className="w-4 h-4 text-[var(--status-amber)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-amber)]">
            {repricingSuggestions.filter((s) => s.status !== 'optimal').length} SKUs
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Requires price review / authorization</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Active Campaigns</span>
            <Percent className="w-4 h-4 text-[var(--accent-secondary)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--accent-secondary)]">
            {pricingCampaigns.filter((c) => c.active).length} active
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Promotional price modifiers</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search SKU or perfume name..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto flex-wrap">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Pricing Statuses</option>
            <option value="optimal">Optimal</option>
            <option value="overpriced">Overpriced</option>
            <option value="undervalued">Undervalued</option>
            <option value="below_floor">Below Margin Floor</option>
          </select>

          <select
            value={competitorFilter}
            onChange={(e) => setCompetitorFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Market References</option>
            <option value="with_comp">With Competitor Data</option>
            <option value="without_comp">Without Competitor Data</option>
          </select>
        </div>
      </div>

      {/* Pricing Matrix Table */}
      <div className="dense-table-container">
        <div className="dense-table-scroll overflow-x-auto">
          <table className="dense-table w-full min-w-[920px]">
            <thead className="bg-[var(--surface-sunken)] border-b border-[var(--border)] text-[11px] text-[var(--text-muted)] uppercase font-bold tracking-wider">
              <tr>
                <th className="px-4 py-3">Product / SKU</th>
                <th className="px-4 py-3 text-right">Landed Cost</th>
                <th className="px-4 py-3 text-right">Minimum Price</th>
                <th className="px-4 py-3 text-right">Current Price</th>
                <th className="px-4 py-3 text-right">Market Reference</th>
                <th className="px-4 py-3 text-right">Suggested Price</th>
                <th className="px-4 py-3 text-right">Expected Margin</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredSuggestions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs text-[var(--text-muted)]">
                    No matching products found in the pricing engine.
                  </td>
                </tr>
              ) : (
                filteredSuggestions.map((s) => (
                  <tr key={s.product_id} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[var(--text)]">{s.product_name}</div>
                      <div className="text-[10px] text-[var(--text-muted)] font-mono">{s.sku} &#8226; {s.category_name}</div>
                    </td>

                    <td className="px-4 py-3 text-right font-mono text-[var(--text-muted)]">
                      &#2547;{s.cost_price.toLocaleString()}
                    </td>

                    <td className="px-4 py-3 text-right font-mono text-[var(--status-red)] font-bold">
                      &#2547;{s.floor_price.toLocaleString()}
                    </td>

                    <td className="px-4 py-3 text-right font-mono font-black text-[var(--text)] text-sm">
                      &#2547;{s.current_price.toLocaleString()}
                    </td>

                    <td className="px-4 py-3 text-right font-mono">
                      {s.lowest_competitor_price ? (
                        <div>
                          <span className="font-bold text-[var(--status-teal)]">&#2547;{s.lowest_competitor_price.toLocaleString()}</span>
                          <span className="block text-[9px] text-[var(--text-muted)]">{s.lowest_competitor_name}</span>
                        </div>
                      ) : (
                        <span className="text-[var(--text-muted)]">&#8212;</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right font-mono font-black text-[var(--status-green)] text-sm">
                      &#2547;{s.suggested_price.toLocaleString()}
                    </td>

                    <td className="px-4 py-3 text-right font-mono">
                      <span className="font-bold text-[var(--status-green)]">
                        {s.projected_margin_percent.toFixed(1)}%
                      </span>
                    </td>

                    <td className="px-4 py-3 text-center">
                      {s.status === 'optimal' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)]">
                          OPTIMAL
                        </span>
                      ) : s.status === 'overpriced' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-amber)_10%,transparent)] text-[var(--status-amber)]">
                          OVERPRICED
                        </span>
                      ) : s.status === 'below_floor' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] text-[var(--status-red)]">
                          BELOW FLOOR
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-teal)_10%,transparent)] text-[var(--status-teal)]">
                          UNDERVALUED
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {s.current_price !== s.suggested_price && (can('manage_pricing') || can('edit_product_prices')) ? (
                        <button
                          onClick={() => handleApplyReprice(s)}
                          disabled={applyingProductId === s.product_id}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[var(--accent)] text-white text-xs font-bold rounded-lg hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 shadow-2xs"
                        >
                          <Zap className="w-3 h-3" />
                          {applyingProductId === s.product_id ? 'Authorizing...' : 'Authorize Change'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)] font-semibold">Authorized</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Configure Margin Rules Modal */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150 text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Configure Margin & Repricing Rules</h3>
                  <p className="text-xs text-[var(--text-muted)]">Automated guardrails protecting business profitability</p>
                </div>
              </div>
              <button onClick={() => setShowRuleModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-6 space-y-4">
              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Repricing Strategy</label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                >
                  <option value="competitor_undercut">Competitor Undercut</option>
                  <option value="market_match">Market Average Match</option>
                  <option value="cost_plus">Cost-Plus Margin Target</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Minimum Margin Floor (%)</label>
                  <input
                    type="number"
                    min="5"
                    max="50"
                    value={minMargin}
                    onChange={(e) => setMinMargin(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--status-red)] font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Target Margin (%)</label>
                  <input
                    type="number"
                    min="10"
                    max="80"
                    value={targetMargin}
                    onChange={(e) => setTargetMargin(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--status-green)] font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowRuleModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-[var(--accent)] text-white text-xs font-bold rounded-lg hover:opacity-90 shadow-sm transition-all cursor-pointer"
                >
                  Save Rules
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
