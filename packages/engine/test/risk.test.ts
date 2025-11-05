import { describe, it, expect } from 'vitest'
import { levelFor, nightPoints, weatherPoints } from '../src/index.js'

const C = { hour_precip: 0, day_precip: 0, gust: 10, temp: 28, sunset: '18:10' }

describe('levels', () => {
  it('bands scores', () => {
    expect([0, 2, 3, 4, 5, 6, 7, 12].map(levelFor)).toEqual(['SAFE', 'SAFE', 'ADVISORY', 'ADVISORY', 'WARNING', 'WARNING', 'CRITICAL', 'CRITICAL'])
  })
})
describe('night', () => {
  it('day / after sunset / late night', () => {
    expect(nightPoints('12:00', '18:10')).toBe(0)
    expect(nightPoints('18:30', '18:10')).toBe(1)
    expect(nightPoints('22:05', '18:10')).toBe(2)
    expect(nightPoints('03:00', '18:10')).toBe(2)
  })
})
describe('weather', () => {
  it('rain tiers', () => {
    expect(weatherPoints({ ...C, day_precip: 6 }, false).points).toBe(1)
    expect(weatherPoints({ ...C, day_precip: 60 }, false).points).toBe(2)
    expect(weatherPoints({ ...C, hour_precip: 11 }, false).points).toBe(2)
  })
  it('sea state only counts in marine zones', () => {
    expect(weatherPoints({ ...C, wave: 2.6 }, false).points).toBe(0)
    expect(weatherPoints({ ...C, wave: 2.6 }, true).points).toBe(2)
    expect(weatherPoints({ ...C, wave: 1.9 }, true).points).toBe(1)
  })
  it('caps at 3', () => {
    expect(weatherPoints({ ...C, day_precip: 80, gust: 70, wave: 3 }, true).points).toBe(3)
  })
})
