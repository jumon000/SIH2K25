import type { Conditions, OfficialAlert } from '@bhraman/engine'
import { q } from '../db.js'

const WMO: Record<number, string> = { 0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 80: 'Rain showers', 81: 'Rain showers', 82: 'Violent showers', 95: 'Thunderstorm' }

/** Conditions for a location at an instant: hourly row written by the worker + official alerts covering it. */
export async function conditionsAt(locationId: string, at: Date): Promise<Conditions> {
  const [r] = await q(`SELECT * FROM conditions_hourly WHERE location_id=$1 AND hour <= $2 ORDER BY hour DESC LIMIT 1`, [locationId, at])
  const alerts = await q(`SELECT a.source, a.kind, a.severity, a.valid_to FROM official_alerts a JOIN locations l ON l.id=$1
      WHERE ST_Intersects(a.area, l.center) AND (a.valid_to IS NULL OR a.valid_to > $2)`, [locationId, at])
  if (!r) return { hour_precip: 0, day_precip: 0, gust: 0, temp: 25, sunset: '18:00', alerts: [] }
  return {
    hour_precip: r.precip_mm ?? 0, day_precip: r.day_precip_mm ?? 0, gust: r.gust_kmh ?? 0, temp: r.temp_c ?? 25,
    sunset: String(r.sunset ?? '18:00').slice(0, 5), code: r.weather_code, sky: WMO[r.weather_code] ?? undefined,
    wave: r.wave_m ?? undefined, wave_max: r.wave_max_m ?? undefined, tide: r.tide_m ?? undefined,
    alerts: alerts.map((a: any): OfficialAlert => ({ source: a.source, kind: a.kind, severity: a.severity, validTo: a.valid_to?.toISOString?.() ?? '' })),
  }
}

export const localHHMM = (at: Date, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(at)
