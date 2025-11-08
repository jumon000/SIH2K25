import * as turf from '@turf/turf'
import type { Feature, Polygon, MultiPolygon } from 'geojson'
import type { Zone, ZoneKind, ZoneGeom } from './types.js'

/** A zone as it applies at one moment, after base + AI + override layers are merged. */
export interface EffectiveZone {
  id: string
  name: string
  kind: ZoneKind
  risk: number
  geom: ZoneGeom
  marine: boolean
  insideMeansSafe: boolean
  noEntry: boolean
  sources: string[]          // human-readable trail of what shaped this zone
}

const active = (z: Zone, at: number) =>
  (!z.validFrom || Date.parse(z.validFrom) <= at) && (!z.validTo || Date.parse(z.validTo) > at)

const isArea = (g: ZoneGeom) => g.type === 'Polygon' || g.type === 'MultiPolygon'

function grow(geom: ZoneGeom, meters: number): ZoneGeom {
  if (!meters) return geom
  const out = turf.buffer(turf.feature(geom), meters / 1000, { units: 'kilometers' })
  return (out?.geometry ?? geom) as ZoneGeom
}

/**
 * Layer rules
 *  1. base zones always apply; the AI can never delete, shrink or lower them.
 *  2. AI adjustments may expand (bufferM > 0) or raise risk (riskDelta > 0) of an unlocked base zone,
 *     or add their own temporary zones. Negative AI deltas are clamped to 0.
 *  3. overrides (admin) win over both: they can expand, raise, lower down to base, or close (noEntry).
 *     While an override is active on a zone the AI cannot reduce anything on it (it never could) and
 *     its own expansions are kept only if larger than the override's.
 */
export function effectiveZones(zones: Zone[], at: number): EffectiveZone[] {
  const live = zones.filter(z => active(z, at))
  const base = live.filter(z => z.layer === 'base')
  const byParent = (layer: 'ai' | 'override', id: string) => live.filter(z => z.layer === layer && z.parentId === id)
  const out: EffectiveZone[] = []

  for (const b of base) {
    let risk = b.baseRisk
    let buffer = 0
    let noEntry = false
    const sources = [`base: ${b.name}`]
    if (!b.locked) {
      for (const a of byParent('ai', b.id)) {
        const d = Math.max(0, a.riskDelta ?? 0)
        risk += d
        buffer = Math.max(buffer, Math.max(0, a.bufferM ?? 0))
        sources.push(`ai: ${a.reason ?? 'adjustment'}${a.bufferM ? ` (+${a.bufferM} m)` : ''}${d ? ` (+${d})` : ''}`)
      }
    }
    for (const o of byParent('override', b.id)) {
      risk = Math.max(b.baseRisk, risk + (o.riskDelta ?? 0))
      buffer = Math.max(buffer, o.bufferM ?? 0)
      noEntry ||= !!o.noEntry
      sources.push(`override: ${o.reason ?? 'admin edit'}`)
    }
    if (noEntry) risk = Math.max(risk, 5)
    out.push({ id: b.id, name: b.name, kind: b.kind, risk, geom: grow(b.geom, buffer), marine: !!b.marine,
      insideMeansSafe: !!b.insideMeansSafe, noEntry, sources })
  }
  // standalone AI / override zones (news hotspots, storm closures…)
  for (const z of live.filter(z => z.layer !== 'base' && !z.parentId)) {
    out.push({ id: z.id, name: z.name, kind: z.kind, risk: Math.max(0, z.baseRisk + (z.riskDelta ?? 0)), geom: z.geom,
      marine: !!z.marine, insideMeansSafe: false, noEntry: !!z.noEntry, sources: [`${z.layer}: ${z.reason ?? z.name}`] })
  }
  return out
}

/** Does the point fall inside (or within `lineToleranceM` of a line) zone? */
export function contains(z: { geom: ZoneGeom }, lon: number, lat: number, lineToleranceM = 15): boolean {
  const pt = turf.point([lon, lat])
  if (isArea(z.geom)) return turf.booleanPointInPolygon(pt, z.geom as Polygon | MultiPolygon)
  const d = turf.pointToLineDistance(pt, turf.feature(z.geom) as Feature<any>, { units: 'meters' })
  return d <= lineToleranceM
}

/** The zone that governs risk at a point: highest-risk zone containing it, or a boundary the user has left. */
export function governingZone(eff: EffectiveZone[], lon: number, lat: number): EffectiveZone | undefined {
  const hits = eff.filter(z => (z.insideMeansSafe ? !contains(z, lon, lat) : contains(z, lon, lat)))
  return hits.sort((a, b) => b.risk - a.risk)[0]
}

export const MARINE_KINDS: ZoneKind[] = ['deep_sea', 'no_swim', 'waterline', 'rocks']
export const WATER_KINDS: ZoneKind[] = [...MARINE_KINDS, 'water_edge']
