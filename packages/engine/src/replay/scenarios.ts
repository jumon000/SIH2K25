import * as turf from '@turf/turf'
import type { Conditions, Level, Ping, UserContext, Evaluation } from '../types.js'
import { Track } from '../track.js'
import { clean, crowdSurge, type CleanResult } from '../behaviour.js'
import { effectiveZones } from '../zones.js'
import { adjustmentsFor } from '../aiRules.js'
import { evaluate, type EvaluateInput } from '../evaluate.js'
import { locationById } from '../demo/locations.js'
import { afterVoiceCheck } from '../escalation.js'

/** One row of test/fixtures/replay-cases.json (real Open-Meteo conditions for the date + hour). */
export interface ReplayCase {
  id: string; type: 'field' | 'simulated'; site: string; loc: string; lat: number; lon: number
  date: string; time: string; conditions: Conditions; expected: Level; injected?: boolean; category?: string; scenario?: string; user?: string
}

export interface ReplayResult {
  id: string; expected: Level; actual: Level; pass: boolean; evaluation: Evaluation
  extra: { spoofed?: number; duplicates?: number; voiceOutcome?: 'stop' | 'continue'; surge?: boolean }
  aiAdjustments: string[]
}

const MIN = 60_000
const toEpoch = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+05:30`)
/** Start `m` metres away on `fromBearing`, walk to target at `kmh`. */
function approach(user: string, endAt: number, target: { lat: number; lon: number }, fromBearing: number, m: number, kmh = 4.5, tail = 0) {
  const start = turf.destination([target.lon, target.lat], m / 1000, fromBearing, { units: 'kilometers' }).geometry.coordinates
  const min = (m / 1000) / kmh * 60
  const tr = new Track(user, endAt - (min + tail) * MIN, start[1], start[0])
  tr.go((fromBearing + 180) % 360, kmh, min)
  return tr
}

interface Plan { track: Track; ctx?: Partial<UserContext>; crowd?: number; isChild?: boolean; group?: EvaluateInput['group']
  nowOffsetMin?: number; voice?: 'answered_ok' | 'unanswered'; surgeTracks?: Ping[][]; alerts?: Conditions['alerts'] }

function plan(c: ReplayCase, now: number): Plan {
  const P = { lat: c.lat, lon: c.lon }
  const U = c.id
  switch (c.id) {
    // ---------------- FIELD (to be done on site) ----------------
    case 'FT-01': return { track: approach(U, now, P, 300, 600) }
    case 'FT-02': return { track: approach(U, now, P, 90, 150, 4.5, 20).stay(20) }
    case 'FT-03': case 'FT-12': case 'FT-16': case 'FT-20': return { track: approach(U, now, P, 200, 150) }
    case 'FT-04': {
      const centre = { lat: 24.7577, lon: 92.7923 }
      const tr = new Track(U, now - 13 * MIN, centre.lat, centre.lon).walk(120, 10).drive(300, 30, 3)
      const end = turf.destination([centre.lon, centre.lat], 4, 300, { units: 'kilometers' })
      const corridor = turf.buffer(turf.lineString([[centre.lon, centre.lat], end.geometry.coordinates]), 0.4, { units: 'kilometers' })!.geometry
      return { track: tr, ctx: { itinerary: { corridor: corridor as any, mode: 'vehicle' } } }
    }
    case 'FT-05': case 'FT-09': return { track: approach(U, now, P, 90, 120, 4.5, 3).stay(3) }
    case 'FT-06': case 'FT-14': case 'FT-18': return { track: approach(U, now, P, 20, 120, 4.5, 3).stay(3) }
    case 'FT-07': return { track: approach(U, now, P, 0, 200, 4.5, 30).stay(30), ctx: { checkinDeadline: now - 20 * MIN }, crowd: 12 }
    case 'FT-08': case 'FT-11': case 'FT-15': case 'FT-19': return { track: approach(U, now, P, 0, 200), crowd: 45 }
    case 'FT-10': return { track: approach(U, now, P, 90, 120, 4.5, 8).stay(2), nowOffsetMin: 6 }
    case 'FT-13': return { track: approach(U, now, P, 180, 300, 4.5, 20).stay(20), ctx: { checkinDeadline: now - 20 * MIN } }
    case 'FT-17': return { track: approach(U, now, P, 90, 150, 4.5, 5).stay(5), crowd: 1 }
  }
  // ---------------- SIMULATED (scripted replay) ----------------
  const cat = c.category ?? ''
  switch (cat) {
    case 'Abduction / speed anomaly': {
      const tr = approach(U, now - 3 * MIN, P, 0, 400, 4.5, 0)
      tr.drive(120, 55, 3)
      return { track: tr }
    }
    case 'Inactivity near water': case 'Inactivity on cliff trail':
      return { track: approach(U, now, P, 90, 100, 4.5, 25).stay(25), voice: 'unanswered', crowd: 1 }
    case 'Night curfew': return { track: approach(U, now, { lat: 24.7548, lon: 92.7958 }, 330, 300) }
    case 'Flood-prone route': case 'Landslide-prone route': return { track: approach(U, now, P, 270, 400, 4.5) }
    case 'GPS spoof': return { track: approach(U, now - 5000, P, 0, 150).teleport(26.1445, 91.7362).teleport(P.lat, P.lon) }
    case 'Duplicate / out-of-order pings': return { track: approach(U, now, P, 0, 150).duplicateLast(5).shuffleTail(4) }
    case 'Manual SOS': return { track: approach(U, now - 1000, P, 0, 150).sos() }
    case 'False-positive suppression': {
      const still = c.site === 'shillong' ? 25 : 18
      return { track: approach(U, now, P, 90, 100, 4.5, still).stay(still), voice: 'answered_ok' }
    }
    case 'Low battery in risk zone': return { track: approach(U, now, P, 300, 300).battery(c.id === 'ST-49' ? 6 : 8) }
    case 'Normal movement': return { track: approach(U, now, P, 0, 200), crowd: 40 }
    case 'Drift to water + GPS loss': return { track: approach(U, now - 8 * MIN, P, 90, 150, 4.5, 2).stay(2), nowOffsetMin: 8 }
    case 'Dynamic zone activation':
      return { track: approach(U, now, P, 90, 100, 4.5, 10).stay(10), alerts: [{ source: 'INCOIS', kind: 'high_wave', severity: 2, validTo: '2099-01-01' }] }
    case 'Group separation': {
      const tr = approach(U, now, P, 0, 400, 4.5)
      const g = [0, 1, 2].map(k => { const d = turf.destination([P.lon, P.lat], 0.4, 0, { units: 'kilometers' }).geometry.coordinates; return { userId: `${U}-g${k}`, lat: d[1] + k * 0.0001, lon: d[0] } })
      return { track: tr, group: [...g, { userId: U, ...tr.here }], isChild: c.scenario?.startsWith('Child') }
    }
    case 'Missed check-in': return { track: approach(U, now - 6 * MIN, P, 90, 150, 4.5, 15).stay(15), ctx: { checkinDeadline: now - 25 * MIN }, nowOffsetMin: 6 }
    case 'Early-morning swim zone': return { track: approach(U, now, P, 90, 150) }
    case 'Network flapping': {
      const tr = approach(U, now - 10 * MIN, P, 0, 300).walk(180, 10) // buffered pings uploaded late, timestamps intact
      return { track: tr }
    }
    case 'Crowd surge': {
      const tracks: Ping[][] = []
      for (let k = 0; k < 40; k++) {
        const b = (k * 9) % 360
        const st = turf.destination([P.lon, P.lat], 0.03, b, { units: 'kilometers' }).geometry.coordinates
        tracks.push(new Track(`${U}-c${k}`, now - 2 * MIN, st[1], st[0], 10).go(b, 10, 2).pings())
      }
      return { track: approach(U, now, P, 0, 100), surgeTracks: tracks, crowd: 40 }
    }
    case 'After-hours zone': return { track: approach(U, now, P, 20, 120, 4.5, 2).stay(2) }
    case 'Lost / looping': { const tr = approach(U, now - 30 * MIN, P, 0, 100); tr.loop(120, 4, 30); return { track: tr } }
    case 'Fog / low visibility': return { track: approach(U, now, P, 20, 120, 4.5, 3).stay(3) }
    case 'Tide trap': return { track: approach(U, now, P, 90, 120, 4.5, 25).stay(25), crowd: 1 }
    case 'Edge zone + high waves': return { track: approach(U, now, { lat: 18.9445, lon: 72.8222 }, 90, 60, 3, 4).stay(4) }
  }
  throw new Error(`no scenario plan for ${c.id} (${cat})`)
}

export function runCase(c: ReplayCase): ReplayResult {
  const loc = locationById(c.site)
  const t0 = toEpoch(c.date, c.time)
  const p = plan(c, t0)
  const now = (p.track.now) + (p.nowOffsetMin ?? 0) * MIN
  const raw = p.track.pings()
  const cleaned: CleanResult = clean(raw)
  const cond: Conditions = { ...c.conditions, alerts: [...(c.conditions.alerts ?? []), ...(p.alerts ?? [])] }
  const iso = new Date(now).toISOString()
  const localTime = new Date(now + 330 * MIN).toISOString().slice(11, 16)
  const ai = adjustmentsFor(loc.zones, cond, localTime, iso)
  const zones = effectiveZones([...loc.zones, ...ai], now)
  const surge = p.surgeTracks ? crowdSurge(p.surgeTracks, { lat: c.lat, lon: c.lon }, now).surge : undefined
  const ctx: UserContext = { userId: c.id, ...p.ctx, voiceCheck: p.voice }
  const ev = evaluate({ zones, pings: cleaned.pings, ctx, conditions: cond, now, localTime, crowdNearby: p.crowd, isChild: p.isChild, group: p.group, crowdSurge: surge })
  return {
    id: c.id, expected: c.expected, actual: ev.level, pass: ev.level === c.expected, evaluation: ev,
    extra: { spoofed: cleaned.spoofed.length, duplicates: cleaned.duplicates, surge,
      voiceOutcome: p.voice ? afterVoiceCheck(ev.level, p.voice) : undefined },
    aiAdjustments: ai.map(a => a.reason ?? a.name),
  }
}
