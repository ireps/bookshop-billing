import { useEffect, useState } from 'react'
import { db } from './db/database'
import { EncryptedRepository } from './db/encryptedRepository'
import { FairService, PartnerService, BookService } from './services/masterData'
import { createVault, generateRecoveryPhrase, unlockWithPassphrase, unlockWithRecoveryPhrase, verifyFinancePin, rotateVaultSecrets } from './security/vault'
import { useAppStore } from './stores/appStore'
import type { EntityEnvelope } from './types/domain'
import Inventory from './features/Inventory'
import Sales from './features/Sales'
import FinanceArea from './features/Finance'

type Screen = 'home' | 'sales' | 'inventory' | 'partners' | 'finance'

function App() {
  const [initialized, setInitialized] = useState<boolean | null>(null)
  const { dek, setDek, destination, setDestination, financeUnlocked, unlockFinance, lockFinance, lockApp } = useAppStore()
  const [mode, setMode] = useState<'passphrase' | 'recovery'>('passphrase')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [newPassphrase, setNewPassphrase] = useState('')
  const [newPassphraseAgain, setNewPassphraseAgain] = useState('')
  const [pin, setPin] = useState('')
  const [pinAgain, setPinAgain] = useState('')
  const [recovery, setRecovery] = useState('')
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false)
  const [pinEntry, setPinEntry] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinFailures, setPinFailures] = useState(0)
  const [retryAt, setRetryAt] = useState(0)
  const [mustRotateRecovery, setMustRotateRecovery] = useState(false)
  const [newRecoveryPhrase, setNewRecoveryPhrase] = useState('')
  const [rotationConfirmed, setRotationConfirmed] = useState(false)
  const [pendingDek, setPendingDek] = useState<CryptoKey | null>(null)

  useEffect(() => {
    db.vaultMetadata.toCollection().first().then((vault) => setInitialized(Boolean(vault)))
    navigator.storage?.persist?.().catch(() => undefined)
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && useAppStore.getState().financeUnlocked) lockFinance()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [lockFinance])

  useEffect(() => {
    if (!financeUnlocked) return
    const timer = window.setInterval(() => {
      if (Date.now() - useAppStore.getState().financeUnlockedAt > 10 * 60 * 1000) lockFinance()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [financeUnlocked, lockFinance])

  async function setup() {
    setError('')
    if (newPassphrase !== newPassphraseAgain) return setError('The vault passphrases do not match.')
    if (pin !== pinAgain) return setError('The Finance PIN entries do not match.')
    try {
      const phrase = generateRecoveryPhrase()
      setRecovery(phrase)
      const result = await createVault(newPassphrase, pin, phrase)
      setPendingDek(result.dek)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Vault setup failed')
    }
  }

  async function unlock() {
    setError('')
    try {
      const key = mode === 'passphrase' ? await unlockWithPassphrase(secret) : await unlockWithRecoveryPhrase(secret)
      setDek(key)
      if (mode === 'recovery') {
        setMustRotateRecovery(true)
        setNewRecoveryPhrase(generateRecoveryPhrase())
      }
    } catch {
      setError('Vault not unlocked. Check the secret and try again.')
    }
  }

  async function submitFinancePin() {
    if (retryAt > Date.now()) return
    if (!dek) return
    if (await verifyFinancePin(dek, pinEntry)) {
      setPinEntry('')
      setPinError('')
      setPinFailures(0)
      unlockFinance()
    } else {
      const failures = pinFailures + 1
      setPinFailures(failures)
      setPinEntry('')
      setPinError('PIN not correct. Try again.')
      if (failures >= 5) setRetryAt(Date.now() + 30_000)
    }

  }

  async function finishRecoveryRotation() {
    if (!dek) return
    setError('')
    if (newPassphrase !== newPassphraseAgain) return setError('The vault passphrases do not match.')
    if (!rotationConfirmed) return setError('Confirm that you stored the new recovery phrase.')
    try {
      await rotateVaultSecrets(dek, newPassphrase, newRecoveryPhrase)
      setMustRotateRecovery(false)
      setNewPassphrase('')
      setNewPassphraseAgain('')
      setRotationConfirmed(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Vault update failed')
    }
  }

  if (initialized === null) return <main className="centered"><h1>Opening OnlyCartoons...</h1></main>

  if (!initialized) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>Create your local vault</h1>
          <p>Use at least six random words or a strong password-manager secret.</p>
          {recovery ? (
            <>
              <div className="warning">Write this recovery phrase down and keep it away from this iPad.</div>
              <div className="recovery-phrase">{recovery}</div>
              <label className="check"><input type="checkbox" checked={recoveryConfirmed} onChange={(event) => setRecoveryConfirmed(event.target.checked)} /> I have written down this recovery phrase.</label>
              {recoveryConfirmed && <button className="primary" onClick={() => { if (pendingDek) setDek(pendingDek); setInitialized(true); setDestination('home') }}>Continue to OnlyCartoons</button>}
            </>
          ) : (
            <>
              <label>Vault passphrase<input type="password" value={newPassphrase} onChange={(event) => setNewPassphrase(event.target.value)} /></label>
              <label>Repeat vault passphrase<input type="password" value={newPassphraseAgain} onChange={(event) => setNewPassphraseAgain(event.target.value)} /></label>
              <label>Six-digit Finance PIN<input className="pin-input" inputMode="numeric" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
              <label>Repeat Finance PIN<input className="pin-input" inputMode="numeric" maxLength={6} value={pinAgain} onChange={(event) => setPinAgain(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
              {error && <p className="error">{error}</p>}
              <button className="primary" onClick={setup}>Create vault</button>
            </>
          )}
        </section>
      </main>
    )
  }

  if (!dek) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>Unlock OnlyCartoons</h1>
          <div className="segmented"><button className={mode === 'passphrase' ? 'active' : ''} onClick={() => setMode('passphrase')}>Vault passphrase</button><button className={mode === 'recovery' ? 'active' : ''} onClick={() => setMode('recovery')}>Recovery phrase</button></div>
          <label>{mode === 'passphrase' ? 'Vault passphrase' : 'Recovery phrase'}<input type={mode === 'passphrase' ? 'password' : 'text'} value={secret} onChange={(event) => setSecret(event.target.value)} /></label>
          {error && <p className="error">{error}</p>}
          <button className="primary" onClick={unlock}>{mode === 'passphrase' ? 'Unlock app' : 'Recover and unlock'}</button>
        </section>
      </main>
    )
  }

  if (mustRotateRecovery) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>Secure the recovered vault</h1>
          <p>Create a new vault passphrase and store the new recovery phrase before continuing.</p>
          <label>New vault passphrase<input type="password" value={newPassphrase} onChange={(event) => setNewPassphrase(event.target.value)} /></label>
          <label>Repeat new passphrase<input type="password" value={newPassphraseAgain} onChange={(event) => setNewPassphraseAgain(event.target.value)} /></label>
          <div className="recovery-phrase">{newRecoveryPhrase}</div>
          <label className="check"><input type="checkbox" checked={rotationConfirmed} onChange={(event) => setRotationConfirmed(event.target.checked)} /> I have written down this new recovery phrase.</label>
          {error && <p className="error">{error}</p>}
          <button className="primary" onClick={finishRecoveryRotation}>Set new secrets</button>
        </section>
      </main>
    )
  }

  if (destination === 'finance' && !financeUnlocked) {
    return (
      <main className="auth-shell">
        <section className="pin-card">
          <h1>Finance PIN</h1>
          <p>This PIN protects financial screens. Sales and stock stay available.</p>
          <div className="pin-dots">{[0,1,2,3,4,5].map((index) => <span key={index}>{pinEntry[index] ? '•' : ''}</span>)}</div>
          {pinError && <p className="error">{pinError}</p>}
          {retryAt > Date.now() && <p>Please wait before another attempt.</p>}
          <div className="keypad">
            {['1','2','3','4','5','6','7','8','9','Clear','0','Back'].map((key) => (
              <button key={key} onClick={() => {
                if (key === 'Clear') setPinEntry('')
                else if (key === 'Back') setPinEntry((value) => value.slice(0, -1))
                else if (pinEntry.length < 6) setPinEntry((value) => value + key)
              }}>{key}</button>
            ))}
          </div>
          <button className="primary" disabled={pinEntry.length !== 6} onClick={submitFinancePin}>Unlock Finance</button>
          <button className="secondary" onClick={() => setDestination('home')}>Back to operations</button>
        </section>
      </main>
    )
  }

  return (
    <div className="app-shell">
      <aside className="nav-rail" aria-label="Primary navigation">
        <div className="brand">Only<br />Cartoons</div>
        {([
          ['home','Home'],['sales','Sales'],['inventory','Inventory'],['partners','Partners'],['finance','Finance 🔒'],
        ] as [Screen, string][]).map(([key,label]) => (
          <button key={key} className={destination === key ? 'active' : ''} onClick={() => setDestination(key)}>{label}</button>
        ))}
        <button className="lock-app" onClick={lockApp}>Lock app</button>
      </aside>
      <main className="content">
        {destination === 'home' && <Home />}
        {destination === 'partners' && <Partners />}
        {destination === 'sales' && <Sales />}
        {destination === 'inventory' && <Inventory />}
        {destination === 'finance' && financeUnlocked && <FinanceArea onLock={() => { lockFinance(); setDestination('home') }} />}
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
    <section className="panel"><h2>Active fair</h2><p>No fair has been created yet.</p></section>
  </>
}

function Partners() {
  const dek = useAppStore((state) => state.dek)
  const repository = dek ? new EncryptedRepository(dek) : null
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
    if (!repository) return
    const partnerService = new PartnerService(repository)
    const bookService = new BookService(repository)
    setFairs(await new FairService(repository).list())
    setPartners(await partnerService.list())
    const catalogue = await bookService.list()
    setBooks(catalogue.books)
    setSupplies(catalogue.supplies)
  }

  useEffect(() => { refresh() }, [dek])

  async function addPartner() {
    if (!repository || !name.trim()) return
    await new PartnerService(repository).create({
      name: name.trim(), partnerType, contact: '', notes: '',
      defaultStoreShareBps: Number(share), active: true,
    })
    setName(''); setMessage('Partner saved.')
    await refresh()
  }

  async function addBook() {
    if (!repository || !title.trim() || !creatorId) return
    await new BookService(repository).createBook({
      title: title.trim(), creatorPartnerId: creatorId, isbn: isbn.trim(), edition: '', active: true,
    })
    setTitle(''); setIsbn(''); setMessage('Book saved.')
    await refresh()
  }

  async function addFair() {
    if (!repository || !fairName.trim()) return
    await new FairService(repository).create({
      name: fairName.trim(), location: fairLocation.trim(), startDate: fairStart, endDate: fairEnd,
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A'],
    })
    setFairName(''); setFairLocation(''); setMessage('Fair saved.')
    await refresh()
  }

  async function addSupply() {
    if (!repository || !supplyBookId || !supplyPartnerId || !supplyMrp) return
    await new BookService(repository).createSupply({
      bookId: supplyBookId,
      settlementPartnerId: supplyPartnerId,
      mrpPaise: Math.round(Number(supplyMrp) * 100),
      storeShareBps: Number(supplyShare),
      effectiveDate: new Date().toISOString().slice(0, 10),
      active: true,
    })
    setSupplyMrp(''); setMessage('Book supply saved.')
    await refresh()
  }

  return <>
    <header className="page-header"><h1>Partners & books</h1></header>
    <div className="segmented"><button className={tab === 'fair' ? 'active' : ''} onClick={() => setTab('fair')}>Fairs</button><button className={tab === 'partners' ? 'active' : ''} onClick={() => setTab('partners')}>Partners</button><button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>Books</button><button className={tab === 'supplies' ? 'active' : ''} onClick={() => setTab('supplies')}>Supplies</button></div>
    {message && <p className="success">{message}</p>}
    {tab === 'fair' ? (
      <>
        <section className="panel form-grid">
          <h2>Create fair</h2>
          <label>Name<input value={fairName} onChange={(event) => setFairName(event.target.value)} /></label>
          <label>Location<input value={fairLocation} onChange={(event) => setFairLocation(event.target.value)} /></label>
          <label>Start date<input type="date" value={fairStart} onChange={(event) => setFairStart(event.target.value)} /></label>
          <label>End date<input type="date" value={fairEnd} onChange={(event) => setFairEnd(event.target.value)} /></label>
          <button className="primary" onClick={addFair}>Save fair</button>
        </section>
        <section className="list-panel"><h2>Fairs</h2>{fairs.length === 0 ? <p>No fairs added.</p> : fairs.map((fair) => <div className="list-row" key={fair.id}><strong>{fair.name}</strong><span>{fair.startDate} – {fair.endDate}</span></div>)}</section>
      </>
    ) : tab === 'partners' ? (
      <>
        <section className="panel form-grid">
          <h2>Add partner</h2>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Type<select value={partnerType} onChange={(event) => setPartnerType(event.target.value as typeof partnerType)}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></label>
          <label>OnlyCartoons share (%)<input type="number" min="0" max="100" value={Number(share) / 100} onChange={(event) => setShare(String(Math.round(Number(event.target.value) * 100)))} /></label>
          <button className="primary" onClick={addPartner}>Save partner</button>
        </section>
        <section className="list-panel"><h2>Partners</h2>{partners.length === 0 ? <p>No partners added.</p> : partners.map((partner) => <div className="list-row" key={partner.id}><strong>{partner.name}</strong><span>{partner.partnerType}</span></div>)}</section>
      </>
    ) : tab === 'books' ? (
      <>
        <section className="panel form-grid">
          <h2>Add book</h2>
          <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label>Creator<select value={creatorId} onChange={(event) => setCreatorId(event.target.value)}><option value="">Select creator</option>{partners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
          <label>ISBN<input value={isbn} onChange={(event) => setIsbn(event.target.value)} /></label>
          <button className="primary" onClick={addBook} disabled={!creatorId}>Save book</button>
        </section>
        <section className="list-panel"><h2>Books</h2>{books.length === 0 ? <p>No books added.</p> : books.map((book) => <div className="list-row" key={book.id}><strong>{book.title}</strong><span>{supplies.filter((supply) => supply.bookId === book.id).length} supplies</span></div>)}</section>
      </>
    ) : (
      <>
        <section className="panel form-grid">
          <h2>Add stock supply</h2>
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
      </>
    )}
  </>
}

export default App
