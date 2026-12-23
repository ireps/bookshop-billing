import { create } from 'zustand'
import { getLastBackupAt, setLastBackupAt, type StorageProtection } from '../services/deviceStorage'
import { DEFAULT_SETTINGS } from '../services/settings'
import { hashToRoute, routeToHash, type Destination, type InventoryTab, type Route } from '../domain/routes'

export type { InventoryTab }

function currentHash() {
  return typeof window === 'undefined' ? '' : window.location.hash
}

/** Screens live in the URL hash (#/sales, #/inventory/count) so the back gesture and reloads keep the user's place. */
function navigateTo(route: Route) {
  if (typeof window === 'undefined') return
  const hash = routeToHash(route)
  if (window.location.hash !== hash) window.location.hash = hash
}

/** A route with no page fields clears an open partner or book page. */
const full = (route: Route): Route & { partnerId: string | undefined; bookId: string | undefined } => ({ partnerId: undefined, bookId: undefined, ...route })

interface AppState {
  destination: Destination
  /** The partner or book whose own page is open under Partners. */
  partnerId?: string
  bookId?: string
  openPartner: (partnerId: string) => void
  openBook: (bookId: string) => void
  setDestination: (destination: Destination) => void
  inventoryTab: InventoryTab
  openInventory: (tab: InventoryTab) => void
  /** Follows the URL hash (back/forward, reload, typed link) without writing it again. */
  applyHash: (hash: string) => void
  storageProtection: StorageProtection | 'checking'
  setStorageProtection: (status: StorageProtection) => void
  lastBackupAt: string | null
  recordBackup: (iso: string) => void
  loadLastBackup: () => void
  /** From Settings; shown on Home and in the navigation. */
  shopName: string
  setShopName: (name: string) => void
  /** Set by a partner page's task buttons: the screen opened next starts on that partner. Read once, then cleared. */
  partnerFocus: PartnerFocus | null
  openForPartner: (focus: PartnerFocus) => void
  clearPartnerFocus: () => void
  /** Set by Home's "bills to review" button: Bills opens showing only flagged bills. Read once, then cleared. */
  billsFlaggedOnly: boolean
  openFlaggedBills: () => void
  clearBillsFlaggedOnly: () => void
  /** Set by Bills' Edit button: Sales opens with that bill loaded for editing. Read once, then cleared. */
  billToEdit: string | null
  openBillForEdit: (billId: string) => void
  clearBillToEdit: () => void
}

export interface PartnerFocus { partnerId: string; name: string; task: 'receive' | 'count' | 'payment' | 'statement' }

export const useAppStore = create<AppState>((set) => ({
  ...full(hashToRoute(currentHash())),
  setDestination: (destination) => {
    const route: Route = { destination, inventoryTab: 'stock' }
    set(full(route))
    navigateTo(route)
  },
  openPartner: (partnerId) => {
    const route: Route = { destination: 'partners', inventoryTab: 'stock', partnerId }
    set(full(route))
    navigateTo(route)
  },
  openBook: (bookId) => {
    const route: Route = { destination: 'partners', inventoryTab: 'stock', bookId }
    set(full(route))
    navigateTo(route)
  },
  openInventory: (inventoryTab) => {
    const route: Route = { destination: 'inventory', inventoryTab }
    set(full(route))
    navigateTo(route)
  },
  applyHash: (hash) => set(full(hashToRoute(hash))),
  storageProtection: 'checking',
  setStorageProtection: (storageProtection) => set({ storageProtection }),
  lastBackupAt: getLastBackupAt(),
  recordBackup: (iso) => {
    setLastBackupAt(iso)
    set({ lastBackupAt: iso })
  },
  loadLastBackup: () => set({ lastBackupAt: getLastBackupAt() }),
  shopName: DEFAULT_SETTINGS.shopName,
  setShopName: (shopName) => set({ shopName }),
  partnerFocus: null,
  openForPartner: (focus) => {
    const route: Route = focus.task === 'receive' || focus.task === 'count'
      ? { destination: 'inventory', inventoryTab: focus.task }
      : { destination: 'finance', inventoryTab: 'receive' }
    set({ ...full(route), partnerFocus: focus })
    navigateTo(route)
  },
  clearPartnerFocus: () => set({ partnerFocus: null }),
  billsFlaggedOnly: false,
  openFlaggedBills: () => {
    const route: Route = { destination: 'bills', inventoryTab: 'receive' }
    set({ ...full(route), billsFlaggedOnly: true })
    navigateTo(route)
  },
  clearBillsFlaggedOnly: () => set({ billsFlaggedOnly: false }),
  billToEdit: null,
  openBillForEdit: (billId) => {
    const route: Route = { destination: 'sales', inventoryTab: 'receive' }
    set({ ...full(route), billToEdit: billId })
    navigateTo(route)
  },
  clearBillToEdit: () => set({ billToEdit: null }),
}))
