import { z } from 'zod'

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  PUBLIC_WEB_URL: z.string().default('http://localhost:5173'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_VERIFY_SID: z.string().optional(),
  TWILIO_FROM: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  OTP_MODE: z.enum(['twilio', 'demo']).default('twilio'),   // demo = fixed code, no SMS. Never use with real public users.
  DEMO_OTP_CODE: z.string().regex(/^\d{6}$/).optional(),
  DEMO_PHONES: z.string().default(''),                       // comma list; empty = any phone may use the demo code
  SEED_ADMIN_PHONE: z.string().optional(),
  SEED_ON_BOOT: z.enum(['0','1','true','false']).default('false').transform(v => v === '1' || v === 'true'),
  EMBED_WORKER: z.enum(['0','1','true','false']).default('false').transform(v => v === '1' || v === 'true'),           // run BullMQ workers inside the API process (single free service)
  WEB_DIR: z.string().optional(),                            // serve the built web app from this directory
  REPLAY_TOKEN: z.string().optional(),            // enables /v1/replay for the harness
})

export const env = Env.parse(process.env)
export const isDev = env.NODE_ENV !== 'production'
