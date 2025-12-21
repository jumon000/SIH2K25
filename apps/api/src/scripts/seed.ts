import { demoLocations } from '@bhraman/engine'
import { pool } from '../db.js'

/** Seeds the five pilot locations, their base zones, authority nodes and a super-admin (phone from SEED_ADMIN_PHONE). */
const c = await pool.connect()
try {
  await c.query('BEGIN')
  const org = (await c.query(`INSERT INTO organizations(name,kind) VALUES ('Bhraman Ops','operator') RETURNING id`)).rows[0].id
  for (const l of demoLocations) {
    await c.query(`INSERT INTO locations(id,org_id,name,state,tz,center,coastal,live) VALUES ($1,$2,$3,$4,$5,ST_SetSRID(ST_Point($6,$7),4326),$8,true)
      ON CONFLICT (id) DO NOTHING`, [l.id, org, l.name, l.state, l.tz, l.lon, l.lat, l.zones.some(z => z.marine)])
    for (const z of l.zones)
      await c.query(`INSERT INTO zones(id,location_id,layer,kind,name,base_risk,geom,marine,inside_means_safe,source)
        VALUES ($1,$2,'base',$3,$4,$5,ST_SetSRID(ST_GeomFromGeoJSON($6),4326),$7,$8,'seed') ON CONFLICT (id) DO NOTHING`,
        [z.id, l.id, z.kind, z.name, z.baseRisk, JSON.stringify(z.geom), !!z.marine, !!z.insideMeansSafe])
    await c.query(`INSERT INTO authorities(name,kind,location,ack_sla_sec) VALUES ($1,'police_station',ST_SetSRID(ST_Point($2,$3),4326),300)`, [l.authority, l.lon, l.lat])
  }
  if (process.env.SEED_ADMIN_PHONE)
    await c.query(`INSERT INTO users(phone,name,role,org_id) VALUES ($1,'Admin','super_admin',$2) ON CONFLICT (phone) DO UPDATE SET role='super_admin'`, [process.env.SEED_ADMIN_PHONE, org])
  await c.query('COMMIT')
  console.log(`seeded ${demoLocations.length} locations`)
} catch (e) { await c.query('ROLLBACK'); throw e } finally { c.release(); await pool.end() }
