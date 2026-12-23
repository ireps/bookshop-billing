export type Destination = 'home' | 'sales' | 'bills' | 'inventory' | 'partners' | 'finance' | 'settings'
export type InventoryTab = 'stock' | 'receive' | 'count' | 'postings'
/** partnerId / bookId: a partner's or a book's own page under Partners. */
export interface Route { destination: Destination; inventoryTab: InventoryTab; partnerId?: string; bookId?: string }

const destinations: Destination[] = ['home', 'sales', 'bills', 'inventory', 'partners', 'finance', 'settings']
const inventoryTabs: InventoryTab[] = ['stock', 'receive', 'count', 'postings']

/** '#/inventory/count' → Inventory on the Stock count tab. Unknown hashes go Home. */
export function hashToRoute(hash: string): Route {
  const [first = '', second = ''] = hash.replace(/^#\/?/, '').split('/')
  const destination = destinations.includes(first as Destination) ? first as Destination : 'home'
  const inventoryTab = destination === 'inventory' && inventoryTabs.includes(second as InventoryTab) ? second as InventoryTab : 'stock'
  if (destination === 'partners' && second) {
    const third = hash.replace(/^#\/?/, '').split('/')[2] ?? ''
    // A damaged address (one that can't be decoded) opens the partner list instead of failing.
    const decoded = (text: string) => { try { return decodeURIComponent(text) } catch { return '' } }
    const id = decoded(second === 'book' ? third : second)
    if (!id) return { destination, inventoryTab }
    return second === 'book' ? { destination, inventoryTab, bookId: id } : { destination, inventoryTab, partnerId: id }
  }
  return { destination, inventoryTab }
}

export function routeToHash(route: Route): string {
  if (route.destination === 'home') return '#/'
  if (route.destination === 'inventory') return `#/inventory/${route.inventoryTab}`
  if (route.destination === 'partners' && route.bookId) return `#/partners/book/${encodeURIComponent(route.bookId)}`
  if (route.destination === 'partners' && route.partnerId) return `#/partners/${encodeURIComponent(route.partnerId)}`
  return `#/${route.destination}`
}
