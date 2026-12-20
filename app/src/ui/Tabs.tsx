import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { focusRing, motion } from './styles'

export interface Tab {
  id: string
  label: string
}

/**
 * Text tabs on an ink baseline; the chosen one in ink and 600 with a 2px ink
 * underline. Arrow keys, Home and End move between tabs. `children` is the
 * panel of the chosen tab.
 */
export default function Tabs({ tabs, value, onChange, label, children }: {
  tabs: Tab[]
  value: string
  onChange(id: string): void
  /** Names the tab list for screen readers. */
  label: string
  children?: ReactNode
}) {
  const base = useId()
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tabId = (id: string) => `${base}-tab-${id}`
  const panelId = `${base}-panel`

  const move = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value)
    const next =
      e.key === 'ArrowRight' ? (i + 1) % tabs.length
        : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length
          : e.key === 'Home' ? 0
            : e.key === 'End' ? tabs.length - 1
              : -1
    if (next < 0) return
    e.preventDefault()
    onChange(tabs[next].id)
    refs.current[tabs[next].id]?.focus()
  }

  return (
    <div>
      <div role="tablist" aria-label={label} onKeyDown={move} className="flex gap-6 border-b border-ink">
        {tabs.map((t) => {
          const on = t.id === value
          return (
            <button key={t.id} ref={(el) => { refs.current[t.id] = el }} type="button" role="tab" id={tabId(t.id)}
              aria-selected={on} aria-controls={panelId} tabIndex={on ? 0 : -1} onClick={() => onChange(t.id)}
              className={`-mb-px min-h-12 cursor-pointer border-b-2 text-16 ${on ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-2'} ${motion} ${focusRing}`}>
              {t.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(value)}>{children}</div>
    </div>
  )
}
