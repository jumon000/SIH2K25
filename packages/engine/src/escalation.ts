import type { Level } from './types.js'

export type StepKind = 'push' | 'in_app' | 'voice_check' | 'sms_contacts' | 'authority' | 'district_control'
export interface Step { kind: StepKind; afterSec: number; label: string }

/** Escalation ladder per level. Delays are from the moment the level is first reached. */
export const LADDER: Record<Exclude<Level, 'SAFE'>, Step[]> = {
  ADVISORY: [{ kind: 'in_app', afterSec: 0, label: 'In-app advisory' }],
  WARNING: [
    { kind: 'push', afterSec: 0, label: 'Push to user' },
    { kind: 'voice_check', afterSec: 60, label: 'AI voice check-call' },
    { kind: 'sms_contacts', afterSec: 180, label: 'SMS + live link to contacts' },
    { kind: 'authority', afterSec: 300, label: 'Nearest authority' },
  ],
  CRITICAL: [
    { kind: 'push', afterSec: 0, label: 'Push to user' },
    { kind: 'voice_check', afterSec: 30, label: 'AI voice call' },
    { kind: 'sms_contacts', afterSec: 120, label: 'SMS + live link to contacts' },
    { kind: 'authority', afterSec: 120, label: 'Nearest authority (30-min trail)' },
    { kind: 'district_control', afterSec: 420, label: 'District control room if unacknowledged' },
  ],
}

/** Answer to the voice check decides whether the ladder continues. */
export function afterVoiceCheck(level: Level, outcome: 'answered_ok' | 'unanswered' | 'needs_help'): 'stop' | 'continue' {
  if (outcome === 'needs_help') return 'continue'
  if (outcome === 'answered_ok' && level !== 'CRITICAL') return 'stop'
  return 'continue'
}
