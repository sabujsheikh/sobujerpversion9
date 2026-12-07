# Mirage Perfume ERP — Finance, Order & Multi-Courier Integration Blueprint

**Date:** 2026-12-06  
**Prerequisite Audit:** `docs/FINANCE_ACCOUNTING_AUDIT.md`  
**Mandate:** Connect Orders, Invoices, Payments, Courier Fulfillment, Customer Profiles, Financial Reports, and Reconciliation cleanly through a single double-entry Source of Truth (`journalEntries`), courier-agnostic adapter architecture (**Steadfast active; Pathao & CarryBee structurally ready; NO RedX**), effective-dated courier pricing, and backend-enforced RBAC.

---

## 1. End-to-End 15-Module Architecture & Source of Truth (SoT) Map

### 1.1 Sources of Truth
| Domain | Operational Subledger (SoT) | Financial General Ledger (SoT) | Synchronization Rule |
|---|---|---|---|
| **1. Orders & Invoices** | `db.orders` (`Order` + `OrderItem[]`) | `db.journalEntries` (`4010`, `4020`, `4025`, `4030`) | Revenue & COGS post **strictly once** on completion/delivery (`delivered`), never twice on pre-paid online confirmation. |
| **2. Customers & Payments** | `db.customers`, `Order.payments[]` (`PaymentTransaction`) | `1010–1040` Cash/Bank/MFS, `2020` Customer Advances, `1110` Customer AR | Pre-delivery payments credit `2020 Customer Advances`; post-delivery collections credit `1110 Customer AR` or `1100 Courier AR` (`courier` orders). |
| **3. Sales Channels** | Normalized `Order.channel` & `channel_label` | Optional analytical tags / reporting slice | Supports `walk-in` (`Walk-in / POS`), `messenger` (`Messenger`), `website` (`Website`), `whatsapp` (`WhatsApp`), `phone` (`Phone / Call`), `other` (`Other / Manual`). Legacy `'walk-in'` & `'messenger'` remain 100% compatible. |
| **4. Inventory & COGS** | `db.inventory`, `db.batches`, `db.stockMovements` | `1200` Inventory Asset, `5010` COGS | `packOrder()` reserves/deducts batches & snapshots `unit_cost_at_sale`. COGS JE posts when delivered (`walk-in` at creation, online at delivery). |
| **5. Courier Booking & Fulfillment** | `db.courierBookings` (`CourierBooking`) | Memo/status tracking until delivery | Multi-courier via `CourierProviderAdapter`. Fulfillment methods: `steadfast`/courier, `in_house`, `instant_delivery`, `self_pickup`, `n_a_walk_in`. |
| **6. COD Collection** | `CourierBooking.cod_amount`, `actual_cod_collected`, `Order.courier_cod_amount` | `1100` Courier Receivable Clearing | Upon courier delivery confirmation (`delivered`), gross deliverable COD debits `1100` (net of any Customer Advance `2020`). |
| **7. Courier Charges & Adjustments** | `db.courierPricingAgreements` + `CourierBooking` itemized fee breakdown | `6030` Courier Freight & RTO, `6035` Courier Discrepancies | Historical order charge breakdown is **snapshotted on the booking/shipment** using the active agreement effective on `booked_at`; future rate edits never rewrite past parcels. |
| **8. Courier Reconciliation & Settlements** | `db.courierSettlementBatches` (`CourierSettlementBatch`) | `1100` Credit, `6030` Freight/COD/VAT Debit, `Bank/MFS` Debit, `6035` Discrepancy | Provider-agnostic shared settlement engine (`settlementEngine`). Unreconciled discrepancy stays explicit (`discrepancy_amount`), never silently written off without Owner/Accountant posting. |
| **9. Bank / MFS Deposit Matching** | `db.paymentAccounts` + `db.reconciliationCheckpoints` | `1020`, `1021`, `1030`, `1040`, `6110` Gateway/Bank Fees | Persistent bank/MFS reconciliation records linked to `CourierSettlementBatch.deposit_reference` & statement balances. |
| **10. Refunds, Cancellations & Returns / RTOs** | `db.customerReturns`, `Order.cancelled_at` | `2020` (pre-delivery cancel), `4030` (post-delivery return), `1200` restock / `6050` damage, `6030` RTO fee | Refunds always debit/credit exact payment account selected/used (never hardcoded `acc_bkash`). |
| **11. Expenses & Overheads** | `db.expenses`, `db.cashierDailyClosings` | `6010–6110` | Every expense & void posts/reverses a balanced JE. |
| **12. Financial Reports** | Derived read-only projections | `db.journalEntries` + `db.accounts` | P&L, Trial Balance, Balance Sheet, Payment Account Statements, Cross-Check read exclusively from `journalEntries`. `IncomeSalesView` & `PayableReceivableView` align with GL rules. |
| **13. Multi-Courier Providers** | Registry: `steadfast` (active), `pathao` (ready), `carrybee` (ready) | Tagged per booking & batch (`courier_provider`) | **Strictly NO RedX anywhere.** Legacy `'redx'` enum value removed. |
| **14. All Sales & Orders UI + Customer RFM** | `AllOrdersView.tsx` + `CustomerProfileDrawer` | Serialized `/api/orders` (RBAC-gated) | 13 Operational Columns for authorized staff; 10-column Owner Financial View + Audited Adjustment modal gated by backend `view_order_financials` / `adjust_order_financials`. |
| **15. Immutability & Audit** | `db.auditLogs` + `Order.financial_adjustments` | Compensating / reversal JEs only | Historical posted JEs are immutable (`405` on edit/delete). Order financial adjustments post compensating JEs with mandatory reason & actor audit trail. |

---

## 2. Chart of Accounts Additions (Non-Breaking)

Existing 34 COA accounts stay untouched so historical balances remain 100% intact. Add 3 precision control accounts (`server/db.ts` seed + hydrate backfill):
- `acc_cust_rec` (`1110`, `asset`) — **Customer Accounts Receivable** (unpaid balances for delivered `in_house`, `self_pickup`, `instant_delivery`, or credit `walk-in` orders).
- `acc_cust_adv` (`2020`, `liability`) — **Customer Advances & Unearned Revenue** (advance payments collected on undelivered online/pre-orders before delivery recognition).
- `acc_gain_loss_adj` (`6120`, `expense`) — **Reconciliation & Rounding Adjustments** (fixes `PaymentsView.tsx:204` manual adjustment crash cleanly and preserves backward compatibility).

>Note: Existing `acc_courier_rec` (`1100`, `Courier Receivable Clearing`) retains its ID and code and is tagged/used across all courier providers (`steadfast`, `pathao`, `carrybee`) via subledger filtering by `courier_provider` on `CourierBooking` & `CourierSettlementBatch`.

---

## 3. Full Transaction Lifecycle & Journal Entry Matrix

### 3.1 Lifecycle Path
```
[1. Invoice / Order Created]
   ├─ Walk-in (delivered immediately) ──► Recognize Revenue + COGS + Payment(s) (+ 1110 AR if partial due)
   └─ Online / Messenger / Scheduled / Pre-order (confirmed)
        ├─ Stock Reserved (no Revenue JE, no COGS JE yet)
        └─ If Advance Payment Collected ──► JE-A1: Dr Cash/Bank/bKash/Nagad, Cr 2020 Customer Advances
   │
   ▼
[2. Packing & Cost Snapshot] (`packOrder`)
   └─ Batch FIFO/explicit deduction + `unit_cost_at_sale` frozen on OrderItems; On Hand -= Qty, Reserved -= Qty
   │
   ▼
[3. Shipment / Courier Booking] (`recordCourierBooking` / `recordDispatch`)
   └─ Assign `courier_provider` (`steadfast` | `pathao` | `carrybee`), snapshot historical rate breakdown from `CourierPricingAgreement` active at `booked_at`
   │
   ▼
[4. Delivery & Revenue Recognition] (`delivered` via Webhook / Courier Sync / In-house Handover / Self-pickup)
   ├─ JE-D1 (Revenue + Receivables/Advance Clearing):
   │     Dr 2020 Customer Advances (prepaid amount applied)
   │     Dr 1100 Courier Receivable (if courier COD due > 0)
   │     Dr 1110 Customer Receivable (if direct/in-house/walk-in credit due > 0)
   │     Dr Payment Account (if cash/wallet collected right at handover)
   │       Cr 4010 Product Sales Revenue (subtotal - discounts)
   │       Cr 4020 Delivery Charge Income (customer delivery_charge)
   │       Cr 4025 Extra Service Income (extra_fee_total, if > 0)
   └─ JE-D2 (COGS & Inventory Relief — idempotent `order:${id}:delivery_cogs`):
         Dr 5010 COGS (sum of item qty * unit_cost_at_sale)
           Cr 1200 Inventory
   │
   ▼
[5. Courier COD Settlement Batch] (`createSettlementBatch` -> `postSettlementBatch`)
   ├─ Itemized per consignment (using frozen snapshot unless manually/API adjusted):
   │     - Base Delivery Charge
   │     - Weight Surcharge
   │     - COD Percentage Fee (e.g. 1% of COD collected)
   │     - VAT / Tax on Courier Charges
   │     - Return / RTO Charge (on RTO parcels)
   │     - Other / Promo Adjustments
   ├─ Net Expected Payout = Total COD Collected − Total Net Courier Deductions
   ├─ JE-S1 (Settlement Posting — idempotent `settlement_batch:${batchId}:post`):
   │     Dr Deposit Bank/bKash Account (`actual_bank_payout`)
   │     Dr 6030 Courier Freight, COD & RTO Charges (breakdown: base + weight + COD fee + VAT + RTO - promo credits)
   │     Dr/Cr 6035 Courier Settlement Discrepancies (ONLY when `discrepancy_amount !== 0` and Owner/Accountant explicitly confirms discrepancy resolution mode: `'post_to_discrepancy'` vs `'keep_pending'` or blocked if unacknowledged)
   │       Cr 1100 Courier Receivable (`total_cod_collected` cleared)
   │
   ▼
[6. Cancellations, Returns & Owner Audited Financial Adjustments]
   ├─ Pre-Delivery Cancel (`confirmed`/`packed`, never delivered):
   │     If customer had advance payment (`2020`):
   │       Dr 2020 Customer Advances, Cr Selected Refund Account (Cash/bKash/Nagad/Bank — defaults to original payment account)
   │     (Zero `4030` Sales Return posted since revenue was never recognized!)
   ├─ Post-Delivery Return / Courier RTO (`delivered` -> `returned` / `rto`):
   │     Dr 4030 Sales Returns & Customer Refunds (`refund_amount` or unpaid `cod` reversal)
   │     Cr 1100 Courier Receivable (unsettled RTO COD reversal) / Selected Refund Account / 1110 Customer AR
   │     If RTO/return courier fee incurred: Dr 6030 Courier Freight & RTO, Cr 1100 (or Deposit/Cash)
   │     If restockable: Dr 1200 Inventory, Cr 5010 COGS; if damaged: Dr 6050 Damaged Stock Loss
   └─ Owner Audited Financial Adjustment (`POST /api/orders/:id/financial-adjustments`):
         Requires reason (>= 5 chars), actor audit, and posts balanced compensating JE (e.g., extra discount, delivery fee adjustment, manual COGS/courier cost override) without touching historical JEs.
```

---

## 4. Payment Status & Payment Method Derivation Rules (Single Canonical Resolver)

All UI tables, serializers, and reports will consume server-computed canonical fields derived via one shared helper (`computeOrderPaymentSummary(order)`):

- **Allowed `payment_status` values (exact spec):**
  1. `'Paid'` — `refundedTotal === 0` (or net payable == 0) AND `completedPaid >= effectiveNetPayable - 0.01`
  2. `'Partially Paid'` — `completedPaid > 0` AND `completedPaid < effectiveNetPayable - 0.01` (and no full refund)
  3. `'Due'` — `completedPaid <= 0` AND `refundedTotal === 0` (includes pure COD orders prior to payout)
  4. `'Refunded'` — `refundedTotal >= completedPaid - 0.01` when `completedPaid > 0` (or `order.refunded_amount >= order.total - 0.01`)
  5. `'Partially Refunded'` — `refundedTotal > 0` AND `refundedTotal < completedPaid - 0.01`

- **Allowed `payment_method_summary` values (exact spec):**
  Inspect all active/completed non-COD-placeholder `PaymentTransaction` rows (plus COD settlement status if settled via batch without mutating method to `'cash'`):
  - 0 completed non-placeholder payments (pure unpaid COD / credit):
    - If `fulfillment_method === 'steadfast'` / courier & `cod_pending` exists: `'COD'` (or `'Due / COD'`) — displayed cleanly as `COD` / `Unpaid` badge in Payment Summary while Payment Method column maps strictly to:
    - Single distinct method from `['Cash', 'bKash', 'Nagad', 'Bank', 'Card']` -> that exact label (`Cash`, `bKash`, `Nagad`, `Bank`, `Card`).
    - 2+ distinct completed methods on the same order -> `'Multiple'` (with hover/popover showing itemized split amounts).
    - If 0 completed real payments exist yet (pending COD/due): `'Cash'` if walk-in pending, or `'—'` / `'COD Pending'` fallback clearly labeled so filters for `Cash | bKash | Nagad | Bank | Card | Multiple` stay accurate and never misclassify settled Courier COD payouts as `'Cash'`!
  - Fix in `postSettlementBatch()`: When settling a courier batch, keep the courier collection record distinguishable (`method: 'bank'` or keep `cod_pending` marked `status: 'completed'`, `collected_via: 'courier_settlement'`, `settlement_batch_id`) instead of rewriting `method: 'cash'`.

---

## 5. Multi-Courier Adapter & Effective-Dated Pricing Design

### 5.1 Provider Scope (Strict)
- **Supported Provider Keys:** `'steadfast' | 'pathao' | 'carrybee'` (plus `'in_house'` / `'instant_delivery'` non-courier fulfillment).
- **NO RedX:** RedX is explicitly excluded from provider registries, adapters, pricing agreements, settlement batches, and webhook logs (`CourierWebhookLog.courier` updated to `'steadfast' | 'pathao' | 'carrybee'`).

### 5.2 Adapter Interface (`server/courier/types.ts` & `server/courierService.ts`)
```ts
export type CourierProviderId = 'steadfast' | 'pathao' | 'carrybee';

export interface CourierCapabilities {
  supportsLiveApi: boolean;
  supportsWebhook: boolean;
  supportsStatusSync: boolean;
  supportsCodCollection: boolean;
  requiresCredentials: boolean;
}

export interface CourierProviderAdapter {
  readonly providerId: CourierProviderId;
  readonly displayName: string;
  readonly capabilities: CourierCapabilities;
  isConfigured(): boolean;
  testConnection(): Promise<CourierConnectionTestResult>;
  createConsignment(order: Order, options?: CreateConsignmentOptions): Promise<CourierConsignmentResult>;
  queryStatus(identifier: CourierLookupIdentifier): Promise<CourierStatusResult | null>;
  calculateExpectedFeeBreakdown(params: FeeCalcInput): CourierChargeBreakdown;
}
```
- **`SteadfastAdapter`**: Wraps existing production-hardened live + simulation Steadfast integration (`create_order`, `get_balance`, `status_by_*`, webhook signature verification). Fully active.
- **`PathaoAdapter`**: Clean structural adapter implementing `CourierProviderAdapter`. Honest status: `isConfigured() -> false` unless Pathao credentials (`client_id`, `client_secret`, `username`, `password`, `store_id`) are explicitly configured in future; throws clear `CourierProviderNotConfiguredError('Pathao live API credentials are not configured yet — book manually or switch to Steadfast')` on live dispatch attempts and uses active Pathao effective-dated rate agreement for fee estimation & manual/settlement reconciliation. **Zero fake live API calls.**
- **`CarryBeeAdapter`**: Identical structural adapter for CarryBee (`CarryBee`), honest uncredentialed guard, effective-dated rate card fee estimation, and full participation in the shared `CourierSettlementBatch` engine for manual/imported CSV settlements.

### 5.3 Effective-Dated Courier Pricing Agreements (`CourierPricingAgreement`)
To prevent historical charge distortion when courier tariffs change:
- Each agreement stores:
  - `id`, `provider`: `'steadfast' | 'pathao' | 'carrybee'`
  - `version_label` (e.g., `'Steadfast Standard 2026 H1'`)
  - `effective_from` (YYYY-MM-DD), `effective_to?: string` (`null` = currently active)
  - `inside_dhaka_base`, `sub_dhaka_base`, `outside_dhaka_base` (BDT)
  - `included_weight_grams` (e.g., `500` or `1000`), `extra_per_kg_fee`
  - `cod_fee_percent` (e.g., `1.0` for 1% COD fee) and `cod_fee_min` / `cod_fee_applies_to_delivery_charge: boolean`
  - `vat_percent` (e.g., `0` or `15` on courier service charge)
  - `return_fee_mode`: `'same_as_delivery' | 'half_delivery' | 'fixed'`, `return_fixed_fee`
  - `is_active: boolean`, `created_at`, `created_by_name`
- **Historical Freeze Rule:** When a `CourierBooking` is booked at `booked_at`, we resolve the agreement where `effective_from <= booked_date && (!effective_to || booked_date <= effective_to)` and snapshot `pricing_agreement_id` + `charge_breakdown`:
  `{ base_charge, weight_charge, cod_fee_percent, cod_fee_amount, vat_amount, return_charge, adjustment_amount, total_courier_charge }`.
- Editing or creating a new `CourierPricingAgreement` for next month **never mutates existing `CourierBooking` charges or past `CourierSettlementBatch` figures**.

---

## 6. Shared Courier Reconciliation & Settlement Engine

- `CourierSettlementBatch` becomes provider-agnostic (`carrier: 'steadfast' | 'pathao' | 'carrybee'`).
- Every batch line (`SettlementBatchItem`) tracks:
  - `expected_cod`, `actual_cod_collected`
  - `customer_delivery_charge`
  - `base_delivery_fee`, `weight_fee`, `cod_fee_percent`, `cod_fee_amount`, `vat_amount`, `return_rto_fee`, `other_adjustment`
  - `actual_courier_charge` (`= base + weight + cod_fee + vat + return_rto + other_adjustment`)
  - `net_payout` (`= actual_cod_collected - actual_courier_charge`)
  - `delivery_charge_variance` (`= customer_delivery_charge - actual_courier_charge`)
- **Batch Summary Totals**:
  - `total_cod_collected`, `total_base_fees`, `total_weight_fees`, `total_cod_fees`, `total_vat_fees`, `total_return_fees`, `total_other_adjustments`, `total_actual_courier_charges`, `net_calculated_payout`, `actual_bank_payout`, `discrepancy_amount`.
- **Discrepancy Policy**:
  - If `|actual_bank_payout - net_calculated_payout| > 0.01`, the UI highlights the exact Taka discrepancy and **requires explicit discrepancy acknowledgement + notes** before posting. Posting creates a balanced JE debiting/crediting `acc_courier_discrepancy (6035)` alongside `acc_courier_exp (6030)`, Deposit Account, and `acc_courier_rec (1100)`. Never silently absorbs variance into freight or auto-reconciles mismatched amounts.

---

## 7. Backend-Enforced RBAC & Order Serialization (`view_order_financials`)

### 7.1 New Capabilities (`src/types.ts`, `src/lib/permissions.ts`)
- Add `'view_order_financials'` and `'adjust_order_financials'` to `Capability`:
  - **`owner` role**: Automatically receives all capabilities (`view_order_financials`, `adjust_order_financials`).
  - **`accountant`, `manager`, `sales`, `packing`, `inventory` templates**: Excluded by default (`view_order_financials` is strictly Owner-only by default, yet modular so Owner can explicitly grant `permission_overrides: { view_order_financials: 'allow' }` to an Accountant later).
- **Backend Enforcement (`server.ts` & `server/routePermissions.ts`)**:
  - `sanitizeOrderForViewer(order, user)` runs on `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/create`, `PUT /api/orders/:id`, etc.:
    - When user lacks `view_order_financials`: strips `unit_cost_at_sale`, `allocations[].unit_cost`, `actual_courier_charge`, `courier_estimated_charge`, `courier_charge_breakdown`, `order_cogs`, `net_product_margin`, `courier_variance`, `net_order_profit`, `financial_adjustments`, and any internal financial margin aggregates.
    - Never relies solely on React hiding columns — network inspection confirms unauthorized roles never receive restricted financial fields.
  - `POST /api/orders/:id/financial-adjustments`: Gated in `ROUTE_PERMISSION_MAP` to `['adjust_order_financials']` (Owner by default).

---

## 8. All Sales & Orders Screen Redesign + Customer Profile RFM

### 8.1 Operational Table — Exact 13 Columns (`AllOrdersView.tsx`)
1. **Invoice No.** (`invoice_number` + order type indicator if `merchant_fulfillment`)
2. **Date** (**2-line format**: Line 1 = Date e.g. `06 Dec 2026`; Line 2 = 12-hr `hh:mm AM/PM` time)
3. **Customer & Address** (Customer Name, Phone, concise delivery address; Merchant/Parcel ID note when dropship)
4. **Sales Channel** (`Walk-in / POS`, `Messenger`, `Website`, `WhatsApp`, `Phone / Call`, `Other / Manual` + fulfillment badge)
5. **Order Status** (`Confirmed`, `Packed`, `Dispatched`, `Delivered`, `Returned`, `RTO`, `Cancelled`)
6. **Items** (Concise SKU/item count summary + expandable popover/drawer detail)
7. **Payment Status** (`Paid`, `Partially Paid`, `Due`, `Refunded`, `Partially Refunded` from canonical resolver)
8. **Payment Method** (`Cash`, `bKash`, `Nagad`, `Bank`, `Card`, `Multiple`, or `COD` if awaiting)
9. **Payment Summary** (Order Total, **Paid** amount, **Due** amount cleanly stacked)
10. **COD** (Remaining COD receivable amount for courier/COD orders; `৳0` / `—` for non-COD)
11. **Consignment** (Courier provider badge `Steadfast`/`Pathao`/`CarryBee` + Consignment ID / Tracking Code + booking state)
12. **Customer Profile** (3 concise inline signals clicking into **Customer Profile Detail Drawer/Panel**:
    - **Relationship**: `New`, `Repeat`, `VIP` (from completed orders/spend)
    - **Customer Value (0–100 RFM)**: Numeric score `0–100` + tier (`High Value`, `Loyal`, `Growing`, `Low`)
    - **Delivery Reliability**: `New` accounts with 0 finalized delivery attempts display **`Unrated`** (never penalized as risky!); otherwise `% Delivered` / `Trusted`, `Moderate`, `RTO Risk`)
13. **Created By** (`created_by_name`)

*(Row action controls: View Details, Record Payment, Print Invoice / Merchant Sticker, and Owner Audited Financial Adjustment trigger inside order detail / row menu).*

### 8.2 Owner Financial View (Backend-Gated Tab/Toggle)
Only rendered when `can('view_order_financials')` (and hydrated from backend-authorized fields):
1. **Invoice No. & Date**
2. **Gross Sales** (`subtotal + delivery_charge + extra_fee_total`)
3. **Discounts & Refunds** (`discount_amount + membership_discount_amount + refunded_amount`)
4. **Net Sales** (`total - refunded_amount`)
5. **Product COGS** (sum of snapshotted `unit_cost_at_sale * qty`)
6. **Gross Product Margin** (`product_net_sales - cogs` & `%`)
7. **Customer Delivery Charged** (`delivery_charge`)
8. **Actual Courier Charges** (`total_courier_charge`: Base + COD % + VAT + RTO + Adj, `Pending` badge if not yet finalized)
9. **Delivery Variance & Settlements** (`customer_delivery_charge - actual_courier_charge`, settlement batch link & payment clearing status)
10. **Net Order Profit** (`Net Sales - COGS - Actual Courier Charges - Financial Adjustments`)

Includes **Financial Filter Chips** (Pending Actual Courier Charge, Negative Delivery Margin, Partially Paid / Due, Unsettled COD, Refunded/RTO) and **Owner Audited Financial Adjustment Modal**.

### 8.3 Explainable 0–100 Customer RFM Engine (`src/lib/customerRfm.ts` & `server/db.ts`)
Deterministic, documented weighted formula (`Recency 30 pts + Frequency 35 pts + Monetary 35 pts = 0–100`):
- **Recency (0–30 pts)** based on days since last non-cancelled order:
  - `<= 15d`: 30 | `<= 30d`: 24 | `<= 60d`: 18 | `<= 90d`: 12 | `<= 180d`: 6 | `> 180d` or none: 2
- **Frequency (0–35 pts)** based on completed/delivered orders (excludes cancelled/RTO):
  - `>= 10`: 35 | `6–9`: 28 | `3–5`: 21 | `2`: 14 | `1`: 7 | `0`: 0
- **Monetary (0–35 pts)** based on net lifetime realized spend (`completedSpend - refunds`):
  - `>= ৳30,000`: 35 | `>= ৳15,000`: 28 | `>= ৳7,500`: 21 | `>= ৳3,000`: 14 | `> ৳0`: 7 | `৳0`: 0
- **Delivery Reliability**:
  - `finalizedDeliveryAttempts = deliveredCount + rtoCount`
  - If `finalizedDeliveryAttempts === 0`: **`Unrated`** (badge: `Unrated`, neutral slate — explicitly distinguishes New/first-time customers from risky repeat refusers).
  - Else `rate = Math.round((deliveredCount / finalizedDeliveryAttempts) * 100)`:
    - `rate >= 90%` & `rtoCount === 0`: `Reliable (${rate}%)`
    - `rate >= 70%`: `Watch (${rate}%)`
    - `< 70%` or `rtoCount >= 2`: `RTO Risk (${rate}%)`
- Clicking **Customer Profile** cell opens a slide-over drawer showing the full **RFM Score Breakdown (R + F + M = X/100)**, total orders, delivered/cancelled/RTO counts, realized spend, outstanding due, channel mix, and recent order timeline.

---

## 9. Phased Implementation & Verification Plan

| Phase | Scope | Key Files | Verification Criteria |
|---|---|---|---|
| **Phase 2** | Shared types (`src/types.ts`), COA additions, `view_order_financials` / `adjust_order_financials` RBAC, backend serializer gating, GL lifecycle fixes (`createOrder`, `recordOrderPayment`, `syncCourierStatus`, `cancelOrder`, `reconcileDailyCashRegister`, `getPaymentAccountStatement`), audited financial adjustments, `Unrated` RFM calculator | `src/types.ts`, `src/lib/permissions.ts`, `src/lib/customerRfm.ts`, `src/lib/orderHelpers.ts`, `server/routePermissions.ts`, `server/db.ts`, `server.ts` | Unit/API tests verify zero revenue double-counting on prepaid Messenger orders, zero negative `acc_courier_rec`, non-Owner `GET /api/orders` strips financial fields, and `PaymentsView` adjustment works. |
| **Phase 3** | Multi-courier adapter registry (`SteadfastAdapter` active, `PathaoAdapter` & `CarryBeeAdapter` structural/uncredentialed, NO RedX), `CourierPricingAgreement` CRUD + historical snapshot engine | `server/courierService.ts`, `server/db.ts`, `server.ts` | Unit tests verify historical bookings keep booked-date tariff snapshot after rate updates; Pathao/CarryBee fail safely without credentials. |
| **Phase 4** | Shared provider-agnostic settlement engine (`base`, `weight`, `cod_fee`, `vat`, `return`, `adjustments`, discrepancy check), Accounting view fixes (`nav-config.ts` dead `/accounting/reconciliation` route restored, `PayableReceivableView`, `IncomeSalesView`, `IncomeView`, `TaxView` warning, `PaymentsView`, `CourierSettlementBatchesTab`, `CourierBookingsView`) | `server/db.ts`, `server.ts`, `src/lib/nav-config.ts`, `src/components/accounting/*`, `src/components/courier/*` | Settlement batch posts itemized `6030` + `6035` discrepancy JEs cleanly; P&L matches GL; Reconciliation tab accessible in nav. |
| **Phase 5–6** | Complete redesign of `AllOrdersView.tsx` (13 operational columns, 2-line date/time, all 6 channels, canonical payment status/method, RFM Customer Profile column + drawer, Financial View 10-column Owner tab, Audited Adjustment modal) + `OrdersList.tsx` / `TodaysOrdersView.tsx` channel/method compatibility | `src/components/orders/AllOrdersView.tsx`, `src/components/orders/OrderFinancialAdjustmentModal.tsx`, `src/components/orders/CustomerRfmDrawer.tsx`, `src/context/AppContext.tsx` | All 13 operational columns + 10 Owner financial columns render cleanly, RBAC hides Owner tab and server strips data for non-Owner, filters/exports work. |
| **Phase 7** | New comprehensive Vitest suite (`tests/finance_courier_integration.test.ts`), full Vitest regression run, `compile_applet`, `lint_applet` | `tests/finance_courier_integration.test.ts` | 100% Vitest pass, clean `tsc`/Vite build, zero lint errors. |
