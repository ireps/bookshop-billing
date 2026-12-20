const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

interface AlphabetFilterProps {
  label: string
  value: string
  onChange: (letter: string) => void
}

export default function AlphabetFilter({ label, value, onChange }: AlphabetFilterProps) {
  return <div className="alphabet-filter" role="group" aria-label={label}>
    <span className="alphabet-filter-label">{label}</span>
    <button type="button" className={value === '' ? 'active' : ''} aria-pressed={value === ''} onClick={() => onChange('')}>All</button>
    {alphabet.map((letter) => <button
      type="button"
      className={value === letter ? 'active' : ''}
      aria-pressed={value === letter}
      key={letter}
      onClick={() => onChange(letter)}
    >{letter}</button>)}
  </div>
}
