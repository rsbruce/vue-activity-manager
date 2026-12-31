// Copies this device's signed-out data into a new account's database, for
// someone who used the app without an account and then registers.
//
// Rows keep their ids and timestamps. The account's database has never synced,
// so its first full sync (after encryption is set up) pushes every row,
// encrypted like any other. The signed-out database is left as it is.

import { query } from '@/db'
import { CapacitorSQLiteAdapter } from '@/db/CapacitorSQLiteAdapter'
import { databaseName } from '@/composables/useSyncEngine'
import { v1 } from 'activity-manager-schemas'

// encryption_keys: a signed-out user has none, and the new account makes its own.
// Names starting with _ are the sync engine's bookkeeping.
const isCopied = (table: string) => table !== 'encryption_keys' && !table.startsWith('_') && !table.startsWith('sqlite_')

/** Copies every row of the open (signed-out) database into `username`'s database. Returns the number of rows copied. */
export async function copyLocalDataTo(username: string): Promise<number> {
  // sqlite_master lists tables in the order they were created, which puts
  // parents before children; deferring foreign keys covers anything else.
  const tables = (await query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY rowid"))
    .map((t) => t.name)
    .filter(isCopied)

  const target = await CapacitorSQLiteAdapter.open(databaseName(username))
  try {
    await target.exec(v1.schema)
    for (const table of tables) {
      const [row] = await target.query<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`)
      if (row && row.n > 0) throw new Error(`This device already has data for ${username}, so nothing was copied`)
    }

    let copied = 0
    await target.transaction(async () => {
      await target.exec('PRAGMA defer_foreign_keys = ON')
      for (const table of tables) {
        for (const row of await query<Record<string, unknown>>(`SELECT * FROM "${table}"`)) {
          const columns = Object.keys(row)
          await target.exec(
            `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
            columns.map((c) => row[c]),
          )
          copied++
        }
      }
    })
    return copied
  } finally {
    await target.close()
  }
}
