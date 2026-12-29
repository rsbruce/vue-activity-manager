import { logout } from '@/data/authClient'
import { setLocalOnly } from '@/data/userConfig'
import { useEncryption } from '@/composables/useEncryption'

// Signing out ends the session, locks this device (signing back in will need
// the encryption password) and reloads as a local user.
export async function signOutAndReload(): Promise<void> {
  await logout()
  await useEncryption().lock()
  await setLocalOnly()
  window.location.reload()
}
