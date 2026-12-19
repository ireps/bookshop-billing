import { useEffect, useState } from 'react'
import { EncryptedRepository } from './db/encryptedRepository'
import { FairService, PartnerService, BookService } from './services/masterData'
import { useAppStore } from './stores/appStore'
import type { EntityEnvelope } from './types/domain'
import Inventory from './features/Inventory'
import Sales from './features/Sales'
import FinanceArea from './features/Finance'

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
  const repository = new EncryptedRepository()
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [tab, setTab] = useState<'fair' | 'partners' | 'books' | 'supplies'>('fair')
  const [fairName, setFairName] = useState('')
  const [fairLocation, setFairLocation] = useState('')
  const [fairStart, setFairStart] = useState(new Date().toISOString().slice(0, 10))
  const [fairEnd, setFairEnd] = useState(new Date().toISOString().slice(0, 10))
  const [name, setName] = useState('')
  const [partnerType, setPartnerType] = useState<'creator' | 'publisher' | 'mixed'>('creator')
  const [share, setShare] = useState('5000')
  const [title, setTitle] = useState('')
  const [creatorId, setCreatorId] = useState('')
  const [isbn, setIsbn] = useState('')
  const [supplyBookId, setSupplyBookId] = useState('')
  const [supplyPartnerId, setSupplyPartnerId] = useState('')
  const [supplyMrp, setSupplyMrp] = useState('')
  const [supplyShare, setSupplyShare] = useState('5000')
  const [message, setMessage] = useState('')

  async function refresh() {
    setFairs(await new FairService(repository).list())
    setPartners(await new PartnerService(repository).list())
    const catalogue = await new BookService(repository).list()
    setBooks(catalogue.books)
    setSupplies(catalogue.supplies)
  }

  useEffect(() => { void refresh() }, [])

  async function addFair() {
    if (!fairName.trim()) return
    await new FairService(repository).create({
      name: fairName.trim(), location: fairLocation.trim(), startDate: fairStart, endDate: fairEnd,
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A'],
    })
    setFairName(''); setFairLocation(''); setMessage('Fair saved.')
    await refresh()
  }

  async function addPartner() {
    if (!name.trim()) return
    await new PartnerService(repository).create({
      name: name.trim(), partnerType, contact: '', notes: '',
      defaultStoreShareBps: Number(share), active: true,
    })
    setName(''); setMessage('Partner saved.')
    await refresh()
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
    await new BookService(repository).createSupply({
      bookId: supplyBookId, settlementPartnerId: supplyPartnerId,
      mrpPaise: Math.round(Number(supplyMrp) * 100),
      storeShareBps: Number(supplyShare),
      effectiveDate: new Date().toISOString().slice(0, 10), active: true,
    })
    setSupplyMrp(''); setMessage('Book supply saved.')
    await refresh()
  }

  return <>
    <header className="page-header"><h1>Partners & books</h1></header>
    <div className="segmented">
      <button className={tab === 'fair' ? 'active' : ''} onClick={() => setTab('fair')}>Fairs</button>
      <button className={tab === 'partners' ? 'active' : ''} onClick={() => setTab('partners')}>Partners</button>
      <button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>Books</button>
      <button className={tab === 'supplies' ? 'active' : ''} onClick={() => setTab('supplies')}>Supplies</button>
    </div>
    {message && <p className="success">{message}</p>}
    {tab === 'fair' && <>
      <section className="panel form-grid"><h2>Create fair</h2>
        <label>Name<input value={fairName} onChange={(event) => setFairName(event.target.value)} /></label>
        <label>Location<input value={fairLocation} onChange={(event) => setFairLocation(event.target.value)} /></label>
        <label>Start date<input type="date" value={fairStart} onChange={(event) => setFairStart(event.target.value)} /></label>
        <label>End date<input type="date" value={fairEnd} onChange={(event) => setFairEnd(event.target.value)} /></label>
        <button className="primary" onClick={addFair}>Save fair</button>
      </section>
      <section className="list-panel"><h2>Fairs</h2>{fairs.length === 0 ? <p>No fairs added.</p> : fairs.map((fair) => <div className="list-row" key={fair.id}><strong>{fair.name}</strong><span>{fair.startDate} – {fair.endDate}</span></div>)}</section>
    </>}
    {tab === 'partners' && <>
      <section className="panel form-grid"><h2>Add partner</h2>
        <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Type<select value={partnerType} onChange={(event) => setPartnerType(event.target.value as typeof partnerType)}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></label>
        <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(share) / 100} onChange={(event) => setShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
        <button className="primary" onClick={addPartner}>Save partner</button>
      </section>
      <section className="list-panel"><h2>Partners</h2>{partners.length === 0 ? <p>No partners added.</p> : partners.map((partner) => <div className="list-row" key={partner.id}><strong>{partner.name}</strong><span>{partner.partnerType}</span></div>)}</section>
    </>}
    {tab === 'books' && <>
      <section className="panel form-grid"><h2>Add book</h2>
        <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Creator<select value={creatorId} onChange={(event) => setCreatorId(event.target.value)}><option value="">Select creator</option>{partners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>ISBN<input value={isbn} onChange={(event) => setIsbn(event.target.value)} /></label>
        <button className="primary" onClick={addBook} disabled={!creatorId}>Save book</button>
      </section>
      <section className="list-panel"><h2>Books</h2>{books.length === 0 ? <p>No books added.</p> : books.map((book) => <div className="list-row" key={book.id}><strong>{book.title}</strong><span>{supplies.filter((supply) => supply.bookId === book.id).length} supplies</span></div>)}</section>
    </>}
    {tab === 'supplies' && <>
      <section className="panel form-grid"><h2>Add stock supply</h2>
        <label>Book<select value={supplyBookId} onChange={(event) => setSupplyBookId(event.target.value)}><option value="">Select book</option>{books.map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></label>
        <label>Settlement partner<select value={supplyPartnerId} onChange={(event) => setSupplyPartnerId(event.target.value)}><option value="">Select partner</option>{partners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>MRP in rupees per copy<input type="number" min="0" step="0.01" value={supplyMrp} onChange={(event) => setSupplyMrp(event.target.value)} /></label>
        <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(supplyShare) / 100} onChange={(event) => setSupplyShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
        <button className="primary" onClick={addSupply} disabled={!supplyBookId || !supplyPartnerId || !supplyMrp}>Save supply</button>
      </section>
      <section className="list-panel"><h2>Supplies</h2>{supplies.length === 0 ? <p>No supplies added.</p> : supplies.map((supply) => {
        const book = books.find((item) => item.id === supply.bookId)
        const partner = partners.find((item) => item.id === supply.settlementPartnerId)
        return <div className="list-row" key={supply.id}><strong>{book?.title ?? 'Unknown book'}</strong><span>{partner?.name ?? 'Unknown partner'} · ₹{(supply.mrpPaise / 100).toFixed(2)}</span></div>
      })}</section>
    </>}
  </>
}

export default App
