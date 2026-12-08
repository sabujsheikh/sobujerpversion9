export interface CompanySettings {
  company_name?: string;
  business_name: string;
  phone: string;
  address: string;
  delivery_fee_inside_dhaka?: number;
  delivery_fee_outside_dhaka?: number;
  inside_dhaka_delivery?: number; // default 70
  outside_dhaka_delivery?: number; // default 120
  rto_risk_threshold?: number; // default 2
  invoice_note_cod?: string; // Default COD invoice note template
  invoice_note_prepaid?: string; // Default Prepaid invoice note template
  max_testers_per_order?: number; // Default 5 free testers per order
  pos_draft_hold_minutes?: number; // Default 45 minutes draft stock hold timeout
  duplicate_order_window_hours?: number; // Default 48 hours duplicate order warning window
  // How long a recently-changed selling price row stays highlighted, in hours.
  // Controls the Products-table row tint (Point 3.3). Default 48 (2 days).
  price_highlight_duration_hours?: number;
  suggested_price_adjustment_percent?: number;
  gemini_api_key?: string;
  courier_api_key?: string;
  courier_secret_key?: string;
  courier_base_url?: string;
  steadfast_api_key?: string;
  steadfast_secret_key?: string;
  membership?: MembershipSettings;
}

export interface Competitor {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}