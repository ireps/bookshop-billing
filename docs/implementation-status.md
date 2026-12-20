# Implementation Status

## Security configuration override

Status: complete by explicit owner authorization.

- Vault passphrase, recovery phrase, and Finance PIN are removed.
- Business records are stored directly in IndexedDB as plaintext JSON payloads.
- There is no at-rest encryption and no Finance screen protection.
- Anyone with access to the browser profile can read or change business data.
- Backups are plain JSON and must be stored securely outside the iPad.
- Existing encrypted databases from the original configuration are not automatically migrated.

## Implemented phases

- Foundation: Vite, React, TypeScript, Dexie, responsive iPad navigation.
- Master data: editable fair, partner, book, and supply records with correction history; supplies retain backdated effective dates and effective-dated MRP/sale-price history.
- Inventory: receipts, sales movements, stock counts, adjustments, reversals.
- Sales: creator-grouped touch catalogue with prices selected by the sale date, per-supply sale prices (default 10% off MRP), discounted combo packs with MRP-proportional or agreed per-book percentage allocations, independent bill-book counters, split payments, auditable bill editing, duplicate validation, and voids.
- Inventory UX: creator-grouped stock cards, tap-based receiving without receipt references, and physical stock counts by fair. Receipts and physical count postings can be corrected with a required reason and before/after audit snapshots.
- Publisher inventory: separate receiving and stock-count groups keyed by publisher supplies.
- Directory navigation: first-letter filters and ascending name/title sorting for named records across master data, sales, inventory, and finance.
- Finance: MRP shares, partner earnings and balances, auditable edits to settlements, expenses, daily reconciliations, and fair closing.
- Reporting: sales-by-day, stock remaining, plain sales CSV, fair close.
- Backup: plain JSON export and replace restore with validation.
- PWA: static application shell, manifest, and offline startup caching.

## Verified

- 26 pricing, transaction, and database migration tests pass.
- TypeScript and production Vite build pass.
- Lint completes with React hook/purity warnings only.
- Production dependency audit has been run.

## Latest workflow changes

- Existing supplies receive a 90%-of-MRP sale-price default during the IndexedDB v3 migration; bill-book counters initialize from existing numeric bill numbers.
- Bill edits replace their original sales lines, payments, stock movements, and partner earnings atomically, preserving the bill ID and original unit-price snapshots where available. Edits intentionally do not create an audit record.
- Cross-creator custom bill totals allocate by each line's gross MRP using paise-safe largest-remainder rounding.
