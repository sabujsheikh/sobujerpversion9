/**
 * Isolated Express Router for Payment Inbox & Integration Governance (Phase 1)
 *
 * Security boundaries:
 * - Uses `requireStrictSession` ONLY on `/api/payment-inbox/*` and
 *   `/api/integrations/payment-email/*` (never reads `x-authenticated-user-id`,
 *   never falls back to `usr_owner`, leaving legacy ERP auth untouched).
 * - Explicitly blocks Tier 4 (Packing Team) on every endpoint.
 * - Enforces same-origin CSRF checks on browser mutations.
 * - Exposes only allowlisted, sanitized DTOs (no secrets, raw email content, or balances).
 */

import express from 'express';
import type { Capability, User } from '../src/types';
import type { PaymentInboxDatabase } from './paymentInboxDb';
import {
  createEncryptedPaymentInboxBackup,
  LocalOffServerStagingAdapter,
  restorePaymentInboxFromEncryptedBackup,
  verifyEncryptedPaymentInboxBackup,
  type OffServerBackupAdapter,
} from './paymentInboxBackup';

export interface PaymentInboxRouterDeps {
  inboxDb: PaymentInboxDatabase;
  validateSession: (token: string) => { valid: boolean; user?: User; expired?: boolean };
  backupAdapter?: OffServerBackupAdapter;
  backupEncryptionKey?: string;
}

interface StrictAuthRequest extends express.Request {
  strictUser?: User;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function hasCapability(user: User, capability: Capability): boolean {
  if (user.tier === 4) return false; // Packing Team explicitly denied
  if (user.tier === 1) return true; // Owner unrestricted
  if (Array.isArray(user.capabilities) && user.capabilities.includes(capability)) return true;
  if (user.toggles && user.toggles[capability] === true) return true;
  return false;
}

function extractHostFromHeaderUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

export function createPaymentInboxRouter(deps: PaymentInboxRouterDeps): express.Router {
  const router = express.Router();
  const backupAdapter = deps.backupAdapter || new LocalOffServerStagingAdapter();

  // Strict session validation — zero header spoofing, zero default-Owner fallback
  const requireStrictSession: express.RequestHandler = (req: StrictAuthRequest, res, next) => {
    const authHeader = req.headers['authorization'];
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const sessionToken = bearerToken || String(req.headers['x-session-token'] || '').trim();

    if (!sessionToken) {
      deps.inboxDb.logAudit({
        actor_id: 'anonymous',
        actor_name: 'Unauthenticated Caller',
        actor_tier: 0,
        action: 'payment_inbox_auth_denied',
        target_type: 'route',
        target_id: req.originalUrl || req.path,
        details: { reason: 'missing_session_token', method: req.method },
        ip_address: getClientIp(req),
      });
      return res.status(401).json({
        error: 'Strict session authentication required. Please sign in again.',
      });
    }

    const result = deps.validateSession(sessionToken);
    if (!result.valid || !result.user || !result.user.active) {
      deps.inboxDb.logAudit({
        actor_id: 'anonymous',
        actor_name: 'Invalid Session Caller',
        actor_tier: 0,
        action: 'payment_inbox_auth_denied',
        target_type: 'route',
        target_id: req.originalUrl || req.path,
        details: {
          reason: result.expired ? 'session_expired' : 'invalid_session',
          method: req.method,
        },
        ip_address: getClientIp(req),
      });
      return res.status(401).json({
        error: result.expired
          ? 'Session expired. Please sign in again.'
          : 'Invalid session token. Authentication required.',
      });
    }

    req.strictUser = result.user;
    next();
  };

  // Same-origin CSRF check whenever a browser Origin/Referer header is present on mutations
  const requireSameOriginForBrowserMutations: express.RequestHandler = (req: StrictAuthRequest, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }

    const rawOrigin = typeof req.headers['origin'] === 'string' ? req.headers['origin'].trim() : '';
    const rawReferer = typeof req.headers['referer'] === 'string' ? req.headers['referer'].trim() : '';

    if (!rawOrigin && !rawReferer) {
      // Non-browser API/CLI calls authenticated via explicit Bearer header
      return next();
    }

    const requestHost = String(req.headers['x-forwarded-host'] || req.headers['host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();

    const candidateHost = rawOrigin
      ? extractHostFromHeaderUrl(rawOrigin)
      : extractHostFromHeaderUrl(rawReferer);

    if (!requestHost || !candidateHost || candidateHost !== requestHost) {
      const user = req.strictUser;
      deps.inboxDb.logAudit({
        actor_id: user?.id || 'anonymous',
        actor_name: user?.name || 'Unknown',
        actor_tier: user?.tier || 0,
        action: 'payment_inbox_csrf_denied',
        target_type: 'route',
        target_id: req.originalUrl || req.path,
        details: { expected_host: requestHost || 'missing', received_host: candidateHost || 'invalid' },
        ip_address: getClientIp(req),
      });
      return res.status(403).json({ error: 'Cross-origin request rejected.' });
    }

    next();
  };

  const requireAnyCapability = (capabilities: Capability[]): express.RequestHandler => {
    return (req: StrictAuthRequest, res, next) => {
      const user = req.strictUser;
      if (!user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      if (user.tier === 4 || !capabilities.some((cap) => hasCapability(user, cap))) {
        deps.inboxDb.logAudit({
          actor_id: user.id,
          actor_name: user.name,
          actor_tier: user.tier,
          action: 'payment_inbox_rbac_denied',
          target_type: 'route',
          target_id: req.originalUrl || req.path,
          details: { required_capabilities: capabilities, user_tier: user.tier },
          ip_address: getClientIp(req),
        });
        return res.status(403).json({
          error: 'Access denied: insufficient permissions for Payment Inbox.',
        });
      }

      next();
    };
  };

  // Apply strict session + CSRF boundary across all routes in this router
  router.use('/api/payment-inbox', requireStrictSession, requireSameOriginForBrowserMutations);
  router.use('/api/integrations/payment-email', requireStrictSession, requireSameOriginForBrowserMutations);

  // 1. List Incoming Payment Notifications
  router.get('/api/payment-inbox', requireAnyCapability(['view_payment_inbox']), (req: StrictAuthRequest, res) => {
    try {
      const user = req.strictUser!;
      const statusParam = String(req.query.status || 'unverified');
      const status =
        statusParam === 'checked' || statusParam === 'all' || statusParam === 'unverified'
          ? statusParam
          : 'unverified';
      const channelParam = String(req.query.channel || 'all');
      const channel =
        channelParam === 'bangla_qr' || channelParam === 'bank_transfer' ? channelParam : 'all';
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const requestedNeedsReview = req.query.include_needs_review === '1' || req.query.include_needs_review === 'true';
      const canSeeNeedsReview = hasCapability(user, 'view_payment_needs_review');

      const result = deps.inboxDb.listNotifications({
        status,
        channel,
        q,
        includeNeedsReview: requestedNeedsReview && canSeeNeedsReview,
        limit: Number(req.query.limit || 50),
        offset: Number(req.query.offset || 0),
      });

      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to list payment notifications.' });
    }
  });

  // 2. Mark Checked (manual verification reference only; optional order_ref_note)
  router.post(
    '/api/payment-inbox/:id/check',
    requireAnyCapability(['view_payment_inbox']),
    (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const orderRefNote =
          req.body && typeof req.body.order_ref_note === 'string' ? req.body.order_ref_note : null;

        const updated = deps.inboxDb.markNotificationChecked({
          id: req.params.id,
          order_ref_note: orderRefNote,
          actor_id: user.id,
          actor_name: user.name,
          actor_tier: user.tier,
          ip_address: getClientIp(req),
        });

        res.json({ notification: updated });
      } catch (err: any) {
        const msg = err?.message || 'Failed to mark payment notification as checked.';
        const code = msg.includes('not found') ? 404 : 400;
        res.status(code).json({ error: msg });
      }
    }
  );

  // 3. Reopen Checked Notification -> Unverified
  router.post(
    '/api/payment-inbox/:id/reopen',
    requireAnyCapability(['view_payment_inbox']),
    (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const reason = req.body && typeof req.body.reason === 'string' ? req.body.reason : null;

        const updated = deps.inboxDb.reopenNotification({
          id: req.params.id,
          reason,
          actor_id: user.id,
          actor_name: user.name,
          actor_tier: user.tier,
          ip_address: getClientIp(req),
        });

        res.json({ notification: updated });
      } catch (err: any) {
        const msg = err?.message || 'Failed to reopen payment notification.';
        const code = msg.includes('not found') ? 404 : 400;
        res.status(code).json({ error: msg });
      }
    }
  );

  // 4. Durable Audit Logs (Owner / Accountant only)
  router.get(
    '/api/payment-inbox/audit-logs',
    requireAnyCapability(['view_payment_needs_review', 'manage_payment_email_sync']),
    (req: StrictAuthRequest, res) => {
      try {
        const limit = Number(req.query.limit || 100);
        res.json({ items: deps.inboxDb.listAuditLogs(limit) });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to read audit logs.' });
      }
    }
  );

  // 5. Payment Email Sources Governance (Owner / manage_payment_email_sync only)
  router.get(
    '/api/integrations/payment-email/sources',
    requireAnyCapability(['manage_payment_email_sync']),
    (_req, res) => {
      try {
        res.json({ sources: deps.inboxDb.listEmailSources() });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to load payment email sources.' });
      }
    }
  );

  router.put(
    '/api/integrations/payment-email/sources',
    requireAnyCapability(['manage_payment_email_sync']),
    (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const saved = deps.inboxDb.upsertEmailSource(req.body || {}, {
          id: user.id,
          name: user.name,
          tier: user.tier,
          ip: getClientIp(req),
        });
        res.json({ source: saved });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Invalid payment email source payload.' });
      }
    }
  );

  // 6. Sync Status & Heartbeat Health (Owner / manage_payment_email_sync only)
  router.get(
    '/api/integrations/payment-email/status',
    requireAnyCapability(['manage_payment_email_sync']),
    (_req, res) => {
      try {
        const latestHeartbeat = deps.inboxDb.getLatestHeartbeat();
        const staleThresholdMs = 15 * 60 * 1000;
        const heartbeatAgeMs = latestHeartbeat
          ? Date.now() - new Date(latestHeartbeat.received_at).getTime()
          : null;
        const staleWarning = heartbeatAgeMs !== null && heartbeatAgeMs > staleThresholdMs;

        res.json({
          mode: 'apps_script_webhook_pending_phase3',
          latest_heartbeat: latestHeartbeat,
          heartbeat_age_seconds: heartbeatAgeMs !== null ? Math.max(0, Math.floor(heartbeatAgeMs / 1000)) : null,
          stale_warning_over_15m: staleWarning,
          rescan_requested_days: deps.inboxDb.getRequestedRescanDays(),
          database_integrity: deps.inboxDb.checkIntegrity(),
          backup_adapter: backupAdapter.adapterName,
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to compute integration status.' });
      }
    }
  );

  // 7. Queue Safe 7-Day Rescan Request (Owner only; consumed on next heartbeat)
  router.post(
    '/api/integrations/payment-email/rescan-request',
    requireAnyCapability(['manage_payment_email_sync']),
    (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const days = Number(req.body?.days || 7);
        const queued = deps.inboxDb.requestRescan(days, {
          id: user.id,
          name: user.name,
          tier: user.tier,
          ip: getClientIp(req),
        });
        res.json(queued);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Failed to queue rescan request.' });
      }
    }
  );

  // 8. Create Encrypted Off-Server-Ready Backup Snapshot
  router.post(
    '/api/integrations/payment-email/backup',
    requireAnyCapability(['manage_payment_email_sync']),
    async (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const backupResult = await createEncryptedPaymentInboxBackup(deps.inboxDb, {
          adapter: backupAdapter,
          encryptionKey: deps.backupEncryptionKey,
          actor: {
            id: user.id,
            name: user.name,
            tier: user.tier,
            ip: getClientIp(req),
          },
        });
        res.json({ backup: backupResult });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Backup creation failed.' });
      }
    }
  );

  // 9. Verify (or optionally Apply) Encrypted Backup Snapshot
  router.post(
    '/api/integrations/payment-email/restore-verify',
    requireAnyCapability(['manage_payment_email_sync']),
    async (req: StrictAuthRequest, res) => {
      try {
        const user = req.strictUser!;
        const filename = String(req.body?.filename || '').trim();
        if (!filename) {
          return res.status(400).json({ error: 'filename is required.' });
        }

        const applyRestore = req.body?.apply_restore === true;
        if (applyRestore) {
          if (user.tier !== 1) {
            return res.status(403).json({ error: 'Only Tier 1 (Owner) can execute a live database restore.' });
          }
          const restored = await restorePaymentInboxFromEncryptedBackup(deps.inboxDb, {
            filenameOrRef: filename,
            adapter: backupAdapter,
            encryptionKey: deps.backupEncryptionKey,
            actor: {
              id: user.id,
              name: user.name,
              tier: user.tier,
              ip: getClientIp(req),
            },
          });
          return res.json(restored);
        }

        const verification = await verifyEncryptedPaymentInboxBackup({
          filenameOrRef: filename,
          adapter: backupAdapter,
          encryptionKey: deps.backupEncryptionKey,
        });
        res.json(verification);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Backup verification/restore failed.' });
      }
    }
  );

  return router;
}
