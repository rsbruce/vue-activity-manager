import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'dev.rsbruce.activitymanager',
  appName: 'Activity Manager',
  webDir: 'dist',
  // Capacitor logs every plugin call (so every SQLite statement) in debug
  // builds, which buries everything else in the console. Our own console
  // output still shows in DevTools (chrome://inspect).
  loggingBehavior: 'none',
  plugins: {
    // Live updates, self-hosted: src/liveUpdate.ts checks our own version.json
    // and downloads bundles itself, so the plugin's automatic mode and every
    // Capgo endpoint (update checks, channels, usage stats) are switched off.
    CapacitorUpdater: {
      autoUpdate: false,
      updateUrl: '',
      channelUrl: '',
      statsUrl: '',
    },
    BackgroundRunner: {
      label: 'dev.rsbruce.activitymanager.notifications',
      // Relative to webDir — public/notifications.js is copied to dist/ by Vite.
      src: 'notifications.js',
      event: 'checkNotifications',
      repeat: true,
      // Minutes. Timing needn't be precise; each wake sends any daily notification
      // whose time has passed and that hasn't been sent yet today.
      interval: 60,
      autoStart: true,
    },
  },
};

export default config;
