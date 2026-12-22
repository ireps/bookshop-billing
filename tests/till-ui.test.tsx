// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Sales from '../src/features/Sales'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'
import { BookService } from '../src/services/masterData'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'sales', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function openTill() {
  render(<Sales />)
  await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
}
const tile = (title: string) => screen.findByRole('button', { name: `Add ${title} to the bill` })
const bill = () => screen.getByRole('region', { name: 'Bill' })
const savedBill = async (number: string) => {
  const bills = await repository.getAll('SalesBill') as Rec<'SalesBill'>[]
  const found = bills.find((item) => item.fairId === shop.fairAId && item.billNumber === number)!
  const lines = (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).filter((line) => line.billId === found.id)
  const payments = (await repository.getAll('Payment') as Rec<'Payment'>[]).filter((payment) => payment.billId === found.id)
  return { bill: found, lines, payments }
}

describe('One-screen till', () => {
  it('shows every book without opening an artist, and artist buttons narrow the list', async () => {
    await openTill()
    expect(await tile('Test Book')).toBeTruthy()
    expect(await tile('Publisher Book')).toBeTruthy()
    const artists = screen.getByRole('group', { name: 'Artists' })
    fireEvent.click(within(artists).getByRole('button', { name: 'Publisher Co' }))
    expect(screen.queryByRole('button', { name: 'Add Test Book to the bill' })).toBeNull()
    expect(await tile('Publisher Book')).toBeTruthy()
    fireEvent.click(within(artists).getByRole('button', { name: 'All' }))
    expect(await tile('Test Book')).toBeTruthy()
  })

  it('shows copies left and copies in the bill on the tile', async () => {
    await openTill()
    const button = await tile('Test Book')
    expect(button.textContent).toContain('4 left')
    fireEvent.click(button)
    await waitFor(() => expect(button.textContent).toContain('1 in bill'))
    expect(button.textContent).toContain('3 left')
  })

  it('builds the bill beside the books and saves it in one tap', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.click(await tile('Test Book'))
    expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('2')
    fireEvent.click(within(bill()).getByRole('button', { name: 'Save bill · ₹396.00' }))
    expect(await screen.findByText(/Bill 12 saved/)).toBeTruthy()
    const saved = await savedBill('12')
    expect(saved.lines[0].quantity).toBe(2)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('13'))
  })

  it('shows the last bill with an Edit button next to Save', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    await screen.findByText(/Bill 12 saved/)
    expect(await within(bill()).findByText('Last bill A · 12 · ₹198.00')).toBeTruthy()
    fireEvent.click(within(bill()).getByRole('button', { name: 'Edit last bill' }))
    expect(await within(bill()).findByLabelText('Reason for correction')).toBeTruthy()
    expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('1')
  })
})

describe('Price of a book in the bill', () => {
  it('can be changed for this bill; the lower price comes out of the creator’s part', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.change(within(bill()).getByLabelText('Price of Test Book (₹ each)'), { target: { value: '150' } })
    expect(within(bill()).getByText('List price ₹198.00')).toBeTruthy()
    fireEvent.click(within(bill()).getByRole('button', { name: 'Save bill · ₹150.00' }))
    await screen.findByText(/Bill 12 saved/)
    const [line] = (await savedBill('12')).lines
    expect(line.saleUnitPaise).toBe(15000)
    // OnlyCartoons keeps 50% of the ₹220 MRP; the creator gets the rest of ₹150.
    expect(line.partnerEarningsPaise).toBe(4000)
  })

  it('cannot be more than the MRP', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.change(within(bill()).getByLabelText('Price of Test Book (₹ each)'), { target: { value: '250' } })
    expect(within(bill()).getByText('Price can’t be more than the MRP (₹220.00)')).toBeTruthy()
    expect((within(bill()).getByRole('button', { name: /^Save bill/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('is kept when the sale date changes', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.change(within(bill()).getByLabelText('Price of Test Book (₹ each)'), { target: { value: '150' } })
    fireEvent.change(screen.getByLabelText('Sale date'), { target: { value: '2026-12-21' } })
    expect((within(bill()).getByLabelText('Price of Test Book (₹ each)') as HTMLInputElement).value).toBe('150')
    expect(within(bill()).getByRole('button', { name: 'Save bill · ₹150.00' })).toBeTruthy()
  })
})

describe('Payment', () => {
  it('works out the change for cash', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.change(within(bill()).getByLabelText('Customer gave (₹)'), { target: { value: '500' } })
    expect(within(bill()).getByText('Change due ₹302.00')).toBeTruthy()
  })

  it('split payment has one cash and one online amount that add up to the total', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.click(within(bill()).getByRole('button', { name: 'Split' }))
    expect(within(bill()).queryByLabelText('Customer gave (₹)')).toBeNull()
    expect(within(bill()).getAllByLabelText(/cash/i)).toHaveLength(1)
    fireEvent.change(within(bill()).getByLabelText('Cash part (₹)'), { target: { value: '100' } })
    expect((within(bill()).getByLabelText('Online part (₹)') as HTMLInputElement).value).toBe('98.00')
    fireEvent.change(within(bill()).getByLabelText('Online part (₹)'), { target: { value: '48' } })
    expect((within(bill()).getByLabelText('Cash part (₹)') as HTMLInputElement).value).toBe('150.00')
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    await screen.findByText(/Bill 12 saved/)
    const { payments } = await savedBill('12')
    expect(payments.map((payment) => [payment.paymentMode, payment.amountPaise]).sort()).toEqual([['cash', 15000], ['online', 4800]])
  })
})

describe('Till review fixes', () => {
  it('drops a combo price once fewer than two books are left, so a hidden price is never charged', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.click(await tile('Publisher Book'))
    fireEvent.change(within(bill()).getByLabelText('Combo pack price (optional)'), { target: { value: '400' } })
    expect(within(bill()).getByRole('button', { name: 'Save bill · ₹400.00' })).toBeTruthy()
    fireEvent.click(within(bill()).getByRole('button', { name: 'Remove Publisher Book from the bill' }))
    expect(within(bill()).getByRole('button', { name: 'Save bill · ₹198.00' })).toBeTruthy()
  })

  it('keeps the price as typed, even when it passes through the list price', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    const price = () => within(bill()).getByLabelText('Price of Test Book (₹ each)') as HTMLInputElement
    fireEvent.change(price(), { target: { value: '198' } })
    expect(price().value).toBe('198')
    fireEvent.change(price(), { target: { value: '198.5' } })
    expect(price().value).toBe('198.5')
    fireEvent.blur(price())
    expect(price().value).toBe('198.50')
    expect(within(bill()).getByRole('button', { name: 'Save bill · ₹198.50' })).toBeTruthy()
  })

  it('does not let Edit throw away a bill that has not been saved', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    const editLast = within(bill()).getByRole('button', { name: 'Edit last bill' }) as HTMLButtonElement
    expect(editLast.disabled).toBe(true)
    expect(within(bill()).getByText('Save or clear this bill before editing another.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open bill A · 11' }))
    const view = await screen.findByRole('dialog', { name: 'Bill A · 11' })
    expect((within(view).getByRole('button', { name: 'Edit bill' }) as HTMLButtonElement).disabled).toBe(true)
    expect(await within(view).findByText('Save or clear the bill you’re making before editing this one.')).toBeTruthy()
  })

  it('remembers that a price was changed by hand when the unsaved bill is kept', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    fireEvent.change(within(bill()).getByLabelText('Price of Test Book (₹ each)'), { target: { value: '150' } })
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('onlycartoons.saleDraft') ?? '{}')
      expect(stored.lines?.[0]?.customPrice).toBe(true)
    })
  })
})

describe('Quick checkout', () => {
  it('colours each tile: the book’s own colour, or its artist’s colour', async () => {
    const book = (await repository.getAll('Book') as Rec<'Book'>[]).find((item) => item.title === 'Test Book')!
    await repository.put({ ...book, tileColor: 'rose' }, book.id)
    await openTill()
    expect((await tile('Test Book')).dataset.color).toBe('rose')
    expect((await tile('Publisher Book')).dataset.color).toMatch(/^[a-z]+$/)
  })

  it('offers the next notes as quick cash buttons', async () => {
    await openTill()
    fireEvent.click(await tile('Test Book'))
    const quick = within(bill()).getByRole('group', { name: 'Quick cash' })
    expect(within(quick).getAllByRole('button').map((button) => button.textContent)).toEqual(['Exact', '₹200', '₹500', '₹2000'])
    fireEvent.click(within(quick).getByRole('button', { name: '₹200' }))
    expect(within(bill()).getByText('Change due ₹2.00')).toBeTruthy()
  })
})

describe('Best sellers first', () => {
  const order = () => screen.getAllByRole('button', { name: /^Add .* to the bill$/ }).map((button) => button.getAttribute('aria-label')!.replace(/^Add | to the bill$/g, ''))

  it('puts the books sold most at this fair first, and A–Z on request', async () => {
    await openTill()
    await tile('Test Book')
    // Test Book has sold one copy here; Publisher Book none, though it comes first by name.
    expect(order()).toEqual(['Test Book', 'Publisher Book'])
    fireEvent.click(screen.getByRole('button', { name: 'A–Z' }))
    // A–Z puts the authors in name order: Creator One before Publisher Co.
    expect(order()).toEqual(['Test Book', 'Publisher Book'])
    fireEvent.click(screen.getByRole('button', { name: 'Best sellers' }))
    // Two copies of Publisher Book make it the best seller once the bill is saved.
    fireEvent.click(await tile('Publisher Book'))
    fireEvent.click(await tile('Publisher Book'))
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    await screen.findByText(/Bill 12 saved/)
    await waitFor(() => expect(order()).toEqual(['Publisher Book', 'Test Book']))
  })
})

describe('Faster repeat sales', () => {
  it('repeats the last bill’s books in one tap', async () => {
    await openTill()
    await tile('Test Book')
    fireEvent.click(within(bill()).getByRole('button', { name: 'Repeat last bill' }))
    await waitFor(() => expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('1'))
    expect(within(bill()).queryByRole('button', { name: 'Repeat last bill' })).toBeNull()
  })

  it('press and hold a tile to add several copies at once', async () => {
    await openTill()
    const testBook = await tile('Test Book')
    fireEvent.pointerDown(testBook)
    const dialog = await screen.findByRole('dialog', { name: 'How many copies of Test Book?' }, { timeout: 2000 })
    fireEvent.pointerUp(testBook)
    fireEvent.click(testBook)
    fireEvent.click(within(dialog).getByRole('button', { name: '3' }))
    await waitFor(() => expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('3'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers no more copies than the fair has', async () => {
    await openTill()
    fireEvent.pointerDown(await tile('Test Book'))
    const dialog = await screen.findByRole('dialog', { name: 'How many copies of Test Book?' }, { timeout: 2000 })
    expect((within(dialog).getByRole('button', { name: '5' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(dialog).getByRole('button', { name: '4' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('Best sellers review fix', () => {
  it('does not count books sent back at fair close as sales', async () => {
    await repository.put({ type: 'InventoryMovement', id: 'close-return', fairId: shop.fairAId, bookSupplyId: shop.publisherSupplyId, movementType: 'return', quantityDelta: -3,
      sourceType: 'FairClosing', sourceId: 'close-1', businessDate: '2026-12-19', reason: 'Returned to publisher', updatedAt: new Date().toISOString() }, 'close-return')
    await openTill()
    await tile('Test Book')
    const order = screen.getAllByRole('button', { name: /^Add .* to the bill$/ }).map((button) => button.getAttribute('aria-label'))
    expect(order).toEqual(['Add Test Book to the bill', 'Add Publisher Book to the bill'])
  })
})

describe('Bill details always in view (backdated bills)', () => {
  it('the fair, bill book, number and date are shown on the bill, not folded away, and a past date is marked', async () => {
    await openTill()
    const date = within(bill()).getByLabelText('Sale date') as HTMLInputElement
    expect(date.closest('details')).toBeNull()
    expect(within(bill()).getByLabelText('Bill number').closest('details')).toBeNull()
    expect(within(bill()).queryByText('Backdated')).toBeNull()
    fireEvent.change(date, { target: { value: '2026-12-01' } })
    expect(await within(bill()).findByText('Backdated')).toBeTruthy()
  })
})

describe('Adding books to a bill being edited', () => {
  it('says that tapping books adds them to the bill being edited, and the bill has an Add books button that shows the books', async () => {
    await openTill()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit last bill' }))
    await within(bill()).findByText('Editing bill A · 11')
    expect(screen.getByText(/Tap books to add them to bill A · 11/)).toBeTruthy()
    // On a narrow screen the bill opens over the books; Add books goes back to them.
    expect(screen.getByRole('button', { name: 'Back to books' })).toBeTruthy()
    fireEvent.click(within(bill()).getByRole('button', { name: 'Add books' }))
    expect(screen.queryByRole('button', { name: 'Back to books' })).toBeNull()
    fireEvent.click(await tile('Publisher Book'))
    expect(within(bill()).getByLabelText('Copies of Publisher Book').textContent).toBe('1')
    expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('1')
  })
})

describe('Edit history sits in the bill, not in the list', () => {
  it('Recent bills doesn’t list edits; the bill shows its edits while it is being edited', async () => {
    await openTill()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit last bill' }))
    await within(bill()).findByText('Editing bill A · 11')
    fireEvent.click(await tile('Publisher Book'))
    fireEvent.change(within(bill()).getByLabelText('Reason for correction'), { target: { value: 'Second book forgotten' } })
    fireEvent.click(within(bill()).getByRole('button', { name: 'Save bill changes' }))
    await screen.findByText(/Bill 11 updated/)
    const recent = screen.getByRole('heading', { name: 'Recent bills' }).closest('[data-slot="card"]') as HTMLElement
    await waitFor(() => expect(within(recent).queryByText(/Second book forgotten/)).toBeNull())
    expect(within(recent).getByText('A · 11')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit last bill' }))
    await within(bill()).findByText('Editing bill A · 11')
    expect(await within(bill()).findByText(/Second book forgotten/)).toBeTruthy()
  })
})

describe('Bill book is remembered', () => {
  it('reopens Sales on the bill book last chosen for that fair, with its next number', async () => {
    const { FairService } = await import('../src/services/masterData')
    const fairs = new FairService(repository)
    const fairA = (await repository.getAll('Fair') as Rec<'Fair'>[]).find((fair) => fair.id === shop.fairAId)!
    await fairs.update({ ...fairA, billBooks: ['A', 'B'] })
    await openTill()
    fireEvent.change(screen.getByLabelText('Bill book'), { target: { value: 'B' } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('1'))
    cleanup()
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill book') as HTMLSelectElement).value).toBe('B'))
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('1'))
    // Another fair keeps its own bill book.
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairBId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('23'))
    expect((screen.getByLabelText('Bill book') as HTMLSelectElement).value).toBe('A')
  })
})

describe('Tiles grouped by author', () => {
  const groupOf = (title: string) => screen.getByRole('button', { name: `Add ${title} to the bill` }).closest('section[aria-label]')?.getAttribute('aria-label')

  it('puts each author’s books together under their name', async () => {
    const books = new BookService(repository)
    const second = await books.createBook({ title: 'Second Book', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await books.createSupply({ bookId: second.id, settlementPartnerId: shop.creatorId, mrpPaise: 10000, salePricePaise: 10000, effectiveDate: '2026-01-01', active: true })
    await openTill()
    await tile('Second Book')
    expect(screen.getByRole('heading', { name: /Creator One/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Publisher Co/ })).toBeTruthy()
    expect(groupOf('Test Book')).toBe('Creator One')
    expect(groupOf('Second Book')).toBe('Creator One')
    expect(groupOf('Publisher Book')).toBe('Publisher Co')
    // The author is in the heading, so the tiles don't repeat it.
    expect(screen.getByRole('button', { name: 'Add Second Book to the bill' }).textContent).not.toContain('Creator One')
  })

  it('a search shows only the authors with matching books', async () => {
    await openTill()
    await tile('Test Book')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Publisher Book' } })
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Creator One/ })).toBeNull())
    expect(screen.getByRole('heading', { name: /Publisher Co/ })).toBeTruthy()
  })
})
