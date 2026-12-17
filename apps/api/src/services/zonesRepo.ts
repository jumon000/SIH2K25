import type { Zone } from '@bhraman/engine'
import { q } from '../db.js'

const COLS = `id, location_id, layer, kind, name, base_risk, ST_AsGeoJSON(geom)::json AS geom, marine, inside_means_safe,
  parent_id, buffer_m, risk_delta, no_entry, locked, valid_from, valid_to, reason, source`

export const rowToZone = (r: any): Zone => ({
  id: r.id, locationId: r.location_id, layer: r.layer, kind: r.kind, name: r.name, baseRisk: r.base_risk, geom: r.geom,
  marine: r.marine, insideMeansSafe: r.inside_means_safe, parentId: r.parent_id ?? undefined, bufferM: r.buffer_m ?? undefined,
  riskDelta: r.risk_delta ?? undefined, noEntry: r.no_entry, locked: r.locked, reason: r.reason ?? undefined, source: r.source ?? undefined,
  validFrom: r.valid_from?.toISOString?.(), validTo: r.valid_to?.toISOString?.(),
})

/** All layers for a location that could be active at `at` (engine decides the final merge). */
export async function zonesFor(locationId: string, at = new Date()) {
  const rows = await q(`SELECT ${COLS} FROM zones WHERE location_id=$1 AND (valid_to IS NULL OR valid_to > $2) AND (valid_from IS NULL OR valid_from <= $2)`, [locationId, at])
  return rows.map(rowToZone)
}

/** Locations whose base zones are near a point (cheap prefilter before the engine runs). */
export async function locationsNear(lon: number, lat: number, meters = 3000) {
  return q<{ id: string; tz: string; name: string }>(`SELECT DISTINCT l.id, l.tz, l.name FROM locations l JOIN zones z ON z.location_id=l.id
     WHERE l.live AND ST_DWithin(z.geom::geography, ST_SetSRID(ST_Point($1,$2),4326)::geography, $3)`, [lon, lat, meters])
}
