import { focusRing, motion } from './styles'

export type DayState = 'entered' | 'missing' | 'off'

const stateClass: Record<DayState, string> = {
  entered: 'bg-accent',
  missing: 'bg-red',
  off: 'border border-rule-2 bg-transparent',
}

/**
 * The register square: entered (accent), missing (red), not a working day
 * (an empty outline). Today has an ink ring. `label` is what a screen reader
 * says, such as "Wednesday 16 December, missing". With onClick it is a button.
 */
export default function DayMark({ state, today = false, label, onClick }: {
  state: DayState
  today?: boolean
  label: string
  onClick?(): void
}) {
  const ring = today ? 'outline-[1.5px] outline-offset-2 outline-ink' : ''
  const square = <span aria-hidden="true" className={`block size-[18px] rounded-[3px] ${stateClass[state]} ${ring}`} />
  if (onClick) {
    return (
      <button type="button" aria-label={label} title={label} onClick={onClick}
        className={`inline-grid size-7 cursor-pointer place-items-center rounded-sm active:opacity-70 ${motion} ${focusRing}`}>
        {square}
      </button>
    )
  }
  return <span role="img" aria-label={label} title={label} className="inline-grid size-7 place-items-center">{square}</span>
}
