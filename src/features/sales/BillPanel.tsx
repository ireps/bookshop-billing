import type { ReactNode } from 'react'
import { Check, Plus, X } from 'lucide-react'
import { changeDue } from '../../domain/cash'
import { quickCashAmounts } from '../../domain/tileColors'
import { sortByName } from '../../domain/alphabetFilter'
import Field from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { todayLocal } from '../../domain/dates'
import { Input } from '../../components/ui/input'
import { cn } from '../../lib/utils'
import { money, packUnitPrice, type Book, type BookSupply, type Partner, type SalesBill } from './types'
import type { SaleDraft } from './useSaleDraft'

interface Props {
  draft: SaleDraft
  booksById: Map<string, Book>
  suppliesById: Map<string, BookSupply>
  partnersById: Map<string, Partner>
  fairId: string
  saving: boolean
  lastBill?: SalesBill
  onSave: () => void
  onCancelEdit: () => void
  /** Keeps this bill's number aside (with what is in it) to finish later. */
  onPark: () => void
  /** Narrow screens: closes the bill sheet so books can be tapped into it. */
  onAddBooks: () => void
  onEditLastBill: (bill: SalesBill) => void
  onRepeatLastBill: (bill: SalesBill) => void
  /** Edits already made to the bill being edited, newest first. */
  edits?: { id: string; createdAt: string; reason: string }[]
  /** Name of the fair the bill is for. */
  fairName: string
  /** Fields for the fair, bill book, number and date: tucked under "Change", as they rarely change between bills. */
  details: ReactNode
}

const rupees = (paise: number) => (paise / 100).toFixed(2)

/** The bill being built, always beside the books: lines, prices, totals, payment and Save. */
export default function BillPanel({ draft, booksById, suppliesById, fairId, saving, lastBill, onSave, onCancelEdit, onPark, onAddBooks, onEditLastBill, onRepeatLastBill, fairName, details, edits = [] }: Props) {
  const { lines, packs, combo, customComboAllocation, editingBillId, correctionReason, gross, regularTotal, packsTotal, net, bundleShareTotalBps, paymentMode, cash, online, cashReceived } = draft
  const title = (bookId: string) => booksById.get(bookId)?.title ?? 'Book'
  const empty = lines.length === 0 && packs.length === 0

  const cashPaise = Math.round(Number(cash || 0) * 100)
  const onlinePaise = Math.round(Number(online || 0) * 100)
  const tenderedPaise = Math.round(Number(cashReceived) * 100)
  const tendered = paymentMode === 'cash' && cashReceived.trim() !== '' && Number.isSafeInteger(tenderedPaise) && tenderedPaise >= 0 ? changeDue(tenderedPaise, net) : undefined

  // Why the bill cannot be saved yet, if it cannot (shown under the button).
  const problem = empty ? ''
    : !fairId ? 'Choose a fair.'
    : !draft.billNumber ? 'Enter the bill number.'
    : lines.some((line) => draft.linePriceProblem(line)) || packs.some((entry) => draft.packPriceProblem(entry)) ? 'Fix the price marked in red.'
    : !Number.isSafeInteger(net) || net < 0 ? 'The total is not a valid amount.'
    : combo !== '' && draft.subtotal > regularTotal + packsTotal ? 'The combo price can’t be more than the books’ total.'
    : draft.discountProblem ? draft.discountProblem
    : combo !== '' && customComboAllocation && bundleShareTotalBps !== 10_000 ? 'The book percentages must add up to 100%.'
    : draft.shortProblem ? draft.shortProblem
    : draft.extraProblem ? draft.extraProblem
    : paymentMode === 'split' && !draft.paidShort && !draft.paidMore && cashPaise + onlinePaise !== net ? `Cash and online must add up to ${money(net)}.`
    : editingBillId && !correctionReason.trim() ? 'Give a reason for the correction.'
    : ''

  const modes = [['cash', 'Cash'], ['online', 'Online'], ['split', 'Split']] as const
  function chooseMode(mode: typeof modes[number][0]) {
    draft.setPaymentMode(mode)
    // Split starts with everything in cash; typing either amount moves the rest to the other.
    if (mode === 'split' && cash === '' && online === '' && !draft.paidShort && !draft.paidMore) draft.changeSplitCash(rupees(net))
  }

  /** The customer paid less than the total: the difference is recorded on the bill as the store's loss. */
  function togglePaidShort() {
    const next = !draft.paidShort
    draft.setPaidShort(next)
    if (!next) { draft.setReceived(''); if (paymentMode === 'split') draft.setOnline((Math.max(0, net - cashPaise) / 100).toFixed(2)) }
    else if (paymentMode === 'cash' && cashReceived.trim() !== '' && tenderedPaise < net) draft.setReceived(cashReceived)
    else draft.setReceived('')
  }

  /** The customer paid more than the total (and wants no change): the extra is recorded as the store's gain. */
  function togglePaidMore() {
    const next = !draft.paidMore
    draft.setPaidMore(next)
    if (!next) { draft.setReceived(''); if (paymentMode === 'split') draft.setOnline((Math.max(0, net - cashPaise) / 100).toFixed(2)) }
    else if (paymentMode === 'cash' && cashReceived.trim() !== '' && tenderedPaise > net) draft.setReceived(cashReceived)
    else draft.setReceived('')
  }

  // The lines scroll; the total, payment and Save below them always stay in view.
  return <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-xs" aria-label="Bill">
    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4">
    <div className="flex items-start justify-between gap-2">
      <div className="grid">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{editingBillId ? `Editing bill ${draft.billBook} · ${draft.billNumber}` : `Bill ${draft.billBook} · ${draft.billNumber || '—'}`}</h2>{draft.parkedBillId && <Badge variant="warning">Parked</Badge>}{draft.date < todayLocal() && <Badge variant="warning">Backdated</Badge>}</div>
        <p className="text-sm text-muted-foreground">{fairName || 'No fair chosen'} · {draft.date}{draft.receiptCount ? ` · ${draft.receiptCount} ${draft.receiptCount === 1 ? 'book' : 'books'}` : ''}</p>
      </div>
      {editingBillId ? <Button variant="outline" onClick={onCancelEdit}>Cancel edit</Button>
        : <div className="flex gap-2">
          {draft.parkedBillId && <Button variant="outline" onClick={onCancelEdit} title="Leave it parked and start a new bill">Close</Button>}
          <Button variant="outline" disabled={saving || !fairId || !draft.billNumber} onClick={onPark}>Park bill</Button>
        </div>}
    </div>
    {editingBillId && edits.length > 0 && <ul aria-label="Earlier edits" className="-mt-2 grid gap-0.5 text-xs text-muted-foreground">{edits.map((audit) => <li key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</li>)}</ul>}
    {/* Always in view: bills are often entered later, so the date and number must be easy to check and change. */}
    <div className="-mt-1">{details}</div>

    {lastBill && !editingBillId && <div className="grid gap-1 rounded-lg bg-muted/60 px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground tabular-nums">Last bill {lastBill.billBookCode} · {lastBill.billNumber} · {money(lastBill.netSalePaise)}</span>
        <span className="flex gap-2">
          {empty && <Button variant="outline" aria-label="Repeat last bill" onClick={() => onRepeatLastBill(lastBill)}>Repeat</Button>}
          <Button variant="outline" aria-label="Edit last bill" disabled={!empty || Boolean(draft.parkedBillId)} onClick={() => onEditLastBill(lastBill)}>Edit</Button>
        </span>
      </div>
      {!empty && <p className="text-xs text-muted-foreground">Save or clear this bill before editing another.</p>}
    </div>}
    {empty && <p className="text-sm text-muted-foreground">Tap a book to add it to the bill.</p>}

    {!empty && <ul className="grid divide-y">
      {packs.map((entry) => { const { pack, quantity } = entry
        const unit = packUnitPrice(entry)
        const packProblem = draft.packPriceProblem(entry)
        return <li className="grid gap-1.5 py-2 first:pt-0" key={pack.id}>
        <div className="flex items-start justify-between gap-2">
          <div className="grid min-w-0"><strong className="font-medium">{pack.name}</strong><small className="text-xs text-muted-foreground">{pack.items.map((item) => title(suppliesById.get(item.bookSupplyId)?.bookId ?? '')).join(', ')}</small></div>
          <span className="font-medium tabular-nums">{money(quantity * unit)}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label={`Fewer ${pack.name}`} onClick={() => draft.changePackQuantity(pack.id, -1)}>−</Button>
          <output aria-label={`Copies of ${pack.name}`} className="min-w-6 text-center font-medium tabular-nums">{quantity}</output>
          <Button variant="outline" size="icon" aria-label={`More ${pack.name}`} disabled={draft.packAtLimit(pack)} onClick={() => draft.changePackQuantity(pack.id, 1)}>+</Button>
          <span className="text-sm text-muted-foreground">×</span>
          <span className="relative">
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-sm text-muted-foreground">₹</span>
            <Input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Price of ${pack.name} (₹ each)`} aria-invalid={Boolean(packProblem)}
              className={cn('h-11 w-28 pl-6 text-right tabular-nums', entry.pricePaise !== undefined && 'border-primary')}
              value={entry.priceText ?? rupees(unit)}
              onChange={(event) => draft.setPackPrice(pack.id, event.target.value)} onBlur={() => draft.finishPackPrice(pack.id)} />
          </span>
          {unit !== draft.packMrp(entry) && <Button variant="outline" className="h-11" aria-label={`Use MRP for ${pack.name}`}
            onClick={() => { draft.setPackPrice(pack.id, rupees(draft.packMrp(entry))); draft.finishPackPrice(pack.id) }}>MRP</Button>}
        </div>
        {entry.pricePaise !== undefined && !packProblem && <p className="flex items-center gap-2 text-xs text-muted-foreground">Pack price {money(pack.pricePaise)}<Button variant="outline" className="h-10" onClick={() => draft.resetPackPrice(pack.id)}>Use pack price</Button></p>}
        {packProblem && <p className="text-xs text-destructive">{packProblem}</p>}
      </li> })}
      {sortByName(lines, (line) => title(line.supply.bookId)).map((line) => {
        const bookTitle = title(line.supply.bookId)
        const problemText = draft.linePriceProblem(line)
        const listPrice = draft.listPrice(line)
        return <li className="grid gap-1.5 py-2 first:pt-0" key={line.supply.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="grid min-w-0"><strong className="font-medium">{bookTitle}</strong><small className="text-xs text-muted-foreground">MRP {money(line.mrpUnitPaise)}</small></div>
            <div className="flex items-center gap-1">
              <span className="font-medium tabular-nums">{money(line.quantity * line.saleUnitPaise)}</span>
              <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`Remove ${bookTitle} from the bill`} onClick={() => draft.removeLine(line.supply.id)}><X /></Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" aria-label={`Remove one ${bookTitle}`} onClick={() => draft.changeQuantity(line.supply.id, -1)}>−</Button>
            <output aria-label={`Copies of ${bookTitle}`} className="min-w-6 text-center font-medium tabular-nums">{line.quantity}</output>
            <Button variant="outline" size="icon" aria-label={`Add one ${bookTitle}`} disabled={draft.usedInCart(line.supply.id) >= draft.limitFor(line.supply.id)} onClick={() => draft.changeQuantity(line.supply.id, 1)}>+</Button>
            <span className="text-sm text-muted-foreground">×</span>
            <span className="relative">
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-sm text-muted-foreground">₹</span>
              <Input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Price of ${bookTitle} (₹ each)`} aria-invalid={Boolean(problemText)}
                className={cn('h-11 w-28 pl-6 text-right tabular-nums', line.customPrice && 'border-primary')}
                value={line.priceText ?? rupees(line.saleUnitPaise)}
                onChange={(event) => draft.setLinePrice(line.supply.id, event.target.value)} onBlur={() => draft.finishLinePrice(line.supply.id)} />
            </span>
            {line.saleUnitPaise !== line.mrpUnitPaise && <Button variant="outline" className="h-11" aria-label={`Use MRP for ${bookTitle}`}
              onClick={() => { draft.setLinePrice(line.supply.id, rupees(line.mrpUnitPaise)); draft.finishLinePrice(line.supply.id) }}>MRP</Button>}
            {combo === '' && (draft.discount.trim() !== '' || line.noDiscount) && <Button variant={line.noDiscount ? 'default' : 'outline'} className="h-11"
              aria-pressed={Boolean(line.noDiscount)} aria-label={`No discount on ${bookTitle}`} onClick={() => draft.toggleNoDiscount(line.supply.id)}>No discount</Button>}
          </div>
          {line.customPrice && !problemText && <p className="flex items-center gap-2 text-xs text-muted-foreground">List price {money(listPrice)}<Button variant="outline" className="h-10" onClick={() => draft.resetLinePrice(line.supply.id)}>Use list price</Button></p>}
          {problemText && <p className="text-xs text-destructive">{problemText}</p>}
          {(() => {
            // A backdated bill uses the price on its date; say when a newer price starts, so an old price isn't a surprise.
            const later = (line.supply.priceHistory ?? []).filter((item) => item.effectiveDate > draft.date)
              .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))[0]
            return later && <p className="text-xs text-warning tabular-nums">New price {money(later.salePricePaise)} from {later.effectiveDate}</p>
          })()}
          {combo !== '' && customComboAllocation && <Field label={`${bookTitle} pack share (%)`}><input type="number" min="0" max="100" step="0.01" value={(line.bundleShareBps / 100).toFixed(2)} onChange={(event) => draft.setLineBundleShare(line.supply.id, event.target.value)} /></Field>}
        </li>
      })}
    </ul>}

    {/* Beside the books the tiles are already in view; over them (narrow screens) this goes back to them. */}
    {!empty && <Button variant="outline" className="side:hidden" onClick={onAddBooks}><Plus aria-hidden />Add books</Button>}
    {!empty && packs.length === 0 && lines.length > 1 && <details className="group text-sm" open={combo !== ''}>
      <summary className="flex min-h-11 cursor-pointer items-center font-medium text-primary">One price for these books (combo)</summary>
      <div className="mt-2 grid gap-2">
        <Field label="Combo pack price (optional)"><input type="number" min="0" max={regularTotal / 100} step="0.01" value={combo} onChange={(event) => draft.setCombo(event.target.value)} placeholder="Leave blank for the prices above" /></Field>
        {combo !== '' && <Field label="Pack allocation"><select value={customComboAllocation ? 'custom' : 'mrp'} onChange={(event) => draft.setCustomAllocation(event.target.value === 'custom')}>
          <option value="mrp">Allocate by each book's MRP (default)</option>
          <option value="custom">Set an agreed percentage per book</option>
        </select></Field>}
        {combo !== '' && customComboAllocation && <p className={cn('text-sm', bundleShareTotalBps === 10_000 ? 'text-success' : 'text-destructive')}>Book percentages: {(bundleShareTotalBps / 100).toFixed(2)}% of 100%</p>}
        {combo !== '' && <p className="text-xs text-muted-foreground">{customComboAllocation ? 'The combo price is split between the books by the percentages entered.' : 'The combo price is split between the books by MRP.'} Each supplier then gets their book’s part minus the OnlyCartoons share.</p>}
      </div>
    </details>}
    {packs.length > 0 && <p className="text-xs text-muted-foreground">Each combo pack’s price is split between its books as set up in Partners → Combo packs, and OnlyCartoons keeps its share of each book’s part.</p>}



    </div>

    {!empty && <div className="grid gap-3 border-t bg-card p-4 shadow-[0_-4px_8px_-6px_rgb(0_0_0/0.15)]">
      <div className="grid gap-1">
        <div className="flex items-center gap-2">
          <label className="flex flex-1 items-center gap-2 text-sm font-medium">
            <span className="shrink-0">Discount on total</span>
            <Input type="number" min="0" step={draft.discountPercent ? '1' : '0.01'} inputMode="decimal" placeholder="None" className="h-11 min-w-0 flex-1"
              value={draft.discount} onChange={(event) => draft.setDiscount(event.target.value)} aria-invalid={Boolean(draft.discountProblem) || undefined} />
          </label>
          <div className="inline-flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Discount in">
            {([[false, '₹'], [true, '%']] as const).map(([percent, text]) => <button key={text} type="button" aria-pressed={draft.discountPercent === percent}
              className={cn('h-9 w-11 cursor-pointer rounded-md text-sm font-medium text-muted-foreground', draft.discountPercent === percent && 'bg-card text-foreground shadow-xs')}
              onClick={() => draft.setDiscountPercent(percent)}>{text}</button>)}
          </div>
        </div>
        {!draft.discountProblem && draft.discountPaise > 0 && <div className="flex justify-between text-sm tabular-nums text-muted-foreground">
            <span>Books {money(draft.subtotal)}{draft.keptOut > 0 && ` (${money(draft.keptOut)} not discounted)`}</span><span className="text-success">− {money(draft.discountPaise)}</span>
          </div>}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="grid"><strong className="text-base font-semibold">Customer pays</strong>
          <small className="text-xs text-muted-foreground tabular-nums">MRP {money(gross)}{gross > net && <> · <span className="text-success">saves {money(gross - net)}</span></>}</small></span>
        <strong className="text-xl font-semibold tabular-nums">{money(net)}</strong>
      </div>
      <div className="inline-flex gap-1 self-start rounded-lg bg-muted p-1" role="group" aria-label="Payment">
        {modes.map(([mode, text]) => <button key={mode} type="button" aria-pressed={paymentMode === mode} className={cn('h-11 cursor-pointer rounded-md px-5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground', paymentMode === mode && 'bg-card text-foreground shadow-xs')} onClick={() => chooseMode(mode)}>{text}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" aria-pressed={draft.paidShort} className={cn(draft.paidShort && 'border-warning bg-warning/10 text-warning hover:bg-warning/15 hover:text-warning')} onClick={togglePaidShort}>{draft.paidShort && <Check aria-hidden />}Customer paid less</Button>
        <Button variant="outline" aria-pressed={draft.paidMore} className={cn(draft.paidMore && 'border-success bg-success/10 text-success hover:bg-success/15 hover:text-success')} onClick={togglePaidMore}>{draft.paidMore && <Check aria-hidden />}Customer paid more</Button>
      </div>
      {(draft.paidShort || draft.paidMore) && paymentMode !== 'split' && <Field label="Amount received (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={draft.received} onChange={(event) => draft.setReceived(event.target.value)} /></Field>}
      {draft.paidShort && draft.shortPaise > 0 && draft.shortPaise <= net && <strong className="text-sm text-warning tabular-nums">{money(draft.shortPaise)} short · store loss</strong>}
      {draft.paidMore && draft.extraPaise > 0 && <strong className="text-sm text-success tabular-nums">{money(draft.extraPaise)} extra · store gain</strong>}
      {paymentMode === 'cash' && !draft.paidShort && !draft.paidMore && <div className="grid gap-1">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick cash">
          <Button variant={cashReceived === rupees(net) ? 'default' : 'outline'} onClick={() => draft.setCashReceived(rupees(net))}>Exact</Button>
          {quickCashAmounts(net).map((amount) => <Button key={amount} variant={cashReceived === rupees(amount) ? 'default' : 'outline'} className="tabular-nums" onClick={() => draft.setCashReceived(rupees(amount))}>₹{amount / 100}</Button>)}
        </div>
        <Field label="Customer gave (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => draft.setCashReceived(event.target.value)} placeholder={`Optional, for change`} /></Field>
        {tendered && <strong className={cn('text-sm tabular-nums', tendered.shortPaise ? 'text-destructive' : 'text-success')}>{tendered.shortPaise ? `${money(tendered.shortPaise)} short` : `Change due ${money(tendered.changePaise)}`}</strong>}
      </div>}
      {paymentMode === 'split' && <div className="grid grid-cols-2 gap-3">
        <Field label="Cash part (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={cash} onChange={(event) => draft.changeSplitCash(event.target.value)} /></Field>
        <Field label="Online part (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={online} onChange={(event) => draft.changeSplitOnline(event.target.value)} /></Field>
      </div>}
      {paymentMode !== 'cash' && <Field label="Online reference (optional)"><input value={draft.onlineReference} onChange={(event) => draft.setOnlineReference(event.target.value)} /></Field>}
      {/* Next to Save, so the reason and the message asking for it are always in view together. */}
      {editingBillId && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => draft.setCorrectionReason(event.target.value)} /></Field>}
      <div className="grid gap-1">
      <Button className="h-12 text-base" disabled={saving || Boolean(problem)} onClick={onSave}>
        {saving ? 'Saving…' : editingBillId ? 'Save bill changes' : `Save bill · ${money(net)}`}
      </Button>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      </div>
    </div>}

  </section>
}
