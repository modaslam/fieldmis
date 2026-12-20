import type { SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { FieldFrame, type FieldProps } from './Field'
import { useFieldIds } from './fieldIds'
import Icon from './Icon'
import { fieldClass } from './styles'

export type SelectProps = FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> & {
  className?: string
  /** Shows the choice as plain text with a chevron, the native select lying invisible over it (48 high), for a bar. */
  inline?: { text: string }
}

/** A labelled native select: the phone's own picker opens. */
export default function Select({ label, hint, error, dense = false, hideLabel = false, id, className, inline, children, ...rest }: SelectProps) {
  const ids = useFieldIds(id, hint, error)
  if (inline) {
    return (
      <FieldFrame label={label} hint={hint} error={error} ids={ids} className={className} hideLabel={hideLabel}>
        <div className="relative rounded-lg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
          <span aria-hidden="true" className="flex min-h-6 items-center gap-1 text-17 font-semibold text-ink">
            <span data-select-text className="min-w-0 flex-1 truncate">{inline.text}</span>
            <Icon icon={ChevronDown} />
          </span>
          <select id={ids.control} aria-describedby={ids.describedBy}
            className="absolute inset-x-0 top-0 h-12 w-full cursor-pointer appearance-none opacity-0 md:h-full" {...rest}>
            {children}
          </select>
        </div>
      </FieldFrame>
    )
  }
  return (
    <FieldFrame label={label} hint={hint} error={error} ids={ids} className={className} hideLabel={hideLabel}>
      <div className="relative">
        <select id={ids.control} aria-invalid={error ? true : undefined} aria-describedby={ids.describedBy}
          className={`${fieldClass(dense, Boolean(error))} cursor-pointer appearance-none pr-10`} {...rest}>
          {children}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-2">
          <Icon icon={ChevronDown} />
        </span>
      </div>
    </FieldFrame>
  )
}
