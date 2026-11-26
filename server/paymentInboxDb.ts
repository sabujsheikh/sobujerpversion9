/**
 * Isolated Durable Persistence for Payment Inbox (Phase 1)
 *
 * Uses Node.js built-in `node:sqlite` (`DatabaseSync` + `backup`).
 * Runtime policy: Pinned to Node >= 22.16.0 < 23.0.0 (`package.json` engines).
 * Note: `node:sqlite` carries Experimental status in Node 22 LTS; this module
 * is intentionally isolated from the legacy in-memory `MirageDB` (`server/db.ts`)
 * and enforces strict WAL durability, parameterized statements, and data minimization.
 */

import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PaymentEmailAuthPolicy,
  PaymentEmailSourceRecord,
  PaymentInboxAuditEntry,
  PaymentInboxAuthStatus,
  PaymentInboxChannelType,
  PaymentInboxParseStatus,
  PaymentInboxReviewStatus,
  PaymentNotificationRecord,
  PaymentSyncHeartbeatRecord,
} from '../src/types';

const FORBIDDEN_INPUT_KEYS = new Set([
  'raw_body',
  'rawBody',
  'raw_html',
  'rawHtml',
  'html_body',
  'email_body',
  'attachments',
  'balance',
  'available_balance',
  'ledger_balance',
  'closing_balance',
  'full_account_number',
  'account_number',
  'statement',
  'bank_statement',
  'order_id',
]);

const BALANCE_LEAK_REGEX = /\b(?:available\s+balance|current\s+balance|ledger\s+balance|closing\s+bal(?:ance)?|avbl\s+bal|a\/c\s+bal)\b/i;

export interface CreatePaymentNotificationInput {
  gmail_message_id: string;
  provider_key: string;
  provider_label: string;
  channel_type: PaymentInboxChannelType;
  amount_bdt: number | null;
  currency?: 'BDT';
  trx_id: string | null;
  masked_sender: string | null;
  email_received_at: string;
  auth_status: PaymentInboxAuthStatus;
  auth_detail?: string | null;
  parse_status: PaymentInboxParseStatus;
  needs_review_code?: string | null;
  [extra: string]: unknown;
}

export interface UpsertEmailSourceInput {
  id?: string;
  source_name: string;
  provider_key: string;
  channel_type: PaymentInboxChannelType;
  sender_pattern: string;
  auth_policy?: PaymentEmailAuthPolicy;
  enabled?: boolean;
  notes?: string | null;
}

export interface RecordHeartbeatInput {
  source_mode: 'apps_script_webhook' | 'gmail_oauth_fallback';
  run_status: 'ok' | 'partial_error' | 'error';
  processed_count?: number;
  flagged_count?: number;
  needs_review_count?: number;
  pending_queue_size?: number;
  error_summary?: string | null;
}

export interface AuditLogInput {
  actor_id: string;
  actor_name: string;
  actor_tier: number;
  action: string;
  target_type: string;
  target_id: string;
  details?: Record<string, unknown>;
  ip_address?: string | null;
}

export function normalizeTrxId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned || null;
}

export function sanitizeFreeTextNote(raw: string | null | undefined, maxLen = 64): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .replace(/[\u0000-\u001F\u007F<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (BALANCE_LEAK_REGEX.test(cleaned)) {
    throw new Error('Note contains forbidden balance terminology.');
  }
  return cleaned.slice(0, maxLen);
}

function assertNoForbiddenKeys(obj: Record<string, unknown>, context: string): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_INPUT_KEYS.has(key)) {
      throw new Error(`Data minimization violation in ${context}: forbidden field "${key}" is not allowed.`);
    }
  }
}

function assertSafeMaskedSender(sender: string | null | undefined): string | null {
  if (sender === null || sender === undefined) return null;
  const cleaned = sanitizeFreeTextNote(sender, 64);
  if (!cleaned) return null;
  // Reject unmasked long account/phone digit sequences (>= 8 contiguous digits)
  if (/\d{8,}/.test(cleaned)) {
    throw new Error('Data minimization violation: sender identifier must be masked before storage.');
  }
  return cleaned;
}

function rowToNotification(row: Record<string, unknown>): PaymentNotificationRecord {
  return {
    id: String(row.id),
    gmail_message_id: String(row.gmail_message_id),
    provider_key: String(row.provider_key),
    provider_label: String(row.provider_label),
    channel_type: row.channel_type as PaymentInboxChannelType,
    amount_bdt: row.amount_bdt === null || row.amount_bdt === undefined ? null : Number(row.amount_bdt),
    currency: 'BDT',
    trx_id: row.trx_id ? String(row.trx_id) : null,
    normalized_trx_id: row.normalized_trx_id ? String(row.normalized_trx_id) : null,
    masked_sender: row.masked_sender ? String(row.masked_sender) : null,
    email_received_at: String(row.email_received_at),
    auth_status: row.auth_status as PaymentInboxAuthStatus,
    auth_detail: row.auth_detail ? String(row.auth_detail) : null,
    parse_status: row.parse_status as PaymentInboxParseStatus,
    needs_review_code: row.needs_review_code ? String(row.needs_review_code) : null,
    duplicate_flag: Number(row.duplicate_flag) === 1,
    duplicate_of_id: row.duplicate_of_id ? String(row.duplicate_of_id) : null,
    status: row.status as PaymentInboxReviewStatus,
    order_ref_note: row.order_ref_note ? String(row.order_ref_note) : null,
    checked_by_id: row.checked_by_id ? String(row.checked_by_id) : null,
    checked_by_name: row.checked_by_name ? String(row.checked_by_name) : null,
    checked_at: row.checked_at ? String(row.checked_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export class PaymentInboxDatabase {
  private db!: DatabaseSync;
  public readonly dbPath: string;
  private readonly isMemory: boolean;
  private pendingRescanDays = 0;
  private txDepth = 0;

  constructor(dbPath?: string) {
    const resolved =
      dbPath ||
      process.env.PAYMENT_INBOX_DB_PATH ||
      path.join(process.cwd(), 'data', 'payment-inbox.sqlite');
    this.isMemory = resolved === ':memory:';
    this.dbPath = this.isMemory ? ':memory:' : path.resolve(resolved);
    this.openAndMigrate();
  }

  private openAndMigrate(): void {
    if (!this.isMemory) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath, {
      timeout: 5000,
      enableForeignKeyConstraints: true,
    });

    if (!this.isMemory) {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS payment_notifications (
        id TEXT PRIMARY KEY,
        gmail_message_id TEXT NOT NULL UNIQUE,
        provider_key TEXT NOT NULL,
        provider_label TEXT NOT NULL,
        channel_type TEXT NOT NULL CHECK (channel_type IN ('bangla_qr', 'bank_transfer')),
        amount_bdt REAL CHECK (amount_bdt IS NULL OR amount_bdt > 0),
        currency TEXT NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
        trx_id TEXT,
        normalized_trx_id TEXT,
        masked_sender TEXT,
        email_received_at TEXT NOT NULL,
        auth_status TEXT NOT NULL CHECK (auth_status IN ('authenticated', 'unauthenticated_sender')),
        auth_detail TEXT,
        parse_status TEXT NOT NULL CHECK (parse_status IN ('parsed', 'needs_review')),
        needs_review_code TEXT,
        duplicate_flag INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_flag IN (0, 1)),
        duplicate_of_id TEXT,
        status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified', 'checked')),
        order_ref_note TEXT,
        checked_by_id TEXT,
        checked_by_name TEXT,
        checked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_payin_status_received
        ON payment_notifications (status, email_received_at DESC);

      CREATE INDEX IF NOT EXISTS idx_payin_provider_trx
        ON payment_notifications (provider_key, normalized_trx_id);

      CREATE INDEX IF NOT EXISTS idx_payin_parse_status
        ON payment_notifications (parse_status, email_received_at DESC);

      CREATE TABLE IF NOT EXISTS payment_inbox_audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        actor_tier INTEGER NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL,
        ip_address TEXT,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_payin_audit_created
        ON payment_inbox_audit_logs (created_at DESC);

      CREATE TABLE IF NOT EXISTS payment_email_sources (
        id TEXT PRIMARY KEY,
        source_name TEXT NOT NULL,
        provider_key TEXT NOT NULL,
        channel_type TEXT NOT NULL CHECK (channel_type IN ('bangla_qr', 'bank_transfer')),
        sender_pattern TEXT NOT NULL UNIQUE,
        auth_policy TEXT NOT NULL DEFAULT 'dmarc_pass' CHECK (auth_policy IN ('dmarc_pass', 'dkim_pass_aligned')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        notes TEXT,
        created_by_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS payment_sync_heartbeats (
        id TEXT PRIMARY KEY,
        source_mode TEXT NOT NULL CHECK (source_mode IN ('apps_script_webhook', 'gmail_oauth_fallback')),
        run_status TEXT NOT NULL CHECK (run_status IN ('ok', 'partial_error', 'error')),
        processed_count INTEGER NOT NULL DEFAULT 0,
        flagged_count INTEGER NOT NULL DEFAULT 0,
        needs_review_count INTEGER NOT NULL DEFAULT 0,
        pending_queue_size INTEGER NOT NULL DEFAULT 0,
        rescan_requested_days INTEGER NOT NULL DEFAULT 0,
        error_summary TEXT,
        received_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_payin_heartbeat_received
        ON payment_sync_heartbeats (received_at DESC);

      CREATE TABLE IF NOT EXISTS webhook_replay_nonces (
        nonce TEXT PRIMARY KEY,
        received_at_ms INTEGER NOT NULL,
        expires_at_ms INTEGER NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_payin_nonces_expires
        ON webhook_replay_nonces (expires_at_ms);

      CREATE TABLE IF NOT EXISTS payment_sync_control_state (
        key TEXT PRIMARY KEY,
        value_text TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
    `);
  }

  public runInTransaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const spName = `sp_payin_${this.txDepth}`;
    this.txDepth += 1;

    if (isOuter) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT ${spName}`);
    }

    try {
      const result = fn();
      if (isOuter) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
      return result;
    } catch (err) {
      try {
        if (isOuter) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          this.db.exec(`RELEASE SAVEPOINT ${spName}`);
        }
      } catch {
        // Ignore rollback failure if transaction already aborted
      }
      throw err;
    } finally {
      this.txDepth = Math.max(0, this.txDepth - 1);
    }
  }

  public insertNotificationIdempotent(
    input: CreatePaymentNotificationInput,
    actor?: { id: string; name: string; tier: number; ip?: string | null }
  ): {
    inserted: boolean;
    duplicate_reason: 'none' | 'gmail_message_id' | 'provider_trx_id';
    notification: PaymentNotificationRecord;
  } {
    assertNoForbiddenKeys(input as Record<string, unknown>, 'insertNotificationIdempotent');

    const gmailMsgId = String(input.gmail_message_id || '').trim();
    if (!gmailMsgId) throw new Error('gmail_message_id is required.');

    const providerKey = String(input.provider_key || '').trim().toLowerCase();
    const providerLabel = sanitizeFreeTextNote(input.provider_label, 80);
    if (!providerKey || !providerLabel) throw new Error('provider_key and provider_label are required.');

    if (input.channel_type !== 'bangla_qr' && input.channel_type !== 'bank_transfer') {
      throw new Error('channel_type must be bangla_qr or bank_transfer.');
    }

    const amountBdt = input.amount_bdt === null || input.amount_bdt === undefined ? null : Number(input.amount_bdt);
    if (amountBdt !== null && (!Number.isFinite(amountBdt) || amountBdt <= 0)) {
      throw new Error('amount_bdt must be a positive number or null.');
    }

    const trxId = input.trx_id ? sanitizeFreeTextNote(input.trx_id, 64) : null;
    const normalizedTrx = normalizeTrxId(trxId);
    const maskedSender = assertSafeMaskedSender(input.masked_sender);
    const authDetail = input.auth_detail ? sanitizeFreeTextNote(input.auth_detail, 160) : null;
    const needsReviewCode = input.needs_review_code ? sanitizeFreeTextNote(input.needs_review_code, 48) : null;

    if (input.parse_status === 'parsed' && (!amountBdt || !normalizedTrx)) {
      throw new Error('Parsed notifications require positive amount_bdt and valid trx_id.');
    }

    return this.runInTransaction(() => {
      const existingByMsg = this.db
        .prepare('SELECT * FROM payment_notifications WHERE gmail_message_id = ?')
        .get(gmailMsgId) as Record<string, unknown> | undefined;

      if (existingByMsg) {
        return {
          inserted: false,
          duplicate_reason: 'gmail_message_id' as const,
          notification: rowToNotification(existingByMsg),
        };
      }

      let duplicateFlag = 0;
      let duplicateOfId: string | null = null;

      if (normalizedTrx) {
        const priorSameTrx = this.db
          .prepare(
            `SELECT id FROM payment_notifications
             WHERE provider_key = ? AND normalized_trx_id = ?
             ORDER BY created_at ASC LIMIT 1`
          )
          .get(providerKey, normalizedTrx) as { id: string } | undefined;

        if (priorSameTrx) {
          duplicateFlag = 1;
          duplicateOfId = priorSameTrx.id;
        }
      }

      const now = new Date().toISOString();
      const id = `PAYIN-${crypto.randomBytes(6).toString('hex')}`;

      this.db
        .prepare(
          `INSERT INTO payment_notifications (
            id, gmail_message_id, provider_key, provider_label, channel_type,
            amount_bdt, currency, trx_id, normalized_trx_id, masked_sender,
            email_received_at, auth_status, auth_detail, parse_status, needs_review_code,
            duplicate_flag, duplicate_of_id, status, order_ref_note,
            checked_by_id, checked_by_name, checked_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'BDT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', NULL, NULL, NULL, NULL, ?, ?)`
        )
        .run(
          id,
          gmailMsgId,
          providerKey,
          providerLabel,
          input.channel_type,
          amountBdt,
          trxId,
          normalizedTrx,
          maskedSender,
          input.email_received_at || now,
          input.auth_status,
          authDetail,
          input.parse_status,
          needsReviewCode,
          duplicateFlag,
          duplicateOfId,
          now,
          now
        );

      const insertedRow = this.db
        .prepare('SELECT * FROM payment_notifications WHERE id = ?')
        .get(id) as Record<string, unknown>;

      this.logAuditInternal({
        actor_id: actor?.id || 'system_ingest',
        actor_name: actor?.name || 'Payment Ingestion',
        actor_tier: actor?.tier ?? 0,
        action: 'payment_inbox_ingested',
        target_type: 'payment_notification',
        target_id: id,
        details: {
          provider_key: providerKey,
          channel_type: input.channel_type,
          parse_status: input.parse_status,
          auth_status: input.auth_status,
          duplicate_flag: duplicateFlag === 1,
          duplicate_of_id: duplicateOfId,
        },
        ip_address: actor?.ip || null,
      });

      return {
        inserted: true,
        duplicate_reason: duplicateFlag === 1 ? ('provider_trx_id' as const) : ('none' as const),
        notification: rowToNotification(insertedRow),
      };
    });
  }

  public listNotifications(options: {
    status?: 'unverified' | 'checked' | 'all';
    channel?: PaymentInboxChannelType | 'all';
    q?: string;
    includeNeedsReview?: boolean;
    limit?: number;
    offset?: number;
  }): { items: PaymentNotificationRecord[]; total: number } {
    const where: string[] = [];
    const params: (string | number)[] = [];

    if (!options.includeNeedsReview) {
      where.push(`parse_status = 'parsed'`);
    }

    if (options.status && options.status !== 'all') {
      where.push('status = ?');
      params.push(options.status);
    }

    if (options.channel && options.channel !== 'all') {
      where.push('channel_type = ?');
      params.push(options.channel);
    }

    if (options.q && options.q.trim()) {
      const needle = `%${options.q.trim().toLowerCase()}%`;
      where.push(
        `(LOWER(COALESCE(trx_id, '')) LIKE ? OR LOWER(COALESCE(masked_sender, '')) LIKE ? OR LOWER(provider_label) LIKE ? OR LOWER(COALESCE(order_ref_note, '')) LIKE ? OR CAST(COALESCE(amount_bdt, '') AS TEXT) LIKE ?)`
      );
      params.push(needle, needle, needle, needle, needle);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, Number(options.limit || 50)));
    const offset = Math.max(0, Number(options.offset || 0));

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM payment_notifications ${whereSql}`)
      .get(...params) as { cnt: number };

    const rows = this.db
      .prepare(
        `SELECT * FROM payment_notifications ${whereSql}
         ORDER BY email_received_at DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Record<string, unknown>[];

    return {
      items: rows.map(rowToNotification),
      total: Number(totalRow?.cnt || 0),
    };
  }

  public getNotificationById(id: string): PaymentNotificationRecord | null {
    const row = this.db
      .prepare('SELECT * FROM payment_notifications WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? rowToNotification(row) : null;
  }

  public markNotificationChecked(params: {
    id: string;
    order_ref_note?: string | null;
    actor_id: string;
    actor_name: string;
    actor_tier: number;
    ip_address?: string | null;
  }): PaymentNotificationRecord {
    const sanitizedNote = sanitizeFreeTextNote(params.order_ref_note, 64);

    return this.runInTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM payment_notifications WHERE id = ?')
        .get(params.id) as Record<string, unknown> | undefined;

      if (!existing) {
        throw new Error('Payment notification not found.');
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE payment_notifications
           SET status = 'checked',
               order_ref_note = ?,
               checked_by_id = ?,
               checked_by_name = ?,
               checked_at = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .run(sanitizedNote, params.actor_id, params.actor_name, now, now, params.id);

      const updated = this.db
        .prepare('SELECT * FROM payment_notifications WHERE id = ?')
        .get(params.id) as Record<string, unknown>;

      this.logAuditInternal({
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        actor_tier: params.actor_tier,
        action: 'payment_inbox_checked',
        target_type: 'payment_notification',
        target_id: params.id,
        details: {
          previous_status: existing.status,
          new_status: 'checked',
          order_ref_note: sanitizedNote,
          trx_id: existing.trx_id || null,
        },
        ip_address: params.ip_address || null,
      });

      return rowToNotification(updated);
    });
  }

  public reopenNotification(params: {
    id: string;
    reason?: string | null;
    actor_id: string;
    actor_name: string;
    actor_tier: number;
    ip_address?: string | null;
  }): PaymentNotificationRecord {
    const cleanReason = sanitizeFreeTextNote(params.reason, 120);

    return this.runInTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM payment_notifications WHERE id = ?')
        .get(params.id) as Record<string, unknown> | undefined;

      if (!existing) {
        throw new Error('Payment notification not found.');
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE payment_notifications
           SET status = 'unverified',
               checked_by_id = NULL,
               checked_by_name = NULL,
               checked_at = NULL,
               updated_at = ?
           WHERE id = ?`
        )
        .run(now, params.id);

      const updated = this.db
        .prepare('SELECT * FROM payment_notifications WHERE id = ?')
        .get(params.id) as Record<string, unknown>;

      this.logAuditInternal({
        actor_id: params.actor_id,
        actor_name: params.actor_name,
        actor_tier: params.actor_tier,
        action: 'payment_inbox_reopened',
        target_type: 'payment_notification',
        target_id: params.id,
        details: {
          previous_status: existing.status,
          new_status: 'unverified',
          reason: cleanReason,
          preserved_order_ref_note: existing.order_ref_note || null,
        },
        ip_address: params.ip_address || null,
      });

      return rowToNotification(updated);
    });
  }

  public upsertEmailSource(
    input: UpsertEmailSourceInput,
    actor: { id: string; name: string; tier: number; ip?: string | null }
  ): PaymentEmailSourceRecord {
    const sourceName = sanitizeFreeTextNote(input.source_name, 80);
    const providerKey = String(input.provider_key || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const senderPattern = String(input.sender_pattern || '').trim().toLowerCase();
    const authPolicy: PaymentEmailAuthPolicy =
      input.auth_policy === 'dkim_pass_aligned' ? 'dkim_pass_aligned' : 'dmarc_pass';
    const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
    const notes = sanitizeFreeTextNote(input.notes, 160);

    if (!sourceName || !providerKey || !senderPattern) {
      throw new Error('source_name, provider_key, and sender_pattern are required.');
    }
    if (input.channel_type !== 'bangla_qr' && input.channel_type !== 'bank_transfer') {
      throw new Error('channel_type must be bangla_qr or bank_transfer.');
    }

    return this.runInTransaction(() => {
      const existing = input.id
        ? (this.db.prepare('SELECT * FROM payment_email_sources WHERE id = ?').get(input.id) as Record<string, unknown> | undefined)
        : (this.db.prepare('SELECT * FROM payment_email_sources WHERE sender_pattern = ?').get(senderPattern) as Record<string, unknown> | undefined);

      const now = new Date().toISOString();
      const id = existing ? String(existing.id) : `SRC-${crypto.randomBytes(5).toString('hex')}`;

      if (existing) {
        this.db
          .prepare(
            `UPDATE payment_email_sources
             SET source_name = ?, provider_key = ?, channel_type = ?, sender_pattern = ?,
                 auth_policy = ?, enabled = ?, notes = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(sourceName, providerKey, input.channel_type, senderPattern, authPolicy, enabled ? 1 : 0, notes, now, id);
      } else {
        this.db
          .prepare(
            `INSERT INTO payment_email_sources (
              id, source_name, provider_key, channel_type, sender_pattern,
              auth_policy, enabled, notes, created_by_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            sourceName,
            providerKey,
            input.channel_type,
            senderPattern,
            authPolicy,
            enabled ? 1 : 0,
            notes,
            actor.id,
            now,
            now
          );
      }

      const row = this.db.prepare('SELECT * FROM payment_email_sources WHERE id = ?').get(id) as Record<string, unknown>;

      this.logAuditInternal({
        actor_id: actor.id,
        actor_name: actor.name,
        actor_tier: actor.tier,
        action: existing ? 'payment_email_source_updated' : 'payment_email_source_created',
        target_type: 'payment_email_source',
        target_id: id,
        details: {
          source_name: sourceName,
          provider_key: providerKey,
          channel_type: input.channel_type,
          sender_pattern: senderPattern,
          auth_policy: authPolicy,
          enabled,
        },
        ip_address: actor.ip || null,
      });

      return {
        id: String(row.id),
        source_name: String(row.source_name),
        provider_key: String(row.provider_key),
        channel_type: row.channel_type as PaymentInboxChannelType,
        sender_pattern: String(row.sender_pattern),
        auth_policy: row.auth_policy as PaymentEmailAuthPolicy,
        enabled: Number(row.enabled) === 1,
        notes: row.notes ? String(row.notes) : null,
        created_by_id: String(row.created_by_id),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      };
    });
  }

  public listEmailSources(): PaymentEmailSourceRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM payment_email_sources ORDER BY source_name ASC')
      .all() as Record<string, unknown>[];

    return rows.map((row) => ({
      id: String(row.id),
      source_name: String(row.source_name),
      provider_key: String(row.provider_key),
      channel_type: row.channel_type as PaymentInboxChannelType,
      sender_pattern: String(row.sender_pattern),
      auth_policy: row.auth_policy as PaymentEmailAuthPolicy,
      enabled: Number(row.enabled) === 1,
      notes: row.notes ? String(row.notes) : null,
      created_by_id: String(row.created_by_id),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }));
  }

  public recordHeartbeat(input: RecordHeartbeatInput): PaymentSyncHeartbeatRecord {
    const now = new Date().toISOString();
    const id = `HB-${crypto.randomBytes(6).toString('hex')}`;
    const errSummary = sanitizeFreeTextNote(input.error_summary, 200);

    return this.runInTransaction(() => {
      const pendingDays = this.getRequestedRescanDaysInternal();

      this.db
        .prepare(
          `INSERT INTO payment_sync_heartbeats (
            id, source_mode, run_status, processed_count, flagged_count,
            needs_review_count, pending_queue_size, rescan_requested_days, error_summary, received_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.source_mode,
          input.run_status,
          Number(input.processed_count || 0),
          Number(input.flagged_count || 0),
          Number(input.needs_review_count || 0),
          Number(input.pending_queue_size || 0),
          pendingDays,
          errSummary,
          now
        );

      if (pendingDays > 0) {
        this.db.prepare(`DELETE FROM payment_sync_control_state WHERE key = 'rescan_requested_days'`).run();
        this.pendingRescanDays = 0;
      }

      const row = this.db.prepare('SELECT * FROM payment_sync_heartbeats WHERE id = ?').get(id) as Record<string, unknown>;
      return {
        id: String(row.id),
        source_mode: row.source_mode as 'apps_script_webhook' | 'gmail_oauth_fallback',
        run_status: row.run_status as 'ok' | 'partial_error' | 'error',
        processed_count: Number(row.processed_count),
        flagged_count: Number(row.flagged_count),
        needs_review_count: Number(row.needs_review_count),
        pending_queue_size: Number(row.pending_queue_size),
        rescan_requested_days: Number(row.rescan_requested_days),
        error_summary: row.error_summary ? String(row.error_summary) : null,
        received_at: String(row.received_at),
      };
    });
  }

  public getLatestHeartbeat(): PaymentSyncHeartbeatRecord | null {
    const row = this.db
      .prepare('SELECT * FROM payment_sync_heartbeats ORDER BY received_at DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      source_mode: row.source_mode as 'apps_script_webhook' | 'gmail_oauth_fallback',
      run_status: row.run_status as 'ok' | 'partial_error' | 'error',
      processed_count: Number(row.processed_count),
      flagged_count: Number(row.flagged_count),
      needs_review_count: Number(row.needs_review_count),
      pending_queue_size: Number(row.pending_queue_size),
      rescan_requested_days: Number(row.rescan_requested_days),
      error_summary: row.error_summary ? String(row.error_summary) : null,
      received_at: String(row.received_at),
    };
  }

  private getRequestedRescanDaysInternal(): number {
    const row = this.db
      .prepare(`SELECT value_text FROM payment_sync_control_state WHERE key = 'rescan_requested_days'`)
      .get() as { value_text: string } | undefined;
    return row ? Math.max(0, Number(row.value_text) || 0) : this.pendingRescanDays;
  }

  public getRequestedRescanDays(): number {
    return this.getRequestedRescanDaysInternal();
  }

  public requestRescan(
    days: number,
    actor: { id: string; name: string; tier: number; ip?: string | null }
  ): { rescan_requested_days: number; queued_at: string } {
    const boundedDays = Math.min(30, Math.max(1, Math.floor(days || 7)));
    const now = new Date().toISOString();

    return this.runInTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO payment_sync_control_state (key, value_text, updated_at)
           VALUES ('rescan_requested_days', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_text = excluded.value_text, updated_at = excluded.updated_at`
        )
        .run(String(boundedDays), now);
      this.pendingRescanDays = boundedDays;

      this.logAuditInternal({
        actor_id: actor.id,
        actor_name: actor.name,
        actor_tier: actor.tier,
        action: 'payment_email_rescan_requested',
        target_type: 'payment_sync_control',
        target_id: 'rescan_requested_days',
        details: { days: boundedDays },
        ip_address: actor.ip || null,
      });

      return { rescan_requested_days: boundedDays, queued_at: now };
    });
  }

  /**
   * Consume a webhook replay nonce atomically. Returns true if fresh and recorded;
   * false if the nonce was already seen within its validity window.
   */
  public consumeReplayNonce(nonce: string, ttlMs = 15 * 60 * 1000, nowMs = Date.now()): boolean {
    const cleanNonce = String(nonce || '').trim();
    if (!cleanNonce || cleanNonce.length > 128) return false;

    return this.runInTransaction(() => {
      this.db.prepare('DELETE FROM webhook_replay_nonces WHERE expires_at_ms <= ?').run(nowMs);
      const existing = this.db
        .prepare('SELECT nonce FROM webhook_replay_nonces WHERE nonce = ?')
        .get(cleanNonce) as { nonce: string } | undefined;

      if (existing) {
        return false;
      }

      this.db
        .prepare('INSERT INTO webhook_replay_nonces (nonce, received_at_ms, expires_at_ms) VALUES (?, ?, ?)')
        .run(cleanNonce, nowMs, nowMs + ttlMs);
      return true;
    });
  }

  public countActiveReplayNonces(nowMs = Date.now()): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM webhook_replay_nonces WHERE expires_at_ms > ?')
      .get(nowMs) as { cnt: number };
    return Number(row?.cnt || 0);
  }

  public logAudit(entry: AuditLogInput): PaymentInboxAuditEntry {
    return this.runInTransaction(() => this.logAuditInternal(entry));
  }

  private logAuditInternal(entry: AuditLogInput): PaymentInboxAuditEntry {
    const id = `PAUD-${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const safeDetails = entry.details ? { ...entry.details } : {};
    assertNoForbiddenKeys(safeDetails, 'payment_inbox_audit_logs');

    const detailsJson = JSON.stringify(safeDetails);
    this.db
      .prepare(
        `INSERT INTO payment_inbox_audit_logs (
          id, actor_id, actor_name, actor_tier, action, target_type, target_id, details_json, ip_address, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        entry.actor_id,
        entry.actor_name,
        Number(entry.actor_tier || 0),
        entry.action,
        entry.target_type,
        entry.target_id,
        detailsJson,
        entry.ip_address || null,
        now
      );

    return {
      id,
      actor_id: entry.actor_id,
      actor_name: entry.actor_name,
      actor_tier: Number(entry.actor_tier || 0),
      action: entry.action,
      target_type: entry.target_type,
      target_id: entry.target_id,
      details: safeDetails,
      ip_address: entry.ip_address || null,
      created_at: now,
    };
  }

  public listAuditLogs(limit = 100): PaymentInboxAuditEntry[] {
    const bounded = Math.min(500, Math.max(1, Number(limit || 100)));
    const rows = this.db
      .prepare('SELECT * FROM payment_inbox_audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(bounded) as Record<string, unknown>[];

    return rows.map((row) => ({
      id: String(row.id),
      actor_id: String(row.actor_id),
      actor_name: String(row.actor_name),
      actor_tier: Number(row.actor_tier),
      action: String(row.action),
      target_type: String(row.target_type),
      target_id: String(row.target_id),
      details: (() => {
        try {
          return JSON.parse(String(row.details_json || '{}'));
        } catch {
          return {};
        }
      })(),
      ip_address: row.ip_address ? String(row.ip_address) : null,
      created_at: String(row.created_at),
    }));
  }

  public checkIntegrity(): { ok: boolean; result: string; counts: Record<string, number> } {
    const integrityRow = this.db.prepare('PRAGMA integrity_check;').get() as Record<string, unknown>;
    const result = String(Object.values(integrityRow || {})[0] || 'unknown');
    const notifications = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM payment_notifications').get() as { cnt: number }).cnt
    );
    const auditLogs = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM payment_inbox_audit_logs').get() as { cnt: number }).cnt
    );
    const sources = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM payment_email_sources').get() as { cnt: number }).cnt
    );
    const heartbeats = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM payment_sync_heartbeats').get() as { cnt: number }).cnt
    );
    return {
      ok: result.toLowerCase() === 'ok',
      result,
      counts: {
        payment_notifications: notifications,
        payment_inbox_audit_logs: auditLogs,
        payment_email_sources: sources,
        payment_sync_heartbeats: heartbeats,
      },
    };
  }

  public async createConsistentSnapshotFile(destPath: string): Promise<number> {
    if (!this.isMemory) {
      fs.mkdirSync(path.dirname(path.resolve(destPath)), { recursive: true });
    }
    return sqliteBackup(this.db, destPath);
  }

  public replaceFromVerifiedSqliteFile(
    verifiedSourcePath: string,
    actor: { id: string; name: string; tier: number; ip?: string | null },
    backupManifestInfo: { backup_id: string; sha256_plaintext: string }
  ): { integrity_ok: boolean; counts: Record<string, number> } {
    if (this.isMemory) {
      throw new Error('Cannot swap file-backed database for an :memory: SQLite instance.');
    }

    const resolvedSource = path.resolve(verifiedSourcePath);
    if (!fs.existsSync(resolvedSource)) {
      throw new Error('Verified restore staging file does not exist.');
    }

    this.close();
    try {
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${this.dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }
      fs.copyFileSync(resolvedSource, this.dbPath);
    } finally {
      this.openAndMigrate();
    }

    const integrity = this.checkIntegrity();
    this.logAudit({
      actor_id: actor.id,
      actor_name: actor.name,
      actor_tier: actor.tier,
      action: 'payment_inbox_backup_restored',
      target_type: 'payment_inbox_db',
      target_id: backupManifestInfo.backup_id,
      details: {
        sha256_plaintext: backupManifestInfo.sha256_plaintext,
        integrity_ok: integrity.ok,
        restored_counts: integrity.counts,
      },
      ip_address: actor.ip || null,
    });

    return {
      integrity_ok: integrity.ok,
      counts: integrity.counts,
    };
  }

  public close(): void {
    this.txDepth = 0;
    try {
      this.db.close();
    } catch {
      // Ignore if already closed
    }
  }
}

let singletonInstance: PaymentInboxDatabase | null = null;

export function getPaymentInboxDb(): PaymentInboxDatabase {
  if (!singletonInstance) {
    singletonInstance = new PaymentInboxDatabase();
  }
  return singletonInstance;
}
