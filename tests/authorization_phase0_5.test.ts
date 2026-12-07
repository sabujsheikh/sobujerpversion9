import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp, ROUTE_PERMISSION_MAP } from '../server.ts';
import { db } from '../server/db';
import {
  extractRegisteredExpressRoutes,
  resolveRouteRule,
  evaluateRouteAccess,
} from '../server/routePermissions';
import {
  ALL_CAPABILITIES,
  ROLE_TEMPLATES,
  hasEffectiveCapability,
  resolveEffectiveCapabilities,
} from '../src/lib/permissions';
import type { RoleKey, User } from '../src/types';

async function startServerFromApp(app: express.Application): Promise<{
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

async function loginAs(
  baseUrl: string,
  identifier: string,
  password: string
): Promise<{ token: string; user: User }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  expect(res.status, `Login failed for ${identifier}`).toBe(200);
  return res.json();
}

async function apiReq(
  baseUrl: string,
  token: string,
  method: string,
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

describe('Authorization Phase 0.5 — Central Route Map, 6 Roles, Overrides & Escalation Protection', () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let appRef: express.Application;

  const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
  const seedPw = process.env.INITIAL_SEED_PASSWORD || 'mirage2026';
  const testUserPw = 'AuthPhase05Test!2026';

  let ownerSession: { token: string; user: User };
  let managerSession: { token: string; user: User };
  let accountantSession: { token: string; user: User };
  let salesSession: { token: string; user: User };
  let packingSession: { token: string; user: User };
  let inventorySession: { token: string; user: User };

  beforeAll(async () => {
    const { app } = createApp();
    appRef = app;
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;

    ownerSession = await loginAs(baseUrl, 'sobuj@mirageperfume.com', ownerPw);
    accountantSession = await loginAs(baseUrl, 'arif@mirageperfume.com', seedPw);
    salesSession = await loginAs(baseUrl, 'tanvir@mirageperfume.com', seedPw);
    packingSession = await loginAs(baseUrl, 'kalam@mirageperfume.com', seedPw);

    const createRoleUser = async (roleKey: RoleKey, label: string) => {
      const email = `${roleKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@mirageperfume.com`;
      const created = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
        name: label,
        email,
        phone: `0179${Math.floor(1000000 + Math.random() * 8999999)}`,
        role_key: roleKey,
        password: testUserPw,
      });
      expect([200, 201]).toContain(created.status);
      return loginAs(baseUrl, email, testUserPw);
    };

    managerSession = await createRoleUser('manager', 'Test Operations Manager');
    inventorySession = await createRoleUser('inventory', 'Test Inventory Controller');
  });

  afterAll(async () => {
    await closeServer();
  });

  it('1. Exhaustively maps every registered /api route in ROUTE_PERMISSION_MAP and fails closed for unmapped routes', async () => {
    const registered = extractRegisteredExpressRoutes(appRef);
    expect(registered.length).toBeGreaterThan(150);

    const missingMappings: string[] = [];
    for (const r of registered) {
      if (!Object.prototype.hasOwnProperty.call(ROUTE_PERMISSION_MAP, r.key)) {
        missingMappings.push(r.key);
      }
    }
    expect(missingMappings, `Unmapped Express routes found: ${missingMappings.join(', ')}`).toEqual([]);

    // Verify fail-closed rule for any unmapped route
    const unknownRule = resolveRouteRule('POST', '/api/unmapped/future-danger-route');
    expect(unknownRule.kind).toBe('owner_only');

    const fakeReq = { params: {} } as unknown as express.Request;
    const deniedMgr = evaluateRouteAccess(unknownRule, managerSession.user, fakeReq);
    expect(deniedMgr.allowed).toBe(false);
    expect(deniedMgr.status).toBe(403);

    const allowedOwner = evaluateRouteAccess(unknownRule, ownerSession.user, fakeReq);
    expect(allowedOwner.allowed).toBe(true);

    // Also verify end-to-end HTTP fail-closed middleware behavior on an unmapped route
    const isolatedApp = express();
    isolatedApp.use('/api', (req, res, next) => {
      const rule = resolveRouteRule(req.method, req.path === '/' ? '/api' : `/api${req.path}`);
      const actor = req.headers['x-test-role'] === 'owner' ? ownerSession.user : managerSession.user;
      const decision = evaluateRouteAccess(rule, actor, req);
      if (!decision.allowed) return res.status(decision.status).json({ error: decision.error });
      next();
    });
    isolatedApp.get('/api/unmapped-test', (_req, res) => res.json({ ok: true }));
    const srv = await startServerFromApp(isolatedApp);
    try {
      const nonOwnerRes = await fetch(`${srv.baseUrl}/api/unmapped-test`, {
        headers: { 'x-test-role': 'manager' },
      });
      expect(nonOwnerRes.status).toBe(403);

      const ownerRes = await fetch(`${srv.baseUrl}/api/unmapped-test`, {
        headers: { 'x-test-role': 'owner' },
      });
      expect(ownerRes.status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it('2. Defines 61 valid capabilities and 6 canonical role templates cleanly', () => {
    expect(ALL_CAPABILITIES.length).toBe(61);
    expect(new Set(ALL_CAPABILITIES).size).toBe(61);
    expect(ROLE_TEMPLATES.owner.length).toBe(61);

    const roleKeys: RoleKey[] = ['owner', 'manager', 'accountant', 'sales', 'packing', 'inventory'];
    for (const rk of roleKeys) {
      expect(ROLE_TEMPLATES[rk].length).toBeGreaterThan(0);
    }
  });

  it('3. Enforces the 6-role authorization matrix across orders, products, packaging, accounting, HR, pricing, users, and security', async () => {
    const firstProduct = Array.from(db.products.values())[0];
    expect(firstProduct).toBeTruthy();

    // 3a. Owner-only security & backups routes
    for (const sess of [managerSession, accountantSession, salesSession, packingSession, inventorySession]) {
      const secRes = await apiReq(baseUrl, sess.token, 'GET', '/api/security/settings');
      expect(secRes.status, `${sess.user.role_key} must get 403 on /api/security/settings`).toBe(403);

      const courierCfg = await apiReq(baseUrl, sess.token, 'GET', '/api/courier/config');
      expect(courierCfg.status, `${sess.user.role_key} must get 403 on /api/courier/config`).toBe(403);

      const backupRes = await apiReq(baseUrl, sess.token, 'GET', '/api/backups');
      expect(backupRes.status).toBe(403);
    }
    expect((await apiReq(baseUrl, ownerSession.token, 'GET', '/api/security/settings')).status).toBe(200);
    expect((await apiReq(baseUrl, ownerSession.token, 'GET', '/api/courier/config')).status).toBe(200);

    // 3b. Orders: sales & manager can create, packing & accountant & inventory cannot; only owner/manager(if granted)/etc. delete
    expect(
      (
        await apiReq(baseUrl, salesSession.token, 'POST', '/api/orders/create', {
          customer_name: 'Role Matrix Walkin',
          customer_phone: '01755551111',
          delivery_address: 'Gulshan, Dhaka',
          channel: 'walk-in',
          fulfillment_method: 'n_a_walk_in',
          items: [{ product_id: firstProduct.id, quantity: 1, unit_price: firstProduct.selling_price }],
        })
      ).status
    ).toBe(200);

    for (const deniedSess of [packingSession, inventorySession, accountantSession]) {
      const res = await apiReq(baseUrl, deniedSess.token, 'POST', '/api/orders/create', {
        customer_name: 'Blocked',
        customer_phone: '01755551112',
        delivery_address: 'Dhaka',
        items: [{ product_id: firstProduct.id, quantity: 1 }],
      });
      expect(res.status).toBe(403);
    }

    // Packing can list orders & packaging materials, but GET /api/packaging/materials strips cost/value fields for packing & sales
    expect((await apiReq(baseUrl, packingSession.token, 'GET', '/api/orders')).status).toBe(200);
    const packMatRes = await apiReq(baseUrl, packingSession.token, 'GET', '/api/packaging/materials');
    expect(packMatRes.status).toBe(200);
    expect(Array.isArray(packMatRes.json)).toBe(true);
    if (packMatRes.json.length > 0) {
      const mat = packMatRes.json[0];
      expect('unit_cost' in mat).toBe(false);
      expect(Object.keys(mat).some((k) => k.includes('cost') || k.includes('value'))).toBe(false);
    }

    // Inventory role no longer includes view_cost_margin -> unit_cost is stripped
    const invMatRes = await apiReq(baseUrl, inventorySession.token, 'GET', '/api/packaging/materials');
    expect(invMatRes.status).toBe(200);
    if (invMatRes.json.length > 0) {
      expect('unit_cost' in invMatRes.json[0]).toBe(false);
    }

    // Owner / Accountant have view_cost_margin -> unit_cost is preserved
    const accMatRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/packaging/materials');
    expect(accMatRes.status).toBe(200);
    if (accMatRes.json.length > 0) {
      expect('unit_cost' in accMatRes.json[0]).toBe(true);
    }

    // 3c. Fine-grained PUT /api/products/:id guard: inventory can edit metadata, cannot edit price
    const invMetaEdit = await apiReq(baseUrl, inventorySession.token, 'PUT', `/api/products/${firstProduct.id}`, {
      low_stock_threshold: firstProduct.low_stock_threshold,
    });
    expect(invMetaEdit.status).toBe(200);

    const invPriceEdit = await apiReq(baseUrl, inventorySession.token, 'PUT', `/api/products/${firstProduct.id}`, {
      selling_price: firstProduct.selling_price + 200,
    });
    expect(invPriceEdit.status).toBe(403);

    const mgrPriceEdit = await apiReq(baseUrl, managerSession.token, 'PUT', `/api/products/${firstProduct.id}`, {
      selling_price: firstProduct.selling_price,
    });
    expect(mgrPriceEdit.status).toBe(200);

    // 3d. Accounting isolation: accountant & owner allowed; sales, packing, inventory, manager denied
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/journal')).status).toBe(200);
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/reports/pnl')).status).toBe(200);
    for (const deniedSess of [salesSession, packingSession, inventorySession]) {
      expect((await apiReq(baseUrl, deniedSess.token, 'GET', '/api/accounting/journal')).status).toBe(403);
      expect((await apiReq(baseUrl, deniedSess.token, 'GET', '/api/accounting/reports/pnl')).status).toBe(403);
      expect(
        (
          await apiReq(baseUrl, deniedSess.token, 'POST', '/api/accounting/expenses', {
            category: 'other',
            description: 'Unauthorized expense',
            amount: 50,
          })
        ).status
      ).toBe(403);
    }

    // 3e. Pricing & Market Intelligence:
    // - manager & owner have manage_pricing + edit_product_prices (read + apply)
    // - accountant has read-only view_pricing + view_cost_margin (GET 200, apply 403)
    // - sales, packing, & inventory have neither (GET 403, apply 403)
    expect((await apiReq(baseUrl, managerSession.token, 'GET', '/api/pricing/rules')).status).toBe(200);
    expect((await apiReq(baseUrl, managerSession.token, 'POST', '/api/pricing/apply', {
      product_id: firstProduct.id,
      new_price: firstProduct.selling_price,
      reason: 'Manager pricing verification',
    })).status).toBe(200);

    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/pricing/rules')).status).toBe(200);
    expect((await apiReq(baseUrl, accountantSession.token, 'POST', '/api/pricing/apply', {
      product_id: firstProduct.id,
      new_price: firstProduct.selling_price + 10,
    })).status).toBe(403);

    for (const deniedSess of [salesSession, packingSession, inventorySession]) {
      expect((await apiReq(baseUrl, deniedSess.token, 'GET', '/api/pricing/rules')).status).toBe(403);
      expect((await apiReq(baseUrl, deniedSess.token, 'POST', '/api/pricing/apply', {
        product_id: firstProduct.id,
        new_price: firstProduct.selling_price + 10,
      })).status).toBe(403);
    }

    // 3f. Settings & Users: non-owners without capability are denied
    for (const deniedSess of [salesSession, packingSession, inventorySession, accountantSession]) {
      expect((await apiReq(baseUrl, deniedSess.token, 'GET', '/api/users')).status).toBe(403);
      expect((await apiReq(baseUrl, deniedSess.token, 'PUT', '/api/settings', { inside_dhaka_delivery: 99 })).status).toBe(403);
    }
    expect((await apiReq(baseUrl, managerSession.token, 'GET', '/api/users')).status).toBe(403);
  });

  it('4. Scopes self-service HR endpoints via view_own_employee_portal while blocking cross-employee access', async () => {
    const allEmployees = Array.from(db.employees.values());
    expect(allEmployees.length).toBeGreaterThanOrEqual(2);

    // Link a portal employee to salesSession user (usr_mgr) if needed
    let linkedEmp = allEmployees.find(
      (e) =>
        e.user_id === salesSession.user.id ||
        (e.email && salesSession.user.email && e.email.toLowerCase() === salesSession.user.email.toLowerCase()) ||
        (e.name && salesSession.user.name && e.name.toLowerCase() === salesSession.user.name.toLowerCase())
    );
    if (!linkedEmp) {
      linkedEmp = allEmployees[0];
      linkedEmp.user_id = salesSession.user.id;
    }
    const otherEmp = allEmployees.find((e) => e.id !== linkedEmp!.id)!;
    expect(otherEmp).toBeTruthy();

    // Sales has view_own_employee_portal, NOT view_hr_module / manage_hr
    const empListRes = await apiReq(baseUrl, salesSession.token, 'GET', '/api/hr/employees');
    expect(empListRes.status).toBe(200);
    expect(empListRes.json.length).toBe(1);
    expect(empListRes.json[0].id).toBe(linkedEmp.id);

    // Own record allowed, other employee denied (403)
    expect((await apiReq(baseUrl, salesSession.token, 'GET', `/api/hr/employees/${linkedEmp.id}`)).status).toBe(200);
    expect((await apiReq(baseUrl, salesSession.token, 'GET', `/api/hr/employees/${otherEmp.id}`)).status).toBe(403);

    // Submitting a leave request for another employee is blocked (403)
    const crossLeaveRes = await apiReq(baseUrl, salesSession.token, 'POST', '/api/hr/leaves/requests', {
      employee_id: otherEmp.id,
      leave_type_id: 'lt_casual',
      start_date: '2026-12-01',
      end_date: '2026-12-02',
      reason: 'Cross-employee attempt',
    });
    expect(crossLeaveRes.status).toBe(403);

    // HR admin endpoints (dashboard, departments POST) blocked for portal-only user
    expect((await apiReq(baseUrl, salesSession.token, 'GET', '/api/hr/dashboard')).status).toBe(403);
    expect((await apiReq(baseUrl, managerSession.token, 'GET', '/api/hr/dashboard')).status).toBe(200);
    const mgrEmpRes = await apiReq(baseUrl, managerSession.token, 'GET', '/api/hr/employees');
    expect(mgrEmpRes.status).toBe(200);
    const mgrEmpList = Array.isArray(mgrEmpRes.json) ? mgrEmpRes.json : mgrEmpRes.json.items;
    expect(mgrEmpList.length).toBeGreaterThanOrEqual(2);
  });

  it('5. Enforces override precedence: Deny beats role template and legacy capabilities; Allow grants beyond template', async () => {
    // Unit-level precedence verification on hasEffectiveCapability
    const salesWithDeny: User = {
      id: 'usr_test_deny',
      name: 'Deny Test',
      email: 'deny@example.com',
      phone: '01700000001',
      role: 'Sales',
      role_key: 'sales',
      tier: 3,
      active: true,
      capabilities: ['create_edit_orders', 'view_sales_orders'],
      toggles: { create_edit_orders: false, view_accounts: true },
      permission_overrides: { create_edit_orders: 'deny', view_accounts: 'allow' },
      created_at: new Date().toISOString(),
    };

    // Explicit deny must override both ROLE_TEMPLATES.sales and stale user.capabilities
    expect(hasEffectiveCapability(salesWithDeny, 'create_edit_orders')).toBe(false);
    // Explicit allow must grant beyond ROLE_TEMPLATES.sales
    expect(hasEffectiveCapability(salesWithDeny, 'view_accounts')).toBe(true);
    // Unset capability falls back to ROLE_TEMPLATES.sales
    expect(hasEffectiveCapability(salesWithDeny, 'view_sales_orders')).toBe(true);
    expect(hasEffectiveCapability(salesWithDeny, 'manage_users')).toBe(false);

    // Owner always has all capabilities even if overrides object contains deny
    const ownerUser: User = {
      ...ownerSession.user,
      permission_overrides: { delete_orders: 'deny' },
      toggles: { delete_orders: false },
    };
    expect(hasEffectiveCapability(ownerUser, 'delete_orders')).toBe(true);

    // End-to-end HTTP test: create a sales user, verify create_edit_orders works, then deny it & allow view_accounts
    const email = `override_${Date.now()}@mirageperfume.com`;
    const created = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
      name: 'Override Test User',
      email,
      phone: '01711223344',
      role_key: 'sales',
      password: testUserPw,
    });
    expect([200, 201]).toContain(created.status);
    const targetId = created.json.id;

    const firstProd = Array.from(db.products.values())[0];
    let userSess = await loginAs(baseUrl, email, testUserPw);
    expect((await apiReq(baseUrl, userSess.token, 'GET', '/api/accounting/journal')).status).toBe(403);

    const permUpdate = await apiReq(baseUrl, ownerSession.token, 'PUT', `/api/users/${targetId}/permissions`, {
      permission_overrides: {
        create_edit_orders: 'deny',
        view_accounts: 'allow',
      },
    });
    expect(permUpdate.status).toBe(200);
    expect(permUpdate.json.effective_capabilities).not.toContain('create_edit_orders');
    expect(permUpdate.json.effective_capabilities).toContain('view_accounts');
    expect(permUpdate.json.toggles.create_edit_orders).toBe(false);
    expect(permUpdate.json.toggles.view_accounts).toBe(true);

    // Re-login after session revocation and verify runtime enforcement
    userSess = await loginAs(baseUrl, email, testUserPw);
    expect(
      (
        await apiReq(baseUrl, userSess.token, 'POST', '/api/orders/create', {
          customer_name: 'Denied Order',
          customer_phone: '01755559999',
          delivery_address: 'Dhaka',
          items: [{ product_id: firstProd.id, quantity: 1 }],
        })
      ).status
    ).toBe(403);
    expect((await apiReq(baseUrl, userSess.token, 'GET', '/api/accounting/journal')).status).toBe(200);
  });

  it('6. Enforces privilege escalation Rules 9-16, immediate session revocation, and before/after audit logging', async () => {
    // Give a non-owner user (hrAdminWithUsers) manage_users via Owner so we can test non-owner manage_users boundaries
    const adminEmail = `hr_admin_${Date.now()}@mirageperfume.com`;
    const adminCreate = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
      name: 'Delegated User Admin',
      email: adminEmail,
      phone: '01722334455',
      role_key: 'manager',
      permission_overrides: { manage_users: 'allow' },
      password: testUserPw,
    });
    expect([200, 201]).toContain(adminCreate.status);
    const delegatedAdminId = adminCreate.json.id;
    const delegatedAdminSess = await loginAs(baseUrl, adminEmail, testUserPw);

    // Create a packing test target user
    const targetEmail = `target_pack_${Date.now()}@mirageperfume.com`;
    const targetCreate = await apiReq(baseUrl, ownerSession.token, 'POST', '/api/users', {
      name: 'Target Packing User',
      email: targetEmail,
      phone: '01733445566',
      role_key: 'packing',
      password: testUserPw,
    });
    expect([200, 201]).toContain(targetCreate.status);
    const targetId = targetCreate.json.id;
    const targetOldSess = await loginAs(baseUrl, targetEmail, testUserPw);

    // Rule 9: Non-owner cannot create Owner or promote anyone to Owner
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'POST', '/api/users', {
          name: 'Rogue Owner',
          email: `rogue_${Date.now()}@mirageperfume.com`,
          phone: '01744556677',
          role_key: 'owner',
          password: testUserPw,
        })
      ).status
    ).toBe(403);

    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${targetId}/role`, {
          role_key: 'owner',
        })
      ).status
    ).toBe(403);

    // Rule 10: Non-owner cannot grant a capability they do not personally hold (e.g. system_settings or manage_payroll)
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${targetId}/permissions`, {
          permission_overrides: { system_settings: 'allow' },
        })
      ).status
    ).toBe(403);

    // Rule 11: Non-owner cannot modify their own role, permissions, active status, or delete self
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${delegatedAdminId}/permissions`, {
          permission_overrides: { system_settings: 'allow' },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${delegatedAdminId}/role`, {
          role_key: 'sales',
        })
      ).status
    ).toBe(403);
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${delegatedAdminId}/active`, {
          active: false,
        })
      ).status
    ).toBe(403);

    // Rule 12: Non-owner cannot modify the Owner account
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', '/api/users/usr_owner/permissions', {
          permission_overrides: { view_accounts: 'deny' },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', '/api/users/usr_owner/role', {
          role_key: 'packing',
        })
      ).status
    ).toBe(403);
    expect((await apiReq(baseUrl, delegatedAdminSess.token, 'DELETE', '/api/users/usr_owner')).status).toBe(403);

    // Rule 13: Owner cannot deactivate or demote themselves
    expect(
      (
        await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/users/usr_owner/active', {
          active: false,
        })
      ).status
    ).toBe(403);
    expect(
      (
        await apiReq(baseUrl, ownerSession.token, 'PUT', '/api/users/usr_owner/role', {
          role_key: 'manager',
        })
      ).status
    ).toBe(403);

    // Rule 14: Profile endpoint blocks escalation fields
    const profileEscalation = await apiReq(baseUrl, targetOldSess.token, 'PUT', `/api/users/${targetId}/profile`, {
      name: 'Escalate Attempt',
      tier: 1,
      role_key: 'owner',
    });
    expect(profileEscalation.status).toBe(403);

    // Rule 15 & Rule 16: Valid permission mutation revokes target sessions immediately & writes structured audit log
    const auditBefore = db.auditLogs.length;
    const legitGrant = await apiReq(baseUrl, delegatedAdminSess.token, 'PUT', `/api/users/${targetId}/permissions`, {
      permission_overrides: { create_edit_orders: 'allow' },
    });
    expect(legitGrant.status).toBe(200);
    expect(resolveEffectiveCapabilities(legitGrant.json)).toContain('create_edit_orders');

    // Old token for target user must immediately return 401
    const revokedTokenRes = await apiReq(baseUrl, targetOldSess.token, 'GET', '/api/orders');
    expect(revokedTokenRes.status).toBe(401);

    // Audit log must show real delegatedAdmin actor + structured before/after snapshots
    const newLogs = db.auditLogs.slice(0, db.auditLogs.length - auditBefore);
    const permLog = newLogs.find((l) => l.action === 'user_permissions_updated' && l.entity_id === targetId);
    expect(permLog).toBeTruthy();
    expect(permLog!.user_id).toBe(delegatedAdminId);
    expect(permLog!.user_name).toBe('Delegated User Admin');
    expect(permLog!.details?.before?.effective_capabilities).not.toContain('create_edit_orders');
    expect(permLog!.details?.after?.effective_capabilities).toContain('create_edit_orders');

    // Deactivate target user via DELETE /api/users/:id -> soft-deactivates + revokes new session
    const targetNewSess = await loginAs(baseUrl, targetEmail, testUserPw);
    const delRes = await apiReq(baseUrl, ownerSession.token, 'DELETE', `/api/users/${targetId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.json.deactivated).toBe(true);
    expect(delRes.json.user.active).toBe(false);
    expect((await apiReq(baseUrl, targetNewSess.token, 'GET', '/api/orders')).status).toBe(401);
  });

  it('7. Enforces Role Template Corrections: manager lacks manage_users/delete_orders, inventory lacks view_cost_margin, sales lacks view_pricing, accountant cannot see salary/payroll while retaining accounting visibility', async () => {
    // Template assertions
    expect(ROLE_TEMPLATES.manager).not.toContain('manage_users');
    expect(ROLE_TEMPLATES.manager).not.toContain('delete_orders');
    expect(ROLE_TEMPLATES.inventory).not.toContain('view_cost_margin');
    expect(ROLE_TEMPLATES.sales).not.toContain('view_pricing');
    expect(ROLE_TEMPLATES.accountant).toContain('view_pricing');
    expect(ROLE_TEMPLATES.accountant).toContain('view_cost_margin');
    expect(ROLE_TEMPLATES.accountant).not.toContain('view_salary_data');
    expect(ROLE_TEMPLATES.accountant).not.toContain('manage_payroll');

    // Manager cannot manage users or delete orders
    expect((await apiReq(baseUrl, managerSession.token, 'GET', '/api/users')).status).toBe(403);
    const firstOrder = Array.from(db.orders.values())[0];
    if (firstOrder) {
      expect((await apiReq(baseUrl, managerSession.token, 'DELETE', `/api/orders/${firstOrder.id}`)).status).toBe(403);
    }

    // Accountant is blocked from payroll and cross-employee salary advances
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/payroll')).status).toBe(403);
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/hr/payroll/calculate?month=2026-11')).status).toBe(403);
    const allEmps = Array.from(db.employees.values());
    const otherEmpForAcc = allEmps.find(
      (e) =>
        e.user_id !== accountantSession.user.id &&
        e.email?.toLowerCase() !== accountantSession.user.email.toLowerCase()
    );
    expect(otherEmpForAcc).toBeTruthy();
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', `/api/hr/advances?employee_id=${otherEmpForAcc!.id}`)).status).toBe(403);
    expect((await apiReq(baseUrl, accountantSession.token, 'POST', '/api/hr/advances/adv_test_1/disburse', {})).status).toBe(403);

    // Employee endpoints strip salary & payment account fields for accountant
    const accLegacyEmpRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/employees');
    expect(accLegacyEmpRes.status).toBe(200);
    if (Array.isArray(accLegacyEmpRes.json) && accLegacyEmpRes.json.length > 0) {
      const emp = accLegacyEmpRes.json[0];
      expect('base_salary' in emp).toBe(false);
      expect('bank_account_no' in emp).toBe(false);
      expect('bkash_number' in emp).toBe(false);
      expect('hourly_rate' in emp).toBe(false);
      expect('salary_structure' in emp).toBe(false);
    }

    const accHrEmpRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/hr/employees');
    expect(accHrEmpRes.status).toBe(200);
    const hrEmpList = Array.isArray(accHrEmpRes.json) ? accHrEmpRes.json : accHrEmpRes.json.items;
    expect(hrEmpList.length).toBeGreaterThan(0);
    expect('base_salary' in hrEmpList[0]).toBe(false);
    expect('bank_account_no' in hrEmpList[0]).toBe(false);
    expect('bkash_number' in hrEmpList[0]).toBe(false);

    const accHrEmpDetail = await apiReq(baseUrl, accountantSession.token, 'GET', `/api/hr/employees/${hrEmpList[0].id}`);
    expect(accHrEmpDetail.status).toBe(200);
    expect('base_salary' in accHrEmpDetail.json).toBe(false);
    expect('bank_account_no' in accHrEmpDetail.json).toBe(false);
    expect('bkash_number' in accHrEmpDetail.json).toBe(false);

    // HR dashboard, recruitment jobs, and exits strip salary/payroll estimates for accountant
    const accDashRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/hr/dashboard');
    expect(accDashRes.status).toBe(200);
    expect('monthly_payroll_estimate' in accDashRes.json).toBe(false);
    expect('pending_advances_count' in accDashRes.json).toBe(false);

    const accJobsRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/hr/recruitment/jobs');
    expect(accJobsRes.status).toBe(200);
    if (Array.isArray(accJobsRes.json) && accJobsRes.json.length > 0) {
      expect('salary_range' in accJobsRes.json[0]).toBe(false);
    }

    const accExitsRes = await apiReq(baseUrl, accountantSession.token, 'GET', '/api/hr/exits');
    expect(accExitsRes.status).toBe(200);
    if (Array.isArray(accExitsRes.json) && accExitsRes.json.length > 0) {
      expect('settlement' in accExitsRes.json[0]).toBe(false);
      expect('base_salary' in accExitsRes.json[0]).toBe(false);
    }

    // Accountant retains normal expense and accounting visibility
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/expenses')).status).toBe(200);
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/journal')).status).toBe(200);
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/reports/pnl')).status).toBe(200);
    expect((await apiReq(baseUrl, accountantSession.token, 'GET', '/api/accounting/reports/balance-sheet')).status).toBe(200);
  });
});
