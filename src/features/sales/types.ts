import type { EntityEnvelope } from '../../types/domain'

export type Fair = Extract<EntityEnvelope, { type: 'Fair' }>
export type Book = Extract<EntityEnvelope, { type: 'Book' }>
export type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>
export type Partner = Extract<EntityEnvelope, { type: 'Partner' }>
export type SalesBill = Extract<EntityEnvelope, { type: 'SalesBill' }>
export type SalesLine = Extract<EntityEnvelope, { type: 'SalesLine' }>
export type ComboPack = Extract<EntityEnvelope, { type: 'ComboPack' }>
export type Payment = Extract<EntityEnvelope, { type: 'Payment' }>
export type AuditLog = Extract<EntityEnvelope, { type: 'AuditLog' }>
export type ParkedBill = Extract<EntityEnvelope, { type: 'ParkedBill' }>

export interface DraftLine {
  supply: BookSupply
  quantity: number
  mrpUnitPaise: number
  saleUnitPaise: number
  bundleShareBps: number
  /** The price was changed for this bill, so a new sale date keeps it instead of the list price. */
  customPrice?: boolean
  /** What was typed in the price box, while it is not a valid amount. */
  priceText?: string
  /** Left out of the discount on the whole bill. */
  noDiscount?: boolean
}

/** A saved combo pack in the cart, and how many of it. */
export interface DraftPack {
  pack: ComboPack
  quantity: number
  /** This bill's price for one pack, when it differs from the pack's own price. */
  pricePaise?: number
  /** The price box's text while it is being typed. */
  priceText?: string
}

/** One pack's price on this bill. */
export const packUnitPrice = (entry: DraftPack) => entry.pricePaise ?? entry.pack.pricePaise

export type PaymentMode = 'cash' | 'online' | 'split'

export const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
