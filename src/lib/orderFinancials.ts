import type {
  CourierBooking,
  CourierProviderId,
  CourierSettlementBatch,
  CustomerReturn,
  Order,
  OrderChannel,
  OrderFinancialMetrics,
  OrderPaymentMethodLabel,
  OrderPaymentStatus,
} from '../types';

export const SALES_CHANNEL_LABELS: Record<OrderChannel, string> = {
  'walk-in': 'Walk-in',
  messenger: 'Messenger',
  website: 'Website',
  whatsapp: 'WhatsApp',
  phone: 'Phone',
  other: 'Other',
};

export const COURIER_PROVIDER_LABELS: Record<CourierProviderId, string> = {
  steadfast: 'Steadfast',
  pathao: 'Pathao',
  carrybee: 'CarryBee',
};

export function normalizeOrderChannel(channel?: string | null): OrderChannel {
  const c = String(channel || '').trim().toLowerCase();
  if (c === 'walk_in' || c === 'walk-in' || c === 'pos' || c === 'showroom') return 'walk-in';
  if (c === 'website' || c === 'web' || c === 'ecommerce') return 'website';
  if (c === 'whatsapp' || c === 'wa') return 'whatsapp';
  if (c === 'phone' || c === 'call') return 'phone';
  if (c === 'other') return 'other';
  return 'messenger';
}

export function getSalesChannelLabel(channel?: string | null, channelSource?: string): string {
  const normalized = normalizeOrderChannel(channel);
  if (normalized === 'other' && channelSource && channelSource.trim()) {
    return channelSource.trim();
  }
  return SALES_CHANNEL_LABELS[normalized] || 'Messenger';
}

export function getFulfillmentDisplayLabel(order: Partial<Order>): string {
  if (order.order_type === 'merchant_fulfillment') {
    const provider = order.courier_provider
      ? COURIER_PROVIDER_LABELS[order.courier_provider] || order.courier_provider
      : 'Courier';
    return `Dropship · ${provider}`;
  }
  switch (order.fulfillment_method) {
    case 'steadfast': {
      const provider = order.courier_provider || 'steadfast';
      return COURIER_PROVIDER_LABELS[provider] || 'Steadfast';
    }
    case 'instant_delivery':
      return `Instant · ${(order.instant_delivery_provider || 'Pathao').toUpperCase()}`;
    case 'in_house':
      return 'In-house Delivery';
    case 'self_pickup':
      return 'Self Pickup';
    case 'n_a_walk_in':
      return 'Walk-in';
    default:
      return 'Steadfast';
  }
}

export interface CanonicalOrderPaymentSummary {
  paymentStatus: OrderPaymentStatus;
  paymentMethod: OrderPaymentMethodLabel;
  received: number;
  refunded: number;
  dueAmount: number;
}

export function computeOrderPaymentSummary(
  order: Partial<Order>,
  customerReturns: CustomerReturn[] = []
): CanonicalOrderPaymentSummary {
  const completedDirect = (order.payments || []).filter(
    (p) => p.status === 'completed' && p.method !== 'cod_pending' && Number(p.amount || 0) > 0
  );
  const received = completedDirect.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const refundedFromReturns = (customerReturns || [])
    .filter((r) => r.order_id === order.id)
    .reduce((sum, r) => sum + Number(r.refund_amount || 0), 0);
  const refundedFromPayments = (order.payments || [])
    .filter((p) => p.status === 'refunded')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const explicitRefunded = Number(order.refunded_amount || 0);
  const refunded = Math.max(explicitRefunded, refundedFromReturns + refundedFromPayments);

  const total = Number(order.total || 0);
  const dueAmount = Math.max(0, Math.round((total - received) * 100) / 100);

  let paymentStatus: OrderPaymentStatus;
  if (refunded > 0) {
    const referenceCollected = Math.max(received, refunded);
    paymentStatus = refunded + 0.5 < referenceCollected ? 'Partially Refunded' : 'Refunded';
  } else if (received <= 0.01) {
    paymentStatus = total <= 0.01 ? 'Paid' : 'Due';
  } else if (received + 0.5 < total) {
    paymentStatus = 'Partially Paid';
  } else {
    paymentStatus = 'Paid';
  }

  const distinctMethods = new Set<string>(
    completedDirect.map((p) => String(p.method || '').toLowerCase()).filter(Boolean)
  );

  let paymentMethod: OrderPaymentMethodLabel = 'COD';
  if (distinctMethods.size > 1) {
    paymentMethod = 'Multiple';
  } else if (distinctMethods.size === 1) {
    const only = Array.from(distinctMethods)[0];
    if (only === 'cash') paymentMethod = 'Cash';
    else if (only === 'bkash') paymentMethod = 'bKash';
    else if (only === 'nagad') paymentMethod = 'Nagad';
    else if (only === 'bank') paymentMethod = 'Bank';
    else if (only === 'card') paymentMethod = 'Card';
    else paymentMethod = 'COD';
  } else if (order.fulfillment_method === 'n_a_walk_in' && normalizeOrderChannel(order.channel) === 'walk-in') {
    paymentMethod = 'Cash';
  } else {
    paymentMethod = 'COD';
  }

  return {
    paymentStatus,
    paymentMethod,
    received: Math.round(received * 100) / 100,
    refunded: Math.round(refunded * 100) / 100,
    dueAmount: paymentStatus === 'Refunded' ? 0 : dueAmount,
  };
}

export function computeOrderFinancialMetrics(
  order: Partial<Order>,
  booking?: CourierBooking,
  customerReturns: CustomerReturn[] = [],
  settlementBatch?: CourierSettlementBatch
): OrderFinancialMetrics {
  const paymentSummary = computeOrderPaymentSummary(order, customerReturns);
  const subtotal = Number(order.subtotal || 0);
  const discountAmount = Number(order.discount_amount || 0);
  const productSales = Math.max(0, subtotal - discountAmount);
  const deliveryIncome = Number(order.delivery_charge || 0);
  const serviceIncome =
    order.extra_fee_total !== undefined
      ? Number(order.extra_fee_total || 0)
      : (order.extra_expenses || []).reduce((s, ex) => s + Number(ex.customer_fee || 0), 0);
  const grossOrderValue = Number(order.total || 0);

  const productCostCogs = (order.items || []).reduce(
    (sum, item) => sum + Number(item.unit_cost_at_sale || 0) * Number(item.quantity || 0),
    0
  );

  const isCourierOrder =
    order.order_type === 'merchant_fulfillment' ||
    order.fulfillment_method === 'steadfast' ||
    Boolean(order.courier_booked) ||
    Boolean(booking) ||
    Boolean(order.courier_provider && ['steadfast', 'pathao', 'carrybee'].includes(order.courier_provider));

  const settlementItem = settlementBatch?.items?.find(
    (it) =>
      (booking?.id && it.booking_id === booking.id) ||
      (order.id && it.order_id === order.id)
  );
  const breakdown = booking?.charge_breakdown || order.courier_charge_breakdown;

  const actualCourierRaw =
    settlementItem?.actual_courier_charge !== undefined && settlementItem?.actual_courier_charge !== null
      ? Number(settlementItem.actual_courier_charge)
      : booking?.actual_charge !== undefined && booking?.actual_charge !== null
      ? Number(booking.actual_charge)
      : order.actual_courier_charge !== undefined && order.actual_courier_charge !== null
      ? Number(order.actual_courier_charge)
      : null;

  const estimatedCourierCharge = Number(
    booking?.estimated_charge ?? order.courier_estimated_charge ?? breakdown?.estimated_total ?? 0
  );

  const courierFeeConfirmed = actualCourierRaw !== null && Number.isFinite(actualCourierRaw);
  const deliveryVariance = courierFeeConfirmed ? deliveryIncome - (actualCourierRaw as number) : null;

  const adjustmentsNet = (order.financial_adjustments || []).reduce((sum, adj) => {
    const amt = Number(adj.amount || 0);
    return sum + (adj.direction === 'increase_profit' ? amt : -amt);
  }, 0);

  const courierCodFee = isCourierOrder
    ? settlementItem?.cod_fee !== undefined
      ? Number(settlementItem.cod_fee)
      : breakdown?.cod_fee !== undefined
      ? Number(breakdown.cod_fee)
      : null
    : null;

  const courierVatFee = isCourierOrder
    ? settlementItem?.vat_fee !== undefined
      ? Number(settlementItem.vat_fee)
      : breakdown?.vat_fee !== undefined
      ? Number(breakdown.vat_fee)
      : null
    : null;

  const courierAdjustmentsFromFees = isCourierOrder
    ? settlementItem
      ? Number(settlementItem.weight_surcharge || 0) +
        Number(settlementItem.return_fee || 0) +
        Number(settlementItem.adjustment_amount || 0)
      : breakdown
      ? Number(breakdown.weight_surcharge || 0) +
        Number(breakdown.return_fee || 0) +
        Number(breakdown.discount_or_adjustment || 0)
      : null
    : null;

  const courierOrderAdjTotal = (order.financial_adjustments || [])
    .filter((a) => a.adjustment_type === 'courier_variance' || a.adjustment_type === 'fee_rebate')
    .reduce((sum, a) => sum + (a.direction === 'increase_profit' ? -Number(a.amount || 0) : Number(a.amount || 0)), 0);

  const courierOtherAdjustments =
    courierAdjustmentsFromFees !== null
      ? Math.round((courierAdjustmentsFromFees + courierOrderAdjTotal) * 100) / 100
      : courierOrderAdjTotal !== 0
      ? Math.round(courierOrderAdjTotal * 100) / 100
      : null;

  const codExpectedForPayout =
    settlementItem !== undefined
      ? Number(settlementItem.actual_cod_collected || 0)
      : order.courier_cod_amount !== undefined
      ? Number(order.courier_cod_amount)
      : booking?.cod_amount !== undefined
      ? Number(booking.cod_amount)
      : paymentSummary.dueAmount;

  const expectedNetPayout = !isCourierOrder
    ? null
    : order.status === 'cancelled' && !settlementItem
    ? null
    : settlementItem
    ? Math.round(Number(settlementItem.net_payout) * 100) / 100
    : courierFeeConfirmed
    ? Math.round((codExpectedForPayout - (actualCourierRaw as number)) * 100) / 100
    : booking?.payout_amount !== undefined && booking?.payout_amount !== null && courierFeeConfirmed
    ? Math.round(Number(booking.payout_amount) * 100) / 100
    : null;

  let actualPayoutReceived: number | null = null;
  let settlementVariance: number | null = null;
  let settlementBatchNumber: string | null = settlementBatch?.batch_number || null;
  let settlementBatchDiscrepancy: number | null = null;

  if (isCourierOrder && settlementBatch?.status === 'posted' && settlementItem) {
    const batchDiscrepancy = Number(settlementBatch.discrepancy_amount || 0);
    if (settlementBatch.items.length === 1) {
      actualPayoutReceived = Math.round(Number(settlementBatch.actual_bank_payout) * 100) / 100;
      settlementVariance =
        expectedNetPayout !== null
          ? Math.round((actualPayoutReceived - expectedNetPayout) * 100) / 100
          : Math.round(batchDiscrepancy * 100) / 100;
    } else if (Math.abs(batchDiscrepancy) <= 0.01) {
      actualPayoutReceived = Math.round(Number(settlementItem.net_payout) * 100) / 100;
      settlementVariance = 0;
    } else {
      actualPayoutReceived = null;
      settlementVariance = null;
      settlementBatchDiscrepancy = Math.round(batchDiscrepancy * 100) / 100;
    }
  } else if (isCourierOrder && booking?.payout_status === 'reconciled' && booking.payout_amount !== undefined) {
    actualPayoutReceived = Math.round(Number(booking.payout_amount) * 100) / 100;
    settlementVariance =
      expectedNetPayout !== null
        ? Math.round((actualPayoutReceived - expectedNetPayout) * 100) / 100
        : 0;
  }

  let settlementStatus: OrderFinancialMetrics['settlement_status'] = 'Not Applicable';
  if (isCourierOrder) {
    if (order.status === 'cancelled' && !settlementBatch && booking?.payout_status !== 'reconciled') {
      settlementStatus = 'Cancelled';
    } else if (settlementBatch?.status === 'posted') {
      settlementStatus =
        Math.abs(Number(settlementBatch.discrepancy_amount || 0)) > 0.01 ? 'Discrepancy' : 'Settled';
    } else if (settlementBatch?.status === 'draft') {
      settlementStatus = 'Draft Batch';
    } else if (booking?.payout_status === 'reconciled') {
      settlementStatus = 'Settled';
    } else if (booking?.payout_status === 'discrepancy') {
      settlementStatus = 'Discrepancy';
    } else {
      settlementStatus = 'Unsettled';
    }
  }

  const grossProfit = productSales + serviceIncome - productCostCogs;
  const recognizedRevenueNet =
    productSales + deliveryIncome + serviceIncome - paymentSummary.refunded;
  const netContributionProfit =
    recognizedRevenueNet -
    productCostCogs -
    (courierFeeConfirmed ? (actualCourierRaw as number) : 0) +
    adjustmentsNet;

  const marginPercent =
    grossOrderValue > 0
      ? Math.round((netContributionProfit / grossOrderValue) * 1000) / 10
      : 0;

  return {
    product_sales: Math.round(productSales * 100) / 100,
    delivery_income: Math.round(deliveryIncome * 100) / 100,
    service_income: Math.round(serviceIncome * 100) / 100,
    discount_amount: Math.round(discountAmount * 100) / 100,
    refunds_total: paymentSummary.refunded,
    net_collected: paymentSummary.received,
    outstanding_due: paymentSummary.dueAmount,
    gross_order_value: Math.round(grossOrderValue * 100) / 100,
    product_cost_cogs: Math.round(productCostCogs * 100) / 100,
    actual_courier_charge: courierFeeConfirmed ? Math.round((actualCourierRaw as number) * 100) / 100 : null,
    estimated_courier_charge: Math.round(estimatedCourierCharge * 100) / 100,
    delivery_variance:
      deliveryVariance !== null ? Math.round(deliveryVariance * 100) / 100 : null,
    courier_cod_fee: courierCodFee !== null ? Math.round(courierCodFee * 100) / 100 : null,
    courier_vat_fee: courierVatFee !== null ? Math.round(courierVatFee * 100) / 100 : null,
    courier_other_adjustments: courierOtherAdjustments,
    expected_net_payout: expectedNetPayout,
    actual_payout_received: actualPayoutReceived,
    settlement_variance: settlementVariance,
    settlement_status: settlementStatus,
    settlement_batch_number: settlementBatchNumber,
    settlement_batch_discrepancy: settlementBatchDiscrepancy,
    adjustments_net: Math.round(adjustmentsNet * 100) / 100,
    gross_profit: Math.round(grossProfit * 100) / 100,
    net_contribution_profit: Math.round(netContributionProfit * 100) / 100,
    margin_percent: marginPercent,
    courier_fee_confirmed: courierFeeConfirmed,
  };
}
