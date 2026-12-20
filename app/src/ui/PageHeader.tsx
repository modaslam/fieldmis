import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import IconButton from './IconButton'

/** The screen's title (a date, a place or a thing), a faint subtitle, and actions or filters on the right. */
export default function PageHeader({ title, subtitle, back, actions }: {
  title: ReactNode
  subtitle?: ReactNode
  /** A back control before the title, for detail screens. */
  back?: { label: string; onClick(): void }
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-4 pb-5 md:pt-7 md:pb-6">
      <div className="flex min-w-0 items-center gap-1">
        {back && <IconButton icon={ChevronLeft} label={back.label} onClick={back.onClick} className="-ml-3" />}
        <div className="min-w-0">
          <h1 className="text-22 font-semibold text-ink md:text-26">{title}</h1>
          {subtitle && <p className="text-15 text-ink-2">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-md:w-full">{actions}</div>}
    </header>
  )
}
