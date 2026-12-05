import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/lib/api.ts'

function stubFetch(t, handler) {
  const original = globalThis.fetch
  globalThis.fetch = handler
  t.after(() => { globalThis.fetch = original })
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })
}

test('admin API client requests owner-only administrator and student lists', async (t) => {
  const calls = []
  stubFetch(t, async (url, init) => {
    calls.push({ url: String(url), init })
    return jsonResponse(String(url).includes('/students?') ? { students: [] } : { administrators: [], invitations: [] })
  })
  await api.administrators()
  await api.searchStudents('Restu Arvin')
  assert.equal(calls[0].url, '/api/admin/administrators')
  assert.equal(calls[1].url, '/api/admin/students?q=Restu%20Arvin')
  assert.equal(calls[0].init.credentials, 'same-origin')
})

test('admin API client creates and revokes invitations using the expected routes', async (t) => {
  const calls = []
  stubFetch(t, async (url, init) => {
    calls.push({ url: String(url), init })
    return jsonResponse({ ok: true, activationUrl: 'https://example.test/admin/activate#token' }, 201)
  })
  await api.createAdministratorInvitation('S123456')
  await api.revokeAdministratorInvitation('invite-id')
  assert.equal(calls[0].url, '/api/admin/administrator-invitations')
  assert.deepEqual(JSON.parse(calls[0].init.body), { nim: 'S123456' })
  assert.equal(calls[1].url, '/api/admin/administrator-invitations/invite-id')
  assert.equal(calls[1].init.method, 'DELETE')
})

test('admin API client activates an invitation with a browser-derived verifier, never the raw password', async (t) => {
  let call
  stubFetch(t, async (url, init) => {
    call = { url: String(url), init }
    return jsonResponse({ ok: true })
  })
  await api.activateAdministratorInvitation('ab'.repeat(32), 'a-strong-password-for-admin-2026')
  assert.equal(call.url, '/api/admin/administrator-invitations/activate')
  const body = JSON.parse(call.init.body)
  assert.equal(body.token, 'ab'.repeat(32))
  assert.match(body.salt, /^[a-f0-9]{32}$/)
  assert.match(body.verifier, /^[a-f0-9]{64}$/)
  assert.equal(Object.hasOwn(body, 'password'), false)
})

test('admin API client revokes an additional administrator by encoded NIM', async (t) => {
  let call
  stubFetch(t, async (url, init) => {
    call = { url: String(url), init }
    return jsonResponse({ ok: true })
  })
  await api.revokeAdministrator('S/123')
  assert.equal(call.url, '/api/admin/administrators/S%2F123')
  assert.equal(call.init.method, 'DELETE')
})


test('admin API client rejects short invitation passwords before sending a request', async (t) => {
  let called = false
  stubFetch(t, async () => { called = true; return jsonResponse({ ok: true }) })
  await assert.rejects(() => api.activateAdministratorInvitation('ab'.repeat(32), 'short'), /12 karakter/)
  assert.equal(called, false)
})
