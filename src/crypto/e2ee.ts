// End-to-end encryption: the pure functions. Nothing here stores, syncs or
// shows anything; that is the caller's job. The names match the design doc's
// "E2EE keys explained" tab.
//
//   encryption password ──Argon2id(salt, KDF settings)──▶ password key ─┐
//                                                                        ├─ either one unwraps ─▶ data key ─▶ encrypts values
//   recovery key (32 random bytes, used directly as a key) ─────────────┘
//
// One cipher throughout: AES-256-GCM from WebCrypto (built into browsers,
// Android's WebView and Node). Argon2id comes from libsodium, which is only
// downloaded the first time a password is used.

const subtle = globalThis.crypto.subtle

/** Bytes backed by an ordinary ArrayBuffer, which is what WebCrypto accepts. */
export type Bytes = Uint8Array<ArrayBuffer>

// ─── Shapes ─────────────────────────────────────────────────────────────────

/** Argon2id's parameters. Every device must use the same ones to derive the same password key. */
export interface KdfSettings {
  kdf: 'argon2id'
  memoryKib: number
  iterations: number
  /** Always 1: libsodium's Argon2id runs on a single thread. Stored so it's explicit. */
  parallelism: number
}

/** Settings for a new set-up: 64 MiB of memory, 3 passes, 1 thread. To be timed on the phone. */
export const DEFAULT_KDF: KdfSettings = { kdf: 'argon2id', memoryKib: 64 * 1024, iterations: 3, parallelism: 1 }

/**
 * The synced `encryption_keys` row, minus id and timestamps. Nothing in it is
 * secret on its own: the wrapped keys are useless without the password or the
 * recovery key.
 */
export interface KeyRecord {
  kdf: string
  kdf_memory_kib: number
  kdf_iterations: number
  kdf_parallelism: number
  /** 16 random bytes, base64. */
  salt: string
  /** The data key under the password key: base64 of IV + ciphertext + tag. */
  password_wrapped_key: string
  /** The data key under the recovery key, same format. */
  recovery_wrapped_key: string
}

/** Where an encrypted value sits. Used as associated data, so a value moved elsewhere fails to decrypt. */
export interface ValueLocation {
  table: string
  column: string
  rowId: string
}

/** The password or recovery key didn't unwrap the data key: it's the wrong one. */
export class WrongSecretError extends Error {
  constructor(what: 'password' | 'recovery key') {
    super(`Wrong ${what}`)
    this.name = 'WrongSecretError'
  }
}

/** A typed recovery key isn't 52 valid characters, so it can't be any recovery key (likely a typo). */
export class RecoveryKeyFormatError extends Error {
  constructor(reason: string) {
    super(`Not a valid recovery key: ${reason}`)
    this.name = 'RecoveryKeyFormatError'
  }
}

/** An encrypted value failed its tag check: wrong data key, tampered, or moved from another row or column. */
export class DecryptError extends Error {
  constructor(at: ValueLocation) {
    super(`Could not decrypt ${at.table}.${at.column} for row ${at.rowId}`)
    this.name = 'DecryptError'
  }
}

// ─── Set-up, unlock, change password ────────────────────────────────────────

/**
 * First-time set-up, on the first device (doc: "Setting up").
 * Makes the data key, recovery key and salt, derives the password key and
 * wraps the data key twice.
 *
 * Returns:
 * - `record`: save to `encryption_keys`; it syncs.
 * - `recoveryKey`: show once for the user to write down, then forget.
 * - `dataKey`: the raw 32 bytes, for this device to keep (see importDataKey).
 */
export async function setUpEncryption(password: string, settings: KdfSettings = DEFAULT_KDF) {
  const dataKey = randomBytes(32)
  const recoveryKey = randomBytes(32)
  const salt = randomBytes(16)

  const passwordKey = await derivePasswordKey(password, salt, settings)
  const record: KeyRecord = {
    ...settingsToColumns(settings),
    salt: toBase64(salt),
    password_wrapped_key: await seal(passwordKey, dataKey, WRAP_AD_PASSWORD),
    recovery_wrapped_key: await seal(await importAesKey(recoveryKey), dataKey, WRAP_AD_RECOVERY),
  }
  const shown = formatRecoveryKey(recoveryKey)
  recoveryKey.fill(0)
  return { record, recoveryKey: shown, dataKey }
}

/**
 * Unlocking a device with the encryption password (doc: "Unlocking another device").
 * Returns the raw data key, or throws WrongSecretError.
 */
export async function unlockWithPassword(record: KeyRecord, password: string): Promise<Bytes> {
  const passwordKey = await derivePasswordKey(password, fromBase64(record.salt), settingsFromColumns(record))
  try {
    return await open(passwordKey, record.password_wrapped_key, WRAP_AD_PASSWORD)
  } catch {
    throw new WrongSecretError('password')
  }
}

/**
 * Unlocking with the recovery key, when the password is forgotten. No KDF:
 * the recovery key is already a full-strength random key. Follow with
 * changePassword to set a new password.
 * Throws RecoveryKeyFormatError for a malformed key, WrongSecretError for a wrong one.
 */
export async function unlockWithRecoveryKey(record: KeyRecord, typed: string): Promise<Bytes> {
  const bytes = parseRecoveryKey(typed)
  try {
    return await open(await importAesKey(bytes), record.recovery_wrapped_key, WRAP_AD_RECOVERY)
  } catch {
    throw new WrongSecretError('recovery key')
  }
}

/**
 * Changing the encryption password: a fresh salt, a new password key, and a
 * new password-wrapped copy of the same data key. No data is re-encrypted and
 * the recovery key keeps working. Returns the columns to update in `encryption_keys`.
 */
export async function changePassword(dataKey: Bytes, newPassword: string, settings: KdfSettings = DEFAULT_KDF) {
  const salt = randomBytes(16)
  const passwordKey = await derivePasswordKey(newPassword, salt, settings)
  return {
    ...settingsToColumns(settings),
    salt: toBase64(salt),
    password_wrapped_key: await seal(passwordKey, dataKey, WRAP_AD_PASSWORD),
  } satisfies Partial<KeyRecord>
}

/**
 * A new recovery key for the same data key, e.g. when the first one was never
 * written down. Returns the key to show once and the column to update in
 * `encryption_keys`. The old recovery key stops working; no data is
 * re-encrypted and the password keeps working.
 */
export async function replaceRecoveryKey(dataKey: Bytes) {
  const bytes = randomBytes(32)
  const recovery_wrapped_key = await seal(await importAesKey(bytes), dataKey, WRAP_AD_RECOVERY)
  const recoveryKey = formatRecoveryKey(bytes)
  bytes.fill(0)
  return { recoveryKey, recovery_wrapped_key } satisfies { recoveryKey: string } & Partial<KeyRecord>
}

// ─── Values ─────────────────────────────────────────────────────────────────

const VALUE_PREFIX = 'e1:'

/**
 * Turns the raw data key into the WebCrypto key that encrypts values. On the
 * web keep it non-extractable (the default): scripts can use it but can't read
 * its bytes out.
 */
export function importDataKey(raw: Bytes, extractable = false): Promise<CryptoKey> {
  return importAesKey(raw, extractable)
}

/** True if a stored value is in the encrypted format, `e1:...`. */
export function isEncryptedValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(VALUE_PREFIX)
}

/** Saving a value (doc: "Saving a value"): `e1:` + base64(IV + ciphertext + tag). */
export async function encryptValue(dataKey: CryptoKey, plaintext: string, at: ValueLocation): Promise<string> {
  return VALUE_PREFIX + (await seal(dataKey, new TextEncoder().encode(plaintext), valueAd(at)))
}

/** Reading a value back. Throws DecryptError if the tag check fails. */
export async function decryptValue(dataKey: CryptoKey, stored: string, at: ValueLocation): Promise<string> {
  if (!isEncryptedValue(stored)) throw new Error(`${at.table}.${at.column} for row ${at.rowId} is not an encrypted value`)
  try {
    return new TextDecoder().decode(await open(dataKey, stored.slice(VALUE_PREFIX.length), valueAd(at)))
  } catch {
    throw new DecryptError(at)
  }
}

/**
 * Associated data for a value: its table, column and row id. Not stored, rebuilt
 * from where the value sits. JSON keeps the three parts unambiguous.
 */
function valueAd(at: ValueLocation): Bytes {
  return new TextEncoder().encode(JSON.stringify(['value', at.table, at.column, at.rowId]))
}

// Associated data for the two wrapped data keys, so neither copy can stand in for the other.
const WRAP_AD_PASSWORD = new TextEncoder().encode('["data key","password"]')
const WRAP_AD_RECOVERY = new TextEncoder().encode('["data key","recovery key"]')

// ─── AES-256-GCM ────────────────────────────────────────────────────────────

const IV_BYTES = 12

/** Encrypts with a fresh random IV and returns base64(IV + ciphertext + tag). WebCrypto appends the 16-byte tag. */
async function seal(key: CryptoKey, plaintext: Bytes, ad: Bytes): Promise<string> {
  const iv = randomBytes(IV_BYTES)
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, plaintext))
  const out = new Uint8Array(IV_BYTES + sealed.length)
  out.set(iv)
  out.set(sealed, IV_BYTES)
  return toBase64(out)
}

/** The reverse of seal. WebCrypto throws if the tag check fails. */
async function open(key: CryptoKey, b64: string, ad: Bytes): Promise<Bytes> {
  const bytes = fromBase64(b64)
  const iv = bytes.subarray(0, IV_BYTES)
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, bytes.subarray(IV_BYTES)))
}

function importAesKey(raw: Bytes, extractable = false): Promise<CryptoKey> {
  if (raw.length !== 32) throw new Error('AES-256 keys are 32 bytes')
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, extractable, ['encrypt', 'decrypt'])
}

// ─── Argon2id (libsodium) ───────────────────────────────────────────────────

type Sodium = typeof import('libsodium-wrappers-sumo').default
let sodium: Promise<Sodium> | undefined

/** libsodium is large (its WebAssembly), so it's loaded on first use and then reused. */
function loadSodium(): Promise<Sodium> {
  return (sodium ??= import('libsodium-wrappers-sumo').then(async (m) => {
    await m.default.ready
    return m.default
  }))
}

/**
 * Password key = Argon2id(password, salt, settings), 32 bytes, imported as a
 * non-extractable AES key whose only job is wrapping the data key.
 *
 * The password is NFC-normalised first, so the same password typed on
 * different keyboards (é as one character or as e + accent) gives the same key.
 */
export async function derivePasswordKey(password: string, salt: Bytes, s: KdfSettings): Promise<CryptoKey> {
  if (s.kdf !== 'argon2id') throw new Error(`Unknown KDF: ${s.kdf}`)
  if (s.parallelism !== 1) throw new Error('libsodium runs Argon2id on one thread, so parallelism must be 1')
  const na = await loadSodium()
  if (salt.length !== na.crypto_pwhash_SALTBYTES) throw new Error(`Salt must be ${na.crypto_pwhash_SALTBYTES} bytes`)
  const derived = na.crypto_pwhash(32, password.normalize('NFC'), salt, s.iterations, s.memoryKib * 1024, na.crypto_pwhash_ALG_ARGON2ID13)
  const raw: Bytes = new Uint8Array(derived)
  try {
    return await importAesKey(raw)
  } finally {
    derived.fill(0)
    raw.fill(0)
  }
}

function settingsToColumns(s: KdfSettings) {
  return { kdf: s.kdf, kdf_memory_kib: s.memoryKib, kdf_iterations: s.iterations, kdf_parallelism: s.parallelism }
}

function settingsFromColumns(r: KeyRecord): KdfSettings {
  if (r.kdf !== 'argon2id') throw new Error(`Unknown KDF: ${r.kdf}`)
  return { kdf: r.kdf, memoryKib: r.kdf_memory_kib, iterations: r.kdf_iterations, parallelism: r.kdf_parallelism }
}

// ─── Recovery key: 32 bytes as 52 Crockford base32 characters ───────────────
//
// Crockford base32 leaves out I, L, O and U so the key can't be misread.
// 256 bits fill 52 characters with 4 bits to spare; those must be 0, which
// catches some typos in the last character. Shown in groups of four:
// ABCD-EFGH-…

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31]
  return out.match(/.{1,4}/g)!.join('-')
}

/**
 * Reads a typed recovery key back into 32 bytes. Forgiving about case,
 * spaces and dashes, and reads O as 0 and I or L as 1, as Crockford intends.
 */
export function parseRecoveryKey(typed: string): Bytes {
  const chars = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (chars.length !== 52) throw new RecoveryKeyFormatError(`expected 52 characters, got ${chars.length}`)
  const out = new Uint8Array(32)
  let bits = 0
  let value = 0
  let i = 0
  for (const c of chars) {
    const digit = CROCKFORD.indexOf(c)
    if (digit < 0) throw new RecoveryKeyFormatError(`"${c}" isn't a recovery key character`)
    value = ((value << 5) | digit) & 0xfff
    bits += 5
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 0xff
      bits -= 8
    }
  }
  if ((value & ((1 << bits) - 1)) !== 0) throw new RecoveryKeyFormatError('the last character is wrong')
  return out
}

// ─── Small helpers ──────────────────────────────────────────────────────────

function randomBytes(n: number): Bytes {
  return globalThis.crypto.getRandomValues(new Uint8Array(n))
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(b64: string): Bytes {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
