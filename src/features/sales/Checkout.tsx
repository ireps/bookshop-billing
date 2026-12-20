import { changeDue } from '../../domain/cash'
import Field, { FormGrid } from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import { money } from './types'
import type { SaleDraft } from './useSaleDraft'

interface Props {
  draft: SaleDraft
  saving: boolean
  onBack: () => void
  onSave: () => void
}

export default function Checkout({ draft, saving, onBack, onSave }: Props) {
  const { paymentMode, net, cash, online, cashReceived, customComboAllocation, editingBillId, correctionReason } = draft
  const cashDuePaise = paymentMode === 'split' ? Math.round(Number(cash || 0) * 100) : net
  const tenderedPaise = Math.round(Number(cashReceived) * 100)
  const tendered = cashReceived.trim() !== '' && Number.isSafeInteger(tenderedPaise) && tenderedPaise >= 0 ? changeDue(tenderedPaise, cashDuePaise) : undefined
  const modes = [['cash', 'Cash'], ['online', 'Online'], ['split', 'Split payment']] as const
  return <Card>
    <CardHeader><div className="grid gap-1"><CardTitle>Checkout and review</CardTitle><CardDescription>Bill {draft.billBook} · {draft.billNumber} · {draft.date}</CardDescription></div></CardHeader>
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm sm:ml-auto sm:w-72">
      <dt className="text-muted-foreground">Total MRP</dt><dd className="text-right font-medium tabular-nums">{money(draft.gross)}</dd>
      <dt className="text-muted-foreground">Customer pays</dt><dd className="text-right font-medium tabular-nums">{money(net)}</dd>
    </dl>
    <div className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-lg bg-muted p-1">
      {modes.map(([mode, text]) => <button key={mode} type="button" className={cn('h-9 cursor-pointer rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground', paymentMode === mode && 'active bg-card text-foreground shadow-xs')} onClick={() => draft.setPaymentMode(mode)}>{text}</button>)}
    </div>
    {paymentMode !== 'online' && <div className="grid gap-2">
      <Field label="Cash received (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => draft.setCashReceived(event.target.value)} placeholder={money(cashDuePaise)} /></Field>
      {tendered && <strong className={cn('text-sm tabular-nums', tendered.shortPaise ? 'text-destructive' : 'text-success')}>{tendered.shortPaise ? `${money(tendered.shortPaise)} short` : `Change due ${money(tendered.changePaise)}`}</strong>}
    </div>}
    {paymentMode === 'online' && <Field label="Online reference (optional)"><input value={draft.onlineReference} onChange={(event) => draft.setOnlineReference(event.target.value)} /></Field>}
    {paymentMode === 'split' && <FormGrid>
      <Field label="Cash amount (₹)"><input type="number" min="0" step="0.01" value={cash} onChange={(event) => draft.changeSplitCash(event.target.value)} /></Field>
      <Field label="Online remainder (₹)"><input type="number" min="0" step="0.01" value={online} onChange={(event) => draft.setOnline(event.target.value)} /></Field>
    </FormGrid>}
    {draft.packs.length > 0 && <p className="text-sm text-muted-foreground">Each combo pack’s price is split between its books as set up in Partners → Combo packs, and OnlyCartoons keeps its share of each book’s part.</p>}
    {draft.combo !== '' && <p className="text-sm text-muted-foreground">{customComboAllocation ? 'The combo price is split between the books by the percentages entered. Each supplier then gets their book’s part minus the OnlyCartoons share.' : 'The combo price is split between the books by MRP. Each supplier then gets their book’s part minus the OnlyCartoons share.'}</p>}
    <CardFooter>
      <Button variant="outline" onClick={onBack}>Back to cart</Button>
      <Button disabled={saving || (Boolean(editingBillId) && !correctionReason.trim())} onClick={onSave}>{saving ? 'Saving…' : editingBillId ? 'Save bill changes' : 'Save & next bill'}</Button>
    </CardFooter>
  </Card>
}
