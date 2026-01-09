import type { Job } from 'bullmq'
import { Queue } from 'bullmq'
import { QUEUES } from '@bhraman/shared'
import { q, redis } from '../env.js'

const evalQ = new Queue(QUEUES.evaluate, { connection: redis })

/** Deadline + 10 min grace passed. If still not checked in, re-score now (engine adds "check-in missed"). */
export async function checkinJob(job: Job<{ tripId: string; userId: string }>) {
  const [t] = await q(`SELECT checked_in_at, ended_at FROM trips WHERE id=$1`, [job.data.tripId])
  if (!t || t.checked_in_at || t.ended_at) return 'ok'
  await evalQ.add('user', { userId: job.data.userId, reason: 'checkin_missed' }, { jobId: `eval-${job.data.userId}-checkin-${job.data.tripId}`, priority: 1 })
  return 'missed'
}
