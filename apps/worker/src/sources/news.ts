import { createHash } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'
import { q } from '../env.js'

const parser = new XMLParser()
const HAZARDS = 'drowned OR drowning OR "washed away" OR accident OR landslide OR robbery OR molested OR stampede OR missing'

/** Google News RSS + GDELT DOC API, one query per live location. New items land in news_items for the agent. */
export async function ingestNews() {
  const locs = await q<{ id: string; name: string; state: string }>(`SELECT id, name, state FROM locations WHERE live`)
  let n = 0
  for (const l of locs) {
    const query = `"${l.name}" (${HAZARDS})`
    const g = parser.parse(await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query + ' when:7d')}&hl=en-IN&gl=IN&ceid=IN:en`).then(r => r.text()))
    const gd = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${l.name}" (drowning OR landslide OR accident)`)}&mode=artlist&format=json&timespan=7d&maxrecords=50`)
      .then(r => r.json()).catch(() => ({ articles: [] })) as any
    const items = [
      ...[g?.rss?.channel?.item ?? []].flat().map((i: any) => ({ url: i.link, title: i.title, at: i.pubDate, source: 'google-news' })),
      ...(gd.articles ?? []).map((a: any) => ({ url: a.url, title: a.title, at: a.seendate, source: 'gdelt' })),
    ]
    for (const it of items) {
      const id = createHash('sha1').update(it.url).digest('hex')
      const r = await q(`INSERT INTO news_items(id,url,title,published_at,source) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [id, it.url, it.title, it.at ? new Date(it.at) : null, `${it.source}:${l.id}`])
      n += r.length
    }
  }
  return n
}
