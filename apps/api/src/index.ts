import { buildServer } from './server.js'
import { startConsumers } from './consumers.js'
import { env } from './config.js'

const app = await buildServer()
startConsumers()
await app.listen({ port: env.PORT, host: '0.0.0.0' })
