import { useEffect, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { InventoryService } from '../services/transactions'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'
import { activeCatalog } from '../domain/catalog'
import { todayLocal } from '../domain/dates'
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

export default function Inventory() {
  const repository = new LocalRepository()
  const initialTab = useAppStore((state) => state.inventoryTab)
  const [tab, setTab] = useState<'receive' | 'count' | 'postings'>(initialTab)
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [creators, setCreators] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [publishers, setPublishers] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [activeBookIds, setActiveBookIds] = useState<Set<string>>(new Set())
  const [activeSupplyIds, setActiveSupplyIds] = useState<Set<string>>(new Set())
  const [receipts, setReceipts] = useState<InventoryReceipt[]>([])
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const [audits, setAudits] = useState<AuditLog[]>([])
  const [date, setDate] = useState(todayLocal)
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [stock, setStock] = useState<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [expandedCreator, setExpandedCreator] = useState('')
  const [partnerLetter, setPartnerLetter] = useState('')
  const [bookLetter, setBookLetter] = useState('')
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
    if (!repository) return
    const all = await repository.getAll()
    setFairs(all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair'))
    const allPartners = all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner')
    const allBooks = all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book')
    const allSupplies = all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply')
    // Names in postings use every record; the receive and count lists only offer active ones.
    const visible = activeCatalog({ partners: allPartners, books: allBooks, supplies: allSupplies })
    setPartners(allPartners)
    setCreators(visible.partners.filter((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'))
    setPublishers(visible.partners.filter((partner) => partner.partnerType === 'publisher' || partner.partnerType === 'mixed'))
    setBooks(allBooks)
    setActiveBookIds(new Set(visible.books.map((book) => book.id)))
    setSupplies(allSupplies)
    setActiveSupplyIds(new Set(visible.supplies.map((supply) => supply.id)))
    setReceipts(all.filter((item): item is InventoryReceipt => item.type === 'InventoryReceipt'))
    setMovements(all.filter((item): item is InventoryMovement => item.type === 'InventoryMovement'))
    setAudits(all.filter((item): item is AuditLog => item.type === 'AuditLog'))
    const service = new InventoryService(repository)
    setStock(await service.availableStock(fairId || undefined))
  }

  useEffect(() => { void refresh() }, [fairId])

  async function receive() {
    setError(''); setMessage('')
    if (!fairId) return setError('Select a fair')
    const lines = Object.entries(selected).filter(([, quantity]) => quantity > 0).map(([bookSupplyId, quantity]) => ({ bookSupplyId, quantity }))
    try {
      await new InventoryService(repository).receive(fairId, date, lines)
      setSelected({}); setMessage('Stock receipt saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Receipt could not be saved') }
  }

  async function adjust(bookSupplyId: string) {
    setError(''); setMessage('')
    if (!fairId) return setError('Select a fair')
    try {
      const counted = counts[bookSupplyId] ?? String(stock[bookSupplyId] ?? 0)
      if (!counted.trim()) return setError('Enter the counted quantity')
      const posted = await new InventoryService(repository).adjust(fairId, bookSupplyId, Number(counted), reason, date)
      setCounts((current) => { const next = { ...current }; delete next[bookSupplyId]; return next })
      setMessage(posted ? 'Stock count posted.' : 'The count matches the calculated stock, so nothing was posted.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Stock count could not be saved') }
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

  const creatorBooks = (creatorId: string) => books.filter((book) => book.creatorPartnerId === creatorId && activeBookIds.has(book.id))
  const activeSupplies = supplies.filter((supply) => activeSupplyIds.has(supply.id))
  const booksForLetter = (items: Book[]) => sortByName(items, (book) => book.title).filter((book) => matchesAlphabetFilter(book.title, bookLetter))
  const publisherSupply = (supply: BookSupply) => {
    const partner = partners.find((item) => item.id === supply.settlementPartnerId)
    return partner?.partnerType === 'publisher' || partner?.partnerType === 'mixed'
  }
  const suppliesForCreator = (bookList: Book[]) => activeSupplies.filter((supply) =>
    bookList.some((book) => book.id === supply.bookId) && !publisherSupply(supply))
  const suppliesForPublisher = (publisherId: string) => activeSupplies.filter((supply) => supply.settlementPartnerId === publisherId)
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
  const visibleCreators = sortByName(creators, (creator) => creator.name).filter((creator) => matchesAlphabetFilter(creator.name, partnerLetter))
  const visiblePublishers = sortByName(publishers, (publisher) => publisher.name).filter((publisher) => matchesAlphabetFilter(publisher.name, partnerLetter))
  const hasBooksForLetter = visibleCreators.some((creator) => suppliesForCreator(booksForLetter(creatorBooks(creator.id))).length > 0)
    || visiblePublishers.some((publisher) => {
      const publisherSupplies = suppliesForPublisher(publisher.id)
      return booksForLetter(books.filter((book) => publisherSupplies.some((supply) => supply.bookId === book.id))).length > 0
    })
  const visibleReceipts = sortByName(receipts.filter((receipt) => receipt.fairId === fairId && receipt.status === 'posted'), (receipt) => partnerName(receipt.partnerId))
    .filter((receipt) => matchesAlphabetFilter(partnerName(receipt.partnerId), postingLetter))
  const visibleCountMovements = sortByName(
    movements.filter((movement) => movement.fairId === fairId && movement.sourceType === 'StockCount' && movement.movementType === 'adjustment'),
    (movement) => bookForSupply(movement.bookSupplyId)?.title ?? '',
  ).filter((movement) => matchesAlphabetFilter(bookForSupply(movement.bookSupplyId)?.title ?? '', postingLetter))
  const receiptRow = (book: Book, supply: BookSupply) => <div className="tap-quantity" key={supply.id}>
    <span>{supplierFor(supply)} · stock {stock[supply.id] ?? 0}</span>
    <button className="quantity-button" aria-label={`Remove one ${book.title}`} onClick={() => setSelected((value) => ({ ...value, [supply.id]: Math.max(0, (value[supply.id] ?? 0) - 1) }))}>−</button>
    <output>{selected[supply.id] ?? 0}</output>
    <button className="quantity-button" aria-label={`Add one ${book.title}`} onClick={() => setSelected((value) => ({ ...value, [supply.id]: (value[supply.id] ?? 0) + 1 }))}>+</button>
  </div>
  const countRow = (book: Book, supply: BookSupply) => <div className="count-book" key={supply.id}>
    <div><strong>{book.title}</strong><small>{supplierFor(supply)} · calculated {stock[supply.id] ?? 0}</small></div>
    <label>Count<input type="number" min="0" inputMode="numeric" value={counts[supply.id] ?? String(stock[supply.id] ?? 0)} onChange={(event) => setCounts((current) => ({ ...current, [supply.id]: event.target.value }))} /></label>
    <button className="secondary" disabled={!reason.trim()} onClick={() => adjust(supply.id)}>Post count</button>
  </div>

  return <>
    <header className="page-header"><h1>Inventory</h1></header>
    <div className="segmented">
      <button className={tab === 'receive' ? 'active' : ''} onClick={() => setTab('receive')}>Receive books</button>
      <button className={tab === 'count' ? 'active' : ''} onClick={() => setTab('count')}>Stock count</button>
      <button className={tab === 'postings' ? 'active' : ''} onClick={() => setTab('postings')}>Postings</button>
    </div>
    {message && <p className="success">{message}</p>}
    {error && <p className="error">{error}</p>}
    {tab === 'receive' ? (
      <section className="panel">
        <h2>Receive books</h2>
        <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Receipt date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
        <AlphabetFilter label="Book first letter" value={bookLetter} onChange={setBookLetter} />
        {visibleCreators.map((creator) => {
          const creatorBookList = booksForLetter(creatorBooks(creator.id))
          const creatorSupplies = suppliesForCreator(creatorBookList)
          const visibleCreatorBooks = creatorBookList.filter((book) => creatorSupplies.some((supply) => supply.bookId === book.id))
          const open = expandedCreator === creator.id
          if (!visibleCreatorBooks.length) return null
          return <section className="creator-card" key={creator.id}>
            <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(open ? '' : creator.id)}>
              <span><strong>{creator.name}</strong><small>{visibleCreatorBooks.length} books · {creatorSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} in stock</small></span>
              <span>{open ? 'Hide books' : 'Show books'}</span>
            </button>
            {open && <div className="creator-card-body">{visibleCreatorBooks.map((book) => {
              const bookSupplies = creatorSupplies.filter((supply) => supply.bookId === book.id)
              return <div className="creator-book" key={book.id}>
                <strong>{book.title}</strong>
                {bookSupplies.map((supply) => receiptRow(book, supply))}
              </div>
            })}</div>}
          </section>
        })}
        {visiblePublishers.map((publisher) => {
          const publisherSupplies = suppliesForPublisher(publisher.id)
          const publisherBooks = booksForLetter(books.filter((book) => publisherSupplies.some((supply) => supply.bookId === book.id)))
          const visiblePublisherSupplies = publisherSupplies.filter((supply) => publisherBooks.some((book) => book.id === supply.bookId))
          const open = expandedCreator === `publisher:${publisher.id}`
          if (!publisherBooks.length) return null
          return <section className="creator-card" key={`publisher:${publisher.id}`}>
            <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(open ? '' : `publisher:${publisher.id}`)}>
              <span><strong>{publisher.name}</strong><small>Publisher · {publisherBooks.length} books · {visiblePublisherSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} in stock</small></span>
              <span>{open ? 'Hide books' : 'Show books'}</span>
            </button>
            {open && <div className="creator-card-body">{publisherBooks.map((book) => <div className="creator-book" key={book.id}>
              <strong>{book.title}</strong>
              {visiblePublisherSupplies.filter((supply) => supply.bookId === book.id).map((supply) => receiptRow(book, supply))}
            </div>)}</div>}
          </section>
        })}
        {(creators.length > 0 || publishers.length > 0) && !hasBooksForLetter && <p>No inventory books match this letter.</p>}
        <button className="primary wide-action" onClick={receive}>Save received books</button>
      </section>
    ) : tab === 'count' ? (
      <section className="panel">
        <h2>Post a physical count</h2>
        <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Count date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>Reason for stock counts<input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <AlphabetFilter label="Partner first letter" value={partnerLetter} onChange={setPartnerLetter} />
        <AlphabetFilter label="Book first letter" value={bookLetter} onChange={setBookLetter} />
        {visibleCreators.map((creator) => {
          const creatorBookList = booksForLetter(creatorBooks(creator.id))
          const creatorSupplies = suppliesForCreator(creatorBookList)
          const visibleCreatorBooks = creatorBookList.filter((book) => creatorSupplies.some((supply) => supply.bookId === book.id))
          const open = expandedCreator === creator.id
          if (!visibleCreatorBooks.length) return null
          return <section className="creator-card" key={creator.id}>
            <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(open ? '' : creator.id)}>
              <span><strong>{creator.name}</strong><small>{visibleCreatorBooks.length} books</small></span>
              <span>{open ? 'Hide books' : 'Count stock'}</span>
            </button>
            {open && <div className="creator-card-body">{visibleCreatorBooks.flatMap((book) => creatorSupplies.filter((supply) => supply.bookId === book.id).map((supply) => countRow(book, supply)))}</div>}
          </section>
        })}
        {visiblePublishers.map((publisher) => {
          const publisherSupplies = suppliesForPublisher(publisher.id)
          const publisherBooks = booksForLetter(books.filter((book) => publisherSupplies.some((supply) => supply.bookId === book.id)))
          const visiblePublisherSupplies = publisherSupplies.filter((supply) => publisherBooks.some((book) => book.id === supply.bookId))
          const open = expandedCreator === `publisher:${publisher.id}`
          if (!publisherBooks.length) return null
          return <section className="creator-card" key={`publisher:${publisher.id}`}>
            <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(open ? '' : `publisher:${publisher.id}`)}>
              <span><strong>{publisher.name}</strong><small>Publisher · {publisherBooks.length} books</small></span>
              <span>{open ? 'Hide books' : 'Count stock'}</span>
            </button>
            {open && <div className="creator-card-body">{publisherBooks.flatMap((book) => visiblePublisherSupplies.filter((supply) => supply.bookId === book.id).map((supply) => countRow(book, supply)))}</div>}
          </section>
        })}
        {(creators.length > 0 || publishers.length > 0) && !hasBooksForLetter && <p>No inventory books match this letter.</p>}
      </section>
    ) : (
      <section className="panel">
        <h2>Edit inventory postings</h2>
        <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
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
