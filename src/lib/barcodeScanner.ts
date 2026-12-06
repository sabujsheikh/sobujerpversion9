import type { Product } from '../types';

export interface HidScannerConfig {
  /** Optional scanner prefix character(s) configured on hardware scanner (e.g. ']' or '~') */
  prefix?: string;
  /** Suffix key terminating a barcode scan (default: 'Enter') */
  suffixKey?: 'Enter' | 'Tab';
  /** Maximum idle pause (ms) between consecutive scanner chars before buffer resets */
  maxIdleMs?: number;
  /** Maximum allowed average inter-character gap (ms) while an editable input is focused */
  editableMaxAvgGapMs?: number;
  /** Maximum allowed single inter-character gap (ms) while an editable input is focused */
  editableMaxSingleGapMs?: number;
  /** Minimum barcode/SKU length required when an editable input is focused */
  editableMinLength?: number;
  /** Minimum barcode/SKU length when no editable input is focused */
  nonEditableMinLength?: number;
}

export interface ScanLookupResult {
  ok: boolean;
  code: string;
  product?: Product;
  productName?: string;
  message: string;
}

/**
 * Normalizes raw scanner / camera / wedge input by trimming control characters
 * and stripping common AIM symbology prefixes (e.g. ]C1, ]E0, ]A0) if present.
 */
export function normalizeScannedCode(rawCode: string): string {
  let code = String(rawCode || '')
    .replace(/[\r\n\t\u0000-\u001f\u007f]/g, '')
    .trim();

  // Strip common 3-character AIM symbology identifier prefixes (e.g. ]E0, ]C1, ]F0)
  if (/^\][A-Za-z][0-9A-Za-z].{3,}$/.test(code)) {
    code = code.slice(3).trim();
  }
  return code;
}

/**
 * Shared product lookup used identically by USB HID scanner, camera scanner,
 * and manual SKU/barcode search.
 */
export function findProductByBarcodeOrSku(products: Product[], rawCode: string): Product | undefined {
  const code = normalizeScannedCode(rawCode);
  if (!code) return undefined;

  const lower = code.toLowerCase();

  // 1. Exact barcode match (and case-insensitive barcode fallback for Code 128 / CapsLock scans)
  const exactBarcode = products.find(p => p.barcode && p.barcode.trim() === code);
  if (exactBarcode) return exactBarcode;

  const caseInsensitiveBarcode = products.find(
    p => p.barcode && p.barcode.trim().toLowerCase() === lower
  );
  if (caseInsensitiveBarcode) return caseInsensitiveBarcode;

  // 2. Case-insensitive SKU match
  const skuMatch = products.find(p => p.sku && p.sku.trim().toLowerCase() === lower);
  if (skuMatch) return skuMatch;

  // 3. UPC-A (12-digit) <-> EAN-13 (leading '0' + 12 digits) equivalence
  if (/^\d{12,13}$/.test(code)) {
    if (code.length === 13 && code.startsWith('0')) {
      const upca = code.slice(1);
      const match = products.find(p => p.barcode && p.barcode.trim() === upca);
      if (match) return match;
    } else if (code.length === 12) {
      const ean13 = `0${code}`;
      const match = products.find(p => p.barcode && p.barcode.trim() === ean13);
      if (match) return match;
    }
  }

  return undefined;
}

export function isEditableTarget(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase() || 'text';
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image'].includes(type);
  }
  return false;
}

interface FocusedInputSnapshot {
  el: HTMLInputElement | HTMLTextAreaElement;
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
}

function captureFocusedSnapshot(el: Element | null): FocusedInputSnapshot | null {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled) return null;
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    try {
      selectionStart = el.selectionStart;
      selectionEnd = el.selectionEnd;
    } catch {
      // Some input types (number) throw on selectionStart access
    }
    return {
      el,
      value: el.value,
      selectionStart,
      selectionEnd,
    };
  }
  return null;
}

function restoreFocusedSnapshot(snapshot: FocusedInputSnapshot | null): void {
  if (!snapshot) return;
  const { el, value, selectionStart, selectionEnd } = snapshot;
  if (!el.isConnected) return;

  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;

  if (el.value !== value) {
    if (nativeSetter) {
      nativeSetter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    if (selectionStart !== null && selectionEnd !== null) {
      try {
        el.setSelectionRange(selectionStart, selectionEnd);
      } catch {
        // Ignore on unsupported input types
      }
    }
  }
}

export interface HidKeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}

/**
 * Pure state machine for USB HID keyboard-wedge barcode scanners.
 * Supports optional prefix/suffix rules plus rapid-burst detection with
 * automatic rollback of any keystrokes that leaked into a focused input.
 */
export class HidBarcodeBuffer {
  private buffer = '';
  private lastCharAt = 0;
  private gaps: number[] = [];
  private prefixMatched = false;
  private snapshot: FocusedInputSnapshot | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cfg: Required<HidScannerConfig>;

  constructor(config?: HidScannerConfig) {
    this.cfg = {
      prefix: config?.prefix ?? '',
      suffixKey: config?.suffixKey ?? 'Enter',
      maxIdleMs: config?.maxIdleMs ?? 120,
      editableMaxAvgGapMs: config?.editableMaxAvgGapMs ?? 55,
      editableMaxSingleGapMs: config?.editableMaxSingleGapMs ?? 105,
      editableMinLength: config?.editableMinLength ?? 6,
      nonEditableMinLength: config?.nonEditableMinLength ?? 3,
    };
  }

  public reset(): void {
    this.buffer = '';
    this.lastCharAt = 0;
    this.gaps = [];
    this.prefixMatched = false;
    this.snapshot = null;
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleReset(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.buffer = '';
      this.lastCharAt = 0;
      this.gaps = [];
      this.prefixMatched = false;
      this.snapshot = null;
      this.idleTimer = null;
    }, Math.max(180, this.cfg.maxIdleMs + 60));
  }

  public handleKeyDown(
    e: HidKeyEventLike,
    activeElement: Element | null,
    nowMs?: number
  ): { scannedCode: string | null; shouldPreventDefault: boolean } {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      return { scannedCode: null, shouldPreventDefault: false };
    }

    const now = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const isSuffix =
      e.key === this.cfg.suffixKey ||
      (this.cfg.suffixKey === 'Enter' && (e.code === 'NumpadEnter' || e.key === '\n' || e.key === '\r'));

    if (isSuffix) {
      if (!this.buffer) {
        this.reset();
        return { scannedCode: null, shouldPreventDefault: false };
      }

      const gapBeforeSuffix = this.lastCharAt > 0 ? now - this.lastCharAt : 0;
      const avgGap =
        this.gaps.length > 0
          ? this.gaps.reduce((sum, g) => sum + g, 0) / this.gaps.length
          : 0;
      const maxGap = this.gaps.length > 0 ? Math.max(...this.gaps) : 0;

      const targetEl = (e.target instanceof Element ? e.target : null) || activeElement;
      const editable = isEditableTarget(targetEl);

      let rawPayload = this.buffer;
      if (this.prefixMatched && this.cfg.prefix && rawPayload.startsWith(this.cfg.prefix)) {
        rawPayload = rawPayload.slice(this.cfg.prefix.length);
      }
      const cleanCode = normalizeScannedCode(rawPayload);

      const isValidScan = editable
        ? (this.prefixMatched && cleanCode.length >= 3) ||
          (cleanCode.length >= this.cfg.editableMinLength &&
            avgGap <= this.cfg.editableMaxAvgGapMs &&
            maxGap <= this.cfg.editableMaxSingleGapMs &&
            gapBeforeSuffix <= this.cfg.maxIdleMs + 25)
        : (this.prefixMatched && cleanCode.length >= 2) ||
          (cleanCode.length >= this.cfg.nonEditableMinLength &&
            avgGap <= 90 &&
            maxGap <= this.cfg.maxIdleMs + 10 &&
            gapBeforeSuffix <= this.cfg.maxIdleMs + 40);

      const snapshotToRestore = this.snapshot;
      this.reset();

      if (isValidScan && cleanCode) {
        if (snapshotToRestore && (!activeElement || snapshotToRestore.el === activeElement)) {
          restoreFocusedSnapshot(snapshotToRestore);
        }
        return { scannedCode: cleanCode, shouldPreventDefault: true };
      }

      return { scannedCode: null, shouldPreventDefault: false };
    }

    // Ignore non-character keys like Shift, CapsLock, Escape, Arrow keys
    if (e.key.length !== 1) {
      return { scannedCode: null, shouldPreventDefault: false };
    }

    if (this.lastCharAt > 0 && now - this.lastCharAt > this.cfg.maxIdleMs) {
      this.reset();
    }

    if (this.buffer === '') {
      const targetEl = (e.target instanceof Element ? e.target : null) || activeElement;
      this.snapshot = isEditableTarget(targetEl) ? captureFocusedSnapshot(targetEl) : null;
      this.prefixMatched = Boolean(this.cfg.prefix && e.key === this.cfg.prefix[0]);
    } else {
      this.gaps.push(now - this.lastCharAt);
    }

    this.buffer += e.key;
    if (this.cfg.prefix && !this.prefixMatched && this.buffer === this.cfg.prefix) {
      this.prefixMatched = true;
    }
    this.lastCharAt = now;
    this.scheduleIdleReset();

    return { scannedCode: null, shouldPreventDefault: false };
  }
}
