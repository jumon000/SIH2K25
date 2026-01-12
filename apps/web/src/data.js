// Sites + a sample test. In screenshot runs, window.__TEST__ replaces SAMPLE.
export const SITES = [
  { key: 'nit_silchar', name: 'NIT Silchar', state: 'Assam', lat: 24.7577, lon: 92.7923, users: 214 },
  { key: 'shillong', name: 'Shillong', state: 'Meghalaya', lat: 25.5740, lon: 91.8850, users: 167 },
  { key: 'puri', name: 'Puri', state: 'Odisha', lat: 19.7985, lon: 85.8250, users: 389 },
  { key: 'mumbai_juhu', name: 'Mumbai', state: 'Maharashtra', lat: 19.0988, lon: 72.8264, users: 512 },
  { key: 'kovalam', name: 'Kovalam', state: 'Kerala', lat: 8.3830, lon: 76.9790, users: 276 },
]

export const LEVELS = {
  SAFE: { c: '#34d399', bg: ['#052e22', '#0b1512'], label: 'Safe' },
  ADVISORY: { c: '#facc15', bg: ['#3a2f05', '#14120a'], label: 'Advisory' },
  WARNING: { c: '#fb923c', bg: ['#4a1d06', '#170d08'], label: 'Warning' },
  CRITICAL: { c: '#f43f5e', bg: ['#5b0a1d', '#16070b'], label: 'Critical' },
}

export const SAMPLE = {
  id: 'FT-05', mode: 'Field test · replay', site: 'kovalam', siteName: 'Kovalam', state: 'Kerala',
  loc: 'Lighthouse Beach – no-swim buffer', lat: 8.3832, lon: 76.9786,
  date: '2025-10-23', dateLabel: 'Thu, 23 Oct 2025', time: '19:30',
  user: { name: 'Aarav Menon', initials: 'AM', id: 'U-10482' },
  level: 'WARNING',
  headline: 'You’re inside a no-swim zone',
  why: ['After sunset', 'Rain', 'Rough sea'],
  conditions: [
    { k: 'Rain', v: '6.2 mm' }, { k: 'Gusts', v: '38 km/h' }, { k: 'Waves', v: '1.9 m' }, { k: 'Sunset', v: '18:08' },
  ],
  risk: [
    { k: 'Base zone · no-swim', v: 3 }, { k: 'Night', v: 1 }, { k: 'Weather', v: 1 }, { k: 'Behaviour', v: 0 },
  ],
  aiNote: 'AI expanded no-swim buffer +25 m (wave height ≥ 1.8 m, after sunset)',
  escalation: [
    { t: '19:30:04', label: 'Zone breach detected', s: 'done' },
    { t: '19:30:05', label: 'Push sent to user', s: 'done' },
    { t: '19:31:05', label: 'AI voice check-call', s: 'active' },
    { t: '—', label: 'Emergency contacts (2)', s: 'pending' },
    { t: '—', label: 'Kovalam Police Station', s: 'pending' },
  ],
  countdown: '0:42',
  map: { coast: 'W' }, // coast side for schematic: W, E, S, SE, null
}

export const getTest = () => (typeof window !== 'undefined' && window.__TEST__) || SAMPLE
