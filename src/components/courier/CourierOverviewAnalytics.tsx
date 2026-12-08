import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import {
  BarChart3,
  Calendar,
  RefreshCw,
  TrendingUp,
  Wallet,
  PieChart as PieChartIcon,
  Scale,
} from "lucide-react";
import { apiFetch, parseJsonResponse } from "../../lib/fetchAuth";
import type {
  CourierAnalyticsRange,
  CourierOverviewAnalyticsResponse,
} from "../../types";

interface CourierOverviewAnalyticsProps {
  /** Changes when bookings or settlements mutate so cached analytics invalidate cleanly */
  dataVersionKey?: string;
}

const RANGE_OPTIONS: Array<{ id: CourierAnalyticsRange; label: string }> = [
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
  { id: "90d", label: "Last 90 Days" },
  { id: "custom", label: "Custom Range" },
];

function formatBdt(amount: number): string {
  const num = Number(amount || 0);
  const absFormatted = Math.abs(num).toLocaleString();
  return num < 0 ? `-৳${absFormatted}` : `৳${absFormatted}`;
}

function formatSignedBdt(amount: number): string {
  const num = Number(amount || 0);
  if (num > 0) return `+৳${num.toLocaleString()}`;
  if (num < 0) return `-৳${Math.abs(num).toLocaleString()}`;
  return "৳0";
}

function formatCompactYAxisBdt(value: number): string {
  const n = Number(value || 0);
  if (Math.abs(n) >= 100000) {
    return `${n < 0 ? "-" : ""}৳${(Math.abs(n) / 1000).toFixed(0)}k`;
  }
  if (Math.abs(n) >= 1000) {
    return `${n < 0 ? "-" : ""}৳${(Math.abs(n) / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return n < 0 ? `-৳${Math.abs(n)}` : `৳${n}`;
}

function getDefaultCustomDates(): { from: string; to: string } {
  const to = new Date().toISOString().slice(0, 10);
  const d = new Date();
  d.setDate(d.getDate() - 29);
  return { from: d.toISOString().slice(0, 10), to };
}

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "var(--card, var(--surface))",
  borderColor: "var(--border)",
  borderRadius: "10px",
  fontSize: "11px",
  color: "var(--text)",
  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.12)",
};

export const CourierOverviewAnalytics: React.FC<CourierOverviewAnalyticsProps> = ({
  dataVersionKey = "init",
}) => {
  const defaultCustom = useMemo(() => getDefaultCustomDates(), []);
  const [range, setRange] = useState<CourierAnalyticsRange>("30d");
  const [customFrom, setCustomFrom] = useState<string>(defaultCustom.from);
  const [customTo, setCustomTo] = useState<string>(defaultCustom.to);
  const [appliedCustom, setAppliedCustom] = useState<{ from: string; to: string }>(defaultCustom);

  const [analytics, setAnalytics] = useState<CourierOverviewAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Client-side cache keyed by query + dataVersionKey so switching back between presets is instant
  const cacheRef = useRef<Map<string, CourierOverviewAnalyticsResponse>>(new Map());
  const prevVersionRef = useRef<string>(dataVersionKey);

  useEffect(() => {
    if (prevVersionRef.current !== dataVersionKey) {
      cacheRef.current.clear();
      prevVersionRef.current = dataVersionKey;
    }
  }, [dataVersionKey]);

  const fetchAnalytics = useCallback(
    async (
      targetRange: CourierAnalyticsRange,
      targetFrom: string,
      targetTo: string,
      forceRefresh = false
    ) => {
      const cacheKey = `${dataVersionKey}|${targetRange}|${targetRange === "custom" ? `${targetFrom}|${targetTo}` : ""}`;
      if (!forceRefresh && cacheRef.current.has(cacheKey)) {
        setAnalytics(cacheRef.current.get(cacheKey)!);
        setErrorMsg(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({ range: targetRange, provider: "all" });
        if (targetRange === "custom" && targetFrom && targetTo) {
          params.set("from", targetFrom);
          params.set("to", targetTo);
        }
        const res = await apiFetch(`/api/courier/analytics?${params.toString()}`);
        const data = await parseJsonResponse<CourierOverviewAnalyticsResponse>(
          res,
          "Failed to load courier analytics"
        );
        cacheRef.current.set(cacheKey, data);
        setAnalytics(data);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to load courier analytics");
      } finally {
        setLoading(false);
      }
    },
    [dataVersionKey]
  );

  useEffect(() => {
    fetchAnalytics(range, appliedCustom.from, appliedCustom.to, false);
  }, [range, appliedCustom.from, appliedCustom.to, fetchAnalytics]);

  const handleSelectRange = (nextRange: CourierAnalyticsRange) => {
    setRange(nextRange);
    if (nextRange === "custom" && (!customFrom || !customTo)) {
      const defaults = getDefaultCustomDates();
      setCustomFrom(defaults.from);
      setCustomTo(defaults.to);
      setAppliedCustom(defaults);
    }
  };

  const handleApplyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customFrom || !customTo) return;
    if (customFrom > customTo) {
      setAppliedCustom({ from: customTo, to: customFrom });
    } else {
      setAppliedCustom({ from: customFrom, to: customTo });
    }
  };

  const statusSlices = useMemo(
    () => (analytics?.status_distribution || []).filter((s) => s.count > 0),
    [analytics]
  );

  const hasShipmentTrendData = Boolean(analytics && analytics.daily_shipments.length > 0);
  const hasSettlementData = Boolean(analytics && analytics.settlement_performance.length > 0);
  const hasStatusDistributionData = Boolean(analytics && statusSlices.length > 0);
  const hasChargeAnalysisData = Boolean(analytics && analytics.charge_analysis.length > 0);

  const netVariance = analytics?.totals.net_charge_variance ?? 0;

  return (
    <section aria-label="Analytics and Performance" className="space-y-2.5">
      {/* Compact Analytics Header & Shared Date Filter Toolbar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3.5 py-2 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <h2 className="text-sm font-bold text-[var(--text)]">Analytics &amp; Performance</h2>
          {analytics && (
            <span className="text-[10px] font-num px-2 py-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]">
              {analytics.from} → {analytics.to}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Shared Date Range Presets */}
          <div
            role="group"
            aria-label="Analytics date range filter"
            className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)]"
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectRange(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {range === "custom" && (
            <form onSubmit={handleApplyCustomRange} className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
              <div className="flex flex-wrap items-center gap-1 bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg px-2 py-1">
                <Calendar className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                <input
                  type="date"
                  aria-label="Start date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="bg-transparent text-[11px] font-num text-[var(--text)] focus:outline-none"
                  required
                />
                <span className="text-[var(--text-muted)] text-[10px]">to</span>
                <input
                  type="date"
                  aria-label="End date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="bg-transparent text-[11px] font-num text-[var(--text)] focus:outline-none"
                  required
                />
              </div>
              <button type="submit" className="erp-btn-primary text-[11px] px-2.5 py-1">
                Apply
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={() => fetchAnalytics(range, appliedCustom.from, appliedCustom.to, true)}
            disabled={loading}
            className="erp-btn-secondary text-[11px] px-2.5 py-1"
            title="Refresh analytics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl border border-[color-mix(in_srgb,var(--status-red)_30%,transparent)] bg-[color-mix(in_srgb,var(--status-red)_8%,var(--surface))] text-xs text-[var(--status-red)] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => fetchAnalytics(range, appliedCustom.from, appliedCustom.to, true)}
            className="erp-btn-secondary text-[11px]"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4 Responsive Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* 1. Shipment Performance Trend (Line Chart) */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#3b82f6]" />
                Shipment Performance Trend
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Daily booked, delivered, in-transit, and RTO shipment counts
              </p>
            </div>
            {analytics && (
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-num text-[var(--text-muted)]">
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-sunken)] border border-[var(--border)]">
                  Total: <strong className="text-[var(--text)]">{analytics.totals.total_shipments}</strong>
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  Delivered: <strong>{analytics.totals.delivered_count}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="h-[230px] w-full min-w-0">
            {loading && !analytics ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                Loading shipment trend...
              </div>
            ) : !hasShipmentTrendData ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 rounded-xl bg-[var(--surface-sunken)]/60 border border-dashed border-[var(--border)]">
                <TrendingUp className="w-6 h-6 text-[var(--text-muted)] opacity-50 mb-1.5" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  No shipment data available for this period.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics!.daily_shipments} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.55} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                    minTickGap={16}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.date || ""}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} />
                  <Line
                    type="monotone"
                    dataKey="booked"
                    name="Booked"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="delivered"
                    name="Delivered"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="in_transit"
                    name="In Transit"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="rto"
                    name="RTO"
                    stroke="#ef4444"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 2. COD & Settlement Performance (Grouped Bar Chart) */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-[#10b981]" />
                COD &amp; Settlement Performance
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Expected net payout vs. settled actual received payout ({analytics?.granularity === "week" ? "weekly" : "daily"}; unsettled excluded)
              </p>
            </div>
            {analytics && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-num">
                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]">
                  Expected: <strong className="text-[var(--text)]">{formatBdt(analytics.totals.expected_net_payout)}</strong>
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  Received: <strong>{formatBdt(analytics.totals.actual_received_payout)}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="h-[230px] w-full min-w-0">
            {loading && !analytics ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                Loading settlement performance...
              </div>
            ) : !hasSettlementData ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 rounded-xl bg-[var(--surface-sunken)]/60 border border-dashed border-[var(--border)]">
                <Wallet className="w-6 h-6 text-[var(--text-muted)] opacity-50 mb-1.5" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  No COD settlement data available for this period.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics!.settlement_performance} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.55} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                    minTickGap={14}
                  />
                  <YAxis
                    tickFormatter={formatCompactYAxisBdt}
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                    width={54}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value: any, name: any) => [formatBdt(Number(value || 0)), String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} />
                  <Bar
                    dataKey="expected_net_payout"
                    name="Expected Net Payout (৳)"
                    fill="#6366f1"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="actual_received_payout"
                    name="Actual Received Payout (৳)"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 3. Shipment Status Distribution (Donut Chart) */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5">
                <PieChartIcon className="w-4 h-4 text-[#f59e0b]" />
                Shipment Status Distribution
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Booked, in-transit, delivered, RTO, and cancelled share for selected range
              </p>
            </div>
            {analytics && (
              <span className="text-[10px] font-num px-2 py-0.5 rounded-md bg-[var(--surface-sunken)] border border-[var(--border)] text-[var(--text-muted)]">
                Total: <strong className="text-[var(--text)]">{analytics.totals.total_shipments}</strong>
              </span>
            )}
          </div>

          <div className="h-[230px] w-full min-w-0">
            {loading && !analytics ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                Loading status distribution...
              </div>
            ) : !hasStatusDistributionData ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 rounded-xl bg-[var(--surface-sunken)]/60 border border-dashed border-[var(--border)]">
                <PieChartIcon className="w-6 h-6 text-[var(--text-muted)] opacity-50 mb-1.5" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  No shipment data available for this period.
                </p>
              </div>
            ) : (
              <div className="h-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-7 h-[210px] sm:h-full relative min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusSlices}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={54}
                        outerRadius={82}
                        paddingAngle={2}
                      >
                        {statusSlices.map((slice) => (
                          <Cell key={slice.status} fill={slice.color} stroke="var(--surface)" strokeWidth={1.5} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(value: any, name: any, item: any) => [
                          `${Number(value || 0)} (${item?.payload?.percentage ?? 0}%)`,
                          String(name),
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-lg font-bold font-num text-[var(--text)] leading-none">
                      {analytics!.totals.total_shipments}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] mt-0.5">Shipments</span>
                  </div>
                </div>

                <div className="sm:col-span-5 space-y-1.5 pr-1">
                  {analytics!.status_distribution.map((slice) => (
                    <div
                      key={slice.status}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border)] text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="font-medium text-[var(--text)] truncate">{slice.label}</span>
                      </div>
                      <span className="font-num font-bold text-[var(--text)] shrink-0">
                        {slice.count}{" "}
                        <span className="text-[10px] font-normal text-[var(--text-muted)]">
                          ({slice.percentage}%)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 4. Courier Charge Analysis (Customer vs Confirmed Actual Steadfast + Variance) */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5">
                <Scale className="w-4 h-4 text-[#8b5cf6]" />
                Courier Charge Analysis
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Customer delivery fee vs. confirmed actual Steadfast charge
                {analytics && analytics.totals.pending_charge_shipments > 0
                  ? ` (${analytics.totals.pending_charge_shipments} unconfirmed excluded)`
                  : ""}
              </p>
            </div>
            {analytics && analytics.totals.confirmed_charge_shipments > 0 && (
              <span
                className={`text-[10px] font-num font-bold px-2 py-0.5 rounded-md border ${
                  netVariance >= 0
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300"
                }`}
              >
                Net Variance: {formatSignedBdt(netVariance)}
              </span>
            )}
          </div>

          <div className="h-[230px] w-full min-w-0">
            {loading && !analytics ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                Loading charge analysis...
              </div>
            ) : !hasChargeAnalysisData ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 rounded-xl bg-[var(--surface-sunken)]/60 border border-dashed border-[var(--border)]">
                <Scale className="w-6 h-6 text-[var(--text-muted)] opacity-50 mb-1.5" />
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  No confirmed courier charges available for this period.
                </p>
                {analytics && analytics.totals.pending_charge_shipments > 0 && (
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {analytics.totals.pending_charge_shipments} shipment(s) awaiting confirmed Steadfast fee (estimates are never counted as actuals).
                  </p>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics!.charge_analysis} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.55} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                    minTickGap={14}
                  />
                  <YAxis
                    tickFormatter={formatCompactYAxisBdt}
                    tick={{ fontSize: 10, fill: "var(--text-muted)" }}
                    stroke="var(--border)"
                    width={54}
                  />
                  <ReferenceLine y={0} stroke="var(--text-muted)" strokeDasharray="3 3" />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value: any, name: any) => [
                      String(name).includes("Variance")
                        ? formatSignedBdt(Number(value || 0))
                        : formatBdt(Number(value || 0)),
                      String(name),
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} />
                  <Bar
                    dataKey="customer_delivery_charge"
                    name="Customer Charge (৳)"
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="actual_courier_charge"
                    name="Confirmed Steadfast Charge (৳)"
                    fill="#f59e0b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="variance"
                    name="Variance (+Surplus / -Deficit)"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  >
                    {analytics!.charge_analysis.map((entry) => (
                      <Cell
                        key={entry.bucket_key}
                        fill={entry.variance >= 0 ? "#10b981" : "#ef4444"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
