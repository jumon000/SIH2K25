import { z } from 'zod'

/** BullMQ queue names shared by API (producer) and worker (consumer). */
export const QUEUES = {
  evaluate: 'evaluate',          // re-score a user after new pings
  escalation: 'escalation',      // one job per ladder step, delayed
  checkin: 'checkin',            // fires at a trip's check-in deadline + grace
  ingest: 'ingest',              // repeatable: weather, marine, official alerts, news
  geofence: 'geofence',          // repeatable: recompute AI adjustments per location
  voice: 'voice',                // place AI check-call
} as const

export const Role = z.enum(['user', 'guardian', 'site_admin', 'authority', 'super_admin'])
export type Role = z.infer<typeof Role>

export const PingIn = z.object({
  t: z.number().int(), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
  acc: z.number().optional(), battery: z.number().min(0).max(100).optional(), sos: z.boolean().optional(),
})
export const PingBatch = z.object({ pings: z.array(PingIn).min(1).max(500) })

export const TripIn = z.object({
  locationId: z.string(), title: z.string().max(120),
  checkinAt: z.string().datetime().optional(),
  route: z.array(z.tuple([z.number(), z.number()])).min(2).optional(),   // [lon,lat][]
  mode: z.enum(['walk', 'vehicle']).default('walk'),
  notify: z.array(z.string().uuid()).max(3).default([]),
})

export const GeoJSONGeom = z.object({ type: z.enum(['Polygon', 'MultiPolygon', 'LineString', 'MultiLineString']), coordinates: z.any() })
export const ZoneKind = z.enum(['deep_sea', 'no_swim', 'waterline', 'rocks', 'cliff', 'trail', 'water_edge', 'landslide_road', 'flood_route', 'campus', 'promenade', 'market', 'boundary', 'custom'])

export const BaseZoneIn = z.object({
  name: z.string().min(2), kind: ZoneKind, baseRisk: z.number().int().min(0).max(6), geom: GeoJSONGeom,
  marine: z.boolean().default(false), insideMeansSafe: z.boolean().default(false), locked: z.boolean().default(false),
})
export const OverrideIn = z.object({
  parentId: z.string().optional(), name: z.string().min(2), kind: ZoneKind.default('custom'), geom: GeoJSONGeom.optional(),
  bufferM: z.number().min(0).max(2000).optional(), riskDelta: z.number().int().min(-6).max(6).optional(), noEntry: z.boolean().default(false),
  validTo: z.string().datetime().optional(), reason: z.string().min(3),
})

export type IncidentStatus = 'open' | 'acknowledged' | 'dispatched' | 'resolved' | 'false_alarm'

/** Socket.IO event names. Rooms: user:<id>, location:<id>, authority:<id>, admin */
export const EV = {
  alert: 'alert',                  // → user: level changed
  incident: 'incident',            // → admin / authority: incident upsert
  incidentStep: 'incident:step',   // → admin / authority: ladder progress
  zones: 'zones',                  // → location room: effective zones changed
  presence: 'presence',            // → admin: anonymised user dots
} as const

/** Canonical JSON (recursively sorted keys) – jsonb reorders keys, so hashes must not depend on key order. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  return `{${Object.keys(v as object).sort().map(k => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(',')}}`
}
/** Payload hashed for each incident event (sha256 of this string). */
export const eventPayload = (prev: string | null, incidentId: string, kind: string, detail: unknown, at: string) =>
  canonical({ prev, incidentId, kind, detail, at })
