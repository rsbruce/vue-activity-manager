// Bundles the notification runner (src/runner/notifications.ts) into a single
// classic script, public/notifications.js, which Capacitor's background runner
// loads from the APK. Run with `npm run build:runner`; the output is committed,
// because Vite copies public/ into every build as it is.
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: 'public',
    emptyOutDir: false,
    // QuickJS supports ES2020; nothing newer is needed.
    target: 'es2020',
    minify: false,
    lib: {
      entry: fileURLToPath(new URL('./src/runner/notifications.ts', import.meta.url)),
      formats: ['iife'],
      name: 'NotificationsRunner',
      fileName: () => 'notifications.js',
    },
  },
})
