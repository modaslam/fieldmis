import type { TextareaHTMLAttributes } from 'react'
import { FieldFrame, type FieldProps } from './Field'
import { useFieldIds } from './fieldIds'
import { fieldClass } from './styles'

export type TextAreaProps = Omit<FieldProps, 'dense'> & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> & { className?: string }

/** A labelled text box for a few lines, such as the reason for a change. */
export default function TextArea({ label, hint, error, hideLabel = false, id, className, rows = 3, ...rest }: TextAreaProps) {
  const ids = useFieldIds(id, hint, error)
  return (
    <FieldFrame label={label} hint={hint} error={error} ids={ids} className={className} hideLabel={hideLabel}>
      <textarea id={ids.control} rows={rows} aria-invalid={error ? true : undefined} aria-describedby={ids.describedBy}
        className={`${fieldClass(false, Boolean(error))} h-auto min-h-28 py-3`} {...rest} />
    </FieldFrame>
  )
}
