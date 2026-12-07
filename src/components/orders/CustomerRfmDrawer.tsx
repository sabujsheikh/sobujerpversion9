import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Phone,
  MapPin,
  Award,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShoppingBag,
} from 'lucide-react';
import { Customer, CustomerRfmBreakdown, Order } from '../../types';
import { useApp } from '../../context/AppContext';
import { computeCustomerRfm } from '../../lib/customerRfm';
import { getSalesChannelLabel, getFulfillmentDisplayLabel } from '../../lib/orderFinancials';
import { StatusBadge } from '../common/StatusBadge';

interface CustomerRfmDrawerProps {
  open: boolean;
  order?: Order | null;
  customer?: Customer | null;
  onClose: () => void;
  onSelectOrder?: (order: Order) => void;
}

export const CustomerRfmDrawer: React.FC<CustomerRfmDrawerProps> = ({
  open,
  order,
  customer,
  onClose,
  onSelectOrder,
}) => {
  const { orders, customers, fetchCustomerRfm } = useApp();
  const [serverData, setServerData] = useState<{
    customer: Customer;
    rfm: CustomerRfmBreakdown;
    recent_orders: Order[];
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const matchedCustomer = useMemo(() => {
    if (customer) return customer;
    if (order?.customer_id) {
      const byId = customers.find((c) => c.id === order.customer_id);
      if (byId) return byId;
    }
    const phoneDigits = String(order?.customer_phone || '').replace(/\D/g, '').slice(-11);
    if (phoneDigits) {
      return customers.find((c) => c.phone.replace(/\D/g, '').slice(-11) === phoneDigits);
    }
    return undefined;
  }, [customer, order, customers]);

  useEffect(() => {
    if (!open) {
      setServerData(null);
      return;
    }
    const targetCustomerId = matchedCustomer?.id || order?.customer_id;
    if (!targetCustomerId || targetCustomerId === 'cust_walkin_anon') {
      setServerData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchCustomerRfm(targetCustomerId)
      .then((res) => {
        if (!cancelled) setServerData(res);
      })
      .catch(() => {
        if (!cancelled) setServerData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, matchedCustomer?.id, order?.customer_id, fetchCustomerRfm]);

  const fallbackRfm = useMemo(() => {
    const fallbackCust: Partial<Customer> = matchedCustomer || {
      id: order?.customer_id,
      name: order?.customer_name || 'Customer',
      phone: order?.customer_phone || '',
    };
    return computeCustomerRfm(fallbackCust, orders);
  }, [matchedCustomer, order, orders]);

  const fallbackOrders = useMemo(() => {
    const phoneDigits = String(matchedCustomer?.phone || order?.customer_phone || '')
      .replace(/\D/g, '')
      .slice(-11);
    const cid = matchedCustomer?.id || order?.customer_id;
    return orders
      .filter((o) => {
        if (cid && o.customer_id === cid) return true;
        const tail = (o.customer_phone || '').replace(/\D/g, '').slice(-11);
        return Boolean(phoneDigits && tail && tail === phoneDigits);
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 15);
  }, [matchedCustomer, order, orders]);

  if (!open) return null;

  const activeCustomer = serverData?.customer || matchedCustomer;
  const rfm = serverData?.rfm || fallbackRfm;
  const recentOrders = serverData?.recent_orders || fallbackOrders;

  const displayName = activeCustomer?.name || order?.customer_name || 'Customer';
  const displayPhone = activeCustomer?.phone || order?.customer_phone || '—';
  const displayAddress =
    activeCustomer?.addresses?.[0]?.address_text ||
    order?.delivery_address_text ||
    'Showroom / Walk-in';

  const reliabilityTone =
    rfm.reliability_status === 'High Risk'
      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
      : rfm.reliability_status === 'Review'
      ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : rfm.reliability_status === 'Reliable'
      ? 'bg-[#ECFDF3] text-[#065F46] border-[#A7F3D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-[var(--surface)] border-l border-[var(--border)] h-full overflow-y-auto shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[var(--surface)] border-b border-[var(--border)] px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[var(--text)]">{displayName}</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30">
                {rfm.relationship_tier}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                {rfm.value_tier}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${reliabilityTone}`}>
                {rfm.reliability_label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] mt-1.5 tabular-nums">
              <span className="flex items-center gap-1">
                <Phone className="w-3 h-3" />
                {displayPhone}
              </span>
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {displayAddress}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
            aria-label="Close customer RFM drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* RFM Score Card */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[var(--text)]">
                <Award className="w-4 h-4 text-[var(--accent)]" />
                <span>Customer RFM Profile (0–100)</span>
                {loading && <span className="text-[10px] font-normal text-[var(--text-muted)]">Syncing...</span>}
              </div>
              <div className="text-xl font-extrabold text-[var(--accent)] tabular-nums">
                {rfm.total_score} <span className="text-xs font-medium text-[var(--text-muted)]">/ 100</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Recency (0–30)</div>
                <div className="text-base font-bold text-[var(--text)] tabular-nums mt-0.5">{rfm.recency_score}</div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                  {rfm.days_since_last_order !== null ? `${rfm.days_since_last_order}d ago` : 'No orders'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Frequency (0–35)</div>
                <div className="text-base font-bold text-[var(--text)] tabular-nums mt-0.5">{rfm.frequency_score}</div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                  {rfm.delivered_orders} delivered / {rfm.total_orders} total
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Monetary (0–35)</div>
                <div className="text-base font-bold text-[var(--text)] tabular-nums mt-0.5">{rfm.monetary_score}</div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                  ৳{rfm.total_spent.toLocaleString()} lifetime
                </div>
              </div>
            </div>
          </div>

          {/* Lifetime KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Lifetime Spend</div>
              <div className="text-sm font-bold text-[var(--text)] tabular-nums mt-0.5">
                ৳{rfm.total_spent.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Avg Order (AOV)</div>
              <div className="text-sm font-bold text-[var(--text)] tabular-nums mt-0.5">
                ৳{rfm.avg_order_value.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Delivery Rate</div>
              <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {rfm.success_rate !== null ? `${rfm.success_rate}%` : 'Unrated'}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">RTO / Cancelled</div>
              <div className="text-sm font-bold text-[var(--text)] tabular-nums mt-0.5">
                {rfm.rto_orders} / {rfm.cancelled_orders}
              </div>
            </div>
          </div>

          {/* Preferences */}
          <div className="grid grid-cols-2 gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]">
            <div>
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Preferred Channel</div>
              <div className="font-semibold text-[var(--text)] mt-0.5 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                {rfm.preferred_channel}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Preferred Fulfillment</div>
              <div className="font-semibold text-[var(--text)] mt-0.5 flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[var(--accent)]" />
                {rfm.preferred_fulfillment}
              </div>
            </div>
          </div>

          {/* Order History */}
          <div className="border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[var(--surface-sunken)] border-b border-[var(--border)] flex items-center justify-between">
              <span className="font-bold text-[var(--text)]">Recent Orders ({recentOrders.length})</span>
              <span className="text-[10px] text-[var(--text-muted)]">
                {rfm.active_orders} in-progress · {rfm.delivered_orders} delivered
              </span>
            </div>
            <div className="divide-y divide-[var(--border)] max-h-80 overflow-y-auto">
              {recentOrders.length === 0 ? (
                <div className="p-6 text-center text-[var(--text-muted)]">
                  No historical orders found for this customer.
                </div>
              ) : (
                recentOrders.map((ord) => (
                  <div
                    key={ord.id}
                    onClick={() => onSelectOrder?.(ord)}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                      onSelectOrder ? 'hover:bg-[var(--surface-hover)] cursor-pointer' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--text)] tabular-nums">{ord.invoice_number}</span>
                        <StatusBadge status={ord.status} size="sm" />
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {new Date(ord.created_at).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}{' '}
                        · {getSalesChannelLabel(ord.channel, ord.channel_source)} · {getFulfillmentDisplayLabel(ord)}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums font-bold text-[var(--text)]">
                      ৳{Number(ord.total || 0).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
