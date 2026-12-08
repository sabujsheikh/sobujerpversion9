// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Product } from '../src/types';

const mockCreateOrder = vi.fn();

const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL006',
    brand: 'Khadlaj',
    name: 'Karus Gold Absolu',
    perfume_name: 'Karus Gold Absolu',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    barcode: '8800112233445', // EAN-13
    selling_price: 2750,
    avg_cost: 1600,
    is_bundle: false,
    active: true,
    stock_on_hand: 10,
    stock_reserved: 0,
    stock_available: 10,
    low_stock_threshold: 2,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_2',
    sku: 'AMF002',
    brand: 'Armaf',
    name: 'Dunescape',
    perfume_name: 'Dunescape',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Armaf Dunescape EDP 100ML',
    barcode: '40063813', // EAN-8
    selling_price: 3400,
    avg_cost: 2100,
    is_bundle: false,
    active: true,
    stock_on_hand: 5,
    stock_reserved: 0,
    stock_available: 5,
    low_stock_threshold: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_3',
    sku: 'RAS001',
    brand: 'Rasasi',
    name: 'Hawas Ice',
    perfume_name: 'Hawas Ice',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_fresh',
    category_name: 'Fresh',
    gender: 'Men',
    display_name: 'Rasasi Hawas Ice EDP 100ML',
    barcode: '012345678905', // UPC-A (12 digits)
    selling_price: 4200,
    avg_cost: 2700,
    is_bundle: false,
    active: true,
    stock_on_hand: 4,
    stock_reserved: 0,
    stock_available: 4,
    low_stock_threshold: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_4',
    sku: 'LAT009',
    brand: 'Lattafa',
    name: 'Khamrah Qahwa',
    perfume_name: 'Khamrah Qahwa',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_gourmand',
    category_name: 'Gourmand',
    gender: 'Unisex',
    display_name: 'Lattafa Khamrah Qahwa EDP 100ML',
    barcode: 'LAT-KHAMRAH-09', // Code 128 alphanumeric
    selling_price: 3100,
    avg_cost: 1850,
    is_bundle: false,
    active: true,
    stock_on_hand: 2,
    stock_reserved: 0,
    stock_available: 2,
    low_stock_threshold: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_5',
    sku: 'AFN011',
    brand: 'Afnan',
    name: '9PM Elixir',
    perfume_name: '9PM Elixir',
    concentration: 'Extrait',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Men',
    display_name: 'Afnan 9PM Elixir Extrait 100ML',
    barcode: '6291107450112', // EAN-13
    selling_price: 3650,
    avg_cost: 2200,
    is_bundle: false,
    active: true,
    stock_on_hand: 6,
    stock_reserved: 0,
    stock_available: 6,
    low_stock_threshold: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_no_barcode',
    sku: 'DEC001',
    brand: 'Mirage',
    name: 'Oud Decant 10ML',
    perfume_name: 'Oud Decant 10ML',
    concentration: 'Extrait',
    size_variant: '10ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Mirage Oud Decant 10ML',
    barcode: '',
    selling_price: 850,
    avg_cost: 400,
    is_bundle: false,
    active: true,
    stock_on_hand: 12,
    stock_reserved: 0,
    stock_available: 12,
    low_stock_threshold: 2,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: {
      id: 'usr_sales',
      name: 'Tanvir',
      email: 'tanvir@mirageperfume.com',
      phone: '01700000003',
      role: 'Sales & Orders',
      role_key: 'sales',
      tier: 3,
      active: true,
      capabilities: ['create_edit_orders'],
      created_at: '2026-01-01T00:00:00.000Z',
    },
    can: () => true,
    sessionToken: 'test-token',
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    products: mockProducts,
    customers: [],
    orders: [],
    walkInDrafts: [],
    settings: { max_testers_per_order: 5 },
    unclosedCashierDays: [],
    setActivePath: vi.fn(),
    createOrder: mockCreateOrder,
  }),
}));

import {
  HidBarcodeBuffer,
  findProductByBarcodeOrSku,
  normalizeScannedCode,
} from '../src/lib/barcodeScanner';
import {
  CameraFrameDeduplicator,
  createZxingReader,
  decodeRgbaFrameWithZxing,
} from '../src/components/orders/CameraBarcodeScannerModal';
import { WalkInPOS } from '../src/components/orders/WalkInPOS';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function simulateHidScan(
  code: string,
  options?: {
    gapMs?: number;
    suffixKey?: 'Enter' | 'Tab';
    focusedInput?: HTMLInputElement | null;
  }
) {
  const gapMs = options?.gapMs ?? 12;
  const suffixKey = options?.suffixKey ?? 'Enter';
  const focused = options?.focusedInput ?? null;

  for (const ch of code) {
    await act(async () => {
      const target = focused || document;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
      if (focused) {
        setInputValue(focused, focused.value + ch);
      }
      vi.advanceTimersByTime(gapMs);
    });
  }

  await act(async () => {
    const target = focused || document;
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: suffixKey, bubbles: true, cancelable: true })
    );
  });
}

describe('WalkInPOS Barcode Scanning Acceptance Suite', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    localStorage.clear();
    mockCreateOrder.mockReset();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    act(() => {
      root.unmount();
    });
    container.remove();
    sessionStorage.clear();
    localStorage.clear();
    delete (window as any).BarcodeDetector;
  });

  it('1. Shared barcode helper normalizes AIM prefixes, UPC-A <-> EAN-13 equivalence, and SKU matches', () => {
    expect(normalizeScannedCode(']E08800112233445\r\n')).toBe('8800112233445');
    expect(normalizeScannedCode(']C1LAT-KHAMRAH-09')).toBe('LAT-KHAMRAH-09');

    expect(findProductByBarcodeOrSku(mockProducts, '8800112233445')?.id).toBe('prod_1');
    expect(findProductByBarcodeOrSku(mockProducts, '40063813')?.id).toBe('prod_2');
    // EAN-13 with leading zero matches stored 12-digit UPC-A
    expect(findProductByBarcodeOrSku(mockProducts, '0012345678905')?.id).toBe('prod_3');
    expect(findProductByBarcodeOrSku(mockProducts, 'lat-khamrah-09')?.id).toBe('prod_4');
    expect(findProductByBarcodeOrSku(mockProducts, 'ras001')?.id).toBe('prod_3');
  });

  it('2. HidBarcodeBuffer distinguishes fast scanner bursts (with optional prefix/suffix) from human typing', () => {
    const buffer = new HidBarcodeBuffer({ prefix: ']', suffixKey: 'Tab' });
    let t = 1000;
    for (const ch of ']8800112233445') {
      const r = buffer.handleKeyDown({ key: ch }, null, t);
      expect(r.scannedCode).toBeNull();
      t += 15;
    }
    const done = buffer.handleKeyDown({ key: 'Tab' }, null, t);
    expect(done.scannedCode).toBe('8800112233445');
    expect(done.shouldPreventDefault).toBe(true);

    // Human speed typing (>130ms per char) inside an editable field must NOT fire
    const input = document.createElement('input');
    const stdBuffer = new HidBarcodeBuffer();
    let ht = 2000;
    for (const ch of 'KDL006') {
      stdBuffer.handleKeyDown({ key: ch, target: input }, input, ht);
      ht += 180;
    }
    const humanDone = stdBuffer.handleKeyDown({ key: 'Enter', target: input }, input, ht);
    expect(humanDone.scannedCode).toBeNull();
    expect(humanDone.shouldPreventDefault).toBe(false);
  });

  it('3. Removes the separate "Scan barcode" box while preserving search, status indicator, and camera button', () => {
    act(() => {
      root.render(<WalkInPOS />);
    });

    expect(container.querySelector('input[placeholder*="Scan barcode"]')).toBeNull();
    expect(
      container.querySelector('input[placeholder="Search product name, brand or SKU"]')
    ).toBeTruthy();
    expect(container.querySelector('span[aria-label="Scanner listening"]')).toBeTruthy();
    const camBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Scan with Camera')
    );
    expect(camBtn).toBeTruthy();
  });

  it('4. Physical scanner acceptance: scans 5 different products consecutively without clicks, handles unknown barcode, qty change, remove, clear cart, and sale completion', async () => {
    vi.useFakeTimers();
    mockCreateOrder.mockResolvedValue({
      id: 'ord_pos_99',
      invoice_number: 'INV-9099',
      customer_name: 'Walk-in Customer',
      total: 3650,
      items: [],
      payments: [],
    });

    act(() => {
      root.render(<WalkInPOS />);
    });

    // Scan 5 different products consecutively without clicking any field or control
    await simulateHidScan('8800112233445', { gapMs: 10 }); // Khadlaj (2750)
    await simulateHidScan('40063813', { gapMs: 14 });      // Armaf (3400)
    await simulateHidScan('0012345678905', { gapMs: 25 }); // Rasasi via EAN-13 -> UPC-A (4200)
    await simulateHidScan('LAT-KHAMRAH-09', { gapMs: 18 }); // Lattafa Code 128 (3100)
    await simulateHidScan('6291107450112', { gapMs: 32 }); // Afnan (3650)

    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(container.textContent).toContain('Armaf Dunescape EDP 100ML');
    expect(container.textContent).toContain('Rasasi Hawas Ice EDP 100ML');
    expect(container.textContent).toContain('Lattafa Khamrah Qahwa EDP 100ML');
    expect(container.textContent).toContain('Afnan 9PM Elixir Extrait 100ML');
    expect(container.textContent).toContain('5 items in order');
    // 2750 + 3400 + 4200 + 3100 + 3650 = 17,100
    expect(container.textContent).toContain('৳17,100');

    // Unknown barcode shows non-blocking notification without interrupting next valid scan
    await simulateHidScan('9999999999999', { gapMs: 10 });
    expect(container.textContent).toContain('Barcode not found: 9999999999999');

    // Next scan increments Armaf Dunescape qty to 2 without clicking anything
    await simulateHidScan('40063813', { gapMs: 12 });
    expect(container.textContent).toContain('6 items in order');
    expect(container.textContent).toContain('৳20,500');

    // Change quantity via + button -> unit 2 requires barcode scan; first scan verifies 2/2 without inflating qty, second scan adds 3rd unit
    const incBtn = container.querySelector(
      'button[aria-label="Increase quantity for Khadlaj Karus Gold Absolu EDP 100ML"]'
    ) as HTMLButtonElement;
    expect(incBtn).toBeTruthy();
    await act(async () => {
      incBtn.click();
    });
    expect(container.textContent).toContain('7 items in order');
    expect(container.querySelector('[data-testid="pos-line-unverified-prod_1"]')?.textContent).toContain('1/2');

    await simulateHidScan('8800112233445', { gapMs: 12 });
    expect(container.textContent).toContain('7 items in order');
    expect(container.querySelector('[data-testid="pos-line-verified-prod_1"]')?.textContent).toContain('2/2');

    await simulateHidScan('8800112233445', { gapMs: 12 });
    expect(container.textContent).toContain('8 items in order');

    // Clear cart -> scan continues immediately
    const clearBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Clear cart'
    ) as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    await act(async () => {
      clearBtn.click();
    });
    expect(container.textContent).toContain('Order list is empty');

    await simulateHidScan('6291107450112', { gapMs: 12 });
    expect(container.textContent).toContain('Afnan 9PM Elixir Extrait 100ML');
    expect(container.textContent).toContain('1 item in order');

    // Complete sale -> opens double-verify confirmation modal before finalizing; after confirming, scanning next item works smoothly
    const completeBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Complete sale (')
    ) as HTMLButtonElement;
    expect(completeBtn).toBeTruthy();
    await act(async () => {
      completeBtn.click();
    });
    expect(mockCreateOrder).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Double-Verify Sale Before Completion');

    const confirmCompleteBtn = Array.from(document.body.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Complete Sale')
    ) as HTMLButtonElement;
    expect(confirmCompleteBtn).toBeTruthy();
    await act(async () => {
      confirmCompleteBtn.click();
    });
    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('Sale Completed Successfully');

    // Immediately scan next customer's product without clicking Skip Printing
    await simulateHidScan('40063813', { gapMs: 12 });
    expect(container.textContent).toContain('Armaf Dunescape EDP 100ML');
    expect(container.textContent).toContain('1 item in order');
  });

  it('5. Normal typing in customer/search/discount fields stays unaffected, while burst scan leaves focused inputs clean', async () => {
    vi.useFakeTimers();

    act(() => {
      root.render(<WalkInPOS />);
    });

    const searchInput = container.querySelector(
      'input[placeholder="Search product name, brand or SKU"]'
    ) as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="Optional"]') as HTMLInputElement;
    const phoneInput = container.querySelector(
      'input[placeholder="01XXXXXXXXX (blank = anonymous walk-in)"]'
    ) as HTMLInputElement;
    const discountInput = container.querySelector(
      'input[aria-label="Overall discount"]'
    ) as HTMLInputElement;

    // Human typing inside Customer Name
    await act(async () => {
      nameInput.focus();
      setInputValue(nameInput, 'Nabila Rahman');
    });
    expect(nameInput.value).toBe('Nabila Rahman');

    // Rapid HID scan while Search input is focused with partial text
    await act(async () => {
      searchInput.focus();
      setInputValue(searchInput, 'Dune');
    });
    await simulateHidScan('8800112233445', { gapMs: 10, focusedInput: searchInput });

    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(searchInput.value).toBe('Dune');

    // Normal typing in Phone and Discount works normally
    await act(async () => {
      phoneInput.focus();
      setInputValue(phoneInput, '01711223344');
      discountInput.focus();
      setInputValue(discountInput, '150');
    });
    expect(phoneInput.value).toBe('01711223344');
    expect(discountInput.value).toBe('150');
    expect(container.textContent).toContain('৳2,600');
  });

  it('6. Camera deduplicator and ZXing canvas fallback handle continuous scans and duplicate bottle re-scans cleanly', () => {
    const dedup = new CameraFrameDeduplicator(1800, 450);

    // Same barcode held in consecutive frames (<1800ms) is ignored
    expect(dedup.shouldAccept('8800112233445', 1000)).toBe(true);
    expect(dedup.shouldAccept('8800112233445', 1150)).toBe(false);
    expect(dedup.shouldAccept('8800112233445', 1500)).toBe(false);

    // Different barcode accepted immediately
    expect(dedup.shouldAccept('40063813', 1600)).toBe(true);

    // Moving bottle away (>=450ms empty frames) clears cooldown so scanning a 2nd identical bottle works
    dedup.noteEmptyFrame(1700);
    dedup.noteEmptyFrame(2200);
    expect(dedup.shouldAccept('40063813', 2300)).toBe(true);

    // ZXing fallback reader initializes cleanly & handles blank frames safely without throwing
    const reader = createZxingReader();
    const blankRgba = new Uint8ClampedArray(64 * 64 * 4).fill(255);
    expect(decodeRgbaFrameWithZxing(reader, blankRgba, 64, 64)).toBeNull();
  });

  it('7. Phone camera scanner modal streams rear camera, scans multiple barcodes continuously into the same cart, handles unknown codes & torch, and stops tracks on close', async () => {
    vi.useFakeTimers();

    const stopTrackSpy = vi.fn();
    const applyConstraintsSpy = vi.fn().mockResolvedValue(undefined);
    const fakeTrack = {
      stop: stopTrackSpy,
      getCapabilities: () => ({ torch: true }),
      applyConstraints: applyConstraintsSpy,
    } as unknown as MediaStreamTrack;
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
    } as unknown as MediaStream;
    const getUserMediaMock = vi.fn().mockResolvedValue(fakeStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    // Sequence of frame detections across consecutive 150ms loop ticks:
    // tick 1: EAN-13, tick 2: duplicate frame ignored, tick 3: EAN-8, tick 4: unrecognized, tick 5: Code 128
    const frameSequence: Array<Array<{ rawValue: string }>> = [
      [{ rawValue: '8800112233445' }],
      [{ rawValue: '8800112233445' }],
      [{ rawValue: '40063813' }],
      [{ rawValue: '0000000000000' }],
      [{ rawValue: 'LAT-KHAMRAH-09' }],
    ];
    let frameIdx = 0;

    class MockBarcodeDetector {
      static async getSupportedFormats() {
        return ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
      }
      async detect() {
        const res = frameSequence[frameIdx] || [];
        frameIdx += 1;
        return res;
      }
    }
    (window as any).BarcodeDetector = MockBarcodeDetector;

    act(() => {
      root.render(<WalkInPOS />);
    });

    const camBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Scan with Camera')
    ) as HTMLButtonElement;
    expect(camBtn).toBeTruthy();

    await act(async () => {
      camBtn.click();
    });

    // Wait for getUserMedia + BarcodeDetector setup promises
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getUserMediaMock).toHaveBeenCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({
          facingMode: { ideal: 'environment' },
        }),
        audio: false,
      })
    );

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();
    Object.defineProperty(videoEl, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(videoEl, 'videoWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(videoEl, 'videoHeight', { configurable: true, get: () => 480 });

    // Torch button should be visible when capabilities.torch is true
    const flashBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Flash'
    ) as HTMLButtonElement;
    expect(flashBtn).toBeTruthy();
    await act(async () => {
      flashBtn.click();
      await Promise.resolve();
    });
    expect(applyConstraintsSpy).toHaveBeenCalledWith({
      advanced: [{ torch: true }],
    });

    // Advance through all 5 scan frames without closing the camera modal
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        vi.advanceTimersByTime(160);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    // All 3 recognized products added to the SAME POS cart; duplicate frame ignored; unrecognized shown gracefully
    expect(container.textContent).toContain('Scanned: 3');
    expect(container.textContent).toContain('Added Lattafa Khamrah Qahwa EDP 100ML');
    expect(container.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(container.textContent).toContain('Armaf Dunescape EDP 100ML');
    expect(container.textContent).toContain('Lattafa Khamrah Qahwa EDP 100ML');
    expect(container.textContent).toContain('3 items in order');

    // Close camera scanner manually -> tracks stopped & torch turned off
    const closeBtn = container.querySelector(
      'button[aria-label="Close camera scanner"]'
    ) as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();
    await act(async () => {
      closeBtn.click();
      await Promise.resolve();
    });

    expect(stopTrackSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('div[role="dialog"]')).toBeNull();

    // Physical scanner still works after closing camera scanner
    await simulateHidScan('6291107450112', { gapMs: 12 });
    expect(container.textContent).toContain('Afnan 9PM Elixir Extrait 100ML');
    expect(container.textContent).toContain('4 items in order');
  });

  it('8. Camera permission denial displays recoverable error UI without disrupting POS', async () => {
    const deniedErr = new Error('Permission denied');
    deniedErr.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(deniedErr) },
    });

    act(() => {
      root.render(<WalkInPOS />);
    });

    const camBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Scan with Camera')
    ) as HTMLButtonElement;

    await act(async () => {
      camBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Camera permission was denied');
    expect(container.textContent).toContain('Retry Camera');

    const closeBtn = container.querySelector(
      'button[aria-label="Close camera scanner"]'
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('div[role="dialog"]')).toBeNull();
  });

  it('9. Search/manual adds require mandatory barcode verification (zero bypass) and unlock only after scanning via HID or phone camera', async () => {
    vi.useFakeTimers();

    act(() => {
      root.render(<WalkInPOS />);
    });

    const searchInput = container.querySelector(
      'input[placeholder="Search product name, brand or SKU"]'
    ) as HTMLInputElement;
    expect(searchInput).toBeTruthy();

    // Add Khadlaj via search dropdown click (NOT scanned)
    await act(async () => {
      searchInput.focus();
      setInputValue(searchInput, 'KDL006');
    });
    const sugItem = Array.from(container.querySelectorAll('.sug div')).find(d =>
      d.textContent?.includes('Khadlaj Karus Gold Absolu EDP 100ML')
    ) as HTMLElement;
    expect(sugItem).toBeTruthy();
    await act(async () => {
      sugItem.click();
    });

    // Compact icon indicator shown without bulky warning banners or duplicate camera buttons
    expect(container.querySelector('[data-testid="pos-barcode-verification-banner"]')).toBeNull();
    expect(container.querySelector('[data-testid="pos-rail-barcode-warning"]')).toBeNull();
    expect(container.querySelector('[data-testid="pos-line-unverified-prod_1"]')?.textContent).toContain('0/1');
    expect(container.textContent).not.toContain('Barcode verification mandatory');
    expect(container.textContent).not.toContain('Skip barcode');
    expect(container.textContent).not.toContain('Disable scanner');
    expect(container.textContent).not.toContain('Mark verified');

    const getCompleteBtn = () =>
      Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Complete sale (')
      ) as HTMLButtonElement;
    expect(getCompleteBtn().disabled).toBe(true);

    // Invoice Preview Confirm button must also remain disabled while unverified
    const invoicePreviewBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Invoice Preview'
    ) as HTMLButtonElement;
    await act(async () => {
      invoicePreviewBtn.click();
    });
    const invoiceConfirmBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Place Order')
    ) as HTMLButtonElement;
    expect(invoiceConfirmBtn.disabled).toBe(true);
    const closePreviewBtn = Array.from(container.querySelectorAll('button'))
      .filter(b => b.textContent?.trim() === '×')
      .pop() as HTMLButtonElement;
    expect(closePreviewBtn).toBeTruthy();
    await act(async () => {
      closePreviewBtn.click();
    });
    expect(container.textContent).toContain('1 item in order');

    // Scan once via HID -> verifies existing 0/1 -> 1/1 without increasing quantity
    await simulateHidScan('8800112233445', { gapMs: 10 });
    expect(container.textContent).toContain('1 item in order');
    expect(container.querySelector('[data-testid="pos-line-verified-prod_1"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="pos-line-unverified-prod_1"]')).toBeNull();
    expect(getCompleteBtn().disabled).toBe(false);

    // Increase quantity with + button -> becomes 2 units, only 1/2 verified -> Complete sale disabled again
    const incBtn = container.querySelector(
      'button[aria-label="Increase quantity for Khadlaj Karus Gold Absolu EDP 100ML"]'
    ) as HTMLButtonElement;
    await act(async () => {
      incBtn.click();
    });
    expect(container.textContent).toContain('2 items in order');
    expect(container.querySelector('[data-testid="pos-line-unverified-prod_1"]')?.textContent).toContain('1/2');
    expect(getCompleteBtn().disabled).toBe(true);

    // Verify the 2nd unit using top toolbar phone camera scanner
    const fakeTrack = {
      stop: vi.fn(),
      getCapabilities: () => ({}),
    } as unknown as MediaStreamTrack;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [fakeTrack],
          getVideoTracks: () => [fakeTrack],
        }),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    class SingleShotDetector {
      static async getSupportedFormats() {
        return ['ean_13'];
      }
      private done = false;
      async detect() {
        if (this.done) return [];
        this.done = true;
        return [{ rawValue: '8800112233445' }];
      }
    }
    (window as any).BarcodeDetector = SingleShotDetector;

    const camButtons = Array.from(container.querySelectorAll('button')).filter(b =>
      b.textContent?.includes('Scan with Camera')
    ) as HTMLButtonElement[];
    // Only the single toolbar camera button should exist (no duplicate banner button)
    expect(camButtons.length).toBe(1);

    await act(async () => {
      camButtons[0].click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(videoEl, 'videoWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(videoEl, 'videoHeight', { configurable: true, get: () => 480 });

    await act(async () => {
      vi.advanceTimersByTime(160);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const closeCamBtn = container.querySelector(
      'button[aria-label="Close camera scanner"]'
    ) as HTMLButtonElement;
    await act(async () => {
      closeCamBtn.click();
    });

    expect(container.textContent).toContain('2 items in order');
    expect(container.querySelector('[data-testid="pos-line-verified-prod_1"]')?.textContent).toContain('2/2');
    expect(getCompleteBtn().disabled).toBe(false);
  });

  it('10. Double-verify confirmation modal intercepts Complete sale, allows Cancel without creating order, and finalizes only on Confirm & Complete Sale', async () => {
    vi.useFakeTimers();
    mockCreateOrder.mockResolvedValue({
      id: 'ord_pos_confirm',
      invoice_number: 'INV-9100',
      customer_name: 'Walk-in Customer',
      total: 2750,
      items: [],
      payments: [],
    });

    act(() => {
      root.render(<WalkInPOS />);
    });

    await simulateHidScan('8800112233445', { gapMs: 10 });
    expect(container.querySelector('[data-testid="pos-line-verified-prod_1"]')).toBeTruthy();

    const completeBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Complete sale (')
    ) as HTMLButtonElement;
    await act(async () => {
      completeBtn.click();
    });

    const modal = document.body.querySelector('[data-testid="pos-double-verify-modal"]') as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.textContent).toContain('Khadlaj Karus Gold Absolu EDP 100ML');
    expect(modal.textContent).toContain('৳2,750');
    expect(mockCreateOrder).not.toHaveBeenCalled();

    // Cancel aborts safely without submitting
    const cancelBtn = Array.from(modal.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Cancel'
    ) as HTMLButtonElement;
    await act(async () => {
      cancelBtn.click();
    });
    expect(document.body.querySelector('[data-testid="pos-double-verify-modal"]')).toBeNull();
    expect(mockCreateOrder).not.toHaveBeenCalled();

    // Click Complete sale again -> Confirm & Complete Sale finalizes order
    await act(async () => {
      completeBtn.click();
    });
    const confirmBtn = Array.from(
      document.body.querySelector('[data-testid="pos-double-verify-modal"]')!.querySelectorAll('button')
    ).find(b => b.textContent?.includes('Confirm & Complete Sale')) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('Sale Completed Successfully');
  });

  it('11. Products without a barcode can be added via search and completed without barcode scanning', async () => {
    mockCreateOrder.mockResolvedValue({
      id: 'ord_pos_n bc',
      invoice_number: 'INV-9101',
      customer_name: 'Walk-in Customer',
      total: 850,
      items: [],
      payments: [],
    });

    act(() => {
      root.render(<WalkInPOS />);
    });

    const searchInput = container.querySelector(
      'input[placeholder="Search product name, brand or SKU"]'
    ) as HTMLInputElement;
    await act(async () => {
      searchInput.focus();
      setInputValue(searchInput, 'DEC001');
    });
    const sugItem = Array.from(container.querySelectorAll('.sug div')).find(d =>
      d.textContent?.includes('Mirage Oud Decant 10ML')
    ) as HTMLElement;
    expect(sugItem).toBeTruthy();
    await act(async () => {
      sugItem.click();
    });

    expect(container.textContent).toContain('Mirage Oud Decant 10ML');
    expect(container.querySelector('[data-testid="pos-line-unverified-prod_no_barcode"]')).toBeNull();

    const completeBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Complete sale (')
    ) as HTMLButtonElement;
    expect(completeBtn.disabled).toBe(false);

    await act(async () => {
      completeBtn.click();
    });

    const modal = document.body.querySelector('[data-testid="pos-double-verify-modal"]') as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.textContent).toContain('No barcode');

    const confirmBtn = Array.from(modal.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Confirm & Complete Sale')
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('Sale Completed Successfully');
  });
});

