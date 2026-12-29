// Where an unlocked device keeps its data key: IndexedDB, as a
// non-extractable CryptoKey (doc: "Everything needed", data key row).
//
// IndexedDB can store a CryptoKey object as it is, and it comes back still
// non-extractable: the browser keeps the key bytes, and scripts can only ask it
// to encrypt or decrypt. Nothing here ever sees the raw bytes.
//
// One entry per account, keyed by the same name as that account's database.
// Each entry also records which `encryption_keys` row it was unlocked from, so
// a key from a different set-up is never used by mistake.
//
// Android will also keep the raw key in CapacitorKV for the notification
// runner; that's part of the APK work, not this file.

const DB_NAME = 'activity-manager-keys'
const STORE = 'device-keys'

export interface DeviceKey {
  key: CryptoKey
  /** The id of the `encryption_keys` row the key was unwrapped from. */
  recordId: string
}

export async function loadDeviceKey(account: string): Promise<DeviceKey | undefined> {
  const db = await openDb()
  try {
    return await request<DeviceKey | undefined>(db.transaction(STORE).objectStore(STORE).get(account))
  } finally {
    db.close()
  }
}

export async function saveDeviceKey(account: string, value: DeviceKey): Promise<void> {
  if (value.key.extractable) throw new Error('Refusing to store an extractable data key')
  await write((store) => store.put(value, account))
}

/** Locks this device: the key is gone, and the password or recovery key is needed again. */
export async function forgetDeviceKey(account: string): Promise<void> {
  await write((store) => store.delete(account))
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function request<T>(req: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error)
  })
}

/** Runs one change and waits for the transaction to commit, so it's on disk before we carry on. */
async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      change(tx.objectStore(STORE))
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
