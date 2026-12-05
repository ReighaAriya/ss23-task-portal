import test from 'node:test'
import assert from 'node:assert/strict'
import { applyTheme, normalizeTheme, persistTheme, readStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme.ts'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('theme normalization accepts only light and dark', () => {
  assert.equal(normalizeTheme('dark'), 'dark')
  assert.equal(normalizeTheme('light'), 'light')
  assert.equal(normalizeTheme('system'), 'light')
  assert.equal(normalizeTheme(null), 'light')
})

test('theme preference reads the ss23-theme key and defaults to light', () => {
  const values = new Map([[THEME_STORAGE_KEY, 'dark']])
  assert.equal(readStoredTheme({ getItem: (key) => values.get(key) ?? null }), 'dark')
  assert.equal(readStoredTheme({ getItem: () => null }), 'light')
  assert.equal(readStoredTheme({ getItem: () => 'invalid' }), 'light')
})

test('theme preference safely falls back to light when storage access throws', () => {
  assert.equal(readStoredTheme({ getItem: () => { throw new Error('storage blocked') } }), 'light')
})

test('applying a theme updates the root data attribute and browser color scheme', () => {
  const root = { dataset: {}, style: {} }
  applyTheme('dark', root)
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(root.style.colorScheme, 'dark')
  applyTheme('light', root)
  assert.equal(root.dataset.theme, 'light')
  assert.equal(root.style.colorScheme, 'light')
})


test('saving a theme updates the root and persists the selected value', () => {
  const values = new Map()
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const root = { dataset: {}, style: {} }
  persistTheme('dark', storage, root)
  assert.equal(values.get(THEME_STORAGE_KEY), 'dark')
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(root.style.colorScheme, 'dark')
})

test('the inline bootstrap applies the saved theme before the application module runs', async () => {
  const html = await readFile(path.join(projectRoot, 'index.html'), 'utf8')
  const script = html.match(/<script id="theme-bootstrap">([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script, 'theme bootstrap script must exist in the document head')
  const root = { dataset: {}, style: {} }
  vm.runInNewContext(script, { localStorage: { getItem: () => 'dark' }, document: { documentElement: root } })
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(root.style.colorScheme, 'dark')
})


test('the inline bootstrap defaults to light for invalid or unavailable saved preferences', async () => {
  const html = await readFile(path.join(projectRoot, 'index.html'), 'utf8')
  const script = html.match(/<script id="theme-bootstrap">([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  for (const localStorage of [{ getItem: () => 'sepia' }, { getItem: () => { throw new Error('blocked') } }]) {
    const root = { dataset: {}, style: {} }
    vm.runInNewContext(script, { localStorage, document: { documentElement: root } })
    assert.equal(root.dataset.theme, 'light')
    assert.equal(root.style.colorScheme, 'light')
  }
})
