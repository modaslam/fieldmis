import type { ReactNode } from 'react'
import Button from './Button'

/** One sentence and, where it helps, one button. No illustration, not centred. */
export default function EmptyState({ children, action }: {
  children: ReactNode
  action?: { label: string; onClick(): void }
}) {
  return (
    <div className="py-8">
      <p className="text-16 text-ink-2">{children}</p>
      {action && <Button className="mt-4" onClick={action.onClick}>{action.label}</Button>}
    </div>
  )
}
