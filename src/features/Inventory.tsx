import { cn } from '../lib/utils'
import { useCameBack, useSessionState } from '../lib/useSessionState'
import { defaultFair, rememberFair } from '../domain/currentFair'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { repository } from '../db/localRepository'
import { InventoryService } from '../services/transactions'
import type { EntityEnvelope } from '../types/domain'
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react'
import AlphabetFilter from '../components/AlphabetFilter'
import DeleteButton from '../components/DeleteButton'
import Field, { FormGrid } from '../components/Field'
import PageHeader from '../components/PageHeader'
import RowMenu from '../components/RowMenu'
import SearchBox, { FilterBar } from '../components/SearchBox'
import Tabs from '../components/Tabs'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table'
import Toast from '../components/Toast'
import { matchesSearch } from '../domain/search'
import { describeDifference } from '../domain/stockCount'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'
import { activeCatalog } from '../domain/catalog'
import { todayLocal } from '../domain/dates'
import { supplyPriceAtDate } from '../domain/pricing'
import { useAppStore } from '../stores/appStore'
import StockTab from './inventory/StockTab'

type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>
type Book = Extract<EntityEnvelope, { type: 'Book' }>
type InventoryReceipt = Extract<EntityEnvelope, { type: 'InventoryReceipt' }>
type InventoryMovement = Extract<EntityEnvelope, { type: 'InventoryMovement' }>
type AuditLog = Extract<EntityEnvelope, { type: 'AuditLog' }>

function snapshotNumber(snapshot: unknown, key: string): number | undefined {
  if (typeof snapshot !== 'object' || snapshot === null || !(key in snapshot)) return undefined
  const value = snapshot[key as keyof typeof snapshot]
  return typeof value === 'number' ? value : undefined
}

type Fair = Extract<EntityEnvelope, { type: 'Fair' }>
type Partner = Extract<EntityEnvelope, { type: 'Partner' }>

/** Everything Inventory shows, read type by type (never the whole database). */
async function loadInventory(fairId: string) {
  const [fairs, partners, books, supplies, receipts, movements, audits, stock] = await Promise.all([
    repository.getAll('Fair') as Promise<Fair[]>,
    repository.getAll('Partner') as Promise<Partner[]>,
    repository.getAll('Book') as Promise<Book[]>,
    repository.getAll('BookSupply') as Promise<BookSupply[]>,
    repository.getAll('InventoryReceipt') as Promise<InventoryReceipt[]>,
    repository.getAll('InventoryMovement') as Promise<InventoryMovement[]>,
    repository.getAll('AuditLog') as Promise<AuditLog[]>,
    new InventoryService(repository).availableStock(fairId || undefined),
  ])
  // Names in postings use every record; the receive and count lists only offer active ones.
  const visible = activeCatalog({ partners, books, supplies })
  return {
    fairs, partners, books, supplies, receipts, movements, audits, stock,
    creators: visible.partners.filter((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'),
    publishers: visible.partners.filter((partner) => partner.partnerType === 'publisher' || partner.partnerType === 'mixed'),
    activeBookIds: new Set(visible.books.map((book) => book.id)),
    activeSupplyIds: new Set(visible.supplies.map((supply) => supply.id)),
  }
}

type InventoryData = Awaited<ReturnType<typeof loadInventory>>
const EMPTY: InventoryData = {
  fairs: [], partners: [], books: [], supplies: [], receipts: [], movements: [], audits: [], stock: {},
  creators: [], publishers: [], activeBookIds: new Set(), activeSupplyIds: new Set(),
}

export default function Inventory() {
  const tab = useAppStore((state) => state.inventoryTab)
  const setTab = useAppStore((state) => state.openInventory)
  // Back from a book's page keeps the fair that was chosen.
  const [savedFair, setFairId] = useSessionState<string | null>('inventory.fair', null, useCameBack())
  const fairChoice = savedFair ?? undefined
  const [data, setData] = useState<InventoryData>(EMPTY)
  const { fairs, partners, books, supplies, receipts, movements, audits, stock, creators, publishers, activeBookIds, activeSupplyIds } = data
  // Opens on the remembered or newest open fair until another is picked.
  const fairId = fairChoice ?? defaultFair(fairs)
  const [date, setDate] = useState(todayLocal)
  const [receiveQuantities, setReceiveQuantities] = useState<Record<string, string>>({})
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const [expandedCreator, setExpandedCreator] = useState('')
  const [partnerLetter, setPartnerLetter] = useState('')
  // Opened from a partner's page: start on that partner's books (the search box shows their name, with ✕ to clear).
  const [search, setSearch] = useState(() => useAppStore.getState().partnerFocus?.name ?? '')
  const clearPartnerFocus = useAppStore((state) => state.clearPartnerFocus)
  useEffect(() => { clearPartnerFocus() }, [clearPartnerFocus])
  const [postingLetter, setPostingLetter] = useState('')
  const [editingReceiptId, setEditingReceiptId] = useState('')
  const [receiptEditDate, setReceiptEditDate] = useState('')
  const [receiptEditNotes, setReceiptEditNotes] = useState('')
  const [receiptEditReason, setReceiptEditReason] = useState('')
  const [receiptEditQuantities, setReceiptEditQuantities] = useState<Record<string, string>>({})
  const [editingCountId, setEditingCountId] = useState('')
  const [countEditQuantity, setCountEditQuantity] = useState('')
  const [countEditDate, setCountEditDate] = useState('')
  const [countEditReason, setCountEditReason] = useState('')

  async function refresh() {
    setData(await loadInventory(fairId))
  }

  useEffect(() => {
    let cancelled = false
    void loadInventory(fairId).then((loaded) => { if (!cancelled) setData(loaded) })
    return () => { cancelled = true }
  }, [fairId])

  function wholeNumber(text: string) {
    const value = Number(text)
    return text.trim() !== '' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
  }

  async function receive() {
    setError(''); setMessage('')
    if (!fairId) return setError('Select a fair')
    const entries = Object.entries(receiveQuantities).filter(([, text]) => text.trim() !== '')
    if (entries.some(([, text]) => wholeNumber(text) === undefined)) return setError('Quantities must be whole numbers of 0 or more')
    const lines = entries.map(([bookSupplyId, text]) => ({ bookSupplyId, quantity: wholeNumber(text)! })).filter((line) => line.quantity > 0)
    try {
      await new InventoryService(repository).receive(fairId, date, lines)
      const total = lines.reduce((sum, line) => sum + line.quantity, 0)
      setReceiveQuantities({}); setMessage(`Stock receipt saved: ${total} ${total === 1 ? 'copy' : 'copies'}.`)
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Receipt could not be saved') }
  }

  async function postWholeCount() {
    setError(''); setMessage('')
    if (!fairId) return setError('Select a fair')
    const entries = Object.entries(counts)
    if (entries.some(([, text]) => wholeNumber(text) === undefined)) return setError('Each count must be a whole number of 0 or more')
    try {
      const posted = await new InventoryService(repository).postCount(
        fairId, entries.map(([bookSupplyId, text]) => ({ bookSupplyId, countedQuantity: wholeNumber(text)! })), reason, date,
      )
      setCounts({})
      setMessage(posted === 0 ? 'Every count matches the calculated stock, so nothing was posted.' : `${posted} ${posted === 1 ? 'count' : 'counts'} posted.`)
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Stock count could not be saved') }
  }

  function chooseFair(nextFairId: string) {
    // Typed quantities and counts belong to the fair they were entered for.
    rememberFair(nextFairId); setFairId(nextFairId); setReceiveQuantities({}); setCounts({})
  }

  // The edit form offers the lines already on the receipt plus the partner's active lines.
  const receiptEditSupplies = (receipt: InventoryReceipt) => {
    const onReceipt = new Set(movements.filter((movement) => movement.sourceType === 'InventoryReceipt' && movement.sourceId === receipt.id).map((movement) => movement.bookSupplyId))
    return sortByName(
      suppliesForPartner(receipt.partnerId).filter((supply) => onReceipt.has(supply.id) || activeSupplyIds.has(supply.id)),
      (supply) => `${bookForSupply(supply.id)?.title ?? ''} ${String(lineNumber(supply)?.index ?? 0).padStart(3, '0')}`,
    )
  }

  function startReceiptEdit(receipt: InventoryReceipt) {
    const receiptMovements = movements.filter((movement) => movement.sourceType === 'InventoryReceipt' && movement.sourceId === receipt.id)
    setEditingReceiptId(receipt.id)
    setReceiptEditDate(receipt.businessDate)
    setReceiptEditNotes(receipt.notes)
    setReceiptEditReason('')
    setReceiptEditQuantities(Object.fromEntries(receiptMovements.map((movement) => [movement.bookSupplyId, String(movement.quantityDelta)])))
  }

  async function saveReceiptEdit() {
    setError(''); setMessage('')
    const receipt = receipts.find((item) => item.id === editingReceiptId)
    if (!receipt) return setError('Receipt not found')
    const lines = receiptEditSupplies(receipt).map((supply) => ({
      bookSupplyId: supply.id, quantity: Number(receiptEditQuantities[supply.id] ?? 0),
    }))
    try {
      await new InventoryService(repository).editReceipt(receipt.id, receiptEditDate, lines, receiptEditNotes, receiptEditReason)
      setEditingReceiptId('')
      setMessage('Receipt updated.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Receipt could not be updated') }
  }

  function baseCountAudit(movement: InventoryMovement) {
    return audits.find((audit) => audit.id === `stock-count-audit:${movement.sourceId}`)
      ?? audits.find((audit) => audit.entityType === 'BookSupply' && audit.entityId === movement.bookSupplyId
        && audit.operation === 'stock-adjustment' && audit.createdAt === movement.updatedAt)
  }

  function latestCountEditAudit(movement: InventoryMovement) {
    return audits.filter((audit) => audit.entityType === 'InventoryMovement' && audit.entityId === movement.id && audit.operation === 'stock-count-edited')
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]
  }

  function startCountEdit(movement: InventoryMovement) {
    const latestAudit = latestCountEditAudit(movement)
    const originalAudit = baseCountAudit(movement)
    const quantity = snapshotNumber(latestAudit?.afterSnapshot, 'countedQuantity')
      ?? snapshotNumber(originalAudit?.afterSnapshot, 'quantity')
    if (quantity === undefined) return setError('The original stock count could not be found')
    setEditingCountId(movement.id)
    setCountEditQuantity(String(quantity))
    setCountEditDate(movement.businessDate)
    setCountEditReason('')
  }

  async function saveCountEdit() {
    setError(''); setMessage('')
    try {
      await new InventoryService(repository).editStockCount(editingCountId, Number(countEditQuantity), countEditDate, countEditReason)
      setEditingCountId('')
      setMessage('Stock count updated.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Stock count could not be updated') }
  }

  const activeSupplies = supplies.filter((supply) => activeSupplyIds.has(supply.id))
  const publisherSupply = (supply: BookSupply) => {
    const partner = partners.find((item) => item.id === supply.settlementPartnerId)
    return partner?.partnerType === 'publisher' || partner?.partnerType === 'mixed'
  }
  const supplierFor = (supply: BookSupply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? ''
  const suppliesForPartner = (partnerId: string) => supplies.filter((supply) => supply.settlementPartnerId === partnerId)
  const bookForSupply = (supplyId: string) => {
    const supply = supplies.find((item) => item.id === supplyId)
    return books.find((book) => book.id === supply?.bookId)
  }
  const supplierForSupplyId = (supplyId: string) => {
    const supply = supplies.find((item) => item.id === supplyId)
    return supply ? supplierFor(supply) : ''
  }
  // A book can have more than one price line with the same supplier (left over from before prices were dated).
  // Number them by their first price date so every row and field says which line it is.
  const lineNumber = (supply: BookSupply) => {
    const firstDate = (item: BookSupply) => item.priceHistory?.length
      ? [...item.priceHistory].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))[0].effectiveDate
      : item.effectiveDate
    const siblings = supplies.filter((item) => item.bookId === supply.bookId && item.settlementPartnerId === supply.settlementPartnerId)
      .sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || a.id.localeCompare(b.id))
    return siblings.length > 1 ? { index: siblings.findIndex((item) => item.id === supply.id) + 1, of: siblings.length } : undefined
  }
  const lineDescription = (supply: BookSupply, onDate: string) => {
    const line = lineNumber(supply)
    return [`MRP ₹${(supplyPriceAtDate(supply, onDate).mrpPaise / 100).toFixed(2)}`, line && `price line ${line.index} of ${line.of}`].filter(Boolean)
  }
  const copies = (count: number) => `${count} ${count === 1 ? 'copy' : 'copies'}`
  const receiptSummary = (receiptMovements: InventoryMovement[]) => {
    const total = receiptMovements.reduce((sum, movement) => sum + movement.quantityDelta, 0)
    return `${receiptMovements.length} ${receiptMovements.length === 1 ? 'line' : 'lines'} · ${copies(total)}`
  }
  const duplicateTitles = (lines: BookSupply[]) => {
    const titles = lines.map((supply) => bookForSupply(supply.id)?.title ?? '')
    return [...new Set(titles.filter((title, index) => title && titles.indexOf(title) !== index))]
  }
  const countLineLabel = (movement: InventoryMovement) => {
    const supply = supplies.find((item) => item.id === movement.bookSupplyId)
    return [supplierForSupplyId(movement.bookSupplyId), ...(supply ? lineDescription(supply, movement.businessDate) : [])].filter(Boolean).join(' · ')
  }
  const partnerName = (partnerId: string) => partners.find((partner) => partner.id === partnerId)?.name ?? ''
  const creatorName = (book: Book) => partnerName(book.creatorPartnerId)

  // Receive and Count list creators (their own supplies) then publishers (supplies they settle), filtered by one
  // letter bar (partner name) and the search box (book, creator or supplier). Searching opens every matching card.
  const searching = search.trim() !== ''
  const groupFor = (key: string, partner: Extract<EntityEnvelope, { type: 'Partner' }>, kind: 'creator' | 'publisher', candidates: BookSupply[]) => {
    const entries = sortByName(books.filter((book) => activeBookIds.has(book.id)), (book) => book.title).map((book) => ({
      book,
      supplies: candidates.filter((supply) => supply.bookId === book.id
        && matchesSearch(search, book.title, creatorName(book), supplierFor(supply))),
    })).filter((entry) => entry.supplies.length > 0)
    return { key, partner, kind, entries }
  }
  const stockGroups = [
    ...sortByName(creators, (creator) => creator.name).map((creator) => groupFor(creator.id, creator, 'creator',
      activeSupplies.filter((supply) => !publisherSupply(supply) && books.find((book) => book.id === supply.bookId)?.creatorPartnerId === creator.id))),
    ...sortByName(publishers, (publisher) => publisher.name).map((publisher) => groupFor(`publisher:${publisher.id}`, publisher, 'publisher',
      activeSupplies.filter((supply) => supply.settlementPartnerId === publisher.id))),
  ].filter((group) => group.entries.length > 0 && matchesAlphabetFilter(group.partner.name, partnerLetter))
  const hasPartners = creators.length > 0 || publishers.length > 0

  const renderGroups = (row: (book: Book, supply: BookSupply) => ReactNode, closedLabel: string) => <>
    {stockGroups.map((group) => {
      const open = searching || expandedCreator === group.key
      const groupSupplies = group.entries.flatMap((entry) => entry.supplies)
      return <Card key={group.key} className="gap-0 overflow-hidden p-0">
        <button type="button" className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left hover:bg-accent/50" aria-expanded={open}
          onClick={() => setExpandedCreator(expandedCreator === group.key ? '' : group.key)}>
          <span className="grid gap-0.5">
            <strong className="text-base font-semibold">{group.partner.name}</strong>
            <small className="text-sm text-muted-foreground">{group.kind === 'publisher' ? 'Publisher · ' : ''}{group.entries.length} books · {groupSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} in stock</small>
          </span>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">{open ? 'Hide books' : closedLabel}{open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}</span>
        </button>
        {open && <div className="grid divide-y border-t">{group.entries.map((entry) => <div className="grid gap-2 px-5 py-3" key={entry.book.id}>
          <strong className="text-sm font-medium">{entry.book.title}</strong>
          {entry.supplies.map((supply) => row(entry.book, supply))}
        </div>)}</div>}
      </Card>
    })}
    {hasPartners && stockGroups.length === 0 && <p className="text-sm text-muted-foreground">No books match this search.</p>}
  </>

  const visibleReceipts = sortByName(receipts.filter((receipt) => receipt.fairId === fairId && receipt.status === 'posted'), (receipt) => partnerName(receipt.partnerId))
    .filter((receipt) => matchesAlphabetFilter(partnerName(receipt.partnerId), postingLetter))
  const visibleCountMovements = sortByName(
    movements.filter((movement) => movement.fairId === fairId && movement.sourceType === 'StockCount' && movement.movementType === 'adjustment'),
    (movement) => bookForSupply(movement.bookSupplyId)?.title ?? '',
  ).filter((movement) => matchesAlphabetFilter(bookForSupply(movement.bookSupplyId)?.title ?? '', postingLetter))
  const receiveTotal = Object.values(receiveQuantities).reduce((sum, text) => sum + (wholeNumber(text) ?? 0), 0)
  const changeQuantity = (supplyId: string, delta: number) => setReceiveQuantities((current) => {
    const text = current[supplyId] ?? ''
    const value = text.trim() === '' ? 0 : wholeNumber(text)
    if (value === undefined) return current // leave an invalid typed value for the user to correct
    return { ...current, [supplyId]: String(Math.max(0, value + delta)) }
  })
  // Price lines of one book can differ only by price, so each row shows the MRP in effect on the chosen date.
  const priceLabel = (supply: BookSupply) => lineDescription(supply, date).join(' · ')
  const receiptRow = (book: Book, supply: BookSupply) => <div className="tap-quantity flex flex-wrap items-center justify-between gap-2" key={supply.id}>
    <span className="text-sm text-muted-foreground">{supplierFor(supply)} · {priceLabel(supply)} · stock {stock[supply.id] ?? 0}</span>
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" aria-label={`Remove one ${book.title}`} onClick={() => changeQuantity(supply.id, -1)}><Minus /></Button>
      <Input className="w-20 text-center" type="number" inputMode="numeric" min="0" step="1" placeholder="0"
        aria-label={`Quantity received of ${book.title} from ${supplierFor(supply)}`}
        value={receiveQuantities[supply.id] ?? ''}
        onChange={(event) => setReceiveQuantities((current) => ({ ...current, [supply.id]: event.target.value }))} />
      <Button type="button" variant="outline" size="icon" aria-label={`Add one ${book.title}`} onClick={() => changeQuantity(supply.id, 1)}><Plus /></Button>
    </div>
  </div>
  const enteredCounts = Object.keys(counts).length
  const countRow = (book: Book, supply: BookSupply) => {
    const expected = stock[supply.id] ?? 0
    const entered = counts[supply.id]
    const counted = entered === undefined ? undefined : wholeNumber(entered)
    return <div className="flex flex-wrap items-center justify-between gap-2" key={supply.id}>
      <span className="text-sm text-muted-foreground">{supplierFor(supply)} · {priceLabel(supply)} · expected {expected}</span>
      <div className="flex items-center gap-2">
        {entered !== undefined && <Badge variant={counted === undefined ? 'destructive' : counted === expected ? 'success' : 'warning'}>
          {counted === undefined ? 'Enter a whole number' : describeDifference(counted, expected)}
        </Badge>}
        <Input className="w-20 text-center" type="number" min="0" step="1" inputMode="numeric"
          aria-label={`Counted ${book.title} from ${supplierFor(supply)}`}
          value={entered ?? String(expected)}
          onChange={(event) => setCounts((current) => ({ ...current, [supply.id]: event.target.value }))} />
      </div>
    </div>
  }

  const fairField = <Field label="Fair">
    <select value={fairId} onChange={(event) => chooseFair(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select>
  </Field>
  // The save button floats above the list only once something is entered; before that it sits quietly at the end.
  const saveBar = (children: ReactNode, floating: boolean) => <div className={cn('flex flex-wrap items-center justify-end gap-3 no-print',
    floating && 'sticky bottom-20 z-20 mt-2 rounded-xl border bg-card p-3 shadow-lg side:bottom-4')}>{children}</div>

  return <>
    <PageHeader title="Inventory" />
    <div className="mb-6"><Tabs label="Inventory section" value={tab} onChange={setTab}
      tabs={[['stock', 'Stock'], ['receive', 'Receive books'], ['count', 'Stock count'], ['postings', 'Postings']]} /></div>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {tab === 'stock' ? (
      <StockTab fairId={fairId} fairField={fairField} books={books} supplies={supplies} partners={partners} movements={movements} priceLabel={priceLabel} />
    ) : tab === 'receive' ? (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader><CardTitle>Receive books</CardTitle></CardHeader>
          <FormGrid>
            {fairField}
            <Field label="Receipt date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
          </FormGrid>
        </Card>
        <div className="grid gap-3">
          <FilterBar>
            <SearchBox value={search} onChange={setSearch} />
            <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
          </FilterBar>
          {renderGroups(receiptRow, 'Show books')}
        </div>
        {saveBar(<Button disabled={receiveTotal === 0} onClick={() => void receive()}>{receiveTotal ? `Save received books (${receiveTotal})` : 'Save received books'}</Button>, receiveTotal > 0)}
      </div>
    ) : tab === 'count' ? (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader><CardTitle>Post a physical count</CardTitle></CardHeader>
          <FormGrid>
            {fairField}
            <Field label="Count date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
            <Field label="Reason for stock counts" className="sm:col-span-2"><input required value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          </FormGrid>
        </Card>
        <div className="grid gap-3">
          <FilterBar>
            <SearchBox value={search} onChange={setSearch} />
            <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
          </FilterBar>
          {renderGroups(countRow, 'Count stock')}
        </div>
        {saveBar(<>
          {!reason.trim() && enteredCounts > 0 && <p className="text-sm text-destructive">Enter a reason before posting the count.</p>}
          <Button disabled={!reason.trim() || enteredCounts === 0} onClick={() => void postWholeCount()}>
            {enteredCounts ? `Post count (${enteredCounts} entered)` : 'Post count'}
          </Button>
        </>, enteredCounts > 0)}
      </div>
    ) : (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Card>
          <CardHeader><CardTitle>Edit inventory postings</CardTitle></CardHeader>
          <FormGrid>{fairField}</FormGrid>
        </Card>
        <FilterBar><AlphabetFilter label="Posting first letter" value={postingLetter} onChange={setPostingLetter} /></FilterBar>
        <Card>
          <CardHeader><CardTitle>Received stock</CardTitle></CardHeader>
          {visibleReceipts.length > 0 && <Table>
            <TableHeader><TableRow><TableHead>Partner</TableHead><TableHead>Date</TableHead><TableHead>Books</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>{visibleReceipts.map((receipt) => {
              const receiptMovements = movements.filter((movement) => movement.sourceType === 'InventoryReceipt' && movement.sourceId === receipt.id)
              const receiptAudits = audits.filter((audit) => audit.entityType === 'InventoryReceipt' && audit.entityId === receipt.id && audit.operation === 'inventory-receipt-edited')
                .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
              if (editingReceiptId === receipt.id) return <TableRow key={receipt.id} className="hover:bg-transparent"><TableCell colSpan={4} className="py-4">
                <div className="grid gap-4">
                  <p className="text-sm"><strong>{partnerName(receipt.partnerId)}</strong> <span className="text-muted-foreground">· {receipt.businessDate} · {receiptSummary(receiptMovements)}</span></p>
                  <FormGrid>
                    <Field label="Receipt date"><input type="date" value={receiptEditDate} onChange={(event) => setReceiptEditDate(event.target.value)} /></Field>
                    <Field label="Notes"><input value={receiptEditNotes} onChange={(event) => setReceiptEditNotes(event.target.value)} /></Field>
                  </FormGrid>
                  <section className="grid gap-2" aria-label="Copies received">
                    <h3 className="text-sm font-medium">Copies received</h3>
                    {receiptEditSupplies(receipt).map((supply) => {
                      const title = bookForSupply(supply.id)?.title ?? 'Unknown book'
                      const details = lineDescription(supply, receiptEditDate || receipt.businessDate)
                      return <div key={supply.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
                        <div className="grid min-w-0">
                          <span className="font-medium">{title}</span>
                          <span className="text-sm text-muted-foreground">{details.join(' · ')}{!activeSupplyIds.has(supply.id) && ' · inactive'}</span>
                        </div>
                        <Input className="w-24 text-center" type="number" inputMode="numeric" min="0" step="1" value={receiptEditQuantities[supply.id] ?? '0'}
                          aria-label={`Copies of ${title}, ${details.join(', ')}`}
                          onChange={(event) => setReceiptEditQuantities((current) => ({ ...current, [supply.id]: event.target.value }))} />
                      </div>
                    })}
                    {duplicateTitles(receiptEditSupplies(receipt)).map((title) => <p key={title} className="text-sm text-muted-foreground">
                      {title} has {receiptEditSupplies(receipt).filter((supply) => bookForSupply(supply.id)?.title === title).length} price lines. Merge them in Partners → Prices so its stock and sales stay on one line.
                    </p>)}
                  </section>
                  <FormGrid>
                    <Field label="Reason for correction" className="sm:col-span-2"><input value={receiptEditReason} onChange={(event) => setReceiptEditReason(event.target.value)} /></Field>
                  </FormGrid>
                  <CardFooter>
                    <Button variant="outline" onClick={() => setEditingReceiptId('')}>Cancel</Button>
                    <Button disabled={!receiptEditReason.trim()} onClick={saveReceiptEdit}>Save changes</Button>
                  </CardFooter>
                </div>
              </TableCell></TableRow>
              return <TableRow key={receipt.id}>
                <TableCell className="font-medium">{partnerName(receipt.partnerId)}</TableCell>
                <TableCell className="whitespace-nowrap">{receipt.businessDate}</TableCell>
                <TableCell><div className="grid gap-0.5 text-sm">
                  <span className="text-muted-foreground">{receiptSummary(receiptMovements)}</span>
                  {receiptMovements.map((movement) => {
                    const supply = supplies.find((item) => item.id === movement.bookSupplyId)
                    return <p key={movement.id}>{[bookForSupply(movement.bookSupplyId)?.title ?? 'Unknown book', ...(supply ? lineDescription(supply, receipt.businessDate) : []), copies(movement.quantityDelta)].join(' · ')}</p>
                  })}
                  {receipt.notes && <small className="text-muted-foreground">{receipt.notes}</small>}
                  {receiptAudits.map((audit) => <p className="text-muted-foreground" key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}
                </div></TableCell>
                <TableCell><div className="flex items-center justify-end gap-1">
                  <Button size="sm" variant="outline" onClick={() => startReceiptEdit(receipt)}>Edit receipt</Button>
                  <RowMenu label={`receipt from ${partnerName(receipt.partnerId)} on ${receipt.businessDate}`}>
                    <DeleteButton as="menu" type="InventoryReceipt" id={receipt.id} name={`receipt from ${partnerName(receipt.partnerId)} on ${receipt.businessDate}`} onError={setError}
                      onDone={(done) => { if (editingReceiptId === receipt.id) setEditingReceiptId(''); setMessage(done); void refresh() }} />
                  </RowMenu>
                </div></TableCell>
              </TableRow>
            })}</TableBody>
          </Table>}
          {!visibleReceipts.length && <p className="text-sm text-muted-foreground">No received-stock postings for this fair and letter.</p>}
        </Card>
        <Card>
          <CardHeader><CardTitle>Physical count adjustments</CardTitle></CardHeader>
          {visibleCountMovements.length > 0 && <Table>
            <TableHeader><TableRow><TableHead>Book</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Count</TableHead><TableHead>History</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>{visibleCountMovements.map((movement) => {
              const book = bookForSupply(movement.bookSupplyId)
              const baseAudit = baseCountAudit(movement)
              const latestEdit = latestCountEditAudit(movement)
              const countAudits = audits.filter((audit) => audit.entityType === 'InventoryMovement' && audit.entityId === movement.id && audit.operation === 'stock-count-edited')
                .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
              const currentCount = snapshotNumber(latestEdit?.afterSnapshot, 'countedQuantity')
                ?? snapshotNumber(baseAudit?.afterSnapshot, 'quantity')
              if (editingCountId === movement.id) return <TableRow key={movement.id} className="hover:bg-transparent"><TableCell colSpan={5} className="py-4">
                <div className="grid gap-4">
                  <p className="text-sm"><strong>{book?.title ?? 'Unknown book'}</strong> <span className="text-muted-foreground">· {countLineLabel(movement)} · {movement.businessDate} · count {currentCount ?? 'unknown'}</span></p>
                  <FormGrid>
                    <Field label="Count date"><input type="date" value={countEditDate} onChange={(event) => setCountEditDate(event.target.value)} /></Field>
                    <Field label="Counted quantity"><input type="number" min="0" step="1" value={countEditQuantity} onChange={(event) => setCountEditQuantity(event.target.value)} /></Field>
                    <Field label="Reason for correction" className="sm:col-span-2"><input value={countEditReason} onChange={(event) => setCountEditReason(event.target.value)} /></Field>
                  </FormGrid>
                  <CardFooter>
                    <Button variant="outline" onClick={() => setEditingCountId('')}>Cancel</Button>
                    <Button disabled={!countEditReason.trim() || !countEditQuantity.trim()} onClick={saveCountEdit}>Save changes</Button>
                  </CardFooter>
                </div>
              </TableCell></TableRow>
              return <TableRow key={movement.id}>
                <TableCell><div className="grid"><span className="font-medium">{book?.title ?? 'Unknown book'}</span><span className="text-sm text-muted-foreground">{countLineLabel(movement)}</span></div></TableCell>
                <TableCell className="whitespace-nowrap">{movement.businessDate}</TableCell>
                <TableCell className="text-right tabular-nums">count {currentCount ?? 'unknown'}</TableCell>
                <TableCell><div className="grid gap-0.5 text-sm text-muted-foreground">
                  <p>Original count · {baseAudit?.reason ?? movement.reason}</p>
                  {countAudits.map((audit) => <p key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}
                </div></TableCell>
                <TableCell><div className="flex items-center justify-end gap-1">
                  <Button size="sm" variant="outline" disabled={currentCount === undefined} onClick={() => startCountEdit(movement)}>Edit count</Button>
                  <RowMenu label={`stock count of ${book?.title ?? 'book'} on ${movement.businessDate}`}>
                    <DeleteButton as="menu" type="StockCount" id={movement.id} name={`stock count of ${book?.title ?? 'book'} on ${movement.businessDate}`} onError={setError}
                      onDone={(done) => { setMessage(done); void refresh() }} />
                  </RowMenu>
                </div></TableCell>
              </TableRow>
            })}</TableBody>
          </Table>}
          {!visibleCountMovements.length && <p className="text-sm text-muted-foreground">No physical count postings for this fair and letter.</p>}
        </Card>
      </div>
    )}
  </>
}
