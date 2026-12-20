import type { ReactNode } from 'react'
import { motion } from './styles'

export type RowTone = 'faint' | 'amber' | 'red'

const toneClass: Record<RowTone, string> = { faint: 'text-ink-3', amber: 'text-amber', red: 'text-red' }

export interface RowProps {
  name: ReactNode
  /** A second line under the name; amber or red when it is a warning. */
  sub?: ReactNode
  subTone?: RowTone
  /** Faint text before the trailing content, such as "of 42". */
  note?: ReactNode
  /** A figure, a status or a NumberField at the right. */
  trailing?: ReactNode
  /** The id of an input in `trailing`: the name becomes its label. */
  inputId?: string
  /** Makes the whole row one button (list screens). */
  onClick?(): void
  /** Entry rows are 56 to 60 high; tall gives 60. */
  tall?: boolean
  /** The chosen row of a list: accent-soft behind it, and marked as current. */
  selected?: boolean
  /** How many levels deep the row sits in a tree: 16 of space for each. */
  indent?: number
  'data-testid'?: string
  'data-status'?: string
}

/** One ruled line: name on the left, figures on the right. */
export default function Row({ name, sub, subTone = 'faint', note, trailing, inputId, onClick, tall = false, selected = false, indent = 0, ...rest }: RowProps) {
  const nameEl = inputId ? <label htmlFor={inputId} className="text-17 text-ink">{name}</label> : <span className="text-17 text-ink">{name}</span>
  const body = (
    <>
      <span className="flex min-w-0 flex-col py-2">
        {nameEl}
        {sub && <span className={`text-14 ${selected && subTone === 'faint' ? 'text-ink-2' : toneClass[subTone]}`}>{sub}</span>}
      </span>
      <span className={`text-right text-14 ${selected ? 'text-ink-2' : 'text-ink-3'}`}>{note}</span>
      <span className="flex items-center justify-end text-17 text-ink">{trailing}</span>
    </>
  )
  const grid = `grid w-full grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-rule ${tall ? 'min-h-15' : 'min-h-14'} ${selected ? 'bg-accent-soft' : ''}`
  const pad = indent > 0 ? { paddingLeft: indent * 16 } : undefined
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-current={selected ? 'true' : undefined} style={pad} data-testid={rest['data-testid']} data-status={rest['data-status']}
        className={`${grid} cursor-pointer text-left active:bg-rule focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${motion}`}>
        {body}
      </button>
    )
  }
  return <div className={grid} style={pad} data-testid={rest['data-testid']} data-status={rest['data-status']}>{body}</div>
}
