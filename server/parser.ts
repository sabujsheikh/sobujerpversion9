import { db } from './db';
import { Product } from '../src/types';
import { GoogleGenAI } from '@google/genai';
import {
  convertBengaliDigits,
  extractBdPhoneFromText,
  isValidBdPhone,
  normalizeBdPhone,
} from '../src/lib/phone';

export interface ParsedItemCandidate {
  raw_line: string;
  raw_product_name?: string;
  matched_product_id?: string;
  matched_product?: Product;
  product_name: string;
  stated_amount: number;
  unit_price: number;
  quantity: number;
  confidence: 'high' | 'medium' | 'unmatched' | 'ambiguous';
  candidates?: { id: string; name: string; price: number }[];
}

export interface ParsedExtraExpense {
  preset_type: 'gift_wrapping' | 'special_packaging' | 'rush_fee' | 'custom';
  label: string;
  customer_fee: number;
  raw_line?: string;
}

export interface ParseResult {
  customer_name: string;
  phone: string;
  address: string;
  delivery_charge: number;
  extra_expenses?: ParsedExtraExpense[];
  extra_fee_total?: number;
  advance_paid?: number;
  advance_method?: 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';
  advance_ref?: string;
  is_full_prepaid?: boolean;
  payable_due?: number;
  stated_total: number;
  calculated_total: number;
  items: ParsedItemCandidate[];
  total_mismatch: boolean;
  total_mismatch_message?: string;
  raw_text: string;
  parser_used: 'rule_based' | 'gemini_ai';
  fulfillment_method?: 'steadfast' | 'instant_delivery' | 'in_house' | 'self_pickup';
  instant_delivery_provider?: 'pathao' | 'uber' | 'other';
  order_type?: 'direct_sale' | 'merchant_fulfillment';
  merchant_name?: string;
  merchant_id?: string;
  parcel_id?: string;
  end_customer_name?: string;
  order_timing?: 'today' | 'scheduled' | 'pre_order';
  scheduled_date?: string;
  timing_reason?: string;
}

export function detectOrderTiming(
  rawText: string,
  _items?: ParsedItemCandidate[]
): {
  order_timing: 'today' | 'scheduled' | 'pre_order';
  scheduled_date?: string;
  timing_reason?: string;
} {
  const lower = rawText.toLowerCase();

  // 1. Explicit Pre-order keywords in text (e.g. "preorder", "advance booking")
  const preOrderKeywords = [
    'preorder',
    'pre-order',
    'pre order',
    'advance booking',
    'booking only',
    'pre-booking',
    'pre booking',
  ];
  for (const kw of preOrderKeywords) {
    if (new RegExp(`\\b${kw.replace('-', '[- ]?')}\\b`, 'i').test(lower)) {
      return {
        order_timing: 'pre_order',
        timing_reason: `Detected pre-order keyword "${kw}" in message`,
      };
    }
  }

  // 2. Scheduled delivery patterns:
  // e.g. "deliver on 2026-03-25", "deliver date: 25/03/2026", "deliver on Sunday", "deliver tomorrow"
  const dateRegex = /\b(?:deliver(?:y)?|send|ship(?:ment)?|schedule(?:d)?|date)\s*(?:on|date|at|for)?\s*[-:=]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\b(?:tomorrow|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b)/i;
  const dateMatch = rawText.match(dateRegex);

  if (dateMatch) {
    const rawDateStr = dateMatch[1].toLowerCase().trim();
    let detectedIsoDate: string | undefined;

    if (rawDateStr === 'tomorrow') {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      detectedIsoDate = d.toISOString().split('T')[0];
    } else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(rawDateStr)) {
      detectedIsoDate = rawDateStr.replace(/\//g, '-');
    } else if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(rawDateStr)) {
      const [d, m, y] = rawDateStr.split(/[-/]/);
      detectedIsoDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }

    if (detectedIsoDate) {
      return {
        order_timing: 'scheduled',
        scheduled_date: detectedIsoDate,
        timing_reason: `Customer requested scheduled delivery for ${detectedIsoDate}`,
      };
    }
  }

  if (/\b(?:scheduled|future\s*delivery|later\s*date)\b/i.test(lower)) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split('T')[0];
    return {
      order_timing: 'scheduled',
      scheduled_date: tomorrowStr,
      timing_reason: 'Detected request for scheduled delivery',
    };
  }

  // 4. Default is strictly 'today'
  return {
    order_timing: 'today',
  };
}

function normalizeStr(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function calculateFuzzyScore(target: string, query: string): number {
  const normTarget = normalizeStr(target);
  const normQuery = normalizeStr(query);

  if (normTarget === normQuery) return 100;
  if (normTarget.includes(normQuery)) return 85;

  const stopWords = new Set(['in', 'the', 'of', 'and', 'for', 'with']);
  const queryWords = normQuery.split(' ').filter(w => w.length > 1 && !stopWords.has(w));
  const targetWords = normTarget.split(' ').filter(w => w.length > 1 && !stopWords.has(w));

  if (queryWords.length === 0) return 0;

  let matchedWords = 0;
  for (const qw of queryWords) {
    if (targetWords.some(tw => tw.includes(qw) || qw.includes(tw))) {
      matchedWords++;
    }
  }

  return (matchedWords / queryWords.length) * 70;
}

function productAcronyms(product: Product): string[] {
  const aliases = new Set<string>();
  const sourceNames = [product.name, product.display_name];
  for (const source of sourceNames) {
    const parentheticalAliases = source.match(/\(([a-z0-9]+)\)/gi) || [];
    for (const alias of parentheticalAliases) aliases.add(normalizeStr(alias.slice(1, -1)));
    const baseSource = source.replace(/\([^)]*\)/g, ' ');
    const words = baseSource.match(/[a-z0-9]+/gi) || [];
    const initials = words.map(word => word[0]).join('').toLowerCase();
    if (initials.length >= 3) aliases.add(initials);
  }
  return Array.from(aliases);
}

function calculateAcronymScore(product: Product, query: string): number {
  const queryWords = normalizeStr(query).split(' ');
  const aliases = productAcronyms(product);
  const aliasMatch = aliases.some(alias => queryWords.includes(alias));
  if (!aliasMatch) return 0;
  const concentration = normalizeStr(product.concentration);
  return queryWords.includes(concentration) ? 100 : 88;
}

export function matchProduct(rawText: string, statedAmount: number): {
  matched_product?: Product;
  confidence: 'high' | 'medium' | 'unmatched' | 'ambiguous';
  candidates: { id: string; name: string; price: number }[];
  quantity: number;
  unit_price: number;
} {
  const allProds = Array.from(db.products.values()).filter(p => p.active);
  const scored: { prod: Product; score: number }[] = [];

  for (const p of allProds) {
    const nameScore = calculateFuzzyScore(p.name, rawText);
    const brandNameScore = calculateFuzzyScore(`${p.brand} ${p.name}`, rawText);
    const displayScore = calculateFuzzyScore(p.display_name, rawText);
    const skuScore = normalizeStr(p.sku) === normalizeStr(rawText) ? 95 : 0;
    const acronymScore = calculateAcronymScore(p, rawText);
    const maxScore = Math.max(nameScore, brandNameScore, displayScore, skuScore, acronymScore);

    if (maxScore > 35) {
      scored.push({ prod: p, score: maxScore });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      confidence: 'unmatched',
      candidates: [],
      quantity: 1,
      unit_price: statedAmount > 0 ? statedAmount : 0,
    };
  }

  const top = scored[0];
  const candidates = scored.slice(0, 4).map(s => ({
    id: s.prod.id,
    name: s.prod.display_name,
    price: s.prod.selling_price,
  }));

  const requestedSize = normalizeStr(rawText).match(/\b\d+\s*ml\b/)?.[0].replace(/\s+/g, '');
  const topSize = normalizeStr(top.prod.size_variant).replace(/\s+/g, '');
  if (requestedSize && topSize && requestedSize !== topSize) {
    return {
      matched_product: top.prod,
      confidence: 'ambiguous',
      candidates,
      quantity: 1,
      unit_price: top.prod.selling_price,
    };
  }

  if (scored.length > 1 && scored[1].score > 60 && Math.abs(scored[0].score - scored[1].score) < 10) {
    return {
      matched_product: top.prod,
      confidence: 'ambiguous',
      candidates,
      quantity: 1,
      unit_price: top.prod.selling_price,
    };
  }

  // Derive quantity from stated amount if amount is clean multiple
  let quantity = 1;
  const unitPrice = top.prod.selling_price;
  if (statedAmount > 0 && unitPrice > 0) {
    if (statedAmount % unitPrice === 0) {
      quantity = Math.max(1, Math.round(statedAmount / unitPrice));
    } else {
      return {
        matched_product: top.prod,
        confidence: 'ambiguous',
        candidates,
        quantity: 1,
        unit_price: unitPrice,
      };
    }
  }

  return {
    matched_product: top.prod,
    confidence: top.score >= 70 ? 'high' : 'medium',
    candidates,
    quantity,
    unit_price: unitPrice,
  };
}

function extractQuantityProductLine(line: string): { rawProd: string; quantity: number } | null {
  const prefixQuantity = line.match(/^\s*(\d+)\s*[xX]\s+(.+?)\s*$/);
  if (prefixQuantity) {
    return { rawProd: prefixQuantity[2].trim(), quantity: Number(prefixQuantity[1]) };
  }

  const suffixQuantity = line.match(/^(.+?)\s+(\d+)\s*(?:pcs?|pieces?|units?|bottles?)\s*$/i);
  if (suffixQuantity) {
    return { rawProd: suffixQuantity[1].trim(), quantity: Number(suffixQuantity[2]) };
  }

  return null;
}

type PaymentMethodHint = 'cash' | 'bkash' | 'nagad' | 'bank' | 'card';

function detectPaymentMethodHint(text: string): PaymentMethodHint | undefined {
  const lower = text.toLowerCase();
  if (/\bbkash\b/i.test(lower)) return 'bkash';
  if (/\bnagad\b/i.test(lower)) return 'nagad';
  if (/\bbank\b|\btransfer\b|\bbftn\b|\bnpsb\b/i.test(lower)) return 'bank';
  if (/\bcard\b|\bvisa\b|\bmastercard\b/i.test(lower)) return 'card';
  if (/\bcash\b/i.test(lower)) return 'cash';
  return undefined;
}

function extractAdvanceLine(line: string): {
  amount: number;
  method?: PaymentMethodHint;
  ref?: string;
  isFullPaid?: boolean;
} | null {
  const trimmed = line.trim();
  // Full paid marker without specific partial amount
  if (
    /^(?:(?:bkash|nagad|rocket|upay|bank|card|cash)\s*)?(?:full\s*(?:paid|prepaid|payment)|paid\s*in\s*full|100%\s*(?:paid|prepaid))$/i.test(
      trimmed
    )
  ) {
    return {
      amount: 0,
      method: detectPaymentMethodHint(trimmed),
      isFullPaid: true,
    };
  }

  // Pattern 1: keyword first, e.g. "advanced-860 taka", "advance paid: 860 tk via bkash", "bkash - 860"
  const prefixMatch = trimmed.match(
    /^(?:advance(?:d)?(?:\s*(?:paid|payment|amount|money|tk|taka))?|adv(?:\s*(?:paid|amount|payment))?|prepaid(?:\s*(?:amount|payment))?|booking\s*(?:money|amount|paid)|down\s*payment|partial\s*(?:paid|payment)|already\s*paid|paid(?:\s*amount)?|deposit|(?:bkash|nagad|rocket|upay|bank|card)(?:\s*(?:advance(?:d)?|paid|payment|transfer))?)\s*(?:by|via|on|in)?\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?(?:\s*(?:by|via|on|in)?\s*(?:bkash|nagad|rocket|upay|bank|card|cash))?(?:\s*(?:trx(?:\s*id)?|txn(?:\s*id)?|ref)\s*[-:=#]?\s*([a-zA-Z0-9_-]{4,}))?$/i
  );
  if (prefixMatch) {
    return {
      amount: parseInt(prefixMatch[1], 10) || 0,
      method: detectPaymentMethodHint(trimmed),
      ref: prefixMatch[2] ? prefixMatch[2].trim() : undefined,
    };
  }

  // Pattern 2: amount first, e.g. "860 taka advance", "860 tk bkash paid"
  const suffixMatch = trimmed.match(
    /^(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?\s*(?:advance(?:d)?(?:\s*paid)?|adv(?:\s*paid)?|prepaid|paid|deposit|(?:bkash|nagad|rocket|upay|bank)\s*(?:advance(?:d)?|paid)?)(?:\s*(?:by|via|on)?\s*(?:bkash|nagad|bank|card|cash))?$/i
  );
  if (suffixMatch) {
    return {
      amount: parseInt(suffixMatch[1], 10) || 0,
      method: detectPaymentMethodHint(trimmed),
    };
  }

  return null;
}

function isHeaderOrDateLine(line: string): boolean {
  const trimmed = line.trim();
  // Standalone dates like "18/11/26", "18-11-2026", "2026-11-18", "Date: 18/11/26"
  if (/^(?:date\s*[-:=]\s*)?(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})$/i.test(trimmed)) {
    return true;
  }
  if (/^(?:date\s*[-:=]\s*)?\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,]+\d{2,4}$/i.test(trimmed)) {
    return true;
  }
  // Confirm / Order serial headers like "Confirm:9", "order confirm :3", "Order #12"
  if (/^(?:order\s*)?confirm(?:ed|ation)?(?:\s*order)?(?:\s*(?:no\.?|#))?\s*[-:=#]*\s*\d*$/i.test(trimmed)) {
    return true;
  }
  if (/^(?:order|sl|serial)\s*(?:no\.?|#|:|-)?\s*\d+$/i.test(trimmed)) {
    return true;
  }
  // Visual separator lines
  if (/^[-_=*~.\s]{3,}$/.test(trimmed)) {
    return true;
  }
  return false;
}

function looksLikeAddressLine(line: string): boolean {
  const lower = line.toLowerCase();
  // Multiple comma-separated parts or slash house numbers like "308/ 1"
  if ((line.includes(',') && line.length > 18) || /\b\d+\s*\/\s*\d+\b/.test(line)) {
    return true;
  }
  return /\b(?:house|h\s*[-#:]?\s*\d|road|rd\s*[-#:]?\s*\d|flat|floor|lift|sector|sec|block|blk|lane|plot|avenue|ave|building|bldg|tower|castle|plaza|complex|market|gate|opposite|near|beside|behind|masjid|mosque|school|college|hospital|hotel|bazar|bazaar|village|post|thana|upazila|district|dhaka|chattogram|chittagong|sylhet|rajshahi|khulna|barishal|rangpur|mymensingh|cumilla|comilla|gazipur|narayanganj|savar|mirpur|dhanmondi|banani|gulshan|uttara|mohammadpur|bashundhara|badda|rampura|khilgaon|motijheel|farmgate|baridhara)\b/i.test(
    lower
  );
}

function cleanAddressSegment(segment: string): string {
  return segment.replace(/[\s,]+$/, '').replace(/^[\s,]+/, '').trim();
}

function buildTotalMismatch(
  calculatedTotal: number,
  statedTotal: number,
  advancePaid: number
): { total_mismatch: boolean; total_mismatch_message?: string; payable_due: number } {
  const payableDue = Math.max(0, calculatedTotal - advancePaid);
  if (statedTotal <= 0) {
    return { total_mismatch: false, payable_due: payableDue };
  }
  const matchesGross = calculatedTotal === statedTotal;
  const matchesPayableDue = advancePaid > 0 && payableDue === statedTotal;
  if (matchesGross || matchesPayableDue) {
    return { total_mismatch: false, payable_due: payableDue };
  }
  const expectedText =
    advancePaid > 0
      ? `৳${calculatedTotal} gross / ৳${payableDue} due after advance`
      : `৳${calculatedTotal}`;
  return {
    total_mismatch: true,
    total_mismatch_message: `Total amount does not match the calculated amount — expected ${expectedText}, message states ৳${statedTotal}.`,
    payable_due: payableDue,
  };
}

export async function parseMessengerOrder(rawText: string): Promise<ParseResult> {
  const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);

  let orderType: 'direct_sale' | 'merchant_fulfillment' = 'direct_sale';
  let merchantName: string | undefined = undefined;
  let merchantId: string | undefined = undefined;
  let parcelId: string | undefined = undefined;
  let endCustomerName: string | undefined = undefined;
  let fulfillmentMethod: 'steadfast' | 'instant_delivery' | 'in_house' | 'self_pickup' = 'steadfast';
  let instantDeliveryProvider: 'pathao' | 'uber' | 'other' | undefined;

  if (/\binstant\s*delivery\b|\bpathao\b|\buber\b/i.test(rawText)) {
    fulfillmentMethod = 'instant_delivery';
    instantDeliveryProvider = /\buber\b/i.test(rawText) ? 'uber' : 'pathao';
  } else if (/\bself\s*pickup\b|\bshop\s*pickup\b/i.test(rawText)) {
    fulfillmentMethod = 'self_pickup';
  } else if (/\bin[- ]?house\s*(?:delivery|staff)?\b/i.test(rawText)) {
    fulfillmentMethod = 'in_house';
  }

  let customerName = '';
  let phone = '';
  const explicitAddressParts: string[] = [];
  const textCandidates: { text: string; beforePhone: boolean }[] = [];
  let deliveryCharge = (fulfillmentMethod === 'instant_delivery' || fulfillmentMethod === 'self_pickup') ? 0 : 70;
  let deliveryChargeExplicit = false;
  let statedTotal = 0;
  let advancePaid = 0;
  let advanceMethod: PaymentMethodHint | undefined;
  let advanceRef: string | undefined;
  let isFullPrepaid = false;
  const parsedExtraExpenses: ParsedExtraExpense[] = [];
  const parsedItemLines: { line: string; rawProd: string; amount: number; quantity?: number }[] = [];

  // Regex patterns
  const deliveryRegex = /^(?:(?:deliv(?:e|a)ry|dealiv(?:e|a)ry|dlv|courier|shipping)(?:\s*(?:charge|fee|cost))?|dc)\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const freeDeliveryRegex = /^(?:free\s*(?:deliv(?:e|a)ry|dealiv(?:e|a)ry|shipping)|(?:deliv(?:e|a)ry|dealiv(?:e|a)ry|dc)(?:\s*(?:charge|fee))?\s*[-:=]?\s*(?:free|0\s*(?:taka|tk|bdt)?))$/i;
  const totalRegex = /^(?:grand\s*total|net\s*total|due\s*total|total\s*due|cod(?:\s*amount)?|remaining(?:\s*due)?|payable(?:\s*amount)?|total|sum)\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const subtotalRegex = /^sub\s*[- ]?total\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const giftWrapWithAmtRegex = /^(?:(?:please\s+)?(?:add\s+)?)?(gift\s*wrap(?:ping)?|wrapping(?:\s*(?:fee|charge|cost))?|gift\s*pack(?:aging)?)\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const specialPkgWithAmtRegex = /^(?:(?:please\s+)?(?:add\s+)?)?(special\s*pack(?:aging)?|gift\s*box|premium\s*box|box\s*(?:fee|charge))\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const rushFeeWithAmtRegex = /^(?:(?:please\s+)?(?:add\s+)?)?(rush\s*(?:fee|charge|delivery)|urgent\s*(?:fee|charge|delivery)|express\s*(?:fee|charge))\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const otherExpenseWithAmtRegex = /^(?:(?:please\s+)?(?:add\s+)?)?(other\s*(?:expense|charge|fee)|extra\s*(?:expense|charge|fee)|service\s*(?:charge|fee))\s*[-:=]?\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(?:taka|tk|bdt)?$/i;
  const standaloneExtraRequestRegex = /^(?:please\s+)?(?:add\s+|do\s+)?(gift\s*wrap(?:ping)?|special\s*pack(?:aging)?|gift\s*box|rush\s*(?:fee|delivery))\s*(?:needed|required|please)?$/i;

  let phoneFound = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip date stamps, confirm headers, and divider lines cleanly
    if (isHeaderOrDateLine(line)) {
      continue;
    }

    // Check Dropship / Merchant Fulfillment indicator line
    if (/^(?:merchant\s*fulfillment|dropship(?:\s*order)?|reseller\s*order)$/i.test(line)) {
      orderType = 'merchant_fulfillment';
      continue;
    }

    // Check Merchant / Company Name
    const merchantNameMatch = line.match(/^(?:merchant(?:\s*name|\s*company)?|reseller(?:\s*name)?|company)\s*[-:=]\s*(.+)$/i);
    if (merchantNameMatch) {
      merchantName = merchantNameMatch[1].trim();
      orderType = 'merchant_fulfillment';
      continue;
    }

    // Check Merchant ID
    const merchantIdMatch = line.match(/^(?:merchant\s*id|mid|reseller\s*id|merchant\s*code)\s*[-:=#]?\s*([a-zA-Z0-9_-]+)/i);
    if (merchantIdMatch) {
      merchantId = merchantIdMatch[1].trim();
      orderType = 'merchant_fulfillment';
      continue;
    }

    // Check Parcel ID
    const parcelIdMatch = line.match(/^(?:(?:merchant\s*|dropship\s*)?parcel(?:\s*id|\s*#|\s*code|\s*no)?)\s*[-:=#]?\s*([a-zA-Z0-9_-]+)/i);
    if (parcelIdMatch) {
      parcelId = parcelIdMatch[1].trim();
      orderType = 'merchant_fulfillment';
      continue;
    }

    // Check End Customer Name
    const endCustomerMatch = line.match(/^(?:end\s*customer(?:\s*name)?|end\s*user(?:\s*name)?|recipient(?:\s*name)?)\s*[-:=]\s*(.+)$/i);
    if (endCustomerMatch) {
      endCustomerName = endCustomerMatch[1].trim();
      customerName = endCustomerName;
      orderType = 'merchant_fulfillment';
      continue;
    }

    // Check explicit Customer Name label
    const explicitNameMatch = line.match(/^(?:customer\s*name|cust\s*name|name|customer)\s*[-:=]\s*(.+)$/i);
    if (explicitNameMatch) {
      customerName = explicitNameMatch[1].trim();
      continue;
    }

    // Check explicit Address label
    const explicitAddressMatch = line.match(/^(?:delivery\s*address|shipping\s*address|full\s*address|address|addr)\s*[-:=]\s*(.+)$/i);
    if (explicitAddressMatch) {
      const cleanedAddr = cleanAddressSegment(explicitAddressMatch[1]);
      if (cleanedAddr) explicitAddressParts.push(cleanedAddr);
      continue;
    }

    // Check extra service / wrapping fees before delivery/product matching
    const giftMatch = line.match(giftWrapWithAmtRegex);
    if (giftMatch) {
      parsedExtraExpenses.push({
        preset_type: 'gift_wrapping',
        label: 'Gift Wrapping',
        customer_fee: parseInt(giftMatch[2], 10) || 0,
        raw_line: line,
      });
      continue;
    }

    const specialPkgMatch = line.match(specialPkgWithAmtRegex);
    if (specialPkgMatch) {
      parsedExtraExpenses.push({
        preset_type: 'special_packaging',
        label: 'Special Packaging',
        customer_fee: parseInt(specialPkgMatch[2], 10) || 0,
        raw_line: line,
      });
      continue;
    }

    const rushMatch = line.match(rushFeeWithAmtRegex);
    if (rushMatch) {
      parsedExtraExpenses.push({
        preset_type: 'rush_fee',
        label: 'Rush Fee',
        customer_fee: parseInt(rushMatch[2], 10) || 0,
        raw_line: line,
      });
      continue;
    }

    const otherExpMatch = line.match(otherExpenseWithAmtRegex);
    if (otherExpMatch) {
      const rawLbl = otherExpMatch[1].trim();
      parsedExtraExpenses.push({
        preset_type: 'custom',
        label: rawLbl.charAt(0).toUpperCase() + rawLbl.slice(1),
        customer_fee: parseInt(otherExpMatch[2], 10) || 0,
        raw_line: line,
      });
      continue;
    }

    const standaloneExtraMatch = line.match(standaloneExtraRequestRegex);
    if (standaloneExtraMatch) {
      const kw = standaloneExtraMatch[1].toLowerCase();
      const preset = kw.includes('rush')
        ? 'rush_fee'
        : kw.includes('special') || kw.includes('box')
        ? 'special_packaging'
        : 'gift_wrapping';
      const label =
        preset === 'rush_fee'
          ? 'Rush Fee'
          : preset === 'special_packaging'
          ? 'Special Packaging'
          : 'Gift Wrapping';
      parsedExtraExpenses.push({
        preset_type: preset,
        label,
        customer_fee: 0,
        raw_line: line,
      });
      continue;
    }

    // Check delivery charge (including free delivery)
    if (freeDeliveryRegex.test(line)) {
      deliveryCharge = 0;
      deliveryChargeExplicit = true;
      continue;
    }
    const delivMatch = line.match(deliveryRegex);
    if (delivMatch) {
      deliveryCharge = parseInt(delivMatch[1], 10);
      deliveryChargeExplicit = true;
      continue;
    }

    // Check advance / prepaid payment lines BEFORE product matching!
    const advMatch = extractAdvanceLine(line);
    if (advMatch) {
      if (advMatch.amount > 0) {
        advancePaid += advMatch.amount;
      }
      if (advMatch.isFullPaid) {
        isFullPrepaid = true;
      }
      if (advMatch.method && !advanceMethod) {
        advanceMethod = advMatch.method;
      }
      if (advMatch.ref && !advanceRef) {
        advanceRef = advMatch.ref;
      }
      continue;
    }

    // Ignore Subtotal lines as total overrides (wait for Grand Total / Total)
    if (subtotalRegex.test(line)) {
      continue;
    }

    // Check total
    const totalMatch = line.match(totalRegex);
    if (totalMatch) {
      statedTotal = parseInt(totalMatch[1], 10);
      continue;
    }

    // Check phone (standalone or labeled; supports +880/880/00880, redundant 0, dots, parens, spaces, hyphens, Bengali digits)
    if (!phoneFound) {
      const explicitPhoneLabelMatch = line.match(/^(?:phone|mobile|cell|contact|mob|phn|tel|number)\s*[-:=]\s*(.+)$/i);
      const extractedPhone = extractBdPhoneFromText(explicitPhoneLabelMatch ? explicitPhoneLabelMatch[1] : line);
      if (extractedPhone) {
        phone = extractedPhone;
        phoneFound = true;
        continue;
      }
      if (explicitPhoneLabelMatch) {
        const rawLabeled = convertBengaliDigits(explicitPhoneLabelMatch[1]).trim();
        if (rawLabeled) {
          phone = normalizeBdPhone(rawLabeled) || rawLabeled;
          phoneFound = true;
          continue;
        }
      }
    }

    // Check product line with amount e.g. "karus gold-2750 taka" or "Blue by Ahmed-2300 taka"
    const prodLineMatch = line.match(
      /^([a-zA-Z0-9\s\.\,\'\(\)\-&\/]+?)\s*[-:=]\s*(?:(?:tk\.?|bdt|৳)\s*)?(\d+)\s*(taka|tk|bdt)?$/i
    );
    if (prodLineMatch) {
      const pName = prodLineMatch[1].trim();
      const amt = parseInt(prodLineMatch[2], 10);
      const hasCurrency = Boolean(prodLineMatch[3]) || /(?:tk\.?|bdt|৳)/i.test(line);
      // Avoid confusing address postal codes (e.g. "Mirpur 10, Dhaka - 1216") with product prices
      const isAddressPostal = !hasCurrency && looksLikeAddressLine(pName);
      if (pName && amt > 100 && !isAddressPostal) {
        parsedItemLines.push({ line, rawProd: pName, amount: amt });
        continue;
      }
    }

    // Quantity-style Messenger lines, e.g. "CDNIM EDP 100ML 1 pcs" or "2x CDNIM EDT".
    const quantityLine = extractQuantityProductLine(line);
    if (quantityLine && quantityLine.rawProd) {
      parsedItemLines.push({ line, rawProd: quantityLine.rawProd, amount: 0, quantity: quantityLine.quantity });
      continue;
    }

    // Catalog-recognizable product line without price/quantity
    if (/[a-z]/i.test(line) && !/\d{4,}/.test(line) && !looksLikeAddressLine(line)) {
      const catalogMatch = matchProduct(line, 0);
      if (catalogMatch.confidence === 'high' || catalogMatch.confidence === 'ambiguous') {
        parsedItemLines.push({ line, rawProd: line, amount: 0 });
        continue;
      }
    }

    // Remaining descriptive lines: collect for Customer Name / Delivery Address classification
    const cleanedLine = cleanAddressSegment(line);
    if (cleanedLine) {
      textCandidates.push({ text: cleanedLine, beforePhone: !phoneFound });
    }
  }

  // Classify unlabeled text candidates into Customer Name + Address (preserving pre-phone addresses!)
  const usedAsName = new Set<number>();
  if (!customerName) {
    // 1. Prefer a pre-phone line that does not look like a street/house address
    const prePhoneNameIdx = textCandidates.findIndex(
      (c) => c.beforePhone && !looksLikeAddressLine(c.text) && c.text.length < 60 && !/\d{4,}/.test(c.text)
    );
    if (prePhoneNameIdx >= 0) {
      customerName = textCandidates[prePhoneNameIdx].text;
      usedAsName.add(prePhoneNameIdx);
    } else {
      // 2. Fallback: first short pre-phone candidate (if not clearly an address)
      const fallbackIdx = textCandidates.findIndex(
        (c) => c.beforePhone && !looksLikeAddressLine(c.text) && c.text.length < 60
      );
      if (fallbackIdx >= 0) {
        customerName = textCandidates[fallbackIdx].text;
        usedAsName.add(fallbackIdx);
      }
    }
  }

  const addressParts: string[] = [...explicitAddressParts];
  textCandidates.forEach((cand, idx) => {
    if (usedAsName.has(idx)) return;
    if (/^total\b|^delivery\b|^charge\b/i.test(cand.text)) return;
    addressParts.push(cand.text);
  });

  // Cross check dropship keywords in entire text
  if (/\b(?:dropship|merchant fulfillment|reseller order)\b/i.test(rawText)) {
    orderType = 'merchant_fulfillment';
  }
  if (merchantName || merchantId || parcelId || endCustomerName) {
    orderType = 'merchant_fulfillment';
  }
  if (orderType === 'merchant_fulfillment') {
    if (!endCustomerName && customerName) {
      endCustomerName = customerName;
    }
    if (!customerName && endCustomerName) {
      customerName = endCustomerName;
    }
  }

  const shouldUseRuleBased =
    Boolean(phone) ||
    parsedItemLines.length > 0 ||
    parsedExtraExpenses.length > 0 ||
    Boolean(merchantName) ||
    Boolean(merchantId) ||
    Boolean(parcelId) ||
    advancePaid > 0;

  if (shouldUseRuleBased) {
    const items: ParsedItemCandidate[] = parsedItemLines.map(pl => {
      const match = matchProduct(pl.rawProd, pl.amount);
      return {
        raw_line: pl.line,
        raw_product_name: pl.rawProd,
        matched_product_id: match.matched_product?.id,
        matched_product: match.matched_product,
        product_name: match.matched_product ? match.matched_product.display_name : pl.rawProd,
        stated_amount: pl.amount,
        unit_price: match.unit_price,
        quantity: pl.quantity ?? match.quantity,
        confidence: match.confidence,
        candidates: match.candidates,
      };
    });

    const itemSubtotal = items.reduce((sum, it) => sum + (it.unit_price * it.quantity), 0);
    const extraFeeTotal = parsedExtraExpenses.reduce((sum, ex) => sum + (ex.customer_fee || 0), 0);
    const calculatedTotal = itemSubtotal + deliveryCharge + extraFeeTotal;
    const mismatchInfo = buildTotalMismatch(calculatedTotal, statedTotal, advancePaid);

    const timing = detectOrderTiming(rawText, items);

    return {
      customer_name: customerName || endCustomerName || 'Valued Customer',
      phone: phone || '',
      address: addressParts.join(', ') || '',
      delivery_charge: deliveryCharge,
      extra_expenses: parsedExtraExpenses,
      extra_fee_total: extraFeeTotal,
      advance_paid: advancePaid > 0 ? advancePaid : undefined,
      advance_method: advanceMethod,
      advance_ref: advanceRef,
      is_full_prepaid: isFullPrepaid || (advancePaid > 0 && calculatedTotal > 0 && advancePaid >= calculatedTotal) || undefined,
      payable_due: mismatchInfo.payable_due,
      stated_total: statedTotal || calculatedTotal,
      calculated_total: calculatedTotal,
      items,
      total_mismatch: mismatchInfo.total_mismatch,
      total_mismatch_message: mismatchInfo.total_mismatch_message,
      raw_text: rawText,
      parser_used: 'rule_based',
      fulfillment_method: fulfillmentMethod,
      instant_delivery_provider: instantDeliveryProvider,
      order_type: orderType,
      merchant_name: merchantName,
      merchant_id: merchantId,
      parcel_id: parcelId,
      end_customer_name: endCustomerName,
      order_timing: timing.order_timing,
      scheduled_date: timing.scheduled_date,
      timing_reason: timing.timing_reason,
    };
  }

  // Fallback to Gemini Free Tier (Section 3, 30)
  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `You are an order parser for Mirage Perfumes in Bangladesh.
Extract the customer order from this Messenger text into strict JSON format:
{
  "order_type": "direct_sale" or "merchant_fulfillment",
  "merchant_name": "string or null",
  "merchant_id": "string or null",
  "parcel_id": "string or null",
  "end_customer_name": "string or null",
  "customer_name": "string",
  "phone": "string",
  "address": "string",
  "delivery_charge": number,
  "advance_paid": number,
  "advance_method": "bkash" or "nagad" or "bank" or "card" or "cash" or null,
  "full_prepaid": boolean,
  "extra_expenses": [
    { "preset_type": "gift_wrapping" or "special_packaging" or "rush_fee" or "custom", "label": "string", "customer_fee": number }
  ],
  "fulfillment_method": "steadfast" or "instant_delivery" or "in_house" or "self_pickup",
  "instant_delivery_provider": "pathao" or "uber" or "other" or null,
  "order_timing": "today" or "scheduled" or "pre_order",
  "scheduled_date": "YYYY-MM-DD or null",
  "timing_reason": "string or null",
  "stated_total": number,
  "items": [
    { "raw_name": "string", "stated_amount": number, "quantity": number }
  ]
}

Instructions:
- Top lines like dates ("18/11/26") or confirmation numbers ("Confirm: 9", "order confirm :3") are headers, NEVER customer_name.
- Customer name and address frequently appear BEFORE the mobile number (e.g. name on one line, street address on next line, then phone). Do not omit pre-phone address lines.
- Lines like "advanced-860 taka", "advance 500", "bkash paid 1000", "paid 500", "booking money 500" are ADVANCE PAYMENTS ("advance_paid"), NEVER perfume items in "items".
- If "full paid" / "paid in full" appears without a number, set "full_prepaid": true.
- In Bangladesh Messenger orders, when an advance is paid, "Total" may state the remaining COD due (products + delivery - advance_paid) or the gross total. Return whatever number is written as "stated_total".
- If this order is from an external reseller/merchant or dropship (contains merchant name, merchant ID, parcel ID, or dropship markers), set order_type to "merchant_fulfillment".
- For merchant fulfillment orders, extract merchant_name, merchant_id, parcel_id, and end_customer_name when identifiable.
- NEVER invent missing information. If any optional field is absent, set it to null (or 0 for advance_paid).
- Detect extra service charges such as gift wrapping ("gift_wrapping"), special packaging / gift box ("special_packaging"), rush/urgent delivery fee ("rush_fee"), or other service fees ("custom") in "extra_expenses" instead of treating them as perfume items.
- Detect Instant Delivery, Pathao, or Uber wording as fulfillment_method "instant_delivery" and identify the provider when present. Detect self-pickup or in-house delivery when explicitly stated. Otherwise use "steadfast".
- Order Timing: Default to "today". If customer requests delivery on a future date/time, set order_timing to "scheduled" and provide "scheduled_date" (in YYYY-MM-DD format). If the message indicates a pre-order, advance booking, or awaiting stock arrival, set order_timing to "pre_order".

Text to parse:
"""
${rawText}
"""
Respond with raw JSON only.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      const responseText = response.text || '';
      const cleanJson = responseText.replace(/```(?:json)?/g, '').trim();
      const parsed = JSON.parse(cleanJson);

      const items: ParsedItemCandidate[] = (parsed.items || [])
        .filter((it: any) => it && it.raw_name && !extractAdvanceLine(String(it.raw_name)))
        .map((it: any) => {
          const match = matchProduct(it.raw_name, it.stated_amount || 0);
          return {
            raw_line: `${it.raw_name} - ${it.stated_amount || ''}`,
            raw_product_name: it.raw_name,
            matched_product_id: match.matched_product?.id,
            matched_product: match.matched_product,
            product_name: match.matched_product ? match.matched_product.display_name : it.raw_name,
            stated_amount: it.stated_amount || match.unit_price,
            unit_price: match.unit_price,
            quantity: it.quantity || match.quantity,
            confidence: match.confidence,
            candidates: match.candidates,
          };
        });

      const aiOrderType = (parsed.order_type === 'merchant_fulfillment' || parsed.merchant_name || parsed.merchant_id || parsed.parcel_id)
        ? 'merchant_fulfillment'
        : 'direct_sale';
      const aiMerchantName = parsed.merchant_name ? String(parsed.merchant_name).trim() : undefined;
      const aiMerchantId = parsed.merchant_id ? String(parsed.merchant_id).trim() : undefined;
      const aiParcelId = parsed.parcel_id ? String(parsed.parcel_id).trim() : undefined;
      const aiEndCustName = parsed.end_customer_name ? String(parsed.end_customer_name).trim() : undefined;
      const aiFulfillmentMethod = parsed.fulfillment_method || (
        /\binstant\s*delivery\b|\bpathao\b|\buber\b/i.test(rawText) ? 'instant_delivery' :
        /\bself\s*pickup\b|\bshop\s*pickup\b/i.test(rawText) ? 'self_pickup' :
        /\bin[- ]?house\s*(?:delivery|staff)?\b/i.test(rawText) ? 'in_house' : 'steadfast'
      );
      const aiProvider = parsed.instant_delivery_provider || (
        aiFulfillmentMethod === 'instant_delivery'
          ? (/\buber\b/i.test(rawText) ? 'uber' : 'pathao')
          : undefined
      );
      const delivCharge = parsed.delivery_charge !== undefined
        ? (aiFulfillmentMethod === 'instant_delivery' && parsed.delivery_charge === 70 ? 0 : parsed.delivery_charge)
        : (aiFulfillmentMethod === 'instant_delivery' || aiFulfillmentMethod === 'self_pickup' ? 0 : 70);
      const aiExtraExpenses: ParsedExtraExpense[] = Array.isArray(parsed.extra_expenses)
        ? parsed.extra_expenses
            .filter((ex: any) => ex && (ex.label || ex.preset_type))
            .map((ex: any) => ({
              preset_type: (['gift_wrapping', 'special_packaging', 'rush_fee', 'custom'].includes(ex.preset_type)
                ? ex.preset_type
                : 'custom') as ParsedExtraExpense['preset_type'],
              label: String(ex.label || 'Extra Service').trim(),
              customer_fee: Math.max(0, Number(ex.customer_fee) || 0),
            }))
        : [];
      const extraFeeTotal = aiExtraExpenses.reduce((sum, ex) => sum + ex.customer_fee, 0);
      const itemSubtotal = items.reduce((sum, it) => sum + (it.unit_price * it.quantity), 0);
      const calculatedTotal = itemSubtotal + delivCharge + extraFeeTotal;
      const aiAdvancePaid = Math.max(0, Number(parsed.advance_paid) || advancePaid || 0);
      const aiAdvanceMethod = parsed.advance_method || advanceMethod;
      const aiFullPrepaid = Boolean(parsed.full_prepaid) || isFullPrepaid || (aiAdvancePaid > 0 && calculatedTotal > 0 && aiAdvancePaid >= calculatedTotal);
      const statedTot = parsed.stated_total || statedTotal || calculatedTotal;
      const mismatchInfo = buildTotalMismatch(calculatedTotal, statedTot, aiAdvancePaid);

      const ruleTiming = detectOrderTiming(rawText, items);
      const aiTiming = (parsed.order_timing === 'scheduled' || parsed.order_timing === 'pre_order' || parsed.order_timing === 'today')
        ? parsed.order_timing
        : undefined;
      const finalTiming = aiTiming || ruleTiming.order_timing;
      const finalScheduledDate = parsed.scheduled_date || ruleTiming.scheduled_date;
      const finalTimingReason = parsed.timing_reason || ruleTiming.timing_reason;

      const rawAiPhone = parsed.phone ? convertBengaliDigits(String(parsed.phone)).trim() : '';
      const normAiPhone = rawAiPhone ? normalizeBdPhone(rawAiPhone) : '';
      const parsedPhone = isValidBdPhone(normAiPhone)
        ? normAiPhone
        : (extractBdPhoneFromText(rawAiPhone) || rawAiPhone || phone);

      return {
        customer_name: parsed.customer_name || aiEndCustName || customerName || 'Valued Customer',
        phone: parsedPhone || '',
        address: parsed.address || addressParts.join(', ') || '',
        delivery_charge: delivCharge,
        extra_expenses: aiExtraExpenses,
        extra_fee_total: extraFeeTotal,
        advance_paid: aiAdvancePaid > 0 ? aiAdvancePaid : undefined,
        advance_method: aiAdvanceMethod,
        advance_ref: advanceRef,
        is_full_prepaid: aiFullPrepaid || undefined,
        payable_due: mismatchInfo.payable_due,
        stated_total: statedTot,
        calculated_total: calculatedTotal,
        items,
        total_mismatch: mismatchInfo.total_mismatch,
        total_mismatch_message: mismatchInfo.total_mismatch_message,
        raw_text: rawText,
        parser_used: 'gemini_ai',
        fulfillment_method: aiFulfillmentMethod,
        instant_delivery_provider: aiProvider,
        order_type: aiOrderType,
        merchant_name: aiMerchantName,
        merchant_id: aiMerchantId,
        parcel_id: aiParcelId,
        end_customer_name: aiEndCustName,
        order_timing: finalTiming,
        scheduled_date: finalScheduledDate,
        timing_reason: finalTimingReason,
      };
    } catch (err) {
      console.warn('Gemini fallback parser error, returning manual draft:', err);
    }
  }

  // Raw manual entry fallback
  return {
    customer_name: customerName || endCustomerName || '',
    phone: phone || '',
    address: addressParts.join(', ') || '',
    delivery_charge: deliveryChargeExplicit ? deliveryCharge : 70,
    extra_expenses: parsedExtraExpenses,
    extra_fee_total: parsedExtraExpenses.reduce((sum, ex) => sum + (ex.customer_fee || 0), 0),
    advance_paid: advancePaid > 0 ? advancePaid : undefined,
    advance_method: advanceMethod,
    advance_ref: advanceRef,
    is_full_prepaid: isFullPrepaid || undefined,
    payable_due: 0,
    stated_total: statedTotal || 0,
    calculated_total: 0,
    items: [],
    total_mismatch: false,
    raw_text: rawText,
    parser_used: 'rule_based',
    fulfillment_method: fulfillmentMethod,
    instant_delivery_provider: instantDeliveryProvider,
    order_type: orderType,
    merchant_name: merchantName,
    merchant_id: merchantId,
    parcel_id: parcelId,
    end_customer_name: endCustomerName,
    order_timing: 'today',
  };
}
