import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export const labelClass = 'text-sm leading-none font-medium select-none'

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label data-slot="label" className={cn(labelClass, className)} {...props} />
}
