import { z } from 'zod'
import { hotspotZone } from '@bhraman/engine'
import { EV } from '@bhraman/shared'
import { env, q, asActor, io } from '../env.js'

/** What the LLM must return for one headline. */
const Extract = z.object({
  relevant: z.boolean(),                       // a safety hazard for visitors at this location?
  hazard: z.enum(['drowning', 'rip_current', 'landslide', 'accident', 'crime', 'crowd', 'flood', 'wildlife', 'other']).optional(),
  place: z.string().optional(),                // most specific place named (beach, road, trail…)
  severity: z.number().int().min(1).max(3).optional(),
  radius_m: z.number().min(50).max(2000).optional(),
  hours: z.number().min(6).max(336).optional(), // how long the hotspot should stay
  confidence: z.number().min(0).max(1),
})

const SYSTEM = `You classify Indian news headlines for a tourist-safety app.
Return ONLY JSON matching: {"relevant":bool,"hazard":string,"place":string,"severity":1|2|3,"radius_m":number,"hours":number,"confidence":0..1}.
relevant=true only if the item reports a recent physical-safety hazard for visitors (drowning, rip current, landslide, road accident blackspot, crime against tourists, stampede).
Opinion pieces, politics, ads, and incidents far from the named location are relevant=false.
Use the most specific place name present (e.g. "Lighthouse Beach, Kovalam"). Keep radius small for point incidents (150–300 m).`

async function llm(locationName: string, title: string) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.LLM_API_KEY!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: env.LLM_MODEL, max_tokens: 300, system: SYSTEM, messages: [{ role: 'user', content: `Location: ${locationName}\nHeadline: ${title}` }] }),
  })
  const j = await r.json() as any
  const text = j.content?.[0]?.text ?? '{}'
  return Extract.parse(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)))
}

async function geocode(place: string, near: { lat: number; lon: number }) {
  if (!env.GOOGLE_MAPS_API_KEY) return near
  const j = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(place)}&bounds=${near.lat - .2},${near.lon - .2}|${near.lat + .2},${near.lon + .2}&region=in&key=${env.GOOGLE_MAPS_API_KEY}`).then(r => r.json()) as any
  const g = j.results?.[0]?.geometry?.location
  return g ? { lat: g.lat, lon: g.lng } : near
}

/**
 * For each new news item: LLM extracts hazard + place → geocode → temporary AI hotspot zone.
 * Confidence ≥ NEWS_AUTO_APPLY_CONFIDENCE auto-applies (risk capped at 2, expires); lower goes to the admin review list.
 */
export async function newsAgentJob() {
  if (!env.LLM_API_KEY) return 'LLM_API_KEY not set'
  const items = await q(`SELECT n.*, l.id AS loc, l.name AS loc_name, ST_Y(l.center) lat, ST_X(l.center) lon FROM news_items n
      JOIN locations l ON n.source LIKE '%:' || l.id WHERE n.status='new' ORDER BY n.published_at DESC NULLS LAST LIMIT 40`)
  for (const it of items) {
    try {
      const x = await llm(it.loc_name, it.title)
      if (!x.relevant || !x.hazard) { await q(`UPDATE news_items SET status='ignored', extracted=$2 WHERE id=$1`, [it.id, x]); continue }
      const at = await geocode(`${x.place ?? it.loc_name}`, { lat: it.lat, lon: it.lon })
      const zone = hotspotZone({ id: it.id.slice(0, 12), locationId: it.loc, lat: at.lat, lon: at.lon, radiusM: x.radius_m ?? 200,
        risk: Math.min(2, x.severity ?? 1), title: `${x.hazard} reported – ${x.place ?? it.loc_name}`, source: `news:${it.url}`, hours: x.hours ?? 72, at: new Date().toISOString() })
      const auto = x.confidence >= env.NEWS_AUTO_APPLY_CONFIDENCE
      await asActor('ai', async c => {
        await c.query(`INSERT INTO zones(id,location_id,layer,kind,name,base_risk,geom,valid_from,valid_to,reason,source)
          VALUES ($1,$2,'ai','custom',$3,$4,ST_SetSRID(ST_GeomFromGeoJSON($5),4326),$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
          [zone.id, it.loc, zone.name, auto ? zone.baseRisk : 0, JSON.stringify(zone.geom), zone.validFrom, zone.validTo, zone.reason, zone.source])
        await c.query(`UPDATE news_items SET status=$2, extracted=$3, zone_id=$4 WHERE id=$1`, [it.id, auto ? 'advisory' : 'new', x, zone.id])
      })
      io.to(`location:${it.loc}`).emit(EV.zones, { locationId: it.loc })
    } catch (e) { console.warn('news agent', it.id, (e as Error).message) }
  }
  return items.length
}
