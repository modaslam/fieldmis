import { describe, expect, it } from 'vitest'
import type { OutboxRecord, PushResult } from '../sync/db'
import i18n from './i18n'
import { refusalText } from './refusal'

const record = (table: string, result?: Partial<PushResult>): OutboxRecord => ({
  seq: 1, mutation_id: 'm1', table: table as OutboxRecord['table'], op: 'upsert', row: { id: 'r1' },
  base_version: null, reason: null, created_at: '2026-12-18T10:00:00Z', status: 'rejected',
  result: result && { mutation_id: 'm1', status: 'rejected', ...result },
})

const text = (r: OutboxRecord) => refusalText(i18n.t, i18n, r)

describe('refusalText', () => {
  it('translates the table, the reason and a rule detail', () => {
    expect(text(record('daily_report', { reason: 'refused', detail: 'reason_required' }))).toEqual({
      table: i18n.t('sync.table.daily_report'),
      reason: i18n.t('sync.reason.refused'),
      detail: i18n.t('sync.detail.reason_required'),
    })
  })

  it('never shows server text it has no translation for', () => {
    const t = text(record('some_new_table', { reason: 'brand_new', detail: 'op must be upsert or delete' }))
    expect(t).toEqual({ table: i18n.t('sync.table.other'), reason: i18n.t('sync.reason.other'), detail: null })
    expect(JSON.stringify(t)).not.toMatch(/some_new_table|brand_new|upsert/)
  })

  it('says so when there is no reason', () => {
    expect(text(record('place')).reason).toBe(i18n.t('sync.noReason'))
  })

  it('has a translation for every detail code the server sends', () => {
    const codes = ['missing_value', 'unknown_reference', 'duplicate', 'check_failed', 'overlap', 'bad_value',
      'not_accepted', 'not_permitted', 'not_reporting_place', 'future_date', 'outside_correction_window',
      'reason_required', 'cannot_unsubmit', 'not_counted_place', 'not_supplied', 'not_whole_number']
    expect(codes.filter((c) => !i18n.exists(`sync.detail.${c}`))).toEqual([])
  })
})
