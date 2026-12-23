// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Finance from '../src/features/Finance'
import PartnersAndBooks from '../src/features/partners/Partners'
import { PartnerService } from '../src/services/masterData'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'finance' })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

describe('OnlyCartoons members', () => {
  it('marks a partner as a member from the partner form', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One' }))
    fireEvent.click(within(await screen.findByRole('group', { name: 'Partner page sections' })).getByRole('button', { name: 'Details & prices' }))
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(within(details).getByRole('button', { name: 'Edit details' }))
    fireEvent.click(within(details).getByLabelText('OnlyCartoons member (shares the profit equally)'))
    fireEvent.click(within(details).getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('Creator One updated.')).toBeTruthy()
    await waitFor(async () => {
      const partners = await repository.getAll('Partner') as Extract<EntityEnvelope, { type: 'Partner' }>[]
      expect(partners.find((partner) => partner.id === shop.creatorId)?.member).toBe(true)
    })
    expect(await screen.findByText('Member')).toBeTruthy()
  })

  it('shows each member’s own sales, equal share of the result and total on Money', async () => {
    const partners = new PartnerService(repository)
    const creator = (await partners.list()).find((partner) => partner.id === shop.creatorId)!
    await partners.update({ ...creator, member: true }, 'Founder')
    await partners.create({ name: 'Member Two', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true, member: true })
    render(<Finance onLock={() => undefined} />)
    const table = await screen.findByRole('table', { name: 'Profit split' })
    const row = (await within(table).findByText('Member Two')).closest('tr')!
    expect(within(row).getAllByText(/₹/).length).toBe(3)
    expect(within(table).getByText('Creator One')).toBeTruthy()
    expect(screen.getByText(/split equally between 2 members/)).toBeTruthy()
  })

  it('explains how to set up members when there are none', async () => {
    render(<Finance onLock={() => undefined} />)
    expect(await screen.findByText(/Mark the OnlyCartoons members in Partners/)).toBeTruthy()
  })
})
