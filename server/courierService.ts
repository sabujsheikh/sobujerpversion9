import { db } from './db';
import { Order, CourierProviderId, CourierConnectionState } from '../src/types';

export interface CourierConsignmentResult {
  consignment_id: number | string;
  invoice: string;
  tracking_code: string;
  recipient_name?: string;
  recipient_phone?: string;
  recipient_address?: string;
  cod_amount: number;
  delivery_charge: number;
  actual_charge?: number | null;
  customer_delivery_charge: number;
  merchant_payout: number;
  status: string;
  tracking_message?: string;
  created_at?: string;
  updated_at?: string;
  weight?: number;
  note?: string;
  provider?: CourierProviderId;
  recovered_existing?: boolean;
}

export interface CourierBulkParcelResult {
  order_id: string;
  invoice: string;
  status: 'success' | 'error' | 'already_booked';
  consignment_id?: number | string;
  tracking_code?: string;
  cod_amount?: number;
  actual_charge?: number | null;
  customer_delivery_charge?: number;
  merchant_payout?: number;
  carrier_status?: string;
  error?: string;
  retryable?: boolean;
}

export interface CourierBalanceResult {
  status: number;
  current_balance: number;
  message?: string;
}

export interface CourierStatusResult {
  status: number;
  delivery_status: string;
  tracking_message?: string;
  consignment_id?: number | string;
  tracking_code?: string;
  invoice?: string;
  delivery_charge?: number;
  cod_amount?: number;
  updated_at?: string;
  from_cache?: boolean;
}

export interface CourierConnectionTestResult {
  success: boolean;
  message: string;
  baseUrl: string;
  carrier: string;
  balance?: number;
  status: string;
  connection_state: CourierConnectionState;
  checked_at: string;
}

export interface CourierHealthSnapshot {
  provider: 'steadfast';
  connection_state: CourierConnectionState;
  is_live: boolean;
  api_configured: boolean;
  using_demo_credentials: boolean;
  base_url: string;
  balance: number | null;
  last_health_check_at?: string;
  last_sync_at?: string;
  last_error?: string;
  rate_limited_until?: string | null;
  cache_entries: number;
  retry_queue_count: number;
}

export interface CourierReturnRequestApiResult {
  id?: number | string;
  consignment_id?: number | string;
  invoice?: string;
  tracking_code?: string;
  reason?: string;
  status: string;
  raw?: any;
}

export interface CourierPaymentApiRecord {
  payment_id: string;
  amount: number;
  method: string;
  due_bills?: number;
  paid_bills?: number;
  charges?: number;
  total?: number;
  status_label?: string;
  created_at?: string;
  ready_at?: string | null;
  paid_at?: string | null;
}

export class CourierApiUnavailableError extends Error {
  public readonly retryable = true;
  public readonly statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'CourierApiUnavailableError';
    this.statusCode = statusCode;
  }
}

export class CourierApiRateLimitError extends CourierApiUnavailableError {
  public readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs = 60000) {
    super(message, 429);
    this.name = 'CourierApiRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export class CourierApiAuthError extends Error {
  public readonly retryable = false;
  public readonly statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = 'CourierApiAuthError';
    this.statusCode = statusCode;
  }
}

export class CourierApiValidationError extends Error {
  public readonly retryable = false;
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CourierApiValidationError';
    this.statusCode = statusCode;
  }
}

export class CourierProviderNotConfiguredError extends Error {
  public readonly provider: CourierProviderId;
  public readonly retryable = false;
  constructor(provider: CourierProviderId, message: string) {
    super(message);
    this.name = 'CourierProviderNotConfiguredError';
    this.provider = provider;
  }
}

export interface CourierProviderAdapter {
  readonly id: CourierProviderId;
  readonly name: string;
  readonly integration_mode: 'live_api' | 'manual_tariff_ready';
  readonly supports_live_booking: boolean;
  readonly supports_webhooks: boolean;
  isEnabled(): boolean;
  isConfigured(): boolean;
  createConsignment(
    order: Order,
    options?: {
      note?: string;
      weightGrams?: number;
      checkExistingRemote?: boolean;
    }
  ): Promise<CourierConsignmentResult>;
  queryStatus(
    identifier: { consignmentId?: string | number; trackingCode?: string; invoice?: string } | string,
    options?: { skipCache?: boolean; throwOnRateLimit?: boolean }
  ): Promise<CourierStatusResult | null>;
  testConnection(): Promise<CourierConnectionTestResult>;
}

const DEMO_CREDENTIAL_MARKERS = new Set([
  'demo-api-key',
  'demo-secret-key',
  'stdf_live_key_9981247',
  'sec_live_mirage_88419',
]);

function isDemoOrPlaceholderSecret(val: string): boolean {
  const trimmed = String(val || '').trim();
  if (!trimmed) return true;
  if (DEMO_CREDENTIAL_MARKERS.has(trimmed)) return true;
  if (trimmed.toLowerCase().includes('demo')) return true;
  if (trimmed.includes('••••')) return true;
  return false;
}

export class SteadfastAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'steadfast';
  public readonly name = 'Steadfast Courier';
  public readonly integration_mode = 'live_api' as const;
  public readonly supports_live_booking = true;
  public readonly supports_webhooks = true;

  private statusCache = new Map<string, { fetchedAt: number; result: CourierStatusResult }>();
  private readonly STATUS_CACHE_TTL_MS = 60_000;
  private rateLimitedUntil = 0;
  private lastError: string | undefined;
  private lastBalance: number | null = null;
  private lastHealthCheckAt: string | undefined;

  public isEnabled(): boolean {
    return db.isCourierProviderEnabled('steadfast');
  }

  public getConfig() {
    const rawApiKey = db.getCourierPlaintextSecret('api_key') || process.env.STEADFAST_API_KEY || '';
    const rawSecretKey = db.getCourierPlaintextSecret('secret_key') || process.env.STEADFAST_SECRET_KEY || '';
    let rawBaseUrl = (
      db.courierApiConfig.base_url ||
      process.env.STEADFAST_BASE_URL ||
      'https://portal.steadfast.com.bd/api/v1'
    ).replace(/\/+$/, '');

    if (
      rawBaseUrl.includes('127.0.0.1:4000') ||
      rawBaseUrl.includes('localhost:4000') ||
      !rawBaseUrl.startsWith('http')
    ) {
      rawBaseUrl = 'https://portal.steadfast.com.bd/api/v1';
      db.courierApiConfig.base_url = rawBaseUrl;
      if (
        db.settings.courier_base_url &&
        (db.settings.courier_base_url.includes('127.0.0.1:4000') ||
          db.settings.courier_base_url.includes('localhost:4000'))
      ) {
        db.settings.courier_base_url = rawBaseUrl;
      }
    }

    const apiKey = rawApiKey.trim();
    const secretKey = rawSecretKey.trim();
    const isLive = Boolean(db.courierApiConfig.is_live);
    const hasCredentials = Boolean(apiKey && secretKey);
    const isDemoKey = isDemoOrPlaceholderSecret(apiKey) || isDemoOrPlaceholderSecret(secretKey);

    return {
      baseUrl: rawBaseUrl,
      apiKey,
      secretKey,
      isLive,
      hasCredentials,
      isDemoKey,
    };
  }

  public getConnectionState(): CourierConnectionState {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      return 'simulation';
    }
    if (!cfg.hasCredentials || cfg.isDemoKey) {
      return 'disconnected';
    }
    if (this.lastError || db.courierApiConfig.status === 'error') {
      return 'error';
    }
    return 'live_connected';
  }

  public isConfigured(): boolean {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      return true; // Simulation mode works without production credentials
    }
    return cfg.hasCredentials && !cfg.isDemoKey;
  }

  public getHealthSnapshot(): CourierHealthSnapshot {
    const cfg = this.getConfig();
    const connection_state = this.getConnectionState();
    return {
      provider: 'steadfast',
      connection_state,
      is_live: cfg.isLive,
      api_configured: cfg.hasCredentials && !cfg.isDemoKey,
      using_demo_credentials: cfg.isDemoKey,
      base_url: cfg.baseUrl,
      balance: cfg.isLive && !cfg.isDemoKey ? (this.lastBalance ?? db.courierApiConfig.last_balance ?? null) : null,
      last_health_check_at: this.lastHealthCheckAt || db.courierApiConfig.last_health_check_at,
      last_sync_at: db.courierApiConfig.last_sync_at,
      last_error: this.lastError || db.courierApiConfig.last_error,
      rate_limited_until: this.rateLimitedUntil > Date.now() ? new Date(this.rateLimitedUntil).toISOString() : null,
      cache_entries: this.statusCache.size,
      retry_queue_count: db.courierRetryQueue.size,
    };
  }

  public clearStatusCache(key?: string): void {
    if (key) {
      this.statusCache.delete(key);
    } else {
      this.statusCache.clear();
    }
  }

  private getHeaders() {
    const { apiKey, secretKey } = this.getConfig();
    return {
      'Api-Key': apiKey,
      'Secret-Key': secretKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  private assertLiveCredentials(): ReturnType<SteadfastAdapter['getConfig']> {
    const cfg = this.getConfig();
    if (cfg.isLive && (!cfg.hasCredentials || cfg.isDemoKey)) {
      this.lastError = 'Live mode enabled without valid production Steadfast Api-Key and Secret-Key';
      db.courierApiConfig.status = 'unconfigured';
      db.courierApiConfig.connection_state = 'disconnected';
      db.courierApiConfig.last_error = this.lastError;
      throw new CourierProviderNotConfiguredError(
        'steadfast',
        'Steadfast Live Mode is enabled, but valid production Api-Key and Secret-Key are missing (demo keys are blocked in live mode). Configure production credentials in Courier Settings or switch back to Simulation Mode.'
      );
    }
    return cfg;
  }

  private async fetchWithResilience(
    url: string,
    init: RequestInit,
    opts?: { maxRetries?: number; timeoutMs?: number; retryDelayBaseMs?: number }
  ): Promise<{ response: Response; text: string; data: any }> {
    const now = Date.now();
    if (this.rateLimitedUntil > now) {
      const waitSec = Math.ceil((this.rateLimitedUntil - now) / 1000);
      throw new CourierApiRateLimitError(
        `Steadfast API rate-limit cooldown active. Retry allowed in ${waitSec}s.`,
        this.rateLimitedUntil - now
      );
    }

    const maxRetries = opts?.maxRetries ?? 2;
    const timeoutMs = opts?.timeoutMs ?? 15_000;
    const baseDelay = opts?.retryDelayBaseMs ?? 250;

    let lastErr: any;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          ...init,
          signal: controller.signal,
        });
        clearTimeout(timer);

        const text = await response.text();
        let data: any = null;
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          // non-JSON response on 5xx or outage should be treated as transient unavailable
          if (response.status >= 500 || response.status === 429) {
            throw new CourierApiUnavailableError(
              `Steadfast returned non-JSON response (HTTP ${response.status})`,
              response.status
            );
          }
          throw new CourierApiUnavailableError(
            `Steadfast returned unexpected non-JSON payload (HTTP ${response.status})`,
            response.status
          );
        }

        if (response.status === 401 || response.status === 403) {
          const msg = data?.message || data?.error || `Steadfast authentication failed (HTTP ${response.status})`;
          this.lastError = msg;
          db.courierApiConfig.status = 'error';
          db.courierApiConfig.connection_state = 'error';
          db.courierApiConfig.last_error = msg;
          // Do NOT retry authentication failures
          throw new CourierApiAuthError(msg, response.status);
        }

        if (response.status === 429) {
          const retryAfterHeader = Number(response.headers.get('retry-after'));
          const cooldownMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(retryAfterHeader * 1000, 120_000)
            : 30_000;
          this.rateLimitedUntil = Date.now() + cooldownMs;
          const err = new CourierApiRateLimitError(
            `Steadfast API rate limit reached (HTTP 429): ${data?.message || 'Too many requests'}`,
            cooldownMs
          );
          if (attempt < maxRetries && cooldownMs <= 2000) {
            await new Promise((r) => setTimeout(r, cooldownMs));
            continue;
          }
          throw err;
        }

        if (response.status >= 500) {
          const err = new CourierApiUnavailableError(
            `Steadfast API temporarily unavailable (HTTP ${response.status}): ${data?.message || 'Server error'}`,
            response.status
          );
          lastErr = err;
          if (attempt < maxRetries) {
            const backoff = baseDelay * Math.pow(2, attempt) + Math.floor(Math.random() * 75);
            await new Promise((r) => setTimeout(r, backoff));
            continue;
          }
          throw err;
        }

        // Other 4xx validation errors: never retry
        if (response.status >= 400 && response.status < 500) {
          const errorMessage =
            data?.message ||
            data?.error ||
            (data?.errors ? JSON.stringify(data.errors) : `HTTP ${response.status} Validation Error`);
          throw new CourierApiValidationError(`Steadfast API Error: ${errorMessage}`, response.status);
        }

        this.lastError = undefined;
        db.courierApiConfig.last_error = undefined;
        return { response, text, data };
      } catch (err: any) {
        clearTimeout(timer);
        if (
          err instanceof CourierApiAuthError ||
          err instanceof CourierApiValidationError ||
          err instanceof CourierProviderNotConfiguredError
        ) {
          throw err;
        }
        if (err instanceof CourierApiRateLimitError) {
          throw err;
        }
        const isAbort = err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('abort');
        const wrapped =
          err instanceof CourierApiUnavailableError
            ? err
            : new CourierApiUnavailableError(
                isAbort
                  ? `Steadfast API request timed out after ${timeoutMs}ms`
                  : `Steadfast API unreachable: ${err?.message || 'Network failure'}`
              );
        lastErr = wrapped;
        if (attempt < maxRetries) {
          const backoff = baseDelay * Math.pow(2, attempt) + Math.floor(Math.random() * 75);
          await new Promise((r) => setTimeout(r, backoff));
          continue;
        }
        this.lastError = wrapped.message;
        db.courierApiConfig.last_error = wrapped.message;
        throw wrapped;
      }
    }

    throw lastErr || new CourierApiUnavailableError('Steadfast API request failed');
  }

  private buildCreateOrderPayload(
    order: Order,
    options?: { note?: string; weightGrams?: number }
  ) {
    const weightKg = options?.weightGrams
      ? Math.max(0.1, Number((options.weightGrams / 1000).toFixed(2)))
      : order.package_weight_grams
      ? Math.max(0.1, Number((order.package_weight_grams / 1000).toFixed(2)))
      : 0.5;

    const remainingCod =
      order.courier_cod_amount !== undefined
        ? order.courier_cod_amount
        : order.due_amount !== undefined
        ? order.due_amount
        : order.total;

    const itemSummary = (order.items || [])
      .map((i) => `${i.product_name} x${i.quantity}`)
      .join(', ')
      .slice(0, 200);
    const totalLot = (order.items || []).reduce((s, i) => s + Math.max(1, Number(i.quantity || 1)), 0) || 1;

    return {
      weightKg,
      payload: {
        invoice: order.invoice_number,
        recipient_name: (order.customer_name || 'Customer').slice(0, 100),
        recipient_phone: order.customer_phone || '01700000000',
        recipient_address: (order.delivery_address_text || 'Dhaka, Bangladesh').slice(0, 250),
        cod_amount: Math.max(0, Math.round(remainingCod)),
        note: String(options?.note || order.notes || order.qa_notes || 'Fragile Perfume Product').slice(0, 480),
        item_description: itemSummary || undefined,
        total_lot: totalLot,
        delivery_type: 0,
      },
    };
  }

  private normalizeConsignmentResponse(
    rawConsignment: any,
    order: Order,
    fallbackWeightKg?: number,
    fallbackNote?: string,
    recoveredExisting = false
  ): CourierConsignmentResult {
    const consignmentId = rawConsignment.consignment_id || rawConsignment.id;
    if (!consignmentId) {
      throw new Error(`Steadfast API succeeded but returned no consignment_id: ${JSON.stringify(rawConsignment)}`);
    }

    // Never fabricate a fake tracking code in live mode; preserve what Steadfast returned (or empty string if pending assignment)
    const trackingCode = String(rawConsignment.tracking_code || '').trim();
    const rawActual =
      rawConsignment.actual_charge !== undefined ? rawConsignment.actual_charge : rawConsignment.delivery_fee;
    const actualCharge =
      rawActual !== undefined && rawActual !== null && !isNaN(Number(rawActual)) && Number(rawActual) > 0
        ? Number(rawActual)
        : null;
    const customerDeliveryCharge = Number(rawConsignment.customer_delivery_charge ?? order.delivery_charge);
    const codAmt = Number(rawConsignment.cod_amount ?? order.courier_cod_amount ?? order.total);
    const merchantPayout = Number(
      rawConsignment.merchant_payout ?? (actualCharge !== null ? codAmt - actualCharge : codAmt)
    );
    const carrierStatus = String(rawConsignment.status || rawConsignment.delivery_status || 'in_review');

    return {
      provider: 'steadfast',
      consignment_id: consignmentId,
      invoice: rawConsignment.invoice || order.invoice_number,
      tracking_code: trackingCode || String(consignmentId),
      recipient_name: rawConsignment.recipient_name || order.customer_name,
      recipient_phone: rawConsignment.recipient_phone || order.customer_phone,
      recipient_address: rawConsignment.recipient_address || order.delivery_address_text,
      cod_amount: codAmt,
      delivery_charge: customerDeliveryCharge,
      actual_charge: actualCharge,
      customer_delivery_charge: customerDeliveryCharge,
      merchant_payout: merchantPayout,
      status: carrierStatus,
      tracking_message: rawConsignment.tracking_message,
      created_at: rawConsignment.created_at,
      updated_at: rawConsignment.updated_at,
      weight: rawConsignment.weight ?? fallbackWeightKg,
      note: rawConsignment.note ?? fallbackNote,
      recovered_existing: recoveredExisting,
    };
  }

  private buildSimulationConsignment(
    order: Order,
    weightKg: number,
    note: string,
    codAmount: number
  ): CourierConsignmentResult {
    const mockConsignmentId = Math.floor(100000 + Math.random() * 900000);
    const mockTracking = `ST${Date.now().toString().slice(-6)}${mockConsignmentId.toString().slice(-4)}`;
    const calc = db.calculateSteadfastCharge(order.delivery_address_text || '', order.package_weight_grams);
    return {
      provider: 'steadfast',
      consignment_id: mockConsignmentId,
      invoice: order.invoice_number,
      tracking_code: mockTracking,
      recipient_name: order.customer_name,
      recipient_phone: order.customer_phone,
      recipient_address: order.delivery_address_text,
      cod_amount: codAmount,
      delivery_charge: calc.actualFee,
      actual_charge: calc.actualFee,
      customer_delivery_charge: Math.round(order.delivery_charge),
      merchant_payout: Math.max(0, codAmount - calc.actualFee),
      status: 'in_review',
      weight: weightKg,
      note,
    };
  }

  private async tryRecoverExistingConsignmentByInvoice(
    order: Order
  ): Promise<CourierConsignmentResult | null> {
    try {
      const existing = await this.queryStatus({ invoice: order.invoice_number }, { skipCache: true });
      if (existing && (existing.consignment_id || existing.tracking_code)) {
        return {
          provider: 'steadfast',
          consignment_id: existing.consignment_id || existing.tracking_code || order.invoice_number,
          invoice: existing.invoice || order.invoice_number,
          tracking_code: String(existing.tracking_code || existing.consignment_id || ''),
          recipient_name: order.customer_name,
          recipient_phone: order.customer_phone,
          recipient_address: order.delivery_address_text,
          cod_amount: Math.max(
            0,
            Math.round(order.courier_cod_amount ?? order.due_amount ?? order.total)
          ),
          delivery_charge: Math.round(order.delivery_charge),
          actual_charge:
            existing.delivery_charge !== undefined && existing.delivery_charge !== null && existing.delivery_charge > 0
              ? Number(existing.delivery_charge)
              : null,
          customer_delivery_charge: Math.round(order.delivery_charge),
          merchant_payout: Math.max(0, Math.round(order.courier_cod_amount ?? order.total)),
          status: existing.delivery_status || 'in_review',
          tracking_message: existing.tracking_message,
          updated_at: existing.updated_at,
          recovered_existing: true,
        };
      }
    } catch {
      // Recovery check is best-effort
    }
    return null;
  }

  public async createConsignment(
    order: Order,
    options?: {
      note?: string;
      weightGrams?: number;
      checkExistingRemote?: boolean;
    }
  ): Promise<CourierConsignmentResult> {
    const cfg = this.getConfig();
    const { weightKg, payload } = this.buildCreateOrderPayload(order, options);

    // Explicitly separate Simulation vs Live Mode — NEVER generate fake tracking IDs in Live Mode
    if (!cfg.isLive) {
      return this.buildSimulationConsignment(order, weightKg, payload.note, payload.cod_amount);
    }

    this.assertLiveCredentials();

    // Duplicate-booking prevention on retries or flagged checks: query Steadfast by invoice before POST
    const hasRetryRecord = db.courierRetryQueue.has(order.id);
    if (options?.checkExistingRemote || hasRetryRecord) {
      const recovered = await this.tryRecoverExistingConsignmentByInvoice(order);
      if (recovered) {
        return recovered;
      }
    }

    const targetUrl = `${cfg.baseUrl}/create_order`;
    try {
      const { data: responseData } = await this.fetchWithResilience(targetUrl, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });

      if (responseData.status && responseData.status !== 200 && responseData.status !== 201) {
        const errorMessage =
          responseData.message ||
          responseData.error ||
          (responseData.errors ? JSON.stringify(responseData.errors) : `Steadfast status ${responseData.status}`);
        throw new CourierApiValidationError(`Steadfast Courier Booking Error: ${errorMessage}`, Number(responseData.status) || 400);
      }

      const rawConsignment = responseData.consignment || responseData;
      db.courierApiConfig.status = 'connected';
      db.courierApiConfig.connection_state = 'live_connected';
      return this.normalizeConsignmentResponse(rawConsignment, order, weightKg, payload.note, false);
    } catch (err: any) {
      // On network timeout / 5xx / transient error, check if Steadfast actually created the consignment before failing!
      if (err instanceof CourierApiUnavailableError) {
        const recovered = await this.tryRecoverExistingConsignmentByInvoice(order);
        if (recovered) {
          db.courierApiConfig.status = 'connected';
          db.courierApiConfig.connection_state = 'live_connected';
          return recovered;
        }
      }
      throw err;
    }
  }

  public async createBulkConsignments(
    orders: Order[],
    options?: { note?: string; checkExistingRemote?: boolean }
  ): Promise<CourierBulkParcelResult[]> {
    const cfg = this.getConfig();
    if (!orders || orders.length === 0) return [];

    const results: CourierBulkParcelResult[] = [];
    const pendingOrders: Order[] = [];

    for (const order of orders) {
      if (order.courier_booked && order.courier_consignment_id) {
        results.push({
          order_id: order.id,
          invoice: order.invoice_number,
          status: 'already_booked',
          consignment_id: order.courier_consignment_id,
          tracking_code: order.courier_tracking_code,
          error: 'Already booked',
        });
      } else {
        pendingOrders.push(order);
      }
    }

    if (pendingOrders.length === 0) return results;

    if (!cfg.isLive) {
      for (const order of pendingOrders) {
        const { weightKg, payload } = this.buildCreateOrderPayload(order, options);
        const sim = this.buildSimulationConsignment(order, weightKg, payload.note, payload.cod_amount);
        results.push({
          order_id: order.id,
          invoice: order.invoice_number,
          status: 'success',
          consignment_id: sim.consignment_id,
          tracking_code: sim.tracking_code,
          cod_amount: sim.cod_amount,
          actual_charge: sim.actual_charge,
          customer_delivery_charge: sim.customer_delivery_charge,
          merchant_payout: sim.merchant_payout,
          carrier_status: sim.status,
        });
      }
      return results;
    }

    this.assertLiveCredentials();

    // Pre-check any order in retry queue or when checkExistingRemote is set
    const toBook: Order[] = [];
    for (const order of pendingOrders) {
      if (options?.checkExistingRemote || db.courierRetryQueue.has(order.id)) {
        const existing = await this.tryRecoverExistingConsignmentByInvoice(order);
        if (existing) {
          results.push({
            order_id: order.id,
            invoice: order.invoice_number,
            status: 'success',
            consignment_id: existing.consignment_id,
            tracking_code: existing.tracking_code,
            cod_amount: existing.cod_amount,
            actual_charge: existing.actual_charge,
            customer_delivery_charge: existing.customer_delivery_charge,
            merchant_payout: existing.merchant_payout,
            carrier_status: existing.status,
          });
          continue;
        }
      }
      toBook.push(order);
    }

    // Steadfast /create_order/bulk-order allows up to 500 parcels per request
    const CHUNK_SIZE = 500;
    for (let idx = 0; idx < toBook.length; idx += CHUNK_SIZE) {
      const chunk = toBook.slice(idx, idx + CHUNK_SIZE);
      const orderByInvoice = new Map<string, Order>();
      const bulkItems = chunk.map((order) => {
        orderByInvoice.set(order.invoice_number, order);
        return this.buildCreateOrderPayload(order, options).payload;
      });

      try {
        const { data: responseData } = await this.fetchWithResilience(
          `${cfg.baseUrl}/create_order/bulk-order`,
          {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify({ data: bulkItems }),
          },
          { maxRetries: 1 }
        );

        const rawList: any[] = Array.isArray(responseData)
          ? responseData
          : Array.isArray(responseData?.data)
          ? responseData.data
          : Array.isArray(responseData?.consignments)
          ? responseData.consignments
          : [];

        const matchedInvoices = new Set<string>();
        for (const item of rawList) {
          const inv = String(item?.invoice || '').trim();
          const order = orderByInvoice.get(inv);
          if (!order) continue;
          matchedInvoices.add(inv);

          const itemFailed =
            item?.status === 'error' ||
            item?.error ||
            (!item?.consignment_id && item?.status && item.status !== 200 && item.status !== 'success' && item.status !== 'in_review');

          if (itemFailed || !item?.consignment_id) {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'error',
              error: String(item?.error || item?.message || 'Steadfast rejected parcel in bulk batch'),
              retryable: false,
            });
          } else {
            const norm = this.normalizeConsignmentResponse(item, order);
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'success',
              consignment_id: norm.consignment_id,
              tracking_code: norm.tracking_code,
              cod_amount: norm.cod_amount,
              actual_charge: norm.actual_charge,
              customer_delivery_charge: norm.customer_delivery_charge,
              merchant_payout: norm.merchant_payout,
              carrier_status: norm.status,
            });
          }
        }

        // Any parcels not returned in response list: check status_by_invoice or report explicit error
        for (const order of chunk) {
          if (matchedInvoices.has(order.invoice_number)) continue;
          const recovered = await this.tryRecoverExistingConsignmentByInvoice(order);
          if (recovered) {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'success',
              consignment_id: recovered.consignment_id,
              tracking_code: recovered.tracking_code,
              cod_amount: recovered.cod_amount,
              actual_charge: recovered.actual_charge,
              customer_delivery_charge: recovered.customer_delivery_charge,
              merchant_payout: recovered.merchant_payout,
              carrier_status: recovered.status,
            });
          } else {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'error',
              error: 'No consignment confirmation returned in bulk response',
              retryable: true,
            });
          }
        }
      } catch (chunkErr: any) {
        // Recover any parcels created remotely before timeout/failure, mark remaining explicitly
        for (const order of chunk) {
          const recovered =
            chunkErr instanceof CourierApiUnavailableError
              ? await this.tryRecoverExistingConsignmentByInvoice(order)
              : null;
          if (recovered) {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'success',
              consignment_id: recovered.consignment_id,
              tracking_code: recovered.tracking_code,
              cod_amount: recovered.cod_amount,
              actual_charge: recovered.actual_charge,
              customer_delivery_charge: recovered.customer_delivery_charge,
              merchant_payout: recovered.merchant_payout,
              carrier_status: recovered.status,
            });
          } else {
            results.push({
              order_id: order.id,
              invoice: order.invoice_number,
              status: 'error',
              error: chunkErr?.message || 'Bulk booking request failed',
              retryable: Boolean(chunkErr?.retryable),
            });
          }
        }
      }
    }

    return results;
  }

  public async getBalance(): Promise<CourierBalanceResult> {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      throw new CourierProviderNotConfiguredError(
        'steadfast',
        'Merchant balance is only fetched from Steadfast in Live Mode (Simulation mode does not hold a real Steadfast merchant balance).'
      );
    }
    this.assertLiveCredentials();

    const { data } = await this.fetchWithResilience(`${cfg.baseUrl}/get_balance`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    const balance = Number(data?.current_balance ?? 0);
    this.lastBalance = balance;
    db.courierApiConfig.last_balance = balance;
    return {
      status: Number(data?.status ?? 200),
      current_balance: balance,
      message: data?.message,
    };
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    const cfg = this.getConfig();
    const checkedAt = new Date().toISOString();
    this.lastHealthCheckAt = checkedAt;
    db.courierApiConfig.last_health_check_at = checkedAt;

    if (!cfg.isLive) {
      this.lastError = undefined;
      db.courierApiConfig.status = 'connected';
      db.courierApiConfig.connection_state = 'simulation';
      db.courierApiConfig.last_error = undefined;
      return {
        success: true,
        message:
          'Steadfast Simulation Mode is active. Bookings and webhook simulations run locally without hitting Steadfast servers. Enter production Api-Key/Secret-Key and enable Live Mode to connect to Steadfast.',
        baseUrl: cfg.baseUrl,
        carrier: 'Steadfast Courier Bangladesh (Simulation)',
        status: 'simulation',
        connection_state: 'simulation',
        checked_at: checkedAt,
      };
    }

    if (!cfg.hasCredentials || cfg.isDemoKey) {
      const msg = cfg.isDemoKey && cfg.hasCredentials
        ? 'Demo/placeholder API credentials cannot be used in Live Mode. Enter real Steadfast merchant Api-Key & Secret-Key.'
        : 'API credentials missing. Enter valid Steadfast Api-Key and Secret-Key.';
      this.lastError = msg;
      db.courierApiConfig.status = 'unconfigured';
      db.courierApiConfig.connection_state = 'disconnected';
      db.courierApiConfig.last_error = msg;
      return {
        success: false,
        message: msg,
        baseUrl: cfg.baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        status: 'disconnected',
        connection_state: 'disconnected',
        checked_at: checkedAt,
      };
    }

    try {
      const { data } = await this.fetchWithResilience(
        `${cfg.baseUrl}/get_balance`,
        { method: 'GET', headers: this.getHeaders() },
        { maxRetries: 1, timeoutMs: 12_000 }
      );

      if (data?.status && Number(data.status) !== 200) {
        const msg = data?.message || `Steadfast returned status ${data.status}`;
        this.lastError = msg;
        db.courierApiConfig.status = 'error';
        db.courierApiConfig.connection_state = 'error';
        db.courierApiConfig.last_error = msg;
        return {
          success: false,
          message: `Steadfast API Error: ${msg}`,
          baseUrl: cfg.baseUrl,
          carrier: 'Steadfast Courier Bangladesh',
          status: 'error',
          connection_state: 'error',
          checked_at: checkedAt,
        };
      }

      const balance = Number(data?.current_balance ?? 0);
      this.lastBalance = balance;
      this.lastError = undefined;
      db.courierApiConfig.status = 'connected';
      db.courierApiConfig.connection_state = 'live_connected';
      db.courierApiConfig.last_balance = balance;
      db.courierApiConfig.last_error = undefined;

      return {
        success: true,
        message: `Steadfast Live API connected (${cfg.baseUrl}). Current Balance: ৳${balance.toLocaleString()}`,
        baseUrl: cfg.baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        balance,
        status: 'live_connected',
        connection_state: 'live_connected',
        checked_at: checkedAt,
      };
    } catch (err: any) {
      const msg = err?.message || `Could not connect to ${cfg.baseUrl}`;
      this.lastError = msg;
      db.courierApiConfig.status = 'error';
      db.courierApiConfig.connection_state = 'error';
      db.courierApiConfig.last_error = msg;
      return {
        success: false,
        message: msg,
        baseUrl: cfg.baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        status: 'error',
        connection_state: 'error',
        checked_at: checkedAt,
      };
    }
  }

  public async queryStatus(
    identifier: { consignmentId?: string | number; trackingCode?: string; invoice?: string } | string,
    options?: { skipCache?: boolean; throwOnRateLimit?: boolean }
  ): Promise<CourierStatusResult | null> {
    const cfg = this.getConfig();

    const cacheKey =
      typeof identifier === 'object'
        ? `cid:${identifier.consignmentId || ''}|trk:${identifier.trackingCode || ''}|inv:${identifier.invoice || ''}`
        : `raw:${String(identifier).trim()}`;

    if (!options?.skipCache) {
      const cached = this.statusCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < this.STATUS_CACHE_TTL_MS) {
        return { ...cached.result, from_cache: true };
      }
    }

    if (!cfg.isLive) {
      const idStr =
        typeof identifier === 'object'
          ? identifier.consignmentId || identifier.trackingCode || identifier.invoice
          : identifier;
      const booking = Array.from(db.courierBookings.values()).find(
        (b) =>
          String(b.consignment_no) === String(idStr) ||
          String(b.booking_id) === String(idStr) ||
          String(b.order_id) === String(idStr) ||
          String(b.invoice_number) === String(idStr)
      );
      if (booking) {
        const res: CourierStatusResult = {
          status: 200,
          delivery_status: booking.carrier_status_raw || booking.status || 'in_transit',
          tracking_message: booking.notes || 'Simulation tracking status',
          consignment_id: booking.booking_id || booking.consignment_no,
          tracking_code: booking.consignment_no,
          invoice: booking.invoice_number || booking.order_id,
          delivery_charge:
            booking.actual_charge !== null && booking.actual_charge !== undefined
              ? booking.actual_charge
              : undefined,
          cod_amount: booking.cod_amount,
          updated_at: booking.updated_at || booking.booked_at,
        };
        this.statusCache.set(cacheKey, { fetchedAt: Date.now(), result: res });
        return res;
      }
      return null;
    }

    this.assertLiveCredentials();

    let endpoint: string;
    if (typeof identifier === 'object') {
      if (identifier.consignmentId && /^\d+$/.test(String(identifier.consignmentId))) {
        endpoint = `${cfg.baseUrl}/status_by_cid/${encodeURIComponent(identifier.consignmentId)}`;
      } else if (identifier.trackingCode) {
        endpoint = `${cfg.baseUrl}/status_by_trackingcode/${encodeURIComponent(identifier.trackingCode)}`;
      } else if (identifier.invoice) {
        endpoint = `${cfg.baseUrl}/status_by_invoice/${encodeURIComponent(identifier.invoice)}`;
      } else if (identifier.consignmentId) {
        endpoint = `${cfg.baseUrl}/status_by_cid/${encodeURIComponent(identifier.consignmentId)}`;
      } else {
        return null;
      }
    } else {
      const idStr = String(identifier).trim();
      if (/^\d+$/.test(idStr)) {
        endpoint = `${cfg.baseUrl}/status_by_cid/${encodeURIComponent(idStr)}`;
      } else if (idStr.startsWith('INV') || idStr.includes('-')) {
        endpoint = `${cfg.baseUrl}/status_by_invoice/${encodeURIComponent(idStr)}`;
      } else {
        endpoint = `${cfg.baseUrl}/status_by_trackingcode/${encodeURIComponent(idStr)}`;
      }
    }

    try {
      const { data } = await this.fetchWithResilience(
        endpoint,
        { method: 'GET', headers: this.getHeaders() },
        { maxRetries: 1, timeoutMs: 12_000 }
      );
      if (data && (data.status === 200 || data.delivery_status)) {
        const result: CourierStatusResult = {
          status: Number(data.status || 200),
          delivery_status: String(data.delivery_status || data.status || 'in_review'),
          tracking_message: data.tracking_message,
          consignment_id: data.consignment_id,
          tracking_code: data.tracking_code,
          invoice: data.invoice,
          delivery_charge: data.delivery_charge !== undefined ? Number(data.delivery_charge) : undefined,
          cod_amount: data.cod_amount !== undefined ? Number(data.cod_amount) : undefined,
          updated_at: data.updated_at,
        };
        if (this.statusCache.size > 500) {
          const oldestKey = this.statusCache.keys().next().value;
          if (oldestKey) this.statusCache.delete(oldestKey);
        }
        this.statusCache.set(cacheKey, { fetchedAt: Date.now(), result });
        return result;
      }
      return null;
    } catch (err: any) {
      if (err instanceof CourierApiRateLimitError && options?.throwOnRateLimit) {
        throw err;
      }
      if (err instanceof CourierApiValidationError && err.statusCode === 404) {
        return null;
      }
      console.error(`[Steadfast API] Status query error for ${JSON.stringify(identifier)}:`, err?.message || err);
      return null;
    }
  }

  public async createReturnRequest(params: {
    consignment_id?: string | number;
    invoice?: string;
    tracking_code?: string;
    reason?: string;
  }): Promise<CourierReturnRequestApiResult> {
    if (!params.consignment_id && !params.invoice && !params.tracking_code) {
      throw new CourierApiValidationError('At least one of consignment_id, invoice, or tracking_code is required.');
    }
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      return {
        id: `SIM-RET-${Date.now()}`,
        consignment_id: params.consignment_id,
        invoice: params.invoice,
        tracking_code: params.tracking_code,
        reason: params.reason || 'Merchant return requested',
        status: 'pending',
        raw: { simulated: true, ...params },
      };
    }

    this.assertLiveCredentials();
    const body: Record<string, any> = {};
    if (params.consignment_id) body.consignment_id = params.consignment_id;
    if (params.invoice) body.invoice = params.invoice;
    if (params.tracking_code) body.tracking_code = params.tracking_code;
    if (params.reason) body.reason = String(params.reason).slice(0, 480);

    const { data } = await this.fetchWithResilience(
      `${cfg.baseUrl}/create_return_request`,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(body),
      },
      { maxRetries: 1 }
    );

    return {
      id: data?.id ?? data?.data?.id,
      consignment_id: data?.consignment_id ?? data?.consignment?.consignment_id ?? params.consignment_id,
      invoice: data?.consignment?.invoice ?? params.invoice,
      tracking_code: data?.consignment?.tracking_code ?? params.tracking_code,
      reason: data?.reason ?? params.reason,
      status: String(data?.status ?? data?.consignment?.status ?? 'pending'),
      raw: data,
    };
  }

  public async getReturnRequests(): Promise<CourierReturnRequestApiResult[]> {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      return Array.from(db.courierReturnRequests.values()).map((r) => ({
        id: r.steadfast_return_id || r.id,
        consignment_id: r.consignment_id,
        invoice: r.invoice,
        tracking_code: r.tracking_code,
        reason: r.reason,
        status: r.status,
      }));
    }

    this.assertLiveCredentials();
    const { data } = await this.fetchWithResilience(
      `${cfg.baseUrl}/get_return_request`,
      { method: 'GET', headers: this.getHeaders() },
      { maxRetries: 1 }
    );
    const list: any[] = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
    return list.map((item) => ({
      id: item?.id,
      consignment_id: item?.consignment_id ?? item?.consignment?.consignment_id,
      invoice: item?.consignment?.invoice ?? item?.invoice,
      tracking_code: item?.consignment?.tracking_code ?? item?.tracking_code,
      reason: item?.reason,
      status: String(item?.status ?? 'pending'),
      raw: item,
    }));
  }

  public async getReturnRequestById(id: string | number): Promise<CourierReturnRequestApiResult | null> {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      const local = Array.from(db.courierReturnRequests.values()).find(
        (r) => String(r.steadfast_return_id) === String(id) || r.id === String(id)
      );
      if (!local) return null;
      return {
        id: local.steadfast_return_id || local.id,
        consignment_id: local.consignment_id,
        invoice: local.invoice,
        tracking_code: local.tracking_code,
        reason: local.reason,
        status: local.status,
      };
    }

    this.assertLiveCredentials();
    const { data } = await this.fetchWithResilience(
      `${cfg.baseUrl}/get_return_request/${encodeURIComponent(String(id))}`,
      { method: 'GET', headers: this.getHeaders() },
      { maxRetries: 1 }
    );
    if (!data) return null;
    const item = data?.data || data;
    return {
      id: item?.id ?? id,
      consignment_id: item?.consignment_id ?? item?.consignment?.consignment_id,
      invoice: item?.consignment?.invoice ?? item?.invoice,
      tracking_code: item?.consignment?.tracking_code ?? item?.tracking_code,
      reason: item?.reason,
      status: String(item?.status ?? 'pending'),
      raw: data,
    };
  }

  public async getPayments(): Promise<{ source: 'live_api' | 'simulation'; payments: CourierPaymentApiRecord[]; message?: string }> {
    const cfg = this.getConfig();
    if (!cfg.isLive) {
      return {
        source: 'simulation',
        payments: [],
        message: 'Live Steadfast payouts (/payments) require Live Mode with production merchant credentials.',
      };
    }

    this.assertLiveCredentials();
    const { data } = await this.fetchWithResilience(
      `${cfg.baseUrl}/payments`,
      { method: 'GET', headers: this.getHeaders() },
      { maxRetries: 1 }
    );
    const rawList: any[] = Array.isArray(data)
      ? data
      : Array.isArray(data?.payments)
      ? data.payments
      : Array.isArray(data?.data)
      ? data.data
      : [];
    const payments: CourierPaymentApiRecord[] = rawList.map((p) => ({
      payment_id: String(p?.payment_id || p?.id || ''),
      amount: Number(p?.amount ?? 0),
      method: String(p?.method || ''),
      due_bills: p?.due_bills !== undefined ? Number(p.due_bills) : undefined,
      paid_bills: p?.paid_bills !== undefined ? Number(p.paid_bills) : undefined,
      charges: p?.charges !== undefined ? Number(p.charges) : undefined,
      total: p?.total !== undefined ? Number(p.total) : undefined,
      status_label: p?.status_label || p?.status,
      created_at: p?.created_at,
      ready_at: p?.ready_at ?? null,
      paid_at: p?.paid_at ?? null,
    }));

    return { source: 'live_api', payments };
  }
}

export class PathaoAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'pathao';
  public readonly name = 'Pathao Courier';
  public readonly integration_mode = 'manual_tariff_ready' as const;
  public readonly supports_live_booking = false;
  public readonly supports_webhooks = false;

  public isEnabled(): boolean {
    return db.isCourierProviderEnabled('pathao');
  }

  public isConfigured(): boolean {
    return false;
  }

  public async createConsignment(): Promise<CourierConsignmentResult> {
    throw new CourierProviderNotConfiguredError(
      'pathao',
      this.isEnabled()
        ? 'Pathao Courier live API credentials are not configured yet. Use Manual Portal Booking with your Pathao Consignment ID & Tracking Code.'
        : 'Pathao Courier is currently disabled (Coming Soon). Steadfast is the active courier provider. An Owner can enable Pathao in Courier Settings when ready.'
    );
  }

  public async queryStatus(): Promise<CourierStatusResult | null> {
    return null;
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    return {
      success: false,
      message: 'Pathao Courier is disabled by default (Coming Soon). Steadfast is active.',
      baseUrl: 'https://api-hermes.pathao.com',
      carrier: this.name,
      status: 'disconnected',
      connection_state: 'disconnected',
      checked_at: new Date().toISOString(),
    };
  }
}

export class CarryBeeAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'carrybee';
  public readonly name = 'CarryBee Courier';
  public readonly integration_mode = 'manual_tariff_ready' as const;
  public readonly supports_live_booking = false;
  public readonly supports_webhooks = false;

  public isEnabled(): boolean {
    return db.isCourierProviderEnabled('carrybee');
  }

  public isConfigured(): boolean {
    return false;
  }

  public async createConsignment(): Promise<CourierConsignmentResult> {
    throw new CourierProviderNotConfiguredError(
      'carrybee',
      this.isEnabled()
        ? 'CarryBee Courier live API credentials are not configured yet. Use Manual Portal Booking with your CarryBee Consignment ID & Tracking Code.'
        : 'CarryBee Courier is currently disabled (Coming Soon). Steadfast is the active courier provider. An Owner can enable CarryBee in Courier Settings when ready.'
    );
  }

  public async queryStatus(): Promise<CourierStatusResult | null> {
    return null;
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    return {
      success: false,
      message: 'CarryBee Courier is disabled by default (Coming Soon). Steadfast is active.',
      baseUrl: 'https://api.carrybee.com',
      carrier: this.name,
      status: 'disconnected',
      connection_state: 'disconnected',
      checked_at: new Date().toISOString(),
    };
  }
}

const ADAPTER_REGISTRY: Record<CourierProviderId, CourierProviderAdapter> = {
  steadfast: new SteadfastAdapter(),
  pathao: new PathaoAdapter(),
  carrybee: new CarryBeeAdapter(),
};

export function getCourierAdapter(provider?: string | null): CourierProviderAdapter {
  const key = String(provider || 'steadfast').toLowerCase().trim() as CourierProviderId;
  const adapter = ADAPTER_REGISTRY[key];
  if (!adapter) {
    throw new Error(`Unsupported courier provider "${provider}". Supported couriers are Steadfast, Pathao, and CarryBee.`);
  }
  return adapter;
}

export function listCourierAdapters(): CourierProviderAdapter[] {
  return [ADAPTER_REGISTRY.steadfast, ADAPTER_REGISTRY.pathao, ADAPTER_REGISTRY.carrybee];
}

export class CourierService extends SteadfastAdapter {}

export const courierService = ADAPTER_REGISTRY.steadfast as SteadfastAdapter;
