import { Server } from 'socket.io'
import type { FastifyInstance } from 'fastify'
import { createAdapter } from '@socket.io/redis-adapter'
import { redis } from './queues.js'
import { env } from './config.js'

export let io: Server

/** Socket.IO on the same HTTP server. Rooms: user:<id> · admin · authority:<id> · location:<id>. Redis adapter → horizontal scale. */
export function attachRealtime(app: FastifyInstance) {
  io = new Server(app.server, { cors: { origin: env.CORS_ORIGINS.split(',') }, path: '/rt' })
  io.adapter(createAdapter(redis.duplicate(), redis.duplicate()))
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string
      const user = app.jwt.verify<{ sub: string; role: string; authorityId?: string }>(token)
      socket.data.user = user
      next()
    } catch { next(new Error('unauthorized')) }
  })
  io.on('connection', socket => {
    const u = socket.data.user
    socket.join(`user:${u.sub}`)
    if (u.role === 'super_admin' || u.role === 'site_admin') socket.join('admin')
    if (u.role === 'authority' && u.authorityId) socket.join(`authority:${u.authorityId}`)
    socket.on('watch:location', (id: string) => socket.join(`location:${id}`))
  })
}

export const emit = (room: string, ev: string, data: unknown) => io?.to(room).emit(ev, data)
