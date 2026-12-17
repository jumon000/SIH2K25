import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import formbody from '@fastify/formbody'
import fstatic from '@fastify/static'
import { ZodError } from 'zod'
import { env } from './config.js'
import { attachRealtime } from './realtime.js'
import publicRoutes from './routes/public.js'
import userRoutes from './routes/user.js'
import adminRoutes from './routes/admin.js'
import incidentRoutes from './routes/incidents.js'
import replayRoutes from './routes/replay.js'

export async function buildServer() {
  const app = Fastify({ logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' }, trustProxy: true })
  await app.register(cors, { origin: env.CORS_ORIGINS.split(',') })
  await app.register(jwt, { secret: env.JWT_SECRET })
  await app.register(rateLimit, { global: false })
  await app.register(formbody)                      // Twilio posts form-encoded
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'validation', issues: err.issues })
    const e = err as Error & { statusCode?: number }; app.log.error(e); return reply.code(e.statusCode ?? 500).send({ error: e.message })
  })
  await app.register(publicRoutes)
  await app.register(userRoutes)
  await app.register(adminRoutes)
  await app.register(incidentRoutes)
  await app.register(replayRoutes)
  if (env.WEB_DIR) await app.register(fstatic, { root: env.WEB_DIR })   // built web app, same origin as the API
  attachRealtime(app)
  return app
}
