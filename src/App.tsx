import { useEffect, useState } from 'react'
import { LocalRepository } from './db/localRepository'
import { FairService, PartnerService, BookService } from './services/masterData'
import { InventoryService } from './services/transactions'
import { supplyPriceAtDate } from './domain/pricing'
import { useAppStore } from './stores/appStore'
import type { EntityEnvelope } from './types/domain'
import Inventory from './features/Inventory'
import Sales from './features/Sales'
import FinanceArea from './features/Finance'
import AlphabetFilter from './components/AlphabetFilter'
import { matchesAlphabetFilter, sortByName } from './domain/alphabetFilter'

type Screen = 'home' | 'sales' | 'inventory' | 'partners' | 'finance'

function App() {
  const { destination, setDestination } = useAppStore()

  return (
    <div className="app-shell">
      <aside className="nav-rail" aria-label="Primary navigation">
        <div className="brand">Only<br />Cartoons</div>
        {([
          ['home', 'Home'],
          ['sales', 'Sales'],
          ['inventory', 'Inventory'],
          ['partners', 'Partners'],
          ['finance', 'Finance'],
        ] as [Screen, string][]).map(([key, label]) => (
          <button key={key} className={destination === key ? 'active' : ''} onClick={() => setDestination(key)}>{label}</button>
        ))}
      </aside>
      <main className="content">
        {destination === 'home' && <Home />}
        {destination === 'partners' && <Partners />}
        {destination === 'sales' && <Sales />}
        {destination === 'inventory' && <Inventory />}
        {destination === 'finance' && <FinanceArea onLock={() => setDestination('home')} />}
      </main>
    </div>
  )
}

function Home() {
  const setDestination = useAppStore((state) => state.setDestination)
  return <>
    <header className="page-header"><div><p className="eyebrow">Today</p><h1>OnlyCartoons</h1></div></header>
    <section className="action-grid">
      <button onClick={() => setDestination('sales')}><strong>Record a sale</strong><span>Enter a physical bill</span></button>
      <button onClick={() => setDestination('inventory')}><strong>Receive books</strong><span>Add supplied stock</span></button>
      <button onClick={() => setDestination('partners')}><strong>Find a book</strong><span>Search catalogue and stock</span></button>
      <button onClick={() => setDestination('partners')}><strong>Add stock count</strong><span>Correct an inventory count</span></button>
    </section>
  </>
}

function Partners() {
  const repository = new LocalRepository()
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [tab, setTab] = useState<'fair' | 'creators' | 'partners' | 'books' | 'supplies'>('fair')
  const [fairName, setFairName] = useState('')
  const [fairLocation, setFairLocation] = useState('')
  const [fairBillBooks, setFairBillBooks] = useState('A')
  const [fairStart, setFairStart] = useState(new Date().toISOString().slice(0, 10))
  const [fairEnd, setFairEnd] = useState(new Date().toISOString().slice(0, 10))
  const [name, setName] = useState('')
  const [partnerType, setPartnerType] = useState<'creator' | 'publisher' | 'mixed'>('creator')
  const [share, setShare] = useState('5000')
  const [partnerContact, setPartnerContact] = useState('')
  const [partnerNotes, setPartnerNotes] = useState('')
  const [editingPartnerId, setEditingPartnerId] = useState('')
  const [title, setTitle] = useState('')
  const [creatorId, setCreatorId] = useState('')
  const [isbn, setIsbn] = useState('')
  const [supplyBookId, setSupplyBookId] = useState('')
  const [supplyPartnerId, setSupplyPartnerId] = useState('')
  const [supplyMrp, setSupplyMrp] = useState('')
  const [supplySalePrice, setSupplySalePrice] = useState('')
  const [supplyShare, setSupplyShare] = useState('5000')
  const [supplyEffectiveDate, setSupplyEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [editingSupplyId, setEditingSupplyId] = useState('')
  const [supplyDraft, setSupplyDraft] = useState<{
    bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
    storeShare: string; effectiveDate: string
  }>()
  const [fairSeriesDraft, setFairSeriesDraft] = useState<Record<string, string>>({})
  const [stock, setStock] = useState<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [alphabetLetter, setAlphabetLetter] = useState('')
  const setDestination = useAppStore((state) => state.setDestination)

  async function refresh() {
    setFairs(await new FairService(repository).list())
    setPartners(await new PartnerService(repository).list())
    const catalogue = await new BookService(repository).list()
    setBooks(catalogue.books)
    setSupplies(catalogue.supplies)
    const inventory = await new InventoryService(repository).availableStock()
    setStock(inventory)
  }

  useEffect(() => { void refresh() }, [])

  async function addFair() {
    if (!fairName.trim()) return
    await new FairService(repository).create({
      name: fairName.trim(), location: fairLocation.trim(), startDate: fairStart, endDate: fairEnd,
      status: 'active', defaultDiscountBps: 1000,
      billBooks: [...new Set(fairBillBooks.split(',').map((code) => code.trim()).filter(Boolean))],
    })
    setFairName(''); setFairLocation(''); setFairBillBooks('A'); setMessage('Fair saved.')
    await refresh()
  }

  async function saveFairSeries(fair: Extract<EntityEnvelope, { type: 'Fair' }>) {
    const billBooks = [...new Set((fairSeriesDraft[fair.id] ?? fair.billBooks.join(',')).split(',').map((code) => code.trim()).filter(Boolean))]
    if (!billBooks.length) {
      setMessage('Keep at least one bill book series for each fair.')
      return
    }
    await new FairService(repository).update({ ...fair, billBooks })
    setFairSeriesDraft((current) => ({ ...current, [fair.id]: billBooks.join(', ') }))
    setMessage(`Bill books updated for ${fair.name}.`)
    await refresh()
  }

  function editPartner(partner: Extract<EntityEnvelope, { type: 'Partner' }>) {
    setEditingPartnerId(partner.id)
    setName(partner.name)
    setPartnerType(partner.partnerType)
    setShare(String(partner.defaultStoreShareBps))
    setPartnerContact(partner.contact)
    setPartnerNotes(partner.notes)
    setError('')
  }

  async function savePartner() {
    if (!name.trim()) return setError('Partner name is required')
    setError(''); setMessage('')
    try {
      const partnerService = new PartnerService(repository)
      const existing = partners.find((partner) => partner.id === editingPartnerId)
      if (editingPartnerId && !existing) throw new Error('Partner not found')
      if (existing) {
        await partnerService.update({
          ...existing,
          name: name.trim(),
          partnerType,
          contact: partnerContact.trim(),
          notes: partnerNotes.trim(),
          defaultStoreShareBps: Number(share),
        })
      } else {
        await partnerService.create({
          name: name.trim(), partnerType, contact: partnerContact.trim(), notes: partnerNotes.trim(),
          defaultStoreShareBps: Number(share), active: true,
        })
      }
      setName(''); setPartnerContact(''); setPartnerNotes(''); setShare('5000'); setEditingPartnerId('')
      setMessage(existing ? 'Partner updated.' : 'Partner saved.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Partner could not be saved')
    }
  }

  async function addBook() {
    if (!title.trim() || !creatorId) return
    await new BookService(repository).createBook({
      title: title.trim(), creatorPartnerId: creatorId, isbn: isbn.trim(), edition: '', active: true,
    })
    setTitle(''); setIsbn(''); setMessage('Book saved.')
    await refresh()
  }

  async function addSupply() {
    if (!supplyBookId || !supplyPartnerId || !supplyMrp) return
    const mrpPaise = Math.round(Number(supplyMrp) * 100)
    await new BookService(repository).createSupply({
      bookId: supplyBookId, settlementPartnerId: supplyPartnerId,
      mrpPaise,
      salePricePaise: supplySalePrice === '' ? Math.floor(mrpPaise * 0.9) : Math.round(Number(supplySalePrice) * 100),
      storeShareBps: Number(supplyShare),
      effectiveDate: supplyEffectiveDate, active: true,
    })
    setSupplyMrp(''); setSupplySalePrice(''); setSupplyEffectiveDate(new Date().toISOString().slice(0, 10)); setMessage('Book supply saved.')
    await refresh()
  }

  function editSupply(supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) {
    const today = new Date().toISOString().slice(0, 10)
    const prices = supplyPriceAtDate(supply, today)
    setEditingSupplyId(supply.id)
    setSupplyDraft({
      bookId: supply.bookId,
      settlementPartnerId: supply.settlementPartnerId,
      mrp: (prices.mrpPaise / 100).toFixed(2),
      salePrice: (prices.salePricePaise / 100).toFixed(2),
      storeShare: String(supply.storeShareBps / 100),
      effectiveDate: today < supply.effectiveDate ? supply.effectiveDate : today,
    })
    setError('')
  }

  async function saveSupply(supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) {
    if (!supplyDraft) return
    setError(''); setMessage('')
    try {
      await new BookService(repository).updateSupply({
        supplyId: supply.id,
        bookId: supplyDraft.bookId,
        settlementPartnerId: supplyDraft.settlementPartnerId,
        mrpPaise: Math.round(Number(supplyDraft.mrp) * 100),
        salePricePaise: Math.round(Number(supplyDraft.salePrice) * 100),
        storeShareBps: Math.round(Number(supplyDraft.storeShare) * 100),
        priceEffectiveDate: supplyDraft.effectiveDate,
      })
      setEditingSupplyId('')
      setSupplyDraft(undefined)
      setMessage('Supply updated.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Supply could not be updated')
    }
  }

  return <>
    <header className="page-header"><h1>Partners & books</h1></header>
    <div className="segmented">
      <button className={tab === 'fair' ? 'active' : ''} onClick={() => setTab('fair')}>Fairs</button>
      <button className={tab === 'creators' ? 'active' : ''} onClick={() => setTab('creators')}>Creator catalogue</button>
      <button className={tab === 'partners' ? 'active' : ''} onClick={() => setTab('partners')}>Partners</button>
      <button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>Books</button>
      <button className={tab === 'supplies' ? 'active' : ''} onClick={() => setTab('supplies')}>Supplies</button>
    </div>
    <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    {message && <p className="success">{message}</p>}
    {error && <p className="error">{error}</p>}
    {tab === 'fair' && <>
      <section className="panel form-grid"><h2>Create fair</h2>
        <label>Name<input value={fairName} onChange={(event) => setFairName(event.target.value)} /></label>
        <label>Location<input value={fairLocation} onChange={(event) => setFairLocation(event.target.value)} /></label>
        <label>Bill books / series (comma separated)<input value={fairBillBooks} onChange={(event) => setFairBillBooks(event.target.value)} placeholder="A, B, Online" /></label>
        <label>Start date<input type="date" value={fairStart} onChange={(event) => setFairStart(event.target.value)} /></label>
        <label>End date<input type="date" value={fairEnd} onChange={(event) => setFairEnd(event.target.value)} /></label>
        <button className="primary" onClick={addFair}>Save fair</button>
      </section>
      <section className="list-panel"><h2>Fairs</h2>{fairs.length === 0 ? <p>No fairs added.</p> : sortByName(fairs, (fair) => fair.name).filter((fair) => matchesAlphabetFilter(fair.name, alphabetLetter)).map((fair) => <div className="fair-row" key={fair.id}>
        <div><strong>{fair.name}</strong><small>{fair.startDate} – {fair.endDate}</small></div>
        <label>Bill books<input value={fairSeriesDraft[fair.id] ?? fair.billBooks.join(', ')} onChange={(event) => setFairSeriesDraft((current) => ({ ...current, [fair.id]: event.target.value }))} /></label>
        <button className="secondary" onClick={() => void saveFairSeries(fair)}>Save series</button>
      </div>)}{fairs.length > 0 && !fairs.some((fair) => matchesAlphabetFilter(fair.name, alphabetLetter)) && <p>No fairs match this letter.</p>}</section>
    </>}
    {tab === 'creators' && <section className="creator-grid">
      {sortByName(partners.filter((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'), (creator) => creator.name).filter((creator) => matchesAlphabetFilter(creator.name, alphabetLetter)).map((creator) => {
        const creatorBooks = sortByName(books.filter((book) => book.creatorPartnerId === creator.id), (book) => book.title)
        const creatorSupplies = supplies.filter((supply) => creatorBooks.some((book) => book.id === supply.bookId))
        return <article className="creator-card" key={creator.id}>
          <div className="creator-card-header static"><span><strong>{creator.name}</strong><small>{creatorBooks.length} books · {creatorSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} available</small></span></div>
          <div className="creator-card-body">
            {creatorBooks.map((book) => <div className="creator-book" key={book.id}>
              <strong>{book.title}</strong>
              {sortByName(creatorSupplies.filter((supply) => supply.bookId === book.id), (supply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? '').map((supply) => <div className="supply-meta" key={supply.id}>
                <span>{partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? 'Unknown supplier'} · MRP ₹{(supplyPriceAtDate(supply, new Date().toISOString().slice(0, 10)).mrpPaise / 100).toFixed(2)} · Stock {stock[supply.id] ?? 0}</span>
                <span>Sale ₹{(supplyPriceAtDate(supply, new Date().toISOString().slice(0, 10)).salePricePaise / 100).toFixed(2)}</span>
                <button className="secondary" onClick={() => { editSupply(supply); setTab('supplies') }}>Edit supply</button>
              </div>)}
            </div>)}
            {creatorBooks.length === 0 && <p>No books registered.</p>}
            <div className="creator-actions"><button className="secondary" onClick={() => setDestination('inventory')}>Receive / count stock</button><button className="secondary" onClick={() => setDestination('sales')}>Record a sale</button></div>
          </div>
        </article>
      })}
      {partners.some((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed') && !partners.some((partner) => (partner.partnerType === 'creator' || partner.partnerType === 'mixed') && matchesAlphabetFilter(partner.name, alphabetLetter)) && <p>No creators match this letter.</p>}
    </section>}
    {tab === 'partners' && <>
      <section className="panel form-grid"><h2>{editingPartnerId ? 'Edit partner' : 'Add partner'}</h2>
        <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Type<select value={partnerType} onChange={(event) => setPartnerType(event.target.value as typeof partnerType)}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></label>
        <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(share) / 100} onChange={(event) => setShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
        <label>Contact<input value={partnerContact} onChange={(event) => setPartnerContact(event.target.value)} /></label>
        <label>Notes<input value={partnerNotes} onChange={(event) => setPartnerNotes(event.target.value)} /></label>
        <button className="primary" onClick={() => void savePartner()}>{editingPartnerId ? 'Save changes' : 'Save partner'}</button>
        {editingPartnerId && <button className="secondary" onClick={() => { setEditingPartnerId(''); setName(''); setPartnerContact(''); setPartnerNotes(''); setShare('5000') }}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Partners</h2>{partners.length === 0 ? <p>No partners added.</p> : sortByName(partners, (partner) => partner.name).filter((partner) => matchesAlphabetFilter(partner.name, alphabetLetter)).map((partner) => <div className="list-row" key={partner.id}><strong>{partner.name}</strong><span>{partner.partnerType}</span><button className="secondary" aria-label={`Edit ${partner.name}`} onClick={() => editPartner(partner)}>Edit</button></div>)}{partners.length > 0 && !partners.some((partner) => matchesAlphabetFilter(partner.name, alphabetLetter)) && <p>No partners match this letter.</p>}</section>
    </>}
    {tab === 'books' && <>
      <section className="panel form-grid"><h2>Add book</h2>
        <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Creator<select value={creatorId} onChange={(event) => setCreatorId(event.target.value)}><option value="">Select creator</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>ISBN<input value={isbn} onChange={(event) => setIsbn(event.target.value)} /></label>
        <button className="primary" onClick={addBook} disabled={!creatorId}>Save book</button>
      </section>
      <section className="list-panel"><h2>Books</h2>{books.length === 0 ? <p>No books added.</p> : sortByName(books, (book) => book.title).filter((book) => matchesAlphabetFilter(book.title, alphabetLetter)).map((book) => <div className="list-row" key={book.id}><strong>{book.title}</strong><span>{supplies.filter((supply) => supply.bookId === book.id).length} supplies</span></div>)}{books.length > 0 && !books.some((book) => matchesAlphabetFilter(book.title, alphabetLetter)) && <p>No books match this letter.</p>}</section>
    </>}
    {tab === 'supplies' && <>
      <section className="panel form-grid"><h2>Add stock supply</h2>
        <label>Book<select value={supplyBookId} onChange={(event) => setSupplyBookId(event.target.value)}><option value="">Select book</option>{sortByName(books, (book) => book.title).map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></label>
        <label>Settlement partner<select value={supplyPartnerId} onChange={(event) => setSupplyPartnerId(event.target.value)}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>MRP in rupees per copy<input type="number" min="0" step="0.01" value={supplyMrp} onChange={(event) => setSupplyMrp(event.target.value)} /></label>
        <label>Sale price in rupees<input type="number" min="0" step="0.01" value={supplySalePrice} onChange={(event) => setSupplySalePrice(event.target.value)} placeholder={supplyMrp ? `Default ₹${(Number(supplyMrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} /></label>
        <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(supplyShare) / 100} onChange={(event) => setSupplyShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
        <label>Supply and prices effective from<input type="date" required value={supplyEffectiveDate} onChange={(event) => setSupplyEffectiveDate(event.target.value)} /></label>
        <button className="primary" onClick={addSupply} disabled={!supplyBookId || !supplyPartnerId || !supplyMrp || !supplyEffectiveDate}>Save supply</button>
      </section>
      <section className="list-panel"><h2>Supplies</h2>{supplies.length === 0 ? <p>No supplies added.</p> : sortByName(supplies, (supply) => {
        const bookTitle = books.find((item) => item.id === supply.bookId)?.title ?? ''
        const partnerName = partners.find((item) => item.id === supply.settlementPartnerId)?.name ?? ''
        return `${bookTitle} ${partnerName}`
      }).filter((supply) => {
        const bookTitle = books.find((item) => item.id === supply.bookId)?.title ?? ''
        const partnerName = partners.find((item) => item.id === supply.settlementPartnerId)?.name ?? ''
        return matchesAlphabetFilter(bookTitle, alphabetLetter) || matchesAlphabetFilter(partnerName, alphabetLetter)
      }).map((supply) => {
        const book = books.find((item) => item.id === supply.bookId)
        const partner = partners.find((item) => item.id === supply.settlementPartnerId)
        const prices = supplyPriceAtDate(supply, new Date().toISOString().slice(0, 10))
        return <div className="supply-entry" key={supply.id}>
          <div className="supply-meta"><strong>{book?.title ?? 'Unknown book'} · {partner?.name ?? 'Unknown partner'} · MRP ₹{(prices.mrpPaise / 100).toFixed(2)} · Sale ₹{(prices.salePricePaise / 100).toFixed(2)}</strong><span>{supply.active ? 'Active' : 'Inactive'}</span><button className="secondary" onClick={() => editingSupplyId === supply.id ? setEditingSupplyId('') : editSupply(supply)}>{editingSupplyId === supply.id ? 'Cancel' : 'Edit supply'}</button></div>
          {editingSupplyId === supply.id && supplyDraft && <div className="form-grid supply-editor">
            <label>Book<select value={supplyDraft.bookId} onChange={(event) => setSupplyDraft({ ...supplyDraft, bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
            <label>Settlement partner<select value={supplyDraft.settlementPartnerId} onChange={(event) => setSupplyDraft({ ...supplyDraft, settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
            <label>MRP (₹)<input type="number" min="0" step="0.01" value={supplyDraft.mrp} onChange={(event) => setSupplyDraft({ ...supplyDraft, mrp: event.target.value })} /></label>
            <label>Sale price (₹)<input type="number" min="0" step="0.01" value={supplyDraft.salePrice} onChange={(event) => setSupplyDraft({ ...supplyDraft, salePrice: event.target.value })} /></label>
            <label>OnlyCartoons share (%)<input type="number" min="0" max="100" step="0.01" value={supplyDraft.storeShare} onChange={(event) => setSupplyDraft({ ...supplyDraft, storeShare: event.target.value })} /></label>
            <label>Prices apply from<input type="date" value={supplyDraft.effectiveDate} onChange={(event) => setSupplyDraft({ ...supplyDraft, effectiveDate: event.target.value })} /></label>
            <button className="primary" onClick={() => void saveSupply(supply)}>Save supply</button>
          </div>}
        </div>
      })}{supplies.length > 0 && !supplies.some((supply) => {
        const bookTitle = books.find((item) => item.id === supply.bookId)?.title ?? ''
        const partnerName = partners.find((item) => item.id === supply.settlementPartnerId)?.name ?? ''
        return matchesAlphabetFilter(bookTitle, alphabetLetter) || matchesAlphabetFilter(partnerName, alphabetLetter)
      }) && <p>No supplies match this letter.</p>}</section>
    </>}
  </>
}

export default App
