import { LADDER, type Evaluation, type Level } from '@bhraman/engine'
import { EV } from '@bhraman/shared'
import { pool, tx } from '../db.js'
import { appendEvent } from './hashchain.js'
import { queues, redis } from '../queues.js'
import { emit } from '../realtime.js'

const rank: Record<Level, number> = { SAFE: 0, ADVISORY: 1, WARNING: 2, CRITICAL: 3 }

/** Nearest authority: one whose jurisdiction contains the point, else closest by distance. */
async function pickAuthority(lon: number, lat: number) {
  const r = await pool.query(`SELECT a.id, a.name FROM authorities a LEFT JOIN jurisdictions j ON j.id=a.jurisdiction_id
     ORDER BY (j.area IS NOT NULL AND ST_Contains(j.area, ST_SetSRID(ST_Point($1,$2),4326))) DESC,
              a.location <-> ST_SetSRID(ST_Point($1,$2),4326) LIMIT 1`, [lon, lat])
  return r.rows[0] as { id: string; name: string } | undefined
}

/**
 * Open a new incident or raise an existing open one. Each level reached schedules its ladder once.
 * SAFE closes nothing automatically: an operator or the user ("I'm safe") resolves.
 */
export async function upsertIncident(p: { userId: string; locationId: string; ev: Evaluation; lon: number; lat: number; replayCase?: string }) {
  if (p.ev.level === 'SAFE') return null
  const auth = await pickAuthority(p.lon, p.lat)
  const { incident, raised } = await tx(`user:${p.userId}`, async c => {
    const open = (await c.query(`SELECT * FROM incidents WHERE user_id=$1 AND status IN ('open','acknowledged','dispatched') ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`, [p.userId])).rows[0]
    if (open && rank[open.level as Level] >= rank[p.ev.level]) {
      await c.query(`UPDATE incidents SET score=GREATEST(score,$2), reasons=$3, components=$4, pos=ST_SetSRID(ST_Point($5,$6),4326) WHERE id=$1`,
        [open.id, p.ev.score, p.ev.reasons, p.ev.components, p.lon, p.lat])
      return { incident: open, raised: false }
    }
    const row = open
      ? (await c.query(`UPDATE incidents SET level=$2, score=$3, reasons=$4, components=$5, pos=ST_SetSRID(ST_Point($6,$7),4326) WHERE id=$1 RETURNING *`,
          [open.id, p.ev.level, p.ev.score, p.ev.reasons, p.ev.components, p.lon, p.lat])).rows[0]
      : (await c.query(`INSERT INTO incidents(user_id, location_id, authority_id, level, score, reasons, components, zone_id, pos, replay_case)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,ST_SetSRID(ST_Point($9,$10),4326),$11) RETURNING *`,
          [p.userId, p.locationId, auth?.id ?? null, p.ev.level, p.ev.score, p.ev.reasons, p.ev.components, p.ev.zone?.id ?? null, p.lon, p.lat, p.replayCase ?? null])).rows[0]
    await appendEvent(c, row.id, open ? 'raised' : 'opened', { level: p.ev.level, score: p.ev.score, reasons: p.ev.reasons })
    return { incident: row, raised: true }
  })
  if (raised) {
    await redis.set(`incident-user:${incident.id}`, p.userId, 'EX', 86400)
    const steps = LADDER[p.ev.level as Exclude<Level, 'SAFE'>]
    for (const [i, s] of steps.entries())
      await queues.escalation.add(s.kind, { incidentId: incident.id, level: p.ev.level, step: i, kind: s.kind },
        { delay: s.afterSec * 1000, jobId: `${incident.id}-${p.ev.level}-${i}` })
    emit(`user:${p.userId}`, EV.alert, { level: p.ev.level, reasons: p.ev.reasons, incidentId: incident.id })
    emit('admin', EV.incident, incident)
    if (incident.authority_id) emit(`authority:${incident.authority_id}`, EV.incident, incident)
  }
  return incident
}

export async function setStatus(id: string, status: 'acknowledged' | 'dispatched' | 'resolved' | 'false_alarm', actor: string, note?: string) {
  return tx(actor, async c => {
    const col = status === 'acknowledged' ? ', acked_at=now()' : status === 'resolved' || status === 'false_alarm' ? ', resolved_at=now()' : ''
    const row = (await c.query(`UPDATE incidents SET status=$2 ${col} WHERE id=$1 RETURNING *`, [id, status])).rows[0]
    if (!row) return null
    await appendEvent(c, id, status, { actor, note })
    emit('admin', EV.incident, row)
    if (row.authority_id) emit(`authority:${row.authority_id}`, EV.incident, row)
    return row
  })
}
