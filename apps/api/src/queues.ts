import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import { QUEUES } from '@bhraman/shared'
import { env } from './config.js'

export const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
const mk = (name: string) => new Queue(name, { connection: redis, defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000, attempts: 3, backoff: { type: 'exponential', delay: 2000 } } })
export const queues = {
  evaluate: mk(QUEUES.evaluate), escalation: mk(QUEUES.escalation), checkin: mk(QUEUES.checkin),
  voice: mk(QUEUES.voice),
}
