import { z } from 'zod'
import twilio from 'twilio'
import { afterVoiceCheck, type Level } from '@bhraman/engine'
import { authorityOrAdmin, type App } from '../auth.js'
import { q } from '../db.js'
import { setStatus } from '../services/incidents.js'
import { verifyChain } from '../services/hashchain.js'
import { redis } from '../queues.js'

export default async function incidentRoutes(app: App) {
  app.register(async scoped => {
    scoped.addHook('onRequest', authorityOrAdmin)

    /** Authority users only see incidents assigned to their node; admins see all. */
    scoped.get('/v1/incidents', async req => {
      const { status } = z.object({ status: z.string().optional() }).parse(req.query)
      const authority = req.user.role === 'authority' ? req.user.authorityId ?? '00000000-0000-0000-0000-000000000000' : null
      return q(`SELECT i.*, u.name AS user_name, ST_Y(i.pos) lat, ST_X(i.pos) lon FROM incidents i JOIN users u ON u.id=i.user_id
        WHERE ($1::text IS NULL OR i.status=$1) AND ($2::uuid IS NULL OR i.authority_id=$2) ORDER BY i.opened_at DESC LIMIT 200`, [status ?? null, authority])
    })

    scoped.get('/v1/incidents/:id', async (req, reply) => {
      const { id } = req.params as { id: string }
      const [i] = await q(`SELECT i.*, u.name AS user_name, u.phone, ST_Y(i.pos) lat, ST_X(i.pos) lon FROM incidents i JOIN users u ON u.id=i.user_id WHERE i.id=$1`, [id])
      if (!i) return reply.code(404).send({ error: 'not found' })
      if (req.user.role === 'authority' && i.authority_id !== req.user.authorityId) return reply.code(403).send({ error: 'forbidden' })
      const events = await q(`SELECT * FROM incident_events WHERE incident_id=$1 ORDER BY id`, [id])
      const trail = await q(`SELECT EXTRACT(EPOCH FROM t)*1000 t, ST_Y(pos) lat, ST_X(pos) lon FROM pings WHERE user_id=$1 AND t BETWEEN $2::timestamptz - interval '30 minutes' AND now() ORDER BY t`, [i.user_id, i.opened_at])
      return { incident: i, events, trail, chainValid: verifyChain(events as any) }
    })

    for (const s of ['acknowledged', 'dispatched', 'resolved', 'false_alarm'] as const)
      scoped.post(`/v1/incidents/:id/${s === 'acknowledged' ? 'ack' : s === 'dispatched' ? 'dispatch' : s === 'resolved' ? 'resolve' : 'false-alarm'}`, async req => {
        const { note } = z.object({ note: z.string().optional() }).parse(req.body ?? {})
        return setStatus((req.params as any).id, s, `${req.user.role}:${req.user.sub}`, note)
      })
  })

  /**
   * Twilio <Gather input="speech"> callback for the AI check-call.
   * The worker places the call; the person's answer lands here and decides whether the ladder continues.
   */
  app.post('/v1/voice/twilio/:incidentId', async (req, reply) => {
    const { incidentId } = req.params as { incidentId: string }
    const body = req.body as Record<string, string>
    const said = (body.SpeechResult ?? '').toLowerCase()
    const outcome = /help|bachao|emergency|no\b|not ok|danger/.test(said) ? 'needs_help' : /ok|okay|fine|safe|theek|haan|yes/.test(said) ? 'answered_ok' : 'unanswered'
    const [i] = await q(`SELECT level FROM incidents WHERE id=$1`, [incidentId])
    const decision = i ? afterVoiceCheck(i.level as Level, outcome) : 'continue'
    await redis.set(`voice:${incidentId}`, outcome, 'EX', 3600)
    if (decision === 'stop') await setStatus(incidentId, 'false_alarm', 'voice', `answered: "${said}"`)
    const vr = new twilio.twiml.VoiceResponse()
    vr.say({ voice: 'Polly.Aditi' }, decision === 'stop' ? 'Thank you. Stay safe. We have cancelled the alert.' : 'Help is being alerted now. Stay where you are if it is safe.')
    reply.type('text/xml').send(vr.toString())
  })
}
