import { z } from 'zod'
import { BaseZoneIn, OverrideIn, EV } from '@bhraman/shared'
import { effectiveZones } from '@bhraman/engine'
import { admins, superAdmin, type App } from '../auth.js'
import { q, tx } from '../db.js'
import { env } from '../config.js'
import { zonesFor } from '../services/zonesRepo.js'
import { emit } from '../realtime.js'

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

export default async function adminRoutes(app: App) {
  app.addHook('onRequest', admins)

  /** Command view: every location with live users + open incidents. */
  app.get('/v1/admin/overview', async () => {
    const locations = await q(`SELECT l.id, l.name, l.state, ST_Y(l.center) lat, ST_X(l.center) lon, l.live,
        (SELECT count(DISTINCT p.user_id)::int FROM pings p JOIN zones z ON z.location_id=l.id AND z.layer='base'
          WHERE p.t > now() - interval '15 minutes' AND ST_DWithin(p.pos::geography, z.geom::geography, 500)) AS users
      FROM locations l ORDER BY l.name`)
    const incidents = await q(`SELECT i.*, u.name AS user_name, ST_Y(i.pos) lat, ST_X(i.pos) lon FROM incidents i JOIN users u ON u.id=i.user_id
      WHERE i.status IN ('open','acknowledged','dispatched') ORDER BY CASE i.level WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, i.opened_at DESC`)
    return { locations, incidents }
  })

  /** Google Places search for "add location" – the map then flies to the result. */
  app.get('/v1/places/search', async (req, reply) => {
    const { q: text } = z.object({ q: z.string().min(2) }).parse(req.query)
    if (!env.GOOGLE_MAPS_API_KEY) return reply.code(501).send({ error: 'GOOGLE_MAPS_API_KEY not set' })
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.viewport' },
      body: JSON.stringify({ textQuery: text, regionCode: 'IN' }),
    })
    return r.json()
  })

  app.post('/v1/locations', async req => {
    const b = z.object({ name: z.string(), state: z.string().optional(), lat: z.number(), lon: z.number(), googlePlaceId: z.string().optional(), coastal: z.boolean().default(false) }).parse(req.body)
    const [l] = await q(`INSERT INTO locations(id,name,state,center,google_place_id,coastal,created_by) VALUES ($1,$2,$3,ST_SetSRID(ST_Point($4,$5),4326),$6,$7,$8) RETURNING id`,
      [slug(b.name), b.name, b.state ?? null, b.lon, b.lat, b.googlePlaceId ?? null, b.coastal, req.user.sub])
    return l
  })

  /** Base zones done → hand over to the AI. */
  app.post('/v1/locations/:id/live', async req => {
    const { id } = req.params as { id: string }
    await q(`UPDATE locations SET live=true WHERE id=$1`, [id])
    return { live: true }
  })

  /** Zones as the engine sees them at `at` (default now) + raw layers for the studio. */
  app.get('/v1/locations/:id/zones', async req => {
    const { id } = req.params as { id: string }
    const { at } = z.object({ at: z.string().datetime().optional() }).parse(req.query)
    const when = at ? new Date(at) : new Date()
    const raw = await zonesFor(id, when)
    return { at: when.toISOString(), effective: effectiveZones(raw, when.getTime()), layers: raw }
  })

  app.post('/v1/locations/:id/zones', async req => {
    const { id } = req.params as { id: string }
    const b = BaseZoneIn.parse(req.body)
    return tx(`admin:${req.user.sub}`, async c => {
      const zid = `${id}:${slug(b.name)}:${Date.now().toString(36)}`
      await c.query(`INSERT INTO zones(id,location_id,layer,kind,name,base_risk,geom,marine,inside_means_safe,locked,source,created_by)
        VALUES ($1,$2,'base',$3,$4,$5,ST_SetSRID(ST_GeomFromGeoJSON($6),4326),$7,$8,$9,$10,$11)`,
        [zid, id, b.kind, b.name, b.baseRisk, JSON.stringify(b.geom), b.marine, b.insideMeansSafe, b.locked, `admin:${req.user.sub}`, req.user.sub])
      await c.query(`INSERT INTO zone_audit(zone_id,action,actor,after) VALUES ($1,'create',$2,$3)`, [zid, req.user.sub, b])
      emit(`location:${id}`, EV.zones, { locationId: id })
      return { id: zid }
    })
  })

  app.patch('/v1/zones/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = BaseZoneIn.partial().parse(req.body)
    return tx(`admin:${req.user.sub}`, async c => {
      const before = (await c.query(`SELECT *, ST_AsGeoJSON(geom)::json AS g FROM zones WHERE id=$1 FOR UPDATE`, [id])).rows[0]
      if (!before) return reply.code(404).send({ error: 'not found' })
      await c.query(`UPDATE zones SET name=COALESCE($2,name), kind=COALESCE($3,kind), base_risk=COALESCE($4,base_risk),
          geom=COALESCE(ST_SetSRID(ST_GeomFromGeoJSON($5),4326),geom), marine=COALESCE($6,marine), locked=COALESCE($7,locked), version=version+1 WHERE id=$1`,
        [id, b.name ?? null, b.kind ?? null, b.baseRisk ?? null, b.geom ? JSON.stringify(b.geom) : null, b.marine ?? null, b.locked ?? null])
      await c.query(`INSERT INTO zone_audit(zone_id,action,actor,before,after) VALUES ($1,'update',$2,$3,$4)`, [id, req.user.sub, before, b])
      emit(`location:${before.location_id}`, EV.zones, { locationId: before.location_id })
      return { ok: true }
    })
  })

  app.delete('/v1/zones/:id', async req => {
    const { id } = req.params as { id: string }
    return tx(`admin:${req.user.sub}`, async c => {
      const before = (await c.query(`DELETE FROM zones WHERE id=$1 RETURNING *`, [id])).rows[0]
      await c.query(`INSERT INTO zone_audit(zone_id,action,actor,before) VALUES ($1,'delete',$2,$3)`, [id, req.user.sub, before ?? null])
      return { ok: true }
    })
  })

  /** Manual override: "storm tonight" — expand, raise, or close a zone (or draw a new one) until validTo. */
  app.post('/v1/locations/:id/overrides', async req => {
    const { id } = req.params as { id: string }
    const o = OverrideIn.parse(req.body)
    return tx(`admin:${req.user.sub}`, async c => {
      const zid = `${id}:override:${Date.now().toString(36)}`
      const geom = o.geom ? `ST_SetSRID(ST_GeomFromGeoJSON($12),4326)` : `(SELECT geom FROM zones WHERE id=$5)`
      const params: unknown[] = [zid, id, o.kind, o.name, o.parentId ?? null, o.bufferM ?? null, o.riskDelta ?? null, o.noEntry, o.validTo ?? null, o.reason, req.user.sub]
      if (o.geom) params.push(JSON.stringify(o.geom))
      await c.query(`INSERT INTO zones(id,location_id,layer,kind,name,base_risk,geom,parent_id,buffer_m,risk_delta,no_entry,valid_from,valid_to,reason,source,created_by)
          VALUES ($1,$2,'override',$3,$4,0,${geom},$5,$6,$7,$8,now(),$9,$10,'admin:'||$11,$11)`, params)
      await c.query(`INSERT INTO zone_audit(zone_id,action,actor,after) VALUES ($1,'create',$2,$3)`, [zid, req.user.sub, o])
      emit(`location:${id}`, EV.zones, { locationId: id })
      return { id: zid }
    })
  })

  app.get('/v1/zones/:id/audit', async req => q(`SELECT * FROM zone_audit WHERE zone_id=$1 ORDER BY at DESC`, [(req.params as any).id]))

  // ── Authority nodes ──
  app.get('/v1/authorities', async () => q(`SELECT id, name, kind, ST_Y(location) lat, ST_X(location) lon, phone, webhook_url IS NOT NULL AS has_webhook, ack_sla_sec FROM authorities ORDER BY name`))
  app.post('/v1/authorities', async req => {
    const a = z.object({ name: z.string(), kind: z.enum(['police_station', 'control_room', 'lifeguard', 'district_admin', 'campus_security']), lat: z.number(), lon: z.number(),
      phone: z.string().optional(), sms: z.string().optional(), webhookUrl: z.string().url().optional(), webhookSecret: z.string().optional(), escalateTo: z.string().uuid().optional(), ackSlaSec: z.number().default(300) }).parse(req.body)
    const [r] = await q(`INSERT INTO authorities(name,kind,location,phone,sms,webhook_url,webhook_secret,escalate_to,ack_sla_sec) VALUES ($1,$2,ST_SetSRID(ST_Point($3,$4),4326),$5,$6,$7,$8,$9,$10) RETURNING id`,
      [a.name, a.kind, a.lon, a.lat, a.phone ?? null, a.sms ?? null, a.webhookUrl ?? null, a.webhookSecret ?? null, a.escalateTo ?? null, a.ackSlaSec])
    return r
  })

  /** Super-admin creates/updates a staff login (e.g. an authority operator). Phone is the login. */
  app.post('/v1/admin/users', { onRequest: superAdmin }, async req => {
    const b = z.object({ phone: z.string().regex(/^\+\d{10,15}$/), name: z.string().optional(), role: z.enum(['user', 'site_admin', 'authority', 'super_admin']), authorityId: z.string().uuid().optional() }).parse(req.body)
    if (b.role === 'authority' && !b.authorityId) throw Object.assign(new Error('authorityId required for role authority'), { statusCode: 400 })
    const [u] = await q(`INSERT INTO users(phone,name,role,authority_id) VALUES ($1,$2,$3,$4)
      ON CONFLICT (phone) DO UPDATE SET role=EXCLUDED.role, authority_id=EXCLUDED.authority_id, name=COALESCE(EXCLUDED.name, users.name) RETURNING id, phone, role, authority_id`,
      [b.phone, b.name ?? null, b.role, b.authorityId ?? null])
    return u
  })
}
