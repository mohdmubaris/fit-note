export interface ShareCardData {
  title: string
  date: string
  stats: { label: string; value: string }[]
  prs: string[]
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, system-ui, sans-serif"

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

/** Draws a 1080×1350 image of a finished workout (works offline, no fonts or images fetched). */
export async function renderShareCard(d: ShareCardData): Promise<Blob> {
  const W = 1080
  const H = 1350
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const c = cv.getContext('2d')!

  c.fillStyle = '#000'
  c.fillRect(0, 0, W, H)
  for (const [x, y, r, col] of [[160, 120, 620, 'rgba(255,69,58,.55)'], [980, 520, 560, 'rgba(255,159,10,.32)'], [240, 1260, 600, 'rgba(191,90,242,.28)']] as const) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, col)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(0, 0, W, H)
  }

  c.fillStyle = '#fff'
  c.textBaseline = 'alphabetic'
  c.font = `800 44px ${FONT}`
  c.fillText('Fit Note', 80, 130)
  c.fillStyle = 'rgba(235,235,245,.62)'
  c.font = `500 36px ${FONT}`
  c.fillText(d.date, 80, 190)

  c.fillStyle = '#fff'
  c.font = `800 96px ${FONT}`
  let title = d.title
  while (c.measureText(title).width > W - 160 && title.length > 4) title = `${title.slice(0, -2).trimEnd()}…`
  c.fillText(title, 80, 340)

  const cols = 2
  const cw = (W - 160 - 32) / cols
  d.stats.slice(0, 4).forEach((s, i) => {
    const x = 80 + (i % cols) * (cw + 32)
    const y = 420 + Math.floor(i / cols) * 232
    c.fillStyle = 'rgba(28,28,30,.82)'
    roundRect(c, x, y, cw, 200, 40)
    c.fill()
    c.fillStyle = '#fff'
    c.font = `800 76px ${FONT}`
    c.fillText(s.value, x + 40, y + 104)
    c.fillStyle = 'rgba(235,235,245,.62)'
    c.font = `600 34px ${FONT}`
    c.fillText(s.label, x + 40, y + 160)
  })

  let y = 960
  if (d.prs.length) {
    c.fillStyle = '#bf5af2'
    c.font = `800 34px ${FONT}`
    c.fillText('NEW RECORDS', 80, y)
    y += 64
    c.fillStyle = '#fff'
    c.font = `600 44px ${FONT}`
    for (const p of d.prs.slice(0, 4)) {
      let line = `★  ${p}`
      while (c.measureText(line).width > W - 160 && line.length > 6) line = `${line.slice(0, -2).trimEnd()}…`
      c.fillText(line, 80, y)
      y += 66
    }
  }

  c.fillStyle = 'rgba(235,235,245,.5)'
  c.font = `500 30px ${FONT}`
  c.fillText('Tracked with Fit Note — private, no ads', 80, H - 70)

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'))
}

/** Uses the system share sheet when it can share files; otherwise saves the image. */
export async function shareImage(blob: Blob, name: string, text: string): Promise<'shared' | 'saved'> {
  const file = new File([blob], name, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'saved'
}
