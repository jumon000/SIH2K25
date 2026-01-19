import { useEffect, useState } from 'react'
import { MapPin, BatteryMedium, Clock } from 'lucide-react'
import { api, live } from './lib/api'
import { LEVELS } from './data'
import ZoneMap from './ZoneMap'

/** Public live link sent to emergency contacts by SMS (/g/<token>). No login. Expires. */
export default function Guardian({ tokenId }) {
  const [d, setD] = useState({ name: 'Aarav Menon', last: { t: Date.parse('2025-10-23T14:02:00Z'), battery: 41 }, incident: { level: 'CRITICAL', reasons: ['Check-in missed', 'After sunset'] }, trail: [] })
  useEffect(() => { if (!live) return; const f = () => api(`/v1/share/${tokenId}`).then(setD).catch(() => {}); f(); const t = setInterval(f, 10000); return () => clearInterval(t) }, [tokenId])
  const L = LEVELS[d.incident?.level ?? 'SAFE']
  return (
    <div className="phone guardian" style={{ '--c': L.c, '--b0': L.bg[0], '--b1': L.bg[1] }}>
      <div className="alert-glow" />
      <div className="sbar"><span>19:32</span></div>
      <div className="alert-top"><span className="brand">bhraman</span><span className="pill" style={{ color: L.c, borderColor: L.c + '66' }}><span className="blink" />{L.label}</span></div>
      <p className="eyebrow g">Live location shared with you</p>
      <h1 className="alert-h">{d.name}</h1>
      <div className="why">{(d.incident?.reasons ?? ['All good']).map(r => <span key={r}>{r}</span>)}</div>
      <div className="glass map-card"><ZoneMap coast="W" color={L.c} h={260} /></div>
      <div className="cond">
        <div className="glass ctile"><Clock size={15} /><b>{new Date(d.last?.t ?? Date.now()).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}</b><small>Last fix</small></div>
        <div className="glass ctile"><BatteryMedium size={15} /><b>{d.last?.battery ?? '—'}%</b><small>Battery</small></div>
        <div className="glass ctile"><MapPin size={15} /><b>Kovalam</b><small>Area</small></div>
        <div className="glass ctile"><b>24 h</b><small>Link valid</small></div>
      </div>
      <div className="btns"><a className="b-safe" href="tel:112">Call 112</a><a className="b-help" href="#">Open in Maps</a></div>
      <div className="foot">Police have been notified · Kovalam Police Station</div>
    </div>
  )
}
