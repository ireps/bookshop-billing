import { useEffect } from 'react'
import { repository } from './db/localRepository'
import { requestPersistentStorage } from './services/deviceStorage'
import { useAppStore } from './stores/appStore'
import Inventory from './features/Inventory'
import Sales from './features/Sales'
import FinanceArea from './features/Finance'
import Bills from './features/Bills'
import SettingsScreen from './features/Settings'
import Home from './features/Home'
import Partners from './features/partners/Partners'
import UpdatePrompt from './components/UpdatePrompt'
import { SettingsService } from './services/settings'
import type { Destination } from './domain/routes'

function App() {
  const { destination, setDestination, setStorageProtection, loadLastBackup, applyHash, setShopName } = useAppStore()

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


export default App
