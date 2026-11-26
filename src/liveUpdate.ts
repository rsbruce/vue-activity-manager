import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { CapacitorUpdater } from '@capgo/capacitor-updater'

// Live updates: the native app downloads new web bundles published alongside the
// website (scripts/make-update-bundle.mjs) instead of needing a new APK. Checked
// on launch and whenever the app comes back to the foreground; a new bundle
// downloads in the background and takes over the next time the app is
// backgrounded. If it fails to start (never calls notifyAppReady), the plugin
// rolls back to the previous bundle.
//
// Web-only: anything native (a new plugin, permissions, the Background Runner's
// notifications.js) still needs an APK. Bump liveUpdate.minNative in
// package.json alongside the Android versionName when that happens, so older
// apps skip bundles they can't run.

type Manifest = { version: string; url: string; minNative: string }

const MANIFEST_URL = import.meta.env.VITE_UPDATE_URL

let checking = false

export function startLiveUpdates(): void {
    if (!Capacitor.isNativePlatform()) return
    // Confirm this bundle booted, as early as possible — otherwise the plugin
    // treats it as broken and rolls back.
    void CapacitorUpdater.notifyAppReady()
    if (!MANIFEST_URL) return
    void checkForUpdate()
    void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void checkForUpdate()
    })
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

        // Already downloaded (waiting to apply)? Reuse it. One that failed before
        // has been rolled back from, so don't try it again.
        const { bundles } = await CapacitorUpdater.list()
        const existing = bundles.find((b) => b.version === manifest.version)
        if (existing?.status === 'error') return
        const bundle = existing && existing.status !== 'deleted'
            ? existing
            : await CapacitorUpdater.download({ url: manifest.url, version: manifest.version })
        await CapacitorUpdater.next({ id: bundle.id })
    } catch (e) {
        console.warn('Live update check failed', e)
    } finally {
        checking = false
    }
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
