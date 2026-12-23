import { useEffect, useState } from 'react'
import { repository } from '../db/localRepository'
import { todayLocal } from '../domain/dates'
import { useAppStore } from '../stores/appStore'
import { storageClass, storageMessage } from '../components/storageMessage'
import { ReportService, type HomeFair } from '../services/reports'
import { DEFAULT_SETTINGS, SettingsService, backupDue } from '../services/settings'
import { BookSearch, ChevronRight, ClipboardList, Flag, PauseCircle, PackagePlus, ReceiptText, ShieldAlert, ShieldCheck, ShoppingCart, type LucideIcon } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import { Card, CardTitle } from '../components/ui/card'
import { Alert } from '../components/ui/alert'
import { Badge } from '../components/ui/badge'
import { cn } from '../lib/utils'
import { SECTION_COLOURS } from '../lib/sections'
import type { Destination } from '../domain/routes'

const LOW_STOCK_SHOWN = 8

function Home() {
  const { setDestination, openInventory, openFlaggedBills, storageProtection, lastBackupAt, shopName } = useAppStore()
  const [flagged, setFlagged] = useState({ review: 0, pending: 0 })
  const [parked, setParked] = useState(0)
  const [fairs, setFairs] = useState<HomeFair[]>()
  const [reminderDays, setReminderDays] = useState(DEFAULT_SETTINGS.backupReminderDays)
  useEffect(() => {
    let cancelled = false
    void Promise.all([new ReportService(repository).homeSnapshot(todayLocal()), new SettingsService(repository).get(), repository.getAll('SalesBill'), repository.getAll('ParkedBill')]).then(([snapshot, settings, bills, parkedBills]) => {
      if (cancelled) return
      setParked(parkedBills.length)
      const reviews = bills.flatMap((bill) => bill.type === 'SalesBill' && bill.review ? [bill.review] : [])
      setFlagged({ review: reviews.filter((review) => review.kind !== 'pending').length, pending: reviews.filter((review) => review.kind === 'pending').length })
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
    <PageHeader title={shopName} description={`Today · ${todayLocal()}`} />
    <div className="grid gap-6">
      <section className="grid gap-4 sm:grid-cols-2" aria-label="Open fairs">
        {fairs?.map(({ fair, billsToday, booksToday, lowStock }) => <Card key={fair.id} className="fair-today border-t-4 border-t-teal-500" aria-label={`${fair.name} today`} role="article">
          <CardTitle>{fair.name}</CardTitle>
          <div className="grid grid-cols-2 gap-4">
            <div><div aria-hidden><p className="text-2xl font-semibold text-sky-700">{billsToday}</p><p className="text-sm text-muted-foreground">{billsToday === 1 ? 'bill' : 'bills'} today</p></div><span className="sr-only">{plural(billsToday, 'bill', 'bills')} today</span></div>
            <div><div aria-hidden><p className="text-2xl font-semibold text-orange-700">{booksToday}</p><p className="text-sm text-muted-foreground">{booksToday === 1 ? 'book' : 'books'} sold today</p></div><span className="sr-only">{plural(booksToday, 'book', 'books')} sold today</span></div>
          </div>
          {lowStock.length === 0 ? <p className="text-sm text-muted-foreground">No books are low on stock.</p> : <div className="grid gap-2">
            <h3 className="text-sm font-medium">Low stock</h3>
            <ul className="low-stock-list grid gap-1 text-sm">{lowStock.slice(0, LOW_STOCK_SHOWN).map((item) => <li key={item.bookSupplyId} className="flex items-center justify-between gap-2">
              <span aria-hidden>{item.title} <span className="text-muted-foreground">({item.supplierName})</span></span><Badge variant="warning" aria-hidden>{item.quantity} left</Badge>
              <span className="sr-only">{item.title} ({item.supplierName}): {item.quantity} left</span>
            </li>)}</ul>
            {lowStock.length > LOW_STOCK_SHOWN && <p className="text-sm text-muted-foreground">and {lowStock.length - LOW_STOCK_SHOWN} more. See Finance → Reports → Stock for the reorder list.</p>}
          </div>}
        </Card>)}
        {fairs?.length === 0 && <Card><p className="text-sm text-muted-foreground">No open fair. Create one in Settings → Fairs.</p></Card>}
      </section>
      {parked > 0 && <button type="button" onClick={() => setDestination('sales')}
        className="flex cursor-pointer items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-left transition-colors hover:bg-warning/15">
        <PauseCircle className="size-5 shrink-0 text-warning" aria-hidden />
        <span className="grid flex-1 gap-0.5"><strong className="font-medium">{plural(parked, 'parked bill', 'parked bills')}</strong><span className="text-sm text-muted-foreground">Their numbers are kept. Finish them in Sales.</span></span>
        <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
      </button>}
      {flagged.review + flagged.pending > 0 && <button type="button" onClick={openFlaggedBills}
        className="flex cursor-pointer items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-left transition-colors hover:bg-warning/15">
        <Flag className="size-5 shrink-0 text-warning" aria-hidden />
        <span className="grid flex-1 gap-0.5"><strong className="font-medium">{[flagged.review > 0 && `${plural(flagged.review, 'bill', 'bills')} to review`, flagged.pending > 0 && `${flagged.pending} pending`].filter(Boolean).join(' · ')}</strong><span className="text-sm text-muted-foreground">Open them in Bills</span></span>
        <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
      </button>}
      <Alert variant={due || storageClass(storageProtection, !due) === 'error' ? 'warning' : 'default'} className="data-safety grid-cols-[auto_1fr] gap-x-3">
        {due || storageClass(storageProtection, !due) === 'error' ? <ShieldAlert className="size-5 text-warning" aria-hidden /> : <ShieldCheck className="size-5 text-success" aria-hidden />}
        <div className="grid gap-1">
          <p className={cn(storageClass(storageProtection, !due))}>{storageMessage(storageProtection, !due)}</p>
          <p className={due ? 'error' : 'text-muted-foreground'}>{backupText}</p>
        </div>
      </Alert>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Quick actions">
        {([
          ['Record a sale', 'Enter a physical bill', ShoppingCart, 'sales', () => setDestination('sales')],
          ['Find a bill', 'Check, return books or void', ReceiptText, 'bills', () => setDestination('bills')],
          ['Receive books', 'Add supplied stock', PackagePlus, 'inventory', () => openInventory('receive')],
          ['Add stock count', 'Correct an inventory count', ClipboardList, 'inventory', () => openInventory('count')],
          ['Partners & books', 'Find a partner or book, change prices', BookSearch, 'partners', () => setDestination('partners')],
        ] as [string, string, LucideIcon, Destination, () => void][]).map(([title, text, Icon, section, go]) => <button key={title} type="button" onClick={go}
          className="flex cursor-pointer items-center gap-4 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:bg-accent">
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', SECTION_COLOURS[section].soft)}><Icon className="size-5" aria-hidden /></span>
          <span className="grid gap-0.5"><strong className="font-medium">{title}</strong><span className="text-sm text-muted-foreground">{text}</span></span>
        </button>)}
      </section>
    </div>
  </>
}

export default Home
