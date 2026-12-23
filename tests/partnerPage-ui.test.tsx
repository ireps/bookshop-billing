// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import PartnersAndBooks from '../src/features/partners/Partners'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.getState().setDestination('partners')
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const partner = async (name: string) => (await repository.getAll('Partner') as Rec<'Partner'>[]).find((item) => item.name === name)!
const details = () => screen.getByRole('region', { name: 'Details' })
const booksSection = () => screen.getByRole('region', { name: 'Books and prices' })

async function openPartner(name: string) {
  render(<PartnersAndBooks />)
  fireEvent.click(await screen.findByRole('button', { name: `Open ${name}` }))
  const heading = await screen.findByRole('heading', { name, level: 2 })
  fireEvent.click(within(screen.getByRole('group', { name: 'Partner page sections' })).getByRole('button', { name: 'Details & prices' }))
  fireEvent.click(within(await screen.findByRole('region', { name: 'Details' })).getByRole('button', { name: 'Edit details' }))
  return heading
}

describe('Partner cards', () => {
  it('opens on a card per partner with their books, prices and stock at a glance', async () => {
    render(<PartnersAndBooks />)
    const card = await screen.findByRole('button', { name: 'Open Creator One' })
    await waitFor(() => expect(card.textContent).toContain('2 books'))
    expect(card.textContent).toContain('50% of MRP')
    expect(card.textContent).toMatch(/\d+ in stock/)
    expect(screen.getByRole('button', { name: 'Open Publisher Co' }).textContent).toContain('1 book')
  })

  it('shows one partner’s details and only their books on one page', async () => {
    await openPartner('Creator One')
    expect(within(details()).getByLabelText('Name')).toBeTruthy()
    await within(booksSection()).findByRole('heading', { name: 'Test Book', level: 3 })
    expect(within(booksSection()).getByRole('heading', { name: 'Old Book', level: 3 })).toBeTruthy()
    expect(within(booksSection()).queryByRole('heading', { name: 'Publisher Book', level: 3 })).toBeNull()
    // A new book starts with this partner as its creator.
    fireEvent.click(within(booksSection()).getByRole('button', { name: 'Add a book' }))
    const add = screen.getByRole('dialog', { name: 'Add a book' })
    const creator = within(add).getByLabelText('Creator') as HTMLSelectElement
    expect(creator.value).toBe(shop.creatorId)
    fireEvent.click(within(add).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to All partners' }))
    expect(await screen.findByRole('button', { name: 'Open Publisher Co' })).toBeTruthy()
  })

  it('saves contact details without asking for a reason', async () => {
    await openPartner('Creator One')
    fireEvent.change(within(details()).getByLabelText('Contact'), { target: { value: '98400 00000' } })
    expect(within(details()).queryByLabelText(/Reason/)).toBeNull()
    fireEvent.click(within(details()).getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Creator One updated.')).toBeTruthy()
    expect((await partner('Creator One')).contact).toBe('98400 00000')
  })

  it('asks for a reason only when the share changes', async () => {
    await openPartner('Creator One')
    fireEvent.change(within(details()).getByLabelText('OnlyCartoons share (%)'), { target: { value: '40' } })
    fireEvent.click(within(details()).getByRole('button', { name: 'Save details' }))
    expect(await within(details()).findByText('Give a reason for changing the share')).toBeTruthy()
    expect((await partner('Creator One')).defaultStoreShareBps).toBe(5000)
    fireEvent.change(within(details()).getByLabelText('Reason for changing the share'), { target: { value: 'New deal' } })
    fireEvent.click(within(details()).getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Creator One updated.')).toBeTruthy()
    expect((await partner('Creator One')).defaultStoreShareBps).toBe(4000)
    const audits = await repository.getAll('AuditLog') as Rec<'AuditLog'>[]
    expect(audits.some((audit) => audit.entityId === shop.creatorId && audit.reason === 'New deal')).toBe(true)
  })

  it('adds a partner and opens their page', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add partner' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Asha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save partner' }))
    expect(await screen.findByRole('heading', { name: 'Asha', level: 2 })).toBeTruthy()
    expect((await partner('Asha')).partnerType).toBe('creator')
  })

  it('opens Inventory from the partner page to receive their books', async () => {
    await openPartner('Creator One')
    fireEvent.click(screen.getByRole('button', { name: 'Receive books' }))
    expect(useAppStore.getState().destination).toBe('inventory')
  })
})

describe('Partner page shortcuts open the screen on that partner', () => {
  const focus = (task: 'receive' | 'payment' | 'statement') => useAppStore.setState({ partnerFocus: { partnerId: shop.creatorId, name: 'Creator One', task }, ...(task === 'receive' ? { inventoryTab: 'receive' as const } : {}) })

  it('Receive books opens Inventory searching for the partner', async () => {
    focus('receive')
    const { default: Inventory } = await import('../src/features/Inventory')
    render(<Inventory />)
    await waitFor(() => expect((screen.getAllByRole('searchbox')[0] as HTMLInputElement).value).toBe('Creator One'))
    expect(useAppStore.getState().partnerFocus).toBeNull()
  })

  it('Record payment opens Settlements with the partner chosen', async () => {
    focus('payment')
    const { default: Finance } = await import('../src/features/Finance')
    render(<Finance onLock={() => {}} />)
    const select = await screen.findByLabelText('Partner') as HTMLSelectElement
    await waitFor(() => expect(select.value).toBe(shop.creatorId))
    expect(screen.getByRole('button', { name: 'Settlements' }).getAttribute('aria-pressed') ?? screen.getByRole('button', { name: 'Settlements' }).getAttribute('aria-selected')).toBe('true')
  })

  it('Statement opens the partner statement report', async () => {
    focus('statement')
    const { default: Finance } = await import('../src/features/Finance')
    render(<Finance onLock={() => {}} />)
    const select = await screen.findByLabelText('Partner') as HTMLSelectElement
    await waitFor(() => expect(select.value).toBe(shop.creatorId))
    expect((await screen.findAllByText(/Creator One/)).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Partner statement' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('Partner review fixes', () => {
  it('does not ask for a reason when a share like 33.3% is left alone', async () => {
    const creator = await partner('Creator One')
    await repository.put({ ...creator, defaultStoreShareBps: 3330 }, creator.id)
    await openPartner('Creator One')
    fireEvent.change(within(details()).getByLabelText('Notes'), { target: { value: 'Prefers UPI' } })
    expect(within(details()).queryByLabelText('Reason for changing the share')).toBeNull()
    fireEvent.click(within(details()).getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Creator One updated.')).toBeTruthy()
    expect((await partner('Creator One')).notes).toBe('Prefers UPI')
  })

  it('opens the shortcut’s tab once; later visits to Reports start as usual', async () => {
    useAppStore.setState({ partnerFocus: { partnerId: shop.creatorId, name: 'Creator One', task: 'statement' } })
    const { default: Finance } = await import('../src/features/Finance')
    render(<Finance onLock={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Partner statement' }).getAttribute('aria-pressed')).toBe('true'))
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }))
    fireEvent.click(screen.getByRole('button', { name: 'Statements' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Books sold' }).getAttribute('aria-pressed')).toBe('true'))
  })
})
