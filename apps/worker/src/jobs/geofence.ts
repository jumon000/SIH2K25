import { adjustmentsFor, type Zone } from '@bhraman/engine'
import { EV } from '@bhraman/shared'
import { q, asActor, io } from '../env.js'

/**
 * Every 15 min per live location: conditions now → rule adjustments on top of base zones.
 * Replaces the previous rule-made rows (source='rules'); never touches base or override rows (DB trigger enforces).
 */
export async function geofenceJob() {
  const locs = await q(`SELECT id, tz FROM locations WHERE live`)
  for (const l of locs) {
    const base: Zone[] = (await q(`SELECT id, location_id, layer, kind, name, base_risk, ST_AsGeoJSON(geom)::json geom, marine, locked FROM zones WHERE location_id=$1 AND layer='base'`, [l.id]))
      .map((r: any) => ({ id: r.id, locationId: r.location_id, layer: 'base', kind: r.kind, name: r.name, baseRisk: r.base_risk, geom: r.geom, marine: r.marine, locked: r.locked }))
    const [c] = await q(`SELECT * FROM conditions_hourly WHERE location_id=$1 AND hour <= now() ORDER BY hour DESC LIMIT 1`, [l.id])
    if (!c) continue
    const alerts = await q(`SELECT a.source, a.kind, a.severity, a.valid_to FROM official_alerts a JOIN locations x ON x.id=$1 WHERE ST_Intersects(a.area, x.center) AND (a.valid_to IS NULL OR a.valid_to > now())`, [l.id])
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: l.tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
    const adj = adjustmentsFor(base, {
      hour_precip: c.precip_mm ?? 0, day_precip: c.day_precip_mm ?? 0, gust: c.gust_kmh ?? 0, temp: c.temp_c ?? 25, sunset: String(c.sunset).slice(0, 5),
      code: c.weather_code, wave: c.wave_m ?? undefined, wave_max: c.wave_max_m ?? undefined,
      alerts: alerts.map((a: any) => ({ source: a.source, kind: a.kind, severity: a.severity, validTo: a.valid_to })),
    }, local, new Date().toISOString(), 1)
    await asActor('ai', async cx => {
      await cx.query(`DELETE FROM zones WHERE location_id=$1 AND layer='ai' AND source='rules'`, [l.id])
      for (const z of adj)
        await cx.query(`INSERT INTO zones(id,location_id,layer,kind,name,base_risk,geom,parent_id,buffer_m,risk_delta,valid_from,valid_to,reason,source)
          VALUES ($1,$2,'ai',$3,$4,0,ST_SetSRID(ST_GeomFromGeoJSON($5),4326),$6,$7,$8,$9,$10,$11,'rules')`,
          [z.id, l.id, z.kind, z.name, JSON.stringify(z.geom), z.parentId, z.bufferM ?? null, z.riskDelta ?? null, z.validFrom, z.validTo, z.reason])
    })
    io.to(`location:${l.id}`).emit(EV.zones, { locationId: l.id, adjustments: adj.length })
  }
  return locs.length
}
