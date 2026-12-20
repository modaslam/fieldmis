// Tailwind strings shared by the parts in this folder (docs/05-design.md sections 2 and 4).
// Screens use the parts, not these strings.
//
// Every focus and pressed look is also written as data-[show=focus] and
// data-[show=pressed], so the gallery can show them still. Screens never set data-show.

/** The visible keyboard focus ring, in ink. */
export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink data-[show=focus]:outline-2 data-[show=focus]:outline-offset-2 data-[show=focus]:outline-ink'

/** Colour and opacity changes of 120ms on press and focus; nothing else moves. */
export const motion = 'transition-[color,background-color,border-color,opacity] duration-120'

export type ButtonVariant = 'primary' | 'plain' | 'quiet' | 'danger'
export type ButtonSize = 'normal' | 'small'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-surface active:opacity-80 data-[show=pressed]:opacity-80 disabled:bg-rule disabled:text-ink-2 disabled:active:opacity-100',
  plain: 'border border-rule-2 bg-surface text-ink active:bg-rule data-[show=pressed]:bg-rule disabled:text-ink-3 disabled:active:bg-surface',
  quiet: 'text-accent active:bg-accent-soft data-[show=pressed]:bg-accent-soft disabled:text-ink-3 disabled:active:bg-transparent',
  danger: 'border border-red bg-surface text-red active:bg-red-soft data-[show=pressed]:bg-red-soft disabled:border-rule-2 disabled:text-ink-3 disabled:active:bg-surface',
}

/** The look of a button; also for a <label> that has to act as one (a file picker). */
export function buttonClass(variant: ButtonVariant = 'plain', size: ButtonSize = 'normal'): string {
  // small is for dense wide screens; on phones it keeps the 48 touch height.
  const box = size === 'small' ? 'min-h-12 px-3 text-14 md:h-9 md:min-h-0' : 'min-h-12 px-5 text-16'
  return `inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-medium disabled:cursor-not-allowed ${box} ${variants[variant]} ${motion} ${focusRing}`
}

/** The box of a text input, select or text area. */
export function fieldClass(dense: boolean, invalid: boolean): string {
  // dense is for filters on wide screens; on phones it keeps the 48 touch height, like Button small.
  const box = dense ? 'h-12 px-3 text-15 md:h-9 md:text-14' : 'h-13 px-3 text-17'
  const border = invalid ? 'border-red' : 'border-rule-2'
  return `block w-full rounded-lg border bg-surface text-ink placeholder:text-ink-3 disabled:bg-paper disabled:text-ink-2 ${box} ${border} ${motion} ${focusRing}`
}
