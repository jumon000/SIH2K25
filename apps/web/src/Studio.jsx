import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode, TerraDrawRenderMode } from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'
import { demoLocations, effectiveZones, adjustmentsFor } from '@bhraman/engine'
import { Search, Layers, Lock, Unlock, PenTool, CloudLightning, Clock, Sparkles, MapPin, Check } from 'lucide-react'
import { api, live } from './lib/api'

/**
 * Zone Studio
 * 1. search a place (Google Places via API) → map flies there
 * 2. admin draws BASE zones (permanent – the AI can never shrink or remove them)
 * 3. "Go live" hands the location to the AI, which adds/removes adjustments with time, weather, sea, news
 * 4. at any time the admin can draw an OVERRIDE (e.g. storm tonight) that wins over the AI
 * The time slider shows the zones exactly as the engine saw them at any moment (historical replay).
 */
const KINDS = ['no_swim', 'waterline', 'deep_sea', 'rocks', 'cliff', 'trail', 'water_edge', 'landslide_road', 'flood_route', 'promenade', 'market', 'boundary', 'custom']
const RISK_C = ['#34d399', '#a3e635', '#facc15', '#fb923c', '#f97316', '#f43f5e', '#e11d48']
const TILE = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

// demo conditions so the AI layer is visible without a backend (Kovalam, 23 Oct 2025 19:30 – real Open-Meteo values)
const DEMO_COND = { hour_precip: 3.1, day_precip: 40.9, gust: 21, temp: 26, sunset: '18:02', wave: 1.88, wave_max: 2.1 }

export default function Studio() {
  const mapEl = useRef(null), map = useRef(null), draw = useRef(null)
  const [locId, setLocId] = useState('kovalam')
  const [layers, setLayers] = useState({ base: true, ai: true, override: true })
  const [raw, setRaw] = useState([])
  const [eff, setEff] = useState([])
  const [mode, setMode] = useState('select')
  const [form, setForm] = useState({ name: '', kind: 'no_swim', risk: 3, marine: true })
  const [ovr, setOvr] = useState({ zone: '', buffer: 100, raise: 2, noEntry: false, hours: 12, reason: 'Storm expected tonight' })
  const [q, setQ] = useState(''), [hits, setHits] = useState([])
  const [hour, setHour] = useState(19)
  const loc = demoLocations.find(l => l.id === locId)

  // load zones (live API or engine-computed demo)
  useEffect(() => {
    if (live) {
      const at = new Date(); at.setHours(hour, 30, 0, 0)
      api(`/v1/locations/${locId}/zones?at=${at.toISOString()}`).then(r => { setRaw(r.layers); setEff(r.effective) }).catch(() => {})
      return
    }
    const now = Date.parse(`2025-10-23T${String(hour).padStart(2, '0')}:30:00+05:30`)
    const ai = adjustmentsFor(loc.zones, DEMO_COND, `${String(hour).padStart(2, '0')}:30`, new Date(now).toISOString())
    const ov = hour >= 21 ? [{ ...loc.zones[1], id: 'ovr-storm', layer: 'override', parentId: loc.zones[1].id, bufferM: 120, riskDelta: 2, reason: 'Storm expected tonight', baseRisk: 0 }] : []
    const all = [...loc.zones, ...ai, ...ov]
    setRaw(all); setEff(effectiveZones(all, now))
  }, [locId, hour])

  // map + draw
  useEffect(() => {
    const m = new maplibregl.Map({
      container: mapEl.current, attributionControl: false,
      style: { version: 8, sources: { t: { type: 'raster', tiles: [TILE], tileSize: 256 } }, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0f141c' } }, { id: 't', type: 'raster', source: 't', paint: { 'raster-saturation': -0.85, 'raster-brightness-max': 0.55 } }] },
      center: [loc.lon, loc.lat], zoom: 15.6, fadeDuration: 0,
    })
    map.current = m
    m.on('load', () => {
      m.addSource('z', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'base-fill', type: 'fill', source: 'z', filter: ['==', ['get', 'layer'], 'base'], paint: { 'fill-color': ['get', 'c'], 'fill-opacity': .28 } })
      m.addLayer({ id: 'base-line', type: 'line', source: 'z', filter: ['==', ['get', 'layer'], 'base'], paint: { 'line-color': ['get', 'c'], 'line-width': 2 } })
      m.addLayer({ id: 'ai-line', type: 'line', source: 'z', filter: ['==', ['get', 'layer'], 'ai'], paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-dasharray': [2, 2] } })
      m.addLayer({ id: 'ovr-fill', type: 'fill', source: 'z', filter: ['==', ['get', 'layer'], 'override'], paint: { 'fill-color': '#e11d48', 'fill-opacity': .18 } })
      m.addLayer({ id: 'ovr-line', type: 'line', source: 'z', filter: ['==', ['get', 'layer'], 'override'], paint: { 'line-color': '#e11d48', 'line-width': 2.5 } })
      m.addLayer({ id: 'labels', type: 'symbol', source: 'z', filter: ['==', ['get', 'layer'], 'base'], layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 0] }, paint: { 'text-color': '#e8ebf1', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.4 } })
      const td = new TerraDraw({ adapter: new TerraDrawMapLibreGLAdapter({ map: m }), modes: [
        new TerraDrawPolygonMode({ styles: { fillColor: '#38bdf8', outlineColor: '#38bdf8', fillOpacity: .2 } }),
        new TerraDrawSelectMode({ flags: { polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } } } }),
        new TerraDrawRenderMode({ modeName: 'static', styles: {} }),
      ] })
      td.start(); td.setMode('static'); draw.current = td
      m.fire('zones-ready')
    })
    return () => m.remove()
  }, [locId])

  // paint effective geometry: base as drawn, AI = the expanded outline, overrides red
  const fc = useMemo(() => {
    const f = []
    for (const z of raw) if (z.layer === 'base' && layers.base) f.push({ type: 'Feature', geometry: z.geom, properties: { layer: 'base', name: z.name, c: RISK_C[Math.min(6, z.baseRisk)] } })
    for (const e of eff) {
      const b = raw.find(z => z.id === e.id)
      const hasAi = e.sources.some(s => s.startsWith('ai:')), hasOv = e.sources.some(s => s.startsWith('override:'))
      if (hasOv && layers.override) f.push({ type: 'Feature', geometry: e.geom, properties: { layer: 'override', c: '#e11d48' } })
      else if (hasAi && layers.ai) f.push({ type: 'Feature', geometry: e.geom, properties: { layer: 'ai', c: RISK_C[Math.min(6, e.risk)] } })
      if (!b && layers.ai) f.push({ type: 'Feature', geometry: e.geom, properties: { layer: 'ai', c: '#c084fc' } })
    }
    return { type: 'FeatureCollection', features: f }
  }, [raw, eff, layers])
  useEffect(() => {
    const m = map.current; if (!m) return
    const set = () => m.getSource('z')?.setData(fc)
    if (m.isStyleLoaded() && m.getSource('z')) set(); else m.once('zones-ready', set)
  }, [fc])

  const startDraw = () => { setMode('polygon'); draw.current?.setMode('polygon') }
  const saveBase = async () => {
    const snap = draw.current?.getSnapshot().filter(f => f.geometry.type === 'Polygon').at(-1)
    if (!snap) return
    if (live) await api(`/v1/locations/${locId}/zones`, { method: 'POST', body: { name: form.name || form.kind, kind: form.kind, baseRisk: form.risk, geom: snap.geometry, marine: form.marine } })
    else setRaw(r => [...r, { id: `new-${Date.now()}`, layer: 'base', kind: form.kind, name: form.name || form.kind, baseRisk: form.risk, geom: snap.geometry, marine: form.marine }])
    draw.current.clear(); draw.current.setMode('static'); setMode('select')
  }
  const saveOverride = async () => {
    if (!live) return alert('Override saved (demo). Connect VITE_API_URL to persist.')
    await api(`/v1/locations/${locId}/overrides`, { method: 'POST', body: { parentId: ovr.zone, name: `Override · ${ovr.reason}`, bufferM: ovr.buffer, riskDelta: ovr.raise, noEntry: ovr.noEntry, reason: ovr.reason, validTo: new Date(Date.now() + ovr.hours * 3600e3).toISOString() } })
  }
  const search = async () => {
    if (!live) { const l = demoLocations.find(l => l.name.toLowerCase().includes(q.toLowerCase())); if (l) { setLocId(l.id) } return }
    const r = await api(`/v1/places/search?q=${encodeURIComponent(q)}`); setHits(r.places ?? [])
  }

  const counts = { base: raw.filter(z => z.layer === 'base').length, ai: raw.filter(z => z.layer === 'ai').length, override: raw.filter(z => z.layer === 'override').length }
  const aiNotes = [...new Set(eff.flatMap(e => e.sources.filter(s => s.startsWith('ai:') || s.startsWith('override:'))))]

  return (
    <div className="studio">
      <aside className="s-side">
        <div className="s-brand"><span className="logo sm">b</span>Zone Studio</div>
        <div className="s-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && search()} placeholder="Search a place (Google Maps)…" /></div>
        {hits.map(h => <button key={h.id} className="s-hit" onClick={() => map.current.flyTo({ center: [h.location.longitude, h.location.latitude], zoom: 15 })}><MapPin size={13} />{h.displayName?.text}<small>{h.formattedAddress}</small></button>)}
        <div className="s-loc">
          {demoLocations.map(l => <button key={l.id} className={l.id === locId ? 'on' : ''} onClick={() => setLocId(l.id)}>{l.name}</button>)}
        </div>

        <div className="s-sect"><Layers size={13} /> Layers</div>
        {[['base', 'Base · drawn by you', 'Permanent. AI can’t touch.'], ['ai', 'AI adjustments', 'Time · weather · sea · news'], ['override', 'Your overrides', 'Win over the AI']].map(([k, t, d]) => (
          <label key={k} className={'s-layer ' + k}><input type="checkbox" checked={layers[k]} onChange={e => setLayers(s => ({ ...s, [k]: e.target.checked }))} /><i /><div><b>{t}</b><small>{d}</small></div><span>{counts[k]}</span></label>
        ))}

        <div className="s-sect"><PenTool size={13} /> Draw base zone</div>
        <div className="s-row">
          <select value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value }))}>{KINDS.map(k => <option key={k}>{k}</option>)}</select>
          <input placeholder="Name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
        </div>
        <div className="s-row"><span className="s-lbl">Base risk {form.risk}</span><input type="range" min="0" max="6" value={form.risk} onChange={e => setForm(f => ({ ...f, risk: +e.target.value }))} /></div>
        <div className="s-row">{mode === 'polygon' ? <button className="s-btn pri" onClick={saveBase}><Check size={14} /> Save base zone</button> : <button className="s-btn" onClick={startDraw}><PenTool size={14} /> Draw polygon</button>}</div>

        <div className="s-sect"><CloudLightning size={13} /> Manual override</div>
        <div className="s-row"><select value={ovr.zone} onChange={e => setOvr(o => ({ ...o, zone: e.target.value }))}><option value="">Pick a zone…</option>{raw.filter(z => z.layer === 'base').map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></div>
        <div className="s-row"><span className="s-lbl">Expand {ovr.buffer} m</span><input type="range" min="0" max="500" step="10" value={ovr.buffer} onChange={e => setOvr(o => ({ ...o, buffer: +e.target.value }))} /></div>
        <div className="s-row"><label className="s-chk"><input type="checkbox" checked={ovr.noEntry} onChange={e => setOvr(o => ({ ...o, noEntry: e.target.checked }))} /> Close zone (no entry)</label><span className="s-lbl">{ovr.hours} h</span></div>
        <div className="s-row"><input value={ovr.reason} onChange={e => setOvr(o => ({ ...o, reason: e.target.value }))} /></div>
        <button className="s-btn warn" onClick={saveOverride}><CloudLightning size={14} /> Apply override</button>
      </aside>

      <main className="s-map">
        <div ref={mapEl} className="s-canvas" />
        <div className="s-top">
          <span className="s-pill"><Sparkles size={13} /> AI live · {loc.name}</span>
          <span className="s-pill"><Clock size={13} /> View at {String(hour).padStart(2, '0')}:30<input type="range" min="0" max="23" value={hour} onChange={e => setHour(+e.target.value)} /></span>
        </div>
        <div className="s-why">
          <b>Why the map looks like this</b>
          {aiNotes.length ? aiNotes.slice(0, 6).map(n => <span key={n} className={n.startsWith('override') ? 'o' : ''}>{n.replace(/^ai: /, 'AI · ').replace(/^override: /, 'Override · ')}</span>) : <span>Base zones only – no adjustments active</span>}
        </div>
        <div className="s-zl">
          {raw.filter(z => z.layer === 'base').map(z => (
            <div key={z.id} className="s-z"><i style={{ background: RISK_C[Math.min(6, z.baseRisk)] }} /><span>{z.name}</span><small>{z.kind}</small><b>{z.baseRisk}</b>{z.locked ? <Lock size={13} /> : <Unlock size={13} className="dim" />}</div>
          ))}
        </div>
      </main>
    </div>
  )
}
