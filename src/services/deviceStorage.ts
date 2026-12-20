export type StorageProtection = 'granted' | 'denied' | 'unsupported'

/** Ask the browser not to clear this site's data when space runs low or the site goes unused. */
export async function requestPersistentStorage(nav: Navigator = navigator): Promise<StorageProtection> {
  const storage = nav.storage
  if (!storage?.persist) return 'unsupported'
  try {
    if (storage.persisted && await storage.persisted()) return 'granted'
    return await storage.persist() ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

const LAST_BACKUP_KEY = 'onlycartoons.lastBackupAt'

// Kept in localStorage rather than IndexedDB so a restore cannot overwrite it with the date stored inside an older backup.
export function getLastBackupAt(store: KeyValueStore = localStorage): string | null {
  try { return store.getItem(LAST_BACKUP_KEY) } catch { return null }
}

export function setLastBackupAt(iso: string, store: KeyValueStore = localStorage) {
  store.setItem(LAST_BACKUP_KEY, iso)
}
