import { ChevronLeft, ChevronRight } from 'lucide-react'
import IconButton from './IconButton'

/**
 * The date line of an entry screen: previous, the date as the page title, next.
 * Tapping the title opens the system date picker (a date input lies over it),
 * so a day further back is two taps away.
 */
export default function DayNav({ title, day, max, onChange, labels }: {
  /** The date as people say it, such as "Friday 18 December". */
  title: string
  /** The day shown, yyyy-mm-dd. */
  day: string
  /** The last day that can be chosen; Next stops there. */
  max?: string
  onChange(day: string): void
  labels: { previous: string; next: string; date: string }
}) {
  const shift = (n: number) => {
    const d = new Date(`${day}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  const atEnd = max !== undefined && day >= max
  return (
    <div className="flex items-center gap-2 py-2">
      <IconButton icon={ChevronLeft} label={labels.previous} onClick={() => onChange(shift(-1))} />
      <div className="relative flex min-h-12 min-w-0 flex-1 items-center justify-center rounded-lg text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
        <h1 className="text-20 font-semibold text-ink min-[380px]:text-22">{title}</h1>
        <input type="date" aria-label={labels.date} value={day} max={max}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onClick={(e) => { try { e.currentTarget.showPicker?.() } catch { /* not allowed here: the input still takes typing */ } }}
          onChange={(e) => { const v = e.target.value; if (v && (max === undefined || v <= max)) onChange(v) }} />
      </div>
      <IconButton icon={ChevronRight} label={labels.next} disabled={atEnd} onClick={() => onChange(shift(1))} />
    </div>
  )
}
