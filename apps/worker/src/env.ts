import { z } from 'zod'
import pg from 'pg'
import { Redis } from 'ioredis'
import { Emitter } from '@socket.io/redis-emitter'

export const env = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  API_PUBLIC_URL: z.string().default('http://localhost:8080'),
  PUBLIC_WEB_URL: z.string().default('http://localhost:5173'),
  TWILIO_ACCOUNT_SID: z.string().optional(), TWILIO_AUTH_TOKEN: z.string().optional(), TWILIO_FROM: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(), VAPID_PRIVATE_KEY: z.string().optional(), VAPID_SUBJECT: z.string().default('mailto:ops@bhraman.app'),
  LLM_API_KEY: z.string().optional(),                     // Anthropic API key for the news agent
  LLM_MODEL: z.string().default('claude-sonnet-5-5'),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  NEWS_AUTO_APPLY_CONFIDENCE: z.coerce.number().default(0.75),
}).parse(process.env)

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 })
export const q = async <T = any>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[]
export const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
/** Emit Socket.IO events from the worker into the API's rooms via Redis. */
export const io = new Emitter(redis.duplicate())

export async function asActor<T>(actor: string, fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await pool.connect()
  try { await c.query('BEGIN'); await c.query(`SELECT set_config('bhraman.actor',$1,true)`, [actor]); const r = await fn(c); await c.query('COMMIT'); return r }
  catch (e) { await c.query('ROLLBACK'); throw e } finally { c.release() }
}
