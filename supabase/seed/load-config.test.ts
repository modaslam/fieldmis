import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { resolveProject } from '../../config/project'
import { validateConfig } from './load-config'

const cfg = JSON.parse(readFileSync(resolveProject().configPath, 'utf8'))

test('the example configuration, with its brand, loads', () => {
  assert.doesNotThrow(() => validateConfig(cfg))
})
test('a pale accent is refused', () => {
  assert.throws(() => validateConfig({ ...cfg, brand: { name: 'x', accent: '#7fb8a0' } }), /contrast/)
})
test('an accent that is not #rrggbb is refused', () => {
  assert.throws(() => validateConfig({ ...cfg, brand: { name: 'x', accent: 'green' } }), /schema/)
})
