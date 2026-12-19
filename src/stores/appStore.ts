import { create } from 'zustand'

type Destination = 'home' | 'sales' | 'inventory' | 'partners' | 'finance' | 'more'

interface AppState {
  destination: Destination
  setDestination: (destination: Destination) => void
}

export const useAppStore = create<AppState>((set) => ({
  destination: 'home',
  setDestination: (destination) => set({ destination }),
}))
