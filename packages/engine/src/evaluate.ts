import type { Conditions, Evaluation, Ping, UserContext } from './types.js'
import { levelFor, nightLabel, nightPoints, weatherPoints } from './risk.js'
import { governingZone, type EffectiveZone } from './zones.js'
import { behaviourSignals } from './behaviour.js'

export interface EvaluateInput {
  zones: EffectiveZone[]          // effectiveZones(...) at `now`
  pings: Ping[]                   // cleaned, ascending
  ctx: UserContext
  conditions: Conditions
  now: number
  localTime: string               // "HH:MM" in the location's timezone
  crowdNearby?: number
  isChild?: boolean
  group?: { userId: string; lat: number; lon: number }[]
  crowdSurge?: boolean            // from crowdSurge() over all tracks at the location
}

/**
 * score = zone risk + night + weather/sea + behaviour
 *   SAFE 0–2 · ADVISORY 3–4 · WARNING 5–6 · CRITICAL 7+
 */
export function evaluate(i: EvaluateInput): Evaluation {
  const last = i.pings[i.pings.length - 1]
  const zone = last ? governingZone(i.zones, last.lon, last.lat) : undefined
  const base = zone?.risk ?? 0
  const night = nightPoints(i.localTime, i.conditions.sunset)
  const wx = weatherPoints(i.conditions, !!zone?.marine)
  const signals = behaviourSignals({ pings: i.pings, now: i.now, ctx: i.ctx, zone, crowdNearby: i.crowdNearby, isChild: i.isChild, group: i.group })
  if (i.crowdSurge) signals.push({ key: 'crowd_surge', points: 4, label: 'Crowd surge nearby' })
  const behaviour = signals.reduce((a, s) => a + s.points, 0)
  const score = Math.max(0, base + night + wx.points + behaviour)
  const reasons = [nightLabel(night), ...wx.reasons, ...signals.filter(s => s.points > 0).map(s => s.label)].filter(Boolean) as string[]
  if (zone?.noEntry) reasons.unshift('Zone closed by admin')
  return {
    score, level: levelFor(score), reasons, signals,
    components: { base, night, weather: wx.points, behaviour },
    zone: zone ? { id: zone.id, name: zone.name, kind: zone.kind } : undefined,
  }
}
