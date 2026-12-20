import { useState } from 'react'

interface Props {
  /** Resolves true when the bill book was created. */
  onCreate: (code: string) => Promise<boolean>
  onCancel: () => void
}

export default function NewBillBookForm({ onCreate, onCancel }: Props) {
  const [code, setCode] = useState('')
  const create = () => { void onCreate(code) }
  return <section className="panel new-bill-book-form">
    <label>New bill book name<input autoFocus value={code} onChange={(event) => setCode(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') create() }} placeholder="For example, B or Online" /></label>
    <button className="primary" onClick={create}>Create bill book</button>
    <button className="secondary" onClick={onCancel}>Cancel</button>
  </section>
}
