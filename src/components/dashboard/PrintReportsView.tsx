import { PageHeader } from '../common/PageHeader';
import React, { useMemo, useState } from 'react';
import {
  Printer,
  Download,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { resolveNavPath } from '../../lib/nav-config';

type ReportKey =
  | 'daily_sales'
  | 'daily_control'
  | 'payment_accounts'
  | 'inventory'
  | 'courier_rto'
  | 'financial_summary';

const REPORT_TITLES: Record<ReportKey, string> = {
  daily_sales: 'Daily Sales & Profit Summary',
  daily_control: 'Daily Business Control Matrix',
  payment_accounts: 'Payment Accounts Audit',
  inventory: 'Inventory Valuation & Reorder Sheet',
  courier_rto: 'Steadfast Courier & RTO Audit',
  financial_summary: 'Executive P&L & Balance Sheet',
};

function getReportKeyFromPath(activePath: string): ReportKey {
  const base = resolveNavPath((activePath || '/reports/daily-sales').split('?')[0]);
  switch (base) {
    case '/reports/daily-control':
      return 'daily_control';
    case '/reports/payment-accounts':
      return 'payment_accounts';
    case '/reports/inventory-valuation':
      return 'inventory';
    case '/reports/courier-rto':
      return 'courier_rto';
    case '/reports/financial-summary':
      return 'financial_summary';
    case '/reports/daily-sales':
    case '/reports':
    default:
      return 'daily_sales';
  }
}

export const PrintReportsView: React.FC = () => {
  const {
    activePath,
    orders,
    products,
    courierBookings,
    pnlReport,
    balanceSheetReport,
    settings,
    refreshAll,
    fetchPaymentAccountsReport,
    fetchDailyBusinessControlReport,
  } = useApp();
  const { can } = useAuth();
  const canViewCost = can('view_cost_margin');

  const activeReport = useMemo(() => getReportKeyFromPath(activePath), [activePath]);
  const [dailyControlData, setDailyControlData] = useState<any>(null);
  const [paymentReportData, setPaymentReportData] = useState<any>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadReportsData = React.useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [ctrl, pmt] = await Promise.all([
        fetchDailyBusinessControlReport().catch(() => null),
        fetchPaymentAccountsReport().catch(() => null),
      ]);
      if (ctrl) setDailyControlData(ctrl);
      if (pmt) setPaymentReportData(pmt);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchDailyBusinessControlReport, fetchPaymentAccountsReport]);

  React.useEffect(() => {
    loadReportsData();
  }, [loadReportsData]);

  // Calculations for Daily Sales Report
  const completedOrders = orders.filter((o) => o.status === 'delivered' || o.status === 'dispatched' || o.status === 'confirmed');
  const totalRevenue = completedOrders.reduce((s, o) => s + o.total, 0);
  const totalItemsSold = completedOrders.reduce((s, o) => s + o.items.reduce((sum, it) => sum + it.quantity, 0), 0);
  const totalCogs = completedOrders.reduce(
    (s, o) => s + o.items.reduce((sum, it) => sum + it.quantity * (it.unit_cost_at_sale ?? 0), 0),
    0
  );
  const grossProfit = totalRevenue - totalCogs;

  // Inventory valuation calculations
  const totalStockOnHand = products.reduce((s, p) => s + (p.stock_on_hand || 0), 0);
  const totalValuation = products.reduce((s, p) => s + (p.stock_on_hand || 0) * p.avg_cost, 0);
  const lowStockItems = products.filter((p) => (p.stock_available ?? 0) <= (p.low_stock_threshold ?? 3));

  // Courier RTO stats
  const totalBookings = courierBookings.length;
  const deliveredCount = courierBookings.filter((b) => b.status === 'delivered').length;
  const rtoCount = courierBookings.filter((b) => b.status === 'rto').length;
  const deliverySuccessRate = totalBookings > 0 ? (deliveredCount / totalBookings) * 100 : 0;
  const rtoRate = totalBookings > 0 ? (rtoCount / totalBookings) * 100 : 0;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([refreshAll(), loadReportsData()]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleExportCsv = () => {
    const csvEscape = (val: string | number | undefined | null) =>
      `"${String(val ?? '').replace(/"/g, '""')}"`;

    let headers: string[] = [];
    let rows: (string | number)[][] = [];

    if (activeReport === 'daily_sales') {
      headers = canViewCost
        ? ['Invoice #', 'Customer', 'Channel', 'Fulfillment', 'Bottles', 'Order Total (BDT)', 'Landed Cost (BDT)', 'Gross Margin (BDT)']
        : ['Invoice #', 'Customer', 'Channel', 'Fulfillment', 'Bottles', 'Order Total (BDT)'];
      rows = completedOrders.map((o) => {
        const orderCogs = o.items.reduce((s, it) => s + it.quantity * (it.unit_cost_at_sale ?? 0), 0);
        const margin = o.total - orderCogs;
        const base = [
          o.invoice_number,
          o.customer_name,
          o.channel,
          o.fulfillment_method,
          o.items.reduce((s, it) => s + it.quantity, 0),
          o.total,
        ];
        return canViewCost ? [...base, orderCogs, margin] : base;
      });
    } else if (activeReport === 'daily_control' && dailyControlData?.rows) {
      headers = ['Date', 'Orders', 'Order Value', 'Delivered', 'Returns', 'Cash', 'Bank', 'MFS', 'Total Collection', 'COGS', 'Net Balance'];
      rows = dailyControlData.rows.map((r: any) => [
        r.date,
        r.orders_count,
        r.order_value,
        r.delivery_done,
        r.return_quantity,
        r.cash_collection,
        r.bank_transfer,
        (r.bkash_personal || 0) + (r.bkash_merchant || 0) + (r.nagad || 0),
        r.total_collection,
        r.cogs_invoice_cost,
        r.collection_balance,
      ]);
    } else if (activeReport === 'payment_accounts' && paymentReportData?.accounts_summary) {
      headers = ['Account Name', 'Type', 'Account #', 'Opening (BDT)', 'Money In (BDT)', 'Money Out (BDT)', 'Closing Balance (BDT)'];
      rows = paymentReportData.accounts_summary.map((acc: any) => [
        acc.account_name,
        acc.account_type,
        acc.account_number,
        acc.opening_balance,
        acc.total_money_in,
        acc.total_money_out,
        acc.closing_balance,
      ]);
    } else if (activeReport === 'inventory') {
      headers = canViewCost
        ? ['SKU', 'Perfume Name', 'Category', 'On Hand', 'Reserved', 'Available', 'Avg Landed Cost (BDT)', 'Total Value (BDT)']
        : ['SKU', 'Perfume Name', 'Category', 'On Hand', 'Reserved', 'Available'];
      rows = products.map((p) => {
        const base = [
          p.sku,
          p.display_name,
          p.category_name || '',
          p.stock_on_hand || 0,
          p.stock_reserved || 0,
          p.stock_available || 0,
        ];
        return canViewCost ? [...base, p.avg_cost, (p.stock_on_hand || 0) * p.avg_cost] : base;
      });
    } else if (activeReport === 'courier_rto') {
      headers = ['Consignment #', 'Invoice #', 'Customer', 'Zone', 'Status', 'COD Amount', 'Charged', 'Actual Fee', 'Variance'];
      rows = courierBookings.map((b) => [
        b.consignment_no,
        b.invoice_number,
        b.customer_name,
        b.destination_zone,
        b.status,
        b.cod_amount,
        b.delivery_charge,
        b.actual_charge || b.delivery_charge,
        b.variance || 0,
      ]);
    } else if (activeReport === 'financial_summary' && pnlReport && balanceSheetReport) {
      headers = ['Statement', 'Line Item', 'Amount (BDT)'];
      rows = [
        ['P&L', 'Net Sales Revenue', pnlReport.revenue.net_revenue],
        ['P&L', 'Cost of Goods Sold', pnlReport.cogs],
        ['P&L', 'Gross Profit', pnlReport.gross_profit],
        ['P&L', 'Operating Overheads', pnlReport.operating_expenses.total_operating_expenses],
        ['P&L', 'Net Operating Profit', pnlReport.net_operating_profit],
        ['Balance Sheet', 'Liquid Assets', balanceSheetReport.assets.cash_in_hand + balanceSheetReport.assets.bank_deposits + balanceSheetReport.assets.mfs_wallets],
        ['Balance Sheet', 'Inventory Valuation', balanceSheetReport.assets.inventory_valuation],
        ['Balance Sheet', 'Total Assets', balanceSheetReport.assets.total_assets],
        ['Balance Sheet', 'Supplier Payables', balanceSheetReport.liabilities.supplier_payables],
        ['Balance Sheet', 'Total Equity', balanceSheetReport.equity.total_equity],
      ];
    }

    if (headers.length === 0) return;
    const csvContent = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `mirage_${activeReport}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6" id="print-reports-center">
      {/* Top Header */}
      <PageHeader
        eyebrow="Reports"
        title={REPORT_TITLES[activeReport]}
        desc="Preview verified statement, export to Excel/CSV, or generate printable PDF"
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
          </div>
        }
      />

      {/* PRINTABLE DOCUMENT CANVAS (Styled for both Screen & Clean Print/PDF) */}
      <div
        className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-4 sm:p-8 shadow-sm space-y-6 max-w-5xl mx-auto font-sans"
        id="printable-report-canvas"
      >
        {/* Company Header */}
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3 border-b-2 border-slate-900 pb-4">
          <div>
            <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-950">
              {settings?.business_name || 'MIRAGE PERFUME BANGLADESH'}
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              {settings?.address || 'House 47, Road 27, Banani, Dhaka, Bangladesh'} &#8226; Hotline: {settings?.phone || '+8801999033027'}
            </p>
            <span className="inline-block mt-2 px-2.5 py-0.5 rounded text-[10px] font-black uppercase bg-slate-900 text-white">
              Official ERP Management Report
            </span>
          </div>

          <div className="text-left sm:text-right text-xs shrink-0">
            <p className="font-bold text-slate-600">Generated Date:</p>
            <p className="font-num font-bold text-sm text-slate-950">{new Date().toLocaleString()}</p>
            <p className="text-[11px] text-slate-500 mt-1">Status: Verified from Double-Entry Ledger</p>
          </div>
        </div>

        {/* REPORT 1: DAILY SALES & PROFIT SUMMARY */}
        {activeReport === 'daily_sales' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                Daily Sales & Gross Profit Performance Summary
              </h2>
              <p className="text-xs text-slate-500">Order revenue, delivery fees, and estimated product gross margin</p>
            </div>

            {/* KPI Strip */}
            <div className={`grid ${canViewCost ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'} gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs`}>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Total Orders</span>
                <p className="text-base font-black text-slate-950 font-num">{completedOrders.length} orders</p>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Bottles Sold</span>
                <p className="text-base font-black text-blue-600 font-num">{totalItemsSold} bottles</p>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Gross Revenue</span>
                <p className="text-base font-black text-emerald-600 font-num">৳{totalRevenue.toLocaleString()}</p>
              </div>
              {canViewCost && (
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold">Gross Profit</span>
                  <p className="text-base font-black text-slate-950 font-num">৳{grossProfit.toLocaleString()}</p>
                </div>
              )}
            </div>

            {/* Orders Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-700">
                <tr>
                  <th className="py-2.5 px-3">Invoice #</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Channel & Courier</th>
                  <th className="py-2.5 px-3 text-center">Bottles</th>
                  <th className="py-2.5 px-3 text-right">Order Total (৳)</th>
                  {canViewCost && <th className="py-2.5 px-3 text-right">Landed Cost (৳)</th>}
                  {canViewCost && <th className="py-2.5 px-3 text-right">Gross Margin</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-num text-[11px]">
                {completedOrders.map((o) => {
                  const orderCogs = o.items.reduce((s, it) => s + it.quantity * (it.unit_cost_at_sale ?? 0), 0);
                  const margin = o.total - orderCogs;
                  const marginPct = o.total > 0 ? (margin / o.total) * 100 : 0;

                  return (
                    <tr key={o.id}>
                      <td className="py-2 px-3 font-bold text-slate-950">{o.invoice_number}</td>
                      <td className="py-2 px-3 font-sans font-medium text-slate-800">{o.customer_name}</td>
                      <td className="py-2 px-3 font-sans capitalize text-slate-600">{o.channel} • {o.fulfillment_method}</td>
                      <td className="py-2 px-3 text-center font-bold text-slate-900">
                        {o.items.reduce((s, it) => s + it.quantity, 0)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-950">৳{o.total.toLocaleString()}</td>
                      {canViewCost && <td className="py-2 px-3 text-right text-slate-600">৳{orderCogs.toLocaleString()}</td>}
                      {canViewCost && (
                        <td className="py-2 px-3 text-right font-bold text-emerald-600 font-sans">
                          ৳{margin.toLocaleString()} ({marginPct.toFixed(0)}%)
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                <tr>
                  <td colSpan={4} className="py-2.5 px-3 uppercase text-slate-900">Total Performance</td>
                  <td className="py-2.5 px-3 text-right font-num font-black text-slate-950 text-sm">
                    ৳{totalRevenue.toLocaleString()}
                  </td>
                  {canViewCost && (
                    <td className="py-2.5 px-3 text-right font-num text-slate-700">
                      ৳{totalCogs.toLocaleString()}
                    </td>
                  )}
                  {canViewCost && (
                    <td className="py-2.5 px-3 text-right font-num text-emerald-700 font-black text-sm">
                      ৳{grossProfit.toLocaleString()}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
            </div>
          </div>
        )}

        {/* REPORT: DAILY BUSINESS CONTROL MATRIX */}
        {activeReport === 'daily_control' && (
          dailyControlData ? (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                  Daily Business & Operational Financial Control Sheet
                </h2>
                <p className="text-xs text-slate-500">Cross-channel order volume, channel collections, returns, cost & net cash balance</p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-2.5">Date</th>
                    <th className="py-2.5 px-2 text-center">Orders</th>
                    <th className="py-2.5 px-2 text-right">Order Val (৳)</th>
                    <th className="py-2.5 px-2 text-center">Delivered</th>
                    <th className="py-2.5 px-2 text-center">Returns</th>
                    <th className="py-2.5 px-2 text-right">Cash (৳)</th>
                    <th className="py-2.5 px-2 text-right">Bank (৳)</th>
                    <th className="py-2.5 px-2 text-right">MFS (৳)</th>
                    <th className="py-2.5 px-2 text-right text-emerald-700">Total Col (৳)</th>
                    <th className="py-2.5 px-2 text-right text-rose-600">COGS (৳)</th>
                    <th className="py-2.5 px-2.5 text-right font-bold text-slate-950">Net Balance (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-num text-[11px]">
                  {dailyControlData.rows?.map((row: any) => (
                    <tr key={row.date}>
                      <td className="py-2 px-2.5 font-sans font-bold text-slate-950">{row.date}</td>
                      <td className="py-2 px-2 text-center">{row.orders_count}</td>
                      <td className="py-2 px-2 text-right">৳{row.order_value.toLocaleString()}</td>
                      <td className="py-2 px-2 text-center font-bold text-emerald-700">{row.delivery_done}</td>
                      <td className="py-2 px-2 text-center text-rose-600">{row.return_quantity}</td>
                      <td className="py-2 px-2 text-right">৳{row.cash_collection.toLocaleString()}</td>
                      <td className="py-2 px-2 text-right">৳{row.bank_transfer.toLocaleString()}</td>
                      <td className="py-2 px-2 text-right">৳{(row.bkash_personal + row.bkash_merchant + row.nagad).toLocaleString()}</td>
                      <td className="py-2 px-2 text-right font-bold text-emerald-700">৳{row.total_collection.toLocaleString()}</td>
                      <td className="py-2 px-2 text-right text-rose-600">৳{row.cogs_invoice_cost.toLocaleString()}</td>
                      <td className="py-2 px-2.5 text-right font-black text-slate-950">৳{row.collection_balance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300 font-num">
                  <tr>
                    <td className="py-2.5 px-2.5 uppercase font-sans">Summary Total</td>
                    <td className="py-2.5 px-2 text-center">{dailyControlData.summary?.orders_count}</td>
                    <td className="py-2.5 px-2 text-right">৳{dailyControlData.summary?.order_value.toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-center">{dailyControlData.summary?.delivery_done}</td>
                    <td className="py-2.5 px-2 text-center">{dailyControlData.summary?.return_quantity}</td>
                    <td className="py-2.5 px-2 text-right">৳{dailyControlData.summary?.cash_collection.toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-right">৳{dailyControlData.summary?.bank_transfer.toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-right">৳{(dailyControlData.summary?.bkash_personal + dailyControlData.summary?.bkash_merchant + dailyControlData.summary?.nagad).toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-right font-black text-emerald-700">৳{dailyControlData.summary?.total_collection.toLocaleString()}</td>
                    <td className="py-2.5 px-2 text-right text-rose-600">৳{dailyControlData.summary?.cogs_invoice_cost.toLocaleString()}</td>
                    <td className="py-2.5 px-2.5 text-right font-black text-sm text-slate-950">৳{dailyControlData.summary?.collection_balance.toLocaleString()}</td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              {isRefreshing ? 'Loading Daily Business Control Matrix...' : 'No Daily Business Control data available for your permissions.'}
            </div>
          )
        )}

        {/* REPORT: PAYMENT ACCOUNTS AUDIT */}
        {activeReport === 'payment_accounts' && (
          paymentReportData ? (
            <div className="space-y-6">
              <div>
                <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                  Payment Accounts Master Audit Sheet
                </h2>
                <p className="text-xs text-slate-500">Official opening balances, cash/bank/MFS collections, disbursements & closing balances</p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3">Account Name</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Account #</th>
                    <th className="py-2.5 px-3 text-right">Opening (৳)</th>
                    <th className="py-2.5 px-3 text-right">Money In (৳)</th>
                    <th className="py-2.5 px-3 text-right">Money Out (৳)</th>
                    <th className="py-2.5 px-3 text-right">Closing Balance (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-num text-[11px]">
                  {paymentReportData.accounts_summary?.map((acc: any) => (
                    <tr key={acc.account_id}>
                      <td className="py-2 px-3 font-sans font-bold text-slate-950">{acc.account_name}</td>
                      <td className="py-2 px-3 font-sans uppercase text-[10px] text-slate-600">{acc.account_type}</td>
                      <td className="py-2 px-3 text-slate-600">{acc.account_number}</td>
                      <td className="py-2 px-3 text-right">৳{acc.opening_balance.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right font-semibold text-emerald-700">+৳{acc.total_money_in.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right font-semibold text-rose-600">-৳{acc.total_money_out.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right font-black text-slate-950">৳{acc.closing_balance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300 font-num">
                  <tr>
                    <td colSpan={3} className="py-2.5 px-3 uppercase font-sans">Total Aggregate Liquidity</td>
                    <td className="py-2.5 px-3 text-right">৳{paymentReportData.summary?.opening_balance.toLocaleString()}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-700">+৳{paymentReportData.summary?.total_money_in.toLocaleString()}</td>
                    <td className="py-2.5 px-3 text-right text-rose-600">-৳{paymentReportData.summary?.total_money_out.toLocaleString()}</td>
                    <td className="py-2.5 px-3 text-right font-black text-sm text-slate-950">৳{paymentReportData.summary?.closing_balance.toLocaleString()}</td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              {isRefreshing ? 'Loading Payment Accounts Audit...' : 'No Payment Accounts data available for your permissions.'}
            </div>
          )
        )}

        {/* REPORT 2: INVENTORY VALUATION & REORDER SHEET */}
        {activeReport === 'inventory' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                Inventory Valuation & Low-Stock Reorder Warning Sheet
              </h2>
              <p className="text-xs text-slate-500">Warehouse stock on hand, weighted average landed costs, and replenishment triggers</p>
            </div>

            <div className={`grid ${canViewCost ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'} gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs`}>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Total Stock on Hand</span>
                <p className="text-base font-black text-slate-950 font-num">{totalStockOnHand} bottles</p>
              </div>
              {canViewCost && (
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold">Total Valuation (Asset)</span>
                  <p className="text-base font-black text-emerald-600 font-num">&#2547;{totalValuation.toLocaleString()}</p>
                </div>
              )}
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Low Stock Warnings</span>
                <p className="text-base font-black text-rose-600 font-num">{lowStockItems.length} SKUs below threshold</p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-700">
                <tr>
                  <th className="py-2.5 px-3">SKU & Barcode</th>
                  <th className="py-2.5 px-3">Perfume Name</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-center">On Hand</th>
                  <th className="py-2.5 px-3 text-center">Reserved</th>
                  <th className="py-2.5 px-3 text-center">Available</th>
                  {canViewCost && <th className="py-2.5 px-3 text-right">Avg Landed Cost</th>}
                  {canViewCost && <th className="py-2.5 px-3 text-right">Total Value (&#2547;)</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {products.map((p) => {
                  const isLow = (p.stock_available ?? 0) <= (p.low_stock_threshold ?? 3);

                  return (
                    <tr key={p.id} className={isLow ? 'bg-rose-50/60' : ''}>
                      <td className="py-2 px-3 font-num font-bold text-slate-900">{p.sku}</td>
                      <td className="py-2 px-3 font-semibold text-slate-950">{p.display_name}</td>
                      <td className="py-2 px-3 text-slate-600">{p.category_name}</td>
                      <td className="py-2 px-3 text-center font-num font-bold">{p.stock_on_hand || 0}</td>
                      <td className="py-2 px-3 text-center font-num text-slate-500">{p.stock_reserved || 0}</td>
                      <td className="py-2 px-3 text-center font-num font-bold">
                        <span className={isLow ? 'text-rose-600 font-black' : 'text-slate-950'}>
                          {p.stock_available || 0}
                        </span>
                      </td>
                      {canViewCost && (
                        <td className="py-2 px-3 text-right font-num text-slate-600">&#2547;{p.avg_cost.toLocaleString()}</td>
                      )}
                      {canViewCost && (
                        <td className="py-2 px-3 text-right font-num font-bold text-slate-950">
                          &#2547;{((p.stock_on_hand || 0) * p.avg_cost).toLocaleString()}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 uppercase text-slate-900">Total Inventory Portfolio</td>
                  <td className="py-2.5 px-3 text-center font-num font-bold">{totalStockOnHand}</td>
                  <td colSpan={canViewCost ? 3 : 2} />
                  {canViewCost && (
                    <td className="py-2.5 px-3 text-right font-num font-black text-slate-950 text-sm">
                      &#2547;{totalValuation.toLocaleString()}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
            </div>
          </div>
        )}

        {/* REPORT 3: STEADFAST COURIER & RTO AUDIT */}
        {activeReport === 'courier_rto' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                Steadfast Courier Delivery Performance & RTO Loss Audit
              </h2>
              <p className="text-xs text-slate-500">Carrier dispatch volume, success rates, delivery charge variances, and RTO return charges</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs">
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Total Consignments</span>
                <p className="text-base font-black text-slate-950">{totalBookings} shipments</p>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Delivery Success Rate</span>
                <p className="text-base font-black text-emerald-600">{deliverySuccessRate.toFixed(1)}%</p>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Courier RTO Rate</span>
                <p className="text-base font-black text-rose-600">{rtoRate.toFixed(1)}% ({rtoCount} RTOs)</p>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-bold">Pending COD Clearing</span>
                <p className="text-base font-black text-blue-600 font-mono">
                  &#2547;{courierBookings.filter((b) => b.payout_status !== 'reconciled').reduce((s, b) => s + b.cod_amount, 0).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-700">
                <tr>
                  <th className="py-2.5 px-3">Consignment #</th>
                  <th className="py-2.5 px-3">Invoice #</th>
                  <th className="py-2.5 px-3">Customer & Zone</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">COD Amount</th>
                  <th className="py-2.5 px-3 text-right">Charged</th>
                  <th className="py-2.5 px-3 text-right">Actual Fee</th>
                  <th className="py-2.5 px-3 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px] font-mono">
                {courierBookings.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 px-3 font-bold text-slate-900">{b.consignment_no}</td>
                    <td className="py-2 px-3 font-semibold text-slate-950">{b.invoice_number}</td>
                    <td className="py-2 px-3 font-sans text-slate-700">{b.customer_name} ({b.destination_zone})</td>
                    <td className="py-2 px-3 text-center font-sans">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-800">
                        {b.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-slate-950">&#2547;{b.cod_amount.toLocaleString()}</td>
                    <td className="py-2 px-3 text-right text-slate-600">&#2547;{b.delivery_charge}</td>
                    <td className="py-2 px-3 text-right text-slate-600">&#2547;{b.actual_charge || b.delivery_charge}</td>
                    <td className={`py-2 px-3 text-right font-bold ${(b.variance || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {(b.variance || 0) >= 0 ? `+\u09F3${b.variance || 0}` : `-\u09F3${Math.abs(b.variance || 0)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* REPORT 4: EXECUTIVE FINANCIAL STATEMENT */}
        {activeReport === 'financial_summary' && (
          pnlReport && balanceSheetReport ? (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                Executive Financial Performance & Balance Sheet Summary
              </h2>
              <p className="text-xs text-slate-500">Consolidated P&L, operational expense distribution, and balance sheet equilibrium</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* P&L Column */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                <h3 className="font-bold uppercase text-[11px] text-slate-900 border-b pb-1">Profit & Loss Summary</h3>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Net Sales Revenue</span>
                  <span className="font-mono font-bold text-slate-950">&#2547;{pnlReport.revenue.net_revenue.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Cost of Goods Sold (COGS)</span>
                  <span className="font-mono text-rose-600">-&#2547;{pnlReport.cogs.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-1 font-bold text-blue-700 border-t">
                  <span>Gross Profit</span>
                  <span className="font-mono">&#2547;{pnlReport.gross_profit.toLocaleString()} ({pnlReport.gross_margin_percent.toFixed(1)}%)</span>
                </div>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Total Operating Overheads</span>
                  <span className="font-mono text-amber-700">-&#2547;{pnlReport.operating_expenses.total_operating_expenses.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-2 font-black text-sm text-slate-950 bg-slate-200 px-2 rounded-lg">
                  <span>Net Operating Profit</span>
                  <span className="font-mono text-emerald-700">&#2547;{pnlReport.net_operating_profit.toLocaleString()}</span>
                </div>
              </div>

              {/* Balance Sheet Column */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                <h3 className="font-bold uppercase text-[11px] text-slate-900 border-b pb-1">Balance Sheet Summary</h3>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Current Liquid Assets (Cash/Bank/MFS)</span>
                  <span className="font-mono font-bold text-slate-950">
                    &#2547;{(balanceSheetReport.assets.cash_in_hand + balanceSheetReport.assets.bank_deposits + balanceSheetReport.assets.mfs_wallets).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Perfume Stock Valuation</span>
                  <span className="font-mono font-bold text-slate-950">&#2547;{balanceSheetReport.assets.inventory_valuation.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-1 font-bold text-slate-950 border-t">
                  <span>Total Assets</span>
                  <span className="font-mono">&#2547;{balanceSheetReport.assets.total_assets.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-1 text-slate-700">
                  <span>Dubai Supplier Payables (Liabilities)</span>
                  <span className="font-mono text-rose-600">&#2547;{balanceSheetReport.liabilities.supplier_payables.toLocaleString()}</span>
                </div>
                <div className="flex justify-between py-2 font-black text-sm text-slate-950 bg-slate-200 px-2 rounded-lg">
                  <span>Owner Equity & Reserves</span>
                  <span className="font-mono text-blue-700">&#2547;{balanceSheetReport.equity.total_equity.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              {isRefreshing ? 'Loading Executive P&L & Balance Sheet...' : 'No Financial Statement data available for your permissions.'}
            </div>
          )
        )}

        {/* Authorization Footer */}
        <div className="pt-8 flex flex-wrap justify-between items-end gap-4 border-t border-slate-200 text-xs text-slate-500">
          <div>
            <p className="font-bold text-slate-700">Mirage Perfume ERP v2.0</p>
            <p className="text-[10px]">Confidential Internal Management Document</p>
          </div>
          <div className="text-right">
            <div className="w-44 border-b border-slate-400 mb-1" />
            <p className="text-[10px] uppercase font-bold text-slate-700">Authorized Signature & Seal</p>
          </div>
        </div>
      </div>
    </div>
  );
};
