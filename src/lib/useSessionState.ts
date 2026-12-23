import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useAppStore } from '../stores/appStore'

/**
 * useState that is also kept in sessionStorage under `key`, so a screen's filters are still there when you come back to
 * it with Back (from a book's page, say). With `restore` false (the screen was opened from the menu) it starts afresh.
 * Values must be JSON.
 */
export function useSessionState<T>(key: string, initial: T | (() => T), restore: boolean): [T, Dispatch<SetStateAction<T>>] {
  const storageKey = `onlycartoons.view.${key}`
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = !restore || typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(storageKey)
      if (saved !== null) return JSON.parse(saved) as T
    } catch { /* a value that can't be read starts afresh */ }
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(value)) } catch { /* storage full or blocked: keep it in memory only */ }
  }, [storageKey, value])
  return [value, setValue]
}

/** True when this screen was reached with Back (or the back gesture) after following a link: read once, on opening. */
export function useCameBack(): boolean {
  const [cameBack] = useState(() => useAppStore.getState().cameBack)
  return cameBack
}
