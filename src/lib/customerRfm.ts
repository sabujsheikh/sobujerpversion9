import type { Customer, CustomerRfmBreakdown, Order } from '../types';

function normalizePhoneTail(phone?: string): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  return digits.length >= 11 ? digits.slice(-11) : digits;
}

export function computeCustomerRfm(
  customer: Partial<Customer> | undefined,
  allOrders: Order[],
  manualRatings: Record<string, number> = {},
  referenceDate: Date = new Date()
): CustomerRfmBreakdown {
  const custPhoneTail = normalizePhoneTail(customer?.phone);

  const matchedOrders = (allOrders || []).filter((o) => {
    if (customer?.id && o.customer_id === customer.id) return true;
    const orderTail = normalizePhoneTail(o.customer_phone);
    return Boolean(custPhoneTail && orderTail && orderTail === custPhoneTail);
  });

  const deliveredOrders = matchedOrders.filter((o) => o.status === 'delivered');
  const rtoOrders = matchedOrders.filter((o) => o.status === 'rto' || o.status === 'returned');
  const cancelledOrders = matchedOrders.filter((o) => o.status === 'cancelled');
  const activeOrders = matchedOrders.filter((o) =>
    o.status === 'confirmed' || o.status === 'packed' || o.status === 'dispatched'
  );
  const validRevenueOrders = matchedOrders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned'
  );

  const totalOrdersCount = Math.max(matchedOrders.length, customer?.order_count || 0);
  const deliveredCount =
    matchedOrders.length > 0 ? deliveredOrders.length : customer?.completed_count || 0;
  const rtoCount =
    matchedOrders.length > 0 ? rtoOrders.length : customer?.rto_count || 0;
  const cancelledCount =
    matchedOrders.length > 0 ? cancelledOrders.length : customer?.cancelled_count || 0;
  const activeCount = activeOrders.length;

  const totalSpent =
    matchedOrders.length > 0
      ? validRevenueOrders.reduce((sum, o) => sum + Number(o.total || 0), 0)
      : Number(customer?.total_spent || 0);

  const avgOrderValue =
    validRevenueOrders.length > 0
      ? Math.round(totalSpent / validRevenueOrders.length)
      : totalOrdersCount > 0
      ? Math.round(totalSpent / totalOrdersCount)
      : 0;

  // Recency (0-30 points)
  const orderTimestamps = matchedOrders
    .map((o) => Date.parse(o.transaction_date || o.created_at))
    .filter((ms) => Number.isFinite(ms));
  const fallbackLastMs = customer?.last_order_date ? Date.parse(customer.last_order_date) : NaN;
  if (Number.isFinite(fallbackLastMs)) orderTimestamps.push(fallbackLastMs);

  let daysSinceLastOrder: number | null = null;
  if (orderTimestamps.length > 0) {
    const latestMs = Math.max(...orderTimestamps);
    daysSinceLastOrder = Math.max(
      0,
      Math.floor((referenceDate.getTime() - latestMs) / (1000 * 60 * 60 * 24))
    );
  }

  let recencyScore = 0;
  if (daysSinceLastOrder !== null) {
    if (daysSinceLastOrder <= 14) recencyScore = 30;
    else if (daysSinceLastOrder <= 30) recencyScore = 24;
    else if (daysSinceLastOrder <= 60) recencyScore = 18;
    else if (daysSinceLastOrder <= 90) recencyScore = 12;
    else if (daysSinceLastOrder <= 180) recencyScore = 6;
  }

  // Frequency (0-35 points) based on completed + active non-cancelled orders
  const completedOrActiveCount =
    matchedOrders.length > 0 ? deliveredCount + activeCount : deliveredCount;
  let frequencyScore = 0;
  if (completedOrActiveCount >= 10) frequencyScore = 35;
  else if (completedOrActiveCount >= 6) frequencyScore = 28;
  else if (completedOrActiveCount >= 3) frequencyScore = 21;
  else if (completedOrActiveCount === 2) frequencyScore = 14;
  else if (completedOrActiveCount === 1) frequencyScore = 7;

  // Monetary (0-35 points) based on non-cancelled, non-RTO spend
  let monetaryScore = 0;
  if (totalSpent >= 50000) monetaryScore = 35;
  else if (totalSpent >= 25000) monetaryScore = 28;
  else if (totalSpent >= 10000) monetaryScore = 21;
  else if (totalSpent >= 4000) monetaryScore = 14;
  else if (totalSpent > 0) monetaryScore = 7;

  const totalScore = Math.min(100, recencyScore + frequencyScore + monetaryScore);

  // Relationship & Value tiers (New, Returning, Regular, VIP)
  const relationshipTier: CustomerRfmBreakdown['relationship_tier'] =
    totalOrdersCount <= 1
      ? 'New'
      : totalScore >= 75 || deliveredCount >= 5 || totalSpent >= 30000
      ? 'VIP'
      : totalOrdersCount >= 3
      ? 'Regular'
      : 'Returning';

  const valueTier: CustomerRfmBreakdown['value_tier'] =
    totalScore >= 75 || totalSpent >= 30000
      ? 'High Value'
      : totalScore >= 50 || deliveredCount >= 3
      ? 'Loyal'
      : totalScore >= 25 || totalOrdersCount >= 1
      ? 'Growing'
      : 'Low';

  // Reliability status (explicit guardrail: new customers with 0 terminal outcomes are Unrated)
  const historicalOutcomes = deliveredCount + rtoCount + cancelledCount;
  const successRate =
    historicalOutcomes > 0 ? Math.round((deliveredCount / historicalOutcomes) * 100) : null;

  const manualRating = custPhoneTail ? manualRatings[custPhoneTail] : undefined;
  let reliabilityStatus: CustomerRfmBreakdown['reliability_status'] = 'Unrated';
  let reliabilityLabel = 'Unrated';

  if (historicalOutcomes === 0) {
    reliabilityStatus = 'Unrated';
    reliabilityLabel = 'Unrated';
  } else if (
    customer?.risk_flag ||
    rtoCount >= 2 ||
    (historicalOutcomes >= 2 && (successRate ?? 100) < 60) ||
    (manualRating !== undefined && manualRating <= 2)
  ) {
    reliabilityStatus = 'High Risk';
    reliabilityLabel =
      rtoCount > 0 ? `High Risk (${rtoCount} RTO · ${successRate}%)` : `High Risk (${successRate}%)`;
  } else if (rtoCount === 1 || cancelledCount >= 2 || (successRate ?? 100) < 85) {
    reliabilityStatus = 'Review';
    reliabilityLabel = `Review (${successRate}%)`;
  } else {
    reliabilityStatus = 'Reliable';
    reliabilityLabel = `Reliable (${successRate}%)`;
  }

  // Preferred channel & fulfillment
  const channelCounts = new Map<string, number>();
  for (const o of matchedOrders) {
    const ch = String(o.channel || 'messenger');
    channelCounts.set(ch, (channelCounts.get(ch) || 0) + 1);
  }
  let topChannel = 'Messenger';
  let topChannelCount = -1;
  for (const [ch, cnt] of channelCounts.entries()) {
    if (cnt > topChannelCount) {
      topChannelCount = cnt;
      topChannel =
        ch === 'walk-in'
          ? 'Walk-in Showroom'
          : ch === 'website'
          ? 'Website'
          : ch === 'whatsapp'
          ? 'WhatsApp'
          : ch === 'phone'
          ? 'Phone'
          : ch === 'other'
          ? 'Other'
          : 'Messenger';
    }
  }

  const steadfastCount = matchedOrders.filter((o) => o.fulfillment_method === 'steadfast').length;
  const inHouseCount = matchedOrders.filter((o) => o.fulfillment_method === 'in_house').length;
  const instantCount = matchedOrders.filter((o) => o.fulfillment_method === 'instant_delivery').length;
  const pickupCount = matchedOrders.filter((o) => o.fulfillment_method === 'self_pickup').length;
  const walkInCount = matchedOrders.filter((o) => o.fulfillment_method === 'n_a_walk_in').length;

  const preferredFulfillment =
    walkInCount > steadfastCount && walkInCount >= inHouseCount
      ? 'Walk-in Counter'
      : steadfastCount >= inHouseCount && steadfastCount >= pickupCount && steadfastCount >= instantCount
      ? 'Steadfast / Courier'
      : inHouseCount >= pickupCount && inHouseCount >= instantCount
      ? 'In-House Hand Delivery'
      : instantCount >= pickupCount
      ? 'Instant Local Rider'
      : 'Store Self-Pickup';

  return {
    customer_id: customer?.id || custPhoneTail || 'unknown',
    recency_score: recencyScore,
    frequency_score: frequencyScore,
    monetary_score: monetaryScore,
    total_score: totalScore,
    days_since_last_order: daysSinceLastOrder,
    total_orders: totalOrdersCount,
    delivered_orders: deliveredCount,
    active_orders: activeCount,
    cancelled_orders: cancelledCount,
    rto_orders: rtoCount,
    total_spent: Math.round(totalSpent * 100) / 100,
    avg_order_value: avgOrderValue,
    success_rate: successRate,
    relationship_tier: relationshipTier,
    value_tier: valueTier,
    reliability_status: reliabilityStatus,
    reliability_label: reliabilityLabel,
    preferred_channel: topChannel,
    preferred_fulfillment: preferredFulfillment,
  };
}
