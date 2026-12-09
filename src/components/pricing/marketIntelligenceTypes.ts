export type MarketAvailability = 'available' | 'out_of_stock';
export type MarketMatchStatus = 'matched' | 'unmatched';

export interface MarketCompetitor {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface MarketProductSummary {
  id: string;
  sku: string;
  barcode?: string;
  brand: string;
  name?: string;
  display_name: string;
  concentration?: string;
  size_variant?: string;
  category_name?: string;
  selling_price: number;
  regular_price?: number;
  active?: boolean;
}

export interface MarketCompetitorPrice {
  id: string;
  tracked_product_id?: string | null;
  product_id: string | null;
  product_name: string;
  sku: string;
  competitor_id?: string;
  competitor_name: string;
  competitor_product_name?: string;
  price?: number;
  competitor_price: number;
  observation_date?: string;
  recorded_at: string;
  source_link?: string;
  competitor_url?: string;
  availability?: MarketAvailability;
  in_stock?: boolean;
  match_status?: MarketMatchStatus;
  matching_status?: 'matched' | 'unmatched';
  notes?: string;
}

export interface MarketIntelligenceWorkspaceResponse {
  tracked_product_ids: string[];
  competitors: MarketCompetitor[];
  competitor_prices: MarketCompetitorPrice[];
  suggested_price_adjustment_percent: number;
}

export function isValidClientSourceUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeClientObservationDate(obs: {
  observation_date?: string;
  recorded_at?: string;
}): string {
  if (obs.observation_date && /^\d{4}-\d{2}-\d{2}$/.test(obs.observation_date)) {
    return obs.observation_date;
  }
  if (obs.recorded_at && /^\d{4}-\d{2}-\d{2}/.test(obs.recorded_at)) {
    return obs.recorded_at.slice(0, 10);
  }
  return '';
}

export function isObservationMatched(obs: MarketCompetitorPrice): boolean {
  if (obs.match_status === 'unmatched' || obs.matching_status === 'unmatched') {
    return false;
  }
  return Boolean(obs.product_id || obs.tracked_product_id);
}

export function isObservationAvailable(obs: MarketCompetitorPrice): boolean {
  if (obs.availability === 'out_of_stock' || obs.in_stock === false) {
    return false;
  }
  return true;
}

export function getObservationPrice(obs: MarketCompetitorPrice): number {
  const val = Number(obs.price ?? obs.competitor_price ?? 0);
  return Number.isFinite(val) ? val : 0;
}

/**
 * (Competitor Price - My Price) / My Price * 100
 */
export function calculateClientPriceDiffPercent(
  competitorPrice: number,
  myPrice: number
): number | null {
  if (!Number.isFinite(competitorPrice) || competitorPrice <= 0) return null;
  if (!Number.isFinite(myPrice) || myPrice <= 0) return null;
  const pct = ((competitorPrice - myPrice) / myPrice) * 100;
  return Math.round(pct * 10) / 10;
}

export function formatSignedPercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'N/A';
  if (pct === 0) return '0.0%';
  return pct > 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`;
}

/**
 * Suggested Price formula:
 * 1. Only Matched & Available prices
 * 2. Average (arithmetic mean)
 * 3. Apply Global Setting %
 * 4. Single rounded integer
 * 5. null ("N/A") if no eligible prices
 */
export function calculateClientSuggestedPrice(
  observations: MarketCompetitorPrice[],
  adjustmentPercent: number
): { suggestedPrice: number | null; marketAverage: number | null; eligibleCount: number } {
  const eligible: number[] = [];
  for (const obs of observations) {
    if (!isObservationMatched(obs)) continue;
    if (!isObservationAvailable(obs)) continue;
    const p = getObservationPrice(obs);
    if (p > 0) eligible.push(p);
  }
  if (eligible.length === 0) {
    return { suggestedPrice: null, marketAverage: null, eligibleCount: 0 };
  }
  const avg = eligible.reduce((s, v) => s + v, 0) / eligible.length;
  const pct = Number.isFinite(adjustmentPercent) ? adjustmentPercent : 0;
  const adjusted = avg * (1 + pct / 100);
  return {
    suggestedPrice: Math.max(1, Math.round(adjusted)),
    marketAverage: Math.round(avg),
    eligibleCount: eligible.length,
  };
}
