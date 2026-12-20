import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { ExpenseService, FairCloseService, ReconciliationService, SettlementService } from '../src/services/finance'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import type { EntityEnvelope } from '../src/types/domain'

describe('sales and inventory services', () => {
  const repository = new LocalRepository()
  let fairId: string
  let creatorId: string
  let supplyId: string
  let bookId: string

  beforeEach(async () => {
    await db.delete()
    await db.open()
    const fair = await new FairService(repository).create({
      name: 'Test Fair', location: 'Local', startDate: '2026-12-19', endDate: '2026-12-20',
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A', 'B'],
    })
    fairId = fair.id
    const creator = await new PartnerService(repository).create({
      name: 'Creator', partnerType: 'creator', contact: '', notes: '',
      defaultStoreShareBps: 5000, active: true,
    })
    creatorId = creator.id
    const book = await new BookService(repository).createBook({
      title: 'Test Book', creatorPartnerId: creator.id, isbn: '', edition: '', active: true,
    })
    bookId = book.id
    const supply = await new BookService(repository).createSupply({
      bookId: book.id, settlementPartnerId: creator.id, mrpPaise: 22000,
      storeShareBps: 5000, effectiveDate: '2026-12-19', active: true,
    })
    supplyId = supply.id
    await new InventoryService(repository).receive(fairId, '2026-12-19', [{ bookSupplyId: supply.id, quantity: 5 }])
  })

  afterEach(() => db.close())

  it('defaults new supply sale price to 10 percent below MRP', async () => {
    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    expect(supplies.find((supply) => supply.id === supplyId)?.salePricePaise).toBe(19800)
  })

  it('creates supplies with a backdated effective date and initial price history', async () => {
    // A book and supplier with no price line yet (the seeded book already has one, so a new price would join it).
    const book = await new BookService(repository).createBook({ title: 'Second Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: true })
    const supply = await new BookService(repository).createSupply({
      bookId: book.id, settlementPartnerId: creatorId, mrpPaise: 24000, salePricePaise: 21600,
      effectiveDate: '2026-12-10', active: true,
    })

    expect(supply.effectiveDate).toBe('2026-12-10')
    expect(supply.priceHistory).toEqual([
      { effectiveDate: '2026-12-10', mrpPaise: 24000, salePricePaise: 21600 },
    ])
  })

  it('updates partner details without changing its identity', async () => {
    const partners = await new PartnerService(repository).list()
    const creator = partners.find((partner) => partner.id === creatorId)!
    await new PartnerService(repository).update({
      ...creator, name: 'Updated Creator', contact: 'creator@example.test', notes: 'Updated details',
      defaultStoreShareBps: 6000,
    })

    const updated = (await new PartnerService(repository).list()).find((partner) => partner.id === creatorId)
    expect(updated).toMatchObject({
      id: creatorId, name: 'Updated Creator', contact: 'creator@example.test',
      notes: 'Updated details', defaultStoreShareBps: 6000,
    })
  })

  it('edits book details without changing book or supply identities and records history', async () => {
    const book = (await repository.getAll('Book') as Extract<EntityEnvelope, { type: 'Book' }>[])
      .find((item) => item.id === bookId)!
    await new BookService(repository).updateBook({
      ...book, title: 'Revised Test Book', edition: 'Second edition', isbn: '9780000000000',
    }, 'Corrected catalogue details')

    const updated = (await repository.getAll('Book') as Extract<EntityEnvelope, { type: 'Book' }>[])
      .find((item) => item.id === bookId)!
    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'book-edited')
    expect(updated).toMatchObject({ id: bookId, title: 'Revised Test Book', edition: 'Second edition', isbn: '9780000000000' })
    expect(supplies.find((item) => item.id === supplyId)?.bookId).toBe(bookId)
    expect(audit).toMatchObject({ entityType: 'Book', entityId: bookId, reason: 'Corrected catalogue details' })
  })

  it('edits supply details and keeps price changes date-effective', async () => {
    const service = new BookService(repository)
    await service.updateSupply({
      supplyId, bookId, settlementPartnerId: creatorId,
      mrpPaise: 25000, salePricePaise: 23000,
      priceEffectiveDate: '2026-12-20', correctionReason: 'Corrected the supply details',
    })

    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const supply = supplies.find((item) => item.id === supplyId)!
    expect(supply.priceHistory).toEqual([
      { effectiveDate: '2026-12-19', mrpPaise: 22000, salePricePaise: 19800 },
      { effectiveDate: '2026-12-20', mrpPaise: 25000, salePricePaise: 23000 },
    ])
    expect(supply.mrpPaise).toBe(25000)
    expect(supply.salePricePaise).toBe(23000)
  })

  it('edits a received-stock posting in place and records before and after snapshots', async () => {
    const service = new InventoryService(repository)
    const receipt = (await repository.getAll('InventoryReceipt') as Extract<EntityEnvelope, { type: 'InventoryReceipt' }>[])
      .find((item) => item.fairId === fairId)!
    const originalMovement = (await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[])
      .find((item) => item.sourceId === receipt.id)!

    await service.editReceipt(receipt.id, '2026-12-20', [{ bookSupplyId: supplyId, quantity: 8 }], 'Corrected delivery', 'Supplier confirmed quantity')

    const updatedReceipt = (await repository.getAll('InventoryReceipt') as Extract<EntityEnvelope, { type: 'InventoryReceipt' }>[])
      .find((item) => item.id === receipt.id)!
    const updatedMovement = (await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[])
      .find((item) => item.id === originalMovement.id)!
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[])
      .find((item) => item.operation === 'inventory-receipt-edited')!

    expect(updatedReceipt).toMatchObject({ id: receipt.id, businessDate: '2026-12-20', notes: 'Corrected delivery' })
    expect(updatedMovement).toMatchObject({ id: originalMovement.id, quantityDelta: 8, businessDate: '2026-12-20' })
    expect((await service.availableStock(fairId))[supplyId]).toBe(8)
    expect(audit).toMatchObject({
      entityType: 'InventoryReceipt', entityId: receipt.id, reason: 'Supplier confirmed quantity',
      beforeSnapshot: { movements: [originalMovement] },
      afterSnapshot: { movements: [updatedMovement] },
    })
  })

  it('edits a physical count without changing later inventory movements', async () => {
    const service = new InventoryService(repository)
    await service.adjust(fairId, supplyId, 3, 'Initial count', '2026-12-19')
    await service.receive(fairId, '2026-12-20', [{ bookSupplyId: supplyId, quantity: 4 }])
    const originalCount = (await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[])
      .find((item) => item.sourceType === 'StockCount')!

    await service.editStockCount(originalCount.id, 4, '2026-12-21', 'Corrected count')

    const updatedCount = (await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[])
      .find((item) => item.id === originalCount.id)!
    const audits = await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]
    const editAudit = audits.find((item) => item.operation === 'stock-count-edited')!
    expect(updatedCount).toMatchObject({ id: originalCount.id, quantityDelta: -1, businessDate: '2026-12-21' })
    expect((await service.availableStock(fairId))[supplyId]).toBe(8)
    expect(editAudit).toMatchObject({
      entityId: originalCount.id, reason: 'Corrected count',
      beforeSnapshot: { countedQuantity: 3 },
      afterSnapshot: { countedQuantity: 4 },
    })

    await service.editStockCount(originalCount.id, 2, '2026-12-22', 'Second correction')
    expect((await service.availableStock(fairId))[supplyId]).toBe(6)
  })

  it('rejects invalid stock count quantities and missing correction reasons', async () => {
    const service = new InventoryService(repository)
    await expect(service.adjust(fairId, supplyId, 1.5, 'Invalid count', '2026-12-19')).rejects.toThrow('non-negative whole number')
    await expect(service.editStockCount('missing', 4, '2026-12-19', '')).rejects.toThrow('reason')
    expect((await repository.getAll('InventoryMovement')).filter((item) => item.type === 'InventoryMovement' && item.sourceType === 'StockCount')).toHaveLength(0)
  })

  it('edits expenses in place, updates partner balances and records corrections', async () => {
    const service = new ExpenseService(repository)
    const original = await service.create({
      fairId, category: 'transport', businessDate: '2026-12-19', amountPaise: 2500,
      paymentMode: 'cash', paidBy: 'OnlyCartoons', partnerId: creatorId,
      chargeType: 'partner', reason: 'Shared delivery', notes: '',
    })
    const originalLedger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[])[0]

    await service.update(original.id, {
      fairId, category: 'transport', businessDate: '2026-12-20', amountPaise: 3000,
      paymentMode: 'online', paidBy: 'OnlyCartoons', partnerId: creatorId,
      chargeType: 'partner', reason: 'Corrected delivery', notes: 'Updated receipt',
    }, 'Receipt amount was entered incorrectly')

    const updatedLedger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[])[0]
    expect(updatedLedger).toMatchObject({
      id: originalLedger.id, sourceId: original.id, signedAmountPaise: -3000,
      businessDate: '2026-12-20', partnerId: creatorId,
    })
    await service.update(original.id, {
      fairId, category: 'transport', businessDate: '2026-12-20', amountPaise: 3000,
      paymentMode: 'online', paidBy: 'OnlyCartoons', partnerId: null,
      chargeType: 'overhead', reason: '', notes: 'Updated receipt',
    }, 'Reclassified as overhead')

    expect(await repository.getAll('PartnerLedgerEntry')).toHaveLength(0)
    const audits = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).filter((item) => item.operation === 'expense-edited')
    expect(audits).toHaveLength(2)
    expect(audits.map((audit) => audit.reason)).toEqual(expect.arrayContaining([
      'Receipt amount was entered incorrectly', 'Reclassified as overhead',
    ]))
    expect(audits.every((audit) => audit.entityId === original.id)).toBe(true)
  })

  it('edits settlements in place and updates the linked partner balance entry', async () => {
    const service = new SettlementService(repository)
    const original = await service.settle({
      fairId, partnerId: creatorId, direction: 'paid-to-partner', amountPaise: 1000,
      paymentMode: 'cash', reference: 'R1', businessDate: '2026-12-19',
    })
    const originalLedger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[])
      .find((entry) => entry.sourceId === original.id)!
    await service.update(original.id, {
      fairId, partnerId: creatorId, direction: 'received-from-partner', amountPaise: 1500,
      paymentMode: 'online', reference: 'R2', businessDate: '2026-12-20',
    }, 'Settlement direction was recorded incorrectly')

    const updated = (await repository.getAll('PartnerSettlement') as Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[])
      .find((item) => item.id === original.id)!
    const ledger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[])
      .find((entry) => entry.sourceId === original.id)!
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'settlement-edited')
    expect(updated).toMatchObject({ id: original.id, direction: 'received-from-partner', amountPaise: 1500, businessDate: '2026-12-20' })
    expect(ledger).toMatchObject({ id: originalLedger.id, signedAmountPaise: 1500, transactionType: 'settlement-received' })
    expect(audit).toMatchObject({ entityId: original.id, reason: 'Settlement direction was recorded incorrectly' })
  })

  it('edits daily closings in place and audits the recalculated reconciliation', async () => {
    const service = new ReconciliationService(repository)
    const original = await service.closeDay({
      fairId, businessDate: '2026-12-19', openingFloatPaise: 10000, reason: '',
    }, 10000)
    const updated = await service.updateClosing(original.id, {
      fairId, businessDate: '2026-12-19', openingFloatPaise: 5000,
    }, 8000, 'Corrected the opening cash')

    expect(updated).toMatchObject({ id: original.id, openingFloatPaise: 5000, expectedClosingCashPaise: 5000, physicalClosingCashPaise: 8000, differencePaise: 3000 })
    expect((await repository.getAll('DailyClosing'))).toHaveLength(1)
    expect((await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'daily-closing-edited'))
      .toMatchObject({ entityId: original.id, reason: 'Corrected the opening cash' })
  })

  it('edits a fair close by replacing its inventory movements and auditing the correction', async () => {
    const nextFair = await new FairService(repository).create({
      name: 'Next Fair', location: 'Local', startDate: '2027-01-01', endDate: '2027-01-02',
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A'],
    })
    const service = new FairCloseService(repository)
    const original = await service.closeFair(fairId, nextFair.id, '2026-12-20', 'Fair ended', [
      { bookSupplyId: supplyId, returned: 3, carried: 2, damaged: 0, missing: 0 },
    ])
    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(0)
    expect((await new InventoryService(repository).availableStock(nextFair.id))[supplyId]).toBe(2)

    await service.editFairClose(original.id, nextFair.id, '2026-12-21', 'Updated close', [
      { bookSupplyId: supplyId, returned: 1, carried: 4, damaged: 0, missing: 0 },
    ], 'Carry-forward quantity was incorrect')

    const closings = await repository.getAll('FairClosing') as Extract<EntityEnvelope, { type: 'FairClosing' }>[]
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'fair-closing-edited')
    expect(closings).toHaveLength(1)
    expect(closings[0]).toMatchObject({ id: original.id, businessDate: '2026-12-21', reason: 'Updated close' })
    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(0)
    expect((await new InventoryService(repository).availableStock(nextFair.id))[supplyId]).toBe(4)
    expect(audit).toMatchObject({ entityId: original.id, reason: 'Carry-forward quantity was incorrect' })
  })

  it('keeps bill-book counters independent', async () => {
    const sales = new SalesService(repository)
    expect(await sales.nextBillNumber(fairId, 'A')).toBe(1)
    expect(await sales.nextBillNumber(fairId, 'B')).toBe(1)
    await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
    })
    expect(await sales.nextBillNumber(fairId, 'A')).toBe(2)
    expect(await sales.nextBillNumber(fairId, 'B')).toBe(1)
  })

  it('edits a bill in place and recalculates stock, payments and partner earnings', async () => {
    const sales = new SalesService(repository)
    const original = await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
    })
    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(3)

    await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
      editingBillId: original.id,
      correctionReason: 'Corrected sold quantity',
    })

    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(4)
    const bills = await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    expect(bills).toHaveLength(1)
    expect(bills[0].netSalePaise).toBe(19800)
    const payments = (await repository.getAll('Payment') as Extract<EntityEnvelope, { type: 'Payment' }>[]).filter((payment) => payment.billId === original.id)
    expect(payments).toHaveLength(1)
    expect(payments[0].amountPaise).toBe(19800)
    const savedLines = await repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]
    expect(savedLines[0].saleUnitPaise).toBe(19800)
    const earnings = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]).filter((entry) => entry.sourceId === original.id)
    expect(earnings).toHaveLength(1)
    expect(earnings[0].signedAmountPaise).toBe(8800)
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'sales-bill-edited')
    expect(audit).toMatchObject({ entityId: original.id, reason: 'Corrected sold quantity' })
  })

  it('rejects invalid custom bill totals without persisting financial records', async () => {
    const sales = new SalesService(repository)
    await expect(sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '13', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      comboPricePaise: Number.NaN, paymentMode: 'cash',
    })).rejects.toThrow('Invalid selling amount')
    expect(await repository.getAll('SalesBill')).toHaveLength(0)
  })

  it('allocates discounted combo packs by agreed book percentages and records creator earnings', async () => {
    const secondCreator = await new PartnerService(repository).create({
      name: 'Second Creator', partnerType: 'creator', contact: '', notes: '',
      defaultStoreShareBps: 2000, active: true,
    })
    const secondBook = await new BookService(repository).createBook({
      title: 'Second Book', creatorPartnerId: secondCreator.id, isbn: '', edition: '', active: true,
    })
    const secondSupply = await new BookService(repository).createSupply({
      bookId: secondBook.id, settlementPartnerId: secondCreator.id, mrpPaise: 22000,
      storeShareBps: 2000, effectiveDate: '2026-12-19', active: true,
    })
    await new InventoryService(repository).receive(fairId, '2026-12-19', [{ bookSupplyId: secondSupply.id, quantity: 1 }])

    const bill = await new SalesService(repository).saveSale({
      fairId, billBookCode: 'A', billNumber: '41', businessDate: '2026-12-19',
      lines: [
        { bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bundleShareBps: 7000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId },
        { bookSupplyId: secondSupply.id, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 2000, bundleShareBps: 3000, bookId: secondBook.id, creatorPartnerId: secondCreator.id, settlementPartnerId: secondCreator.id },
      ],
      comboPricePaise: 30000, paymentMode: 'cash',
    })

    const salesLines = (await repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]).filter((line) => line.billId === bill.id)
    expect(bill).toMatchObject({ netSalePaise: 30000, bundleAllocationType: 'custom' })
    expect(salesLines.map((line) => [line.bundleShareBpsSnapshot, line.netSellingAmountPaise, line.partnerEarningsPaise])
      .sort((left, right) => (left[0] ?? 0) - (right[0] ?? 0))).toEqual([
      [3000, 9000, 4600], [7000, 21000, 10000],
    ])
    await new InventoryService(repository).receive(fairId, '2026-12-19', [
      { bookSupplyId: supplyId, quantity: 1 }, { bookSupplyId: secondSupply.id, quantity: 1 },
    ])
    await expect(new SalesService(repository).saveSale({
      fairId, billBookCode: 'A', billNumber: '42', businessDate: '2026-12-19',
      lines: [
        { bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bundleShareBps: 6000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId },
        { bookSupplyId: secondSupply.id, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 2000, bundleShareBps: 3000, bookId: secondBook.id, creatorPartnerId: secondCreator.id, settlementPartnerId: secondCreator.id },
      ],
      comboPricePaise: 30000, paymentMode: 'cash',
    })).rejects.toThrow('total 100%')
  })
})

describe('IndexedDB v2 to v3 migration', () => {
  afterEach(() => db.close())

  it('sets default sale prices and initializes counters from existing bills', async () => {
    await db.delete()
    const repository = new LocalRepository()
    const oldDb = new Dexie('OnlyCartoonsBookshop')
    oldDb.version(1).stores({ vaultMetadata: 'vaultId', encryptedRecords: 'id, keyVersion, updatedAt' })
    oldDb.version(2).stores({ vaultMetadata: null, encryptedRecords: null, records: 'id, type, updatedAt' })
    await oldDb.open()
    const records = oldDb.table('records')
    const oldSupply = {
      type: 'BookSupply', id: 'supply-old', bookId: 'book', settlementPartnerId: 'creator',
      mrpPaise: 10000, storeShareBps: 5000, effectiveDate: '2026-12-19', active: true,
      updatedAt: '2026-12-19T00:00:00.000Z',
    }
    const bill = {
      type: 'SalesBill', id: 'bill-old', fairId: 'fair-old', billBookCode: 'B', billNumber: '24',
      businessDate: '2026-12-19', enteredAt: '2026-12-19T00:00:00.000Z', grossMrpPaise: 10000,
      discountPaise: 1000, netSalePaise: 9000, status: 'posted', updatedAt: '2026-12-19T00:00:00.000Z',
    }
    await records.bulkPut([
      { id: 'legacy-supply-record', type: 'BookSupply', updatedAt: oldSupply.updatedAt, payload: oldSupply },
      { id: 'legacy-bill-record', type: 'SalesBill', updatedAt: bill.updatedAt, payload: bill },
    ])
    oldDb.close()

    await db.open()
    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    expect(supplies).toHaveLength(1)
    expect(supplies[0].id).toBe('supply-old')
    expect(supplies[0].salePricePaise).toBe(9000)
    const counters = await repository.getAll('BillBookCounter') as Extract<EntityEnvelope, { type: 'BillBookCounter' }>[]
    expect(counters).toHaveLength(1)
    expect(counters[0].nextNumber).toBe(25)
  })
})
