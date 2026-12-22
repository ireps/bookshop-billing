import { useCallback, useEffect, useRef, useState } from 'react'
import { repository } from '../../db/localRepository'
import { ComboPackService, bookPricesInPack, inactiveBooksInPack, inactivePackMessage, type ComboPack } from '../../services/comboPacks'
import { largestRemainderAllocation, supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import DeleteButton from '../../components/DeleteButton'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { cn } from '../../lib/utils'
import { X } from 'lucide-react'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { StatusBadge } from '../../components/ui/badge'
import type { Supply, TabProps } from './usePartnersData'

/** One book row in the form: its price in the pack (₹) and OnlyCartoons share (%), as the inputs hold them. */
interface DraftItem { bookSupplyId: string; price: string; share: string }

const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const percent = (bps: number) => String(bps / 100)
const rupees = (paise: number) => (paise / 100).toFixed(2)
const toPaise = (text: string) => Math.round(Number(text) * 100) || 0
const sumOf = (list: DraftItem[]) => list.reduce((sum, item) => sum + toPaise(item.price), 0)

export default function ComboPacksTab({ data, shown, setMessage, setError }: TabProps) {
  const { partners, books, supplies } = data
  const [packs, setPacks] = useState<ComboPack[]>([])
  const [editingId, setEditingId] = useState('')
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [active, setActive] = useState(true)
  const [reason, setReason] = useState('')
  const [items, setItems] = useState<DraftItem[]>([])
  const [adding, setAdding] = useState('')
  const [packNote, setPackNote] = useState('')
  // While a pack price is being typed, it is spread by the book prices from before typing began,
  // so a keystroke's rounding can't wipe out a small book price.
  const spreadBase = useRef<number[] | null>(null)

  const loadPacks = useCallback(async () => { setPacks(await new ComboPackService(repository).list()) }, [])
  useEffect(() => {
    let cancelled = false
    void new ComboPackService(repository).list().then((loaded) => { if (!cancelled) setPacks(loaded) })
    return () => { cancelled = true }
  }, [])

  const today = todayLocal()
  const supplyOf = (id: string) => supplies.find((item) => item.id === id)
  const titleOf = (supply?: Supply) => books.find((item) => item.id === supply?.bookId)?.title ?? 'Unknown book'
  const supplierOf = (supply?: Supply) => partners.find((item) => item.id === supply?.settlementPartnerId)?.name ?? 'Unknown partner'
  const mrpOf = (id: string) => { const supply = supplyOf(id); return supply ? supplyPriceAtDate(supply, today).mrpPaise : 0 }

  const salePriceOf = (id: string) => { const supply = supplyOf(id); return supply ? supplyPriceAtDate(supply, today).salePricePaise : 0 }

  /** Sets the book rows, and the pack price to their prices added up. */
  function setRows(list: DraftItem[]) { spreadBase.current = null; setItems(list); setPrice(list.length ? rupees(sumOf(list)) : '') }

  /** Spreads a pack price over the books by the given weights (paise), to the paisa. */
  function spreadOver(list: DraftItem[], total: number, weights: number[]): DraftItem[] {
    if (!list.length || total < 0 || weights.reduce((sum, weight) => sum + weight, 0) <= 0) return list
    const parts = largestRemainderAllocation(weights, total)
    return list.map((item, index) => ({ ...item, price: rupees(parts[index]) }))
  }

  /** A new pack price is spread over the books by their current prices (by MRP when they have none). */
  function changePackPrice(text: string) {
    setPrice(text)
    const total = Math.round(Number(text) * 100)
    if (!text.trim() || !Number.isFinite(total) || total <= 0) return
    if (!spreadBase.current || spreadBase.current.length !== items.length) {
      const byPrice = items.map((item) => toPaise(item.price))
      spreadBase.current = byPrice.some((weight) => weight > 0) ? byPrice : items.map((item) => mrpOf(item.bookSupplyId))
    }
    const weights = spreadBase.current
    setItems((list) => spreadOver(list, total, weights))
  }

  const defaultShare = (supplyId: string) => partners.find((item) => item.id === supplyOf(supplyId)?.settlementPartnerId)?.defaultStoreShareBps ?? 0

  function addBook(supplyId: string) {
    if (!supplyId) return
    setRows([...items, { bookSupplyId: supplyId, price: rupees(salePriceOf(supplyId)), share: percent(defaultShare(supplyId)) }])
    setAdding(''); setPackNote('')
  }

  /** Copies another pack's books, with their prices and OnlyCartoons shares, into this one. */
  function addPack(packId: string) {
    const source = packs.find((pack) => pack.id === packId)
    if (!source) return
    const prices = bookPricesInPack(source)
    const already: string[] = []
    const added: DraftItem[] = []
    source.items.forEach((item, index) => {
      if (items.some((entry) => entry.bookSupplyId === item.bookSupplyId)) already.push(titleOf(supplyOf(item.bookSupplyId)))
      else added.push({ bookSupplyId: item.bookSupplyId, price: rupees(prices[index]), share: percent(item.storeShareBps) })
    })
    setRows([...items, ...added])
    setPackNote(already.length
      ? `${already.join(', ')} ${already.length === 1 ? 'is' : 'are'} already in this pack, so ${already.length === 1 ? 'it was' : 'they were'} not added again.`
      : `Added the books of ${source.name}.`)
  }

  function reset() {
    setEditingId(''); setName(''); setPrice(''); setActive(true); setReason(''); setItems([]); setAdding(''); setPackNote('')
  }

  function edit(pack: ComboPack) {
    spreadBase.current = null
    const prices = bookPricesInPack(pack)
    setEditingId(pack.id); setName(pack.name); setPrice(rupees(pack.pricePaise)); setActive(pack.active); setReason(''); setPackNote('')
    setItems(pack.items.map((item, index) => ({ bookSupplyId: item.bookSupplyId, price: rupees(prices[index]), share: percent(item.storeShareBps) })))
    setError('')
  }

  const patchItem = (id: string, patch: Partial<DraftItem>) => setItems((list) => list.map((item) => item.bookSupplyId === id ? { ...item, ...patch } : item))
  function changeBookPrice(id: string, text: string) {
    const next = items.map((item) => item.bookSupplyId === id ? { ...item, price: text } : item)
    spreadBase.current = null
    setItems(next); setPrice(rupees(sumOf(next)))
  }
  /** On leaving the pack price box it shows what will be saved: the books' prices added up. */
  function settlePackPrice() { spreadBase.current = null; setPrice(items.length ? rupees(sumOf(items)) : '') }
  const pricePaise = sumOf(items)
  const totalMrp = items.reduce((sum, item) => sum + mrpOf(item.bookSupplyId), 0)

  async function save() {
    setError(''); setMessage('')
    const service = new ComboPackService(repository)
    const packItems = items.map((item) => ({ bookSupplyId: item.bookSupplyId, packShareBps: 0, pricePaise: toPaise(item.price), storeShareBps: Math.round(Number(item.share) * 100) }))
    try {
      if (editingId) await service.update({ type: 'ComboPack', id: editingId, name, pricePaise, items: packItems, active, updatedAt: '' }, reason)
      else await service.create({ name, pricePaise, items: packItems, active: true })
      reset()
      setMessage('Combo pack saved.')
      await loadPacks()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Combo pack could not be saved') }
  }

  // Inactive lines are listed too, greyed out, so an empty-looking list always explains itself.
  const notInPack = sortByName(
    supplies.filter((supply) => !items.some((item) => item.bookSupplyId === supply.id)),
    (supply) => `${titleOf(supply)} ${supplierOf(supply)}`,
  )
  const available = notInPack.filter((supply) => supply.active !== false)
  const unavailable = notInPack.filter((supply) => supply.active === false)
  const addHint = supplies.length === 0
    ? 'No price lines yet. Add a price for each book in Partners → Books & prices, then add the books here.'
    : available.length === 0 && unavailable.length > 0
      ? 'All price lines are inactive, so none can be added. Make them active in Partners → Books & prices.'
      : ''
  const editing = Boolean(editingId)
  const otherPacks = sortByName(packs.filter((pack) => pack.id !== editingId), (pack) => pack.name)
  return <>
    <Card>
      <CardHeader><CardTitle>{editing ? 'Edit combo pack' : 'Add a combo pack'}</CardTitle></CardHeader>
      <CardContent className="grid gap-4">
        <FormGrid>
          <Field label="Pack name"><input value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="Pack price in rupees"><input type="number" min="0" step="0.01" value={price} onChange={(event) => changePackPrice(event.target.value)} onBlur={settlePackPrice} /></Field>
          {editing && <Field label="Reason for change"><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
          {editing && <label className="flex items-center gap-3 self-end pb-3 text-sm font-medium">
            <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Active (shown in Sales)
          </label>}
        </FormGrid>

        <div className="grid gap-2">
          <h3 className="text-sm font-semibold">Books in the pack</h3>
          {items.length === 0 && <p className="text-sm text-muted-foreground">Add at least two books, or the books of another pack. Set each book’s price in the pack; the pack price is those added up. OnlyCartoons keeps its share of each book’s price.</p>}
          {items.length > 0 && <div className="hidden grid-cols-[minmax(0,1fr)_8rem_8rem_minmax(0,14rem)_2.75rem] gap-3 px-3 text-xs font-medium text-muted-foreground sm:grid">
            <span>Book</span><span>Price in pack</span><span>OnlyCartoons share</span><span>Works out to</span><span className="sr-only">Remove</span>
          </div>}
          {items.map((item) => {
            const supply = supplyOf(item.bookSupplyId)
            const title = titleOf(supply)
            const part = toPaise(item.price)
            // A book with a fixed amount per copy pays the supplier that, whatever the pack price; the % is not used.
            const fixed = supply?.partnerFixedPaise
            const store = fixed !== undefined ? part - fixed : Math.round(part * (Number(item.share) || 0) / 100)
            return <div className="relative grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_minmax(0,14rem)_2.75rem] sm:items-center" key={item.bookSupplyId}>
              <div className="min-w-0 pr-10 sm:pr-0">
                <p className="font-medium">{title}</p>
                <p className="text-sm text-muted-foreground tabular-nums">{supplierOf(supply)} · MRP {money(mrpOf(item.bookSupplyId))}</p>
              </div>
              <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground sm:sr-only">Price in pack</span>
                <span className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-muted-foreground" aria-hidden>₹</span>
                  <Input type="number" min="0" step="0.01" inputMode="decimal" className="pl-7 text-right tabular-nums" aria-label={`Price of ${title} in the pack (₹)`} value={item.price}
                    onChange={(event) => changeBookPrice(item.bookSupplyId, event.target.value)} />
                </span>
              </label>
              {fixed !== undefined ? <p className="text-sm text-muted-foreground">{supplierOf(supply)} gets {money(fixed)} a copy</p> : <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground sm:sr-only">OnlyCartoons share</span>
                <span className="relative">
                  <Input type="number" min="0" max="100" step="0.01" className="pr-8 text-right tabular-nums" aria-label={`OnlyCartoons share for ${title} (%)`} value={item.share}
                    onChange={(event) => patchItem(item.bookSupplyId, { share: event.target.value })} />
                  <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-muted-foreground" aria-hidden>%</span>
                </span>
              </label>}
              <p className="text-sm tabular-nums"><span className="font-medium">{money(part)}</span><span className="text-muted-foreground">: OnlyCartoons {money(store)}, {supplierOf(supply)} {money(part - store)}</span></p>
              <Button variant="ghost" size="icon" className="absolute top-1.5 right-1.5 text-muted-foreground hover:text-destructive sm:static sm:justify-self-end" aria-label={`Remove ${title}`}
                onClick={() => setRows(items.filter((entry) => entry.bookSupplyId !== item.bookSupplyId))}><X /></Button>
            </div>
          })}
          <Field label="Add book" className="sm:max-w-xl">
            <select value={adding} onChange={(event) => addBook(event.target.value)}>
              <option value="">Select book</option>
              {available.map((supply) => <option value={supply.id} key={supply.id}>{titleOf(supply)} · {supplierOf(supply)} · MRP {money(mrpOf(supply.id))}</option>)}
              {unavailable.map((supply) => <option value={supply.id} key={supply.id} disabled>{titleOf(supply)} · {supplierOf(supply)} · MRP {money(mrpOf(supply.id))} (inactive)</option>)}
            </select>
          </Field>
          {addHint && <p className="text-sm text-muted-foreground">{addHint}</p>}
          {otherPacks.length > 0 && <Field label="Add combo pack" className="sm:max-w-xl">
            <select value="" onChange={(event) => addPack(event.target.value)}>
              <option value="">Select pack (adds its books)</option>
              {otherPacks.map((pack) => <option value={pack.id} key={pack.id}>{pack.name} · {pack.items.length} books · {money(pack.pricePaise)}</option>)}
            </select>
          </Field>}
          {packNote && <p className="text-sm text-muted-foreground" role="status">{packNote}</p>}
        </div>

        {items.length > 0 && <div className="grid gap-3">
          <dl className="grid grid-cols-3 gap-3 rounded-lg border p-3 text-sm tabular-nums">
            <div><dt className="text-muted-foreground">Books' MRP</dt><dd className="text-base font-semibold">{money(totalMrp)}</dd></div>
            <div><dt className="text-muted-foreground">Pack price</dt><dd className="text-base font-semibold">{money(pricePaise)}</dd></div>
            <div><dt className="text-muted-foreground">Customer saves</dt><dd className={cn('text-base font-semibold', totalMrp - pricePaise >= 0 ? 'text-success' : 'text-destructive')}>{money(totalMrp - pricePaise)}</dd></div>
          </dl>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p className="text-muted-foreground">To set the pack price and split it by the books’ MRP instead, type the pack price and tap Spread by MRP.</p>
            <Button size="sm" variant="outline" onClick={() => { const typed = toPaise(price) || pricePaise; const next = spreadOver(items, typed, items.map((item) => mrpOf(item.bookSupplyId))); spreadBase.current = null; setItems(next); setPrice(rupees(sumOf(next))) }}>Spread by MRP</Button>
          </div>
        </div>}
      </CardContent>
      <CardFooter>
        {editing && <Button variant="outline" onClick={reset}>Cancel edit</Button>}
        <Button disabled={editing && !reason.trim()} onClick={() => void save()}>Save pack</Button>
      </CardFooter>
    </Card>
    <Card>
      <CardHeader><CardTitle>Combo packs</CardTitle></CardHeader>
      {packs.length === 0 ? <p className="text-sm text-muted-foreground">No combo packs yet.</p> : <div className="divide-y">
        {sortByName(packs, (pack) => pack.name).filter((pack) => shown(pack.name)).map((pack) => <div className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0" key={pack.id}>
          <div className="grid gap-1">
            <p className="font-medium">{pack.name} <span className="tabular-nums text-muted-foreground">· {money(pack.pricePaise)}</span></p>
            <p className="text-sm text-muted-foreground">{(() => { const prices = bookPricesInPack(pack); return pack.items.map((item, index) => `${titleOf(supplyOf(item.bookSupplyId))} · ${money(prices[index])} · OnlyCartoons ${percent(item.storeShareBps)}%`).join(' | ') })()}</p>
            {pack.active && (() => {
              const inactive = inactiveBooksInPack(pack, supplies, books)
              return inactive.length > 0 && <p className="text-sm text-destructive">{inactivePackMessage(pack.name, inactive)} Sales can't sell it until then.</p>
            })()}
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={pack.active ? 'active' : 'inactive'} />
            <Button size="sm" variant="outline" aria-label={`Edit ${pack.name}`} onClick={() => edit(pack)}>Edit pack</Button>
            <RowMenu label={pack.name}>
              <DeleteButton as="menu" type="ComboPack" id={pack.id} name={pack.name} onError={setError}
                onDone={(done) => { if (editingId === pack.id) reset(); setMessage(done); void loadPacks() }} />
            </RowMenu>
          </div>
        </div>)}
      </div>}
    </Card>
  </>
}
