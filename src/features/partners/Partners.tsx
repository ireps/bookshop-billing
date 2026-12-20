import { useCallback, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import PageHeader from '../../components/PageHeader'
import SearchBox, { FilterBar } from '../../components/SearchBox'
import Tabs from '../../components/Tabs'
import Toast from '../../components/Toast'
import { matchesSearch } from '../../domain/search'
import { matchesAlphabetFilter } from '../../domain/alphabetFilter'
import { usePartnersData, type TabProps } from './usePartnersData'
import FairsTab from './FairsTab'
import CreatorsTab from './CreatorsTab'
import PartnersTab from './PartnersTab'
import BooksTab from './BooksTab'
import SuppliesTab from './SuppliesTab'
import ComboPacksTab from './ComboPacksTab'

type Tab = 'fair' | 'creators' | 'partners' | 'books' | 'supplies' | 'combos'
const TABS: [Tab, string][] = [['fair', 'Fairs'], ['creators', 'Creator catalogue'], ['partners', 'Partners'], ['books', 'Books'], ['supplies', 'Prices'], ['combos', 'Combo packs']]

function Partners() {
  const { data, defaults, refresh } = usePartnersData()
  const [tab, setTab] = useState<Tab>('fair')
  /** A price line opened for editing from the Creator catalogue; the Prices tab starts with it open. */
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
    <PageHeader title="Partners & books" />
    <div className="mb-4"><Tabs label="Partners and books sections" tabs={TABS} value={tab} onChange={(key) => { setSupplyToEdit(''); setTab(key) }} /></div>
    <FilterBar>
      <SearchBox value={search} onChange={setSearch} />
      <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    </FilterBar>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    <div className="grid grid-cols-1 gap-6">
      {tab === 'fair' && <FairsTab {...tabProps} />}
      {tab === 'creators' && <CreatorsTab {...tabProps} onEditSupply={(supplyId) => { setSupplyToEdit(supplyId); setTab('supplies') }} />}
      {tab === 'partners' && <PartnersTab {...tabProps} />}
      {tab === 'books' && <BooksTab {...tabProps} />}
      {tab === 'supplies' && <SuppliesTab {...tabProps} initialEditId={supplyToEdit} />}
      {tab === 'combos' && <ComboPacksTab {...tabProps} />}
    </div>
  </>
}

export default Partners
