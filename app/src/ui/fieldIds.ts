import { useId } from 'react'

/** Ids that tie a control to its label, hint and error. */
export function useFieldIds(id: string | undefined, hint?: string, error?: string) {
  const own = useId()
  const control = id ?? own
  const hintId = hint ? `${control}-hint` : undefined
  const errorId = error ? `${control}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return { control, hintId, errorId, describedBy }
}
