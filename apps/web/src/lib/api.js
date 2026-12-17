// Thin API + realtime client. Without VITE_API_URL / VITE_LIVE the app runs in demo mode on bundled data.
// VITE_LIVE=1 with no VITE_API_URL = API served from the same origin as the web app (single Render service).
import { io } from 'socket.io-client'

export const API = import.meta.env.VITE_API_URL || ''
export const live = !!API || !!import.meta.env.VITE_LIVE
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} }, del: k => { try { localStorage.removeItem(k) } catch {} } }
export const token = () => store.get('bhraman.token')
export const setToken = t => store.set('bhraman.token', t)
export const logout = () => { store.del('bhraman.token'); socket?.disconnect(); socket = undefined; location.hash = '#/login' }

/** JWT payload without verifying (the API verifies; this only drives routing + expiry). */
export function session() {
  const t = token(); if (!t) return null
  try {
    const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return p.exp * 1000 > Date.now() ? p : null
  } catch { return null }
}
export const homeFor = role => (role === 'super_admin' || role === 'site_admin') ? '#/admin' : role === 'authority' ? '#/authority' : '#/m'

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token() ? { authorization: `Bearer ${token()}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  if (r.status === 401 && token()) { logout() }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText)
  return r.json()
}

let socket
export function rt() {
  if (!live || !token()) return null
  socket ??= io(API || undefined, { path: '/rt', auth: { token: token() } })
  return socket
}

/* ---------- GPS tracking ---------- */
const buffer = []
let lastSent = { t: 0, lat: 0, lon: 0 }
const metres = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dl = r(b.lat - a.lat), dn = r(b.lon - a.lon)
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)) }

async function flush() {
  if (!live || !navigator.onLine || !buffer.length) return
  const batch = buffer.splice(0, 500)
  try { await api('/v1/pings', { method: 'POST', body: { pings: batch } }) } catch { buffer.unshift(...batch) }
}
window.addEventListener('online', flush)

/** watchPosition → throttle (>=12 s or >=15 m) → buffer → POST /v1/pings. Offline fixes stay buffered and flush on reconnect. */
export function startTracking(onFix, onError) {
  if (!navigator.geolocation) { onError?.({ code: 0, message: 'Geolocation not supported' }); return () => {} }
  const id = navigator.geolocation.watchPosition(async p => {
    const fix = { t: Date.now(), lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }
    onFix?.(fix)
    if (fix.t - lastSent.t < 12_000 && metres(fix, lastSent) < 15) return
    lastSent = fix
    try { const b = await navigator.getBattery?.(); if (b) fix.battery = Math.round(b.level * 100) } catch {}
    buffer.push(fix); flush()
  }, onError, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 })
  return () => navigator.geolocation.clearWatch(id)
}

export function sendSos(fix) {
  if (!fix) return
  buffer.push({ t: Date.now(), lat: fix.lat, lon: fix.lon, acc: fix.acc, sos: true }); flush()
}

/** Keep the screen on while tracking (Screen Wake Lock API; not available everywhere). */
export async function keepAwake() {
  try { const l = await navigator.wakeLock?.request('screen'); document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') await navigator.wakeLock.request('screen').catch(() => {}) }); return l } catch { return null }
}
