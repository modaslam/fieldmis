import type { LucideIcon } from 'lucide-react'

/**
 * Every icon goes through here: 20px, stroke 1.5, in the colour of its text
 * (design section 2). `tick` is the one smaller mark, the 14px tick inside a
 * Choice. Icons are decoration: the control that holds one carries the label.
 */
export default function Icon({ icon: Glyph, tick = false, className }: { icon: LucideIcon; tick?: boolean; className?: string }) {
  return (
    <Glyph size={tick ? 14 : 20} strokeWidth={tick ? 2 : 1.5} aria-hidden="true" focusable="false"
      className={`shrink-0 ${className ?? ''}`} />
  )
}
