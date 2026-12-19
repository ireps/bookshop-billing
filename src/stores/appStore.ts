import { create } from 'zustand'

type Destination = 'home' | 'sales' | 'inventory' | 'partners' | 'finance' | 'more'

interface AppState {
  dek: CryptoKey | null
  destination: Destination
  financeUnlocked: boolean
  financeUnlockedAt: number
  setDek: (dek: CryptoKey | null) => void
  setDestination: (destination: Destination) => void
  unlockFinance: () => void
  lockFinance: () => void
  lockApp: () => void
}

export const useAppStore = create<AppState>((set) => ({
  dek: null,
  destination: 'home',
  financeUnlocked: false,
  financeUnlockedAt: 0,
  setDek: (dek) => set({ dek }),
  setDestination: (destination) => set({ destination }),
  unlockFinance: () => set({ financeUnlocked: true, financeUnlockedAt: Date.now() }),
  lockFinance: () => set({ financeUnlocked: false, financeUnlockedAt: 0 }),
  lockApp: () => set({ dek: null, financeUnlocked: false, financeUnlockedAt: 0, destination: 'home' }),
}))
