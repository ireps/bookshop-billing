
import { useCameBack, useSessionState } from '../../lib/useSessionState'
import { PartnerLink } from '../../components/EntityLinks'
import AlphabetFilter from '../../components/AlphabetFilter'
import BarChart from '../../components/BarChart'
import { FilterBar } from '../../components/SearchBox'
import { Badge } from '../../components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { matchesAlphabetFilter } from '../../domain/alphabetFilter'
import { partnerSharesCsv, type PartnerShareRow } from '../../services/financeReports'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'
import { ReportActions } from './reportParts'

/** The balance on two short lines, so the column stays narrow: the amount, then who owes it. */
function Owed({ paise }: { paise: number }) {
  return <><span className="block">{money(Math.abs(paise))}</span><span className="block text-xs font-normal text-muted-foreground">{paise >= 0 ? 'we owe' : 'they owe'}</span></>
}

export default function PartnerSharesTab({ report, scope, onMessage }: { report: FinanceRecords['report']; scope: string; onMessage: (text: string) => void }) {
  const [letter, setLetter] = useSessionState('finance.partnerLetter', '', useCameBack())
  const rows = report.partners.filter((row) => matchesAlphabetFilter(row.name, letter))
  const total = (pick: (row: PartnerShareRow) => number) => rows.reduce((sum, row) => sum + pick(row), 0)
  const selling = report.partners.filter((row) => row.netSalePaise > 0)
  // Columns that are empty for every partner are left out, so the table fits the iPad.
  const anyCharges = report.partners.some((row) => row.chargesPaise), anyPayments = report.partners.some((row) => row.paidPaise || row.receivedPaise)
  return <div className="grid gap-6 printable">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Partner shares · {scope}</h2>
        <p className="text-sm text-muted-foreground">Each creator’s and publisher’s sales, how they split, and what is still owed.</p>
      </div>
      <ReportActions name="partner-shares" csv={() => partnerSharesCsv(report.partners)} onMessage={onMessage} />
    </div>
    {selling.length > 0 && <Card>
      <CardHeader><CardTitle>Net sales by partner</CardTitle></CardHeader>
      <BarChart horizontal label="Net sales by partner" format={money} bars={selling.map((row) => ({ key: row.partnerId, label: row.name, value: row.netSalePaise }))} />
    </Card>}
    <Card>
      <CardHeader>
        <CardTitle>Shares and balances</CardTitle>
        <CardDescription>Net sales of their books split into the OnlyCartoons share and their earnings. The balance takes off charges and payments either way.</CardDescription>
      </CardHeader>
      <div className="no-print"><FilterBar><AlphabetFilter label="Partner first letter" value={letter} onChange={setLetter} /></FilterBar></div>
      {report.partners.length === 0 ? <p className="text-sm text-muted-foreground">No partner sales or payments yet.</p>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">No partners match this letter.</p>
          : <div className="overflow-x-auto"><Table aria-label="Partner shares">
            <TableHeader><TableRow>
              <TableHead>Partner</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">Net sales</TableHead>
              <TableHead className="text-right">OnlyCartoons</TableHead><TableHead className="text-right">Partner</TableHead>
              {anyCharges && <TableHead className="text-right">Charges</TableHead>}{anyPayments && <TableHead className="text-right">Paid / received</TableHead>}<TableHead className="text-right">Balance</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map((row) => <TableRow key={row.partnerId}>
              <TableCell className="font-medium"><PartnerLink partnerId={row.partnerId} name={row.name} className="min-h-11" />{row.member && <Badge variant="secondary" className="ml-2">Member</Badge>}</TableCell>
              <TableCell className="text-right tabular-nums">{row.copies}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.netSalePaise)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.storeSharePaise)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.earningsPaise)}</TableCell>
              {anyCharges && <TableCell className="text-right tabular-nums">{row.chargesPaise ? money(row.chargesPaise) : '–'}</TableCell>}
              {anyPayments && <TableCell className="text-right tabular-nums whitespace-nowrap">{row.paidPaise || row.receivedPaise ? `${money(row.paidPaise)} / ${money(row.receivedPaise)}` : '–'}</TableCell>}
              <TableCell className="text-right font-medium tabular-nums whitespace-nowrap"><Owed paise={row.balancePaise} /></TableCell>
            </TableRow>)}</TableBody>
            <TableFooter><TableRow>
              <TableCell>Total</TableCell>
              <TableCell className="text-right tabular-nums">{total((row) => row.copies)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.netSalePaise))}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.storeSharePaise))}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.earningsPaise))}</TableCell>
              {anyCharges && <TableCell className="text-right tabular-nums">{money(total((row) => row.chargesPaise))}</TableCell>}
              {anyPayments && <TableCell className="text-right tabular-nums whitespace-nowrap">{money(total((row) => row.paidPaise))} / {money(total((row) => row.receivedPaise))}</TableCell>}
              <TableCell className="text-right tabular-nums whitespace-nowrap"><Owed paise={total((row) => row.balancePaise)} /></TableCell>
            </TableRow></TableFooter>
          </Table></div>}
    </Card>
  </div>
}
