import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MirageDB } from '../server/db';
import { PaymentInboxDatabase } from '../server/paymentInboxDb';
import {
  createEncryptedPaymentInboxBackup,
  LocalOffServerStagingAdapter,
  restorePaymentInboxFromEncryptedBackup,
  verifyEncryptedPaymentInboxBackup,
} from '../server/paymentInboxBackup';
import { createPaymentInboxRouter } from '../server/paymentInboxRoutes';

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

describe('Phase 1 — Payment Inbox Durable SQLite, Strict Auth, RBAC, Audit & Encrypted Backup/Restore', () => {
  let tmpDir: string;
  let dbPath: string;
  let backupDir: string;
  let inboxDb: PaymentInboxDatabase;
  let legacyDb: MirageDB;
  let backupAdapter: LocalOffServerStagingAdapter;
  const testBackupKey = 'phase1-test-encryption-secret-key-32bytes!';

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-payin-phase1-'));
    dbPath = path.join(tmpDir, 'payment-inbox.sqlite');
    backupDir = path.join(tmpDir, 'offserver-backups');
    inboxDb = new PaymentInboxDatabase(dbPath);
    legacyDb = new MirageDB();
    backupAdapter = new LocalOffServerStagingAdapter(backupDir);
  });

  afterEach(() => {
    inboxDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Persists durable notifications, sources, heartbeats, and nonces across DB close & reopen', () => {
    const inserted = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'gmail-msg-001',
      provider_key: 'city_bank',
      provider_label: 'City Bank · Bangla QR',
      channel_type: 'bangla_qr',
      amount_bdt: 2750,
      trx_id: 'BQ998877',
      masked_sender: '017****8921',
      email_received_at: '2026-11-26T10:00:00.000Z',
      auth_status: 'authenticated',
      auth_detail: 'dmarc=pass;spf=pass;dkim=pass',
      parse_status: 'parsed',
    });

    expect(inserted.inserted).toBe(true);
    expect(inserted.duplicate_reason).toBe('none');

    inboxDb.upsertEmailSource(
      {
        source_name: 'City Bank Bangla QR Alerts',
        provider_key: 'city_bank',
        channel_type: 'bangla_qr',
        sender_pattern: 'alerts@thecitybank.com',
        auth_policy: 'dmarc_pass',
        enabled: true,
      },
      { id: 'usr_owner', name: 'Sobuj Sehk', tier: 1 }
    );

    inboxDb.recordHeartbeat({
      source_mode: 'apps_script_webhook',
      run_status: 'ok',
      processed_count: 1,
    });

    expect(inboxDb.consumeReplayNonce('nonce-abc-123', 60_000, 1000)).toBe(true);
    expect(inboxDb.consumeReplayNonce('nonce-abc-123', 60_000, 2000)).toBe(false);
    // Expired nonce should be purged & reusable once expired
    expect(inboxDb.consumeReplayNonce('nonce-abc-123', 60_000, 62_000)).toBe(true);

    // Close and reopen from disk
    inboxDb.close();
    inboxDb = new PaymentInboxDatabase(dbPath);

    const integrity = inboxDb.checkIntegrity();
    expect(integrity.ok).toBe(true);
    expect(integrity.counts.payment_notifications).toBe(1);
    expect(integrity.counts.payment_email_sources).toBe(1);
    expect(integrity.counts.payment_sync_heartbeats).toBe(1);

    const listed = inboxDb.listNotifications({ status: 'all' });
    expect(listed.total).toBe(1);
    expect(listed.items[0].trx_id).toBe('BQ998877');
    expect(listed.items[0].masked_sender).toBe('017****8921');
  });

  it('2. Enforces transaction rollback atomicity, data minimization, and duplicate detection', () => {
    // Rollback check
    expect(() =>
      inboxDb.runInTransaction(() => {
        inboxDb.logAudit({
          actor_id: 'usr_owner',
          actor_name: 'Owner',
          actor_tier: 1,
          action: 'test_tx_rollback',
          target_type: 'test',
          target_id: '1',
        });
        throw new Error('Forced mid-transaction failure');
      })
    ).toThrow('Forced mid-transaction failure');

    expect(inboxDb.listAuditLogs(50).some((l) => l.action === 'test_tx_rollback')).toBe(false);

    // Data minimization rejections
    expect(() =>
      inboxDb.insertNotificationIdempotent({
        gmail_message_id: 'msg-bad-1',
        provider_key: 'brac_bank',
        provider_label: 'BRAC Bank',
        channel_type: 'bank_transfer',
        amount_bdt: 3400,
        trx_id: 'BR12345',
        masked_sender: '****1234',
        email_received_at: '2026-11-26T10:00:00.000Z',
        auth_status: 'authenticated',
        parse_status: 'parsed',
        available_balance: 500000,
      } as any)
    ).toThrow(/Data minimization violation/i);

    expect(() =>
      inboxDb.insertNotificationIdempotent({
        gmail_message_id: 'msg-bad-2',
        provider_key: 'brac_bank',
        provider_label: 'BRAC Bank',
        channel_type: 'bank_transfer',
        amount_bdt: 3400,
        trx_id: 'BR12345',
        masked_sender: '01712345678',
        email_received_at: '2026-11-26T10:00:00.000Z',
        auth_status: 'authenticated',
        parse_status: 'parsed',
      })
    ).toThrow(/must be masked/i);

    // Primary idempotency (gmail_message_id) & Secondary duplicate flagging (provider + trx_id)
    const first = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-dup-1',
      provider_key: 'ebl',
      provider_label: 'EBL Bank',
      channel_type: 'bank_transfer',
      amount_bdt: 4200,
      trx_id: 'EBL-8821',
      masked_sender: '****7711',
      email_received_at: '2026-11-26T10:01:00.000Z',
      auth_status: 'authenticated',
      parse_status: 'parsed',
    });
    expect(first.inserted).toBe(true);
    expect(first.notification.duplicate_flag).toBe(false);

    const sameMsgRetry = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-dup-1',
      provider_key: 'ebl',
      provider_label: 'EBL Bank',
      channel_type: 'bank_transfer',
      amount_bdt: 4200,
      trx_id: 'EBL-8821',
      masked_sender: '****7711',
      email_received_at: '2026-11-26T10:01:00.000Z',
      auth_status: 'authenticated',
      parse_status: 'parsed',
    });
    expect(sameMsgRetry.inserted).toBe(false);
    expect(sameMsgRetry.duplicate_reason).toBe('gmail_message_id');

    const secondaryDup = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-dup-2',
      provider_key: 'ebl',
      provider_label: 'EBL Bank',
      channel_type: 'bank_transfer',
      amount_bdt: 4200,
      trx_id: ' ebl_8821 ',
      masked_sender: '****7711',
      email_received_at: '2026-11-26T10:02:00.000Z',
      auth_status: 'authenticated',
      parse_status: 'parsed',
    });
    expect(secondaryDup.inserted).toBe(true);
    expect(secondaryDup.duplicate_reason).toBe('provider_trx_id');
    expect(secondaryDup.notification.duplicate_flag).toBe(true);
    expect(secondaryDup.notification.duplicate_of_id).toBe(first.notification.id);
  });

  it('3. Enforces strict verified session, blocks header spoofing/Tier 4, enforces RBAC/CSRF & logs audit trail', async () => {
    const parsedNotif = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-http-1',
      provider_key: 'city_bank',
      provider_label: 'City Bank',
      channel_type: 'bank_transfer',
      amount_bdt: 2750,
      trx_id: 'CTY771100',
      masked_sender: '****3321',
      email_received_at: '2026-11-26T10:15:00.000Z',
      auth_status: 'unauthenticated_sender',
      auth_detail: 'dmarc=fail',
      parse_status: 'parsed',
    }).notification;

    const needsReviewNotif = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-http-2',
      provider_key: 'city_bank',
      provider_label: 'City Bank',
      channel_type: 'bank_transfer',
      amount_bdt: null,
      trx_id: null,
      masked_sender: null,
      email_received_at: '2026-11-26T10:16:00.000Z',
      auth_status: 'authenticated',
      parse_status: 'needs_review',
      needs_review_code: 'UNMATCHED_TEMPLATE',
    }).notification;

    const app = express();
    app.use(express.json());
    app.use(
      createPaymentInboxRouter({
        inboxDb,
        validateSession: (t) => legacyDb.validateSession(t),
        backupAdapter,
        backupEncryptionKey: testBackupKey,
      })
    );

    const { baseUrl, close } = await startTestServer(app);
    try {
      const ownerToken = legacyDb.createSession('usr_owner', '127.0.0.1', 'vitest');
      const gmToken = legacyDb.createSession('usr_gm', '127.0.0.1', 'vitest');
      const modToken = legacyDb.createSession('usr_mgr', '127.0.0.1', 'vitest');
      const packToken = legacyDb.createSession('usr_pack', '127.0.0.1', 'vitest');

      // 3a. Unauthenticated & spoofed x-authenticated-user-id must both fail with 401
      const unauthRes = await fetch(`${baseUrl}/api/payment-inbox`);
      expect(unauthRes.status).toBe(401);

      const spoofRes = await fetch(`${baseUrl}/api/payment-inbox`, {
        headers: { 'x-authenticated-user-id': 'usr_owner' },
      });
      expect(spoofRes.status).toBe(401);

      // 3b. Tier 4 Packing Team is explicitly denied (403)
      const packRes = await fetch(`${baseUrl}/api/payment-inbox`, {
        headers: { Authorization: `Bearer ${packToken}` },
      });
      expect(packRes.status).toBe(403);

      // 3c. Tier 3 Moderator sees parsed notifications (incl. unauthenticated_sender warning)
      // but CANNOT see needs_review items even when requesting include_needs_review=1
      const modListRes = await fetch(`${baseUrl}/api/payment-inbox?status=all&include_needs_review=1`, {
        headers: { Authorization: `Bearer ${modToken}` },
      });
      expect(modListRes.status).toBe(200);
      const modListJson = await modListRes.json();
      expect(modListJson.items.map((i: any) => i.id)).toEqual([parsedNotif.id]);
      expect(modListJson.items[0].auth_status).toBe('unauthenticated_sender');

      // Moderator blocked from Owner/Accountant audit logs & integration controls
      const modAuditRes = await fetch(`${baseUrl}/api/payment-inbox/audit-logs`, {
        headers: { Authorization: `Bearer ${modToken}` },
      });
      expect(modAuditRes.status).toBe(403);

      const modSourcesRes = await fetch(`${baseUrl}/api/integrations/payment-email/sources`, {
        headers: { Authorization: `Bearer ${modToken}` },
      });
      expect(modSourcesRes.status).toBe(403);

      // 3d. Cross-origin CSRF attempt rejected with 403
      const csrfRes = await fetch(`${baseUrl}/api/payment-inbox/${parsedNotif.id}/check`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${modToken}`,
          'Content-Type': 'application/json',
          Origin: 'https://attacker.example',
        },
        body: JSON.stringify({ order_ref_note: 'ORD-1001' }),
      });
      expect(csrfRes.status).toBe(403);

      // 3e. Moderator marks Checked with manual order_ref_note, then Reopens -> zero legacy order changes
      const initialOrdersSnapshot = JSON.stringify(Array.from(legacyDb.orders.values()));
      const checkRes = await fetch(`${baseUrl}/api/payment-inbox/${parsedNotif.id}/check`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${modToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ order_ref_note: 'ORD-2026-009' }),
      });
      expect(checkRes.status).toBe(200);
      const checkedJson = await checkRes.json();
      expect(checkedJson.notification.status).toBe('checked');
      expect(checkedJson.notification.order_ref_note).toBe('ORD-2026-009');
      expect(checkedJson.notification.checked_by_id).toBe('usr_mgr');

      const reopenRes = await fetch(`${baseUrl}/api/payment-inbox/${parsedNotif.id}/reopen`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${modToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'Wrong messenger screenshot' }),
      });
      expect(reopenRes.status).toBe(200);
      const reopenedJson = await reopenRes.json();
      expect(reopenedJson.notification.status).toBe('unverified');
      expect(reopenedJson.notification.checked_at).toBeNull();
      // Confirm zero side-effects on legacy MirageDB orders
      expect(JSON.stringify(Array.from(legacyDb.orders.values()))).toBe(initialOrdersSnapshot);

      // 3f. Tier 2 Accountant CAN see needs_review when requested and CAN view audit logs, but CANNOT edit sources
      const gmListRes = await fetch(`${baseUrl}/api/payment-inbox?status=all&include_needs_review=1`, {
        headers: { Authorization: `Bearer ${gmToken}` },
      });
      expect(gmListRes.status).toBe(200);
      const gmListJson = await gmListRes.json();
      expect(gmListJson.items.some((i: any) => i.id === needsReviewNotif.id)).toBe(true);

      const gmSourcesRes = await fetch(`${baseUrl}/api/integrations/payment-email/sources`, {
        headers: { Authorization: `Bearer ${gmToken}` },
      });
      expect(gmSourcesRes.status).toBe(403);

      // 3g. Owner CAN configure sources, request 7-day rescan, inspect audit logs, and run backup
      const putSrcRes = await fetch(`${baseUrl}/api/integrations/payment-email/sources`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source_name: 'Bangla QR Primary',
          provider_key: 'bangla_qr',
          channel_type: 'bangla_qr',
          sender_pattern: 'qr-alerts@bank.com.bd',
          auth_policy: 'dmarc_pass',
          enabled: true,
        }),
      });
      expect(putSrcRes.status).toBe(200);

      const rescanRes = await fetch(`${baseUrl}/api/integrations/payment-email/rescan-request`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ days: 7 }),
      });
      expect(rescanRes.status).toBe(200);
      expect((await rescanRes.json()).rescan_requested_days).toBe(7);

      const auditRes = await fetch(`${baseUrl}/api/payment-inbox/audit-logs?limit=50`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(auditRes.status).toBe(200);
      const auditActions = (await auditRes.json()).items.map((a: any) => a.action);
      expect(auditActions).toContain('payment_inbox_auth_denied');
      expect(auditActions).toContain('payment_inbox_rbac_denied');
      expect(auditActions).toContain('payment_inbox_csrf_denied');
      expect(auditActions).toContain('payment_inbox_checked');
      expect(auditActions).toContain('payment_inbox_reopened');
      expect(auditActions).toContain('payment_email_source_created');
      expect(auditActions).toContain('payment_email_rescan_requested');
    } finally {
      await close();
    }
  });

  it('4. Creates AES-256-GCM encrypted backup, rejects tampering/wrong key, and restores after destructive loss', async () => {
    const n1 = inboxDb.insertNotificationIdempotent({
      gmail_message_id: 'msg-bkp-1',
      provider_key: 'brac_bank',
      provider_label: 'BRAC Bank',
      channel_type: 'bank_transfer',
      amount_bdt: 6250,
      trx_id: 'BRAC-990011',
      masked_sender: '****8844',
      email_received_at: '2026-11-26T11:00:00.000Z',
      auth_status: 'authenticated',
      parse_status: 'parsed',
    }).notification;

    inboxDb.markNotificationChecked({
      id: n1.id,
      order_ref_note: 'ORD-5544',
      actor_id: 'usr_owner',
      actor_name: 'Sobuj Sehk',
      actor_tier: 1,
    });

    const bkp = await createEncryptedPaymentInboxBackup(inboxDb, {
      adapter: backupAdapter,
      encryptionKey: testBackupKey,
      actor: { id: 'usr_owner', name: 'Sobuj Sehk', tier: 1 },
    });

    expect(bkp.integrity_ok).toBe(true);
    expect(fs.existsSync(bkp.destination_ref)).toBe(true);

    // Ensure ciphertext file does not leak sensitive TrxID or SQLite magic string in plaintext
    const rawBackupText = fs.readFileSync(bkp.destination_ref, 'utf8');
    expect(rawBackupText).not.toContain('BRAC-990011');
    expect(rawBackupText).not.toContain('SQLite format 3');

    // Verify valid key passes
    const verified = await verifyEncryptedPaymentInboxBackup({
      filenameOrRef: bkp.filename,
      adapter: backupAdapter,
      encryptionKey: testBackupKey,
    });
    expect(verified.valid).toBe(true);
    expect(verified.integrity_ok).toBe(true);
    expect(verified.counts.payment_notifications).toBe(1);

    // Wrong key fails
    await expect(
      verifyEncryptedPaymentInboxBackup({
        filenameOrRef: bkp.filename,
        adapter: backupAdapter,
        encryptionKey: 'wrong-key',
      })
    ).rejects.toThrow(/decryption failed/i);

    // Simulate catastrophic loss: close, delete live DB, recreate empty DB
    inboxDb.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    inboxDb = new PaymentInboxDatabase(dbPath);
    expect(inboxDb.listNotifications({ status: 'all' }).total).toBe(0);

    // Restore from encrypted backup and verify restored state + audit trail
    const restored = await restorePaymentInboxFromEncryptedBackup(inboxDb, {
      filenameOrRef: bkp.filename,
      adapter: backupAdapter,
      encryptionKey: testBackupKey,
      actor: { id: 'usr_owner', name: 'Sobuj Sehk', tier: 1 },
    });

    expect(restored.restored).toBe(true);
    expect(restored.integrity_ok).toBe(true);
    expect(restored.counts.payment_notifications).toBe(1);

    const restoredItem = inboxDb.getNotificationById(n1.id);
    expect(restoredItem).not.toBeNull();
    expect(restoredItem?.trx_id).toBe('BRAC-990011');
    expect(restoredItem?.status).toBe('checked');
    expect(restoredItem?.order_ref_note).toBe('ORD-5544');

    const auditLogs = inboxDb.listAuditLogs(20);
    expect(auditLogs[0].action).toBe('payment_inbox_backup_restored');
  });
});
