import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { useUpdateStore } from './services/appUpdate'

// A new version waits until the user taps "Reload now", so it never swaps in while a bill is being entered.
const updateServiceWorker = registerSW({
  onNeedRefresh() {
    useUpdateStore.getState().setReady(() => void updateServiceWorker(true))
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
