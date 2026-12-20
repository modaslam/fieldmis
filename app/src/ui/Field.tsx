import type { ReactNode } from 'react'
import type { useFieldIds } from './fieldIds'

export interface FieldProps {
  /** Shown above the control and read out with it. */
  label: string
  /** A short line under the control. */
  hint?: string
  /** What is wrong, in red under the control. Marks the control invalid. */
  error?: string
  /** 36 high on wide screens, for dense filters; still 48 on phones. */
  dense?: boolean
  /** The label is read out but not shown, where the place says what it is (a header control). */
  hideLabel?: boolean
}

/** Label above, the control, then the hint and error below (design section 4). */
export function FieldFrame({ label, hint, error, ids, children, className, hideLabel = false }: {
  hideLabel?: boolean
  label: string
  hint?: string
  error?: string
  ids: ReturnType<typeof useFieldIds>
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className}>
      <label htmlFor={ids.control} className={hideLabel ? 'sr-only' : 'mb-1 block text-14 text-ink-2'}>{label}</label>
      {children}
      {hint && <p id={ids.hintId} className="mt-1 text-13 text-ink-2">{hint}</p>}
      {error && <p id={ids.errorId} className="mt-1 text-14 text-red">{error}</p>}
    </div>
  )
}
