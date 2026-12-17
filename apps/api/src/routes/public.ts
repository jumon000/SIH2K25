import { z } from 'zod'
import twilio from 'twilio'
import { randomInt } from 'node:crypto'
import type { App } from '../auth.js'
import { env, isDev } from '../config.js'
import { q } from '../db.js'
import { redis } from '../queues.js'
import { hashPassword, verifyPassword } from '../password.js'

const tw = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null
const demoPhones = env.DEMO_PHONES.split(',').map(s => s.trim()).filter(Boolean)
const demoAllowed = (phone: string) => demoPhones.length === 0 || demoPhones.includes(phone) || phone === env.SEED_ADMIN_PHONE
const Phone = z.string().regex(/^\+\d{10,15}$/)

async function checkCode(phone: string, code: string) {
  if (env.OTP_MODE === 'demo') return demoAllowed(phone) && !!env.DEMO_OTP_CODE && code === env.DEMO_OTP_CODE
  if (tw && env.TWILIO_VERIFY_SID) return (await tw.verify.v2.services(env.TWILIO_VERIFY_SID).verificationChecks.create({ to: phone, code })).status === 'approved'
  return (await redis.getdel(`otp:${phone}`)) === code
}
const Password = z.string().min(8).max(128)

export default async function publicRoutes(app: App) {
  const issue = (u: any) => ({
    token: app.jwt.sign({ sub: u.id, role: u.role, authorityId: u.authority_id ?? undefined, orgId: u.org_id ?? undefined }, { expiresIn: '30d' }),
    user: { id: u.id, name: u.name, role: u.role, username: u.username ?? null },
  })

  /** Sign up: the phone is verified with a code first; the account then signs in with phone + password. */
  app.post('/v1/auth/signup', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const b = z.object({ name: z.string().trim().min(2).max(80), phone: Phone, password: Password, code: z.string().length(6) }).parse(req.body)
    if (!(await checkCode(b.phone, b.code))) return reply.code(401).send({ error: 'That code is not right.' })
    const [exists] = await q(`SELECT password_hash FROM users WHERE phone=$1`, [b.phone])
    if (exists?.password_hash) return reply.code(409).send({ error: 'An account with this phone already exists. Sign in instead.' })
    const [u] = await q(`INSERT INTO users(phone,name,password_hash,phone_verified) VALUES ($1,$2,$3,true)
      ON CONFLICT (phone) DO UPDATE SET name=EXCLUDED.name, password_hash=EXCLUDED.password_hash, phone_verified=true
      RETURNING id, role, authority_id, org_id, name, username`, [b.phone, b.name, await hashPassword(b.password)])
    return issue(u)
  })

  /** Sign in with phone number or username + password. */
  app.post('/v1/auth/login', { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } }, async (req, reply) => {
    const { id, password } = z.object({ id: z.string().trim().min(2).max(40), password: z.string().min(1).max(128) }).parse(req.body)
    const phone = id.replace(/[\s-]/g, '')
    const [u] = await q(`SELECT id, role, authority_id, org_id, name, username, password_hash FROM users WHERE lower(username)=lower($1) OR phone=$2`, [id, phone])
    if (!(await verifyPassword(password, u?.password_hash))) return reply.code(401).send({ error: 'Wrong phone/username or password.' })
    await q(`UPDATE users SET last_login_at=now() WHERE id=$1`, [u.id])
    return issue(u)
  })

  /** Phone OTP: Twilio Verify in prod; in dev a 6-digit code is logged and kept in Redis for 5 min. */
  app.post('/v1/auth/otp', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async req => {
    const { phone } = z.object({ phone: Phone }).parse(req.body)
    if (env.OTP_MODE === 'demo') return { sent: true, demo: true }
    if (tw && env.TWILIO_VERIFY_SID) await tw.verify.v2.services(env.TWILIO_VERIFY_SID).verifications.create({ to: phone, channel: 'sms' })
    else { const code = String(randomInt(100000, 999999)); await redis.set(`otp:${phone}`, code, 'EX', 300); if (isDev) app.log.info({ phone, code }, 'dev OTP') }
    return { sent: true }
  })

  app.post('/v1/auth/verify', async (req, reply) => {
    const { phone, code, name } = z.object({ phone: Phone, code: z.string().length(6), name: z.string().optional() }).parse(req.body)
    if (!(await checkCode(phone, code))) return reply.code(401).send({ error: 'invalid code' })
    const [u] = await q(`INSERT INTO users(phone, name) VALUES ($1,$2) ON CONFLICT (phone) DO UPDATE SET name=COALESCE(EXCLUDED.name, users.name) RETURNING id, role, authority_id, org_id, name`, [phone, name ?? null])
    const token = app.jwt.sign({ sub: u.id, role: u.role, authorityId: u.authority_id ?? undefined, orgId: u.org_id ?? undefined }, { expiresIn: '30d' })
    return { token, user: u }
  })

  /** Guardian live link: latest position + level, no login, expires. */
  app.get('/v1/share/:token', async (req, reply) => {
    const { token } = req.params as { token: string }
    const [s] = await q(`SELECT s.user_id, u.name FROM share_links s JOIN users u ON u.id=s.user_id WHERE token=$1 AND expires_at > now()`, [token])
    if (!s) return reply.code(404).send({ error: 'expired' })
    const [p] = await q(`SELECT t, ST_Y(pos) lat, ST_X(pos) lon, battery FROM pings WHERE user_id=$1 ORDER BY t DESC LIMIT 1`, [s.user_id])
    const [i] = await q(`SELECT level, reasons, status FROM incidents WHERE user_id=$1 AND status <> 'resolved' ORDER BY opened_at DESC LIMIT 1`, [s.user_id])
    const trail = await q(`SELECT ST_Y(pos) lat, ST_X(pos) lon FROM pings WHERE user_id=$1 AND t > now() - interval '30 minutes' ORDER BY t`, [s.user_id])
    return { name: s.name, last: p ?? null, incident: i ?? null, trail }
  })

  app.get('/healthz', async () => ({ ok: true }))
}
