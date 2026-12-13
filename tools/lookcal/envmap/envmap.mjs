// 原版环境立方体图 DaySpecularHDR_QualityLow（RGBM 已解成线性 HDR）的采样器。数据在 .cache/fxcolor/envmap/cube.json（decode.mjs → analyze.mjs 生成，不进仓库）。
//
// 坐标：dir 一律是「shEvalUrho 那套坐标」（原版左手系、y 上、yaw 0 = +z、90 = +x，已经转过环境角）。
//   调用方传给 shEvalUrho(sh, x, y, z) 的同一个 (x, y, z)，sampleEnv 就给出同一方向的环境图辐射度。
//   cube.json 里的面数据是按 GL 立方体约定存的（GL 坐标），这里先按 cube.json 的 transform 把 dir 换到 GL 坐标再查：
//     n_gl = F · R(-yaw) · dir（F = 需要时 z 取反；R(θ) 绕 y 轴、把 yaw φ 转到 φ + θ）。
//
// export:
//   sampleEnv(dir, mip = 0) → [r, g, b]   mip 可以是小数（级间线性插值），面内双线性，跨面边缘按方向取邻面纹素（近似无缝过滤）
//   irradiance(dir, mip = 0) → [r, g, b]  (1/π)∫ L(ω) max(0, n·ω) dω（按纹素立体角求和），量纲同 shEvalUrho
//   toGL(dir) / fromGL(dir)                两套坐标互换
//   info                                   { size, levels, decode, transform, faceOrder }
import fs from 'node:fs'

const CUBE = JSON.parse(fs.readFileSync(new URL('../../../.cache/fxcolor/envmap/cube.json', import.meta.url), 'utf8'))
const T = CUBE.transform
const TH = T.yawDeg * Math.PI / 180, CT = Math.cos(TH), ST = Math.sin(TH)

export const info = { size: CUBE.size, levels: CUBE.mips.length, decode: CUBE.decode, transform: T, faceOrder: CUBE.faceOrder }

const MIPS = CUBE.mips.map(lv => ({ w: lv.w, h: lv.h, faces: lv.faces.map(a => Float32Array.from(a)) }))

/** shEvalUrho 坐标 → GL 立方体坐标 */
export function toGL(d) {
  let x = d[0] * CT - d[2] * ST, y = d[1], z = d[0] * ST + d[2] * CT
  if (T.flipZ) z = -z
  if (T.flipY) y = -y
  return [x, y, z]
}

/** GL 立方体坐标 → shEvalUrho 坐标 */
export function fromGL(g) {
  let x = g[0], y = T.flipY ? -g[1] : g[1], z = T.flipZ ? -g[2] : g[2]
  return [x * CT + z * ST, y, -x * ST + z * CT]
}

// GL 立方体约定（OpenGL 规范 8.13 表）：面 f、面内 sc / tc ∈ [-1, 1] → 方向；s = (sc + 1) / 2 对应列 i，t = (tc + 1) / 2 对应行 j（数据第 0 行 = t 最小）
function faceDir(f, sc, tc) {
  switch (f) {
    case 0: return [1, -tc, -sc]   // +X
    case 1: return [-1, -tc, sc]   // -X
    case 2: return [sc, 1, tc]     // +Y
    case 3: return [sc, -1, -tc]   // -Y
    case 4: return [sc, -tc, 1]    // +Z
    default: return [-sc, -tc, -1] // -Z
  }
}

function dirFace(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  if (ax >= ay && ax >= az) return x > 0 ? [0, -z / ax, -y / ax] : [1, z / ax, -y / ax]
  if (ay >= az) return y > 0 ? [2, x / ay, z / ay] : [3, x / ay, -z / ay]
  return z > 0 ? [4, x / az, -y / az] : [5, -x / az, -y / az]
}

function texel(lv, f, i, j) {
  const { w, h } = lv
  if (i < 0 || j < 0 || i >= w || j >= h) {
    // 出了面：按这个纹素中心的方向去邻面取最近纹素
    const d = faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1)
    const [f2, sc, tc] = dirFace(d[0], d[1], d[2])
    f = f2
    i = Math.min(w - 1, Math.max(0, Math.floor((sc + 1) / 2 * w)))
    j = Math.min(h - 1, Math.max(0, Math.floor((tc + 1) / 2 * h)))
  }
  const a = lv.faces[f], o = (j * w + i) * 3
  return [a[o], a[o + 1], a[o + 2]]
}

function sampleLevelGL(m, g) {
  const lv = MIPS[m]
  const [f, sc, tc] = dirFace(g[0], g[1], g[2])
  const x = (sc + 1) / 2 * lv.w - 0.5, y = (tc + 1) / 2 * lv.h - 0.5
  const i0 = Math.floor(x), j0 = Math.floor(y), fx = x - i0, fy = y - j0
  const a = texel(lv, f, i0, j0), b = texel(lv, f, i0 + 1, j0), c = texel(lv, f, i0, j0 + 1), d = texel(lv, f, i0 + 1, j0 + 1)
  const out = [0, 0, 0]
  for (let k = 0; k < 3; k++) out[k] = (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy
  return out
}

const norm = d => { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l] }

/** 环境图辐射度（线性 HDR，RGBM 已解）。dir：shEvalUrho 坐标；mip 可以是小数 */
export function sampleEnv(dir, mip = 0) {
  const g = toGL(norm(dir))
  const mm = Math.min(MIPS.length - 1, Math.max(0, mip))
  const m0 = Math.floor(mm), t = mm - m0
  const a = sampleLevelGL(m0, g)
  if (t <= 0 || m0 + 1 >= MIPS.length) return a
  const b = sampleLevelGL(m0 + 1, g)
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

// 纹素方向（GL 坐标，单位向量）+ 立体角，按级缓存
const texCache = new Map()
function texels(m) {
  let c = texCache.get(m)
  if (c) return c
  const { w, h, faces } = MIPS[m]
  const n = 6 * w * h
  const dir = new Float64Array(n * 3), dw = new Float64Array(n), rgb = new Float64Array(n * 3)
  const A = (x, y) => Math.atan2(x * y, Math.sqrt(x * x + y * y + 1))
  let k = 0
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
    const d = norm(faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1))
    dir[k * 3] = d[0]; dir[k * 3 + 1] = d[1]; dir[k * 3 + 2] = d[2]
    const x0 = 2 * i / w - 1, x1 = 2 * (i + 1) / w - 1, y0 = 2 * j / h - 1, y1 = 2 * (j + 1) / h - 1
    dw[k] = A(x0, y0) - A(x0, y1) - A(x1, y0) + A(x1, y1)
    const o = (j * w + i) * 3
    rgb[k * 3] = faces[f][o]; rgb[k * 3 + 1] = faces[f][o + 1]; rgb[k * 3 + 2] = faces[f][o + 2]
  }
  c = { n, dir, dw, rgb }
  texCache.set(m, c)
  return c
}

/** 余弦卷积 (1/π)∫ L max(0, n·ω) dω（量纲 = 辐照度 / π，和 shEvalUrho 一样）。dir：shEvalUrho 坐标 */
export function irradiance(dir, mip = 0) {
  const g = toGL(norm(dir))
  const { n, dir: D, dw, rgb } = texels(Math.min(MIPS.length - 1, Math.max(0, Math.round(mip))))
  let r = 0, gg = 0, b = 0
  for (let k = 0; k < n; k++) {
    const c = g[0] * D[k * 3] + g[1] * D[k * 3 + 1] + g[2] * D[k * 3 + 2]
    if (c <= 0) continue
    const wgt = c * dw[k]
    r += rgb[k * 3] * wgt; gg += rgb[k * 3 + 1] * wgt; b += rgb[k * 3 + 2] * wgt
  }
  return [r / Math.PI, gg / Math.PI, b / Math.PI]
}
