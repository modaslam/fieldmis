import { useId, type ReactNode } from 'react'

/** Label, a large number, and one line saying what it is measured against. No icon, no mini chart. */
export default function Figure({ label, value, compare, bad = false, large = false }: {
  label: string
  value: ReactNode
  /** "of 248 enrolled", "91% average this month". */
  compare?: ReactNode
  /** The comparison is a problem: it turns red. */
  bad?: boolean
  /** The first figure of a strip is larger. */
  large?: boolean
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="min-w-0">
      <p id={id} className="text-14 text-ink-2">{label}</p>
      <p className={`mt-1 mb-0.5 font-semibold text-ink ${large ? 'text-34 md:text-44' : 'text-34'}`}>{value}</p>
      {compare && <p className={`text-14 ${bad ? 'text-red' : 'text-ink-2'}`}>{compare}</p>}
    </div>
  )
}

/**
 * Figures side by side between an ink rule and a row rule, split by hairlines;
 * two per row on phones. Make the first Figure `large`.
 */
export function FigureStrip({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 border-t border-b border-t-ink border-b-rule md:grid-flow-col md:auto-cols-fr md:grid-cols-[1.4fr] [&>*]:py-4 [&>*]:pr-4 md:[&>*+*]:border-l md:[&>*+*]:border-rule md:[&>*+*]:pl-5 max-md:[&>*:nth-child(even)]:border-l max-md:[&>*:nth-child(even)]:border-rule max-md:[&>*:nth-child(even)]:pl-4">
      {children}
    </div>
  )
}
