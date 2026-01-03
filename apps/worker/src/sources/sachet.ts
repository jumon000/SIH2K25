import { XMLParser } from 'fast-xml-parser'
import { q } from '../env.js'

const FEED = 'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml'
const parser = new XMLParser({ ignoreAttributes: false })

const kindOf = (t: string) => /wave|swell|sea/i.test(t) ? 'high_wave' : /rip/i.test(t) ? 'rip_current' : /landslide/i.test(t) ? 'landslide'
  : /cyclone/i.test(t) ? 'cyclone' : /flood/i.test(t) ? 'flood' : /rain|thunder/i.test(t) ? 'heavy_rain' : /heat/i.test(t) ? 'heat' : 'other'
const sev = (t: string) => /red|extreme|severe/i.test(t) ? 3 : /orange|moderate/i.test(t) ? 2 : 1

/**
 * NDMA SACHET Common Alerting Protocol feed (IMD, INCOIS, state disaster authorities).
 * Each item links a CAP XML with polygon/circle areas; those become official_alerts that the engine reads.
 */
export async function ingestSachet() {
  const rss = parser.parse(await fetch(FEED, { signal: AbortSignal.timeout(15000) }).then(r => r.text()))
  const items = [rss?.rss?.channel?.item ?? []].flat()
  let n = 0
  for (const it of items.slice(0, 200)) {
    const capUrl = it.link as string
    const cap = parser.parse(await fetch(capUrl, { signal: AbortSignal.timeout(15000) }).then(r => r.text()).catch(() => ''))?.alert
    if (!cap) continue
    const info = [cap.info].flat()[0] ?? {}
    const area = [info.area].flat()[0] ?? {}
    const poly = typeof area.polygon === 'string' ? area.polygon : undefined
    const wkt = poly ? `POLYGON((${poly.trim().split(/\s+/).map((p: string) => p.split(',').reverse().join(' ')).join(',')}))` : null
    const text = `${info.event ?? ''} ${info.headline ?? ''} ${info.severity ?? ''}`
    await q(`INSERT INTO official_alerts(id,source,kind,severity,area,valid_from,valid_to,headline,raw)
      VALUES ($1,$2,$3,$4, CASE WHEN $5::text IS NULL THEN NULL ELSE ST_GeomFromText($5,4326) END, $6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [cap.identifier, /INCOIS/i.test(cap.sender ?? '') ? 'INCOIS' : /IMD/i.test(cap.sender ?? '') ? 'IMD' : 'NDMA', kindOf(text), sev(text), wkt,
        info.effective ?? null, info.expires ?? null, info.headline ?? info.event ?? null, cap])
    n++
  }
  return n
}
