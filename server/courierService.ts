import { db } from './db';
import { Order, CourierProviderId } from '../src/types';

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
  invoice?: string;
  delivery_charge?: number;
  updated_at?: string;
}

export interface CourierConnectionTestResult {
  success: boolean;
  message: string;
  baseUrl: string;
  carrier: string;
  balance?: number;
  status: string;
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
  isConfigured(): boolean;
  createConsignment(
    order: Order,
    options?: {
      note?: string;
      weightGrams?: number;
    }
  ): Promise<CourierConsignmentResult>;
  queryStatus(
    identifier: { consignmentId?: string | number; trackingCode?: string; invoice?: string } | string
  ): Promise<CourierStatusResult | null>;
  testConnection(): Promise<CourierConnectionTestResult>;
}

export class SteadfastAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'steadfast';
  public readonly name = 'Steadfast Courier';
  public readonly integration_mode = 'live_api' as const;
  public readonly supports_live_booking = true;
  public readonly supports_webhooks = true;

  private getConfig() {
    const rawApiKey = db.getCourierPlaintextSecret('api_key') || process.env.STEADFAST_API_KEY || 'demo-api-key';
    const rawSecretKey = db.getCourierPlaintextSecret('secret_key') || process.env.STEADFAST_SECRET_KEY || 'demo-secret-key';
    let rawBaseUrl = (db.courierApiConfig.base_url || process.env.STEADFAST_BASE_URL || 'https://portal.steadfast.com.bd/api/v1').replace(/\/+$/, '');

    if (rawBaseUrl.includes('127.0.0.1:4000') || rawBaseUrl.includes('localhost:4000') || !rawBaseUrl.startsWith('http')) {
      rawBaseUrl = 'https://portal.steadfast.com.bd/api/v1';
      db.courierApiConfig.base_url = rawBaseUrl;
      if (db.settings.courier_base_url && (db.settings.courier_base_url.includes('127.0.0.1:4000') || db.settings.courier_base_url.includes('localhost:4000'))) {
        db.settings.courier_base_url = rawBaseUrl;
      }
    }

    const isLive = Boolean(db.courierApiConfig.is_live);
    const isDemoKey = !rawApiKey || rawApiKey === 'demo-api-key' || rawApiKey.includes('demo') || rawApiKey === 'stdf_live_key_9981247';

    return {
      baseUrl: rawBaseUrl,
      apiKey: rawApiKey.trim(),
      secretKey: rawSecretKey.trim(),
      isLive,
      isDemoKey,
    };
  }

  public isConfigured(): boolean {
    const cfg = this.getConfig();
    return Boolean(cfg.apiKey && cfg.secretKey);
  }

  private getHeaders() {
    const { apiKey, secretKey } = this.getConfig();
    return {
      'Api-Key': apiKey,
      'Secret-Key': secretKey,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  public async createConsignment(
    order: Order,
    options?: {
      note?: string;
      weightGrams?: number;
    }
  ): Promise<CourierConsignmentResult> {
    const { baseUrl, apiKey, isLive, isDemoKey } = this.getConfig();

    if (!apiKey) {
      throw new Error('Courier API Key is not configured. Please check Settings -> Courier Configuration.');
    }

    const weightKg = options?.weightGrams
      ? Math.max(0.1, Number((options.weightGrams / 1000).toFixed(2)))
      : order.package_weight_grams
      ? Math.max(0.1, Number((order.package_weight_grams / 1000).toFixed(2)))
      : 0.5;

    const remainingCod = order.courier_cod_amount !== undefined
      ? order.courier_cod_amount
      : (order.due_amount !== undefined ? order.due_amount : order.total);

    const payload = {
      invoice: order.invoice_number,
      recipient_name: order.customer_name || 'Customer',
      recipient_phone: order.customer_phone || '01700000000',
      recipient_address: order.delivery_address_text || 'Dhaka, Bangladesh',
      cod_amount: Math.max(0, Math.round(remainingCod)),
      customer_delivery_charge: Math.round(order.delivery_charge),
      weight: weightKg,
      note: options?.note || order.notes || order.qa_notes || 'Fragile Perfume Product',
    };

    if (!isLive || isDemoKey) {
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
        cod_amount: payload.cod_amount,
        delivery_charge: calc.actualFee,
        actual_charge: calc.actualFee,
        customer_delivery_charge: Math.round(order.delivery_charge),
        merchant_payout: Math.max(0, payload.cod_amount - calc.actualFee),
        status: 'in_review',
        weight: weightKg,
        note: payload.note,
      };
    }

    const targetUrl = `${baseUrl}/create_order`;

    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
    } catch (networkErr: any) {
      throw new CourierApiUnavailableError(
        `Steadfast API unreachable: ${networkErr?.message || 'Network timeout/failure'}`
      );
    }

    let responseData: any;
    const responseText = await response.text();
    try {
      responseData = JSON.parse(responseText);
    } catch {
      throw new CourierApiUnavailableError(
        `Courier API unavailable or returned non-JSON response (HTTP ${response.status})`,
        response.status
      );
    }

    if (response.status >= 500 || response.status === 429) {
      throw new CourierApiUnavailableError(
        `Steadfast API temporarily unavailable (HTTP ${response.status}): ${responseData?.message || 'Server error'}`,
        response.status
      );
    }

    if (!response.ok || (responseData.status && responseData.status !== 200)) {
      const errorMessage =
        responseData.message ||
        responseData.error ||
        (responseData.errors ? JSON.stringify(responseData.errors) : `HTTP ${response.status} Booking Error`);
      throw new Error(`Steadfast Courier Booking Error: ${errorMessage}`);
    }

    const rawConsignment = responseData.consignment || responseData;
    const consignmentId = rawConsignment.consignment_id || rawConsignment.id || responseData.consignment_id;
    if (!consignmentId) {
      throw new Error(`Steadfast API succeeded but returned no consignment_id: ${JSON.stringify(responseData)}`);
    }

    const trackingCode = rawConsignment.tracking_code || `STF-${consignmentId}`;
    const rawActual = rawConsignment.actual_charge !== undefined ? rawConsignment.actual_charge : rawConsignment.delivery_fee;
    const actualCharge = (rawActual !== undefined && rawActual !== null && !isNaN(Number(rawActual)) && Number(rawActual) > 0)
      ? Number(rawActual)
      : null;
    const customerDeliveryCharge = Number(rawConsignment.customer_delivery_charge ?? order.delivery_charge);
    const merchantPayout = Number(rawConsignment.merchant_payout ?? (actualCharge !== null ? order.total - actualCharge : order.total));
    const carrierStatus = String(rawConsignment.status || 'in_review');

    return {
      provider: 'steadfast',
      consignment_id: consignmentId,
      invoice: rawConsignment.invoice || order.invoice_number,
      tracking_code: trackingCode,
      recipient_name: rawConsignment.recipient_name || order.customer_name,
      recipient_phone: rawConsignment.recipient_phone || order.customer_phone,
      recipient_address: rawConsignment.recipient_address || order.delivery_address_text,
      cod_amount: Number(rawConsignment.cod_amount ?? order.total),
      delivery_charge: customerDeliveryCharge,
      actual_charge: actualCharge,
      customer_delivery_charge: customerDeliveryCharge,
      merchant_payout: merchantPayout,
      status: carrierStatus,
      tracking_message: rawConsignment.tracking_message,
      created_at: rawConsignment.created_at,
      updated_at: rawConsignment.updated_at,
      weight: rawConsignment.weight,
      note: rawConsignment.note,
    };
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    const { baseUrl, apiKey, secretKey, isLive, isDemoKey } = this.getConfig();

    if (!apiKey || !secretKey) {
      return {
        success: false,
        message: 'API credentials missing or unconfigured. Please enter Api-Key and Secret-Key.',
        baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        status: 'unconfigured',
      };
    }

    if (!isLive || isDemoKey) {
      return {
        success: true,
        message: `Steadfast Courier Simulation Mode active. System is fully operational with automated local consignment generation. Set is_live: true with production API keys to dispatch to Steadfast servers.`,
        baseUrl,
        carrier: 'Steadfast Courier Bangladesh (Simulation Mode)',
        balance: 15450,
        status: 'connected',
      };
    }

    const targetUrl = `${baseUrl}/get_balance`;
    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        headers: this.getHeaders(),
      });

      const responseText = await response.text();
      let data: any;
      try {
        data = JSON.parse(responseText);
      } catch {
        return {
          success: false,
          message: `Server returned non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 100)}`,
          baseUrl,
          carrier: 'Steadfast Courier Bangladesh',
          status: 'error',
        };
      }

      if (!response.ok || (data.status && data.status !== 200)) {
        const errorMsg = data.message || `HTTP ${response.status} Authorization/Connection Error`;
        return {
          success: false,
          message: `Steadfast API Error: ${errorMsg}`,
          baseUrl,
          carrier: 'Steadfast Courier Bangladesh',
          status: 'error',
        };
      }

      const balance = Number(data.current_balance ?? 0);
      return {
        success: true,
        message: `Steadfast Courier API handshake successful. Base URL: ${baseUrl}. Current Balance: \u09F3${balance.toLocaleString()}`,
        baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        balance,
        status: 'connected',
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not connect to ${baseUrl}: ${err.message}`,
        baseUrl,
        carrier: 'Steadfast Courier Bangladesh',
        status: 'error',
      };
    }
  }

  public async queryStatus(
    identifier: { consignmentId?: string | number; trackingCode?: string; invoice?: string } | string
  ): Promise<CourierStatusResult | null> {
    const { baseUrl, isLive, isDemoKey } = this.getConfig();
    const headers = this.getHeaders();

    if (!isLive || isDemoKey) {
      const idStr = typeof identifier === 'object'
        ? (identifier.consignmentId || identifier.trackingCode || identifier.invoice)
        : identifier;
      const booking = Array.from(db.courierBookings.values()).find(
        (b) => String(b.consignment_no) === String(idStr) || String(b.booking_id) === String(idStr) || String(b.order_id) === String(idStr) || String(b.invoice_number) === String(idStr)
      );
      if (booking) {
        return {
          status: 200,
          delivery_status: booking.status || 'in_transit',
          tracking_message: booking.notes || 'In transit with Steadfast Courier',
          consignment_id: booking.consignment_no,
          invoice: booking.invoice_number || booking.order_id,
          delivery_charge: (booking.actual_charge !== null && booking.actual_charge !== undefined) ? booking.actual_charge : undefined,
          updated_at: booking.updated_at || booking.booked_at,
        };
      }
      return null;
    }

    let endpoint: string;
    if (typeof identifier === 'object') {
      if (identifier.trackingCode) {
        endpoint = `${baseUrl}/status_by_trackingcode/${encodeURIComponent(identifier.trackingCode)}`;
      } else if (identifier.consignmentId) {
        endpoint = `${baseUrl}/status_by_cid/${encodeURIComponent(identifier.consignmentId)}`;
      } else if (identifier.invoice) {
        endpoint = `${baseUrl}/status_by_invoice/${encodeURIComponent(identifier.invoice)}`;
      } else {
        return null;
      }
    } else {
      const idStr = String(identifier).trim();
      if (/^\d+$/.test(idStr)) {
        endpoint = `${baseUrl}/status_by_cid/${encodeURIComponent(idStr)}`;
      } else if (idStr.startsWith('MPDEMO') || idStr.startsWith('STF') || idStr.startsWith('TRK')) {
        endpoint = `${baseUrl}/status_by_trackingcode/${encodeURIComponent(idStr)}`;
      } else if (idStr.startsWith('INV') || idStr.includes('-')) {
        endpoint = `${baseUrl}/status_by_invoice/${encodeURIComponent(idStr)}`;
      } else {
        endpoint = `${baseUrl}/status_by_trackingcode/${encodeURIComponent(idStr)}`;
      }
    }

    try {
      const res = await fetch(endpoint, { method: 'GET', headers });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.status === 200 || data.delivery_status) {
        return {
          status: data.status || 200,
          delivery_status: data.delivery_status || data.status || 'in_transit',
          tracking_message: data.tracking_message,
          consignment_id: data.consignment_id,
          invoice: data.invoice,
          delivery_charge: data.delivery_charge,
          updated_at: data.updated_at,
        };
      }
      return null;
    } catch (err) {
      console.error(`[Steadfast API] Status query error for ${JSON.stringify(identifier)}:`, err);
      return null;
    }
  }
}

export class PathaoAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'pathao';
  public readonly name = 'Pathao Courier';
  public readonly integration_mode = 'manual_tariff_ready' as const;
  public readonly supports_live_booking = false;
  public readonly supports_webhooks = false;

  public isConfigured(): boolean {
    return false;
  }

  public async createConsignment(): Promise<CourierConsignmentResult> {
    throw new CourierProviderNotConfiguredError(
      'pathao',
      'Pathao Courier live API credentials are not connected yet. Use Manual Portal Booking with your Pathao Consignment ID & Tracking Code — Pathao pricing agreements and settlement reconciliation remain active.'
    );
  }

  public async queryStatus(): Promise<CourierStatusResult | null> {
    return null;
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    return {
      success: false,
      message: 'Pathao Courier API credentials are not configured yet. Pricing tariffs and manual portal settlement are ready.',
      baseUrl: 'https://api-hermes.pathao.com',
      carrier: this.name,
      status: 'unconfigured',
    };
  }
}

export class CarryBeeAdapter implements CourierProviderAdapter {
  public readonly id: CourierProviderId = 'carrybee';
  public readonly name = 'CarryBee Courier';
  public readonly integration_mode = 'manual_tariff_ready' as const;
  public readonly supports_live_booking = false;
  public readonly supports_webhooks = false;

  public isConfigured(): boolean {
    return false;
  }

  public async createConsignment(): Promise<CourierConsignmentResult> {
    throw new CourierProviderNotConfiguredError(
      'carrybee',
      'CarryBee Courier live API credentials are not connected yet. Use Manual Portal Booking with your CarryBee Consignment ID & Tracking Code — CarryBee pricing agreements and settlement reconciliation remain active.'
    );
  }

  public async queryStatus(): Promise<CourierStatusResult | null> {
    return null;
  }

  public async testConnection(): Promise<CourierConnectionTestResult> {
    return {
      success: false,
      message: 'CarryBee Courier API credentials are not configured yet. Pricing tariffs and manual portal settlement are ready.',
      baseUrl: 'https://api.carrybee.com',
      carrier: this.name,
      status: 'unconfigured',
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

