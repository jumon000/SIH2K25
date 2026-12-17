import { clean, effectiveZones, evaluate, type Ping, type UserContext } from '@bhraman/engine'
import { q } from '../db.js'
import { zonesFor, locationsNear } from './zonesRepo.js'
import { conditionsAt, localHHMM } from './conditions.js'
import { upsertIncident } from './incidents.js'
import { redis } from '../queues.js'
import { emit } from '../realtime.js'

/** Re-score one user from their last 40 minutes of pings. Called by the `evaluate` queue after each batch. */
export async function evaluateUser(userId: string, now = new Date()) {
  const rows = await q(`SELECT EXTRACT(EPOCH FROM t)*1000 AS t, ST_Y(pos) AS lat, ST_X(pos) AS lon, acc, battery, sos
      FROM pings WHERE user_id=$1 AND t > $2::timestamptz - interval '40 minutes' ORDER BY t`, [userId, now])
  const pings: Ping[] = rows.map((r: any) => ({ userId, t: Number(r.t), lat: r.lat, lon: r.lon, acc: r.acc, battery: r.battery, sos: r.sos }))
  const { pings: cleanPings } = clean(pings)
  const last = cleanPings.at(-1)
  if (!last) return null

  const [loc] = await locationsNear(last.lon, last.lat)
  if (!loc) {   // outside every pilot site: still tell the phone we are tracking
    const status = { level: 'SAFE', score: 0, reasons: [], zone: null, location: null, lat: last.lat, lon: last.lon, acc: last.acc ?? null, at: new Date(last.t).toISOString() }
    await redis.set(`status:${userId}`, JSON.stringify(status), 'EX', 3600)
    emit(`user:${userId}`, 'status', status)
    return null
  }

  const [trip] = await q(`SELECT EXTRACT(EPOCH FROM checkin_at)*1000 AS checkin, checked_in_at, mode, ST_AsGeoJSON(corridor)::json AS corridor
      FROM trips WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`, [userId])
  const [user] = await q(`SELECT is_minor FROM users WHERE id=$1`, [userId])
  const [{ n: crowd }] = await q(`SELECT count(DISTINCT user_id)::int AS n FROM pings WHERE t > $3::timestamptz - interval '5 minutes' AND user_id <> $4
      AND ST_DWithin(pos::geography, ST_SetSRID(ST_Point($1,$2),4326)::geography, 200)`, [last.lon, last.lat, now, userId])
  const group = await q(`SELECT DISTINCT ON (p.user_id) p.user_id AS "userId", ST_Y(p.pos) AS lat, ST_X(p.pos) AS lon
      FROM group_members gm JOIN group_members me ON me.group_id=gm.group_id AND me.user_id=$1
      JOIN pings p ON p.user_id=gm.user_id AND p.t > $2::timestamptz - interval '10 minutes' ORDER BY p.user_id, p.t DESC`, [userId, now])

  const [open] = await q(`SELECT id FROM incidents WHERE user_id=$1 AND status IN ('open','acknowledged') ORDER BY opened_at DESC LIMIT 1`, [userId])
  const voice = open ? await redis.get(`voice:${open.id}`) : null
  const ctx: UserContext = {
    userId,
    voiceCheck: voice === 'unanswered' ? 'unanswered' : voice === 'answered_ok' ? 'answered_ok' : undefined,
    checkinDeadline: trip?.checkin ? Number(trip.checkin) : undefined,
    checkedIn: !!trip?.checked_in_at,
    itinerary: trip?.corridor ? { corridor: trip.corridor, mode: trip.mode } : undefined,
  }
  const zones = effectiveZones(await zonesFor(loc.id, now), now.getTime())
  const conditions = await conditionsAt(loc.id, now)
  const ev = evaluate({ zones, pings: cleanPings, ctx, conditions, now: now.getTime(), localTime: localHHMM(now, loc.tz),
    crowdNearby: crowd, isChild: user?.is_minor, group: group.length > 1 ? group : undefined })
  const incident = await upsertIncident({ userId, locationId: loc.id, ev, lon: last.lon, lat: last.lat })
  const status = { level: ev.level, score: ev.score, reasons: ev.reasons, zone: ev.zone ? { id: ev.zone.id, name: ev.zone.name, kind: ev.zone.kind } : null,
    location: { id: loc.id, name: loc.name }, lat: last.lat, lon: last.lon, acc: last.acc ?? null, at: new Date(last.t).toISOString(), incidentId: incident?.id ?? null }
  await redis.set(`status:${userId}`, JSON.stringify(status), 'EX', 3600)
  emit(`user:${userId}`, 'status', status)
  return { ev, incident }
}
