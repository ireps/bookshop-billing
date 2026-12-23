export type Destination = 'home' | 'sales' | 'bills' | 'inventory' | 'partners' | 'finance' | 'settings'
export type InventoryTab = 'stock' | 'receive' | 'count' | 'postings'
/** partnerId / bookId: a partner's or a book's own page under Partners. */
export interface Route { destination: Destination; inventoryTab: InventoryTab; partnerId?: string; bookId?: string; section?: string }

const destinations: Destination[] = ['home', 'sales', 'bills', 'inventory', 'partners', 'finance', 'settings']
const inventoryTabs: InventoryTab[] = ['stock', 'receive', 'count', 'postings']

/** '#/inventory/count' → Inventory on the Stock count tab. Unknown hashes go Home. */
export function hashToRoute(hash: string): Route {
  const [first = '', second = ''] = hash.replace(/^#\/?/, '').split('/')
  const destination = destinations.includes(first as Destination) ? first as Destination : 'home'
  const inventoryTab = destination === 'inventory' && inventoryTabs.includes(second as InventoryTab) ? second as InventoryTab : 'stock'
  if (destination === 'partners' && second) {
    const [, , third = '', fourth = ''] = hash.replace(/^#\/?/, '').split('/')
    // A damaged address (one that can't be decoded) opens the partner list instead of failing.
    const decoded = (text: string) => { try { return decodeURIComponent(text) } catch { return '' } }
    const id = decoded(second === 'book' ? third : second)
    if (!id) return { destination, inventoryTab }
    // The page's open section (#/partners/<id>/books), so going back lands on the same section.
    const section = /^[a-z]+$/.test(second === 'book' ? fourth : third) ? (second === 'book' ? fourth : third) : undefined
    const page = second === 'book' ? { bookId: id } : { partnerId: id }
    return section ? { destination, inventoryTab, ...page, section } : { destination, inventoryTab, ...page }
  }
  return { destination, inventoryTab }
}

export function routeToHash(route: Route): string {
  if (route.destination === 'home') return '#/'
  if (route.destination === 'inventory') return `#/inventory/${route.inventoryTab}`
  const section = route.section ? `/${route.section}` : ''
  if (route.destination === 'partners' && route.bookId) return `#/partners/book/${encodeURIComponent(route.bookId)}${section}`
  if (route.destination === 'partners' && route.partnerId) return `#/partners/${encodeURIComponent(route.partnerId)}${section}`
  return `#/${route.destination}`
}

/** What a Back button says for an earlier address: the screen's name, or the partner's or book's name. */
export function routeLabel(hash: string, names: { partner: (id: string) => string | undefined; book: (id: string) => string | undefined }): string {
  const route = hashToRoute(hash)
  if (route.bookId) return names.book(route.bookId) ?? 'Back'
  if (route.partnerId) return names.partner(route.partnerId) ?? 'Back'
  const labels: Record<Destination, string> = { home: 'Home', sales: 'Sales', bills: 'Bills', inventory: 'Inventory', partners: 'All partners', finance: 'Finance', settings: 'Settings' }
  return labels[route.destination]
}
