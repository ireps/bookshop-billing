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
import BookPage from './BookPage'
import { useAppStore } from '../../stores/appStore'

type Tab = 'partners' | 'books' | 'combos' | 'fair'
const TABS: [Tab, string][] = [['partners', 'Partners'], ['books', 'Books & prices'], ['combos', 'Combo packs'], ['fair', 'Fairs']]

function Partners() {
  const { data, defaults, refresh } = usePartnersData()
  const [tab, setTab] = useState<Tab>('partners')
  // A partner's or a book's page has its own address (#/partners/<id>, #/partners/book/<id>), so back and reload keep it.
  const openPartnerId = useAppStore((state) => state.partnerId) ?? ''
  const openBookId = useAppStore((state) => state.bookId) ?? ''
  const openPartner = useAppStore((state) => state.openPartner)
  const setDestination = useAppStore((state) => state.setDestination)
  const onPage = openPartnerId !== '' || openBookId !== ''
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
    {!onPage && <div className="mb-4"><Tabs label="Partners and books sections" tabs={TABS} value={tab} onChange={setTab} /></div>}
    {/* A partner's or book's page shows all of it, so the filters for finding one are hidden there. */}
    {!onPage && <FilterBar>
      <SearchBox value={search} onChange={setSearch} />
      <AlphabetFilter label="Record first letter" value={alphabetLetter} onChange={setAlphabetLetter} />
    </FilterBar>}
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    <div className="grid grid-cols-1 gap-6">
      {openBookId && <BookPage bookId={openBookId} refreshKey={data} setMessage={setMessage} setError={setError} />}
      {!openBookId && (openPartnerId || tab === 'partners') && <PartnersTab {...tabProps} openId={openPartnerId}
        setOpenId={(id) => { if (id) openPartner(id); else setDestination('partners'); window.scrollTo({ top: 0 }) }} />}
      {!onPage && tab === 'fair' && <FairsTab {...tabProps} />}
      {!onPage && tab === 'books' && <BooksTab {...tabProps} />}
      {!onPage && tab === 'combos' && <ComboPacksTab {...tabProps} />}
    </div>
  </>
}

export default Partners
