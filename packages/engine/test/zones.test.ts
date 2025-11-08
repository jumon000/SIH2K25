import { describe, it, expect } from 'vitest'
import * as turf from '@turf/turf'
import { effectiveZones, governingZone, adjustmentsFor, type Zone } from '../src/index.js'

const circle = (r: number) => turf.circle([76.9786, 8.3832], r / 1000, { units: 'kilometers' }).geometry
const base: Zone = { id: 'b', locationId: 'k', layer: 'base', kind: 'no_swim', name: 'No-swim', baseRisk: 3, geom: circle(50), marine: true }
const T = Date.parse('2025-10-14T14:00:00Z')
const P60 = turf.destination([76.9786, 8.3832], 0.06, 90, { units: 'kilometers' }).geometry.coordinates

describe('layering', () => {
  it('base always applies', () => {
    const [z] = effectiveZones([base], T)
    expect(z.risk).toBe(3)
  })
  it('AI can expand and raise but never lower or shrink', () => {
    const ai: Zone[] = [
      { ...base, id: 'a1', layer: 'ai', parentId: 'b', bufferM: 25, baseRisk: 0, riskDelta: 1 },
      { ...base, id: 'a2', layer: 'ai', parentId: 'b', bufferM: -40, baseRisk: 0, riskDelta: -3 },
    ]
    const [z] = effectiveZones([base, ...ai], T)
    expect(z.risk).toBe(4)
    expect(governingZone([z], P60[0], P60[1])?.id).toBe('b') // 60 m point now inside (50 + 25)
  })
  it('locked base ignores AI', () => {
    const ai: Zone = { ...base, id: 'a', layer: 'ai', parentId: 'b', bufferM: 25, baseRisk: 0, riskDelta: 2 }
    const [z] = effectiveZones([{ ...base, locked: true }, ai], T)
    expect(z.risk).toBe(3)
    expect(governingZone([z], P60[0], P60[1])).toBeUndefined()
  })
  it('admin override closes zone and wins', () => {
    const o: Zone = { ...base, id: 'o', layer: 'override', parentId: 'b', baseRisk: 0, noEntry: true, reason: 'Storm tonight' }
    const [z] = effectiveZones([base, o], T)
    expect(z.noEntry).toBe(true)
    expect(z.risk).toBeGreaterThanOrEqual(5)
  })
  it('override cannot take a zone below its base', () => {
    const o: Zone = { ...base, id: 'o', layer: 'override', parentId: 'b', baseRisk: 0, riskDelta: -10 }
    expect(effectiveZones([base, o], T)[0].risk).toBe(3)
  })
  it('expired adjustments drop out', () => {
    const ai: Zone = { ...base, id: 'a', layer: 'ai', parentId: 'b', baseRisk: 0, riskDelta: 2, validTo: '2025-10-14T13:00:00Z' }
    expect(effectiveZones([base, ai], T)[0].risk).toBe(3)
  })
  it('rules: high waves push marine zones inland', () => {
    const adj = adjustmentsFor([base], { hour_precip: 0, day_precip: 0, gust: 10, temp: 28, sunset: '18:10', wave: 2.6 }, '15:00', new Date(T).toISOString())
    expect(adj[0].bufferM).toBe(50)
  })
})
