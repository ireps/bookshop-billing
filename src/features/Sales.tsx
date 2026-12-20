import { useCallback, useEffect, useRef, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { FairService } from '../services/masterData'
import { InventoryService, SalesService } from '../services/transactions'
import { largestRemainderAllocation, supplyPriceAtDate } from '../domain/pricing'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import SearchBox from '../components/SearchBox'
import Toast from '../components/Toast'
import VoidBillDialog from '../components/VoidBillDialog'
import { matchesSearch } from '../domain/search'
import { changeDue } from '../domain/cash'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'
import { salesCatalog, type SalesCatalogGroup } from '../domain/catalog'
import { todayLocal } from '../domain/dates'

interface DraftLine {
  supply: Extract<EntityEnvelope, { type: 'BookSupply' }>
  quantity: number
  mrpUnitPaise: number
  saleUnitPaise: number
  bundleShareBps: number
}

export default function Sales() {
  const repository = new LocalRepository()
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [billBook, setBillBook] = useState('A')
  const [billNumber, setBillNumber] = useState('')
  const [date, setDate] = useState(todayLocal)
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [catalogGroups, setCatalogGroups] = useState<SalesCatalogGroup[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [lines, setLines] = useState<DraftLine[]>([])
  const [combo, setCombo] = useState('')
  const [customComboAllocation, setCustomComboAllocation] = useState(false)
  const [paymentMode, setPaymentMode] = useState<'cash' | 'online' | 'split'>('cash')
  const [cash, setCash] = useState('')
  const [online, setOnline] = useState('')
  const [onlineReference, setOnlineReference] = useState('')
  const [stock, setStock] = useState<Record<string, number>>({})
  const [bills, setBills] = useState<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>([])
  const [billAudits, setBillAudits] = useState<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>([])
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [expandedCreator, setExpandedCreator] = useState('')
  const [view, setView] = useState<'catalog' | 'cart'>('catalog')
  const [checkout, setCheckout] = useState(false)
  const [creatingBillBook, setCreatingBillBook] = useState(false)
  const [newBillBookCode, setNewBillBookCode] = useState('')
  const [editingBillId, setEditingBillId] = useState<string>()
  const [billCorrectionReason, setBillCorrectionReason] = useState('')
  const [originalLineQuantities, setOriginalLineQuantities] = useState<Record<string, number>>({})
  const [creatorLetter, setCreatorLetter] = useState('')
  const [search, setSearch] = useState('')
  const [cashReceived, setCashReceived] = useState('')
  const [voidingBill, setVoidingBill] = useState<Extract<EntityEnvelope, { type: 'SalesBill' }>>()
  const [voiding, setVoiding] = useState(false)
  // Where the cashier was before editing an old bill, so finishing the edit returns there.
  const [beforeEdit, setBeforeEdit] = useState<{ fairId: string; billBook: string; date: string }>()
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  async function refresh() {
    const all = await repository.getAll()
    const nextFairs = all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair')
    setFairs(nextFairs)
    if (!fairId) {
      const firstOpen = nextFairs.find((fair) => fair.status === 'active')
      if (firstOpen) setFairId(firstOpen.id)
    }
    const allBooks = all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book')
    const allSupplies = all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply')
    const allPartners = all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner')
    // Lookups (bill edits, cart lines) use every record; the catalogue only offers active, sellable ones.
    setBooks(allBooks)
    setSupplies(allSupplies)
    setPartners(allPartners)
    setCatalogGroups(salesCatalog({ partners: allPartners, books: allBooks, supplies: allSupplies }))
    setBills(all.filter((item): item is Extract<EntityEnvelope, { type: 'SalesBill' }> => item.type === 'SalesBill').sort((a, b) => b.enteredAt.localeCompare(a.enteredAt)))
    setBillAudits(all.filter((item): item is Extract<EntityEnvelope, { type: 'AuditLog' }> => item.type === 'AuditLog'))
    setStock(await new InventoryService(repository).availableStock(fairId || undefined))
  }
  useEffect(() => { void refresh() }, [fairId])

  const activeFair = fairs.find((fair) => fair.id === fairId)
  const billBooks = activeFair?.billBooks?.length ? activeFair.billBooks : ['A']
  // Closed fairs cannot take sales, so they are not offered (an edited bill's own fair stays listed so the form shows it).
  const fairOptions = sortByName(fairs.filter((fair) => fair.status === 'active' || fair.id === fairId), (fair) => fair.name)
  const creators = catalogGroups.map((group) => group.creator)
  const sellableSupplies = catalogGroups.flatMap((group) => group.books.flatMap((entry) => entry.supplies))
  const fairBills = bills.filter((bill) => bill.fairId === fairId)
  useEffect(() => {
    if (billBooks.length && !billBooks.includes(billBook)) setBillBook(billBooks[0])
  }, [billBooks.join('|'), billBook])
  useEffect(() => {
    if (!fairId || !billBook || editingBillId) return
    new SalesService(repository).nextBillNumber(fairId, billBook).then((nextNumber) => setBillNumber(String(nextNumber)))
  }, [fairId, billBook, editingBillId])

  const gross = lines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0)
  const regularTotal = lines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
  const net = combo !== '' ? Math.round(Number(combo) * 100) : regularTotal
  const bundleShareTotalBps = lines.reduce((sum, line) => sum + line.bundleShareBps, 0)
  const cartQuantity = (supplyId: string) => lines.find((line) => line.supply.id === supplyId)?.quantity ?? 0

  function creatorBooks(creatorId: string) {
    return catalogGroups.find((group) => group.creator.id === creatorId)?.books.map((entry) => entry.book) ?? []
  }

  function addLine(supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) {
    if (cartQuantity(supply.id) >= (stock[supply.id] ?? 0) + (originalLineQuantities[supply.id] ?? 0)) return
    const price = supplyPriceAtDate(supply, date)
    setLines((current) => {
      const existing = current.find((line) => line.supply.id === supply.id)
      return existing
        ? current.map((line) => line.supply.id === supply.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { supply, quantity: 1, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise, bundleShareBps: 0 }]
    })
  }

  function changeQuantity(supplyId: string, delta: number) {
    setLines((current) => current.flatMap((line) => {
      if (line.supply.id !== supplyId) return [line]
      const quantity = line.quantity + delta
      return quantity <= 0 ? [] : quantity <= (stock[supplyId] ?? 0) + (originalLineQuantities[supplyId] ?? 0) ? [{ ...line, quantity }] : [line]
    }))
  }

  function startNewBill() {
    if (beforeEdit) {
      setFairId(beforeEdit.fairId); setBillBook(beforeEdit.billBook); setDate(beforeEdit.date); setBeforeEdit(undefined)
    }
    setLines([]); setCombo(''); setCustomComboAllocation(false); setCash(''); setOnline(''); setOnlineReference('')
    setCheckout(false); setEditingBillId(undefined); setBillCorrectionReason(''); setOriginalLineQuantities({}); setCashReceived(''); setError(''); setView('catalog')
  }

  async function createBillBook() {
    const code = newBillBookCode.trim()
    if (!activeFair) return setError('Select a fair before creating a bill book')
    if (!code) return setError('Enter a name for the new bill book')
    if (billBooks.some((existing) => existing.toLowerCase() === code.toLowerCase())) return setError('That bill book already exists')
    try {
      await new FairService(repository).update({ ...activeFair, billBooks: [...billBooks, code] })
      setFairs((current) => current.map((fair) => fair.id === activeFair.id ? { ...fair, billBooks: [...billBooks, code] } : fair))
      setBillBook(code)
      setNewBillBookCode('')
      setCreatingBillBook(false)
      setMessage(`Bill book ${code} created.`)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill book could not be created')
    }
  }

  async function editBill(bill: Extract<EntityEnvelope, { type: 'SalesBill' }>) {
    const all = await repository.getAll()
    const oldLines = all.filter((item): item is Extract<EntityEnvelope, { type: 'SalesLine' }> => item.type === 'SalesLine' && item.billId === bill.id)
    const payments = all.filter((item): item is Extract<EntityEnvelope, { type: 'Payment' }> => item.type === 'Payment' && item.billId === bill.id)
    const paymentCash = payments.filter((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const paymentOnline = payments.filter((payment) => payment.paymentMode === 'online' || payment.paymentMode === 'split-online').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const nextLines: DraftLine[] = oldLines.flatMap((line) => {
      const supply = supplies.find((item) => item.id === line.bookSupplyId)
      return supply ? [{
        supply, quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise,
        saleUnitPaise: line.saleUnitPaise ?? supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9),
        bundleShareBps: line.bundleShareBpsSnapshot ?? 0,
      }] : []
    })
    setOriginalLineQuantities(Object.fromEntries(oldLines.map((line) => [line.bookSupplyId, line.quantity])))
    if (!beforeEdit) setBeforeEdit({ fairId, billBook, date })
    setFairId(bill.fairId); setBillBook(bill.billBookCode); setBillNumber(bill.billNumber); setDate(bill.businessDate)
    setLines(nextLines)
    const regular = nextLines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
    setCombo(regular === bill.netSalePaise && !bill.bundleAllocationType ? '' : (bill.netSalePaise / 100).toFixed(2))
    setCustomComboAllocation(bill.bundleAllocationType === 'custom')
    setPaymentMode(paymentCash && paymentOnline ? 'split' : paymentOnline ? 'online' : 'cash')
    setCash(paymentCash ? (paymentCash / 100).toFixed(2) : '')
    setOnline(paymentOnline ? (paymentOnline / 100).toFixed(2) : '')
    setOnlineReference(payments.find((payment) => payment.reference)?.reference ?? '')
    setEditingBillId(bill.id); setBillCorrectionReason(''); setCheckout(false); setView('cart'); setError('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function save() {
    if (savingRef.current) return
    setError(''); setMessage('')
    if (!fairId) return setError('Select an active fair')
    savingRef.current = true
    setSaving(true)
    try {
      const bill = await new SalesService(repository).saveSale({
        fairId, billBookCode: billBook, billNumber, businessDate: date,
        lines: lines.map((line) => {
          const book = books.find((item) => item.id === line.supply.bookId)
          return {
            bookSupplyId: line.supply.id,
            quantity: line.quantity,
            mrpUnitPaise: line.mrpUnitPaise,
            saleUnitPaise: line.saleUnitPaise,
            storeShareBps: line.supply.storeShareBps,
            bundleShareBps: combo !== '' && customComboAllocation ? line.bundleShareBps : undefined,
            bookId: line.supply.bookId,
            creatorPartnerId: book?.creatorPartnerId ?? '',
            settlementPartnerId: line.supply.settlementPartnerId,
          }
        }),
        comboPricePaise: combo !== '' ? net : undefined,
        paymentMode,
        cashPaise: paymentMode === 'split' ? Math.round(Number(cash) * 100) : undefined,
        onlinePaise: paymentMode === 'split' ? Math.round(Number(online) * 100) : undefined,
        onlineReference,
        editingBillId,
        correctionReason: editingBillId ? billCorrectionReason : undefined,
      })
      // Save & next bill: keep the fair, bill book and date (or go back to where the cashier was before editing
      // an old bill), clear the cart and move to the next bill number.
      const next = beforeEdit ?? { fairId, billBook, date }
      startNewBill()
      const savedText = `Bill ${bill.billNumber} ${editingBillId ? 'updated' : 'saved'}.`
      setMessage(savedText)
      try {
        const nextNumber = await new SalesService(repository).nextBillNumber(next.fairId, next.billBook)
        setBillNumber(String(nextNumber))
        setMessage(`${savedText} Next: bill ${next.billBook} · ${nextNumber}.`)
        await refresh()
      } catch {
        setError(`${savedText} The screen could not refresh; check the bill number before the next sale.`)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill not saved')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  async function voidBill(reason: string) {
    if (!voidingBill || voiding) return
    setError(''); setMessage('')
    setVoiding(true)
    try {
      await new SalesService(repository).voidSale(voidingBill.id, reason)
      setMessage(`Bill voided: ${voidingBill.billBookCode} · ${voidingBill.billNumber}. Stock and partner earnings were reversed.`)
      setVoidingBill(undefined)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be voided')
    } finally {
      setVoiding(false)
    }
  }

  const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
  const receiptCount = lines.reduce((sum, line) => sum + line.quantity, 0)
  const searching = search.trim() !== ''
  const visibleCreators = sortByName(creators, (creator) => creator.name).filter((creator) => matchesAlphabetFilter(creator.name, creatorLetter))
  const supplierName = (supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? ''
  const matchingSupplies = (book: Extract<EntityEnvelope, { type: 'Book' }>, creator: Extract<EntityEnvelope, { type: 'Partner' }>) =>
    sellableSupplies.filter((supply) => supply.bookId === book.id && matchesSearch(search, book.title, creator.name, supplierName(supply)))
  const cashDuePaise = paymentMode === 'split' ? Math.round(Number(cash || 0) * 100) : net
  const tenderedPaise = Math.round(Number(cashReceived) * 100)
  const tendered = cashReceived.trim() !== '' && Number.isSafeInteger(tenderedPaise) && tenderedPaise >= 0 ? changeDue(tenderedPaise, cashDuePaise) : undefined

  function setCustomAllocation(enabled: boolean) {
    setCustomComboAllocation(enabled)
    if (enabled) {
      const allocations = largestRemainderAllocation(
        lines.map((line) => line.quantity * line.mrpUnitPaise),
        10_000,
      )
      setLines((current) => current.map((line, index) => ({ ...line, bundleShareBps: allocations[index] })))
    }
  }

  function setLineBundleShare(supplyId: string, value: string) {
    const percent = Number(value)
    const basisPoints = Number.isFinite(percent) ? Math.min(10_000, Math.max(0, Math.round(percent * 100))) : 0
    setLines((current) => current.map((line) => line.supply.id === supplyId ? { ...line, bundleShareBps: basisPoints } : line))
  }

  return <>
    <header className="page-header sale-page-header"><div><p className="eyebrow">{editingBillId ? 'Edit saved bill' : view === 'catalog' ? 'Tap a book tile to add it' : 'Review your selections'}</p><h1>{editingBillId ? `Bill ${billNumber}` : view === 'cart' ? 'Your cart' : 'New sale'}</h1></div><div className="sale-header-actions"><button className="secondary" onClick={startNewBill}>New bill</button><button className="secondary" disabled={!activeFair} onClick={() => { setCreatingBillBook((current) => !current); setNewBillBookCode(''); setError('') }}>New bill book</button></div></header>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {voidingBill && <VoidBillDialog billLabel={`${voidingBill.billBookCode} · ${voidingBill.billNumber}`} busy={voiding} onConfirm={(reason) => void voidBill(reason)} onCancel={() => setVoidingBill(undefined)} />}
    {creatingBillBook && <section className="panel new-bill-book-form">
      <label>New bill book name<input autoFocus value={newBillBookCode} onChange={(event) => setNewBillBookCode(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void createBillBook() }} placeholder="For example, B or Online" /></label>
      <button className="primary" onClick={() => void createBillBook()}>Create bill book</button>
      <button className="secondary" onClick={() => { setCreatingBillBook(false); setNewBillBookCode('') }}>Cancel</button>
    </section>}

    {view === 'catalog' && <>
      <section className="panel sale-header">
        <label>Fair<select value={fairId} onChange={(event) => { setFairId(event.target.value); setBillBook(''); setBillNumber('') }}><option value="">Select fair</option>{fairOptions.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Bill book<select value={billBook} onChange={(event) => setBillBook(event.target.value)}>{sortByName(billBooks, (book) => book).map((book) => <option key={book} value={book}>{book}</option>)}</select></label>
        <label>Bill number<input inputMode="numeric" value={billNumber} onChange={(event) => setBillNumber(event.target.value)} /></label>
        <label>Sale date<input type="date" value={date} onChange={(event) => {
          const nextDate = event.target.value
          setDate(nextDate)
          setLines((current) => current.map((line) => {
            const price = supplyPriceAtDate(line.supply, nextDate)
            return { ...line, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise }
          }))
        }} /></label>
      </section>

      <h2 className="section-title">Choose books</h2>
      <SearchBox value={search} onChange={setSearch} />
      <AlphabetFilter label="Creator first letter" value={creatorLetter} onChange={setCreatorLetter} />
      <section className="creator-grid">
        {visibleCreators.map((creator) => {
          const creatorBookList = sortByName(creatorBooks(creator.id), (book) => book.title).filter((book) => matchingSupplies(book, creator).length > 0)
          if (!creatorBookList.length) return null
          const open = searching || expandedCreator === creator.id
          const creatorSupplyIds = creatorBookList.flatMap((book) => matchingSupplies(book, creator))
          return <article className="creator-card" key={creator.id}>
            <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(expandedCreator === creator.id ? '' : creator.id)}>
              <span><strong>{creator.name}</strong><small>{creatorBookList.length} books · {creatorSupplyIds.reduce((sum, idSupply) => sum + (stock[idSupply.id] ?? 0), 0)} available</small></span>
              <span>{open ? 'Close' : 'Browse'}</span>
            </button>
            {open && <div className="creator-card-body">
              <div className="book-tile-grid">
                {creatorBookList.flatMap((book) => sortByName(matchingSupplies(book, creator), (supply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? '').map((supply) => {
                  const quantity = cartQuantity(supply.id)
                  const available = stock[supply.id] ?? 0
                  const partner = partners.find((item) => item.id === supply.settlementPartnerId)
                  const price = supplyPriceAtDate(supply, date)
                  return <button className="book-tile" key={supply.id} disabled={available <= quantity} onClick={() => addLine(supply)}>
                    <strong>{book.title}</strong>
                    <small>{partner?.name ?? creator.name}</small>
                    <span>Sale {money(price.salePricePaise)}</span>
                    <small>{quantity > 0 ? `${quantity} in cart · ` : ''}{Math.max(0, available - quantity)} available</small>
                    <span className="tile-add-label">{available <= quantity ? 'Out of stock' : quantity > 0 ? '+ Add another' : '+ Add to cart'}</span>
                  </button>
                }))}
              </div>
              {creatorBookList.length === 0 && <p>No books set up for this creator.</p>}
            </div>}
          </article>
        })}
        {creators.length === 0 && <p>Add active books and supplies in Partners before recording sales.</p>}
        {creators.length > 0 && !visibleCreators.some((creator) => creatorBooks(creator.id).some((book) => matchingSupplies(book, creator).length > 0)) && <p>No books match this search.</p>}
      </section>
      {lines.length > 0 && <button className="cart-dock" onClick={() => { setView('cart'); setCheckout(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
        <span><strong>Cart</strong><small>{receiptCount} {receiptCount === 1 ? 'book' : 'books'} selected</small></span><strong>{money(net)} · View cart →</strong>
      </button>}
      <section className="list-panel">
        <h2>Recent bills</h2>
        {fairBills.slice(0, 15).map((bill) => {
          const edits = billAudits.filter((audit) => audit.entityType === 'SalesBill' && audit.entityId === bill.id && audit.operation === 'sales-bill-edited')
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          return <div className="list-row bill-row" key={bill.id}>
            <div><strong>{bill.billBookCode} · {bill.billNumber}</strong><small>{bill.businessDate} · {money(bill.netSalePaise)} · {bill.status}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</div>
            {bill.status === 'posted' && <div className="bill-actions"><button className="secondary" onClick={() => void editBill(bill)}>Edit</button><button className="secondary" onClick={() => setVoidingBill(bill)}>Void</button></div>}
          </div>
        })}
        {fairBills.length === 0 && <p>No bills recorded for this fair yet.</p>}
      </section>
    </>}

    {view === 'cart' && <section className="panel cart-screen">
      <div className="cart-heading"><div><h2>Selected books</h2><small>Bill {billBook} · {billNumber} · {date}</small></div><strong>{receiptCount} {receiptCount === 1 ? 'book' : 'books'}</strong></div>
      {lines.length === 0 ? <div className="empty-cart"><p>Your cart is empty.</p><button className="secondary" onClick={() => setView('catalog')}>Back to books</button></div> : sortByName(lines, (line) => books.find((book) => book.id === line.supply.bookId)?.title ?? '').map((line) => {
        const book = books.find((item) => item.id === line.supply.bookId)
        return <div className="cart-entry" key={line.supply.id}>
          <div className="cart-row">
            <div><strong>{book?.title ?? 'Book'}</strong><small>{money(line.saleUnitPaise)} each · {money(line.quantity * line.saleUnitPaise)}</small></div>
            <div className="quantity-control"><button aria-label={`Remove one ${book?.title}`} onClick={() => changeQuantity(line.supply.id, -1)}>−</button><output>{line.quantity}</output><button aria-label={`Add one ${book?.title}`} disabled={line.quantity >= (stock[line.supply.id] ?? 0) + (originalLineQuantities[line.supply.id] ?? 0)} onClick={() => changeQuantity(line.supply.id, 1)}>+</button></div>
            <button className="remove-link" onClick={() => setLines((current) => current.filter((item) => item.supply.id !== line.supply.id))}>Remove</button>
          </div>
          {combo !== '' && customComboAllocation && <div className="bundle-allocation-row">
            <label>{book?.title ?? 'Book'} pack share (%)<input type="number" min="0" max="100" step="0.01" value={(line.bundleShareBps / 100).toFixed(2)} onChange={(event) => setLineBundleShare(line.supply.id, event.target.value)} /></label>
          </div>}
        </div>
      })}
      {lines.length > 0 && <>
        {editingBillId && <label>Reason for correction<input value={billCorrectionReason} onChange={(event) => setBillCorrectionReason(event.target.value)} /></label>}
        <div className="totals"><span>Total MRP</span><strong>{money(gross)}</strong><span>Regular sale total</span><strong>{money(regularTotal)}</strong>{combo !== '' && <><span>Extra pack discount</span><strong>{money(Math.max(0, regularTotal - net))}</strong></>}<span>Customer pays</span><strong>{money(net)}</strong></div>
        <label>Combo pack price (optional)<input type="number" min="0" max={regularTotal / 100} step="0.01" value={combo} onChange={(event) => setCombo(event.target.value)} placeholder="Default sale prices apply" /></label>
        {combo !== '' && <>
          <label>Pack allocation<select value={customComboAllocation ? 'custom' : 'mrp'} onChange={(event) => setCustomAllocation(event.target.value === 'custom')}>
            <option value="mrp">Allocate by each book's MRP (default)</option>
            <option value="custom">Set an agreed percentage per book</option>
          </select></label>
          {customComboAllocation && <p className={bundleShareTotalBps === 10_000 ? 'success' : 'error'}>Book percentages: {(bundleShareTotalBps / 100).toFixed(2)}% of 100%</p>}
        </>}
        <div className="cart-screen-actions">
          <button className="secondary" onClick={() => setView('catalog')}>Add more books</button>
          <button className="primary" disabled={!fairId || !billNumber || !Number.isSafeInteger(net) || net < 0 || net > regularTotal || (combo !== '' && customComboAllocation && bundleShareTotalBps !== 10_000) || (Boolean(editingBillId) && !billCorrectionReason.trim())} onClick={() => setCheckout(true)}>Continue to checkout</button>
        </div>
      </>}
    </section>}

    {checkout && view === 'cart' && lines.length > 0 && <section className="checkout-panel">
      <h2>Checkout and review</h2>
      <p>Bill {billBook} · {billNumber} · {date}</p>
      <div className="totals"><span>Total MRP</span><strong>{money(gross)}</strong><span>Customer pays</span><strong>{money(net)}</strong></div>
      <div className="segmented">
        <button className={paymentMode === 'cash' ? 'active' : ''} onClick={() => setPaymentMode('cash')}>Cash</button>
        <button className={paymentMode === 'online' ? 'active' : ''} onClick={() => setPaymentMode('online')}>Online</button>
        <button className={paymentMode === 'split' ? 'active' : ''} onClick={() => setPaymentMode('split')}>Split payment</button>
      </div>
      {paymentMode !== 'online' && <div className="cash-tendered">
        <label>Cash received (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} placeholder={money(cashDuePaise)} /></label>
        {tendered && <strong className={tendered.shortPaise ? 'error' : 'success'}>{tendered.shortPaise ? `${money(tendered.shortPaise)} short` : `Change due ${money(tendered.changePaise)}`}</strong>}
      </div>}
      {paymentMode === 'online' && <label>Online reference (optional)<input value={onlineReference} onChange={(event) => setOnlineReference(event.target.value)} /></label>}
      {paymentMode === 'split' && <div className="form-grid">
        <label>Cash amount (₹)<input type="number" min="0" step="0.01" value={cash} onChange={(event) => { setCash(event.target.value); setOnline((Math.max(0, net - Math.round(Number(event.target.value || 0) * 100)) / 100).toFixed(2)) }} /></label>
        <label>Online remainder (₹)<input type="number" min="0" step="0.01" value={online} onChange={(event) => setOnline(event.target.value)} /></label>
      </div>}
      <p className="checkout-note">{customComboAllocation ? 'The combo price is split using the agreed per-book percentages. Creator earnings then follow each supply’s stored store-share percentage.' : 'The combo price is allocated by each book’s share of total MRP. Creator earnings follow each supply’s stored store-share percentage.'}</p>
      <div className="checkout-actions"><button className="secondary" onClick={() => setCheckout(false)}>Back to cart</button><button className="primary" disabled={saving || (Boolean(editingBillId) && !billCorrectionReason.trim())} onClick={() => void save()}>{saving ? 'Saving…' : editingBillId ? 'Save bill changes' : 'Save & next bill'}</button></div>
    </section>}
  </>
}
