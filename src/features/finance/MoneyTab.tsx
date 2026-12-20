import { Card } from '../../components/ui/card'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'

export default function MoneyTab({ summary }: { summary: FinanceRecords['summary'] }) {
  const figures: [string, number, string][] = [
    ['Store retained revenue', summary.storeRetainedPaise, 'border-t-teal-500'],
    ['Partner earnings', summary.partnerEarningsPaise, 'border-t-violet-500'],
    ['Business expenses', summary.overheadPaise, 'border-t-rose-500'],
    ['Operating result', summary.operatingResultPaise, summary.operatingResultPaise < 0 ? 'border-t-rose-500' : 'border-t-emerald-500'],
  ]
  return <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Money summary">
    {figures.map(([label, paise, accent]) => <Card key={label} className={`gap-1 border-t-4 ${accent}`}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums ${label === 'Operating result' ? (paise < 0 ? 'text-rose-700' : 'text-emerald-700') : ''}`}>{money(paise)}</p>
    </Card>)}
  </section>
}
