import { useEffect, useState } from 'react'
import { ShieldAlert, CheckCircle2, Truck, XCircle, Phone, Link2, Clock, MapPin } from 'lucide-react'
import { api, live, rt } from './lib/api'
import { LEVELS } from './data'
import ZoneMap from './ZoneMap'

/** Authority Hub – what a police station / control room sees: only incidents in its jurisdiction. */
const DEMO = [
  { id: 'a1', level: 'CRITICAL', user_name: 'Ritwik Choudhury', reasons: ['Check-in missed', 'Still 20 min'], opened_at: '2025-11-14T11:20:04Z', status: 'open', place: 'Laitlum Canyons viewpoint', score: 10, coast: null, phone: '+91 98•••• 4410' },
  { id: 'a2', level: 'WARNING', user_name: 'Leah Syiem', reasons: ['After sunset', 'Rain', 'Slippery edge'], opened_at: '2026-04-07T12:26:04Z', status: 'acknowledged', place: 'Elephant Falls – lower deck', score: 6, coast: null, phone: '+91 97•••• 0921' },
  { id: 'a3', level: 'ADVISORY', user_name: 'Tourist (anon.)', reasons: ['Walking in circles'], opened_at: '2026-05-15T08:30:04Z', status: 'resolved', place: 'Laitlum trail', score: 4, coast: null, phone: '—' },
]
const fmt = iso => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function Authority() {
  const [list, setList] = useState(live ? [] : DEMO)
  const [sel, setSel] = useState(live ? null : DEMO[0])
  useEffect(() => {
    if (!live) return
    api('/v1/incidents').then(r => { setList(r); setSel(r[0] ?? null) })
    const s = rt(); s?.on('incident', i => setList(l => [i, ...l.filter(x => x.id !== i.id)]))
    return () => s?.off('incident')
  }, [])
  const act = async (verb, status) => {
    if (live) await api(`/v1/incidents/${sel.id}/${verb}`, { method: 'POST', body: {} })
    setList(l => l.map(x => x.id === sel.id ? { ...x, status } : x)); setSel(s => ({ ...s, status }))
  }
  const L = LEVELS[sel?.level ?? 'SAFE']
  return (
    <div className="hub">
      <header className="hub-top"><div className="hub-brand"><ShieldAlert size={20} /> <b>East Khasi Hills Police Control Room</b><small>Authority Hub · Bhraman</small></div><span className="hub-live"><i />Live · {list.filter(x => x.status === 'open').length} open</span></header>
      <div className="hub-body">
        <ul className="hub-list">
          {list.map(i => { const c = LEVELS[i.level].c; return (
            <li key={i.id} className={(sel?.id === i.id ? 'on ' : '') + i.status} onClick={() => setSel(i)} style={{ '--c': c }}>
              <span className="hl-lvl" style={{ background: c }}>{i.level}</span>
              <div><b>{i.user_name}</b><small>{i.place ?? i.location_id} · {fmt(i.opened_at)}</small><em>{i.reasons.slice(0, 2).join(' · ')}</em></div>
              <span className="hl-st">{i.status}</span>
            </li>) })}
        </ul>
        {sel && (
          <section className="hub-detail" style={{ '--c': L.c }}>
            <div className="hd-head"><span className="lvl" style={{ background: L.c }}>{sel.level}</span><span className="score">Risk {sel.score}<small>/10</small></span></div>
            <h2>{sel.user_name}</h2>
            <p className="hd-place"><MapPin size={14} /> {sel.place ?? sel.location_id} · <Clock size={14} /> {fmt(sel.opened_at)}</p>
            <div className="hd-map"><ZoneMap coast={sel.coast} color={L.c} h={240} /><span className="hd-trail">Last 30-min trail</span></div>
            <div className="why">{sel.reasons.map(r => <span key={r}>{r}</span>)}</div>
            <div className="hd-info"><span><Phone size={14} /> {sel.phone ?? 'on file'}</span><span><Link2 size={14} /> Evidence chain verified</span></div>
            <div className="hd-actions">
              <button className="ok" disabled={sel.status !== 'open'} onClick={() => act('ack', 'acknowledged')}><CheckCircle2 size={16} /> Accept</button>
              <button className="go" disabled={sel.status === 'resolved'} onClick={() => act('dispatch', 'dispatched')}><Truck size={16} /> Dispatch unit</button>
              <button className="done" disabled={sel.status === 'resolved'} onClick={() => act('resolve', 'resolved')}><XCircle size={16} /> Resolve</button>
            </div>
            <p className="hd-sla">Not accepted within 5 min → auto-escalates to district control room.</p>
          </section>
        )}
      </div>
    </div>
  )
}
