/** Rupees with a minus sign for negatives, as on the partner and book pages. */
export const money = (paise: number) => `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toFixed(2)}`
/** What a partner's balance means: owed to them, owed by them, or settled. */
export const balanceText = (paise: number) => paise === 0 ? 'Settled' : paise > 0 ? `Owed ${money(paise)}` : `Owes ${money(-paise)}`
