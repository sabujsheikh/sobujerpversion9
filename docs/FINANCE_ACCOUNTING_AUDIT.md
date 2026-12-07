# Mirage Perfume ERP — Fresh Accounts & Finance Module Audit

**Audit Date:** 2026-12-06  
**Scope:** Complete reassessment of Accounts & Finance UI, backend services (`server/db.ts`, `server/hrService.ts`, `server/courierService.ts`, `server/paymentInboxRoutes.ts`, `server.ts`, `server/routePermissions.ts`), shared types (`src/types.ts`), navigation (`src/lib/nav-config.ts`), RBAC (`src/lib/permissions.ts`), and automated tests (`tests/*`).  
**Module Status:** **NOT COMPLETE — Ongoing evolving module.** Multiple rounds of modifications exist across cashiers, wallets, courier settlements, expenses, HR payroll, and tax/VAT; structural strengths coexist with verified ledger/UI/workflow disconnects documented below.

---

## 1. Preserved Historical Audit Context

This document extends—and must not erase—prior audit records preserved in the repository:

| Prior Artifact | Historical Findings Preserved | Current Re-Verification Status |
|---|---|---|
| `AUDIT_REPORT.md` (2026-09-04) | Flagged hardcoded Owner auto-login (`usr_owner`), spoofable `x-user-id` header fallback, missing backend route capability checks, silent `'acc_cash'` payment fallbacks, raw `console.log` token dumps, `Math.random()` tokens, and `new Function` in Vite PWA build. | **Resolved** in security hardening: global `/api` token verification (`server.ts:297-338`), central `wrapMethodWithAuthorization` + `ROUTE_PERMISSION_MAP` (`server.ts:341-384`, `server/routePermissions.ts`), scrypt hashed passwords, `resolveChartAccount()` validation, and SSE single-use tickets. |
| `PROGRESS.md` | Tracks completed phases (Phase 1–12), 204/130 catalog migration, WAC inventory engine, double-entry `postJournal`, and Payment Inbox isolation. | Core GL & Payment Inbox isolation remain intact; several Phase 6–8 UI views and Phase 10+ multi-channel flows later drifted from strict GL rules. |
| `AGENTS.md` §42 | Recorded open gaps: revenue recognition timing vs dispatch/delivery, courier payout/charge reconciliation, cash drawer variance rules, multi-channel (`in_house`, `instant_delivery`, `self_pickup`) accounting separation, and restricted Packing permissions. | Partially addressed in backend (`syncCourierStatus`, `postSettlementBatch`), yet **critical revenue double-counting on pre-paid online orders, negative courier receivables, VAT decoupling, and dead navigation aliases** still remain open as of this audit. |

---

## 2. Current Accounts & Finance Architecture

### 2.1 Core Double-Entry Engine (`server/db.ts`)
- **Chart of Accounts (`server/db.ts:11716-11752`)**: 34 seeded accounts across `asset` (`1010–1200`), `liability` (`2010–2080`), `equity` (`3010–3020`), `income` (`4010–4090`), and `expense` (`5010`, `6010–6110`).
- **Immutability & Derivation (`server/db.ts:965-1275`)**:
  - `postJournal()` requires `>= 2` lines, strictly validates `|totalDebit - totalCredit| <= 0.01`, assigns sequential `JE-YYYY-NNNN` numbers, and supports triple-key idempotency (`source_type:source_id:event`).
  - `syncAccountBalancesFromJournalEntries()` recomputes every COA `balance` and every linked `PaymentAccount.current_balance` strictly from `journalEntries` (respecting debit-normal Assets/Expenses/Drawings vs credit-normal Liabilities/Income/Capital).
  - `reverseJournalEntry()` creates a compensating reversed entry and flags `is_reversed: true`, `status: 'reversed'`. `PUT/DELETE /api/accounting/journal` return `405 Method Not Allowed` (`server.ts:3781-3793`).
- **Reporting Engine (`server/db.ts:9389-10187`)**:
  - `generateProfitLossReport()`, `generateTrialBalanceReport()`, and `generateBalanceSheetReport()` compute directly from filtered JE lines, keeping Net Profit and Balance Sheet Retained Earnings aligned when evaluated on the same ledger.
  - `generateFinancialCrossCheckReport()` runs 6 automated integrity checks (Trial Balance equilibrium, COA Asset vs PaymentAccounts sum, Order Payments vs Cash/MFS/Bank GL inflows, Courier Receivable GL vs un-settled delivered COD bookings, Inventory Valuation vs `acc_inventory`, and Expenses subledger vs GL).

### 2.2 Dual-Layer Account Model
1. **Chart Accounts (`db.accounts`)**: General ledger accounts (`acc_cash`, `acc_bank`, `acc_bank_personal`, `acc_bkash`, `acc_nagad`, `acc_courier_rec`, `acc_inventory`, `acc_supp_pay`, etc.).
2. **Operational Payment Accounts (`db.paymentAccounts`, `server/db.ts:11755-11841`)**: Cash register, City Bank, Personal Bank, bKash Merchant, Nagad Merchant, each linked to a COA account via `linked_chart_account_id`. Note **1:1 assumption**: if two Payment Accounts ever link to the same COA account (e.g., two banks both linked to `acc_bank`), `syncAccountBalancesFromJournalEntries()` sums *all* `acc_bank` JEs into *each* Payment Account (`server/db.ts:1049-1071`), inflating balances!

---

## 3. Complete Section-by-Section Audit (All 10 Objectives Evaluated)

| Section / Screen | UI Displays | Data Origin & Backend API | Actual Txns vs Synthetic? | Matches GL? | Modifies / Reverses JE? | Cross-Section Divergence | Hardcoded / Stale / Incomplete Logic | Backend Permissions Enforced? | Workflow & Test Coverage |
|---|---|---|---|---|---|---|---|---|---|
| **1. Accounting Dashboard / Financial Control** (`DailyCashView.tsx` overview + `generateDailyBusinessControlReport`) | Daily sales, cash flow, cash/bank/MFS balances, alerts | `GET /api/accounting/reports/daily-control`, `GET /api/accounting/reports/cross-check` | Mix: balances from GL; sales summary from orders | Cash/Bank/MFS match GL; "Today Sales" reads orders by `created_at`/`transaction_date` regardless of delivery status | Read-only | Order total revenue differs from GL `acc_sales_rev` on undelivered Steadfast orders | Cross-check Check #4 flags courier discrepancies without resolving them | Yes (`view_accounts`, `view_full_accounting_pnl`) | Tested in `tests/accounting.test.ts` (partial) |
| **2. Daily Cash / Cash Till** (`DailyCashView.tsx`, `DailyCashTillView.tsx`) | Till balance (`acc_cash`), denomination counter, cash sessions | `GET /api/accounting/cash-register`, `POST /api/accounting/cash-register/reconcile`, `POST /api/accounting/reconcile-bank/mfs` | Register logs + JE on variance | **Broken on positive variance** (`params.session_date` `undefined` bug at `db.ts:7170`) | Creates JE on variance; no reversal | Overlaps with `CashierDailyClosingView` (`/api/cashier-closings`); both can post to `6100`/`4090` for same day | `DailyCashView.tsx` hardcodes `opening_float: 5000, cash_sales_inflow: 0`; `DailyCashTillView.tsx` hardcodes initial form numbers (`38500`, `2400`); inline Reconciliation uses ephemeral `useState(new Set())` | Yes (`manage_accounts`) | Partial test in `accounting.test.ts`; no test for positive variance date bug |
| **3. Daily Cash Closing** (`CashierDailyClosingView.tsx`) | Per-cashier business date shift, sales by method, petty cash expenses, denomination count, GM approval | `GET/POST /api/cashier-closings/*`, `db.refreshClosingCalculations()` | Derived dynamically from `orders` (`business_date`, `closing_id`) & `expenses` | Posts JE on GM `approve` if `cash_variance != 0`; expenses inside closing call `db.recordExpense()` | Creates JE for variance & petty expenses | Can double-count variance if `reconcileDailyCashRegister` is also run for same day | Uses `cashier_id` + `business_date`; order payments on walk-in/cashier shifts work well | Yes (`manage_cashier_closing`, `manage_accounts`) | Dedicated tests exist (`tests/` check) |
| **4. Income (`IncomeView.tsx`)** | Monthly revenue hero, channel split (Messenger vs Showroom), non-cancelled order list | React context `orders` (`GET /api/orders`) | **Synthetic frontend aggregation** (`o.status !== 'cancelled'`) | **NO.** Counts confirmed/packed/dispatched COD orders as income before GL recognition | Read-only | Disagrees sharply with P&L `4010` + `4020` when COD orders are in transit or RTO | Channel split assumes `messenger` vs else (misses Website/WhatsApp/Phone if added); ignores `order_timing === 'pre_order'` | Route gated (`view_accounts`) | **Zero tests** |
| **5. Income & Sales (`IncomeSalesView.tsx`, `SalesPaymentsAccountingView.tsx`)** | Income Overview tab, Sales Financial Ledger, bar charts, CSV export | `orders`, `customerReturns`, `GET /api/accounting/financial-feed-aggregated`, `GET /api/accounting/financial-transactions` | Hybrid: KPIs & table read `orders`; charts & CSV read GL feed | **NO.** KPI revenue & previous customer due computed in-browser from `orders`; GL feed (`pos_sale`) omits `courier_delivered` revenue JEs (`db.ts:8181`) | Read-only | Income Sales table shows un-recognized online orders; GL feed only enriches `txType === 'pos_sale'` | `SalesPaymentsAccountingView` queries `/api/accounting/financial-transactions` which paginates/filters only cash/bank/MFS accounts (`db.ts:8130-8145`) — excludes `acc_courier_rec`! | Yes (`view_sales_financial_ledger`) | **Zero tests** |
| **6. Expenses (`ExpensesView.tsx` + `expenses/*`)** | Operational expenses, shortcuts, templates, categories, budgets, recurring schedules, void flow | `GET/POST /api/accounting/expenses*`, `db.recordExpense`, `db.voidExpense` | Real transactional subledger + GL JEs | **YES** (Dr Expense COA, Cr Payment Account) | Creates JE on record; reverses JE on void (`voidExpense`) | Petty cash via `CashierDailyClosing` also posts to `expenses` | None critical; strong audit & reversal design | Yes (`view_accounts`, `manage_accounts`) | Covered in `accounting.test.ts` |
| **7. Payments (`Orders` payments & customer collections)** | Payment transactions attached to orders; payment recording modal | `POST /api/orders/:id/payments`, `db.recordOrderPayment()` | Subledger on `Order.payments[]` + GL JE | **NO (Critical Flaw).** Credits `acc_courier_rec` (`1100`) unconditionally even when `acc_courier_rec` was never debited (advance before delivery, or `in_house` / `self_pickup`) | Creates JE (`Dr PaymentAccount, Cr acc_courier_rec`) | Drives `acc_courier_rec` negative on advance/local payments and misclassifies non-courier AR/advances as Steadfast Receivable | Also `postSettlementBatch` mutates `cod_pending` payment row to `method: 'cash'`, distorting Payment Method reports | Yes (`record_order_payment`, `manage_accounts`) | Partial test; advance/in-house edge case untested |
| **8. Payment Accounts (`PaymentsView.tsx`)** | Wallet/Bank cards, Fund Transfer, Deposit, Withdraw, Account Statement, Manual Adjustment | `/api/accounting/payment-accounts/*`, `db.getPaymentAccountStatement()` | Real GL-synced balances & JE statements | **Mostly yes, with 2 bugs:** (1) `PaymentsView.tsx:204` sends nonexistent `acc_gain_loss_adj` on Manual Adjustment; (2) `getPaymentAccountStatement()` (`db.ts:8032`) ignores pre-`startDate` opening balance | Transfers/Deposits/Withdrawals/Adjustments post & void JEs | Shared COA mapping bug: 2 payment accounts pointing to same COA share identical GL sum | `getPaymentAccountStatement()` returns all-time `closing_balance` alongside raw `opening_balance` when date range is filtered | Yes (`view_accounts`, `manage_accounts`) | Transfers tested; Manual Adjustment UI broken; date-filtered statement untested |
| **9. Transaction Ledger / Journal (`JournalView.tsx`)** | All `JournalEntry` rows, Dr/Cr breakdown, Manual JE creation, Reverse JE | `GET/POST /api/accounting/journal`, `POST /api/accounting/journal/:id/reverse` | Direct GL master ledger | **YES (Source of Truth)** | Creates Manual JE; Reverses JE (`is_reversed`) | Authoritative ledger | None critical (`PUT/DELETE` strictly `405`) | Yes (`view_accounts`, `manage_accounts`) | Thoroughly tested in `accounting.test.ts` |
| **10. Payable & Receivable (`PayableReceivableView.tsx`)** | Supplier AP tab, Courier COD Receivable tab | `GET /api/suppliers`, `GET /api/accounting/reconciliation` | Operational subledgers (`suppliers`, `courierBookings`) | **NO.** Filters `delivered || in_transit` without checking `payout_status !== 'reconciled'`, falls back `b.actual_charge || b.delivery_charge || 70` (using estimate/default 70), ignores GL `acc_courier_rec`, ignores customer advances/AR | Read-only | Disagrees with Balance Sheet `1100` (`acc_courier_rec`) and omits Customer AR / Prepayments | Hardcodes `'Steadfast Courier'`; does not show settlement batches or partial payments | Route gated (`view_accounts`) | **Zero tests** |
| **11. Financial Reconciliation (`ReconciliationView.tsx`, `CourierSettlementBatchesTab.tsx`)** | Steadfast booking reconciliation, Settlement Batches, Bank/MFS GL reconciliation | `/api/accounting/reconciliation`, `/api/accounting/reconcile-bank`, `/api/accounting/reconcile-mfs`, `/api/courier/settlement-batches/*` | Courier bookings + settlement batches; Bank/MFS manual fee JEs | Settlement batches post clean JEs (`6030`, `6035`, `1100`, Bank), **but Bank/MFS reconciliation has NO statement line matching or persistence** | Settlement Batch posts JE (no batch reversal once posted); Reconcile Bank/MFS posts fee JE only | **DEAD ROUTE IN NAV:** `nav-config.ts:34-35` redirects `/accounting/reconciliation` and `/accounting/courier-reconciliation` to `/accounting/daily-cash`, hiding `ReconciliationView.tsx` from sidebar! | `createSettlementBatch` hardcodes `carrier: 'steadfast' | 'other'` and falls back to `70`/`100`; no COD % fee or VAT/tax on courier charge fields | Yes (`reconcile_courier`, `manage_accounts`) | Courier settlement tested; Bank/MFS matching non-existent |
| **12–15. Financial Reports, P&L, Balance Sheet, Trial Balance (`FinancialReportsCombinedView.tsx`, `FinancialReportsView.tsx`)** | P&L, Balance Sheet, Trial Balance, Payment Accounts Summary, Daily Control, Cross-Check | `GET /api/accounting/reports/pnl|balance-sheet|trial-balance|payment-accounts|daily-control|cross-check` | **Direct GL derivation** (`journalEntries`) | **YES — internally consistent** with `journalEntries` | Read-only | Reflects upstream GL errors (e.g., double-counted prepaid orders, missing VAT accrual) cleanly | `FinancialReportsView.tsx` vs `FinancialReportsCombinedView.tsx` duplicate wrapper components | Yes (`view_full_accounting_pnl`, `view_accounts`) | Tested in `accounting.test.ts` |
| **16. Salary & Payslips (`PayrollView.tsx` + `hr/PayrollAdvancesTab.tsx`)** | Legacy Payroll UI + HR Payroll Run + Salary Advances + Exit FnF | `POST /api/accounting/payroll` (`db.ts:9229`) **AND** `POST /api/hr/advances/:id/disburse`, `POST /api/hr/payroll/finalize`, `POST /api/hr/exits/:id/settle` (`hrService.ts`) | Both persist payslips to `db.payrollRecords` and post JEs | Both post balanced JEs (`6020`, `1150`, `2050`, `2060`, PaymentAccount), **HOWEVER** | Creates JEs; no payroll reversal/void endpoint | **Dual payroll paths can double-pay & double-post!** `POST /api/accounting/payroll` and `POST /api/hr/payroll/finalize` use incompatible IDs (`PAY-...` vs `PR-...`) and `hrService` omits `postJournal` idempotency `sourceType/sourceId/event` (`db.ts:1203` defaults to `'manual'`) | `hrService.finalizePayrollRun` passes `params.actor_name` into `actorId` arg of `postJournal` (`hrService.ts:1754`) leaving `created_by_name: 'System'` | Yes (`view_salary_data`, `manage_payroll`) | HR payroll tested separately; cross-path duplicate risk untested |
| **17. Tax / VAT (`TaxView.tsx`)** | VAT Sales Register, Input VAT Register, Treasury Chalan Deposits, NBR Profile | `GET /api/accounting/tax`, `POST /api/accounting/tax/deposit` (`server.ts:4207-4358`) | **100% synthetic read query** (`5%` of `orders.subtotal` & `purchaseOrders`) vs GL Chalan deposit | **NO.** Orders and POs NEVER post to `acc_vat_payable` (`2070`) or `acc_vat_input` (`1160`), yet Chalan deposit debits `acc_vat_payable` — driving liability negative on Balance Sheet | Chalan deposit posts JE (`Dr 2070/2060/2080, Cr Bank`); no accrual JEs exist | Tax screen shows ৳X payable while Trial Balance `2070` shows ৳0 (or negative!) | Hardcoded NBR BIN/TIN (`server.ts:4270-4284`) and invalid UI default `'pacc_bank_brac'` (`TaxView.tsx:92`) | Yes (`view_accounts`, `manage_accounting`) | **Zero tests** |
| **18. Budgets & Recurring Expenses (`expenses/*`)** | Budget ceilings per category (`daily`/`monthly`), recurring expense reminders | `GET/POST /api/accounting/expense-budgets`, `expense-schedules`, `db.getBudgetsWithStatus()` | Computed from active non-voided `expenses` matching category/period | **YES** (reads same `expenses` backed by JEs) | No JE on budget definition; schedules remind staff to call `recordExpense` | Aligns with Expense Ledger | None critical | Yes (`view_accounts`, `manage_accounts`) | Tested in expense suite |
| **19. Customer & Supplier Financial Records** | Supplier AP (`balance_payable`, statements, POs, Purchase Returns, Payments); Customer `total_spent`, `due_amount`, CRM stats | `/api/suppliers*`, `/api/purchasing/*`, `/api/customers*`, `/api/returns*` | Operational subledgers + GL JEs | **Supplier PO issue:** `receivePurchaseOrderItems` (`db.ts:6240-6282`) credits full landed cost (incl. freight/duty/other costs) to product `acc_supp_pay` & `supp.balance_payable`. **Customer AR:** No `acc_cust_rec` (`1110`) or `acc_cust_adv` (`2020`) COA accounts exist! | Supplier receive/pay/return post JEs; Customer stats mutate on order creation (`total_spent` even before payment/delivery?) | Payment Inbox (`server/paymentInboxRoutes.ts`) is isolated SQLite inbox; checking an email does NOT post to ERP ledger | Supplier `balance_payable` includes freight/duty that may be paid to a third-party logistics vendor instead of the Dubai supplier | Yes (`manage_suppliers`, `manage_accounting`, `view_customers`) | Purchasing & Returns tested; freight-to-supplier & customer AR gap documented |

---

## 4. Verified Critical & High-Risk Issues

### CRIT-01: Double-Counting Revenue, COGS, Inventory Credit & Courier Receivable on Prepaid Online Orders
- **Evidence:** `server/db.ts:2034-2082` (`createOrder`) & `server/db.ts:3637-3686` (`syncCourierStatus`).
- **Exact Mechanism:**
  1. When a Messenger/Steadfast order is created with a partial/full advance payment (e.g., ৳500 bKash on a ৳3,000 order, `status: 'confirmed'`), `createOrder` checks `if ((isDelivered || payments.some(p => p.status === 'completed' && p.amount > 0)) && payments.some(p => p.status === 'completed'))` (`line 2034`) and immediately posts `pos_sale` recognizing **100% of `order.total`** (`acc_sales_rev` + `acc_deliv_inc` + `acc_cogs` + `acc_inventory` credit) and puts `order.total - paidTotal` into `acc_courier_rec`!
  2. Later, when the parcel is actually delivered (`syncCourierStatus` -> `'delivered'`), lines `3644-3686` check `if (!alreadyDelivered)` and post a **SECOND** revenue + COGS + `acc_courier_rec` JE for `order.total`!
  3. Furthermore, for `confirmed` pre-paid orders, COGS & `acc_inventory` credit are posted at confirmation (`line 2067`) *before* `packOrder()` even allocates/deducts batches, causing timing & valuation drift if the order is edited (`editOrder`) or cancelled before packing!
- **Financial Impact:** Inflated Revenue, understated Inventory asset, doubled COGS, and inflated `acc_courier_rec` on every Messenger order with an advance payment.
- **Recommended Correction:**
  - Strict revenue recognition boundary: **Walk-in / Immediate POS (`status === 'delivered'`)** recognizes revenue & COGS immediately. **Undelivered Online/Messenger/Courier orders** record advance receipts as **Customer Advance / Unearned Revenue Liability (`2020`, `acc_cust_adv`)** (`Dr Bank/bKash/Cash, Cr 2020`), NOT Sales Revenue!
  - Revenue (`4010`, `4020`, `4025`) & COGS (`5010` / `1200`) post **once** upon delivery confirmation (`delivered`), clearing any Customer Advance (`Dr 2020`) and booking remaining COD into Courier Receivable (`1100`, `acc_courier_rec` for courier orders) or Customer Receivable (`1110`, `acc_cust_rec` for direct/in-house/credit orders) or directly Cash/Wallet if collected at handoff.

### CRIT-02: `recordOrderPayment()` Drives `acc_courier_rec` Negative & Mixes Fulfillment Channels
- **Evidence:** `server/db.ts:4024-4090`.
- **Exact Mechanism:** `recordOrderPayment()` unconditionally credits `acc_courier_rec` (`1100`) whenever a completed payment is recorded (`line 4063`).
  - If recorded *before* delivery on a Steadfast order (additional advance), `acc_courier_rec` goes negative (`Cr 1100` with no prior `Dr 1100`).
  - If recorded for `in_house`, `instant_delivery`, or `self_pickup`, Steadfast Clearing (`acc_courier_rec`) is credited even though Steadfast never touched the parcel!
- **Recommended Correction:** Route payments by order recognition & fulfillment state:
  - Undelivered order payment -> `Dr PaymentAccount, Cr Customer Advance Liability (2020)`
  - Delivered Steadfast/Courier COD adjustment -> `Dr PaymentAccount, Cr Courier Receivable (1100)`
  - Delivered Walk-in / In-House / Self-Pickup / Instant Delivery due collection -> `Dr PaymentAccount, Cr Customer Receivable (1110)`

### HIGH-01: `reconcileDailyCashRegister()` Writes `undefined` Entry Date on Positive Variance
- **Evidence:** `server/db.ts:7169-7200` and `src/components/accounting/DailyCashView.tsx`.
- **Exact Mechanism:** `reconcileDailyCashRegister` normalizes `const sessionDate = params.session_date || params.date || ...`, uses `sessionDate` in the negative-variance branch (`line 7152`), **but passes raw `params.session_date` (`undefined` when called from `DailyCashView.tsx` which sends `{ date }`) in the positive-variance branch (`line 7170`) and log object (`lines 7187, 7198`)!** Calling `entry.date.slice(0, 10)` in P&L/Trial Balance/Balance Sheet can crash on `undefined`.
- **Recommended Correction:** Use normalized `sessionDate` consistently and align cash till vs cashier closing workflows so only one authority posts a day's till variance.

### HIGH-02: `PaymentsView` Manual Adjustment Uses Non-Existent COA ID `'acc_gain_loss_adj'`
- **Evidence:** `src/components/accounting/PaymentsView.tsx:204` vs `server/db.ts:8359, 11716-11752`.
- **Exact Mechanism:** The UI passes `offset_account_id: 'acc_gain_loss_adj'`, which does not exist in `db.accounts`, causing `createManualAdjustment()` to fail 100% of the time with `Offset account not found: acc_gain_loss_adj`.
- **Recommended Correction:** Add `acc_gain_loss_adj` (or map to an existing selectable COA offset dropdown in `PaymentsView` defaulting to `acc_other_inc` / `acc_bank_charges` / `acc_equity`).

### HIGH-03: `editOrder()` Mutates Paid/Prepaid Order Totals Without Compensating JEs; `cancelOrder()` Hardcodes `acc_bkash` & Posts Returns on Unrecognized Orders
- **Evidence:** `server/db.ts:2328-2776` (`editOrder`) & `server/db.ts:10380-10440` (`cancelOrder`).
- **Exact Mechanism:**
  - `editOrder` changes item quantities, discounts, and `total` directly. If a JE already posted for that order, the GL falls permanently out of sync with `order.total`.
  - `cancelOrder` hardcodes `refundAccount = accounts.get('acc_bkash') || accounts.get('acc_bank')` regardless of whether the customer paid via Cash, Nagad, or City Bank, and posts `Dr acc_sales_ret (4030)` even when the order was still `'confirmed'` (where reversing Customer Advance `2020`—not Sales Return `4030`—is GAAP-correct).
- **Recommended Correction:** Block structural edits on settled/delivered orders (route through **Audited Financial Adjustment** or Return flow), refund from the exact original payment account(s) (or selectable refund account), and reverse `2020` (`Customer Advance`) on pre-delivery cancellations vs `4030` (`Sales Returns`) on post-delivery returns/cancellations.

### HIGH-04: Disconnected & Synthetic Sub-Modules (`Tax/VAT`, `Income`, `PayableReceivable`, `Reconciliation` Route Alias)
- **Evidence:**
  - `src/lib/nav-config.ts:34-35` aliases `/accounting/reconciliation` and `/accounting/courier-reconciliation` to `/accounting/daily-cash`, making `ReconciliationView.tsx` unreachable from navigation.
  - `server.ts:4207-4309` computes 5% VAT outside the GL (`acc_vat_payable` = 0 unless `tax/deposit` is posted, making liability negative).
  - `IncomeView.tsx` & `IncomeSalesView.tsx` read `orders` directly, counting undelivered COD orders and ignoring revenue timing.
  - `PayableReceivableView.tsx:67-86` computes Courier AR with `b.actual_charge || b.delivery_charge || 70` and omits `payout_status` check and Customer AR.
  - `SalesPaymentsAccountingView.tsx` reads `/api/accounting/financial-transactions`, which excludes `acc_courier_rec` (`server/db.ts:8130-8145`).

### MED-01: Dual Payroll Systems (`db.processPayroll` vs `hrService.finalizePayrollRun`)
- **Evidence:** `server/db.ts:9229-9385` vs `server/hrService.ts:1424-1773`.
- **Issue:** `hrService.finalizePayrollRun` omits `postJournal` idempotency (`sourceType/sourceId/event`), passes `actor_name` to `actorId` parameter, and writes `PR-${month}-${empId}` while `db.processPayroll` writes `PAY-${month}-${seq}` — allowing duplicate salary disbursement if both screens are used.

### MED-02: Courier Service & Settlement Batch Monoculture + Hardcoded Fallbacks
- **Evidence:** `server/courierService.ts`, `server/db.ts:4140-4450`, `src/types.ts:1106-1155`.
- **Issue:**
  - Tightly coupled to Steadfast (`carrier: 'steadfast' | 'other'`, no adapter interface).
  - `createSettlementBatch()` falls back to hardcoded `70` / `100` (`server/db.ts:4176`), does not separate **Base Delivery Fee**, **Weight Surcharge**, **COD Fee % / Amount**, **Courier VAT/Tax**, **Return/RTO Fee**, and **Promo/Other Adjustments**.
  - `postSettlementBatch()` overwrites `cod_pending` payment row to `method: 'cash'`, distorting Payment Method analytics (`should preserve original COD/Courier collection semantics` and link settlement batch reference).
  - `CourierWebhookLog` still contains legacy `'redx'` in its union type (`src/types.ts:1323`). **Per architecture mandate: NO RedX anywhere.**

### MED-03: Supplier Payable Includes Non-Supplier Landed Freight/Customs + `getPaymentAccountStatement()` Date-Filter Opening Balance Bug
- **Evidence:** `server/db.ts:6240-6282` (`receivePurchaseOrderItems`) & `server/db.ts:8032-8079` (`getPaymentAccountStatement`).
- **Issue:**
  - `receivePurchaseOrderItems` credits `acc_supp_pay` & `supplier.balance_payable` for `freight_total_bdt + customs_duty_total_bdt + other_costs_bdt` even when freight/duty are paid to shipping agents/customs rather than the Dubai supplier.
  - `getPaymentAccountStatement()` starts `runningBal = 0` instead of `opening_balance + pre-startDate delta` when `startDate` is provided.

### LOW-01: Shared COA Mapping Balance Ambiguity & Redundant UI Views
- Two `PaymentAccount` records pointing to the same `linked_chart_account_id` share combined GL sums (`db.ts:1049-1071`).
- Three overlapping cash views exist (`DailyCashView.tsx`, `DailyCashTillView.tsx`, `CashierDailyClosingView.tsx`) and two report wrappers (`FinancialReportsView.tsx`, `FinancialReportsCombinedView.tsx`).
- `TaxView.tsx:92` defaults `depositAccountId` to non-existent `'pacc_bank_brac'`.

---

## 5. Cross-Module Financial Consistency Matrix

| Consistency Pair | Current Code Reality | Aligned? | Root Cause |
|---|---|---|---|
| **Order Totals vs GL Revenue (`4010/4020/4025`)** | Divergent | **No** | Prepaid online orders post revenue early AND double-post on delivery; `IncomeView`/`IncomeSalesView` count undelivered COD orders |
| **Order Payments vs Payment Account Balances** | Mostly aligned for Walk-in; risky for Online | **Partial** | `recordOrderPayment` & `createOrder` post to `PaymentAccount` via JEs, but `acc_courier_rec` goes negative on pre-delivery payments |
| **Customer Advances vs Outstanding Receivables** | Missing COA accounts | **No** | No `2020 Customer Advance` or `1110 Customer Receivable` COA accounts exist; all non-cash pending balances overloaded onto `1100` |
| **Expenses vs Journal Postings** | Synchronized | **Yes** | `recordExpense` / `voidExpense` always post/reverse JEs; `getBudgetsWithStatus` excludes voided |
| **Courier Receivables (`1100`) vs Courier Settlements** | Divergent on prepaid & un-settled | **No** | Prepaid double-posting inflates `1100`; `PayableReceivableView` uses estimated fees & includes `in_transit` |
| **Income Reports vs Journal Entries** | Divergent | **No** | `IncomeView` & `IncomeSalesView` read `orders` UI list instead of GL `4010–4030` |
| **P&L vs Chart of Accounts** | Synchronized | **Yes** | Both read directly from `db.journalEntries` |
| **Trial Balance vs Balance Sheet** | Synchronized | **Yes** | `generateBalanceSheetReport` uses `generateProfitLossReport().netProfit` as Retained Earnings from same filtered JEs |
| **Daily Cash Closing vs Cash Register vs `acc_cash`** | Fragile / Overlap | **Partial** | `reconcileDailyCashRegister` positive variance passes `undefined` date; two closing flows can double-post variance |
| **HR Payroll vs Accounting Payroll vs Salary Expense (`6020`)** | Dual Path | **Partial** | Both post to `6020`, but no cross-path lock prevents double payment for the same employee & month |
| **Tax / VAT Screen vs GL (`2070` / `1160`)** | Completely Disconnected | **No** | Tax endpoint synthesizes 5% on orders/POs; zero VAT JEs posted on sales/purchases; treasury deposit drives `2070` negative |

---

## 6. Test Coverage Assessment

### Existing Tests Verified
- `tests/accounting.test.ts` (404 lines): Verifies `postJournal` Dr=Cr enforcement, idempotency, `405` on `PUT/DELETE /api/accounting/journal`, `reverseJournalEntry` single reversal, fund transfers, P&L / Trial Balance / Balance Sheet alignment, expenses & voiding, and cross-check integrity.
- `tests/phase3_repack_steadfast.test.ts` (256 lines): Verifies courier booking, packing, tracking verification, and repack workflow.

### Missing Critical Financial Tests
1. Prepaid / partially paid Messenger order lifecycle (advance receipt -> pack -> delivery -> settlement) verifying **no revenue double-count** and **no negative `acc_courier_rec`**.
2. Multi-channel settlement isolation (`steadfast` vs `in_house` vs `instant_delivery` vs `self_pickup` vs `walk-in`).
3. `reconcileDailyCashRegister` with positive & negative variance using `date` vs `session_date` payload keys.
4. Order cancellation (`cancelOrder`) pre-delivery vs post-delivery refund & advance reversal using original payment account.
5. Courier settlement batch with base delivery fee + COD % fee + VAT + adjustments + actual bank discrepancy posting & non-reconciliation of unresolved variance.
6. Payment account statement opening/closing balance accuracy with `startDate` / `endDate` filters.
7. Backend RBAC enforcement stripping financial cost/COGS/margin/courier-charge fields from `GET /api/orders` & `GET /api/orders/:id` for non-Owner/non-authorized users.

---

## 7. Dependencies on Other ERP Modules

- **Orders & Invoices (`server/db.ts`, `AllOrdersView.tsx`)**: Must expose consistent `payment_status`, `payment_method_summary`, `paid_amount`, `due_amount`, `courier_provider`, and strictly recognize revenue only upon delivery/completion.
- **Courier Module (`server/courierService.ts`, `CourierBookingsView.tsx`, `CourierSettlementBatchesTab.tsx`)**: Must transition from Steadfast-only logic to provider adapters + effective-dated rate cards + unified settlement engine.
- **Inventory & Purchasing (`receivePurchaseOrderItems`, `packOrder`, `processCustomerReturn`)**: Purchase landed freight/duty split from supplier AP; COGS strictly snapshotted at physical pack/delivery rather than early pre-paid online confirmation.
- **Customer Profiles (`db.customers`, `CustomerProfileView.tsx`)**: Must align `total_spent`, `due_amount`, `rto_count`, and explainable 0–100 RFM scoring with realized net sales & collection reality.
- **RBAC (`server/routePermissions.ts`, `src/lib/permissions.ts`)**: Needs explicit `view_order_financials` (and `adjust_order_financials`) permission enforcement at API serialization level.

---

> **Reminder:** Accounts & Finance remains an **evolving module**. Subsequent phases implement high-priority ledger fixes, multi-courier adapters, settlement engine unification, and Order–Finance integration in controlled steps without rewriting historical posted journal entries.
