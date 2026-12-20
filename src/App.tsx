import { useCallback, useEffect, useState } from 'react'
import { LocalRepository } from './db/localRepository'
import { FairService, PartnerService, BookService } from './services/masterData'
import { InventoryService } from './services/transactions'
import { supplyPriceAtDate } from './domain/pricing'
import { todayLocal } from './domain/dates'
import { requestPersistentStorage } from './services/deviceStorage'
import { useAppStore } from './stores/appStore'
import type { EntityEnvelope } from './types/domain'
import Inventory from './features/Inventory'
import Sales from './features/Sales'
import FinanceArea from './features/Finance'
import Bills from './features/Bills'
import SettingsScreen from './features/Settings'
import UpdatePrompt from './components/UpdatePrompt'
import { storageClass, storageMessage } from './components/storageMessage'
import { ReportService, type HomeFair } from './services/reports'
import { DEFAULT_SETTINGS, SettingsService, backupDue } from './services/settings'
import AlphabetFilter from './components/AlphabetFilter'
import SearchBox from './components/SearchBox'
import Toast from './components/Toast'
import { matchesSearch } from './domain/search'
import { matchesAlphabetFilter, sortByName } from './domain/alphabetFilter'

import type { Destination } from './domain/routes'

function App() {
  const { destination, setDestination, setStorageProtection, loadLastBackup, applyHash, setShopName } = useAppStore()

  useEffect(() => {
    let cancelled = false
    void new SettingsService(new LocalRepository()).get().then((settings) => { if (!cancelled) setShopName(settings.shopName) })
    return () => { cancelled = true }
  }, [setShopName])

  useEffect(() => {
    const follow = () => applyHash(window.location.hash)
    follow()
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [applyHash])

  useEffect(() => {
    loadLastBackup()
    let cancelled = false
    void requestPersistentStorage().then((status) => { if (!cancelled) setStorageProtection(status) })
    return () => { cancelled = true }
  }, [setStorageProtection, loadLastBackup])

  return (
    <div className="app-shell">
      <aside className="nav-rail no-print" aria-label="Primary navigation">
        <div className="brand">Only<br />Cartoons</div>
        {([
          ['home', 'Home'],
          ['sales', 'Sales'],
          ['bills', 'Bills'],
          ['inventory', 'Inventory'],
          ['partners', 'Partners'],
          ['finance', 'Finance'],
          ['settings', 'Settings'],
        ] as [Destination, string][]).map(([key, label]) => (
          <button key={key} className={destination === key ? 'active' : ''} onClick={() => setDestination(key)}>{label}</button>
        ))}
      </aside>
      <main className="content">
        <UpdatePrompt />
        {destination === 'home' && <Home />}
        {destination === 'partners' && <Partners />}
        {destination === 'sales' && <Sales />}
        {destination === 'inventory' && <Inventory />}
        {destination === 'bills' && <Bills />}
        {destination === 'finance' && <FinanceArea onLock={() => setDestination('home')} />}
        {destination === 'settings' && <SettingsScreen />}
      </main>
    </div>
  )
}

const LOW_STOCK_SHOWN = 8
const INITIAL_FORM_DEFAULTS = { discount: String(DEFAULT_SETTINGS.defaultDiscountBps / 100), share: String(DEFAULT_SETTINGS.defaultStoreShareBps) }

function Home() {
  const { setDestination, openInventory, storageProtection, lastBackupAt, shopName } = useAppStore()
  const [fairs, setFairs] = useState<HomeFair[]>()
  const [reminderDays, setReminderDays] = useState(DEFAULT_SETTINGS.backupReminderDays)
  useEffect(() => {
    let cancelled = false
    const repository = new LocalRepository()
    void Promise.all([new ReportService(repository).homeSnapshot(todayLocal()), new SettingsService(repository).get()]).then(([snapshot, settings]) => {
      if (cancelled) return
      setFairs(snapshot)
      setReminderDays(settings.backupReminderDays)
    })
    return () => { cancelled = true }
  }, [])
  // Read the clock once when Home opens, so rendering stays pure.
  const [openedAt] = useState(() => new Date())
  const due = backupDue(lastBackupAt, openedAt, reminderDays)
  const backupText = !lastBackupAt
    ? 'No backup yet. Create one in Finance → Backup.'
    : due
      ? `Time for a backup: the last one was on ${todayLocal(new Date(lastBackupAt))}. Go to Finance → Backup.`
      : `Last backup: ${todayLocal(new Date(lastBackupAt))}`
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  return <>
    <header className="page-header"><div><p className="eyebrow">Today · {todayLocal()}</p><h1>{shopName}</h1></div></header>
    <section className="fair-today-grid">
      {fairs?.map(({ fair, billsToday, booksToday, lowStock }) => <article key={fair.id} className="panel fair-today" aria-label={`${fair.name} today`}>
        <h2>{fair.name}</h2>
        <p className="fair-today-counts"><strong>{plural(billsToday, 'bill', 'bills')} today</strong><strong>{plural(booksToday, 'book', 'books')} sold today</strong></p>
        {lowStock.length === 0 ? <p className="hint">No books are low on stock.</p> : <>
          <h3>Low stock</h3>
          <ul className="low-stock-list">{lowStock.slice(0, LOW_STOCK_SHOWN).map((item) => <li key={item.bookSupplyId}>{item.title} ({item.supplierName}): {item.quantity} left</li>)}</ul>
          {lowStock.length > LOW_STOCK_SHOWN && <p className="hint">and {lowStock.length - LOW_STOCK_SHOWN} more. See Finance → Reports → Stock for the reorder list.</p>}
        </>}
      </article>)}
      {fairs?.length === 0 && <p className="panel">No open fair. Create one in Partners → Fairs.</p>}
    </section>
    <section className="panel data-safety">
      <p className={storageClass(storageProtection)}>{storageMessage(storageProtection)}</p>
      <p className={due ? 'error' : ''}>{backupText}</p>
    </section>
    <section className="action-grid">
      <button onClick={() => setDestination('sales')}><strong>Record a sale</strong><span>Enter a physical bill</span></button>
      <button onClick={() => setDestination('bills')}><strong>Find a bill</strong><span>Check, return books or void</span></button>
      <button onClick={() => openInventory('receive')}><strong>Receive books</strong><span>Add supplied stock</span></button>
      <button onClick={() => openInventory('count')}><strong>Add stock count</strong><span>Correct an inventory count</span></button>
      <button onClick={() => setDestination('partners')}><strong>Find a book</strong><span>Search catalogue and stock</span></button>
    </section>
  </>
}

function Partners() {
  const repository = new LocalRepository()
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [masterAudits, setMasterAudits] = useState<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>([])
  const [tab, setTab] = useState<'fair' | 'creators' | 'partners' | 'books' | 'supplies'>('fair')
  const [fairName, setFairName] = useState('')
  const [fairLocation, setFairLocation] = useState('')
  const [fairBillBooks, setFairBillBooks] = useState('A')
  const [fairStart, setFairStart] = useState(todayLocal())
  const [fairEnd, setFairEnd] = useState(todayLocal())
  const [fairDiscount, setFairDiscount] = useState(INITIAL_FORM_DEFAULTS.discount)
  const [editingFairId, setEditingFairId] = useState('')
  const [fairDraft, setFairDraft] = useState<{ name: string; location: string; startDate: string; endDate: string; status: 'active' | 'closed'; defaultDiscount: string; billBooks: string }>()
  const [fairCorrectionReason, setFairCorrectionReason] = useState('')
  const [name, setName] = useState('')
  const [partnerType, setPartnerType] = useState<'creator' | 'publisher' | 'mixed'>('creator')
  const [share, setShare] = useState(INITIAL_FORM_DEFAULTS.share)
  const [partnerContact, setPartnerContact] = useState('')
  const [partnerNotes, setPartnerNotes] = useState('')
  const [editingPartnerId, setEditingPartnerId] = useState('')
  const [partnerActive, setPartnerActive] = useState(true)
  const [partnerCorrectionReason, setPartnerCorrectionReason] = useState('')
  const [title, setTitle] = useState('')
  const [creatorId, setCreatorId] = useState('')
  const [isbn, setIsbn] = useState('')
  const [edition, setEdition] = useState('')
  const [bookActive, setBookActive] = useState(true)
  const [editingBookId, setEditingBookId] = useState('')
  const [bookCorrectionReason, setBookCorrectionReason] = useState('')
  const [supplyBookId, setSupplyBookId] = useState('')
  const [supplyPartnerId, setSupplyPartnerId] = useState('')
  const [supplyMrp, setSupplyMrp] = useState('')
  const [supplySalePrice, setSupplySalePrice] = useState('')
  const [supplyShare, setSupplyShare] = useState('5000')
  const [supplyEffectiveDate, setSupplyEffectiveDate] = useState(() => todayLocal())
  const [editingSupplyId, setEditingSupplyId] = useState('')
  const [supplyDraft, setSupplyDraft] = useState<{
    bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
    storeShare: string; effectiveDate: string; active: boolean; lowStockThreshold: string; correctionReason: string
  }>()
  const [stock, setStock] = useState<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [alphabetLetter, setAlphabetLetter] = useState('')
  const [search, setSearch] = useState('')
  /** One letter bar (on the record's name) plus the search box (name and related names). */
  const shown = (name: string, ...related: string[]) => matchesAlphabetFilter(name, alphabetLetter) && matchesSearch(search, name, ...related)
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const creatorTitles = (creatorId: string) => books.filter((book) => book.creatorPartnerId === creatorId).map((book) => book.title)
  const setDestination = useAppStore((state) => state.setDestination)
  const editHistory = (entityType: string, entityId: string) => masterAudits
    .filter((audit) => audit.entityType === entityType && audit.entityId === entityId && audit.operation === `${entityType.toLowerCase()}-edited`)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))

  async function refresh() {
    setFairs(await new FairService(repository).list())
    setPartners(await new PartnerService(repository).list())
    const catalogue = await new BookService(repository).list()
    setBooks(catalogue.books)
    setSupplies(catalogue.supplies)
    setMasterAudits((await repository.getAll('AuditLog')) as Extract<EntityEnvelope, { type: 'AuditLog' }>[])
    const inventory = await new InventoryService(repository).availableStock()
    setStock(inventory)
  }

  useEffect(() => { void refresh() }, [])
  // New fairs and partners start from the shop's defaults in Settings.
  const [defaults, setDefaults] = useState(INITIAL_FORM_DEFAULTS)
  useEffect(() => {
    void new SettingsService(new LocalRepository()).get().then((settings) => {
      const next = { discount: String(settings.defaultDiscountBps / 100), share: String(settings.defaultStoreShareBps) }
      setDefaults(next)
      // Only replace a field the user has not touched yet (it still holds the built-in starting value).
      setFairDiscount((current) => current === INITIAL_FORM_DEFAULTS.discount ? next.discount : current)
      setShare((current) => current === INITIAL_FORM_DEFAULTS.share ? next.share : current)
    })
  }, [])

  async function addFair() {
    setError(''); setMessage('')
    try {
      await new FairService(repository).create({
        name: fairName.trim(), location: fairLocation.trim(), startDate: fairStart, endDate: fairEnd,
        status: 'active', defaultDiscountBps: Math.round(Number(fairDiscount) * 100),
        billBooks: [...new Set(fairBillBooks.split(',').map((code) => code.trim()).filter(Boolean))],
      })
      setFairName(''); setFairLocation(''); setFairBillBooks('A'); setFairDiscount(defaults.discount); setMessage('Fair saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair could not be saved') }
  }

  function editFair(fair: Extract<EntityEnvelope, { type: 'Fair' }>) {
    setEditingFairId(fair.id)
    setFairDraft({
      name: fair.name, location: fair.location, startDate: fair.startDate, endDate: fair.endDate,
      status: fair.status, defaultDiscount: String(fair.defaultDiscountBps / 100), billBooks: fair.billBooks.join(', '),
    })
    setFairCorrectionReason('')
    setError('')
  }

  async function saveFair(fair: Extract<EntityEnvelope, { type: 'Fair' }>) {
    if (!fairDraft) return
    const billBooks = [...new Set(fairDraft.billBooks.split(',').map((code) => code.trim()).filter(Boolean))]
    if (!billBooks.length) {
      setMessage('Keep at least one bill book series for each fair.')
      return
    }
    setError(''); setMessage('')
    try {
      await new FairService(repository).update({
        ...fair, name: fairDraft.name.trim(), location: fairDraft.location.trim(),
        startDate: fairDraft.startDate, endDate: fairDraft.endDate, status: fairDraft.status,
        defaultDiscountBps: Math.round(Number(fairDraft.defaultDiscount) * 100), billBooks,
      }, fairCorrectionReason)
      setEditingFairId(''); setFairDraft(undefined); setFairCorrectionReason('')
      setMessage(`Fair ${fairDraft.name} updated.`)
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair could not be updated') }
  }

  function cancelFairEdit() {
    setEditingFairId(''); setFairDraft(undefined); setFairCorrectionReason('')
  }

  function editPartner(partner: Extract<EntityEnvelope, { type: 'Partner' }>) {
    setEditingPartnerId(partner.id)
    setName(partner.name)
    setPartnerType(partner.partnerType)
    setShare(String(partner.defaultStoreShareBps))
    setPartnerContact(partner.contact)
    setPartnerNotes(partner.notes)
    setPartnerActive(partner.active)
    setPartnerCorrectionReason('')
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
          active: partnerActive,
        }, partnerCorrectionReason)
      } else {
        await partnerService.create({
          name: name.trim(), partnerType, contact: partnerContact.trim(), notes: partnerNotes.trim(),
          defaultStoreShareBps: Number(share), active: partnerActive,
        })
      }
      setName(''); setPartnerContact(''); setPartnerNotes(''); setShare(defaults.share); setEditingPartnerId('')
      setPartnerActive(true); setPartnerCorrectionReason('')
      setMessage(existing ? 'Partner updated.' : 'Partner saved.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Partner could not be saved')
    }
  }

  function editBook(book: Extract<EntityEnvelope, { type: 'Book' }>) {
    setEditingBookId(book.id)
    setTitle(book.title)
    setCreatorId(book.creatorPartnerId)
    setIsbn(book.isbn)
    setEdition(book.edition)
    setBookActive(book.active)
    setBookCorrectionReason('')
    setError('')
  }

  function cancelBookEdit() {
    setEditingBookId(''); setBookCorrectionReason('')
    setTitle(''); setCreatorId(''); setIsbn(''); setEdition(''); setBookActive(true)
  }

  async function addBook() {
    if (!title.trim() || !creatorId) return
    setError(''); setMessage('')
    try {
      const service = new BookService(repository)
      const existing = books.find((book) => book.id === editingBookId)
      if (editingBookId && !existing) throw new Error('Book not found')
      if (existing) {
        await service.updateBook({
          ...existing, title: title.trim(), creatorPartnerId: creatorId,
          isbn: isbn.trim(), edition: edition.trim(), active: bookActive,
        }, bookCorrectionReason)
      } else {
        await service.createBook({
          title: title.trim(), creatorPartnerId: creatorId, isbn: isbn.trim(),
          edition: edition.trim(), active: bookActive,
        })
      }
      setTitle(''); setIsbn(''); setEdition(''); setBookActive(true); setEditingBookId(''); setBookCorrectionReason('')
      setMessage(existing ? 'Book updated.' : 'Book saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Book could not be saved') }
  }

  async function addSupply() {
    if (!supplyBookId || !supplyPartnerId || !supplyMrp) return
    setError(''); setMessage('')
    try {
      const mrpPaise = Math.round(Number(supplyMrp) * 100)
      await new BookService(repository).createSupply({
        bookId: supplyBookId, settlementPartnerId: supplyPartnerId,
        mrpPaise,
        salePricePaise: supplySalePrice === '' ? Math.floor(mrpPaise * 0.9) : Math.round(Number(supplySalePrice) * 100),
        storeShareBps: Number(supplyShare),
        effectiveDate: supplyEffectiveDate, active: true,
      })
      setSupplyMrp(''); setSupplySalePrice(''); setSupplyEffectiveDate(todayLocal()); setMessage('Book supply saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Supply could not be saved') }
  }

  function chooseSupplyPartner(partnerId: string) {
    setSupplyPartnerId(partnerId)
    const partner = partners.find((item) => item.id === partnerId)
    if (partner) setSupplyShare(String(partner.defaultStoreShareBps))
  }

  function editSupply(supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) {
    const today = todayLocal()
    const prices = supplyPriceAtDate(supply, today)
    setEditingSupplyId(supply.id)
    setSupplyDraft({
      bookId: supply.bookId,
      settlementPartnerId: supply.settlementPartnerId,
      mrp: (prices.mrpPaise / 100).toFixed(2),
      salePrice: (prices.salePricePaise / 100).toFixed(2),
      storeShare: String(supply.storeShareBps / 100),
      effectiveDate: today < supply.effectiveDate ? supply.effectiveDate : today,
      active: supply.active,
      lowStockThreshold: supply.lowStockThreshold === undefined ? '' : String(supply.lowStockThreshold),
      correctionReason: '',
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
        active: supplyDraft.active,
        lowStockThreshold: supplyDraft.lowStockThreshold.trim() === '' ? undefined : Number(supplyDraft.lowStockThreshold),
        correctionReason: supplyDraft.correctionReason,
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
    <SearchBox value={search} onChange={setSearch} />
    <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {tab === 'fair' && <>
      <section className="panel form-grid"><h2>Create fair</h2>
        <label>Name<input required value={fairName} onChange={(event) => setFairName(event.target.value)} /></label>
        <label>Location<input value={fairLocation} onChange={(event) => setFairLocation(event.target.value)} /></label>
        <label>Bill books / series (comma separated)<input value={fairBillBooks} onChange={(event) => setFairBillBooks(event.target.value)} placeholder="A, B, Online" /></label>
        <label>Start date<input type="date" value={fairStart} onChange={(event) => setFairStart(event.target.value)} /></label>
        <label>End date<input type="date" value={fairEnd} onChange={(event) => setFairEnd(event.target.value)} /></label>
        <label>Default discount (%)<input type="number" min="0" max="100" step="0.01" value={fairDiscount} onChange={(event) => setFairDiscount(event.target.value)} /></label>
        <button className="primary" onClick={addFair}>Save fair</button>
      </section>
      <section className="list-panel"><h2>Fairs</h2>{fairs.length === 0 ? <p>No fairs added.</p> : sortByName(fairs, (fair) => fair.name).filter((fair) => shown(fair.name)).map((fair) => {
        const editing = editingFairId === fair.id && fairDraft
        return <div className={`fair-row${editing ? ' editing' : ''}`} key={fair.id}>
          {editing ? <>
            <label>Name<input value={fairDraft.name} onChange={(event) => setFairDraft({ ...fairDraft, name: event.target.value })} /></label>
            <label>Location<input value={fairDraft.location} onChange={(event) => setFairDraft({ ...fairDraft, location: event.target.value })} /></label>
            <label>Start date<input type="date" value={fairDraft.startDate} onChange={(event) => setFairDraft({ ...fairDraft, startDate: event.target.value })} /></label>
            <label>End date<input type="date" value={fairDraft.endDate} onChange={(event) => setFairDraft({ ...fairDraft, endDate: event.target.value })} /></label>
            <label>Status<select value={fairDraft.status} onChange={(event) => setFairDraft({ ...fairDraft, status: event.target.value as 'active' | 'closed' })}><option value="active">Active</option><option value="closed">Closed</option></select></label>
            <label>Default discount (%)<input type="number" min="0" max="100" step="0.01" value={fairDraft.defaultDiscount} onChange={(event) => setFairDraft({ ...fairDraft, defaultDiscount: event.target.value })} /></label>
            <label>Bill books / series<input value={fairDraft.billBooks} onChange={(event) => setFairDraft({ ...fairDraft, billBooks: event.target.value })} /></label>
            <label>Reason for correction<input value={fairCorrectionReason} onChange={(event) => setFairCorrectionReason(event.target.value)} /></label>
            <button className="primary" disabled={!fairCorrectionReason.trim()} onClick={() => void saveFair(fair)}>Save fair</button>
            <button className="secondary" onClick={cancelFairEdit}>Cancel</button>
          </> : <>
            <div><strong>{fair.name}</strong><small>{fair.startDate} – {fair.endDate} · {fair.status} · {fair.billBooks.join(', ')}</small>{editHistory('Fair', fair.id).map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</div>
            <span>{fair.location}</span>
            <button className="secondary" onClick={() => editFair(fair)}>Edit fair</button>
          </>}
        </div>
      })}{fairs.length > 0 && !fairs.some((fair) => shown(fair.name)) && <p>No fairs match this filter.</p>}</section>
    </>}
    {tab === 'creators' && <section className="creator-grid">
      {sortByName(partners.filter((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'), (creator) => creator.name).filter((creator) => shown(creator.name, ...creatorTitles(creator.id))).map((creator) => {
        const creatorBooks = sortByName(books.filter((book) => book.creatorPartnerId === creator.id), (book) => book.title)
        const creatorSupplies = supplies.filter((supply) => creatorBooks.some((book) => book.id === supply.bookId))
        return <article className="creator-card" key={creator.id}>
          <div className="creator-card-header static"><span><strong>{creator.name}</strong><small>{creatorBooks.length} books · {creatorSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} available</small></span></div>
          <div className="creator-card-body">
            {creatorBooks.map((book) => <div className="creator-book" key={book.id}>
              <strong>{book.title}</strong>
              {sortByName(creatorSupplies.filter((supply) => supply.bookId === book.id), (supply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? '').map((supply) => <div className="supply-meta" key={supply.id}>
                <span>{partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? 'Unknown supplier'} · MRP ₹{(supplyPriceAtDate(supply, todayLocal()).mrpPaise / 100).toFixed(2)} · Stock {stock[supply.id] ?? 0}</span>
                <span>Sale ₹{(supplyPriceAtDate(supply, todayLocal()).salePricePaise / 100).toFixed(2)}</span>
                <button className="secondary" onClick={() => { editSupply(supply); setTab('supplies') }}>Edit supply</button>
              </div>)}
            </div>)}
            {creatorBooks.length === 0 && <p>No books registered.</p>}
            <div className="creator-actions"><button className="secondary" onClick={() => setDestination('inventory')}>Receive / count stock</button><button className="secondary" onClick={() => setDestination('sales')}>Record a sale</button></div>
          </div>
        </article>
      })}
      {partners.some((partner) => partner.partnerType === 'creator' || partner.partnerType === 'mixed') && !partners.some((partner) => (partner.partnerType === 'creator' || partner.partnerType === 'mixed') && shown(partner.name, ...creatorTitles(partner.id))) && <p>No creators match this filter.</p>}
    </section>}
    {tab === 'partners' && <>
      <section className="panel form-grid"><h2>{editingPartnerId ? 'Edit partner' : 'Add partner'}</h2>
        <label>Name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Type<select value={partnerType} onChange={(event) => setPartnerType(event.target.value as typeof partnerType)}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></label>
        <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(share) / 100} onChange={(event) => setShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
        <label>Contact<input value={partnerContact} onChange={(event) => setPartnerContact(event.target.value)} /></label>
        <label>Notes<input value={partnerNotes} onChange={(event) => setPartnerNotes(event.target.value)} /></label>
        <label>Active<select value={partnerActive ? 'yes' : 'no'} onChange={(event) => setPartnerActive(event.target.value === 'yes')}><option value="yes">Active</option><option value="no">Inactive</option></select></label>
        {editingPartnerId && <label>Reason for correction<input value={partnerCorrectionReason} onChange={(event) => setPartnerCorrectionReason(event.target.value)} /></label>}
        <button className="primary" disabled={Boolean(editingPartnerId) && !partnerCorrectionReason.trim()} onClick={() => void savePartner()}>{editingPartnerId ? 'Save changes' : 'Save partner'}</button>
        {editingPartnerId && <button className="secondary" onClick={() => { setEditingPartnerId(''); setName(''); setPartnerContact(''); setPartnerNotes(''); setShare(defaults.share); setPartnerActive(true); setPartnerCorrectionReason('') }}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Partners</h2>{partners.length === 0 ? <p>No partners added.</p> : sortByName(partners, (partner) => partner.name).filter((partner) => shown(partner.name)).map((partner) => <div className="list-row" key={partner.id}><span><strong>{partner.name}</strong><small>{partner.partnerType} · {partner.active ? 'Active' : 'Inactive'}</small>{editHistory('Partner', partner.id).map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" aria-label={`Edit ${partner.name}`} onClick={() => editPartner(partner)}>Edit</button></div>)}{partners.length > 0 && !partners.some((partner) => shown(partner.name)) && <p>No partners match this filter.</p>}</section>
    </>}
    {tab === 'books' && <>
      <section className="panel form-grid"><h2>{editingBookId ? 'Edit book' : 'Add book'}</h2>
        <label>Title<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Creator<select value={creatorId} onChange={(event) => setCreatorId(event.target.value)}><option value="">Select creator</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>ISBN<input value={isbn} onChange={(event) => setIsbn(event.target.value)} /></label>
        <label>Edition<input value={edition} onChange={(event) => setEdition(event.target.value)} /></label>
        <label>Active<select value={bookActive ? 'yes' : 'no'} onChange={(event) => setBookActive(event.target.value === 'yes')}><option value="yes">Active</option><option value="no">Inactive</option></select></label>
        {editingBookId && <label>Reason for correction<input value={bookCorrectionReason} onChange={(event) => setBookCorrectionReason(event.target.value)} /></label>}
        <button className="primary" onClick={addBook} disabled={!creatorId || (Boolean(editingBookId) && !bookCorrectionReason.trim())}>{editingBookId ? 'Save changes' : 'Save book'}</button>
        {editingBookId && <button className="secondary" onClick={cancelBookEdit}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Books</h2>{books.length === 0 ? <p>No books added.</p> : sortByName(books, (book) => book.title).filter((book) => shown(book.title, partners.find((partner) => partner.id === book.creatorPartnerId)?.name ?? '')).map((book) => <div className="list-row" key={book.id}><span><strong>{book.title}</strong><small>{partners.find((partner) => partner.id === book.creatorPartnerId)?.name ?? 'Unknown creator'} · {book.edition || 'No edition'} · {book.active ? 'Active' : 'Inactive'}</small><small>{supplies.filter((supply) => supply.bookId === book.id).length} supplies</small>{editHistory('Book', book.id).map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => editBook(book)}>Edit</button></div>)}{books.length > 0 && !books.some((book) => shown(book.title, partners.find((partner) => partner.id === book.creatorPartnerId)?.name ?? '')) && <p>No books match this filter.</p>}</section>
    </>}
    {tab === 'supplies' && <>
      <section className="panel form-grid"><h2>Add stock supply</h2>
        <label>Book<select value={supplyBookId} onChange={(event) => setSupplyBookId(event.target.value)}><option value="">Select book</option>{sortByName(books, (book) => book.title).map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></label>
        <label>Settlement partner<select value={supplyPartnerId} onChange={(event) => chooseSupplyPartner(event.target.value)}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>MRP in rupees per copy<input required type="number" min="0" step="0.01" value={supplyMrp} onChange={(event) => setSupplyMrp(event.target.value)} /></label>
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
        return shown(bookTitle, partnerName) || shown(partnerName, bookTitle)
      }).map((supply) => {
        const book = books.find((item) => item.id === supply.bookId)
        const partner = partners.find((item) => item.id === supply.settlementPartnerId)
        const prices = supplyPriceAtDate(supply, todayLocal())
        return <div className="supply-entry" key={supply.id}>
          <div className="supply-meta"><strong>{book?.title ?? 'Unknown book'} · {partner?.name ?? 'Unknown partner'} · MRP ₹{(prices.mrpPaise / 100).toFixed(2)} · Sale ₹{(prices.salePricePaise / 100).toFixed(2)}</strong><span>{supply.active ? 'Active' : 'Inactive'}</span><button className="secondary" onClick={() => editingSupplyId === supply.id ? setEditingSupplyId('') : editSupply(supply)}>{editingSupplyId === supply.id ? 'Cancel' : 'Edit supply'}</button></div>
          {editHistory('BookSupply', supply.id).map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}
          {editingSupplyId === supply.id && supplyDraft && <div className="form-grid supply-editor">
            <label>Book<select value={supplyDraft.bookId} onChange={(event) => setSupplyDraft({ ...supplyDraft, bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
            <label>Settlement partner<select value={supplyDraft.settlementPartnerId} onChange={(event) => setSupplyDraft({ ...supplyDraft, settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
            <label>MRP (₹)<input type="number" min="0" step="0.01" value={supplyDraft.mrp} onChange={(event) => setSupplyDraft({ ...supplyDraft, mrp: event.target.value })} /></label>
            <label>Sale price (₹)<input type="number" min="0" step="0.01" value={supplyDraft.salePrice} onChange={(event) => setSupplyDraft({ ...supplyDraft, salePrice: event.target.value })} /></label>
            <label>OnlyCartoons share (%)<input type="number" min="0" max="100" step="0.01" value={supplyDraft.storeShare} onChange={(event) => setSupplyDraft({ ...supplyDraft, storeShare: event.target.value })} /></label>
            <label>Prices apply from<input type="date" value={supplyDraft.effectiveDate} onChange={(event) => setSupplyDraft({ ...supplyDraft, effectiveDate: event.target.value })} /></label>
            <label>Active<select value={supplyDraft.active ? 'yes' : 'no'} onChange={(event) => setSupplyDraft({ ...supplyDraft, active: event.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Inactive</option></select></label>
            <label>Low-stock alert at (blank = shop default)<input type="number" min="0" inputMode="numeric" value={supplyDraft.lowStockThreshold} onChange={(event) => setSupplyDraft({ ...supplyDraft, lowStockThreshold: event.target.value })} /></label>
            <label>Reason for correction<input value={supplyDraft.correctionReason} onChange={(event) => setSupplyDraft({ ...supplyDraft, correctionReason: event.target.value })} /></label>
            <button className="primary" disabled={!supplyDraft.correctionReason.trim()} onClick={() => void saveSupply(supply)}>Save supply</button>
          </div>}
        </div>
      })}{supplies.length > 0 && !supplies.some((supply) => {
        const bookTitle = books.find((item) => item.id === supply.bookId)?.title ?? ''
        const partnerName = partners.find((item) => item.id === supply.settlementPartnerId)?.name ?? ''
        return shown(bookTitle, partnerName) || shown(partnerName, bookTitle)
      }) && <p>No supplies match this filter.</p>}</section>
    </>}
  </>
}

export default App
