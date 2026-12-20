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

- 83 tests pass: pricing, transactions, database migration, phase 1 and 2 audit work, and UI tests (happy-dom and Testing Library).
- TypeScript and production Vite build pass.
- Lint completes with React hook warnings only, and runs in CI.
- Production dependency audit has been run.

## Latest workflow changes

- Existing supplies receive a 90%-of-MRP sale-price default during the IndexedDB v3 migration; bill-book counters initialize from existing numeric bill numbers.
- Bill edits replace their original sales lines, payments, stock movements, and partner earnings atomically, preserving the bill ID and original unit-price snapshots where available. Edits intentionally do not create an audit record.
- Cross-creator custom bill totals allocate by each line's gross MRP using paise-safe largest-remainder rounding.

## Phase 1 audit fixes

- Storage: the app asks the browser for persistent storage on startup; Home shows whether it was granted and the last backup date.
- Backup: shared through the share sheet where files can be shared (iPad), otherwise downloaded with the link revoked after a delay. The last backup date is kept in localStorage.
- Restore: every record's type and payload are checked; a safety backup must be saved before anything is replaced; the file picker is reset.
- Sales: the duplicate and stock checks and all writes of a bill run in one Dexie read-write transaction; Save is disabled while saving. Voids use the bill's own fair and date and audit the full bill. Moving a bill to another fair returns its stock once. Closed fairs cannot take sales, edits or voids.
- Fair close: returned + carried + damaged + missing must equal each supply's stock at that fair, and closing sets the fair to closed.
- Daily cash check: cash received from partners is counted; one close per fair per day.
- Dates: todayLocal() gives the device's local date for defaults and price lookups.
- Catalogue: inactive books, supplies and partners are hidden in Sales and Receive; Sales lists books by creator whatever the creator's partner type.
- Receipt edits that would push stock below zero are rejected; stock counts that match post nothing and say so.

## Phase 2: faster selling

- Search: one "Search book or artist" box in Sales, Inventory (Receive and Count) and Partners, plus one letter bar per screen. Searching opens every matching card.
- Save & next bill: after saving, the fair, bill book and date stay, the cart clears and the next bill number is filled in.
- Cash received: for cash and split payments, checkout shows the change due or how much is short (display only, not stored).
- Toasts: success and error messages are pinned to the bottom of the screen; errors move focus to the first invalid field.
- Void dialog: preset reasons (wrong book, customer cancelled, duplicate entry) or another reason with details, instead of window.prompt.
- Hash routes: #/sales, #/inventory/count and so on, so the back gesture and reloads keep the screen.
- Receive: quantities can be typed (numeric keypad) as well as tapped.
- Stock count: enter counts for any number of books and post them in one go; each row says the difference in plain words.
