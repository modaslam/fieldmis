import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { paletteViolations } from './palette'

const SRC = join(__dirname, '..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.(tsx?|css)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : []
  })
}

/**
 * Files that still use colours outside the tokens. Each Phase 7 task removes the
 * files it moves onto the tokens; T51 leaves this list empty.
 */
export const ALLOWLIST: string[] = [
  'core/InstallExplainer.tsx',
  'core/LanguageSwitch.tsx',
  'core/Layout.tsx',
  'core/NotificationBell.tsx',
  'core/PlacePicker.tsx',
  'core/RejectedPage.tsx',
  'core/SignIn.tsx',
  'core/SyncStatus.tsx',
  'core/UpdatePrompt.tsx',
  'core/UpdateRequired.tsx',
  'modules/admin/AdminPage.tsx',
  'modules/admin/ItemsPanel.tsx',
  'modules/admin/PlacesPanel.tsx',
  'modules/daily/DailyPage.tsx',
  'modules/daily/DayList.tsx',
  'modules/daily/HistoryPanel.tsx',
  'modules/procurement/ApprovalsPanel.tsx',
  'modules/procurement/InvoiceDetail.tsx',
  'modules/procurement/InvoiceForm.tsx',
  'modules/procurement/InvoicesPanel.tsx',
  'modules/procurement/ProcurementPage.tsx',
  'modules/procurement/RequestDetail.tsx',
  'modules/procurement/RequisitionForm.tsx',
  'modules/stock/AdjustmentForm.tsx',
  'modules/stock/ItemLedgerView.tsx',
  'modules/stock/StockDaySection.tsx',
  'modules/stock/StockPage.tsx',
  'modules/watch/AlertsPage.tsx',
  'modules/watch/CalendarPage.tsx',
  'modules/watch/Charts.tsx',
  'modules/watch/MyPlacePage.tsx',
  'modules/watch/WatchPage.tsx',
  'ui/DataTable.tsx',
  'ui/OnlineOnly.tsx',
  'ui/PhotoButtons.tsx',
  'ui/Placeholder.tsx',
]

/** Files not on the allowlist that break the palette rule, as "path: what". */
export function offenders(read: (path: string) => string, paths: string[], allow: string[]): string[] {
  return paths
    .filter((p) => p !== 'index.css' && !allow.includes(p))
    .flatMap((p) => paletteViolations(read(p)).map((what) => `${p}: ${what}`))
}

describe('palette', () => {
  const paths = files(SRC).map((f) => relative(SRC, f).split(sep).join('/'))
  const read = (p: string) => readFileSync(join(SRC, p), 'utf8')

  it('no file outside the allowlist writes its own colours', () => {
    expect(offenders(read, paths, ALLOWLIST)).toEqual([])
  })

  it('the allowlist names only files that exist and still need it', () => {
    for (const p of ALLOWLIST) {
      expect(paths, `${p} no longer exists: remove it from the allowlist`).toContain(p)
      expect(paletteViolations(read(p)).length, `${p} is clean: remove it from the allowlist`).toBeGreaterThan(0)
    }
  })

  it('fails when a text-slate-600 is added to a file outside the allowlist', () => {
    const fake = (p: string) => (p === 'core/Fine.tsx' ? '<p className="mt-2 text-slate-600">x</p>' : '')
    expect(offenders(fake, ['core/Fine.tsx'], ALLOWLIST)).toEqual(['core/Fine.tsx: built-in Tailwind colour'])
  })

  it('catches hex colours, inline colour styles and variants, and lets tokens through', () => {
    expect(paletteViolations('const c = "#1f5c43"')).toEqual(['hex colour'])
    expect(paletteViolations('<i style={{ color: x }} />')).toEqual(['inline colour style'])
    expect(paletteViolations('<i className="hover:bg-red-50 md:text-white" />')).toEqual(['built-in Tailwind colour'])
    expect(paletteViolations('<i className="text-ink bg-accent-soft border-rule-2 text-red bg-amber-soft ring-accent" />')).toEqual([])
    expect(paletteViolations('<i style={{ width: 4 }} className="text-sm" />')).toEqual([])
  })
})
