import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Role } from '@bhraman/shared'

declare module '@fastify/jwt' {
  interface FastifyJWT { user: { sub: string; role: Role; authorityId?: string; orgId?: string } }
}

export function guard(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    try { await req.jwtVerify() } catch { return reply.code(401).send({ error: 'unauthorized' }) }
    if (roles.length && !roles.includes(req.user.role)) return reply.code(403).send({ error: 'forbidden' })
  }
}
export const anyUser = guard()
export const admins = guard('super_admin', 'site_admin')
export const superAdmin = guard('super_admin')
export const authorityOrAdmin = guard('authority', 'super_admin', 'site_admin')

export type App = FastifyInstance
