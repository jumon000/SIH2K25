import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { runCase, type ReplayCase } from '../src/index.js'

const cases: ReplayCase[] = JSON.parse(fs.readFileSync(new URL('./fixtures/replay-cases.json', import.meta.url), 'utf8'))

describe('field tests (20) – real Open-Meteo conditions, to be verified on site', () => {
  it.each(cases.filter(c => c.type === 'field').map(c => [c.id, c] as const))('%s', (_, c) => {
    const r = runCase(c)
    expect(r.actual, r.evaluation.reasons.join(' | ')).toBe(c.expected)
  })
  it('11 alert, 9 no-alert', () => {
    const f = cases.filter(c => c.type === 'field')
    expect(f.filter(c => c.expected !== 'SAFE')).toHaveLength(11)
    expect(f.filter(c => c.expected === 'SAFE')).toHaveLength(9)
  })
})

describe('simulated tests (50) – scripted GPS replay', () => {
  it.each(cases.filter(c => c.type === 'simulated').map(c => [`${c.id} ${c.category}`, c] as const))('%s', (_, c) => {
    const r = runCase(c)
    expect(r.actual, r.evaluation.reasons.join(' | ')).toBe(c.expected)
    if (c.category === 'GPS spoof') expect(r.extra.spoofed).toBeGreaterThan(0)
    if (c.category?.startsWith('Duplicate')) expect(r.extra.duplicates).toBeGreaterThan(0)
    if (c.category === 'False-positive suppression' && r.actual !== 'CRITICAL') expect(r.extra.voiceOutcome).toBe('stop')
    if (c.category === 'Crowd surge') expect(r.extra.surge).toBe(true)
  })
})
