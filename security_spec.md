# Mirage Perfume ERP — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: A `/users/{userId}` document can only be created or read by the matching authenticated and email-verified user (`request.auth.uid == userId`) or a verified admin (`sabujsheiikh@gmail.com`). Users cannot self-assign `owner`, `accountant`, `sales`, or `packing` roles during self-registration (`role == 'staff'` only for self-creation).
2. **PII Isolation**: `/users/{userId}` contains `email` and is strictly restricted on `get` and `list` to `userId == request.auth.uid` or `isAdmin()`. No blanket `isSignedIn()` read or list is permitted anywhere.
3. **Workspace Master Gate**: Every subcollection under `/workspaces/{workspaceId}` (`members`, `modules`, `products`, `orders`) verifies that `/workspaces/{workspaceId}` exists and that the actor is the workspace `ownerId`, an active member in `/workspaces/{workspaceId}/members/{request.auth.uid}`, or an admin.
4. **Immutable Ownership & Timestamps**: `ownerId`, `workspaceId`, `uid`, and `createdAt` are immutable after document creation. Both `createdAt` (on create) and `updatedAt` (on create and update) must strictly equal `request.time`.
5. **Terminal State Locking**: Once an order in `/workspaces/{workspaceId}/orders/{orderId}` reaches a terminal status (`delivered`, `cancelled`, `returned`), non-admin updates are strictly rejected.
6. **Strict Schema & No Shadow Fields**: Every `create` checks `keys().hasAll(...) && keys().hasOnly(...)` and every `update` uses `affectedKeys().hasOnly(...)` per action, alongside type, `.size()`, and ID regex (`^[a-zA-Z0-9_\\-]+$`) validation.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: Reading `/users/u1` or writing `/workspaces/ws1` with `request.auth == null`.
2. **Unverified Email Spoofing**: Writing `/workspaces/ws1` with `request.auth.token.email == 'sabujsheiikh@gmail.com'` and `request.auth.token.email_verified == false`.
3. **Self-Assigned Privilege Escalation**: Creating `/users/attacker` with `{ uid: 'attacker', role: 'owner', ... }` as a non-admin user.
4. **Cross-User PII Read**: Authenticated user `u2` attempting `get` or `list` on `/users/u1`.
5. **Blanket Collection Query Scrape**: Authenticated non-owner attempting `list` on `/workspaces` or `/workspaces/ws1/orders` without `ownerId == request.auth.uid`.
6. **Path ID Poisoning**: Creating `/workspaces/bad$id..1234` or a 500-character document ID violating `isValidId()`.
7. **Shadow / Ghost Field Injection**: Creating `/workspaces/ws1` or `/users/u1` with an extra undeclared field `{ isVerified: true }`.
8. **Forged Timestamp**: Creating `/workspaces/ws1` with client-supplied `createdAt: '2026-01-01T00:00:00Z'` instead of `request.time`.
9. **Ownership Hijack on Update**: Updating `/workspaces/ws1` to change `ownerId` from `owner1` to `attacker`.
10. **Orphaned Subcollection Write**: Creating `/workspaces/nonexistent/orders/ord1` when `/workspaces/nonexistent` does not exist.
11. **Terminal Order Mutation**: Non-admin member updating `/workspaces/ws1/orders/ord1` when existing `status == 'delivered'`.
12. **Value Poisoning**: Updating `totalAmount` on an order to a string or `displayName` on a product to a 10KB string exceeding max `.size()`.
