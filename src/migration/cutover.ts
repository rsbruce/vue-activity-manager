// The 0.x → 1.0 cutover on a device: finding the 0.x database and converting
// it into the open (1.0) one. The 0.x database is kept.
//
// Signed in, the 0.x database is first synced with the server's 0.x copy, as
// the 0.x app would, so the conversion starts from the account's latest data
// rather than whatever this device last saw. That sync is the only write to
// the 0.x database; the conversion itself only reads it.
//
// When it runs is decided in App.vue:
//   signed out   at start-up, if the 1.0 database is empty and the 0.x one has data
//   signed in    on "Set up encryption", if the 1.0 database is empty and the 0.x one
//                has data. Set-up is only offered once a sync has confirmed the server
//                has no key row, so an account another device has already converted
//                unlocks and pulls instead.

import { query, exec, transaction } from '@/db'
import { CapacitorSQLiteAdapter } from '@/db/CapacitorSQLiteAdapter'
import { SyncEngine } from 'single-player-sync'
import { getAccessToken, refreshAccess } from '@/data/authClient'
import { convertFromV0, type ConversionReport } from './fromV0'

const SERVER_URL = import.meta.env.VITE_SYNC_URL
/** The schema id 0.x apps sync under; the server still serves it. */
const V0_SCHEMA_ID = 'activity_manager_v1'

/** 0.x named its databases activity-manager-<username>, or activity-manager-local when signed out. */
export const v0DatabaseName = (userId: string) => `activity-manager-${userId}`

// Tables whose rows anyone would miss. Habits aren't converted, so a 0.x
// database holding only habits doesn't count.
const PROBE_TABLES = ['project_categories', 'projects', 'objectives', 'tasks', 'events', 'people', 'people_groups', 'reminders']

/** Whether this device has a 0.x database for `userId`. Signed in, that's enough: syncing it brings the account's data in. */
export const hasV0Database = (userId: string) => CapacitorSQLiteAdapter.exists(v0DatabaseName(userId))

/** Whether this device has a 0.x database for `userId` with live data in it. */
export async function hasV0Data(userId: string): Promise<boolean> {
  const name = v0DatabaseName(userId)
  if (!(await CapacitorSQLiteAdapter.exists(name))) return false
  const source = await CapacitorSQLiteAdapter.open(name)
  try {
    const tables = new Set((await source.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => t.name))
    for (const t of PROBE_TABLES) {
      if (!tables.has(t)) continue
      if ((await source.query(`SELECT 1 FROM "${t}" WHERE deleted_at IS NULL LIMIT 1`)).length) return true
    }
    return false
  } finally {
    await source.close()
  }
}

/**
 * Converts `userId`'s 0.x database into the open 1.0 database, in one
 * transaction. With `syncFirst` (signed in), the 0.x database is synced first,
 * and a failed sync stops the conversion rather than converting stale data.
 */
export async function convertV0Database(userId: string, { syncFirst }: { syncFirst: boolean }): Promise<ConversionReport> {
  const source = await CapacitorSQLiteAdapter.open(v0DatabaseName(userId))
  try {
    if (syncFirst) await syncV0(source, userId)
    let report!: ConversionReport
    await transaction(async () => {
      await exec('PRAGMA defer_foreign_keys = ON')
      report = await convertFromV0(source, { query, exec })
    })
    return report
  } finally {
    await source.close()
  }
}

async function syncV0(source: CapacitorSQLiteAdapter, userId: string): Promise<void> {
  const engine = new SyncEngine(source, V0_SCHEMA_ID)
  await engine.init()
  const attempt = async (token: string | null) => {
    if (!token) throw new Error('Not signed in')
    return engine.sync(SERVER_URL, userId, token)
  }
  try {
    try {
      await attempt((await getAccessToken()) ?? (await refreshAccess()))
    } catch (e) {
      if ((e as { status?: number }).status !== 401) throw e
      await attempt(await refreshAccess())
    }
  } catch (e) {
    throw new Error(`Couldn't sync your data from the previous version first, so nothing was converted: ${e instanceof Error ? e.message : String(e)}`)
  }
}
