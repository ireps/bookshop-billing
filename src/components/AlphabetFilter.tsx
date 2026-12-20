import { cn } from '../lib/utils'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

interface AlphabetFilterProps {
  label: string
  value: string
  onChange: (letter: string) => void
}

/** A compact first-letter filter: one line that scrolls sideways. The label is for screen readers. */
export default function AlphabetFilter({ label, value, onChange }: AlphabetFilterProps) {
  const item = (active: boolean) => cn('h-8 min-w-8 shrink-0 cursor-pointer rounded-md px-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground',
    active && 'active bg-accent font-semibold text-accent-foreground')
  return <div className="alphabet-filter flex items-center gap-0.5 overflow-x-auto py-1 no-print" role="group" aria-label={label}>
    <span className="sr-only">{label}</span>
    <button type="button" className={item(value === '')} aria-pressed={value === ''} onClick={() => onChange('')}>All</button>
    {alphabet.map((letter) => <button type="button" key={letter} className={item(value === letter)} aria-pressed={value === letter} onClick={() => onChange(letter)}>{letter}</button>)}
  </div>
}
