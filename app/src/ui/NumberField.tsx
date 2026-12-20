import type { InputHTMLAttributes } from 'react'
import { focusRing, motion } from './styles'

export interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'className'> {
  /** The text in the box, exactly as typed: "2,5" stays "2,5". The screen parses it. */
  value: string
  onChange(text: string): void
  /** Read out with the box. Leave it out when a <label htmlFor> elsewhere (a Row's name) names it. */
  label?: string
  /** int asks for the number keypad; decimal for the one with a separator. */
  kind?: 'int' | 'decimal'
  /** A value is still expected here: an empty box gets the darker border. */
  expected?: boolean
  /** Shown after the box, such as kg. */
  unit?: string
  /** The value cannot be used: red border, and marked invalid for screen readers. */
  invalid?: boolean
  className?: string
}

/**
 * The right-aligned figure box: 88 wide, 44 high, 20px figures. A text input,
 * not type="number", so the keyboard and the locale's decimal comma are kept
 * and nothing is rounded or dropped while typing.
 */
export default function NumberField({
  value, onChange, label, kind = 'decimal', expected = false, unit, invalid = false,
  enterKeyHint = 'next', className, ...rest
}: NumberFieldProps) {
  const empty = expected && value.trim() === ''
  const border = invalid ? 'border-red' : empty ? 'border-[1.5px] border-ink' : 'border-rule-2'
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ''}`}>
      <input type="text" inputMode={kind === 'int' ? 'numeric' : 'decimal'} enterKeyHint={enterKeyHint} autoComplete="off"
        aria-label={label} aria-invalid={invalid ? true : undefined} data-empty={empty ? 'true' : undefined}
        value={value} onChange={(e) => onChange(e.target.value)}
        className={`h-11 w-22 rounded-lg border bg-surface px-3 text-right text-20 font-medium text-ink read-only:bg-paper disabled:bg-paper disabled:text-ink-2 ${border} ${motion} ${focusRing}`}
        {...rest} />
      {unit && <span className="min-w-8 text-14 text-ink-2">{unit}</span>}
    </span>
  )
}
