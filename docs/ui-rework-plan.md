# UI rework plan

Goal: one simple, consistent look across every screen, using shadcn/ui components as the building blocks.

## What is inconsistent today

Seen on every screen at iPad landscape size (1180 × 820):

- **Buttons**: one primary button is full-width (Save price), another is half-width (Record settlement), another sits beside a field (Calculate and close day). Delete is sometimes a full-width red outline (Prices), sometimes small (Bills). Row actions are a mix of Edit, Edit price, Details, Void, Delete with different sizes and positions.
- **Page headers**: some pages have a small line above the title ("Financial area", "Tap a book tile to add it"), some don't. Actions sit in the header on Sales, but inside cards elsewhere.
- **Sections**: some sections are white cards, some are bare headings (Choose books). Card headings have different top spacing (Recent bills, Prices, Settlement ledger have a large gap above the heading).
- **Tabs**: Partners and Finance use the same outlined button row as tabs, which looks like ordinary buttons. Finance puts the fair picker above the tabs; Partners puts search and the letter bar there.
- **Lists**: each list is built differently: Bills uses rows with a Details button, Prices uses rows with a status word, a full-width Delete and a price list, Bill detail uses a table, Settlements uses empty-state text.
- **Filters**: the A–Z letter bar takes a whole line, overflows off the right edge, and appears up to twice on one screen (Settlement ledger and Daily closing records).
- **Status and messages**: storage and backup warnings are bold red paragraphs. Status words (posted, Active, void) are plain text in different places.
- **Shell**: the dark sidebar stops at the bottom of the first screen when the page scrolls.

## Plan

1. **Foundation.** Add Tailwind CSS v4 and shadcn/ui, with a neutral palette and the shop's teal as the one accent colour. Add only the components the app needs: Button, Input, Label, Textarea, native Select (keeps the iPad picker), Card, Tabs, Table, Badge, Alert, Dialog and AlertDialog, DropdownMenu, Separator. Keep the toasts but restyle them (shadcn's Sonner injects a style tag, which the app's security policy blocks).
2. **Shell.** A full-height sidebar on iPad, light rather than dark, with icons and labels. A bottom bar on phones.
3. **One page pattern.** Each page gets a title, an optional one-line description, and its main action at the top right. The content sits in cards, with the same padding and gaps everywhere.
4. **One form pattern.** Label above the field, help text and errors under it, a two-column grid on iPad and one column on phones. Each card has one primary button, right-aligned at the bottom.
5. **One list pattern.** Records (bills, prices, expenses, settlements, cash checks, postings, partners, books, fairs) become tables: main fields as columns, a status badge, and row actions on the right.
6. **Tabs.** Real tabs for Partners, Finance and Inventory, with the fair picker and search placed the same way on every tabbed screen.
7. **Status and messages.** Badges for posted, void, active, inactive and closed. An Alert for the storage and backup notice. A Dialog for every confirmation, replacing the browser's confirm boxes.
8. **Screens.** Convert Home, Sales (book tiles, cart bar, checkout), Bills, Inventory, Partners, Finance and Settings to the patterns above. Keep every label and button name, so the tests and your habits keep working.
9. **Check.** Before-and-after screenshots of every screen on iPad and phone, plus all unit, UI and Playwright tests.

## Decisions

- shadcn/ui is installed (Tailwind CSS v4, shadcn component code in `src/components/ui`, Radix for dialogs).
- The A–Z letter bar stays, as one compact line that scrolls sideways, once per screen, next to the search box.
- Neutral colours with the shop's teal as the one accent; the sidebar becomes light.
- Rows show their main action as a small button; Void, Delete and Mark inactive go into a ⋯ menu.
- Tabs look like shadcn Tabs but stay ordinary buttons, and the ⋯ menu opens on a normal tap, so tests and the iPad behave as before.

## How the work is split

The foundation, shell and shared patterns come first (done by me). Then each area (Sales and Bills; Inventory and Home; Partners; Finance and Settings) is converted by a cheaper model in parallel, and I review and check the screenshots.
