// 环境高光拟合的公共部分（envspec-fit.mjs 用）：手机区域、233 反射方向图的像素缓存、按原版 shader 推算一个像素。
// 和 envfit.mjs 同一套镜头 / 区域 / 材质 / 视线模型，只是把每个区域的 (R, V) 先读出来缓存，换参数时不用重读 PNG。
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readPng } from './png.mjs'
import { PHONE_DIR, deltaE, measure } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { load } = await import(pathToFileURL(join(root, 'tools/tests/_bundle.mjs')).href)
export const L = await load(['assets/scripts/render/look'])
export const LOOK = L.LOOK_DAY
export const SH = L.shUniforms()
export const SUN = L.sunFromUrhoDir(LOOK.sunDirUrho)
export { deltaE }

const ang = L.DAYTIME_ENV_ANGLE * Math.PI / 180, Sa = Math.sin(ang), Ca = Math.cos(ang)
/** Cocos 世界方向 → envmap.mjs 坐标（同 envfit.mjs toEnv，mirror 0） */
export const toEnv = n => [Ca * n[0] - Sa * n[2], n[1], -Sa * n[0] - Ca * n[2]]
/** envmap.mjs 坐标 → Cocos 世界方向（toEnv 的逆） */
export const fromEnv = v => [Ca * v[0] - Sa * v[2], v[1], -Sa * v[0] - Ca * v[2]]

/** 原版运行时 shader（PBRLitSolid）选级：mip = 6 r (1.7 − 0.7 r) */
export const envMip = r => 6 * r * (1.7 - 0.7 * r)

/** 原版调色板（同 envfit.mjs MAT） */
export const MAT = {
  titanDark: { c: [0.14, 0.16, 0.20], rough: 0.36, metal: 0.86, spec: 0.3 },
  titanGold: { c: [0.96, 0.72, 0.16], rough: 0.18, metal: 0.95, spec: 0.3 },
  titanSteel: { c: [0.68, 0.72, 0.78], rough: 0.22, metal: 0.92, spec: 0.3 },
  clawChrome: { c: [0.80, 0.83, 0.86], rough: 0.16, metal: 0.96, spec: 0.3 },
  clawDark: { c: [0.20, 0.22, 0.25], rough: 0.42, metal: 0.80, spec: 0.3 },
}

export const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function viewDir(yaw, pitch, px, py, W, H) {
  const t = Math.tan(36 * Math.PI / 180), asp = W / H
  const d = norm([(2 * px / W - 1) * t * asp, (1 - 2 * py / H) * t, -1])
  const p = -pitch * Math.PI / 180, y = -yaw * Math.PI / 180
  const d1 = [d[0], d[1] * Math.cos(p) - d[2] * Math.sin(p), d[1] * Math.sin(p) + d[2] * Math.cos(p)]
  const d2 = [d1[0] * Math.cos(y) + d1[2] * Math.sin(y), d1[1], -d1[0] * Math.sin(y) + d1[2] * Math.cos(y)]
  return [-d2[0], -d2[1], -d2[2]]
}

/**
 * 一个像素的颜色（sRGB 0–255）：env(R, rough) 给出线性 HDR 环境高光（乘环境强度前），其余（SH 漫反射、太阳 GGX、ACES）同 envfit.mjs predict。
 * envI = 环境高光强度（原版 u_EnvTextureIntensity.y，Zone 0.9）。
 */
export function shade(R, V, m, env, envI = LOOK.ambientIntensity) {
  const N = norm([R[0] + V[0], R[1] + V[1], R[2] + V[2]])
  const NV = Math.max(1e-4, dot(N, V))
  const a = Math.max(m.rough * m.rough, 0.002)
  const F0 = m.c.map(c => 0.08 * m.spec + (c - 0.08 * m.spec) * m.metal)
  const E = L.shEvalPacked(SH, N[0], N[1], N[2])
  const H = norm([V[0] + SUN[0], V[1] + SUN[1], V[2] + SUN[2]])
  const NL = Math.max(1e-4, Math.min(1, dot(N, SUN))), NH = Math.max(1e-4, Math.min(1, dot(N, H))), LH = Math.max(1e-4, Math.min(1, dot(SUN, H)))
  const vis = 0.5 / (NL * (NV * (1 - a) + a) + NV * (NL * (1 - a) + a) + 1e-4)
  const dd = NH * NH * (a * a - 1) + 1, D = a * a / Math.PI / Math.max(dd * dd, 8e-5)
  const f5 = Math.pow(1 - LH, 5)
  const sunOn = dot(N, SUN) > 0 ? 1 : 0
  const A = LOOK.ambientIntensity
  const out = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const diff = m.c[c] * (1 - m.metal)
    const F = F0[c] + (1 - F0[c]) * f5
    let x = env[c] * envI * F0[c] / (a * a + 1) + E[c] * A * diff
    x += sunOn * NL * (diff / Math.PI + D * vis * F) * LOOK.sunColor[c] * LOOK.sunBrightness
    out[c] = Math.round(L.encodeSrgb(L.aces(x * LOOK.exposure)) * 255)
  }
  return out
}

/**
 * 读镜头：tower = 08 巨锤截图目录、claw = 03 羊角锤截图目录（都要有 <名>.png 和 <名>_refl.png）。
 * 返回区域列表 { shot, label, mat, how, box, phone（手机 sRGB 均色）, ours（233 原来的）, img（233 截图，推算时改框里的像素）, px: [{o, R, V}] }
 */
export function loadRegions(towerDir, clawDir) {
  const T1 = [
    ['巨锤暗钢正面', [1950 / 2400, 290 / 1080, 2030 / 2400, 440 / 1080], 'titanDark', 'mode'],
    ['巨锤暗钢侧面', [2060 / 2400, 260 / 1080, 2170 / 2400, 420 / 1080], 'titanDark', 'mode'],
    ['巨锤暗钢下沿', [1760 / 2400, 490 / 1080, 1840 / 2400, 540 / 1080], 'titanDark', 'mode'],
    ['巨锤金色竖条', [1880 / 2400, 300 / 1080, 1900 / 2400, 420 / 1080], 'titanGold', 'mode'],
    ['巨锤金色下颚', [1900 / 2400, 520 / 1080, 1960 / 2400, 560 / 1080], 'titanGold', 'mode'],
  ]
  const shots = [{ dir: towerDir, name: '08_tower_1', phone: '08_tower_1_开局手持破城巨锤', yaw: 0, pitch: -1.43, regions: T1 }]
  for (const [k, a] of ['000', '045', '090', '135', '180', '225', '270', '315'].entries()) {
    shots.push({ dir: clawDir, name: `03_turn360_${a}度`, phone: `03_turn360_${a}度`, yaw: k * 45, pitch: 7, regions: [
      ['羊角锤镀铬面（最亮 10%）', [0.672, 0.505, 0.692, 0.55], 'clawChrome', 'top'],
      ['羊角锤黑钢', [0.715, 0.535, 0.76, 0.585], 'clawDark', 'mode'],
    ] })
  }
  const out = []
  for (const s of shots) {
    const oursP = join(s.dir, s.name + '.png'), reflP = join(s.dir, s.name + '_refl.png'), phoneP = join(PHONE_DIR, s.phone + '.png')
    if (!existsSync(oursP) || !existsSync(reflP) || !existsSync(phoneP)) continue
    const O = readPng(oursP), RF = readPng(reflP), P = readPng(phoneP)
    for (const [label, box, matName, how] of s.regions) {
      const b = box.map((v, i) => Math.round(v * (i % 2 ? O.height : O.width)))
      const px = []
      for (let y = b[1]; y < b[3]; y++) for (let x = b[0]; x < b[2]; x++) {
        const o = (y * O.width + x) * 4
        const r = [RF.data[o] / 127.5 - 1, RF.data[o + 1] / 127.5 - 1, RF.data[o + 2] / 127.5 - 1]
        if (Math.hypot(r[0], r[1], r[2]) < 0.5) continue
        px.push({ o, R: norm(r), V: viewDir(s.yaw, s.pitch, x, y, O.width, O.height) })
      }
      out.push({ shot: s.name, label, mat: MAT[matName], how, box, phone: measure(P, box, how).mean, ours: measure(O, box, how).mean, img: O, px })
    }
  }
  return out
}

/** 按给定环境高光函数推算一个区域的均色（envFn(R, rough) → 线性 HDR rgb） */
export function predictRegion(reg, envFn, envI) {
  const img = { width: reg.img.width, height: reg.img.height, data: new Uint8Array(reg.img.data) }
  for (const p of reg.px) {
    const c = shade(p.R, p.V, reg.mat, envFn(p.R, reg.mat.rough), envI)
    img.data[p.o] = c[0]; img.data[p.o + 1] = c[1]; img.data[p.o + 2] = c[2]
  }
  return measure(img, reg.box, reg.how).mean
}

export const DEFAULT_DIRS = {
  tower: resolve(root, '../233-wt-fxcolor/.cache/fxcolor/shots/after-high'),
  claw: resolve(root, '../233-wt-fxcolor/.cache/fxcolor/lookcal/after-high'),
}
