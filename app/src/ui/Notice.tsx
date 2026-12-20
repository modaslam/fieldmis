import type { ReactNode } from 'react'
import Button from './Button'
import StatusDot from './StatusDot'

/** A one-line message with a status dot: amber for waiting or low, red for refused or missing. */
export default function Notice({ tone, children, action }: {
  tone: 'amber' | 'red'
  children: ReactNode
  action?: { label: string; onClick(): void }
}) {
  return (
    <div role="status"
      className={`flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-15 text-ink ${tone === 'red' ? 'bg-red-soft' : 'bg-amber-soft'}`}>
      <StatusDot tone={tone} />
      <span className="min-w-0 flex-1">{children}</span>
      {action && <Button variant="quiet" size="small" onClick={action.onClick}>{action.label}</Button>}
    </div>
  )
}
