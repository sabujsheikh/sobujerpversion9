import { Order, Customer, CustomerReturn } from '../../types';
import { computeCustomerRfm } from '../../lib/customerRfm';
import {
  computeOrderPaymentSummary,
  getFulfillmentDisplayLabel,
  getSalesChannelLabel,
} from '../../lib/orderFinancials';

export const PAGE_SIZE_OPTIONS = [25, 50, 100, 500, 1000, 0];
export const ALL_ORDERS_PAGE_SIZE_OPTIONS = [8, 15, 25, 50, 100, 0];

export function shortInvoiceRef(invoiceNumber?: string): string {
  const raw = String(invoiceNumber || '').trim();
  if (!raw) return '—';
  const parts = raw.split('-');
  const tail = parts[parts.length - 1] || raw;
  return tail.startsWith('#') ? tail : `#${tail}`;
}

export function isEligibleCustomerProfile(
  order?: Partial<Order> | null,
  matchedCustomer?: Partial<Customer> | null
): boolean {
  if (!order && !matchedCustomer) return false;
  if (order?.customer_id === 'cust_walkin_anon') return false;
  if (matchedCustomer?.id === 'cust_walkin_anon' || matchedCustomer?.is_anonymous) return false;
  const rawName = String(matchedCustomer?.name || order?.customer_name || '').trim();
  if (/^walk-in customer$/i.test(rawName)) return false;
  const rawPhone = String(matchedCustomer?.phone || order?.customer_phone || '').trim();
  if (!rawPhone || rawPhone === '—' || rawPhone === '-') return false;
  const digits = rawPhone.replace(/\D/g, '');
  return digits.length >= 10;
}

export {
  computeOrderPaymentSummary,
  getFulfillmentDisplayLabel,
  getSalesChannelLabel,
};

export const paymentMethodLabel = (method: string): string => {
  switch (method) {
    case 'cash': return 'Cash';
    case 'bkash': return 'bKash';
    case 'nagad': return 'Nagad';
    case 'bank': return 'Bank';
    case 'card': return 'Card';
    case 'cod_pending': return 'COD';
    default: return method;
  }
};

export const paymentAccountLabel = (accountId?: string): string => {
  switch (accountId) {
    case 'acc_cash': return 'Till (Cash)';
    case 'acc_bkash': return 'bKash Wallet';
    case 'acc_nagad': return 'Nagad Wallet';
    case 'acc_bank': return 'Business Bank Account';
    case 'acc_bank_personal': return 'Personal Bank Account';
    case 'acc_courier_rec': return 'Courier Receivable';
    case 'acc_cust_rec': return 'Customer Receivable';
    case 'acc_cust_adv': return 'Customer Advances';
    default: return accountId ? accountId.replace('acc_', '') : '';
  }
};

export const fulfillmentLabel = (order: Order): string => getFulfillmentDisplayLabel(order);

export const orderPaymentsReceived = (order: Order): number =>
  computeOrderPaymentSummary(order).received;

export const orderRefunded = (order: Order, customerReturns: CustomerReturn[] = []): number =>
  computeOrderPaymentSummary(order, customerReturns).refunded;

export const orderPaymentState = (order: Order, customerReturns: CustomerReturn[] = []): {
  state: 'unpaid' | 'partial' | 'paid' | 'refunded' | 'partial_refund';
  label: string;
  received: number;
} => {
  const summary = computeOrderPaymentSummary(order, customerReturns);
  if (summary.paymentStatus === 'Partially Refunded') {
    return { state: 'partial_refund', label: 'Partially Refunded', received: summary.received };
  }
  if (summary.paymentStatus === 'Refunded') {
    return { state: 'refunded', label: 'Refunded', received: summary.received };
  }
  if (summary.paymentStatus === 'Due') {
    return { state: 'unpaid', label: summary.dueAmount > 0 ? `Due ৳${summary.dueAmount.toLocaleString()}` : 'Due', received: summary.received };
  }
  if (summary.paymentStatus === 'Partially Paid') {
    return { state: 'partial', label: `Due ৳${Math.round(summary.dueAmount).toLocaleString()}`, received: summary.received };
  }
  return { state: 'paid', label: 'Paid', received: summary.received };
};

export const orderCodStatus = (order: Order, customerReturns: CustomerReturn[] = []): {
  tone: 'amber' | 'green' | 'red';
  label: string;
} => {
  const summary = computeOrderPaymentSummary(order, customerReturns);
  if (summary.paymentStatus === 'Refunded') return { tone: 'red', label: 'Refunded' };
  if (summary.paymentStatus === 'Partially Refunded') return { tone: 'amber', label: 'Partially Refunded' };
  if (order.fulfillment_method === 'steadfast' && summary.paymentStatus === 'Due') {
    return { tone: 'amber', label: 'COD' };
  }
  if (summary.paymentStatus === 'Due') {
    return { tone: 'amber', label: summary.dueAmount > 0 ? `Due ৳${summary.dueAmount.toLocaleString()}` : 'Due' };
  }
  if (summary.paymentStatus === 'Partially Paid') {
    return { tone: 'amber', label: `Partially Paid · Due ৳${Math.round(summary.dueAmount).toLocaleString()}` };
  }
  return { tone: 'green', label: 'Paid' };
};

export const getRelativeTime = (dateStr: string): string => {
  const now = new Date();
  const past = new Date(dateStr);
  const diffMs = now.getTime() - past.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 45) return `${Math.max(1, diffSec)}s ago`;
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return past.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export const getCustomerStats = (
  phone: string,
  _currentOrderId: string | undefined,
  customers: Customer[],
  orders: Order[],
  customerRatings: Record<string, number> = {}
) => {
  const normalizedPhone = phone.replace(/[^0-9]/g, '');
  const cust = customers.find(
    c => c.phone === normalizedPhone || (normalizedPhone.length >= 11 && c.phone.endsWith(normalizedPhone.slice(-11)))
  );
  const rfm = computeCustomerRfm(cust || { phone: normalizedPhone }, orders, customerRatings);
  const customerOrders = orders.filter(
    o => {
      const oPhone = o.customer_phone.replace(/[^0-9]/g, '');
      return (oPhone && oPhone === normalizedPhone) || (cust && o.customer_id === cust.id);
    }
  );
  const currentRating =
    customerRatings[normalizedPhone] ||
    (rfm.reliability_status === 'High Risk' ? 2 : rfm.success_rate !== null && rfm.success_rate >= 80 ? 5 : 4);

  return {
    total: Math.max(rfm.total_orders, 1),
    completed: rfm.delivered_orders,
    pending: rfm.active_orders,
    cancelled: rfm.cancelled_orders,
    refunded: rfm.rto_orders,
    successRate: rfm.success_rate,
    isNew: rfm.reliability_status === 'Unrated',
    totalSpend: rfm.total_spent,
    avgOrderValue: rfm.avg_order_value,
    preferredChannel: rfm.preferred_channel,
    preferredFulfillment: rfm.preferred_fulfillment,
    currentRating,
    isRisk: rfm.reliability_status === 'High Risk',
    rfm,
    rawCustomer: cust,
    allOrders: customerOrders,
  };
};

export const buildOrdersSyncSignature = (orders: Order[]): string =>
  orders
    .map(
      (o) =>
        `${o.id}:${o.status}:${o.updated_at || o.created_at || ''}:${o.order_timing || ''}:${o.courier_booked ? 1 : 0}:${o.moved_to_today_at || ''}`
    )
    .join('|');

