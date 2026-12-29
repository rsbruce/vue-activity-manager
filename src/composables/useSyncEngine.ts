import { ref } from 'vue'
import { SyncEngine, type SyncResult, type SyncOptions } from 'single-player-sync'
import { CapacitorSQLiteAdapter } from '@/db/CapacitorSQLiteAdapter'
import { rewritePositionalInserts } from '../db/rewriteInserts'
import { setDb } from '@/db'
import { getAccessToken, refreshAccess } from '@/data/authClient'
import { v1 } from 'activity-manager-schemas'
import { makeRowTransforms } from '@/crypto/syncTransforms'
import { useEncryption } from '@/composables/useEncryption'

// The schema comes from the activity-manager-schemas package, shared with the
// sync server, so there is one copy of it.
const SCHEMA_ID = v1.schemaId
const SCHEMA_SQL = v1.schema

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  if (typeof e === 'object' && e !== null) {
    const obj = e as Record<string, unknown>
    // SQLite WASM worker error shape: { result: { message: '...' } }
    const result = obj.result as Record<string, unknown> | undefined
    if (typeof result?.message === 'string') return result.message
    if (typeof obj.message === 'string') return obj.message
    return JSON.stringify(obj)
  }
  return String(e)
}

// Tables probed to decide whether this is a fresh install. Join tables are
// omitted — they can't have rows unless one of these does.
const EMPTY_PROBE_TABLES = [
  'projects', 'project_categories', 'objectives', 'tasks', 'events',
  'people', 'people_groups', 'reminders', 'journal_entries',
]

// Named after the schema id, so a 1.0 database never opens (or overwrites)
// the 0.x one, which is called activity-manager-<userId>. Also names the
// account's stored data key (useEncryption).
export function databaseName(userId: string): string {
  return `${SCHEMA_ID}-${userId}`
}

let adapter: CapacitorSQLiteAdapter | null = null
let engine: SyncEngine | null = null
let currentUserId: string | null = null
let registered = false

const isReady = ref(false)
const status = ref('')
const isDbEmpty = ref(false)
const syncStatus = ref<'idle' | 'syncing' | 'success' | 'failed'>('idle')
const syncError = ref('')

let resolveReady!: () => void
export const ready: Promise<void> = new Promise((r) => {
  resolveReady = r
})

export function useSyncEngine() {

  // Local-only boot: opens the DB and applies the schema. Deliberately makes
  // no network calls — with existing data the app must render immediately,
  // even offline. Server registration happens lazily on first sync().
  async function init(userId: string) {
    if (isReady.value && currentUserId === userId) return

    status.value = 'Initializing SQLite...'

    adapter = await CapacitorSQLiteAdapter.open(databaseName(userId))
    await adapter.exec(SCHEMA_SQL)

    setDb(adapter)

    // The listed columns are encrypted on the way out and decrypted on the way in.
    const encryption = useEncryption()
    engine = new SyncEngine(adapter, SCHEMA_ID, makeRowTransforms(() => encryption.dataKey(), v1.encryptedColumns))
    await engine.init()

    const probe = EMPTY_PROBE_TABLES
      .map((t) => `EXISTS(SELECT 1 FROM "${t}")`)
      .join(' OR ')
    const rows = await adapter.query<{ has_data: number }>(`SELECT (${probe}) AS has_data`)
    isDbEmpty.value = !rows[0]?.has_data

    currentUserId = userId
    isReady.value = true
    status.value = 'Ready'
    resolveReady()
  }

  // Register user DB on server. 409 = already exists, that's fine. The server
  // derives the real identity from the token, so user_id here is ignored by an
  // auth-enforcing server (still sent for the transition/no-auth case).
  async function ensureRegistered(serverUrl: string, userId: string, accessToken: string) {
    if (registered) return
    const res = await fetch(`${serverUrl}/databases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ user_id: userId, schema_id: SCHEMA_ID }),
    })
    if (res.ok || res.status === 409) {
      registered = true
      return
    }
    const body = await res.json().catch(() => ({}))
    const error = new Error(`Server registration failed (${res.status}): ${body.error ?? res.statusText}`) as Error & {
      status?: number
    }
    error.status = res.status
    throw error
  }

  async function query<T = Record<string, unknown>>(sql: string): Promise<T[]> {
    if (!adapter) throw new Error('Not initialized')
    return adapter.query<T>(sql)
  }

  async function exec(sql: string): Promise<void> {
    if (!adapter) throw new Error('Not initialized')
    return adapter.exec(rewritePositionalInserts(sql))
  }

  async function sync(serverUrl: string, userId: string, options?: SyncOptions): Promise<SyncResult> {
    if (!engine) throw new Error('Not initialized')
    if (syncStatus.value === 'syncing') return { pushed: 0, pulled: 0 }
    syncStatus.value = 'syncing'
    syncError.value = ''
    try {
      const result = await runSync(serverUrl, userId, options)
      if (result.pulled > 0) isDbEmpty.value = false
      syncStatus.value = 'success'
      return result
    } catch (e) {
      syncError.value = errorMessage(e)
      syncStatus.value = 'failed'
      throw e
    }
  }

  // Runs a sync with the current access token; on a 401 it refreshes once and
  // retries. A missing/dead session surfaces as an error (the SyncIndicator
  // shows it; the user re-logs in via /sync-settings).
  async function runSync(serverUrl: string, userId: string, options?: SyncOptions, retried = false): Promise<SyncResult> {
    let token = await getAccessToken()
    if (!token) {
      token = await refreshAccess()
      if (!token) throw new Error('Not signed in')
    }
    try {
      await ensureRegistered(serverUrl, userId, token)
      return await engine!.sync(serverUrl, userId, token, options)
    } catch (e) {
      const status = (e as { status?: number }).status
      if (!retried && status === 401) {
        const fresh = await refreshAccess()
        if (!fresh) throw new Error('Session expired — sign in again')
        return runSync(serverUrl, userId, options, true)
      }
      throw e
    }
  }

  return { isReady, status, isDbEmpty, syncStatus, syncError, init, query, exec, sync, errorMessage }
}
