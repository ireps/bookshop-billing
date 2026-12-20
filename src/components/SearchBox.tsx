import type { ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { Input } from './ui/input'
import { Button } from './ui/button'

interface SearchBoxProps { value: string; onChange: (value: string) => void; label?: string }

/** The one search field: a magnifier, the label as placeholder-free text for screen readers, and a clear button. */
export default function SearchBox({ value, onChange, label = 'Search book or artist' }: SearchBoxProps) {
  return <div className="search-box relative w-full max-w-md">
    <label>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" value={value} placeholder={label} onChange={(event) => onChange(event.target.value)} autoComplete="off" className="pr-11 pl-9" />
    </label>
    {value && <Button variant="ghost" size="icon-sm" className="absolute top-1/2 right-1 -translate-y-1/2" aria-label="Clear" onClick={() => onChange('')}><X /></Button>}
  </div>
}

/** The filter bar above a list: search, then the letter filter, on one tidy block. */
export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="filter-bar mb-4 grid gap-2">{children}</div>
}
