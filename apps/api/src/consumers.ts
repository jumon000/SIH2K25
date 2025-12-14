import { Worker } from 'bullmq'
import { QUEUES } from '@bhraman/shared'
import { redis } from './queues.js'
import { evaluateUser } from './services/evaluator.js'

/** The evaluate queue runs inside the API process (it needs the socket server for instant pushes). */
export function startConsumers() {
  return new Worker(QUEUES.evaluate, job => evaluateUser(job.data.userId), { connection: redis, concurrency: 50 })
}
