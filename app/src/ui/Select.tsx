import type { SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { FieldFrame, type FieldProps } from './Field'
import { useFieldIds } from './fieldIds'
import Icon from './Icon'
import { fieldClass } from './styles'

export type SelectProps = FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> & { className?: string }

/** A labelled native select: the phone's own picker opens. */
export default function Select({ label, hint, error, dense = false, hideLabel = false, id, className, children, ...rest }: SelectProps) {
  const ids = useFieldIds(id, hint, error)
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
