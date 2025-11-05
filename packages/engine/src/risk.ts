import type { Conditions, Level } from './types.js'

export const LEVEL_BANDS: [number, Level][] = [[2, 'SAFE'], [4, 'ADVISORY'], [6, 'WARNING'], [Infinity, 'CRITICAL']]

export function levelFor(score: number): Level {
  for (const [max, lvl] of LEVEL_BANDS) if (score <= max) return lvl
  return 'CRITICAL'
}

export const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

/** 0 = day, 1 = after sunset, 2 = late night (22:00–05:00). */
export function nightPoints(localTime: string, sunset: string): number {
  const t = minutes(localTime)
  if (t >= 22 * 60 || t < 5 * 60) return 2
  return t >= minutes(sunset) ? 1 : 0
}

/** Weather + sea contribution, capped at 3. Sea state only counts inside marine zones. */
export function weatherPoints(c: Conditions, marineZone: boolean): { points: number; reasons: string[] } {
  let p = 0
  const reasons: string[] = []
  if (c.day_precip >= 50 || c.hour_precip >= 10) { p += 2; reasons.push('Heavy rain') }
  else if (c.day_precip >= 5 || c.hour_precip >= 1) { p += 1; reasons.push('Rain') }
  if (c.gust >= 50) { p += 1; reasons.push('Strong gusts') }
  if (marineZone && c.wave !== undefined) {
    if (c.wave >= 2.5) { p += 2; reasons.push('High waves') }
    else if (c.wave >= 1.8) { p += 1; reasons.push('Rough sea') }
  }
  for (const a of c.alerts ?? []) {
    if (a.severity >= 2 && !reasons.includes('Official alert')) { p += 1; reasons.push('Official alert') }
  }
  return { points: Math.min(p, 3), reasons }
}

export const nightLabel = (n: number) => (n === 2 ? 'Late night' : n === 1 ? 'After sunset' : null)
