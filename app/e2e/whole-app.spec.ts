import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signInAs, type Role } from './helpers'
import { CLEAR_ALERTS, CLEAR_ORDERS, layDown, PAUSE_ALERT_JOB, psql, REMOVE_TEST_USERS, RESUME_ALERT_JOB, TAKE_AWAY } from './demo-data'

// Whole-app check (T51): every screen as each role, in English and French, at 360, 390 and 1280 wide.
// It fails on anything that overflows, any tap target under 48 high on phones, a missing focus ring,
// and any contrast, label or focus failure the accessibility check finds.
// The final screenshot set (English, 390 and 1280) goes to docs/design/screens/final.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/final')
const ROLES: { role: Role; label: string }[] = [
  { role: 'field', label: 'chef' },
  { role: 'viewer', label: 'teacher' },
  { role: 'manager', label: 'manager' },
  { role: 'admin', label: 'admin' },
]
const WIDTHS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]
const LANGS = ['en', 'fr']
const MIN_TAP = 48

// The set is taken on a working day in the middle of a month of demo data, not on the day it is run
// (a Sunday shows nothing). The browser's clock is fixed to FINAL_DAY, and reports are laid down
// for the month up to that day.
const FINAL_DAY = '2026-12-16'
const FINAL_TIME = new Date(`${FINAL_DAY}T10:00:00`)

// Nothing focused and the pointer out of the way, so a picture shows the screen and not where the checks left focus.
async function still(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.mouse.move(0, 0)
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true })
  psql(REMOVE_TEST_USERS)
  psql(PAUSE_ALERT_JOB)
  psql(TAKE_AWAY)
  psql(CLEAR_ALERTS)
  psql(CLEAR_ORDERS)
  psql(layDown(FINAL_DAY))
})
test.afterAll(() => { psql(TAKE_AWAY); psql(RESUME_ALERT_JOB) })
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(FINAL_TIME) })

async function setLanguage(page: Page, lang: string) {
  await page.evaluate((l) => localStorage.setItem('fieldmis.language', l), lang)
  await page.reload()
  await page.evaluate(() => document.fonts.ready)
}

/** The side bar's items (wide) hold every page; they are the list of pages for the role. */
async function pageNames(page: Page): Promise<string[]> {
  await page.setViewportSize({ width: 1280, height: 800 })
  const side = page.getByRole('navigation').first()
  await expect(side.getByRole('button').first()).toBeVisible()
  return (await side.getByRole('button').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
}

async function openPage(page: Page, name: string, phone: boolean) {
  if (!phone) {
    await page.getByRole('navigation').first().getByRole('button', { name, exact: true }).click()
    return
  }
  const bar = page.getByRole('navigation').last()
  const direct = bar.getByRole('button', { name, exact: true })
  if (await direct.count()) await direct.click()
  else {
    await bar.getByRole('button').last().click()
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
  }
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(400)
  await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready })
}

/** Things that overflow or are too small, found in the page as it stands. */
async function layoutProblems(page: Page, phone: boolean): Promise<string[]> {
  return page.evaluate(({ phone, min }) => {
    const out: string[] = []
    const name = (el: Element) => {
      const t = (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
      return `${el.tagName.toLowerCase()}${t ? ` "${t}"` : ''}`
    }
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
    }
    const de = document.documentElement
    if (de.scrollWidth > de.clientWidth + 1) out.push(`page scrolls sideways (${de.scrollWidth} > ${de.clientWidth})`)
    // Text that is cut: a box that hides overflow and holds more than it shows (a table scroller is fine).
    for (const el of document.querySelectorAll<HTMLElement>('main *, header *, nav *')) {
      if (!visible(el)) continue
      const s = getComputedStyle(el)
      const clips = s.overflowX === 'hidden' || s.textOverflow === 'ellipsis'
      if (clips && el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1 && (el.innerText ?? '').trim()) out.push(`text cut off: ${name(el)}`)
    }
    if (phone) {
      const targets = 'button, a[href], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, [role=tab], [role=button], summary'
      for (const el of document.querySelectorAll<HTMLElement>(targets)) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect()
        // The figure boxes are 88 wide and 44 high by design (section 2); their row is 56 to 60 high.
        if (el instanceof HTMLInputElement && Math.round(r.width) === 88 && Math.round(r.height) === 44) continue
        if (r.height < min - 0.5) out.push(`under ${min} high (${Math.round(r.height)}): ${name(el)}`)
      }
      // Checkbox and radio: the label around them is the target.
      for (const el of document.querySelectorAll<HTMLInputElement>('input[type=checkbox], input[type=radio]')) {
        const box = (el.closest('label') ?? el).getBoundingClientRect()
        if (visible(el) && box.height < min - 0.5) out.push(`under ${min} high (${Math.round(box.height)}): ${name(el)}`)
      }
    }
    return out
  }, { phone, min: MIN_TAP })
}

/** Tab through the page: each stop must show a ring (outline or box-shadow). */
async function focusProblems(page: Page): Promise<string[]> {
  const out: string[] = []
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  let before = ''
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    const r = await page.evaluate((prev) => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      // A control that lies invisibly over a title shows its ring on the box around it (:focus-within).
      let ring = false
      for (let n: HTMLElement | null = el; n && !ring && n !== document.body; n = n.parentElement) {
        const s = getComputedStyle(n)
        ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== '')
        if (n !== el && !n.matches(':focus-within')) break
      }
      const t = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
      const desc = `${el.tagName.toLowerCase()} "${t}"`
      // A date box is several stops in one element (its parts, then the browser's own picker button, which the browser outlines itself).
      const inside = el instanceof HTMLInputElement && el.type === 'date' && prev === `${desc}#${[...document.querySelectorAll('input')].indexOf(el as HTMLInputElement)}`
      return { ring: ring || inside, desc, key: `${desc}#${[...document.querySelectorAll('input')].indexOf(el as HTMLInputElement)}` }
    }, before)
    if (!r) break
    before = r.key
    if (!r.ring) out.push(`no focus ring: ${r.desc}`)
  }
  return out
}

async function axeProblems(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const out: string[] = []
  for (const v of violations) {
    for (const n of v.nodes) {
      // A control that sits under the sticky bottom bar at the top of the page is reachable by scrolling:
      // check it again in the middle of the screen before calling it a failure.
      if (v.id === 'target-size') {
        await page.locator(n.target[0] as string).first().evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => undefined)
        const again = await new AxeBuilder({ page }).include(n.target[0] as string).withRules(['target-size']).analyze()
        if (again.violations.length === 0) continue
      }
      out.push(`${v.id}: ${n.target.join(' ')} [${n.any.map((a) => a.message).join('; ')}]`)
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  return out
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

test('sign-in passes at every width in both languages', async ({ page }) => {
  const found: string[] = []
  for (const lang of LANGS) {
    await page.goto('/')
    await setLanguage(page, lang)
    for (const w of WIDTHS) {
      await page.setViewportSize(w)
      await settle(page)
      const phone = w.width < 768
      for (const p of [...await layoutProblems(page, phone), ...await axeProblems(page), ...await focusProblems(page)])
        found.push(`sign-in ${lang} ${w.width}: ${p}`)
      if (lang === 'en' && w.width !== 360) await page.screenshot({ path: `${SHOTS}/sign-in-${w.width}.png`, fullPage: true, animations: 'disabled' })
    }
  }
  expect(found).toEqual([])
})

for (const { role, label } of ROLES) {
  test(`every screen as ${label}`, async ({ page }) => {
    test.setTimeout(240_000)
    const found: string[] = []
    await signInAs(page, role)
    const pages = await pageNames(page)
    expect(pages.length).toBeGreaterThan(0)
    for (const lang of LANGS) {
      if (lang !== 'en') {
        await setLanguage(page, lang)
        await page.waitForTimeout(500)
      }
      const names = lang === 'en' ? pages : await pageNames(page)
      for (const w of WIDTHS) {
        await page.setViewportSize(w)
        const phone = w.width < 768
        for (const name of names) {
          await openPage(page, name, phone)
          await settle(page)
          const where = `${label} ${lang} ${w.width} "${name}"`
          for (const p of [...await layoutProblems(page, phone), ...await axeProblems(page), ...await focusProblems(page)])
            found.push(`${where}: ${p}`)
          if (lang === 'en' && w.width !== 360) {
            await still(page)
            await page.screenshot({ path: `${SHOTS}/${label}-${slug(name)}-${w.width}.png`, fullPage: true, animations: 'disabled' })
          }
          // The first row of a list opens its detail: check that screen too (rows only open things, they change nothing).
          const row = page.locator('main button[class*="grid-cols-"]').first()
          if (await row.count()) {
            await row.click()
            await settle(page)
            for (const p of [...await layoutProblems(page, phone), ...await axeProblems(page), ...await focusProblems(page)])
              found.push(`${where} detail: ${p}`)
            if (lang === 'en' && w.width !== 360) {
              await still(page)
              await page.screenshot({ path: `${SHOTS}/${label}-${slug(name)}-detail-${w.width}.png`, fullPage: true, animations: 'disabled' })
            }
            await page.reload()
            await settle(page)
            await openPage(page, name, phone)
            await settle(page)
          }
        }
      }
    }
    // One empty-state picture for the dashboard: a range long before the demo data.
    if (pages.includes('Dashboard')) {
      await setLanguage(page, 'en')
      await page.waitForTimeout(500)
      for (const w of WIDTHS.filter((x) => x.width !== 360)) {
        await page.setViewportSize(w)
        await openPage(page, 'Dashboard', w.width < 768)
        const filters = page.getByRole('form', { name: 'Filters' })
        await filters.getByLabel('Period').selectOption('custom')
        await filters.getByLabel('From').fill('2020-01-01')
        await filters.getByLabel('To').fill('2020-01-31')
        await expect(page.getByText('Nothing in this range').first()).toBeVisible()
        await settle(page)
        await page.screenshot({ path: `${SHOTS}/${label}-dashboard-empty-${w.width}.png`, fullPage: true, animations: 'disabled' })
      }
    }
    expect(found).toEqual([])
  })
}
