import type { ReactNode } from 'react'

interface PageHeaderProps { title: ReactNode; description?: ReactNode; actions?: ReactNode }

/** The one page header: title, an optional one-line description, and the page's actions on the right. */
export default function PageHeader({ title, description, actions }: PageHeaderProps) {
  return <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div className="grid gap-1">
      <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight before:block before:h-7 before:w-1.5 before:shrink-0 before:rounded-full before:bg-[var(--section,var(--primary))]">{title}</h1>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
}
