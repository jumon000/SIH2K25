import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import { eventPayload } from '@bhraman/shared'

/** Append an incident event whose hash covers the previous one → tamper-evident timeline (exportable for an FIR). */
export async function appendEvent(c: PoolClient, incidentId: string, kind: string, detail: Record<string, unknown>) {
  const prev = (await c.query(`SELECT hash FROM incident_events WHERE incident_id=$1 ORDER BY id DESC LIMIT 1`, [incidentId])).rows[0]?.hash ?? null
  const at = new Date().toISOString()
  const hash = createHash('sha256').update(eventPayload(prev, incidentId, kind, detail, at)).digest('hex')
  await c.query(`INSERT INTO incident_events(incident_id, at, kind, detail, prev_hash, hash) VALUES ($1,$2,$3,$4,$5,$6)`, [incidentId, at, kind, detail, prev, hash])
  return hash
}

export function verifyChain(events: { incident_id: string; kind: string; detail: unknown; at: Date | string; prev_hash: string | null; hash: string }[]) {
  let prev: string | null = null
  for (const e of events) {
    const at = new Date(e.at).toISOString()
    const h: string = createHash('sha256').update(eventPayload(prev, e.incident_id, e.kind, e.detail, at)).digest('hex')
    if (e.prev_hash !== prev || h !== e.hash) return false
    prev = e.hash
  }
  return true
}
