/** One returned line: the copies back, the refund paid for them and the partner earnings taken back. */
export interface SalesReturnLine { salesLineId: string; bookSupplyId: string; quantity: number; refundPaise: number; partnerEarningsReversalPaise: number }

/** One book in a combo pack: its price line, its % of the pack price, and OnlyCartoons' % of that part. */
/** pricePaise is the book's price inside the pack; packs saved before book prices existed have only packShareBps. */
export interface ComboPackItem { bookSupplyId: string; packShareBps: number; storeShareBps: number; pricePaise?: number }

/** A saved bill set aside for later: 'review' needs checking, 'pending' waits for the customer to come back. No kind means review (older flags). */
/** The unsaved contents of a parked bill: books, packs and payment as typed at the till. */
export interface ParkedDraft {
  lines: { supplyId: string; quantity: number; mrpUnitPaise: number; saleUnitPaise: number; bundleShareBps: number; customPrice?: boolean; noDiscount?: boolean }[]
  packs: { packId: string; quantity: number; pricePaise?: number }[]
  combo: string
  customComboAllocation: boolean
  /** Discount on the whole bill, as typed, and whether it is rupees or a percentage. */
  discount?: string
  discountPercent?: boolean
  paymentMode: 'cash' | 'online' | 'split'
  cash: string
  online: string
  onlineReference: string
  cashReceived: string
  /** The customer paid less than the total; received is what they paid (cash or online mode). */
  paidShort?: boolean
  /** The customer paid more than the total; received is what they paid (cash or online mode). */
  paidMore?: boolean
  received?: string
}

export interface BillReview { note: string; flaggedAt: string; kind?: 'review' | 'pending' }

export type EntityEnvelope =
  | { type: 'Fair'; id: string; name: string; location: string; startDate: string; endDate: string; status: 'active' | 'closed'; defaultDiscountBps: number; billBooks: string[]; updatedAt: string }
  | { type: 'Partner'; id: string; name: string; partnerType: 'creator' | 'publisher' | 'mixed'; contact: string; notes: string; defaultStoreShareBps: number; active: boolean; /** One of the OnlyCartoons members, who share its profit equally. */ member?: boolean; /** What the share is taken on; missing means MRP. */ shareBasis?: 'mrp' | 'sale'; updatedAt: string }
  | { type: 'Book'; id: string; title: string; creatorPartnerId: string; isbn: string; edition: string; active: boolean; tileColor?: string; updatedAt: string }
  | { type: 'BookSupply'; id: string; bookId: string; settlementPartnerId: string; mrpPaise: number; salePricePaise?: number; priceHistory?: { effectiveDate: string; mrpPaise: number; salePricePaise: number }[]; /** Legacy: the share now comes from the settlement partner. */ storeShareBps?: number; /** The supplier gets exactly this per copy, whatever the sale price; missing means their %. */ partnerFixedPaise?: number; effectiveDate: string; active: boolean; lowStockThreshold?: number; updatedAt: string }
  | { type: 'Settings'; id: 'app'; key: string; value: unknown; updatedAt: string }
  | { type: 'InventoryReceipt'; id: string; fairId: string; partnerId: string; receiptReference: string; businessDate: string; notes: string; status: 'posted' | 'void'; updatedAt: string }
  | { type: 'InventoryMovement'; id: string; fairId: string; bookSupplyId: string; movementType: 'receipt' | 'sale' | 'return' | 'damage' | 'adjustment' | 'carry-forward'; quantityDelta: number; sourceType: string; sourceId: string; businessDate: string; reason: string; updatedAt: string }
  | { type: 'SalesBill'; id: string; fairId: string; billBookCode: string; billNumber: string; businessDate: string; enteredAt: string; grossMrpPaise: number; discountPaise: number; netSalePaise: number; bundleAllocationType?: 'mrp' | 'custom'; status: 'posted' | 'void'; review?: BillReview; /** Paise the customer did not pay; the store bears it. */ shortPaidPaise?: number; /** Paise the customer paid above the total (kept by the store as extra profit). */ overPaidPaise?: number; /** A discount taken off the whole bill, already spread into the lines. */ billDiscountPaise?: number; updatedAt: string }
  | { type: 'SalesLine'; id: string; billId: string; bookSupplyId: string; bookId: string; creatorPartnerId: string; settlementPartnerId: string; quantity: number; mrpUnitPaise: number; saleUnitPaise?: number; grossAmountPaise: number; discountPaise: number; netSellingAmountPaise: number; bundleShareBpsSnapshot?: number; /** Set when the line is one book of a combo pack: the pack, its price per pack and this book's % of it, as sold. */ comboPackId?: string; comboPackName?: string; comboPackPricePaise?: number; comboPackShareBps?: number; storeShareBpsSnapshot: number; /** 'sale' when the share was taken on the sale price; missing means MRP. */ shareBasisSnapshot?: 'sale'; /** The fixed amount per copy the supplier got, when the book had one. */ fixedPartnerUnitPaise?: number; storeShareEntitlementPaise: number; partnerEarningsPaise: number; discountShortfallPaise: number; /** This line's part of a discount on the whole bill (already taken off its net). */ billDiscountPartPaise?: number; /** Left out of the discount on the whole bill. */ noBillDiscount?: boolean; updatedAt: string }
  | { type: 'SalesReturn'; id: string; billId: string; fairId: string; businessDate: string; refundMode: 'cash' | 'online'; refundPaise: number; reason: string; lines: SalesReturnLine[]; updatedAt: string }
  | { type: 'Payment'; id: string; billId: string; paymentMode: 'cash' | 'online' | 'split-cash' | 'split-online'; amountPaise: number; reference: string; updatedAt: string }
  | { type: 'Expense'; id: string; fairId: string; category: string; businessDate: string; amountPaise: number; paymentMode: 'cash' | 'online'; paidBy: string; /** The member who paid from their own money; missing means the shop's cash or online paid. */ paidByPartnerId?: string; partnerId: string | null; chargeType: 'overhead' | 'partner'; reason: string; notes: string; updatedAt: string }
  | { type: 'PartnerLedgerEntry'; id: string; fairId: string; partnerId: string; transactionType: 'sale-earnings' | 'settlement-paid' | 'settlement-received' | 'partner-charge' | 'sale-reversal'; signedAmountPaise: number; sourceType: string; sourceId: string; businessDate: string; updatedAt: string }
  | { type: 'PartnerSettlement'; id: string; fairId: string; partnerId: string; direction: 'paid-to-partner' | 'received-from-partner'; amountPaise: number; paymentMode: 'cash' | 'online'; reference: string; businessDate: string; updatedAt: string }
  | { type: 'DailyClosing'; id: string; fairId: string; businessDate: string; openingFloatPaise: number; physicalClosingCashPaise: number; expectedClosingCashPaise: number; differencePaise: number; status: 'open' | 'closed'; reason: string; updatedAt: string; /** Online (PhonePe) received: expected from the day's records, the amount counted, and counted less expected. */ expectedOnlinePaise?: number; countedOnlinePaise?: number; onlineDifferencePaise?: number }
  | { type: 'AuditLog'; id: string; entityType: string; entityId: string; operation: string; beforeSnapshot: unknown; afterSnapshot: unknown; reason: string; createdAt: string }
  | { type: 'FairClosing'; id: string; fairId: string; nextFairId: string | null; businessDate: string; status: 'closed' | 'reopened'; reason: string; updatedAt: string }
  | { type: 'ComboPack'; id: string; name: string; /** Price of one pack. */ pricePaise: number; items: ComboPackItem[]; active: boolean; updatedAt: string }
  | { type: 'BillBookCounter'; id: string; fairId: string; billBookCode: string; nextNumber: number; updatedAt: string }
  /** A bill number kept aside while details are missing. Nothing is sold until it is resumed and saved. */
  | { type: 'ParkedBill'; id: string; fairId: string; billBookCode: string; billNumber: string; businessDate: string; note: string; draft: ParkedDraft; createdAt: string; updatedAt: string }

export const ENTITY_TYPES: readonly EntityEnvelope['type'][] = [
  'Fair', 'Partner', 'Book', 'BookSupply', 'Settings', 'InventoryReceipt', 'InventoryMovement', 'SalesBill', 'SalesLine', 'SalesReturn',
  'Payment', 'Expense', 'PartnerLedgerEntry', 'PartnerSettlement', 'DailyClosing', 'AuditLog', 'FairClosing', 'BillBookCounter', 'ComboPack', 'ParkedBill',
]
