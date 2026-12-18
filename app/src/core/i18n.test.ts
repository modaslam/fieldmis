import { describe, expect, it } from 'vitest'
import i18n from './i18n'

describe('i18n', () => {
  it('resolves the app name from en.json', () => {
    expect(i18n.t('app.name')).toBe('FieldMIS')
  })
})
