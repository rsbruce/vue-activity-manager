// Tests for src/crypto/syncTransforms.ts, using the real 1.0 column list.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { v1 } from 'activity-manager-schemas'
import { makeRowTransforms } from '../src/crypto/syncTransforms.ts'
import { importDataKey, isEncryptedValue, DecryptError } from '../src/crypto/e2ee.ts'

const newKey = () => importDataKey(crypto.getRandomValues(new Uint8Array(32)))
const entry = { id: 'j1', title: 'Monday', body: 'Dear diary', created_at: 1, updated_at: 2, deleted_at: null }

test('encrypted columns are encrypted on push and restored on pull; others are untouched', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  const pushed = await t.beforePush!('journal_entries', entry)

  assert.ok(isEncryptedValue(pushed.title) && isEncryptedValue(pushed.body))
  assert.equal(pushed.id, 'j1')
  assert.equal(pushed.updated_at, 2)
  assert.deepEqual(await t.afterPull!('journal_entries', pushed), entry)
  assert.deepEqual(entry.title, 'Monday', 'the input row is not modified')
})

test('every table and column in the 1.0 list round-trips', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  for (const [table, columns] of Object.entries(v1.encryptedColumns)) {
    const row: Record<string, unknown> = { id: `${table}-1` }
    for (const c of columns) row[c] = `${table}.${c} value`
    const pushed = await t.beforePush!(table, row)
    for (const c of columns) assert.ok(isEncryptedValue(pushed[c]), `${table}.${c}`)
    assert.deepEqual(await t.afterPull!(table, pushed), row)
  }
})

test('tables with no encrypted columns pass straight through, even when locked', async () => {
  const t = makeRowTransforms(() => null, v1.encryptedColumns)
  const row = { id: 'k1', salt: 'abc' }
  assert.equal(await t.beforePush!('encryption_keys', row), row)
  assert.equal(await t.afterPull!('encryption_keys', row), row)
})

test('nulls stay null; empty text is still encrypted', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  const pushed = await t.beforePush!('journal_entries', { ...entry, title: null, body: '' })
  assert.equal(pushed.title, null)
  assert.ok(isEncryptedValue(pushed.body))
  assert.equal((await t.afterPull!('journal_entries', pushed)).body, '')
})

test('locked: a row needing encryption fails rather than going out in plaintext', async () => {
  const t = makeRowTransforms(() => null, v1.encryptedColumns)
  await assert.rejects(async () => t.beforePush!('journal_entries', entry), /locked/)
  await assert.rejects(async () => t.afterPull!('journal_entries', entry), /locked/)
})

test('plaintext from the server is refused', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  await assert.rejects(async () => t.afterPull!('journal_entries', entry), /arrived from the server unencrypted/)
})

test('a value moved to another row on the server fails to decrypt', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  const pushed = await t.beforePush!('journal_entries', entry)
  await assert.rejects(async () => t.afterPull!('journal_entries', { ...pushed, id: 'j2' }), DecryptError)
})

test('a non-text value in an encrypted column is refused', async () => {
  const key = await newKey()
  const t = makeRowTransforms(() => key, v1.encryptedColumns)
  await assert.rejects(async () => t.beforePush!('people', { id: 'p1', dob_year: 1990 }), /must be text/)
})
