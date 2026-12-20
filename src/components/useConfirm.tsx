import { useCallback, useState, type ReactNode } from 'react'
import { Dialog } from './Dialog'
import { Button } from './ui/button'

interface ConfirmOptions { title: string; description?: ReactNode; confirmLabel?: string; cancelLabel?: string; destructive?: boolean }

/**
 * An in-app replacement for window.confirm. `const [confirm, confirmDialog] = useConfirm()`; render {confirmDialog}
 * and `if (!(await confirm({ title: '…' }))) return`. Tapping OK counts as a fresh tap, which the iPad share sheet needs.
 */
export function useConfirm() {
  const [pending, setPending] = useState<ConfirmOptions & { resolve: (ok: boolean) => void }>()
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })), [])
  const finish = (ok: boolean) => { pending?.resolve(ok); setPending(undefined) }
  const element = pending ? <Dialog title={pending.title} description={pending.description} onClose={() => finish(false)}
    footer={<>
      <Button variant="outline" onClick={() => finish(false)}>{pending.cancelLabel ?? 'Cancel'}</Button>
      <Button variant={pending.destructive ? 'destructive' : 'default'} autoFocus onClick={() => finish(true)}>{pending.confirmLabel ?? 'OK'}</Button>
    </>} /> : null
  return [confirm, element] as const
}
