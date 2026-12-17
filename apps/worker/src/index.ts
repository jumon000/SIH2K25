import { Worker, Queue } from 'bullmq'
import { QUEUES } from '@bhraman/shared'
import { redis } from './env.js'
import { escalationJob } from './jobs/escalation.js'
import { checkinJob } from './jobs/checkin.js'
import { geofenceJob } from './jobs/geofence.js'
import { voiceJob } from './voice/checkCall.js'
import { ingestOpenMeteo } from './sources/openMeteo.js'
import { ingestSachet } from './sources/sachet.js'
import { ingestNews } from './sources/news.js'
import { newsAgentJob } from './agents/newsAgent.js'

const connection = redis
const ingest = new Queue(QUEUES.ingest, { connection })
const geofence = new Queue(QUEUES.geofence, { connection })

// Repeatable schedules (idempotent by jobId)
await ingest.add('weather', {}, { repeat: { every: 30 * 60_000 }, jobId: 'weather' })
await ingest.add('alerts', {}, { repeat: { every: 10 * 60_000 }, jobId: 'alerts' })
await ingest.add('news', {}, { repeat: { every: 60 * 60_000 }, jobId: 'news' })
await ingest.add('news-agent', {}, { repeat: { every: 60 * 60_000, offset: 10 * 60_000 }, jobId: 'news-agent' })
// run one ingest of each right away so conditions exist before the first schedule tick
for (const n of ['weather', 'alerts']) await ingest.add(`${n}-now`, {}, { removeOnComplete: true })
await geofence.add('recompute', {}, { repeat: { every: 15 * 60_000 }, jobId: 'geofence' })

const handlers: Record<string, () => Promise<unknown>> = { weather: ingestOpenMeteo, alerts: ingestSachet, news: ingestNews, 'news-agent': newsAgentJob }

new Worker(QUEUES.escalation, escalationJob, { connection, concurrency: 20 })
new Worker(QUEUES.checkin, checkinJob, { connection, concurrency: 10 })
new Worker(QUEUES.voice, voiceJob, { connection, concurrency: 20 })
new Worker(QUEUES.ingest, job => handlers[job.name.replace(/-now$/, '')](), { connection, concurrency: 2 })
new Worker(QUEUES.geofence, geofenceJob, { connection, concurrency: 1 })

console.log('bhraman worker up:', Object.values(QUEUES).filter(q => q !== 'evaluate').join(', '))
