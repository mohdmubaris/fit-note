// Generates every raster icon from public/icon.svg:
//   electron/icon.png (256), electron/tray.png (32), build/icon.png (512), build/icon.ico (16–256)
//   public/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png (180)
// Run: node scripts/make-icons.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const svg = await readFile(path.join(root, 'public', 'icon.svg'), 'utf8')

// Full-bleed variants: square background (the OS applies its own mask), glyph optionally shrunk into the safe zone.
const corner = /(<rect\b[^>]*?)\srx="\d+(?:\.\d+)?"([^>]*fill="url\(#g\)"[^>]*\/>)/
if (!corner.test(svg)) throw new Error('public/icon.svg: background <rect … rx fill="url(#g)"> not found')
const square = svg.replace(corner, '$1$2')
const scaled = (s) => square.replace('<g fill="#fff">', `<g fill="#fff" transform="translate(256 256) scale(${s}) translate(-256 -256)">`)
if (scaled(0.5) === square) throw new Error('public/icon.svg: glyph group <g fill="#fff"> not found')

const png = (source, size, opaque = false) => {
  let img = sharp(Buffer.from(source), { density: 72 * Math.max(1, Math.ceil(size / 512) * 2) }).resize(size, size)
  if (opaque) img = img.flatten({ background: '#FF453A' })
  return img.png({ compressionLevel: 9 }).toBuffer()
}

/** ICO container with PNG-compressed entries (supported since Windows Vista; what electron-builder / NSIS expect) */
function ico(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  let offset = header.length
  entries.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i
    header.writeUInt8(size >= 256 ? 0 : size, at)
    header.writeUInt8(size >= 256 ? 0 : size, at + 1)
    header.writeUInt8(0, at + 2)
    header.writeUInt8(0, at + 3)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(data.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...entries.map((e) => e.data)])
}

const out = async (rel, data) => {
  const file = path.join(root, rel)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, data)
  console.log(`${rel}  (${data.length} bytes)`)
}

await out('electron/icon.png', await png(svg, 256))
await out('electron/tray.png', await png(svg, 32))
await out('build/icon.png', await png(svg, 512))
const sizes = [16, 24, 32, 48, 64, 128, 256]
await out('build/icon.ico', ico(await Promise.all(sizes.map(async (size) => ({ size, data: await png(svg, size) })))))

await out('public/icon-192.png', await png(svg, 192))
await out('public/icon-512.png', await png(svg, 512))
await out('public/icon-maskable-512.png', await png(scaled(0.74), 512, true))
await out('public/apple-touch-icon.png', await png(scaled(0.9), 180, true))
