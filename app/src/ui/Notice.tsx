import type { ReactNode } from 'react'
import Button from './Button'
import StatusDot from './StatusDot'

/** A one-line message with a status dot: amber for waiting or low, red for refused or missing, accent for done. */
export default function Notice({ tone, children, action, role = 'status' }: {
  tone: 'accent' | 'amber' | 'red'
  children: ReactNode
  /** alert for an error that has to be read out at once. */
  role?: 'status' | 'alert'
  action?: { label: string; onClick(): void }
}) {
  return (
    <div role={role}
      className={`flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-15 text-ink ${tone === 'red' ? 'bg-red-soft' : tone === 'amber' ? 'bg-amber-soft' : 'bg-accent-soft'}`}>
      <StatusDot tone={tone} />
      <span className="min-w-0 flex-1">{children}</span>
      {action && <Button variant="quiet" size="small" onClick={action.onClick}>{action.label}</Button>}
    </div>
  )
}
