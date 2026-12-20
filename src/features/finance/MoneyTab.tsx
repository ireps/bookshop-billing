import { Card } from '../../components/ui/card'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'

export default function MoneyTab({ summary }: { summary: FinanceRecords['summary'] }) {
  const figures: [string, number][] = [
    ['Store retained revenue', summary.storeRetainedPaise],
    ['Partner earnings', summary.partnerEarningsPaise],
    ['Business expenses', summary.overheadPaise],
    ['Operating result', summary.operatingResultPaise],
  ]
  return <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Money summary">
    {figures.map(([label, paise]) => <Card key={label} className="gap-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{money(paise)}</p>
    </Card>)}
  </section>
}
