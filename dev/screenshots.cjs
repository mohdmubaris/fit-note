// DEV ONLY: App Store screenshots (iPhone 6.9": 1320 x 2868) of the running dev server.
// 1) npm run dev   2) npx electron dev/screenshots.cjs   → design/appstore/*.png
// Fills the dev browser profile with sample data first (dev/demo-seed.ts). Uses its own Electron profile.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const URL = process.env.FIT_URL || 'http://localhost:5183/'
const OUT = path.join(__dirname, '..', 'design', 'appstore')
const W = 440, H = 956, SCALE = 3

app.setPath('userData', path.join(app.getPath('temp'), 'fitnote-shots'))
app.disableHardwareAcceleration()

const shots = [
  ['1-today', `nav.go('today')`],
  ['2-workout', `nav.go('workout')`],
  ['3-progress', `nav.go('progress')`],
  ['4-plans', `nav.go('plans')`],
  ['5-more', `nav.go('more')`],
  ['6-exercise', `nav.go('progress')`, `import('/dev/demo-seed.ts').then((m) => m.openExercise(1))`],
]

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const win = new BrowserWindow({ width: W * SCALE, height: H * SCALE, show: false, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true } })
  win.webContents.setFrameRate(30)
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.error('[page]', e.message.slice(0, 300)) })
  win.setContentSize(W * SCALE, H * SCALE)
  await win.loadURL(URL)
  win.webContents.setZoomFactor(SCALE)
  await wait(1500)
  await win.webContents.executeJavaScript(`import('/dev/demo-seed.ts').then((m) => m.seedDemo())`)
  await win.webContents.reloadIgnoringCache()
  await wait(2500)
  win.webContents.setZoomFactor(SCALE)
  for (const [name, go, extra] of shots) {
    await win.webContents.executeJavaScript(`import('/src/state/nav.ts').then(({ nav }) => { window.__nav = nav; ${go} })`)
    if (extra) await win.webContents.executeJavaScript(`(() => { const nav = window.__nav; return ${extra} })()`).catch((e) => console.error(name, e.message))
    await wait(1800)
    const errs = await win.webContents.executeJavaScript(`document.body.innerText.length`)
    if (!errs) console.error(name, 'blank page')
    const img = await win.webContents.capturePage()
    const png = img.resize({ width: W * SCALE, height: H * SCALE }).toPNG()
    fs.writeFileSync(path.join(OUT, `${name}.png`), png)
    console.log(name, img.getSize())
  }
  app.quit()
})
