/**
 * localStorage model (spec): boid, name, status, attempts.
 * Key versioned so legacy `ipo_boids` can be migrated once.
 */

export type PersistedBoidStatus = 'pending' | 'allotted' | 'not_allotted' | 'error'

export interface BoidRecord {
  boid: string
  name: string
  status: PersistedBoidStatus
  attempts: number
  lastMessage?: string
}

const STORAGE_KEY = 'ipo_boids_v2'
const LEGACY_KEY = 'ipo_boids'

function normalizeRow(raw: unknown): BoidRecord | null {
  if (typeof raw === 'string') {
    const boid = raw.replace(/\D/g, '')
    if (boid.length === 16) {
      return { boid, name: 'Unnamed', status: 'pending', attempts: 0 }
    }
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const boid = String(o.boid ?? '').replace(/\D/g, '')
  if (boid.length !== 16) return null
  let status: PersistedBoidStatus = 'pending'
  const s = o.status
  if (
    s === 'pending' ||
    s === 'allotted' ||
    s === 'not_allotted' ||
    s === 'error' ||
    s === 'not-allotted'
  ) {
    status = s === 'not-allotted' ? 'not_allotted' : s
  }
  const attempts = typeof o.attempts === 'number' && o.attempts >= 0 ? o.attempts : 0
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : 'Unnamed'
  const lastMessage = typeof o.lastMessage === 'string' ? o.lastMessage : undefined
  return { boid, name, status, attempts, lastMessage }
}

export function loadBoids(): BoidRecord[] {
  try {
    let raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const rows = parsed.map(normalizeRow).filter((x): x is BoidRecord => x != null)
    if (!localStorage.getItem(STORAGE_KEY) && rows.length) {
      saveBoids(rows)
    }
    return rows
  } catch {
    return []
  }
}

export function saveBoids(rows: BoidRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows))
  } catch {
    /* quota / private mode */
  }
}
