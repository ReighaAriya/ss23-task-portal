import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = process.env.SS23_PROJECT_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function read(relativePath) {
  return readFile(path.join(projectRoot, relativePath), 'utf8')
}

test('Cloudflare configuration does not declare an R2 bucket', async () => {
  const config = JSON.parse(await read('wrangler.jsonc'))
  assert.equal(Object.hasOwn(config, 'r2_buckets'), false)
})

test('Worker and API client do not expose file upload or download operations', async () => {
  const worker = await read('src/worker/index.ts')
  const api = await read('src/lib/api.ts')
  assert.doesNotMatch(worker, /\bFILES\b|R2Bucket|uploadGuide|serveGuide|request\.formData|\/api\/files/)
  assert.doesNotMatch(api, /uploadGuide|removeGuide|FormData/)
  assert.match(worker, /guide_url/)
  assert.match(worker, /validHttpUrl/)
})

test('admin editor uses guide and submission URLs instead of file inputs', async () => {
  const app = await read('src/App.tsx')
  assert.match(app, /URL panduan/)
  assert.match(app, /URL pengumpulan/)
  assert.doesNotMatch(app, /type="file"|Upload file panduan|api\.uploadGuide/)
  assert.match(app, /Tidak perlu upload file ke website/)
})

test('all D1 migrations remove the legacy guide-file metadata columns', async () => {
  const script = String.raw`
import pathlib, sqlite3, sys
root = pathlib.Path(sys.argv[1])
connection = sqlite3.connect(':memory:')
for migration in sorted((root / 'migrations').glob('*.sql')):
    connection.executescript(migration.read_text(encoding='utf-8'))
columns = [row[1] for row in connection.execute('PRAGMA table_info(tasks)')]
legacy = [column for column in columns if column.startswith('guide_file_')]
print('LEGACY_COLUMNS_PRESENT:' + ','.join(legacy) if legacy else 'NO_LEGACY_COLUMNS')
`
  const result = spawnSync('python', ['-c', script, projectRoot], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /NO_LEGACY_COLUMNS/)
})
