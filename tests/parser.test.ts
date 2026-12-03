import { describe, it, expect } from 'vitest';
import { db } from '../server/db';
import { parseMessengerOrder } from '../server/parser';
import { parseJsonResponse } from '../src/lib/fetchAuth';

describe('Messenger Order Parser & Safe JSON Helper', () => {
  it('1. Parses real-world confirmation with top date, order confirm header, pre-phone address, advance payment, and net COD due', async () => {
    const sampleProduct = Array.from(db.products.values()).find(
      (p) => p.active && p.display_name.toLowerCase().includes('blue')
    ) || Array.from(db.products.values()).find((p) => p.active)!;
    expect(sampleProduct).toBeDefined();

    const unitPrice = sampleProduct.selling_price;
    const deliveryFee = 70;
    const advanceAmt = 860;
    const grossTotal = unitPrice + deliveryFee;
    const netDue = grossTotal - advanceAmt;

    const rawText = [
      '18/11/26',
      'order confirm :3',
      '',
      ' Kowshik Shohan ',
      '308/ 1 darul ikhlas, Dhanmondi 15, opposite diamond hotel, ',
      '01722603506',
      '',
      `${sampleProduct.name}-${unitPrice} taka`,
      '',
      `Delivery charge-${deliveryFee} taka`,
      `advanced-${advanceAmt} taka`,
      '',
      `Total-${netDue} taka`,
    ].join('\n');

    const parsed = await parseMessengerOrder(rawText);

    expect(parsed.parser_used).toBe('rule_based');
    expect(parsed.customer_name).toBe('Kowshik Shohan');
    expect(parsed.phone).toBe('01722603506');
    expect(parsed.address).toBe('308/ 1 darul ikhlas, Dhanmondi 15, opposite diamond hotel');
    expect(parsed.items.length).toBe(1);
    expect(parsed.items[0].matched_product_id).toBe(sampleProduct.id);
    expect(parsed.delivery_charge).toBe(deliveryFee);
    expect(parsed.advance_paid).toBe(advanceAmt);
    expect(parsed.calculated_total).toBe(grossTotal);
    expect(parsed.payable_due).toBe(netDue);
    expect(parsed.stated_total).toBe(netDue);
    expect(parsed.total_mismatch).toBe(false);
  });

  it('2. Recognizes advance payment method hints (bkash/nagad) and accepts gross total without mismatch', async () => {
    const sampleProduct = Array.from(db.products.values()).find((p) => p.active)!;
    const unitPrice = sampleProduct.selling_price;
    const grossTotal = unitPrice + 70;

    const rawText = [
      'Confirm: 9',
      'Arif Islam',
      '01999-033027',
      'House 47, Road 27, Banani, Dhaka - 1213',
      `${sampleProduct.name} - ${unitPrice} taka`,
      'Dealivary charge - 70 taka',
      'bkash advance - 500 tk',
      `Total - ${grossTotal} taka`,
    ].join('\n');

    const parsed = await parseMessengerOrder(rawText);

    expect(parsed.customer_name).toBe('Arif Islam');
    expect(parsed.phone).toBe('01999033027');
    expect(parsed.address).toContain('Banani, Dhaka - 1213');
    expect(parsed.items.length).toBe(1);
    expect(parsed.delivery_charge).toBe(70);
    expect(parsed.advance_paid).toBe(500);
    expect(parsed.advance_method).toBe('bkash');
    expect(parsed.total_mismatch).toBe(false);
  });

  it('3. Flags total_mismatch when stated total matches neither gross nor net due after advance', async () => {
    const sampleProduct = Array.from(db.products.values()).find((p) => p.active)!;
    const unitPrice = sampleProduct.selling_price;

    const rawText = [
      'Nadia Rahman',
      '01811223344',
      'Uttara Sector 7, Dhaka',
      `${sampleProduct.name} - ${unitPrice} taka`,
      'Delivery charge - 70 taka',
      'advance - 500 taka',
      `Total - ${unitPrice + 70 - 200} taka`,
    ].join('\n');

    const parsed = await parseMessengerOrder(rawText);

    expect(parsed.advance_paid).toBe(500);
    expect(parsed.total_mismatch).toBe(true);
    expect(parsed.total_mismatch_message).toContain('due after advance');
  });

  it('4. parseJsonResponse converts <!doctype html> payloads into readable errors instead of JSON SyntaxError', async () => {
    const htmlRes = new Response('<!doctype html><html><body>SPA</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });

    await expect(parseJsonResponse(htmlRes, 'Failed to parse text')).rejects.toThrow(
      /HTML page instead of JSON/i
    );
  });
});
