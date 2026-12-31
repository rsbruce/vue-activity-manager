// The notification runner's decryption (src/runner/decrypt.ts, @noble/ciphers)
// must read exactly what the app writes (src/crypto/e2ee.ts, WebCrypto).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importDataKey, encryptValue } from '../src/crypto/e2ee.ts'
import { decryptValue, fromBase64, readDataKey, formatDate, formatDateTime } from '../src/runner/decrypt.ts'

const raw = () => crypto.getRandomValues(new Uint8Array(32))
const at = { table: 'objectives', column: 'name', rowId: 'o1' }

test('decrypts what the app encrypted', async () => {
  const bytes = raw()
  const key = await importDataKey(bytes.slice())
  for (const text of ['Call the dentist', '', 'Ünïcødé ✓ — 日本', 'x'.repeat(5000)]) {
    const stored = await encryptValue(key, text, at)
    assert.equal(decryptValue(bytes, stored, 'objectives', 'name', 'o1'), text)
  }
})

test('a value moved to another row, column or table fails', async () => {
  const bytes = raw()
  const stored = await encryptValue(await importDataKey(bytes.slice()), 'secret', at)
  assert.throws(() => decryptValue(bytes, stored, 'objectives', 'name', 'o2'))
  assert.throws(() => decryptValue(bytes, stored, 'objectives', 'description', 'o1'))
  assert.throws(() => decryptValue(bytes, stored, 'events', 'name', 'o1'))
})

test('the wrong key fails; plaintext is refused', async () => {
  const stored = await encryptValue(await importDataKey(raw()), 'secret', at)
  assert.throws(() => decryptValue(raw(), stored, 'objectives', 'name', 'o1'))
  assert.throws(() => decryptValue(raw(), 'Call the dentist', 'objectives', 'name', 'o1'), /isn't encrypted/)
})

test('base64 matches the standard, and junk is refused', () => {
  for (const len of [0, 1, 2, 3, 31, 32, 33]) {
    const bytes = crypto.getRandomValues(new Uint8Array(len))
    assert.deepEqual(fromBase64(Buffer.from(bytes).toString('base64')), bytes)
    assert.deepEqual(fromBase64(Buffer.from(bytes).toString('base64').replace(/=+$/, '')), bytes)
  }
  assert.throws(() => fromBase64('ab$d'), /Invalid base64/)
  assert.throws(() => fromBase64('abcde'), /Invalid base64/)
})

test('the data key must be 32 bytes', () => {
  assert.equal(readDataKey(Buffer.from(raw()).toString('base64')).length, 32)
  assert.throws(() => readDataKey(Buffer.from(new Uint8Array(16)).toString('base64')), /32 bytes/)
})

test('dates are formatted as before', () => {
  assert.equal(formatDate('2026-12-31'), 'Thu 31 Dec')
  assert.equal(formatDateTime('2027-01-02T10:00'), 'Sat 2 Jan 10:00')
  assert.equal(formatDateTime('2027-01-02'), 'Sat 2 Jan')
})
