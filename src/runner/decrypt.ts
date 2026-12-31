// Decryption for the notification runner (Android's background runner).
//
// The runner's engine is QuickJS with only a few web APIs: its `crypto` has
// getRandomValues and randomUUID but no `subtle`, and there's no atob. So this
// uses @noble/ciphers' AES-GCM and its own base64. The format is the one
// src/crypto/e2ee.ts writes, and the tests check the two agree:
//
//   value              'e1:' + base64(12-byte IV + ciphertext + 16-byte tag)
//   associated data    UTF-8 of JSON ["value", table, column, rowId]

import { gcm } from '@noble/ciphers/aes.js'

const VALUE_PREFIX = 'e1:'
const IV_BYTES = 12
const KEY_BYTES = 32

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Map([...ALPHABET].map((c, i) => [c, i]))

/** Standard base64 (with or without padding) to bytes. Throws on anything else. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '')
  if (clean.length % 4 === 1) throw new Error('Invalid base64')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let value = 0
  let o = 0
  for (const c of clean) {
    const n = LOOKUP.get(c)
    if (n === undefined) throw new Error('Invalid base64')
    value = (value << 6) | n
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (value >> bits) & 0xff
    }
  }
  return out
}

/** The data key the app handed over: base64 of its 32 raw bytes. */
export function readDataKey(base64: string): Uint8Array {
  const key = fromBase64(base64)
  if (key.length !== KEY_BYTES) throw new Error('The data key must be 32 bytes')
  return key
}

/** Decrypts one stored value. Throws if it isn't encrypted, or doesn't belong at this table, column and row. */
export function decryptValue(key: Uint8Array, stored: string, table: string, column: string, rowId: string): string {
  if (!stored.startsWith(VALUE_PREFIX)) throw new Error(`${table}.${column} isn't encrypted`)
  const bytes = fromBase64(stored.slice(VALUE_PREFIX.length))
  const ad = new TextEncoder().encode(JSON.stringify(['value', table, column, rowId]))
  const plain = gcm(key, bytes.subarray(0, IV_BYTES), ad).decrypt(bytes.subarray(IV_BYTES))
  return new TextDecoder().decode(plain)
}

// ── Dates, as the notifications show them ─────────────────────────────────────

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM-DD' (or longer) → 'Mon 10 Aug'. Only the calendar date is used. */
export function formatDate(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ymd
  return `${DAYS[new Date(y, m - 1, d).getDay()]} ${d} ${MONTHS[m - 1]}`
}

/** 'YYYY-MM-DDTHH:mm' → 'Mon 10 Aug 18:00'. */
export function formatDateTime(s: string): string {
  const time = s.slice(11, 16)
  return time ? `${formatDate(s)} ${time}` : formatDate(s)
}
