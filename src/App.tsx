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
import ErrorBoundary from './components/ErrorBoundary'
import { installTouchViewportFix } from './lib/touchViewport'
import { SettingsService } from './services/settings'
import type { Destination } from './domain/routes'
import { House, Package, ReceiptText, Settings, ShoppingCart, Users, Wallet, type LucideIcon } from 'lucide-react'
import { cn } from './lib/utils'
import { SECTION_COLOURS } from './lib/sections'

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

  useEffect(() => installTouchViewportFix(), [])
  // A reload after an update is allowed once; after the app has run fine for a while, allow it again for a later update.
  useEffect(() => {
    const timer = setTimeout(() => sessionStorage.removeItem('onlycartoons.reloadedForUpdate'), 15_000)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    loadLastBackup()
    let cancelled = false
    void requestPersistentStorage().then((status) => { if (!cancelled) setStorageProtection(status) })
    return () => { cancelled = true }
  }, [setStorageProtection, loadLastBackup])

  return (
    <div className="min-h-screen side:pl-60">
      <aside aria-label="Primary navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card side:inset-y-0 side:right-auto side:left-0 side:w-60 side:border-t-0 side:border-r">
        <div className="hidden px-5 pt-6 pb-4 side:block">
          <p className="text-lg font-semibold tracking-tight">{shopName}</p>
          <p className="text-xs text-muted-foreground">Bookshop billing</p>
        </div>
        <nav className="grid grid-cols-7 side:grid-cols-1 side:gap-1 side:px-3">
          {NAV.map(([key, label, Icon]) => (
            <button key={key} type="button" aria-current={destination === key ? 'page' : undefined} onClick={() => setDestination(key)}
              className={cn('flex cursor-pointer flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground side:h-10 side:flex-row side:gap-3 side:rounded-md side:px-3 side:py-0 side:text-sm',
                'hover:text-foreground side:hover:bg-accent', destination === key && cn('active font-semibold', SECTION_COLOURS[key].active))}>
              <Icon className={cn('size-5 side:size-4', SECTION_COLOURS[key].icon)} aria-hidden />{label}
            </button>
          ))}
        </nav>
      </aside>
      <main data-section={destination} className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 md:px-8 md:pt-8 side:pb-12">
        <UpdatePrompt />
        {/* Keyed by screen, so opening another screen clears an error. */}
        <ErrorBoundary key={destination} onHome={() => setDestination('home')}>
        <Suspense fallback={<p className="text-sm text-muted-foreground" role="status">Loading…</p>}>
        {destination === 'home' && <Home />}
        {destination === 'partners' && <Partners />}
        {destination === 'sales' && <Sales />}
        {destination === 'inventory' && <Inventory />}
        {destination === 'bills' && <Bills />}
        {destination === 'finance' && <FinanceArea onLock={() => setDestination('home')} />}
        {destination === 'settings' && <SettingsScreen />}
        </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}

export default App
