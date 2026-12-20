import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import IconButton from './IconButton'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * For the correction reason and confirmations. A sheet across the bottom on
 * phones, a centred panel on wide screens. While open the focus stays inside
 * (Tab and Shift+Tab wrap); Escape, the close control and a tap outside call
 * onClose; closing gives the focus back to what had it.
 */
export default function Dialog({ open, onClose, title, children, actions }: {
  open: boolean
  onClose(): void
  title: string
  children?: ReactNode
  /** Buttons at the bottom, the main one last. */
  actions?: ReactNode
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const items = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    // The first field if there is one, else the first control after the close button.
    const all = items()
    ;(all.find((el) => el.matches('input,select,textarea')) ?? all[1] ?? all[0] ?? panel.current)?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) { e.preventDefault(); return }
      const first = list[0]
      const last = list[list.length - 1]
      const active = document.activeElement
      const inside = panel.current?.contains(active) ?? false
      if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus() }
    }
    const onFocusIn = (e: FocusEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) items()[0]?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
      before?.focus()
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 md:items-center md:p-8"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-lg border border-rule-2 bg-surface px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink outline-none md:max-w-[480px] md:rounded-lg md:px-6 md:pb-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-20 font-semibold">{title}</h2>
          <IconButton icon={X} label={t('ui.close')} onClick={onClose} className="-mr-3" />
        </div>
        <div className="pt-2">{children}</div>
        {actions && <div className="mt-6 flex flex-wrap justify-end gap-3 max-md:[&>*]:flex-1">{actions}</div>}
      </div>
    </div>,
    document.body,
  )
}
