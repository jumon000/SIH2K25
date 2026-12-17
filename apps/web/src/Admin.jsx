import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { geoMercator, geoPath, geoArea } from 'd3-geo'
import { Thermometer, LayoutGrid, Map as MapIcon, Siren, Shield, Settings, PenTool, CheckCircle2, Circle, Loader2, Building2, CloudRain, Wind, Waves, Sunset } from 'lucide-react'
import indiaRaw from './india.json'
// d3 needs clockwise rings; flip any feature that covers the whole sphere
const flip = g => ({ ...g, coordinates: g.type === 'Polygon' ? g.coordinates.map(r => [...r].reverse()) : g.coordinates.map(p => p.map(r => [...r].reverse())) })
const india = { type: 'GeometryCollection', geometries: (indiaRaw.geometries || indiaRaw.features.map(f => f.geometry)).map(g => geoArea(g) > 2 * Math.PI ? flip(g) : g) }
import { SITES as DEMO_SITES, SAMPLE, LEVELS, getTest } from './data'
import { api, live, rt, logout } from './lib/api'
import ZoneMap from './ZoneMap'

const W = 900, H = 820
const ICON = { Rain: CloudRain, Gusts: Wind, Waves: Waves, Sunset: Sunset, Temp: Thermometer }

const RANK = { SAFE: 0, ADVISORY: 1, WARNING: 2, CRITICAL: 3 }
const initials = n => (n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()

/** Shape a live incident into the object the (approved) dashboard layout already renders. */
function liveTest(inc, sites) {
  const base = { ...SAMPLE, level: 'SAFE', id: 'LIVE', mode: 'Live', site: sites[0]?.key, conditions: [], risk: [{ k: 'No active alerts', v: 0 }], escalation: [], aiNote: '', sky: '', headline: 'No active alerts', map: { coast: null },
    loc: 'All locations', dateLabel: new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }), time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }), user: { name: '—', initials: '—', id: '' } }
  if (!inc) return base
  const comps = inc.components && typeof inc.components === 'object' ? Object.entries(inc.components).filter(([, v]) => typeof v === 'number' && v > 0).map(([k, v]) => ({ k: k[0].toUpperCase() + k.slice(1), v })) : []
  const loc = sites.find(s => s.key === inc.location_id)
  const step = (label, s) => ({ t: '', label, s })
  const open = inc.status === 'open'
  return { ...base, level: inc.level, id: String(inc.id).slice(0, 8), site: inc.location_id, siteName: loc?.name, loc: `${loc?.name ?? inc.location_id} · ${inc.status}`, lat: inc.lat, lon: inc.lon,
    user: { name: inc.user_name || 'Traveller', initials: initials(inc.user_name), id: String(inc.user_id).slice(0, 8) }, headline: (inc.reasons || [])[0] || 'Alert raised', why: inc.reasons || [],
    risk: comps.length ? comps : [{ k: 'Score', v: Math.round(inc.score) }],
    escalation: [step('Alert detected', 'done'), step('Push sent to user', 'done'), step('Authority notified', open ? 'active' : 'done'), step(inc.status === 'resolved' || inc.status === 'false_alarm' ? 'Closed: ' + inc.status : 'Awaiting acknowledgement', open ? 'pending' : 'done')] }
}

export default function Admin() {
  const [ov, setOv] = useState(null)
  useEffect(() => {
    if (!live) return
    const load = () => api('/v1/admin/overview').then(setOv).catch(() => {})
    load()
    const s = rt(); s?.on('incident', load); s?.on('incident:step', load)
    const i = setInterval(load, 15000)
    return () => { s?.off('incident', load); s?.off('incident:step', load); clearInterval(i) }
  }, [])
  const SITES = live ? (ov?.locations ?? []).map(l => ({ key: l.id, name: l.name, state: l.state, lat: l.lat, lon: l.lon, users: l.users })) : DEMO_SITES
  const top = live ? [...(ov?.incidents ?? [])].sort((a, b) => RANK[b.level] - RANK[a.level])[0] : null
  const t = live ? liveTest(top, SITES) : getTest()
  const L = LEVELS[t.level]
  const alert = t.level !== 'SAFE'
  const { path, proj } = useMemo(() => {
    const proj = geoMercator().fitExtent([[40, 30], [W - 40, H - 30]], india)
    return { path: geoPath(proj)(india), proj }
  }, [])
  const total = t.risk.reduce((a, r) => a + r.v, 0)

  return (
    <div className="admin">
      <nav className="rail">
        <div className="logo">b</div>
        {[LayoutGrid, MapIcon, Siren, PenTool, Building2, Shield, Settings].map((I, i) => <div key={i} className={'ri' + (i === 1 ? ' on' : '')}><I size={19} /></div>)}
      </nav>

      <main className="amain">
        <header className="atop">
          <div><h2>Command</h2><p>All locations · live</p></div>
          <div className="atop-r">
            <span className="mode">{t.id} · {t.mode}</span>
            <span className="clock">{t.dateLabel} · {t.time} IST</span>
          </div>
        </header>

        <div className="mapwrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="india">
            <defs>
              <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="rgba(255,255,255,.07)" /></pattern>
              <linearGradient id="land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1a2130" /><stop offset="1" stopColor="#121722" /></linearGradient>
            </defs>
            <rect width={W} height={H} fill="url(#dots)" />
            <path d={path} fill="url(#land)" stroke="#2e3a50" strokeWidth="1.2" />
            {SITES.map(s => {
              const [x, y] = proj([s.lon, s.lat])
              const hit = s.key === t.site
              const left = s.key === 'shillong'
              const c = hit ? L.c : LEVELS.SAFE.c
              return (
                <g key={s.key} transform={`translate(${x},${y})`}>
                  {hit && alert && [0, 1, 2].map(i => (
                    <motion.circle key={i} r="10" fill="none" stroke={c} strokeWidth="2"
                      initial={{ scale: .8, opacity: .9 }} animate={{ scale: 4.2, opacity: 0 }} transition={{ duration: 2.2, delay: i * .7, repeat: Infinity }} />
                  ))}
                  <circle r={hit ? 22 : 13} fill={c} opacity=".16" />
                  <circle r={hit ? 8 : 5.5} fill={c} stroke="#0b0e14" strokeWidth="2" />
                  <text x={left ? -(hit ? 16 : 12) : (hit ? 16 : 12)} textAnchor={left ? 'end' : 'start'} y="4" className={'nlabel' + (hit ? ' hit' : '')}>{s.name}</text>
                  <text x={left ? -(hit ? 16 : 12) : (hit ? 16 : 12)} textAnchor={left ? 'end' : 'start'} y="20" className="nsub">{s.users} users{hit && alert ? '' : ' · clear'}</text>
                </g>
              )
            })}
            {(() => {
              const s = SITES.find(s => s.key === t.site); if (!s) return null; const [x, y] = proj([s.lon, s.lat])
              if (!alert) return null
              const right = x < W - 330
              const lx = right ? x + 70 : x - 320, ly = y - 92
              return (
                <g>
                  <path d={`M${x + (right ? 8 : -8)},${y - 8} L${right ? lx : lx + 250},${ly + 46}`} stroke={L.c} strokeWidth="1.4" />
                  <foreignObject x={lx} y={ly} width="250" height="64">
                    <div className="callout" style={{ borderColor: L.c }}>
                      <b style={{ color: L.c }}>{L.label.toUpperCase()}</b> · {t.user.name}<br /><small>{t.headline}</small>
                    </div>
                  </foreignObject>
                </g>
              )
            })()}
          </svg>
          <div className="legend">{Object.entries(LEVELS).map(([k, v]) => <span key={k}><i style={{ background: v.c }} />{v.label}</span>)}</div>
        </div>
      </main>

      <aside className="panel">
        {alert ? (
          <>
            <div className="p-head" style={{ '--c': L.c }}>
              <span className="lvl" style={{ background: L.c }}>{L.label}</span>
              <span className="score">Risk {total}<small>/10</small></span>
            </div>
            <h3>{t.headline}</h3>
            <div className="who"><span className="avatar sm">{t.user.initials}</span><div><b>{t.user.name}</b><small>{t.user.id} · {t.loc}</small></div></div>
            <div className="pmap"><ZoneMap coast={t.map.coast} color={L.c} h={150} /></div>
            <p className="ainote">{t.aiNote}</p>
            <div className="sect">Why this score</div>
            {t.risk.map(r => (
              <div key={r.k} className="bar"><span>{r.k}</span><div><i style={{ width: `${r.v * 10}%`, background: L.c }} /></div><b>+{r.v}</b></div>
            ))}
            <div className="pcond">{t.sky && <span>{t.sky}</span>}{t.conditions.map(c => { const I = ICON[c.k] || Wind; return <span key={c.k}><I size={13} />{c.v}</span> })}</div>
            <div className="sect">Escalation</div>
            <ol className="esc">
              {t.escalation.map((e, i) => (
                <li key={i} className={e.s}>
                  {e.s === 'done' ? <CheckCircle2 size={16} /> : e.s === 'active' ? <Loader2 size={16} className="spin" /> : <Circle size={16} />}
                  <span>{e.label}</span><small>{e.t}</small>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <>
            <div className="p-head" style={{ '--c': LEVELS.SAFE.c }}><span className="lvl" style={{ background: LEVELS.SAFE.c }}>All clear</span><span className="score">Risk {total}<small>/10</small></span></div>
            <h3>No active alerts</h3>
            <div className="who"><span className="avatar sm">{t.user.initials}</span><div><b>{t.user.name}</b><small>{t.user.id} · tracking · {t.loc}</small></div></div>
            <div className="pmap"><ZoneMap coast={t.map.coast} color={LEVELS.SAFE.c} safe h={150} /></div>
            <div className="sect">Why this score</div>
            {t.risk.map(r => (
              <div key={r.k} className="bar"><span>{r.k}</span><div><i style={{ width: `${r.v * 10}%`, background: LEVELS.SAFE.c }} /></div><b>+{r.v}</b></div>
            ))}
            <div className="pcond">{t.sky && <span>{t.sky}</span>}{t.conditions.map(c => { const I = ICON[c.k] || Wind; return <span key={c.k}><I size={13} />{c.v}</span> })}</div>
            <div className="sect">Locations</div>
            <ul className="sites">{SITES.map(s => <li key={s.key}><i />{s.name}<small>{s.users} users · clear</small></li>)}</ul>
          </>
        )}
      </aside>
    </div>
  )
}
