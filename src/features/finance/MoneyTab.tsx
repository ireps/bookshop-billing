import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'

export default function MoneyTab({ summary }: { summary: FinanceRecords['summary'] }) {
  return <section className="action-grid finance-grid">
    <button><strong>{money(summary.storeRetainedPaise)}</strong><span>Store retained revenue</span></button>
    <button><strong>{money(summary.partnerEarningsPaise)}</strong><span>Partner earnings</span></button>
    <button><strong>{money(summary.overheadPaise)}</strong><span>Business expenses</span></button>
    <button><strong>{money(summary.operatingResultPaise)}</strong><span>Operating result</span></button>
  </section>
}
