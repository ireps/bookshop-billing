import { useEffect, useState } from 'react'
import { repository } from '../db/localRepository'
import { todayLocal } from '../domain/dates'
import { useAppStore } from '../stores/appStore'
import { storageClass, storageMessage } from '../components/storageMessage'
import { ReportService, type HomeFair } from '../services/reports'
import { DEFAULT_SETTINGS, SettingsService, backupDue } from '../services/settings'

const LOW_STOCK_SHOWN = 8

function Home() {
  const { setDestination, openInventory, storageProtection, lastBackupAt, shopName } = useAppStore()
  const [fairs, setFairs] = useState<HomeFair[]>()
  const [reminderDays, setReminderDays] = useState(DEFAULT_SETTINGS.backupReminderDays)
  useEffect(() => {
    let cancelled = false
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
      <p className={storageClass(storageProtection, !due)}>{storageMessage(storageProtection, !due)}</p>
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

export default Home
