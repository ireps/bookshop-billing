import { sortByName } from '../../domain/alphabetFilter'
import Field from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { cn } from '../../lib/utils'
import { money, type Book, type BookSupply } from './types'
import type { SaleDraft } from './useSaleDraft'

interface Props {
  draft: SaleDraft
  booksById: Map<string, Book>
  suppliesById: Map<string, BookSupply>
  fairId: string
  onBackToCatalog: () => void
  onCheckout: () => void
}

export default function Cart({ draft, booksById, suppliesById, fairId, onBackToCatalog, onCheckout }: Props) {
  const { lines, packs, combo, customComboAllocation, editingBillId, correctionReason, gross, regularTotal, packsTotal, net, bundleShareTotalBps, receiptCount } = draft
  const title = (supplyBookId: string) => booksById.get(supplyBookId)?.title
  const countLabel = `${receiptCount} ${receiptCount === 1 ? 'book' : 'books'}`
  const cannotCheckout = !fairId || !draft.billNumber || !Number.isSafeInteger(net) || net < 0 || (combo !== '' && net > regularTotal)
    || (combo !== '' && customComboAllocation && bundleShareTotalBps !== 10_000)
    || (Boolean(editingBillId) && !correctionReason.trim())
  return <Card>
    <CardHeader>
      <div className="grid gap-1"><CardTitle>Selected books</CardTitle><CardDescription>Bill {draft.billBook} · {draft.billNumber} · {draft.date}</CardDescription></div>
      <strong className="text-sm font-medium">{countLabel}</strong>
    </CardHeader>
    {lines.length === 0 && packs.length === 0 ? <div className="grid justify-items-start gap-3"><p className="text-sm text-muted-foreground">Your cart is empty.</p><Button variant="outline" onClick={onBackToCatalog}>Back to books</Button></div> : <>
      <Table>
        <TableHeader><TableRow><TableHead>Book</TableHead><TableHead className="hidden text-right sm:table-cell">Price</TableHead><TableHead className="text-center">Copies</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>
        {packs.map(({ pack, quantity }) => {
          const bookTitles = pack.items.map((item) => title(suppliesById.get(item.bookSupplyId)?.bookId ?? '') ?? 'Book')
          return <TableRow key={pack.id}>
            <TableCell className="whitespace-normal">
              <strong className="font-medium">{pack.name}</strong>
              <div className="text-sm text-muted-foreground">{bookTitles.join(', ')}</div>
              <div className="text-sm text-muted-foreground tabular-nums sm:hidden">{money(pack.pricePaise)} each</div>
            </TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">{money(pack.pricePaise)} each</TableCell>
            <TableCell><div className="flex items-center justify-center gap-2">
              <Button variant="outline" size="icon-sm" aria-label={`Fewer ${pack.name}`} onClick={() => draft.changePackQuantity(pack.id, -1)}>−</Button>
              <output className="min-w-6 text-center font-medium tabular-nums">{quantity}</output>
              <Button variant="outline" size="icon-sm" aria-label={`More ${pack.name}`} disabled={draft.packAtLimit(pack)} onClick={() => draft.changePackQuantity(pack.id, 1)}>+</Button>
            </div></TableCell>
            <TableCell className="text-right tabular-nums">{money(quantity * pack.pricePaise)}</TableCell>
            <TableCell />
          </TableRow>
        })}
        {sortByName(lines, (line) => title(line.supply.bookId) ?? '').map((line) => {
          const bookTitle = title(line.supply.bookId)
          return <TableRow key={line.supply.id}>
            <TableCell className="whitespace-normal">
              <strong className="font-medium">{bookTitle ?? 'Book'}</strong>
              <div className="text-sm text-muted-foreground tabular-nums sm:hidden">{money(line.saleUnitPaise)} each</div>
              {combo !== '' && customComboAllocation && <div className="mt-2 max-w-48"><Field label={`${bookTitle ?? 'Book'} pack share (%)`}><input type="number" min="0" max="100" step="0.01" value={(line.bundleShareBps / 100).toFixed(2)} onChange={(event) => draft.setLineBundleShare(line.supply.id, event.target.value)} /></Field></div>}
            </TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">{money(line.saleUnitPaise)} each</TableCell>
            <TableCell><div className="flex items-center justify-center gap-2">
              <Button variant="outline" size="icon-sm" aria-label={`Remove one ${bookTitle}`} onClick={() => draft.changeQuantity(line.supply.id, -1)}>−</Button>
              <output className="min-w-6 text-center font-medium tabular-nums">{line.quantity}</output>
              <Button variant="outline" size="icon-sm" aria-label={`Add one ${bookTitle}`} disabled={line.quantity >= draft.limitFor(line.supply.id)} onClick={() => draft.changeQuantity(line.supply.id, 1)}>+</Button>
            </div></TableCell>
            <TableCell className="text-right tabular-nums">{money(line.quantity * line.saleUnitPaise)}</TableCell>
            <TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => draft.removeLine(line.supply.id)}>Remove</Button></TableCell>
          </TableRow>
        })}
        </TableBody>
      </Table>
      {editingBillId && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => draft.setCorrectionReason(event.target.value)} /></Field>}
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm sm:ml-auto sm:w-72">
        <dt className="text-muted-foreground">Total MRP</dt><dd className="text-right tabular-nums">{money(gross)}</dd>
        {(lines.length > 0 || packs.length === 0) && <><dt className="text-muted-foreground">Regular sale total</dt><dd className="text-right tabular-nums">{money(regularTotal)}</dd></>}
        {packs.length > 0 && <><dt className="text-muted-foreground">Combo packs</dt><dd className="text-right tabular-nums">{money(packsTotal)}</dd></>}
        {combo !== '' && <><dt className="text-muted-foreground">Extra pack discount</dt><dd className="text-right tabular-nums">{money(Math.max(0, regularTotal - net))}</dd></>}
        <dt className="font-medium">Customer pays</dt><dd className="text-right font-semibold tabular-nums">{money(net)}</dd>
      </dl>
      {packs.length === 0 && lines.length > 0 && <Field label="Combo pack price (optional)"><input type="number" min="0" max={regularTotal / 100} step="0.01" value={combo} onChange={(event) => draft.setCombo(event.target.value)} placeholder="Default sale prices apply" /></Field>}
      {combo !== '' && packs.length === 0 && <>
        <Field label="Pack allocation"><select value={customComboAllocation ? 'custom' : 'mrp'} onChange={(event) => draft.setCustomAllocation(event.target.value === 'custom')}>
          <option value="mrp">Allocate by each book's MRP (default)</option>
          <option value="custom">Set an agreed percentage per book</option>
        </select></Field>
        {customComboAllocation && <p className={cn('text-sm', bundleShareTotalBps === 10_000 ? 'text-success' : 'text-destructive')}>Book percentages: {(bundleShareTotalBps / 100).toFixed(2)}% of 100%</p>}
      </>}
      <CardFooter>
        <Button variant="outline" onClick={onBackToCatalog}>Add more books</Button>
        <Button disabled={cannotCheckout} onClick={onCheckout}>Continue to checkout</Button>
      </CardFooter>
    </>}
  </Card>
}
