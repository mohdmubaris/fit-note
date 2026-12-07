import type { CapacitorConfig } from '@capacitor/cli'

// Android & iPhone apps wrap the same web app (dist/) — one codebase for every platform.
const config: CapacitorConfig = {
  appId: 'com.fitnote.app',
  appName: 'Fit Note',
  webDir: 'dist',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never', scrollEnabled: true },
  server: { androidScheme: 'https' },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_fit', iconColor: '#FF453A' },
  },
}

export default config
