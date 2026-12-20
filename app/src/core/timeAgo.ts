// "How long ago" for lists of alerts and notifications: the largest whole unit
// that fits, written by Intl in the language of the screen. Pure.

/** A moment as "5 minutes ago", "3 hours ago" or "2 days ago". */
export function timeAgo(at: string | Date, now: Date, lang: string): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(at).getTime()) / 1000))
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  if (seconds < 60) return rtf.format(0, 'minute')
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return rtf.format(-minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return rtf.format(-hours, 'hour')
  return rtf.format(-Math.floor(hours / 24), 'day')
}
