import { useCallback, useEffect, useRef, useState } from 'react'
import { MapPin, ShieldCheck, Siren, Navigation, LocateFixed, LogOut, Phone } from 'lucide-react'
import { api, rt, startTracking, sendSos, keepAwake, logout } from './lib/api'
import { LEVELS } from './data'

const ago = t => { if (!t) return '—'; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago` }

function beep() {
  try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(), g = c.createGain()
    o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close() }, 350) } catch {}
}

/** Live phone app: location permission gate → real GPS tracking → live risk status → alert screen. */
export default function LiveMobile() {
  const [perm, setPerm] = useState('unknown')            // unknown | prompt | granted | denied | unsupported
  const [tracking, setTracking] = useState(false)
  const [fix, setFix] = useState(null)
  const [status, setStatus] = useState(null)
  const [note, setNote] = useState('')
  const [, tick] = useState(0)
  const stop = useRef(null), prev = useRef('SAFE'), fixRef = useRef(null)

  const begin = useCallback(() => {
    stop.current?.()
    setNote('')
    stop.current = startTracking(f => { fixRef.current = f; setFix(f); setPerm('granted') }, e => {
      if (e.code === 1) { setPerm('denied'); setTracking(false) } else setNote(e.code === 3 ? 'Waiting for a GPS fix…' : 'Location is unavailable right now.')
    })
    setTracking(true); keepAwake()
  }, [])

  useEffect(() => {
    if (!navigator.geolocation) { setPerm('unsupported'); return }
    navigator.permissions?.query({ name: 'geolocation' }).then(p => {
      setPerm(p.state); if (p.state === 'granted') begin()
      p.onchange = () => { setPerm(p.state); if (p.state === 'granted' && !stop.current) begin() }
    }).catch(() => setPerm('prompt')) ?? setPerm('prompt')
    api('/v1/me/status').then(setStatus).catch(() => {})
    const s = rt(); const on = st => setStatus(st)
    s?.on('status', on)
    const i = setInterval(() => tick(n => n + 1), 5000)
    return () => { stop.current?.(); s?.off('status', on); clearInterval(i) }
  }, [begin])

  const level = status?.level ?? 'SAFE'
  useEffect(() => {
    if (level !== 'SAFE' && prev.current === 'SAFE') { navigator.vibrate?.([300, 120, 300]); beep() }
    prev.current = level
  }, [level])

  const L = LEVELS[level]
  const safe = async () => { await api('/v1/me/safe', { method: 'POST' }).catch(() => {}); setStatus(await api('/v1/me/status').catch(() => status)) }

  /* ---- no permission yet: full-screen card (needs a user gesture on iOS) ---- */
  if (!tracking) return (
    <div className="phone home">
      <div className="home-bg" />
      <div className="alert-top" style={{ marginTop: 52 }}><span className="brand">bhraman</span><button className="iconb" onClick={logout} aria-label="Log out"><LogOut size={18} /></button></div>
      <div className="orb-wrap" style={{ marginTop: 34 }}><div className="orb-glow" /><div className="orb"><div className="orb-in" /><LocateFixed size={42} /></div></div>
      <h1 className="home-h" style={{ marginTop: 14 }}>Share your location to stay protected</h1>
      <p className="sub" style={{ textAlign: 'center' }}>Bhraman checks your position against risk zones and weather. Your contacts and the local authority see it only if an alert escalates.</p>
      {perm === 'denied' ? (
        <div className="glass field col"><b>Location is blocked</b>
          <small>Turn it back on, then reload this page.<br /><b>iPhone:</b> Settings › Privacy &amp; Security › Location Services › Safari Websites › While Using.<br /><b>Android Chrome:</b> tap the lock icon in the address bar › Permissions › Location › Allow.</small></div>
      ) : perm === 'unsupported' ? <div className="glass field col"><b>This browser has no location support.</b></div> : null}
      {perm !== 'unsupported' && <button className="b-start" onClick={begin}>{perm === 'denied' ? 'Try again' : 'Share my location'}</button>}
    </div>
  )

  const alert = level !== 'SAFE'
  const where = status?.zone?.name || status?.location?.name
  return (
    <div className={'phone ' + (alert ? 'alert' : 'home')} style={alert ? { '--c': L.c, '--b0': L.bg[0], '--b1': L.bg[1] } : undefined}>
      {alert ? <div className="alert-glow" /> : <div className="home-bg" />}
      <div className="alert-top" style={{ marginTop: 52 }}>
        <span className="brand">bhraman</span>
        {alert ? <span className="pill" style={{ color: L.c, borderColor: L.c + '66' }}><span className="blink" />{L.label}</span>
          : <button className="iconb" onClick={logout} aria-label="Log out"><LogOut size={18} /></button>}
      </div>

      <div className="orb-wrap" style={{ marginTop: 22 }}><div className="orb-glow" style={alert ? { background: L.c } : undefined} />
        <div className="orb" style={alert ? { background: L.c } : undefined}><div className="orb-in" />{alert ? <Siren size={42} /> : <ShieldCheck size={42} />}</div></div>

      <p className="eyebrow" style={alert ? { color: L.c } : undefined}>{status?.location?.name ?? 'Tracking'} · live</p>
      <h1 className="home-h">{alert ? (level === 'CRITICAL' ? 'Help is being alerted' : status?.zone ? `You’re in ${status.zone.name}` : 'Stay alert') : 'You’re in a safe area'}</h1>
      <p className="alert-loc center"><MapPin size={14} /> {where ?? (fix ? `${fix.lat.toFixed(4)}, ${fix.lon.toFixed(4)}` : 'Finding you…')}</p>

      {alert && <div className="why">{(status.reasons || []).map(w => <span key={w}>{w}</span>)}</div>}

      <div className="glass livecard">
        <div className="lrow"><span>Risk level</span><b style={{ color: L.c }}>{L.label}{status ? ` · ${status.score}/10` : ''}</b></div>
        <div className="lrow"><span>Zone</span><b>{status?.zone?.name ?? (status?.location ? 'None nearby' : 'Outside pilot sites')}</b></div>
        <div className="lrow"><span>Last GPS fix</span><b>{fix ? ago(fix.t) : (note || 'Waiting…')}</b></div>
        <div className="lrow"><span>Accuracy</span><b>{fix ? `±${fix.acc} m` : '—'}</b></div>
      </div>

      {alert && (
        <div className="btns">
          <button className="b-safe" onClick={safe}>I’m safe</button>
          <button className="b-help" onClick={() => sendSos(fixRef.current)}>Get help</button>
        </div>
      )}
      {!alert && <button className="b-start" style={{ background: 'rgba(255,255,255,.08)', color: '#fff' }} onClick={() => (location.hash = '#/m/trip')}><Navigation size={16} style={{ verticalAlign: -3 }} /> Start a trip</button>}
      <p className="keep">Keep Bhraman open during your trip. Phones pause location tracking when the screen is locked or the app is in the background.</p>
      {!alert && <button className="sos" onClick={() => { sendSos(fixRef.current); setNote('SOS sent') }}>SOS</button>}
    </div>
  )
}
