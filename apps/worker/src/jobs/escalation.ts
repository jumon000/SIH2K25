import type { Job } from 'bullmq'
import { Queue } from 'bullmq'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import twilio from 'twilio'
import webpush from 'web-push'
import { EV, QUEUES, eventPayload } from '@bhraman/shared'
import { env, q, pool, redis, io } from '../env.js'

const tw = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
const voiceQ = new Queue(QUEUES.voice, { connection: redis })
const escQ = new Queue(QUEUES.escalation, { connection: redis })

async function sms(to: string, body: string) {
  if (!tw || !env.TWILIO_FROM) { console.info(`[sms:dev] ${to}: ${body}`); return }
  await tw.messages.create({ to, from: env.TWILIO_FROM, body })
}

async function log(incidentId: string, kind: string, detail: Record<string, unknown>) {
  const prev = (await q(`SELECT hash FROM incident_events WHERE incident_id=$1 ORDER BY id DESC LIMIT 1`, [incidentId]))[0]?.hash ?? null
  const at = new Date().toISOString()
  const hash = createHash('sha256').update(eventPayload(prev, incidentId, kind, detail, at)).digest('hex')
  await pool.query(`INSERT INTO incident_events(incident_id,at,kind,detail,prev_hash,hash) VALUES ($1,$2,$3,$4,$5,$6)`, [incidentId, at, kind, detail, prev, hash])
  io.to('admin').emit(EV.incidentStep, { incidentId, kind, detail, at })
}

/** One escalation step. Skips silently if the incident was resolved / marked false alarm / raised to another level meanwhile. */
export async function escalationJob(job: Job<{ incidentId: string; level: string; step: number; kind: string }>) {
  const { incidentId, level, kind } = job.data
  const [i] = await q(`SELECT i.*, u.name, u.phone, u.push_token, ST_Y(i.pos) lat, ST_X(i.pos) lon FROM incidents i JOIN users u ON u.id=i.user_id WHERE i.id=$1`, [incidentId])
  if (!i || ['resolved', 'false_alarm'].includes(i.status) || i.level !== level) return 'skipped'
  const where = `https://maps.google.com/?q=${i.lat},${i.lon}`

  switch (kind) {
    case 'push':
    case 'in_app':
      io.to(`user:${i.user_id}`).emit(EV.alert, { incidentId, level, reasons: i.reasons })
      if (i.push_token && env.VAPID_PRIVATE_KEY)
        await webpush.sendNotification(JSON.parse(i.push_token), JSON.stringify({ title: `Bhraman · ${level}`, body: i.reasons.join(' · '), incidentId })).catch(() => {})
      break
    case 'voice_check':
      await voiceQ.add('check', { incidentId, phone: i.phone, name: i.name }, { jobId: `voice-${incidentId}-${level}` })
      break
    case 'sms_contacts': {
      const token = randomBytes(18).toString('base64url')
      await q(`INSERT INTO share_links(token,user_id,expires_at) VALUES ($1,$2, now() + interval '24 hours')`, [token, i.user_id])
      const contacts = await q(`SELECT name, phone FROM emergency_contacts WHERE user_id=$1 ORDER BY position`, [i.user_id])
      for (const c of contacts)
        await sms(c.phone, `Bhraman ${level}: ${i.name ?? 'Your contact'} may need help (${i.reasons.slice(0, 2).join(', ')}). Live location: ${env.PUBLIC_WEB_URL}/#/g/${token}`)
      await log(incidentId, 'contacts_notified', { count: contacts.length })
      break
    }
    case 'authority':
    case 'district_control': {
      const [a] = kind === 'authority'
        ? await q(`SELECT * FROM authorities WHERE id=$1`, [i.authority_id])
        : await q(`SELECT b.* FROM authorities a JOIN authorities b ON b.id=a.escalate_to WHERE a.id=$1`, [i.authority_id])
      if (!a) { await log(incidentId, 'authority_missing', { kind }); break }
      if (kind === 'district_control' && i.acked_at) return 'acknowledged'
      const payload = { incidentId, level, user: i.name, reasons: i.reasons, lat: i.lat, lon: i.lon, map: where, openedAt: i.opened_at }
      io.to(`authority:${a.id}`).emit(EV.incident, payload)
      if (a.sms) await sms(a.sms, `BHRAMAN ${level} near ${i.lat.toFixed(4)},${i.lon.toFixed(4)} – ${i.reasons.join(', ')}. ${where}`)
      if (a.webhook_url && a.webhook_secret) {
        const body = JSON.stringify(payload)
        await fetch(a.webhook_url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bhraman-signature': createHmac('sha256', a.webhook_secret).update(body).digest('hex') }, body }).catch(() => {})
      }
      await log(incidentId, 'authority_notified', { authority: a.name, via: [a.sms && 'sms', a.webhook_url && 'webhook', 'dashboard'].filter(Boolean) })
      if (kind === 'authority' && a.escalate_to)
        await escQ.add('district_control', { incidentId, level, step: 99, kind: 'district_control' }, { delay: a.ack_sla_sec * 1000, jobId: `${incidentId}-${level}-sla` })
      break
    }
  }
  await log(incidentId, `step:${kind}`, { level })
  return 'done'
}
