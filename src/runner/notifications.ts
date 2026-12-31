// Capacitor background runner for local notifications (Android).
//
// Bundled by vite.runner.config.ts into public/notifications.js, which ships
// inside the APK: live updates can't change it.
//
// Runs in Capacitor's isolated QuickJS context: no DOM, no app plugins, no
// SQLite, only the injected globals (fetch, CapacitorKV, CapacitorNotifications
// and a few web APIs). It reads what it needs from the sync server and posts
// local notifications, each with a FIXED id so a new one replaces any still-
// unacknowledged notification of that type. A per-day marker keeps each type to
// at most once a day. Config (server URL, refresh token, data key) is handed in
// from the app via dispatchEvent('saveConfig').
//
// The server picks the rows from readable columns and returns names still
// encrypted; they're decrypted here with the data key. An account still on 0.x
// (the 1.0 routes answer 404) gets the old plaintext routes instead.

import { decryptValue, readDataKey, formatDate, formatDateTime } from './decrypt'

interface KVStore {
  get(key: string): { value: string } | undefined
  set(key: string, value: string): void
  remove(key: string): void
}
interface NotificationsApi {
  schedule(notifications: Record<string, unknown>[]): void
}
type Handler = (resolve: () => void, reject: (e: unknown) => void, args?: Record<string, unknown>) => void
declare const CapacitorKV: KVStore
declare const CapacitorNotifications: NotificationsApi
declare function addEventListener(event: string, handler: Handler): void

const KV = CapacitorKV
const Notifications = CapacitorNotifications

interface Built { title: string; body: string }
type Item = Record<string, unknown> & { id: string }
interface Payload { items?: Item[]; total?: number }

// Decrypts one column of each item, leaving out any that fail (e.g. a key from
// an older set-up): a notification never shows ciphertext.
function named(key: Uint8Array, table: string, items: Item[] | undefined): (Item & { name: string })[] {
  const out: (Item & { name: string })[] = []
  for (const item of items ?? []) {
    try {
      out.push({ ...item, name: decryptValue(key, String(item.name), table, 'name', item.id) })
    } catch (e) {
      // Logged (logcat) so a failure can be diagnosed; never the value or the key.
      console.warn(`notifications: left out ${table} ${item.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return out
}

interface NotificationType {
  key: string
  /** Fixed per type, so a new notification replaces the last one. */
  id: number
  /** The daily time to fire (approx). */
  hour: number
  /** Endpoint under /notifications/1/ (1.0) and /notifications/ (0.x). */
  path: string
  build(key: Uint8Array, data: Payload): Built | null
  /** 0.x accounts: the old routes return names and dates as text. */
  buildV0(data: Payload): Built | null
}

const list = (lines: string[]) => lines.join('\n')

const TYPES: NotificationType[] = [
  {
    key: 'dueObjectives', id: 1, hour: 7, path: 'due-objectives',
    build(key, data) {
      const items = named(key, 'objectives', data.items)
      if (!items.length) return null
      let body = list(items.map((o) => `${o.name} — ${formatDate(String(o.due_date))}`))
      const more = (data.total ?? 0) - (data.items?.length ?? 0)
      if (more > 0) body += `\n+ ${more} more`
      return { title: 'Objectives due', body }
    },
    buildV0(data) {
      if (!data.items?.length) return null
      let body = list(data.items.map((o) => `${o.name} — ${o.due}`))
      const more = (data.total ?? 0) - data.items.length
      if (more > 0) body += `\n+ ${more} more`
      return { title: 'Objectives due', body }
    },
  },
  {
    key: 'todo', id: 2, hour: 8, path: 'todo-items',
    build(key, data) {
      const items = named(key, 'objectives', data.items)
      return items.length ? { title: 'To-do list', body: list(items.map((i) => `• ${i.name}`)) } : null
    },
    buildV0(data) {
      return data.items?.length ? { title: 'To-do list', body: list(data.items.map((i) => `• ${i.name}`)) } : null
    },
  },
  {
    key: 'reminders', id: 4, hour: 9, path: 'reminders',
    build(key, data) {
      // Open-ended first, then fixed; by name within each. The server can't
      // sort by name, which it only has encrypted.
      const items = named(key, 'reminders', data.items).sort((a, b) =>
        Number(a.has_fixed_date_of_occurrence) - Number(b.has_fixed_date_of_occurrence) || a.name.localeCompare(b.name))
      return items.length ? { title: 'Reminders today', body: list(items.map((r) => `• ${r.name}`)) } : null
    },
    buildV0(data) {
      return data.items?.length ? { title: 'Reminders today', body: list(data.items.map((r) => `• ${r.name}`)) } : null
    },
  },
  {
    key: 'events', id: 3, hour: 18, path: 'upcoming-events',
    build(key, data) {
      const items = named(key, 'events', data.items)
      return items.length ? { title: 'Upcoming events', body: list(items.map((e) => `${e.name} — ${formatDateTime(String(e.start_datetime))}`)) } : null
    },
    buildV0(data) {
      return data.items?.length ? { title: 'Upcoming events', body: list(data.items.map((e) => `${e.name} — ${e.when}`)) } : null
    },
  },
]

function kvGet(key: string): string | undefined {
  try {
    return KV.get(key)?.value
  } catch (_e) {
    return undefined
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

function localContext() {
  const d = new Date()
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return {
    now: `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}`, // matches stored datetimes
    today: date,
    hour: d.getHours(),
  }
}

type Context = ReturnType<typeof localContext>

// The runner's fetch requires an explicit method (unlike the browser's, which
// defaults to GET); omitting it throws "Expected one of [...] but was undefined".
const get = (url: string, token: string) => fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } })

async function runType(type: NotificationType, serverUrl: string, token: string, ctx: Context) {
  if (ctx.hour < type.hour) return // not yet time today
  const sentKey = `sent_${type.key}`
  if (kvGet(sentKey) === ctx.today) return // already handled today

  const query = `?now=${encodeURIComponent(ctx.now)}`
  let notification: Built | null
  const res = await get(`${serverUrl}/notifications/1/${type.path}${query}`, token)
  if (res.status === 404) {
    // No 1.0 database: this account hasn't moved from 0.x yet.
    const old = await get(`${serverUrl}/notifications/${type.path}${query}`, token)
    if (!old.ok) return // leave unmarked so it retries on the next wake
    notification = type.buildV0(await old.json())
  } else {
    if (!res.ok) return
    const stored = kvGet('dataKey')
    if (!stored) return // locked or signed out: try again once the app hands over the key
    notification = type.build(readDataKey(stored), await res.json())
  }

  if (notification) {
    Notifications.schedule([
      {
        id: type.id,
        title: notification.title,
        body: notification.body,
        // Android collapses `body` to one truncated line; `largeBody` supplies
        // the same content as a BigTextStyle block shown when expanded.
        largeBody: notification.body,
        scheduleAt: new Date(Date.now() + 1000),
        // Must match the channel the app creates (src/data/notifications.ts);
        // Android drops notifications whose channel doesn't exist.
        channelId: 'reminders',
      },
    ])
  }
  // Mark handled for today whether or not something was posted: these are
  // once-a-day digests, not "notify as soon as data appears".
  KV.set(sentKey, ctx.today)
}

// Config handoff from the app. An empty dataKey (signed out, or locked) removes it.
addEventListener('saveConfig', (resolve, reject, args) => {
  try {
    if (args && typeof args.serverUrl === 'string') KV.set('serverUrl', args.serverUrl)
    if (args && typeof args.refreshToken === 'string') KV.set('refreshToken', args.refreshToken)
    if (args && typeof args.dataKey === 'string') {
      if (args.dataKey) KV.set('dataKey', args.dataKey)
      else KV.remove('dataKey')
    }
    resolve()
  } catch (e) {
    reject(e)
  }
})

// Periodic wake (see interval in capacitor.config.ts).
addEventListener('checkNotifications', async (resolve) => {
  try {
    const serverUrl = kvGet('serverUrl')
    const token = kvGet('refreshToken')
    if (serverUrl && token) {
      const ctx = localContext()
      for (const type of TYPES) {
        // A failure of one type (offline, etc.) must not block the others and
        // must not mark it handled, so it retries next wake.
        try {
          await runType(type, serverUrl, token, ctx)
        } catch (_e) {
          /* if fetch fails it doesn't matter */
        }
      }
    }
    resolve()
  } catch (_e) {
    resolve() // failures don't matter
  }
})
