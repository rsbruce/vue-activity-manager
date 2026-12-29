// Tests for src/crypto/e2ee.ts. Run with `npm run test:crypto` (Node's own
// test runner, which runs TypeScript directly).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_KDF,
  DecryptError,
  RecoveryKeyFormatError,
  WrongSecretError,
  changePassword,
  decryptValue,
  derivePasswordKey,
  encryptValue,
  formatRecoveryKey,
  importDataKey,
  isEncryptedValue,
  parseRecoveryKey,
  replaceRecoveryKey,
  setUpEncryption,
  unlockWithPassword,
  unlockWithRecoveryKey,
  type KdfSettings,
} from '../src/crypto/e2ee.ts'

// Small settings so the tests run quickly. The reference test below also covers the real defaults.
const FAST: KdfSettings = { kdf: 'argon2id', memoryKib: 8 * 1024, iterations: 2, parallelism: 1 }
const PASSWORD = 'correct horse battery staple'
const AT = { table: 'journal_entries', column: 'body', rowId: 'a1b2c3' }

/** True if two AES keys are the same key, checked by encrypting with a fixed IV (non-extractable keys can't be compared directly). */
async function sameKey(a: CryptoKey, b: CryptoKey) {
  const params = { name: 'AES-GCM', iv: new Uint8Array(12) }
  const data = new TextEncoder().encode('probe')
  const [x, y] = await Promise.all([crypto.subtle.encrypt(params, a, data), crypto.subtle.encrypt(params, b, data)])
  return Buffer.from(x).equals(Buffer.from(y))
}

const hex = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'))

test('Argon2id matches an independent implementation (hash-wasm), including the default settings', async () => {
  const salt = new Uint8Array(16).map((_, i) => i)
  // Reference outputs computed once with hash-wasm 4.12.0's argon2id, 32-byte output, parallelism 1.
  const vectors: [KdfSettings, string][] = [
    [DEFAULT_KDF, '0d1a3c6523c8f06e4e0af9c515aa5b5448cfebd6838f2d52c3d8b6ef8ddc3c2e'],
    [FAST, 'a891dd91a3d123add6ea78ceedcc94a7f1dc1e4ca480e57e6f240a113662ea2f'],
  ]
  for (const [settings, expected] of vectors) {
    const ours = await derivePasswordKey(PASSWORD, salt, settings)
    assert.ok(await sameKey(ours, await importDataKey(hex(expected))), `${settings.memoryKib} KiB, ${settings.iterations} passes`)
  }
})

test('the same password typed as composed or decomposed characters gives the same key', async () => {
  const salt = new Uint8Array(16)
  const composed = await derivePasswordKey('café', salt, FAST)
  const decomposed = await derivePasswordKey('café', salt, FAST)
  assert.ok(await sameKey(composed, decomposed))
})

test('set up, then unlock with the password', async () => {
  const { record, dataKey } = await setUpEncryption(PASSWORD, FAST)
  assert.equal(record.kdf, 'argon2id')
  assert.equal(record.kdf_memory_kib, FAST.memoryKib)
  assert.equal(Buffer.from(record.salt, 'base64').length, 16)
  // 12-byte IV + 32-byte data key + 16-byte tag
  assert.equal(Buffer.from(record.password_wrapped_key, 'base64').length, 60)
  assert.deepEqual(await unlockWithPassword(record, PASSWORD), dataKey)
})

test('a wrong password is rejected', async () => {
  const { record } = await setUpEncryption(PASSWORD, FAST)
  await assert.rejects(unlockWithPassword(record, 'correct horse battery stapl'), WrongSecretError)
})

test('unlock with the recovery key, however it is typed', async () => {
  const { record, recoveryKey, dataKey } = await setUpEncryption(PASSWORD, FAST)
  assert.match(recoveryKey, /^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/)
  assert.deepEqual(await unlockWithRecoveryKey(record, recoveryKey), dataKey)

  const sloppy = recoveryKey.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')
  assert.deepEqual(await unlockWithRecoveryKey(record, sloppy), dataKey)
})

test('a malformed recovery key is told apart from a wrong one', async () => {
  const { record } = await setUpEncryption(PASSWORD, FAST)
  await assert.rejects(unlockWithRecoveryKey(record, 'ABCD-EFGH'), RecoveryKeyFormatError)
  await assert.rejects(unlockWithRecoveryKey(record, 'U'.repeat(52)), RecoveryKeyFormatError)

  const other = formatRecoveryKey(crypto.getRandomValues(new Uint8Array(32)))
  await assert.rejects(unlockWithRecoveryKey(record, other), WrongSecretError)
})

test('the two wrapped copies cannot stand in for each other', async () => {
  const { record, recoveryKey } = await setUpEncryption(PASSWORD, FAST)
  const swapped = { ...record, recovery_wrapped_key: record.password_wrapped_key }
  await assert.rejects(unlockWithRecoveryKey(swapped, recoveryKey), WrongSecretError)
})

test('changing the password keeps the data key and the recovery key', async () => {
  const { record, recoveryKey, dataKey } = await setUpEncryption(PASSWORD, FAST)
  const changed = { ...record, ...(await changePassword(dataKey, 'a new password', FAST)) }

  assert.notEqual(changed.salt, record.salt)
  await assert.rejects(unlockWithPassword(changed, PASSWORD), WrongSecretError)
  assert.deepEqual(await unlockWithPassword(changed, 'a new password'), dataKey)
  assert.deepEqual(await unlockWithRecoveryKey(changed, recoveryKey), dataKey)
})

test('a replacement recovery key works, the old one stops, and the password is untouched', async () => {
  const { record, recoveryKey: oldKey, dataKey } = await setUpEncryption(PASSWORD, FAST)
  const { recoveryKey: newKey, recovery_wrapped_key } = await replaceRecoveryKey(dataKey)
  const replaced = { ...record, recovery_wrapped_key }

  assert.notEqual(newKey, oldKey)
  assert.deepEqual(await unlockWithRecoveryKey(replaced, newKey), dataKey)
  await assert.rejects(unlockWithRecoveryKey(replaced, oldKey), WrongSecretError)
  assert.deepEqual(await unlockWithPassword(replaced, PASSWORD), dataKey)
})

test('values round-trip, and the same text never encrypts the same way twice', async () => {
  const key = await importDataKey(crypto.getRandomValues(new Uint8Array(32)))
  for (const text of ['', 'Hello', 'Ünïcødé ✓ 日本語 🎉', 'x'.repeat(200_000)]) {
    const stored = await encryptValue(key, text, AT)
    assert.ok(isEncryptedValue(stored))
    assert.equal(await decryptValue(key, stored, AT), text)
  }
  assert.notEqual(await encryptValue(key, 'Hello', AT), await encryptValue(key, 'Hello', AT))
})

test('a value moved to another row, column or table fails to decrypt', async () => {
  const key = await importDataKey(crypto.getRandomValues(new Uint8Array(32)))
  const stored = await encryptValue(key, 'secret', AT)
  await assert.rejects(decryptValue(key, stored, { ...AT, rowId: 'other' }), DecryptError)
  await assert.rejects(decryptValue(key, stored, { ...AT, column: 'title' }), DecryptError)
  await assert.rejects(decryptValue(key, stored, { ...AT, table: 'projects' }), DecryptError)
})

test('a tampered value or the wrong data key fails to decrypt', async () => {
  const key = await importDataKey(crypto.getRandomValues(new Uint8Array(32)))
  const stored = await encryptValue(key, 'secret', AT)

  const bytes = Buffer.from(stored.slice(3), 'base64')
  bytes[20] = (bytes[20] ?? 0) ^ 1
  await assert.rejects(decryptValue(key, 'e1:' + bytes.toString('base64'), AT), DecryptError)

  const otherKey = await importDataKey(crypto.getRandomValues(new Uint8Array(32)))
  await assert.rejects(decryptValue(otherKey, stored, AT), DecryptError)
})

test('the data key is non-extractable by default', async () => {
  const key = await importDataKey(crypto.getRandomValues(new Uint8Array(32)))
  assert.equal(key.extractable, false)
  await assert.rejects(crypto.subtle.exportKey('raw', key))
})

test('recovery key encoding round-trips and checks its spare bits', () => {
  for (const bytes of [new Uint8Array(32), new Uint8Array(32).fill(0xff), crypto.getRandomValues(new Uint8Array(32))]) {
    const shown = formatRecoveryKey(bytes)
    assert.equal(shown.replace(/-/g, '').length, 52)
    assert.deepEqual(parseRecoveryKey(shown), bytes)
  }
  // All-zero bytes end in "0"; "1" sets a spare bit, which no real key has.
  const zeros = formatRecoveryKey(new Uint8Array(32))
  assert.throws(() => parseRecoveryKey(zeros.slice(0, -1) + '1'), RecoveryKeyFormatError)
})
