<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getUserConfig, setSyncUser, setSetUpPending } from '@/data/userConfig'
import { getRefreshToken, login, registerAndLogin } from '@/data/authClient'
import { signOutAndReload } from '@/data/signOut'
import { useEncryption } from '@/composables/useEncryption'
import { WrongSecretError } from '@/crypto/e2ee'
import { useSyncEngine } from '@/composables/useSyncEngine'
import { copyLocalDataTo } from '@/data/carryOver'
import NewPasswordFields from '@/views/components/encryption/NewPasswordFields.vue'
import RecoveryKeyPanel from '@/views/components/encryption/RecoveryKeyPanel.vue'

type Tab = 'login' | 'register'

const tab = ref<Tab>('login')
const username = ref('')
const password = ref('')
const signupSecret = ref('')
const loggedIn = ref(false)
const busy = ref(false)
const error = ref('')

onMounted(async () => {
  const cfg = await getUserConfig()
  username.value = cfg.username ?? ''
  signedOutDb.value = cfg.mode !== 'sync'
  loggedIn.value = !!(await getRefreshToken())
})

const switchTab = (t: Tab) => {
  tab.value = t
  error.value = ''
}

const doLogin = async () => {
  const name = username.value.trim()
  if (!name || !password.value || busy.value) return
  await run(() => login(name, password.value), name, false)
}

// Registering with signed-out data on this device asks whether to copy it into
// the new account first.
const { isDbEmpty } = useSyncEngine()
const askCarryOver = ref(false)
// The open database is the signed-out one. (A sync user whose session ran out
// also sees Register, but their open database is the old account's.)
const signedOutDb = ref(false)
// Set once the account exists, so a retry after a failed copy doesn't try to
// register the same name again.
const registeredAs = ref<string | null>(null)

const doRegister = async () => {
  const name = username.value.trim()
  if (!name || !password.value || !signupSecret.value || busy.value) return
  if (signedOutDb.value && !isDbEmpty.value) askCarryOver.value = true
  else await register(name, false)
}

const chooseCarryOver = async (carry: boolean) => {
  askCarryOver.value = false
  await register(username.value.trim(), carry)
}

const register = async (name: string, carry: boolean) => {
  await run(async () => {
    if (registeredAs.value !== name) {
      await registerAndLogin(name, password.value, signupSecret.value)
      registeredAs.value = name
    }
    if (carry) {
      busyLabel.value = 'Copying your data…'
      try {
        await copyLocalDataTo(name)
      } catch (e) {
        throw new Error(`Your account was made, but your data couldn't be copied into it: ${e instanceof Error ? e.message : String(e)}\nPress Register to try again.`)
      }
    }
  }, name, true)
}

// Shared submit wrapper: on success, mark the user as a sync user and reload so
// boot re-runs against the sync database with authed sync. A new account also
// marks this device as the one that sets up encryption, which the encryption
// gate does straight after the reload.
const busyLabel = ref('')
const run = async (action: () => Promise<void>, name: string, isNewAccount: boolean) => {
  busy.value = true
  busyLabel.value = ''
  error.value = ''
  try {
    await action()
    if (isNewAccount) await setSetUpPending(name)
    await setSyncUser(name)
    window.location.reload()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    busy.value = false
  }
}

const signOut = async () => {
  if (busy.value) return
  busy.value = true
  await signOutAndReload()
}

// ── Encryption ──────────────────────────────────────────────────────────────
// Both actions need the current encryption password: this device only holds a
// key it can use, not one it can re-wrap.
const encryption = useEncryption()
const encryptionTask = ref<'change-password' | 'new-recovery-key' | null>(null)
const currentEncryptionPassword = ref('')
const newEncryptionPassword = ref('')
const newRecoveryKey = ref('')
const recoverySaved = ref(false)
const encryptionBusy = ref(false)
const encryptionError = ref('')
const encryptionDone = ref('')

const startEncryptionTask = (task: 'change-password' | 'new-recovery-key' | null) => {
  encryptionTask.value = task
  currentEncryptionPassword.value = ''
  newRecoveryKey.value = ''
  encryptionError.value = ''
  encryptionDone.value = ''
}

const runEncryption = async (action: () => Promise<void>) => {
  encryptionBusy.value = true
  encryptionError.value = ''
  try {
    await action()
  } catch (e) {
    encryptionError.value = e instanceof WrongSecretError ? "That password isn't right." : e instanceof Error ? e.message : String(e)
  } finally {
    encryptionBusy.value = false
  }
}

const changeEncryptionPassword = () => runEncryption(async () => {
  await encryption.changePassword(currentEncryptionPassword.value, newEncryptionPassword.value)
  startEncryptionTask(null)
  encryptionDone.value = 'Encryption password changed. Your other devices stay unlocked.'
})

const makeNewRecoveryKey = () => runEncryption(async () => {
  newRecoveryKey.value = await encryption.newRecoveryKey(currentEncryptionPassword.value)
  currentEncryptionPassword.value = ''
})

const finishNewRecoveryKey = () => {
  startEncryptionTask(null)
  encryptionDone.value = 'New recovery key made. The old one no longer works.'
}

// Which web bundle is running: compare with /updates/version.json to check
// that a live update has been applied on the native app.
const buildId = __APP_BUILD_ID__
</script>

<template>
  <div class="py-6 max-w-sm space-y-4">
    <template v-if="loggedIn">
      <p>Signed in as <strong>{{ username }}</strong>.</p>
      <button
        @click="signOut"
        :disabled="busy"
        class="bg-red-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >Log out</button>

      <section v-if="encryption.state.value === 'unlocked'" class="pt-4 space-y-3" data-testid="encryption-settings">
        <h2 class="text-lg font-semibold">Encryption</h2>
        <p class="text-sm">Your data is encrypted before it syncs. This device is unlocked.</p>

        <div v-if="!encryptionTask" class="flex flex-wrap gap-2">
          <button @click="startEncryptionTask('change-password')" class="rounded-md border-2 border-black px-3 py-1 cursor-pointer bg-white text-black">Change encryption password</button>
          <button @click="startEncryptionTask('new-recovery-key')" class="rounded-md border-2 border-black px-3 py-1 cursor-pointer bg-white text-black">Make a new recovery key</button>
        </div>

        <template v-else-if="!newRecoveryKey">
          <label class="block">
            <span class="block mb-1">Current encryption password</span>
            <input v-model="currentEncryptionPassword" type="password" autocomplete="current-password"
              class="w-full p-1 border rounded-md bg-white text-black" />
          </label>
          <NewPasswordFields v-if="encryptionTask === 'change-password'" v-model="newEncryptionPassword" label="New encryption password" />
          <p v-else class="text-sm">Your current recovery key will stop working.</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="encryptionTask === 'change-password'"
              @click="changeEncryptionPassword"
              :disabled="!currentEncryptionPassword || !newEncryptionPassword || encryptionBusy"
              class="bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >{{ encryptionBusy ? 'Changing…' : 'Change password' }}</button>
            <button
              v-else
              @click="makeNewRecoveryKey"
              :disabled="!currentEncryptionPassword || encryptionBusy"
              class="bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >{{ encryptionBusy ? 'Working…' : 'Make a new recovery key' }}</button>
            <button @click="startEncryptionTask(null)" :disabled="encryptionBusy" class="rounded-md border-2 border-black px-3 py-1 cursor-pointer bg-white text-black disabled:opacity-50">Cancel</button>
          </div>
        </template>

        <template v-else>
          <RecoveryKeyPanel :recovery-key="newRecoveryKey" v-model:saved="recoverySaved" />
          <button
            @click="finishNewRecoveryKey"
            :disabled="!recoverySaved"
            class="bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >Done</button>
        </template>

        <p v-if="encryptionError" class="text-red-400 text-sm" role="alert">{{ encryptionError }}</p>
        <p v-if="encryptionDone" class="text-sm text-green-400">{{ encryptionDone }}</p>
      </section>
    </template>

    <template v-else>
      <div class="flex border-b">
        <button
          @click="switchTab('login')"
          class="px-4 py-1 cursor-pointer border-b-2 -mb-px"
          :class="tab === 'login' ? 'border-sky-400 font-semibold' : 'border-transparent opacity-60'"
        >Log in</button>
        <button
          @click="switchTab('register')"
          class="px-4 py-1 cursor-pointer border-b-2 -mb-px"
          :class="tab === 'register' ? 'border-sky-400 font-semibold' : 'border-transparent opacity-60'"
        >Register</button>
      </div>

      <label class="block">
        <span class="block mb-1">Username</span>
        <input v-model="username" type="text" autocomplete="username"
          class="w-full p-1 border rounded-md bg-white text-black" />
      </label>
      <label class="block">
        <span class="block mb-1">Password</span>
        <input v-model="password" type="password"
          :autocomplete="tab === 'login' ? 'current-password' : 'new-password'"
          class="w-full p-1 border rounded-md bg-white text-black"
          @keyup.enter="tab === 'login' ? doLogin() : undefined" />
      </label>
      <label v-if="tab === 'register'" class="block">
        <span class="block mb-1">Signup secret</span>
        <input v-model="signupSecret" type="password"
          class="w-full p-1 border rounded-md bg-white text-black"
          @keyup.enter="doRegister" />
      </label>
      <p v-if="tab === 'register'" class="text-sm text-gray-400">Next, you'll choose a separate encryption password, which keeps your data unreadable to the server.</p>

      <button
        v-if="tab === 'login'"
        @click="doLogin"
        :disabled="!username.trim() || !password || busy"
        class="bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >{{ busy ? 'Logging in…' : 'Log in' }}</button>
      <button
        v-else
        @click="doRegister"
        :disabled="!username.trim() || !password || !signupSecret || busy"
        class="bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >{{ busy ? (busyLabel || 'Registering…') : 'Register' }}</button>

      <p v-if="error" class="text-red-400 text-sm whitespace-pre-wrap">{{ error }}</p>

      <Teleport to="body">
        <div
          v-if="askCarryOver"
          class="fixed inset-0 z-[70] bg-gray-700/80 flex items-center justify-center p-4"
          @click.self="askCarryOver = false"
        >
          <div class="w-full max-w-md space-y-4 p-5 bg-white text-black rounded-md shadow-md" role="dialog" aria-labelledby="carry-over-title">
            <h3 id="carry-over-title" class="text-lg font-semibold">Copy your data into your new account?</h3>
            <p class="text-sm text-gray-700">This device has data you made without an account. Copied into your account, it syncs to your other devices, encrypted.</p>
            <p class="text-sm text-gray-700">Either way, it also stays on this device, and you'll see it again if you sign out.</p>
            <div class="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" class="px-3 py-1 rounded-md border border-gray-400 cursor-pointer" @click="askCarryOver = false">Cancel</button>
              <button type="button" class="px-3 py-1 rounded-md border border-gray-400 cursor-pointer" @click="chooseCarryOver(false)">Start empty</button>
              <button type="button" class="px-3 py-1 rounded-md text-white bg-sky-500 cursor-pointer" @click="chooseCarryOver(true)">Copy my data</button>
            </div>
          </div>
        </div>
      </Teleport>
    </template>
    <p class="text-xs text-gray-400">Build {{ buildId }}</p>
  </div>
</template>
