const encoder = new TextEncoder()

export function isPasswordVerifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value)
}

export function isPasswordSalt(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value)
}

export function isValidPasswordPepper(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value)
}

function hexToBytes(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Apply a server-only HMAC pepper to a browser-derived PBKDF2 verifier. */
export async function hashPasswordVerifier(verifier: string, pepper: string): Promise<string> {
  if (!isPasswordVerifier(verifier)) throw new Error('Password verifier tidak valid.')
  if (!isValidPasswordPepper(pepper)) throw new Error('PASSWORD_PEPPER harus berupa 32 byte acak dalam format 64 karakter hex.')

  const key = await crypto.subtle.importKey(
    'raw',
    hexToBytes(pepper).buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(verifier.toLowerCase()))
  return bytesToHex(new Uint8Array(signature))
}
