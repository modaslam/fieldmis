import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import IconButton from './IconButton'

/**
 * The set-up screens' layout (design section 5, list and detail). On wide
 * screens the list is 360 wide on the left and the chosen thing's detail is on
 * the right. On phones they are two screens: the list until something is
 * chosen, then the detail with a back control.
 */
export default function SplitView({ list, selected, title, subtitle, actions, backLabel, onBack, empty, children }: {
  list: ReactNode
  /** Something is chosen: its detail shows (and, on phones, replaces the list). */
  selected: boolean
  /** The chosen thing's name and a faint line under it. */
  title?: ReactNode
  subtitle?: ReactNode
  /** Buttons at the top right of the detail on wide screens. */
  actions?: ReactNode
  backLabel: string
  onBack(): void
  /** Shown on the right when nothing is chosen (wide screens only). */
  empty?: ReactNode
  /** The detail. */
  children?: ReactNode
}) {
  return (
    <div className="md:grid md:grid-cols-[360px_minmax(0,1fr)] md:items-start md:gap-x-10">
      <div className={selected ? 'max-md:hidden' : ''}>{list}</div>
      <div className={selected ? 'max-w-[560px]' : 'max-md:hidden'} data-testid="split-detail">
        {selected ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-2 pb-2">
              <div className="flex min-w-0 items-center gap-1">
                <IconButton icon={ChevronLeft} label={backLabel} onClick={onBack} className="-ml-3 md:hidden" />
                <div className="min-w-0">
                  <h2 className="text-20 font-semibold text-ink">{title}</h2>
                  {subtitle && <p className="text-15 text-ink-2">{subtitle}</p>}
                </div>
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2 max-md:w-full">{actions}</div>}
            </div>
            {children}
          </>
        ) : empty}
      </div>
    </div>
  )
}
