import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PackageCheck, ShoppingCart, Boxes, ArrowRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, parseJsonResponse } from '../../lib/fetchAuth';
import type {
  OwnerDashboardOverviewResponse,
  OwnerDashboardPreset,
  OwnerDashboardTrendPoint,
} from '../../types';

// ============================================================================
// FORMATTING HELPERS (BDT ৳, en-IN Lakh/Crore grouping, unslashed zero)
// ============================================================================

function formatBdt(amount: number | null | undefined): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '৳0';
  const rounded = Math.round(num);
  if (rounded < 0) {
    return `-৳${Math.abs(rounded).toLocaleString('en-IN')}`;
  }
  return `৳${rounded.toLocaleString('en-IN')}`;
}

function formatCompactBdt(amount: number | null | undefined): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '৳0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 10_000_000) {
    return `${sign}৳${(abs / 10_000_000).toFixed(2).replace(/\.00$/, '')}Cr`;
  }
  if (abs >= 100_000) {
    return `${sign}৳${(abs / 100_000).toFixed(2).replace(/\.00$/, '')}L`;
  }
  if (abs >= 1_000) {
    return `${sign}৳${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sign}৳${Math.round(abs).toLocaleString('en-IN')}`;
}

function formatSignedBdtAdjustment(vatTaxAndAdjustments: number): string {
  // Convention in server/db.ts: positive = additional fee/VAT deducted from Mirage; negative = credit in Mirage's favor
  const val = Math.round(vatTaxAndAdjustments || 0);
  if (val === 0) return '৳0';
  if (val > 0) return `−${formatBdt(val)} (deduction)`;
  return `+${formatBdt(Math.abs(val))} (credit)`;
}

function formatDeltaPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'No prior baseline';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function getDeltaPillClass(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'p-gray';
  if (pct > 0) return 'p-green';
  if (pct < 0) return 'p-red';
  return 'p-gray';
}

function formatPct(pct: number): string {
  if (!Number.isFinite(pct)) return '0%';
  return `${Math.round(pct)}%`;
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
  pct?: number;
  amountText?: string;
}

function buildConicGradient(slices: DonutSlice[]): string {
  const positiveSlices = slices.filter((s) => s.value > 0);
  const total = positiveSlices.reduce((acc, s) => acc + s.value, 0);
  if (total <= 0) {
    return 'conic-gradient(#edf1f5 0% 100%)';
  }
  let cursor = 0;
  const stops: string[] = [];
  positiveSlices.forEach((s, idx) => {
    const start = cursor;
    const share = (s.value / total) * 100;
    const end = idx === positiveSlices.length - 1 ? 100 : Math.min(100, start + share);
    stops.push(`${s.color} ${start.toFixed(2)}% ${end.toFixed(2)}%`);
    cursor = end;
  });
  return `conic-gradient(${stops.join(', ')})`;
}

// ============================================================================
// INTERACTIVE V3 TREND CHART (Net Sales vs Gross Profit)
// ============================================================================

const V3SalesProfitTrendChart: React.FC<{ points: OwnerDashboardTrendPoint[] }> = ({ points }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const safePoints = useMemo<OwnerDashboardTrendPoint[]>(() => {
    if (points.length >= 2) return points;
    if (points.length === 1) {
      return [
        { ...points[0] },
        { ...points[0], label: points[0].label },
      ];
    }
    return [
      { label: 'Start', start_date: '', end_date: '', net_sales: 0, gross_profit: 0, retail_sales: 0, wholesale_sales: 0, orders_count: 0 },
      { label: 'End', start_date: '', end_date: '', net_sales: 0, gross_profit: 0, retail_sales: 0, wholesale_sales: 0, orders_count: 0 },
    ];
  }, [points]);

  const w = 700;
  const h = 230;
  const pad = { l: 54, r: 14, t: 22, b: 32 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;

  const maxVal = useMemo(() => {
    const peak = safePoints.reduce(
      (acc, p) => Math.max(acc, p.net_sales, p.gross_profit),
      0
    );
    if (peak <= 0) return 10000;
    const raw = peak * 1.15;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = mag / 2;
    return Math.ceil(raw / step) * step;
  }, [safePoints]);

  const getX = (idx: number) =>
    pad.l + (iw * idx) / Math.max(1, safePoints.length - 1);
  const getY = (val: number) => {
    const clamped = Math.max(0, Math.min(maxVal, val));
    return pad.t + ih - (clamped / (maxVal || 1)) * ih;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const val = maxVal * (1 - ratio);
    const y = pad.t + ih * ratio;
    return { y, label: formatCompactBdt(val) };
  });

  const lineSales = safePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${getX(idx).toFixed(1)} ${getY(pt.net_sales).toFixed(1)}`)
    .join(' ');
  const lineProfit = safePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${getX(idx).toFixed(1)} ${getY(pt.gross_profit).toFixed(1)}`)
    .join(' ');
  const areaSales = `${lineSales} L${getX(safePoints.length - 1).toFixed(1)} ${(pad.t + ih).toFixed(1)} L${getX(0).toFixed(1)} ${(pad.t + ih).toFixed(1)} Z`;

  const xLabelStep = safePoints.length <= 7 ? 1 : Math.max(1, Math.ceil((safePoints.length - 1) / 5));

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * w;
    const ratio = Math.max(0, Math.min(1, (svgX - pad.l) / iw));
    const idx = Math.round(ratio * (safePoints.length - 1));
    setHoverIdx(idx);
  };

  const hovered = hoverIdx !== null ? safePoints[hoverIdx] : null;

  return (
    <div
      ref={wrapRef}
      className="v3-chartwrap"
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setHoverIdx(null)}
      style={{ cursor: 'crosshair' }}
    >
      <svg className="v3-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Net sales vs gross profit trend">
        <g className="v3-gridline">
          {yTicks.map((tick, i) => (
            <line key={i} x1={pad.l} y1={tick.y} x2={w - pad.r} y2={tick.y} />
          ))}
        </g>
        <g className="v3-axis">
          {yTicks.map((tick, i) => (
            <text key={i} x={pad.l - 8} y={tick.y + 3} textAnchor="end">
              {tick.label}
            </text>
          ))}
          {safePoints.map((pt, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === safePoints.length - 1;
            const show = isFirst || isLast || (idx % xLabelStep === 0 && safePoints.length - 1 - idx >= Math.ceil(xLabelStep / 2));
            if (!show) return null;
            return (
              <text
                key={idx}
                x={getX(idx)}
                y={h - 10}
                textAnchor={isFirst ? 'start' : isLast ? 'end' : 'middle'}
              >
                {pt.label}
              </text>
            );
          })}
        </g>

        <path d={areaSales} fill="#386db4" opacity="0.06" />
        <path d={lineSales} className="v3-linea" />
        <path d={lineProfit} className="v3-lineb" />

        {hoverIdx !== null && hovered && (
          <g>
            <line
              x1={getX(hoverIdx)}
              y1={pad.t}
              x2={getX(hoverIdx)}
              y2={pad.t + ih}
              stroke="#8a98a9"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle cx={getX(hoverIdx)} cy={getY(hovered.net_sales)} r="4" fill="#ffffff" stroke="#386db4" strokeWidth="2.5" />
            <circle cx={getX(hoverIdx)} cy={getY(hovered.gross_profit)} r="3.5" fill="#ffffff" stroke="#16877c" strokeWidth="2.2" />
          </g>
        )}
      </svg>

      {hoverIdx !== null && hovered && (
        <div
          className="v3-chart-tip v3-num"
          style={{
            left: `${Math.max(14, Math.min(86, (getX(hoverIdx) / w) * 100))}%`,
            top: `${Math.max(18, Math.min(72, (getY(hovered.net_sales) / h) * 100))}%`,
          }}
        >
          <div style={{ fontWeight: 700, borderBottom: '1px solid rgba(255,255,255,0.16)', paddingBottom: 3, marginBottom: 4 }}>
            {hovered.label} {hovered.orders_count ? `· ${hovered.orders_count} orders` : ''}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: '#dbe5ef' }}>Net sales</span>
            <strong>{formatBdt(hovered.net_sales)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 2 }}>
            <span style={{ color: '#a7e8df' }}>Gross profit</span>
            <strong>{formatBdt(hovered.gross_profit)}</strong>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// NON-FINANCIAL ROLE WORKSPACE FALLBACK (Packing / Sales / Inventory)
// ============================================================================

const OperationalRoleDashboard: React.FC = () => {
  const { orders, products, setActivePath } = useApp();
  const { currentUser, can } = useAuth();

  const pendingPackCount = useMemo(
    () => orders.filter((o) => o.status === 'confirmed').length,
    [orders]
  );
  const packedCount = useMemo(
    () => orders.filter((o) => o.status === 'packed').length,
    [orders]
  );
  const lowStockCount = useMemo(
    () => products.filter((p) => (p.stock_available || 0) <= (p.low_stock_threshold || 3)).length,
    [products]
  );

  const actions = [
    can('pack_orders') || can('dispatch_orders')
      ? { label: 'Open Packing Station', desc: `${pendingPackCount} orders awaiting verification & packing`, path: '/packing', icon: PackageCheck }
      : null,
    can('create_edit_orders')
      ? { label: 'Walk-in POS Sale', desc: 'Create a showroom order with live stock check', path: '/orders/walk-in', icon: ShoppingCart }
      : null,
    can('view_sales_orders')
      ? { label: 'All Orders Queue', desc: `${packedCount} packed parcels ready for courier handoff`, path: '/orders', icon: ShoppingCart }
      : null,
    can('view_inventory_stock')
      ? { label: 'Stock Report', desc: `${lowStockCount} SKUs at or below threshold`, path: '/inventory/stock-report', icon: Boxes }
      : null,
  ].filter(Boolean) as Array<{ label: string; desc: string; path: string; icon: React.ComponentType<any> }>;

  return (
    <div className="v3-owner-dash" data-testid="operational-role-dashboard">
      <header className="v3-topbar">
        <div>
          <h1>Operations Workspace</h1>
          <div className="v3-subtitle">
            Signed in as {currentUser?.name || 'Staff'} · Role-scoped operational queue (financial statements restricted)
          </div>
        </div>
      </header>

      <section className="v3-grid v3-threecol">
        {(can('pack_orders') || can('dispatch_orders') || can('view_sales_orders')) && (
          <>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Orders awaiting packing</div>
              <div className="v3-kvalue">{pendingPackCount}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-amber">Queue</span> Verify items by barcode before sealing
              </div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Packed & ready</div>
              <div className="v3-kvalue">{packedCount}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-blue">Dispatch</span> Awaiting courier or local handoff
              </div>
            </article>
          </>
        )}
        {can('view_inventory_stock') && (
          <article className="v3-card v3-kpi">
            <div className="v3-klabel">Low stock SKUs</div>
            <div className="v3-kvalue">{lowStockCount}</div>
            <div className="v3-kfoot">
              <span className="v3-pill p-gray">Live stock</span> Available quantity at or below reorder level
            </div>
          </article>
        )}
      </section>

      <div className="v3-sectionhead">
        <div>
          <h2>Quick workspace actions</h2>
          <p>Direct shortcuts to the operational modules authorized for your role.</p>
        </div>
      </div>
      <section className="v3-alertgrid">
        {actions.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.path}
              type="button"
              onClick={() => setActivePath(act.path)}
              className="v3-alert blue"
            >
              <div className="v3-alerttitle" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon className="w-3.5 h-3.5" />
                <span>{act.label}</span>
              </div>
              <div className="v3-alertdesc">{act.desc}</div>
              <div className="v3-alertmeta" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span>Open module</span>
                <ArrowRight className="w-3 h-3" />
              </div>
            </button>
          );
        })}
      </section>
    </div>
  );
};

// ============================================================================
// MAIN OWNER OVERVIEW V3 DASHBOARD
// ============================================================================

const PRESET_OPTIONS: Array<{ key: OwnerDashboardPreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: 'mtd', label: 'Month to Date' },
  { key: '12m', label: '12 Months' },
  { key: 'custom', label: 'Custom Range' },
];

export const DashboardView: React.FC = () => {
  const { setActivePath } = useApp();
  const { currentUser, can } = useAuth();

  const canViewOwnerOverview = Boolean(
    currentUser &&
      (currentUser.tier === 1 ||
        can('view_full_accounting_pnl') ||
        can('manage_accounting') ||
        can('view_reports'))
  );

  const [preset, setPreset] = useState<OwnerDashboardPreset>('30d');
  const [appliedCustomStart, setAppliedCustomStart] = useState<string>('');
  const [appliedCustomEnd, setAppliedCustomEnd] = useState<string>('');
  const [customPickerOpen, setCustomPickerOpen] = useState<boolean>(false);
  const [draftStartDate, setDraftStartDate] = useState<string>('');
  const [draftEndDate, setDraftEndDate] = useState<string>('');
  const [customValidationError, setCustomValidationError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OwnerDashboardOverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const pickerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (pickerContainerRef.current && !pickerContainerRef.current.contains(e.target as Node)) {
        setCustomPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  const fetchOverview = useCallback(
    async (
      targetPreset: OwnerDashboardPreset,
      customStart?: string,
      customEnd?: string
    ) => {
      if (!canViewOwnerOverview) return;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('preset', targetPreset);
        if (targetPreset === 'custom' && customStart && customEnd) {
          params.set('start_date', customStart);
          params.set('end_date', customEnd);
        }
        const res = await apiFetch(`/api/dashboard/owner-overview?${params.toString()}`);
        const data = await parseJsonResponse<OwnerDashboardOverviewResponse>(
          res,
          'Failed to load Owner Overview'
        );
        setOverview(data);
      } catch (err: any) {
        setError(err?.message || 'Unable to load Owner Overview data.');
      } finally {
        setLoading(false);
      }
    },
    [canViewOwnerOverview]
  );

  useEffect(() => {
    if (!canViewOwnerOverview) return;
    if (preset === 'custom') {
      if (appliedCustomStart && appliedCustomEnd) {
        fetchOverview('custom', appliedCustomStart, appliedCustomEnd);
      }
    } else {
      fetchOverview(preset);
    }
  }, [canViewOwnerOverview, preset, appliedCustomStart, appliedCustomEnd, fetchOverview]);

  if (!canViewOwnerOverview) {
    return <OperationalRoleDashboard />;
  }

  const handleSelectPreset = (nextKey: OwnerDashboardPreset) => {
    if (nextKey === 'custom') {
      const fallbackStart =
        appliedCustomStart || overview?.period.start_date || new Date().toISOString().slice(0, 10);
      const fallbackEnd =
        appliedCustomEnd || overview?.period.end_date || new Date().toISOString().slice(0, 10);
      setDraftStartDate(fallbackStart);
      setDraftEndDate(fallbackEnd);
      setCustomValidationError(null);
      setCustomPickerOpen((prev) => !prev);
      return;
    }
    setCustomPickerOpen(false);
    setPreset(nextKey);
  };

  const handleApplyCustomRange = () => {
    if (!draftStartDate || !draftEndDate) {
      setCustomValidationError('Select both Start Date and End Date.');
      return;
    }
    if (draftStartDate > draftEndDate) {
      setCustomValidationError('Start Date must be on or before End Date.');
      return;
    }
    if (overview?.period.earliest_record_date && draftEndDate < overview.period.earliest_record_date) {
      setCustomValidationError(
        `No historical records exist before ${overview.period.earliest_record_date}.`
      );
      return;
    }
    setCustomValidationError(null);
    setAppliedCustomStart(draftStartDate);
    setAppliedCustomEnd(draftEndDate);
    setPreset('custom');
    setCustomPickerOpen(false);
  };

  const handleCancelCustomRange = () => {
    setCustomValidationError(null);
    setCustomPickerOpen(false);
  };

  const handleRefresh = () => {
    if (preset === 'custom' && appliedCustomStart && appliedCustomEnd) {
      fetchOverview('custom', appliedCustomStart, appliedCustomEnd);
    } else {
      fetchOverview(preset);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Donut slice preparations (computed safely even during initial load)
  const segmentSlices: DonutSlice[] = overview
    ? [
        {
          label: 'Retail',
          value: overview.sales_performance.segment_mix.retail_sales,
          pct: overview.sales_performance.segment_mix.retail_pct,
          color: '#386db4',
          amountText: formatCompactBdt(overview.sales_performance.segment_mix.retail_sales),
        },
        {
          label: 'Wholesale',
          value: overview.sales_performance.segment_mix.wholesale_sales,
          pct: overview.sales_performance.segment_mix.wholesale_pct,
          color: '#16877c',
          amountText: formatCompactBdt(overview.sales_performance.segment_mix.wholesale_sales),
        },
      ]
    : [];

  // STRICT RESTRICTION: Walk-in / POS and Messenger ONLY
  const channelSlices: DonutSlice[] = overview
    ? [
        {
          label: 'Walk-in / POS',
          value: overview.sales_performance.channel_mix.walk_in_orders,
          pct: overview.sales_performance.channel_mix.walk_in_pct,
          color: '#386db4',
          amountText: String(overview.sales_performance.channel_mix.walk_in_orders),
        },
        {
          label: 'Messenger',
          value: overview.sales_performance.channel_mix.messenger_orders,
          pct: overview.sales_performance.channel_mix.messenger_pct,
          color: '#c18b34',
          amountText: String(overview.sales_performance.channel_mix.messenger_orders),
        },
      ]
    : [];

  const paymentSlices: DonutSlice[] = overview
    ? [
        {
          label: 'Cash',
          value: overview.sales_performance.payment_method_mix.cash,
          pct: overview.sales_performance.payment_method_mix.cash_pct,
          color: '#386db4',
        },
        {
          label: 'bKash',
          value: overview.sales_performance.payment_method_mix.bkash,
          pct: overview.sales_performance.payment_method_mix.bkash_pct,
          color: '#16877c',
        },
        {
          label: 'Bank',
          value: overview.sales_performance.payment_method_mix.bank,
          pct: overview.sales_performance.payment_method_mix.bank_pct,
          color: '#c18b34',
        },
        {
          label: 'Nagad',
          value: overview.sales_performance.payment_method_mix.nagad,
          pct: overview.sales_performance.payment_method_mix.nagad_pct,
          color: '#7866b2',
        },
        {
          label: 'Other',
          value: overview.sales_performance.payment_method_mix.other,
          pct: overview.sales_performance.payment_method_mix.other_pct,
          color: '#9aa7b6',
        },
      ]
    : [];

  const concentrationPalette = ['#386db4', '#16877c', '#c18b34', '#7866b2'];
  const wholesaleConcentrationSlices: DonutSlice[] = overview
    ? [
        ...overview.wholesale.customer_concentration.top_accounts.map((acc, idx) => ({
          label: acc.name,
          value: acc.sales,
          pct: acc.pct,
          color: concentrationPalette[idx % concentrationPalette.length],
        })),
        ...(overview.wholesale.customer_concentration.others_sales > 0
          ? [
              {
                label: 'Other accounts',
                value: overview.wholesale.customer_concentration.others_sales,
                pct: overview.wholesale.customer_concentration.others_pct,
                color: '#a7b3c1',
              },
            ]
          : []),
      ]
    : [];

  const arAgingSlices: DonutSlice[] = overview
    ? (() => {
        const total = Math.max(0.01, overview.customer_credit.total_due);
        const list: DonutSlice[] = [
          {
            label: 'Current / not due',
            value: overview.customer_credit.aging.current_not_due,
            pct: Math.round((overview.customer_credit.aging.current_not_due / total) * 100),
            color: '#16877c',
          },
          {
            label: '1–30 days overdue',
            value: overview.customer_credit.aging.overdue_1_30,
            pct: Math.round((overview.customer_credit.aging.overdue_1_30 / total) * 100),
            color: '#386db4',
          },
          {
            label: '31–60 days',
            value: overview.customer_credit.aging.overdue_31_60,
            pct: Math.round((overview.customer_credit.aging.overdue_31_60 / total) * 100),
            color: '#c18b34',
          },
          {
            label: 'Over 60 days',
            value: overview.customer_credit.aging.overdue_over_60,
            pct: Math.round((overview.customer_credit.aging.overdue_over_60 / total) * 100),
            color: '#bc514b',
          },
        ];
        if (overview.customer_credit.aging.unscheduled_no_due_date > 0) {
          list.push({
            label: 'Unscheduled (no due date)',
            value: overview.customer_credit.aging.unscheduled_no_due_date,
            pct: Math.round((overview.customer_credit.aging.unscheduled_no_due_date / total) * 100),
            color: '#8a98a9',
          });
        }
        return list;
      })()
    : [];

  const apAgingSlices: DonutSlice[] = overview
    ? (() => {
        const total = Math.max(0.01, overview.purchasing_payables.total_payable);
        const list: DonutSlice[] = [
          {
            label: 'Not yet due',
            value: overview.purchasing_payables.aging.not_yet_due,
            pct: Math.round((overview.purchasing_payables.aging.not_yet_due / total) * 100),
            color: '#16877c',
          },
          {
            label: '1–30 days overdue',
            value: overview.purchasing_payables.aging.overdue_1_30,
            pct: Math.round((overview.purchasing_payables.aging.overdue_1_30 / total) * 100),
            color: '#386db4',
          },
          {
            label: '31–60 days',
            value: overview.purchasing_payables.aging.overdue_31_60,
            pct: Math.round((overview.purchasing_payables.aging.overdue_31_60 / total) * 100),
            color: '#c18b34',
          },
          {
            label: 'Over 60 days',
            value: overview.purchasing_payables.aging.overdue_over_60,
            pct: Math.round((overview.purchasing_payables.aging.overdue_over_60 / total) * 100),
            color: '#bc514b',
          },
        ];
        if (overview.purchasing_payables.aging.unscheduled_no_due_date > 0) {
          list.push({
            label: 'Unscheduled (no due date)',
            value: overview.purchasing_payables.aging.unscheduled_no_due_date,
            pct: Math.round((overview.purchasing_payables.aging.unscheduled_no_due_date / total) * 100),
            color: '#8a98a9',
          });
        }
        return list;
      })()
    : [];

  const inventoryHealthSlices: DonutSlice[] = overview
    ? (() => {
        const total = Math.max(1, overview.inventory_health.total_skus);
        return [
          {
            label: 'Healthy',
            value: overview.inventory_health.healthy_count,
            pct: Math.round((overview.inventory_health.healthy_count / total) * 100),
            color: '#16877c',
          },
          {
            label: 'Low stock',
            value: overview.inventory_health.low_stock_count,
            pct: Math.round((overview.inventory_health.low_stock_count / total) * 100),
            color: '#c18b34',
          },
          {
            label: 'Out of stock',
            value: overview.inventory_health.out_of_stock_count,
            pct: Math.round((overview.inventory_health.out_of_stock_count / total) * 100),
            color: '#bc514b',
          },
          {
            label: 'Inactive',
            value: overview.inventory_health.inactive_count,
            pct: Math.round((overview.inventory_health.inactive_count / total) * 100),
            color: '#9aa7b6',
          },
        ];
      })()
    : [];

  const courierStatusSlices: DonutSlice[] = overview
    ? [
        {
          label: 'Matched',
          value: overview.courier_control.status_mix.matched_amount,
          pct: overview.courier_control.status_mix.matched_pct,
          color: '#16877c',
        },
        {
          label: 'Pending payout',
          value: overview.courier_control.status_mix.pending_payout_amount,
          pct: overview.courier_control.status_mix.pending_payout_pct,
          color: '#c18b34',
        },
        {
          label: 'Mismatch',
          value: overview.courier_control.status_mix.mismatch_amount,
          pct: overview.courier_control.status_mix.mismatch_pct,
          color: '#bc514b',
        },
        {
          label: 'Unconfirmed charge',
          value: overview.courier_control.status_mix.unconfirmed_charge_amount,
          pct: overview.courier_control.status_mix.unconfirmed_charge_pct,
          color: '#9aa7b6',
        },
      ]
    : [];

  const trendMaxSegment = useMemo(() => {
    if (!overview) return 1;
    return Math.max(
      1,
      ...overview.wholesale.trend_buckets.map((b) => Math.max(b.retail_sales, b.wholesale_sales))
    );
  }, [overview]);

  const activeRangeBadgeLabel = useMemo(() => {
    if (!overview) return '30 DAYS';
    if (overview.period.preset === 'custom') {
      return `${overview.period.start_date} → ${overview.period.end_date}`;
    }
    return overview.period.label.toUpperCase();
  }, [overview]);

  return (
    <div className="v3-owner-dash" id="top" data-testid="owner-dashboard-v3">
      {/* TOP BAR */}
      <header className="v3-topbar">
        <div>
          <h1>Owner Overview</h1>
          <div className="v3-subtitle">
            Executive performance · Wholesale & retail · Credit control · Cash flow · Inventory & operations
          </div>
        </div>
        <div className="v3-actions">
          <div className="v3-range-wrap" ref={pickerContainerRef}>
            <div className="v3-range" role="group" aria-label="Reporting period">
              {PRESET_OPTIONS.map((opt) => {
                const isActive =
                  opt.key === 'custom'
                    ? preset === 'custom' || customPickerOpen
                    : preset === opt.key && !customPickerOpen;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    className={isActive ? 'active' : ''}
                    onClick={() => handleSelectPreset(opt.key)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {customPickerOpen && (
              <div className="v3-custom-popover" data-testid="custom-range-picker">
                <div className="v3-custom-popover-title">Custom Date Range</div>
                <div className="v3-custom-field">
                  <label htmlFor="v3-custom-start">Start Date</label>
                  <input
                    id="v3-custom-start"
                    type="date"
                    value={draftStartDate}
                    min={overview?.period.earliest_record_date || undefined}
                    max={draftEndDate || overview?.period.as_of_date || undefined}
                    onChange={(e) => {
                      setDraftStartDate(e.target.value);
                      setCustomValidationError(null);
                    }}
                  />
                </div>
                <div className="v3-custom-field">
                  <label htmlFor="v3-custom-end">End Date</label>
                  <input
                    id="v3-custom-end"
                    type="date"
                    value={draftEndDate}
                    min={draftStartDate || overview?.period.earliest_record_date || undefined}
                    max={overview?.period.as_of_date || undefined}
                    onChange={(e) => {
                      setDraftEndDate(e.target.value);
                      setCustomValidationError(null);
                    }}
                  />
                </div>
                {overview?.period.earliest_record_date && (
                  <div style={{ fontSize: 8.5, color: '#718095', marginBottom: 4 }}>
                    Historical records available from {overview.period.earliest_record_date}
                  </div>
                )}
                {customValidationError && (
                  <div style={{ fontSize: 9, color: '#bc514b', fontWeight: 650, marginTop: 4 }}>
                    {customValidationError}
                  </div>
                )}
                <div className="v3-custom-actions">
                  <button type="button" className="v3-btn" onClick={handleCancelCustomRange}>
                    Cancel
                  </button>
                  <button type="button" className="v3-btn primary" onClick={handleApplyCustomRange}>
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>

          <button type="button" className="v3-btn" onClick={() => window.print()}>
            Export / Print
          </button>
          <button
            type="button"
            className="v3-btn primary"
            onClick={handleRefresh}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
      </header>

      {/* LIVE CONTEXT BAR */}
      <div className="v3-context">
        <div className="v3-mini">
          <span className="v3-live-badge">
            <i className="v3-dot" /> LIVE ERP DATA
          </span>
          <small>
            {overview
              ? overview.executive.accounting_basis_note
              : 'Loading live Mirage ERP accounting, subledger & inventory metrics…'}
          </small>
        </div>
        <small className="v3-num">
          {overview
            ? `Period: ${overview.period.label} (${overview.period.start_date} to ${overview.period.end_date}) · Compared with ${overview.period.comparison_label} (${overview.period.prev_start_date} to ${overview.period.prev_end_date})`
            : 'Loading period comparison…'}
        </small>
      </div>

      {error && (
        <div
          className="v3-card"
          style={{
            padding: '12px 14px',
            marginBottom: 14,
            borderColor: '#f3c6c2',
            background: '#fff6f5',
            color: '#9f342d',
            fontSize: 11,
          }}
        >
          {error}
        </div>
      )}

      {!overview && loading && (
        <div className="v3-card" style={{ padding: '32px 16px', textAlign: 'center', color: '#718095' }}>
          Loading Mirage ERP Owner Overview…
        </div>
      )}

      {overview && (
        <>
          {/* EXECUTIVE SCORECARD */}
          <div className="v3-sectionhead">
            <div>
              <h2>Executive scorecard</h2>
              <p>The owner&apos;s first view: performance, cash, customer credit, supplier obligations and stock investment.</p>
            </div>
            <span className="v3-badge">BDT · Accrual view</span>
          </div>
          <section className="v3-grid v3-kpis">
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Net sales</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.net_sales)}</div>
              <div className="v3-kfoot">
                <span className={`v3-pill ${getDeltaPillClass(overview.executive.net_sales_delta_pct)}`}>
                  {formatDeltaPct(overview.executive.net_sales_delta_pct)}
                </span>
                <span>vs {overview.period.comparison_label}</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Gross profit</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.gross_profit)}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-blue">{overview.executive.gross_margin_pct.toFixed(1)}%</span>
                <span>gross margin</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Operating profit</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.operating_profit)}</div>
              <div className="v3-kfoot">
                <span
                  className={`v3-pill ${
                    overview.executive.operating_profit >= 0 ? 'p-green' : 'p-red'
                  }`}
                >
                  {overview.executive.operating_margin_pct.toFixed(1)}%
                </span>
                <span>operating margin</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Cash &amp; equivalents</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.cash_and_equivalents)}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-gray">Ledger balance</span>
                <span>Cash · bank · MFS</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Customer receivables</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.customer_receivables_total)}</div>
              <div className="v3-kfoot">
                {overview.executive.customer_receivables_overdue > 0 ? (
                  <span className="v3-pill p-amber">
                    {formatBdt(overview.executive.customer_receivables_overdue)} overdue
                  </span>
                ) : overview.customer_credit.unscheduled_invoices_count > 0 ? (
                  <span className="v3-pill p-gray">
                    {overview.customer_credit.unscheduled_invoices_count} unscheduled
                  </span>
                ) : (
                  <span className="v3-pill p-green">৳0 overdue</span>
                )}
                <span>Customer credit only</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Supplier payables</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.supplier_payables_total)}</div>
              <div className="v3-kfoot">
                {overview.executive.supplier_payables_due_soon > 0 ? (
                  <span className="v3-pill p-amber">
                    {formatBdt(overview.executive.supplier_payables_due_soon)} due soon
                  </span>
                ) : overview.purchasing_payables.unscheduled_count > 0 ? (
                  <span className="v3-pill p-gray">Due dates unscheduled</span>
                ) : (
                  <span className="v3-pill p-green">Current</span>
                )}
                <span>Credit purchases</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Inventory at cost</div>
              <div className="v3-kvalue">{formatBdt(overview.executive.inventory_at_cost)}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-blue">
                  {overview.executive.warehouses_count} warehouse{overview.executive.warehouses_count === 1 ? '' : 's'}
                </span>
                <span>On-hand valuation</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Orders</div>
              <div className="v3-kvalue">{overview.executive.orders_count.toLocaleString('en-IN')}</div>
              <div className="v3-kfoot">
                <span className={`v3-pill ${getDeltaPillClass(overview.executive.orders_delta_pct)}`}>
                  {formatDeltaPct(overview.executive.orders_delta_pct)}
                </span>
                <span>Retail + wholesale</span>
              </div>
            </article>
          </section>

          {/* SALES PERFORMANCE & BUSINESS MIX */}
          <div className="v3-sectionhead" id="performance">
            <div>
              <h2>Sales performance &amp; business mix</h2>
              <p>Keep order origin separate from the retail/wholesale business segment.</p>
            </div>
            <button type="button" className="v3-link" onClick={() => scrollToSection('wholesale')}>
              Wholesale performance ↓
            </button>
          </div>

          <section className="v3-cols">
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Net sales vs gross profit</div>
                  <div className="v3-csub">
                    {overview.period.label} trend ({overview.period.start_date} → {overview.period.end_date}) · BDT
                  </div>
                </div>
                <span className="v3-pill p-blue">{activeRangeBadgeLabel}</span>
              </div>
              <div className="v3-cardbody">
                <V3SalesProfitTrendChart points={overview.sales_performance.trend} />
                <div className="v3-legendhorizontal">
                  <span className="v3-mini">
                    <i className="v3-swatch" style={{ background: '#386db4' }} />
                    Net sales
                  </span>
                  <span className="v3-mini">
                    <i className="v3-swatch" style={{ background: '#16877c' }} />
                    Gross profit
                  </span>
                  <span className="v3-tag">Gross profit is before operating expenses.</span>
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Sales by business segment</div>
                  <div className="v3-csub">Retail vs wholesale · based on sale type</div>
                </div>
                <span className="v3-pill p-purple">SEGMENT</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(segmentSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{formatCompactBdt(overview.sales_performance.segment_mix.net_sales)}</b>
                      <span>Booked sales</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {segmentSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {s.amountText}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="v3-note" style={{ marginTop: 12 }}>
                  <strong>Important:</strong> Wholesale is a sales segment, not the order-origin channel. A wholesale
                  order may still originate from Messenger or Walk-in.
                </div>
              </div>
            </article>
          </section>

          <section className="v3-twocol" style={{ marginTop: 11 }}>
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Orders by channel</div>
                  <div className="v3-csub">Order origin · Walk-in / POS and Messenger only</div>
                </div>
                <span className="v3-pill p-blue">CHANNEL</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(channelSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{overview.sales_performance.channel_mix.total_orders.toLocaleString('en-IN')}</b>
                      <span>Orders</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {channelSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {s.amountText}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                {overview.sales_performance.channel_mix.excluded_legacy_orders_count > 0 && (
                  <div className="v3-note" style={{ marginTop: 10 }}>
                    Excluded {overview.sales_performance.channel_mix.excluded_legacy_orders_count} legacy order(s) not
                    classified as Walk-in / POS or Messenger.
                  </div>
                )}
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Sales by payment method</div>
                  <div className="v3-csub">Actual customer payments received · period mix</div>
                </div>
                <span className="v3-pill p-blue">COLLECTION</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(paymentSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{formatCompactBdt(overview.sales_performance.payment_method_mix.total_received)}</b>
                      <span>Received</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {paymentSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {formatCompactBdt(s.value)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          </section>

          <section className="v3-card" style={{ marginTop: 11 }}>
            <div className="v3-cardhead">
              <div>
                <div className="v3-ctitle">Sales channel × business segment</div>
                <div className="v3-csub">Shows where each retail or wholesale order originated · BDT sales</div>
              </div>
              <span className="v3-pill p-purple">CROSS-ANALYSIS</span>
            </div>
            <div className="v3-tablewrap">
              <table className="v3-data">
                <thead>
                  <tr>
                    <th>Order origin</th>
                    <th className="v3-right">Retail sales</th>
                    <th className="v3-right">Wholesale sales</th>
                    <th className="v3-right">Total sales</th>
                    <th className="v3-right">Wholesale share</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="v3-strong">Walk-in / POS</td>
                    <td className="v3-right">{formatBdt(overview.sales_performance.channel_segment_matrix.walk_in.retail)}</td>
                    <td className="v3-right">{formatBdt(overview.sales_performance.channel_segment_matrix.walk_in.wholesale)}</td>
                    <td className="v3-right v3-strong">{formatBdt(overview.sales_performance.channel_segment_matrix.walk_in.total)}</td>
                    <td className="v3-right">{overview.sales_performance.channel_segment_matrix.walk_in.wholesale_share_pct.toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td className="v3-strong">Messenger</td>
                    <td className="v3-right">{formatBdt(overview.sales_performance.channel_segment_matrix.messenger.retail)}</td>
                    <td className="v3-right">{formatBdt(overview.sales_performance.channel_segment_matrix.messenger.wholesale)}</td>
                    <td className="v3-right v3-strong">{formatBdt(overview.sales_performance.channel_segment_matrix.messenger.total)}</td>
                    <td className="v3-right">{overview.sales_performance.channel_segment_matrix.messenger.wholesale_share_pct.toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td className="v3-strong">Total</td>
                    <td className="v3-right v3-strong">{formatBdt(overview.sales_performance.channel_segment_matrix.total.retail)}</td>
                    <td className="v3-right v3-strong">{formatBdt(overview.sales_performance.channel_segment_matrix.total.wholesale)}</td>
                    <td className="v3-right v3-strong">{formatBdt(overview.sales_performance.channel_segment_matrix.total.total)}</td>
                    <td className="v3-right v3-strong">{overview.sales_performance.channel_segment_matrix.total.wholesale_share_pct.toFixed(1)}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="v3-cardbody">
              <div className="v3-note">
                <strong>Why this matters:</strong> A Messenger order can be wholesale. Keep <code>channel</code> = Walk-in /
                Messenger and <code>sale_type</code> = retail / wholesale. This cross-analysis gives the Owner both views
                without double-counting or misclassifying orders.
              </div>
            </div>
          </section>

          {/* WHOLESALE BUSINESS PERFORMANCE */}
          <div className="v3-sectionhead" id="wholesale">
            <div>
              <h2>Wholesale business performance</h2>
              <p>Wholesale revenue, margin, account activity and credit exposure deserve their own owner view.</p>
            </div>
            <button type="button" className="v3-link" onClick={() => scrollToSection('credit')}>
              View wholesale receivables ↓
            </button>
          </div>
          <section className="v3-grid v3-fourcol">
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Wholesale net sales</div>
              <div className="v3-kvalue">{formatBdt(overview.wholesale.net_sales)}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-green">{overview.wholesale.share_of_sales_pct.toFixed(1)}% of sales</span>
                <span>Current period</span>
              </div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Wholesale gross profit</div>
              <div className="v3-kvalue">{formatBdt(overview.wholesale.gross_profit)}</div>
              <div className="v3-kfoot">
                <span className="v3-pill p-blue">{overview.wholesale.gross_margin_pct.toFixed(1)}%</span>
                <span>Segment margin</span>
              </div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Active wholesale customers</div>
              <div className="v3-kvalue">{overview.wholesale.active_customers.toLocaleString('en-IN')}</div>
              <div className="v3-kfoot">Purchased during selected period</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Wholesale average order</div>
              <div className="v3-kvalue">{formatBdt(overview.wholesale.avg_order_value)}</div>
              <div className="v3-kfoot">
                Net wholesale sales ÷ {overview.wholesale.orders_count} order{overview.wholesale.orders_count === 1 ? '' : 's'}
              </div>
            </article>
          </section>

          <section className="v3-twocol" style={{ marginTop: 11 }}>
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Retail vs wholesale sales trend</div>
                  <div className="v3-csub">Separate retail and wholesale bars across period buckets · BDT</div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-barlist">
                  {overview.wholesale.trend_buckets.map((bucket) => (
                    <div key={bucket.label} className="v3-barrow">
                      <span className="v3-barlabel" title={bucket.label}>
                        {bucket.label}
                      </span>
                      <div className="v3-track-split">
                        <div className="v3-track" title={`Retail: ${formatBdt(bucket.retail_sales)}`}>
                          <div
                            className="v3-fill"
                            style={{ width: `${Math.min(100, (bucket.retail_sales / trendMaxSegment) * 100)}%` }}
                          />
                        </div>
                        <div className="v3-track" title={`Wholesale: ${formatBdt(bucket.wholesale_sales)}`}>
                          <div
                            className="v3-fill teal"
                            style={{ width: `${Math.min(100, (bucket.wholesale_sales / trendMaxSegment) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <span className="v3-barvalue">
                        {formatCompactBdt(bucket.retail_sales)} / {formatCompactBdt(bucket.wholesale_sales)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="v3-legendhorizontal" style={{ marginTop: 10 }}>
                  <span className="v3-mini">
                    <i className="v3-swatch" style={{ background: '#477bb6' }} />
                    Retail
                  </span>
                  <span className="v3-mini">
                    <i className="v3-swatch" style={{ background: '#16877c' }} />
                    Wholesale
                  </span>
                  <span className="v3-tag">Values shown as Retail / Wholesale per bucket.</span>
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Wholesale customer concentration</div>
                  <div className="v3-csub">Share of wholesale sales by top accounts</div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(wholesaleConcentrationSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{overview.wholesale.customer_concentration.active_accounts}</b>
                      <span>Active accounts</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {wholesaleConcentrationSlices.length === 0 ? (
                      <div className="v3-legendline">
                        <span>No wholesale orders in selected period</span>
                        <strong>৳0</strong>
                      </div>
                    ) : (
                      wholesaleConcentrationSlices.map((s) => (
                        <div key={s.label} className="v3-legendline">
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <i className="v3-swatch" style={{ background: s.color }} />
                            {s.label}
                          </span>
                          <strong>
                            {formatPct(s.pct || 0)} · {formatCompactBdt(s.value)}
                          </strong>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="v3-note" style={{ marginTop: 9 }}>
                  Monitor concentration risk: a large share of wholesale revenue from one buyer can create cash-flow
                  exposure if that buyer pays late.
                </div>
              </div>
            </article>
          </section>

          {/* CUSTOMER CREDIT & ACCOUNTS RECEIVABLE */}
          <div className="v3-sectionhead" id="credit">
            <div>
              <h2>Customer credit &amp; accounts receivable</h2>
              <p>Money owed by retail and wholesale customers — kept strictly separate from courier COD receivables.</p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/accounting/receive-pay')}
            >
              Open customer collections →
            </button>
          </div>
          <section className="v3-grid v3-fourcol">
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Total customer credit due</div>
              <div className="v3-kvalue">{formatBdt(overview.customer_credit.total_due)}</div>
              <div className="v3-kfoot">
                {overview.customer_credit.overdue_amount > 0 ? (
                  <span className="v3-pill p-amber">{formatBdt(overview.customer_credit.overdue_amount)} overdue</span>
                ) : overview.customer_credit.unscheduled_amount > 0 ? (
                  <span className="v3-pill p-gray">
                    {formatBdt(overview.customer_credit.unscheduled_amount)} unscheduled
                  </span>
                ) : (
                  <span className="v3-pill p-green">৳0 overdue</span>
                )}
                <span>Direct trade A/R only</span>
              </div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Wholesale customer due</div>
              <div className="v3-kvalue">{formatBdt(overview.customer_credit.wholesale_due)}</div>
              <div className="v3-kfoot">{overview.customer_credit.wholesale_share_pct.toFixed(0)}% of customer receivables</div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Retail customer due</div>
              <div className="v3-kvalue">{formatBdt(overview.customer_credit.retail_due)}</div>
              <div className="v3-kfoot">{overview.customer_credit.retail_share_pct.toFixed(0)}% of customer receivables</div>
            </article>

            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Overdue customer accounts</div>
              <div className="v3-kvalue">{overview.customer_credit.overdue_accounts_count}</div>
              <div className="v3-kfoot">
                {overview.customer_credit.high_priority_count > 0 ? (
                  <span className="v3-pill p-red">{overview.customer_credit.high_priority_count} high priority</span>
                ) : !overview.customer_credit.has_due_dates_configured ? (
                  <span className="v3-pill p-gray">Due dates missing</span>
                ) : (
                  <span className="v3-pill p-green">0 high priority</span>
                )}
                <span>Follow-up needed</span>
              </div>
            </article>
          </section>

          <section className="v3-twocol" style={{ marginTop: 11 }}>
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Customer receivable aging</div>
                  <div className="v3-csub">Age by contractual invoice due date · excludes courier COD</div>
                </div>
                <span className="v3-pill p-amber">A/R AGING</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(arAgingSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{formatCompactBdt(overview.customer_credit.total_due)}</b>
                      <span>Open A/R</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {arAgingSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {formatCompactBdt(s.value)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="v3-note" style={{ marginTop: 10 }}>
                  <strong>Critical rule:</strong> Only direct customer credit belongs here. Amounts waiting for courier
                  collection or remittance belong in Courier Receivables, not Customer A/R.
                  {overview.customer_credit.missing_prerequisites.length > 0 && (
                    <div style={{ marginTop: 5, color: '#996c20' }}>
                      <strong>Prerequisite notice:</strong> {overview.customer_credit.missing_prerequisites.join(' ')}
                    </div>
                  )}
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Customers requiring collection</div>
                  <div className="v3-csub">Direct customer trade balances (courier COD excluded)</div>
                </div>
                <span className="v3-pill p-red">FOLLOW UP</span>
              </div>
              <div className="v3-tablewrap">
                <table className="v3-data">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Segment</th>
                      <th className="v3-right">Outstanding</th>
                      <th className="v3-right">Due status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.customer_credit.collection_queue.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="v3-muted">
                          No direct customer credit balances outstanding.
                        </td>
                      </tr>
                    ) : (
                      overview.customer_credit.collection_queue.map((row) => (
                        <tr key={row.customer_id}>
                          <td className="v3-strong">{row.name}</td>
                          <td>
                            <span className={`v3-pill ${row.segment === 'wholesale' ? 'p-purple' : 'p-gray'}`}>
                              {row.segment === 'wholesale' ? 'Wholesale' : 'Retail'}
                            </span>
                          </td>
                          <td className="v3-right v3-strong">{formatBdt(row.outstanding)}</td>
                          <td className="v3-right">
                            <span
                              className={`v3-pill ${
                                row.overdue_days !== null && row.overdue_days > 30
                                  ? 'p-red'
                                  : row.overdue_days !== null && row.overdue_days > 0
                                  ? 'p-amber'
                                  : row.overdue_days === 0
                                  ? 'p-green'
                                  : 'p-gray'
                              }`}
                            >
                              {row.status_label}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="v3-cardbody">
                <div className="v3-finrow">
                  <span>Customer credit-limit breaches</span>
                  <strong className="v3-nowrap">
                    {overview.customer_credit.credit_limit_breaches_count === null
                      ? 'Not configured (credit_limit prerequisite missing)'
                      : `${overview.customer_credit.credit_limit_breaches_count} account${
                          overview.customer_credit.credit_limit_breaches_count === 1 ? '' : 's'
                        }`}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Collections due this week</span>
                  <strong>
                    {overview.customer_credit.collections_due_this_week === null
                      ? 'Requires invoice due dates'
                      : formatBdt(overview.customer_credit.collections_due_this_week)}
                  </strong>
                </div>
              </div>
            </article>
          </section>

          {/* PURCHASING & SUPPLIER PAYABLES */}
          <div className="v3-sectionhead" id="purchasing">
            <div>
              <h2>Purchasing &amp; supplier payables</h2>
              <p>Track credit purchases, supplier balances, upcoming payment commitments and procurement performance.</p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/purchasing/orders')}
            >
              Open purchase orders →
            </button>
          </div>
          <section className="v3-grid v3-fourcol">
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Purchases received · period</div>
              <div className="v3-kvalue">{formatBdt(overview.purchasing_payables.purchases_received_period)}</div>
              <div className="v3-kfoot">Landed cost basis · received stock</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Credit purchases</div>
              <div className="v3-kvalue">{formatBdt(overview.purchasing_payables.credit_purchases_period)}</div>
              <div className="v3-kfoot">
                {overview.purchasing_payables.credit_purchases_pct.toFixed(0)}% of received purchases
              </div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Supplier payments made</div>
              <div className="v3-kvalue">{formatBdt(overview.purchasing_payables.supplier_payments_period)}</div>
              <div className="v3-kfoot">Cash / bank / MFS settlements &amp; advances</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Supplier payable</div>
              <div className="v3-kvalue">{formatBdt(overview.purchasing_payables.total_payable)}</div>
              <div className="v3-kfoot">
                {overview.purchasing_payables.due_within_7_days > 0 ? (
                  <span className="v3-pill p-amber">
                    {formatBdt(overview.purchasing_payables.due_within_7_days)} due in 7 days
                  </span>
                ) : overview.purchasing_payables.overdue_amount > 0 ? (
                  <span className="v3-pill p-red">
                    {formatBdt(overview.purchasing_payables.overdue_amount)} overdue
                  </span>
                ) : overview.purchasing_payables.unscheduled_count > 0 ? (
                  <span className="v3-pill p-gray">Invoice due dates missing</span>
                ) : (
                  <span className="v3-pill p-green">No immediate due items</span>
                )}
              </div>
            </article>
          </section>

          <section className="v3-twocol" style={{ marginTop: 11 }}>
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Supplier payable aging</div>
                  <div className="v3-csub">Received supplier liabilities by invoice due date (never PO date)</div>
                </div>
                <span className="v3-pill p-amber">A/P AGING</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(apAgingSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{formatCompactBdt(overview.purchasing_payables.total_payable)}</b>
                      <span>Open A/P</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {apAgingSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {formatCompactBdt(s.value)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="v3-note" style={{ marginTop: 10 }}>
                  <strong>Supplier control:</strong> Supplier advances (prepayments of{' '}
                  <strong>{formatBdt(overview.purchasing_payables.supplier_advances_total)}</strong>) are tracked in
                  Supplier Advances (1120) separately from Trade Payables. Unreceived purchase orders are not counted
                  as overdue payables.
                  {overview.purchasing_payables.missing_prerequisites.length > 0 && (
                    <div style={{ marginTop: 5, color: '#996c20' }}>
                      <strong>Prerequisite notice:</strong> {overview.purchasing_payables.missing_prerequisites.join(' ')}
                    </div>
                  )}
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Supplier payments requiring attention</div>
                  <div className="v3-csub">Supplier trade obligations from received invoices</div>
                </div>
              </div>
              <div className="v3-tablewrap">
                <table className="v3-data">
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Terms</th>
                      <th>Due date</th>
                      <th className="v3-right">Balance due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.purchasing_payables.attention_rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="v3-muted">
                          No unpaid received supplier balances.
                        </td>
                      </tr>
                    ) : (
                      overview.purchasing_payables.attention_rows.map((row) => (
                        <tr key={row.supplier_id}>
                          <td className="v3-strong">{row.name}</td>
                          <td>{row.terms}</td>
                          <td>
                            {row.is_overdue ? (
                              <span className="v3-pill p-red">{row.status_label}</span>
                            ) : row.due_date ? (
                              row.due_date
                            ) : (
                              <span className="v3-pill p-gray">{row.status_label}</span>
                            )}
                          </td>
                          <td className="v3-right v3-strong">{formatBdt(row.balance_due)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="v3-cardbody">
                <div className="v3-finrow">
                  <span>Supplier advances (prepayments, separate from A/P)</span>
                  <strong>{formatBdt(overview.purchasing_payables.supplier_advances_total)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Due within 7 days / Due within 30 days</span>
                  <strong>
                    {overview.purchasing_payables.has_invoice_due_dates
                      ? `${formatBdt(overview.purchasing_payables.due_within_7_days)} / ${formatBdt(
                          overview.purchasing_payables.due_within_30_days
                        )}`
                      : 'Requires invoice due dates'}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Supplier invoices awaiting approval</span>
                  <strong>
                    {overview.purchasing_payables.invoices_awaiting_approval_count === null
                      ? 'Not tracked separately'
                      : overview.purchasing_payables.invoices_awaiting_approval_count}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Open purchase orders (unreceived)</span>
                  <strong>
                    {overview.purchasing_payables.open_purchase_orders_count} (
                    {formatBdt(overview.purchasing_payables.open_purchase_orders_value)})
                  </strong>
                </div>
              </div>
            </article>
          </section>

          {/* CASH POSITION & WORKING CAPITAL */}
          <div className="v3-sectionhead" id="cash">
            <div>
              <h2>Cash position &amp; working capital</h2>
              <p>Actual money, customer credit, courier clearing and supplier obligations are different balances.</p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/accounting/reports')}
            >
              Open Balance Sheet →
            </button>
          </div>
          <section className="v3-fourcol">
            <article className="v3-card" style={{ padding: 13 }}>
              <div className="v3-ctitle">Cash &amp; equivalents</div>
              <div className="v3-bigamount v3-num" style={{ margin: '8px 0' }}>
                {formatBdt(overview.cash_working_capital.cash.total)}
              </div>
              <div className="v3-finrows">
                <div className="v3-finrow">
                  <span>Cash in tills</span>
                  <strong>{formatBdt(overview.cash_working_capital.cash.cash_in_tills)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Bank</span>
                  <strong>{formatBdt(overview.cash_working_capital.cash.bank)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>bKash / Nagad</span>
                  <strong>{formatBdt(overview.cash_working_capital.cash.bkash_nagad)}</strong>
                </div>
              </div>
            </article>

            <article className="v3-card" style={{ padding: 13 }}>
              <div className="v3-ctitle">Customer receivables</div>
              <div className="v3-bigamount v3-num" style={{ margin: '8px 0' }}>
                {formatBdt(overview.cash_working_capital.customer_receivables.total)}
              </div>
              <div className="v3-finrows">
                <div className="v3-finrow">
                  <span>Wholesale credit</span>
                  <strong>{formatBdt(overview.cash_working_capital.customer_receivables.wholesale)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Retail credit</span>
                  <strong>{formatBdt(overview.cash_working_capital.customer_receivables.retail)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Overdue</span>
                  <strong style={{ color: '#b34b40' }}>
                    {formatBdt(overview.cash_working_capital.customer_receivables.overdue)}
                  </strong>
                </div>
              </div>
            </article>

            <article className="v3-card" style={{ padding: 13 }}>
              <div className="v3-ctitle">Courier clearing</div>
              <div className="v3-bigamount v3-num" style={{ margin: '8px 0' }}>
                {formatBdt(overview.cash_working_capital.courier_clearing.net_receivable_expected)}
              </div>
              <div className="v3-finrows">
                <div className="v3-finrow">
                  <span>Gross COD awaiting</span>
                  <strong>{formatBdt(overview.cash_working_capital.courier_clearing.gross_cod_awaiting_settlement)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Confirmed deductions</span>
                  <strong>{formatBdt(overview.cash_working_capital.courier_clearing.expected_deductions)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Unmatched variance</span>
                  <strong style={{ color: '#b34b40' }}>
                    {formatBdt(overview.cash_working_capital.courier_clearing.unmatched_variance)}
                  </strong>
                </div>
              </div>
            </article>

            <article className="v3-card" style={{ padding: 13 }}>
              <div className="v3-ctitle">Supplier obligations</div>
              <div className="v3-bigamount v3-num" style={{ margin: '8px 0' }}>
                {formatBdt(overview.cash_working_capital.supplier_obligations.total)}
              </div>
              <div className="v3-finrows">
                <div className="v3-finrow">
                  <span>Due within 7d / 30d</span>
                  <strong>
                    {formatBdt(overview.cash_working_capital.supplier_obligations.due_within_7_days)} /{' '}
                    {formatBdt(overview.cash_working_capital.supplier_obligations.due_within_30_days)}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Overdue</span>
                  <strong style={{ color: '#b34b40' }}>
                    {formatBdt(overview.cash_working_capital.supplier_obligations.overdue)}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Supplier advances (prepaid)</span>
                  <strong style={{ color: '#16877c' }}>
                    {formatBdt(overview.cash_working_capital.supplier_obligations.supplier_advances_prepaid)}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Other tracked liabilities</span>
                  <strong>{formatBdt(overview.cash_working_capital.supplier_obligations.other_tracked_liabilities)}</strong>
                </div>
              </div>
            </article>
          </section>

          <div className="v3-note" style={{ marginTop: 10 }}>
            <strong>Working capital caution:</strong> Do not show a single &quot;available cash&quot; figure by adding
            customer receivables, courier receivables or inventory. Show those separately. A projected cash view may
            estimate future inflows and outflows, but must label forecasts separately from actual balances.
          </div>

          {/* WORKING CAPITAL EFFICIENCY */}
          <div className="v3-sectionhead">
            <div>
              <h2>Working capital efficiency</h2>
              <p>How quickly Mirage turns inventory into sales, collects customer credit and pays suppliers.</p>
            </div>
          </div>
          <section className="v3-grid v3-fourcol">
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Days Sales Outstanding (DSO)</div>
              <div className="v3-kvalue">
                {overview.cash_working_capital.efficiency.dso_days === null
                  ? 'N/A'
                  : `${overview.cash_working_capital.efficiency.dso_days} days`}
              </div>
              <div className="v3-kfoot">{overview.cash_working_capital.efficiency.dso_note}</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Days Payable Outstanding (DPO)</div>
              <div className="v3-kvalue">
                {overview.cash_working_capital.efficiency.dpo_days === null
                  ? 'N/A'
                  : `${overview.cash_working_capital.efficiency.dpo_days} days`}
              </div>
              <div className="v3-kfoot">{overview.cash_working_capital.efficiency.dpo_note}</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Days Inventory on Hand</div>
              <div className="v3-kvalue">
                {overview.cash_working_capital.efficiency.dio_days === null
                  ? 'N/A'
                  : `${overview.cash_working_capital.efficiency.dio_days} days`}
              </div>
              <div className="v3-kfoot">{overview.cash_working_capital.efficiency.dio_note}</div>
            </article>
            <article className="v3-card v3-kpi">
              <div className="v3-klabel">Cash Conversion Cycle</div>
              <div className="v3-kvalue">
                {overview.cash_working_capital.efficiency.ccc_days === null
                  ? 'N/A'
                  : `${overview.cash_working_capital.efficiency.ccc_days} days`}
              </div>
              <div className="v3-kfoot">
                <span className="v3-pill p-blue">
                  {overview.cash_working_capital.efficiency.dio_days ?? '—'} +{' '}
                  {overview.cash_working_capital.efficiency.dso_days ?? '—'} −{' '}
                  {overview.cash_working_capital.efficiency.dpo_days ?? '—'}
                </span>
                <span>DIO + DSO − DPO</span>
              </div>
            </article>
          </section>
          <div className="v3-note" style={{ marginTop: 9 }}>
            <strong>Interpretation:</strong> Lower DSO means customer credit is collected faster; DPO indicates how
            quickly suppliers are paid; inventory days measure how long capital stays in stock. These ratios are
            meaningful only when customer and supplier due dates, credit sales, COGS and average balances are reliable.
          </div>

          {/* INVENTORY & PROCUREMENT HEALTH */}
          <div className="v3-sectionhead" id="inventory">
            <div>
              <h2>Inventory &amp; procurement health</h2>
              <p>Capital tied up in stock, product movement, replenishment and supplier dependency.</p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/inventory/stock-report')}
            >
              Open Inventory →
            </button>
          </div>
          <section className="v3-threecol">
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Inventory health</div>
                  <div className="v3-csub">SKU stock availability status</div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(inventoryHealthSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{overview.inventory_health.total_skus.toLocaleString('en-IN')}</b>
                      <span>SKUs</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {inventoryHealthSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {s.value}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Inventory movement</div>
                  <div className="v3-csub">Management KPIs (period COGS valuation)</div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-finrow">
                  <span>Inventory at cost</span>
                  <strong>{formatBdt(overview.inventory_health.inventory_at_cost)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Reserved stock at cost</span>
                  <strong>{formatBdt(overview.inventory_health.reserved_at_cost)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Available stock at cost</span>
                  <strong>{formatBdt(overview.inventory_health.available_at_cost)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Slow-moving SKUs</span>
                  <strong>{overview.inventory_health.slow_moving_skus}</strong>
                </div>
                <div className="v3-finrow">
                  <span>Inventory turnover (annualized)</span>
                  <strong>
                    {overview.inventory_health.inventory_turnover === null
                      ? 'Requires period COGS'
                      : `${overview.inventory_health.inventory_turnover.toFixed(2)}× (COGS ${formatCompactBdt(
                          overview.inventory_health.period_cogs
                        )})`}
                  </strong>
                </div>
              </div>
            </article>

            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Warehouse distribution</div>
                  <div className="v3-csub">Stock value at cost by location</div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-barlist">
                  {overview.inventory_health.warehouses.map((wh, idx) => (
                    <div key={wh.warehouse_id} className="v3-barrow">
                      <span className="v3-barlabel" title={wh.name}>
                        {wh.name}
                      </span>
                      <div className="v3-track">
                        <div
                          className={`v3-fill ${idx % 2 === 1 ? 'teal' : ''}`}
                          style={{ width: `${Math.min(100, wh.pct)}%` }}
                        />
                      </div>
                      <span className="v3-barvalue">{formatCompactBdt(wh.value_at_cost)}</span>
                    </div>
                  ))}
                </div>
                <div className="v3-note" style={{ marginTop: 11 }}>
                  Owner should monitor stock at cost, not retail selling value. Reserved quantities must not be counted
                  as freely available stock.
                </div>
              </div>
            </article>
          </section>

          {/* COURIER PERFORMANCE & SETTLEMENT CONTROL */}
          <div className="v3-sectionhead" id="courier">
            <div>
              <h2>Courier performance &amp; settlement control</h2>
              <p>
                Provider-level operations and payout reconciliation ({overview.courier_control.active_provider_label}) — separate from direct customer credit.
              </p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/accounting/reconciliation')}
            >
              Open Financial Reconciliation →
            </button>
          </div>
          <section className="v3-twocol">
            <article className="v3-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Courier settlement status</div>
                  <div className="v3-csub">
                    COD collection and verified expected payout · {overview.courier_control.total_bookings} consignments
                  </div>
                </div>
                <span className="v3-pill p-blue">{overview.courier_control.active_provider_label}</span>
              </div>
              <div className="v3-cardbody">
                <div className="v3-donutrow">
                  <div className="v3-donut" style={{ background: buildConicGradient(courierStatusSlices) }}>
                    <div className="v3-donutcenter">
                      <b>{formatCompactBdt(overview.courier_control.remaining_payout_due)}</b>
                      <span>Remaining due</span>
                    </div>
                  </div>
                  <div className="v3-legend">
                    {courierStatusSlices.map((s) => (
                      <div key={s.label} className="v3-legendline">
                        <span>
                          <i className="v3-swatch" style={{ background: s.color }} />
                          {s.label}
                        </span>
                        <strong>
                          {formatPct(s.pct || 0)} · {formatCompactBdt(s.value)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="v3-note" style={{ marginTop: 11 }}>
                  <strong>Verified charge discipline:</strong> Remaining Payout Due reflects expected net payout after
                  confirmed courier charges — never raw gross COD or unverified delivery estimates. Multi-courier ready
                  architecture.
                </div>
              </div>
            </article>

            <article className="v3-card" data-testid="courier-expected-payout-card">
              <div className="v3-cardhead">
                <div>
                  <div className="v3-ctitle">Courier cost control &amp; expected payout</div>
                  <div className="v3-csub">
                    Expected Net Payout = Gross COD Collection − Confirmed Deductions + Adjustments
                  </div>
                </div>
              </div>
              <div className="v3-cardbody">
                <div className="v3-finrow">
                  <span>1. Gross COD awaiting settlement</span>
                  <strong>{formatBdt(overview.courier_control.gross_cod_awaiting_settlement)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>2. Confirmed courier delivery charges</span>
                  <strong>{formatBdt(overview.courier_control.confirmed_delivery_charges)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>3. COD service fees</span>
                  <strong>{formatBdt(overview.courier_control.cod_service_fees)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>4. VAT, tax &amp; other confirmed adjustments</span>
                  <strong>{formatSignedBdtAdjustment(overview.courier_control.vat_tax_and_adjustments)}</strong>
                </div>
                <div className="v3-finrow" style={{ background: '#f8fafc', padding: '8px 6px', borderRadius: 6 }}>
                  <span style={{ fontWeight: 750, color: '#172b42' }}>5. Expected Net Payout</span>
                  <strong style={{ color: '#142a43' }}>{formatBdt(overview.courier_control.expected_net_payout)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>6. Actual Payout Received</span>
                  <strong style={{ color: '#25805a' }}>{formatBdt(overview.courier_control.actual_payout_received)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>7. Remaining Payout Due</span>
                  <strong style={{ color: '#386db4' }}>{formatBdt(overview.courier_control.remaining_payout_due)}</strong>
                </div>
                <div className="v3-finrow">
                  <span>8. Unmatched Settlement Variance</span>
                  <strong
                    style={{
                      color: overview.courier_control.unmatched_settlement_variance !== 0 ? '#b34b40' : '#273b52',
                    }}
                  >
                    {formatBdt(overview.courier_control.unmatched_settlement_variance)}
                  </strong>
                </div>
                <div className="v3-finrow">
                  <span>Customer shipping fees billed (period)</span>
                  <strong>{formatBdt(overview.courier_control.customer_shipping_fees)}</strong>
                </div>
              </div>
            </article>
          </section>

          {/* OWNER ACTION CENTER */}
          <div className="v3-sectionhead" id="actions">
            <div>
              <h2>Owner action center</h2>
              <p>Prioritized exceptions that need a decision, approval, collection or follow-up.</p>
            </div>
            <button
              type="button"
              className="v3-link"
              onClick={() => setActivePath('/accounting/reconciliation')}
            >
              View all exceptions →
            </button>
          </div>
          <section className="v3-alertgrid">
            {overview.action_center.length === 0 ? (
              <div className="v3-alert green">
                <div className="v3-alerttitle">Operations &amp; reconciliation healthy</div>
                <div className="v3-alertdesc">
                  No critical overdue, settlement variance, or till discrepancies detected in the live ledger.
                </div>
                <div className="v3-alertmeta">All core controls verified</div>
              </div>
            ) : (
              overview.action_center.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivePath(item.route)}
                  className={`v3-alert ${item.severity === 'amber' ? '' : item.severity}`}
                >
                  <div className="v3-alerttitle">{item.title}</div>
                  <div className="v3-alertdesc">{item.description}</div>
                  <div className="v3-alertmeta">{item.meta}</div>
                </button>
              ))
            )}
          </section>

          {/* DATA FOUNDATIONS */}
          <div className="v3-sectionhead">
            <div>
              <h2>Data foundations &amp; accounting readiness</h2>
              <p>Live accounting integrity checks and any remaining model prerequisites.</p>
            </div>
          </div>
          <section className="v3-card" style={{ padding: '13px 15px' }}>
            {overview.data_foundations.map((df) => {
              const pillCls =
                df.status === 'verified'
                  ? 'p-green'
                  : df.status === 'critical'
                  ? 'p-red'
                  : df.status === 'info'
                  ? 'p-blue'
                  : 'p-amber';
              return (
                <div key={df.id} className="v3-finrow">
                  <span>
                    <strong>{df.label}</strong> — {df.detail}
                  </span>
                  <span className={`v3-pill ${pillCls}`}>{df.badge}</span>
                </div>
              );
            })}
          </section>

          <div className="v3-foot">
            Mirage ERP Owner Overview · Live ERP balances as of {overview.period.as_of_date} (Asia/Dhaka). Sales &amp;
            profit reflect posted accrual journals; Customer A/R excludes Courier COD clearing; Supplier A/P excludes
            Supplier Advances (1120) and unreceived purchase orders; Courier Expected Net Payout uses confirmed courier
            charges only.
          </div>
        </>
      )}
    </div>
  );
};
