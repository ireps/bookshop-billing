import { lazy, Suspense, useEffect } from 'react'
import { repository } from './db/localRepository'
import { requestPersistentStorage } from './services/deviceStorage'
import { useAppStore } from './stores/appStore'
import Home from './features/Home'
// Other screens load when first opened. The service worker precaches every file, so this works offline.
const Inventory = lazy(() => import('./features/Inventory'))
const Sales = lazy(() => import('./features/Sales'))
const FinanceArea = lazy(() => import('./features/Finance'))
const Bills = lazy(() => import('./features/Bills'))
const SettingsScreen = lazy(() => import('./features/Settings'))
const Partners = lazy(() => import('./features/partners/Partners'))
import UpdatePrompt from './components/UpdatePrompt'
import { SettingsService } from './services/settings'
import type { Destination } from './domain/routes'
import { House, Package, ReceiptText, Settings, ShoppingCart, Users, Wallet, type LucideIcon } from 'lucide-react'
import { cn } from './lib/utils'

const NAV: [Destination, string, LucideIcon][] = [
  ['home', 'Home', House],
  ['sales', 'Sales', ShoppingCart],
  ['bills', 'Bills', ReceiptText],
  ['inventory', 'Inventory', Package],
  ['partners', 'Partners', Users],
  ['finance', 'Finance', Wallet],
  ['settings', 'Settings', Settings],
]

function App() {
  const { destination, setDestination, setStorageProtection, loadLastBackup, applyHash, setShopName, shopName } = useAppStore()

  useEffect(() => {
    let cancelled = false
    void new SettingsService(repository).get().then((settings) => { if (!cancelled) setShopName(settings.shopName) })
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
    <div className="min-h-screen md:pl-60">
      <aside aria-label="Primary navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card md:inset-y-0 md:right-auto md:left-0 md:w-60 md:border-t-0 md:border-r">
        <div className="hidden px-5 pt-6 pb-4 md:block">
          <p className="text-lg font-semibold tracking-tight">{shopName}</p>
          <p className="text-xs text-muted-foreground">Bookshop billing</p>
        </div>
        <nav className="grid grid-cols-7 md:grid-cols-1 md:gap-1 md:px-3">
          {NAV.map(([key, label, Icon]) => (
            <button key={key} type="button" aria-current={destination === key ? 'page' : undefined} onClick={() => setDestination(key)}
              className={cn('flex cursor-pointer flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground md:h-10 md:flex-row md:gap-3 md:rounded-md md:px-3 md:py-0 md:text-sm',
                'hover:text-foreground md:hover:bg-accent', destination === key && 'active text-primary md:bg-accent md:text-accent-foreground')}>
              <Icon className="size-5 md:size-4" aria-hidden />{label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 md:px-8 md:pt-8 md:pb-12">
        <UpdatePrompt />
        <Suspense fallback={<p className="text-sm text-muted-foreground" role="status">Loading…</p>}>
        {destination === 'home' && <Home />}
        {destination === 'partners' && <Partners />}
        {destination === 'sales' && <Sales />}
        {destination === 'inventory' && <Inventory />}
        {destination === 'bills' && <Bills />}
        {destination === 'finance' && <FinanceArea onLock={() => setDestination('home')} />}
        {destination === 'settings' && <SettingsScreen />}
        </Suspense>
      </main>
    </div>
  )
}

export default App
