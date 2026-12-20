import type { ReactNode } from 'react'

/**
 * The total under a double rule: the app's signature, and the only place the
 * double rule lives. `alignWithField` lines the figure up with the figures
 * inside the NumberFields above it.
 */
export default function TotalRow({ label, figure, note, alignWithField = false, 'data-testid': testId = 'total-row' }: {
  label: ReactNode
  figure: ReactNode
  note?: ReactNode
  alignWithField?: boolean
  'data-testid'?: string
}) {
  return (
    <div data-testid={testId}
      className="-mt-px grid min-h-13 grid-cols-[1fr_auto_auto] items-center gap-3 border-t-[3px] border-double border-ink">
      <span className="text-15 text-ink-2">{label}</span>
      <span className="text-right text-14 text-ink-3">{note}</span>
      <span className={`text-right text-20 font-semibold text-ink ${alignWithField ? 'w-22 pr-[13px]' : ''}`}>{figure}</span>
    </div>
  )
}
