import { useState } from 'react'
import Field from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Card, CardFooter } from '../../components/ui/card'

interface Props {
  /** Resolves true when the bill book was created. */
  onCreate: (code: string) => Promise<boolean>
  onCancel: () => void
}

export default function NewBillBookForm({ onCreate, onCancel }: Props) {
  const [code, setCode] = useState('')
  const create = () => { void onCreate(code) }
  return <Card>
    <Field label="New bill book name"><input autoFocus value={code} onChange={(event) => setCode(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') create() }} placeholder="For example, B or Online" /></Field>
    <CardFooter>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button onClick={create}>Create bill book</Button>
    </CardFooter>
  </Card>
}
