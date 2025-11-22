import * as turf from '@turf/turf'
import type { Zone, ZoneKind } from '../types.js'

/**
 * Demo base zones for the five pilot locations. In production these are drawn by an admin
 * in Zone Studio; here they are circles around surveyed points so tests are reproducible.
 */
export interface DemoLocation { id: string; name: string; state: string; tz: string; lat: number; lon: number; authority: string; zones: Zone[] }

const z = (loc: string, id: string, name: string, kind: ZoneKind, lat: number, lon: number, r: number, baseRisk: number, extra: Partial<Zone> = {}): Zone => ({
  id: `${loc}:${id}`, locationId: loc, layer: 'base', kind, name, baseRisk,
  geom: turf.circle([lon, lat], r / 1000, { units: 'kilometers', steps: 48 }).geometry, ...extra,
})
const M = { marine: true }

export const demoLocations: DemoLocation[] = [
  { id: 'nit_silchar', name: 'NIT Silchar', state: 'Assam', tz: 'Asia/Kolkata', lat: 24.7577, lon: 92.7923, authority: 'Cachar Police Control Room', zones: [
    z('nit_silchar', 'campus', 'Campus safe boundary', 'boundary', 24.7577, 92.7923, 500, 1, { insideMeansSafe: true }),
    z('nit_silchar', 'hostel', 'Hostel zone (night curfew)', 'boundary', 24.7565, 92.7940, 120, 1, { insideMeansSafe: true }),
    z('nit_silchar', 'pond', 'Campus pond edge', 'water_edge', 24.7590, 92.7905, 40, 2),
    z('nit_silchar', 'flood', 'Low-lying stretch, Silchar–Hailakandi road', 'flood_route', 24.7500, 92.8050, 150, 1),
  ] },
  { id: 'kovalam', name: 'Kovalam', state: 'Kerala', tz: 'Asia/Kolkata', lat: 8.3830, lon: 76.9790, authority: 'Kovalam Police Station', zones: [
    z('kovalam', 'deep', 'Deep sea', 'deep_sea', 8.3800, 76.9700, 500, 6, M),
    z('kovalam', 'noswim', 'Lighthouse Beach no-swim buffer', 'no_swim', 8.3832, 76.9786, 60, 3, M),
    z('kovalam', 'rocks', 'Lighthouse rocks', 'rocks', 8.3822, 76.9800, 45, 2),
    z('kovalam', 'hawa', 'Hawa Beach promenade', 'promenade', 8.3868, 76.9754, 450, 1),
    z('kovalam', 'samudra', 'Samudra Beach no-swim', 'no_swim', 8.4000, 76.9720, 70, 3, M),
  ] },
  { id: 'puri', name: 'Puri', state: 'Odisha', tz: 'Asia/Kolkata', lat: 19.7985, lon: 85.8250, authority: 'Puri Sea Beach Police Station', zones: [
    z('puri', 'highwave', 'Golden Beach waterline (high-wave)', 'waterline', 19.7960, 85.8290, 35, 3, M),
    z('puri', 'waterline', 'Golden Beach waterline', 'waterline', 19.7965, 85.8283, 35, 2),
    z('puri', 'drysand', 'Golden Beach dry sand', 'promenade', 19.7952, 85.8298, 25, 1),
    z('puri', 'swargadwar', 'Swargadwar promenade', 'promenade', 19.8005, 85.8205, 250, 1),
    z('puri', 'chakra', 'Chakratirtha isolated stretch', 'waterline', 19.8010, 85.8410, 80, 3, M),
    z('puri', 'grandroad', 'Grand Road (crowd)', 'market', 19.8050, 85.8180, 400, 1),
  ] },
  { id: 'shillong', name: 'Shillong', state: 'Meghalaya', tz: 'Asia/Kolkata', lat: 25.5740, lon: 91.8850, authority: 'East Khasi Hills Police Control Room', zones: [
    z('shillong', 'laitlum', 'Laitlum cliff trail', 'trail', 25.4645, 91.9690, 400, 2),
    z('shillong', 'elephant', 'Elephant Falls edge', 'cliff', 25.5380, 91.8224, 60, 3),
    z('shillong', 'peak', 'Shillong Peak edge', 'cliff', 25.5333, 91.8750, 80, 3),
    z('shillong', 'sohra', 'Shillong–Sohra landslide stretch', 'landslide_road', 25.4800, 91.8500, 600, 1),
    z('shillong', 'bazaar', 'Police Bazaar', 'market', 25.5740, 91.8850, 200, 0),
    z('shillong', 'wards', 'Ward’s Lake path', 'promenade', 25.5760, 91.8880, 150, 1),
  ] },
  { id: 'mumbai', name: 'Mumbai', state: 'Maharashtra', tz: 'Asia/Kolkata', lat: 19.0988, lon: 72.8264, authority: 'Juhu Police Station', zones: [
    z('mumbai', 'tide', 'Juhu high-tide zone', 'waterline', 19.0975, 72.8255, 60, 2, M),
    z('mumbai', 'juhu', 'Juhu Beach central', 'promenade', 19.0992, 72.8268, 80, 1),
    z('mumbai', 'parapet', 'Marine Drive parapet edge', 'rocks', 18.9440, 72.8230, 30, 2, M),
    z('mumbai', 'tetrapods', 'Marine Drive tetrapods', 'rocks', 18.9445, 72.8222, 20, 5, M),
    z('mumbai', 'versova', 'Versova waterline', 'waterline', 19.1340, 72.8130, 80, 3, M),
    z('mumbai', 'bandstand', 'Bandstand promenade', 'promenade', 19.0450, 72.8190, 150, 1),
  ] },
]

export const SITE_TO_LOCATION: Record<string, string> = { nit_silchar: 'nit_silchar', kovalam: 'kovalam', puri: 'puri', shillong: 'shillong', mumbai_juhu: 'mumbai' }
export const locationById = (id: string) => demoLocations.find(l => l.id === (SITE_TO_LOCATION[id] ?? id))!
