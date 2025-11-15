import * as turf from '@turf/turf'
import type { Ping, Signal, UserContext } from './types.js'
import type { EffectiveZone } from './zones.js'
import { contains, WATER_KINDS } from './zones.js'

const MIN = 60_000
export const dist = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  turf.distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' })
const kmh = (a: Ping, b: Ping) => (dist(a, b) / 1000) / Math.max((b.t - a.t) / 3_600_000, 1e-9)

export interface CleanResult { pings: Ping[]; duplicates: number; spoofed: Ping[] }

/** Sort, dedupe, and drop physically impossible jumps (> 300 km/h over > 5 km). */
export function clean(raw: Ping[]): CleanResult {
  const seen = new Set<string>()
  const sorted = [...raw].sort((a, b) => a.t - b.t)
  const pings: Ping[] = []
  const spoofed: Ping[] = []
  let duplicates = 0
  for (const p of sorted) {
    const key = `${p.t}:${p.lat.toFixed(6)}:${p.lon.toFixed(6)}`
    if (seen.has(key)) { duplicates++; continue }
    seen.add(key)
    const prev = pings[pings.length - 1]
    if (prev && dist(prev, p) > 5000 && kmh(prev, p) > 300) { spoofed.push(p); continue }
    pings.push(p)
  }
  return { pings, duplicates, spoofed }
}

/** Minutes the user has stayed within `radiusM` of their latest fix. */
export function stationaryMinutes(pings: Ping[], radiusM = 25): number {
  if (pings.length < 2) return 0
  const last = pings[pings.length - 1]
  let start = last.t
  for (let i = pings.length - 2; i >= 0; i--) {
    if (dist(pings[i], last) > radiusM) break
    start = pings[i].t
  }
  return (last.t - start) / MIN
}

function avgSpeed(pings: Ping[], from: number, to: number) {
  const w = pings.filter(p => p.t >= from && p.t <= to)
  if (w.length < 2) return 0
  let d = 0
  for (let i = 1; i < w.length; i++) d += dist(w[i - 1], w[i])
  return (d / 1000) / ((w[w.length - 1].t - w[0].t) / 3_600_000)
}

export interface BehaviourInput {
  pings: Ping[]                       // cleaned
  now: number
  ctx: UserContext
  zone?: EffectiveZone                // governing zone at last fix
  crowdNearby?: number                // other users within 200 m
  isChild?: boolean
  group?: { userId: string; lat: number; lon: number }[]   // latest fixes of group members
}

/** Behaviour signals → points. Each detector is independent and explainable. */
export function behaviourSignals(i: BehaviourInput): Signal[] {
  const s: Signal[] = []
  const last = i.pings[i.pings.length - 1]
  if (!last) return s
  const risky = !!i.zone && (i.zone.risk >= 2 || WATER_KINDS.includes(i.zone.kind) || i.zone.kind === 'cliff' || i.zone.kind === 'trail')

  if (last.sos) s.push({ key: 'sos', points: 10, label: 'SOS pressed' })

  // check-in timer
  if (i.ctx.checkinDeadline && !i.ctx.checkedIn && i.now > i.ctx.checkinDeadline + 10 * MIN)
    s.push({ key: 'checkin_missed', points: 5, label: 'Check-in missed' })

  // GPS silence while last seen in a water/cliff zone
  const silentMin = (i.now - last.t) / MIN
  if (silentMin >= 5 && risky) s.push({ key: 'gps_lost', points: 3, label: `Signal lost ${Math.round(silentMin)} min` })

  // inactivity in a risky zone
  const still = stationaryMinutes(i.pings)
  if (risky && still >= 25) s.push({ key: 'inactive', points: 3, label: `Still ${Math.round(still)} min` })
  else if (risky && still >= 15) s.push({ key: 'inactive', points: 2, label: `Still ${Math.round(still)} min` })

  // sudden vehicle speed off itinerary (possible abduction)
  const recent = avgSpeed(i.pings, i.now - 3 * MIN, i.now)
  const before = avgSpeed(i.pings, i.now - 15 * MIN, i.now - 4 * MIN)
  const onCorridor = i.ctx.itinerary ? turf.booleanPointInPolygon(turf.point([last.lon, last.lat]), i.ctx.itinerary.corridor) : false
  if (recent > 25 && before < 8 && !(onCorridor && i.ctx.itinerary?.mode === 'vehicle'))
    s.push({ key: 'speed_anomaly', points: 6, label: `Walking → ${Math.round(recent)} km/h off itinerary` })
  if (onCorridor) s.push({ key: 'itinerary', points: -1, label: 'On registered itinerary' })
  if (i.zone?.insideMeansSafe && !i.ctx.itinerary) s.push({ key: 'off_boundary', points: 1, label: 'Outside safe boundary, no itinerary' })

  // looping / lost: path length ≫ displacement over 30 min
  const w = i.pings.filter(p => p.t >= i.now - 30 * MIN)
  if (w.length > 6) {
    let path = 0
    for (let k = 1; k < w.length; k++) path += dist(w[k - 1], w[k])
    const disp = dist(w[0], w[w.length - 1])
    if (path > 600 && disp < path / 6) s.push({ key: 'looping', points: 2, label: 'Walking in circles' })
  }

  // battery
  if ((last.battery ?? 100) <= 10 && (risky || (i.zone?.risk ?? 0) >= 1)) s.push({ key: 'low_battery', points: 1, label: `Battery ${last.battery}%` })

  // group separation
  if (i.group && i.group.length > 1) {
    const others = i.group.filter(g => g.userId !== i.ctx.userId)
    const c = turf.center(turf.featureCollection(others.map(g => turf.point([g.lon, g.lat]))))
    const [clon, clat] = c.geometry.coordinates
    if (dist(last, { lat: clat, lon: clon }) > 250) s.push({ key: 'separated', points: i.isChild ? 4 : 2, label: i.isChild ? 'Child separated from guardian' : 'Separated from group' })
  }

  // voice check outcome
  if (i.ctx.voiceCheck === 'unanswered') s.push({ key: 'voice_unanswered', points: 3, label: 'Check-call unanswered' })

  // crowd context
  if (i.crowdNearby !== undefined) {
    if (i.crowdNearby >= 30) s.push({ key: 'crowd_dense', points: -1, label: 'Busy area' })
    else if (i.crowdNearby <= 2 && risky) s.push({ key: 'crowd_sparse', points: 1, label: 'Isolated' })
  }
  return s
}

/** Crowd surge: many users near one point all moving outward fast at once. Returns members flagged. */
export function crowdSurge(tracks: Ping[][], centre: { lat: number; lon: number }, now: number): { surge: boolean; moving: number; total: number } {
  let moving = 0, total = 0
  for (const tr of tracks) {
    const a = tr.filter(p => p.t >= now - 2 * MIN)
    if (a.length < 2) continue
    total++
    const first = a[0], last = a[a.length - 1]
    const outward = dist(last, centre) - dist(first, centre)
    const speed = kmh(first, last)
    if (outward > 40 && speed > 8) moving++
  }
  return { surge: total >= 20 && moving / total >= 0.6, moving, total }
}

export const insideWater = (z: EffectiveZone | undefined, p: Ping) => !!z && WATER_KINDS.includes(z.kind) && contains(z, p.lon, p.lat)
