/**
 * Fit Note for Windows (Electron).
 * Security: sandboxed renderer, context isolation, no Node in the page, strict CSP,
 * navigation locked to the app, only https links open externally, minimal permissions.
 */
const { app, BrowserWindow, Menu, Notification, Tray, globalShortcut, ipcMain, nativeImage, nativeTheme, net, protocol, screen, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
const HOST = 'fitnote'
const ORIGIN = `app://${HOST}`
const STATE_FILE = path.join(app.getPath('userData'), 'window-state.json')
const SHORTCUT = 'CommandOrControl+Alt+F'
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.gstatic.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Firebase Auth + Firestore (identitytoolkit / securetoken / firestore live under googleapis.com)
  "connect-src 'self' https://*.googleapis.com https://*.cloudfunctions.net https://*.run.app",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-src 'none'",
  "form-action 'self'",
].join('; ')

// Actions from docs/NATIVE-CONTRACT.md §3. Anything else is dropped.
const ACTION = /^(start|set:done|rest:(\+15|-15|skip)|open:(workout|water|progress)|water:\d{1,4}|weight:\d{1,3}(\.\d{1,2})?)$/
const isAction = (a) => typeof a === 'string' && a.length <= 24 && ACTION.test(a)

app.setAppUserModelId('com.fitnote.app')
nativeTheme.themeSource = 'system'

// one instance only: a second launch focuses the existing window
const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])

/** @type {BrowserWindow | null} */ let win = null
/** @type {Tray | null} */ let tray = null
/** @type {BrowserWindow | null} */ let bubble = null
let bubbleOpen = false
/** @type {{x:number,y:number}|null} */ let dragFrom = null
const COIN = 64
const PANEL = { width: 320, height: 420 }
let quitting = false

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return {}
  }
}
function writeState(patch) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...patch }))
  } catch {}
}
function onScreen(b) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return undefined
  const visible = screen.getAllDisplays().some((d) => b.x >= d.bounds.x - 50 && b.y >= d.bounds.y - 50 && b.x < d.bounds.x + d.bounds.width && b.y < d.bounds.y + d.bounds.height)
  return visible ? b : undefined
}

function serveApp() {
  protocol.handle('app', async (req) => {
    let url
    try {
      url = new URL(req.url)
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    if (url.host !== HOST) return new Response('Forbidden', { status: 403 })
    const { pathname } = url
    // service workers aren't used in the desktop app
    if (pathname === '/registerSW.js' || pathname === '/sw.js') return new Response('', { headers: { 'content-type': 'text/javascript' } })
    let rel
    try {
      rel = decodeURIComponent(pathname)
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    if (rel.includes('\0')) return new Response('Bad request', { status: 400 })
    let file = path.normalize(path.join(DIST, rel))
    // path traversal guard: must stay inside dist/ (with the separator, so "dist-admin" etc. don't match)
    if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('Forbidden', { status: 403 })
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    const res = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(res.headers)
    if (file.endsWith('.mjs') || file.endsWith('.js')) headers.set('content-type', 'text/javascript')
    headers.set('Content-Security-Policy', CSP)
    headers.set('X-Content-Type-Options', 'nosniff')
    return new Response(res.body, { status: res.status, headers })
  })
}

function harden(w) {
  // only https links leave the app, and they open in the user's browser
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN + '/')) {
      e.preventDefault()
      if (url.startsWith('https://')) shell.openExternal(url)
    }
  })
  w.webContents.on('will-attach-webview', (e) => e.preventDefault())
}

const webPreferences = () => ({
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  spellcheck: false,
  // the rest timer must keep ticking while the window is hidden in the tray
  backgroundThrottling: false,
  devTools: !app.isPackaged,
})

function createMain() {
  const s = readState()
  win = new BrowserWindow({
    ...(onScreen(s.main) ?? { width: 1280, height: 840 }),
    minWidth: 360,
    minHeight: 600,
    show: false,
    title: 'Fit Note',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: webPreferences(),
  })
  if (s.maximized) win.maximize()
  harden(win)
  win.loadURL(`${ORIGIN}/index.html`)
  const startHidden = process.argv.includes('--hidden')
  win.once('ready-to-show', () => !startHidden && win && win.show())
  const save = () => win && !win.isMinimized() && writeState({ main: win.getNormalBounds(), maximized: win.isMaximized() })
  win.on('resize', save)
  win.on('move', save)
  // closing keeps Fit Note in the tray (rest timer, bubble and quick log stay available)
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    win.hide()
    if (!readState().trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'Fit Note is still running', body: 'Find it in the system tray. Right-click the icon to quit.' }).show()
      writeState({ trayHintShown: true })
    }
  })
  win.on('closed', () => (win = null))
}

/** deliver a contract action to the main renderer (waits for the page if it is still loading) */
function sendAction(action) {
  if (!isAction(action)) return
  if (!win) createMain()
  const wc = win.webContents
  const go = () => !wc.isDestroyed() && wc.send('fit:action', action)
  if (wc.isLoading()) wc.once('did-finish-load', go)
  else go()
}

function showMain(action) {
  if (!win) createMain()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (action) sendAction(action)
}

// ───────── Floating bubble: drag it anywhere, click to open the panel, Ctrl+Alt+F from any app ─────────
function bubbleSpot() {
  const s = readState()
  const area = screen.getPrimaryDisplay().workArea
  return s.bubble && onScreen(s.bubble) ? { x: s.bubble.x, y: s.bubble.y } : { x: area.x + area.width - COIN - 24, y: area.y + Math.round(area.height * 0.55) }
}
function toggleBubble(force) {
  const on = force ?? !bubble
  if (!on) {
    bubble?.close()
    return
  }
  if (bubble) return bubble.show()
  const p = bubbleSpot()
  bubble = new BrowserWindow({
    x: p.x,
    y: p.y,
    width: COIN,
    height: COIN,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    title: 'Fit Note bubble',
    backgroundColor: '#00000000',
    webPreferences: webPreferences(),
  })
  bubble.setAlwaysOnTop(true, 'floating')
  harden(bubble)
  bubble.loadURL(`${ORIGIN}/index.html#bubble`)
  bubble.on('closed', () => {
    bubble = null
    bubbleOpen = false
    dragFrom = null
    writeState({ bubbleOn: quitting ? readState().bubbleOn : false })
    buildTray()
  })
  // click elsewhere → the panel folds back into the coin
  bubble.on('blur', () => bubbleOpen && setBubble(false, true))
  writeState({ bubbleOn: true })
  buildTray()
}
/** coin ↔ panel; the panel opens towards the middle of the screen so it always fits */
function setBubble(open, tell) {
  if (!bubble) return
  const b = bubble.getBounds()
  const area = screen.getDisplayMatching(b).workArea
  if (open && !bubbleOpen) {
    const x = Math.min(Math.max(area.x, b.x + COIN - PANEL.width), area.x + area.width - PANEL.width)
    const y = Math.min(Math.max(area.y, b.y), area.y + area.height - PANEL.height)
    writeState({ bubble: { x: b.x, y: b.y } })
    bubble.setBounds({ x, y, ...PANEL })
    bubble.focus()
  } else if (!open && bubbleOpen) {
    const p = bubbleSpot()
    bubble.setBounds({ x: p.x, y: p.y, width: COIN, height: COIN })
  }
  bubbleOpen = open
  if (tell && !bubble.webContents.isDestroyed()) bubble.webContents.send('fit:bubble', open)
}
/** global shortcut: no bubble → show it with the panel open; bubble on screen → hide it */
function shortcutBubble() {
  if (bubble) return toggleBubble(false)
  toggleBubble(true)
  const b = bubble
  const go = () => bubble === b && setBubble(true, true)
  if (b.webContents.isLoading()) b.webContents.once('did-finish-load', go)
  else go()
}

function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')))
    tray.setToolTip('Fit Note')
    tray.on('click', () => showMain())
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Fit Note', click: () => showMain() },
      { type: 'separator' },
      { label: 'Start workout', click: () => showMain('start') },
      // logged in the background: the window is not brought to the front
      { label: '+ 250 ml water', click: () => sendAction('water:250') },
      { type: 'separator' },
      { label: bubble ? 'Hide bubble' : 'Show bubble', accelerator: 'Ctrl+Alt+F', click: () => toggleBubble() },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked, args: ['--hidden'] }),
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true
          app.quit()
        },
      },
    ]),
  )
}

// ───────── renderer → main (validated) ─────────
// only our own page (app://fitnote), in its top frame, may use these channels
const fromApp = (e) => {
  try {
    const f = e.senderFrame
    if (!f || f.parent) return false
    const u = new URL(f.url)
    return u.protocol === 'app:' && u.host === HOST
  } catch {
    return false
  }
}
const fromBubble = (e) => fromApp(e) && !!bubble && BrowserWindow.fromWebContents(e.sender) === bubble

ipcMain.on('fit:open-external', (e, url) => {
  if (!fromApp(e) || typeof url !== 'string' || url.length >= 2000) return
  try {
    if (new URL(url).protocol === 'https:') shell.openExternal(url)
  } catch {}
})
ipcMain.on('fit:show-main', (e, action) => {
  if (!fromApp(e)) return
  showMain(isAction(action) ? action : undefined)
})
// the bubble (or any app window) hands an action to the main window without raising it
ipcMain.on('fit:send-action', (e, action) => fromApp(e) && sendAction(action))
ipcMain.on('fit:toggle-bubble', (e) => fromApp(e) && toggleBubble())
ipcMain.on('fit:bubble-expand', (e, open) => fromBubble(e) && setBubble(!!open, false))
ipcMain.on('fit:bubble-drag', (e, phase, dx, dy) => {
  if (!fromBubble(e)) return
  if (phase === 'start') {
    const b = bubble.getBounds()
    dragFrom = { x: b.x, y: b.y }
  } else if (phase === 'move' && dragFrom && Number.isFinite(dx) && Number.isFinite(dy) && Math.abs(dx) < 20000 && Math.abs(dy) < 20000) {
    bubble.setPosition(Math.round(dragFrom.x + dx), Math.round(dragFrom.y + dy))
  } else if (phase === 'end') {
    dragFrom = null
    if (!bubbleOpen) {
      const b = bubble.getBounds()
      writeState({ bubble: { x: b.x, y: b.y } })
    }
  }
})

app.on('second-instance', () => showMain())
app.on('before-quit', () => (quitting = true))
app.on('will-quit', () => globalShortcut.unregisterAll())
// no window may be created outside this file, and none may load remote content
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (e) => e.preventDefault())
})

if (primary) {
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    // allow only what the app needs; everything else is denied
    const allowed = new Set(['notifications', 'clipboard-read', 'clipboard-sanitized-write'])
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)))
    session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm))
    serveApp()
    createMain()
    buildTray()
    // the bubble is on by default (turn it off from the tray menu)
    if (readState().bubbleOn !== false) toggleBubble(true)
    try {
      globalShortcut.register(SHORTCUT, shortcutBubble)
    } catch {}
  })
}

app.on('window-all-closed', () => {
  /* stay in tray */
})
