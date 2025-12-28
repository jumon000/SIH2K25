import { q } from '../env.js'

/**
 * Pulls the next 48 h of hourly weather (+ sea state for coastal sites) from Open-Meteo and upserts conditions_hourly.
 * The same table is filled from the archive API for historical replay.
 */
export async function ingestOpenMeteo() {
  const locs = await q<{ id: string; lat: number; lon: number; tz: string; coastal: boolean }>(`SELECT id, ST_Y(center) lat, ST_X(center) lon, tz, coastal FROM locations WHERE live`)
  for (const l of locs) {
    const w = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${l.lat}&longitude=${l.lon}&hourly=precipitation,wind_gusts_10m,temperature_2m,weather_code&daily=precipitation_sum,sunset&forecast_days=2&timezone=${encodeURIComponent(l.tz)}`).then(r => r.json()) as any
    const m = l.coastal
      ? await fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=${l.lat}&longitude=${l.lon}&hourly=wave_height,sea_level_height_msl&daily=wave_height_max&forecast_days=2&timezone=${encodeURIComponent(l.tz)}`).then(r => r.json()) as any
      : null
    const dayIdx = (iso: string) => w.daily.time.indexOf(iso.slice(0, 10))
    for (const [k, hour] of (w.hourly.time as string[]).entries()) {
      const d = dayIdx(hour)
      await q(`INSERT INTO conditions_hourly(location_id,hour,precip_mm,day_precip_mm,gust_kmh,temp_c,weather_code,wave_m,wave_max_m,tide_m,sunset)
        VALUES ($1, ($2 || ':00')::timestamp AT TIME ZONE $12, $3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (location_id,hour) DO UPDATE SET precip_mm=EXCLUDED.precip_mm, day_precip_mm=EXCLUDED.day_precip_mm, gust_kmh=EXCLUDED.gust_kmh,
          temp_c=EXCLUDED.temp_c, weather_code=EXCLUDED.weather_code, wave_m=EXCLUDED.wave_m, wave_max_m=EXCLUDED.wave_max_m, tide_m=EXCLUDED.tide_m, sunset=EXCLUDED.sunset`,
        [l.id, hour, w.hourly.precipitation[k], w.daily.precipitation_sum[d], w.hourly.wind_gusts_10m[k], w.hourly.temperature_2m[k], w.hourly.weather_code[k],
          m?.hourly.wave_height[k] ?? null, m?.daily.wave_height_max[d] ?? null, m?.hourly.sea_level_height_msl[k] ?? null, String(w.daily.sunset[d]).slice(11, 16), l.tz])
    }
  }
  return locs.length
}
