import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { db, hashPassword, verifyPassword, validateStartupSecurityEnv } from './server/db';
import {
  courierService,
  getCourierAdapter,
  CourierApiUnavailableError,
  CourierApiRateLimitError,
  CourierProviderNotConfiguredError,
} from './server/courierService';
import { hrService } from './server/hrService';
import { crmService } from './server/crmService';
import { parseMessengerOrder } from './server/parser';
import { getPaymentInboxDb } from './server/paymentInboxDb';
import { createPaymentInboxRouter } from './server/paymentInboxRoutes';
import {
  getMarketIntelligenceWorkspace,
  getSortedCompetitors,
  getTrackedProductsList,
  createMarketCompetitor,
  updateMarketCompetitor,
  reorderMarketCompetitors,
  deleteMarketCompetitor,
  upsertMarketCompetitorPrice,
} from './server/marketIntelligenceService';
import {
  User,
  UserRoleTier,
  Capability,
  PackagingMaterial,
  RoleKey,
  PermissionOverride,
  PermissionOverrideMap,
  Order,
  CourierProviderId,
} from './src/types';
import {
  computeOrderFinancialMetrics,
  computeOrderPaymentSummary,
  normalizeOrderChannel,
} from './src/lib/orderFinancials';
import { computeCustomerRfm } from './src/lib/customerRfm';
import {
  ALL_CAPABILITIES,
  ROLE_KEY_TO_TIER,
  ROLE_LABELS,
  ROLE_TEMPLATES,
  TIER_TO_ROLE_KEY,
  derivePermissionOverridesFromLegacy,
  getSyncedTogglesFromOverrides,
  hasEffectiveCapability,
  isValidCapability,
  isValidRoleKey,
  resolveEffectiveCapabilities,
  resolveUserRoleKey,
} from './src/lib/permissions';
import {
  ROUTE_PERMISSION_MAP,
  evaluateRouteAccess,
  resolveRouteRule,
} from './server/routePermissions';
import firebaseConfig from './firebase-applet-config.json';

export { ROUTE_PERMISSION_MAP };

dotenv.config();

// Cached Google public X.509 certificates for verifying Firebase ID tokens without firebase-admin IAM
let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedFirebaseCerts && cachedFirebaseCerts.expiresAt > now) {
    return cachedFirebaseCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Google public certificates for token verification');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedFirebaseCerts = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{
  uid: string;
  email: string;
  email_verified: boolean;
  name?: string;
}> {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown token signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(signatureB64, 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Firebase ID token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = firebaseConfig.projectId;
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued in the future');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    throw new Error('Token missing subject');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email.trim()) {
    throw new Error('Verified email is required');
  }

  return {
    uid: payload.sub.trim(),
    email: payload.email.trim().toLowerCase(),
    email_verified: true,
    name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
  };
}

// Constant-time string comparison for webhook signatures (Section 35.6).
// Avoids leaking match/fail timing and works for equal-length tokens.
function timingSafeEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(String(a), 'utf8');
    const bufB = Buffer.from(String(b), 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export type SafeUser = Omit<User, 'password' | 'two_factor_secret' | 'backup_codes'>;

export function syncUserAuthFields(user: User): User {
  const role_key = resolveUserRoleKey(user);
  const permission_overrides = derivePermissionOverridesFromLegacy(user);
  const effective_capabilities = resolveEffectiveCapabilities({
    ...user,
    role_key,
    permission_overrides,
  });
  const toggles = getSyncedTogglesFromOverrides(permission_overrides, user.toggles);
  user.role_key = role_key;
  user.tier = user.tier || ROLE_KEY_TO_TIER[role_key];
  user.permission_overrides = permission_overrides;
  user.effective_capabilities = effective_capabilities;
  user.capabilities = effective_capabilities;
  user.toggles = toggles;
  return user;
}

export function sanitizeUser(user: User): SafeUser {
  syncUserAuthFields(user);
  const { password: _password, two_factor_secret: _twoFactorSecret, backup_codes: _backupCodes, ...safeUser } = user;
  return {
    ...safeUser,
    role_key: user.role_key,
    permission_overrides: { ...(user.permission_overrides || {}) },
    effective_capabilities: [...(user.effective_capabilities || [])],
    capabilities: [...(user.effective_capabilities || [])],
    toggles: { ...(user.toggles || {}) },
  };
}

function extractBearerOrSessionToken(req: express.Request): string {
  const authHeader = req.headers['authorization'];
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return bearerToken || String(req.headers['x-session-token'] || '').trim();
}

export function createApp() {
  validateStartupSecurityEnv();
  const app = express();

  const sseClients = new Map<string, express.Response>();
  const sseTickets = new Map<string, { sessionToken: string; userId: string; expiresAt: number }>();

  const pruneExpiredSseTickets = () => {
    const now = Date.now();
    for (const [ticket, entry] of sseTickets.entries()) {
      if (entry.expiresAt <= now) {
        sseTickets.delete(ticket);
      }
    }
  };

  // SSE broadcasts only non-sensitive invalidation signals (no PII, financial, or credential payloads).
  const broadcastEvent = (type: string, data?: any) => {
    const entityId = data && typeof data === 'object' ? (data.id ?? data.product_id ?? undefined) : undefined;
    const payload = `data: ${JSON.stringify({
      type,
      ...(entityId !== undefined ? { entity_id: entityId } : {}),
      timestamp: new Date().toISOString(),
    })}\n\n`;
    for (const [clientId, res] of sseClients.entries()) {
      try {
        res.write(payload);
      } catch (_err) {
        sseClients.delete(clientId);
      }
    }
  };

  app.use(express.json({ limit: '10mb' }));

  // Persist MirageDB state synchronously before any successful mutating /api response completes
  app.use('/api', (req, res, next) => {
    const isMutation =
      req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'PATCH' ||
      req.method === 'DELETE';
    const isReadOnlyPost =
      req.path === '/orders/parse-messenger' || req.path === '/events/ticket';
    if (!isMutation || isReadOnlyPost) {
      return next();
    }

    let persisted = false;
    const flushIfSuccess = () => {
      if (!persisted && res.statusCode < 400) {
        persisted = true;
        db.persistToDisk();
      }
    };

    const origJson = res.json.bind(res);
    const origSend = res.send.bind(res);
    res.json = ((body?: any) => {
      flushIfSuccess();
      return origJson(body);
    }) as typeof res.json;
    res.send = ((body?: any) => {
      flushIfSuccess();
      return origSend(body);
    }) as typeof res.send;
    res.on('finish', flushIfSuccess);

    next();
  });

  // Resolve active authenticated user strictly from verified session token (no spoofable header or default Owner fallback)
  const getAuthenticatedUser = (req: express.Request): User | null => {
    const cachedUser = (req as any).user as User | undefined;
    if (cachedUser && cachedUser.active) {
      return cachedUser;
    }

    const sessionToken = extractBearerOrSessionToken(req);
    if (!sessionToken) return null;

    const { valid, user } = db.validateSession(sessionToken);
    if (valid && user && user.active) {
      (req as any).user = user;
      return user;
    }
    return null;
  };

  // Resolve operation attribution strictly from the verified session user.
  const getAuthenticatedActor = (req: express.Request): {
    id: string;
    name: string;
    tier: number;
    roleKey: RoleKey;
    capabilities: Capability[];
    user: User;
  } => {
    const user = getAuthenticatedUser(req);
    if (!user) throw new Error('Authenticated user is required');
    syncUserAuthFields(user);
    return {
      id: user.id,
      name: user.name,
      tier: user.tier,
      roleKey: resolveUserRoleKey(user),
      capabilities: user.effective_capabilities || [],
      user,
    };
  };

  const sanitizeOrderForViewer = (order: Order, viewer?: User | null): Order => {
    const canViewFinancials = Boolean(
      viewer && hasEffectiveCapability(viewer, 'view_order_financials')
    );

    if (canViewFinancials) {
      const booking =
        db.courierBookings.get(`BK-${order.id}`) ||
        Array.from(db.courierBookings.values()).find((b) => b.order_id === order.id);
      const settlementBatch = booking?.settlement_batch_id
        ? db.settlementBatches.get(booking.settlement_batch_id)
        : undefined;
      const orderReturns = Array.from(db.customerReturns.values()).filter(
        (r) => r.order_id === order.id
      );
      return {
        ...order,
        financial_summary: computeOrderFinancialMetrics(
          order,
          booking,
          orderReturns,
          settlementBatch
        ),
      };
    }

    const {
      actual_courier_charge: _acc,
      courier_estimated_charge: _est,
      courier_charge_breakdown: _brk,
      courier_pricing_agreement_id: _agr,
      financial_adjustments: _adj,
      financial_summary: _fin,
      ...rest
    } = order;

    return {
      ...rest,
      items: (order.items || []).map((item) => {
        const { unit_cost_at_sale: _ucs, allocations, ...itemRest } = item;
        return {
          ...itemRest,
          unit_cost_at_sale: 0,
          allocations: allocations
            ? allocations.map(({ unit_cost: _uc, ...allocRest }) => ({
                ...allocRest,
                unit_cost: 0,
              }))
            : undefined,
        };
      }),
    };
  };

  const sanitizeProductForViewer = <T extends Record<string, any>>(product: T, viewer?: User | null): T => {
    const canViewCostMargin = Boolean(viewer && hasEffectiveCapability(viewer, 'view_cost_margin'));
    const canViewWholesale = Boolean(
      viewer &&
        (hasEffectiveCapability(viewer, 'view_pricing') ||
          hasEffectiveCapability(viewer, 'manage_pricing') ||
          hasEffectiveCapability(viewer, 'edit_product_prices') ||
          hasEffectiveCapability(viewer, 'view_cost_margin'))
    );
    const out: Record<string, any> = { ...product };
    if (!canViewCostMargin) {
      delete out.avg_cost;
      delete out.purchase_cost;
      delete out.landing_cost;
      delete out.vat_tax;
    }
    if (!canViewWholesale) {
      delete out.wholesale_price;
      delete out.wholesale_type;
    }
    return out as T;
  };

  // Global /api authentication middleware with explicit allowlist
  app.use('/api', (req, res, next) => {
    // Allowlisted public / self-authenticated endpoints
    if (req.method === 'GET' && req.path === '/health') return next();
    if (req.method === 'POST' && req.path === '/auth/login') return next();
    if (req.method === 'POST' && req.path === '/webhooks/steadfast') return next();

    // Payment Inbox router enforces its own strict session middleware + audit logging
    if (
      req.path === '/payment-inbox' ||
      req.path.startsWith('/payment-inbox/') ||
      req.path === '/integrations/payment-email' ||
      req.path.startsWith('/integrations/payment-email/')
    ) {
      return next();
    }

    // EventSource cannot set Authorization headers; support short-lived single-use tickets alongside Bearer auth
    if (req.method === 'GET' && req.path === '/events') {
      pruneExpiredSseTickets();
      const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
      if (ticket) {
        const entry = sseTickets.get(ticket);
        sseTickets.delete(ticket); // single-use
        if (entry && entry.expiresAt > Date.now()) {
          const { valid, user } = db.validateSession(entry.sessionToken);
          if (valid && user && user.active && user.id === entry.userId) {
            (req as any).user = user;
            return next();
          }
        }
      }
      const headerUser = getAuthenticatedUser(req);
      if (headerUser) return next();
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    next();
  });

  // Central fail-closed authorization wrapper for every registered /api route
  const wrapMethodWithAuthorization = (methodName: 'get' | 'post' | 'put' | 'patch' | 'delete') => {
    const originalMethod = (app[methodName] as any).bind(app);
    (app as any)[methodName] = (pathArg: any, ...handlers: any[]) => {
      // Express app.get('setting') overload has no handler arguments
      if (methodName === 'get' && handlers.length === 0) {
        return originalMethod(pathArg);
      }

      const paths: string[] = Array.isArray(pathArg)
        ? pathArg.filter((p): p is string => typeof p === 'string')
        : typeof pathArg === 'string'
        ? [pathArg]
        : [];

      const hasApiPath = paths.some((p) => p.startsWith('/api'));
      if (!hasApiPath) {
        return originalMethod(pathArg, ...handlers);
      }

      const centralAuthzMiddleware: express.RequestHandler = (req, res, next) => {
        const matchedRoutePath =
          typeof req.route?.path === 'string'
            ? req.route.path
            : Array.isArray(req.route?.path)
            ? (req.route.path[0] as string)
            : paths[0];
        const rule = resolveRouteRule(methodName.toUpperCase(), matchedRoutePath);
        const user = getAuthenticatedUser(req);
        const decision = evaluateRouteAccess(rule, user, req);
        if (!decision.allowed) {
          return res.status(decision.status).json({ error: decision.error || 'Access denied.' });
        }
        next();
      };

      return originalMethod(pathArg, centralAuthzMiddleware, ...handlers);
    };
  };

  wrapMethodWithAuthorization('get');
  wrapMethodWithAuthorization('post');
  wrapMethodWithAuthorization('put');
  wrapMethodWithAuthorization('patch');
  wrapMethodWithAuthorization('delete');

  // Owner-only middleware retained as defense-in-depth for /api/security
  const requireOwner = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (resolveUserRoleKey(user) !== 'owner' && user.tier !== 1) {
      return res.status(403).json({ error: 'Access denied: Requires Owner authorization.' });
    }
    next();
  };

  // Helper for HR employee linkage & self-service scoping
  const resolveLinkedEmployee = (user: User) => {
    for (const emp of db.employees.values()) {
      if (emp.user_id === user.id) return emp;
    }
    for (const emp of db.employees.values()) {
      if (
        (emp.email && user.email && emp.email.toLowerCase() === user.email.toLowerCase()) ||
        (emp.name && user.name && emp.name.toLowerCase() === user.name.toLowerCase())
      ) {
        return emp;
      }
    }
    return null;
  };

  const hasHrScope = (user: User, caps: Capability[]): boolean => {
    if (resolveUserRoleKey(user) === 'owner' || user.tier === 1) return true;
    return caps.some((cap) => hasEffectiveCapability(user, cap));
  };

  const canViewSalaryData = (user: User): boolean =>
    hasHrScope(user, ['view_salary_data', 'manage_payroll', 'manage_hr']);

  const sanitizeEmployeeForViewer = <T extends Record<string, any>>(emp: T, viewer: User): T => {
    if (canViewSalaryData(viewer)) return emp;
    const {
      base_salary: _bs,
      hourly_rate: _hr,
      salary_structure: _ss,
      bank_account_no: _ba,
      bank_name: _bn,
      bank_routing_no: _br,
      bkash_number: _bk,
      payment_method: _pm,
      disbursement_method: _dm,
      active_loan_balance: _alb,
      ...safeEmp
    } = emp;
    return safeEmp as T;
  };

  // API Routes (Mounted first)

  // 1. Health
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // 1b. Real Authentication & Sessions (Section 37, 39.1)
  app.post('/api/auth/login', (req, res) => {
    try {
      const { identifier, password } = req.body;
      if (!identifier || !password) {
        return res.status(400).json({ error: 'Username/Email/Phone and Password are required' });
      }

      const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const rawIdent = String(identifier).trim().toLowerCase();
      // Normalize common domain typo variations (e.g. purfume -> perfume)
      const cleanIdent = rawIdent
        .replace('@miragepurfume.com', '@mirageperfume.com')
        .replace('@miragepurfume.bd', '@mirageperfume.com')
        .replace('@mirageparfume.com', '@mirageperfume.com')
        .replace('@mirageparfum.com', '@mirageperfume.com')
        .replace('@mirageperfume.bd', '@mirageperfume.com');
      const identPrefix = cleanIdent.split('@')[0];
      const attemptKey = `${ip}_${cleanIdent}`;

      // Throttling / Lockout check
      const existing = db.loginAttempts.get(attemptKey);
      if (existing && existing.lockedUntil && existing.lockedUntil > Date.now()) {
        const remainingMin = Math.ceil((existing.lockedUntil - Date.now()) / (60 * 1000));
        return res.status(429).json({
          error: `Account temporarily locked due to repeated failed login attempts. Please wait ${remainingMin} minute(s).`,
          locked: true,
          remainingMinutes: remainingMin,
        });
      }

      // Find user by email, phone, name, or username prefix
      let foundUser: User | undefined;
      for (const u of db.users.values()) {
        if (!u.active) continue;
        const userEmail = u.email.toLowerCase();
        const userPrefix = userEmail.split('@')[0];
        const userPhone = u.phone.replace(/[^0-9]/g, '');
        const cleanPhone = cleanIdent.replace(/[^0-9]/g, '');
        if (
          userEmail === cleanIdent ||
          userEmail === rawIdent ||
          userPrefix === identPrefix ||
          userPrefix === cleanIdent ||
          (cleanPhone.length >= 10 && userPhone.includes(cleanPhone)) ||
          u.name.toLowerCase().includes(cleanIdent) ||
          u.id.toLowerCase() === cleanIdent
        ) {
          foundUser = u;
          break;
        }
      }

      if (!foundUser && (cleanIdent === 'sabujsheiikh@gmail.com' || cleanIdent === 'sabujsheiikh')) {
        const owner = db.users.get('usr_owner');
        if (owner && owner.active) {
          foundUser = owner;
        }
      }

      if (!foundUser) {
        db.recordLoginAttempt(attemptKey, false);
        return res.status(401).json({ error: 'Invalid credentials. User not found.' });
      }

      // Verify password (never fall back to a hardcoded password when stored hash is missing)
      const isPasswordValid = foundUser.password ? verifyPassword(password, foundUser.password) : false;
      if (!isPasswordValid) {
        const lockStatus = db.recordLoginAttempt(attemptKey, false);
        if (lockStatus.locked) {
          return res.status(429).json({
            error: `Too many failed attempts. Account locked for ${lockStatus.remainingMinutes} minutes.`,
            locked: true,
            remainingMinutes: lockStatus.remainingMinutes,
          });
        }
        return res.status(401).json({ error: 'Invalid password. Please check your credentials.' });
      }

      // Success: clear throttling and create session
      db.recordLoginAttempt(attemptKey, true);
      const token = db.createSession(foundUser.id, ip, req.headers['user-agent']);
      db.logAudit(foundUser.id, foundUser.name, 'user_login', 'auth', foundUser.id, `User logged in from ${ip}`);

      res.json({
        token,
        user: sanitizeUser(foundUser),
        expires_in_minutes: db.securitySettings.session_timeout_minutes || 30,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    try {
      const authHeader = req.headers['authorization'];
      const token =
        (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
        String(req.headers['x-session-token'] || req.body.token || '').trim();
      if (token) {
        db.revokeSession(token);
      }
      res.json({ success: true, message: 'Logged out successfully' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    try {
      const user = getAuthenticatedUser(req);
      if (!user) {
        return res.status(401).json({ error: 'Unauthorized or session expired', authenticated: false });
      }
      res.json({ authenticated: true, user: sanitizeUser(user) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Auth & Current User / Users (with Privilege Escalation Rules 9-16)
  const getActiveOwnerCount = (): number => {
    let count = 0;
    for (const u of db.users.values()) {
      if (u.active && (resolveUserRoleKey(u) === 'owner' || u.tier === 1)) {
        count++;
      }
    }
    return count;
  };

  const snapshotUserAuth = (u: User) => {
    syncUserAuthFields(u);
    return {
      role_key: u.role_key,
      tier: u.tier,
      role: u.role,
      active: u.active,
      permission_overrides: { ...(u.permission_overrides || {}) },
      effective_capabilities: [...(u.effective_capabilities || [])],
    };
  };

  const revokeSseTicketsForUser = (userId: string) => {
    for (const [ticket, entry] of sseTickets.entries()) {
      if (entry.userId === userId) {
        sseTickets.delete(ticket);
      }
    }
  };

  app.get('/api/users', (req, res) => {
    res.json(Array.from(db.users.values()).map(sanitizeUser));
  });

  app.post('/api/users', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const actorIsOwner = actor.roleKey === 'owner' || actor.tier === 1;
      const {
        name,
        email,
        phone,
        tier,
        role,
        role_key,
        capabilities,
        permission_overrides,
        toggles,
        password,
      } = req.body;

      if (!name || !email || (!tier && !role_key)) {
        return res.status(400).json({ error: 'Name, email, and role_key (or tier) are required' });
      }

      const cleanName = String(name).trim();
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanPhone = phone ? String(phone).trim() : '';

      if (!cleanName) {
        return res.status(400).json({ error: 'Name is required.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }

      // Check for duplicate email (case-insensitive)
      for (const existingUser of db.users.values()) {
        if (existingUser.email.trim().toLowerCase() === cleanEmail) {
          return res.status(409).json({ error: 'An account with this email address already exists.' });
        }
      }

      if (password !== undefined && password !== null && String(password).length > 0) {
        if (typeof password !== 'string' || password.trim().length < 6) {
          return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
        }
      }

      // Resolve target role_key
      let targetRoleKey: RoleKey;
      if (role_key !== undefined) {
        if (!isValidRoleKey(role_key)) {
          return res.status(400).json({ error: `Invalid role_key: ${String(role_key)}` });
        }
        targetRoleKey = role_key;
      } else {
        const parsedTier = Number(tier);
        if (![1, 2, 3, 4].includes(parsedTier)) {
          return res.status(400).json({ error: 'Invalid tier value. Must be 1, 2, 3, or 4.' });
        }
        if (parsedTier === 2 && typeof role === 'string' && role.trim().toLowerCase() === 'manager') {
          targetRoleKey = 'manager';
        } else if (parsedTier === 3 && typeof role === 'string' && role.toLowerCase().includes('inventory')) {
          targetRoleKey = 'inventory';
        } else {
          targetRoleKey = TIER_TO_ROLE_KEY[parsedTier as UserRoleTier];
        }
      }

      // Rule 11: Only Owner can create an Owner or assign the manager role
      if ((targetRoleKey === 'owner' || targetRoleKey === 'manager' || Number(tier) === 1) && !actorIsOwner) {
        return res.status(403).json({
          error: 'Access denied: Only Owner can create an Owner or assign the Manager role.',
        });
      }

      // Validate overrides / toggles / capabilities
      const normalizedOverrides: PermissionOverrideMap = {};
      if (permission_overrides !== undefined) {
        if (!permission_overrides || typeof permission_overrides !== 'object' || Array.isArray(permission_overrides)) {
          return res.status(400).json({ error: 'permission_overrides must be an object map.' });
        }
        for (const [k, v] of Object.entries(permission_overrides)) {
          if (!isValidCapability(k)) {
            return res.status(400).json({ error: `Unknown capability: ${k}` });
          }
          if (v !== 'allow' && v !== 'deny') {
            return res.status(400).json({ error: `Invalid override value for ${k}; must be 'allow' or 'deny'.` });
          }
          normalizedOverrides[k] = v;
        }
      }
      if (toggles !== undefined && toggles && typeof toggles === 'object' && !Array.isArray(toggles)) {
        for (const [k, v] of Object.entries(toggles)) {
          if (!isValidCapability(k)) {
            return res.status(400).json({ error: `Unknown capability in toggles: ${k}` });
          }
          if (typeof v === 'boolean' && normalizedOverrides[k] === undefined) {
            normalizedOverrides[k] = v ? 'allow' : 'deny';
          }
        }
      }
      if (Array.isArray(capabilities)) {
        const baseTemplate = new Set<Capability>(ROLE_TEMPLATES[targetRoleKey] || []);
        for (const cap of capabilities) {
          if (!isValidCapability(cap)) {
            return res.status(400).json({ error: `Unknown capability in capabilities: ${String(cap)}` });
          }
          if (!baseTemplate.has(cap) && normalizedOverrides[cap] === undefined) {
            normalizedOverrides[cap] = 'allow';
          }
        }
      }

      const candidateUser: User = {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: hashPassword(
          typeof password === 'string' && password.trim()
            ? password.trim()
            : crypto.randomBytes(16).toString('hex')
        ),
        tier: ROLE_KEY_TO_TIER[targetRoleKey],
        role: (typeof role === 'string' && role.trim()) ? role.trim() : ROLE_LABELS[targetRoleKey],
        role_key: targetRoleKey,
        active: req.body.active !== undefined ? Boolean(req.body.active) : true,
        capabilities: [],
        permission_overrides: normalizedOverrides,
        toggles: {},
        created_at: new Date().toISOString(),
      };
      syncUserAuthFields(candidateUser);

      // Rule 10: Grant ceiling — non-Owner actor cannot grant any capability they do not hold
      if (!actorIsOwner) {
        const actorCaps = new Set<Capability>(actor.capabilities);
        const disallowed = (candidateUser.effective_capabilities || []).filter((c) => !actorCaps.has(c));
        if (disallowed.length > 0) {
          return res.status(403).json({
            error: `Access denied: Cannot grant capabilities outside your own permissions (${disallowed.join(', ')}).`,
          });
        }
      }

      db.users.set(candidateUser.id, candidateUser);
      db.logAudit(actor.id, actor.name, 'user_created', 'user', candidateUser.id, {
        before: null,
        after: snapshotUserAuth(candidateUser),
      });

      broadcastEvent('user_updated', { id: candidateUser.id });
      res.status(201).json(sanitizeUser(candidateUser));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  const handlePermissionOverrideUpdate = (req: express.Request, res: express.Response) => {
    try {
      const actor = getAuthenticatedActor(req);
      const actorIsOwner = actor.roleKey === 'owner' || actor.tier === 1;
      const { id } = req.params;

      // Rule 9: Self-modification lock
      if (actor.id === id) {
        return res.status(403).json({
          error: 'Access denied: You cannot modify your own permissions.',
        });
      }

      const targetUser = db.users.get(id);
      if (!targetUser) return res.status(404).json({ error: 'User not found' });

      const targetRoleKey = resolveUserRoleKey(targetUser);
      // Rule 12: Protect Owner accounts unless actor is Owner
      if ((targetRoleKey === 'owner' || targetUser.tier === 1) && !actorIsOwner) {
        return res.status(403).json({
          error: 'Access denied: Only an Owner can modify an Owner account.',
        });
      }

      const incoming = req.body.permission_overrides ?? req.body.overrides ?? req.body.toggles;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        return res.status(400).json({ error: 'permission_overrides or toggles object is required.' });
      }

      const beforeState = snapshotUserAuth(targetUser);
      const nextOverrides: PermissionOverrideMap = { ...(targetUser.permission_overrides || {}) };
      const actorCaps = new Set<Capability>(actor.capabilities);

      for (const [k, rawVal] of Object.entries(incoming)) {
        if (!isValidCapability(k)) {
          return res.status(400).json({ error: `Unknown capability: ${k}` });
        }
        if (rawVal === null || rawVal === 'inherit' || rawVal === 'unset') {
          delete nextOverrides[k];
        } else if (rawVal === 'allow' || rawVal === true) {
          // Rule 10: Grant ceiling on explicit allow
          if (!actorIsOwner && !actorCaps.has(k)) {
            return res.status(403).json({
              error: `Access denied: Cannot grant '${k}' because you do not hold this capability.`,
            });
          }
          nextOverrides[k] = 'allow';
        } else if (rawVal === 'deny' || rawVal === false) {
          nextOverrides[k] = 'deny';
        } else {
          return res.status(400).json({
            error: `Invalid override for ${k}: expected 'allow', 'deny', null, boolean, or 'inherit'.`,
          });
        }
      }

      const nextEffective = resolveEffectiveCapabilities({
        ...targetUser,
        permission_overrides: nextOverrides,
        toggles: {},
      });

      // Rule 10: Also block clearing a deny if the role template restores a capability actor doesn't hold
      if (!actorIsOwner) {
        const beforeSet = new Set<Capability>(beforeState.effective_capabilities);
        const newlyGained = nextEffective.filter((c) => !beforeSet.has(c));
        const outsideCeiling = newlyGained.filter((c) => !actorCaps.has(c));
        if (outsideCeiling.length > 0) {
          return res.status(403).json({
            error: `Access denied: Cannot grant capabilities outside your own permissions (${outsideCeiling.join(', ')}).`,
          });
        }
      }

      targetUser.permission_overrides = nextOverrides;
      targetUser.toggles = getSyncedTogglesFromOverrides(nextOverrides);
      syncUserAuthFields(targetUser);

      // Rule 15: Immediate session revocation
      db.revokeUserSessions(targetUser.id);
      revokeSseTicketsForUser(targetUser.id);

      // Rule 16: Structured before/after audit log with real session actor
      db.logAudit(actor.id, actor.name, 'user_permissions_updated', 'user', id, {
        before: beforeState,
        after: snapshotUserAuth(targetUser),
      });

      broadcastEvent('user_updated', { id: targetUser.id });
      res.json(sanitizeUser(targetUser));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  app.put('/api/users/:id/toggles', handlePermissionOverrideUpdate);
  app.put('/api/users/:id/permissions', handlePermissionOverrideUpdate);

  app.put('/api/users/:id/role', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const actorIsOwner = actor.roleKey === 'owner' || actor.tier === 1;
      const { id } = req.params;

      // Rule 9: Self-modification lock
      if (actor.id === id) {
        return res.status(403).json({ error: 'Access denied: You cannot change your own role.' });
      }

      const targetUser = db.users.get(id);
      if (!targetUser) return res.status(404).json({ error: 'User not found' });

      const currentRoleKey = resolveUserRoleKey(targetUser);
      // Rule 12: Owner account protection
      if ((currentRoleKey === 'owner' || targetUser.tier === 1) && !actorIsOwner) {
        return res.status(403).json({ error: 'Access denied: Only an Owner can change an Owner account role.' });
      }

      const { role_key, tier, role } = req.body;
      let nextRoleKey: RoleKey;
      if (role_key !== undefined) {
        if (!isValidRoleKey(role_key)) {
          return res.status(400).json({ error: `Invalid role_key: ${String(role_key)}` });
        }
        nextRoleKey = role_key;
      } else if (tier !== undefined && [1, 2, 3, 4].includes(Number(tier))) {
        const parsedTier = Number(tier) as UserRoleTier;
        if (parsedTier === 2 && typeof role === 'string' && role.trim().toLowerCase() === 'manager') {
          nextRoleKey = 'manager';
        } else if (parsedTier === 3 && typeof role === 'string' && role.toLowerCase().includes('inventory')) {
          nextRoleKey = 'inventory';
        } else {
          nextRoleKey = TIER_TO_ROLE_KEY[parsedTier];
        }
      } else {
        return res.status(400).json({ error: 'Valid role_key or tier is required.' });
      }

      // Rule 11: Only Owner can promote/demote Owner or assign manager
      if (
        (nextRoleKey === 'owner' || currentRoleKey === 'owner' || nextRoleKey === 'manager') &&
        !actorIsOwner
      ) {
        return res.status(403).json({
          error: 'Access denied: Only Owner can promote/demote an Owner or assign the Manager role.',
        });
      }

      // Rule 13: Last active Owner cannot be demoted
      if (currentRoleKey === 'owner' && nextRoleKey !== 'owner' && targetUser.active && getActiveOwnerCount() <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last active Owner.' });
      }

      const beforeState = snapshotUserAuth(targetUser);
      const nextEffective = resolveEffectiveCapabilities({
        ...targetUser,
        role_key: nextRoleKey,
        tier: ROLE_KEY_TO_TIER[nextRoleKey],
      });

      // Rule 10: Grant ceiling
      if (!actorIsOwner) {
        const actorCaps = new Set<Capability>(actor.capabilities);
        const disallowed = nextEffective.filter((c) => !actorCaps.has(c));
        if (disallowed.length > 0) {
          return res.status(403).json({
            error: `Access denied: Role '${nextRoleKey}' grants capabilities outside your permissions (${disallowed.join(', ')}).`,
          });
        }
      }

      targetUser.role_key = nextRoleKey;
      targetUser.tier = ROLE_KEY_TO_TIER[nextRoleKey];
      targetUser.role = (typeof role === 'string' && role.trim()) ? role.trim() : ROLE_LABELS[nextRoleKey];
      syncUserAuthFields(targetUser);

      // Rule 15: Immediate session revocation
      db.revokeUserSessions(targetUser.id);
      revokeSseTicketsForUser(targetUser.id);

      // Rule 16: Structured audit log
      db.logAudit(actor.id, actor.name, 'user_role_updated', 'user', id, {
        before: beforeState,
        after: snapshotUserAuth(targetUser),
      });

      broadcastEvent('user_updated', { id: targetUser.id });
      res.json(sanitizeUser(targetUser));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/users/:id/active', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const actorIsOwner = actor.roleKey === 'owner' || actor.tier === 1;
      const { id } = req.params;

      // Rule 9: Self-modification lock
      if (actor.id === id) {
        return res.status(403).json({ error: 'Access denied: You cannot change your own active status.' });
      }

      const targetUser = db.users.get(id);
      if (!targetUser) return res.status(404).json({ error: 'User not found' });

      const targetRoleKey = resolveUserRoleKey(targetUser);
      // Rule 12: Owner account protection
      if ((targetRoleKey === 'owner' || targetUser.tier === 1) && !actorIsOwner) {
        return res.status(403).json({ error: 'Access denied: Only an Owner can change an Owner active status.' });
      }

      if (typeof req.body.active !== 'boolean') {
        return res.status(400).json({ error: 'Boolean active field is required.' });
      }
      const nextActive = req.body.active;

      // Rule 13: Last active Owner cannot be deactivated
      if (targetRoleKey === 'owner' && targetUser.active && !nextActive && getActiveOwnerCount() <= 1) {
        return res.status(400).json({ error: 'Cannot deactivate the last active Owner.' });
      }

      const beforeState = snapshotUserAuth(targetUser);
      targetUser.active = nextActive;

      // Rule 15: Immediate session revocation on active status change
      db.revokeUserSessions(targetUser.id);
      revokeSseTicketsForUser(targetUser.id);

      // Rule 16: Structured audit log
      db.logAudit(actor.id, actor.name, 'user_active_updated', 'user', id, {
        before: beforeState,
        after: snapshotUserAuth(targetUser),
      });

      broadcastEvent('user_updated', { id: targetUser.id });
      res.json(sanitizeUser(targetUser));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Rule 14: DELETE /api/users/:id deactivates user instead of deleting, preserving audit history
  app.delete('/api/users/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const actorIsOwner = actor.roleKey === 'owner' || actor.tier === 1;
      const { id } = req.params;

      // Rule 9: Self-modification lock
      if (actor.id === id) {
        return res.status(403).json({ error: 'Access denied: You cannot deactivate your own account.' });
      }

      const targetUser = db.users.get(id);
      if (!targetUser) return res.status(404).json({ error: 'User not found' });

      const targetRoleKey = resolveUserRoleKey(targetUser);
      // Rule 12: Owner account protection
      if ((targetRoleKey === 'owner' || targetUser.tier === 1) && !actorIsOwner) {
        return res.status(403).json({ error: 'Access denied: Only an Owner can deactivate an Owner account.' });
      }

      // Rule 13: Last active Owner cannot be deactivated/deleted
      if (targetRoleKey === 'owner' && targetUser.active && getActiveOwnerCount() <= 1) {
        return res.status(400).json({ error: 'Cannot deactivate the last active Owner.' });
      }

      const beforeState = snapshotUserAuth(targetUser);
      targetUser.active = false;

      // Rule 15: Immediate session revocation
      db.revokeUserSessions(targetUser.id);
      revokeSseTicketsForUser(targetUser.id);

      // Rule 16: Structured audit log
      db.logAudit(actor.id, actor.name, 'user_deactivated', 'user', id, {
        before: beforeState,
        after: snapshotUserAuth(targetUser),
      });

      broadcastEvent('user_updated', { id: targetUser.id });
      res.json({ success: true, deactivated: true, user: sanitizeUser(targetUser) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/users/:id/profile', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { id } = req.params;
      if (actor.id !== id && actor.roleKey !== 'owner' && actor.tier !== 1) {
        return res.status(403).json({ error: 'Access denied: You may only update your own profile.' });
      }

      // Block privilege escalation fields on profile endpoint
      const forbiddenFields = [
        'tier',
        'role',
        'role_key',
        'capabilities',
        'effective_capabilities',
        'toggles',
        'permission_overrides',
        'active',
      ];
      for (const field of forbiddenFields) {
        if (field in req.body) {
          return res.status(403).json({
            error: `Access denied: '${field}' cannot be modified via profile endpoint.`,
          });
        }
      }

      const { name, email, phone, profile_photo_url, password } = req.body;
      const user = db.users.get(id);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (name && typeof name === 'string' && name.trim()) user.name = name.trim();
      if (email && typeof email === 'string' && email.trim()) user.email = email.trim();
      if (phone !== undefined) user.phone = String(phone).trim();
      if (profile_photo_url !== undefined) user.profile_photo_url = profile_photo_url;
      if (password && typeof password === 'string' && password.trim()) {
        user.password = hashPassword(password.trim());
      }

      db.logAudit(actor.id, actor.name, 'profile_updated', 'user', id, {
        name: user.name,
        email: user.email,
        phone: user.phone,
        password_changed: !!(password && typeof password === 'string' && password.trim()),
      });
      broadcastEvent('user_updated', { id: user.id });
      res.json(sanitizeUser(user));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Products
  app.get('/api/products', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const prods = Array.from(db.products.values()).map(p => {
      const stock = db.getProductStockSummary(p.id);
      return sanitizeProductForViewer(
        {
          ...p,
          stock_on_hand: stock.on_hand,
          stock_reserved: stock.reserved,
          stock_available: stock.available,
          stock_by_warehouse: stock.byWarehouse,
        },
        viewer
      );
    });
    res.json(prods);
  });

  app.post('/api/products', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const canEditPrice =
        hasEffectiveCapability(actor.user, 'edit_product_prices') ||
        hasEffectiveCapability(actor.user, 'manage_pricing');
      const {
        brand,
        name,
        concentration,
        size_variant,
        category_name,
        gender,
        sku,
        barcode,
        selling_price,
        avg_cost,
        purchase_cost,
        landing_cost,
        vat_tax,
        wholesale_price,
        wholesale_type,
        low_stock_threshold,
        batch_tracked,
        photo_url,
        location_shop,
        location_main,
        perfume_type,
        top_notes,
        heart_notes,
        base_notes,
        main_accords,
        gross_weight,
        is_bundle,
        bundle_components,
        manual_verify_allowed,
      } = req.body;

      const canViewCost = hasEffectiveCapability(actor.user, 'view_cost_margin');
      const hasNonEmptyCostField = (v: any) => v !== undefined && v !== null && v !== '';
      const isSettingCost =
        hasNonEmptyCostField(avg_cost) ||
        hasNonEmptyCostField(purchase_cost) ||
        hasNonEmptyCostField(landing_cost) ||
        hasNonEmptyCostField(vat_tax);

      if (isSettingCost && !canViewCost) {
        return res.status(403).json({
          error: 'Access denied: view_cost_margin capability required to set product landed cost.',
        });
      }

      const parsedPurchaseCost = hasNonEmptyCostField(purchase_cost) ? Number(purchase_cost) : undefined;
      const parsedLandingCost = hasNonEmptyCostField(landing_cost) ? Number(landing_cost) : undefined;
      const parsedVatTax = hasNonEmptyCostField(vat_tax) ? Number(vat_tax) : undefined;
      const parsedAvgCostExplicit = hasNonEmptyCostField(avg_cost) ? Number(avg_cost) : undefined;

      for (const [label, num] of [
        ['Purchase Cost', parsedPurchaseCost],
        ['Landing Cost', parsedLandingCost],
        ['VAT / Tax', parsedVatTax],
        ['Total Landed Cost', parsedAvgCostExplicit],
      ] as const) {
        if (num !== undefined && (!Number.isFinite(num) || num < 0)) {
          return res.status(400).json({ error: `${label} cannot be negative or invalid.` });
        }
      }

      const resolvedAvgCost =
        parsedAvgCostExplicit !== undefined
          ? parsedAvgCostExplicit
          : (parsedPurchaseCost ?? 0) + (parsedLandingCost ?? 0) + (parsedVatTax ?? 0);

      const isSettingSellingPrice = selling_price !== undefined && Number(selling_price) > 0;
      const isSettingWholesale =
        (wholesale_price !== undefined && Number(wholesale_price) > 0) ||
        wholesale_type === 'separate';

      if ((isSettingSellingPrice || isSettingWholesale) && !canEditPrice) {
        return res.status(403).json({
          error:
            'Access denied: edit_product_prices or manage_pricing capability required to set initial retail or wholesale prices.',
        });
      }

      if (!brand || !name) {
        return res.status(400).json({ error: 'Brand and Name are required' });
      }
      if (selling_price !== undefined && Number(selling_price) < 0) {
        return res.status(400).json({ error: 'Selling Price cannot be negative' });
      }

      const isOwnerActor = actor.user.role_key === 'owner' || actor.user.tier === 1;
      if (manual_verify_allowed !== undefined && Boolean(manual_verify_allowed) && !isOwnerActor) {
        return res.status(403).json({
          error: 'Access denied: only the Owner can approve products for manual counter verification without a barcode.',
        });
      }

      const allowManual = Boolean(manual_verify_allowed);
      const generatedSku = (
        typeof sku === 'string' && sku.trim()
          ? sku.trim()
          : `${brand.slice(0, 3).toUpperCase()}${String(db.products.size + 1).padStart(3, '0')}`
      );
      const dupSku = Array.from(db.products.values()).find(
        (p) => p.active !== false && p.sku && p.sku.trim().toLowerCase() === generatedSku.toLowerCase()
      );
      if (dupSku) {
        return res.status(409).json({
          error: `SKU "${generatedSku}" is already assigned to ${dupSku.display_name}.`,
        });
      }

      const rawBarcode = typeof barcode === 'string' ? barcode.trim() : '';
      if (rawBarcode) {
        const dupBarcode = Array.from(db.products.values()).find(
          (p) =>
            p.active !== false &&
            p.barcode &&
            p.barcode.trim().toLowerCase() === rawBarcode.toLowerCase()
        );
        if (dupBarcode) {
          return res.status(409).json({
            error: `Barcode "${rawBarcode}" is already assigned to ${dupBarcode.display_name} (${dupBarcode.sku}).`,
          });
        }
      }
      const generatedBarcode = rawBarcode || (allowManual ? '' : `MP-PRD-${generatedSku}-${Date.now().toString().slice(-4)}`);
      const id = `PROD-${generatedSku.toLowerCase()}`;
      const conc = concentration || 'EDP';
      const size = size_variant || '100ML';
      const displayName = is_bundle ? name : `${brand} ${name} ${conc} ${size}`;
      const resolvedSellingPrice = Number(selling_price) || 0;
      const resolvedWholesaleType: 'same_as_retail' | 'separate' =
        wholesale_type === 'separate' || wholesale_type === 'same_as_retail'
          ? wholesale_type
          : wholesale_price !== undefined && Number(wholesale_price) > 0 && Number(wholesale_price) !== resolvedSellingPrice
          ? 'separate'
          : 'same_as_retail';
      const resolvedWholesalePrice =
        resolvedWholesaleType === 'separate' && wholesale_price !== undefined
          ? Number(wholesale_price) || 0
          : resolvedSellingPrice;

      const newProd = {
        id,
        sku: generatedSku,
        barcode: generatedBarcode,
        name,
        brand,
        concentration: conc,
        size_variant: size,
        category_id: (category_name || 'General').toLowerCase().replace(/\s+/g, '_'),
        category_name: category_name || 'General',
        gender: gender || undefined,
        photo_url: photo_url || 'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=300&q=80',
        location_shop: location_shop || undefined,
        location_main: location_main || undefined,
        perfume_type: perfume_type === 'Middle Eastern' || perfume_type === 'Western' || perfume_type === 'Niche' ? perfume_type : undefined,
        top_notes: Array.isArray(top_notes) ? top_notes : [],
        heart_notes: Array.isArray(heart_notes) ? heart_notes : [],
        base_notes: Array.isArray(base_notes) ? base_notes : [],
        main_accords: Array.isArray(main_accords) ? main_accords : [],
        gross_weight: gross_weight !== undefined && gross_weight !== null && gross_weight !== '' ? Number(gross_weight) || 0 : undefined,
        ...(parsedPurchaseCost !== undefined ? { purchase_cost: parsedPurchaseCost } : {}),
        ...(parsedLandingCost !== undefined ? { landing_cost: parsedLandingCost } : {}),
        ...(parsedVatTax !== undefined ? { vat_tax: parsedVatTax } : {}),
        avg_cost: resolvedAvgCost,
        selling_price: resolvedSellingPrice,
        wholesale_price: resolvedWholesalePrice,
        wholesale_type: resolvedWholesaleType,
        price_updated_at: new Date().toISOString(),
        low_stock_threshold: Number(low_stock_threshold) || 3,
        batch_tracked: batch_tracked === undefined ? true : Boolean(batch_tracked),
        is_bundle: Boolean(is_bundle),
        bundle_components: bundle_components || [],
        manual_verify_allowed: allowManual || undefined,
        display_name: displayName,
        active: true,
        created_at: new Date().toISOString(),
      };

      db.products.set(id, newProd);

      // Initialize inventory records
      db.warehouses.forEach(wh => {
        db.inventory.set(`${id}_${wh.id}`, {
          product_id: id,
          warehouse_id: wh.id,
          on_hand: 0,
          reserved: 0,
          avg_cost: resolvedAvgCost,
        });
      });

      db.logAudit(
        actor.id,
        actor.name,
        'product_created',
        'product',
        id,
        `Created product ${displayName}`,
        null,
        {
          sku: newProd.sku,
          display_name: newProd.display_name,
          selling_price: newProd.selling_price,
          wholesale_price: newProd.wholesale_price,
          wholesale_type: newProd.wholesale_type,
        }
      );

      res.json(sanitizeProductForViewer(newProd, actor.user));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/products/:id', (req, res) => {
    try {
      const { id } = req.params;
      const prod = db.products.get(id);
      if (!prod) return res.status(404).json({ error: 'Product not found' });

      const actor = getAuthenticatedActor(req);
      const canEditMetadata = hasEffectiveCapability(actor.user, 'create_edit_products');
      const canEditPrice =
        hasEffectiveCapability(actor.user, 'edit_product_prices') ||
        hasEffectiveCapability(actor.user, 'manage_pricing');

      const {
        brand,
        name,
        concentration,
        size_variant,
        category_name,
        gender,
        sku,
        barcode,
        selling_price,
        avg_cost,
        purchase_cost,
        landing_cost,
        vat_tax,
        wholesale_price,
        wholesale_type,
        low_stock_threshold,
        batch_tracked,
        photo_url,
        location_shop,
        location_main,
        perfume_type,
        top_notes,
        heart_notes,
        base_notes,
        main_accords,
        gross_weight,
        active,
        price_change_reason,
      } = req.body;

      const canViewCost = hasEffectiveCapability(actor.user, 'view_cost_margin');
      const hasCostInput =
        ('avg_cost' in req.body && avg_cost !== undefined && avg_cost !== null && avg_cost !== '') ||
        ('purchase_cost' in req.body && purchase_cost !== undefined && purchase_cost !== null && purchase_cost !== '') ||
        ('landing_cost' in req.body && landing_cost !== undefined && landing_cost !== null && landing_cost !== '') ||
        ('vat_tax' in req.body && vat_tax !== undefined && vat_tax !== null && vat_tax !== '');

      if (hasCostInput && (!canViewCost || (!canEditPrice && !canEditMetadata))) {
        return res.status(403).json({
          error: 'Access denied: view_cost_margin and pricing/product edit capabilities required to modify landed cost.',
        });
      }

      // Fine-grained price-edit guard: modifying selling/wholesale price requires edit_product_prices or manage_pricing
      const isSellingPriceChanged =
        selling_price !== undefined && Number(selling_price) !== Number(prod.selling_price);
      const isWholesalePriceChanged =
        wholesale_price !== undefined && Number(wholesale_price) !== Number(prod.wholesale_price ?? 0);
      const isWholesaleTypeChanged =
        (wholesale_type === 'separate' || wholesale_type === 'same_as_retail') &&
        wholesale_type !== prod.wholesale_type;
      const isPriceScopeMutating = req.body.price_scope === 'all_active_stock';

      if (
        (isSellingPriceChanged || isWholesalePriceChanged || isWholesaleTypeChanged || isPriceScopeMutating) &&
        !canEditPrice
      ) {
        return res.status(403).json({
          error: 'Access denied: edit_product_prices or manage_pricing capability required to modify product prices.',
        });
      }

      const metadataKeys = [
        'brand',
        'name',
        'concentration',
        'size_variant',
        'category_name',
        'gender',
        'sku',
        'barcode',
        'low_stock_threshold',
        'batch_tracked',
        'photo_url',
        'location_shop',
        'location_main',
        'perfume_type',
        'top_notes',
        'heart_notes',
        'base_notes',
        'main_accords',
        'gross_weight',
        'is_bundle',
        'bundle_components',
        'active',
      ];
      const hasMetadataChanges = metadataKeys.some((k) => k in req.body && req.body[k] !== undefined);
      if (hasMetadataChanges && !canEditMetadata) {
        return res.status(403).json({
          error: 'Access denied: create_edit_products capability required to modify product metadata.',
        });
      }

      // Capture before-state BEFORE any mutations
      const prevSellingPrice = Number(prod.selling_price ?? 0);
      const prevWholesalePrice = prod.wholesale_price !== undefined ? Number(prod.wholesale_price) : null;
      const prevWholesaleType = prod.wholesale_type ?? 'same_as_retail';
      const oldSnapshot = {
        sku: prod.sku,
        barcode: prod.barcode,
        display_name: prod.display_name,
        selling_price: prevSellingPrice,
        wholesale_price: prevWholesalePrice,
        wholesale_type: prevWholesaleType,
        low_stock_threshold: prod.low_stock_threshold,
        batch_tracked: prod.batch_tracked,
      };

      if ('sku' in req.body && typeof sku === 'string') {
        const nextSku = sku.trim();
        if (nextSku && nextSku.toLowerCase() !== String(prod.sku || '').trim().toLowerCase()) {
          const dupSku = Array.from(db.products.values()).find(
            (p) => p.id !== id && p.active !== false && p.sku && p.sku.trim().toLowerCase() === nextSku.toLowerCase()
          );
          if (dupSku) {
            return res.status(409).json({
              error: `SKU "${nextSku}" is already assigned to ${dupSku.display_name}.`,
            });
          }
          prod.sku = nextSku;
        }
      }

      if ('barcode' in req.body && barcode !== undefined) {
        const nextBarcode = typeof barcode === 'string' ? barcode.trim() : String(barcode || '').trim();
        if (nextBarcode) {
          const dupBarcode = Array.from(db.products.values()).find(
            (p) =>
              p.id !== id &&
              p.active !== false &&
              p.barcode &&
              p.barcode.trim().toLowerCase() === nextBarcode.toLowerCase()
          );
          if (dupBarcode) {
            return res.status(409).json({
              error: `Barcode "${nextBarcode}" is already assigned to ${dupBarcode.display_name} (${dupBarcode.sku}).`,
            });
          }
        }
        prod.barcode = nextBarcode;
      }

      if (brand) prod.brand = brand;
      if (name) prod.name = name;
      if (concentration) prod.concentration = concentration;
      if (size_variant) prod.size_variant = size_variant;
      if (category_name) {
        prod.category_name = category_name;
        prod.category_id = category_name.toLowerCase().replace(/\s+/g, '_');
      }
      if ('gender' in req.body) prod.gender = req.body.gender || undefined;
      if (perfume_type === 'Middle Eastern' || perfume_type === 'Western' || perfume_type === 'Niche') prod.perfume_type = perfume_type;
      else if ('perfume_type' in req.body) prod.perfume_type = undefined;
      if (Array.isArray(top_notes)) prod.top_notes = top_notes;
      if (Array.isArray(heart_notes)) prod.heart_notes = heart_notes;
      if (Array.isArray(base_notes)) prod.base_notes = base_notes;
      if (Array.isArray(main_accords)) prod.main_accords = main_accords;
      if ('gross_weight' in req.body) {
        const gw = req.body.gross_weight;
        prod.gross_weight = gw !== undefined && gw !== null && gw !== '' ? Number(gw) || 0 : undefined;
      }

      const prevAvgCost = Number(prod.avg_cost ?? 0);
      if ('purchase_cost' in req.body && purchase_cost !== undefined) {
        const val = purchase_cost === null || purchase_cost === '' ? undefined : Number(purchase_cost);
        if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
          return res.status(400).json({ error: 'Purchase cost cannot be negative.' });
        }
        prod.purchase_cost = val;
      }
      if ('landing_cost' in req.body && landing_cost !== undefined) {
        const val = landing_cost === null || landing_cost === '' ? undefined : Number(landing_cost);
        if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
          return res.status(400).json({ error: 'Landing cost cannot be negative.' });
        }
        prod.landing_cost = val;
      }
      if ('vat_tax' in req.body && vat_tax !== undefined) {
        const val = vat_tax === null || vat_tax === '' ? undefined : Number(vat_tax);
        if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
          return res.status(400).json({ error: 'VAT / Tax cannot be negative.' });
        }
        prod.vat_tax = val;
      }
      if ('avg_cost' in req.body && avg_cost !== undefined && avg_cost !== null && avg_cost !== '') {
        const nextAvg = Number(avg_cost);
        if (!Number.isFinite(nextAvg) || nextAvg < 0) {
          return res.status(400).json({ error: 'Landed cost cannot be negative.' });
        }
        prod.avg_cost = nextAvg;
        db.warehouses.forEach(wh => {
          const inv = db.inventory.get(`${prod.id}_${wh.id}`);
          if (inv) inv.avg_cost = nextAvg;
        });
      } else if (
        'purchase_cost' in req.body ||
        'landing_cost' in req.body ||
        'vat_tax' in req.body
      ) {
        const sumCost = (prod.purchase_cost ?? 0) + (prod.landing_cost ?? 0) + (prod.vat_tax ?? 0);
        if (sumCost > 0) {
          prod.avg_cost = sumCost;
          db.warehouses.forEach(wh => {
            const inv = db.inventory.get(`${prod.id}_${wh.id}`);
            if (inv) inv.avg_cost = sumCost;
          });
        }
      }

      if (selling_price !== undefined) {
        prod.selling_price = Number(selling_price);
        prod.regular_price = Number(selling_price);
        if (req.body.price_scope === 'all_active_stock') {
          db.batches.forEach(b => {
            if (b.product_id === prod.id && b.quantity_remaining > 0) {
              b.selling_price = prod.selling_price;
            }
          });
        }
      }

      if (wholesale_price !== undefined) prod.wholesale_price = Number(wholesale_price) || 0;
      if (wholesale_type === 'separate' || wholesale_type === 'same_as_retail') {
        prod.wholesale_type = wholesale_type;
      }
      // When only the wholesale_price (not the type) is being updated on a
      // legacy row, auto-normalize the type so the new price actually applies.
      if (
        wholesale_type !== 'separate' &&
        wholesale_type !== 'same_as_retail' &&
        wholesale_price !== undefined &&
        (prod.wholesale_type === undefined || prod.wholesale_type === 'same_as_retail') &&
        Number(wholesale_price) > 0 &&
        Number(wholesale_price) !== Number(prod.selling_price)
      ) {
        prod.wholesale_type = 'separate';
      }

      if (low_stock_threshold !== undefined) prod.low_stock_threshold = Number(low_stock_threshold);
      if (batch_tracked !== undefined) prod.batch_tracked = Boolean(batch_tracked);
      if ('photo_url' in req.body && photo_url !== undefined) {
        prod.photo_url = typeof photo_url === 'string' && photo_url.trim() ? photo_url.trim() : undefined;
      }
      if ('is_bundle' in req.body) prod.is_bundle = Boolean(req.body.is_bundle);
      if (Array.isArray(req.body.bundle_components)) prod.bundle_components = req.body.bundle_components;
      if ('location_shop' in req.body) prod.location_shop = req.body.location_shop || undefined;
      if ('location_main' in req.body) prod.location_main = req.body.location_main || undefined;
      if (active !== undefined) prod.active = Boolean(active);
      if ('manual_verify_allowed' in req.body) {
        const nextManual = Boolean(req.body.manual_verify_allowed);
        if (nextManual !== Boolean(prod.manual_verify_allowed)) {
          const isOwnerActor = actor.user.role_key === 'owner' || actor.user.tier === 1;
          if (!isOwnerActor) {
            return res.status(403).json({
              error: 'Access denied: only the Owner can approve products for manual counter verification without a barcode.',
            });
          }
          prod.manual_verify_allowed = nextManual || undefined;
        }
      }

      prod.display_name = prod.is_bundle ? prod.name : `${prod.brand} ${prod.name} ${prod.concentration} ${prod.size_variant}`;

      const nextRetail = Number(prod.selling_price ?? 0);
      const nextWholesale = prod.wholesale_price !== undefined ? Number(prod.wholesale_price) : null;
      const nextWholesaleType = prod.wholesale_type ?? 'same_as_retail';
      const didRetailChange = nextRetail !== prevSellingPrice;
      const didWholesaleChange =
        nextWholesale !== prevWholesalePrice || nextWholesaleType !== prevWholesaleType;

      if (didRetailChange || didWholesaleChange) {
        prod.price_updated_at = new Date().toISOString();
        db.pushPriceChangedNotification({
          product_id: prod.id,
          product_name: prod.display_name,
          old_price: prevSellingPrice,
          new_price: nextRetail,
          old_wholesale_price: prevWholesalePrice,
          new_wholesale_price: nextWholesale,
          actor_name: actor.name,
        });
        broadcastEvent('price_updated', {
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          previous_selling_price: prevSellingPrice,
          new_selling_price: nextRetail,
          previous_wholesale_price: prevWholesalePrice ?? 0,
          new_wholesale_price: nextWholesale ?? 0,
          updated_at: prod.price_updated_at,
        });
      }

      const priceChanges: string[] = [];
      if (Number(prod.avg_cost ?? 0) !== prevAvgCost) priceChanges.push(`landed cost \u09F3${prevAvgCost} -> \u09F3${Number(prod.avg_cost ?? 0)}`);
      if (didRetailChange) priceChanges.push(`retail \u09F3${prevSellingPrice} -> \u09F3${nextRetail}`);
      if (nextWholesale !== prevWholesalePrice) priceChanges.push(`wholesale \u09F3${prevWholesalePrice ?? 0} -> \u09F3${nextWholesale ?? 0}`);
      if (nextWholesaleType !== prevWholesaleType) priceChanges.push(`wholesale mode ${prevWholesaleType} -> ${nextWholesaleType}`);

      db.logAudit(
        actor.id,
        actor.name,
        didRetailChange || didWholesaleChange ? 'product_repriced' : 'product_updated',
        'product',
        id,
        {
          summary:
            priceChanges.length > 0
              ? `Updated pricing for ${prod.display_name}: ${priceChanges.join(', ')}${price_change_reason ? ` (${price_change_reason})` : ''}`
              : `Updated product details for ${prod.display_name}`,
          changes: priceChanges,
          reason: price_change_reason || undefined,
        },
        oldSnapshot,
        {
          sku: prod.sku,
          barcode: prod.barcode,
          display_name: prod.display_name,
          selling_price: nextRetail,
          wholesale_price: nextWholesale,
          wholesale_type: nextWholesaleType,
          low_stock_threshold: prod.low_stock_threshold,
          batch_tracked: prod.batch_tracked,
        }
      );
      res.json(sanitizeProductForViewer(prod, actor.user));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // DELETE product (soft-delete, per Section 31 \u2014 never hard-delete)
  app.delete('/api/products/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { id } = req.params;
      const { confirm_step, reason } = req.body;
      const prod = db.products.get(id);
      if (!prod) return res.status(404).json({ error: 'Product not found' });

      if (confirm_step !== 3) {
        return res.status(400).json({ error: 'Deletion requires triple confirmation (confirm_step=3)' });
      }

      // Check for active orders referencing this product
      const hasActiveOrders = Array.from(db.orders.values()).some(o =>
        o.status !== 'cancelled' && o.status !== 'delivered' &&
        o.items?.some((item: any) => item.product_id === id || item.product_id_or_bundle_id === id)
      );
      if (hasActiveOrders) {
        return res.status(400).json({ error: 'Cannot delete: product has active (unfulfilled) orders' });
      }

      // Check for stock
      const stockSummary = db.getProductStockSummary(id);
      if (stockSummary.on_hand > 0) {
        return res.status(400).json({ error: `Cannot delete: ${stockSummary.on_hand} units still in stock. Remove stock first.` });
      }

      // Soft-delete
      prod.active = false;
      db.products.set(id, prod);

      db.logAudit(
        actor.id,
        actor.name,
        'product_deleted',
        'product',
        id,
        `Deleted product ${prod.display_name}. Reason: ${reason || 'No reason provided'}`
      );

      res.json({ success: true, message: `${prod.display_name} has been deleted.` });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Bulk CSV Import (Section 41.3)
  app.post('/api/products/bulk-csv', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { rows } = req.body;
      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ error: 'Valid rows array required' });
      }

      let imported = 0;
      for (const row of rows) {
        // Schema: name, brand, size_variant, category, barcode, sku, purchase_price, selling_price, low_stock_threshold
        const brand = row.brand || 'Mirage';
        const name = row.name || 'Perfume SKU';
        const size = row.size_variant || '100ML';
        const category = row.category || 'General';
        const sku = row.sku || `${brand.slice(0, 3).toUpperCase()}${String(db.products.size + 1).padStart(3, '0')}`;
        const barcode = row.barcode || `MP-${sku}-${Date.now().toString().slice(-4)}`;
        const cost = Number(row.purchase_price) || 0;
        const price = Number(row.selling_price) || 0;
        const wholesale = Number(row.wholesale_price) || undefined;
        const threshold = Number(row.low_stock_threshold) || 3;
        const grossWeight = row.gross_weight !== undefined && row.gross_weight !== null && row.gross_weight !== ''
          ? Number(row.gross_weight) || 0
          : undefined;

        const id = `PROD-${sku.toLowerCase()}`;
        const conc = (row.concentration === 'EDP' || row.concentration === 'EDT' || row.concentration === 'Extrait' || row.concentration === 'Parfum' || row.concentration === 'Cologne' || row.concentration === 'Attar' || row.concentration === 'Concentrated Oil')
          ? row.concentration
          : 'EDP';
        const perfumeType = row.perfume_type === 'Middle Eastern' || row.perfume_type === 'Western' || row.perfume_type === 'Niche'
          ? row.perfume_type
          : undefined;
        const splitList = (v: any): string[] | undefined =>
          typeof v === 'string' && v.trim()
            ? v.split(',').map((s: string) => s.trim()).filter(Boolean)
            : undefined;
        const displayName = `${brand} ${name} ${conc} ${size}`;

        const p = {
          id,
          sku,
          barcode,
          name,
          brand,
          concentration: conc as any,
          size_variant: size,
          category_id: category.toLowerCase().replace(/\s+/g, '_'),
          category_name: category,
          gender: row.gender || undefined,
          perfume_type: perfumeType,
          top_notes: splitList(row.top_notes),
          heart_notes: splitList(row.heart_notes),
          base_notes: splitList(row.base_notes),
          main_accords: splitList(row.main_accords),
          gross_weight: grossWeight,
          photo_url: 'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=300&q=80',
          avg_cost: cost,
          selling_price: price,
          wholesale_price: wholesale,
          price_updated_at: new Date().toISOString(),
          low_stock_threshold: threshold,
          is_bundle: false,
          display_name: displayName,
          active: true,
          created_at: new Date().toISOString(),
        };

        db.products.set(id, p);
        db.warehouses.forEach(wh => {
          db.inventory.set(`${id}_${wh.id}`, {
            product_id: id,
            warehouse_id: wh.id,
            on_hand: 0,
            reserved: 0,
            avg_cost: cost,
          });
        });
        imported++;
      }

      db.logAudit(actor.id, actor.name, 'bulk_products_imported', 'product', 'bulk', `Imported ${imported} products via CSV`);
      res.json({ success: true, count: imported });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Inventory & Stock Receiving
  app.get('/api/inventory/summary', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const summary = Array.from(db.products.values()).map(p => {
      return {
        product: sanitizeProductForViewer(p, viewer),
        stock: db.getProductStockSummary(p.id),
      };
    });
    res.json(summary);
  });

  const handleStockMovements = (req: any, res: any) => {
    const requestedPage = Number(req.query.page);
    const requestedPageSize = Number(req.query.page_size);
    const isPagedRequest = Number.isFinite(requestedPage) || Number.isFinite(requestedPageSize) || req.query.paged === 'true';

    // Preserve current unpaginated behavior only when no paging params are passed, for backward compatibility with existing callers (StockLedgerView.tsx)
    if (!isPagedRequest) {
      return res.json(db.stockMovements);
    }

    const result = db.getStockMovements({
      page: requestedPage,
      page_size: requestedPageSize,
      product_id: req.query.product_id as string,
      warehouse_id: req.query.warehouse_id as string,
      movement_reason: req.query.movement_reason as string,
      date_from: req.query.date_from as string,
      date_to: req.query.date_to as string,
    });
    res.json(result);
  };

  app.get('/api/stock-movements', handleStockMovements);
  app.get('/api/inventory/ledger', handleStockMovements);

  // Stock Reports (Part 1: Global per-product stock report & Part 2: Product stock history)
  app.get('/api/reports/stock', (req, res) => {
    try {
      const viewer = getAuthenticatedUser(req);
      const canViewCost = Boolean(viewer && hasEffectiveCapability(viewer, 'view_cost_margin'));
      const report = db.getStockReport({
        page: req.query.page ? Number(req.query.page) : undefined,
        page_size: req.query.page_size ? Number(req.query.page_size) : undefined,
        category: req.query.category as string,
        brand: req.query.brand as string,
        location: (req.query.location || req.query.warehouse_id) as string,
        search: req.query.search as string,
        sort_by: req.query.sort_by as string,
        sort_order: req.query.sort_order as any,
        date_from: req.query.date_from as string,
        date_to: req.query.date_to as string,
        low_stock_only: req.query.low_stock_only === 'true' || req.query.low_stock === 'true',
        low_stock_threshold: req.query.low_stock_threshold ? Number(req.query.low_stock_threshold) : undefined,
      });
      if (!canViewCost) {
        report.products = report.products.map((item) => {
          const { avg_cost: _ac, closing_stock_value_purchase: _cvp, potential_profit: _pp, profit_margin_pct: _pm, ...rest } = item as any;
          return {
            ...rest,
            avg_cost: null,
            closing_stock_value_purchase: null,
            potential_profit: null,
            profit_margin_pct: null,
          };
        });
        if (report.summary) {
          (report.summary as any).total_stock_value_purchase = null;
          (report.summary as any).total_potential_profit = null;
          (report.summary as any).overall_margin_pct = null;
        }
      }
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/reports/stock/:product_id/history', (req, res) => {
    try {
      const user = getAuthenticatedUser(req);
      const canViewCost = Boolean(user && hasEffectiveCapability(user, 'view_cost_margin'));
      const history = db.getProductStockHistory(req.params.product_id, {
        warehouse_id: (req.query.warehouse_id || req.query.location) as string,
        movement_reason: req.query.movement_reason as string,
        date_from: req.query.date_from as string,
        date_to: req.query.date_to as string,
        search: req.query.search as string,
        sort_order: req.query.sort_order === 'asc' ? 'asc' : 'desc',
        page: req.query.page ? Number(req.query.page) : undefined,
        page_size: req.query.page_size ? Number(req.query.page_size) : undefined,
      });

      if (!canViewCost) {
        history.product = {
          ...history.product,
          avg_cost: null,
        };
        history.movements = history.movements.map(m => ({
          ...m,
          unit_cost: null,
          total_cost: null,
        }));
      }

      res.json(history);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  // Section 32.4/41 reservation ledger \u2014 RESERVE/RELEASE events are separate
  // from the physical stock-movement ledger.
  app.get('/api/inventory/reservations', (req, res) => {
    res.json(db.reservationEvents);
  });

  app.post('/api/inventory/receive', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { product_id, warehouse_id, qty_received, qty_damaged, damage_severity, damage_notes, landed_cost_per_unit, supplier_name, batch_code, manufacturing_date, import_date, best_before_date, expiry_date, notes } = req.body;
      const parsedCost =
        landed_cost_per_unit === undefined ||
        landed_cost_per_unit === null ||
        landed_cost_per_unit === ''
          ? undefined
          : Number(landed_cost_per_unit);
      const result = db.receiveImportedStock({
        product_id,
        warehouse_id: warehouse_id || 'wh_main',
        qty_received: Number(qty_received),
        qty_damaged: qty_damaged !== undefined ? Number(qty_damaged) : 0,
        damage_severity,
        damage_notes,
        landed_cost_per_unit: parsedCost,
        supplier_name,
        batch_code,
        manufacturing_date,
        import_date,
        best_before_date,
        expiry_date,
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });
      if (result.batch || (qty_damaged && Number(qty_damaged) > 0)) {
        broadcastEvent('stock_received', { product_id, qty_received: Number(qty_received), has_batch: !!result.batch, damaged: qty_damaged ? Number(qty_damaged) : 0 });
      }
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Point 2: batch/lot history + damaged stock views.
  app.get('/api/inventory/batches', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const canViewCost = Boolean(viewer && hasEffectiveCapability(viewer, 'view_cost_margin'));
    const { product_id } = req.query as any;
    const batches = db.getBatches(product_id);
    if (!canViewCost) {
      return res.json(
        batches.map(({ purchase_cost: _pc, ...rest }) => rest)
      );
    }
    res.json(batches);
  });

  app.get('/api/inventory/damaged-stock', (_req, res) => {
    res.json(db.getDamagedStock());
  });

  app.post('/api/inventory/opening-stock', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { product_id, warehouse_id, quantity, unit_cost, date } = req.body;
      db.setOpeningStock({
        product_id,
        warehouse_id: warehouse_id || 'wh_shop',
        quantity: Number(quantity),
        unit_cost: Number(unit_cost),
        date: date || new Date().toISOString().slice(0, 10),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/inventory/stock-checks', (_req, res) => {
    res.json(db.listStockChecks());
  });

  app.post('/api/inventory/stock-checks', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { warehouse_id, product_ids, notes } = req.body || {};
      const session = db.createStockCheckSession({
        warehouse_id,
        product_ids,
        notes,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.status(201).json(session);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/inventory/stock-checks/:id', (req, res) => {
    try {
      const { counts, notes } = req.body || {};
      const session = db.updateStockCheckSession(req.params.id, { counts, notes });
      res.json(session);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/inventory/stock-checks/:id/finalize', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const session = db.finalizeStockCheckSession(req.params.id, actor.id, actor.name);
      broadcastEvent('inventory_updated', { type: 'stock_check_finalized', check_id: session.id, warehouse_id: session.warehouse_id });
      res.json(session);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/inventory/stock-checks/:id/cancel', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const session = db.cancelStockCheckSession(req.params.id, actor.id, actor.name);
      res.json(session);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 5. Orders & Parsing
  app.post('/api/orders/parse-messenger', async (req, res) => {
    try {
      const { raw_text } = req.body;
      if (!raw_text || typeof raw_text !== 'string') {
        return res.status(400).json({ error: 'raw_text is required' });
      }
      const result = await parseMessengerOrder(raw_text);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/orders', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const canViewFinancials = Boolean(
      viewer && hasEffectiveCapability(viewer, 'view_order_financials')
    );
    const requestedPage = Number(req.query.page);
    const requestedPageSize = Number(req.query.page_size);
    const isPagedRequest = Number.isFinite(requestedPage) || Number.isFinite(requestedPageSize) || req.query.view === 'today' || req.query.view === 'pre_orders' || req.query.view === 'scheduled';
    const allOrders = Array.from(db.orders.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));

    if (!isPagedRequest) {
      res.json(allOrders.map((o) => sanitizeOrderForViewer(o, viewer)));
      return;
    }

    const page = Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1);
    const pageSize = Math.min(100000, Math.max(1, Number.isFinite(requestedPageSize) ? Math.floor(requestedPageSize) : 25));
    const status = String(req.query.status || '').trim().toLowerCase();
    const orderStatusFilter = String(req.query.order_status || '').trim().toLowerCase();
    const channel = String(req.query.channel || '').trim();
    const businessLocation = String(req.query.business_location || '').trim().toLowerCase();
    const customerQuery = String(req.query.customer || '').trim().toLowerCase();
    const createdByFilter = String(req.query.created_by || '').trim().toLowerCase();
    const customerProfileFilter = String(req.query.customer_profile || '').trim().toLowerCase();
    const orderType = String(req.query.order_type || '').trim();
    const fulfillmentMethod = String(req.query.fulfillment_method || '').trim();
    const courierProvider = String(req.query.courier_provider || '').trim().toLowerCase();
    const paymentStatusFilter = String(req.query.payment_status || '').trim().toLowerCase().replace(/_/g, ' ');
    const paymentMethodFilter = String(req.query.payment_method || '').trim().toLowerCase();
    const search = String(req.query.search || '').trim().toLowerCase();
    const sortByParam = String(req.query.sort_by || '').trim().toLowerCase();
    const sortDirParam = String(req.query.sort_dir || '').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';
    const todayView = req.query.view === 'today';
    const preOrdersView = req.query.view === 'pre_orders';
    const scheduledView = req.query.view === 'scheduled';
    const timingFilter = String(req.query.timing || '').trim();
    const dhakaDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const dateFrom = todayView ? dhakaDate : String(req.query.date_from || '').trim();
    const dateTo = todayView ? dhakaDate : String(req.query.date_to || '').trim();

    const returnsByOrderId = new Map<string, any[]>();
    for (const r of db.customerReturns.values()) {
      const list = returnsByOrderId.get(r.order_id) || [];
      list.push(r);
      returnsByOrderId.set(r.order_id, list);
    }

    const bookingsByOrderId = new Map<string, any>();
    for (const b of db.courierBookings.values()) {
      bookingsByOrderId.set(b.order_id, b);
    }

    const customersById = customerProfileFilter
      ? new Map(Array.from(db.customers.values()).map((c) => [c.id, c]))
      : null;
    const customersList = customerProfileFilter ? Array.from(db.customers.values()) : null;

    const baseFiltered = allOrders.filter(order => {
      if (channel) {
        const normalizedReq = normalizeOrderChannel(channel);
        const normalizedOrder = normalizeOrderChannel(order.channel);
        if (normalizedReq === 'walk-in') {
          if (normalizedOrder !== 'walk-in' && order.fulfillment_method !== 'n_a_walk_in') return false;
        } else if (normalizedOrder !== normalizedReq) {
          return false;
        }
      }
      if (businessLocation) {
        const isWalkIn = normalizeOrderChannel(order.channel) === 'walk-in' || order.fulfillment_method === 'n_a_walk_in';
        if (businessLocation === 'showroom' || businessLocation === 'showroom / retail') {
          if (!isWalkIn) return false;
        } else if (businessLocation === 'wh_main' || businessLocation === 'main warehouse') {
          if (order.fulfillment_warehouse_id !== 'wh_main') return false;
        } else if (businessLocation === 'online') {
          if (isWalkIn) return false;
        }
      }
      if (customerQuery) {
        const custMatchText = [order.customer_name, order.customer_phone, order.end_customer_name]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!custMatchText.includes(customerQuery)) return false;
      }
      if (createdByFilter) {
        const matchesId = String(order.created_by || '').toLowerCase() === createdByFilter;
        const matchesName = String(order.created_by_name || '').toLowerCase() === createdByFilter;
        if (!matchesId && !matchesName) return false;
      }
      if (orderStatusFilter) {
        if (orderStatusFilter === 'rto') {
          if (order.status !== 'rto' && order.status !== 'returned') return false;
        } else if (order.status !== orderStatusFilter) {
          return false;
        }
      }
      if (orderType && (order.order_type || 'direct_sale') !== orderType) return false;
      if (fulfillmentMethod) {
        if (fulfillmentMethod === 'steadfast') {
          if (order.channel === 'walk-in' || order.fulfillment_method === 'n_a_walk_in') return false;
          if (order.fulfillment_method && order.fulfillment_method !== 'steadfast') return false;
          if (order.order_type === 'merchant_fulfillment') return false;
        } else if (fulfillmentMethod === 'instant_delivery') {
          if (order.fulfillment_method !== 'instant_delivery') return false;
        } else {
          if (order.fulfillment_method !== fulfillmentMethod) return false;
        }
      }
      if (courierProvider) {
        const effectiveProvider = order.courier_provider || (order.fulfillment_method === 'steadfast' ? 'steadfast' : '');
        if (effectiveProvider !== courierProvider) return false;
      }
      if (paymentStatusFilter || paymentMethodFilter) {
        const paySummary = computeOrderPaymentSummary(order, returnsByOrderId.get(order.id) || []);
        if (paymentStatusFilter) {
          const normalizedPayStatus = paymentStatusFilter === 'partial' ? 'partially paid' : paymentStatusFilter;
          if (paySummary.paymentStatus.toLowerCase() !== normalizedPayStatus) return false;
        }
        if (paymentMethodFilter && paySummary.paymentMethod.toLowerCase() !== paymentMethodFilter) return false;
      }
      if (customerProfileFilter && customersById && customersList) {
        const phoneTail = String(order.customer_phone || '').replace(/\D/g, '').slice(-11);
        const cust =
          (order.customer_id && customersById.get(order.customer_id)) ||
          (phoneTail ? customersList.find((c) => c.phone.replace(/\D/g, '').slice(-11) === phoneTail) : undefined) || {
            id: order.customer_id,
            name: order.customer_name,
            phone: order.customer_phone,
          };
        const rfm = computeCustomerRfm(cust, allOrders);
        const matchesRel = rfm.reliability_status.toLowerCase() === customerProfileFilter;
        const matchesTier = rfm.relationship_tier.toLowerCase() === customerProfileFilter;
        if (!matchesRel && !matchesTier) return false;
      }

      // Filter by view/timing
      if (preOrdersView) {
        // Pre-orders view MUST exclude cancelled orders
        if (order.status === 'cancelled') return false;
        if (order.order_timing !== 'pre_order') return false;
      } else if (scheduledView) {
        // Scheduled orders view MUST exclude cancelled orders
        if (order.status === 'cancelled') return false;
        if (order.order_timing !== 'scheduled') return false;
      } else if (timingFilter) {
        if (order.status === 'cancelled') return false;
        const effectiveTiming = order.order_timing || 'today';
        if (effectiveTiming !== timingFilter) return false;
      }

      const createdAt = new Date(order.created_at);
      if (todayView) {
        // Today's operational queue MUST exclude cancelled orders
        if (order.status === 'cancelled') return false;

        // Pre-orders are explicitly awaiting arrival/approval and not in today's work queue
        if (order.order_timing === 'pre_order') return false;

        // Scheduled orders surface on their scheduled date
        if (order.order_timing === 'scheduled') {
          if (!order.scheduled_date || order.scheduled_date > dhakaDate) return false;
        } else {
          // Normal 'today' orders: created today, moved to today's queue, or active pending order for today
          const orderDate = order.created_at
            ? new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Dhaka',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              }).format(new Date(order.created_at))
            : '';
          const isCreatedToday = orderDate === dhakaDate;
          const isMovedToday = order.moved_to_today_at && order.moved_to_today_at.slice(0, 10) === dhakaDate;
          const isPendingTodayOrder =
            (order.order_timing === 'today' || !order.order_timing) &&
            ['pending', 'confirmed', 'packed'].includes(order.status);

          if (!isCreatedToday && !isMovedToday && !isPendingTodayOrder) return false;
        }
      } else if (!preOrdersView && !scheduledView) {
        if (dateFrom && createdAt < new Date(`${dateFrom}T00:00:00+06:00`)) return false;
        if (dateTo && createdAt > new Date(`${dateTo}T23:59:59.999+06:00`)) return false;
      }

      if (search) {
        const searchable = [
          order.invoice_number,
          order.customer_name,
          order.customer_phone,
          order.delivery_address_text,
          order.courier_tracking_code,
          order.courier_consignment_id,
          order.merchant_name,
          order.merchant_id,
          order.parcel_id,
          order.end_customer_name,
          order.created_by_name,
          ...order.items.flatMap(item => [item.product_name, item.sku]),
        ].filter(Boolean).join(' ').toLowerCase();
        if (!searchable.includes(search)) return false;
      }
      return true;
    });

    if (scheduledView && !sortByParam) {
      baseFiltered.sort((a, b) => (a.scheduled_date || '9999').localeCompare(b.scheduled_date || '9999'));
    } else if (sortByParam) {
      baseFiltered.sort((a, b) => {
        let cmp = 0;
        if (sortByParam === 'invoice') {
          const seqA = Number(String(a.invoice_number || '').split('-').pop());
          const seqB = Number(String(b.invoice_number || '').split('-').pop());
          if (Number.isFinite(seqA) && Number.isFinite(seqB)) {
            cmp = seqA - seqB;
          } else {
            cmp = String(a.invoice_number || '').localeCompare(String(b.invoice_number || ''));
          }
        } else if (sortByParam === 'paid') {
          const pa = computeOrderPaymentSummary(a, returnsByOrderId.get(a.id) || []).received;
          const pb = computeOrderPaymentSummary(b, returnsByOrderId.get(b.id) || []).received;
          cmp = pa - pb;
        } else if (sortByParam === 'cod') {
          const ba = bookingsByOrderId.get(a.id);
          const bb = bookingsByOrderId.get(b.id);
          const isCourierA =
            a.order_type === 'merchant_fulfillment' ||
            a.fulfillment_method === 'steadfast' ||
            Boolean(a.courier_booked || ba) ||
            Boolean(a.courier_provider && ['steadfast', 'pathao', 'carrybee'].includes(a.courier_provider));
          const isCourierB =
            b.order_type === 'merchant_fulfillment' ||
            b.fulfillment_method === 'steadfast' ||
            Boolean(b.courier_booked || bb) ||
            Boolean(b.courier_provider && ['steadfast', 'pathao', 'carrybee'].includes(b.courier_provider));
          const codA = isCourierA && a.status !== 'cancelled'
            ? Number(a.courier_cod_amount ?? ba?.cod_amount ?? computeOrderPaymentSummary(a, returnsByOrderId.get(a.id) || []).dueAmount)
            : 0;
          const codB = isCourierB && b.status !== 'cancelled'
            ? Number(b.courier_cod_amount ?? bb?.cod_amount ?? computeOrderPaymentSummary(b, returnsByOrderId.get(b.id) || []).dueAmount)
            : 0;
          cmp = codA - codB;
        } else {
          cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        }
        return sortDirParam === 'asc' ? cmp : -cmp;
      });
    }

    const filtered = baseFiltered.filter(order => {
      if (!status) return true;
      if (status === 'rto') return order.status === 'rto' || order.status === 'returned';
      return order.status === status;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const orders = filtered
      .slice((safePage - 1) * pageSize, safePage * pageSize)
      .map((o) => sanitizeOrderForViewer(o, viewer));
    const statusCounts = baseFiltered.reduce<Record<string, number>>((counts, order) => {
      counts[order.status] = (counts[order.status] || 0) + 1;
      return counts;
    }, {});

    let financialKpis: {
      revenue: number;
      cogs: number;
      courierActual: number;
      pendingCourierCount: number;
      adjustments: number;
      netProfit: number;
    } | undefined;

    if (canViewFinancials) {
      financialKpis = filtered.reduce(
        (acc, order) => {
          const booking = bookingsByOrderId.get(order.id);
          const settlementBatch = booking?.settlement_batch_id
            ? db.settlementBatches.get(booking.settlement_batch_id)
            : undefined;
          const orderReturns = returnsByOrderId.get(order.id) || [];
          const m = computeOrderFinancialMetrics(order, booking, orderReturns, settlementBatch);
          acc.revenue += m.product_sales + m.delivery_income + m.service_income;
          acc.cogs += m.product_cost_cogs;
          acc.courierActual += m.courier_fee_confirmed && m.actual_courier_charge !== null ? m.actual_courier_charge : 0;
          acc.pendingCourierCount += m.courier_fee_confirmed ? 0 : 1;
          acc.adjustments += m.adjustments_net;
          acc.netProfit += m.net_contribution_profit;
          return acc;
        },
        { revenue: 0, cogs: 0, courierActual: 0, pendingCourierCount: 0, adjustments: 0, netProfit: 0 }
      );
    }

    res.json({
      orders,
      total,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
      status_counts: statusCounts,
      ...(financialKpis ? { financial_kpis: financialKpis } : {}),
    });
  });

  // 5c. Messenger / New Order Drafts (must precede /api/orders/:id)
  app.get('/api/orders/messenger-drafts', (req, res) => {
    res.json(db.listMessengerDrafts());
  });

  app.get('/api/orders/messenger-drafts/:id', (req, res) => {
    const draft = db.getMessengerDraft(req.params.id);
    if (!draft) return res.status(404).json({ error: 'Draft not found' });
    res.json(draft);
  });

  app.post('/api/orders/messenger-drafts', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const draft = db.saveMessengerDraft({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('messenger_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/orders/messenger-drafts/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.deleteMessengerDraft(req.params.id, actor.id, actor.name);
      broadcastEvent('messenger_draft_updated', { id: req.params.id, deleted: true });
      res.json(result);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.get('/api/orders/:id', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const order = db.orders.get(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(sanitizeOrderForViewer(order, viewer));
  });

  app.post('/api/orders/check-duplicate', (req, res) => {
    try {
      const { customer_phone, items, parcel_id, exclude_order_id, window_hours } = req.body || {};
      const matches = db.findDuplicateOrders({
        customer_phone,
        items: Array.isArray(items) ? items : undefined,
        parcel_id,
        exclude_order_id,
        window_hours: window_hours !== undefined ? Number(window_hours) : undefined,
      });
      res.json({ matches });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/orders/create', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const order = db.createOrder({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('order_created', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/orders/:id/acknowledge-instant', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const order = db.acknowledgeInstantOrder(req.params.id, actor.id, actor.name);
      broadcastEvent('order_updated', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 5b. Walk-in POS Drafts, Stock Holds & Counter Verification
  app.get('/api/pos/drafts', (req, res) => {
    res.json(db.listWalkInDrafts());
  });

  app.get('/api/pos/drafts/:id', (req, res) => {
    const draft = db.getWalkInDraft(req.params.id);
    if (!draft) return res.status(404).json({ error: 'Draft not found' });
    res.json(draft);
  });

  app.post('/api/pos/drafts', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const draft = db.createWalkInDraft({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/send', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const draft = db.sendWalkInDraftToCounter(req.params.id, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/extend', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const draft = db.extendWalkInDraft(req.params.id, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/reopen', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const snapshot = db.reopenWalkInDraft(req.params.id, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', { id: req.params.id, status: 'cancelled' });
      res.json(snapshot);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/cancel', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const draft = db.cancelWalkInDraft(req.params.id, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/counter/scan', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.counterScanWalkInDraft(req.params.id, req.body || {}, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', result.draft);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/counter/remove-line', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { product_id, reason } = req.body || {};
      const draft = db.counterRemoveWalkInDraftLine(req.params.id, String(product_id || ''), reason, actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/counter/mismatch-add', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { mismatch_id } = req.body || {};
      const draft = db.counterAddWalkInDraftMismatch(req.params.id, String(mismatch_id || ''), actor.id, actor.name);
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/counter/mismatch-dismiss', (req, res) => {
    try {
      const { mismatch_id } = req.body || {};
      const draft = db.counterDismissWalkInDraftMismatch(req.params.id, String(mismatch_id || ''));
      broadcastEvent('walkin_draft_updated', draft);
      res.json(draft);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/pos/drafts/:id/complete', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.completeWalkInDraft(req.params.id, {
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_created', result.order);
      broadcastEvent('walkin_draft_updated', result.draft);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Edit Order (Section 35.1c)
  app.put('/api/orders/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const order = db.editOrder({
        ...req.body,
        order_id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_updated', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Move a Pre-Order or Scheduled Order into Today's Orders Queue
  app.post('/api/orders/:id/move-to-today', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const order = db.movePreOrderToToday(req.params.id, actor.id, actor.name);
      broadcastEvent('order_updated', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Bulk move Pre-Orders into Today's Orders Queue
  app.post('/api/orders/bulk-move-to-today', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { order_ids } = req.body;
      if (!Array.isArray(order_ids) || order_ids.length === 0) {
        return res.status(400).json({ error: 'order_ids array required' });
      }
      const result = db.bulkMovePreOrdersToToday(order_ids, actor.id, actor.name);
      broadcastEvent('orders_bulk_updated', { ids: order_ids });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Scoped Retail & Wholesale Price Resolution for POS / Messenger Order Entry (never exposes avg_cost or margins)
  app.post('/api/orders/resolve-prices', (req, res) => {
    try {
      const requestedIds: string[] | null = Array.isArray(req.body?.product_ids)
        ? req.body.product_ids.map((v: any) => String(v))
        : null;
      const prices: Record<
        string,
        {
          selling_price: number;
          wholesale_price: number;
          wholesale_type: 'same_as_retail' | 'separate';
          effective_wholesale_price: number;
        }
      > = {};
      db.products.forEach((p) => {
        if (requestedIds && !requestedIds.includes(p.id)) return;
        const retail = Number(p.selling_price || 0);
        const wType: 'same_as_retail' | 'separate' =
          p.wholesale_type === 'separate' ||
          (p.wholesale_type !== 'same_as_retail' && Number(p.wholesale_price || 0) > 0 && Number(p.wholesale_price) !== retail)
            ? 'separate'
            : 'same_as_retail';
        const storedWholesale = Number(p.wholesale_price || 0);
        const effectiveWholesale = wType === 'separate' && storedWholesale > 0 ? storedWholesale : retail;
        prices[p.id] = {
          selling_price: retail,
          wholesale_price: storedWholesale,
          wholesale_type: wType,
          effective_wholesale_price: effectiveWholesale,
        };
      });
      res.json({ prices });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Record Direct Customer Payment against an Order (Section 15.0 & 15.5)
  app.post('/api/orders/:id/payments', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { amount, method, payment_account_id, transaction_ref, notes } = req.body;
      const order = db.recordOrderPayment({
        order_id: req.params.id,
        amount: Number(amount),
        method,
        payment_account_id,
        transaction_ref,
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });
      broadcastEvent('order_updated', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Mark non-courier / in-house / self-pickup / instant order as delivered
  app.post('/api/orders/:id/deliver', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { collect_amount, payment_method, payment_account_id, transaction_ref, notes } = req.body || {};
      const order = db.markOrderDelivered({
        order_id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
        collect_amount: collect_amount !== undefined && collect_amount !== '' ? Number(collect_amount) : undefined,
        payment_method,
        payment_account_id,
        transaction_ref,
        notes,
      });
      broadcastEvent('order_delivered', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Audited Owner-Only Order Financial Adjustment
  app.post('/api/orders/:id/financial-adjustments', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { adjustment_type, direction, amount, offset_account_id, reason } = req.body || {};
      const result = db.createOrderFinancialAdjustment({
        order_id: req.params.id,
        adjustment_type: adjustment_type || 'other_adjustment',
        direction: direction === 'increase_profit' ? 'increase_profit' : 'decrease_profit',
        amount: Number(amount),
        offset_account_id,
        reason: String(reason || ''),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_updated', result.order);
      res.json({
        adjustment: result.adjustment,
        journal_entry: result.journal_entry,
        order: sanitizeOrderForViewer(result.order, actor.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/orders/:id/cancel', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const reason = String(req.body.reason || '').trim();
      if (!reason) return res.status(400).json({ error: 'A cancellation reason is required.' });
      const reasonCategories = [
        'Customer changed their mind',
        'Product out of stock',
        'Duplicate order',
        'Wrong item/details entered',
        'Customer unreachable / no response',
        'Price/payment disagreement',
        'Suspected fake/fraudulent order',
      ];
      const isOtherReason = reason.startsWith('Other (please specify):');
      if (!reasonCategories.includes(reason) && !isOtherReason) {
        return res.status(400).json({ error: 'Select a valid cancellation reason category.' });
      }
      if (isOtherReason && reason.slice('Other (please specify):'.length).trim().length === 0) {
        return res.status(400).json({ error: 'Details are required for an Other cancellation reason.' });
      }
      const refundAccountId = req.body.refund_account_id ? String(req.body.refund_account_id) : undefined;
      const order = db.cancelOrder(req.params.id, reason, actor.id, actor.name, refundAccountId);
      broadcastEvent('order_cancelled', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Delete Order
  app.delete('/api/orders/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      db.deleteOrder(req.params.id, actor.id, actor.name);
      broadcastEvent('order_deleted', { id: req.params.id });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Bulk Delete Orders
  app.post('/api/orders/bulk-delete', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { order_ids } = req.body;
      if (!Array.isArray(order_ids) || order_ids.length === 0) {
        return res.status(400).json({ error: 'order_ids array required' });
      }
      for (const id of order_ids) {
        db.deleteOrder(id, actor.id, actor.name);
      }
      broadcastEvent('orders_bulk_deleted', { ids: order_ids });
      res.json({ success: true, count: order_ids.length });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Packing & Physical Stock Deduction (Section 8, 10, 40.2)
  app.post('/api/orders/:id/pack', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { package_weight_grams, box_size, qa_notes, scanned_packaging_barcodes } = req.body;
      const order = db.packOrder({
        order_id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
        package_weight_grams: package_weight_grams ? Number(package_weight_grams) : undefined,
        box_size,
        qa_notes,
        scanned_packaging_barcodes: Array.isArray(scanned_packaging_barcodes) ? scanned_packaging_barcodes : undefined,
      });
      broadcastEvent('order_packed', order);
      res.json(sanitizeOrderForViewer(order, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Book with Steadfast Courier (Section 12, 12.1, 40.2) \u2014 booking step only.
  // This is NOT dispatch: it calls Steadfast's create_order, records the real
  // consignment/tracking on the order, and leaves the order status unchanged
  // ('confirmed' or 'packed') so the Merchant stays on the Today's work queue.
  // Confirmed orders can be booked BEFORE packing \u2014 the required thermal-label
  // print, verification and packing happen after the consignment is received.
  app.post('/api/orders/:id/book-courier', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { note, package_weight_grams, provider: requestedProvider } = req.body || {};
      const order = db.orders.get(req.params.id);
      if (!order) {
        return res.status(404).json({ error: 'Order not found' });
      }

      if (order.status !== 'confirmed' && order.status !== 'packed') {
        return res.status(400).json({
          error: `Order ${order.invoice_number} must be Confirmed or Packed before booking with a courier (current status: ${order.status}).`,
        });
      }
      if (order.fulfillment_method !== 'steadfast') {
        if (req.body?.force_steadfast || !order.fulfillment_method || (order.fulfillment_method as string) === 'steadfast_courier') {
          order.fulfillment_method = 'steadfast';
          order.updated_at = new Date().toISOString();
        } else {
          return res.status(400).json({ error: 'Only external courier orders can use courier booking.' });
        }
      }

      const provider = String(requestedProvider || order.courier_provider || 'steadfast').toLowerCase().trim() as CourierProviderId;
      if (provider !== 'steadfast' && provider !== 'pathao' && provider !== 'carrybee') {
        return res.status(400).json({ error: `Unsupported courier provider "${requestedProvider}". Supported couriers are Steadfast, Pathao, and CarryBee.` });
      }

      // Idempotency (Section 32.3/35.6): if already booked, return existing booking WITHOUT duplicate create_order call
      if (order.courier_booked && order.courier_consignment_id) {
        return res.json(sanitizeOrderForViewer(order, actor.user));
      }

      let bookingResult;
      if (req.body?.tracking_code && req.body?.consignment_id) {
        bookingResult = {
          consignment_id: req.body.consignment_id,
          tracking_code: req.body.tracking_code,
          actual_charge: req.body.actual_charge,
          customer_delivery_charge: req.body.customer_delivery_charge,
          merchant_payout: req.body.merchant_payout,
          status: req.body.carrier_status || 'in_review',
        };
      } else {
        const adapter = getCourierAdapter(provider);
        if (!adapter.isEnabled()) {
          throw new CourierProviderNotConfiguredError(
            provider,
            `${adapter.name} is currently disabled (Coming Soon). Steadfast is the active courier provider.`
          );
        }
        bookingResult = await adapter.createConsignment(order, {
          note: note || order.notes || order.qa_notes,
          weightGrams: package_weight_grams || order.package_weight_grams,
          checkExistingRemote: Boolean(req.body?.check_existing_remote),
        });
      }

      const updatedOrder = db.recordCourierBooking({
        order_id: order.id,
        provider,
        consignment_id: bookingResult.consignment_id,
        tracking_code: bookingResult.tracking_code,
        actual_charge: bookingResult.actual_charge ?? undefined,
        customer_delivery_charge: bookingResult.customer_delivery_charge,
        merchant_payout: bookingResult.merchant_payout,
        carrier_status: bookingResult.status,
        manual: Boolean(req.body?.tracking_code && req.body?.consignment_id),
        actor_id: actor.id,
        actor_name: actor.name,
      });

      const booking = db.courierBookings.get(`BK-${order.id}`);
      broadcastEvent('order_booked', updatedOrder);
      if (booking) {
        broadcastEvent('courier_status_updated', booking);
      }

      res.json(sanitizeOrderForViewer(updatedOrder, actor.user));
    } catch (err: any) {
      console.error('[Courier Booking Error]', err.message);
      if (err instanceof CourierProviderNotConfiguredError) {
        return res.status(400).json({
          error: err.message,
          code: 'PROVIDER_NOT_CONFIGURED',
          provider: err.provider,
          requires_manual_portal: true,
        });
      }
      if (err instanceof CourierApiUnavailableError) {
        try {
          const actor = getAuthenticatedActor(req);
          const entry = db.enqueueCourierRetry(req.params.id, err.message, actor.id, actor.name);
          const updated = db.orders.get(req.params.id);
          if (updated) broadcastEvent('order_updated', updated);
          return res.status(503).json({
            error: err.message,
            retry_queued: true,
            order: updated ? sanitizeOrderForViewer(updated, actor.user) : undefined,
            retry_entry: entry,
          });
        } catch {
          // ignore secondary lookup failures
        }
      }
      res.status(400).json({ error: err.message || 'Courier booking failed' });
    }
  });

  app.post('/api/orders/bulk-book-courier', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { order_ids, provider: requestedProvider, note } = req.body || {};
      if (!Array.isArray(order_ids) || order_ids.length === 0) {
        return res.status(400).json({ error: 'order_ids array is required' });
      }
      const provider = String(requestedProvider || 'steadfast').toLowerCase().trim() as CourierProviderId;
      if (provider !== 'steadfast') {
        return res.status(400).json({
          error: `Bulk API booking is only supported for Steadfast Courier (requested "${provider}").`,
        });
      }

      const eligibleOrders: Order[] = [];
      const results: any[] = [];

      for (const id of order_ids) {
        const order = db.orders.get(String(id));
        if (!order) {
          results.push({ order_id: id, invoice: String(id), status: 'error', error: 'Order not found' });
          continue;
        }
        if (order.courier_booked && order.courier_consignment_id) {
          results.push({
            order_id: order.id,
            invoice: order.invoice_number,
            status: 'already_booked',
            consignment_id: order.courier_consignment_id,
            tracking_code: order.courier_tracking_code,
          });
          continue;
        }
        if (order.status !== 'confirmed' && order.status !== 'packed') {
          results.push({
            order_id: order.id,
            invoice: order.invoice_number,
            status: 'error',
            error: `Order status "${order.status}" cannot be booked`,
          });
          continue;
        }
        if (order.fulfillment_method !== 'steadfast') {
          if (!order.fulfillment_method || (order.fulfillment_method as string) === 'steadfast_courier') {
            order.fulfillment_method = 'steadfast';
          } else {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'error',
              error: `Fulfillment "${order.fulfillment_method}" is not external courier`,
            });
            continue;
          }
        }
        eligibleOrders.push(order);
      }

      const bulkResults = await courierService.createBulkConsignments(eligibleOrders, {
        note: note ? String(note) : undefined,
        checkExistingRemote: true,
      });

      const updatedOrders: any[] = [];
      for (const item of bulkResults) {
        if (item.status === 'success' && item.consignment_id) {
          try {
            const updatedOrder = db.recordCourierBooking({
              order_id: item.order_id,
              provider: 'steadfast',
              consignment_id: item.consignment_id,
              tracking_code: item.tracking_code || String(item.consignment_id),
              actual_charge: item.actual_charge ?? undefined,
              customer_delivery_charge: item.customer_delivery_charge,
              merchant_payout: item.merchant_payout,
              carrier_status: item.carrier_status || 'in_review',
              actor_id: actor.id,
              actor_name: actor.name,
            });
            broadcastEvent('order_booked', updatedOrder);
            const booking = db.courierBookings.get(`BK-${updatedOrder.id}`);
            if (booking) broadcastEvent('courier_status_updated', booking);
            updatedOrders.push(sanitizeOrderForViewer(updatedOrder, actor.user));
          } catch (saveErr: any) {
            results.push({
              order_id: item.order_id,
              invoice: item.invoice,
              status: 'error',
              error: saveErr?.message || 'Failed saving consignment locally',
            });
            continue;
          }
        } else if (item.status === 'error' && item.retryable) {
          try {
            db.enqueueCourierRetry(item.order_id, item.error || 'Bulk booking failed', actor.id, actor.name);
          } catch {
            // ignore
          }
        }
        results.push(item);
      }

      res.json({
        total_requested: order_ids.length,
        booked_count: results.filter((r) => r.status === 'success').length,
        already_booked_count: results.filter((r) => r.status === 'already_booked').length,
        failed_count: results.filter((r) => r.status === 'error').length,
        results,
        orders: updatedOrders,
      });
    } catch (err: any) {
      if (err instanceof CourierProviderNotConfiguredError) {
        return res.status(400).json({
          error: err.message,
          code: 'PROVIDER_NOT_CONFIGURED',
          provider: err.provider,
        });
      }
      res.status(400).json({ error: err.message || 'Bulk courier booking failed' });
    }
  });

  app.get('/api/courier/retry-queue', (_req, res) => {
    res.json(db.listCourierRetryQueue());
  });

  app.post('/api/orders/:id/retry-courier', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const order = db.orders.get(req.params.id);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (order.courier_booked && order.courier_consignment_id) {
        return res.json(sanitizeOrderForViewer(order, actor.user));
      }

      const provider = (order.courier_provider || 'steadfast') as CourierProviderId;
      const adapter = getCourierAdapter(provider);
      if (!adapter.isEnabled()) {
        throw new CourierProviderNotConfiguredError(
          provider,
          `${adapter.name} is currently disabled (Coming Soon). Steadfast is the active courier provider.`
        );
      }
      const bookingResult = await adapter.createConsignment(order, {
        note: order.notes || order.qa_notes,
        weightGrams: order.package_weight_grams,
        checkExistingRemote: true,
      });

      const updatedOrder = db.recordCourierBooking({
        order_id: order.id,
        provider,
        consignment_id: bookingResult.consignment_id,
        tracking_code: bookingResult.tracking_code,
        actual_charge: bookingResult.actual_charge ?? undefined,
        customer_delivery_charge: bookingResult.customer_delivery_charge,
        merchant_payout: bookingResult.merchant_payout,
        carrier_status: bookingResult.status,
        actor_id: actor.id,
        actor_name: actor.name,
      });

      broadcastEvent('order_booked', updatedOrder);
      res.json(sanitizeOrderForViewer(updatedOrder, actor.user));
    } catch (err: any) {
      if (err instanceof CourierProviderNotConfiguredError) {
        return res.status(400).json({
          error: err.message,
          code: 'PROVIDER_NOT_CONFIGURED',
          provider: err.provider,
          requires_manual_portal: true,
        });
      }
      if (err instanceof CourierApiUnavailableError) {
        try {
          const actor = getAuthenticatedActor(req);
          const entry = db.enqueueCourierRetry(req.params.id, err.message, actor.id, actor.name);
          const updated = db.orders.get(req.params.id);
          if (updated) broadcastEvent('order_updated', updated);
          return res.status(503).json({
            error: err.message,
            retry_queued: true,
            order: updated ? sanitizeOrderForViewer(updated, actor.user) : undefined,
            retry_entry: entry,
          });
        } catch {
          // ignore secondary error
        }
      }
      res.status(400).json({ error: err.message || 'Courier retry failed' });
    }
  });

  app.post('/api/courier/retry-all', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const queued = db.listCourierRetryQueue();
      let succeeded = 0;
      let failed = 0;
      const errors: string[] = [];

      for (const entry of queued) {
        const order = db.orders.get(entry.order_id);
        if (!order || order.courier_booked || (order.status !== 'confirmed' && order.status !== 'packed')) {
          continue;
        }
        try {
          const provider = (order.courier_provider || 'steadfast') as CourierProviderId;
          const adapter = getCourierAdapter(provider);
          if (!adapter.isEnabled()) {
            throw new CourierProviderNotConfiguredError(provider, `${adapter.name} is disabled`);
          }
          const bookingResult = await adapter.createConsignment(order, {
            note: order.notes || order.qa_notes,
            weightGrams: order.package_weight_grams,
            checkExistingRemote: true,
          });
          const updated = db.recordCourierBooking({
            order_id: order.id,
            provider,
            consignment_id: bookingResult.consignment_id,
            tracking_code: bookingResult.tracking_code,
            actual_charge: bookingResult.actual_charge ?? undefined,
            customer_delivery_charge: bookingResult.customer_delivery_charge,
            merchant_payout: bookingResult.merchant_payout,
            carrier_status: bookingResult.status,
            actor_id: actor.id,
            actor_name: actor.name,
          });
          broadcastEvent('order_booked', updated);
          succeeded += 1;
        } catch (err: any) {
          if (err?.retryable !== false) {
            db.enqueueCourierRetry(order.id, err?.message || 'Retry failed', actor.id, actor.name);
          }
          failed += 1;
          errors.push(`${order.invoice_number}: ${err?.message || 'failed'}`);
        }
      }

      res.json({ succeeded, failed, errors, queue: db.listCourierRetryQueue() });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/orders/:id/manual-courier', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { provider, consignment_id, tracking_code, actual_charge, notes } = req.body || {};
      const updated = db.recordManualCourierBooking({
        order_id: req.params.id,
        provider,
        consignment_id: String(consignment_id || ''),
        tracking_code: String(tracking_code || ''),
        actual_charge: actual_charge !== undefined && actual_charge !== '' ? Number(actual_charge) : undefined,
        notes: notes ? String(notes) : undefined,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      const booking = db.courierBookings.get(`BK-${updated.id}`);
      broadcastEvent('order_booked', updated);
      if (booking) broadcastEvent('courier_status_updated', booking);
      res.json(sanitizeOrderForViewer(updated, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Physical step 1: record that the 4x6 thermal courier label was printed & attached
  app.post('/api/orders/:id/label-printed', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const updatedOrder = db.recordLabelPrinted({
        order_id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_label_printed', updatedOrder);
      res.json(sanitizeOrderForViewer(updatedOrder, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Physical step 2: verify the tracking/consignment barcode scanned from the
  // printed label belongs to this exact order (Section 9/11). A wrong barcode
  // is rejected and the order remains in Packing.
  app.post('/api/orders/:id/verify-tracking', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { scanned_barcode } = req.body;
      if (!scanned_barcode) {
        return res.status(400).json({ error: 'No tracking barcode was scanned.' });
      }
      const updatedOrder = db.verifyTrackingBarcode({
        order_id: req.params.id,
        scanned_barcode: String(scanned_barcode),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_tracking_verified', updatedOrder);
      res.json(sanitizeOrderForViewer(updatedOrder, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Final physical step: Dispatch. Requires booking + label printed
  // + tracking verified. Only here does the order leave the Packing queue.
  app.post('/api/orders/:id/dispatch', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const updatedOrder = db.recordDispatch({
        order_id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('order_dispatched', updatedOrder);
      res.json(sanitizeOrderForViewer(updatedOrder, actor.user));
    } catch (err: any) {
      console.error('[Courier Dispatch Error]', err.message);
      res.status(400).json({ error: err.message || 'Dispatch failed' });
    }
  });

  // Courier & Multi-Courier Reconciliation API (Section 12.1, 15.2, 40.2)
  app.get('/api/courier/providers', (_req, res) => {
    res.json(db.listCourierProviders());
  });

  app.put('/api/courier/providers/:id/toggle', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const providerId = String(req.params.id).toLowerCase().trim() as CourierProviderId;
      const enabled = Boolean(req.body?.enabled);
      const providers = db.setCourierProviderEnabled(providerId, enabled, actor.id, actor.name);
      broadcastEvent('courier_config_updated', db.getCourierApiConfig());
      res.json({ providers, config: db.getCourierApiConfig() });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/courier/pricing-agreements', (req, res) => {
    try {
      const provider = req.query.provider ? (String(req.query.provider) as CourierProviderId) : undefined;
      res.json(db.getCourierPricingAgreements(provider));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/pricing-agreements', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const agreement = db.createCourierPricingAgreement({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('courier_pricing_updated', agreement);
      res.status(201).json(agreement);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/courier/pricing-agreements/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const agreement = db.updateCourierPricingAgreement(req.params.id, req.body || {}, actor.id, actor.name);
      broadcastEvent('courier_pricing_updated', agreement);
      res.json(agreement);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/courier/bookings', (req, res) => {
    res.json(Array.from(db.courierBookings.values()).sort((a, b) => b.booked_at.localeCompare(a.booked_at)));
  });

  app.get('/api/courier/bookings/:id', (req, res) => {
    const booking = db.courierBookings.get(req.params.id);
    if (!booking) return res.status(404).json({ error: 'Courier booking not found' });
    res.json(booking);
  });

  app.post('/api/courier/calculate-charge', (req, res) => {
    try {
      const { address, weight_grams, provider, cod_amount, is_rto, as_of_date } = req.body || {};
      const breakdown = db.calculateCourierChargeBreakdown({
        provider: provider as CourierProviderId | undefined,
        address: address || '',
        weight_grams: weight_grams ? Number(weight_grams) : undefined,
        cod_amount: cod_amount !== undefined ? Number(cod_amount) : undefined,
        is_rto: Boolean(is_rto),
        as_of_date: as_of_date ? String(as_of_date) : undefined,
      });
      res.json({
        zone: breakdown.zone,
        actualFee: breakdown.estimated_total,
        breakdown,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/sync-status', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { booking_id, new_status, actual_charge_override, notes } = req.body;
      const booking = db.syncCourierStatus({
        booking_id,
        new_status,
        actual_charge_override: actual_charge_override !== undefined ? Number(actual_charge_override) : undefined,
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });
      broadcastEvent('courier_status_updated', booking);
      res.json(booking);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/reconcile-payout', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { booking_id, actual_payout, payment_account_id, notes } = req.body;
      const booking = db.reconcileCourierPayout({
        booking_id,
        actual_payout: actual_payout !== undefined ? Number(actual_payout) : undefined,
        payment_account_id: payment_account_id || 'acc_bank',
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });
      broadcastEvent('courier_payout_reconciled', booking);
      res.json(booking);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Manual Courier Charge Fallback & Correction (Section 12, 15.2)
  app.post('/api/courier/bookings/:id/update-actual-charge', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { actual_charge, notes } = req.body;
      if (actual_charge === undefined || actual_charge === null || isNaN(Number(actual_charge))) {
        return res.status(400).json({ error: 'Valid actual_charge is required' });
      }

      const booking = db.updateCourierActualChargeManual({
        booking_id: req.params.id,
        actual_charge: Number(actual_charge),
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });

      broadcastEvent('courier_status_updated', booking);
      res.json(booking);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Resolve API vs Manual Conflict
  app.post('/api/courier/bookings/:id/resolve-conflict', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { resolution, notes } = req.body;
      if (resolution !== 'accept_api' && resolution !== 'keep_manual') {
        return res.status(400).json({ error: 'Invalid resolution choice. Must be "accept_api" or "keep_manual".' });
      }

      const booking = db.resolveCourierChargeConflict({
        booking_id: req.params.id,
        resolution,
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });

      broadcastEvent('courier_status_updated', booking);
      res.json(booking);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --- COURIER SETTLEMENT & RECONCILIATION BATCHES (Section 12.1, 15.2, 15.6) ---
  app.get('/api/courier/settlement-batches', (req, res) => {
    try {
      const batches = db.getSettlementBatches();
      res.json(batches);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/courier/settlement-batches/:id', (req, res) => {
    try {
      const batch = db.getSettlementBatch(req.params.id);
      res.json(batch);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/courier/settlement-batches', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { date_from, date_to, carrier, booking_ids, deposit_account_id, deposit_reference, actual_bank_payout, discrepancy_notes, notes, item_overrides } = req.body;
      const batch = db.createSettlementBatch({
        date_from,
        date_to,
        carrier,
        booking_ids,
        deposit_account_id,
        deposit_reference,
        actual_bank_payout,
        discrepancy_notes,
        notes,
        item_overrides,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('settlement_batch_created', batch);
      res.json(batch);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/courier/settlement-batches/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { deposit_account_id, deposit_reference, actual_bank_payout, discrepancy_notes, notes, items } = req.body;
      const batch = db.updateSettlementBatch(req.params.id, {
        deposit_account_id,
        deposit_reference,
        actual_bank_payout,
        discrepancy_notes,
        notes,
        items,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('settlement_batch_updated', batch);
      res.json(batch);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/settlement-batches/:id/post', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { deposit_account_id, deposit_reference, actual_bank_payout, discrepancy_notes, confirm_discrepancy } = req.body;
      const batch = db.postSettlementBatch(req.params.id, {
        deposit_account_id,
        deposit_reference,
        actual_bank_payout,
        discrepancy_notes,
        confirm_discrepancy,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('settlement_batch_posted', batch);
      res.json(batch);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/courier/settlement-batches/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      db.deleteSettlementBatch(req.params.id, actor.id, actor.name);
      broadcastEvent('settlement_batch_deleted', { id: req.params.id });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Accounting & finance routes are enforced via central capability rules in ROUTE_PERMISSION_MAP

  app.get('/api/accounting/reconciliation', (req, res) => {
    const summary = db.getReconciliationSummary();
    const bookings = Array.from(db.courierBookings.values()).sort((a, b) => b.booked_at.localeCompare(a.booked_at));

    // Bank and MFS financial accounts
    const targetAccountIds = ['acc_bank', 'acc_bank_personal', 'acc_bkash', 'acc_nagad', 'acc_cash'];
    const bankAccounts = targetAccountIds.map(id => db.accounts.get(id)).filter(Boolean);

    // Extract relevant journal transactions
    const bankTxns: any[] = [];
    const mfsTxns: any[] = [];

    db.journalEntries.forEach(entry => {
      entry.lines.forEach((line, idx) => {
        if (line.account_id === 'acc_bank' || line.account_id === 'acc_bank_personal') {
          bankTxns.push({
            id: `${entry.id}-${idx}`,
            journal_id: entry.id,
            entry_number: entry.entry_number,
            date: entry.date,
            description: entry.description || line.line_desc,
            account_id: line.account_id,
            debit: line.debit,
            credit: line.credit,
            reference_id: entry.reference_id,
          });
        } else if (line.account_id === 'acc_bkash' || line.account_id === 'acc_nagad') {
          mfsTxns.push({
            id: `${entry.id}-${idx}`,
            journal_id: entry.id,
            entry_number: entry.entry_number,
            date: entry.date,
            description: entry.description || line.line_desc,
            account_id: line.account_id,
            debit: line.debit,
            credit: line.credit,
            reference_id: entry.reference_id,
          });
        }
      });
    });

    res.json({
      summary,
      bookings,
      bank_accounts: bankAccounts,
      bank_transactions: bankTxns.sort((a, b) => b.date.localeCompare(a.date)),
      mfs_transactions: mfsTxns.sort((a, b) => b.date.localeCompare(a.date)),
    });
  });

  app.post('/api/accounting/reconcile-bank', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { account_id, statement_date, statement_balance, bank_charges, notes } = req.body;
      const acc = db.resolveChartAccount(account_id || 'acc_bank');
      if (!acc) return res.status(404).json({ error: 'Bank account not found' });
      const feeAccId = db.accounts.has('acc_bank_charges') ? 'acc_bank_charges' : 'acc_office_exp';

      if (bank_charges && Number(bank_charges) > 0) {
        const fee = Number(bank_charges);
        db.postJournal(
          statement_date || new Date().toISOString().slice(0, 10),
          'bank_fee',
          acc.id,
          notes || `Bank Service & Maintenance Fee (${acc.name})`,
          [
            { account_id: feeAccId, debit: fee, credit: 0, line_desc: `Bank service charges` },
            { account_id: acc.id, debit: 0, credit: fee, line_desc: `Bank fee deduction` },
          ],
          actor.name,
          'Bank Reconciliation',
          'expense'
        );
      }

      db.logAudit(
        actor.id,
        actor.name,
        'BANK_RECONCILE',
        'bank_reconciliation',
        acc.id,
        { statement_date, statement_balance, bank_charges, notes }
      );

      res.json({
        success: true,
        message: `${acc.name} successfully reconciled as of ${statement_date || 'today'}.`,
        updated_balance: acc.balance,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Bank reconciliation failed' });
    }
  });

  app.post('/api/accounting/reconcile-mfs', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { account_id, statement_date, statement_balance, cashout_fees, notes } = req.body;
      const acc = db.resolveChartAccount(account_id || 'acc_bkash');
      if (!acc) return res.status(404).json({ error: 'MFS account not found' });
      const feeAccId = db.accounts.has('acc_bank_charges') ? 'acc_bank_charges' : 'acc_office_exp';

      if (cashout_fees && Number(cashout_fees) > 0) {
        const fee = Number(cashout_fees);
        db.postJournal(
          statement_date || new Date().toISOString().slice(0, 10),
          'mfs_fee',
          acc.id,
          notes || `MFS Merchant Cashout & Gateway Charges (${acc.name})`,
          [
            { account_id: feeAccId, debit: fee, credit: 0, line_desc: `MFS transaction charges` },
            { account_id: acc.id, debit: 0, credit: fee, line_desc: `MFS wallet fee deduction` },
          ],
          actor.name,
          'MFS Reconciliation',
          'expense'
        );
      }

      db.logAudit(
        actor.id,
        actor.name,
        'MFS_RECONCILE',
        'mfs_reconciliation',
        acc.id,
        { statement_date, statement_balance, cashout_fees, notes }
      );

      res.json({
        success: true,
        message: `${acc.name} successfully reconciled as of ${statement_date || 'today'}.`,
        updated_balance: acc.balance,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'MFS reconciliation failed' });
    }
  });

  // --- Phase 4: Steadfast Courier Webhooks & Automated API Sync (Section 11, 12, 40.4) ---

  // Inbound Webhook Listener for Steadfast Courier Gateway (Supports Authorization: Bearer <token> & x-steadfast-secret)
  app.post('/api/webhooks/steadfast', (req, res) => {
    try {
      const rawAuth = String(req.headers['authorization'] || '').trim();
      const rawCustom = String(req.headers['x-steadfast-secret'] || '').trim();
      const bearerToken = rawAuth.replace(/^Bearer\s+/i, '').trim();
      const configured = db.getCourierPlaintextSecret('webhook_secret').trim();
      const thirdPartyEnabled = db.courierApiConfig.webhook_enabled !== false;

      if (!thirdPartyEnabled) {
        return res.status(403).json({ error: 'Webhook processing is disabled.' });
      }
      if (!configured) {
        return res.status(401).json({
          error: 'Webhook secret not configured. Set the Steadfast webhook Bearer token in Courier Settings before enabling inbound webhooks.',
        });
      }

      const isAuthorized =
        (rawCustom && timingSafeEqual(rawCustom, configured)) ||
        (rawAuth && timingSafeEqual(rawAuth, configured)) ||
        (bearerToken && timingSafeEqual(bearerToken, configured));

      if (!isAuthorized) {
        return res.status(401).json({ error: 'Invalid webhook signature/Bearer token. Request rejected.' });
      }

      const result = db.processSteadfastWebhook(req.body, bearerToken || rawCustom);

      if (result.booking && !result.duplicate) {
        broadcastEvent('courier_status_updated', result.booking);
      }
      if (!result.duplicate) {
        broadcastEvent('webhook_received', result.log);
      }

      res.status(200).json({
        status: 'success',
        duplicate: Boolean(result.duplicate),
        message: result.log.processing_notes,
        log_id: result.log.id,
      });
    } catch (err: any) {
      console.error('Steadfast Webhook Error:', err);
      res.status(400).json({ error: err.message });
    }
  });

  // Courier Webhook Logs
  app.get('/api/courier/webhooks/logs', (_req, res) => {
    res.json(db.courierWebhookLogs);
  });

  // Webhook Simulator Test Endpoint
  app.post('/api/courier/webhooks/simulate', (req, res) => {
    try {
      const result = db.simulateSteadfastWebhook(req.body);
      if (result.booking && !result.duplicate) {
        broadcastEvent('courier_status_updated', result.booking);
      }
      if (!result.duplicate) {
        broadcastEvent('webhook_received', result.log);
      }
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Steadfast Health & Balance Endpoint
  app.get('/api/courier/health', async (req, res) => {
    try {
      const refreshBalance = req.query.refresh_balance === '1' || req.query.refresh_balance === 'true';
      if (refreshBalance && courierService.getConfig().isLive && courierService.isConfigured()) {
        try {
          await courierService.getBalance();
        } catch {
          // health snapshot includes last_error cleanly
        }
      }
      res.json(courierService.getHealthSnapshot());
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Aggregated Courier Overview Analytics (cached backend aggregation)
  app.get('/api/courier/analytics', (req, res) => {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;
      const provider = typeof req.query.provider === 'string' ? req.query.provider : 'all';
      res.json(db.getCourierAnalytics({ range, from, to, provider }));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Single Shipment Live Tracking Refresh (respects TTL cache unless force=true)
  app.post('/api/courier/bookings/:id/refresh-status', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const booking = db.courierBookings.get(req.params.id);
      if (!booking) {
        return res.status(404).json({ error: 'Courier booking not found' });
      }
      if ((booking.courier_provider || 'steadfast') !== 'steadfast') {
        return res.status(400).json({
          error: `Live API status refresh is only available for Steadfast bookings (this shipment uses ${booking.courier_provider}).`,
        });
      }

      const force = Boolean(req.body?.force);
      const statusResult = await courierService.queryStatus(
        {
          consignmentId: booking.booking_id,
          trackingCode: booking.consignment_no,
          invoice: booking.invoice_number,
        },
        { skipCache: force, throwOnRateLimit: true }
      );

      if (!statusResult) {
        booking.last_synced_at = new Date().toISOString();
        return res.json({ booking, status_result: null, updated: false });
      }

      const syncRes = db.processSteadfastWebhook({
        notification_type: 'status_poll_sync',
        consignment_id: statusResult.consignment_id || booking.booking_id || booking.consignment_no,
        tracking_code: statusResult.tracking_code || booking.consignment_no,
        invoice: booking.invoice_number,
        status: statusResult.delivery_status,
        cod_amount: statusResult.cod_amount,
        delivery_charge: statusResult.delivery_charge,
        tracking_message: statusResult.tracking_message,
        notes: statusResult.tracking_message || 'Manual status refresh from Steadfast',
      });

      const refreshed = db.courierBookings.get(booking.id) || booking;
      if (syncRes.success && !syncRes.duplicate) {
        broadcastEvent('courier_status_updated', refreshed);
      }
      db.logAudit(
        actor.id,
        actor.name,
        'courier_status_refreshed',
        'courier_booking',
        booking.id,
        `Refreshed tracking for ${booking.invoice_number} (${booking.consignment_no}): ${statusResult.delivery_status}`
      );

      res.json({
        booking: refreshed,
        status_result: statusResult,
        updated: Boolean(syncRes.success && !syncRes.duplicate),
      });
    } catch (err: any) {
      if (err instanceof CourierApiRateLimitError) {
        return res.status(429).json({ error: err.message, rate_limited: true });
      }
      res.status(400).json({ error: err.message });
    }
  });

  // Paginated, Rate-Limit-Safe & Bounded-Concurrency Batch Sync
  const runCourierSyncBatch = async (opts: {
    actor_id: string;
    actor_name: string;
    limit?: number;
    offset?: number;
    force?: boolean;
  }) => {
    const cfg = courierService.getConfig();
    if (!cfg.isLive) {
      const sim = db.syncAllCourierBookingsFromApi(opts.actor_id, opts.actor_name);
      return { ...sim, rate_limited: false, has_more: false, next_offset: null };
    }

    const cooldownMs = 3 * 60 * 1000;
    const nowMs = Date.now();
    const candidates = Array.from(db.courierBookings.values()).filter((b) => {
      if ((b.courier_provider || 'steadfast') !== 'steadfast') return false;
      if (b.status !== 'booked' && b.status !== 'in_transit') return false;
      if (!opts.force && b.last_synced_at) {
        const lastMs = Date.parse(b.last_synced_at);
        if (Number.isFinite(lastMs) && nowMs - lastMs < cooldownMs) {
          return false;
        }
      }
      return true;
    });

    const limit = Math.max(1, Math.min(100, Number(opts.limit || 25)));
    const offset = Math.max(0, Number(opts.offset || 0));
    const page = candidates.slice(offset, offset + limit);

    let updatedCount = 0;
    let rateLimited = false;
    const generatedLogs: any[] = [];
    const CONCURRENCY = 3;

    for (let i = 0; i < page.length && !rateLimited; i += CONCURRENCY) {
      const slice = page.slice(i, i + CONCURRENCY);
      await Promise.all(
        slice.map(async (booking) => {
          if (rateLimited) return;
          try {
            const statusResult = await courierService.queryStatus(
              {
                consignmentId: booking.booking_id,
                trackingCode: booking.consignment_no,
                invoice: booking.invoice_number,
              },
              { skipCache: Boolean(opts.force), throwOnRateLimit: true }
            );
            if (statusResult) {
              const syncPayload = {
                notification_type: 'status_poll_sync',
                consignment_id: statusResult.consignment_id || booking.booking_id || booking.consignment_no,
                tracking_code: statusResult.tracking_code || booking.consignment_no,
                invoice: booking.invoice_number,
                status: statusResult.delivery_status,
                cod_amount: statusResult.cod_amount,
                delivery_charge: statusResult.delivery_charge,
                tracking_message: statusResult.tracking_message,
                notes: statusResult.tracking_message || 'Polled from Steadfast API Gateway',
              };
              const resItem = db.processSteadfastWebhook(syncPayload);
              if (resItem.success && !resItem.duplicate) {
                updatedCount++;
                generatedLogs.push(resItem.log);
                if (resItem.booking) {
                  broadcastEvent('courier_status_updated', resItem.booking);
                }
              }
            }
          } catch (pollErr: any) {
            if (pollErr instanceof CourierApiRateLimitError) {
              rateLimited = true;
            } else {
              console.error(`[Courier Sync] Error polling status for ${booking.consignment_no}:`, pollErr?.message);
            }
          }
        })
      );
    }

    db.courierApiConfig.last_sync_at = new Date().toISOString();
    db.logAudit(
      opts.actor_id,
      opts.actor_name,
      'courier_api_batch_synced',
      'courier_gateway',
      'steadfast',
      `Synchronized ${page.length} of ${candidates.length} active Steadfast consignments (${updatedCount} updated${rateLimited ? ', paused due to 429 rate limit' : ''})`
    );

    const hasMore = offset + page.length < candidates.length;
    return {
      total_candidates: candidates.length,
      total_checked: page.length,
      updated_count: updatedCount,
      rate_limited: rateLimited,
      has_more: hasMore,
      next_offset: hasMore ? offset + page.length : null,
      logs: generatedLogs,
    };
  };

  app.post('/api/courier/sync-all', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { limit, offset, force } = req.body || {};
      const result = await runCourierSyncBatch({
        actor_id: actor.id,
        actor_name: actor.name,
        limit,
        offset,
        force: Boolean(force),
      });
      broadcastEvent('courier_batch_synced', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Steadfast Return Requests (/create_return_request, /get_return_request)
  app.get('/api/courier/return-requests', (_req, res) => {
    const items = Array.from(db.courierReturnRequests.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
    res.json(items);
  });

  app.post('/api/courier/return-requests', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { consignment_id, invoice, tracking_code, reason } = req.body || {};
      if (!consignment_id && !invoice && !tracking_code) {
        return res.status(400).json({
          error: 'Please provide a Steadfast Consignment ID, Invoice Number, or Tracking Code.',
        });
      }
      const apiRes = await courierService.createReturnRequest({
        consignment_id,
        invoice,
        tracking_code,
        reason,
      });
      const record = db.recordCourierReturnRequest({
        steadfast_return_id: apiRes.id,
        consignment_id: apiRes.consignment_id ?? consignment_id,
        invoice: apiRes.invoice ?? invoice,
        tracking_code: apiRes.tracking_code ?? tracking_code,
        reason: apiRes.reason ?? reason,
        status: apiRes.status,
        source: courierService.getConfig().isLive ? 'live_api' : 'simulation',
        raw_payload: apiRes.raw ? JSON.stringify(apiRes.raw) : undefined,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      db.logAudit(
        actor.id,
        actor.name,
        'courier_return_request_created',
        'courier_return_request',
        record.id,
        `Created Steadfast return request for ${record.invoice || record.consignment_id || record.tracking_code}`
      );
      db.persistToDisk();
      res.status(201).json(record);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/return-requests/sync', async (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const list = await courierService.getReturnRequests();
      const source = courierService.getConfig().isLive ? 'live_api' : 'simulation';
      const synced = list.map((item) =>
        db.recordCourierReturnRequest({
          steadfast_return_id: item.id,
          consignment_id: item.consignment_id,
          invoice: item.invoice,
          tracking_code: item.tracking_code,
          reason: item.reason,
          status: item.status,
          source,
          raw_payload: item.raw ? JSON.stringify(item.raw) : undefined,
          actor_id: actor.id,
          actor_name: actor.name,
        })
      );
      db.persistToDisk();
      res.json({
        synced_count: synced.length,
        items: Array.from(db.courierReturnRequests.values()).sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        ),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Steadfast Merchant Payouts / Payments Lookup (/payments)
  app.get('/api/courier/payments', async (_req, res) => {
    try {
      const result = await courierService.getPayments();
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Courier API Settings & Connection
  app.get('/api/courier/config', (_req, res) => {
    // Never return plaintext secrets (Section 39.1) — only masked values.
    res.json(db.getCourierApiConfig());
  });

  app.put('/api/courier/config', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { actor_id: _aid, actor_name: _aname, ...configData } = req.body || {};
      const updated = db.updateCourierApiConfig(configData, actor.id, actor.name);
      broadcastEvent('courier_config_updated', updated);
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/courier/config/test', async (_req, res) => {
    try {
      const result = await courierService.testConnection();
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, status: 'error', connection_state: 'error', message: err.message });
    }
  });

  // Short-lived single-use SSE ticket endpoint (protected by global auth middleware)
  app.post('/api/events/ticket', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const sessionToken = extractBearerOrSessionToken(req);
    if (!sessionToken) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    pruneExpiredSseTickets();
    const ticket = crypto.randomBytes(24).toString('hex');
    const ttlSeconds = 60;
    sseTickets.set(ticket, {
      sessionToken,
      userId: actor.id,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    res.json({ ticket, expires_in_seconds: ttlSeconds });
  });

  // Server-Sent Events for Real-Time Packing Broadcasts (Section 40.2)
  app.get('/api/events', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = `client_${Date.now()}_${Math.random()}`;
    sseClients.set(clientId, res);

    // Initial ping
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

    req.on('close', () => {
      sseClients.delete(clientId);
    });
  });

  // 6. Customers
  app.get('/api/customers', (req, res) => {
    const page = Number(req.query.page);
    const pageSize = Number(req.query.page_size);
    const isPaged = Number.isFinite(page) || Number.isFinite(pageSize) || req.query.type || req.query.search;

    const latestOrderDateByCustomerId = new Map<string, string>();
    const latestOrderDateByPhone = new Map<string, string>();
    for (const order of db.orders.values()) {
      if (order.status === 'cancelled') continue;
      if (order.customer_id) {
        const prev = latestOrderDateByCustomerId.get(order.customer_id);
        if (!prev || order.created_at > prev) {
          latestOrderDateByCustomerId.set(order.customer_id, order.created_at);
        }
      }
      const normPhone = (order.customer_phone || '').replace(/\D/g, '');
      if (normPhone) {
        const prev = latestOrderDateByPhone.get(normPhone);
        if (!prev || order.created_at > prev) {
          latestOrderDateByPhone.set(normPhone, order.created_at);
        }
      }
    }

    const allCustomers = Array.from(db.customers.values())
      .filter(c => !c.is_anonymous && c.id !== 'cust_walkin_anon')
      .map(c => {
        const normPhone = (c.phone || '').replace(/\D/g, '');
        const derivedLastOrderDate =
          c.last_order_date ||
          latestOrderDateByCustomerId.get(c.id) ||
          (normPhone ? latestOrderDateByPhone.get(normPhone) : undefined);
        return derivedLastOrderDate ? { ...c, last_order_date: derivedLastOrderDate } : c;
      });
    if (!isPaged) {
      return res.json(allCustomers);
    }

    const typeFilter = req.query.type as string; // 'all' | 'retail' | 'wholesale'
    const search = (req.query.search as string || '').toLowerCase();
    const cityFilter = req.query.city as string;
    const ratingFilter = req.query.rating ? Number(req.query.rating) : undefined;

    let filtered = allCustomers.filter(c => {
      const effType = db.getEffectiveCustomerType(c);
      if (typeFilter && typeFilter !== 'all' && effType !== typeFilter) return false;
      if (cityFilter && cityFilter !== 'all' && c.city !== cityFilter) return false;
      if (ratingFilter !== undefined && Math.round(c.rating || 0) !== ratingFilter) return false;
      if (search) {
        const hay = [c.name, c.phone, c.business_name, c.city, ...(c.addresses || []).map(a => a.address_text)].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const curPage = Number.isFinite(page) && page > 0 ? page : 1;
    const curSize = Number.isFinite(pageSize) && pageSize > 0 ? pageSize : 25;
    const totalPages = Math.ceil(total / curSize) || 1;
    const paginatedItems = filtered.slice((curPage - 1) * curSize, curPage * curSize);

    res.json({
      items: paginatedItems,
      total,
      page: curPage,
      page_size: curSize,
      total_pages: totalPages,
    });
  });

  app.get('/api/customers/:id', (req, res) => {
    const cust = db.customers.get(req.params.id);
    if (!cust || cust.is_anonymous || cust.id === 'cust_walkin_anon') {
      return res.status(404).json({ error: 'Customer not found' });
    }
    res.json(cust);
  });

  app.post('/api/customers', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const created = db.createCustomer({
        name: String(req.body?.name || ''),
        phone: String(req.body?.phone || ''),
        address: req.body?.address ? String(req.body.address) : undefined,
        city: req.body?.city ? String(req.body.city) : undefined,
        customer_type: req.body?.customer_type === 'wholesale' ? 'wholesale' : 'retail',
        business_name: req.body?.business_name ? String(req.body.business_name) : undefined,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('customer_created', created);
      res.status(201).json(created);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/customers/:id/rfm', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const cust = db.customers.get(req.params.id);
    if (!cust || cust.is_anonymous || cust.id === 'cust_walkin_anon') {
      return res.status(404).json({ error: 'Customer not found' });
    }
    const allOrders = Array.from(db.orders.values());
    const rfm = computeCustomerRfm(cust, allOrders);
    const normPhone = (cust.phone || '').replace(/\D/g, '').slice(-11);
    const recentOrders = allOrders
      .filter((o) => {
        if (o.customer_id === cust.id) return true;
        const tail = (o.customer_phone || '').replace(/\D/g, '').slice(-11);
        return Boolean(normPhone && tail && tail === normPhone);
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 15)
      .map((o) => sanitizeOrderForViewer(o, viewer));
    res.json({
      customer: cust,
      rfm,
      recent_orders: recentOrders,
    });
  });

  app.put('/api/customers/:id/type', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { customer_type, business_name } = req.body;
      const cust = db.customers.get(req.params.id);
      if (!cust || cust.is_anonymous || cust.id === 'cust_walkin_anon') {
        return res.status(404).json({ error: 'Customer not found' });
      }
      cust.customer_type = customer_type || undefined;
      if (business_name !== undefined) cust.business_name = business_name;
      db.customers.set(cust.id, cust);
      db.logAudit(
        actor.id,
        actor.name,
        'UPDATE_CUSTOMER_TYPE',
        'customer',
        cust.id,
        `Updated customer type to ${customer_type || 'auto'}`
      );
      res.json(cust);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/customers/:id/rating', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { rating } = req.body;
      const numRating = Number(rating);
      if (isNaN(numRating) || numRating < 1 || numRating > 5) {
        return res.status(400).json({ error: 'Rating must be between 1 and 5' });
      }
      const cust = db.customers.get(req.params.id);
      if (!cust || cust.is_anonymous || cust.id === 'cust_walkin_anon') {
        return res.status(404).json({ error: 'Customer not found' });
      }
      cust.rating = numRating;
      db.customers.set(cust.id, cust);
      db.logAudit(
        actor.id,
        actor.name,
        'UPDATE_CUSTOMER_RATING',
        'customer',
        cust.id,
        `Updated customer rating to ${numRating}`
      );
      res.json(cust);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/customers/:id/item-history', (req, res) => {
    const cust = db.customers.get(req.params.id);
    if (!cust || cust.is_anonymous || cust.id === 'cust_walkin_anon') {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const normPhone = cust.phone ? cust.phone.replace(/\D/g, '') : '';
    const effType = db.getEffectiveCustomerType(cust);

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.max(1, Number(req.query.page_size) || 25);
    const dateFrom = (req.query.date_from as string) || '';
    const dateTo = (req.query.date_to as string) || '';
    const q = (req.query.q as string || req.query.search as string || '').toLowerCase().trim();
    const productId = (req.query.product_id as string) || '';
    const statusFilter = (req.query.status as string) || 'default';
    const view = (req.query.view as string) || 'lines';

    // 1. Find all matching orders
    const matchingOrders = Array.from(db.orders.values()).filter(o =>
      o.customer_id === cust.id || (normPhone && o.customer_phone && o.customer_phone.replace(/\D/g, '') === normPhone)
    );

    // 2. Find all matching customer returns
    const matchingReturns = Array.from(db.customerReturns.values()).filter(r =>
      r.customer_id === cust.id || (normPhone && r.customer_phone && r.customer_phone.replace(/\D/g, '') === normPhone)
    );

    // Check mixed sale types
    const nonCancelledOrders = matchingOrders.filter(o => o.status !== 'cancelled');
    const hasRetail = nonCancelledOrders.some(o => !o.sale_type || o.sale_type === 'retail');
    const hasWholesale = nonCancelledOrders.some(o => o.sale_type === 'wholesale');
    const hasMixedSaleTypes = hasRetail && hasWholesale;

    // Filter orders by status
    let filteredOrders = matchingOrders;
    if (statusFilter === 'all') {
      // all orders included
    } else if (statusFilter === 'delivered') {
      filteredOrders = matchingOrders.filter(o => o.status === 'delivered');
    } else if (statusFilter === 'in_progress') {
      filteredOrders = matchingOrders.filter(o =>
        ['pending', 'confirmed', 'processing', 'packed', 'dispatched', 'in_transit'].includes(o.status)
      );
    } else if (statusFilter === 'cancelled') {
      filteredOrders = matchingOrders.filter(o => o.status === 'cancelled');
    } else if (statusFilter === 'rto') {
      filteredOrders = matchingOrders.filter(o => o.status === 'returned');
    } else {
      // default: exclude cancelled and RTO orders
      filteredOrders = matchingOrders.filter(o => o.status !== 'cancelled' && o.status !== 'returned');
    }

    // Filter returns by status
    let filteredReturns = matchingReturns;
    if (statusFilter === 'delivered' || statusFilter === 'in_progress' || statusFilter === 'cancelled') {
      filteredReturns = [];
    } else if (statusFilter === 'rto') {
      filteredReturns = matchingReturns.filter(r => r.return_type === 'courier_rto');
    }

    // Build raw line items
    const rawLines: Array<{
      id: string;
      sale_date: string;
      invoice_number: string;
      order_id: string;
      sku: string;
      product_name: string;
      product_id: string;
      quantity: number;
      unit_price: number;
      discount_amount: number;
      total_price: number;
      status: string;
      channel: string;
      sale_type: string;
      batch_code: string;
      is_return: boolean;
    }> = [];

    // Order items
    for (const o of filteredOrders) {
      for (const item of (o.items || [])) {
        rawLines.push({
          id: `ord_${o.id}_${item.id || item.product_id}`,
          sale_date: o.created_at,
          invoice_number: o.invoice_number || `INV-${o.id}`,
          order_id: o.id,
          sku: item.sku || '',
          product_name: item.product_name || '',
          product_id: item.product_id || '',
          quantity: item.quantity,
          unit_price: item.unit_price,
          discount_amount: item.discount_amount || 0,
          total_price: item.total_price,
          status: o.status,
          channel: o.channel || 'direct',
          sale_type: o.sale_type || 'retail',
          batch_code: item.batch_code || item.allocations?.[0]?.batch_code || '',
          is_return: false,
        });
      }
    }

    // Return items
    for (const r of filteredReturns) {
      for (const item of (r.items || [])) {
        rawLines.push({
          id: `ret_${r.id}_${item.id || item.product_id}`,
          sale_date: r.created_at,
          invoice_number: r.invoice_number || '',
          order_id: r.order_id || '',
          sku: item.sku || '',
          product_name: item.product_name || '',
          product_id: item.product_id || '',
          quantity: -Math.abs(item.quantity),
          unit_price: item.unit_price,
          discount_amount: 0,
          total_price: -Math.abs(item.unit_price * item.quantity),
          status: 'Returned',
          channel: 'direct',
          sale_type: 'retail',
          batch_code: '',
          is_return: true,
        });
      }
    }

    // Apply date range, query, and product filters
    const filteredLines = rawLines.filter(row => {
      const rowDate = row.sale_date ? row.sale_date.slice(0, 10) : '';
      if (dateFrom && rowDate < dateFrom) return false;
      if (dateTo && rowDate > dateTo) return false;
      if (productId && row.product_id !== productId) return false;
      if (q) {
        const matches =
          row.product_name.toLowerCase().includes(q) ||
          row.sku.toLowerCase().includes(q) ||
          row.invoice_number.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    // Sort newest first
    filteredLines.sort((a, b) => (b.sale_date || '').localeCompare(a.sale_date || ''));

    // Compute summary over the full filtered set
    let netUnits = 0;
    let netValue = 0;
    let returnedUnits = 0;
    const distinctProductIds = new Set<string>();
    let firstPurchaseDate = '';
    let lastPurchaseDate = '';

    for (const r of filteredLines) {
      netUnits += r.quantity;
      netValue += r.total_price;
      if (r.is_return || r.quantity < 0) {
        returnedUnits += Math.abs(r.quantity);
      }
      if (r.product_id) {
        distinctProductIds.add(r.product_id);
      }
      const d = r.sale_date ? r.sale_date.slice(0, 10) : '';
      if (d) {
        if (!firstPurchaseDate || d < firstPurchaseDate) firstPurchaseDate = d;
        if (!lastPurchaseDate || d > lastPurchaseDate) lastPurchaseDate = d;
      }
    }

    // Compute By Product aggregation
    const productMap = new Map<string, {
      product_id: string;
      sku: string;
      product_name: string;
      times_bought: Set<string>;
      units_bought: number;
      units_returned: number;
      net_units: number;
      net_value: number;
      total_positive_revenue: number;
      total_positive_units: number;
      last_unit_price: number;
      first_bought: string;
      last_bought: string;
    }>();

    for (const r of filteredLines) {
      const pid = r.product_id || r.sku;
      if (!productMap.has(pid)) {
        productMap.set(pid, {
          product_id: r.product_id,
          sku: r.sku,
          product_name: r.product_name,
          times_bought: new Set(),
          units_bought: 0,
          units_returned: 0,
          net_units: 0,
          net_value: 0,
          total_positive_revenue: 0,
          total_positive_units: 0,
          last_unit_price: r.unit_price,
          first_bought: r.sale_date ? r.sale_date.slice(0, 10) : '',
          last_bought: r.sale_date ? r.sale_date.slice(0, 10) : '',
        });
      }
      const entry = productMap.get(pid)!;
      if (!r.is_return && r.quantity > 0) {
        if (r.order_id) entry.times_bought.add(r.order_id);
        entry.units_bought += r.quantity;
        entry.total_positive_revenue += r.total_price;
        entry.total_positive_units += r.quantity;
        entry.last_unit_price = r.unit_price;
      } else {
        entry.units_returned += Math.abs(r.quantity);
      }
      entry.net_units += r.quantity;
      entry.net_value += r.total_price;

      const dateStr = r.sale_date ? r.sale_date.slice(0, 10) : '';
      if (dateStr) {
        if (!entry.first_bought || dateStr < entry.first_bought) entry.first_bought = dateStr;
        if (!entry.last_bought || dateStr > entry.last_bought) entry.last_bought = dateStr;
      }
    }

    const allProductRows = Array.from(productMap.values()).map(p => ({
      product_id: p.product_id,
      sku: p.sku,
      product_name: p.product_name,
      times_bought: p.times_bought.size,
      units_bought: p.units_bought,
      units_returned: p.units_returned,
      net_units: p.net_units,
      net_value: p.net_value,
      average_unit_price: p.total_positive_units > 0 ? Math.round(p.total_positive_revenue / p.total_positive_units) : p.last_unit_price,
      last_unit_price: p.last_unit_price,
      first_bought: p.first_bought || '-',
      last_bought: p.last_bought || '-',
    })).sort((a, b) => b.net_units - a.net_units);

    // Pagination based on view
    const isProductView = view === 'products';
    const totalCount = isProductView ? allProductRows.length : filteredLines.length;
    const totalPages = Math.ceil(totalCount / pageSize) || 1;
    const paginatedLines = isProductView ? [] : filteredLines.slice((page - 1) * pageSize, page * pageSize);
    const paginatedProducts = isProductView ? allProductRows.slice((page - 1) * pageSize, page * pageSize) : allProductRows;

    res.json({
      customer: {
        id: cust.id,
        name: cust.name,
        phone: cust.phone,
        effective_type: effType,
      },
      summary: {
        net_units: netUnits,
        distinct_products: distinctProductIds.size,
        line_items: filteredLines.length,
        net_value: netValue,
        returned_units: returnedUnits,
        first_purchase_date: firstPurchaseDate || '-',
        last_purchase_date: lastPurchaseDate || '-',
        has_mixed_sale_types: hasMixedSaleTypes,
      },
      view: isProductView ? 'products' : 'lines',
      page,
      page_size: pageSize,
      total_count: totalCount,
      total_pages: totalPages,
      lines: paginatedLines,
      products: isProductView ? paginatedProducts : allProductRows,
    });
  });

  // 6b. Outlet Membership (Mirage Scent Club)
  app.get('/api/membership', (req, res) => {
    try {
      res.json(db.getMembershipDashboard());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/membership/enroll', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const customer = db.enrollCustomerMembership({
        ...(req.body || {}),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('membership_updated', { customer_id: customer.id, action: 'enrolled' });
      res.json(customer);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/membership/members/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const customer = db.updateMemberProfile({
        customer_id: req.params.id,
        birthday_month: req.body?.birthday_month,
        membership_notes: req.body?.membership_notes,
        membership_enrolled: req.body?.membership_enrolled,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('membership_updated', { customer_id: customer.id, action: 'updated' });
      res.json(customer);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/membership/points/adjust', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const tx = db.adjustMemberPoints({
        customer_id: String(req.body?.customer_id || ''),
        points_delta: Number(req.body?.points_delta),
        type: req.body?.type,
        note: String(req.body?.note || ''),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('membership_updated', { customer_id: tx.customer_id, action: 'points_adjusted' });
      res.json(tx);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/membership/settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const updated = db.updateMembershipSettings(req.body || {}, actor.id, actor.name);
      broadcastEvent('membership_updated', { action: 'settings_updated' });
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7. Phase 3 Purchasing: Suppliers, Purchase Orders, and Purchase Returns (Section 13, 14, 15, 40.3)
  app.get('/api/suppliers', (req, res) => {
    res.json(Array.from(db.suppliers.values()).sort((a, b) => a.name.localeCompare(b.name)));
  });

  app.get('/api/suppliers/:id', (req, res) => {
    const supp = db.suppliers.get(req.params.id);
    if (!supp) return res.status(404).json({ error: 'Supplier not found' });
    res.json(supp);
  });

  app.post('/api/suppliers', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const supplier = db.createSupplier({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('supplier_created', supplier);
      res.json(supplier);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/suppliers/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const supplier = db.updateSupplier(req.params.id, { ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('supplier_updated', supplier);
      res.json(supplier);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/suppliers/:id/pay', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const payment = db.recordSupplierPayment({
        supplier_id: req.params.id,
        amount_bdt: Number(req.body.amount_bdt),
        amount_foreign: req.body.amount_foreign ? Number(req.body.amount_foreign) : undefined,
        payment_account_id: req.body.payment_account_id || 'acc_bank',
        payment_date: req.body.payment_date,
        reference_no: req.body.reference_no,
        notes: req.body.notes,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('supplier_payment_recorded', payment);
      res.json(payment);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/suppliers/:id/payments', (req, res) => {
    const payments = Array.from(db.supplierPayments.values())
      .filter(p => p.supplier_id === req.params.id)
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date));
    res.json(payments);
  });

  app.get('/api/suppliers/:id/statement', (req, res) => {
    const supp = db.suppliers.get(req.params.id);
    if (!supp) return res.status(404).json({ error: 'Supplier not found' });

    const pos = Array.from(db.purchaseOrders.values()).filter(p => p.supplier_id === supp.id);
    const payments = Array.from(db.supplierPayments.values()).filter(p => p.supplier_id === supp.id);
    const returns = Array.from(db.purchaseReturns.values()).filter(p => p.supplier_id === supp.id);

    res.json({
      supplier: supp,
      purchase_orders: pos,
      payments,
      returns,
      balance_payable: supp.balance_payable,
    });
  });

  // Purchase Orders API
  app.get('/api/purchasing/orders', (req, res) => {
    res.json(Array.from(db.purchaseOrders.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  app.get('/api/purchasing/orders/:id', (req, res) => {
    const po = db.purchaseOrders.get(req.params.id);
    if (!po) return res.status(404).json({ error: 'Purchase Order not found' });
    res.json(po);
  });

  app.post('/api/purchasing/orders', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const po = db.createPurchaseOrder({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('purchase_order_created', po);
      res.json(po);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/purchasing/orders/:id/status', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { status } = req.body;
      const po = db.updatePurchaseOrderStatus(req.params.id, status, actor.id, actor.name);
      broadcastEvent('purchase_order_status_updated', po);
      res.json(po);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/purchasing/orders/:id/receive', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { received_items, warehouse_id, notes } = req.body;
      const po = db.receivePurchaseOrderItems({
        po_id: req.params.id,
        received_items: received_items || [],
        warehouse_id,
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });
      broadcastEvent('po_items_received', po);
      res.json(po);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Purchase Returns API
  app.get('/api/purchasing/returns', (req, res) => {
    res.json(Array.from(db.purchaseReturns.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  app.post('/api/purchasing/returns', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const pr = db.createPurchaseReturn({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('purchase_return_created', pr);
      res.json(pr);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 8. Accounting & Journal (Section 15.0/15.1/40.1)
  app.get('/api/accounting/accounts', (req, res) => {
    res.json(Array.from(db.accounts.values()));
  });

  app.get('/api/accounting/journal', (req, res) => {
    res.json(db.journalEntries);
  });

  // Step 1.5: Manual Journal Entry endpoint
  app.post('/api/accounting/journal', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const entry = db.createManualJournalEntry({
        date: req.body.date,
        reference_id: req.body.reference_id,
        reason: req.body.reason || req.body.description,
        lines: req.body.lines,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('journal_entry_created', entry);
      res.json(entry);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Step 1.4: Reverse Journal Entry endpoint
  app.post('/api/accounting/journal/:id/reverse', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { reason } = req.body;
      const revEntry = db.reverseJournalEntry(
        req.params.id,
        reason,
        actor.id,
        actor.name
      );
      broadcastEvent('journal_entry_reversed', revEntry);
      res.json(revEntry);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Step 1.4: Immutability guard - Reject direct edit or delete of posted journal entries
  app.put(['/api/accounting/journal', '/api/accounting/journal/:id'], (req, res) => {
    res.status(405).json({
      error: 'Posted journal entries cannot be edited. Corrections are permitted only via Reversal.',
    });
  });

  app.delete(['/api/accounting/journal', '/api/accounting/journal/:id'], (req, res) => {
    res.status(405).json({
      error: 'Posted journal entries cannot be deleted. Corrections are permitted only via Reversal.',
    });
  });

  // Step 1.1 & 1.6: Trial Balance Report endpoint
  app.get(['/api/accounting/reports/trial-balance', '/api/accounting/trial-balance'], (req, res) => {
    try {
      const startDate = req.query.start_date as string | undefined;
      const endDate = req.query.end_date as string | undefined;
      const asOfDate = req.query.as_of_date as string | undefined;
      const report = db.generateTrialBalanceReport({ startDate, endDate, asOfDate });
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Payment Accounts & Financial Control Layer (Phase 1) ---
  app.get('/api/accounting/payment-accounts', (req, res) => {
    try {
      const accounts = db.getPaymentAccounts();
      res.json(accounts);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/payment-accounts/:id', (req, res) => {
    try {
      const account = db.getPaymentAccount(req.params.id);
      res.json(account);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/accounting/payment-accounts', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const account = db.createPaymentAccount({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('payment_account_created', account);
      res.status(201).json(account);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/accounting/payment-accounts/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const account = db.updatePaymentAccount(req.params.id, {
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('payment_account_updated', account);
      res.json(account);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/payment-accounts/:id/toggle-active', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { is_active } = req.body;
      const account = db.togglePaymentAccountActive(req.params.id, Boolean(is_active), actor.id, actor.name);
      broadcastEvent('payment_account_updated', account);
      res.json(account);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/payment-accounts/transfer', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.transferFunds({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('fund_transfer_completed', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/payment-accounts/deposit', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.depositFunds({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('account_deposit_completed', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/payment-accounts/withdraw', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.withdrawFunds({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('account_withdrawal_completed', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/accounting/payment-accounts/:id/statement', (req, res) => {
    try {
      const startDate = req.query.start_date as string | undefined;
      const endDate = req.query.end_date as string | undefined;
      const statement = db.getPaymentAccountStatement(req.params.id, startDate, endDate);
      res.json(statement);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Finance -> Receive / Pay Money APIs
  app.get('/api/finance/receive-pay/summary', (req, res) => {
    try {
      const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from.trim())
        ? req.query.from.trim()
        : undefined;
      const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to.trim())
        ? req.query.to.trim()
        : undefined;
      res.json(db.getReceivePaySummary(from, to));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/finance/receive-pay/party/:partyType/:partyId', (req, res) => {
    try {
      const { partyType, partyId } = req.params;
      const from = req.query.from ? String(req.query.from).trim() : undefined;
      const to = req.query.to ? String(req.query.to).trim() : undefined;
      if (partyType === 'customer') {
        return res.json(db.getCustomerDirectLedger(partyId, from, to));
      }
      if (partyType === 'supplier') {
        return res.json(db.getSupplierLedger(partyId, from, to));
      }
      return res.status(400).json({ error: 'partyType must be customer or supplier' });
    } catch (err: any) {
      const status = /not found/i.test(err.message) ? 404 : 400;
      res.status(status).json({ error: err.message });
    }
  });

  app.get('/api/finance/receive-pay/:id', (req, res) => {
    const rec = db.partyPayments.get(req.params.id);
    if (!rec) return res.status(404).json({ error: 'Payment voucher not found' });
    res.json(rec);
  });

  app.post('/api/finance/receive-pay', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const created = db.recordPartyPayment({
        party_type: req.body?.party_type,
        party_id: String(req.body?.party_id || ''),
        action_type: req.body?.action_type,
        amount: Number(req.body?.amount),
        payment_date: req.body?.payment_date,
        payment_method: req.body?.payment_method,
        payment_account_id: req.body?.payment_account_id,
        transaction_ref: req.body?.transaction_ref,
        note: req.body?.note,
        idempotency_key: req.body?.idempotency_key,
        allocations: Array.isArray(req.body?.allocations) ? req.body.allocations : undefined,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('party_payment_recorded', created);
      res.status(201).json(created);
    } catch (err: any) {
      const status = /Duplicate/i.test(err.message) ? 409 : /not found/i.test(err.message) ? 404 : 400;
      res.status(status).json({ error: err.message });
    }
  });

  app.put('/api/finance/receive-pay/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const updated = db.updatePartyPayment(req.params.id, {
        amount: req.body?.amount !== undefined ? Number(req.body.amount) : undefined,
        payment_date: req.body?.payment_date,
        payment_method: req.body?.payment_method,
        payment_account_id: req.body?.payment_account_id,
        transaction_ref: req.body?.transaction_ref,
        note: req.body?.note,
        allocations: Array.isArray(req.body?.allocations) ? req.body.allocations : undefined,
        edit_reason: req.body?.edit_reason,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('party_payment_updated', updated);
      res.json(updated);
    } catch (err: any) {
      const status = /Duplicate/i.test(err.message) ? 409 : /not found/i.test(err.message) ? 404 : 400;
      res.status(status).json({ error: err.message });
    }
  });

  app.post('/api/finance/receive-pay/:id/reverse', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const reversed = db.reversePartyPayment(
        req.params.id,
        String(req.body?.reason || ''),
        actor.id,
        actor.name
      );
      broadcastEvent('party_payment_reversed', reversed);
      res.json(reversed);
    } catch (err: any) {
      const status = /not found/i.test(err.message) ? 404 : 400;
      res.status(status).json({ error: err.message });
    }
  });

  // Global paginated financial transaction feed
  app.get('/api/accounting/financial-transactions', (req, res) => {
    try {
      const requestedPage = req.query.page !== undefined ? Number(req.query.page) : undefined;
      const requestedPageSize = req.query.page_size !== undefined ? Number(req.query.page_size) : undefined;
      const feed = db.getFinancialTransactionsFeed({
        page: requestedPage,
        page_size: requestedPageSize,
        date_from: req.query.date_from ? String(req.query.date_from).trim() : undefined,
        date_to: req.query.date_to ? String(req.query.date_to).trim() : undefined,
        customer: req.query.customer ? String(req.query.customer).trim() : undefined,
        phone: req.query.phone ? String(req.query.phone).trim() : undefined,
        order_number: req.query.order_number ? String(req.query.order_number).trim() : undefined,
        invoice_number: req.query.invoice_number ? String(req.query.invoice_number).trim() : undefined,
        payment_method: req.query.payment_method ? String(req.query.payment_method).trim() : undefined,
        payment_account_id: req.query.payment_account_id ? String(req.query.payment_account_id).trim() : undefined,
        transaction_type: req.query.transaction_type ? String(req.query.transaction_type).trim() : undefined,
        status: req.query.status ? String(req.query.status).trim() : undefined,
        search: req.query.search ? String(req.query.search).trim() : undefined,
      });

      if (!feed.is_paged) {
        res.json(feed.transactions);
        return;
      }

      res.json({
        transactions: feed.transactions,
        total: feed.total,
        page: feed.page,
        page_size: feed.page_size,
        total_pages: feed.total_pages,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Aggregated financial feed for daily income vs expense trends
  app.get('/api/accounting/financial-feed-aggregated', (req, res) => {
    try {
      const feed = db.getFinancialTransactionsFeed({
        date_from: req.query.date_from ? String(req.query.date_from).trim() : undefined,
        date_to: req.query.date_to ? String(req.query.date_to).trim() : undefined,
        payment_method: req.query.payment_method ? String(req.query.payment_method).trim() : undefined,
        payment_account_id: req.query.payment_account_id ? String(req.query.payment_account_id).trim() : undefined,
        transaction_type: req.query.transaction_type ? String(req.query.transaction_type).trim() : undefined,
        status: req.query.status ? String(req.query.status).trim() : undefined,
        search: req.query.search ? String(req.query.search).trim() : undefined,
      });

      const dailyMap = new Map<string, { date: string; income: number; expense: number; net: number }>();

      feed.transactions.forEach((tx: any) => {
        const d = (tx.date || tx.created_at || '').slice(0, 10);
        if (!d) return;
        if (!dailyMap.has(d)) {
          dailyMap.set(d, { date: d, income: 0, expense: 0, net: 0 });
        }
        const item = dailyMap.get(d)!;
        const income = tx.money_in || 0;
        const expense = tx.money_out || 0;
        item.income += income;
        item.expense += expense;
        item.net = item.income - item.expense;
      });

      const aggregated = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      res.json(aggregated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/transfers', (req, res) => {
    try {
      const list = Array.from(db.fundTransfers.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Manual Adjustments & Exception Controls (Phase 2)
  app.get('/api/accounting/manual-adjustments', (req, res) => {
    try {
      const pmtAccId = req.query.payment_account_id as string | undefined;
      const list = db.getManualAdjustments(pmtAccId);
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/accounting/manual-adjustments', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.createManualAdjustment({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('manual_adjustment_posted', result);
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/manual-adjustments/:id/void', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { reason } = req.body;
      const result = db.voidManualAdjustment(req.params.id, reason, actor.id, actor.name);
      broadcastEvent('manual_adjustment_voided', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/opening-balance', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { account_id, amount, date, description } = req.body;
      const acc = db.accounts.get(account_id);
      if (!acc) return res.status(404).json({ error: 'Account not found' });

      const amt = Number(amount);
      const isDebit = acc.type === 'asset' || acc.type === 'expense';
      const lines = isDebit
        ? [
            { account_id, debit: amt, credit: 0 },
            { account_id: 'acc_equity', debit: 0, credit: amt },
          ]
        : [
            { account_id: 'acc_equity', debit: amt, credit: 0 },
            { account_id, debit: 0, credit: amt },
          ];

      const entry = db.postJournal(
        date || new Date().toISOString().slice(0, 10),
        'opening',
        account_id,
        description || `Opening Balance Entry for ${acc.name}`,
        lines,
        actor.name,
        undefined,
        'general_journal'
      );

      db.logAudit(actor.id, actor.name, 'opening_balance_set', 'account', account_id, `Set opening balance for ${acc.name}: \u09F3${amt}`);

      res.json(entry);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --- Phase 3: Financial Statements, Payment Accounts & Business Control Reports ---
  app.get('/api/accounting/reports/pnl', (req, res) => {
    try {
      const startDate = req.query.start_date as string | undefined;
      const endDate = req.query.end_date as string | undefined;
      const report = db.generateProfitLossReport(startDate, endDate);
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/reports/balance-sheet', (req, res) => {
    try {
      const asOfDate = req.query.as_of_date as string | undefined;
      const report = db.generateBalanceSheetReport(asOfDate);
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/reports/payment-accounts', (req, res) => {
    try {
      const report = db.generatePaymentAccountsReport({
        account_id: req.query.account_id as string | undefined,
        account_type: req.query.account_type as any,
        start_date: req.query.start_date as string | undefined,
        end_date: req.query.end_date as string | undefined,
        transaction_type: req.query.transaction_type as string | undefined,
        user_name: req.query.user_name as string | undefined,
        search: req.query.search as string | undefined,
      });
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/reports/daily-control', (req, res) => {
    try {
      const report = db.generateDailyBusinessControlReport({
        start_date: req.query.start_date as string | undefined,
        end_date: req.query.end_date as string | undefined,
        business_date: req.query.business_date as string | undefined,
      });
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/accounting/reports/cross-check', (req, res) => {
    try {
      const report = db.generateFinancialCrossCheckReport();
      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/dashboard/owner-overview', (req, res) => {
    try {
      const preset = typeof req.query.preset === 'string' ? req.query.preset : '30d';
      const start_date = typeof req.query.start_date === 'string' ? req.query.start_date : undefined;
      const end_date = typeof req.query.end_date === 'string' ? req.query.end_date : undefined;
      const as_of_date = typeof req.query.as_of_date === 'string' ? req.query.as_of_date : undefined;
      const overview = db.getOwnerDashboardOverview({
        preset,
        start_date,
        end_date,
        as_of_date,
      });
      res.json(overview);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Invalid dashboard period parameters' });
    }
  });

  // --- Phase 5: Customer Returns & Courier RTOs (Section 12, 15.3, 35.2, 40.5) ---
  app.get('/api/returns', (req, res) => {
    res.json(Array.from(db.customerReturns.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  app.get('/api/returns/summary', (req, res) => {
    res.json(db.getCustomerReturnsSummary());
  });

  app.get('/api/returns/:id', (req, res) => {
    const ret = db.customerReturns.get(req.params.id);
    if (!ret) return res.status(404).json({ error: 'Customer return not found' });
    res.json(ret);
  });

  app.post('/api/returns', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const customerReturn = db.processCustomerReturn({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('customer_return_processed', customerReturn);
      res.json(customerReturn);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/returns/:id/update-fee', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { courier_fee_loss, notes } = req.body;
      if (courier_fee_loss === undefined || courier_fee_loss === null || isNaN(Number(courier_fee_loss))) {
        return res.status(400).json({ error: 'Valid courier_fee_loss is required' });
      }

      const customerReturn = db.updateReturnCourierFeeManual({
        return_id: req.params.id,
        courier_fee_loss: Number(courier_fee_loss),
        actor_id: actor.id,
        actor_name: actor.name,
        notes,
      });

      broadcastEvent('customer_return_processed', customerReturn);
      res.json(customerReturn);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --- Tax & VAT Statutory Compliance ---
  app.get('/api/accounting/tax', (req, res) => {
    try {
      const orders = Array.from(db.orders.values()).filter(o => o.status !== 'cancelled');
      const standardVatRate = 0.05; // 5% retail trade VAT for perfume in BD
      
      let totalTaxableSales = 0;
      let totalOutputVat = 0;
      const fullVatRows = orders.map(o => {
        const taxableAmount = o.subtotal || Math.round(o.total / (1 + standardVatRate));
        const vatAmount = Math.round(taxableAmount * standardVatRate);
        totalTaxableSales += taxableAmount;
        totalOutputVat += vatAmount;
        return {
          id: o.id,
          order_id: o.id,
          invoice_number: o.invoice_number,
          date: o.transaction_date || o.created_at,
          channel: o.channel,
          customer_name: o.customer_name,
          customer_phone: o.customer_phone,
          taxable_amount: taxableAmount,
          vat_rate_percent: 5,
          vat_amount: vatAmount,
          total_with_vat: o.total,
          status: o.status,
        };
      });
      const vatSalesRegister = fullVatRows
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .slice(0, 200);

      const poList = Array.from(db.purchaseOrders.values());
      let totalInputVatCredit = 0;
      const inputTaxRegister = poList.map(po => {
        const taxableCost = (po as any).total_cost || po.items.reduce((s: number, i: any) => s + (i.unit_cost * i.quantity), 0);
        const advanceTaxVat = Math.round(taxableCost * 0.05);
        totalInputVatCredit += advanceTaxVat;
        return {
          id: po.id,
          po_number: po.po_number || po.id,
          supplier_name: po.supplier_name || 'Consignment Supplier',
          date: po.created_at || new Date().toISOString(),
          taxable_cost: taxableCost,
          tax_type: 'Advance Tax / Input VAT',
          rate_percent: 5,
          input_vat_credit: advanceTaxVat,
          status: po.status || 'received',
        };
      });

      const taxPayableAcc = db.accounts.get('acc_tax_payable');
      const payrollTaxWithheld = taxPayableAcc ? taxPayableAcc.balance : 0;
      const netVatPayable = Math.max(0, totalOutputVat - totalInputVatCredit);
      const totalTaxLiability = netVatPayable + Math.abs(payrollTaxWithheld);

      const taxJournals = Array.from(db.journalEntries.values()).filter(j => 
        (j.description || '').toLowerCase().includes('tax') ||
        (j.description || '').toLowerCase().includes('vat') ||
        (j.description || '').toLowerCase().includes('chalan') ||
        (j.lines || []).some((l: any) => l.account_id === 'acc_tax_payable' || l.account_id === 'acc_vat_payable' || l.account_id === 'acc_ait_payable')
      );

      res.json({
        statutory_profile: {
          company_name: 'Mirage Perfume Ltd.',
          bin: '002948192-0101',
          tin: '582910482910',
          tax_circle: 'Circle-11, Tax Zone-05, Dhaka',
          customs_commissionerate: 'Dhaka Customs House',
          vat_reg_date: '2025-01-15',
          status: 'Active Registered',
        },
        rates: {
          retail_perfume_vat_percent: 5.0,
          standard_import_vat_percent: 15.0,
          advance_income_tax_ait_percent: 5.0,
          payroll_withholding_active: true,
        },
        summary: {
          total_taxable_sales: totalTaxableSales,
          output_vat: totalOutputVat,
          input_vat_credit: totalInputVatCredit,
          net_vat_payable: netVatPayable,
          payroll_tax_withheld: Math.abs(payrollTaxWithheld),
          total_tax_liability: totalTaxLiability,
        },
        vat_sales_register: vatSalesRegister,
        input_tax_register: inputTaxRegister,
        chalan_deposits: taxJournals.map(j => ({
          id: j.id,
          entry_number: j.entry_number,
          date: j.date,
          description: j.description,
          chalan_number: j.reference_id || `TR-${j.entry_number}`,
          amount: j.total_debit,
          user: j.created_by_name,
          status: j.status || 'posted',
        })),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/accounting/tax/deposit', (req, res) => {
    try {
      const { tax_type, amount, chalan_number, deposit_date, payment_account_id, notes } = req.body;
      const amt = Number(amount);
      if (!amt || amt <= 0) return res.status(400).json({ error: 'Valid deposit amount required' });
      if (!chalan_number) return res.status(400).json({ error: 'Treasury chalan number required' });

      const actor = getAuthenticatedActor(req);
      const liabilityAccountId = tax_type === 'payroll' ? 'acc_tax_payable' : tax_type === 'ait' ? 'acc_ait_payable' : 'acc_vat_payable';
      const liabilityAccount = db.accounts.get(liabilityAccountId) || db.accounts.get('acc_tax_payable');
      const requestedAccId = payment_account_id || 'pmt_bank_city';
      const pmtAcc = db.paymentAccounts.get(requestedAccId);
      const creditGlAccount = db.resolveChartAccount(requestedAccId) || db.accounts.get('acc_bank')!;

      const entry = db.postJournal(
        deposit_date || new Date().toISOString().slice(0, 10),
        'tax_deposit',
        chalan_number,
        `Treasury Chalan ${chalan_number}: ${tax_type?.toUpperCase() || 'VAT'} Tax Payment to NBR${notes ? ' - ' + notes : ''}`,
        [
          {
            account_id: liabilityAccount ? liabilityAccount.id : 'acc_tax_payable',
            debit: amt,
            credit: 0,
            line_desc: `Settlement of ${tax_type?.toUpperCase() || 'VAT'} tax liability via Chalan ${chalan_number}`,
          },
          {
            account_id: creditGlAccount.id,
            debit: 0,
            credit: amt,
            line_desc: `Payment from ${pmtAcc?.account_name || creditGlAccount.name}`,
          },
        ],
        actor.id,
        actor.name,
        'deposit',
        'tax_deposit',
        chalan_number,
        'tax_payment',
        'manual',
        notes || 'Tax deposit'
      );

      res.json({ success: true, journal_entry: entry });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --- Phase 6: Accounting, Petty Cash, Daily Cash Till, Payroll & Reports (Section 15, 17, 18, 19, 40.6) ---

  // Daily Cash Register
  app.get('/api/accounting/cash-register', (req, res) => {
    res.json(db.cashRegisterLogs);
  });

  app.post('/api/accounting/cash-register/reconcile', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const log = db.reconcileDailyCashRegister({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('cash_register_reconciled', log);
      res.json(log);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Cashier / Salesperson Daily Closings
  app.get('/api/cashier-closings', (req, res) => {
    try {
      const cashierId = req.query.cashier_id as string | undefined;
      const status = req.query.status as string | undefined;
      const businessDate = req.query.business_date as string | undefined;
      const pendingReview = req.query.pending_review === 'true';

      let list = Array.from(db.cashierDailyClosings.values()).map(c => db.refreshClosingCalculations(c));

      if (cashierId) list = list.filter(c => c.cashier_id === cashierId);
      if (status) list = list.filter(c => c.status === status);
      if (businessDate) list = list.filter(c => c.business_date === businessDate);
      if (pendingReview) list = list.filter(c => c.status === 'submitted');

      list.sort((a, b) => b.business_date.localeCompare(a.business_date) || b.created_at.localeCompare(a.created_at));
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/cashier-closings/active', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cashierId = (req.query.cashier_id as string) || actor.id;
      const today = new Date().toISOString().slice(0, 10);

      // Find all closings for this cashier
      const cashierClosings = Array.from(db.cashierDailyClosings.values())
        .filter(c => c.cashier_id === cashierId)
        .map(c => db.refreshClosingCalculations(c));

      // Check for unclosed previous days
      const unclosedPreviousDays = cashierClosings.filter(
        c => (c.status === 'open' || c.status === 'rejected') && c.business_date < today
      );

      // Check for today's closing
      let activeClosing = cashierClosings.find(
        c => (c.status === 'open' || c.status === 'rejected') && c.business_date === today
      );

      // If no active day for today, but unclosed previous days exist, point to the unclosed previous day
      if (!activeClosing && unclosedPreviousDays.length > 0) {
        activeClosing = unclosedPreviousDays[0];
      }

      res.json({
        active: activeClosing || null,
        unclosedDays: unclosedPreviousDays,
        allCashierClosings: cashierClosings.sort((a, b) => b.business_date.localeCompare(a.business_date)),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/cashier-closings/start', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const closing = db.startCashierBusinessDay({
        cashier_id: req.body.cashier_id || actor.id,
        cashier_name: req.body.cashier_name || actor.name,
        business_date: req.body.business_date,
        opening_float: req.body.opening_float,
      });
      broadcastEvent('cashier_closing_updated', closing);
      res.json(closing);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/cashier-closings/:id/expense', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const closing = db.addCashierCashExpense(req.params.id, {
        category: req.body.category,
        description: req.body.description,
        amount: req.body.amount,
        receipt_reference: req.body.receipt_reference,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('cashier_closing_updated', closing);
      res.json(closing);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/cashier-closings/:id/submit', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const closing = db.submitCashierDailyClosing(req.params.id, {
        actual_cash: req.body.actual_cash,
        denominations: req.body.denominations,
        closing_notes: req.body.closing_notes,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('cashier_closing_updated', closing);
      res.json(closing);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/cashier-closings/:id/review', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const closing = db.reviewCashierDailyClosing(req.params.id, {
        action: req.body.action,
        review_notes: req.body.review_notes,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('cashier_closing_updated', closing);
      res.json(closing);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Operational Expenses & Advanced Expense Management
  app.get('/api/accounting/expenses', (req, res) => {
    if (req.query.paginated === 'true' || req.query.page || req.query.pageSize) {
      const result = db.queryExpenses(req.query);
      return res.json(result);
    }
    res.json(Array.from(db.expenses.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  app.get('/api/accounting/expenses/query', (req, res) => {
    const result = db.queryExpenses(req.query);
    res.json(result);
  });

  app.post('/api/accounting/expenses', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const exp = db.recordExpense({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('expense_recorded', exp);
      res.json(exp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/accounting/expenses/:id/void', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const reason = req.body.reason || 'Voided by user request';
      const exp = db.voidExpense(req.params.id, actor.id, actor.name, reason);
      broadcastEvent('expense_voided', exp);
      res.json(exp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Expense Categories & Subcategories
  app.get('/api/accounting/expense-categories', (req, res) => {
    const activeOnly = req.query.active_only === 'true';
    const categories = Array.from(db.expenseCategories.values()).filter(c => !activeOnly || c.active);
    res.json(categories);
  });

  app.post('/api/accounting/expense-categories', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cat = db.createExpenseCategory({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      res.json(cat);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/accounting/expense-categories/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cat = db.updateExpenseCategory(req.params.id, req.body, actor.id, actor.name);
      res.json(cat);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/accounting/expense-categories/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.deleteExpenseCategory(req.params.id, actor.id, actor.name);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Expense Templates (Frequent & Recurring)
  app.get('/api/accounting/expense-templates', (req, res) => {
    const isFrequent = req.query.is_frequent === undefined ? undefined : req.query.is_frequent === 'true';
    const isRecurring = req.query.is_recurring === undefined ? undefined : req.query.is_recurring === 'true';
    let templates = Array.from(db.expenseTemplates.values());
    if (isFrequent !== undefined) {
      templates = templates.filter(t => Boolean(t.is_frequent) === isFrequent);
    }
    if (isRecurring !== undefined) {
      templates = templates.filter(t => Boolean(t.is_recurring) === isRecurring);
    }
    res.json(templates);
  });

  app.post('/api/accounting/expense-templates', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const tpl = db.createExpenseTemplate({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      res.json(tpl);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/accounting/expense-templates/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const tpl = db.updateExpenseTemplate(req.params.id, req.body, actor.id, actor.name);
      res.json(tpl);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/accounting/expense-templates/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.deleteExpenseTemplate(req.params.id, actor.id, actor.name);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Expense Budgets & Threshold Tracking
  app.get('/api/accounting/expense-budgets', (req, res) => {
    const period = req.query.period as 'daily' | 'monthly' | undefined;
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    let budgets = db.getBudgetsWithStatus(date);
    if (period) {
      budgets = budgets.filter(b => b.period === period);
    }
    res.json(budgets);
  });

  app.post('/api/accounting/expense-budgets', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const budget = db.createExpenseBudget({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      res.json(budget);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/accounting/expense-budgets/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const budget = db.updateExpenseBudget(req.params.id, req.body, actor.id, actor.name);
      res.json(budget);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/accounting/expense-budgets/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = db.deleteExpenseBudget(req.params.id, actor.id, actor.name);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Recurring Schedules & Due Expense Tracking
  app.get('/api/accounting/expense-schedules', (req, res) => {
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    res.json(db.getRecurringSchedules(date));
  });

  // Employees
  app.get('/api/employees', (req, res) => {
    const actor = getAuthenticatedActor(req);
    res.json(Array.from(db.employees.values()).map((emp) => sanitizeEmployeeForViewer(emp, actor.user)));
  });

  app.post('/api/employees', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const emp = db.createEmployee({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      res.json(emp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/employees/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const emp = db.updateEmployee(req.params.id, req.body, actor.id, actor.name);
      res.json(emp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Payroll
  app.get('/api/accounting/payroll', (req, res) => {
    res.json(Array.from(db.payrollRecords.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  app.post('/api/accounting/payroll', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const pr = db.processPayroll({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('payroll_processed', pr);
      res.json(pr);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ==========================================
  // HR MANAGEMENT MODULE APIS
  // ==========================================

  // Dashboard & Analytics
  app.get('/api/hr/dashboard', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const stats = hrService.getDashboardStats();
    if (!canViewSalaryData(actor.user)) {
      const { monthly_payroll_estimate: _mpe, pending_advances_count: _pac, ...safeStats } = stats;
      return res.json(safeStats);
    }
    res.json(stats);
  });

  app.get('/api/hr/settings', (req, res) => {
    res.json(hrService.getSettings());
  });

  app.put('/api/hr/settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const settings = hrService.updateSettings(req.body, actor.id, actor.name);
      res.json(settings);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Departments
  app.get('/api/hr/departments', (req, res) => {
    res.json(hrService.getDepartments());
  });

  app.post('/api/hr/departments', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const dept = hrService.createDepartment(req.body, actor.id, actor.name);
      res.json(dept);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/departments/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const dept = hrService.updateDepartment(req.params.id, req.body, actor.id, actor.name);
      res.json(dept);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Designations
  app.get('/api/hr/designations', (req, res) => {
    res.json(hrService.getDesignations());
  });

  app.post('/api/hr/designations', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const des = hrService.createDesignation(req.body, actor.id, actor.name);
      res.json(des);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/designations/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const des = hrService.updateDesignation(req.params.id, req.body, actor.id, actor.name);
      res.json(des);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Branches
  app.get('/api/hr/branches', (req, res) => {
    res.json(hrService.getBranches());
  });

  app.post('/api/hr/branches', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const branch = hrService.createBranch(req.body, actor.id, actor.name);
      res.json(branch);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/branches/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const branch = hrService.updateBranch(req.params.id, req.body, actor.id, actor.name);
      res.json(branch);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Shifts
  app.get('/api/hr/shifts', (req, res) => {
    res.json(hrService.getShifts());
  });

  app.post('/api/hr/shifts', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const shift = hrService.createShift(req.body, actor.id, actor.name);
      res.json(shift);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/shifts/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const shift = hrService.updateShift(req.params.id, req.body, actor.id, actor.name);
      res.json(shift);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Holidays
  app.get('/api/hr/holidays', (req, res) => {
    res.json(hrService.getHolidays());
  });

  app.post('/api/hr/holidays', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const holiday = hrService.createHoliday(req.body, actor.id, actor.name);
      res.json(holiday);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/hr/holidays/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      hrService.deleteHoliday(req.params.id, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Employees (Enhanced HR search & directory — scoped to self for portal-only users)
  app.get('/api/hr/employees', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance']);
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      return res.json(linkedEmp ? [sanitizeEmployeeForViewer(linkedEmp, actor.user)] : []);
    }
    const { search, department_id, branch_id, status, employment_type, page, limit } = req.query;
    const result = hrService.getEmployees({
      search: search as string,
      department_id: department_id as string,
      branch_id: branch_id as string,
      employment_status: status as any,
      employment_type: employment_type as any,
      page: page ? parseInt(page as string) : undefined,
      limit: limit ? parseInt(limit as string) : undefined,
    });
    if (Array.isArray(result)) {
      return res.json(result.map((emp) => sanitizeEmployeeForViewer(emp, actor.user)));
    }
    res.json({
      ...result,
      items: Array.isArray((result as any).items)
        ? (result as any).items.map((emp: any) => sanitizeEmployeeForViewer(emp, actor.user))
        : [],
    });
  });

  app.get('/api/hr/employees/:id', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance']);
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp || req.params.id !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own employee record.' });
      }
    }
    const emp = hrService.getEmployeeById(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    res.json(sanitizeEmployeeForViewer(emp, actor.user));
  });

  app.post('/api/hr/employees', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const emp = hrService.createEmployee(req.body, actor.id, actor.name);
      broadcastEvent('employee_created', emp);
      res.json(emp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/employees/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const emp = hrService.updateEmployee(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('employee_updated', emp);
      res.json(emp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/employees/:id/documents', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const doc = hrService.addEmployeeDocument(req.params.id, req.body, actor.id, actor.name);
      res.json(doc);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/hr/employees/:id/documents/:docId', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      hrService.removeEmployeeDocument(req.params.id, req.params.docId, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Attendance
  app.get('/api/hr/attendance', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr', 'approve_attendance']);
    const { employee_id, start_date, end_date, date, month } = req.query;
    let scopedEmployeeId = employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) {
        return res.status(403).json({ error: 'Access denied: No linked employee record for this user.' });
      }
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own attendance.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getAttendance({
      employee_id: scopedEmployeeId,
      start_date: start_date as string,
      end_date: end_date as string,
      date: date as string,
      month: month as string,
    }));
  });

  app.post('/api/hr/attendance/punch', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const hasFullHr = hasHrScope(actor.user, ['manage_hr', 'approve_attendance']);
      let targetEmployeeId = req.body.employee_id;
      if (!hasFullHr) {
        const linkedEmp = resolveLinkedEmployee(actor.user);
        if (!linkedEmp) {
          return res.status(403).json({ error: 'Access denied: No employee record linked to this account.' });
        }
        if (targetEmployeeId && targetEmployeeId !== linkedEmp.id) {
          return res.status(403).json({ error: 'Access denied: You may only punch attendance for yourself.' });
        }
        targetEmployeeId = linkedEmp.id;
      }

      const record = hrService.clockPunch({
        ...req.body,
        employee_id: targetEmployeeId,
      });
      res.json(record);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/attendance/manual', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const record = hrService.manualAttendance({
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(record);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/hr/attendance/regularizations', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr', 'approve_attendance']);
    const { employee_id, status } = req.query;
    let scopedEmployeeId = employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own regularizations.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getRegularizations({
      employee_id: scopedEmployeeId,
      status: status as string,
    }));
  });

  app.post('/api/hr/attendance/regularizations', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const hasFullHr = hasHrScope(actor.user, ['manage_hr', 'approve_attendance']);
      let targetEmployeeId = req.body.employee_id;
      if (!hasFullHr) {
        const linkedEmp = resolveLinkedEmployee(actor.user);
        if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
        if (targetEmployeeId && targetEmployeeId !== linkedEmp.id) {
          return res.status(403).json({ error: 'Access denied: You may only submit regularizations for yourself.' });
        }
        targetEmployeeId = linkedEmp.id;
      }
      const reg = hrService.requestRegularization({ ...req.body, employee_id: targetEmployeeId });
      res.json(reg);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/attendance/regularizations/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const reg = hrService.reviewRegularization({
        id: req.params.id,
        status: req.body.status,
        review_notes: req.body.review_notes || req.body.review_note,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(reg);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Leave Management
  app.get('/api/hr/leaves/types', (req, res) => {
    res.json(hrService.getLeaveTypes());
  });

  app.post('/api/hr/leaves/types', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lt = hrService.createLeaveType(req.body, actor.id, actor.name);
      res.json(lt);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/leaves/types/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lt = hrService.updateLeaveType(req.params.id, req.body, actor.id, actor.name);
      res.json(lt);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/hr/leaves/requests', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr', 'approve_leave']);
    const { employee_id, status } = req.query;
    let scopedEmployeeId = employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own leave requests.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getLeaveRequests({
      employee_id: scopedEmployeeId,
      status: status as string,
    }));
  });

  app.post('/api/hr/leaves/requests', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const hasFullHr = hasHrScope(actor.user, ['manage_hr', 'approve_leave']);
      let targetEmployeeId = req.body.employee_id;
      if (!hasFullHr) {
        const linkedEmp = resolveLinkedEmployee(actor.user);
        if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
        if (targetEmployeeId && targetEmployeeId !== linkedEmp.id) {
          return res.status(403).json({ error: 'Access denied: You may only apply leave for yourself.' });
        }
        targetEmployeeId = linkedEmp.id;
      }
      const lr = hrService.applyLeave({
        ...req.body,
        employee_id: targetEmployeeId,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(lr);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/leaves/requests/:id/review', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lr = hrService.reviewLeave({
        id: req.params.id,
        action: req.body.action || (req.body.status === 'approved' ? 'manager_approve' : 'manager_reject'),
        notes: req.body.notes || req.body.review_note,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(lr);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/leaves/adjust-balance', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const bal = hrService.adjustLeaveBalance({
        employee_id: req.body.employee_id,
        leave_type_id: req.body.leave_type_id || req.body.leave_type_code,
        adjustment_days: req.body.adjustment_days,
        reason: req.body.reason,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(bal);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Salary Advances (with real accounting integration)
  app.get('/api/hr/advances', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['manage_hr', 'manage_payroll', 'view_salary_data']);
    let scopedEmployeeId = req.query.employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own salary advances.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getSalaryAdvances(scopedEmployeeId));
  });

  app.post('/api/hr/advances/request', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const hasFullHr = hasHrScope(actor.user, ['manage_hr', 'manage_payroll']);
      let targetEmployeeId = req.body.employee_id;
      if (!hasFullHr) {
        const linkedEmp = resolveLinkedEmployee(actor.user);
        if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
        if (targetEmployeeId && targetEmployeeId !== linkedEmp.id) {
          return res.status(403).json({ error: 'Access denied: You may only request a salary advance for yourself.' });
        }
        targetEmployeeId = linkedEmp.id;
      }
      const adv = hrService.requestSalaryAdvance({
        ...req.body,
        employee_id: targetEmployeeId,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(adv);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/advances/:id/disburse', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const adv = hrService.disburseSalaryAdvance({
        advance_id: req.params.id,
        payment_account_id: req.body.payment_account_id || req.body.payment_method_id || 'acc_cash',
        payment_date: req.body.payment_date,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('advance_disbursed', adv);
      res.json(adv);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Advanced Automated Payroll Processing
  app.get('/api/hr/payroll/calculate', (req, res) => {
    try {
      const month = (req.query.month as string) || new Date().toISOString().slice(0, 7);
      const records = hrService.calculateMonthlyPayroll(month);
      res.json(records);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/payroll/override', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const pr = hrService.manualOverridePayrollLine({
        payroll_month: req.body.payroll_month || req.body.month,
        employee_id: req.body.employee_id,
        bonus_commission: Number(req.body.bonus_commission || 0),
        extra_deductions: Number(req.body.extra_deductions || 0),
        override_reason: req.body.override_reason || req.body.reason || 'Manual line adjustment',
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(pr);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/payroll/finalize', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const month = req.body.month;
      const paymentMethodId = req.body.payment_method_id || req.body.payment_account_id || 'acc_cash';
      const results = hrService.finalizePayrollRun({
        payroll_month: month,
        payment_account_id: paymentMethodId,
        actor_id: actor.id,
        actor_name: actor.name,
        notes: req.body.notes,
      });
      broadcastEvent('payroll_batch_finalized', { month, run: results });
      res.json(results);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Recruitment
  app.get('/api/hr/recruitment/jobs', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const jobs = hrService.getJobRequisitions();
    if (!canViewSalaryData(actor.user)) {
      return res.json(jobs.map(({ salary_range: _sr, ...job }) => job));
    }
    res.json(jobs);
  });

  app.post('/api/hr/recruitment/jobs', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const job = hrService.createJobRequisition(req.body, actor.id, actor.name);
      res.json(job);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/recruitment/jobs/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const job = hrService.updateJobRequisition(req.params.id, req.body, actor.id, actor.name);
      res.json(job);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/hr/recruitment/candidates', (req, res) => {
    const { job_id } = req.query;
    res.json(hrService.getJobCandidates(job_id as string));
  });

  app.post('/api/hr/recruitment/candidates', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cand = hrService.createJobCandidate(req.body, actor.id, actor.name);
      res.json(cand);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/recruitment/candidates/:id/stage', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cand = hrService.updateCandidateStage(req.params.id, req.body.stage, req.body.notes, actor.id, actor.name);
      res.json(cand);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/recruitment/candidates/:id/hire', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const emp = hrService.hireCandidate(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('employee_created', emp);
      res.json(emp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Performance
  app.get('/api/hr/performance/goals', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr']);
    let scopedEmployeeId = req.query.employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own goals.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getGoals(scopedEmployeeId));
  });

  app.post('/api/hr/performance/goals', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const goal = hrService.createGoal(req.body, actor.id, actor.name);
      res.json(goal);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/performance/goals/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const goal = hrService.updateGoal(req.params.id, req.body, actor.id, actor.name);
      res.json(goal);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/hr/performance/reviews', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const hasFullHr = hasHrScope(actor.user, ['view_hr_module', 'manage_hr']);
    let scopedEmployeeId = req.query.employee_id as string | undefined;
    if (!hasFullHr) {
      const linkedEmp = resolveLinkedEmployee(actor.user);
      if (!linkedEmp) return res.status(403).json({ error: 'Access denied: No linked employee record.' });
      if (scopedEmployeeId && scopedEmployeeId !== linkedEmp.id) {
        return res.status(403).json({ error: 'Access denied: You may only view your own performance reviews.' });
      }
      scopedEmployeeId = linkedEmp.id;
    }
    res.json(hrService.getPerformanceReviews(scopedEmployeeId));
  });

  app.post('/api/hr/performance/reviews', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const review = hrService.createPerformanceReview(req.body, actor.id, actor.name);
      res.json(review);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Offboarding & Settlements
  app.get('/api/hr/exits', (req, res) => {
    const actor = getAuthenticatedActor(req);
    const exits = hrService.getExits();
    if (!canViewSalaryData(actor.user)) {
      return res.json(
        exits.map(({ settlement: _s, ...rest }: any) => {
          const { base_salary: _bs, advance_remaining: _ar, ...safeExit } = rest;
          return safeExit;
        })
      );
    }
    res.json(exits);
  });

  app.post('/api/hr/exits/initiate', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const exit = hrService.initiateExit({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      res.json(exit);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/hr/exits/:id/clearance', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const exit = hrService.updateExitClearance({
        exit_id: req.params.id,
        item_index: req.body.item_index !== undefined ? Number(req.body.item_index) : 0,
        cleared: Boolean(req.body.cleared ?? true),
        notes: req.body.notes || req.body.remarks,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(exit);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/hr/exits/:id/settle', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const exit = hrService.settleExit({
        exit_id: req.params.id,
        unpaid_salary: Number(req.body.unpaid_salary || 0),
        leave_encashment_days: Number(req.body.leave_encashment_days || 0),
        leave_encashment_amount: Number(req.body.leave_encashment_amount || 0),
        loan_deductions: Number(req.body.loan_deductions || 0),
        other_adjustments: Number(req.body.other_adjustments || 0),
        payment_account_id: req.body.payment_account_id || req.body.payment_method_id || 'acc_cash',
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('employee_settled', exit);
      res.json(exit);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/hr/exits/:id/calculate-fnf', (req, res) => {
    try {
      const fnf = hrService.calculateExitFnF(req.params.id);
      res.json(fnf);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // HR Notifications
  app.get('/api/hr/notifications', (req, res) => {
    res.json(db.notifications || []);
  });

  // --- Phase 8: Approval Workflow Engine & System Alerts (Section 21, 23, 40.8) ---
  app.get('/api/approvals', (req, res) => {
    const list = Array.from(db.approvalRequests.values()).sort((a, b) => b.requested_at.localeCompare(a.requested_at));
    res.json({
      requests: list,
      summary: db.getApprovalRequestsSummary(),
    });
  });

  app.post('/api/approvals', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const request = db.createApprovalRequest({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('approval_request_created', request);
      res.json(request);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/approvals/:id/review', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { decision, review_notes } = req.body;
      const request = db.reviewApprovalRequest(req.params.id, decision, review_notes, actor.id, actor.name);
      broadcastEvent('approval_request_reviewed', request);
      res.json(request);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --- Phase 9: Dynamic Pricing & Competitor Tracking (Section 22, 40.9) ---

  // Pricing Rules
  app.get('/api/pricing/rules', (req, res) => {
    res.json(Array.from(db.pricingRules.values()));
  });

  app.post('/api/pricing/rules', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const rule = db.createOrUpdatePricingRule(req.body, actor.id, actor.name);
      broadcastEvent('pricing_rule_updated', rule);
      res.json(rule);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Market Intelligence Workspace & Competitor Matrix API
  app.get('/api/pricing/market-intelligence', (_req, res) => {
    res.json(getMarketIntelligenceWorkspace(db));
  });

  // Competitor Prices
  app.get('/api/pricing/competitors', (_req, res) => {
    res.json(
      Array.from(db.competitorPrices.values()).sort((a, b) =>
        String(b.recorded_at || '').localeCompare(String(a.recorded_at || ''))
      )
    );
  });

  app.post('/api/pricing/competitors', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const rec = upsertMarketCompetitorPrice(db, {
        ...req.body,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('competitor_price_logged', rec);
      res.json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/pricing/competitors/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      if (!db.competitorPrices.has(req.params.id)) {
        return res.status(404).json({ error: 'Competitor price entry not found' });
      }
      const rec = upsertMarketCompetitorPrice(db, {
        ...req.body,
        id: req.params.id,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      broadcastEvent('competitor_price_logged', rec);
      res.json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/pricing/competitors/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      db.deleteCompetitorPrice(req.params.id, actor.id, actor.name);
      broadcastEvent('competitor_price_deleted', { id: req.params.id });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Competitor Metadata Management (Add, Rename, Deactivate, Reorder, Delete Competitors)
  app.get('/api/pricing/competitors-meta', (_req, res) => {
    res.json(getSortedCompetitors(db));
  });

  app.post('/api/pricing/competitors-meta', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const comp = createMarketCompetitor(db, req.body.name, actor.id, actor.name);
      broadcastEvent('competitor_meta_updated', comp);
      res.json(comp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/pricing/competitors-meta/reorder', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const list = reorderMarketCompetitors(db, req.body.ordered_ids, actor.id, actor.name);
      broadcastEvent('competitor_meta_updated', { reordered: true });
      res.json(list);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/pricing/competitors-meta/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const comp = updateMarketCompetitor(
        db,
        req.params.id,
        {
          name: req.body.name,
          is_active: req.body.is_active,
          sort_order: req.body.sort_order,
        },
        actor.id,
        actor.name
      );
      broadcastEvent('competitor_meta_updated', comp);
      res.json(comp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/pricing/competitors-meta/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      deleteMarketCompetitor(db, req.params.id, actor.id, actor.name);
      broadcastEvent('competitor_meta_deleted', { id: req.params.id });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Tracked Products for Market Intelligence
  app.get('/api/pricing/tracked-products', (_req, res) => {
    res.json({
      tracked_product_ids: Array.from(db.trackedProductIds.values()).filter((pid) =>
        db.products.has(pid)
      ),
      items: getTrackedProductsList(db),
    });
  });

  app.post('/api/pricing/tracked-products', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const productId = String(req.body?.product_id || '').trim();
      if (!productId) {
        return res.status(400).json({ error: 'product_id is required' });
      }
      db.addTrackedProduct(productId, actor.id, actor.name);
      broadcastEvent('market_tracked_product_updated', { product_id: productId });
      res.json({
        success: true,
        product_id: productId,
        tracked_product_ids: Array.from(db.trackedProductIds.values()).filter((pid) =>
          db.products.has(pid)
        ),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/pricing/tracked-products/:productId', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      db.removeTrackedProduct(req.params.productId, actor.id, actor.name);
      broadcastEvent('market_tracked_product_updated', { product_id: req.params.productId });
      res.json({
        success: true,
        tracked_product_ids: Array.from(db.trackedProductIds.values()).filter((pid) =>
          db.products.has(pid)
        ),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Market Intelligence Global Settings
  app.get('/api/pricing/market-settings', (_req, res) => {
    res.json({
      suggested_price_adjustment_percent: Number(db.settings?.suggested_price_adjustment_percent ?? 0),
    });
  });

  app.put('/api/pricing/market-settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      db.updateMarketSettings(req.body.suggested_price_adjustment_percent, actor.id, actor.name);
      broadcastEvent('market_settings_updated', {
        suggested_price_adjustment_percent: db.settings.suggested_price_adjustment_percent,
      });
      res.json({
        suggested_price_adjustment_percent: Number(db.settings.suggested_price_adjustment_percent ?? 0),
        settings: db.settings,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Pricing Campaigns
  app.get('/api/pricing/campaigns', (req, res) => {
    res.json(Array.from(db.pricingCampaigns.values()).sort((a, b) => b.start_date.localeCompare(a.start_date)));
  });

  app.post('/api/pricing/campaigns', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const campaign = db.createPricingCampaign({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('pricing_campaign_created', campaign);
      res.json(campaign);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/pricing/campaigns/:id/toggle', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const cmp = db.togglePricingCampaign(req.params.id, req.body.active, actor.id, actor.name);
      broadcastEvent('pricing_campaign_toggled', cmp);
      res.json(cmp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Repricing Suggestions & Repricing Application
  app.get('/api/pricing/suggestions', (req, res) => {
    const viewer = getAuthenticatedUser(req);
    const canViewCost = Boolean(viewer && hasEffectiveCapability(viewer, 'view_cost_margin'));
    const suggestions = db.generateRepricingSuggestions();
    if (!canViewCost) {
      return res.json(
        suggestions.map((s) => {
          const {
            cost_price: _cp,
            floor_price: _fp,
            projected_margin_percent: _pm,
            retail_margin_percent: _rm,
            wholesale_margin_percent: _wm,
            ...rest
          } = s;
          return rest;
        })
      );
    }
    res.json(suggestions);
  });

  app.post('/api/pricing/apply', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const {
        product_id,
        new_price,
        new_selling_price,
        new_wholesale_price,
        wholesale_type,
        avg_cost,
        purchase_cost,
        landing_cost,
        vat_tax,
        reason,
        is_manual,
      } = req.body;
      const canViewCost = hasEffectiveCapability(actor.user, 'view_cost_margin');
      if (
        (avg_cost !== undefined || purchase_cost !== undefined || landing_cost !== undefined || vat_tax !== undefined) &&
        !canViewCost
      ) {
        return res.status(403).json({
          error: 'Access denied: view_cost_margin capability required to modify landed cost.',
        });
      }
      const targetRetail =
        new_selling_price !== undefined
          ? new_selling_price
          : new_price !== undefined
          ? new_price
          : undefined;
      const result = db.applyRepricingDecision({
        product_id,
        new_selling_price: targetRetail !== undefined ? Number(targetRetail) : undefined,
        new_wholesale_price:
          new_wholesale_price !== undefined && new_wholesale_price !== null
            ? Number(new_wholesale_price)
            : undefined,
        wholesale_type,
        avg_cost: avg_cost !== undefined && avg_cost !== null && avg_cost !== '' ? Number(avg_cost) : undefined,
        purchase_cost: purchase_cost !== undefined && purchase_cost !== null && purchase_cost !== '' ? Number(purchase_cost) : undefined,
        landing_cost: landing_cost !== undefined && landing_cost !== null && landing_cost !== '' ? Number(landing_cost) : undefined,
        vat_tax: vat_tax !== undefined && vat_tax !== null && vat_tax !== '' ? Number(vat_tax) : undefined,
        reason,
        is_manual: Boolean(is_manual),
        actor_id: actor.id,
        actor_name: actor.name,
      });
      const prod = result.product;
      if (result.retail_changed || result.wholesale_changed) {
        db.pushPriceChangedNotification({
          product_id: prod.id,
          product_name: prod.display_name,
          old_price: result.previous_selling_price,
          new_price: prod.selling_price,
          old_wholesale_price: result.previous_wholesale_price,
          new_wholesale_price: prod.wholesale_price ?? 0,
          actor_name: actor.name,
        });
        broadcastEvent('product_repriced', sanitizeProductForViewer(prod, actor.user));
        broadcastEvent('price_updated', {
          product_id: prod.id,
          product_name: prod.display_name,
          sku: prod.sku,
          previous_selling_price: result.previous_selling_price,
          new_selling_price: prod.selling_price,
          previous_wholesale_price: result.previous_wholesale_price ?? 0,
          new_wholesale_price: prod.wholesale_price ?? 0,
          updated_at: prod.price_updated_at,
        });
      }
      res.json(sanitizeProductForViewer(prod, actor.user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 8. Audit Log
  app.get('/api/audit-log', (req, res) => {
    const { user_id, action, entity_type, search } = req.query;
    let logs = [...db.auditLogs];

    if (user_id) {
      logs = logs.filter(l => l.user_id === user_id);
    }
    if (action) {
      logs = logs.filter(l => l.action === action);
    }
    if (entity_type) {
      logs = logs.filter(l => l.entity_type === entity_type);
    }
    if (search) {
      const q = (search as string).toLowerCase();
      logs = logs.filter(l =>
        l.user_name.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        JSON.stringify(l.details || {}).toLowerCase().includes(q)
      );
    }

    res.json(logs);
  });

  // 8b. Warehouses
  app.get('/api/warehouses', (req, res) => {
    res.json(Array.from(db.warehouses.values()));
  });

  // 9. Settings
  app.get('/api/settings', (req, res) => {
    res.json(db.settings);
  });

  app.put('/api/settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const {
        inside_dhaka_delivery,
        outside_dhaka_delivery,
        business_name,
        phone,
        address,
        invoice_note_cod,
        invoice_note_prepaid,
        max_testers_per_order,
        pos_draft_hold_minutes,
        duplicate_order_window_hours,
        price_highlight_duration_hours,
      } = req.body;
      if (inside_dhaka_delivery !== undefined) db.settings.inside_dhaka_delivery = Number(inside_dhaka_delivery);
      if (outside_dhaka_delivery !== undefined) db.settings.outside_dhaka_delivery = Number(outside_dhaka_delivery);
      if (business_name) db.settings.business_name = business_name;
      if (phone) db.settings.phone = phone;
      if (address) db.settings.address = address;
      if (invoice_note_cod !== undefined) db.settings.invoice_note_cod = String(invoice_note_cod);
      if (invoice_note_prepaid !== undefined) db.settings.invoice_note_prepaid = String(invoice_note_prepaid);
      if (price_highlight_duration_hours !== undefined) {
        const hrs = Number(price_highlight_duration_hours);
        if (Number.isFinite(hrs) && hrs >= 1) db.settings.price_highlight_duration_hours = Math.floor(hrs);
      }
      if (req.body?.membership && typeof req.body.membership === 'object') {
        db.updateMembershipSettings(req.body.membership, actor.id, actor.name);
      }
      if (max_testers_per_order !== undefined) {
        const parsed = Number(max_testers_per_order);
        if (!Number.isFinite(parsed) || parsed < 0) {
          return res.status(400).json({ error: 'max_testers_per_order must be a non-negative number.' });
        }
        db.settings.max_testers_per_order = Math.floor(parsed);
      }
      if (pos_draft_hold_minutes !== undefined) {
        const holdMins = Number(pos_draft_hold_minutes);
        if (!Number.isFinite(holdMins) || holdMins < 1 || holdMins > 1440) {
          return res.status(400).json({ error: 'pos_draft_hold_minutes must be between 1 and 1440 minutes.' });
        }
        db.settings.pos_draft_hold_minutes = Math.floor(holdMins);
      }
      if (duplicate_order_window_hours !== undefined) {
        const dupHours = Number(duplicate_order_window_hours);
        if (!Number.isFinite(dupHours) || dupHours < 1 || dupHours > 720) {
          return res.status(400).json({ error: 'duplicate_order_window_hours must be between 1 and 720 hours.' });
        }
        db.settings.duplicate_order_window_hours = Math.floor(dupHours);
      }

      db.logAudit(actor.id, actor.name, 'settings_updated', 'settings', 'company', 'Updated company settings');
      res.json(db.settings);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Phase 10: Security, 2FA, Backups & System Health (Section 31, 40.10) ---

  // Security Settings (Owner only)
  app.use('/api/security', requireOwner);

  app.get('/api/security/settings', (req, res) => {
    res.json(db.securitySettings);
  });

  app.put('/api/security/settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { actor_id: _aid, actor_name: _aname, ...settings } = req.body;
      const updated = db.updateSecuritySettings(settings, actor.id, actor.name);
      broadcastEvent('security_settings_updated', updated);
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 2FA TOTP Setup & Verification
  app.post('/api/security/2fa/setup', (req, res) => {
    try {
      const { user_id } = req.body;
      const setup = db.generate2FASetup(user_id);
      res.json(setup);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/security/2fa/verify', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const user = db.verifyAndEnable2FA({ ...req.body, actor_id: actor.id, actor_name: actor.name });
      broadcastEvent('user_2fa_updated', { id: user.id, enabled: true });
      res.json(sanitizeUser(user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/security/2fa/disable', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { user_id } = req.body;
      const user = db.disable2FA(user_id, actor.id, actor.name);
      broadcastEvent('user_2fa_updated', { id: user.id, enabled: false });
      res.json(sanitizeUser(user));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Automated Backups & Disaster Recovery
  app.get('/api/backups', (req, res) => {
    res.json(db.backups);
  });

  app.post('/api/backups/create', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const snapshot = db.createFullDatabaseBackup(actor.id, actor.name);
      broadcastEvent('backup_created', snapshot);
      res.json(snapshot);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/backups/:id/download', (req, res) => {
    try {
      const data = db.getBackupSnapshotData(req.params.id);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename=mirage_backup_${req.params.id}.json`);
      res.json(data);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/backups/restore', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { snapshot_data } = req.body;
      const result = db.restoreDatabaseFromSnapshot(snapshot_data, actor.id, actor.name);
      broadcastEvent('database_restored', result);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/cloud-sync/state', (_req, res) => {
    try {
      res.json(db.exportStateForCloudSync());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/cloud-sync/state', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { state } = req.body || {};
      db.importStateFromCloudSync(state);
      db.logAudit(actor.id, actor.name, 'cloud_sync_restore', 'system', 'firestore', 'Restored ERP state from Firebase Firestore cloud sync');
      broadcastEvent('database_restored', { source: 'firestore' });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // System Health Monitor
  app.get('/api/system/health', (req, res) => {
    res.json(db.getSystemHealth());
  });

  // 10. Packaging Materials (Operations)
  app.get('/api/packaging/materials', (req, res) => {
    try {
      const user = getAuthenticatedUser(req);
      const stripCostFields = !user || !hasEffectiveCapability(user, 'view_cost_margin');
      const mats = Array.from(db.packagingMaterials.values()) as PackagingMaterial[];
      const enriched = mats.map(m => {
        const grams_per_piece = m.grams_per_piece || 0;
        const pieces_per_kg = grams_per_piece > 0 ? Number((1000 / grams_per_piece).toFixed(2)) : 0;
        const copy = {
          ...m,
          available: m.on_hand - m.reserved,
          status: db.getPackagingStockStatus(m),
          grams_per_piece,
          pieces_per_kg,
        };
        if (stripCostFields) {
          // Omit unit_cost and every cost or value field
          for (const key of Object.keys(copy)) {
            if (key.includes('cost') || key.includes('value') || key === 'unit_cost') {
              delete (copy as any)[key];
            }
          }
        }
        return copy;
      });
      res.json(enriched);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/packaging/materials', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      if (
        !hasEffectiveCapability(actor.user, 'manage_packaging_rules') &&
        (req.body.grams_per_piece !== undefined || req.body.conversion !== undefined)
      ) {
        return res.status(403).json({ error: 'Access denied: Setting conversion rules requires manage_packaging_rules capability.' });
      }
      const {
        name,
        barcode,
        sku,
        category,
        unit,
        reorder_level,
        unit_cost,
        notes,
        opening_stock,
        track_scan,
        grams_per_piece,
        conversion,
      } = req.body;
      if (!name || !category) {
        return res.status(400).json({ error: 'Name and category are required' });
      }
      const mat = db.createPackagingMaterial({
        name,
        barcode,
        sku,
        category,
        unit: unit || 'piece',
        reorder_level: reorder_level || 10,
        unit_cost: unit_cost || 0,
        notes,
        opening_stock: opening_stock || 0,
        track_scan,
        grams_per_piece,
        conversion,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(mat);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/packaging/materials/:id', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      if (
        !hasEffectiveCapability(actor.user, 'manage_packaging_rules') &&
        (req.body.grams_per_piece !== undefined || req.body.conversion !== undefined)
      ) {
        return res.status(403).json({ error: 'Access denied: Modifying conversion rules requires manage_packaging_rules capability.' });
      }
      const {
        name,
        barcode,
        sku,
        category,
        unit,
        reorder_level,
        unit_cost,
        notes,
        active,
        track_scan,
        grams_per_piece,
        conversion,
      } = req.body;
      const mat = db.updatePackagingMaterial(
        id,
        {
          name,
          barcode,
          sku,
          category,
          unit,
          reorder_level,
          unit_cost,
          notes,
          active,
          track_scan,
          grams_per_piece,
          conversion,
        },
        actor.id,
        actor.name
      );
      if (!mat) return res.status(404).json({ error: 'Material not found' });
      res.json(mat);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/packaging/materials/:id', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const success = db.deletePackagingMaterial(id, actor.id, actor.name);
      if (!success) return res.status(404).json({ error: 'Material not found' });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/packaging/materials/:id/restore', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const success = db.restorePackagingMaterial(id, actor.id, actor.name);
      if (!success) return res.status(404).json({ error: 'Material not found' });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/packaging/convert', (req, res) => {
    try {
      const material_id = req.query.material_id as string;
      const kg = Number(req.query.kg) || 0;

      let grams_per_piece = 0;

      if (req.query.method) {
        const method = req.query.method as 'dimensions' | 'sample';
        const width_cm = req.query.width_cm ? Number(req.query.width_cm) : undefined;
        const length_cm = req.query.length_cm ? Number(req.query.length_cm) : undefined;
        const thickness_micron = req.query.thickness_micron ? Number(req.query.thickness_micron) : undefined;
        const polymer = req.query.polymer as 'LDPE' | 'HDPE' | 'PP' | undefined;
        const sample_pieces = req.query.sample_pieces ? Number(req.query.sample_pieces) : undefined;
        const sample_grams = req.query.sample_grams ? Number(req.query.sample_grams) : undefined;

        grams_per_piece = db.calculatePackagingConversion({
          method,
          width_cm,
          length_cm,
          thickness_micron,
          polymer,
          sample_pieces,
          sample_grams
        });
      } else if (material_id) {
        const mat = db.packagingMaterials.get(material_id);
        if (mat) {
          grams_per_piece = mat.grams_per_piece || 0;
        }
      }

      if (grams_per_piece <= 0) {
        return res.status(400).json({ error: 'Valid conversion or material_id required' });
      }

      const pieces_per_kg = Number((1000 / grams_per_piece).toFixed(2));
      const pieces = Math.floor(kg * pieces_per_kg);

      res.json({ pieces_per_kg, pieces });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/packaging/movements', (req, res) => {
    try {
      const { material_id, reason, date_from, date_to, from, to } = req.query;
      let movements = [...db.packagingStockMovements];
      if (material_id) movements = movements.filter(m => m.material_id === material_id);
      if (reason) movements = movements.filter(m => m.reason === reason);
      const start = date_from || from;
      const end = date_to || to;
      if (start) movements = movements.filter(m => (m.effective_at || m.created_at).slice(0, 10) >= String(start));
      if (end) movements = movements.filter(m => (m.effective_at || m.created_at).slice(0, 10) <= String(end));
      movements.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      res.json(movements);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Packaging Rules
  app.get('/api/packaging/rules', (req, res) => {
    res.json(db.getPackagingRules());
  });

  app.post('/api/packaging/rules', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { name, min_pieces, max_pieces, material_id, quantity, active } = req.body;
      if (!name || min_pieces === undefined || !material_id || !quantity) {
        return res.status(400).json({ error: 'name, min_pieces, material_id, and quantity are required' });
      }
      const rule = db.createPackagingRule({
        name,
        min_pieces: Number(min_pieces),
        max_pieces: max_pieces !== undefined && max_pieces !== null ? Number(max_pieces) : null,
        material_id,
        quantity: Number(quantity),
        active,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(rule);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/packaging/rules/:id', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const { name, min_pieces, max_pieces, material_id, quantity, active } = req.body;
      const rule = db.updatePackagingRule(
        id,
        {
          name,
          min_pieces: min_pieces !== undefined ? Number(min_pieces) : undefined,
          max_pieces: max_pieces !== undefined ? (max_pieces !== null ? Number(max_pieces) : null) : undefined,
          material_id,
          quantity: quantity !== undefined ? Number(quantity) : undefined,
          active,
        },
        actor.id,
        actor.name
      );
      if (!rule) return res.status(404).json({ error: 'Rule not found' });
      res.json(rule);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/packaging/rules/:id', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const success = db.deletePackagingRule(id, actor.id, actor.name);
      if (!success) return res.status(404).json({ error: 'Rule not found' });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Packaging Counts
  app.get('/api/packaging/counts', (req, res) => {
    res.json(db.getPackagingCounts());
  });

  app.post('/api/packaging/counts', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { counted_at, notes, items } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'items array is required' });
      }
      const countRecord = db.recordPackagingCount({
        counted_at,
        notes,
        items,
        actor_id: actor.id,
        actor_name: actor.name,
      });
      res.json(countRecord);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/packaging/counts/:id/void', (req, res) => {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const actor = getAuthenticatedActor(req);
      const countRecord = db.voidCount(id, reason, actor);
      broadcastEvent('packaging_count_voided', countRecord);
      res.json(countRecord);
    } catch (err: any) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  // Packaging Settings
  app.get('/api/packaging/settings', (req, res) => {
    res.json(db.getPackagingSettings());
  });

  app.put('/api/packaging/settings', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { cover_days } = req.body;
      const settings = db.updatePackagingSettings({ cover_days: Number(cover_days) }, actor.id, actor.name);
      res.json(settings);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Packaging Reports & Buy-List
  app.get('/api/packaging/reports/usage', (req, res) => {
    try {
      const { month, start_date } = req.query;
      const targetMonth = (month as string) || (start_date ? (start_date as string).slice(0, 7) : new Date().toISOString().slice(0, 7));
      const report = db.getPackagingUsageReport({
        month: targetMonth,
      });
      res.json(report);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Explicit mapping for /api/packaging/report as per prompt
  app.get('/api/packaging/report', (req, res) => {
    try {
      const month = req.query.month as string || new Date().toISOString().slice(0, 7);
      const report = db.getPackagingUsageReport({
        month,
      });
      res.json(report);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/packaging/report/close', (req, res) => {
    try {
      const { month } = req.body;
      if (!month) {
        return res.status(400).json({ error: 'month parameter is required' });
      }
      const actor = getAuthenticatedActor(req);
      const closeRecord = db.closeMonth(month, actor);
      broadcastEvent('packaging_month_closed', closeRecord);
      res.json(closeRecord);
    } catch (err: any) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/packaging/buy-list', (req, res) => {
    try {
      const { cover_days } = req.query;
      const buyList = db.getPackagingBuyList({
        cover_days: cover_days ? Number(cover_days) : undefined,
      });
      res.json(buyList);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Packaging Purchases
  app.get('/api/packaging/purchases', (req, res) => {
    try {
      const { from, to, status } = req.query;
      const purchases = db.listPurchases({
        from: from as string,
        to: to as string,
        status: status as string
      });
      res.json(purchases);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/packaging/purchases', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const purchase = db.createPurchase(req.body, actor);
      broadcastEvent('packaging_purchase_created', purchase);
      res.json(purchase);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/packaging/purchases/:id', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const purchase = db.updatePurchase(id, req.body, actor);
      broadcastEvent('packaging_purchase_updated', purchase);
      res.json(purchase);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/packaging/purchases/:id/void', (req, res) => {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const actor = getAuthenticatedActor(req);
      const purchase = db.voidPurchase(id, reason, actor);
      broadcastEvent('packaging_purchase_voided', purchase);
      res.json(purchase);
    } catch (err: any) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  // Packaging Adjustments
  app.post('/api/packaging/adjustments', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const movement = db.createAdjustment(req.body, actor);
      broadcastEvent('packaging_adjustment_recorded', movement);
      res.json(movement);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/packaging/movements/:id/reverse', (req, res) => {
    try {
      const { id } = req.params;
      const actor = getAuthenticatedActor(req);
      const reversal = db.reverseMovement(id, actor);
      broadcastEvent('packaging_adjustment_reversed', reversal);
      res.json(reversal);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Ledger Invariant Verification
  app.get('/api/packaging/ledger-check', (req, res) => {
    try {
      const mismatched = db.verifyLedger();
      res.json({ mismatched });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 11. Notifications
  app.get('/api/notifications', (req, res) => {
    res.json(db.notifications);
  });

  app.post('/api/notifications/mark-read', (req, res) => {
    db.notifications.forEach(n => (n.read = true));
    res.json({ success: true });
  });

  // ==========================================================================
  // PHASE: CRM & RELATIONSHIP MANAGEMENT ENDPOINTS
  // ==========================================================================

  // Dashboard Aggregates
  app.get('/api/crm/dashboard', (req, res) => {
    try {
      res.json(crmService.getDashboardSummary());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Leads & Pipeline
  app.get('/api/crm/leads', (req, res) => {
    try {
      const { stage, source, search, assigned_to } = req.query;
      res.json(crmService.getLeads({
        stage: stage as string,
        source: source as string,
        search: search as string,
        assigned_to: assigned_to as string,
      }));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/crm/leads/:id', (req, res) => {
    const lead = crmService.getLeadById(req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    res.json(lead);
  });

  app.post('/api/crm/leads', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lead = crmService.createLead(req.body, actor.id, actor.name);
      broadcastEvent('crm_lead_created', lead);
      res.json(lead);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/leads/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lead = crmService.updateLead(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('crm_lead_updated', lead);
      res.json(lead);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/leads/:id/stage', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const lead = crmService.changeLeadStage(req.params.id, req.body.stage, req.body.lost_reason, actor.id, actor.name);
      broadcastEvent('crm_lead_stage_changed', lead);
      res.json(lead);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/leads/:id/convert', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const result = crmService.convertLeadToOrder(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('order_created', result.order);
      broadcastEvent('crm_lead_updated', result.lead);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Interactions
  app.get('/api/crm/interactions', (req, res) => {
    try {
      const { customer_id, lead_id } = req.query;
      res.json(crmService.getInteractions(customer_id as string, lead_id as string));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/interactions', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const interaction = crmService.logInteraction(req.body, actor.id, actor.name);
      broadcastEvent('crm_interaction_logged', interaction);
      res.json(interaction);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Tasks & Follow-ups
  app.get('/api/crm/tasks', (req, res) => {
    try {
      const { status, assigned_to, priority, customer_id, lead_id } = req.query;
      res.json(crmService.getTasks({
        status: status as string,
        assigned_to: assigned_to as string,
        priority: priority as string,
        customer_id: customer_id as string,
        lead_id: lead_id as string,
      }));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/tasks', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const task = crmService.createTask(req.body, actor.id, actor.name);
      broadcastEvent('crm_task_created', task);
      res.json(task);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/tasks/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const task = crmService.updateTask(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('crm_task_updated', task);
      res.json(task);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/tasks/:id/complete', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const task = crmService.completeTask(req.params.id, req.body.notes, actor.id, actor.name);
      broadcastEvent('crm_task_updated', task);
      res.json(task);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/tasks/:id/snooze', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const task = crmService.snoozeTask(req.params.id, req.body.snoozed_until, actor.id, actor.name);
      broadcastEvent('crm_task_updated', task);
      res.json(task);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Customer 360 & Timeline
  app.get('/api/crm/customers/:id/360', (req, res) => {
    try {
      const data = crmService.getCustomer360(req.params.id);
      if (!data) return res.status(404).json({ error: 'Customer not found' });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/crm/customers/:id/timeline', (req, res) => {
    try {
      res.json(crmService.getCustomerTimeline(req.params.id));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Lifecycle
  app.post('/api/crm/customers/:id/lifecycle/override', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const { status, reason } = req.body;
      const record = crmService.overrideLifecycle(req.params.id, status, reason, actor.id, actor.name);
      res.json(record);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/customers/:id/lifecycle/clear', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const record = crmService.clearLifecycleOverride(req.params.id, actor.id, actor.name);
      res.json(record);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Customer Preferences
  app.get('/api/crm/customers/:id/preferences', (req, res) => {
    try {
      res.json(crmService.getPreferences(req.params.id));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/crm/customers/:id/preferences', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const pref = crmService.updatePreferences(req.params.id, req.body, actor.id, actor.name);
      res.json(pref);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Tags & Bulk Tagging
  app.get('/api/crm/tags', (req, res) => {
    try {
      res.json(crmService.getTags());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/tags', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const tag = crmService.createTag(req.body.name, req.body.color, actor.id, actor.name);
      res.json(tag);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/customers/:id/tags', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      crmService.addTagToCustomer(req.params.id, req.body.tag_id, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/crm/customers/:id/tags/:tag_id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      crmService.removeTagFromCustomer(req.params.id, req.params.tag_id, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/customers/bulk-tag', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      crmService.bulkTagCustomers(req.body.customer_ids, req.body.tag_ids, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Segments & CSV Export
  app.post('/api/crm/segments/filter', (req, res) => {
    try {
      const list = crmService.filterCustomers(req.body);
      res.json(list);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/segments/export', (req, res) => {
    try {
      const csv = crmService.exportSegmentCSV(req.body);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="mirage_customer_segment.csv"');
      res.send(csv);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Tickets & Customer Service
  app.get('/api/crm/tickets', (req, res) => {
    try {
      const { status, priority, customer_id } = req.query;
      res.json(crmService.getTickets({
        status: status as string,
        priority: priority as string,
        customer_id: customer_id as string,
      }));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/tickets', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const ticket = crmService.createTicket(req.body, actor.id, actor.name);
      broadcastEvent('crm_ticket_created', ticket);
      res.json(ticket);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/tickets/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const ticket = crmService.updateTicket(req.params.id, req.body, actor.id, actor.name);
      broadcastEvent('crm_ticket_updated', ticket);
      res.json(ticket);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/tickets/:id/resolve', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const ticket = crmService.resolveTicket(req.params.id, req.body.resolution_notes, actor.id, actor.name);
      broadcastEvent('crm_ticket_updated', ticket);
      res.json(ticket);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Feedback
  app.get('/api/crm/feedback', (req, res) => {
    try {
      res.json(crmService.getFeedback(req.query.customer_id as string));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/feedback', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const fb = crmService.recordFeedback(req.body, actor.id, actor.name);
      res.json(fb);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Special Dates
  app.get('/api/crm/special-dates', (req, res) => {
    try {
      res.json(crmService.getSpecialDates(req.query.customer_id as string));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/crm/special-dates/upcoming', (req, res) => {
    try {
      const days = req.query.days ? Number(req.query.days) : 30;
      res.json(crmService.getUpcomingDates(days));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/special-dates', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const sd = crmService.addSpecialDate(req.body, actor.id, actor.name);
      res.json(sd);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/crm/special-dates/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      crmService.deleteSpecialDate(req.params.id, actor.id, actor.name);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Opportunities
  app.get('/api/crm/opportunities', (req, res) => {
    try {
      res.json(crmService.getOpportunities());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/opportunities', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const opp = crmService.createOpportunity(req.body, actor.id, actor.name);
      res.json(opp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/opportunities/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const opp = crmService.updateOpportunity(req.params.id, req.body, actor.id, actor.name);
      res.json(opp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Campaigns & Outreach
  app.get('/api/crm/campaigns', (req, res) => {
    try {
      res.json(crmService.getCampaigns());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/crm/campaigns', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const camp = crmService.createCampaign(req.body, actor.id, actor.name);
      res.json(camp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/crm/campaigns/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const camp = crmService.updateCampaign(req.params.id, req.body, actor.id, actor.name);
      res.json(camp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Reorder Intelligence
  app.get('/api/crm/reorder-opportunities', (req, res) => {
    try {
      res.json(crmService.getReorderOpportunities());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Automations
  app.get('/api/crm/automations', (req, res) => {
    try {
      res.json(crmService.getAutomationRules());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/crm/automations/:id', (req, res) => {
    try {
      const actor = getAuthenticatedActor(req);
      const rule = crmService.updateAutomationRule(req.params.id, req.body, actor.id, actor.name);
      res.json(rule);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/crm/automations/run', (req, res) => {
    try {
      res.json(crmService.runAutomations());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // CRM Analytics Reports
  app.get('/api/crm/reports', (req, res) => {
    try {
      res.json(crmService.getReports());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Payment Inbox (Phase 1 Isolated Module — strict verified sessions only)
  app.use(
    createPaymentInboxRouter({
      inboxDb: getPaymentInboxDb(),
      validateSession: (token) => db.validateSession(token),
    })
  );

  // Never let unmatched /api/* requests fall through to Vite/static SPA HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Always return JSON for errors thrown within /api/* routes
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.status(status).json({
      error: typeof err?.message === 'string' && err.message ? err.message : 'Internal server error',
    });
  });

  return { app, broadcastEvent };
}

export async function startServer() {
  const { app } = createApp();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  // Production vs development routing
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Mirage ERP] Server running on http://0.0.0.0:${PORT}`);
  });

  // Background fallback sync job when auto_sync_enabled is enabled in Live Mode
  let autoSyncInFlight = false;
  const autoSyncTimer = setInterval(async () => {
    if (autoSyncInFlight) return;
    const cfg = courierService.getConfig();
    if (!db.courierApiConfig.auto_sync_enabled || !cfg.isLive || !courierService.isConfigured()) {
      return;
    }
    const intervalMs = Math.max(5, Number(db.courierApiConfig.auto_sync_interval_minutes || 30)) * 60 * 1000;
    const lastSyncMs = db.courierApiConfig.last_sync_at ? Date.parse(db.courierApiConfig.last_sync_at) : 0;
    if (Number.isFinite(lastSyncMs) && Date.now() - lastSyncMs < intervalMs) {
      return;
    }
    autoSyncInFlight = true;
    try {
      const activeBookings = Array.from(db.courierBookings.values())
        .filter((b) => (b.courier_provider || 'steadfast') === 'steadfast' && (b.status === 'booked' || b.status === 'in_transit'))
        .slice(0, 25);
      for (let i = 0; i < activeBookings.length; i += 3) {
        const chunk = activeBookings.slice(i, i + 3);
        await Promise.all(
          chunk.map(async (b) => {
            try {
              const st = await courierService.queryStatus(
                { consignmentId: b.booking_id, trackingCode: b.consignment_no, invoice: b.invoice_number },
                { throwOnRateLimit: true }
              );
              if (st) {
                db.processSteadfastWebhook({
                  notification_type: 'status_poll_sync',
                  consignment_id: st.consignment_id || b.booking_id || b.consignment_no,
                  tracking_code: st.tracking_code || b.consignment_no,
                  invoice: b.invoice_number,
                  status: st.delivery_status,
                  cod_amount: st.cod_amount,
                  delivery_charge: st.delivery_charge,
                  tracking_message: st.tracking_message,
                });
              }
            } catch {
              // skip individual failure in background poll
            }
          })
        );
      }
      db.courierApiConfig.last_sync_at = new Date().toISOString();
    } finally {
      autoSyncInFlight = false;
    }
  }, 60_000);
  autoSyncTimer.unref();

  const handleShutdown = () => {
    clearInterval(autoSyncTimer);
    db.persistToDisk();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);
}

const currentFilePath = fileURLToPath(import.meta.url);
const entryArgPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (!process.env.VITEST && entryArgPath === path.resolve(currentFilePath)) {
  startServer();
}
