import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { CapacitorUpdater } from '@capgo/capacitor-updater'

// Live updates: the native app downloads new web bundles published alongside the
// website (scripts/make-update-bundle.mjs) instead of needing a new APK. Checked
// on launch and whenever the app comes back to the foreground; a new bundle
// downloads quietly and is only switched to on the next cold start (after the
// app was fully closed), so the app never reloads under you mid-use. If a
// bundle fails to start (never calls notifyAppReady), the plugin rolls back to
// the previous one.
//
// Web-only: anything native (a new plugin, permissions, the Background Runner's
// notifications.js) still needs an APK. Bump liveUpdate.minNative in
// package.json alongside the Android versionName when that happens, so older
// apps skip bundles they can't run.

type Manifest = { version: string; url: string; checksum: string; minNative: string }

const MANIFEST_URL = import.meta.env.VITE_UPDATE_URL

let checking = false

export async function startLiveUpdates(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return
    // Confirm this bundle booted, as early as possible — otherwise the plugin
    // treats it as broken and rolls back.
    await CapacitorUpdater.notifyAppReady()
    // This only runs when the JS boots, i.e. a cold start: the moment to switch
    // to a bundle downloaded last session. set() reloads straight into it.
    if (await applyDownloadedBundle()) return
    if (!MANIFEST_URL) return
    void checkForUpdate()
    void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void checkForUpdate()
    })
}

// A fully downloaded bundle that hasn't run yet ('pending') and isn't this one.
// Newest first, in case more than one arrived before a restart.
async function applyDownloadedBundle(): Promise<boolean> {
    try {
        const { bundles } = await CapacitorUpdater.list()
        const pending = bundles
            .filter((b) => b.status === 'pending' && b.version !== __APP_BUILD_ID__)
            .sort((a, b) => b.downloaded.localeCompare(a.downloaded))[0]
        if (!pending) return false
        await CapacitorUpdater.set({ id: pending.id })
        return true
    } catch (e) {
        console.warn('Applying downloaded update failed', e)
        return false
    }
}

async function checkForUpdate(): Promise<void> {
    if (checking || !MANIFEST_URL) return
    checking = true
    try {
        const res = await fetch(MANIFEST_URL, { cache: 'no-store' })
        if (!res.ok) return
        const manifest = (await res.json()) as Manifest
        if (manifest.version === __APP_BUILD_ID__) return

        const { native } = await CapacitorUpdater.current()
        if (compareVersions(native, manifest.minNative) < 0) return

        // Downloaded and waiting (or already run)? Nothing to do. Anything else
        // (a download cut off by the app being closed, or a failed one) is
        // handed back to download(), which resumes or restarts it — but only a
        // few times per version, so a bundle that keeps failing to start
        // (rolled back each time) doesn't loop forever.
        const { bundles } = await CapacitorUpdater.list()
        const existing = bundles.find((b) => b.version === manifest.version && b.status !== 'deleted')
        if (existing && (existing.status === 'pending' || existing.status === 'success')) return
        if (!takeAttempt(manifest.version)) return
        await CapacitorUpdater.download({ url: manifest.url, version: manifest.version, checksum: manifest.checksum })
    } catch (e) {
        console.warn('Live update check failed', e)
    } finally {
        checking = false
    }
}

const MAX_ATTEMPTS = 3
function takeAttempt(version: string): boolean {
    try {
        const key = `liveUpdateAttempts:${version}`
        const attempts = Number(localStorage.getItem(key) ?? 0)
        if (attempts >= MAX_ATTEMPTS) return false
        localStorage.setItem(key, String(attempts + 1))
    } catch {
        // No storage: just try.
    }
    return true
}

// Dotted numeric versions, e.g. "1.10" > "1.9". Negative if a < b.
function compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
        if (diff) return diff
    }
    return 0
}
