import type { Admin, AdminInvitation, AdminInvitationCreated, AdministratorSummary, StudentOption, Task, TaskPayload } from '../types'
import { createPasswordSalt, derivePasswordVerifier } from './password.ts'

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
  })
  const contentType = response.headers.get('Content-Type') || ''
  const payload = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    throw new Error(payload?.error || `Permintaan gagal (${response.status}).`)
  }
  return payload as T
}

export const api = {
  tasks: (params = '') => request<{ tasks: Task[] }>(`/api/tasks${params}`),
  courses: () => request<{ courses: string[] }>('/api/courses'),
  setupStatus: () => request<{ adminAccountFound: boolean; setupRequired: boolean }>('/api/admin/setup-status'),
  adminMe: () => request<{ admin: Admin }>('/api/admin/me'),
  administrators: () => request<{ administrators: AdministratorSummary[]; invitations: AdminInvitation[] }>('/api/admin/administrators'),
  searchStudents: (query: string) => request<{ students: StudentOption[] }>(`/api/admin/students?q=${encodeURIComponent(query)}`),
  createAdministratorInvitation: (nim: string) => request<AdminInvitationCreated>('/api/admin/administrator-invitations', {
    method: 'POST', body: JSON.stringify({ nim }),
  }),
  revokeAdministratorInvitation: (id: string) => request<{ ok: boolean }>(`/api/admin/administrator-invitations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  revokeAdministrator: (nim: string) => request<{ ok: boolean }>(`/api/admin/administrators/${encodeURIComponent(nim)}`, { method: 'DELETE' }),
  previewAdministratorInvitation: (token: string) => request<{ student: StudentOption }>('/api/admin/administrator-invitations/preview', {
    method: 'POST', body: JSON.stringify({ token }),
  }),
  activateAdministratorInvitation: async (token: string, password: string) => {
    if (password.length < 12) throw new Error('Password minimal 12 karakter.')
    const salt = createPasswordSalt()
    const verifier = await derivePasswordVerifier(password, salt)
    return request<{ ok: boolean; message: string; nim: string }>('/api/admin/administrator-invitations/activate', {
      method: 'POST', body: JSON.stringify({ token, salt, verifier }),
    })
  },
  login: async (nim: string, password: string) => {
    const config = await request<{ salt: string; iterations: number }>(`/api/admin/login-config?nim=${encodeURIComponent(nim)}`)
    const verifier = await derivePasswordVerifier(password, config.salt, config.iterations)
    return request<{ ok: boolean; admin: Admin }>('/api/admin/login', {
      method: 'POST', body: JSON.stringify({ nim, verifier }),
    })
  },
  logout: () => request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }),
  setup: async (nim: string, setupToken: string, password: string) => {
    const salt = createPasswordSalt()
    const verifier = await derivePasswordVerifier(password, salt)
    return request<{ ok: boolean; message: string }>('/api/admin/setup', {
      method: 'POST', body: JSON.stringify({ nim, setup_token: setupToken, salt, verifier }),
    })
  },
  adminTasks: () => request<{ tasks: Task[] }>('/api/admin/tasks'),
  createTask: (payload: TaskPayload) => request<{ task: Task }>('/api/admin/tasks', {
    method: 'POST', body: JSON.stringify(payload),
  }),
  updateTask: (id: string, payload: TaskPayload) => request<{ task: Task }>(`/api/admin/tasks/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(payload),
  }),
  deleteTask: (id: string) => request<{ ok: boolean }>(`/api/admin/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
