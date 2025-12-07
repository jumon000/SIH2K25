import fs from 'node:fs'
import path from 'node:path'
import { pool } from '../db.js'

/** Minimal forward-only migrator: runs migrations/*.sql in order, once each. */
const dir = path.resolve(import.meta.dirname, '../../migrations')
await pool.query(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, at timestamptz DEFAULT now())`)
const done = new Set((await pool.query(`SELECT name FROM _migrations`)).rows.map(r => r.name))
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  if (done.has(f)) continue
  console.log('→', f)
  await pool.query('BEGIN')
  await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'))
  await pool.query(`INSERT INTO _migrations(name) VALUES ($1)`, [f])
  await pool.query('COMMIT')
}
await pool.end()
