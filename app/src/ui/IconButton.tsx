import type { ButtonHTMLAttributes } from 'react'
import type { LucideIcon } from 'lucide-react'
import Icon from './Icon'
import { focusRing, motion } from './styles'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  icon: LucideIcon
  /** What it does, for screen readers and the tooltip. Required: the icon alone says nothing. */
  label: string
}

/** A 48 square button holding one icon. */
export default function IconButton({ icon, label, type = 'button', className, ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} title={label}
      className={`grid size-12 shrink-0 cursor-pointer place-items-center rounded-lg text-ink active:bg-rule data-[show=pressed]:bg-rule disabled:cursor-not-allowed disabled:text-rule-2 disabled:active:bg-transparent ${motion} ${focusRing} ${className ?? ''}`}
      {...rest}>
      <Icon icon={icon} />
    </button>
  )
}
