import type { ButtonHTMLAttributes } from 'react'
import { buttonClass, type ButtonSize, type ButtonVariant } from './styles'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: the one main action on a screen. plain: everything else. quiet: a light action in a row. danger: destroys or refuses. */
  variant?: ButtonVariant
  /** small: 36 high on wide screens for dense filters; still 48 on phones. */
  size?: ButtonSize
}

export default function Button({ variant = 'plain', size = 'normal', type = 'button', className, ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className ?? ''}`} {...rest} />
}
