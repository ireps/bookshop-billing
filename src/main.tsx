import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { useUpdateStore } from './services/appUpdate'
import { BookService } from './services/masterData'
import { repository } from './db/localRepository'
import { repointDraft } from './features/sales/draftStore'

// A new version waits until the user taps "Reload now", so it never swaps in while a bill is being entered.
const updateServiceWorker = registerSW({
  onNeedRefresh() {
    useUpdateStore.getState().setReady(() => void updateServiceWorker(true))
  },
})

// Older data can have several price lines for one book and supplier. Merge them into one before any screen loads
// (waiting at most a few seconds, so a slow database never keeps the app from opening).
const root = createRoot(document.getElementById('root')!)
const mergeDuplicates = new BookService(repository).mergeAllDuplicateSupplies()
  .then(repointDraft)
  .catch((error: unknown) => { console.error('Could not merge duplicate price lines', error) })
void Promise.race([mergeDuplicates, new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => root.render(
  <StrictMode>
    <App />
  </StrictMode>,
))
