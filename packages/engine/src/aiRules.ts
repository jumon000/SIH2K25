import * as turf from '@turf/turf'
import type { Conditions, Zone } from './types.js'
import { minutes } from './risk.js'

/**
 * Deterministic half of the AI geofence engine: turns conditions into adjustments on top of base zones.
 * The LLM half (worker/src/agents/newsAgent.ts) produces `hotspotZone`s from news; both write layer='ai'.
 * Nothing here can shrink or lower a base zone (enforced again in effectiveZones).
 */
export function adjustmentsFor(base: Zone[], c: Conditions, localTime: string, nowIso: string, horizonH = 3): Zone[] {
  const out: Zone[] = []
  const validTo = new Date(Date.parse(nowIso) + horizonH * 3600_000).toISOString()
  const t = minutes(localTime)
  const afterSunset = t >= minutes(c.sunset) || t < 5 * 60
  const highWaveAlert = c.alerts?.some(a => a.kind === 'high_wave' || a.kind === 'rip_current')
  const heavyRain = c.day_precip >= 30 || c.hour_precip >= 7 || c.alerts?.some(a => a.kind === 'heavy_rain' || a.kind === 'landslide')
  const mk = (b: Zone, p: Partial<Zone>, reason: string): Zone => ({
    id: `ai:${b.id}:${reason.replace(/\W+/g, '-').toLowerCase()}`, locationId: b.locationId, layer: 'ai', kind: b.kind,
    name: `${b.name} · ${reason}`, baseRisk: 0, geom: b.geom, parentId: b.id, validFrom: nowIso, validTo, reason, source: 'rules', ...p,
  })

  for (const b of base) {
    if (b.layer !== 'base' || b.locked) continue
    if (b.marine && ((c.wave ?? 0) >= 1.8 || (c.wave_max ?? 0) >= 2.2 || highWaveAlert)) {
      const big = (c.wave ?? 0) >= 2.5 || highWaveAlert
      out.push(mk(b, { bufferM: big ? 50 : 25 }, `wave ${c.wave?.toFixed(1) ?? '?'} m – push inland`))
    }
    if (b.marine && afterSunset) out.push(mk(b, { bufferM: 15 }, 'after sunset – visibility'))
    if ((b.kind === 'landslide_road' || b.kind === 'flood_route') && heavyRain) out.push(mk(b, { riskDelta: 2 }, 'heavy rain – route hazard active'))
    if ((b.kind === 'cliff' || b.kind === 'trail' || b.kind === 'rocks') && c.day_precip >= 5) out.push(mk(b, { riskDelta: 1, bufferM: 10 }, 'wet & slippery'))
    if ((b.kind === 'cliff' || b.kind === 'trail') && (c.code === 45 || c.code === 48)) out.push(mk(b, { riskDelta: 1 }, 'fog'))
  }
  return out
}

/** A temporary hotspot from a news / incident report, e.g. "drowning at X beach" → 150 m circle for 72 h. */
export function hotspotZone(p: { id: string; locationId: string; lat: number; lon: number; radiusM: number; risk: number; title: string; source: string; hours: number; at: string }): Zone {
  const circle = turf.circle([p.lon, p.lat], p.radiusM / 1000, { units: 'kilometers', steps: 32 })
  return {
    id: `ai:news:${p.id}`, locationId: p.locationId, layer: 'ai', kind: 'custom', name: p.title, baseRisk: p.risk,
    geom: circle.geometry, validFrom: p.at, validTo: new Date(Date.parse(p.at) + p.hours * 3600_000).toISOString(),
    reason: p.title, source: p.source,
  }
}
