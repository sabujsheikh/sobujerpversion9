/**
 * Isolated Encrypted Off-Server Backup & Restoration Tooling (Phase 1)
 *
 * Uses `node:sqlite` online `backup()` to stage a consistent snapshot, verifies
 * SQLite `PRAGMA integrity_check`, hashes the plaintext bytes with SHA-256,
 * encrypts using AES-256-GCM, and passes the encrypted artifact to an off-server
 * destination adapter interface (default local staging adapter for dev/testing;
 * no production cloud credentials required in Phase 1).
 */

import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PaymentInboxDatabase } from './paymentInboxDb';

const REQUIRED_TABLES = [
  'payment_notifications',
  'payment_inbox_audit_logs',
  'payment_email_sources',
  'payment_sync_heartbeats',
  'webhook_replay_nonces',
];

export interface EncryptedBackupEnvelope {
  format: 'mirage-payin-backup-v1';
  backup_id: string;
  created_at: string;
  sha256_plaintext: string;
  size_bytes: number;
  iv_b64: string;
  auth_tag_b64: string;
  ciphertext_b64: string;
}

export interface BackupCreationResult {
  backup_id: string;
  filename: string;
  destination_ref: string;
  created_at: string;
  sha256_plaintext: string;
  plaintext_bytes: number;
  encrypted_bytes: number;
  integrity_ok: boolean;
}

export interface BackupVerificationResult {
  valid: boolean;
  backup_id: string;
  sha256_plaintext: string;
  integrity_ok: boolean;
  missing_tables: string[];
  counts: Record<string, number>;
}

/**
 * Off-server storage adapter boundary. Production deployments on VPS/Docker
 * implement this interface for Cloudflare R2 / Backblaze B2 / S3 with object lock.
 * Phase 1 uses LocalOffServerStagingDestination for offline/dev validation.
 */
export interface OffServerBackupAdapter {
  readonly adapterName: string;
  uploadEncryptedBackup(filename: string, payloadBytes: Buffer): Promise<string>;
  downloadEncryptedBackup(filenameOrRef: string): Promise<Buffer>;
  listEncryptedBackups(): Promise<string[]>;
}

export class LocalOffServerStagingAdapter implements OffServerBackupAdapter {
  public readonly adapterName = 'local_off_server_staging';
  public readonly directory: string;

  constructor(directory?: string) {
    this.directory = path.resolve(
      directory ||
        process.env.PAYMENT_INBOX_BACKUP_DIR ||
        path.join(process.cwd(), 'data', 'offserver-backup-staging')
    );
  }

  public async uploadEncryptedBackup(filename: string, payloadBytes: Buffer): Promise<string> {
    const safeName = path.basename(filename);
    fs.mkdirSync(this.directory, { recursive: true });
    const target = path.resolve(this.directory, safeName);
    if (!target.startsWith(this.directory + path.sep)) {
      throw new Error('Invalid backup filename.');
    }
    const tmp = `${target}.tmp-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, payloadBytes);
    fs.renameSync(tmp, target);
    return target;
  }

  public async downloadEncryptedBackup(filenameOrRef: string): Promise<Buffer> {
    const safeName = path.basename(filenameOrRef);
    const target = path.resolve(this.directory, safeName);
    if (!target.startsWith(this.directory + path.sep) || !fs.existsSync(target)) {
      throw new Error('Encrypted backup file not found in staging directory.');
    }
    return fs.readFileSync(target);
  }

  public async listEncryptedBackups(): Promise<string[]> {
    if (!fs.existsSync(this.directory)) return [];
    return fs
      .readdirSync(this.directory)
      .filter((f) => f.endsWith('.payin.enc.json'))
      .sort()
      .reverse();
  }
}

function resolveBackupKey(explicitKey?: string): Buffer {
  const raw = explicitKey || process.env.PAYMENT_INBOX_BACKUP_KEY || '';
  if (!raw.trim()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('PAYMENT_INBOX_BACKUP_KEY must be configured in production.');
    }
    // Development / Phase 1 test fallback key only
    return crypto.createHash('sha256').update('mirage-payin-dev-backup-key-do-not-use-in-prod').digest();
  }
  return crypto.createHash('sha256').update(raw.trim(), 'utf8').digest();
}

function validateStagedSqliteFile(sqliteFilePath: string): {
  integrity_ok: boolean;
  missing_tables: string[];
  counts: Record<string, number>;
} {
  const checkDb = new DatabaseSync(sqliteFilePath, { readOnly: true });
  try {
    const row = checkDb.prepare('PRAGMA integrity_check;').get() as Record<string, unknown>;
    const integrityResult = String(Object.values(row || {})[0] || '');
    const integrityOk = integrityResult.toLowerCase() === 'ok';

    const tableRows = checkDb
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as { name: string }[];
    const present = new Set(tableRows.map((t) => t.name));
    const missingTables = REQUIRED_TABLES.filter((t) => !present.has(t));

    const counts: Record<string, number> = {};
    if (missingTables.length === 0) {
      for (const table of REQUIRED_TABLES) {
        const cntRow = checkDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number };
        counts[table] = Number(cntRow?.cnt || 0);
      }
    }

    return {
      integrity_ok: integrityOk,
      missing_tables: missingTables,
      counts,
    };
  } finally {
    checkDb.close();
  }
}

export async function createEncryptedPaymentInboxBackup(
  inboxDb: PaymentInboxDatabase,
  options: {
    adapter?: OffServerBackupAdapter;
    encryptionKey?: string;
    actor: { id: string; name: string; tier: number; ip?: string | null };
  }
): Promise<BackupCreationResult> {
  const adapter = options.adapter || new LocalOffServerStagingAdapter();
  const key = resolveBackupKey(options.encryptionKey);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-payin-bkp-'));
  const stagedDbPath = path.join(tmpDir, 'snapshot.sqlite');

  try {
    await inboxDb.createConsistentSnapshotFile(stagedDbPath);
    const check = validateStagedSqliteFile(stagedDbPath);
    if (!check.integrity_ok || check.missing_tables.length > 0) {
      throw new Error(
        `Snapshot integrity check failed (integrity_ok=${check.integrity_ok}, missing=${check.missing_tables.join(',')})`
      );
    }

    const plaintextBytes = fs.readFileSync(stagedDbPath);
    const sha256Plaintext = crypto.createHash('sha256').update(plaintextBytes).digest('hex');

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const createdAt = new Date().toISOString();
    const backupId = `PBKP-${createdAt.replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;
    const filename = `${backupId}.payin.enc.json`;

    const envelope: EncryptedBackupEnvelope = {
      format: 'mirage-payin-backup-v1',
      backup_id: backupId,
      created_at: createdAt,
      sha256_plaintext: sha256Plaintext,
      size_bytes: plaintextBytes.length,
      iv_b64: iv.toString('base64'),
      auth_tag_b64: authTag.toString('base64'),
      ciphertext_b64: ciphertext.toString('base64'),
    };

    const encodedEnvelope = Buffer.from(JSON.stringify(envelope), 'utf8');
    const destinationRef = await adapter.uploadEncryptedBackup(filename, encodedEnvelope);

    inboxDb.logAudit({
      actor_id: options.actor.id,
      actor_name: options.actor.name,
      actor_tier: options.actor.tier,
      action: 'payment_inbox_backup_created',
      target_type: 'payment_inbox_backup',
      target_id: backupId,
      details: {
        adapter: adapter.adapterName,
        filename,
        sha256_plaintext: sha256Plaintext,
        plaintext_bytes: plaintextBytes.length,
        encrypted_bytes: encodedEnvelope.length,
      },
      ip_address: options.actor.ip || null,
    });

    return {
      backup_id: backupId,
      filename,
      destination_ref: destinationRef,
      created_at: createdAt,
      sha256_plaintext: sha256Plaintext,
      plaintext_bytes: plaintextBytes.length,
      encrypted_bytes: encodedEnvelope.length,
      integrity_ok: true,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function decryptBackupEnvelopeToTempFile(
  rawEnvelopeBytes: Buffer,
  encryptionKey: string | undefined,
  tempSqlitePath: string
): EncryptedBackupEnvelope {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(rawEnvelopeBytes.toString('utf8'));
  } catch {
    throw new Error('Backup payload is not valid JSON.');
  }

  if (envelope?.format !== 'mirage-payin-backup-v1') {
    throw new Error('Unsupported encrypted backup format.');
  }

  const key = resolveBackupKey(encryptionKey);
  const iv = Buffer.from(envelope.iv_b64, 'base64');
  const authTag = Buffer.from(envelope.auth_tag_b64, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext_b64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let plaintext: Buffer;
  try {
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('Backup decryption failed: invalid key or tampered ciphertext.');
  }

  const actualSha = crypto.createHash('sha256').update(plaintext).digest('hex');
  if (actualSha !== envelope.sha256_plaintext) {
    throw new Error('Backup SHA-256 checksum mismatch after decryption.');
  }

  fs.writeFileSync(tempSqlitePath, plaintext);
  return envelope;
}

export async function verifyEncryptedPaymentInboxBackup(options: {
  filenameOrRef: string;
  adapter?: OffServerBackupAdapter;
  encryptionKey?: string;
}): Promise<BackupVerificationResult> {
  const adapter = options.adapter || new LocalOffServerStagingAdapter();
  const payload = await adapter.downloadEncryptedBackup(options.filenameOrRef);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-payin-verify-'));
  const stagedSqlite = path.join(tmpDir, 'verified.sqlite');

  try {
    const envelope = decryptBackupEnvelopeToTempFile(payload, options.encryptionKey, stagedSqlite);
    const check = validateStagedSqliteFile(stagedSqlite);
    const valid = check.integrity_ok && check.missing_tables.length === 0;

    return {
      valid,
      backup_id: envelope.backup_id,
      sha256_plaintext: envelope.sha256_plaintext,
      integrity_ok: check.integrity_ok,
      missing_tables: check.missing_tables,
      counts: check.counts,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function restorePaymentInboxFromEncryptedBackup(
  inboxDb: PaymentInboxDatabase,
  options: {
    filenameOrRef: string;
    adapter?: OffServerBackupAdapter;
    encryptionKey?: string;
    actor: { id: string; name: string; tier: number; ip?: string | null };
  }
): Promise<{
  restored: boolean;
  backup_id: string;
  sha256_plaintext: string;
  integrity_ok: boolean;
  counts: Record<string, number>;
}> {
  const adapter = options.adapter || new LocalOffServerStagingAdapter();
  const payload = await adapter.downloadEncryptedBackup(options.filenameOrRef);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-payin-restore-'));
  const stagedSqlite = path.join(tmpDir, 'restore.sqlite');

  try {
    const envelope = decryptBackupEnvelopeToTempFile(payload, options.encryptionKey, stagedSqlite);
    const check = validateStagedSqliteFile(stagedSqlite);
    if (!check.integrity_ok || check.missing_tables.length > 0) {
      throw new Error(
        `Cannot restore backup: SQLite verification failed (integrity=${check.integrity_ok}, missing=${check.missing_tables.join(',')})`
      );
    }

    const swapped = inboxDb.replaceFromVerifiedSqliteFile(stagedSqlite, options.actor, {
      backup_id: envelope.backup_id,
      sha256_plaintext: envelope.sha256_plaintext,
    });

    return {
      restored: swapped.integrity_ok,
      backup_id: envelope.backup_id,
      sha256_plaintext: envelope.sha256_plaintext,
      integrity_ok: swapped.integrity_ok,
      counts: swapped.counts,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
