import { useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import { FilterBar } from '../../components/SearchBox'
import { Card, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import type { Rec } from './shared'
import { money } from './shared'

export default function PartnerBalancesTab({ partners, balances }: { partners: Rec<'Partner'>[]; balances: Record<string, number> }) {
  const [letter, setLetter] = useState('')
  const shown = sortByName(partners, (partner) => partner.name).filter((partner) => matchesAlphabetFilter(partner.name, letter))
  return <Card>
    <CardHeader><CardTitle>Partner balances</CardTitle></CardHeader>
    <FilterBar><AlphabetFilter label="Partner first letter" value={letter} onChange={setLetter} /></FilterBar>
    {shown.length > 0 && <Table>
      <TableHeader><TableRow><TableHead>Partner</TableHead><TableHead className="text-right">Balance</TableHead></TableRow></TableHeader>
      <TableBody>{shown.map((partner) => {
        const balance = balances[partner.id] ?? 0
        return <TableRow key={partner.id}>
          <TableCell className="font-medium">{partner.name}</TableCell>
          <TableCell className="text-right tabular-nums">{balance >= 0 ? `We owe ${money(balance)}` : `${partner.name} owes ${money(-balance)}`}</TableCell>
        </TableRow>
      })}</TableBody>
    </Table>}
    {partners.length === 0 && <p className="text-sm text-muted-foreground">No partners.</p>}
    {partners.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No partners match this letter.</p>}
  </Card>
}
