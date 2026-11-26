/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SYNC_URL: string
  // Live updates: where the app checks for new web bundles (…/updates/version.json).
  // Unset → live updates off.
  readonly VITE_UPDATE_URL?: string
}

// Set by vite.config.ts: this build's unique id.
declare const __APP_BUILD_ID__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
