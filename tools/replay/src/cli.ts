/**
 * bhraman-replay
 *   report               run all 70 cases through the engine → docs/test-results.{json,md}
 *   live --api <url>     stream each case's synthetic GPS track to a running API (end-to-end: queue, sockets, escalation)
 *   one <ID>             print one case's evaluation
 */
import fs from 'node:fs'
import path from 'node:path'
import { runCase, type ReplayCase } from '@bhraman/engine'

const root = path.resolve(import.meta.dirname, '../../..')
const cases: ReplayCase[] = JSON.parse(fs.readFileSync(path.join(root, 'packages/engine/test/fixtures/replay-cases.json'), 'utf8'))
const [cmd = 'report', ...rest] = process.argv.slice(2)

if (cmd === 'report') {
  const results = cases.map(c => ({ case: c, result: runCase(c) }))
  fs.writeFileSync(path.join(root, 'docs/test-results.json'), JSON.stringify(results, null, 1))
  const row = ({ case: c, result: r }: typeof results[number]) =>
    `| ${c.id} | ${c.loc} | ${c.date} ${c.time} | ${r.expected} | ${r.actual} | ${r.evaluation.score} | ${r.pass ? '✅' : '❌'} |`
  const md = ['| ID | Location | When | Expected | Engine | Score | |', '|---|---|---|---|---|---|---|', ...results.map(row)].join('\n')
  fs.writeFileSync(path.join(root, 'docs/test-results.md'), md + '\n')
  const pass = results.filter(r => r.result.pass).length
  console.log(`${pass}/${results.length} passed → docs/test-results.{json,md}`)
  process.exit(pass === results.length ? 0 : 1)
}

if (cmd === 'one') {
  const c = cases.find(x => x.id === rest[0]); if (!c) throw new Error('unknown id')
  console.dir(runCase(c), { depth: 5 })
}

if (cmd === 'live') {
  const api = rest[rest.indexOf('--api') + 1] ?? 'http://localhost:8080'
  const token = process.env.BHRAMAN_REPLAY_TOKEN ?? ''
  for (const c of cases) {
    const r = await fetch(`${api}/v1/replay/${c.id}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(c) })
    console.log(c.id, r.status, (await r.json() as any).level ?? '')
  }
}
