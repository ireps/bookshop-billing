import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export function Separator({ className, ...props }: ComponentProps<'hr'>) {
  return <hr data-slot="separator" className={cn('my-0 h-px w-full shrink-0 border-0 bg-border', className)} {...props} />
}
