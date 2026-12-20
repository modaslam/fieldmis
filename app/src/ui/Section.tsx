import { useId, type ReactNode } from 'react'

/** A title with the ink rule under it, then its rows. No box around it. */
export default function Section({ title, note, level = 2, children, className }: {
  title: ReactNode
  /** On the right of the title, such as "3 of 4 entered". */
  note?: ReactNode
  level?: 2 | 3
  children?: ReactNode
  className?: string
}) {
  const id = useId()
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <section aria-labelledby={id} className={className}>
      <div className="flex items-baseline justify-between gap-3 border-b border-ink pt-5 pb-2">
        <H id={id} className="text-16 font-semibold text-ink">{title}</H>
        {note && <span className="text-13 text-ink-2">{note}</span>}
      </div>
      {children}
    </section>
  )
}
