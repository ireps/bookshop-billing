import { cn } from '../lib/utils'

interface TabsProps<T extends string> {
  /** [value, label] pairs. */
  tabs: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}

/**
 * Looks like shadcn Tabs. The tabs are ordinary buttons (aria-pressed), so they are found and tapped like any button.
 */
export default function Tabs<T extends string>({ tabs, value, onChange, label, className }: TabsProps<T>) {
  return <div role="group" aria-label={label} className={cn('segmented inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1 no-print', className)}>
    {tabs.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
      className={cn('h-9 cursor-pointer rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
        value === key && 'active bg-card text-foreground shadow-xs')}>{text}</button>)}
  </div>
}
