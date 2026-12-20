import type { InputHTMLAttributes } from 'react'
import { FieldFrame, type FieldProps } from './Field'
import { useFieldIds } from './fieldIds'
import { fieldClass } from './styles'

export type TextFieldProps = FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> & { className?: string }

/** A labelled one-line text input, 52 high. */
export default function TextField({ label, hint, error, dense = false, hideLabel = false, id, className, type = 'text', ...rest }: TextFieldProps) {
  const ids = useFieldIds(id, hint, error)
  return (
    <FieldFrame label={label} hint={hint} error={error} ids={ids} className={className} hideLabel={hideLabel}>
      <input id={ids.control} type={type} aria-invalid={error ? true : undefined} aria-describedby={ids.describedBy}
        className={fieldClass(dense, Boolean(error))} {...rest} />
    </FieldFrame>
  )
}
