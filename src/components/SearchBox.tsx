interface SearchBoxProps { value: string; onChange: (value: string) => void; label?: string }

export default function SearchBox({ value, onChange, label = 'Search book or artist' }: SearchBoxProps) {
  return <div className="search-box">
    <label>{label}<input type="search" value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" /></label>
    {value && <button type="button" className="secondary" onClick={() => onChange('')}>Clear</button>}
  </div>
}
