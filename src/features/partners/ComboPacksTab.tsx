import { useCallback, useEffect, useState } from 'react'
import { repository } from '../../db/localRepository'
import { ComboPackService, inactiveBooksInPack, inactivePackMessage, type ComboPack } from '../../services/comboPacks'
import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import DeleteButton from '../../components/DeleteButton'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { StatusBadge } from '../../components/ui/badge'
import type { Supply, TabProps } from './usePartnersData'

/** One book row in the form; the percentages are the text the inputs hold. */
interface DraftItem { bookSupplyId: string; part: string; share: string }

const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const percent = (bps: number) => String(bps / 100)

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
  // Once parts are typed (or come from a saved pack), adding or removing a book leaves them alone.
  const [partsTyped, setPartsTyped] = useState(false)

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

  /** Spreads 100% over the books by MRP, whole percent; the last book takes the remainder. */
  function spread(list: DraftItem[]): DraftItem[] {
    const total = list.reduce((sum, item) => sum + mrpOf(item.bookSupplyId), 0)
    let used = 0
    return list.map((item, index) => {
      const part = index === list.length - 1 ? 100 - used : (total > 0 ? Math.round(mrpOf(item.bookSupplyId) * 100 / total) : 0)
      used += part
      return { ...item, part: String(part) }
    })
  }

  function addBook(supplyId: string) {
    if (!supplyId) return
    const share = partners.find((item) => item.id === supplyOf(supplyId)?.settlementPartnerId)?.defaultStoreShareBps ?? 0
    setItems((list) => { const next = [...list, { bookSupplyId: supplyId, part: '0', share: percent(share) }]; return partsTyped ? next : spread(next) })
    setAdding('')
  }

  function reset() {
    setEditingId(''); setName(''); setPrice(''); setActive(true); setReason(''); setItems([]); setAdding(''); setPartsTyped(false)
  }

  function edit(pack: ComboPack) {
    setEditingId(pack.id); setName(pack.name); setPrice((pack.pricePaise / 100).toFixed(2)); setActive(pack.active); setReason(''); setPartsTyped(true)
    setItems(pack.items.map((item) => ({ bookSupplyId: item.bookSupplyId, part: percent(item.packShareBps), share: percent(item.storeShareBps) })))
    setError('')
  }

  const patchItem = (id: string, patch: Partial<DraftItem>) => setItems((list) => list.map((item) => item.bookSupplyId === id ? { ...item, ...patch } : item))
  const pricePaise = Math.round(Number(price) * 100) || 0
  const totalMrp = items.reduce((sum, item) => sum + mrpOf(item.bookSupplyId), 0)
  const partsTotal = items.reduce((sum, item) => sum + (Number(item.part) || 0), 0)

  async function save() {
    setError(''); setMessage('')
    const service = new ComboPackService(repository)
    const packItems = items.map((item) => ({ bookSupplyId: item.bookSupplyId, packShareBps: Math.round(Number(item.part) * 100), storeShareBps: Math.round(Number(item.share) * 100) }))
    try {
      if (editingId) await service.update({ type: 'ComboPack', id: editingId, name, pricePaise, items: packItems, active, updatedAt: '' }, reason)
      else await service.create({ name, pricePaise, items: packItems, active: true })
      reset()
      setMessage('Combo pack saved.')
      await loadPacks()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Combo pack could not be saved') }
  }

  const available = sortByName(
    supplies.filter((supply) => supply.active !== false && !items.some((item) => item.bookSupplyId === supply.id)),
    (supply) => `${titleOf(supply)} ${supplierOf(supply)}`,
  )
  const editing = Boolean(editingId)
  return <>
    <Card>
      <CardHeader><CardTitle>{editing ? 'Edit combo pack' : 'Add a combo pack'}</CardTitle></CardHeader>
      <CardContent className="grid gap-4">
        <FormGrid>
          <Field label="Pack name"><input value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="Pack price in rupees"><input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
          {editing && <Field label="Active"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /></Field>}
          {editing && <Field label="Reason for change"><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
        </FormGrid>
        <div className="grid gap-3">
          {items.map((item) => {
            const supply = supplyOf(item.bookSupplyId)
            const title = titleOf(supply)
            return <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" key={item.bookSupplyId}>
              <div className="grid gap-1">
                <p className="font-medium">{title}</p>
                <p className="text-sm text-muted-foreground tabular-nums">{supplierOf(supply)} · MRP {money(mrpOf(item.bookSupplyId))}</p>
              </div>
              <Field label={`${title} part of pack price (%)`}><input type="number" min="0" max="100" step="1" value={item.part} onChange={(event) => { setPartsTyped(true); patchItem(item.bookSupplyId, { part: event.target.value }) }} /></Field>
              <Field label={`${title} OnlyCartoons share (%)`}><input type="number" min="0" max="100" step="0.01" value={item.share} onChange={(event) => patchItem(item.bookSupplyId, { share: event.target.value })} /></Field>
              <Button variant="outline" aria-label={`Remove ${title}`} onClick={() => setItems((list) => { const next = list.filter((entry) => entry.bookSupplyId !== item.bookSupplyId); return partsTyped ? next : spread(next) })}>Remove</Button>
            </div>
          })}
          <Field label="Add book" className="sm:max-w-xl">
            <select value={adding} onChange={(event) => addBook(event.target.value)}>
              <option value="">Select book</option>
              {available.map((supply) => <option value={supply.id} key={supply.id}>{titleOf(supply)} · {supplierOf(supply)} · MRP {money(mrpOf(supply.id))}</option>)}
            </select>
          </Field>
        </div>
        {items.length > 0 && <div className="grid gap-1 text-sm tabular-nums">
          <p>Total MRP of the books {money(totalMrp)} · Pack price {money(pricePaise)}</p>
          <p>Extra discount {money(totalMrp - pricePaise)}</p>
          <div className="flex flex-wrap items-center gap-3">
            <p className={Math.round(partsTotal * 100) === 10_000 ? 'text-muted-foreground' : 'text-destructive'}>Parts total: {Math.round(partsTotal * 100) / 100}%</p>
            {items.length > 0 && <Button size="sm" variant="outline" onClick={() => setItems((list) => spread(list))}>Spread by MRP</Button>}
          </div>
          {items.map((item) => {
            const supply = supplyOf(item.bookSupplyId)
            const part = Math.round(pricePaise * (Number(item.part) || 0) / 100)
            const store = Math.round(part * (Number(item.share) || 0) / 100)
            return <p className="text-muted-foreground" key={item.bookSupplyId}>{titleOf(supply)}: {money(part)} · OnlyCartoons {money(store)} · {supplierOf(supply)} {money(part - store)}</p>
          })}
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
            <p className="text-sm text-muted-foreground">{pack.items.map((item) => `${titleOf(supplyOf(item.bookSupplyId))} · ${percent(item.packShareBps)}% · OnlyCartoons ${percent(item.storeShareBps)}%`).join(' | ')}</p>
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
