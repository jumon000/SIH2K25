import { createRoot } from 'react-dom/client'
import './index.css'
import Admin from './Admin'
import Studio from './Studio'
import Authority from './Authority'
import Guardian from './Guardian'
import Login from './Login'
import LiveMobile from './LiveMobile'
import { MobileAlert, MobileHome, MobileTrip, MobileContacts } from './Mobile'
import { getTest } from './data'
import { live, session, homeFor } from './lib/api'

// Hash routes: #/login · #/m · #/m/alert · #/m/trip · #/m/contacts · #/admin · #/studio · #/authority · #/g/<token>
const t = getTest()
const s = live ? session() : null
let h = location.hash.replace(/^#/, '') || (live ? '/m' : '/m')

// Route guard (live mode only; demo mode without an API stays open). The API still enforces roles on every call.
if (live) {
  const guarded = /^\/(m|admin|studio|authority)/.test(h)
  if (h === '/login' && s) { location.hash = homeFor(s.role); h = location.hash.slice(1) }
  else if (guarded && !s) { location.hash = '#/login'; h = '/login' }
  else if (s && /^\/(admin|studio)/.test(h) && !['super_admin', 'site_admin'].includes(s.role)) { location.hash = homeFor(s.role); h = location.hash.slice(1) }
  else if (s && h.startsWith('/authority') && !['authority', 'super_admin', 'site_admin'].includes(s.role)) { location.hash = homeFor(s.role); h = location.hash.slice(1) }
}

const routes = [
  [/^\/login/, () => <Login />],
  [/^\/admin/, () => <Admin />],
  [/^\/studio/, () => <Studio />],
  [/^\/authority/, () => <Authority />],
  [/^\/g\/(.+)/, m => <Guardian tokenId={m[1]} />],
  [/^\/m\/trip/, () => <MobileTrip />],
  [/^\/m\/contacts/, () => <MobileContacts />],
  [/^\/m\/alert/, () => (live ? <LiveMobile /> : <MobileAlert />)],
  [/^\/m/, () => (live ? <LiveMobile /> : t.level === 'SAFE' ? <MobileHome /> : <MobileAlert />)],
]
const [re, render] = routes.find(([re]) => re.test(h))
createRoot(document.getElementById('root')).render(render(h.match(re)))
window.addEventListener('hashchange', () => location.reload())
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})
