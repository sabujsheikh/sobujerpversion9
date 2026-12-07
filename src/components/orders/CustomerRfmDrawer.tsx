import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Phone,
  MapPin,
  Award,
  Crown,
} from 'lucide-react';
import { Customer, CustomerRfmBreakdown, Order } from '../../types';
import { useApp } from '../../context/AppContext';
import { computeCustomerRfm } from '../../lib/customerRfm';
import { getSalesChannelLabel, getFulfillmentDisplayLabel } from '../../lib/orderFinancials';
import { isEligibleCustomerProfile, shortInvoiceRef } from './orderHelpers';

interface CustomerRfmDrawerProps {
  open: boolean;
  order?: Order | null;
  customer?: Customer | null;
  onClose: () => void;
  onSelectOrder?: (order: Order) => void;
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  confirmed: 'Confirmed',
  packed: 'Packed',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rto: 'RTO',
  returned: 'RTO',
};

const MEMBERSHIP_TIER_DISPLAY: Record<string, { label: string; cls: string }> = {
  platinum: {
    label: 'Platinum Member',
    cls: 'bg-[#EEF2F7] text-[#193653] border-[#CBD5E1] dark:bg-sky-500/15 dark:text-sky-200 dark:border-sky-500/30',
  },
  gold: {
    label: 'Gold Member',
    cls: 'bg-[#FFF5DF] text-[#946200] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  silver: {
    label: 'Silver Member',
    cls: 'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

export const CustomerRfmDrawer: React.FC<CustomerRfmDrawerProps> = ({
  open,
  order,
  customer,
  onClose,
  onSelectOrder,
}) => {
  const { orders, customers, fetchCustomerRfm } = useApp();
  const fetchRfmRef = React.useRef(fetchCustomerRfm);
  fetchRfmRef.current = fetchCustomerRfm;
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
    if (phoneDigits.length >= 10) {
      return customers.find((c) => c.phone.replace(/\D/g, '').slice(-11) === phoneDigits);
    }
    return undefined;
  }, [customer, order, customers]);

  const profileAllowed = useMemo(
    () => isEligibleCustomerProfile(order, matchedCustomer),
    [order, matchedCustomer]
  );

  useEffect(() => {
    if (!open || !profileAllowed) {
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
    fetchRfmRef
      .current(targetCustomerId)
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
  }, [open, profileAllowed, matchedCustomer?.id, order?.customer_id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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

  if (!open || !profileAllowed) return null;

  const activeCustomer = serverData?.customer || matchedCustomer;
  const rfm = serverData?.rfm || fallbackRfm;
  const recentOrders = serverData?.recent_orders || fallbackOrders;

  const displayName = activeCustomer?.name || order?.customer_name || 'Customer';
  const displayPhone = activeCustomer?.phone || order?.customer_phone || '—';
  const displayAddress =
    activeCustomer?.addresses?.[0]?.address_text ||
    order?.delivery_address_text ||
    'Showroom / Walk-in';

  const membershipTier =
    activeCustomer?.membership_enrolled && activeCustomer?.membership_tier
      ? MEMBERSHIP_TIER_DISPLAY[activeCustomer.membership_tier] || null
      : activeCustomer?.membership_tier
      ? MEMBERSHIP_TIER_DISPLAY[activeCustomer.membership_tier] || null
      : null;

  const reliabilityTone =
    rfm.reliability_status === 'High Risk'
      ? 'bg-[#FFF0EF] text-[#AD3535] border-[#FECACA] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
      : rfm.reliability_status === 'Review'
      ? 'bg-[#FFF5DF] text-[#946200] border-[#FDE68A] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : rfm.reliability_status === 'Reliable'
      ? 'bg-[#EAF6EF] text-[#16794B] border-[#BBF7D0] dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : 'bg-[#F0F2F5] text-[#536273] border-[#E4E8EE] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Dhaka',
    });

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#101828]/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Customer profile"
        className="w-[min(485px,94vw)] h-full bg-[#FFFFFF] dark:bg-[var(--surface)] border-l border-[#E4E8EE] dark:border-[var(--border)] shadow-[-10px_0_30px_rgba(16,24,40,0.15)] overflow-y-auto p-[17px] text-[#202B38] dark:text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E4E8EE] dark:border-[var(--border)] pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-[16px] font-bold text-[#202B38] dark:text-[var(--text)] leading-tight">
                {displayName}
              </h2>
              <span className="inline-flex items-center rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold bg-[#EDF4FB] text-[#245A8D] border border-[#CFE0F2] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
                {rfm.relationship_tier}
              </span>
              {membershipTier && (
                <span
                  className={`inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold border ${membershipTier.cls}`}
                  title={
                    activeCustomer?.membership_points !== undefined
                      ? `${activeCustomer.membership_points} points`
                      : undefined
                  }
                >
                  <Crown className="w-2.5 h-2.5" />
                  <span>{membershipTier.label}</span>
                  {activeCustomer?.membership_number ? ` · ${activeCustomer.membership_number}` : ''}
                </span>
              )}
              <span className={`inline-flex items-center rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold border ${reliabilityTone}`}>
                {rfm.reliability_label}
              </span>
            </div>

            <div className="text-[11px] text-[#667085] dark:text-[var(--text-secondary)] mt-1.5 flex items-center gap-1.5 font-num">
              <Phone className="w-3 h-3 shrink-0" />
              <span>{displayPhone}</span>
            </div>
            <div className="text-[11px] text-[#667085] dark:text-[var(--text-secondary)] mt-1 flex items-center gap-1.5">
              <MapPin className="w-3 h-3 shrink-0" />
              <span className="truncate">{displayAddress}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-[30px] px-2.5 rounded-[6px] border border-[#E4E8EE] dark:border-[var(--border)] bg-[#FFFFFF] dark:bg-[var(--surface)] text-[#475467] dark:text-[var(--text-secondary)] hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] text-[11px] inline-flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Close customer RFM drawer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* RFM Panel */}
        <div className="bg-[#F7F8FA] dark:bg-[var(--surface-sunken)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[9px] p-3 my-3">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 text-[12px] font-bold text-[#202B38] dark:text-[var(--text)]">
              <Award className="w-3.5 h-3.5 text-[#193653] dark:text-[var(--accent)]" />
              <span>Customer RFM Profile (0–100)</span>
              {loading && (
                <span className="text-[10px] font-normal text-[#667085] dark:text-[var(--text-muted)]">
                  Syncing...
                </span>
              )}
            </div>
            <strong className="text-[13px] font-bold text-[#193653] dark:text-[var(--accent)] font-num">
              {rfm.total_score} / 100
            </strong>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-[7px]">
            <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[7px] p-2">
              <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
                Recency (0–30)
              </div>
              <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-none">
                {rfm.recency_score}
              </div>
              <div className="text-[10.5px] text-[#667085] dark:text-[var(--text-muted)] mt-1.5">
                {rfm.days_since_last_order !== null ? `${rfm.days_since_last_order}d ago` : 'Recent purchase'}
              </div>
            </div>

            <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[7px] p-2">
              <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
                Frequency (0–35)
              </div>
              <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-none">
                {rfm.frequency_score}
              </div>
              <div className="text-[10.5px] text-[#667085] dark:text-[var(--text-muted)] mt-1.5">
                {rfm.delivered_orders} delivered / {rfm.total_orders} total
              </div>
            </div>

            <div className="bg-[#FFFFFF] dark:bg-[var(--surface)] border border-[#E4E8EE] dark:border-[var(--border)] rounded-[7px] p-2">
              <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
                Monetary (0–35)
              </div>
              <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-none">
                {rfm.monetary_score}
              </div>
              <div className="text-[10.5px] text-[#667085] dark:text-[var(--text-muted)] mt-1.5 font-num">
                ৳{Math.round(rfm.total_spent).toLocaleString()} lifetime
              </div>
            </div>
          </div>
        </div>

        {/* 2x2 Metrics Grid */}
        <div className="grid grid-cols-2 gap-2 my-3">
          <div className="border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] p-2.5">
            <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
              Lifetime Spend
            </div>
            <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-tight">
              ৳{Math.round(rfm.total_spent).toLocaleString()}
            </div>
          </div>

          <div className="border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] p-2.5">
            <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
              Average Order Value
            </div>
            <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-tight">
              ৳{Math.round(rfm.avg_order_value).toLocaleString()}
            </div>
          </div>

          <div className="border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] p-2.5">
            <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
              Delivery Rate
            </div>
            <div className="text-[17px] font-bold text-[#16794B] dark:text-emerald-400 font-num mt-1 leading-tight">
              {rfm.success_rate !== null ? `${rfm.success_rate}%` : 'Unrated'}
            </div>
          </div>

          <div className="border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] p-2.5">
            <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
              RTO / Cancelled
            </div>
            <div className="text-[17px] font-bold text-[#202B38] dark:text-[var(--text)] font-num mt-1 leading-tight">
              {rfm.rto_orders} / {rfm.cancelled_orders}
            </div>
          </div>
        </div>

        {/* Preferred Channel / Fulfillment */}
        <div className="border border-[#E4E8EE] dark:border-[var(--border)] rounded-[8px] p-2.5 mb-3">
          <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)]">
            Preferred Channel / Fulfillment
          </div>
          <div className="text-[12px] font-bold text-[#202B38] dark:text-[var(--text)] mt-1">
            {rfm.preferred_channel} · {rfm.preferred_fulfillment}
          </div>
        </div>

        {/* Recent Orders */}
        <div className="text-[9.5px] font-semibold uppercase text-[#667085] dark:text-[var(--text-muted)] mt-3 mb-1.5 flex items-center justify-between">
          <span>Recent Orders</span>
          <span className="font-normal normal-case text-[10.5px]">
            {rfm.active_orders} active · {rfm.delivered_orders} delivered
          </span>
        </div>

        <div>
          {recentOrders.length === 0 ? (
            <div className="py-4 text-[11px] text-[#667085] dark:text-[var(--text-muted)] border-t border-[#E4E8EE] dark:border-[var(--border)]">
              No recent orders.
            </div>
          ) : (
            recentOrders.map((ord) => {
              const statusLabel = ORDER_STATUS_LABEL[ord.status] || ord.status;
              return (
                <div
                  key={ord.id}
                  onClick={() => onSelectOrder?.(ord)}
                  className={`border-t border-[#E4E8EE] dark:border-[var(--border)] py-[9px] ${
                    onSelectOrder
                      ? 'hover:bg-[#F8FAFC] dark:hover:bg-[var(--surface-hover)] cursor-pointer px-1 -mx-1 rounded'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <strong className="font-semibold text-[#202B38] dark:text-[var(--text)] font-num">
                      <span title={ord.invoice_number}>{shortInvoiceRef(ord.invoice_number)}</span> · {statusLabel}
                    </strong>
                    <strong className="font-semibold text-[#202B38] dark:text-[var(--text)] font-num">
                      ৳{Math.round(Number(ord.total || 0)).toLocaleString()}
                    </strong>
                  </div>
                  <div className="text-[11px] text-[#667085] dark:text-[var(--text-secondary)] mt-1">
                    {formatDate(ord.created_at)} · {getSalesChannelLabel(ord.channel, ord.channel_source)} ·{' '}
                    {getFulfillmentDisplayLabel(ord)}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
