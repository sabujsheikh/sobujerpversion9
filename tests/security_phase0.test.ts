import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { createApp } from '../server.ts';
import {
  db,
  MirageDB,
  validateStartupSecurityEnv,
} from '../server/db';
import {
  createAuthFetchWrapper,
  SESSION_TOKEN_STORAGE_KEY,
  UNAUTHORIZED_EVENT_NAME,
} from '../src/lib/fetchAuth';

async function startTestServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const { app } = createApp();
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

async function loginAs(baseUrl: string, identifier: string, password: string): Promise<{ token: string; user: any }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  expect(res.status).toBe(200);
  return res.json();
}

function assertNoSensitiveUserFields(userObj: any) {
  expect(userObj).toBeTruthy();
  expect('password' in userObj).toBe(false);
  expect('two_factor_secret' in userObj).toBe(false);
  expect('backup_codes' in userObj).toBe(false);
}

describe('Security Phase 0 — Auth, Actor Attribution, Credential Stripping, Startup & Fetch Wrapper', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const srv = await startTestServer();
    baseUrl = srv.baseUrl;
    closeServer = srv.close;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('1. Rejects unauthenticated requests with 401 across orders, hr, users, accounting, security, pricing, and events', async () => {
    const unauthRequests: Array<[string, string, Record<string, unknown>?]> = [
      ['GET', '/api/orders'],
      ['POST', '/api/orders/create', { customer_name: 'Test' }],
      ['GET', '/api/hr/employees'],
      ['POST', '/api/hr/departments', { name: 'Unauth Dept' }],
      ['GET', '/api/users'],
      ['POST', '/api/users', { name: 'X', email: 'x@example.com', tier: 3 }],
      ['GET', '/api/accounting/journal'],
      ['POST', '/api/accounting/expenses', { description: 'X', amount: 10 }],
      ['GET', '/api/security/settings'],
      ['PUT', '/api/security/settings', { session_timeout_minutes: 15 }],
      ['GET', '/api/pricing/rules'],
      ['POST', '/api/pricing/apply', {}],
      ['GET', '/api/events'],
      ['POST', '/api/events/ticket', {}],
    ];

    for (const [method, path, body] of unauthRequests) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(res.status, `Expected 401 for ${method} ${path}`).toBe(401);
    }
  });

  it('2. Rejects spoofed x-authenticated-user-id: usr_owner without valid session token with 401', async () => {
    const endpoints: Array<[string, string, Record<string, unknown>?]> = [
      ['GET', '/api/orders'],
      ['GET', '/api/users'],
      ['GET', '/api/security/settings'],
      ['GET', '/api/hr/employees'],
      ['GET', '/api/accounting/journal'],
      ['GET', '/api/pricing/rules'],
      ['POST', '/api/orders/create', { customer_name: 'Spoofed' }],
      ['GET', '/api/payment-inbox'],
    ];

    for (const [method, path, body] of endpoints) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'x-authenticated-user-id': 'usr_owner',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(res.status, `Expected 401 for spoofed header on ${method} ${path}`).toBe(401);
    }
  });

  it('3. Preserves allowlisted public/self-authenticated endpoints and Payment Inbox strict session', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('ok');

    // Bad password on login returns 401
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'sobuj@mirageperfume.com', password: 'wrong-password' }),
    });
    expect(badLogin.status).toBe(401);

    // Steadfast webhook is allowlisted at /api global gate and handled by its own route
    const webhookRes = await fetch(`${baseUrl}/api/webhooks/steadfast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consignment_id: 'nonexistent', status: 'delivered' }),
    });
    // Should reach webhook handler (404 consignment not found or 401 invalid signature if secret configured, NOT 401 session auth)
    const webhookBody = await webhookRes.json();
    expect(webhookBody.error).not.toBe('Authentication required. Please sign in.');

    // Payment Inbox rejects unauthenticated requests via its own strict session middleware
    const payInboxUnauth = await fetch(`${baseUrl}/api/payment-inbox`);
    expect(payInboxUnauth.status).toBe(401);

    // Authenticated Payment Inbox request works
    const ownerSession = await loginAs(
      baseUrl,
      'sobuj@mirageperfume.com',
      process.env.INITIAL_OWNER_PASSWORD || 'mirage2026'
    );
    const payInboxAuth = await fetch(`${baseUrl}/api/payment-inbox`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(payInboxAuth.status).toBe(200);
  });

  it('4. Enforces Owner-only and profile authorization checks (403 for non-owner)', async () => {
    const seedStaffPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
    const ownerSession = await loginAs(
      baseUrl,
      'sobuj@mirageperfume.com',
      process.env.INITIAL_OWNER_PASSWORD || 'mirage2026'
    );
    const gmSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedStaffPw); // Tier 2
    const mgrSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedStaffPw); // Tier 3
    const packSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedStaffPw); // Tier 4

    for (const nonOwnerToken of [gmSession.token, mgrSession.token, packSession.token]) {
      const secGet = await fetch(`${baseUrl}/api/security/settings`, {
        headers: { Authorization: `Bearer ${nonOwnerToken}` },
      });
      expect(secGet.status).toBe(403);

      const secPut = await fetch(`${baseUrl}/api/security/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${nonOwnerToken}`,
        },
        body: JSON.stringify({ session_timeout_minutes: 45 }),
      });
      expect(secPut.status).toBe(403);
    }

    // Owner succeeds on security settings
    const ownerSecGet = await fetch(`${baseUrl}/api/security/settings`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(ownerSecGet.status).toBe(200);

    // Non-owner cannot edit another user's profile
    const crossProfilePut = await fetch(`${baseUrl}/api/users/usr_owner/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgrSession.token}`,
      },
      body: JSON.stringify({ name: 'Hijacked Owner' }),
    });
    expect(crossProfilePut.status).toBe(403);

    // Non-owner without manage_users cannot create a user
    const createUserForbidden = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgrSession.token}`,
      },
      body: JSON.stringify({ name: 'Rogue', email: 'rogue@mirageperfume.com', tier: 1 }),
    });
    expect(createUserForbidden.status).toBe(403);
  });

  it('5. Strips password, two_factor_secret, and backup_codes from user endpoints and hashes updated passwords', async () => {
    const ownerSession = await loginAs(
      baseUrl,
      'sobuj@mirageperfume.com',
      process.env.INITIAL_OWNER_PASSWORD || 'mirage2026'
    );
    assertNoSensitiveUserFields(ownerSession.user);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    assertNoSensitiveUserFields(meJson.user);

    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(usersRes.status).toBe(200);
    const usersList = await usersRes.json();
    expect(Array.isArray(usersList)).toBe(true);
    expect(usersList.length).toBeGreaterThan(0);
    for (const u of usersList) {
      assertNoSensitiveUserFields(u);
    }

    // Create a temporary staff user with a password and verify returned object is sanitized & password is hashed
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerSession.token}`,
      },
      body: JSON.stringify({
        name: 'Phase0 Test Staff',
        email: 'phase0staff@mirageperfume.com',
        phone: '01700009999',
        tier: 3,
        role: 'Showroom & Sales',
        password: 'InitialStaffPassword123!',
      }),
    });
    expect([200, 201]).toContain(createRes.status);
    const createdUser = await createRes.json();
    assertNoSensitiveUserFields(createdUser);

    const storedUser = db.users.get(createdUser.id);
    expect(storedUser?.password).toBeTruthy();
    expect(storedUser?.password).not.toBe('InitialStaffPassword123!');
    expect(storedUser?.password?.includes(':')).toBe(true);

    // Log in as new user, change password via profile, ensure returned user is sanitized and new password works
    const staffSession = await loginAs(baseUrl, 'phase0staff@mirageperfume.com', 'InitialStaffPassword123!');
    const profileRes = await fetch(`${baseUrl}/api/users/${createdUser.id}/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffSession.token}`,
      },
      body: JSON.stringify({
        name: 'Phase0 Test Staff Updated',
        password: 'NewRotatedPassword456!',
      }),
    });
    expect(profileRes.status).toBe(200);
    const updatedProfile = await profileRes.json();
    assertNoSensitiveUserFields(updatedProfile);
    expect(db.users.get(createdUser.id)?.password).not.toBe('NewRotatedPassword456!');

    // Old password rejected, new password accepted
    const oldPwAttempt = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'phase0staff@mirageperfume.com', password: 'InitialStaffPassword123!' }),
    });
    expect(oldPwAttempt.status).toBe(401);

    const newPwAttempt = await loginAs(baseUrl, 'phase0staff@mirageperfume.com', 'NewRotatedPassword456!');
    assertNoSensitiveUserFields(newPwAttempt.user);
  });

  it('6. Mutating handlers ignore spoofed req.body.actor_id / actor_name and record session actor', async () => {
    const seedStaffPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
    const ownerSession = await loginAs(
      baseUrl,
      'sobuj@mirageperfume.com',
      process.env.INITIAL_OWNER_PASSWORD || 'mirage2026'
    );
    const mgrSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedStaffPw); // usr_mgr (sales)
    const gmSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedStaffPw); // usr_gm (accountant)

    // Create a Manager-role user to exercise authorized HR & Pricing mutations in Phase 0.5
    const managerEmail = `phase0mgr_${Date.now()}@mirageperfume.com`;
    const createManagerRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerSession.token}`,
      },
      body: JSON.stringify({
        name: 'Phase0 Manager',
        email: managerEmail,
        phone: '01700008888',
        role_key: 'manager',
        password: 'ManagerPassword123!',
      }),
    });
    expect([200, 201]).toContain(createManagerRes.status);
    const managerSession = await loginAs(baseUrl, managerEmail, 'ManagerPassword123!');

    const firstProduct = Array.from(db.products.values())[0];
    expect(firstProduct).toBeTruthy();

    // 6a. Order creation as usr_mgr (sales) with spoofed usr_owner in body
    const auditCountBeforeOrder = db.auditLogs.length;
    const orderRes = await fetch(`${baseUrl}/api/orders/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgrSession.token}`,
      },
      body: JSON.stringify({
        customer_name: 'Actor Attribution Test Customer',
        customer_phone: '01788887777',
        delivery_address: 'Banani, Dhaka',
        channel: 'walk-in',
        fulfillment_method: 'n_a_walk_in',
        items: [{ product_id: firstProduct.id, quantity: 1, unit_price: firstProduct.selling_price }],
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      }),
    });
    expect(orderRes.status).toBe(200);
    const createdOrder = await orderRes.json();
    expect(createdOrder.created_by).toBe(mgrSession.user.id);
    expect(createdOrder.created_by_name).toBe(mgrSession.user.name);
    const orderLogs = db.auditLogs.slice(0, db.auditLogs.length - auditCountBeforeOrder);
    expect(orderLogs.length).toBeGreaterThan(0);
    for (const log of orderLogs) {
      expect(log.user_id).toBe(mgrSession.user.id);
      expect(log.user_name).toBe(mgrSession.user.name);
      expect(log.user_id).not.toBe('usr_owner');
    }
    expect(createdOrder.id).toBeTruthy();

    // 6b. Sales user cannot create HR departments (403); Manager succeeds and records Manager as actor
    const salesDeptForbidden = await fetch(`${baseUrl}/api/hr/departments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mgrSession.token}`,
      },
      body: JSON.stringify({ name: 'Unauthorized Dept' }),
    });
    expect(salesDeptForbidden.status).toBe(403);

    const auditCountBeforeDept = db.auditLogs.length;
    const deptRes = await fetch(`${baseUrl}/api/hr/departments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerSession.token}`,
      },
      body: JSON.stringify({
        name: `Security Audit Dept ${Date.now()}`,
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      }),
    });
    expect(deptRes.status).toBe(200);
    const deptLogs = db.auditLogs.slice(0, db.auditLogs.length - auditCountBeforeDept);
    expect(deptLogs.length).toBeGreaterThan(0);
    expect(deptLogs.every((l) => l.user_id === managerSession.user.id && l.user_name === managerSession.user.name)).toBe(true);

    // 6c. Expense creation as usr_gm (accountant) with spoofed usr_owner in body
    const expRes = await fetch(`${baseUrl}/api/accounting/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gmSession.token}`,
      },
      body: JSON.stringify({
        category: 'other',
        description: 'Phase0 attribution verification expense',
        amount: 250,
        payment_method: 'cash',
        payment_account_id: 'pacc_cash_drawer',
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      }),
    });
    expect(expRes.status).toBe(200);
    const createdExp = await expRes.json();
    expect(createdExp.created_by).toBe(gmSession.user.id);
    expect(createdExp.created_by_name).toBe(gmSession.user.name);

    // 6d. Accountant user cannot log competitor pricing (403); Manager succeeds and records Manager as actor
    const accPricingForbidden = await fetch(`${baseUrl}/api/pricing/competitors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gmSession.token}`,
      },
      body: JSON.stringify({
        product_id: firstProduct.id,
        competitor_name: 'Competitor X',
        competitor_price: firstProduct.selling_price + 100,
      }),
    });
    expect(accPricingForbidden.status).toBe(403);

    const auditCountBeforePricing = db.auditLogs.length;
    const compRes = await fetch(`${baseUrl}/api/pricing/competitors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerSession.token}`,
      },
      body: JSON.stringify({
        product_id: firstProduct.id,
        competitor_name: 'Competitor X',
        competitor_price: firstProduct.selling_price + 100,
        actor_id: 'usr_owner',
        actor_name: 'Sobuj Sehk',
      }),
    });
    expect(compRes.status).toBe(200);
    const pricingLogs = db.auditLogs.slice(0, db.auditLogs.length - auditCountBeforePricing);
    expect(pricingLogs.length).toBeGreaterThan(0);
    expect(pricingLogs.every((l) => l.user_id === managerSession.user.id && l.user_name === managerSession.user.name)).toBe(true);
  });

  it('7. Production startup checks fail when APP_ENCRYPTION_KEY or INITIAL_OWNER_PASSWORD is missing and succeed when set', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevEncKey = process.env.APP_ENCRYPTION_KEY;
    const prevOwnerPw = process.env.INITIAL_OWNER_PASSWORD;
    const prevSeedPw = process.env.INITIAL_SEED_PASSWORD;

    try {
      process.env.NODE_ENV = 'production';

      delete process.env.APP_ENCRYPTION_KEY;
      process.env.INITIAL_OWNER_PASSWORD = 'ProdOwnerPassword!99';
      expect(() => validateStartupSecurityEnv()).toThrow(/APP_ENCRYPTION_KEY/);

      process.env.APP_ENCRYPTION_KEY = 'prod-test-encryption-key-value';
      delete process.env.INITIAL_OWNER_PASSWORD;
      expect(() => validateStartupSecurityEnv()).toThrow(/INITIAL_OWNER_PASSWORD/);

      process.env.INITIAL_OWNER_PASSWORD = 'ProdOwnerPassword!99';
      process.env.INITIAL_SEED_PASSWORD = 'ProdStaffPassword!99';
      expect(() => validateStartupSecurityEnv()).not.toThrow();

      // Verify MirageDB uses INITIAL_OWNER_PASSWORD when seeding
      const testDb = new MirageDB();
      const seededOwner = testDb.users.get('usr_owner');
      expect(seededOwner?.password).toBeTruthy();
      expect(seededOwner?.password).not.toBe('ProdOwnerPassword!99');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;

      if (prevEncKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
      else process.env.APP_ENCRYPTION_KEY = prevEncKey;

      if (prevOwnerPw === undefined) delete process.env.INITIAL_OWNER_PASSWORD;
      else process.env.INITIAL_OWNER_PASSWORD = prevOwnerPw;

      if (prevSeedPw === undefined) delete process.env.INITIAL_SEED_PASSWORD;
      else process.env.INITIAL_SEED_PASSWORD = prevSeedPw;
    }
  });

  it('8. SSE /api/events requires single-use ticket or Bearer auth and rejects ticket reuse', async () => {
    const ownerSession = await loginAs(
      baseUrl,
      'sobuj@mirageperfume.com',
      process.env.INITIAL_OWNER_PASSWORD || 'mirage2026'
    );

    const ticketRes = await fetch(`${baseUrl}/api/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    expect(ticketRes.status).toBe(200);
    const { ticket, expires_in_seconds } = await ticketRes.json();
    expect(typeof ticket).toBe('string');
    expect(ticket.length).toBeGreaterThanOrEqual(32);
    expect(expires_in_seconds).toBe(60);

    // Connect with valid single-use ticket using AbortController so stream closes cleanly
    const abortCtrl = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events?ticket=${encodeURIComponent(ticket)}`, {
      signal: abortCtrl.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    abortCtrl.abort();

    // Reusing the same single-use ticket must fail with 401
    const reuseRes = await fetch(`${baseUrl}/api/events?ticket=${encodeURIComponent(ticket)}`);
    expect(reuseRes.status).toBe(401);
  });

  it('9. Frontend central fetch wrapper attaches Bearer, strips spoofed header, skips login/external URLs, and handles 401', async () => {
    const storageMap = new Map<string, string>([[SESSION_TOKEN_STORAGE_KEY, 'tok_abc_123']]);
    const dispatchedEvents: string[] = [];
    const calls: Array<{ url: string; headers: Headers }> = [];

    const mockTarget = {
      location: { origin: 'http://localhost:3000' },
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
        removeItem: (k: string) => {
          storageMap.delete(k);
        },
        clear: () => storageMap.clear(),
        key: () => null,
        length: 0,
      } as unknown as Storage,
      dispatchEvent: (ev: Event) => {
        dispatchedEvents.push(ev.type);
        return true;
      },
    };

    let nextStatus = 200;
    const mockBaseFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({ ok: nextStatus === 200 }), { status: nextStatus });
    };

    const wrappedFetch = createAuthFetchWrapper(mockBaseFetch, mockTarget as any);

    // Same-origin /api call attaches Bearer and strips x-authenticated-user-id
    await wrappedFetch('/api/orders', {
      headers: { 'x-authenticated-user-id': 'usr_owner', 'Content-Type': 'application/json' },
    });
    expect(calls[0].headers.get('authorization')).toBe('Bearer tok_abc_123');
    expect(calls[0].headers.get('x-authenticated-user-id')).toBeNull();

    // /api/auth/login does NOT attach Bearer and does NOT trigger session wipe on 401
    nextStatus = 401;
    await wrappedFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'x-authenticated-user-id': 'usr_owner' },
    });
    expect(calls[1].headers.get('authorization')).toBeNull();
    expect(calls[1].headers.get('x-authenticated-user-id')).toBeNull();
    expect(storageMap.get(SESSION_TOKEN_STORAGE_KEY)).toBe('tok_abc_123');
    expect(dispatchedEvents.length).toBe(0);

    // Cross-origin request is untouched (no Mirage Bearer leaked)
    nextStatus = 200;
    await wrappedFetch('https://external.example.com/api/data');
    expect(calls[2].headers.get('authorization')).toBeNull();

    // 401 on non-login /api/* clears session token and dispatches mirage:unauthorized
    nextStatus = 401;
    await wrappedFetch('/api/accounting/journal');
    expect(storageMap.has(SESSION_TOKEN_STORAGE_KEY)).toBe(false);
    expect(dispatchedEvents).toEqual([UNAUTHORIZED_EVENT_NAME]);
  });
});
