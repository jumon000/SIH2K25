-- Bhraman core schema · PostgreSQL 16 + PostGIS 3
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Tenancy: who owns what (us today, a state govt tomorrow) ───────────────────────
CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('operator','state','district','police','campus')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jurisdictions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id),
  name        text NOT NULL,
  area        geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX jurisdictions_area_gix ON jurisdictions USING gist(area);

-- Police stations, district control rooms, lifeguard posts …
CREATE TABLE authorities (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jurisdiction_id uuid REFERENCES jurisdictions(id),
  name          text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('police_station','control_room','lifeguard','district_admin','campus_security')),
  location      geometry(Point, 4326) NOT NULL,
  phone         text,
  sms           text,
  whatsapp      text,
  webhook_url   text,
  webhook_secret text,
  escalate_to   uuid REFERENCES authorities(id),   -- next node if not acknowledged
  ack_sla_sec   int NOT NULL DEFAULT 300
);
CREATE INDEX authorities_loc_gix ON authorities USING gist(location);

-- ── People ───────────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone       text UNIQUE NOT NULL,
  name        text,
  role        text NOT NULL DEFAULT 'user' CHECK (role IN ('user','guardian','site_admin','authority','super_admin')),
  org_id      uuid REFERENCES organizations(id),
  authority_id uuid REFERENCES authorities(id),
  is_minor    boolean NOT NULL DEFAULT false,
  push_token  text,
  lang        text NOT NULL DEFAULT 'en',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE emergency_contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  phone       text NOT NULL,
  relation    text,
  position    smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  UNIQUE (user_id, position)
);

CREATE TABLE groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, created_by uuid REFERENCES users(id));
CREATE TABLE group_members (group_id uuid REFERENCES groups(id) ON DELETE CASCADE, user_id uuid REFERENCES users(id) ON DELETE CASCADE, guardian boolean DEFAULT false, PRIMARY KEY (group_id, user_id));

-- ── Places & zones ───────────────────────────────────────────────────────────────
CREATE TABLE locations (
  id          text PRIMARY KEY,                       -- slug, e.g. 'kovalam'
  org_id      uuid REFERENCES organizations(id),
  name        text NOT NULL,
  state       text,
  tz          text NOT NULL DEFAULT 'Asia/Kolkata',
  center      geometry(Point, 4326) NOT NULL,
  google_place_id text,
  coastal     boolean NOT NULL DEFAULT false,
  live        boolean NOT NULL DEFAULT false,          -- AI takes over once base zones are drawn
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One table, three layers. base = admin-drawn & permanent; ai = engine adjustments; override = admin edits on top.
CREATE TABLE zones (
  id          text PRIMARY KEY,
  location_id text NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  layer       text NOT NULL CHECK (layer IN ('base','ai','override')),
  kind        text NOT NULL,
  name        text NOT NULL,
  base_risk   smallint NOT NULL DEFAULT 0,
  geom        geometry(Geometry, 4326) NOT NULL,
  marine      boolean NOT NULL DEFAULT false,
  inside_means_safe boolean NOT NULL DEFAULT false,
  parent_id   text REFERENCES zones(id) ON DELETE CASCADE,
  buffer_m    real,
  risk_delta  smallint,
  no_entry    boolean NOT NULL DEFAULT false,
  locked      boolean NOT NULL DEFAULT false,
  valid_from  timestamptz,
  valid_to    timestamptz,
  reason      text,
  source      text,                                   -- 'admin:<uid>' | 'rules' | 'news:<url>' | 'INCOIS' …
  version     int NOT NULL DEFAULT 1,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_never_base CHECK (NOT (layer = 'ai' AND parent_id IS NULL AND base_risk > 6))
);
CREATE INDEX zones_geom_gix ON zones USING gist(geom);
CREATE INDEX zones_loc_layer ON zones(location_id, layer);
CREATE INDEX zones_valid ON zones(valid_to) WHERE valid_to IS NOT NULL;

-- The AI may never write to a base row: enforced in the database, not just the app.
CREATE OR REPLACE FUNCTION guard_base_zone() RETURNS trigger AS $$
BEGIN
  IF (TG_OP IN ('UPDATE','DELETE')) AND OLD.layer = 'base' AND current_setting('bhraman.actor', true) = 'ai' THEN
    RAISE EXCEPTION 'AI cannot modify base zone %', OLD.id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER zones_guard BEFORE UPDATE OR DELETE ON zones FOR EACH ROW EXECUTE FUNCTION guard_base_zone();

CREATE TABLE zone_audit (
  id          bigserial PRIMARY KEY,
  zone_id     text NOT NULL,
  action      text NOT NULL,          -- create | update | delete | lock | unlock
  actor       text NOT NULL,          -- user uuid | 'ai'
  before      jsonb,
  after       jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);

-- ── Conditions & signals (also powers historical replay) ─────────────────────────
CREATE TABLE conditions_hourly (
  location_id text REFERENCES locations(id) ON DELETE CASCADE,
  hour        timestamptz NOT NULL,
  precip_mm   real, day_precip_mm real, gust_kmh real, temp_c real, weather_code smallint,
  wave_m      real, wave_max_m real, tide_m real, sunset time,
  source      text NOT NULL DEFAULT 'open-meteo',
  PRIMARY KEY (location_id, hour)
);

CREATE TABLE official_alerts (
  id          text PRIMARY KEY,                       -- CAP identifier
  source      text NOT NULL,                          -- IMD | INCOIS | NDMA | DISTRICT
  kind        text NOT NULL,
  severity    smallint NOT NULL,
  area        geometry(Geometry, 4326),
  valid_from  timestamptz, valid_to timestamptz,
  headline    text, raw jsonb
);
CREATE INDEX official_alerts_area_gix ON official_alerts USING gist(area);

CREATE TABLE news_items (
  id          text PRIMARY KEY,                       -- sha1(url)
  url         text NOT NULL, title text NOT NULL, published_at timestamptz, source text,
  extracted   jsonb,                                  -- LLM output: hazard, place, severity, confidence
  zone_id     text REFERENCES zones(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','ignored','advisory','approved','rejected'))
);

-- ── Movement ─────────────────────────────────────────────────────────────────────
CREATE TABLE trips (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id text REFERENCES locations(id),
  title       text,
  mode        text NOT NULL DEFAULT 'walk',
  corridor    geometry(Polygon, 4326),
  checkin_at  timestamptz,
  checked_in_at timestamptz,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz
);
CREATE INDEX trips_active ON trips(user_id) WHERE ended_at IS NULL;

CREATE TABLE pings (
  user_id     uuid NOT NULL,
  t           timestamptz NOT NULL,
  pos         geometry(Point, 4326) NOT NULL,
  acc         real, battery smallint, sos boolean DEFAULT false,
  PRIMARY KEY (user_id, t)
) PARTITION BY RANGE (t);
CREATE TABLE pings_default PARTITION OF pings DEFAULT;
CREATE INDEX pings_pos_gix ON pings USING gist(pos);

CREATE TABLE share_links (
  token       text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Incidents ────────────────────────────────────────────────────────────────────
CREATE TABLE incidents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  location_id text REFERENCES locations(id),
  authority_id uuid REFERENCES authorities(id),
  level       text NOT NULL,
  score       smallint NOT NULL,
  reasons     text[] NOT NULL,
  components  jsonb NOT NULL,
  zone_id     text,
  pos         geometry(Point, 4326) NOT NULL,
  status      text NOT NULL DEFAULT 'open',
  opened_at   timestamptz NOT NULL DEFAULT now(),
  acked_at    timestamptz, resolved_at timestamptz,
  replay_case text                                     -- set when created by the replay harness
);
CREATE INDEX incidents_open ON incidents(status, opened_at DESC);

-- Append-only, hash-chained timeline (tamper-evident evidence trail)
CREATE TABLE incident_events (
  id          bigserial PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  at          timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}',
  prev_hash   text,
  hash        text NOT NULL
);
