import type { Job } from 'bullmq'
import twilio from 'twilio'
import { Queue } from 'bullmq'
import { QUEUES } from '@bhraman/shared'
import { env, redis } from '../env.js'

const tw = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null
const evalQ = new Queue(QUEUES.evaluate, { connection: redis })

/**
 * AI safety check-call. Asks one question in English + Hindi, listens (speech), and posts the answer to the API,
 * which decides stop / continue. If nobody answers within 90 s the call counts as unanswered (+3 in the engine).
 */
export async function voiceJob(job: Job<{ incidentId: string; phone: string; name?: string }>) {
  const { incidentId, phone, name } = job.data
  const vr = new twilio.twiml.VoiceResponse()
  const g = vr.gather({ input: ['speech'], language: 'en-IN', hints: 'okay, fine, safe, help, theek hoon, bachao', speechTimeout: 'auto', timeout: 8,
    action: `${env.API_PUBLIC_URL}/v1/voice/twilio/${incidentId}`, method: 'POST' })
  g.say({ voice: 'Polly.Aditi' }, `Hi ${name ?? ''}, this is Bhraman safety. Are you okay? Say okay, or say help.`)
  g.say({ voice: 'Polly.Aditi', language: 'hi-IN' }, 'Kya aap theek hain? Theek hoon boliye, ya madad boliye.')
  vr.say({ voice: 'Polly.Aditi' }, 'We did not hear you. We are alerting your contacts.')

  if (tw && env.TWILIO_FROM) await tw.calls.create({ to: phone, from: env.TWILIO_FROM, twiml: vr.toString(), timeout: 30 })
  else console.info(`[voice:dev] would call ${phone} for incident ${incidentId}`)

  // decide "unanswered" after 90 s if the API has not recorded an outcome
  await new Promise(r => setTimeout(r, 90_000))
  const outcome = await redis.get(`voice:${incidentId}`)
  if (!outcome) {
    await redis.set(`voice:${incidentId}`, 'unanswered', 'EX', 3600)
    const userId = (await redis.get(`incident-user:${incidentId}`)) ?? undefined
    if (userId) await evalQ.add('user', { userId, reason: 'voice_unanswered' }, { priority: 1 })
  }
  return outcome ?? 'unanswered'
}
