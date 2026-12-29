<script setup lang="ts">
// Shown instead of the app while a sync user's device isn't fully unlocked.
//
//   set-up          the device that created the account chooses the encryption password
//   recovery-key    shows the recovery key; Continue needs "saved it" ticked AND the
//                   key record confirmed on the server (sign-up isn't finished until then)
//   replace-key     set-up was interrupted while the recovery key was on screen, so it
//                   was lost; the password makes a new one
//   waiting         another device created the account and hasn't uploaded the key yet
//   unlock          the key record is here, this device has no key
//   recover         forgotten password: recovery key + a new password
import { computed, ref } from 'vue'
import { useEncryption } from '@/composables/useEncryption'
import { WrongSecretError, RecoveryKeyFormatError } from '@/crypto/e2ee'
import { setSetUpPending, clearSetUpPending } from '@/data/userConfig'
import { signOutAndReload } from '@/data/signOut'
import NewPasswordFields from './NewPasswordFields.vue'
import RecoveryKeyPanel from './RecoveryKeyPanel.vue'

const props = defineProps<{
  username: string
  /** Runs a sync and resolves true if it succeeded. */
  syncNow: () => Promise<boolean>
  syncError: string
}>()
const pending = defineModel<boolean>('pending', { required: true })

const encryption = useEncryption()
const isDev = import.meta.env.DEV

const primaryButton = 'bg-sky-500 text-white rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
const secondaryButton = 'bg-white text-black rounded-md border-2 border-black px-3 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'

const recoveryKey = ref('')
const recoverySaved = ref(false)
const upload = ref<'saving' | 'saved' | 'failed'>('saving')
const wantsRecover = ref(false)

const view = computed(() => {
  const s = encryption.state.value
  if (recoveryKey.value) return 'recovery-key'
  if (s === 'not-set-up') return pending.value ? 'set-up' : 'waiting'
  if (s === 'unlocked' && pending.value) return 'replace-key'
  if (s === 'locked') return wantsRecover.value ? 'recover' : 'unlock'
  return null
})

// Form fields, shared by the views that need them.
const newPassword = ref('')
const password = ref('')
const typedRecoveryKey = ref('')
const busy = ref(false)
const error = ref('')

const run = async (action: () => Promise<void>) => {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (e) {
    error.value = describe(e)
  } finally {
    busy.value = false
  }
}

const describe = (e: unknown) => {
  if (e instanceof WrongSecretError) {
    return e.message === 'Wrong password' ? "That password isn't right." : "That recovery key doesn't match this account."
  }
  if (e instanceof RecoveryKeyFormatError) return e.message + '.'
  return e instanceof Error ? e.message : String(e)
}

const showRecoveryKey = async (key: string) => {
  recoveryKey.value = key
  password.value = ''
  await uploadKeys()
}

const uploadKeys = async () => {
  upload.value = 'saving'
  upload.value = (await props.syncNow()) ? 'saved' : 'failed'
}

const setUp = () => run(async () => showRecoveryKey(await encryption.setUp(newPassword.value)))
const replaceKey = () => run(async () => showRecoveryKey(await encryption.newRecoveryKey(password.value)))
const unlock = () => run(async () => {
  await encryption.unlock(password.value)
  password.value = ''
})
const recover = () => run(async () => {
  await encryption.recover(typedRecoveryKey.value, newPassword.value)
  typedRecoveryKey.value = ''
})
const finish = async () => {
  await clearSetUpPending()
  pending.value = false
  recoveryKey.value = ''
}
const checkAgain = () => run(async () => {
  if (!(await props.syncNow())) throw new Error(`Couldn't reach the server: ${props.syncError}`)
  await encryption.refresh()
})
// Development only: lets an account made before this rule (or the 0.x → 1.0
// cutover device) set up encryption from a device that didn't register.
const setUpHereInstead = async () => {
  await setSetUpPending(props.username)
  pending.value = true
}
const signOut = () => run(signOutAndReload)
</script>

<template>
  <div class="py-6 max-w-md space-y-4" data-testid="encryption-gate">
    <template v-if="view === 'set-up'">
      <h2 class="text-xl font-semibold">Choose an encryption password</h2>
      <p>Your data is encrypted on this device before it syncs, so the server can't read it. This password unlocks it on each of your devices.</p>
      <ul class="list-disc pl-5 space-y-1 text-sm">
        <li>Use something different from your sign-in password.</li>
        <li>Nobody can reset it. If you forget it, only your recovery key gets you back in.</li>
      </ul>
      <NewPasswordFields v-model="newPassword" />
      <button @click="setUp" :disabled="!newPassword || busy" :class="primaryButton">
        {{ busy ? 'Setting up…' : 'Set up encryption' }}
      </button>
    </template>

    <template v-else-if="view === 'recovery-key'">
      <h2 class="text-xl font-semibold">Your recovery key</h2>
      <RecoveryKeyPanel :recovery-key="recoveryKey" v-model:saved="recoverySaved" />
      <p v-if="upload === 'saving'" class="text-sm text-gray-400">Saving your keys to the server…</p>
      <p v-else-if="upload === 'saved'" class="text-sm text-gray-400">Your keys are saved to the server.</p>
      <p v-else class="text-sm text-red-400">
        Couldn't save your keys to the server: {{ syncError }}
        <button @click="uploadKeys" class="underline cursor-pointer ml-1">Try again</button>
      </p>
      <button @click="finish" :disabled="!recoverySaved || upload !== 'saved'" :class="primaryButton">Continue</button>
    </template>

    <template v-else-if="view === 'replace-key'">
      <h2 class="text-xl font-semibold">Finish setting up</h2>
      <p>Set-up was interrupted before your recovery key was saved. Enter your encryption password to make a new one.</p>
      <label class="block">
        <span class="block mb-1">Encryption password</span>
        <input v-model="password" type="password" autocomplete="current-password"
          class="w-full p-1 border rounded-md bg-white text-black" @keyup.enter="password && replaceKey()" />
      </label>
      <button @click="replaceKey" :disabled="!password || busy" :class="primaryButton">
        {{ busy ? 'Working…' : 'Make a new recovery key' }}
      </button>
    </template>

    <template v-else-if="view === 'waiting'">
      <h2 class="text-xl font-semibold">Waiting for encryption set-up</h2>
      <p>Encryption is set up on the device where this account was created. Finish signing up there, and this device will carry on once it has synced.</p>
      <div class="flex flex-wrap gap-2">
        <button @click="checkAgain" :disabled="busy" :class="primaryButton">{{ busy ? 'Checking…' : 'Check again' }}</button>
        <button @click="signOut" :disabled="busy" :class="secondaryButton">Sign out</button>
      </div>
      <button v-if="isDev" @click="setUpHereInstead" class="text-sm underline cursor-pointer text-gray-400">
        Set up on this device instead (development only)
      </button>
    </template>

    <template v-else-if="view === 'unlock'">
      <h2 class="text-xl font-semibold">Unlock your data</h2>
      <p>Enter your encryption password. Each device needs it once.</p>
      <label class="block">
        <span class="block mb-1">Encryption password</span>
        <input v-model="password" type="password" autocomplete="current-password"
          class="w-full p-1 border rounded-md bg-white text-black" @keyup.enter="password && unlock()" />
      </label>
      <div class="flex flex-wrap gap-2">
        <button @click="unlock" :disabled="!password || busy" :class="primaryButton">{{ busy ? 'Unlocking…' : 'Unlock' }}</button>
        <button @click="signOut" :disabled="busy" :class="secondaryButton">Sign out</button>
      </div>
      <button @click="wantsRecover = true; error = ''" class="text-sm underline cursor-pointer">Forgotten it? Use your recovery key</button>
    </template>

    <template v-else-if="view === 'recover'">
      <h2 class="text-xl font-semibold">Use your recovery key</h2>
      <p>Your recovery key unlocks this device, and then you choose a new encryption password. Your other devices stay unlocked.</p>
      <label class="block">
        <span class="block mb-1">Recovery key</span>
        <textarea v-model="typedRecoveryKey" rows="3" autocomplete="off" autocapitalize="characters" spellcheck="false"
          class="w-full p-1 border rounded-md bg-white text-black font-mono" />
      </label>
      <NewPasswordFields v-model="newPassword" label="New encryption password" />
      <div class="flex flex-wrap gap-2">
        <button @click="recover" :disabled="!typedRecoveryKey.trim() || !newPassword || busy" :class="primaryButton">
          {{ busy ? 'Unlocking…' : 'Unlock and set password' }}
        </button>
        <button @click="wantsRecover = false; error = ''" :disabled="busy" :class="secondaryButton">Back</button>
      </div>
    </template>

    <p v-if="error" class="text-red-400 text-sm whitespace-pre-wrap" role="alert">{{ error }}</p>
  </div>
</template>

