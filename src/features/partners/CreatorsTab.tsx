import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { useAppStore } from '../../stores/appStore'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import type { TabProps } from './usePartnersData'

export default function CreatorsTab({ data, shown, onEditSupply }: TabProps & { onEditSupply: (supplyId: string) => void }) {
  const { partners, books, supplies, stock } = data
  const setDestination = useAppStore((state) => state.setDestination)
  const creatorTitles = (creatorId: string) => books.filter((book) => book.creatorPartnerId === creatorId).map((book) => book.title)
  const isCreator = (partner: { partnerType: string }) => partner.partnerType === 'creator' || partner.partnerType === 'mixed'
  const today = todayLocal()
  const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
  return <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
    {sortByName(partners.filter(isCreator), (creator) => creator.name).filter((creator) => shown(creator.name, ...creatorTitles(creator.id))).map((creator) => {
      const creatorBooks = sortByName(books.filter((book) => book.creatorPartnerId === creator.id), (book) => book.title)
      const creatorSupplies = supplies.filter((supply) => creatorBooks.some((book) => book.id === supply.bookId))
      return <Card key={creator.id}>
        <CardHeader>
          <div className="grid gap-1">
            <CardTitle>{creator.name}</CardTitle>
            <CardDescription>{creatorBooks.length} books · {creatorSupplies.reduce((total, supply) => total + (stock[supply.id] ?? 0), 0)} available</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="gap-3">
          {creatorBooks.map((book) => <div className="grid gap-1" key={book.id}>
            <p className="font-medium">{book.title}</p>
            {sortByName(creatorSupplies.filter((supply) => supply.bookId === book.id), (supply) => partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? '').map((supply) => {
              const prices = supplyPriceAtDate(supply, today)
              return <div className="flex flex-wrap items-center justify-between gap-2 text-sm" key={supply.id}>
                <span className="text-muted-foreground tabular-nums">{partners.find((partner) => partner.id === supply.settlementPartnerId)?.name ?? 'Unknown supplier'} · MRP {money(prices.mrpPaise)} · Stock {stock[supply.id] ?? 0}</span>
                <span className="flex items-center gap-3"><span className="tabular-nums">Sale {money(prices.salePricePaise)}</span>
                  <Button size="sm" variant="outline" onClick={() => onEditSupply(supply.id)}>Edit price</Button></span>
              </div>
            })}
          </div>)}
          {creatorBooks.length === 0 && <p className="text-sm text-muted-foreground">No books registered.</p>}
        </CardContent>
        <CardFooter>
          <Button variant="outline" onClick={() => setDestination('inventory')}>Receive / count stock</Button>
          <Button variant="outline" onClick={() => setDestination('sales')}>Record a sale</Button>
        </CardFooter>
      </Card>
    })}
    {partners.some(isCreator) && !partners.some((partner) => isCreator(partner) && shown(partner.name, ...creatorTitles(partner.id))) && <p className="text-sm text-muted-foreground">No creators match this filter.</p>}
  </div>
}
