import twilio from 'twilio'
import { createHmac } from 'node:crypto'
import { env } from '../config.js'

const client = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null

/** SMS with graceful dev fallback (logs instead of sending). */
export async function sms(to: string, body: string) {
  if (!client || !env.TWILIO_FROM) { console.info(`[sms:dev] → ${to}: ${body}`); return { sid: 'dev' } }
  return client.messages.create({ to, from: env.TWILIO_FROM, body })
}

/** Signed webhook to an authority system: X-Bhraman-Signature = HMAC-SHA256(body, secret). */
export async function webhook(url: string, secret: string, payload: unknown) {
  const body = JSON.stringify(payload)
  const sig = createHmac('sha256', secret).update(body).digest('hex')
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bhraman-signature': sig }, body, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`webhook ${url} → ${r.status}`)
}
