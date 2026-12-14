// 金属面颜色：按原版环境图（DaySpecularHDR_QualityLow，tools/lookcal/envmap/decode.mjs 在浏览器里解出来的浮点数据，放 .cache，不进仓库 / 包）推算原版手机上该是什么色，
// 和手机实录、233 截图三方对比，用来查「暗钢偏亮偏蓝」这类环境反射的偏差、定 look.ts 的环境反射参数。
//   node tools/lookcal/envfit.mjs [--set tower|claw|all] [--mipk 6,9,12,m233] [--mirror 0,1] [--m233 '{"envGround":[r,g,b,宽,起点常数,起点×粗糙度] 或 null}']
//        [--tower .cache/fxcolor/shots/after-high] [--claw .cache/fxcolor/lookcal/after-high]（m233 = 按 233 shader 的环境高光模型推算，不用重新构建就能试地面项）
// 读 233 截图和同一冻结帧的反射方向图（tools/browser/fxcolor-shots.mjs / lookcal-shots.mjs --refl 出的 <名>_refl.png，
// 受光材质输出 R × 0.5 + 0.5），逐像素推算原版：
//   环境高光 = 环境图(R, mip = k × 粗糙度) × 环境强度 0.9 × 1/(a²+1) × F0（a = 粗糙度²；掠射角那项很小不算）
//   + 漫反射 SH(N) × 0.9 × 底色 × (1 - 金属度) + 太阳 N·L × (漫反射 / π + GGX) × 1.6
// → ×0.75 → ACES → sRGB，按区域取色（同 compare.mjs 的取法），出「手机 | 233 | 推算（各假设）」。
// 环境图坐标：R（Cocos 世界）→ 原版（z 取反）→ 转环境角（look.ts shUniforms 的同一个变换）→ envmap.mjs 的坐标；
// mirror = 1 时再把 z 取反（port/lookcal 按手机羊角锤反光推测引擎采样时 z 轴是反的，port/fxcolor 解图后用 SH 验证是不反的）。
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readPng } from './png.mjs'
import { PHONE_DIR, deltaE, measure } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
process.chdir(root)
const { load } = await import(pathToFileURL(join(root, 'tools/tests/_bundle.mjs')).href)
const L = await load(['assets/scripts/render/look'])
const envPath = join(root, 'tools/lookcal/envmap/envmap.mjs')
if (!existsSync(join(root, '.cache/fxcolor/envmap/cube.json'))) { console.error('没有解好的环境图：先跑 node tools/lookcal/envmap/decode.mjs --ktx … 和 analyze.mjs'); process.exit(1) }
const { sampleEnv } = await import(pathToFileURL(envPath).href)

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const MIPK = (opt('mipk', 'u,6,9,12')).split(',').map(v => (v === 'm233' || v === 'u' ? v : Number(v)))
const MIRROR = (opt('mirror', '0,1')).split(',').map(Number)
const SET = opt('set', 'all')

const LOOK = L.LOOK_DAY
const A = LOOK.ambientIntensity
const SH = L.shUniforms()
const SUN = L.sunFromUrhoDir(LOOK.sunDirUrho)
const ang = L.DAYTIME_ENV_ANGLE * Math.PI / 180, Sa = Math.sin(ang), Ca = Math.cos(ang)
/** Cocos 世界方向 → envmap.mjs 坐标（= shEvalUrho 坐标：原版 z 取反后转环境角，同 look.ts shUniforms 的 T） */
// --cuberot θ：立方体相对 SH 再绕 y 转 θ 度（原版 shader 里 SH 用 u_SinCosEnvCubeAngle.xy、立方体用 .zw，两个角可以不同：Daytime.xml Env Cube Angle 290 / Follow Angle 63.97）
const CUBEROT = Number(opt('cuberot', '0')) * Math.PI / 180, Cr = Math.cos(CUBEROT), Sr = Math.sin(CUBEROT)
const toEnv = (n, mirror) => {
  const v = [Ca * n[0] - Sa * n[2], n[1], -Sa * n[0] - Ca * n[2]]
  if (mirror) v[2] = -v[2]
  return [v[0] * Cr + v[2] * Sr, v[1], -v[0] * Sr + v[2] * Cr]
}

/** 材质（原版调色板）：底色、粗糙度、金属度、MatSpecColor */
const MAT = {
  titanDark: { c: [0.14, 0.16, 0.20], rough: 0.36, metal: 0.86, spec: 0.3 },
  titanGold: { c: [0.96, 0.72, 0.16], rough: 0.18, metal: 0.95, spec: 0.3 },
  titanSteel: { c: [0.68, 0.72, 0.78], rough: 0.22, metal: 0.92, spec: 0.3 },
  clawChrome: { c: [0.80, 0.83, 0.86], rough: 0.16, metal: 0.96, spec: 0.3 },
  clawDark: { c: [0.20, 0.22, 0.25], rough: 0.42, metal: 0.80, spec: 0.3 },
}

/** 镜头：233 截图目录、文件名、手机文件名、相机朝向（yaw / pitch，算视线用）、区域 [名, 框（比例）, 材质, 取法] */
const SHOTS = []
const towerDir = resolve(root, opt('tower', '.cache/fxcolor/shots/after-high'))
const clawDir = resolve(root, opt('claw', '.cache/fxcolor/lookcal/after-high'))
const T1 = [
  ['巨锤暗钢正面', [1950 / 2400, 290 / 1080, 2030 / 2400, 440 / 1080], 'titanDark', 'mode'],
  ['巨锤暗钢侧面', [2060 / 2400, 260 / 1080, 2170 / 2400, 420 / 1080], 'titanDark', 'mode'],
  ['巨锤暗钢下沿', [1760 / 2400, 490 / 1080, 1840 / 2400, 540 / 1080], 'titanDark', 'mode'],
]
if (SET !== 'claw') {
  SHOTS.push({ dir: towerDir, name: '08_tower_1', phone: '08_tower_1_开局手持破城巨锤', yaw: 0, pitch: -1.43, regions: T1 })
  for (const y of [0, 45, 90, 135, 180, 225, 270, 315]) {
    if (existsSync(join(towerDir, `08_tower_9_y${y}_refl.png`))) SHOTS.push({ dir: towerDir, name: `08_tower_9_y${y}`, phone: '08_tower_9_仰视天空与巨锤金属', yaw: y, pitch: -55, regions: T1 })
  }
}
if (SET !== 'tower') {
  for (const [k, a] of ['000', '045', '090', '135', '180', '225', '270', '315'].entries()) {
    SHOTS.push({ dir: clawDir, name: `03_turn360_${a}度`, phone: `03_turn360_${a}度`, yaw: k * 45, pitch: 7, regions: [
      ['羊角锤镀铬面（最亮 10%）', [0.672, 0.505, 0.692, 0.55], 'clawChrome', 'top'],
      ['羊角锤黑钢', [0.715, 0.535, 0.76, 0.585], 'clawDark', 'mode'],
    ] })
  }
}

const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * 233 chailou.effect 的环境高光（SH 放大 + 亮区球面高斯 + 地面项），同 shader（不含环境强度）；g = 覆盖（envGround: [r, g, b, 宽, 起点常数, 起点 × 粗糙度]，null = 不加地面项）。
 * 用来在不重新构建的情况下试参数：推算「233 改了以后」的颜色。
 */
const LOBE = L.envLobeDir(LOOK)
function env233(R, rough, g) {
  const gl = 1 - rough, aE = Math.max(rough * rough, 0.002)
  const g1 = 1 + (LOOK.envL1Gain - 1) * gl, g2 = 1 + (LOOK.envL2Gain - 1) * gl
  const out = [0, 0, 0]
  for (let ch = 0; ch < 3; ch++) {
    const o = ch * 12
    const l1 = SH[o] * R[0] + SH[o + 1] * R[1] + SH[o + 2] * R[2]
    const l2 = SH[o + 4] * R[0] * R[0] + SH[o + 5] * R[1] * R[1] + SH[o + 6] * R[2] * R[2] + SH[o + 8] * R[0] * R[1] + SH[o + 9] * R[1] * R[2] + SH[o + 10] * R[0] * R[2]
    out[ch] = Math.max(0, SH[o + 3] + l1 * g1 + l2 * g2)
  }
  const lobeR = 0.5 / Math.max(aE * aE, 1e-4), sharp = LOOK.envLobe.sharpness
  const lobeS = sharp * lobeR / (sharp + lobeR)
  const k = (lobeS / sharp) * Math.exp(lobeS * (dot(R, LOBE) - 1))
  const gr = 'envGround' in g ? g.envGround : (LOOK.envGround ? [...LOOK.envGround.color, LOOK.envGround.width] : null)
  // 地面项（look.ts envGround，同 chailou.effect groundMix：rgb = 地面色、w = 从 R.y = 0.4 × 粗糙度往下多宽混过去；第 5 / 6 个数 = 起点的常数 / 粗糙度系数）：原版环境图地平线以下是暗的暖褐色，SH 外推成了偏蓝的亮灰
  const w = gr ? Math.min(1, Math.max(0, ((gr[4] ?? 0) + (gr[5] ?? 0.4) * rough - R[1]) / Math.max(1e-3, gr[3]))) : 0
  const ws = w * w * (3 - 2 * w) * Math.min(1, Math.max(0, (0.75 - rough) * 3.3333))
  for (let ch = 0; ch < 3; ch++) {
    const sky = out[ch] + LOOK.envLobe.color[ch] * k
    out[ch] = LOOK.envSpecScale * (gr ? sky + (gr[ch] - sky) * ws : sky)
  }
  return out
}
export { env233 }
const G233 = JSON.parse(opt('m233', 'null') || 'null')

/** 原版运行时 shader（shadercache_metal.pak 里 PBRLitSolid 的 Metal 源码）的选级：mip = 6 × r × (1.7 − 0.7 r)（Unity perceptualRoughnessToMipmapLevel，6 级） */
export const envMip = r => 6 * r * (1.7 - 0.7 * r)

/** 推算一个像素（R：Cocos 世界反射方向；V：指向镜头） → sRGB 0–255；mipK = 'm233' 时按 233 的环境高光模型（G233 覆盖参数） */
function predict(R, V, m, mipK, mirror) {
  const N = norm([R[0] + V[0], R[1] + V[1], R[2] + V[2]])
  const NV = Math.max(1e-4, dot(N, V))
  const a = Math.max(m.rough * m.rough, 0.002)
  const F0 = m.c.map(c => 0.08 * m.spec + (c - 0.08 * m.spec) * m.metal)
  const env = mipK === 'm233' ? env233(R, m.rough, G233 || {}) : sampleEnv(toEnv(R, mirror), Math.min(6, mipK === 'u' ? envMip(m.rough) : m.rough * mipK))
  const E = L.shEvalPacked(SH, N[0], N[1], N[2])
  // 太阳（GGX，同 chailou.effect directLight；视角模型里没有阴影）
  const H = norm([V[0] + SUN[0], V[1] + SUN[1], V[2] + SUN[2]])
  const NL = Math.max(1e-4, Math.min(1, dot(N, SUN))), NH = Math.max(1e-4, Math.min(1, dot(N, H))), LH = Math.max(1e-4, Math.min(1, dot(SUN, H)))
  const vis = 0.5 / (NL * (NV * (1 - a) + a) + NV * (NL * (1 - a) + a) + 1e-4)
  const dd = NH * NH * (a * a - 1) + 1, D = a * a / Math.PI / Math.max(dd * dd, 8e-5)
  const f5 = Math.pow(1 - LH, 5)
  const sunOn = dot(N, SUN) > 0 ? 1 : 0
  const out = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const diff = m.c[c] * (1 - m.metal)
    const F = F0[c] + (1 - F0[c]) * f5
    let x = env[c] * A * F0[c] / (a * a + 1) + E[c] * A * diff
    x += sunOn * NL * (diff / Math.PI + D * vis * F) * LOOK.sunColor[c] * LOOK.sunBrightness
    out[c] = Math.round(L.encodeSrgb(L.aces(x * LOOK.exposure)) * 255)
  }
  return out
}

function viewDir(yaw, pitch, px, py, W, H) {
  // 镜头：竖直视角 72°；Cocos 右手系看 -z。屏幕 → 相机空间 → 世界（先 pitch 再 yaw）
  const t = Math.tan(36 * Math.PI / 180), asp = W / H
  const d = norm([(2 * px / W - 1) * t * asp, (1 - 2 * py / H) * t, -1])
  const p = -pitch * Math.PI / 180, y = -yaw * Math.PI / 180
  const d1 = [d[0], d[1] * Math.cos(p) - d[2] * Math.sin(p), d[1] * Math.sin(p) + d[2] * Math.cos(p)]
  const d2 = [d1[0] * Math.cos(y) + d1[2] * Math.sin(y), d1[1], -d1[0] * Math.sin(y) + d1[2] * Math.cos(y)]
  return [-d2[0], -d2[1], -d2[2]]
}

const fmt = c => c.map(v => String(Math.round(v)).padStart(3)).join(',')
const tally = {}
for (const s of SHOTS) {
  const oursP = join(s.dir, s.name + '.png'), reflP = join(s.dir, s.name + '_refl.png'), phoneP = join(PHONE_DIR, s.phone + '.png')
  if (!existsSync(oursP) || !existsSync(reflP) || !existsSync(phoneP)) continue
  const O = readPng(oursP), RF = readPng(reflP), P = readPng(phoneP)
  console.log(`\n## ${s.name}（手机 ${s.phone}）`)
  for (const [label, box, matName, how] of s.regions) {
    const m = MAT[matName]
    const ph = measure(P, box, how).mean, ours = measure(O, box, how).mean
    const row = [`  ${label.padEnd(12, '　')} 手机 ${fmt(ph)} | 233 ${fmt(ours)} ΔE ${deltaE(ph, ours).toFixed(1).padStart(4)}`]
    for (const mirror of MIRROR) for (const k of MIPK) {
      if (k === 'm233' && mirror) continue
      // 推算图：框里的像素逐个算（反射方向图里黑的是没有受光材质的地方，留 233 的颜色）
      const img = { width: O.width, height: O.height, data: new Uint8Array(O.data) }
      const b = box.map((v, i) => Math.round(v * (i % 2 ? O.height : O.width)))
      for (let y = b[1]; y < b[3]; y++) for (let x = b[0]; x < b[2]; x++) {
        const o = (y * O.width + x) * 4
        const r = [RF.data[o] / 127.5 - 1, RF.data[o + 1] / 127.5 - 1, RF.data[o + 2] / 127.5 - 1]
        if (Math.hypot(r[0], r[1], r[2]) < 0.5) continue
        const V = viewDir(s.yaw, s.pitch, x, y, O.width, O.height)
        const p = predict(norm(r), V, m, k, mirror)
        img.data[o] = p[0]; img.data[o + 1] = p[1]; img.data[o + 2] = p[2]
      }
      const pr = measure(img, box, how).mean
      const e = deltaE(ph, pr)
      const key = `mirror${mirror} k${k}`
      ;(tally[key] ||= []).push(e)
      row.push(`${key}: ${fmt(pr)} ΔE ${e.toFixed(1).padStart(4)}`)
    }
    ;(tally['233'] ||= []).push(deltaE(ph, ours))
    console.log(row.join(' | '))
  }
}
console.log('\n平均 ΔE（推算 vs 手机）：')
for (const [k, v] of Object.entries(tally)) console.log(`  ${k.padEnd(14)} ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)}（${v.length} 个区域）`)
