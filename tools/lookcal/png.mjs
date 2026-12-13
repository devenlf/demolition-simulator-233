// 纯 JS 的 PNG 读写（只用 node:zlib；本机没有 PIL）：8 位 RGB / RGBA / 灰度 / 灰度 + 透明、非隔行。
// readPng(path) → { width, height, data: Uint8Array(RGBA) }；writePng(path, img)；resize / crop / paste 给拼图用。
import { readFileSync, writeFileSync } from 'node:fs'
import { inflateSync, deflateSync } from 'node:zlib'

export function decodePng(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf)   // puppeteer 新版截图给的是 Uint8Array
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG')
  let p = 8, width = 0, height = 0, depth = 0, ctype = 0, interlace = 0
  const idat = []
  let palette = null
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8)
    const d = buf.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') { width = d.readUInt32BE(0); height = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12] }
    else if (type === 'PLTE') palette = d
    else if (type === 'IDAT') idat.push(d)
    else if (type === 'IEND') break
    p += 12 + len
  }
  if (depth !== 8 || interlace) throw new Error(`只支持 8 位非隔行（${depth} 位、隔行 ${interlace}）`)
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype]
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * ch
  const px = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[dst + x - ch] : 0
      const b = y > 0 ? px[up + x] : 0
      const c = x >= ch && y > 0 ? px[up + x - ch] : 0
      let v = raw[src + x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      px[dst + x] = v & 255
    }
  }
  const data = new Uint8Array(width * height * 4)
  for (let i = 0, j = 0; i < width * height; i++, j += ch) {
    const o = i * 4
    if (ctype === 6) { data[o] = px[j]; data[o + 1] = px[j + 1]; data[o + 2] = px[j + 2]; data[o + 3] = px[j + 3] }
    else if (ctype === 2) { data[o] = px[j]; data[o + 1] = px[j + 1]; data[o + 2] = px[j + 2]; data[o + 3] = 255 }
    else if (ctype === 0) { data[o] = data[o + 1] = data[o + 2] = px[j]; data[o + 3] = 255 }
    else if (ctype === 4) { data[o] = data[o + 1] = data[o + 2] = px[j]; data[o + 3] = px[j + 1] }
    else { const k = px[j] * 3; data[o] = palette[k]; data[o + 1] = palette[k + 1]; data[o + 2] = palette[k + 2]; data[o + 3] = 255 }
  }
  return { width, height, data }
}

export const readPng = path => decodePng(readFileSync(path))

const CRC = (() => {
  const t = new Int32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c }
  return t
})()
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0 }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

export function encodePng(img) {
  const { width, height, data } = img
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4, d = y * (width * 3 + 1) + 1 + x * 3
      raw[d] = data[s]; raw[d + 1] = data[s + 1]; raw[d + 2] = data[s + 2]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

export const writePng = (path, img) => writeFileSync(path, encodePng(img))

export function blank(width, height, rgb = [34, 34, 34]) {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) { data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255 }
  return { width, height, data }
}

/** 面积平均缩放（缩小用；放大退化成最近邻） */
export function resize(img, w, h) {
  const out = blank(w, h)
  const sx = img.width / w, sy = img.height / h
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
      let r = 0, g = 0, b = 0, n = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const o = (yy * img.width + xx) * 4
        r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; n++
      }
      const o = (y * w + x) * 4
      out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n
    }
  }
  return out
}

export function paste(dst, src, ox, oy) {
  for (let y = 0; y < src.height; y++) {
    const ty = oy + y
    if (ty < 0 || ty >= dst.height) continue
    for (let x = 0; x < src.width; x++) {
      const tx = ox + x
      if (tx < 0 || tx >= dst.width) continue
      const s = (y * src.width + x) * 4, d = (ty * dst.width + tx) * 4
      dst.data[d] = src.data[s]; dst.data[d + 1] = src.data[s + 1]; dst.data[d + 2] = src.data[s + 2]
    }
  }
}

/** 画矩形框（区域标注） */
export function rect(img, x0, y0, x1, y1, rgb, t = 2) {
  const put = (x, y) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return
    const o = (y * img.width + x) * 4
    img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]
  }
  for (let k = 0; k < t; k++) {
    for (let x = x0; x <= x1; x++) { put(x, y0 + k); put(x, y1 - k) }
    for (let y = y0; y <= y1; y++) { put(x0 + k, y); put(x1 - k, y) }
  }
}

/** 区域（像素矩形）平均色 + 标准差（sRGB 0–255） */
export function regionStats(img, x0, y0, x1, y1) {
  let r = 0, g = 0, b = 0, r2 = 0, g2 = 0, b2 = 0, n = 0
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
    const o = (y * img.width + x) * 4
    const R = img.data[o], G = img.data[o + 1], B = img.data[o + 2]
    r += R; g += G; b += B; r2 += R * R; g2 += G * G; b2 += B * B; n++
  }
  if (!n) return { mean: [0, 0, 0], sd: 0, n: 0 }
  const m = [r / n, g / n, b / n]
  const sd = Math.sqrt(Math.max(0, (r2 + g2 + b2) / n - (m[0] * m[0] + m[1] * m[1] + m[2] * m[2])) / 3)
  return { mean: m, sd, n }
}

/** 区域里最多的那种颜色（量化到 4 级一档）附近像素的平均：框没对准、混进别的东西时比平均色稳 */
export function regionMode(img, x0, y0, x1, y1) {
  const bins = new Map()
  const px = []
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
    const o = (y * img.width + x) * 4
    const c = [img.data[o], img.data[o + 1], img.data[o + 2]]
    px.push(c)
    const k = (c[0] >> 2) * 4096 + (c[1] >> 2) * 64 + (c[2] >> 2)
    bins.set(k, (bins.get(k) || 0) + 1)
  }
  if (!px.length) return { mean: [0, 0, 0], sd: 0, n: 0, share: 0 }
  let best = 0, bn = -1
  for (const [k, n] of bins) if (n > bn) { bn = n; best = k }
  const m = [((best / 4096) | 0) * 4 + 2, (((best / 64) | 0) % 64) * 4 + 2, (best % 64) * 4 + 2]
  let r = 0, g = 0, b = 0, n = 0
  for (const c of px) if (Math.abs(c[0] - m[0]) <= 10 && Math.abs(c[1] - m[1]) <= 10 && Math.abs(c[2] - m[2]) <= 10) { r += c[0]; g += c[1]; b += c[2]; n++ }
  return { mean: [r / n, g / n, b / n], sd: 0, n, share: n / px.length }
}
