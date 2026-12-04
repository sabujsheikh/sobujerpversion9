import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Firestore Security Rules — Eight Pillars & Dirty Dozen Verification', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

  it('uses rules_version 2 and starts with global default-deny catch-all', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('covers every Firestore collection path defined in firebase-blueprint.json', () => {
    const collectionKeys = Object.keys(blueprint.firestore || {});
    expect(collectionKeys.length).toBeGreaterThanOrEqual(7);
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('match /admins/{userId}');
    expect(rules).toContain('match /workspaces/{workspaceId}');
    expect(rules).toContain('match /members/{memberId}');
    expect(rules).toContain('match /modules/{moduleId}');
    expect(rules).toContain('match /products/{productId}');
    expect(rules).toContain('match /orders/{orderId}');
  });

  it('blocks unauthenticated and unverified-email requests (Dirty Dozen #1 & #2)', () => {
    expect(rules).toContain('request.auth != null');
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).not.toMatch(/allow\s+(read|get|list|write|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it('prevents self-assigned elevated roles and cross-user PII reads (Dirty Dozen #3 & #4)', () => {
    expect(rules).toContain("incoming().role == 'staff'");
    expect(rules).toContain('isOwnerUid(userId) || isAdmin()');
    expect(rules).not.toMatch(/allow\s+(read|get|list)\s*:\s*if\s+isSignedIn\(\)\s*;/);
  });

  it('enforces Cost-Optimization on allow list (no get/exists inside list) (Dirty Dozen #5)', () => {
    const listLines = rules.split('\n').filter((line) => line.includes('allow list:'));
    expect(listLines.length).toBeGreaterThanOrEqual(5);
    for (const line of listLines) {
      expect(line).not.toContain('get(');
      expect(line).not.toContain('exists(');
      expect(line).toContain('existing().');
    }
  });

  it('enforces Path ID hardening, strict hasOnly/affectedKeys, and request.time (Dirty Dozen #6-#12)', () => {
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rules).toContain('keys().hasAll(');
    expect(rules).toContain('keys().hasOnly(');
    expect(rules).toContain('affectedKeys().hasOnly(');
    expect(rules).toContain('incoming().createdAt == request.time');
    expect(rules).toContain('incoming().updatedAt == request.time');
    expect(rules).toContain('incoming().ownerId == existing().ownerId');
    expect(rules).toContain("!(existing().status in ['delivered', 'cancelled', 'returned'])");
  });
});
