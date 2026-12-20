import { useState } from 'react'
import { repository } from '../db/localRepository'
import { DeletionService, type DeletableType, type DeletePlan } from '../services/deletion'
import { Dialog } from './Dialog'
import { MenuItem } from './RowMenu'
import { Button } from './ui/button'
import { Alert } from './ui/alert'

const service = new DeletionService(repository)

interface DeleteButtonProps {
  type: DeletableType
  id: string
  /** Called after the record was erased or made inactive, with a message for the Toast. Reload the screen's data here. */
  onDone: (message: string) => void
  onError: (message: string) => void
  /** Short name for the button's accessible label, e.g. "bill A · 11". */
  name?: string
  /** 'menu' renders it as an item of a RowMenu; 'button' as an outlined destructive button. */
  as?: 'button' | 'menu'
}

/**
 * A Delete button. It shows what will be erased with the record and asks to confirm. Erasing is complete: nothing is
 * kept. When the record cannot be erased it says why, and offers Inactive for partners, books and price lines.
 */
export default function DeleteButton({ type, id, onDone, onError, name, as = 'menu' }: DeleteButtonProps) {
  const [plan, setPlan] = useState<DeletePlan>()
  const [busy, setBusy] = useState(false)

  async function open() {
    try { setPlan(await service.plan(type, id)) } catch (caught) { onError(caught instanceof Error ? caught.message : 'Could not check this record') }
  }

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true)
    try {
      await action()
      setPlan(undefined)
      onDone(message)
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : 'Nothing was erased')
    } finally {
      setBusy(false)
    }
  }

  const close = () => setPlan(undefined)
  const label = name ? `Delete ${name}` : undefined
  return <>
    {as === 'menu'
      ? <MenuItem destructive aria-label={label} onClick={() => void open()}>Delete</MenuItem>
      : <Button variant="outline" className="text-destructive hover:text-destructive" aria-label={label} onClick={() => void open()}>Delete</Button>}
    {plan && <Dialog title={`Delete ${plan.label}`} onClose={close}
      footer={<>
        <Button variant="outline" autoFocus onClick={close}>Cancel</Button>
        {plan.blocked && plan.canDeactivate && (type === 'Partner' || type === 'Book' || type === 'BookSupply' || type === 'ComboPack') && <Button disabled={busy}
          onClick={() => void run(() => service.deactivate(type, id), `${plan.label} is now inactive.`)}>Mark inactive instead</Button>}
        {!plan.blocked && <Button variant="destructive" disabled={busy}
          onClick={() => void run(() => service.erase(type, id), `${plan.label} was deleted.`)}>Delete for good</Button>}
      </>}>
      {plan.blocked ? <Alert variant="destructive">{plan.blocked}</Alert> : <div className="grid gap-3 text-sm">
        {plan.alsoErases.length > 0 && <div>
          <p className="mb-1">This also erases:</p>
          <ul className="list-disc pl-5 text-muted-foreground">{plan.alsoErases.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>}
        <p><strong>This cannot be undone.</strong> Nothing about it is kept, so totals, stock and partner balances change as if it never happened.</p>
      </div>}
    </Dialog>}
  </>
}
