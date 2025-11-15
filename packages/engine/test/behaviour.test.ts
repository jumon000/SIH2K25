import { describe, it, expect } from 'vitest'
import { Track, clean, stationaryMinutes, behaviourSignals } from '../src/index.js'

const t0 = Date.parse('2026-01-10T10:00:00+05:30')
describe('cleaning', () => {
  it('drops duplicates and impossible jumps', () => {
    const tr = new Track('u', t0, 19.79, 85.82).walk(0, 5).duplicateLast(3).teleport(26.14, 91.73).teleport(19.7905, 85.82)
    const r = clean(tr.pings())
    expect(r.duplicates).toBe(3)
    expect(r.spoofed).toHaveLength(1)
  })
})
describe('detectors', () => {
  it('stationary minutes', () => {
    const tr = new Track('u', t0, 19.79, 85.82).walk(0, 5).stay(20)
    expect(stationaryMinutes(tr.pings())).toBeGreaterThanOrEqual(19)
  })
  it('speed anomaly fires off itinerary', () => {
    const tr = new Track('u', t0, 19.79, 85.82).walk(0, 12).drive(90, 55, 3)
    const s = behaviourSignals({ pings: tr.pings(), now: tr.now, ctx: { userId: 'u' } })
    expect(s.map(x => x.key)).toContain('speed_anomaly')
  })
  it('check-in missed after 10 min grace', () => {
    const tr = new Track('u', t0, 19.79, 85.82).stay(5)
    const s = behaviourSignals({ pings: tr.pings(), now: tr.now, ctx: { userId: 'u', checkinDeadline: tr.now - 11 * 60_000 } })
    expect(s.find(x => x.key === 'checkin_missed')?.points).toBe(5)
  })
})
