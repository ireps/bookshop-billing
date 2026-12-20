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
import PartnersTab from './PartnersTab'
import BooksTab from './BooksTab'
import ComboPacksTab from './ComboPacksTab'

type Tab = 'partners' | 'books' | 'combos' | 'fair'
const TABS: [Tab, string][] = [['partners', 'Partners'], ['books', 'Books & prices'], ['combos', 'Combo packs'], ['fair', 'Fairs']]

function Partners() {
  const { data, defaults, refresh } = usePartnersData()
  const [tab, setTab] = useState<Tab>('partners')
  const [openPartnerId, setOpenPartnerId] = useState('')
  const onPartnerPage = tab === 'partners' && openPartnerId !== ''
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
    <PageHeader title="Partners & books" description="Tap a partner to see and change their details, books and prices in one place." />
    <div className="mb-4"><Tabs label="Partners and books sections" tabs={TABS} value={tab} onChange={(key) => { setTab(key); setOpenPartnerId('') }} /></div>
    {/* A partner's page shows all of that partner, so the filters for finding one are hidden there. */}
    {!onPartnerPage && <FilterBar>
      <SearchBox value={search} onChange={setSearch} />
      <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    </FilterBar>}
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    <div className="grid grid-cols-1 gap-6">
      {tab === 'fair' && <FairsTab {...tabProps} />}
      {tab === 'partners' && <PartnersTab {...tabProps} openId={openPartnerId} setOpenId={(id) => { setOpenPartnerId(id); window.scrollTo({ top: 0 }) }} />}
      {tab === 'books' && <BooksTab {...tabProps} />}
      {tab === 'combos' && <ComboPacksTab {...tabProps} />}
    </div>
  </>
}

export default Partners
