import type { ReactNode } from 'react'

/**
 * The fixed bottom area of an entry screen: a running figure on the left and
 * the screen's buttons on the right. It stays in view above the phone's bottom
 * bar (61 high plus the gesture area) and at the foot of the window on wide screens.
 */
export default function FootBar({ figure, sub, children }: {
  /** The running total, large. */
  figure: ReactNode
  /** One faint line under it, such as what is still missing. */
  sub?: ReactNode
  /** The buttons, the main one last. */
  children?: ReactNode
}) {
  return (
    <div className="sticky bottom-[calc(61px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-6 flex min-h-18 items-center gap-3 border-t border-rule-2 bg-surface px-4 py-2 md:bottom-0 md:-mx-8 md:px-8">
      <div className="min-w-0 flex-1">
        <div className="text-17 text-ink">{figure}</div>
        {sub && <div className="text-13 text-ink-2">{sub}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}
