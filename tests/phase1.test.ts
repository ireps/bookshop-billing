import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { FairCloseService, ReconciliationService, SettlementService } from '../src/services/finance'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService, type SaleLineInput } from '../src/services/transactions'
import { BackupService, deliverBackup, takeSelectedFile } from '../src/services/backup'
import { getLastBackupAt, requestPersistentStorage, setLastBackupAt } from '../src/services/deviceStorage'
import { todayLocal } from '../src/domain/dates'
import { activeCatalog, salesCatalog } from '../src/domain/catalog'
import type { EntityEnvelope } from '../src/types/domain'

type Partner = Extract<EntityEnvelope, { type: 'Partner' }>
type Book = Extract<EntityEnvelope, { type: 'Book' }>
type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>

describe('phase 1 service fixes', () => {
  const repository = new LocalRepository()
  let fairId: string
  let otherFairId: string
  let creatorId: string
  let supplyId: string
  let bookId: string
  const line = (quantity: number): SaleLineInput => ({
    bookSupplyId: supplyId, quantity, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000,
    bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId,
  })
  const stockIn = async (fair: string) => (await new InventoryService(repository).availableStock(fair))[supplyId] ?? 0

  beforeEach(async () => {
    await db.delete()
    await db.open()
    const fairs = new FairService(repository)
    fairId = (await fairs.create({
      name: 'Fair A', location: 'Local', startDate: '2026-12-19', endDate: '2026-12-20',
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A'],
    })).id
    otherFairId = (await fairs.create({
      name: 'Fair B', location: 'Local', startDate: '2026-12-21', endDate: '2026-12-22',
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A'],
    })).id
    creatorId = (await new PartnerService(repository).create({
      name: 'Creator', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true,
    })).id
    bookId = (await new BookService(repository).createBook({
      title: 'Test Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: true,
    })).id
    supplyId = (await new BookService(repository).createSupply({
      bookId, settlementPartnerId: creatorId, mrpPaise: 22000, storeShareBps: 5000, effectiveDate: '2026-12-19', active: true,
    })).id
    await new InventoryService(repository).receive(fairId, '2026-12-19', [{ bookSupplyId: supplyId, quantity: 5 }])
  })

  afterEach(() => db.close())

  // 4 + 16
  it('voids a bill into its own fair and date, and audits the full bill', async () => {
    const sales = new SalesService(repository)
    const bill = await sales.saveSale({ fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19', lines: [line(2)], paymentMode: 'cash' })
    expect(await stockIn(fairId)).toBe(3)

    await sales.voidSale(bill.id, 'Customer cancelled')

    expect(await stockIn(fairId)).toBe(5)
    expect(await stockIn(otherFairId)).toBe(0)
    const movements = await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]
    const voidMovement = movements.find((item) => item.sourceType === 'SalesBillVoid')!
    expect(voidMovement).toMatchObject({ fairId, businessDate: '2026-12-19', reason: 'Customer cancelled' })
    const ledger = await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]
    expect(ledger.find((entry) => entry.transactionType === 'sale-reversal')).toMatchObject({ fairId, businessDate: '2026-12-19' })
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'void')!
    expect(audit.beforeSnapshot).toEqual(bill)
    expect(audit.afterSnapshot).toMatchObject({ id: bill.id, status: 'void' })
  })

  // 5
  it('moves a bill to another fair without adding stock back twice', async () => {
    await new InventoryService(repository).receive(otherFairId, '2026-12-21', [{ bookSupplyId: supplyId, quantity: 5 }])
    const sales = new SalesService(repository)
    const bill = await sales.saveSale({ fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19', lines: [line(2)], paymentMode: 'cash' })

    await sales.saveSale({
      fairId: otherFairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-21', lines: [line(2)],
      paymentMode: 'cash', editingBillId: bill.id, correctionReason: 'Entered under the wrong fair',
    })

    expect(await stockIn(fairId)).toBe(5)
    expect(await stockIn(otherFairId)).toBe(3)
  })

  // 6
  it('records only one bill when the same bill is saved twice at once', async () => {
    const sales = new SalesService(repository)
    const input = { fairId, billBookCode: 'A', billNumber: '7', businessDate: '2026-12-19', lines: [line(1)], paymentMode: 'cash' as const }
    const results = await Promise.allSettled([sales.saveSale(input), sales.saveSale(input)])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await repository.getAll('SalesBill')).toHaveLength(1)
    expect(await stockIn(fairId)).toBe(4)
  })

  it('does not oversell when two bills are saved at once', async () => {
    const sales = new SalesService(repository)
    const results = await Promise.allSettled([
      sales.saveSale({ fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19', lines: [line(3)], paymentMode: 'cash' }),
      sales.saveSale({ fairId, billBookCode: 'A', billNumber: '2', businessDate: '2026-12-19', lines: [line(3)], paymentMode: 'cash' }),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await stockIn(fairId)).toBe(2)
  })

  // 7
  it('requires fair-close counts to add up to the fair stock', async () => {
    await expect(new FairCloseService(repository).closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 1, carried: 2, damaged: 0, missing: 0 },
    ])).rejects.toThrow('must add up')
    await expect(new FairCloseService(repository).closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', [])).rejects.toThrow('must add up')
    expect(await repository.getAll('FairClosing')).toHaveLength(0)
    expect(await stockIn(fairId)).toBe(5)
  })

  it('marks the fair closed and blocks sales on it', async () => {
    await new FairCloseService(repository).closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 1, carried: 2, damaged: 1, missing: 1 },
    ])
    const fair = (await new FairService(repository).list()).find((item) => item.id === fairId)!
    expect(fair.status).toBe('closed')
    expect(await stockIn(fairId)).toBe(0)
    expect(await stockIn(otherFairId)).toBe(2)
    await expect(new SalesService(repository).saveSale({
      fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-20', lines: [line(1)], paymentMode: 'cash',
    })).rejects.toThrow('closed')
  })

  it('checks edited fair-close counts against the stock before that close', async () => {
    const service = new FairCloseService(repository)
    const close = await service.closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 3, carried: 2, damaged: 0, missing: 0 },
    ])
    await expect(service.editFairClose(close.id, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 0, carried: 4, damaged: 0, missing: 0 },
    ], 'Wrong carry')).rejects.toThrow('must add up')
    await service.editFairClose(close.id, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 1, carried: 4, damaged: 0, missing: 0 },
    ], 'Wrong carry')
    expect(await stockIn(otherFairId)).toBe(4)
  })

  it('rejects a fair-close edit that would push the next fair below zero', async () => {
    const service = new FairCloseService(repository)
    const close = await service.closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 0, carried: 5, damaged: 0, missing: 0 },
    ])
    await new SalesService(repository).saveSale({ fairId: otherFairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-21', lines: [line(4)], paymentMode: 'cash' })
    await expect(service.editFairClose(close.id, otherFairId, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 3, carried: 2, damaged: 0, missing: 0 },
    ], 'Fewer carried')).rejects.toThrow('below zero')
    expect(await stockIn(otherFairId)).toBe(1)
  })

  it('only carries stock to a fair that exists and is open', async () => {
    const service = new FairCloseService(repository)
    const counts = [{ bookSupplyId: supplyId, returned: 0, carried: 5, damaged: 0, missing: 0 }]
    await expect(service.closeFair(fairId, 'missing-fair', '2026-12-20', 'Fair ended', counts)).rejects.toThrow('not found')
    const fair = (await new FairService(repository).list()).find((item) => item.id === otherFairId)!
    await new FairService(repository).update({ ...fair, status: 'closed' }, 'Ended')
    await expect(service.closeFair(fairId, otherFairId, '2026-12-20', 'Fair ended', counts)).rejects.toThrow('closed')
  })

  it('checks stock across repeated lines of the same supply on one bill', async () => {
    await expect(new SalesService(repository).saveSale({
      fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19', lines: [line(3), line(3)], paymentMode: 'cash',
    })).rejects.toThrow('Not enough stock')
    expect(await stockIn(fairId)).toBe(5)
  })

  // 8
  it('counts cash received from partners in the daily cash check', async () => {
    await new SettlementService(repository).settle({
      fairId, partnerId: creatorId, direction: 'received-from-partner', amountPaise: 2000,
      paymentMode: 'cash', reference: '', businessDate: '2026-12-19',
    })
    const closing = await new ReconciliationService(repository).closeDay({ fairId, businessDate: '2026-12-19', openingFloatPaise: 10000, reason: '' }, 12000)
    expect(closing.expectedClosingCashPaise).toBe(12000)
    expect(closing.differencePaise).toBe(0)
  })

  it('allows only one daily close per fair per day', async () => {
    const service = new ReconciliationService(repository)
    await service.closeDay({ fairId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 0)
    await expect(service.closeDay({ fairId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 0)).rejects.toThrow('already')
    await service.closeDay({ fairId: otherFairId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 0)
    const second = await service.closeDay({ fairId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 0)
    await expect(service.updateClosing(second.id, { fairId, businessDate: '2026-12-19', openingFloatPaise: 0 }, 0, 'Moved date')).rejects.toThrow('already')
    expect(await repository.getAll('DailyClosing')).toHaveLength(3)
  })

  // 14
  it('rejects receipt edits that would push stock below zero', async () => {
    await new SalesService(repository).saveSale({ fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19', lines: [line(3)], paymentMode: 'cash' })
    const receipt = (await repository.getAll('InventoryReceipt'))[0]
    await expect(new InventoryService(repository).editReceipt(receipt.id, '2026-12-19', [{ bookSupplyId: supplyId, quantity: 1 }], '', 'Miscounted'))
      .rejects.toThrow('below zero')
    expect(await stockIn(fairId)).toBe(2)
    await new InventoryService(repository).editReceipt(receipt.id, '2026-12-19', [{ bookSupplyId: supplyId, quantity: 3 }], '', 'Miscounted')
    expect(await stockIn(fairId)).toBe(0)
  })

  // 15
  it('reports whether a stock count posted anything', async () => {
    const service = new InventoryService(repository)
    expect(await service.adjust(fairId, supplyId, 5, 'Count', '2026-12-19')).toBe(false)
    expect(await service.adjust(fairId, supplyId, 4, 'Count', '2026-12-19')).toBe(true)
  })

  // 17
  it('no longer has the unused reverseOrVoidMovement', () => {
    expect('reverseOrVoidMovement' in InventoryService.prototype).toBe(false)
  })

  // 3
  it('restores only after the safety backup succeeds', async () => {
    const service = new BackupService()
    const backup = new File([await (await service.createLocalPackage()).text()], 'backup.ocbackup')
    await new PartnerService(repository).create({ name: 'Added later', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true })

    await expect(service.restore(backup, { safetyBackup: async () => false })).rejects.toThrow('safety backup')
    expect(await repository.getAll('Partner')).toHaveLength(2)
    await expect(service.restore(backup, { safetyBackup: async () => { throw new Error('Share failed') } })).rejects.toThrow()
    expect(await repository.getAll('Partner')).toHaveLength(2)

    await service.restore(backup, { safetyBackup: async () => true })
    expect(await repository.getAll('Partner')).toHaveLength(1)
  })
})

describe('backup file checks', () => {
  const file = (records: unknown) => new File([JSON.stringify({
    format: 'OnlyCartoonsBackup', formatVersion: 2, encryption: 'none', createdAt: '2026-12-20T00:00:00.000Z', appVersion: '1.0', records,
  })], 'backup.ocbackup')
  const fair = { type: 'Fair', id: 'f1', name: 'Fair', location: '', startDate: '2026-12-19', endDate: '2026-12-20', status: 'active', defaultDiscountBps: 0, billBooks: ['A'], updatedAt: '2026-12-20T00:00:00.000Z' }

  it('accepts well-formed records', async () => {
    const preview = await new BackupService().previewAndValidate(file([{ id: 'f1', type: 'Fair', updatedAt: fair.updatedAt, payload: fair }]))
    expect(preview.fairCount).toBe(1)
  })

  it('rejects records with an unknown type or a mismatched payload', async () => {
    const service = new BackupService()
    await expect(service.previewAndValidate(file([{ id: 'x', type: 'Nonsense', updatedAt: fair.updatedAt, payload: { ...fair, type: 'Nonsense' } }]))).rejects.toThrow('record')
    await expect(service.previewAndValidate(file([{ id: 'f1', type: 'Partner', updatedAt: fair.updatedAt, payload: fair }]))).rejects.toThrow('record')
    await expect(service.previewAndValidate(file([{ id: 'f1', type: 'Fair', updatedAt: fair.updatedAt, payload: null }]))).rejects.toThrow('record')
    await expect(service.previewAndValidate(file([{ type: 'Fair', updatedAt: fair.updatedAt, payload: fair }]))).rejects.toThrow('record')
    await expect(service.previewAndValidate(file(['not a record']))).rejects.toThrow('record')
  })

  it('clears the file picker so the same file can be chosen again', () => {
    const chosen = new File(['{}'], 'backup.ocbackup')
    const input = { files: [chosen] as unknown as FileList, value: 'C:\\fakepath\\backup.ocbackup' }
    expect(takeSelectedFile(input)).toBe(chosen)
    expect(input.value).toBe('')
  })
})

describe('backup delivery', () => {
  const blob = new Blob(['{}'], { type: 'application/json' })

  it('shares the file when the browser can share files', async () => {
    const share = vi.fn(async () => undefined)
    const click = vi.fn()
    const result = await deliverBackup(blob, 'b.ocbackup', {
      navigator: { canShare: () => true, share } as unknown as Navigator,
      createLink: () => ({ click, href: '', download: '' }),
    })
    expect(result).toBe('shared')
    expect(share).toHaveBeenCalledOnce()
    expect(click).not.toHaveBeenCalled()
  })

  it('reports a cancelled share', async () => {
    const result = await deliverBackup(blob, 'b.ocbackup', {
      navigator: { canShare: () => true, share: async () => { throw new DOMException('cancel', 'AbortError') } } as unknown as Navigator,
      createLink: () => ({ click: () => undefined, href: '', download: '' }),
    })
    expect(result).toBe('cancelled')
  })

  it('downloads and revokes the link only after a delay when sharing is unavailable', async () => {
    vi.useFakeTimers()
    try {
      const revoke = vi.spyOn(URL, 'revokeObjectURL')
      const link = { click: vi.fn(), href: '', download: '' }
      const result = await deliverBackup(blob, 'b.ocbackup', { navigator: {} as Navigator, createLink: () => link })
      expect(result).toBe('downloaded')
      expect(link.click).toHaveBeenCalledOnce()
      expect(link.download).toBe('b.ocbackup')
      expect(revoke).not.toHaveBeenCalled()
      vi.runAllTimers()
      expect(revoke).toHaveBeenCalledWith(link.href)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to a download when share is not allowed', async () => {
    const link = { click: vi.fn(), href: '', download: '' }
    const result = await deliverBackup(blob, 'b.ocbackup', {
      navigator: { canShare: () => true, share: async () => { throw new DOMException('no gesture', 'NotAllowedError') } } as unknown as Navigator,
      createLink: () => link,
    })
    expect(result).toBe('downloaded')
    expect(link.click).toHaveBeenCalledOnce()
  })

  it('saves and reads the last backup date', () => {
    const data = new Map<string, string>()
    const store = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
    expect(getLastBackupAt(store)).toBeNull()
    setLastBackupAt('2026-12-20T10:00:00.000Z', store)
    expect(getLastBackupAt(store)).toBe('2026-12-20T10:00:00.000Z')
  })
})

describe('persistent storage', () => {
  it('reports granted, denied or unsupported', async () => {
    expect(await requestPersistentStorage({ storage: { persisted: async () => false, persist: async () => true } } as unknown as Navigator)).toBe('granted')
    expect(await requestPersistentStorage({ storage: { persisted: async () => false, persist: async () => false } } as unknown as Navigator)).toBe('denied')
    expect(await requestPersistentStorage({} as Navigator)).toBe('unsupported')
  })
})

describe('todayLocal', () => {
  const originalTz = process.env.TZ
  afterEach(() => { process.env.TZ = originalTz })

  it('uses the local date, not the UTC date', () => {
    process.env.TZ = 'Asia/Kolkata'
    const justAfterMidnight = new Date(2026, 11, 20, 0, 30)
    expect(justAfterMidnight.toISOString().slice(0, 10)).toBe('2026-12-19')
    expect(todayLocal(justAfterMidnight)).toBe('2026-12-20')
  })
})

describe('catalogue visibility', () => {
  const now = '2026-12-20T00:00:00.000Z'
  const partner = (id: string, partnerType: Partner['partnerType'], active = true): Partner => ({ type: 'Partner', id, name: id, partnerType, contact: '', notes: '', defaultStoreShareBps: 5000, active, updatedAt: now })
  const book = (id: string, creatorPartnerId: string, active = true): Book => ({ type: 'Book', id, title: id, creatorPartnerId, isbn: '', edition: '', active, updatedAt: now })
  const supply = (id: string, bookId: string, settlementPartnerId: string, active = true): BookSupply => ({ type: 'BookSupply', id, bookId, settlementPartnerId, mrpPaise: 100, salePricePaise: 90, storeShareBps: 5000, effectiveDate: '2026-12-01', active, updatedAt: now })

  const partners = [partner('creator', 'creator'), partner('publisher', 'publisher'), partner('gone', 'creator', false)]
  const books = [book('b1', 'creator'), book('b2', 'publisher'), book('b3', 'creator', false), book('b4', 'gone')]
  const supplies = [
    supply('s1', 'b1', 'creator'), supply('s2', 'b2', 'publisher'), supply('s3', 'b3', 'creator'),
    supply('s4', 'b1', 'creator', false), supply('s5', 'b1', 'gone'), supply('s6', 'b4', 'publisher'),
  ]

  it('hides inactive partners, books and supplies', () => {
    const visible = activeCatalog({ partners, books, supplies })
    expect(visible.partners.map((item) => item.id)).toEqual(['creator', 'publisher'])
    expect(visible.books.map((item) => item.id)).toEqual(['b1', 'b2', 'b4'])
    expect(visible.supplies.map((item) => item.id)).toEqual(['s1', 's2', 's6'])
  })

  it('groups sellable books by their creator, including publisher creators', () => {
    const groups = salesCatalog({ partners, books, supplies })
    expect(groups.map((group) => [group.creator.id, group.books.map((entry) => [entry.book.id, entry.supplies.map((item) => item.id)])])).toEqual([
      ['creator', [['b1', ['s1']]]],
      ['publisher', [['b2', ['s2']]]],
    ])
  })
})

