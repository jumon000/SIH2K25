import { runCase, type ReplayCase } from '@bhraman/engine'
import type { App } from '../auth.js'
import { env } from '../config.js'
import { q } from '../db.js'
import { upsertIncident } from '../services/incidents.js'

/**
 * Test harness endpoint (disabled unless REPLAY_TOKEN is set). Runs a replay case through the same engine,
 * then pushes the result through the real incident + escalation path so dashboards and sockets light up.
 */
export default async function replayRoutes(app: App) {
  app.post('/v1/replay/:id', async (req, reply) => {
    if (!env.REPLAY_TOKEN || req.headers.authorization !== `Bearer ${env.REPLAY_TOKEN}`) return reply.code(404).send()
    const c = req.body as ReplayCase
    const r = runCase(c)
    const [u] = await q(`INSERT INTO users(phone,name) VALUES ($1,$2) ON CONFLICT (phone) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
      [`+9100${c.type === 'field' ? '1' : '2'}${c.id.replace(/\D/g, '').padStart(5, '0')}`, c.user ?? `Replay ${c.id}`])
    const locationId = c.site === 'mumbai_juhu' ? 'mumbai' : c.site
    const incident = await upsertIncident({ userId: u.id, locationId, ev: r.evaluation, lon: c.lon, lat: c.lat, replayCase: c.id })
    return { id: c.id, level: r.actual, expected: r.expected, pass: r.pass, incidentId: incident?.id ?? null }
  })
}
