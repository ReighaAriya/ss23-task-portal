import { hashPasswordVerifier, isPasswordSalt, isPasswordVerifier, isValidPasswordPepper } from './password.ts'

type Role = 'admin' | 'student'

interface D1Result<T = unknown> {
  results: T[]
  success: boolean
  meta?: { changes?: number; last_row_id?: number }
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}
interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>
}
interface Env {
  DB: D1Database
  ADMIN_NIM: string
  ADMIN_SETUP_TOKEN?: string
  PASSWORD_PEPPER?: string
  ASSETS?: { fetch(request: Request): Promise<Response> }
}
interface AdminUser {
  nim: string
  name: string
  role: Role
  password_hash: string | null
  password_salt: string | null
  password_iterations: number | null
}
interface InvitationRow {
  id: string
  token_hash?: string
  nim: string
  name: string
  created_at: string
  expires_at: string
  used_at: string | null
  revoked_at: string | null
}
interface InvitationLookupRow {
  id: string
  nim: string
  name: string
  role: Role
  expires_at: string
  used_at: string | null
  revoked_at: string | null
}
interface TaskRow {
  id: string
  title: string
  course_name: string
  due_date: string
  assignment_type: 'Individu' | 'Kelompok'
  guide_label: string | null
  guide_url: string | null
  submission_label: string | null
  submission_url: string | null
  is_published: number
  created_by_nim: string | null
  created_at: string
  updated_at: string
}

const PASSWORD_ITERATIONS = 600_000
const SESSION_HOURS = 8
const LOGIN_WINDOW_SECONDS = 15 * 60
const LOGIN_MAX_ATTEMPTS = 5
const PUBLIC_TASK_FIELDS = `id, title, course_name, due_date, assignment_type,
  guide_label, guide_url, submission_label, submission_url,
  is_published, created_at, updated_at`

const encoder = new TextEncoder()

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(JSON.stringify(data), { status, headers })
}

function error(message: string, status = 400): Response {
  return json({ error: message }, status)
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return hex(new Uint8Array(digest))
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left)
  const b = encoder.encode(right)
  let difference = a.length ^ b.length
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i += 1) difference |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return difference === 0
}

function randomHex(bytes = 32): string {
  const value = new Uint8Array(bytes)
  crypto.getRandomValues(value)
  return hex(value)
}

function cookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get('Cookie') || ''
  for (const part of cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=') || null
  }
  return null
}

function sessionCookie(token: string, request: Request, maxAge: number): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `ss23_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`
}

function assertSameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return true
  try {
    return new URL(origin).origin === new URL(request.url).origin
  } catch {
    return false
  }
}

async function getAdmin(request: Request, env: Env): Promise<AdminUser | null> {
  const token = cookieValue(request, 'ss23_session')
  if (!token) return null
  const tokenHash = await sha256(token)
  const now = new Date().toISOString()
  const user = await env.DB.prepare(
    `SELECT u.nim, u.name, u.role, u.password_hash, u.password_salt, u.password_iterations
     FROM sessions s JOIN users u ON u.nim = s.nim
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.role = 'admin' LIMIT 1`,
  ).bind(tokenHash, now).first<AdminUser>()
  return user || null
}

async function requireAdmin(request: Request, env: Env): Promise<AdminUser | Response> {
  const admin = await getAdmin(request, env)
  return admin || error('Sesi admin tidak valid atau sudah berakhir. Silakan login kembali.', 401)
}

async function requireOwner(request: Request, env: Env): Promise<AdminUser | Response> {
  const admin = await requireAdmin(request, env)
  if (admin instanceof Response) return admin
  return admin.nim === env.ADMIN_NIM ? admin : error('Hanya administrator utama yang dapat mengelola akses admin.', 403)
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = await request.json()
    return value && typeof value === 'object' ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

function textField(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value.trim()
  return cleaned.length > 0 && cleaned.length <= maxLength ? cleaned : null
}

function optionalText(value: unknown, maxLength: number): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return null
  const cleaned = value.trim()
  return cleaned.length <= maxLength ? (cleaned || null) : null
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validHttpUrl(value: string | null): boolean {
  if (!value) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

interface TaskInput {
  title: string
  course_name: string
  due_date: string
  assignment_type: 'Individu' | 'Kelompok'
  guide_label: string | null
  guide_url: string | null
  submission_label: string | null
  submission_url: string | null
  is_published: number
}

function validateTask(body: Record<string, unknown>): TaskInput | null {
  const title = textField(body.title, 160)
  const courseName = textField(body.course_name, 100)
  const dueDate = body.due_date
  const assignmentType = body.assignment_type
  const guideLabel = optionalText(body.guide_label, 180)
  const guideUrl = optionalText(body.guide_url, 2048)
  const submissionLabel = optionalText(body.submission_label, 180)
  const submissionUrl = optionalText(body.submission_url, 2048)
  if (!title || !courseName || !validDate(dueDate)) return null
  if (assignmentType !== 'Individu' && assignmentType !== 'Kelompok') return null
  if (body.guide_label !== undefined && body.guide_label !== null && body.guide_label !== '' && guideLabel === null) return null
  if (body.guide_url !== undefined && body.guide_url !== null && body.guide_url !== '' && guideUrl === null) return null
  if (body.submission_label !== undefined && body.submission_label !== null && body.submission_label !== '' && submissionLabel === null) return null
  if (body.submission_url !== undefined && body.submission_url !== null && body.submission_url !== '' && submissionUrl === null) return null
  if (!validHttpUrl(guideUrl) || !validHttpUrl(submissionUrl)) return null
  return {
    title,
    course_name: courseName,
    due_date: dueDate,
    assignment_type: assignmentType,
    guide_label: guideLabel,
    guide_url: guideUrl,
    submission_label: submissionLabel,
    submission_url: submissionUrl,
    is_published: body.is_published === false || body.is_published === 0 ? 0 : 1,
  }
}

async function setupStatus(env: Env): Promise<Response> {
  const admin = await env.DB.prepare(
    `SELECT password_hash FROM users WHERE nim = ? AND role = 'admin' LIMIT 1`,
  ).bind(env.ADMIN_NIM).first<{ password_hash: string | null }>()
  return json({ adminAccountFound: Boolean(admin), setupRequired: Boolean(admin && !admin.password_hash) })
}

async function initializeAdmin(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  if (!env.ADMIN_SETUP_TOKEN) return error('Token aktivasi admin belum dikonfigurasi di Cloudflare.', 503)
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) return error('Secret PASSWORD_PEPPER belum dikonfigurasi dengan benar di Cloudflare.', 503)
  const body = await readJson(request)
  if (!body) return error('Format data tidak valid.')
  const nim = textField(body.nim, 32)
  const token = textField(body.setup_token, 256)
  const salt = textField(body.salt, 32)?.toLowerCase()
  const verifier = textField(body.verifier, 64)?.toLowerCase()
  if (!nim || nim !== env.ADMIN_NIM) return error('NIM tidak sesuai dengan akun administrator.', 403)
  if (!token || !constantTimeEqual(token, env.ADMIN_SETUP_TOKEN)) return error('Token aktivasi tidak valid.', 403)
  if (!isPasswordSalt(salt) || !isPasswordVerifier(verifier)) return error('Data verifikasi password tidak valid.')

  const current = await env.DB.prepare(
    `SELECT nim, password_hash FROM users WHERE nim = ? AND role = 'admin' LIMIT 1`,
  ).bind(env.ADMIN_NIM).first<{ nim: string; password_hash: string | null }>()
  if (!current) return error('Akun admin belum ditemukan. Impor data Excel terlebih dahulu.', 404)
  if (current.password_hash) return error('Akun admin sudah diaktifkan. Gunakan halaman login.', 409)

  const passwordHash = await hashPasswordVerifier(verifier, env.PASSWORD_PEPPER)
  const result = await env.DB.prepare(
    `UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ?
     WHERE nim = ? AND role = 'admin' AND password_hash IS NULL`,
  ).bind(passwordHash, salt, PASSWORD_ITERATIONS, new Date().toISOString(), env.ADMIN_NIM).run()
  if (!result.meta?.changes) return error('Aktivasi tidak berhasil. Muat ulang halaman dan coba kembali.', 409)
  return json({ ok: true, message: 'Password admin berhasil dibuat. Hapus secret ADMIN_SETUP_TOKEN dari Cloudflare, tetapi simpan PASSWORD_PEPPER.' })
}

async function listAdministrators(env: Env): Promise<Response> {
  const [admins, invitations] = await Promise.all([
    env.DB.prepare(`SELECT nim, name FROM users WHERE role = 'admin' ORDER BY name, nim`).all<{ nim: string; name: string }>(),
    env.DB.prepare(
      `SELECT ai.id, ai.nim, u.name, ai.created_at, ai.expires_at, ai.used_at, ai.revoked_at
       FROM admin_invitations ai JOIN users u ON u.nim = ai.nim
       ORDER BY ai.created_at DESC LIMIT 50`,
    ).all<Omit<InvitationRow, 'token_hash' | 'role'>>(),
  ])
  return json({
    administrators: admins.results.map((admin) => ({ ...admin, isOwner: admin.nim === env.ADMIN_NIM })),
    invitations: invitations.results,
  })
}

async function searchStudents(request: Request, env: Env): Promise<Response> {
  const query = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 60)
  if (query.length < 2) return error('Masukkan minimal dua karakter untuk mencari mahasiswa.')
  const result = await env.DB.prepare(
    `SELECT nim, name FROM users WHERE role = 'student' AND (nim LIKE ? OR name LIKE ?) ORDER BY name LIMIT 20`,
  ).bind(`%${query}%`, `%${query}%`).all<{ nim: string; name: string }>()
  return json({ students: result.results || [] })
}

async function createAdministratorInvitation(request: Request, env: Env, owner: AdminUser): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const body = await readJson(request)
  if (!body) return error('Format data undangan tidak valid.')
  const nim = textField(body.nim, 32)?.toUpperCase()
  if (!nim) return error('NIM mahasiswa wajib diisi.')
  const student = await env.DB.prepare(
    `SELECT nim, name FROM users WHERE nim = ? AND role = 'student' LIMIT 1`,
  ).bind(nim).first<{ nim: string; name: string }>()
  if (!student) return error('Mahasiswa tidak ditemukan atau sudah menjadi administrator.', 404)

  const id = crypto.randomUUID()
  const token = randomHex(32)
  const tokenHash = await sha256(token)
  const createdAt = new Date().toISOString()
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE admin_invitations SET revoked_at = ? WHERE nim = ? AND used_at IS NULL AND revoked_at IS NULL`,
    ).bind(createdAt, nim),
    env.DB.prepare(
      `INSERT INTO admin_invitations (id, token_hash, nim, invited_by_nim, created_at, expires_at)
       SELECT ?, ?, nim, ?, ?, ? FROM users WHERE nim = ? AND role = 'student'`,
    ).bind(id, tokenHash, owner.nim, createdAt, expiresAt, nim),
  ])
  if (!results[1]?.meta?.changes) return error('Undangan tidak dapat dibuat. Periksa kembali status mahasiswa.', 409)
  const activationUrl = `${new URL('/admin/activate', request.url).toString()}#${token}`
  return json({ id, nim: student.nim, name: student.name, createdAt, expiresAt, activationUrl }, 201)
}

async function findInvitation(env: Env, token: string): Promise<InvitationLookupRow | null> {
  const tokenHash = await sha256(token)
  return env.DB.prepare(
    `SELECT ai.id, ai.nim, ai.expires_at, ai.used_at, ai.revoked_at, u.name, u.role
     FROM admin_invitations ai JOIN users u ON u.nim = ai.nim
     WHERE ai.token_hash = ? LIMIT 1`,
  ).bind(tokenHash).first<InvitationLookupRow>()
}

function invitationIsActive(invitation: InvitationLookupRow | null, now: string): invitation is InvitationLookupRow {
  return Boolean(invitation && !invitation.used_at && !invitation.revoked_at && invitation.expires_at > now && invitation.role === 'student')
}

async function previewAdministratorInvitation(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const body = await readJson(request)
  const token = textField(body?.token, 64)?.toLowerCase()
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return error('Tautan undangan tidak valid atau sudah kedaluwarsa.')
  const invitation = await findInvitation(env, token)
  if (!invitationIsActive(invitation, new Date().toISOString())) return error('Tautan undangan tidak valid atau sudah kedaluwarsa.')
  return json({ student: { nim: invitation.nim, name: invitation.name } })
}

async function activateAdministratorInvitation(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) return error('Konfigurasi password admin belum lengkap. Hubungi administrator sistem.', 503)
  const body = await readJson(request)
  if (!body) return error('Format aktivasi tidak valid.')
  const token = textField(body.token, 64)?.toLowerCase()
  const salt = textField(body.salt, 32)?.toLowerCase()
  const verifier = textField(body.verifier, 64)?.toLowerCase()
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !isPasswordSalt(salt) || !isPasswordVerifier(verifier)) {
    return error('Data aktivasi tidak valid.')
  }
  const now = new Date().toISOString()
  const invitation = await findInvitation(env, token)
  if (!invitationIsActive(invitation, now)) return error('Tautan undangan tidak valid atau sudah kedaluwarsa.', 409)

  const passwordHash = await hashPasswordVerifier(verifier, env.PASSWORD_PEPPER)
  const updatedAt = new Date().toISOString()
  const tokenHash = await sha256(token)
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE users SET role = 'admin', password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ?
       WHERE nim = (SELECT nim FROM admin_invitations WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?)
       AND role = 'student'`,
    ).bind(passwordHash, salt, PASSWORD_ITERATIONS, updatedAt, tokenHash, now),
    env.DB.prepare(
      `UPDATE admin_invitations SET used_at = ?
       WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?
       AND EXISTS (SELECT 1 FROM users WHERE nim = admin_invitations.nim AND role = 'admin' AND password_hash = ? AND updated_at = ?)`,
    ).bind(updatedAt, tokenHash, now, passwordHash, updatedAt),
  ])
  if (!results[0]?.meta?.changes || !results[1]?.meta?.changes) {
    return error('Undangan sudah digunakan, dibatalkan, atau kedaluwarsa. Minta undangan baru kepada administrator utama.', 409)
  }
  return json({ ok: true, message: 'Akun administrator berhasil diaktifkan.', nim: invitation.nim })
}

async function revokeAdministratorInvitation(request: Request, env: Env, id: string): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const result = await env.DB.prepare(
    `UPDATE admin_invitations SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`,
  ).bind(new Date().toISOString(), id).run()
  if (!result.meta?.changes) return error('Undangan tidak ditemukan atau sudah tidak aktif.', 404)
  return json({ ok: true })
}

async function revokeAdministrator(env: Env, nim: string): Promise<Response> {
  if (nim === env.ADMIN_NIM) return error('Administrator utama tidak dapat dinonaktifkan.', 403)
  const current = await env.DB.prepare(
    `SELECT nim, role FROM users WHERE nim = ? AND role = 'admin' LIMIT 1`,
  ).bind(nim).first<{ nim: string; role: Role }>()
  if (!current) return error('Administrator tidak ditemukan.', 404)
  const now = new Date().toISOString()
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE users SET role = 'student', password_hash = NULL, password_salt = NULL, password_iterations = NULL, updated_at = ?
       WHERE nim = ? AND role = 'admin' AND nim <> ?`,
    ).bind(now, nim, env.ADMIN_NIM),
    env.DB.prepare(`DELETE FROM sessions WHERE nim = ?`).bind(nim),
    env.DB.prepare(
      `UPDATE admin_invitations SET revoked_at = ? WHERE nim = ? AND used_at IS NULL AND revoked_at IS NULL`,
    ).bind(now, nim),
  ])
  if (!results[0]?.meta?.changes) return error('Administrator tidak dapat dinonaktifkan.', 409)
  return json({ ok: true })
}

async function loginConfig(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) return error('Secret PASSWORD_PEPPER belum dikonfigurasi dengan benar di Cloudflare.', 503)
  const nim = new URL(request.url).searchParams.get('nim')?.trim().toUpperCase()
  if (!nim) return error('NIM atau password tidak sesuai.', 401)

  const user = await env.DB.prepare(
    `SELECT password_hash, password_salt, password_iterations FROM users WHERE nim = ? AND role = 'admin' LIMIT 1`,
  ).bind(nim).first<{ password_hash: string | null; password_salt: string | null; password_iterations: number | null }>()
  if (!user?.password_hash || !isPasswordSalt(user.password_salt) || user.password_iterations !== PASSWORD_ITERATIONS) {
    return error('NIM atau password tidak sesuai.', 401)
  }
  return json({ salt: user.password_salt, iterations: user.password_iterations })
}

async function login(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) return error('Konfigurasi password admin belum lengkap. Hubungi administrator sistem.', 503)
  const body = await readJson(request)
  if (!body) return error('Format login tidak valid.')
  const nim = textField(body.nim, 32)?.toUpperCase()
  const verifier = textField(body.verifier, 64)?.toLowerCase()
  if (!nim || !isPasswordVerifier(verifier)) return error('NIM atau password tidak sesuai.', 401)

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const nowSeconds = Math.floor(Date.now() / 1000)
  await env.DB.prepare(`DELETE FROM login_attempts WHERE window_started_at < ?`).bind(nowSeconds - LOGIN_WINDOW_SECONDS).run()
  const attemptKey = await sha256(`${ip}:${nim}`)
  const attempts = await env.DB.prepare(
    `SELECT attempt_count, window_started_at FROM login_attempts WHERE attempt_key = ? LIMIT 1`,
  ).bind(attemptKey).first<{ attempt_count: number; window_started_at: number }>()
  if (attempts && nowSeconds - attempts.window_started_at < LOGIN_WINDOW_SECONDS && attempts.attempt_count >= LOGIN_MAX_ATTEMPTS) {
    return error('Terlalu banyak percobaan login. Coba lagi dalam 15 menit.', 429)
  }

  const user = await env.DB.prepare(
    `SELECT nim, name, role, password_hash, password_salt, password_iterations
     FROM users WHERE nim = ? LIMIT 1`,
  ).bind(nim).first<AdminUser>()
  if (!user || user.role !== 'admin' || !user.password_hash || !isPasswordSalt(user.password_salt) || user.password_iterations !== PASSWORD_ITERATIONS) {
    await recordFailedLogin(env, attemptKey, attempts, nowSeconds)
    return error('NIM atau password tidak sesuai.', 401)
  }
  const candidate = await hashPasswordVerifier(verifier, env.PASSWORD_PEPPER)
  if (!constantTimeEqual(candidate, user.password_hash)) {
    await recordFailedLogin(env, attemptKey, attempts, nowSeconds)
    return error('NIM atau password tidak sesuai.', 401)
  }

  await env.DB.prepare(`DELETE FROM login_attempts WHERE attempt_key = ?`).bind(attemptKey).run()
  const token = randomHex(32)
  const tokenHash = await sha256(token)
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000).toISOString()
  await env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).bind(new Date().toISOString()).run()
  await env.DB.prepare(
    `INSERT INTO sessions (token_hash, nim, expires_at) VALUES (?, ?, ?)`,
  ).bind(tokenHash, user.nim, expiresAt).run()
  return json(
    { ok: true, admin: { nim: user.nim, name: user.name, isOwner: user.nim === env.ADMIN_NIM } },
    200,
    { 'Set-Cookie': sessionCookie(token, request, SESSION_HOURS * 60 * 60) },
  )
}

async function recordFailedLogin(
  env: Env,
  key: string,
  previous: { attempt_count: number; window_started_at: number } | null,
  nowSeconds: number,
): Promise<void> {
  if (!previous || nowSeconds - previous.window_started_at >= LOGIN_WINDOW_SECONDS) {
    await env.DB.prepare(
      `INSERT INTO login_attempts (attempt_key, attempt_count, window_started_at) VALUES (?, 1, ?)
       ON CONFLICT(attempt_key) DO UPDATE SET attempt_count = 1, window_started_at = excluded.window_started_at`,
    ).bind(key, nowSeconds).run()
  } else {
    await env.DB.prepare(
      `UPDATE login_attempts SET attempt_count = attempt_count + 1 WHERE attempt_key = ?`,
    ).bind(key).run()
  }
}

async function logout(request: Request, env: Env): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const token = cookieValue(request, 'ss23_session')
  if (token) await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha256(token)).run()
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', request, 0) })
}

async function listTasks(env: Env, url: URL, adminOnly = false): Promise<Response> {
  const conditions: string[] = []
  const values: unknown[] = []
  if (!adminOnly) conditions.push('is_published = 1')
  const query = (url.searchParams.get('q') || '').trim().slice(0, 100)
  const course = (url.searchParams.get('course') || '').trim().slice(0, 100)
  const type = url.searchParams.get('type')
  if (query) {
    conditions.push('(title LIKE ? OR course_name LIKE ?)')
    values.push(`%${query}%`, `%${query}%`)
  }
  if (course) {
    conditions.push('course_name = ?')
    values.push(course)
  }
  if (type === 'Individu' || type === 'Kelompok') {
    conditions.push('assignment_type = ?')
    values.push(type)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const result = await env.DB.prepare(
    `SELECT ${PUBLIC_TASK_FIELDS} FROM tasks ${where} ORDER BY due_date ASC, created_at DESC`,
  ).bind(...values).all<TaskRow>()
  return json({ tasks: result.results || [] })
}

async function createTask(request: Request, env: Env, admin: AdminUser): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const body = await readJson(request)
  if (!body) return error('Data tugas tidak valid.')
  const task = validateTask(body)
  if (!task) return error('Periksa kembali nama tugas, mata kuliah, deadline, jenis tugas, dan URL.')
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await env.DB.prepare(
    `INSERT INTO tasks (
      id, title, course_name, due_date, assignment_type, guide_label, guide_url,
      submission_label, submission_url, is_published, created_by_nim, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, task.title, task.course_name, task.due_date, task.assignment_type,
    task.guide_label, task.guide_url, task.submission_label, task.submission_url,
    task.is_published, admin.nim, now, now,
  ).run()
  const created = await env.DB.prepare(`SELECT ${PUBLIC_TASK_FIELDS} FROM tasks WHERE id = ?`).bind(id).first<TaskRow>()
  return json({ task: created }, 201)
}

async function updateTask(request: Request, env: Env, id: string): Promise<Response> {
  if (!assertSameOrigin(request)) return error('Permintaan lintas domain ditolak.', 403)
  const body = await readJson(request)
  if (!body) return error('Data tugas tidak valid.')
  const task = validateTask(body)
  if (!task) return error('Periksa kembali nama tugas, mata kuliah, deadline, jenis tugas, dan URL.')
  const result = await env.DB.prepare(
    `UPDATE tasks SET title = ?, course_name = ?, due_date = ?, assignment_type = ?,
      guide_label = ?, guide_url = ?, submission_label = ?, submission_url = ?,
      is_published = ?, updated_at = ? WHERE id = ?`,
  ).bind(
    task.title, task.course_name, task.due_date, task.assignment_type,
    task.guide_label, task.guide_url, task.submission_label, task.submission_url,
    task.is_published, new Date().toISOString(), id,
  ).run()
  if (!result.meta?.changes) return error('Tugas tidak ditemukan.', 404)
  const updated = await env.DB.prepare(`SELECT ${PUBLIC_TASK_FIELDS} FROM tasks WHERE id = ?`).bind(id).first<TaskRow>()
  return json({ task: updated })
}

async function deleteTask(env: Env, id: string): Promise<Response> {
  const result = await env.DB.prepare(`DELETE FROM tasks WHERE id = ?`).bind(id).run()
  if (!result.meta?.changes) return error('Tugas tidak ditemukan.', 404)
  return json({ ok: true })
}

async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method.toUpperCase()

  if (path === '/api/admin/setup-status' && method === 'GET') return setupStatus(env)
  if (path === '/api/admin/setup' && method === 'POST') return initializeAdmin(request, env)
  if (path === '/api/admin/login-config' && method === 'GET') return loginConfig(request, env)
  if (path === '/api/admin/login' && method === 'POST') return login(request, env)
  if (path === '/api/admin/logout' && method === 'POST') return logout(request, env)

  if (path === '/api/admin/administrator-invitations/preview' && method === 'POST') return previewAdministratorInvitation(request, env)
  if (path === '/api/admin/administrator-invitations/activate' && method === 'POST') return activateAdministratorInvitation(request, env)

  if (path === '/api/admin/administrators' && method === 'GET') {
    const auth = await requireOwner(request, env)
    if (auth instanceof Response) return auth
    return listAdministrators(env)
  }
  if (path === '/api/admin/students' && method === 'GET') {
    const auth = await requireOwner(request, env)
    if (auth instanceof Response) return auth
    return searchStudents(request, env)
  }
  if (path === '/api/admin/administrator-invitations' && method === 'POST') {
    const auth = await requireOwner(request, env)
    if (auth instanceof Response) return auth
    return createAdministratorInvitation(request, env, auth)
  }

  const invitationMatch = path.match(/^\/api\/admin\/administrator-invitations\/([^/]+)$/)
  if (invitationMatch && method === 'DELETE') {
    const auth = await requireOwner(request, env)
    if (auth instanceof Response) return auth
    return revokeAdministratorInvitation(request, env, decodeURIComponent(invitationMatch[1]))
  }
  const administratorMatch = path.match(/^\/api\/admin\/administrators\/([^/]+)$/)
  if (administratorMatch && method === 'DELETE') {
    const auth = await requireOwner(request, env)
    if (auth instanceof Response) return auth
    return revokeAdministrator(env, decodeURIComponent(administratorMatch[1]).trim().toUpperCase())
  }

  if (path === '/api/tasks' && method === 'GET') return listTasks(env, url, false)
  if (path === '/api/courses' && method === 'GET') {
    const result = await env.DB.prepare(`SELECT DISTINCT course_name FROM tasks WHERE is_published = 1 ORDER BY course_name`).all<{ course_name: string }>()
    return json({ courses: result.results.map((row) => row.course_name) })
  }

  if (path === '/api/admin/me' && method === 'GET') {
    const admin = await getAdmin(request, env)
    return admin ? json({ admin: { nim: admin.nim, name: admin.name, isOwner: admin.nim === env.ADMIN_NIM } }) : error('Belum login.', 401)
  }
  if (path === '/api/admin/tasks' && method === 'GET') {
    const auth = await requireAdmin(request, env)
    if (auth instanceof Response) return auth
    return listTasks(env, url, true)
  }
  if (path === '/api/admin/tasks' && method === 'POST') {
    const auth = await requireAdmin(request, env)
    if (auth instanceof Response) return auth
    return createTask(request, env, auth)
  }

  const taskMatch = path.match(/^\/api\/admin\/tasks\/([^/]+)$/)
  if (taskMatch && method === 'PUT') {
    const auth = await requireAdmin(request, env)
    if (auth instanceof Response) return auth
    return updateTask(request, env, decodeURIComponent(taskMatch[1]))
  }
  if (taskMatch && method === 'DELETE') {
    const auth = await requireAdmin(request, env)
    if (auth instanceof Response) return auth
    return deleteTask(env, decodeURIComponent(taskMatch[1]))
  }

  return error('Endpoint tidak ditemukan.', 404)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request)
      return new Response('Not found', { status: 404 })
    }
    try {
      return await handleApi(request, env)
    } catch (cause) {
      console.error('SS23 API error:', cause)
      return error('Terjadi kesalahan pada server. Silakan coba kembali.', 500)
    }
  },
}
