import { create } from 'zustand'
import { getLastBackupAt, setLastBackupAt, type StorageProtection } from '../services/deviceStorage'

type Destination = 'home' | 'sales' | 'inventory' | 'partners' | 'finance' | 'more'
export type InventoryTab = 'receive' | 'count' | 'postings'

interface AppState {
  destination: Destination
  setDestination: (destination: Destination) => void
  inventoryTab: InventoryTab
  openInventory: (tab: InventoryTab) => void
  storageProtection: StorageProtection | 'checking'
  setStorageProtection: (status: StorageProtection) => void
  lastBackupAt: string | null
  recordBackup: (iso: string) => void
  loadLastBackup: () => void
}

export const useAppStore = create<AppState>((set) => ({
  destination: 'home',
  setDestination: (destination) => set(destination === 'inventory' ? { destination, inventoryTab: 'receive' } : { destination }),
  inventoryTab: 'receive',
  openInventory: (inventoryTab) => set({ destination: 'inventory', inventoryTab }),
  storageProtection: 'checking',
  setStorageProtection: (storageProtection) => set({ storageProtection }),
  lastBackupAt: getLastBackupAt(),
  recordBackup: (iso) => {
    setLastBackupAt(iso)
    set({ lastBackupAt: iso })
  },
  loadLastBackup: () => set({ lastBackupAt: getLastBackupAt() }),
}))
