export const PASSWORD_HASH_ITERATIONS = 600_000
const PASSWORD_SALT_BYTES = 16
const encoder = new TextEncoder()

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(value: string): Uint8Array {
  if (!/^[a-f0-9]+$/i.test(value) || value.length % 2 !== 0) {
    throw new Error('Format salt password tidak valid.')
  }
  const bytes = new Uint8Array(value.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

export function createPasswordSalt(): string {
  const salt = new Uint8Array(PASSWORD_SALT_BYTES)
  crypto.getRandomValues(salt)
  return bytesToHex(salt)
}

/**
 * Derive the PBKDF2 verifier in the user's browser. The Worker deliberately
 * does not run PBKDF2 because Cloudflare Workers caps PBKDF2 at 100,000
 * iterations. Only the derived verifier is sent over HTTPS to the Worker.
 */
export async function derivePasswordVerifier(
  password: string,
  saltHex: string,
  iterations = PASSWORD_HASH_ITERATIONS,
): Promise<string> {
  if (typeof password !== 'string' || password.length < 1 || password.length > 128) {
    throw new Error('Password tidak valid.')
  }
  if (!/^[a-f0-9]{32}$/i.test(saltHex)) {
    throw new Error('Format salt password tidak valid.')
  }
  if (iterations !== PASSWORD_HASH_ITERATIONS) {
    throw new Error('Jumlah iterasi password tidak didukung oleh versi aplikasi ini.')
  }

  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const salt = hexToBytes(saltHex)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt.buffer as ArrayBuffer, iterations },
    key,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
}
