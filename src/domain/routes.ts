export type Destination = 'home' | 'sales' | 'bills' | 'inventory' | 'partners' | 'finance' | 'settings'
export type InventoryTab = 'stock' | 'receive' | 'count' | 'postings'
export interface Route { destination: Destination; inventoryTab: InventoryTab }

const destinations: Destination[] = ['home', 'sales', 'bills', 'inventory', 'partners', 'finance', 'settings']
const inventoryTabs: InventoryTab[] = ['stock', 'receive', 'count', 'postings']

/** '#/inventory/count' → Inventory on the Stock count tab. Unknown hashes go Home. */
export function hashToRoute(hash: string): Route {
  const [first = '', second = ''] = hash.replace(/^#\/?/, '').split('/')
  const destination = destinations.includes(first as Destination) ? first as Destination : 'home'
  const inventoryTab = destination === 'inventory' && inventoryTabs.includes(second as InventoryTab) ? second as InventoryTab : 'stock'
  return { destination, inventoryTab }
}

export function routeToHash(route: Route): string {
  if (route.destination === 'home') return '#/'
  if (route.destination === 'inventory') return `#/inventory/${route.inventoryTab}`
  return `#/${route.destination}`
}
