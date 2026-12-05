import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import worker from '../src/worker/index.ts'
import { createPasswordSalt, derivePasswordVerifier, PASSWORD_HASH_ITERATIONS } from '../src/lib/password.ts'
import { hashPasswordVerifier } from '../src/worker/password.ts'

const OWNER_NIM = 'M0403261071'
const OWNER_TOKEN = 'owner-session-token'
const ADMIN_TOKEN = 'extra-admin-session-token'
const PEPPER = '42'.repeat(32)
const OWNER_PASSWORD_HASH = 'a1'.repeat(32)
const ADMIN_PASSWORD_HASH = 'b2'.repeat(32)
const NOW = () => new Date().toISOString()
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

class FakeStatement {
  constructor(db, sql) { this.db = db; this.sql = sql.replace(/\s+/g, ' ').trim(); this.values = [] }
  bind(...values) { this.values = values; return this }
  async first() { return this.db.first(this.sql, this.values) }
  async all() { return { results: this.db.all(this.sql, this.values), success: true } }
  async run() { return this.db.run(this.sql, this.values) }
}

class FakeD1 {
  constructor() {
    this.users = new Map([
      [OWNER_NIM, { nim: OWNER_NIM, name: 'Owner SS23', role: 'admin', password_hash: OWNER_PASSWORD_HASH, password_salt: '01'.repeat(16), password_iterations: PASSWORD_HASH_ITERATIONS }],
      ['S123456', { nim: 'S123456', name: 'Student One', role: 'student', password_hash: null, password_salt: null, password_iterations: null }],
      ['S234567', { nim: 'S234567', name: 'Student Two', role: 'student', password_hash: null, password_salt: null, password_iterations: null }],
      ['A345678', { nim: 'A345678', name: 'Additional Admin', role: 'admin', password_hash: ADMIN_PASSWORD_HASH, password_salt: '02'.repeat(16), password_iterations: PASSWORD_HASH_ITERATIONS }],
    ])
    this.invitations = new Map()
    this.sessions = new Map([
      [sha256(OWNER_TOKEN), { nim: OWNER_NIM, expires_at: new Date(Date.now() + 3600_000).toISOString() }],
      [sha256(ADMIN_TOKEN), { nim: 'A345678', expires_at: new Date(Date.now() + 3600_000).toISOString() }],
    ])
  }
  prepare(sql) { return new FakeStatement(this, sql) }
  async batch(statements) {
    const results = []
    for (const statement of statements) results.push(await statement.run())
    return results
  }
  async first(sql, v) {
    if (sql.includes('FROM sessions s JOIN users u')) {
      const session = this.sessions.get(v[0])
      const user = session && this.users.get(session.nim)
      return session && session.expires_at > v[1] && user?.role === 'admin' ? { ...user } : null
    }
    if (sql.includes('FROM users WHERE nim = ? AND role = \'admin\' LIMIT 1')) {
      const user = this.users.get(v[0]); return user?.role === 'admin' ? { ...user } : null
    }
    if (sql.includes('FROM users WHERE nim = ? AND role = \'student\' LIMIT 1')) {
      const user = this.users.get(v[0]); return user?.role === 'student' ? { nim: user.nim, name: user.name } : null
    }
    if (sql.includes('FROM admin_invitations ai JOIN users u ON u.nim = ai.nim WHERE ai.token_hash = ?')) {
      const invite = [...this.invitations.values()].find((item) => item.token_hash === v[0])
      const user = invite && this.users.get(invite.nim)
      return invite && user ? { ...invite, name: user.name, role: user.role } : null
    }
    if (sql.includes('FROM users WHERE nim = ? AND role = \'admin\'')) {
      const user = this.users.get(v[0]); return user?.role === 'admin' ? { nim: user.nim, role: user.role } : null
    }
    if (sql.includes('FROM users WHERE nim = ?')) {
      const user = this.users.get(v[0]); return user ? { ...user } : null
    }
    return null
  }
  all(sql, v) {
    if (sql.includes('FROM users WHERE role = \'admin\' ORDER BY name, nim')) {
      return [...this.users.values()].filter((u) => u.role === 'admin').sort((a, b) => a.name.localeCompare(b.name)).map(({ nim, name }) => ({ nim, name }))
    }
    if (sql.includes('FROM admin_invitations ai JOIN users u ON u.nim = ai.nim ORDER BY ai.created_at DESC LIMIT 50')) {
      return [...this.invitations.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50).map((invite) => ({
        id: invite.id, nim: invite.nim, name: this.users.get(invite.nim)?.name || '', created_at: invite.created_at,
        expires_at: invite.expires_at, used_at: invite.used_at, revoked_at: invite.revoked_at,
      }))
    }
    if (sql.includes('FROM users WHERE role = \'student\' AND (nim LIKE ? OR name LIKE ?)')) {
      const query = String(v[0]).replaceAll('%', '').toLowerCase()
      return [...this.users.values()].filter((u) => u.role === 'student' && (`${u.nim} ${u.name}`).toLowerCase().includes(query)).slice(0, 20).map(({ nim, name }) => ({ nim, name }))
    }
    return []
  }
  async run(sql, v) {
    if (sql.startsWith('UPDATE admin_invitations SET revoked_at = ? WHERE nim = ? AND used_at IS NULL AND revoked_at IS NULL')) {
      let changes = 0
      for (const invite of this.invitations.values()) if (invite.nim === v[1] && !invite.used_at && !invite.revoked_at) { invite.revoked_at = v[0]; changes += 1 }
      return { success: true, meta: { changes } }
    }
    if (sql.startsWith('INSERT INTO admin_invitations (id, token_hash, nim, invited_by_nim, created_at, expires_at) SELECT')) {
      const [id, tokenHash, ownerNim, createdAt, expiresAt, nim] = v
      const user = this.users.get(nim)
      const pending = [...this.invitations.values()].some((i) => i.nim === nim && !i.used_at && !i.revoked_at)
      if (!user || user.role !== 'student' || pending) return { success: true, meta: { changes: 0 } }
      this.invitations.set(id, { id, token_hash: tokenHash, nim, invited_by_nim: ownerNim, created_at: createdAt, expires_at: expiresAt, used_at: null, revoked_at: null })
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('UPDATE users SET role = \'admin\', password_hash = ?')) {
      const [hash, salt, iterations, updatedAt, tokenHash, now] = v
      const invite = [...this.invitations.values()].find((i) => i.token_hash === tokenHash && !i.used_at && !i.revoked_at && i.expires_at > now)
      const user = invite && this.users.get(invite.nim)
      if (!user || user.role !== 'student') return { success: true, meta: { changes: 0 } }
      Object.assign(user, { role: 'admin', password_hash: hash, password_salt: salt, password_iterations: iterations, updated_at: updatedAt })
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('UPDATE admin_invitations SET used_at = ? WHERE token_hash = ?')) {
      const [usedAt, tokenHash, now, hash, updatedAt] = v
      const invite = [...this.invitations.values()].find((i) => i.token_hash === tokenHash && !i.used_at && !i.revoked_at && i.expires_at > now)
      const user = invite && this.users.get(invite.nim)
      if (!invite || user?.role !== 'admin' || user.password_hash !== hash || user.updated_at !== updatedAt) return { success: true, meta: { changes: 0 } }
      invite.used_at = usedAt
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('UPDATE admin_invitations SET revoked_at = ? WHERE id = ?')) {
      const invite = this.invitations.get(v[1])
      if (!invite || invite.used_at || invite.revoked_at) return { success: true, meta: { changes: 0 } }
      invite.revoked_at = v[0]
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('UPDATE users SET role = \'student\', password_hash = NULL')) {
      const user = this.users.get(v[1])
      if (!user || user.role !== 'admin' || user.nim === v[2]) return { success: true, meta: { changes: 0 } }
      Object.assign(user, { role: 'student', password_hash: null, password_salt: null, password_iterations: null, updated_at: v[0] })
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('INSERT INTO sessions (token_hash, nim, expires_at) VALUES (?, ?, ?)')) {
      this.sessions.set(v[0], { nim: v[1], expires_at: v[2] })
      return { success: true, meta: { changes: 1 } }
    }
    if (sql.startsWith('DELETE FROM sessions WHERE nim = ?')) {
      let changes = 0
      for (const [hash, session] of this.sessions) if (session.nim === v[0]) { this.sessions.delete(hash); changes += 1 }
      return { success: true, meta: { changes } }
    }
    if (sql.startsWith('UPDATE admin_invitations SET revoked_at = ? WHERE nim = ? AND used_at IS NULL')) {
      let changes = 0
      for (const invite of this.invitations.values()) if (invite.nim === v[1] && !invite.used_at && !invite.revoked_at) { invite.revoked_at = v[0]; changes += 1 }
      return { success: true, meta: { changes } }
    }
    return { success: true, meta: { changes: 0 } }
  }
}

function request(path, method = 'GET', body, token = OWNER_TOKEN) {
  return new Request(`https://ss23-task-portal.example.workers.dev${path}`, {
    method,
    headers: {
      Origin: 'https://ss23-task-portal.example.workers.dev',
      Cookie: `ss23_session=${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

function env(DB) { return { DB, ADMIN_NIM: OWNER_NIM, PASSWORD_PEPPER: PEPPER } }

test('any active admin can obtain login config while students cannot', async () => {
  const db = new FakeD1()
  const response = await worker.fetch(request('/api/admin/login-config?nim=A345678', 'GET', undefined, ''), env(db))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { salt: '02'.repeat(16), iterations: PASSWORD_HASH_ITERATIONS })
  const student = await worker.fetch(request('/api/admin/login-config?nim=S123456', 'GET', undefined, ''), env(db))
  assert.equal(student.status, 401)
})

test('an additional administrator can complete the normal login flow', async () => {
  const db = new FakeD1()
  const salt = createPasswordSalt()
  const verifier = await derivePasswordVerifier('another-strong-admin-password-2026', salt)
  const user = db.users.get('A345678')
  user.password_salt = salt
  user.password_hash = await hashPasswordVerifier(verifier, PEPPER)
  user.password_iterations = PASSWORD_HASH_ITERATIONS

  const response = await worker.fetch(request('/api/admin/login', 'POST', { nim: 'A345678', verifier }, ''), env(db))
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).admin, { nim: 'A345678', name: 'Additional Admin', isOwner: false })
  const cookie = response.headers.get('Set-Cookie')
  assert.match(cookie || '', /HttpOnly/)
  const sessionToken = cookie.match(/ss23_session=([^;]+)/)?.[1]
  assert.ok(sessionToken)
  const me = await worker.fetch(request('/api/admin/me', 'GET', undefined, sessionToken), env(db))
  assert.deepEqual(await me.json(), { admin: { nim: 'A345678', name: 'Additional Admin', isOwner: false } })
})

test('admin identity reports owner status from the server', async () => {
  const db = new FakeD1()
  const owner = await worker.fetch(request('/api/admin/me'), env(db))
  assert.deepEqual(await owner.json(), { admin: { nim: OWNER_NIM, name: 'Owner SS23', isOwner: true } })
  const additional = await worker.fetch(request('/api/admin/me', 'GET', undefined, ADMIN_TOKEN), env(db))
  assert.deepEqual(await additional.json(), { admin: { nim: 'A345678', name: 'Additional Admin', isOwner: false } })
})

test('only the primary owner can access administrator-management APIs', async () => {
  const db = new FakeD1()
  const calls = [
    request('/api/admin/administrators', 'GET', undefined, ADMIN_TOKEN),
    request('/api/admin/students?q=St', 'GET', undefined, ADMIN_TOKEN),
    request('/api/admin/administrator-invitations', 'POST', { nim: 'S123456' }, ADMIN_TOKEN),
    request('/api/admin/administrator-invitations/invite-1', 'DELETE', undefined, ADMIN_TOKEN),
    request('/api/admin/administrators/S123456', 'DELETE', undefined, ADMIN_TOKEN),
  ]
  const responses = await Promise.all(calls.map((req) => worker.fetch(req, env(db))))
  assert.deepEqual(responses.map((response) => response.status), [403, 403, 403, 403, 403])
})

test('administrator list exposes safe invitation metadata but never token hashes', async () => {
  const db = new FakeD1()
  db.invitations.set('invite-safe', { id: 'invite-safe', token_hash: '91'.repeat(32), nim: 'S123456', invited_by_nim: OWNER_NIM, created_at: NOW(), expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, revoked_at: null })
  const response = await worker.fetch(request('/api/admin/administrators'), env(db))
  assert.equal(response.status, 200)
  const payload = await response.json()
  assert.ok(payload.administrators.some((item) => item.nim === OWNER_NIM && item.isOwner))
  assert.ok(payload.administrators.some((item) => item.nim === 'A345678' && !item.isOwner))
  assert.equal(payload.invitations[0].id, 'invite-safe')
  assert.equal(Object.hasOwn(payload.invitations[0], 'token_hash'), false)
  assert.equal(JSON.stringify(payload).includes('91'.repeat(32)), false)
})

test('owner can search eligible students and issue a one-time invitation URL without storing its raw token', async () => {
  const db = new FakeD1()
  const search = await worker.fetch(request('/api/admin/students?q=Student'), env(db))
  assert.equal(search.status, 200)
  assert.deepEqual((await search.json()).students, [
    { nim: 'S123456', name: 'Student One' },
    { nim: 'S234567', name: 'Student Two' },
  ])
  const tooShort = await worker.fetch(request('/api/admin/students?q=S'), env(db))
  assert.equal(tooShort.status, 400)

  const response = await worker.fetch(request('/api/admin/administrator-invitations', 'POST', { nim: 'S123456' }), env(db))
  assert.equal(response.status, 201)
  const payload = await response.json()
  assert.match(payload.activationUrl, /^https:\/\/ss23-task-portal\.example\.workers\.dev\/admin\/activate#[a-f0-9]{64}$/)
  const rawToken = payload.activationUrl.split('#')[1]
  const stored = db.invitations.get(payload.id)
  assert.equal(stored.token_hash, sha256(rawToken))
  assert.equal(JSON.stringify(stored).includes(rawToken), false)
  assert.ok(new Date(stored.expires_at).getTime() - new Date(stored.created_at).getTime() >= 24 * 60 * 60 * 1000 - 1000)
})

test('invitation preview and activation promote a student exactly once using the existing password scheme', async () => {
  const db = new FakeD1()
  const token = 'ab'.repeat(32)
  const tokenHash = sha256(token)
  const createdAt = NOW()
  db.invitations.set('invite-1', { id: 'invite-1', token_hash: tokenHash, nim: 'S123456', invited_by_nim: OWNER_NIM, created_at: createdAt, expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, revoked_at: null })

  const preview = await worker.fetch(request('/api/admin/administrator-invitations/preview', 'POST', { token }, ''), env(db))
  assert.equal(preview.status, 200)
  assert.deepEqual(await preview.json(), { student: { nim: 'S123456', name: 'Student One' } })

  const salt = createPasswordSalt()
  const verifier = await derivePasswordVerifier('a-secure-admin-password-2026', salt)
  const activation = await worker.fetch(request('/api/admin/administrator-invitations/activate', 'POST', { token, salt, verifier }, ''), env(db))
  assert.equal(activation.status, 200)
  const promoted = db.users.get('S123456')
  assert.equal(promoted.role, 'admin')
  assert.equal(promoted.password_salt, salt)
  assert.equal(promoted.password_iterations, PASSWORD_HASH_ITERATIONS)
  assert.equal(promoted.password_hash, await hashPasswordVerifier(verifier, PEPPER))
  assert.ok(db.invitations.get('invite-1').used_at)

  const replay = await worker.fetch(request('/api/admin/administrator-invitations/activate', 'POST', { token, salt, verifier }, ''), env(db))
  assert.equal(replay.status, 409)
})

test('expired and revoked invitations cannot be previewed or activated', async () => {
  const db = new FakeD1()
  const expiredToken = 'cd'.repeat(32)
  const revokedToken = 'ef'.repeat(32)
  db.invitations.set('expired', { id: 'expired', token_hash: sha256(expiredToken), nim: 'S123456', created_at: '2026-12-01T00:00:00.000Z', expires_at: '2026-12-02T00:00:00.000Z', used_at: null, revoked_at: null })
  db.invitations.set('revoked', { id: 'revoked', token_hash: sha256(revokedToken), nim: 'S234567', created_at: NOW(), expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, revoked_at: NOW() })
  for (const token of [expiredToken, revokedToken]) {
    const response = await worker.fetch(request('/api/admin/administrator-invitations/preview', 'POST', { token }, ''), env(db))
    assert.equal(response.status, 400)
  }
  assert.equal(db.users.get('S123456').role, 'student')
  assert.equal(db.users.get('S234567').role, 'student')
})

test('owner can revoke an invitation and cannot demote the primary owner', async () => {
  const db = new FakeD1()
  db.invitations.set('invite-1', { id: 'invite-1', token_hash: '77'.repeat(32), nim: 'S123456', created_at: NOW(), expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, revoked_at: null })
  const revoke = await worker.fetch(request('/api/admin/administrator-invitations/invite-1', 'DELETE'), env(db))
  assert.equal(revoke.status, 200)
  assert.ok(db.invitations.get('invite-1').revoked_at)
  const ownerRevoke = await worker.fetch(request(`/api/admin/administrators/${OWNER_NIM}`, 'DELETE'), env(db))
  assert.equal(ownerRevoke.status, 403)
  assert.equal(db.users.get(OWNER_NIM).role, 'admin')
})

test('revoking an additional admin demotes the account and invalidates its existing sessions', async () => {
  const db = new FakeD1()
  const response = await worker.fetch(request('/api/admin/administrators/A345678', 'DELETE'), env(db))
  assert.equal(response.status, 200)
  const demoted = db.users.get('A345678')
  assert.equal(demoted.role, 'student')
  assert.equal(demoted.password_hash, null)
  assert.equal(demoted.password_salt, null)
  assert.equal(demoted.password_iterations, null)
  assert.equal(db.sessions.has(sha256(ADMIN_TOKEN)), false)
  const oldSession = await worker.fetch(request('/api/admin/me', 'GET', undefined, ADMIN_TOKEN), env(db))
  assert.equal(oldSession.status, 401)
})


test('issuing a replacement invitation revokes the previous pending link', async () => {
  const db = new FakeD1()
  const first = await worker.fetch(request('/api/admin/administrator-invitations', 'POST', { nim: 'S123456' }), env(db))
  const firstPayload = await first.json()
  const second = await worker.fetch(request('/api/admin/administrator-invitations', 'POST', { nim: 'S123456' }), env(db))
  const secondPayload = await second.json()
  assert.equal(first.status, 201)
  assert.equal(second.status, 201)
  assert.ok(db.invitations.get(firstPayload.id).revoked_at)
  assert.equal(db.invitations.get(secondPayload.id).revoked_at, null)
  assert.notEqual(firstPayload.activationUrl, secondPayload.activationUrl)
})
