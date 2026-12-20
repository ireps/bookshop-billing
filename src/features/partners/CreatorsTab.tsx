import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { useAppStore } from '../../stores/appStore'
import type { TabProps } from './usePartnersData'

export default function CreatorsTab({ data, shown, onEditSupply }: TabProps & { onEditSupply: (supplyId: string) => void }) {
  const { partners, books, supplies, stock } = data
  const setDestination = useAppStore((state) => state.setDestination)
  const creatorTitles = (creatorId: string) => books.filter((book) => book.creatorPartnerId === creatorId).map((book) => book.title)
  const isCreator = (partner: { partnerType: string }) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'
  const today = todayLocal()
  return <section className="creator-grid">
    {sortByName(partners.filter(isCreator), (creator) => creator.name).filter((creator) => shown(creator.name, ...creatorTitles(creator.id))).map((creator) => {
      const creatorBooks = sortByName(books.filter((book) => book.creatorPartnerId === creator.id), (book) => book.title)
      const creatorSupplies = supplies.filter((supply) => creatorBooks.some((book) => book.id === supply.bookId))
      return <article className="creator-card" key={creator.id}>
        <div className="creator-card-header static"><span><strong>{creator.name}</strong><small>{creatorBooks.length} books · {creatorSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} available</small></span></div>
        <div className="creator-card-body">
          {creatorBooks.map((book) => <div className="creator-book" key={book.id}>
            <strong>{book.title}</strong>
            {sortByName(creatorSupplies.filter((supply) => supply.bookId === book.id), (supply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? '').map((supply) => <div className="supply-meta" key={supply.id}>
              <span>{partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? 'Unknown supplier'} · MRP ₹{(supplyPriceAtDate(supply, today).mrpPaise / 100).toFixed(2)} · Stock {stock[supply.id] ?? 0}</span>
              <span>Sale ₹{(supplyPriceAtDate(supply, today).salePricePaise / 100).toFixed(2)}</span>
              <button className="secondary" onClick={() => onEditSupply(supply.id)}>Edit supply</button>
            </div>)}
          </div>)}
          {creatorBooks.length === 0 && <p>No books registered.</p>}
          <div className="creator-actions"><button className="secondary" onClick={() => setDestination('inventory')}>Receive / count stock</button><button className="secondary" onClick={() => setDestination('sales')}>Record a sale</button></div>
        </div>
      </article>
    })}
    {partners.some(isCreator) && !partners.some((partner) => isCreator(partner) && shown(partner.name, ...creatorTitles(partner.id))) && <p>No creators match this filter.</p>}
  </section>
}
