# UI guide

The app uses Tailwind CSS v4 and shadcn/ui-style components. Every screen is built from the pieces below, so all
screens look and behave the same. Use Tailwind utility classes for layout only (grid, flex, gap, spacing); do not add
new colours, font sizes or borders by hand. `src/legacy.css` is the old CSS and is being removed: do not use its
classes (`panel`, `list-panel`, `form-grid`, `primary`, `secondary`, `list-row`, `hint`, `eyebrow`, `segmented`, …) in
new markup.

## Building blocks

| Need | Use | File |
| --- | --- | --- |
| Page title, one-line description, page actions | `<PageHeader title description actions />` | `src/components/PageHeader.tsx` |
| A section of the page | `<Card>` with `<CardHeader><CardTitle/><CardDescription/></CardHeader>`, content, and `<CardFooter>` for its buttons | `src/components/ui/card.tsx` |
| Buttons | `<Button>` (main action), `variant="outline"` (other actions), `variant="ghost"` (quiet), `variant="destructive"` (confirming a destructive action), `size="sm"` in table rows | `src/components/ui/button.tsx` |
| Form fields | `<Field label error hint>` around a plain `<input>`, `<select>` or `<textarea>` (it styles them). Put fields in `<FormGrid>` (two columns on iPad). `className="sm:col-span-2"` spans both | `src/components/Field.tsx` |
| Inputs outside a Field | `<Input>`, `<Textarea>`, `<NativeSelect>` | `src/components/ui/input.tsx` |
| Tabs inside a screen | `<Tabs tabs={[[value, label]]} value onChange label>` | `src/components/Tabs.tsx` |
| Search and letter filter above a list | `<FilterBar><SearchBox/><AlphabetFilter/></FilterBar>` (one per screen or list) | `src/components/SearchBox.tsx`, `AlphabetFilter.tsx` |
| Lists of records | `<Table>` with `TableHeader`, `TableRow`, `TableHead`, `TableBody`, `TableCell`. Last column: the row's main action as `<Button size="sm" variant="outline">`, then a `<RowMenu>` | `src/components/ui/table.tsx` |
| Less common row actions (Void, Delete, Mark inactive) | `<RowMenu label="bill A · 11">` with `<MenuItem>` children and `<DeleteButton as="menu">` | `src/components/RowMenu.tsx` |
| Status | `<StatusBadge status="posted" />` (posted, void, active, inactive, closed); `<Badge variant="warning">` for counts like "2 left" | `src/components/ui/badge.tsx` |
| Notices | `<Alert variant="warning">` / `"destructive"` / `"success"` | `src/components/ui/alert.tsx` |
| Dialogs and confirmations | `<Dialog title description footer onClose>`; `useConfirm()` instead of `window.confirm` | `src/components/Dialog.tsx`, `useConfirm.tsx` |
| Success and error messages | the existing `<Toast>` | `src/components/Toast.tsx` |
| Empty list | one line of muted text inside the card: `<p className="text-sm text-muted-foreground">No bills yet.</p>` | |
| Small print | `text-sm text-muted-foreground` | |

## Rules

- **Page:** `PageHeader` first. Below it, the screen's filters (fair picker, tabs, search) in that order, then cards, with `grid gap-6` between them.
- **Cards:** one card per section, `CardTitle` for its heading. A card's buttons go in `CardFooter`, right-aligned, with the main action last. Only one main (default variant) button per card.
- **Forms:** `FormGrid` of `Field`s. Labels stay exactly as they are today.
- **Lists:** a `Table`. Columns: what the record is, then dates and amounts (amounts right-aligned with `text-right tabular-nums`), then a status badge, then actions.
- **Row actions:** the most used action is a visible small outline button (Edit, Details, Edit price). Void, Delete and Mark inactive go into the row's `RowMenu`. A detail panel (like the bill detail) can show Delete as `<DeleteButton as="button">` in its footer.
- **Money:** right-aligned, `tabular-nums`.
- **Touch:** keep buttons at least `h-9` in rows and `h-11` elsewhere (the components already do this).
- **Phones:** everything must work at 390px wide. Tables scroll sideways inside their card; forms become one column.

## Keep working

- Keep every visible label, heading, button name and `aria-label` the same, so tests and habits keep working. Tabs are buttons, so `getByRole('button', { name })` still finds them.
- Keep these class names, which tests use as hooks: `supply-entry`, `tap-quantity`, `toast-region`, `bill-row`, `close-row`. Forms whose tests use `heading.closest('section')` must stay inside a `Card` (it renders a `<section>`).
- Where an action moves into a `RowMenu`, update the test to open the menu first (`More actions for <label>`), and change nothing else in it.
