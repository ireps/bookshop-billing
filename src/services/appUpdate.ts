import { create } from 'zustand'

interface UpdateState {
  /** A new app version is downloaded and waiting. */
  ready: boolean
  /** Swaps in the new version and reloads. */
  apply: () => void
  setReady: (apply: () => void) => void
  dismiss: () => void
}

/** Filled in by the service worker registration in main.tsx; the app asks before reloading, so a bill is never cut off. */
export const useUpdateStore = create<UpdateState>((set) => ({
  ready: false,
  apply: () => {},
  setReady: (apply) => set({ ready: true, apply }),
  dismiss: () => set({ ready: false }),
}))
