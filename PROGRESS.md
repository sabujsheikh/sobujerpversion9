# Mirage Perfume ERP Progress

## Active phase
Phase 4 (Weekly Stock Check & Store/Outlet Visibility complete) — awaiting Business Decision Gate confirmations before Store/Outlet online deduction split & Phase 5 website integration.

## This session
- **Phase 0 & 1 (Verified)**: All pre-existing test failures resolved and baseline authorization/persistence verified.
- **Phase 2 — Packing UX & Duplicate Guard**:
  - Added `/api/orders/check-duplicate` duplicate order/customer warning guard (configurable lookback window in Settings) integrated into `NewOrderMessenger` and `WalkInPOS`.
  - Added Instant Delivery (Pathao 1-hr) queue priority, pinned highlight, and repeating Web Audio alert loop (`src/lib/audio.ts`) until opened/acknowledged in `PackingView`.
  - Implemented automatic sidebar collapse in `AppContext` when entering `/packing` (Packing Full-Screen Mode), staying minimized until manually toggled.
- **Phase 3 — Post-Packing Order Edit & Steadfast Outage Backup**:
  - Removed synthetic live-mode fallback in `server/courierService.ts`; outages throw `CourierApiUnavailableError` (`503 { retry_queued: true }`).
  - Upgraded `MirageDB.editOrder()` to support packed orders: atomically restores packed `on_hand` stock, reserves updated quantities, re-opens order to `confirmed` with `repack_required` and `edit_diff_summary`, cancels stale `BK-*` courier booking, and flags `courier_rebook_required` preserving previous consignment/tracking IDs.
  - Added Steadfast Retry Queue (`GET /api/courier/retry-queue`, `POST /api/orders/:id/retry-courier`, `POST /api/courier/retry-all`), Manual Portal Tracking Entry (`POST /api/orders/:id/manual-courier`), and Address Sticker fallback across `PackingView` and `CourierBookingsView`.
- **Phase 4 — Weekly Stock Check & Store/Outlet Dual-Location Visibility**:
  - Added `StockCheckSession` engine in `server/db.ts` (`createStockCheckSession`, `updateStockCheckSession`, `finalizeStockCheckSession`, `cancelStockCheckSession`) with atomic reserved-stock protection, `'ADJUSTMENT'` `StockMovement` logging, and balanced GL variance journals (`acc_damaged_exp` vs `acc_inventory` for shortages; `acc_inventory` vs `acc_other_inc` for overages).
  - Registered and implemented `/api/inventory/stock-checks*` routes in `server/routePermissions.ts` and `server.ts`.
  - Built `/inventory/stock-check` (`StockCheckView.tsx`) with barcode `+1` scan counting, filter tabs, and inline finalize/cancel confirmations, plus explicit Main Store (`wh_main`) and Outlet (`wh_shop`) stock breakdown in `StockReportView` and `ProductsView`.
- **Verification**: `npm run lint` passed (0 TypeScript errors) and `npx vitest run` passed all 24 test files (103 tests).

## Incomplete (Gated on Business Decisions)
- **Phase 4 Warehouse Deduction Split**: Online order deduction remains on `wh_shop` pending confirmation of where online orders are physically packed from and which warehouse holds primary stock.
- **Phase 5 Website Integration & Stock Sync**: Deferred pending confirmation of durable backend persistence strategy (current `MirageDB` uses in-memory state + `data/mirage-erp-state.json` disk snapshots; browser Firebase sync does not run server-side without Admin credentials).

## Open questions (Business Decision Gate)
1. Are online orders physically packed from `wh_shop` (Showroom/Outlet) or `wh_main` (Main Store)?
2. Which warehouse (`wh_main` or `wh_shop`) currently holds most of the physical stock?
3. How should server-side persistence durability be handled before live website order/webhook sync (JSON snapshots + optional volume/PostgreSQL/Admin DB)?