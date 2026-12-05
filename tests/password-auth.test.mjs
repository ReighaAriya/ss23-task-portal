import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, pbkdf2Sync } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PASSWORD_HASH_ITERATIONS,
  createPasswordSalt,
  derivePasswordVerifier,
} from '../src/lib/password.ts'
import { hashPasswordVerifier, isPasswordVerifier } from '../src/worker/password.ts'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function read(relativePath) {
  return readFile(path.join(projectRoot, relativePath), 'utf8')
}

test('browser derives a PBKDF2-HMAC-SHA256 verifier with 600,000 iterations', async () => {
  const password = 'correct horse battery staple'
  const salt = '00112233445566778899aabbccddeeff'
  const actual = await derivePasswordVerifier(password, salt)
  const expected = pbkdf2Sync(password, Buffer.from(salt, 'hex'), 600_000, 32, 'sha256').toString('hex')

  assert.equal(PASSWORD_HASH_ITERATIONS, 600_000)
  assert.equal(actual, expected)
  assert.match(actual, /^[a-f0-9]{64}$/)
})

test('password salt is cryptographically random and 16 bytes long', () => {
  const first = createPasswordSalt()
  const second = createPasswordSalt()

  assert.match(first, /^[a-f0-9]{32}$/)
  assert.match(second, /^[a-f0-9]{32}$/)
  assert.notEqual(first, second)
})

test('browser KDF rejects malformed salts and unsupported iteration counts', async () => {
  await assert.rejects(() => derivePasswordVerifier('password', 'not-a-salt'), /salt/i)
  await assert.rejects(() => derivePasswordVerifier('password', '00112233445566778899aabbccddeeff', 100_000), /iterasi/i)
})

test('Worker stores an HMAC-SHA256 peppered verifier, not the raw browser verifier', async () => {
  const verifier = 'ab'.repeat(32)
  const pepper = 'cd'.repeat(32)
  const actual = await hashPasswordVerifier(verifier, pepper)
  const expected = createHmac('sha256', Buffer.from(pepper, 'hex')).update(verifier, 'utf8').digest('hex')

  assert.equal(actual, expected)
  assert.notEqual(actual, verifier)
  assert.equal(isPasswordVerifier(verifier), true)
  assert.equal(isPasswordVerifier('not-a-verifier'), false)
})

test('Worker rejects a missing or weak pepper before hashing', async () => {
  await assert.rejects(() => hashPasswordVerifier('ab'.repeat(32), ''), /pepper/i)
  await assert.rejects(() => hashPasswordVerifier('ab'.repeat(32), 'short'), /pepper/i)
})

test('password is derived in the browser and Worker never runs PBKDF2', async () => {
  const api = await read('src/lib/api.ts')
  const worker = await read('src/worker/index.ts')

  assert.match(api, /derivePasswordVerifier/)
  assert.match(api, /login-config\?nim=/)
  assert.match(api, /JSON\.stringify\(\{ nim, verifier \}\)/)
  assert.match(api, /JSON\.stringify\(\{ nim, setup_token: setupToken, salt, verifier \}\)/)
  assert.doesNotMatch(api, /JSON\.stringify\(\{ nim, password \}\)/)
  assert.match(worker, /PASSWORD_PEPPER/)
  assert.doesNotMatch(worker, /crypto\.subtle\.deriveBits/)
  assert.match(worker, /hashPasswordVerifier\(verifier, env\.PASSWORD_PEPPER\)/)
  assert.match(worker, /login-config/)
})
