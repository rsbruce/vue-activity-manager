<script setup lang="ts">
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import type { PluginListenerHandle } from '@capacitor/core'

import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useSyncEngine, databaseName } from '@/composables/useSyncEngine'
import { useEncryption } from '@/composables/useEncryption'
import { refreshCurrent } from '@/router/defineController'
import { getUserConfig, isSetUpPending, type UserMode } from '@/data/userConfig'
import { getRefreshToken } from '@/data/authClient'
import { initNotifications, configureRunner } from '@/data/notifications'
import { setWriteHook } from '@/db'
import { useDemoMode } from '@/composables/useDemoMode'
import { seedDemoData, purgeAllData } from '@/data/demoSeed'
import SyncIndicator from '@/views/components/SyncIndicator.vue'
import MobileNav from '@/views/components/MobileNav.vue'
import DemoModal from '@/views/components/DemoModal.vue'
import EncryptionGate from '@/views/components/encryption/EncryptionGate.vue'
import { hasV0Data, convertV0Database } from '@/migration/cutover'

const SERVER_URL = import.meta.env.VITE_SYNC_URL

// `match`: path prefixes that count as being in this section, so e.g. an
// objective's page highlights Projects.
const NAV_LINKS = [
  { to: '/', label: 'Home', icon: 'house', match: [] },
  { to: '/agenda', label: 'Agenda', icon: 'list-check', match: ['/agenda'] },
  { to: '/project-categories', label: 'Projects', icon: 'diagram-project', match: ['/project-categories', '/projects', '/objectives', '/tasks'] },
  { to: '/calendar', label: 'Calendar', icon: 'calendar-week', match: ['/calendar'] },
  { to: '/events', label: 'Events', icon: 'calendar-check', match: ['/events'] },
  { to: '/people', label: 'People', icon: 'address-book', match: ['/people'] },
  { to: '/journal', label: 'Journal', icon: 'book', match: ['/journal'] },
  { to: '/sync-settings', label: 'Sync', icon: 'rotate', match: ['/sync-settings'] },
]

// Desktop: Sync sits apart at the far right; the rest are the main sections.
const mainNavLinks = NAV_LINKS.filter((l) => l.to !== '/sync-settings')
const syncNavLink = NAV_LINKS.find((l) => l.to === '/sync-settings')!

const isActiveLink = (link: (typeof NAV_LINKS)[number]) =>
  link.to === '/' ? route.path === '/' : link.match.some((p) => route.path === p || route.path.startsWith(p + '/'))

const { isReady, status, isDbEmpty, syncStatus, syncError, init, sync, errorMessage } = useSyncEngine()
const encryption = useEncryption()
const initError = ref('')
// Any sync, even a locked device's key-table-only one: enough to know whether
// to show the encryption gate.
const firstSyncDone = ref(false)
// A sync of everything, which needs this device unlocked.
const firstFullSyncDone = ref(false)

// ── Demo data ────────────────────────────────────────────────────────────────
const { isDemo, setDemo, clearDemo } = useDemoMode()
const seedDismissed = ref(false)
// Until start-up has checked for 0.x data, so the demo offer doesn't flash up first.
const checkingV0 = ref(true)
const seeding = ref(false)
const showPurge = ref(false)
const purging = ref(false)

// Offer to seed only for a local (non-sync) user on a genuinely empty DB, once —
// dismissing ("Start empty") hides it for the session.
const showSeedModal = computed(
  () => isReady.value && isDbEmpty.value && !isSyncUser.value && !isDemo.value && !seedDismissed.value && !checkingV0.value,
)

const onSeed = async () => {
  seeding.value = true
  try {
    await seedDemoData()
    setDemo()
    isDbEmpty.value = false
    await refreshCurrent()
  } finally {
    seeding.value = false
  }
}

const onPurge = async () => {
  purging.value = true
  try {
    await purgeAllData()
    clearDemo()
    isDbEmpty.value = true
    seedDismissed.value = false
    showPurge.value = false
    await refreshCurrent()
  } finally {
    purging.value = false
  }
}

// Local identity/mode, read from Preferences on boot (not env).
const userMode = ref<UserMode | null>(null)
const username = ref<string | null>(null)
const isSyncUser = computed(() => userMode.value === 'sync' && !!username.value)

// Boot-screen text. A failed first sync on an empty DB is the one case where
// the error must be shown inline — there's no app behind it to fall back to.
// (The periodic timer keeps retrying, so recovery is automatic.)
const bootMessage = computed(() => {
  if (initError.value) return initError.value
  if (syncStatus.value === 'failed') return `First sync failed: ${syncError.value}`
  return status.value
})

// Sync in the background; when the pull applied rows, re-run the current
// route's controller so the visible page reflects them. Only sync users sync.
// A device that isn't unlocked can't encrypt or decrypt, so it syncs only the
// key table: enough to pull the key record it needs to unlock, or to see that
// set-up hasn't happened yet.
const doSync = async () => {
  if (!isSyncUser.value || syncPaused) return
  const unlocked = encryption.state.value === 'unlocked'
  try {
    const { pulled } = await sync(SERVER_URL, username.value!, unlocked ? undefined : { tables: ['encryption_keys'] })
    firstSyncDone.value = true
    if (unlocked) firstFullSyncDone.value = true
    if (pulled > 0) {
      // A pull may have brought the key record from another device.
      await encryption.refresh()
      await refreshCurrent()
    }
  } catch {
    // Surfaced via the SyncIndicator; nothing to do here.
  }
}

// All sync triggers — the local-write hook, the periodic timer, and visibility
// changes — funnel through here. scheduleSync's trailing debounce coalesces a
// burst of writes (one user action is often several) into a single sync;
// runSync's single-flight guard prevents overlapping syncs and re-runs once if a
// write lands while a sync is in flight, so nothing is left unsynced.
let syncDebounce: ReturnType<typeof setTimeout> | null = null
let syncInFlight: Promise<void> | null = null
let syncDirty = false
// Set while the 0.x conversion holds a transaction open on the database.
let syncPaused = false

// Resolves when the sync loop has finished, including any re-run for a write
// that landed mid-sync, so a caller can wait for its own change to be pushed.
const runSync = (): Promise<void> => {
  if (syncInFlight) { syncDirty = true; return syncInFlight }
  syncInFlight = (async () => {
    try {
      do {
        syncDirty = false
        await doSync()
      } while (syncDirty)
    } finally {
      syncInFlight = null
    }
  })()
  return syncInFlight
}

// For the encryption gate: sync now and say whether it worked.
const syncNow = async () => {
  await runSync()
  return syncStatus.value === 'success'
}

// ── 0.x → 1.0 cutover ───────────────────────────────────────────────────────
// Converts this device's 0.x database into the open 1.0 one. Sync waits, since
// the conversion holds one transaction open on the database the whole time.
const converting = ref(false)
const convertV0 = async () => {
  syncPaused = true
  converting.value = true
  try {
    await syncInFlight
    const report = await convertV0Database(isSyncUser.value ? username.value! : 'local', { syncFirst: isSyncUser.value })
    console.info('Converted from 0.x', report)
    isDbEmpty.value = false
    await refreshCurrent()
  } finally {
    converting.value = false
    syncPaused = false
  }
}

const scheduleSync = (delay = 750) => {
  if (!isSyncUser.value) return
  if (syncDebounce) clearTimeout(syncDebounce)
  syncDebounce = setTimeout(() => { syncDebounce = null; runSync() }, delay)
}

// The boot screen blocks only while there is nothing to show: a sync user on a
// fresh (empty) DB waiting on their first sync. Local/fresh users and users
// with existing data render as soon as the DB is open.
// The boot screen shows before the encryption gate, until the first sync of
// any kind; and after it, while an unlocked device with an empty database
// waits for its first full sync to fill it.
const booting = computed(() => !isReady.value || (!isSyncUser.value && converting.value) || (isSyncUser.value && isDbEmpty.value && !firstSyncDone.value))
const awaitingData = computed(() => isSyncUser.value && isDbEmpty.value && !firstFullSyncDone.value)

// ── Encryption ──────────────────────────────────────────────────────────────
// A sync user sees the gate instead of the app until this device is unlocked,
// and, on the device that set encryption up, until set-up is finished.
const setUpPending = ref(false)
const showEncryptionGate = computed(
  () => isSyncUser.value && (encryption.state.value !== 'unlocked' || setUpPending.value),
)
// Once unlocked, sync everything straight away rather than waiting for the timer.
watch(() => encryption.state.value, (state) => {
  if (state === 'unlocked') runSync()
})

let timer: ReturnType<typeof setInterval> | null = null
const onVisible = () => {
  if (document.visibilityState === 'visible' && isReady.value) {
    runSync()
  }
}

onMounted(async () => {
  const cfg = await getUserConfig()
  userMode.value = cfg.mode
  username.value = cfg.username

  // Sync users open a per-username database; everyone else shares the local one.
  const dbUserId = isSyncUser.value ? username.value! : 'local'
  try {
    await init(dbUserId)   // opens DB, applies schema, setDb(adapter)
    // Only sync users' data leaves the device, so only they have encryption.
    await encryption.init(isSyncUser.value ? databaseName(dbUserId) : null)
    if (isSyncUser.value) setUpPending.value = await isSetUpPending(username.value!)
    // Signed out, with nothing in 1.0 yet but data from 0.x: bring it across.
    // (Signed in, that happens with encryption set-up; see EncryptionGate.)
    if (!isSyncUser.value && isDbEmpty.value && (await hasV0Data('local'))) {
      status.value = 'Bringing your data across from the previous version…'
      await convertV0()
    }
  } catch (e) {
    initError.value = errorMessage(e)
    return
  } finally {
    checkingV0.value = false
  }

  if (isSyncUser.value) {
    if (isDbEmpty.value) status.value = 'Syncing for the first time...'
    runSync()
    timer = setInterval(onVisible, 30_000)
    document.addEventListener('visibilitychange', onVisible)
    // Any local write schedules a (debounced) sync so changes don't sit trapped.
    setWriteHook(() => scheduleSync())
  }

  // Seed the background-notifications runner with the current refresh token
  // (covers the already-logged-in-at-boot case; logins/refreshes update it too).
  await initNotifications()
  await configureRunner(await getRefreshToken())
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  if (syncDebounce) clearTimeout(syncDebounce)
  setWriteHook(null)
  document.removeEventListener('visibilitychange', onVisible)
})

const route = useRoute()
const router = useRouter()

// Android hardware back button: step back through router history like the web,
// exiting the app only when there's nowhere left to go back to. Native only.
let backButtonHandle: PluginListenerHandle | null = null
onMounted(async () => {
  if (!Capacitor.isNativePlatform()) return
  backButtonHandle = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) router.back()
    else CapacitorApp.exitApp()
  })
})

onBeforeUnmount(() => {
  backButtonHandle?.remove()
})

</script>

<template>
  <MobileNav :links="NAV_LINKS" :is-active="isActiveLink" @purge="showPurge = true" />
  <!-- Desktop nav: full-width bar pinned to the top (h-14; the Timetable's own
       sticky bars offset by that), with the current section as a white pill. -->
  <header class="hidden md:block sticky top-0 z-40 h-14 bg-slate-900/90 backdrop-blur border-b border-slate-700">
    <nav class="container max-w-5xl mx-auto h-full px-1 flex items-center gap-1 overflow-x-auto">
      <img src="/favicon.svg" alt="" class="w-6 h-6 mr-3 shrink-0 rounded-sm" />
      <RouterLink
        v-for="link in mainNavLinks"
        :key="link.to"
        :to="link.to"
        class="shrink-0 px-3 py-1.5 rounded-md transition-colors hover:no-underline"
        :class="isActiveLink(link) ? 'bg-white text-slate-900! font-semibold shadow-md' : 'text-slate-300 hover:bg-slate-800 hover:text-white'"
        :aria-current="isActiveLink(link) ? 'page' : undefined"
      ><font-awesome-icon :icon="link.icon" class="mr-1.5 text-sm" />{{ link.label }}</RouterLink>
      <div class="ml-auto shrink-0 flex items-center gap-2">
        <button
          v-if="isDemo"
          type="button"
          class="bg-red-600 text-white text-sm px-3 py-1 rounded-md cursor-pointer"
          @click="showPurge = true"
        >Purge demo data</button>
        <RouterLink
          :to="syncNavLink.to"
          class="px-3 py-1.5 rounded-md transition-colors hover:no-underline"
          :class="isActiveLink(syncNavLink) ? 'bg-white text-slate-900! font-semibold shadow-md' : 'text-slate-300 hover:bg-slate-800 hover:text-white'"
          :aria-current="isActiveLink(syncNavLink) ? 'page' : undefined"
        ><font-awesome-icon :icon="syncNavLink.icon" class="mr-1.5 text-sm" />{{ syncNavLink.label }}</RouterLink>
      </div>
    </nav>
  </header>
  <div class="container max-w-5xl mx-auto pt-2 md:pt-4 mb-10 px-1">
    <div v-if="booting" class="boot">
      <p>{{ bootMessage }}</p>
    </div>
    <EncryptionGate
      v-else-if="showEncryptionGate"
      v-model:pending="setUpPending"
      :username="username!"
      :sync-now="syncNow"
      :sync-error="syncError"
      :server-checked="firstSyncDone"
      :db-empty="isDbEmpty"
      :convert-v0="convertV0"
    />
    <div v-else-if="awaitingData" class="boot">
      <p>{{ syncStatus === 'failed' ? `First sync failed: ${syncError}` : 'Syncing for the first time...' }}</p>
    </div>
    <template v-else>
        <h1 class="hidden md:block text-2xl">{{ route.name }}</h1>
      <RouterView />
    </template>
    <SyncIndicator v-if="isSyncUser" />
  </div>

  <DemoModal
    :open="showSeedModal"
    title="Load demo data?"
    message="This looks like a fresh install. Want to fill the app with a sample of projects, objectives, tasks, events, reminders, people and journal entries so you can explore every screen? It stays on this device and you can wipe it any time."
    confirm-label="Load demo data"
    cancel-label="Start empty"
    :busy="seeding"
    @confirm="onSeed"
    @cancel="seedDismissed = true"
  />

  <DemoModal
    :open="showPurge"
    title="Purge demo data?"
    message="This permanently deletes all data on this device and returns the app to an empty state. This can't be undone."
    confirm-label="Purge demo data"
    cancel-label="Cancel"
    confirm-class="bg-red-600"
    :busy="purging"
    @confirm="onPurge"
    @cancel="showPurge = false"
  />
</template>
