import type { ReactNode } from 'react'
import { Printer, Download } from 'lucide-react'
import { saveCsv } from './reportFiles'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import { money } from './shared'

/** Download CSV and Print buttons for a report; hidden on paper. */
export function ReportActions({ csv, name, onMessage, children }: { csv?: () => string; name: string; onMessage: (text: string) => void; children?: ReactNode }) {
  return <div className="no-print flex flex-wrap items-center justify-end gap-2">
    {children}
    {csv && <Button variant="outline" onClick={() => void saveCsv(csv(), name, onMessage)}><Download />Download CSV</Button>}
    <Button variant="outline" onClick={() => window.print()}><Printer />Print</Button>
  </div>
}

/** A headline figure with a coloured top edge. */
export function Figure({ label, paise, accent, note, tone }: { label: string; paise: number; accent: string; note?: string; tone?: 'good' | 'bad' }) {
  return <Card className={cn('gap-1 border-t-4', accent)}>
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className={cn('text-2xl font-semibold tabular-nums', tone === 'good' && 'text-emerald-700', tone === 'bad' && 'text-rose-700')}>{money(paise)}</p>
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </Card>
}

/** One step of a running calculation: "− Discounts ₹x", or a "= Net sales" subtotal in bold. */
export interface Step { label: string; paise: number; sign?: '+' | '−' | '='; note?: string }

/** A column of figures that add up, top to bottom, like a statement. */
export function Statement({ title, steps, label }: { title: string; steps: Step[]; label: string }) {
  return <Card className="gap-3">
    <h3 className="font-semibold">{title}</h3>
    <dl className="grid gap-1.5 text-sm" aria-label={label}>
      {steps.map((step) => <div key={step.label} className={cn('flex items-baseline justify-between gap-3', step.sign === '=' && 'border-t pt-1.5 font-semibold')}>
        <dt className={cn(step.sign === '−' && 'text-muted-foreground')}>
          {step.sign && step.sign !== '=' ? `${step.sign} ` : ''}{step.label}
          {step.note && <span className="block text-xs font-normal text-muted-foreground">{step.note}</span>}
        </dt>
        <dd className={cn('tabular-nums', step.sign === '=' && step.paise < 0 && 'text-rose-700')}>{money(step.paise)}</dd>
      </div>)}
    </dl>
  </Card>
}
