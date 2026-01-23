import { createRoot } from 'react-dom/client'
import './index.css'
import Admin from './Admin'
import Studio from './Studio'
import Authority from './Authority'
import Guardian from './Guardian'
import { MobileAlert, MobileHome, MobileTrip, MobileContacts } from './Mobile'
import { getTest } from './data'

// Hash routes: #/m · #/m/alert · #/m/trip · #/m/contacts · #/admin · #/studio · #/authority · #/g/<token>
const h = location.hash.replace(/^#/, '') || '/m'
const t = getTest()
const routes = [
  [/^\/admin/, () => <Admin />],
  [/^\/studio/, () => <Studio />],
  [/^\/authority/, () => <Authority />],
  [/^\/g\/(.+)/, m => <Guardian tokenId={m[1]} />],
  [/^\/m\/trip/, () => <MobileTrip />],
  [/^\/m\/contacts/, () => <MobileContacts />],
  [/^\/m\/alert/, () => <MobileAlert />],
  [/^\/m/, () => (t.level === 'SAFE' ? <MobileHome /> : <MobileAlert />)],
]
const [re, render] = routes.find(([re]) => re.test(h))
createRoot(document.getElementById('root')).render(render(h.match(re)))
window.addEventListener('hashchange', () => location.reload())
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
