import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/worker/index.ts'
import { createPasswordSalt, derivePasswordVerifier, PASSWORD_HASH_ITERATIONS } from '../src/lib/password.ts'
import { hashPasswordVerifier } from '../src/worker/password.ts'

const ADMIN_NIM = 'M0403261071'
const SETUP_TOKEN = '11'.repeat(32)
const PASSWORD_PEPPER = '22'.repeat(32)

function createFakeDb() {
  const admin = {
    nim: ADMIN_NIM,
    name: 'SS23 Administrator',
    role: 'admin',
    password_hash: null,
    password_salt: null,
    password_iterations: null,
  }
  const attempts = new Map()
  const sessions = []

  return {
    admin,
    attempts,
    sessions,
    prepare(sql) {
      let values = []
      return {
        bind(...bound) { values = bound; return this },
        async first() {
          const normalizedSql = sql.replace(/\s+/g, ' ').trim()
          if (normalizedSql.includes('SELECT nim, password_hash FROM users')) return { nim: admin.nim, password_hash: admin.password_hash }
          if (normalizedSql.includes('SELECT password_hash, password_salt, password_iterations FROM users')) {
            return { password_hash: admin.password_hash, password_salt: admin.password_salt, password_iterations: admin.password_iterations }
          }
          if (normalizedSql.includes('SELECT attempt_count, window_started_at FROM login_attempts')) return attempts.get(values[0]) || null
          if (normalizedSql.includes('SELECT nim, name, role, password_hash, password_salt, password_iterations FROM users')) return { ...admin }
          return null
        },
        async all() { return { results: [], success: true } },
        async run() {
          if (sql.includes('UPDATE users SET password_hash')) {
            if (admin.password_hash) return { success: true, meta: { changes: 0 } }
            admin.password_hash = values[0]
            admin.password_salt = values[1]
            admin.password_iterations = values[2]
            return { success: true, meta: { changes: 1 } }
          }
          if (sql.includes('INSERT INTO login_attempts')) {
            attempts.set(values[0], { attempt_count: values[1], window_started_at: values[2] })
          } else if (sql.includes('UPDATE login_attempts SET attempt_count')) {
            const previous = attempts.get(values[0])
            if (previous) previous.attempt_count += 1
          } else if (sql.includes('DELETE FROM login_attempts WHERE attempt_key')) {
            attempts.delete(values[0])
          } else if (sql.includes('INSERT INTO sessions')) {
            sessions.push({ token_hash: values[0], nim: values[1], expires_at: values[2] })
          }
          return { success: true, meta: { changes: 1 } }
        },
      }
    },
  }
}

function makeRequest(path, method, body) {
  return new Request(`https://ss23-task-portal.example.workers.dev${path}`, {
    method,
    headers: {
      Origin: 'https://ss23-task-portal.example.workers.dev',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

test('admin setup and login use browser PBKDF2 plus a Worker-only pepper', async () => {
  const db = createFakeDb()
  const env = { DB: db, ADMIN_NIM, ADMIN_SETUP_TOKEN: SETUP_TOKEN, PASSWORD_PEPPER }
  const salt = createPasswordSalt()
  const verifier = await derivePasswordVerifier('a-strong-admin-passphrase-2026', salt)

  const setupResponse = await worker.fetch(makeRequest('/api/admin/setup', 'POST', {
    nim: ADMIN_NIM,
    setup_token: SETUP_TOKEN,
    salt,
    verifier,
  }), env)
  assert.equal(setupResponse.status, 200)
  assert.equal(db.admin.password_salt, salt)
  assert.equal(db.admin.password_iterations, PASSWORD_HASH_ITERATIONS)
  assert.equal(db.admin.password_hash, await hashPasswordVerifier(verifier, PASSWORD_PEPPER))
  assert.notEqual(db.admin.password_hash, verifier)

  const configResponse = await worker.fetch(makeRequest(`/api/admin/login-config?nim=${ADMIN_NIM}`, 'GET'), env)
  assert.equal(configResponse.status, 200)
  assert.deepEqual(await configResponse.json(), { salt, iterations: PASSWORD_HASH_ITERATIONS })

  const loginResponse = await worker.fetch(makeRequest('/api/admin/login', 'POST', { nim: ADMIN_NIM, verifier }), env)
  assert.equal(loginResponse.status, 200)
  assert.match(loginResponse.headers.get('Set-Cookie') || '', /HttpOnly/)
  assert.equal(db.sessions.length, 1)
})

test('admin setup fails clearly when the persistent pepper secret is missing', async () => {
  const db = createFakeDb()
  const env = { DB: db, ADMIN_NIM, ADMIN_SETUP_TOKEN: SETUP_TOKEN }
  const salt = createPasswordSalt()
  const verifier = await derivePasswordVerifier('a-strong-admin-passphrase-2026', salt)
  const response = await worker.fetch(makeRequest('/api/admin/setup', 'POST', {
    nim: ADMIN_NIM,
    setup_token: SETUP_TOKEN,
    salt,
    verifier,
  }), env)

  assert.equal(response.status, 503)
  assert.match((await response.json()).error, /PASSWORD_PEPPER/)
  assert.equal(db.admin.password_hash, null)
})
