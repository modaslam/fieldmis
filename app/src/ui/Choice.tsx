import type { ButtonHTMLAttributes } from 'react'
import { Check } from 'lucide-react'
import Icon from './Icon'
import { focusRing, motion } from './styles'

/** One toggle of a multi-select, such as a dish on the day's menu. A tick shows when on. */
export default function Choice({ label, on, onChange, disabled, ...rest }: {
  label: string
  on: boolean
  onChange(on: boolean): void
  disabled?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'className' | 'children'>) {
  const look = on
    ? 'border-accent bg-accent-soft font-medium text-accent'
    : 'border-rule-2 bg-surface text-ink active:bg-rule data-[show=pressed]:bg-rule'
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(!on)} {...rest}
      className={`inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 text-15 disabled:cursor-not-allowed disabled:opacity-60 md:min-h-10 ${look} ${motion} ${focusRing}`}>
      {on && <Icon icon={Check} tick />}
      {label}
    </button>
  )
}
