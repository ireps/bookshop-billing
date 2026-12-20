import { useEffect, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { InventoryService } from '../services/transactions'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'

type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>
type Book = Extract<EntityEnvelope, { type: 'Book' }>

export default function Inventory() {
  const repository = new LocalRepository()
  const [tab, setTab] = useState<'receive' | 'count'>('receive')
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [creators, setCreators] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [publishers, setPublishers] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const [stock, setStock] = useState<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [expandedCreator, setExpandedCreator] = useState('')
  const [partnerLetter, setPartnerLetter] = useState('')
  const [bookLetter, setBookLetter] = useState('')

  async function refresh() {
    if (!repository) return
    const all = await repository.getAll()
    setFairs(all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair'))
    const allPartners = all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner')
    setPartners(allPartners)
    setCreators(allPartners.filter((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'))
    setPublishers(allPartners.filter((partner) => partner.partnerType === 'publisher' || partner.partnerType === 'mixed'))
    setBooks(all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book'))
    setSupplies(all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply'))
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
      await new InventoryService(repository).adjust(fairId, bookSupplyId, Number(counts[bookSupplyId]), reason, date)
      setCounts((current) => ({ ...current, [bookSupplyId]: '' })); setMessage('Stock count posted.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Stock count could not be saved') }
  }

  const creatorBooks = (creatorId: string) => books.filter((book) => book.creatorPartnerId === creatorId)
  const booksForLetter = (items: Book[]) => sortByName(items, (book) => book.title).filter((book) => matchesAlphabetFilter(book.title, bookLetter))
  const publisherSupply = (supply: BookSupply) => {
    const partner = partners.find((item) => item.id === supply.settlementPartnerId)
    return partner?.partnerType === 'publisher' || partner?.partnerType === 'mixed'
  }
  const suppliesForCreator = (bookList: Book[]) => supplies.filter((supply) =>
    bookList.some((book) => book.id === supply.bookId) && !publisherSupply(supply))
  const suppliesForPublisher = (publisherId: string) => supplies.filter((supply) => supply.settlementPartnerId === publisherId)
  const supplierFor = (supply: BookSupply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? ''
  const visibleCreators = sortByName(creators, (creator) => creator.name).filter((creator) => matchesAlphabetFilter(creator.name, partnerLetter))
  const visiblePublishers = sortByName(publishers, (publisher) => publisher.name).filter((publisher) => matchesAlphabetFilter(publisher.name, partnerLetter))
  const hasBooksForLetter = visibleCreators.some((creator) => suppliesForCreator(booksForLetter(creatorBooks(creator.id))).length > 0)
    || visiblePublishers.some((publisher) => {
      const publisherSupplies = suppliesForPublisher(publisher.id)
      return booksForLetter(books.filter((book) => publisherSupplies.some((supply) => supply.bookId === book.id))).length > 0
    })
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
    ) : (
      <section className="panel">
        <h2>Post a physical count</h2>
        <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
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
    )}
  </>
}
