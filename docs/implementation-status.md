# Implementation Status

## Phase 1 — Foundation

Status: complete

### Implemented
- React/TypeScript/Vite application shell optimized for iPad touch layouts.
- Responsive persistent landscape and portrait navigation.
- Dexie IndexedDB schema for vault metadata and encrypted record envelopes.
- AES-256-GCM record encryption with random 96-bit IV and AES-GCM additional authenticated data.
- Argon2id vault passphrase derivation through the bundled reviewed WASM implementation.
- Random DEK envelope wrapping, offline recovery phrase, and separate Finance PIN verifier.
- Vault setup, passphrase unlock, recovery unlock, full app lock, and Finance PIN session locking.
- Encrypted fair, partner, book, and book-supply master-data repositories.
- Fair, partner, book, and supply setup UI.
- PWA static application-shell caching.
- Vault passphrase rotation and recovery-phrase rotation after recovery unlock.
- Integer-paise and largest-remainder combo allocation domain helpers.

### Verified
- TypeScript and production Vite build pass.
- PWA service worker and manifest generated.
- Pricing and AES-GCM tamper tests pass.

### Deviations / owner decisions
- Discount shortfall policy remains the specification's recommended default: deep discounts produce zero partner earnings and a non-silent shortfall in the Finance implementation, pending owner confirmation.
- Historical sales remain outside the implementation until Finance and sales phases.
- The starting Finance inactivity timeout is 10 minutes and background timeout is 2 minutes; the background timer currently clears Finance on tab visibility changes.

## Phase 2 — Inventory and sales

Status: complete

### Implemented
- Batch inventory receipts with supplier attribution and positive inventory movements.
- Physical stock counts with required reasons and compensating adjustment movements.
- Individual physical-bill entry with fair, bill book, date, and duplicate bill validation.
- Search, quantity controls, 10 percent default discount, combo price, cash, online, and split payments.
- Largest-remainder paise allocation across multi-partner combo lines.
- Sale posting as an atomic bulk transaction for bill, lines, payments, movements, ledger entries, and audit.
- Sale void with compensating stock and partner-ledger reversals.

### Verified
- 50 percent and 40 percent MRP share calculations.
- Largest-remainder allocation has exact paise totals.
- Deep-discount partner earnings floor and discount shortfall.

## Phase 3 — Finance and privacy

Status: complete

### Implemented
- MRP snapshot calculations on each sale line.
- Signed partner ledger balances.
- Expenses with stall-overhead and partner-specific charge separation.
- Partner settlements and settlement ledger entries.
- Finance PIN, inactivity lock, background lock, manual lock, and full app lock.
- Vault passphrase and recovery-phrase rotation.

## Phase 4 — Reconciliation and reports

Status: complete

### Implemented
- Daily cash closing with opening float, cash sales, cash expenses, and cash settlements.
- Plain-language cash differences.
- Sales-by-day, stock remaining, and exportable sales CSV report data.
- Fair closing with returned, carry-forward, damaged, and missing classifications.
- Carry-forward movements in the old and next fair while retaining the book supply.

## Phase 5 — Hardening and data protection

Status: complete

### Implemented
- PWA manifest and service-worker static shell caching.
- Restrictive meta CSP for the static application.
- Persistent-storage request.
- Encrypted full `.ocbackup` export and validated restore with safety confirmation.
- Authenticated encrypted backup preview and restoration with counts when the vault is unlocked.
- Clear local-first navigation and no application backend.

### Remaining before real launch
- Independent security review and iPad Safari usability validation.
- Confirm GitHub Pages commercial policy and choose a dedicated custom hosting origin.
- Confirm owner approval of the discount-shortfall policy.
- Test on-device Argon2id performance and tune if needed without falling below 19 MiB/2 passes/parallelism 1.
- Test real PWA install, offline startup, backup restore, and persistent-storage behavior on the target iPad.
- GitHub Pages project-path deployment is configured, but it shares IndexedDB origin with all repositories under `github.io` and is not a dedicated security origin.
