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
const full = (route: Route): Route & { partnerId: string | undefined; bookId: string | undefined; section: string | undefined } =>
  ({ partnerId: undefined, bookId: undefined, section: undefined, ...route })

/** Where you were before a link opened a partner's or book's page: Back returns there, to the same scroll position. */
export interface TrailStep { hash: string; scrollY: number }

const scrollY = () => (typeof window === 'undefined' ? 0 : window.scrollY || 0)
const scrollToTop = () => { if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 }) }
/** Screens fill in after their data loads, so keep trying for a moment until the page is long enough. */
function restoreScroll(top: number) {
  if (typeof window === 'undefined' || !window.scrollTo) return
  let tries = 0
  const step = () => {
    window.scrollTo({ top })
    if (Math.abs((window.scrollY || 0) - top) > 2 && tries++ < 30) setTimeout(step, 50)
  }
  setTimeout(step, 0)
}

interface AppState {
  destination: Destination
  /** The partner or book whose own page is open under Partners, and its open section. */
  partnerId?: string
  bookId?: string
  section?: string
  openPartner: (partnerId: string, section?: string) => void
  openBook: (bookId: string, section?: string) => void
  /** Changes the open page's section without adding a step to go back through. */
  setSection: (section: string) => void
  /** The places links were followed from, newest last. Cleared when the menu is used. */
  trail: TrailStep[]
  /** True right after Back: a screen may then reopen what it had open (a bill, a filter). */
  cameBack: boolean
  goBack: () => void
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

export const useAppStore = create<AppState>((set, get) => {
  const here = () => { const state = get(); return routeToHash({ destination: state.destination, inventoryTab: state.inventoryTab, partnerId: state.partnerId, bookId: state.bookId, section: state.section }) }
  /** Opens a page from a link: remembers where the link was, so Back returns there. */
  const follow = (route: Route) => {
    const from = here()
    const step = from !== routeToHash(route) ? [{ hash: from, scrollY: scrollY() }] : []
    set({ ...full(route), trail: [...get().trail, ...step].slice(-20), cameBack: false })
    navigateTo(route)
    scrollToTop()
  }
  /** The menu and task buttons start afresh: nothing to go back to. */
  const jump = (route: Route, extra: Partial<AppState> = {}) => {
    set({ ...full(route), trail: [], cameBack: false, ...extra })
    navigateTo(route)
  }
  return {
  ...full(hashToRoute(currentHash())),
  trail: [],
  cameBack: false,
  setDestination: (destination) => jump({ destination, inventoryTab: 'stock' }),
  openPartner: (partnerId, section) => follow({ destination: 'partners', inventoryTab: 'stock', partnerId, ...(section ? { section } : {}) }),
  openBook: (bookId, section) => follow({ destination: 'partners', inventoryTab: 'stock', bookId, ...(section ? { section } : {}) }),
  setSection: (section) => {
    set({ section })
    if (typeof window !== 'undefined') window.history.replaceState(window.history.state, '', here())
  },
  goBack: () => {
    const trail = get().trail
    const last = trail.at(-1)
    if (!last) return
    set({ ...full(hashToRoute(last.hash)), trail: trail.slice(0, -1), cameBack: true })
    // Each link followed added one history entry: stepping back over it keeps the back gesture in step with this button.
    // (The hashchange that follows matches the state already set, so it changes nothing.)
    if (typeof window !== 'undefined' && window.location.hash !== last.hash) window.history.back()
    restoreScroll(last.scrollY)
  },
  openInventory: (inventoryTab) => jump({ destination: 'inventory', inventoryTab }),
  applyHash: (hash) => {
    if (hash === here() || (hash === '' && here() === '#/')) return
    const trail = get().trail
    // The back gesture to where a link was followed from works like the Back button.
    if (trail.at(-1)?.hash === hash) {
      set({ ...full(hashToRoute(hash)), trail: trail.slice(0, -1), cameBack: true })
      restoreScroll(trail.at(-1)!.scrollY)
      return
    }
    set({ ...full(hashToRoute(hash)), cameBack: false })
  },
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
  openForPartner: (focus) => jump(focus.task === 'receive' || focus.task === 'count'
    ? { destination: 'inventory', inventoryTab: focus.task }
    : { destination: 'finance', inventoryTab: 'receive' }, { partnerFocus: focus }),
  clearPartnerFocus: () => set({ partnerFocus: null }),
  billsFlaggedOnly: false,
  openFlaggedBills: () => jump({ destination: 'bills', inventoryTab: 'receive' }, { billsFlaggedOnly: true }),
  clearBillsFlaggedOnly: () => set({ billsFlaggedOnly: false }),
  billToEdit: null,
  openBillForEdit: (billId) => jump({ destination: 'sales', inventoryTab: 'receive' }, { billToEdit: billId }),
  clearBillToEdit: () => set({ billToEdit: null }),
  }
})
