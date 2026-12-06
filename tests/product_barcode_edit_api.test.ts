import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createApp } from '../server.ts';
import type { Product } from '../src/types';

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

describe('PUT /api/products/:id barcode editing API', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const { app } = createApp();
    const srv = await startServerFromApp(app);
    baseUrl = srv.baseUrl;
    closeServer = srv.close;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('saves edited barcode, rejects duplicates with 409, and allows clearing barcode', async () => {
    const ownerPw = process.env.INITIAL_OWNER_PASSWORD || 'mirage2026';
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'sobuj@mirageperfume.com',
        password: ownerPw,
      }),
    });
    expect(loginRes.status).toBe(200);
    const { token } = await loginRes.json();

    const prodsRes = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const prods: Product[] = await prodsRes.json();
    expect(prods.length).toBeGreaterThanOrEqual(2);

    const target = prods[0];
    const other = prods[1];
    const originalBarcode = target.barcode || '';
    const newBarcode = `629999${Date.now().toString().slice(-7)}`;

    // Update barcode
    const putRes = await fetch(`${baseUrl}/api/products/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ barcode: newBarcode }),
    });
    expect(putRes.status).toBe(200);
    const updated = await putRes.json();
    expect(updated.barcode).toBe(newBarcode);

    // Verify persisted on GET /api/products
    const verifyRes = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const verifyList: Product[] = await verifyRes.json();
    expect(verifyList.find((p) => p.id === target.id)?.barcode).toBe(newBarcode);

    // Duplicate barcode on another product is rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/products/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ barcode: other.barcode }),
    });
    expect(dupRes.status).toBe(409);

    // Clearing barcode to empty string persists cleanly
    const clearRes = await fetch(`${baseUrl}/api/products/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ barcode: '' }),
    });
    expect(clearRes.status).toBe(200);
    const cleared = await clearRes.json();
    expect(cleared.barcode).toBe('');

    // Restore original barcode
    const restoreRes = await fetch(`${baseUrl}/api/products/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ barcode: originalBarcode }),
    });
    expect(restoreRes.status).toBe(200);
  });
});
