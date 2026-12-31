// This device's encryption state, and the actions that change it. The screens
// (step 4) call these; the sync hook (step 5) reads `dataKey()`.
//
// States:
//   off         a local (non-sync) user: nothing leaves the device, so nothing is encrypted
//   not-set-up  a sync user with no `encryption_keys` row yet
//   locked      the row exists (here or on another device) but this device has no data key
//   unlocked    this device holds the data key
//
// Secrets pass through these functions and are dropped at the end of each
// call: the password, the password key and the recovery key are never kept,
// and the raw data key bytes are wiped once they've been turned into a
// non-extractable CryptoKey.

import { ref, readonly } from 'vue'
import { Capacitor } from '@capacitor/core'
import { handRunnerDataKey } from '@/data/notifications'
import {
  setUpEncryption,
  unlockWithPassword,
  unlockWithRecoveryKey,
  changePassword as rewrapWithPassword,
  replaceRecoveryKey,
  importDataKey,
  type Bytes,
} from '@/crypto/e2ee'
import { loadDeviceKey, saveDeviceKey, forgetDeviceKey } from '@/crypto/deviceKey'
import { getKeyRecord, insertKeyRecord, updatePasswordWrap, updateRecoveryWrap, type StoredKeyRecord } from '@/data/encryptionKeys'

export type EncryptionState = 'off' | 'not-set-up' | 'locked' | 'unlocked'

const state = ref<EncryptionState>('off')
let account: string | null = null
let key: CryptoKey | null = null

export function useEncryption() {
  /**
   * Call after the database is open. `accountName` is the database name
   * (one key per account); null for a local user, which turns encryption off.
   */
  async function init(accountName: string | null) {
    account = accountName
    await refresh()
  }

  /** Re-reads the key record, e.g. after a sync pulled one from another device. */
  async function refresh() {
    if (!account) {
      state.value = 'off'
      key = null
      return
    }
    const record = await getKeyRecord()
    const stored = await loadDeviceKey(account)
    if (record && stored?.recordId === record.id) {
      key = stored.key
    } else {
      // A key from a different set-up is no use, so it's dropped rather than kept around.
      if (stored) await forgetDeviceKey(account)
      key = null
    }
    state.value = !record ? 'not-set-up' : key ? 'unlocked' : 'locked'
    await updateRunnerKey()
  }

  /**
   * First-time set-up. Returns the recovery key, to show once; the caller
   * must not store it. The gate only offers this once a sync has confirmed the
   * server has no key record either.
   */
  async function setUp(password: string): Promise<string> {
    const acct = requireAccount()
    if (await getKeyRecord()) throw new Error('Encryption is already set up for this account')
    const { record: fresh, recoveryKey, dataKey } = await setUpEncryption(password)
    const saved = await insertKeyRecord(fresh)
    await keep(acct, saved.id, dataKey)
    return recoveryKey
  }

  /** Unlocks this device with the password. Throws WrongSecretError if it's wrong. */
  async function unlock(password: string) {
    const acct = requireAccount()
    const r = await currentRecord()
    await keep(acct, r.id, await unlockWithPassword(r, password))
  }

  /**
   * Forgotten password: unlocks with the recovery key and sets a new password
   * in one go. Throws RecoveryKeyFormatError or WrongSecretError.
   */
  async function recover(recoveryKey: string, newPassword: string) {
    const acct = requireAccount()
    const r = await currentRecord()
    const dataKey = await unlockWithRecoveryKey(r, recoveryKey)
    await updatePasswordWrap(r.id, await rewrapWithPassword(dataKey, newPassword))
    await keep(acct, r.id, dataKey)
  }

  /**
   * Changes the password. The current one is needed because this device only
   * holds a non-extractable key, which can't be re-wrapped; unwrapping again
   * gives the raw bytes for a moment. Other devices stay unlocked.
   */
  async function changePassword(currentPassword: string, newPassword: string) {
    const r = await currentRecord()
    const dataKey = await unlockWithPassword(r, currentPassword)
    try {
      await updatePasswordWrap(r.id, await rewrapWithPassword(dataKey, newPassword))
    } finally {
      dataKey.fill(0)
    }
    await refresh()
  }

  /**
   * Makes a new recovery key, e.g. when set-up was interrupted before the
   * first one was saved. Needs the password, for the same reason as
   * changePassword. Returns the key to show once; the old one stops working.
   */
  async function newRecoveryKey(password: string): Promise<string> {
    const r = await currentRecord()
    const dataKey = await unlockWithPassword(r, password)
    try {
      const { recoveryKey, recovery_wrapped_key } = await replaceRecoveryKey(dataKey)
      await updateRecoveryWrap(r.id, recovery_wrapped_key)
      return recoveryKey
    } finally {
      dataKey.fill(0)
    }
  }

  /** Locks this device, e.g. on sign-out. The data on the server is unaffected. */
  async function lock() {
    if (account) await forgetDeviceKey(account)
    key = null
    if (state.value === 'unlocked') state.value = 'locked'
    await updateRunnerKey()
  }

  /** The data key, for the sync hook. Null unless unlocked. */
  function dataKey(): CryptoKey | null {
    return state.value === 'unlocked' ? key : null
  }

  return { state: readonly(state), init, refresh, setUp, unlock, recover, changePassword, newRecoveryKey, lock, dataKey }
}

/**
 * Turns the raw data key into a stored CryptoKey, then wipes the bytes.
 * Non-extractable on the web; extractable on Android, for the runner.
 */
async function keep(acct: string, recordId: string, raw: Bytes) {
  try {
    const k = await importDataKey(raw, Capacitor.isNativePlatform())
    await saveDeviceKey(acct, { key: k, recordId })
    key = k
    state.value = 'unlocked'
  } finally {
    raw.fill(0)
  }
  await updateRunnerKey()
}

// Android's notification runner decrypts names itself, and can only read its
// own key-value store, so it gets the raw key whenever this device is unlocked
// (including on every start, which covers a new APK's runner) and loses it
// whenever it isn't. A key unlocked before this (non-extractable) can't be
// handed over; signing out and back in fixes that.
async function updateRunnerKey() {
  if (!Capacitor.isNativePlatform()) return
  if (state.value !== 'unlocked' || !key?.extractable) return handRunnerDataKey(null)
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key))
  try {
    let s = ''
    for (const b of raw) s += String.fromCharCode(b)
    await handRunnerDataKey(btoa(s))
  } finally {
    raw.fill(0)
  }
}

function requireAccount(): string {
  if (!account) throw new Error('Encryption is off for a local user')
  return account
}

/** Read fresh each time: a sync may have brought a password change from another device. */
async function currentRecord(): Promise<StoredKeyRecord> {
  const record = await getKeyRecord()
  if (!record) throw new Error('Encryption is not set up for this account')
  return record
}
