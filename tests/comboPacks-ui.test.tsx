// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { ComboPackService } from '../src/services/comboPacks'
import App from '../src/App'
import { repository, seedShop } from './uiSeed'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const change = (label: string, value: string) => fireEvent.change(input(label), { target: { value } })

async function openTab() {
  window.location.hash = '#/partners'
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Combo packs' }))
  await screen.findByText('Add a combo pack')
}

async function addBook(text: RegExp) {
  const select = screen.getByLabelText('Add book') as HTMLSelectElement
  const option = await waitFor(() => {
    const found = Array.from(select.options).find((item) => text.test(item.text))
    if (!found) throw new Error('option missing')
    return found
  })
  fireEvent.change(select, { target: { value: option.value } })
}

async function createPack() {
  await openTab()
  await addBook(/^Test Book/)
  await addBook(/^Publisher Book/)
  expect(input('Test Book OnlyCartoons share (%)').value).toBe('50')
  expect(input('Publisher Book OnlyCartoons share (%)').value).toBe('30')
  const parts = Number(input('Test Book part of pack price (%)').value) + Number(input('Publisher Book part of pack price (%)').value)
  expect(parts).toBe(100)
  expect(screen.getByText('Parts total: 100%')).toBeTruthy()
  change('Pack name', 'Duo')
  change('Pack price in rupees', '400')
  fireEvent.click(screen.getByRole('button', { name: 'Save pack' }))
  expect(await screen.findByText('Combo pack saved.')).toBeTruthy()
}

describe('Combo packs tab', () => {
  it('adds a pack with default shares', async () => {
    await createPack()
    expect(await screen.findByRole('button', { name: 'Edit Duo' })).toBeTruthy()
    const [pack] = await new ComboPackService(repository).list()
    expect(pack.name).toBe('Duo')
    expect(pack.pricePaise).toBe(40000)
    expect(pack.items.map((item) => item.storeShareBps).sort()).toEqual([3000, 5000])
    expect(pack.items.reduce((sum, item) => sum + item.packShareBps, 0)).toBe(10000)
  })

  it('edits a pack with a reason', async () => {
    await createPack()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Duo' }))
    await screen.findByText('Edit combo pack')
    change('Pack price in rupees', '380')
    const save = screen.getByRole('button', { name: 'Save pack' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    change('Reason for change', 'Festival offer')
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(async () => expect((await new ComboPackService(repository).list())[0].pricePaise).toBe(38000))
  })
})
