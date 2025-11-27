import * as turf from '@turf/turf'
import type { Ping } from './types.js'

/** Deterministic synthetic GPS track builder used by the replay simulator and tests. */
export class Track {
  private out: Ping[] = []
  private t: number
  private lat: number
  private lon: number
  private batt = 80
  private seed = 1
  constructor(private userId: string, startMs: number, lat: number, lon: number, private stepSec = 30) {
    this.t = startMs; this.lat = lat; this.lon = lon
    this.emit()
  }
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 }
  private emit(extra: Partial<Ping> = {}) {
    this.out.push({ userId: this.userId, t: this.t, lat: this.lat, lon: this.lon, acc: 8, battery: this.batt, ...extra })
  }
  private move(bearing: number, meters: number) {
    const d = turf.destination([this.lon, this.lat], meters / 1000, bearing, { units: 'kilometers' })
    ;[this.lon, this.lat] = d.geometry.coordinates
  }
  /** move at speed along bearing for N minutes */
  go(bearing: number, kmh: number, min: number) {
    const steps = Math.max(1, Math.round((min * 60) / this.stepSec))
    const m = (kmh * 1000 / 3600) * this.stepSec
    for (let i = 0; i < steps; i++) { this.t += this.stepSec * 1000; this.move(bearing + (this.rnd() - .5) * 8, m); this.emit() }
    return this
  }
  walk(bearing: number, min: number) { return this.go(bearing, 4.5, min) }
  drive(bearing: number, kmh: number, min: number) { return this.go(bearing, kmh, min) }
  stay(min: number) {
    const steps = Math.max(1, Math.round((min * 60) / this.stepSec))
    const [lat0, lon0] = [this.lat, this.lon]
    for (let i = 0; i < steps; i++) {
      this.t += this.stepSec * 1000
      this.lat = lat0 + (this.rnd() - .5) * 0.00003; this.lon = lon0 + (this.rnd() - .5) * 0.00003
      this.emit()
    }
    this.lat = lat0; this.lon = lon0
    return this
  }
  loop(radiusM: number, laps: number, min: number) {
    const steps = Math.max(8, Math.round((min * 60) / this.stepSec))
    const c = [this.lon, this.lat]
    for (let i = 1; i <= steps; i++) {
      this.t += this.stepSec * 1000
      const ang = (i / steps) * laps * 360
      const p = turf.destination(c, radiusM / 1000, ang, { units: 'kilometers' }).geometry.coordinates
      ;[this.lon, this.lat] = p
      this.emit()
    }
    return this
  }
  /** silence: no pings for N minutes (clock advances, position kept) */
  gap(min: number) { this.t += min * 60_000; return this }
  teleport(lat: number, lon: number, afterSec = 2) { this.t += afterSec * 1000; this.out.push({ userId: this.userId, t: this.t, lat, lon, acc: 8, battery: this.batt }); return this }
  battery(pct: number) { this.batt = pct; this.out[this.out.length - 1].battery = pct; return this }
  sos() { this.t += 1000; this.emit({ sos: true }); return this }
  duplicateLast(n: number) { const l = this.out[this.out.length - 1]; for (let i = 0; i < n; i++) this.out.push({ ...l }); return this }
  shuffleTail(n: number) { const tail = this.out.splice(-n); tail.reverse(); this.out.push(...tail); return this }
  get now() { return this.t }
  get here() { return { lat: this.lat, lon: this.lon } }
  pings() { return this.out }
}
