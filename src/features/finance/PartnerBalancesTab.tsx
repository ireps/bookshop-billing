import { useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import type { Rec } from './shared'
import { money } from './shared'

export default function PartnerBalancesTab({ partners, balances }: { partners: Rec<'Partner'>[]; balances: Record<string, number> }) {
  const [letter, setLetter] = useState('')
  return <section className="list-panel"><h2>Partner balances</h2><AlphabetFilter label="Partner first letter" value={letter} onChange={setLetter} />
    {sortByName(partners, (partner) => partner.name).filter((partner) => matchesAlphabetFilter(partner.name, letter)).map((partner) => {
      const balance = balances[partner.id] ?? 0
      return <div className="list-row" key={partner.id}><strong>{partner.name}</strong><span>{balance >= 0 ? `We owe ${money(balance)}` : `${partner.name} owes ${money(-balance)}`}</span></div>
    })}
    {partners.length === 0 && <p>No partners.</p>}
    {partners.length > 0 && !partners.some((partner) => matchesAlphabetFilter(partner.name, letter)) && <p>No partners match this letter.</p>}
  </section>
}
