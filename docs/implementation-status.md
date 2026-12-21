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

- 380 unit and UI tests pass (`npm test`): pricing, transactions, database migration, form schemas, phase 1–4 audit work, and UI tests (happy-dom and Testing Library).
- 3 Playwright end-to-end flows pass (`npm run e2e`, iPad landscape in Chromium against the production build): sale → void → daily cash check → fair close, a single-book return, and deleting a return and its bill.
- TypeScript and production Vite build pass.
- Lint (`oxlint --deny-warnings`) passes with no warnings. CI runs lint, tests, the build and the end-to-end flows.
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

## Phase 3: owner tools

- Home dashboard: each open fair's bills and books sold today and its low-stock books, plus storage protection and a backup reminder once the last backup is older than the Settings reminder.
- Finance PIN: a 4–6 digit PIN (stored as a salted SHA-256 hash in the Settings record) hides Finance until entered; "Lock Finance" leaves it. A forgotten PIN can be removed by typing RESET PIN, which is recorded and shown in Settings. The PIN hides the screen; the data is not encrypted.
- Reports (Finance → Reports): books sold, sales by day with cash/online split and refunds, stock with low-stock flags and a reorder list per partner, partner statement with a running balance, and a printable fair-close summary. CSV downloads show rupees and the bills CSV includes fair, bill book and payment mode.
- Bills screen (#/bills): filter by fair, date or bill number; the detail shows lines, payments, returns and history, with Return books and Void.
- Single-book returns: a new SalesReturn record. Stock goes back to the bill's fair; the refund and partner earnings reversed are pro rata on the running total, so a fully returned line refunds exactly its amount. Cash refunds reduce the daily cash check; refunds reduce net sales. A bill with returns can no longer be edited or voided (return the rest instead).
- Low-stock alerts: a shop-wide level in Settings, and an optional level per supply (Partners → Supplies → Edit).
- Settings screen (#/settings): shop name, default fair discount, default share, backup reminder, low-stock level, Finance PIN and storage status. Settings live in the database, so they travel with backups.
- Update prompt: the service worker now waits ("A new version of the app is ready. Reload now / Later") instead of swapping versions mid-bill.

## Phase 4: clean-up

- Screens split into smaller files: `src/features/Home.tsx`; Partners in `src/features/partners/` (one file per tab plus `usePartnersData`); Finance in `src/features/finance/` (one file per tab plus `useFinanceData`); Sales in `src/features/sales/` (catalogue, cart, checkout, recent bills, `useSalesData`, `useSaleDraft`). `App.tsx` is now only the shell and routing.
- Queries: screens load one record type at a time and never read the whole database. Recent bills use a new `[type+payload.fairId]` index (database version 4) through `LocalRepository.getByFair`. Lookups use Maps keyed by ID. One shared `repository` replaces the per-render `new LocalRepository()`.
- Forms: the fair, partner, book, supply, expense, settlement, daily cash check and settings forms use React Hook Form with Zod schemas (`src/forms/schemas.ts`). Errors show under each field. Correction reasons, the fair-close grid, receiving and stock counts stay as plain state.
- Each Partners and Finance tab keeps its own state, so an unsaved draft is cleared when you switch tabs.

## Prices and deleting

- Partners → Books & prices (was Supplies): one price line per book and supplier, with dated prices. A new price for a book and supplier that already have a line is added to that line from its date; it can be backdated. Each bill uses the price in effect on its date, and saved bills keep their price. Lines that repeat a book and supplier can be merged. Receive and Stock count show the MRP on each row.
- The OnlyCartoons share is the supplier's default share (Partners). New bills use it; an edited bill keeps the share it was sold at.
- Delete: bills (with their lines, payments, returns, stock and partner earnings), returns, expenses, settlements, daily cash checks, stock receipts, stock count lines, fair closes (the fair opens again), and unused fairs, partners, books and price lines. Erasing is complete: nothing is kept. It is refused when stock would go below zero or a closed fair would change. Partners, books and price lines that are in use can be made inactive instead.
- Backup: if the iPad share sheet reports a cancel, the app asks whether the file was saved. Unprotected storage is not shown as an error while the backup is up to date.

## UI rework

- Tailwind CSS with shadcn-style components in `src/components/ui/` (button, input, card, badge, alert, table) and app pieces in `src/components/` (Field, PageHeader, Tabs, Dialog, useConfirm, RowMenu, SearchBox, compact AlphabetFilter, Toast). The old `legacy.css` is gone; print rules live in `src/index.css`. Rules are in `docs/ui-guide.md`; the plan is `docs/ui-rework-plan.md`.
- Neutral colours with a teal accent. Light sidebar on iPad, bottom bar on phones.
- Every screen: page header, then filters, then cards. One main button per card, bottom right. Lists are tables with amounts right-aligned.
- Row actions: the common one is a small button; Void, Delete and Mark inactive are in the ⋯ menu.
- The app's security policy blocks inline `<style>` tags, so the dialog and menu are custom rather than Radix.

## Combo packs

- Partners → Combo packs: a pack is books from any creators sold for one price. Each book has its part of the pack price (the parts add up to 100%) and its own OnlyCartoons share of that part; the supplier gets the rest. The form shows what each side gets.
- Sales shows active packs as tiles. A pack takes one copy of each of its books from the fair's stock, and can be added only while all of them are in stock. A typed one-off combo price can't be used on the same bill.
- An edited bill keeps the price, books and shares its packs were sold at. Bills group a pack's books under the pack; returns work per book.
- A sold pack can't be erased, only made inactive. A price line that is in a pack can't be erased.
- A pack whose book or price line is inactive can't be sold: its Sales tile is disabled and names the book, and Combo packs shows a warning. Bills already sold can still be edited, and books already in a pack can stay while the pack is edited; only added books must be active.

## Build

- Screens other than Home load when first opened; React, Dexie, the form libraries and the UI helpers each have their own file. The largest file is 218 KB (was 696 KB). The service worker precaches every file, so all screens open offline.

## Layout, colour and unsaved bills

- The sidebar shows only on a wide screen in landscape (at least 1000px). Phones and an iPad in portrait get the bottom bar.
- Each part of the app has its own colour (Sales orange, Bills sky, Inventory amber, Partners violet, Finance emerald, Settings slate, Home teal): menu icons, the page title's bar, Home's shortcut tiles. Finance totals and Home fair cards have coloured tops; creators in Sales have coloured initials. Colours live in `src/lib/sections.ts`.
- A new bill in progress is kept in the browser (localStorage). If the app or tab closes before it is saved, Sales brings it back with a notice and Start over. Saved records were already kept in IndexedDB.
- The combo pack form keeps typed parts when books are added or removed; Spread by MRP spreads them on request.
- Every screen opens on the open fair picked last (remembered in localStorage), or else the newest open fair (`src/domain/currentFair.ts`).
- The combo pack form is laid out in rows per book (share of pack price, OnlyCartoons share, what it works out to) with a summary of MRP, pack price and saving.
- Inventory's save bar floats only when something has been entered, on a solid panel. On phones the cart hides the Price column and shows the price under the book.
- Where a book has more than one price line with the same supplier, received stock, its edit form, count adjustments and fair close show the MRP and "price line N of M". The receipt edit form offers only the receipt's lines and active lines, and suggests merging duplicates in Partners → Books & prices.

## Duplicate price lines and the OnlyCartoons profit split

- When the app starts it merges every set of price lines for the same book and supplier into the oldest one, moving stock, bills, returns and combo pack items onto it, and pointing an unsaved bill at the kept line. Lines with a different price on the same date are left for a manual merge in Partners → Books & prices.
- A partner can be marked "OnlyCartoons member". Finance → Money shows the profit split for the chosen fair or all fairs: each member keeps the earnings from their own books, and the operating result (OnlyCartoons' share of sales less business expenses) is split equally, to the paisa. The split is a report; payouts are recorded as settlements as before.

## Books & prices

- Books and prices share one tab. A new book can be saved with its first price (supplier defaults to the creator; a publisher can be chosen). A book saved without a price is marked "No price yet", and the list can show only books without a price.
- Each book lists its price lines (supplier, current MRP and sale price, dated history) with Edit price, delete, and merging of duplicate lines. "Add price" on a book starts with the creator as supplier. Creator catalogue's Edit price opens the line here.

## One-screen till

- Sales is one screen: book tiles on the left, the bill on the right (a sheet from the "View bill" bar on phones and iPad portrait). On the iPad the books and the bill scroll separately; the total, payment and Save stay fixed at the bottom of the bill.
- Each book's price can be changed on the bill, up to its MRP; the creator's part takes the difference. "Use list price" puts it back.
- Split payment has one cash and one online amount that fill each other in. Cash offers Exact and the next round amounts as one-tap buttons.
- Tiles are coloured by artist, or by a colour picked on the book; best sellers (this fair, then all fairs) come first, with an A–Z switch. Books sent back at fair close do not count as sales.
- Repeat puts the last bill's books on an empty bill; press and hold a tile to add several copies. Edit is blocked while a new bill has books in it.
- Controls are sized for fingers (about 44 px); the app is used by touch only.

## Partner cards and pages

- Partners opens on a card per partner: books, copies in stock, balance, books without a price, Member.
- A partner's page has their details (a reason is asked only when the share changes), their books and prices, and buttons that open Receive books, Stock count, Settlements and the partner statement with that partner already chosen.
- The Creator catalogue tab is replaced by the cards; Books & prices still lists every book.


## Bill review flags

- Any bill can be flagged for review with an optional note: from Bills → Details (Flag for review) or from the ⋯ menu on Sales → Recent bills. Flagging changes no money or stock, so it works on void bills and on closed fairs.
- A flagged bill shows a Review badge in Bills and Recent bills. Its details show the note with Change note and Mark reviewed (with an optional note on what was done). Both steps are kept in the bill's history.
- Bills has a "Flagged only" filter. Home shows "N bills to review" when any are flagged, and opens Bills on them.
- Editing a flagged bill keeps the flag; deleting a bill erases it.
- A saved bill can instead be marked **Pending, customer coming back** (Pending badge; cleared with Mark complete). Home counts bills to review and pending bills separately.

## Parked bills

- **Park bill** (in the bill's header on Sales) keeps the bill's number aside with whatever is in it, plus an optional note on what's missing. The next bill takes the following number. Nothing is sold: no stock, money or partner earnings move until the bill is resumed and saved. An empty bill can be parked just to hold its number.
- Sales lists **Parked bills** for the fair. **Resume** loads one into the till with its own number, fair, bill book and date (blocked while another bill has books in it). Saving it posts it under that number and removes it from the list in the same transaction; parking it again updates it.
- No other bill can be saved or parked under a parked number. **Discard** (⋯ menu) needs a reason; the number is not reused, so the bill book shows a gap. Parking needs an open fair; erasing a fair erases its parked bills.
- Home shows "N parked bills" and opens Sales.
- While a parked bill is open, its fair, bill book and number are locked, and Edit last bill is off. A parked bill whose fair is closed or whose bill book is gone can't be resumed (discard it instead). A kept unsaved bill pointing to a parked bill that no longer exists comes back as a normal new bill. Saving a parked bill is recorded in the history.

## Till fixes (iPad)

- **Taps off-target after typing:** iPad Safari can leave the page shifted after the keyboard closes, so taps land above or below what is drawn (and the screen seems frozen). On touch devices the app now sets the scroll position again once focus leaves every text box and when the visible area changes size.
- **Error screen:** a screen that fails now shows what happened with Reload app and Go to Home, instead of a blank page. A screen file missing after an update reloads the app once by itself.
- **Bill details in view:** the fair, bill book, number and date sit on the bill instead of under "Change…", and a past date shows a Backdated badge.
- **Combo price on the bill:** each pack in the bill has a price box. The changed price is split between the pack's books by their pack shares; the saved pack keeps its price; more than the books' MRP is refused.
- **Adding books to an edited bill:** on narrow screens the bill has an Add books button that shows the books again, the books show "Tap books to add them to bill …", and the View bill bar names the bill being edited.
- **Edit history inside the bill:** Recent bills no longer lists each edit; the bill shows its earlier edits while it is being edited (Bills → Details keeps the full history).

## Short payments (store loss)

- A bill can be saved with the customer paying less than the total ("Customer paid less" in the till). The bill keeps
  `shortPaidPaise`; payments hold only what was received, so the daily cash check expects only that.
- Partner earnings are unchanged: the shortfall is the store's loss. Finance → Money shows "Paid short (store loss)"
  and the operating result (and so the members' profit split) is reduced by it.
- Bills → Details → "Record short payment" records it on a saved bill (reason required; blocked once that day's cash
  check is saved). Bills has a "Paid short only" filter and a "Short ₹x" badge.
- Refunds on returns never add up to more than the customer actually paid.

## Bill tools (view, bulk date, cash check with online)

- Sales → Recent bills: tapping a bill shows it read-only (books, total, payment, history) with **Edit bill**.
  Bills: tapping a row opens its details; **Edit bill** opens it in Sales for editing (`billToEdit` in the app store).
- Bills → **Select bills**: tick bills (or Select all shown), then **Change date** with a reason
  (`SalesService.changeBillDates`). Each bill moves with its sale stock movements and partner earnings. Void bills,
  closed fairs and bills with an earlier return are left out and listed on screen until closed. Saved cash checks for
  the days the bills leave or join are worked out again.
- Daily cash check: optional **Online received (PhonePe)**; the check stores expected and counted online and the
  difference. It lists the day's bills with a Cash / Online switch (`SalesService.switchPaymentMode`, not for split
  bills); a saved cash check for that day is recalculated when a bill is switched.

## Price changes in the till

- Unsaved bills kept on the iPad and parked bills take the price line's current price for the bill's date when they
  are reopened; a price typed by hand on the bill stays.
- A backdated bill shows "New price ₹x from <date>" when a newer price starts after the bill's date.
- A backdated price can replace the prices after its date ("Also replace the later price", on by default in the edit
  and add-price forms; `replaceLaterPrices` in `BookService.updateSupply` / `createSupply`), so it applies from its date
  onwards. Bills already saved keep the price they were sold at.
