import fs from 'fs';
import path from 'path';
import type { MirageDB } from './db';

export type MarketAvailability = 'available' | 'out_of_stock';
export type MarketMatchStatus = 'matched' | 'unmatched';

export interface MarketCompetitor {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface MarketTrackedProduct {
  product_id: string;
  added_at: string;
  added_by?: string;
}

export interface MarketCompetitorPriceRecord {
  id: string;
  // Canonical new fields
  tracked_product_id: string | null;
  competitor_id: string;
  competitor_product_name: string;
  price: number;
  observation_date: string; // YYYY-MM-DD
  source_link?: string;
  availability: MarketAvailability;
  match_status: MarketMatchStatus;
  notes?: string;
  // Legacy-compatible fields preserved for PricingEngineView & existing tests
  product_id: string | null;
  product_name: string;
  sku: string;
  matching_status: 'matched' | 'unmatched';
  competitor_name: string;
  competitor_price: number;
  competitor_url?: string;
  in_stock: boolean;
  recorded_at: string;
  updated_at?: string;
}

export interface MarketIntelligenceBackupSnapshot {
  version: 1;
  created_at: string;
  reason: string;
  competitors: Array<[string, any]>;
  competitorPrices: Array<[string, any]>;
  trackedProductIds: string[];
  suggested_price_adjustment_percent: number;
}

export interface MarketMigrationReport {
  migrated_at: string;
  backup_file_path: string | null;
  competitors_linked: number;
  competitors_created: number;
  prices_normalized: number;
  tracked_products_added: number;
  already_migrated: boolean;
}

/**
 * Price Difference (%) formula:
 * (Competitor Price - My Price) / My Price * 100
 * Returns null if My Price <= 0 or Competitor Price <= 0.
 */
export function calculatePriceDifferencePercent(
  competitorPrice: number,
  myPrice: number
): number | null {
  if (!Number.isFinite(competitorPrice) || competitorPrice <= 0) return null;
  if (!Number.isFinite(myPrice) || myPrice <= 0) return null;
  const raw = ((competitorPrice - myPrice) / myPrice) * 100;
  return Math.round(raw * 10) / 10;
}

/**
 * Suggested Price formula (default):
 * 1. Consider only Matched and Available prices.
 * 2. Compute their average (arithmetic mean).
 * 3. Apply Global Setting's suggested_price_adjustment_percent (+/-).
 * 4. Return a single specific rounded integer number (not a range).
 * 5. Return null ("N/A") when no eligible prices exist.
 */
export function calculateSuggestedPrice(
  observations: Array<{
    price?: number;
    competitor_price?: number;
    match_status?: string;
    matching_status?: string;
    product_id?: string | null;
    availability?: string;
    in_stock?: boolean;
    competitor_id?: string;
    competitor_name?: string;
  }>,
  adjustmentPercent: number,
  activeCompetitorIds?: Set<string>,
  activeCompetitorNames?: Set<string>
): { suggestedPrice: number | null; marketAverage: number | null; eligibleCount: number } {
  const eligiblePrices: number[] = [];

  for (const obs of observations) {
    const isMatched =
      obs.match_status === 'matched' ||
      (obs.match_status !== 'unmatched' &&
        obs.matching_status !== 'unmatched' &&
        Boolean(obs.product_id));
    if (!isMatched) continue;

    const isAvailable =
      obs.availability === 'available' ||
      (obs.availability !== 'out_of_stock' && obs.in_stock !== false);
    if (!isAvailable) continue;

    if (activeCompetitorIds && activeCompetitorIds.size > 0) {
      const compIdOk = obs.competitor_id ? activeCompetitorIds.has(obs.competitor_id) : false;
      const compNameOk = obs.competitor_name
        ? activeCompetitorNames?.has(obs.competitor_name.trim().toLowerCase()) ?? false
        : false;
      if (!compIdOk && !compNameOk) continue;
    }

    const numericPrice = Number(obs.price ?? obs.competitor_price ?? 0);
    if (Number.isFinite(numericPrice) && numericPrice > 0) {
      eligiblePrices.push(numericPrice);
    }
  }

  if (eligiblePrices.length === 0) {
    return { suggestedPrice: null, marketAverage: null, eligibleCount: 0 };
  }

  const sum = eligiblePrices.reduce((acc, p) => acc + p, 0);
  const avg = sum / eligiblePrices.length;
  const pct = Number.isFinite(adjustmentPercent) ? adjustmentPercent : 0;
  const adjusted = avg * (1 + pct / 100);
  const roundedSuggested = Math.max(1, Math.round(adjusted));

  return {
    suggestedPrice: roundedSuggested,
    marketAverage: Math.round(avg),
    eligibleCount: eligiblePrices.length,
  };
}

export function isValidSourceUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeObservationDate(rawDate?: string, fallbackIso?: string): string {
  const candidate = (rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    return candidate;
  }
  const iso = (fallbackIso || new Date().toISOString()).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return iso.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function createMarketIntelligenceBackup(
  db: MirageDB,
  reason = 'pre_migration'
): { snapshot: MarketIntelligenceBackupSnapshot; filePath: string | null } {
  const snapshot: MarketIntelligenceBackupSnapshot = {
    version: 1,
    created_at: new Date().toISOString(),
    reason,
    competitors: Array.from(db.competitors.entries()).map(([k, v]) => [k, { ...v }]),
    competitorPrices: Array.from(db.competitorPrices.entries()).map(([k, v]) => [k, { ...v }]),
    trackedProductIds: Array.from(db.trackedProductIds.values()),
    suggested_price_adjustment_percent: Number(db.settings?.suggested_price_adjustment_percent ?? 0),
  };

  let filePath: string | null = null;
  const persistFile = db.getPersistenceFilePath();
  if (persistFile) {
    try {
      const backupDir = path.join(path.dirname(persistFile), 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      filePath = path.join(backupDir, `market-intelligence-backup-${stamp}.json`);
      fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch (err) {
      console.warn('[MarketIntelligence] Failed to write backup file to disk:', err);
      filePath = null;
    }
  }

  return { snapshot, filePath };
}

export function rollbackMarketIntelligenceMigration(
  db: MirageDB,
  snapshot: MarketIntelligenceBackupSnapshot
): void {
  if (!snapshot || snapshot.version !== 1) {
    throw new Error('Invalid Market Intelligence backup snapshot.');
  }

  db.competitors.clear();
  for (const [k, v] of snapshot.competitors || []) {
    db.competitors.set(k, { ...v });
  }

  db.competitorPrices.clear();
  for (const [k, v] of snapshot.competitorPrices || []) {
    db.competitorPrices.set(k, { ...v });
  }

  db.trackedProductIds.clear();
  for (const pid of snapshot.trackedProductIds || []) {
    db.trackedProductIds.add(pid);
  }

  if (db.settings) {
    db.settings.suggested_price_adjustment_percent = Number(
      snapshot.suggested_price_adjustment_percent ?? 0
    );
  }
}

/**
 * Safe, non-destructive, idempotent migration from legacy competitorPrices/competitors
 * into the structured Market Intelligence schema.
 * Always creates a backup before mutating records if changes are required.
 */
export function migrateMarketIntelligenceData(
  db: MirageDB,
  options: { createBackup?: boolean; force?: boolean } = {}
): MarketMigrationReport {
  const createBackup = options.createBackup !== false;
  let backupPath: string | null = null;

  // Check if any work is needed before writing a backup file
  const needsCompetitorNormalization = Array.from(db.competitorPrices.values()).some((cp: any) => {
    const hasMissingFields =
      !cp.competitor_id ||
      !cp.observation_date ||
      !cp.availability ||
      !cp.match_status ||
      cp.price === undefined;
    const isMatchedNotTracked =
      cp.product_id && db.products.has(cp.product_id) && !db.trackedProductIds.has(cp.product_id);
    return hasMissingFields || isMatchedNotTracked;
  });

  if (!needsCompetitorNormalization && !options.force) {
    if (db.settings && db.settings.suggested_price_adjustment_percent === undefined) {
      db.settings.suggested_price_adjustment_percent = 0;
    }
    return {
      migrated_at: new Date().toISOString(),
      backup_file_path: null,
      competitors_linked: 0,
      competitors_created: 0,
      prices_normalized: 0,
      tracked_products_added: 0,
      already_migrated: true,
    };
  }

  if (createBackup) {
    const backup = createMarketIntelligenceBackup(db, 'market_intelligence_schema_migration');
    backupPath = backup.filePath;
  }

  let competitorsCreated = 0;
  let competitorsLinked = 0;
  let pricesNormalized = 0;
  let trackedProductsAdded = 0;

  const findOrCreateCompetitor = (rawName: string): MarketCompetitor => {
    const cleanName = (rawName || 'Unknown Store').trim();
    const lower = cleanName.toLowerCase();
    for (const comp of db.competitors.values()) {
      if (comp.name.trim().toLowerCase() === lower) {
        return comp as MarketCompetitor;
      }
    }
    const maxOrder = Array.from(db.competitors.values()).reduce(
      (max, c: any) => Math.max(max, Number(c.sort_order || 0)),
      0
    );
    const id = `comp_mig_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const newComp: MarketCompetitor = {
      id,
      name: cleanName,
      sort_order: maxOrder + 1,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    db.competitors.set(id, newComp as any);
    competitorsCreated++;
    return newComp;
  };

  // Ensure sort_order on all existing competitors is deterministic 1..N
  const sortedComps = Array.from(db.competitors.values()).sort(
    (a: any, b: any) => Number(a.sort_order || 0) - Number(b.sort_order || 0)
  );
  sortedComps.forEach((c: any, idx: number) => {
    if (!Number.isFinite(c.sort_order) || c.sort_order <= 0) {
      c.sort_order = idx + 1;
    }
    if (c.is_active === undefined) {
      c.is_active = true;
    }
  });

  // Normalize all existing competitorPrices without dropping any legacy field
  for (const [id, rawRec] of db.competitorPrices.entries()) {
    const rec: any = { ...rawRec };
    let changed = false;

    const compObj =
      (rec.competitor_id && db.competitors.get(rec.competitor_id)) ||
      findOrCreateCompetitor(rec.competitor_name || 'Unknown Store');

    if (rec.competitor_id !== compObj.id) {
      rec.competitor_id = compObj.id;
      competitorsLinked++;
      changed = true;
    }
    if (!rec.competitor_name || rec.competitor_name !== compObj.name) {
      rec.competitor_name = compObj.name;
      changed = true;
    }

    const isMatched = Boolean(
      rec.product_id &&
        db.products.has(rec.product_id) &&
        rec.matching_status !== 'unmatched' &&
        rec.match_status !== 'unmatched'
    );
    const desiredMatchStatus: MarketMatchStatus = isMatched ? 'matched' : 'unmatched';
    if (rec.match_status !== desiredMatchStatus || rec.matching_status !== desiredMatchStatus) {
      rec.match_status = desiredMatchStatus;
      rec.matching_status = desiredMatchStatus;
      changed = true;
    }

    if (rec.tracked_product_id !== (isMatched ? rec.product_id : null)) {
      rec.tracked_product_id = isMatched ? rec.product_id : null;
      changed = true;
    }

    if (isMatched && rec.product_id && !db.trackedProductIds.has(rec.product_id)) {
      db.trackedProductIds.add(rec.product_id);
      trackedProductsAdded++;
      changed = true;
    }

    const resolvedPrice = Number(rec.price ?? rec.competitor_price ?? 0);
    if (rec.price !== resolvedPrice || rec.competitor_price !== resolvedPrice) {
      rec.price = resolvedPrice;
      rec.competitor_price = resolvedPrice;
      changed = true;
    }

    const resolvedAvailability: MarketAvailability =
      rec.availability === 'out_of_stock' || rec.in_stock === false ? 'out_of_stock' : 'available';
    const resolvedInStock = resolvedAvailability === 'available';
    if (rec.availability !== resolvedAvailability || rec.in_stock !== resolvedInStock) {
      rec.availability = resolvedAvailability;
      rec.in_stock = resolvedInStock;
      changed = true;
    }

    const obsDate = normalizeObservationDate(rec.observation_date, rec.recorded_at);
    if (rec.observation_date !== obsDate) {
      rec.observation_date = obsDate;
      changed = true;
    }

    const resolvedLink = rec.source_link ?? rec.competitor_url;
    if (resolvedLink && (rec.source_link !== resolvedLink || rec.competitor_url !== resolvedLink)) {
      rec.source_link = resolvedLink;
      rec.competitor_url = resolvedLink;
      changed = true;
    }

    if (!rec.competitor_product_name) {
      rec.competitor_product_name = rec.product_name || 'Unmatched Product';
      changed = true;
    }

    if (changed) {
      db.competitorPrices.set(id, rec);
      pricesNormalized++;
    }
  }

  if (db.settings && db.settings.suggested_price_adjustment_percent === undefined) {
    db.settings.suggested_price_adjustment_percent = 0;
  }

  return {
    migrated_at: new Date().toISOString(),
    backup_file_path: backupPath,
    competitors_linked: competitorsLinked,
    competitors_created: competitorsCreated,
    prices_normalized: pricesNormalized,
    tracked_products_added: trackedProductsAdded,
    already_migrated: false,
  };
}

export function getSortedCompetitors(db: MirageDB): MarketCompetitor[] {
  return Array.from(db.competitors.values())
    .map((c: any, idx: number) => ({
      id: c.id,
      name: c.name,
      sort_order: Number.isFinite(Number(c.sort_order)) ? Number(c.sort_order) : idx + 1,
      is_active: c.is_active !== false,
    }))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

export function getTrackedProductsList(db: MirageDB): MarketTrackedProduct[] {
  const list: MarketTrackedProduct[] = [];
  for (const pid of db.trackedProductIds.values()) {
    if (db.products.has(pid)) {
      list.push({
        product_id: pid,
        added_at: new Date().toISOString(),
      });
    }
  }
  return list;
}

export function getMarketIntelligenceWorkspace(db: MirageDB) {
  const competitors = getSortedCompetitors(db);
  const trackedProductIds = Array.from(db.trackedProductIds.values()).filter((pid) =>
    db.products.has(pid)
  );
  const competitorPrices = Array.from(db.competitorPrices.values()).sort((a: any, b: any) => {
    const dateCmp = String(b.observation_date || b.recorded_at || '').localeCompare(
      String(a.observation_date || a.recorded_at || '')
    );
    if (dateCmp !== 0) return dateCmp;
    return String(b.recorded_at || '').localeCompare(String(a.recorded_at || ''));
  });
  const adjustmentPercent = Number(db.settings?.suggested_price_adjustment_percent ?? 0);

  return {
    tracked_product_ids: trackedProductIds,
    competitors,
    competitor_prices: competitorPrices,
    suggested_price_adjustment_percent: adjustmentPercent,
  };
}

export function createMarketCompetitor(
  db: MirageDB,
  name: string,
  actorId: string,
  actorName: string
): MarketCompetitor {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Competitor name is required.');
  }
  const duplicate = Array.from(db.competitors.values()).find(
    (c: any) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`Competitor "${cleanName}" already exists.`);
  }

  const maxSort = Array.from(db.competitors.values()).reduce(
    (max, c: any) => Math.max(max, Number(c.sort_order || 0)),
    0
  );
  const id = `comp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const competitor: MarketCompetitor = {
    id,
    name: cleanName,
    sort_order: maxSort + 1,
    is_active: true,
    created_at: new Date().toISOString(),
  };
  db.competitors.set(id, competitor as any);
  db.logAudit(
    actorId,
    actorName,
    'competitor_created',
    'competitor',
    id,
    `Created market competitor: ${competitor.name}`
  );
  return competitor;
}

export function updateMarketCompetitor(
  db: MirageDB,
  id: string,
  updates: { name?: string; is_active?: boolean; sort_order?: number },
  actorId: string,
  actorName: string
): MarketCompetitor {
  const existing = db.competitors.get(id) as MarketCompetitor | undefined;
  if (!existing) {
    throw new Error(`Competitor not found: ${id}`);
  }
  const previousName = existing.name;

  if (updates.name !== undefined) {
    const cleanName = String(updates.name).trim();
    if (!cleanName) {
      throw new Error('Competitor name cannot be empty.');
    }
    const duplicate = Array.from(db.competitors.values()).find(
      (c: any) => c.id !== id && c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Competitor "${cleanName}" already exists.`);
    }
    existing.name = cleanName;
  }

  if (updates.is_active !== undefined) {
    existing.is_active = Boolean(updates.is_active);
  }
  if (updates.sort_order !== undefined && Number.isFinite(Number(updates.sort_order))) {
    existing.sort_order = Number(updates.sort_order);
  }
  existing.updated_at = new Date().toISOString();

  // Keep competitor_name synchronized on existing competitorPrices observations
  if (previousName !== existing.name) {
    for (const [recId, rec] of db.competitorPrices.entries()) {
      const r = rec as any;
      if (
        r.competitor_id === id ||
        (r.competitor_name && r.competitor_name.trim().toLowerCase() === previousName.trim().toLowerCase())
      ) {
        r.competitor_id = id;
        r.competitor_name = existing.name;
        db.competitorPrices.set(recId, r);
      }
    }
  }

  db.logAudit(
    actorId,
    actorName,
    'competitor_updated',
    'competitor',
    id,
    `Updated market competitor: ${existing.name} (active=${existing.is_active})`
  );
  return existing;
}

export function reorderMarketCompetitors(
  db: MirageDB,
  orderedIds: string[],
  actorId: string,
  actorName: string
): MarketCompetitor[] {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error('ordered_ids array is required.');
  }

  const orderMap = new Map<string, number>();
  orderedIds.forEach((cid, idx) => {
    if (typeof cid === 'string' && db.competitors.has(cid)) {
      orderMap.set(cid, idx + 1);
    }
  });

  let nextOrder = orderMap.size + 1;
  const all = getSortedCompetitors(db);
  for (const comp of all) {
    const stored = db.competitors.get(comp.id) as MarketCompetitor | undefined;
    if (!stored) continue;
    stored.sort_order = orderMap.has(comp.id) ? orderMap.get(comp.id)! : nextOrder++;
    db.competitors.set(comp.id, stored as any);
  }

  db.logAudit(
    actorId,
    actorName,
    'competitors_reordered',
    'competitor',
    'batch',
    `Reordered ${orderMap.size} market competitors`
  );
  return getSortedCompetitors(db);
}

export function deleteMarketCompetitor(
  db: MirageDB,
  id: string,
  actorId: string,
  actorName: string
): void {
  const existing = db.competitors.get(id);
  if (!existing) return;
  db.competitors.delete(id);
  db.logAudit(
    actorId,
    actorName,
    'competitor_deleted',
    'competitor',
    id,
    `Deleted market competitor: ${existing.name}`
  );
}

export function upsertMarketCompetitorPrice(
  db: MirageDB,
  params: {
    id?: string;
    product_id?: string | null;
    tracked_product_id?: string | null;
    competitor_id?: string;
    competitor_name?: string;
    competitor_product_name?: string;
    price?: number;
    competitor_price?: number;
    observation_date?: string;
    source_link?: string;
    competitor_url?: string;
    availability?: MarketAvailability;
    in_stock?: boolean;
    match_status?: MarketMatchStatus;
    notes?: string;
    actor_id: string;
    actor_name: string;
  }
): MarketCompetitorPriceRecord {
  const numericPrice = Number(params.price ?? params.competitor_price);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw new Error('Price must be greater than 0.');
  }

  const rawUrl = String(params.source_link ?? params.competitor_url ?? '').trim();
  if (rawUrl && !isValidSourceUrl(rawUrl)) {
    throw new Error('Source link must be a valid http:// or https:// URL.');
  }

  // Resolve Competitor by ID or Name (create cleanly if a new store name is submitted)
  let compObj: MarketCompetitor | undefined = params.competitor_id
    ? (db.competitors.get(params.competitor_id) as MarketCompetitor | undefined)
    : undefined;

  const submittedCompName = String(params.competitor_name || '').trim();
  if (!compObj && submittedCompName) {
    for (const c of db.competitors.values()) {
      if (c.name.trim().toLowerCase() === submittedCompName.toLowerCase()) {
        compObj = c as MarketCompetitor;
        break;
      }
    }
    if (!compObj) {
      compObj = createMarketCompetitor(db, submittedCompName, params.actor_id, params.actor_name);
    }
  }

  if (!compObj) {
    throw new Error('Competitor is required.');
  }

  // Resolve Product & Match Status
  const rawProdId = String(params.tracked_product_id ?? params.product_id ?? '').trim();
  const explicitUnmatched =
    params.match_status === 'unmatched' ||
    !rawProdId ||
    rawProdId.toLowerCase() === 'unmatched';

  const prod = !explicitUnmatched ? db.products.get(rawProdId) : undefined;
  if (!explicitUnmatched && !prod) {
    throw new Error(`Product not found: ${rawProdId}`);
  }

  const resolvedMatchStatus: MarketMatchStatus = prod ? 'matched' : 'unmatched';
  const resolvedAvailability: MarketAvailability =
    params.availability === 'out_of_stock' || params.in_stock === false
      ? 'out_of_stock'
      : 'available';
  const resolvedInStock = resolvedAvailability === 'available';

  const compProductName =
    String(params.competitor_product_name || '').trim() ||
    prod?.display_name ||
    'Unmatched Product';

  const obsDate = normalizeObservationDate(params.observation_date);
  const nowIso = new Date().toISOString();

  // Auto-add product to tracked_products on first matched entry
  if (prod && !db.trackedProductIds.has(prod.id)) {
    db.trackedProductIds.add(prod.id);
  }

  const existingRecord = params.id ? (db.competitorPrices.get(params.id) as any) : undefined;
  const id = existingRecord ? existingRecord.id : `cp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  // Build recorded_at preserving observation_date so freshness filters work accurately
  const recordedAt =
    existingRecord && existingRecord.observation_date === obsDate && existingRecord.recorded_at
      ? existingRecord.recorded_at
      : obsDate === nowIso.slice(0, 10)
      ? nowIso
      : `${obsDate}T12:00:00.000Z`;

  const record: MarketCompetitorPriceRecord = {
    id,
    tracked_product_id: prod ? prod.id : null,
    competitor_id: compObj.id,
    competitor_product_name: compProductName,
    price: numericPrice,
    observation_date: obsDate,
    source_link: rawUrl || undefined,
    availability: resolvedAvailability,
    match_status: resolvedMatchStatus,
    notes: params.notes?.trim() || undefined,
    product_id: prod ? prod.id : null,
    product_name: prod ? prod.display_name : compProductName,
    sku: prod ? prod.sku : 'UNMATCHED',
    matching_status: resolvedMatchStatus,
    competitor_name: compObj.name,
    competitor_price: numericPrice,
    competitor_url: rawUrl || undefined,
    in_stock: resolvedInStock,
    recorded_at: recordedAt,
    updated_at: nowIso,
  };

  db.competitorPrices.set(id, record as any);

  db.logAudit(
    params.actor_id,
    params.actor_name,
    existingRecord ? 'competitor_price_updated' : 'competitor_price_logged',
    'competitor_price',
    id,
    `${existingRecord ? 'Updated' : 'Logged'} competitor price for ${record.product_name}: ৳${record.price} (${record.competitor_name})`
  );

  return record;
}
