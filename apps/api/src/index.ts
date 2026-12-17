import path from 'node:path'
import { buildServer } from './server.js'
import { startConsumers } from './consumers.js'
import { env } from './config.js'

if (env.OTP_MODE === 'demo') console.warn('[bhraman] OTP_MODE=demo: logins accept a fixed code. Never enable with real public users.')
if (env.OTP_MODE === 'demo' && !env.DEMO_OTP_CODE) throw new Error('OTP_MODE=demo needs DEMO_OTP_CODE (6 digits)')

const app = await buildServer()
startConsumers()
await app.listen({ port: env.PORT, host: '0.0.0.0' })

// Single-service deployments (e.g. one free Render web service): run the BullMQ workers in this process.
if (env.EMBED_WORKER) await import(path.resolve(import.meta.dirname, '../../worker/dist/index.js'))
