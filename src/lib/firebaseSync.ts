import type { User as FirebaseUser } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_WORKSPACE_ID = 'mirage_main';
export const MODULE_NAMES = [
  'catalog',
  'orders',
  'customers',
  'accounting',
  'purchasing',
  'operations',
  'hr',
  'settings',
] as const;

export type ModuleName = (typeof MODULE_NAMES)[number];

const BOOTSTRAPPED_ADMIN_EMAIL = 'sabujsheiikh@gmail.com';

function sanitizeId(raw: string, fallback = 'default'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || fallback;
}

function sanitizeForFirestore(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    return value.map((item) => {
      // Firestore does not allow arrays directly inside arrays
      if (Array.isArray(item)) {
        return { _tuple: item.map((sub) => sanitizeForFirestore(sub)) };
      }
      return sanitizeForFirestore(item);
    });
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && k !== '') {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out;
  }
  return value;
}

function entriesToMap(entries?: Array<[string, unknown]>): Record<string, unknown> {
  if (!Array.isArray(entries)) return {};
  const obj: Record<string, unknown> = {};
  for (const entry of entries) {
    if (Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === 'string' && entry[0]) {
      obj[entry[0]] = sanitizeForFirestore(entry[1]);
    }
  }
  return obj;
}

function mapToEntries(mapObj?: Record<string, unknown>): Array<[string, unknown]> {
  if (!mapObj || typeof mapObj !== 'object') return [];
  return Object.entries(mapObj);
}

export async function ensureFirebaseWorkspaceAndUser(
  firebaseUser: FirebaseUser
): Promise<{ workspaceId: string; ownerId: string }> {
  const uid = sanitizeId(firebaseUser.uid);
  const email = (firebaseUser.email || '').trim().slice(0, 254);
  const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Staff')
    .trim()
    .slice(0, 120);
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const existingUserSnap = await getDoc(userRef);
    if (!existingUserSnap.exists()) {
      const assignedRole =
        email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified
          ? 'owner'
          : 'staff';
      await setDoc(userRef, {
        uid,
        email,
        displayName,
        role: assignedRole,
        workspaceId: DEFAULT_WORKSPACE_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        workspaceId: DEFAULT_WORKSPACE_ID,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  const wsPath = `workspaces/${DEFAULT_WORKSPACE_ID}`;
  const wsRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID);
  let ownerId = uid;

  try {
    const wsSnap = await getDoc(wsRef);
    if (!wsSnap.exists()) {
      await setDoc(wsRef, {
        id: DEFAULT_WORKSPACE_ID,
        name: 'Mirage Perfume ERP',
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      ownerId = uid;
    } else {
      const data = wsSnap.data();
      ownerId = typeof data?.ownerId === 'string' && data.ownerId ? data.ownerId : uid;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }

  return { workspaceId: DEFAULT_WORKSPACE_ID, ownerId };
}

export interface SerializedErpState {
  version?: number;
  saved_at?: string;
  maps?: Record<string, Array<[string, unknown]>>;
  arrays?: Record<string, unknown[]>;
  objects?: Record<string, unknown>;
  counters?: Record<string, number>;
}

function splitStateIntoModules(state: SerializedErpState): Record<ModuleName, Record<string, unknown>> {
  const m = state.maps || {};
  const a = state.arrays || {};
  const o = state.objects || {};
  const c = state.counters || {};

  return {
    catalog: {
      maps: {
        products: entriesToMap(m.products),
        warehouses: entriesToMap(m.warehouses),
        inventory: entriesToMap(m.inventory),
        competitorPrices: entriesToMap(m.competitorPrices),
        pricingRules: entriesToMap(m.pricingRules),
        pricingCampaigns: entriesToMap(m.pricingCampaigns),
      },
      arrays: {
        stockMovements: sanitizeForFirestore(a.stockMovements || []),
        reservationEvents: sanitizeForFirestore(a.reservationEvents || []),
        batches: sanitizeForFirestore(a.batches || []),
        damagedStock: sanitizeForFirestore(a.damagedStock || []),
      },
    },
    orders: {
      maps: {
        orders: entriesToMap(m.orders),
        walkInDrafts: entriesToMap(m.walkInDrafts),
        messengerDrafts: entriesToMap(m.messengerDrafts),
        courierBookings: entriesToMap(m.courierBookings),
        customerReturns: entriesToMap(m.customerReturns),
        settlementBatches: entriesToMap(m.settlementBatches),
      },
      arrays: {
        courierWebhookLogs: sanitizeForFirestore(a.courierWebhookLogs || []),
      },
    },
    customers: {
      maps: {
        customers: entriesToMap(m.customers),
      },
      arrays: {
        membershipTransactions: sanitizeForFirestore(a.membershipTransactions || []),
      },
    },
    accounting: {
      maps: {
        accounts: entriesToMap(m.accounts),
        paymentAccounts: entriesToMap(m.paymentAccounts),
        fundTransfers: entriesToMap(m.fundTransfers),
        accountDeposits: entriesToMap(m.accountDeposits),
        accountWithdrawals: entriesToMap(m.accountWithdrawals),
        manualAdjustments: entriesToMap(m.manualAdjustments),
        cashierDailyClosings: entriesToMap(m.cashierDailyClosings),
        expenses: entriesToMap(m.expenses),
        expenseCategories: entriesToMap(m.expenseCategories),
        expenseTemplates: entriesToMap(m.expenseTemplates),
        expenseBudgets: entriesToMap(m.expenseBudgets),
        journalIdempotencyKeys: entriesToMap(m.journalIdempotencyKeys),
      },
      arrays: {
        journalEntries: sanitizeForFirestore(a.journalEntries || []),
        cashRegisterLogs: sanitizeForFirestore(a.cashRegisterLogs || []),
      },
    },
    purchasing: {
      maps: {
        suppliers: entriesToMap(m.suppliers),
        purchaseOrders: entriesToMap(m.purchaseOrders),
        purchaseReturns: entriesToMap(m.purchaseReturns),
        supplierPayments: entriesToMap(m.supplierPayments),
      },
    },
    operations: {
      maps: {
        packagingMaterials: entriesToMap(m.packagingMaterials),
        packagingRules: entriesToMap(m.packagingRules),
        packagingCounts: entriesToMap(m.packagingCounts),
        packagingPurchases: entriesToMap(m.packagingPurchases),
        packagingMonthCloses: entriesToMap(m.packagingMonthCloses),
        approvalRequests: entriesToMap(m.approvalRequests),
      },
      arrays: {
        packagingStockMovements: sanitizeForFirestore(a.packagingStockMovements || []),
      },
    },
    hr: {
      maps: {
        employees: entriesToMap(m.employees),
        payrollRecords: entriesToMap(m.payrollRecords),
      },
    },
    settings: {
      arrays: {
        notifications: sanitizeForFirestore(a.notifications || []),
        auditLogs: sanitizeForFirestore((a.auditLogs || []).slice(-250)),
      },
      objects: {
        courierApiConfig: sanitizeForFirestore(o.courierApiConfig || {}),
        packagingSettings: sanitizeForFirestore(o.packagingSettings || {}),
        securitySettings: sanitizeForFirestore(o.securitySettings || {}),
        settings: sanitizeForFirestore(o.settings || {}),
      },
      counters: sanitizeForFirestore(c),
    },
  };
}

export async function syncErpStateToFirestore(
  firebaseUser: FirebaseUser,
  state: SerializedErpState
): Promise<void> {
  if (!firebaseUser.emailVerified) return;
  const { workspaceId, ownerId } = await ensureFirebaseWorkspaceAndUser(firebaseUser);
  const uid = sanitizeId(firebaseUser.uid);
  const modules = splitStateIntoModules(state);

  for (const moduleName of MODULE_NAMES) {
    const modulePath = `workspaces/${workspaceId}/modules/${moduleName}`;
    const moduleRef = doc(db, 'workspaces', workspaceId, 'modules', moduleName);
    const data = modules[moduleName];

    try {
      const existingSnap = await getDoc(moduleRef);
      if (!existingSnap.exists()) {
        await setDoc(moduleRef, {
          workspaceId,
          ownerId,
          moduleName,
          version: 1,
          updatedBy: uid,
          data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const prevVersion = Number(existingSnap.data()?.version || 1);
        await updateDoc(moduleRef, {
          version: prevVersion + 1,
          updatedBy: uid,
          data,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, modulePath);
    }
  }
}

export async function loadErpStateFromFirestore(
  firebaseUser: FirebaseUser
): Promise<SerializedErpState | null> {
  if (!firebaseUser.emailVerified) return null;
  const { workspaceId } = await ensureFirebaseWorkspaceAndUser(firebaseUser);

  const merged: SerializedErpState = {
    version: 1,
    maps: {},
    arrays: {},
    objects: {},
    counters: {},
  };

  let loadedCount = 0;

  for (const moduleName of MODULE_NAMES) {
    const modulePath = `workspaces/${workspaceId}/modules/${moduleName}`;
    const moduleRef = doc(db, 'workspaces', workspaceId, 'modules', moduleName);
    try {
      const snap = await getDoc(moduleRef);
      if (!snap.exists()) continue;
      loadedCount += 1;
      const moduleData = snap.data()?.data as {
        maps?: Record<string, Record<string, unknown>>;
        arrays?: Record<string, unknown[]>;
        objects?: Record<string, unknown>;
        counters?: Record<string, number>;
      } | undefined;
      if (!moduleData) continue;

      if (moduleData.maps) {
        for (const [mapKey, mapObj] of Object.entries(moduleData.maps)) {
          merged.maps![mapKey] = mapToEntries(mapObj);
        }
      }
      if (moduleData.arrays) {
        Object.assign(merged.arrays!, moduleData.arrays);
      }
      if (moduleData.objects) {
        Object.assign(merged.objects!, moduleData.objects);
      }
      if (moduleData.counters) {
        Object.assign(merged.counters!, moduleData.counters);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, modulePath);
    }
  }

  return loadedCount > 0 ? merged : null;
}
