// The requisition email: a plain HTML page in the language of the vendor's
// place. Words for place levels (kitchen, school) come from the database and
// are passed in; only the fixed wording of the email is kept here.

export interface EmailLine {
  item: string
  qty: number
  unit: string
}

export interface EmailInput {
  programme: string
  vendorName: string
  /** Place level label and name from the database, e.g. "Kitchen" and "K1". */
  placeLabel: string
  placeName: string
  periodStart: string // yyyy-mm-dd
  periodEnd: string
  note: string | null
  lines: EmailLine[]
  /** Locale of the vendor's place, e.g. "fr" or "en-KE". Unknown languages fall back to English. */
  locale: string | null
}

interface Words {
  subject: string // {programme} {place} {period}
  greeting: string // {vendor}
  intro: string // {place} {period}
  item: string
  quantity: string
  unit: string
  note: string
  closing: string
}

const WORDS: Record<string, Words> = {
  en: {
    subject: '{programme}: order for {place}, {period}',
    greeting: 'Hello {vendor},',
    intro: 'Please supply the following to {place} for {period}.',
    item: 'Item',
    quantity: 'Quantity',
    unit: 'Unit',
    note: 'Note',
    closing: 'Please reply to this email to confirm the order and the delivery date.',
  },
  fr: {
    subject: '{programme} : commande pour {place}, {period}',
    greeting: 'Bonjour {vendor},',
    intro: 'Merci de livrer les articles suivants à {place} pour {period}.',
    item: 'Article',
    quantity: 'Quantité',
    unit: 'Unité',
    note: 'Remarque',
    closing: 'Merci de répondre à ce message pour confirmer la commande et la date de livraison.',
  },
  es: {
    subject: '{programme}: pedido para {place}, {period}',
    greeting: 'Hola {vendor}:',
    intro: 'Por favor, suministre lo siguiente a {place} para {period}.',
    item: 'Artículo',
    quantity: 'Cantidad',
    unit: 'Unidad',
    note: 'Nota',
    closing: 'Responda a este correo para confirmar el pedido y la fecha de entrega.',
  },
}

/** The language to use for a locale such as "fr-CA" (its first part), else English. */
export function pickLanguage(locale: string | null | undefined): string {
  const lang = (locale ?? '').split(/[-_]/)[0].toLowerCase()
  return lang in WORDS ? lang : 'en'
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')

function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
}

export function renderRequisitionEmail(input: EmailInput): { subject: string; html: string } {
  const lang = pickLanguage(input.locale)
  const w = WORDS[lang]
  const fmtLocale = input.locale && input.locale.length > 1 ? input.locale.replace('_', '-') : lang
  let safeLocale = lang
  try {
    safeLocale = Intl.getCanonicalLocales(fmtLocale)[0]
  } catch {
    safeLocale = lang
  }
  const period =
    input.periodStart === input.periodEnd
      ? formatDate(input.periodStart, safeLocale)
      : `${formatDate(input.periodStart, safeLocale)} – ${formatDate(input.periodEnd, safeLocale)}`
  const place = `${input.placeLabel} ${input.placeName}`.trim()
  const nf = new Intl.NumberFormat(safeLocale, { maximumFractionDigits: 3 })
  const vars = { programme: input.programme, place, period, vendor: input.vendorName }
  const subject = fill(w.subject, vars)
  const cell = 'padding:4px 12px;border:1px solid #ccc;'
  const rows = input.lines
    .map(
      (l) =>
        `<tr><td style="${cell}">${escapeHtml(l.item)}</td>` +
        `<td style="${cell}text-align:right;">${escapeHtml(nf.format(l.qty))}</td>` +
        `<td style="${cell}">${escapeHtml(l.unit)}</td></tr>`,
    )
    .join('\n')
  const html =
    `<!doctype html>\n<html lang="${lang}"><body style="font-family:sans-serif;">\n` +
    `<p>${escapeHtml(fill(w.greeting, vars))}</p>\n` +
    `<p>${escapeHtml(fill(w.intro, vars))}</p>\n` +
    `<table style="border-collapse:collapse;">\n` +
    `<thead><tr><th style="${cell}text-align:left;">${escapeHtml(w.item)}</th>` +
    `<th style="${cell}text-align:right;">${escapeHtml(w.quantity)}</th>` +
    `<th style="${cell}text-align:left;">${escapeHtml(w.unit)}</th></tr></thead>\n` +
    `<tbody>\n${rows}\n</tbody>\n</table>\n` +
    (input.note ? `<p>${escapeHtml(w.note)}: ${escapeHtml(input.note)}</p>\n` : '') +
    `<p>${escapeHtml(w.closing)}</p>\n` +
    `<p>${escapeHtml(input.programme)}</p>\n</body></html>`
  return { subject, html }
}
