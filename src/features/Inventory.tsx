import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { repository } from '../db/localRepository'
import { InventoryService } from '../services/transactions'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import DeleteButton from '../components/DeleteButton'
import SearchBox from '../components/SearchBox'
import Toast from '../components/Toast'
import { matchesSearch } from '../domain/search'
import { describeDifference } from '../domain/stockCount'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'
import { activeCatalog } from '../domain/catalog'
import { todayLocal } from '../domain/dates'
import { supplyPriceAtDate } from '../domain/pricing'
import { useAppStore } from '../stores/appStore'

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
  const [fairId, setFairId] = useState('')
  const [data, setData] = useState<InventoryData>(EMPTY)
  const { fairs, partners, books, supplies, receipts, movements, audits, stock, creators, publishers, activeBookIds, activeSupplyIds } = data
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
  const [search, setSearch] = useState('')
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
    setFairId(nextFairId); setReceiveQuantities({}); setCounts({})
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
    const lines = suppliesForPartner(receipt.partnerId).map((supply) => ({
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
      return <section className="creator-card" key={group.key}>
        <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(expandedCreator === group.key ? '' : group.key)}>
          <span><strong>{group.partner.name}</strong><small>{group.kind === 'publisher' ? 'Publisher · ' : ''}{group.entries.length} books · {groupSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} in stock</small></span>
          <span>{open ? 'Hide books' : closedLabel}</span>
        </button>
        {open && <div className="creator-card-body">{group.entries.map((entry) => <div className="creator-book" key={entry.book.id}>
          <strong>{entry.book.title}</strong>
          {entry.supplies.map((supply) => row(entry.book, supply))}
        </div>)}</div>}
      </section>
    })}
    {hasPartners && stockGroups.length === 0 && <p>No books match this search.</p>}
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
  const priceLabel = (supply: BookSupply) => `MRP ₹${(supplyPriceAtDate(supply, date).mrpPaise / 100).toFixed(2)}`
  const receiptRow = (book: Book, supply: BookSupply) => <div className="tap-quantity" key={supply.id}>
    <span>{supplierFor(supply)} · {priceLabel(supply)} · stock {stock[supply.id] ?? 0}</span>
    <button className="quantity-button" aria-label={`Remove one ${book.title}`} onClick={() => changeQuantity(supply.id, -1)}>−</button>
    <input className="quantity-input" type="number" inputMode="numeric" min="0" step="1" placeholder="0"
      aria-label={`Quantity received of ${book.title} from ${supplierFor(supply)}`}
      value={receiveQuantities[supply.id] ?? ''}
      onChange={(event) => setReceiveQuantities((current) => ({ ...current, [supply.id]: event.target.value }))} />
    <button className="quantity-button" aria-label={`Add one ${book.title}`} onClick={() => changeQuantity(supply.id, 1)}>+</button>
  </div>
  const enteredCounts = Object.keys(counts).length
  const countRow = (book: Book, supply: BookSupply) => {
    const expected = stock[supply.id] ?? 0
    const entered = counts[supply.id]
    const counted = entered === undefined ? undefined : wholeNumber(entered)
    return <div className="count-book" key={supply.id}>
      <div><strong>{book.title}</strong><small>{supplierFor(supply)} · {priceLabel(supply)} · expected {expected}</small></div>
      <input className="quantity-input" type="number" min="0" step="1" inputMode="numeric"
        aria-label={`Counted ${book.title} from ${supplierFor(supply)}`}
        value={entered ?? String(expected)}
        onChange={(event) => setCounts((current) => ({ ...current, [supply.id]: event.target.value }))} />
      <span className={counted === undefined ? 'count-difference' : counted === expected ? 'count-difference success' : 'count-difference error'}>
        {entered === undefined ? '' : counted === undefined ? 'Enter a whole number' : describeDifference(counted, expected)}
      </span>
    </div>
  }

  return <>
    <header className="page-header"><h1>Inventory</h1></header>
    <div className="segmented">
      <button className={tab === 'receive' ? 'active' : ''} onClick={() => setTab('receive')}>Receive books</button>
      <button className={tab === 'count' ? 'active' : ''} onClick={() => setTab('count')}>Stock count</button>
      <button className={tab === 'postings' ? 'active' : ''} onClick={() => setTab('postings')}>Postings</button>
    </div>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {tab === 'receive' ? (
      <section className="panel">
        <h2>Receive books</h2>
        <label>Fair<select value={fairId} onChange={(event) => chooseFair(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Receipt date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <SearchBox value={search} onChange={setSearch} />
        <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
        {renderGroups(receiptRow, 'Show books')}
        <button className="primary wide-action" disabled={receiveTotal === 0} onClick={() => void receive()}>{receiveTotal ? `Save received books (${receiveTotal})` : 'Save received books'}</button>
      </section>
    ) : tab === 'count' ? (
      <section className="panel">
        <h2>Post a physical count</h2>
        <label>Fair<select value={fairId} onChange={(event) => chooseFair(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Count date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>Reason for stock counts<input required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <SearchBox value={search} onChange={setSearch} />
        <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
        {renderGroups(countRow, 'Count stock')}
        <button className="primary wide-action" disabled={!reason.trim() || enteredCounts === 0} onClick={() => void postWholeCount()}>
          {enteredCounts ? `Post count (${enteredCounts} entered)` : 'Post count'}
        </button>
        {!reason.trim() && enteredCounts > 0 && <p className="error">Enter a reason before posting the count.</p>}
      </section>
    ) : (
      <section className="panel">
        <h2>Edit inventory postings</h2>
        <label>Fair<select value={fairId} onChange={(event) => chooseFair(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <AlphabetFilter label="Posting first letter" value={postingLetter} onChange={setPostingLetter} />
        <h3>Received stock</h3>
        {visibleReceipts.map((receipt) => {
          const receiptMovements = movements.filter((movement) => movement.sourceType === 'InventoryReceipt' && movement.sourceId === receipt.id)
          const receiptAudits = audits.filter((audit) => audit.entityType === 'InventoryReceipt' && audit.entityId === receipt.id && audit.operation === 'inventory-receipt-edited')
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          const isEditing = editingReceiptId === receipt.id
          return <section className="creator-card" key={receipt.id}>
            <div className="creator-card-header static">
              <span><strong>{partnerName(receipt.partnerId)}</strong><small>{receipt.businessDate} · {receiptMovements.length} supply lines</small></span>
              {!isEditing && <button className="secondary" onClick={() => startReceiptEdit(receipt)}>Edit receipt</button>}
              {!isEditing && <DeleteButton type="InventoryReceipt" id={receipt.id} name={`receipt from ${partnerName(receipt.partnerId)} on ${receipt.businessDate}`} onError={setError}
                onDone={(done) => { if (editingReceiptId === receipt.id) setEditingReceiptId(''); setMessage(done); void refresh() }} />}
            </div>
            {isEditing ? <div className="creator-card-body">
              <label>Receipt date<input type="date" value={receiptEditDate} onChange={(event) => setReceiptEditDate(event.target.value)} /></label>
              <label>Notes<input value={receiptEditNotes} onChange={(event) => setReceiptEditNotes(event.target.value)} /></label>
              {sortByName(suppliesForPartner(receipt.partnerId), (supply) => bookForSupply(supply.id)?.title ?? '').map((supply) => (
                <label key={supply.id}>{bookForSupply(supply.id)?.title ?? 'Unknown book'} quantity
                  <input type="number" min="0" step="1" value={receiptEditQuantities[supply.id] ?? '0'}
                    onChange={(event) => setReceiptEditQuantities((current) => ({ ...current, [supply.id]: event.target.value }))} />
                </label>
              ))}
              <label>Reason for correction<input value={receiptEditReason} onChange={(event) => setReceiptEditReason(event.target.value)} /></label>
              <div className="actions">
                <button className="primary" disabled={!receiptEditReason.trim()} onClick={saveReceiptEdit}>Save changes</button>
                <button className="secondary" onClick={() => setEditingReceiptId('')}>Cancel</button>
              </div>
            </div> : <div className="creator-card-body">
              {receiptMovements.map((movement) => (
                <p key={movement.id}>{bookForSupply(movement.bookSupplyId)?.title ?? 'Unknown book'} · {movement.quantityDelta}</p>
              ))}
              {receipt.notes && <small>{receipt.notes}</small>}
              {receiptAudits.map((audit) => <p key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}
            </div>}
          </section>
        })}
        {!visibleReceipts.length && <p>No received-stock postings for this fair and letter.</p>}
        <h3>Physical count adjustments</h3>
        {visibleCountMovements.map((movement) => {
          const book = bookForSupply(movement.bookSupplyId)
          const baseAudit = baseCountAudit(movement)
          const latestEdit = latestCountEditAudit(movement)
          const countAudits = audits.filter((audit) => audit.entityType === 'InventoryMovement' && audit.entityId === movement.id && audit.operation === 'stock-count-edited')
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          const currentCount = snapshotNumber(latestEdit?.afterSnapshot, 'countedQuantity')
            ?? snapshotNumber(baseAudit?.afterSnapshot, 'quantity')
          const isEditing = editingCountId === movement.id
          return <section className="creator-card" key={movement.id}>
            <div className="creator-card-header static">
              <span><strong>{book?.title ?? 'Unknown book'}</strong><small>{supplierForSupplyId(movement.bookSupplyId)} · {movement.businessDate} · count {currentCount ?? 'unknown'}</small></span>
              {!isEditing && <button className="secondary" disabled={currentCount === undefined} onClick={() => startCountEdit(movement)}>Edit count</button>}
              {!isEditing && <DeleteButton type="StockCount" id={movement.id} name={`stock count of ${book?.title ?? 'book'} on ${movement.businessDate}`} onError={setError}
                onDone={(done) => { setMessage(done); void refresh() }} />}
            </div>
            {isEditing ? <div className="creator-card-body">
              <label>Count date<input type="date" value={countEditDate} onChange={(event) => setCountEditDate(event.target.value)} /></label>
              <label>Counted quantity<input type="number" min="0" step="1" value={countEditQuantity} onChange={(event) => setCountEditQuantity(event.target.value)} /></label>
              <label>Reason for correction<input value={countEditReason} onChange={(event) => setCountEditReason(event.target.value)} /></label>
              <div className="actions">
                <button className="primary" disabled={!countEditReason.trim() || !countEditQuantity.trim()} onClick={saveCountEdit}>Save changes</button>
                <button className="secondary" onClick={() => setEditingCountId('')}>Cancel</button>
              </div>
            </div> : <div className="creator-card-body">
              <p>Original count · {baseAudit?.reason ?? movement.reason}</p>
              {countAudits.map((audit) => <p key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}
            </div>}
          </section>
        })}
        {!visibleCountMovements.length && <p>No physical count postings for this fair and letter.</p>}
      </section>
    )}
  </>
}
