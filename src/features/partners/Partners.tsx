import { useCallback, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import SearchBox from '../../components/SearchBox'
import Toast from '../../components/Toast'
import { matchesSearch } from '../../domain/search'
import { matchesAlphabetFilter } from '../../domain/alphabetFilter'
import { usePartnersData, type TabProps } from './usePartnersData'
import FairsTab from './FairsTab'
import CreatorsTab from './CreatorsTab'
import PartnersTab from './PartnersTab'
import BooksTab from './BooksTab'
import SuppliesTab from './SuppliesTab'

type Tab = 'fair' | 'creators' | 'partners' | 'books' | 'supplies'
const TABS: [Tab, string][] = [['fair', 'Fairs'], ['creators', 'Creator catalogue'], ['partners', 'Partners'], ['books', 'Books'], ['supplies', 'Supplies']]

function Partners() {
  const { data, defaults, refresh } = usePartnersData()
  const [tab, setTab] = useState<Tab>('fair')
  /** A supply opened for editing from the Creator catalogue; the Supplies tab starts with it open. */
  const [supplyToEdit, setSupplyToEdit] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [alphabetLetter, setAlphabetLetter] = useState('')
  const [search, setSearch] = useState('')
  /** One letter bar (on the record's name) plus the search box (name and related names). */
  const shown = useCallback(
    (name: string, ...related: string[]) => matchesAlphabetFilter(name, alphabetLetter) && matchesSearch(search, name, ...related),
    [alphabetLetter, search],
  )
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const tabProps: TabProps = { data, defaults, refresh, shown, setMessage, setError }

  return <>
    <header className="page-header"><h1>Partners & books</h1></header>
    <div className="segmented">
      {TABS.map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => { setSupplyToEdit(''); setTab(key) }}>{label}</button>)}
    </div>
    <SearchBox value={search} onChange={setSearch} />
    <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {tab === 'fair' && <FairsTab {...tabProps} />}
    {tab === 'creators' && <CreatorsTab {...tabProps} onEditSupply={(supplyId) => { setSupplyToEdit(supplyId); setTab('supplies') }} />}
    {tab === 'partners' && <PartnersTab {...tabProps} />}
    {tab === 'books' && <BooksTab {...tabProps} />}
    {tab === 'supplies' && <SuppliesTab {...tabProps} initialEditId={supplyToEdit} />}
  </>
}

export default Partners
