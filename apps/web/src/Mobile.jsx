import { useRef, useState } from 'react'
import { api, live } from './lib/api'
import { motion, useScroll, useTransform } from 'framer-motion'
import { Thermometer, ShieldCheck, Phone, Waves, CloudRain, Wind, Sunset, MapPin, Siren, Navigation, Clock, Users, ChevronRight, Signal, Wifi, BatteryMedium } from 'lucide-react'
import { LEVELS, getTest } from './data'
import ZoneMap from './ZoneMap'

const ICON = { Rain: CloudRain, Gusts: Wind, Waves: Waves, Sunset: Sunset, Temp: Thermometer }

function StatusBar({ time }) {
  return (
    <div className="sbar">
      <span>{time}</span>
      <span className="sbar-r"><Signal size={15} /><Wifi size={15} /><BatteryMedium size={19} /></span>
    </div>
  )
}

/* ---------- Alert screen ---------- */
export function MobileAlert() {
  const t = getTest()
  const L = LEVELS[t.level]
  return (
    <div className="phone alert" style={{ '--c': L.c, '--b0': L.bg[0], '--b1': L.bg[1] }}>
      <div className="alert-glow" />
      <StatusBar time={t.time} />
      <div className="alert-top">
        <span className="brand">bhraman</span>
        <span className="pill" style={{ color: L.c, borderColor: L.c + '66' }}><span className="blink" />{L.label}</span>
      </div>

      <div className="rings">
        {[0, 1, 2].map(i => <motion.span key={i} className="ring" initial={{ scale: .6, opacity: .7 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ duration: 2.4, delay: i * .8, repeat: Infinity }} />)}
        <div className="ring-core"><Siren size={30} /></div>
      </div>

      <h1 className="alert-h">{t.headline}</h1>
      <p className="alert-loc"><MapPin size={14} /> {t.loc}</p>
      <div className="why">{t.why.map(w => <span key={w}>{w}</span>)}</div>

      <div className="glass map-card">
        <ZoneMap coast={t.map.coast} color={L.c} h={168} />
        <div className="map-legend"><span><i className="sw solid" />Base zone</span><span><i className="sw dash" />AI adjustment</span><span><i className="sw you" />You</span></div>
      </div>

      <div className="cond">
        {t.conditions.map(c => { const I = ICON[c.k] || Wind; return (
          <div key={c.k} className="glass ctile"><I size={15} /><b>{c.v}</b><small>{c.k}</small></div>) })}
      </div>

      <div className="glass call">
        <div className="call-ring"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" /><circle cx="20" cy="20" r="17" className="p" style={t.level === 'CRITICAL' ? { strokeDashoffset: 0 } : t.level === 'ADVISORY' ? { strokeDashoffset: 107 } : null} /></svg><Phone size={15} /></div>
        {t.level === 'CRITICAL' ? <div><b>Help is being alerted</b><small>Live location sent to 2 contacts and {t.auth || 'local police'}.</small></div>
          : t.level === 'ADVISORY' ? <div><b>Heads up</b><small>No call yet. Tap “I’m safe” to dismiss, or step back from the zone.</small></div>
          : <div><b>Safety check-call in {t.countdown}</b><small>Tap “I’m safe” to cancel. Contacts are alerted if there’s no answer.</small></div>}
      </div>

      <div className="btns">
        <button className="b-safe" onClick={() => live && api('/v1/me/safe', { method: 'POST' })}>I’m safe</button>
        <button className="b-help">Get help</button>
      </div>
      <div className="foot">{t.id} · {t.mode} · {t.dateLabel}</div>
    </div>
  )
}

/* ---------- Home (safe / no-alert) with 3D scroll ---------- */
function Card3D({ children, i, scrollYProgress }) {
  const start = Math.min(.08 + i * .1, .8)
  const rx = useTransform(scrollYProgress, [0, start, start + .25], [14, 8, 0])
  const y = useTransform(scrollYProgress, [0, start + .25], [14 + i * 8, 0])
  const op = useTransform(scrollYProgress, [0, start + .2], [.92, 1])
  return <motion.div className="glass c3d" style={{ rotateX: rx, y, opacity: op }}>{children}</motion.div>
}

export function MobileHome() {
  const t = getTest()
  const L = LEVELS.SAFE
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ container: ref })
  const orbRot = useTransform(scrollYProgress, [0, 1], [0, 240])
  const orbScale = useTransform(scrollYProgress, [0, .4], [1, .72])
  return (
    <div className="phone home" ref={ref}>
      <div className="home-bg" />
      <StatusBar time={t.time} />
      <div className="alert-top"><span className="brand">bhraman</span><span className="avatar">{t.user.initials}</span></div>

      <motion.div className="orb-wrap" style={{ scale: orbScale }}><div className="orb-glow" />
        <motion.div className="orb" style={{ rotateY: orbRot }}><div className="orb-in" /><ShieldCheck size={42} /></motion.div>
      </motion.div>
      <p className="eyebrow">{t.siteName} · {t.dateLabel}</p>
      <h1 className="home-h">You’re in a safe area</h1>
      <p className="alert-loc center"><MapPin size={14} /> {t.loc}</p>
      <div className="foot">{t.id} · {t.mode}</div>

      <div className="stack3d">
        <Card3D i={0} scrollYProgress={scrollYProgress}>
          <div className="row-h"><Navigation size={16} /><b>Trip active</b><span className="tag-g">On route</span></div>
          <ZoneMap coast={t.map.coast} color={L.c} safe h={140} />
          <div className="trip-meta"><span><Clock size={13} /> Check-in {t.checkin || '—'}</span><span><Users size={13} /> 2 contacts</span></div>
        </Card3D>
        <Card3D i={1} scrollYProgress={scrollYProgress}>
          <div className="row-h"><CloudRain size={16} /><b>Conditions now</b></div>
          <div className="cond in">{t.conditions.map(c => <div key={c.k} className="ctile flat"><b>{c.v}</b><small>{c.k}</small></div>)}</div>
        </Card3D>
        <Card3D i={2} scrollYProgress={scrollYProgress}>
          <div className="row-h"><ShieldCheck size={16} /><b>Nearby zones</b><ChevronRight size={16} className="ml" /></div>
          {(t.nearby || []).map(z => <div key={z.n} className="zrow"><i style={{ background: LEVELS[z.l].c }} />{z.n}<small>{z.d}</small></div>)}
        </Card3D>
      </div>
      <button className="sos">SOS</button>
    </div>
  )
}

/* ---------- Start trip ---------- */
export function MobileTrip() {
  const [back, setBack] = useState('18:30')
  const [who, setWho] = useState(['Mom', 'Rohan'])
  const start = async () => {
    const [h, m] = back.split(':').map(Number); const at = new Date(); at.setHours(h, m, 0, 0)
    if (live) await api('/v1/trips', { method: 'POST', body: { locationId: 'shillong', title: 'Laitlum Canyons', checkinAt: at.toISOString(), mode: 'walk' } })
    location.hash = '#/m'
  }
  return (
    <div className="phone home trip">
      <div className="home-bg" />
      <StatusBar time="14:05" />
      <div className="alert-top"><span className="brand">bhraman</span><span className="avatar">RC</span></div>
      <p className="eyebrow">New trip</p>
      <h1 className="home-h left">Where are you headed?</h1>
      <div className="glass field"><MapPin size={16} /><div><small>Destination</small><b>Laitlum Canyons, Shillong</b></div></div>
      <div className="glass trip-map"><ZoneMap coast={null} color="#facc15" safe h={170} /><span className="tm-note">2 risk zones on route · cliff trail, landslide stretch</span></div>
      <div className="glass field"><Clock size={16} /><div><small>I’ll be back by</small><input type="time" value={back} onChange={e => setBack(e.target.value)} /></div><span className="hint">we check in 10 min after</span></div>
      <div className="glass field col"><div className="row-h"><Users size={16} /><b>Notify if I don’t check in</b></div>
        <div className="chips">{['Mom', 'Rohan', 'Ananya'].map(n => <button key={n} className={who.includes(n) ? 'on' : ''} onClick={() => setWho(w => w.includes(n) ? w.filter(x => x !== n) : [...w, n])}>{n}</button>)}</div>
      </div>
      <button className="b-start" onClick={start}>Start trip</button>
    </div>
  )
}

/* ---------- Emergency contacts ---------- */
export function MobileContacts() {
  const [c, setC] = useState([{ name: 'Mom', phone: '+91 98•••• 1120', relation: 'Mother' }, { name: 'Rohan', phone: '+91 99•••• 4471', relation: 'Friend' }])
  return (
    <div className="phone home">
      <div className="home-bg" />
      <StatusBar time="14:02" />
      <div className="alert-top"><span className="brand">bhraman</span><span className="avatar">RC</span></div>
      <p className="eyebrow">Safety circle</p>
      <h1 className="home-h left">Who should we call?</h1>
      <p className="sub">Up to 3 people. They get an SMS with your live location only if an alert escalates.</p>
      {c.map((x, i) => <div key={i} className="glass contact"><span className="avatar sm">{x.name[0]}</span><div><b>{x.name}</b><small>{x.relation} · {x.phone}</small></div><span className="n">{i + 1}</span></div>)}
      {c.length < 3 && <button className="glass contact add" onClick={() => setC(v => [...v, { name: 'Ananya', phone: '+91 90•••• 3302', relation: 'Sister' }])}>+ Add contact</button>}
      <div className="glass share"><b>Share live location</b><small>Link expires automatically</small><div className="chips">{['1 h', '6 h', '24 h'].map(h => <button key={h} className={h === '6 h' ? 'on' : ''}>{h}</button>)}</div></div>
      <button className="b-start" onClick={() => live && api('/v1/me/contacts', { method: 'PUT', body: c })}>Save</button>
    </div>
  )
}
