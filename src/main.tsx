import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css'
import { App } from './App'
import { ensureSeed } from './db/db'
import { applyLook } from './state/settings'
import { startSync } from './sync/engine'

applyLook()
// Sync is a no-op for guests and when this build has no Firebase config.
void ensureSeed().then(() => startSync())

// Offline support for the website only — the phone and Windows apps already ship their files.
const isWebsite = /^https?:$/.test(location.protocol) && !Capacitor.isNativePlatform() && !('fitDesktop' in window)
if (isWebsite && import.meta.env.PROD && 'serviceWorker' in navigator) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {})
}

// App shortcuts (installed website): ?action=start, ?action=water:250
const launchAction = new URLSearchParams(location.search).get('action')
if (launchAction) {
  history.replaceState(null, '', location.pathname + location.hash)
  void import('./platform/bridge').then((m) => m.handleAction(launchAction))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
