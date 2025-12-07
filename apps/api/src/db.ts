import pg from 'pg'
import { env } from './config.js'

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 20 })

export async function q<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
  const r = await pool.query<T>(text, params)
  return r.rows
}

/** Run fn in a transaction; `actor` is visible to the zone guard trigger (AI cannot touch base zones). */
export async function tx<T>(actor: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    await c.query(`SELECT set_config('bhraman.actor', $1, true)`, [actor])
    const out = await fn(c)
    await c.query('COMMIT')
    return out
  } catch (e) { await c.query('ROLLBACK'); throw e } finally { c.release() }
}
