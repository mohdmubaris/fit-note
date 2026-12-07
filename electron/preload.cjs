// Minimal, validated bridge between the page and the desktop shell. No Node APIs are exposed.
const { contextBridge, ipcRenderer } = require('electron')

// Actions from docs/NATIVE-CONTRACT.md §3 (checked again in main.cjs).
const ACTION = /^(start|set:done|rest:(\+15|-15|skip)|open:(workout|water|progress)|water:\d{1,4}|weight:\d{1,3}(\.\d{1,2})?)$/
const isAction = (a) => typeof a === 'string' && a.length <= 24 && ACTION.test(a)

// Actions that arrive before the app has subscribed are kept (max 20) and replayed to the first listener.
const actionListeners = new Set()
let pending = []
ipcRenderer.on('fit:action', (_e, action) => {
  if (!isAction(action)) return
  if (actionListeners.size === 0) {
    if (pending.length < 20) pending.push(action)
    return
  }
  for (const cb of actionListeners) {
    try {
      cb(action)
    } catch {}
  }
})

// Bubble window only: main tells the page when the panel opens / folds back into the coin.
const bubbleListeners = new Set()
let bubbleOpen = false
ipcRenderer.on('fit:bubble', (_e, open) => {
  bubbleOpen = !!open
  for (const cb of bubbleListeners) {
    try {
      cb(bubbleOpen)
    } catch {}
  }
})

const api = {
  isDesktop: true,
  /** subscribe to tray / shortcut / bubble actions ("start", "water:250", "open:workout", …); returns an unsubscribe function */
  onAction: (cb) => {
    if (typeof cb !== 'function') return () => {}
    actionListeners.add(cb)
    if (pending.length) {
      const queued = pending
      pending = []
      for (const a of queued) {
        try {
          cb(a)
        } catch {}
      }
    }
    return () => actionListeners.delete(cb)
  },
  /** show / hide the floating bubble */
  toggleBubble: () => ipcRenderer.send('fit:toggle-bubble'),
  /** bring the main window to the front; optionally deliver a contract action to it */
  showMain: (action) => ipcRenderer.send('fit:show-main', isAction(action) ? action : undefined),
  /** deliver a contract action to the main window without raising it (used by the bubble's quick-log buttons) */
  sendAction: (action) => {
    if (isAction(action)) ipcRenderer.send('fit:send-action', action)
  },
  /** open an https link in the user's browser */
  openExternal: (url) => {
    if (typeof url === 'string' && url.startsWith('https://') && url.length < 2000) ipcRenderer.send('fit:open-external', url)
  },
  // ── bubble window only (ignored by main when called from the main window) ──
  /** true = grow from the 64 px coin to the panel, false = fold back */
  bubbleExpand: (open) => ipcRenderer.send('fit:bubble-expand', !!open),
  /** drag the frameless bubble: ('start') on pointerdown, ('move', dx, dy) with screen-pixel deltas since start, ('end') on pointerup */
  bubbleDrag: (phase, dx, dy) => {
    if (phase === 'start' || phase === 'end') ipcRenderer.send('fit:bubble-drag', phase)
    else if (phase === 'move' && Number.isFinite(dx) && Number.isFinite(dy)) ipcRenderer.send('fit:bubble-drag', 'move', Number(dx), Number(dy))
  },
  /** main opened / folded the panel (shortcut, click outside); fires once with the current state; returns an unsubscribe function */
  onBubble: (cb) => {
    if (typeof cb !== 'function') return () => {}
    bubbleListeners.add(cb)
    try {
      cb(bubbleOpen)
    } catch {}
    return () => bubbleListeners.delete(cb)
  },
}

contextBridge.exposeInMainWorld('fitDesktop', Object.freeze(api))
