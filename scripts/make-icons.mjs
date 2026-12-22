// Generates the PWA icons (public/icons/*.png) with no dependencies. Run: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

function crc32(buf) {
  let c, crc = ~0
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c }
  return ~crc >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4) }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}
// u,v in 0..1. scale shrinks the glyph (maskable icons keep it inside the safe zone).
function glyph(u, v, s) {
  const x = 0.59 + (u - 0.5) / s, y = 0.52 + (v - 0.5) / s
  const head = (x - 0.5) ** 2 + (y - 0.36) ** 2 <= 0.115 ** 2
  const body = inRound(x, y, 0.28, 0.54, 0.72, 0.8, 0.13) && y >= 0.54
  const head2 = (x - 0.76) ** 2 + (y - 0.42) ** 2 <= 0.075 ** 2
  const body2 = inRound(x, y, 0.66, 0.56, 0.9, 0.78, 0.09) && !(x < 0.7 && y < 0.6)
  return head || body || head2 || body2
}
function draw(size, { maskable }) {
  const out = Buffer.alloc(size * size * 4), SS = 3
  const glyphScale = maskable ? 0.62 : 0.8
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = (px + (sx + 0.5) / SS) / size, v = (py + (sy + 0.5) / SS) / size
      const inside = maskable ? true : inRound(u, v, 0, 0, 1, 1, 0.22)
      if (!inside) continue
      const t = (u + v) / 2
      let cr = 20 + (10 - 20) * t, cg = 81 + (36 - 81) * t, cb = 181 + (99 - 181) * t // #1451B5 -> #0A2463
      if (glyph(u, v, glyphScale)) { cr = 255; cg = 255; cb = 255 }
      r += cr; g += cg; b += cb; a += 255
    }
    const n = SS * SS, i = (py * size + px) * 4
    out[i] = a ? Math.round(r / (a / 255)) : 0; out[i + 1] = a ? Math.round(g / (a / 255)) : 0; out[i + 2] = a ? Math.round(b / (a / 255)) : 0; out[i + 3] = Math.round(a / n)
  }
  return png(size, out)
}
mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', draw(192, { maskable: false }))
writeFileSync('public/icons/icon-512.png', draw(512, { maskable: false }))
writeFileSync('public/icons/icon-maskable-512.png', draw(512, { maskable: true }))
writeFileSync('public/icons/apple-touch-180.png', draw(180, { maskable: true }))
console.log('icons written')
