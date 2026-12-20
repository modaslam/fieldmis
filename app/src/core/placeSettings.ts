// What the place the user works at says about time, money and language.
// A country sets them; places beneath it inherit, and any place may override.

export interface PlaceSettings { timezone: string | null; currency: string | null; locale: string | null }
export interface SettingsPlace {
  id: string
  parent_id: string | null
  timezone?: string | null
  currency_code?: string | null
  locale?: string | null
}

export const noSettings: PlaceSettings = { timezone: null, currency: null, locale: null }

/** The nearest place at or above `placeId` that has each setting. */
export function settingsFor(placeId: string | null | undefined, places: readonly SettingsPlace[]): PlaceSettings {
  const byId = new Map(places.map((p) => [p.id, p]))
  const out: PlaceSettings = { ...noSettings }
  const seen = new Set<string>()
  let cur = placeId ? byId.get(placeId) : undefined
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    out.timezone ??= cur.timezone || null
    out.currency ??= cur.currency_code || null
    out.locale ??= cur.locale || null
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
  }
  return out
}

// The place the screens are showing now. Set once when the user's place is known.
let active: PlaceSettings = noSettings
export function setActiveSettings(s: PlaceSettings): void { active = s }
export function activeSettings(): PlaceSettings { return active }

const pad = (n: number) => String(n).padStart(2, '0')

/** The calendar date (yyyy-mm-dd) at a time zone; the device's own when none is given. */
export function todayAt(timezone: string | null, now: Date = new Date()): string {
  if (!timezone) return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Today at the place the screens are showing. */
export function todayHere(now: Date = new Date()): string {
  return todayAt(active.timezone, now)
}

/** An amount in the place's currency, written the way `lang` writes money. */
export function formatMoney(amount: number, lang: string, currency: string | null = active.currency): string {
  if (!currency) return formatNumber(amount, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  try {
    return new Intl.NumberFormat(lang, { style: 'currency', currency }).format(amount)
  } catch {
    return `${formatNumber(amount, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
  }
}

export function formatNumber(n: number, lang: string, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(lang, opts).format(n)
}

/** A plain calendar day (yyyy-mm-dd) in the language's order; no time zone is involved. */
export function formatDay(day: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}

/** A day as a screen title: weekday, day and month, such as "Friday 18 December". */
export function formatDayTitle(day: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`))
}

/** The hour and minute of a moment, in the place's time zone, as formatDateTime shows them. */
export function formatTime(d: Date, lang: string): string {
  return new Intl.DateTimeFormat(lang, {
    timeStyle: 'short', ...(active.timezone ? { timeZone: active.timezone } : {}),
  }).format(d)
}

/** A moment, in the place's time zone and the language's order. */
export function formatDateTime(d: Date, lang: string): string {
  return new Intl.DateTimeFormat(lang, {
    dateStyle: 'short', timeStyle: 'short', ...(active.timezone ? { timeZone: active.timezone } : {}),
  }).format(d)
}

/** Which language to show: the person's own choice, else the place's, else the default. */
export function languageFor(o: { chosen: string | null; place: string | null; have: readonly string[]; fallback: string }): string {
  const pick = (code: string | null) => {
    if (!code) return null
    if (o.have.includes(code)) return code
    const base = code.split('-')[0]
    return o.have.includes(base) ? base : null
  }
  return pick(o.chosen) ?? pick(o.place) ?? o.fallback
}
