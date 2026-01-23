// Thin API + realtime client. With no VITE_API_URL the app runs in demo mode on bundled data.
import { io } from 'socket.io-client'

export const API = import.meta.env.VITE_API_URL || ''
export const live = !!API
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } }
export const token = () => store.get('bhraman.token')
export const setToken = t => store.set('bhraman.token', t)

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token() ? { authorization: `Bearer ${token()}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText)
  return r.json()
}

let socket
export function rt() {
  if (!live) return null
  socket ??= io(API, { path: '/rt', auth: { token: token() } })
  return socket
}

/** Send buffered GPS fixes; keeps them in memory while offline and flushes when back. */
const buffer = []
export function startTracking(onFix) {
  if (!navigator.geolocation) return () => {}
  const id = navigator.geolocation.watchPosition(async p => {
    const fix = { t: Date.now(), lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, battery: (await navigator.getBattery?.())?.level * 100 | 0 }
    buffer.push(fix); onFix?.(fix)
    if (live && navigator.onLine) { const batch = buffer.splice(0); api('/v1/pings', { method: 'POST', body: { pings: batch } }).catch(() => buffer.unshift(...batch)) }
  }, null, { enableHighAccuracy: true, maximumAge: 10_000 })
  return () => navigator.geolocation.clearWatch(id)
}
