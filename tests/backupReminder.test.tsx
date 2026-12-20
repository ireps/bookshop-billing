// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { deliverBackup } from '../src/services/backup'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'

const blob = new Blob(['{}'], { type: 'application/json' })
const cancellingShare = { canShare: () => true, share: async () => { throw new DOMException('cancel', 'AbortError') } } as unknown as Navigator
const link = () => ({ click: () => undefined, href: '', download: '' })

describe('A share sheet that reports cancel', () => {
  // iPad Safari can report AbortError even after the file was saved to Files, so the user is asked.
  it('counts as a backup when the user says the file was saved', async () => {
    expect(await deliverBackup(blob, 'b.ocbackup', { navigator: cancellingShare, createLink: link, confirmSaved: () => true })).toBe('shared')
  })

  it('stays cancelled when the user says it was not saved', async () => {
    expect(await deliverBackup(blob, 'b.ocbackup', { navigator: cancellingShare, createLink: link, confirmSaved: () => false })).toBe('cancelled')
  })
})

describe('Home data safety', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
    window.location.hash = ''
    localStorage.clear()
    // The browser refuses to protect storage, as iPad Safari usually does.
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => false, persist: async () => false } })
  })
  afterEach(() => cleanup())

  it('does not show unprotected storage as an error once there is a recent backup', async () => {
    localStorage.setItem('onlycartoons.lastBackupAt', new Date().toISOString())
    useAppStore.setState({ destination: 'home' })
    render(<App />)
    const storage = await screen.findByText(/Storage is not protected/)
    expect(storage.className).not.toContain('error')
    expect(storage.textContent).toContain('Your backup is up to date')
  })

  it('still shows it as an error when a backup is due', async () => {
    useAppStore.setState({ destination: 'home' })
    render(<App />)
    expect((await screen.findByText(/Storage is not protected/)).className).toContain('error')
  })
})
