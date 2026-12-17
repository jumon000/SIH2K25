import { z } from 'zod'
import { randomBytes } from 'node:crypto'
import { PingBatch, TripIn } from '@bhraman/shared'
import { anyUser, type App } from '../auth.js'
import { pool, q } from '../db.js'
import { queues } from '../queues.js'
import { setStatus } from '../services/incidents.js'
import { env } from '../config.js'
import { redis } from '../queues.js'

export default async function userRoutes(app: App) {
  app.addHook('onRequest', anyUser)

  app.get('/v1/me', async req => {
    const [u] = await q(`SELECT id, name, phone, role, lang, is_minor FROM users WHERE id=$1`, [req.user.sub])
    const contacts = await q(`SELECT id, name, phone, relation, position FROM emergency_contacts WHERE user_id=$1 ORDER BY position`, [req.user.sub])
    const [trip] = await q(`SELECT id, title, checkin_at, location_id FROM trips WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`, [req.user.sub])
    return { ...u, contacts, trip: trip ?? null }
  })

  /** Latest evaluation for the home screen (written by the evaluator on every run, SAFE included). */
  app.get('/v1/me/status', async req => {
    const raw = await redis.get(`status:${req.user.sub}`)
    return raw ? JSON.parse(raw) : { level: 'SAFE', score: 0, reasons: [], zone: null, location: null, at: null }
  })

  app.put('/v1/me/contacts', async req => {
    const body = z.array(z.object({ name: z.string(), phone: z.string(), relation: z.string().optional() })).max(3).parse(req.body)
    await q(`DELETE FROM emergency_contacts WHERE user_id=$1`, [req.user.sub])
    for (const [i, c] of body.entries()) await q(`INSERT INTO emergency_contacts(user_id,name,phone,relation,position) VALUES ($1,$2,$3,$4,$5)`, [req.user.sub, c.name, c.phone, c.relation ?? null, i + 1])
    return { saved: body.length }
  })

  /** Batch of GPS fixes from the app (offline buffer flushes here too). Scoring happens async in the worker. */
  app.post('/v1/pings', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async req => {
    const { pings } = PingBatch.parse(req.body)
    const values: unknown[] = []
    const rows = pings.map((p, i) => { values.push(req.user.sub, new Date(p.t), p.lon, p.lat, p.acc ?? null, p.battery ?? null, p.sos ?? false)
      const b = i * 7; return `($${b + 1},$${b + 2},ST_SetSRID(ST_Point($${b + 3},$${b + 4}),4326),$${b + 5},$${b + 6},$${b + 7})` })
    await pool.query(`INSERT INTO pings(user_id,t,pos,acc,battery,sos) VALUES ${rows.join(',')} ON CONFLICT DO NOTHING`, values)
    const urgent = pings.some(p => p.sos)
    await queues.evaluate.add('user', { userId: req.user.sub }, { jobId: `eval-${req.user.sub}-${urgent ? Date.now() : Math.floor(Date.now() / 15000)}`, priority: urgent ? 1 : 5 })
    return { accepted: pings.length }
  })

  app.post('/v1/trips', async req => {
    const t = TripIn.parse(req.body)
    const corridor = t.route ? `ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON($5),4326)::geography, $6)::geometry` : 'NULL'
    const params: unknown[] = [req.user.sub, t.locationId, t.title, t.mode]
    if (t.route) params.push(JSON.stringify({ type: 'LineString', coordinates: t.route }), t.mode === 'vehicle' ? 150 : 60)
    params.push(t.checkinAt ?? null)
    const [trip] = await q(`INSERT INTO trips(user_id, location_id, title, mode, corridor, checkin_at) VALUES ($1,$2,$3,$4,${corridor},$${params.length}) RETURNING id, checkin_at`, params)
    if (trip.checkin_at) await queues.checkin.add('deadline', { tripId: trip.id, userId: req.user.sub }, { delay: Math.max(0, new Date(trip.checkin_at).getTime() + 10 * 60_000 - Date.now()), jobId: `checkin-${trip.id}` })
    return trip
  })

  app.post('/v1/trips/:id/checkin', async req => {
    const { id } = req.params as { id: string }
    await q(`UPDATE trips SET checked_in_at=now() WHERE id=$1 AND user_id=$2`, [id, req.user.sub])
    await queues.checkin.remove(`checkin-${id}`)
    return { ok: true }
  })
  app.post('/v1/trips/:id/end', async req => {
    const { id } = req.params as { id: string }
    await q(`UPDATE trips SET ended_at=now(), checked_in_at=COALESCE(checked_in_at, now()) WHERE id=$1 AND user_id=$2`, [id, req.user.sub])
    await queues.checkin.remove(`checkin-${id}`)
    return { ok: true }
  })

  /** "I'm safe" – stops the ladder for WARNING/ADVISORY; CRITICAL stays open for an operator to confirm. */
  app.post('/v1/me/safe', async req => {
    const [i] = await q(`SELECT id, level FROM incidents WHERE user_id=$1 AND status='open' ORDER BY opened_at DESC LIMIT 1`, [req.user.sub])
    if (!i) return { ok: true }
    if (i.level === 'CRITICAL') { await setStatus(i.id, 'acknowledged', `user:${req.user.sub}`, 'user says safe – awaiting operator'); return { ok: true, pendingOperator: true } }
    await setStatus(i.id, 'false_alarm', `user:${req.user.sub}`, 'user tapped I am safe')
    return { ok: true }
  })

  app.post('/v1/me/share', async req => {
    const { hours } = z.object({ hours: z.number().min(1).max(72).default(6) }).parse(req.body ?? {})
    const token = randomBytes(18).toString('base64url')
    await q(`INSERT INTO share_links(token,user_id,expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))`, [token, req.user.sub, hours])
    return { url: `${env.PUBLIC_WEB_URL}/#/g/${token}`, hours }
  })
}
