import { useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api, setToken, homeFor } from './lib/api'

const EMPTY = ['', '', '', '', '', '']

/** Sign in (phone or username + password) and Create account (phone verified with a 6-digit code, then a password). */
export default function Login() {
  const [mode, setMode] = useState('in')            // in | up
  const [step, setStep] = useState('form')          // form | code (signup only)
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('+91')
  const [digits, setDigits] = useState(EMPTY)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const boxes = useRef([])
  const clean = phone.replace(/[^\d+]/g, '')

  const done = r => { setToken(r.token); location.hash = homeFor(r.user.role); location.reload() }
  const run = async fn => { setBusy(true); setErr(''); try { await fn() } catch (x) { setErr(x.message === 'Too Many Requests' ? 'Too many tries. Wait a few minutes.' : x.message) } setBusy(false) }

  const signIn = e => { e.preventDefault(); run(async () => done(await api('/v1/auth/login', { method: 'POST', body: { id: id.trim(), password: pw } }))) }

  const sendCode = e => {
    e.preventDefault()
    if (name.trim().length < 2) return setErr('Enter your name.')
    if (!/^\+\d{10,15}$/.test(clean)) return setErr('Enter your number with country code, e.g. +91 98765 43210')
    if (pw.length < 8) return setErr('Password must be at least 8 characters.')
    run(async () => { await api('/v1/auth/otp', { method: 'POST', body: { phone: clean } }); setStep('code'); setTimeout(() => boxes.current[0]?.focus(), 50) })
  }
  const signUp = code => run(async () => {
    try { done(await api('/v1/auth/signup', { method: 'POST', body: { name: name.trim(), phone: clean, password: pw, code } })) }
    catch (x) { setDigits(EMPTY); boxes.current[0]?.focus(); throw x }
  })
  const onDigit = (i, v) => {
    const d = v.replace(/\D/g, '')
    if (d.length > 1) { const next = d.slice(0, 6).split('').concat(Array(6).fill('')).slice(0, 6); setDigits(next); if (d.length >= 6) signUp(d.slice(0, 6)); return }
    const next = [...digits]; next[i] = d; setDigits(next)
    if (d && i < 5) boxes.current[i + 1]?.focus()
    if (next.every(Boolean)) signUp(next.join(''))
  }
  const switchMode = m => { setMode(m); setStep('form'); setErr(''); setDigits(EMPTY) }

  return (
    <div className="phone home login">
      <div className="home-bg" />
      <div className="alert-top" style={{ marginTop: 52 }}><span className="brand">bhraman</span></div>
      <div className="orb-wrap" style={{ marginTop: 18 }}><div className="orb-glow" /><div className="orb"><div className="orb-in" /><ShieldCheck size={42} /></div></div>
      <h1 className="home-h" style={{ marginTop: 6 }}>Stay protected on every trip</h1>

      <div className="seg">
        <button className={mode === 'in' ? 'on' : ''} onClick={() => switchMode('in')}>Sign in</button>
        <button className={mode === 'up' ? 'on' : ''} onClick={() => switchMode('up')}>Create account</button>
      </div>

      {mode === 'in' && (
        <form onSubmit={signIn}>
          <div className="glass field"><div style={{ flex: 1 }}><small>Phone number or username</small>
            <input className="lin" autoComplete="username" autoCapitalize="none" value={id} onChange={e => setId(e.target.value)} placeholder="+91 98765 43210" /></div></div>
          <div className="glass field"><div style={{ flex: 1 }}><small>Password</small>
            <input className="lin" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></div></div>
          {err && <p className="lerr">{err}</p>}
          <button className="b-start" disabled={busy || !id || !pw}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      )}

      {mode === 'up' && step === 'form' && (
        <form onSubmit={sendCode}>
          <div className="glass field"><div style={{ flex: 1 }}><small>Full name</small>
            <input className="lin" autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></div></div>
          <div className="glass field"><div style={{ flex: 1 }}><small>Phone number</small>
            <input className="lin" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} /></div></div>
          <div className="glass field"><div style={{ flex: 1 }}><small>Password (8+ characters)</small>
            <input className="lin" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></div></div>
          {err && <p className="lerr">{err}</p>}
          <button className="b-start" disabled={busy}>{busy ? 'Sending code…' : 'Send verification code'}</button>
        </form>
      )}

      {mode === 'up' && step === 'code' && (
        <>
          <p className="sub" style={{ textAlign: 'center' }}>Enter the 6-digit code for {clean}.</p>
          <div className="otp">{digits.map((d, i) => <input key={i} ref={el => (boxes.current[i] = el)} className="glass" inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6} value={d}
            onChange={e => onDigit(i, e.target.value)} onKeyDown={e => e.key === 'Backspace' && !d && i > 0 && boxes.current[i - 1]?.focus()} />)}</div>
          {err && <p className="lerr">{err}</p>}
          <button className="b-start" disabled={busy || digits.some(x => !x)} onClick={() => signUp(digits.join(''))}>{busy ? 'Creating account…' : 'Verify and create account'}</button>
          <button className="linkb" onClick={() => { setStep('form'); setErr(''); setDigits(EMPTY) }}>Back</button>
        </>
      )}
    </div>
  )
}
