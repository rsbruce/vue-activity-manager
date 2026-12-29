// Encryption at the sync boundary: the listed columns are encrypted just
// before a push and decrypted just after a pull. The local database always
// holds plaintext; the server only ever holds ciphertext for these columns.
//
// Nulls stay null, so the server can tell an empty column from a filled one,
// but not what's in it.
//
// (Imports use the .ts extension so Node can run the tests directly.)

import type { RowTransforms } from 'single-player-sync'
import { encryptValue, decryptValue, isEncryptedValue } from './e2ee.ts'

export type EncryptedColumns = Record<string, string[]>

/**
 * `getKey` returns the data key, or null when this device is locked. A sync
 * that needs the key while locked fails rather than sending plaintext.
 */
export function makeRowTransforms(getKey: () => CryptoKey | null, encryptedColumns: EncryptedColumns): RowTransforms {
  const keyFor = (table: string) => {
    const key = getKey()
    if (!key) throw new Error(`This device is locked, so ${table} can't be synced`)
    return key
  }
  const rowIdOf = (table: string, row: Record<string, unknown>) => {
    if (typeof row.id !== 'string') throw new Error(`${table} row has no text id to encrypt against`)
    return row.id
  }

  return {
    async beforePush(table, row) {
      const columns = encryptedColumns[table]
      if (!columns) return row
      const key = keyFor(table)
      const rowId = rowIdOf(table, row)
      const out = { ...row }
      for (const column of columns) {
        const value = row[column]
        if (value === null || value === undefined) continue
        if (typeof value !== 'string') throw new Error(`${table}.${column} must be text to encrypt, got ${typeof value}`)
        out[column] = await encryptValue(key, value, { table, column, rowId })
      }
      return out
    },

    async afterPull(table, row) {
      const columns = encryptedColumns[table]
      if (!columns) return row
      const key = keyFor(table)
      const rowId = rowIdOf(table, row)
      const out = { ...row }
      for (const column of columns) {
        const value = row[column]
        if (value === null || value === undefined) continue
        // Plaintext from the server is refused, not trusted: it would let the
        // server put words in your data.
        if (!isEncryptedValue(value)) throw new Error(`${table}.${column} arrived from the server unencrypted`)
        out[column] = await decryptValue(key, value, { table, column, rowId })
      }
      return out
    },
  }
}
