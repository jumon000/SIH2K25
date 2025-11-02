import type { Feature, Polygon, MultiPolygon, LineString, MultiLineString } from 'geojson'

export type Level = 'SAFE' | 'ADVISORY' | 'WARNING' | 'CRITICAL'

/** Weather + sea state at one place and hour (Open-Meteo archive / forecast shape). */
export interface Conditions {
  hour_precip: number      // mm in the hour
  day_precip: number       // mm for the day
  gust: number             // km/h, 10 m gusts
  temp: number             // °C
  sunset: string           // "HH:MM" local
  sky?: string             // human label from WMO code
  code?: number            // WMO weather code
  wave?: number            // m, hourly significant wave height (coastal only)
  wave_max?: number        // m, daily max
  tide?: number            // m, sea level vs MSL
  alerts?: OfficialAlert[] // IMD / INCOIS / NDMA SACHET alerts in force
}

export interface OfficialAlert {
  source: 'IMD' | 'INCOIS' | 'NDMA' | 'DISTRICT'
  kind: 'high_wave' | 'rip_current' | 'heavy_rain' | 'landslide' | 'cyclone' | 'flood' | 'heat' | 'other'
  severity: 1 | 2 | 3
  validTo: string
}

export type ZoneKind =
  | 'deep_sea' | 'no_swim' | 'waterline' | 'rocks' | 'cliff' | 'trail' | 'water_edge'
  | 'landslide_road' | 'flood_route' | 'campus' | 'promenade' | 'market' | 'boundary' | 'custom'

export type ZoneLayer = 'base' | 'ai' | 'override'
export type ZoneGeom = Polygon | MultiPolygon | LineString | MultiLineString

/** One zone row. `base` is drawn by an admin and is immutable to the AI. */
export interface Zone {
  id: string
  locationId: string
  layer: ZoneLayer
  kind: ZoneKind
  name: string
  baseRisk: number                 // 0..5 points contributed while inside
  geom: Feature<ZoneGeom>['geometry']
  marine?: boolean                 // sea-state applies (no_swim, waterline, rocks…)
  insideMeansSafe?: boolean        // boundary zones: risk is *leaving* them
  parentId?: string                // AI adjustments point to the base zone they modify
  bufferM?: number                 // AI expansion applied on top of parent
  riskDelta?: number               // AI / override risk change
  validFrom?: string
  validTo?: string
  reason?: string
  source?: string
  locked?: boolean                 // admin lock: AI may not alter
  noEntry?: boolean                // override: whole zone closed
}

export interface Ping {
  userId: string
  t: number            // epoch ms
  lat: number
  lon: number
  acc?: number         // GPS accuracy m
  battery?: number     // 0..100
  sos?: boolean
}

export interface Itinerary { corridor: Feature<Polygon>['geometry']; mode: 'walk' | 'vehicle' }

export interface UserContext {
  userId: string
  checkinDeadline?: number      // epoch ms
  checkedIn?: boolean
  itinerary?: Itinerary
  groupId?: string
  voiceCheck?: 'pending' | 'answered_ok' | 'unanswered'
}

export interface Signal { key: string; points: number; label: string }

export interface Evaluation {
  score: number
  level: Level
  components: { base: number; night: number; weather: number; behaviour: number }
  reasons: string[]
  signals: Signal[]
  zone?: { id: string; name: string; kind: ZoneKind }
}
