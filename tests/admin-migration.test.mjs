import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('migration 0003 adds one pending invitation per student without changing existing users or tasks', async () => {
  const script = String.raw`
import pathlib, sqlite3, sys
root = pathlib.Path(sys.argv[1])
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys = ON')
for name in ('0001_initial.sql', '0002_remove_legacy_guide_file_columns.sql', '0003_admin_invitations.sql'):
    path = root / 'migrations' / name
    if not path.exists():
        raise SystemExit('MISSING_MIGRATION:' + name)
    db.executescript(path.read_text(encoding='utf-8'))
db.execute("INSERT INTO users (nim, name, role) VALUES ('M0403261071', 'Owner', 'admin')")
db.execute("INSERT INTO users (nim, name, role) VALUES ('S123', 'Student One', 'student')")
db.execute("INSERT INTO tasks (id, title, course_name, due_date, assignment_type) VALUES ('T1', 'Existing task', 'PI', '2026-12-31', 'Individu')")
db.execute("INSERT INTO admin_invitations (id, token_hash, nim, invited_by_nim, created_at, expires_at) VALUES ('I1', ?, 'S123', 'M0403261071', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')", ('a' * 64,))
try:
    db.execute("INSERT INTO admin_invitations (id, token_hash, nim, invited_by_nim, created_at, expires_at) VALUES ('I2', ?, 'S123', 'M0403261071', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')", ('b' * 64,))
except sqlite3.IntegrityError:
    duplicate_pending_rejected = True
else:
    duplicate_pending_rejected = False
assert duplicate_pending_rejected, 'second pending invite for same NIM must be rejected'
try:
    db.execute("INSERT INTO admin_invitations (id, token_hash, nim, invited_by_nim, created_at, expires_at) VALUES ('I3', ?, 'S234', 'M0403261071', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')", ('a' * 64,))
except sqlite3.IntegrityError:
    duplicate_token_rejected = True
else:
    duplicate_token_rejected = False
assert duplicate_token_rejected, 'duplicate token hashes must be rejected'
assert db.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 2
assert db.execute('SELECT COUNT(*) FROM tasks').fetchone()[0] == 1
columns = {row[1] for row in db.execute('PRAGMA table_info(admin_invitations)')}
assert {'id','token_hash','nim','invited_by_nim','created_at','expires_at','used_at','revoked_at'} <= columns
indexes = {row[1] for row in db.execute('PRAGMA index_list(admin_invitations)')}
assert 'idx_admin_invitations_pending_nim' in indexes
assert 'idx_admin_invitations_token_hash' in indexes
print('MIGRATION_0003_OK; USERS=2; TASKS=1; DUPLICATE_PENDING_REJECTED=1; DUPLICATE_TOKEN_REJECTED=1')
`
  const result = spawnSync('python', ['-c', script, projectRoot], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /MIGRATION_0003_OK/)
})
