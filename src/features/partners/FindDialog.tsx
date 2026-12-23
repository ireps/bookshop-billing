import { useMemo, useState } from 'react'
import { BookOpen, ChevronRight } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import SearchBox from '../../components/SearchBox'
import { matchesSearch } from '../../domain/search'
import { sortByName } from '../../domain/alphabetFilter'
import { useAppStore } from '../../stores/appStore'
import type { Book, Partner } from './usePartnersData'

const SHOWN = 40

/**
 * Go straight to any partner or book from a partner's or book's page: a search over names and titles, so with
 * dozens of partners there is no need to go back to the list. Back then returns to the page it was opened from.
 */
export default function FindDialog({ partners, books, onClose }: { partners: Partner[]; books: Book[]; onClose: () => void }) {
  const openPartner = useAppStore((state) => state.openPartner)
  const openBook = useAppStore((state) => state.openBook)
  const [search, setSearch] = useState('')
  const nameOf = useMemo(() => new Map(partners.map((partner) => [partner.id, partner.name])), [partners])
  const foundPartners = sortByName(partners.filter((partner) => matchesSearch(search, partner.name)), (partner) => partner.name)
  const foundBooks = sortByName(books.filter((book) => matchesSearch(search, book.title, nameOf.get(book.creatorPartnerId) ?? '')), (book) => book.title)
  const go = (open: () => void) => { onClose(); open() }
  const row = 'flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-left hover:bg-accent'
  return <Dialog side title="Find a partner or book" onClose={onClose}>
    <SearchBox value={search} onChange={setSearch} label="Name or title" />
    <section aria-label="Partners found" className="grid gap-1">
      <h3 className="text-sm font-semibold text-muted-foreground">Partners ({foundPartners.length})</h3>
      {foundPartners.slice(0, SHOWN).map((partner) => <button key={partner.id} type="button" className={row} onClick={() => go(() => openPartner(partner.id))}>
        <span className="grid"><span className="font-medium">{partner.name}</span><span className="text-xs capitalize text-muted-foreground">{partner.partnerType}{partner.active ? '' : ' · inactive'}</span></span>
        <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
      </button>)}
      {foundPartners.length === 0 && <p className="px-3 text-sm text-muted-foreground">No partner matches.</p>}
    </section>
    <section aria-label="Books found" className="grid gap-1">
      <h3 className="text-sm font-semibold text-muted-foreground">Books ({foundBooks.length})</h3>
      {foundBooks.slice(0, SHOWN).map((book) => <button key={book.id} type="button" className={row} onClick={() => go(() => openBook(book.id))}>
        <span className="flex items-center gap-2"><BookOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="grid"><span className="font-medium">{book.title}</span><span className="text-xs text-muted-foreground">{nameOf.get(book.creatorPartnerId) ?? 'Unknown creator'}{book.active ? '' : ' · inactive'}</span></span></span>
        <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
      </button>)}
      {foundBooks.length === 0 && <p className="px-3 text-sm text-muted-foreground">No book matches.</p>}
    </section>
    {(foundPartners.length > SHOWN || foundBooks.length > SHOWN) && <p className="text-sm text-muted-foreground">Type more of the name to see the rest.</p>}
  </Dialog>
}
