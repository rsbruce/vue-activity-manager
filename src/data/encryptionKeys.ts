import { query, exec, insert } from '@/db'
import type { KeyRecord } from '@/crypto/e2ee'

export interface StoredKeyRecord extends KeyRecord {
  id: string
  created_at: number
  updated_at: number
}

/**
 * The account's key record, if encryption has been set up.
 *
 * There should only ever be one. Two devices setting up at once while
 * offline would make two; then the oldest wins (ties broken by id), so every
 * device picks the same one. The set-up screen prevents this by syncing first.
 */
export async function getKeyRecord(): Promise<StoredKeyRecord | undefined> {
  const rows = await query<StoredKeyRecord>(
    `SELECT * FROM encryption_keys WHERE deleted_at IS NULL ORDER BY created_at, id LIMIT 1`,
  )
  return rows[0]
}

export async function insertKeyRecord(r: KeyRecord): Promise<StoredKeyRecord> {
  const rows = await insert<StoredKeyRecord>(
    `INSERT INTO encryption_keys
       (kdf, kdf_memory_kib, kdf_iterations, kdf_parallelism, salt, password_wrapped_key, recovery_wrapped_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [r.kdf, r.kdf_memory_kib, r.kdf_iterations, r.kdf_parallelism, r.salt, r.password_wrapped_key, r.recovery_wrapped_key],
  )
  if (!rows[0]) throw new Error('Saving the key record returned nothing')
  return rows[0]
}

/** After making a new recovery key. The password-wrapped copy is untouched. */
export async function updateRecoveryWrap(id: string, recoveryWrappedKey: string): Promise<void> {
  await exec(`UPDATE encryption_keys SET recovery_wrapped_key = ? WHERE id = ?`, [recoveryWrappedKey, id])
}

/** After a password change: new salt, KDF settings and password-wrapped key. The recovery copy is untouched. */
export async function updatePasswordWrap(
  id: string,
  r: Pick<KeyRecord, 'kdf' | 'kdf_memory_kib' | 'kdf_iterations' | 'kdf_parallelism' | 'salt' | 'password_wrapped_key'>,
): Promise<void> {
  await exec(
    `UPDATE encryption_keys
     SET kdf = ?, kdf_memory_kib = ?, kdf_iterations = ?, kdf_parallelism = ?, salt = ?, password_wrapped_key = ?
     WHERE id = ?`,
    [r.kdf, r.kdf_memory_kib, r.kdf_iterations, r.kdf_parallelism, r.salt, r.password_wrapped_key, id],
  )
}
