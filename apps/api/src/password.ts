import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>

/** Stored as scrypt$<salt b64>$<hash b64>. */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${(await scryptAsync(pw, salt, 64)).toString('base64')}`
}

export async function verifyPassword(pw: string, stored: string | null | undefined) {
  if (!stored) { await scryptAsync(pw, randomBytes(16), 64); return false }   // similar timing for unknown users
  const [, s, h] = stored.split('$')
  const want = Buffer.from(h, 'base64')
  const got = await scryptAsync(pw, Buffer.from(s, 'base64'), 64)
  return want.length === got.length && timingSafeEqual(want, got)
}
