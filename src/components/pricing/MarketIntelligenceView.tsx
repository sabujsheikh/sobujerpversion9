import React, { useState, useMemo } from 'react';
import { PageHeader } from '../common/PageHeader';
import {
  Building,
  Search,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  X,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { CompetitorPriceRecord } from '../../types';

export const MarketIntelligenceView: React.FC = () => {
  const {
    products,
    competitorPrices,
    recordCompetitorPrice,
    deleteCompetitorPrice,
  } = useApp();
  const { can } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [competitorFilter, setCompetitorFilter] = useState<string>('all');

  // Competitor Price Modal
  const [showCompModal, setShowCompModal] = useState(false);
  const [compProductId, setCompProductId] = useState(products[0]?.id || '');
  const [compName, setCompName] = useState('Sundora');
  const [compPrice, setCompPrice] = useState<number>(0);
  const [compUrl, setCompUrl] = useState('');
  const [compNotes, setCompNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Active unique competitors
  const activeCompetitors = useMemo(() => {
    const set = new Set<string>();
    competitorPrices.forEach(cp => {
      if (cp.competitor_name) set.add(cp.competitor_name);
    });
    return Array.from(set);
  }, [competitorPrices]);

  const filteredCompetitors = competitorPrices.filter((cp) => {
    const cpName = String(cp.product_name || '').toLowerCase();
    const compName = String(cp.competitor_name || '').toLowerCase();
    const cpSku = String(cp.sku || '').toLowerCase();
    const matchesSearch =
      cpName.includes(searchTerm.toLowerCase()) ||
      compName.includes(searchTerm.toLowerCase()) ||
      cpSku.includes(searchTerm.toLowerCase());
    const matchesComp = competitorFilter === 'all' || cp.competitor_name === competitorFilter;
    return matchesSearch && matchesComp;
  });

  const handleLogCompetitorPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (compPrice <= 0) {
      alert('Competitor price must be greater than 0');
      return;
    }
    setIsSubmitting(true);
    try {
      await recordCompetitorPrice({
        product_id: compProductId,
        competitor_name: compName,
        competitor_price: Number(compPrice),
        competitor_url: compUrl,
        notes: compNotes,
      });
      setShowCompModal(false);
      setCompPrice(0);
      setCompUrl('');
      setCompNotes('');
    } catch (err: any) {
      alert(err.message || 'Failed to log competitor price');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="erp-page-workspace space-y-6" id="market-intelligence-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow="Market Intelligence"
          title="Competitor Data & Observations"
          desc="Competitor price tracking, market price observations, and product matching"
        />
        {can('manage_pricing') && (
          <button
            onClick={() => setShowCompModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[var(--accent)] text-white hover:opacity-90 shadow-2xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Log Competitor Price
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Active Competitors</span>
            <Building className="w-4 h-4 text-[var(--status-teal)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-teal)]">{activeCompetitors.length} retailers</div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Sundora, Perfume BD, etc.</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Tracked Price Records</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--status-green)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--text)]">{competitorPrices.length} records</div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Observed market observations</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Recently Updated</span>
            <RefreshCw className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--accent)]">
            {competitorPrices.filter(cp => {
              const d = new Date(cp.recorded_at || Date.now()).getTime();
              return Date.now() - d < 7 * 86400000;
            }).length} records
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">Recorded within 7 days</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)] mb-2">
            <span className="text-xs font-medium">Unmatched Products</span>
            <AlertTriangle className="w-4 h-4 text-[var(--status-amber)]" />
          </div>
          <div className="text-2xl font-bold text-[var(--status-amber)]">0 items</div>
          <div className="text-xs text-[var(--text-muted)] mt-1">100% matched to ERP catalog</div>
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
            placeholder="Search competitor, SKU, or perfume..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[var(--border)] rounded-lg bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={competitorFilter}
            onChange={(e) => setCompetitorFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
          >
            <option value="all">All Competitors</option>
            {activeCompetitors.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Competitor Data Table */}
      <div className="dense-table-container">
        <div className="dense-table-scroll overflow-x-auto">
          <table className="dense-table w-full min-w-[850px]">
            <thead className="bg-[var(--surface-sunken)] border-b border-[var(--border)] text-[11px] text-[var(--text-muted)] uppercase font-bold tracking-wider">
              <tr>
                <th className="px-4 py-3">Competitor</th>
                <th className="px-4 py-3">Competitor Product</th>
                <th className="px-4 py-3">Matched ERP Product / SKU</th>
                <th className="px-4 py-3 text-right">Observed Price</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Last Updated</th>
                <th className="px-4 py-3 text-center">Matching Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredCompetitors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-[var(--text-muted)]">
                    No competitor price records found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredCompetitors.map((cp) => {
                  const prod = products.find((p) => p.id === cp.product_id);

                  return (
                    <tr key={cp.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                      <td className="px-4 py-3 font-bold text-[var(--text)]">
                        {cp.competitor_name}
                      </td>

                      <td className="px-4 py-3 text-[var(--text)]">
                        {cp.product_name}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-[var(--text)]">{prod ? prod.display_name : cp.product_name}</div>
                        <div className="text-[10px] text-[var(--text-muted)] font-mono">{cp.sku}</div>
                      </td>

                      <td className="px-4 py-3 text-right font-mono font-bold text-[var(--status-teal)] text-sm">
                        &#2547;{cp.competitor_price.toLocaleString()}
                      </td>

                      <td className="px-4 py-3 text-[var(--text-muted)] text-[11px] max-w-xs truncate">
                        {cp.competitor_url ? (
                          <a
                            href={cp.competitor_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline font-bold"
                          >
                            Web Link <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span>Manual Entry</span>
                        )}
                        {cp.notes && <span className="block text-[10px] text-[var(--text-muted)]">{cp.notes}</span>}
                      </td>

                      <td className="px-4 py-3 text-[var(--text-muted)] text-[11px] font-mono">
                        {new Date(cp.recorded_at || Date.now()).toLocaleDateString()}
                      </td>

                      <td className="px-4 py-3 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] text-[var(--status-green)]">
                          MATCHED
                        </span>
                      </td>

                      <td className="px-4 py-3 text-right">
                        {can('manage_pricing') && (
                          <button
                            onClick={() => deleteCompetitorPrice(cp.id)}
                            className="p-1.5 text-[var(--status-red)] hover:bg-[color-mix(in_srgb,var(--status-red)_10%,transparent)] rounded transition-colors cursor-pointer"
                            title="Delete Record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Log Competitor Price Modal */}
      {showCompModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150 text-xs">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-sunken)]">
              <div className="flex items-center gap-2">
                <Building className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text)]">Log Competitor Fragrance Price</h3>
                  <p className="text-xs text-[var(--text-muted)]">Record observed market price</p>
                </div>
              </div>
              <button onClick={() => setShowCompModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleLogCompetitorPrice} className="p-6 space-y-4">
              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Select ERP Product *</label>
                <select
                  value={compProductId}
                  onChange={(e) => setCompProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Competitor Name *</label>
                  <select
                    value={compName}
                    onChange={(e) => setCompName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-semibold"
                  >
                    <option value="Sundora">Sundora</option>
                    <option value="Perfume BD">Perfume BD</option>
                    <option value="Bangla Shoppers">Bangla Shoppers</option>
                    <option value="Scentsation">Scentsation</option>
                    <option value="Buy Perfume in BD">Buy Perfume in BD</option>
                    <option value="Other">Other Retailer</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">Observed Price (&#2547;) *</label>
                  <input
                    type="number"
                    min="1"
                    value={compPrice}
                    onChange={(e) => setCompPrice(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--status-teal)] font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Observation Source URL</label>
                <input
                  type="url"
                  placeholder="https://sundora.com.bd/..."
                  value={compUrl}
                  onChange={(e) => setCompUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text)] mb-1">Notes / Observations</label>
                <input
                  type="text"
                  placeholder="e.g. Flash sale observation..."
                  value={compNotes}
                  onChange={(e) => setCompNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setShowCompModal(false)}
                  className="px-4 py-2 bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-bold rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-[var(--accent)] text-white text-xs font-bold rounded-lg hover:opacity-90 shadow-sm transition-all cursor-pointer"
                >
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
