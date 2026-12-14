// 拟合环境高光模型（envspec-model.mjs）到原版环境图（.cache/fxcolor/envmap/cube.json，tools/lookcal/envmap/ 解出来的，不进仓库 / 包）。
//   node tools/lookcal/envspec-fit.mjs [--lobes 6] [--iters 600] [--dirs 900] [--usage 1] [--out .cache/metalenv2/fit.json] [--init fit.json [--refine 步数]]
// 现在 look.ts 里那组：--lobes 6 --iters 1500 --dirs 1200 --usage 2，再 --init 它 --refine 1500 --usage 2（加了巨锤金色两块之后）；写进 look.ts：envspec-ts.mjs。
// 校验（对手机推算各区域 ΔE）：envspec-eval.mjs --fit <json>。
// 误差在「屏幕上看到的颜色」里算：环境高光 × 0.72（原版环境强度 0.9 × 手机上量出来的 0.8，见 PLAN 第 6 节）× F0 × 0.75（曝光）→ ACES → sRGB，
// F0 取 0.8（镀铬 / 金色这类亮金属）和 0.15（暗钢）两档；mip 0.5–6 按游戏里金属的粗糙度（0.16–0.42 → mip 1.5–3.6）加权。
// 先只拟合上下分布（天 / 地 / 地平线），再按残差最亮的方向一个个加球面高斯瓣，每加一个整体再优化（Adam，数值梯度）。
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sampleEnv } from './envmap/envmap.mjs'
import { L, loadRegions, toEnv, envMip, DEFAULT_DIRS } from './envspec-data.mjs'
import { evalModel, flatten, unflatten, MIPS } from './envspec-model.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const NL = Number(opt('lobes', '6'))
const ITERS = Number(opt('iters', '600'))
const OUT = join(root, opt('out', '.cache/metalenv2/fit.json'))

// ---- 样本：Fibonacci 球面方向 × 若干 mip
const ND = Number(opt('dirs', '900'))
const dirs = []
for (let i = 0; i < ND; i++) {
  const y = 1 - 2 * (i + 0.5) / ND, r = Math.sqrt(1 - y * y), ph = i * Math.PI * (3 - Math.sqrt(5))
  dirs.push([r * Math.sin(ph), y, r * Math.cos(ph)])
}
const MIPW = [[0.5, 0.3], [1, 0.7], [1.5, 1], [2, 1], [2.5, 1], [3, 1], [3.5, 1], [4, 0.7], [5, 0.3], [6, 0.2]]
const S = []
for (const [m, w] of MIPW) for (const d of dirs) S.push({ d, m, w, t: sampleEnv(d, m) })
// 游戏里金属实际反射到的方向（08 巨锤、03 羊角锤镜头的反射图，每个区域抽 ≤ 200 个像素、按它的粗糙度选级）再加一份权重 --usage（默认 1，0 = 不加）。
// 目标仍是原版环境图本身（不是手机截图），只是让模型在用得到的方向上更准。
const USAGE = Number(opt('usage', '1'))
if (USAGE > 0) {
  const regs = loadRegions(DEFAULT_DIRS.tower, DEFAULT_DIRS.claw)
  const nS = S.length, nU0 = S.length
  let nu = 0
  for (const r of regs) {
    const step = Math.max(1, Math.floor(r.px.length / 200)), m = Math.min(6, envMip(r.mat.rough))
    for (let i = 0; i < r.px.length; i += step) { const d = toEnv(r.px[i].R); S.push({ d, m, w: 0, t: sampleEnv(d, m) }); nu++ }
  }
  // 总权重：网格样本总权重 × USAGE，平摊到每个用到的样本
  const wg = S.slice(0, nS).reduce((a, s) => a + s.w, 0)
  for (let i = nU0; i < S.length; i++) S[i].w = wg * USAGE / nu
  console.log(`加了 ${nu} 个实际用到的方向（${regs.length} 个区域），权重 ×${USAGE}`)
}
const T = (x, F) => L.encodeSrgb(L.aces(Math.max(0, x) * 0.72 * F * 0.75))
export { T }
for (const s of S) s.tt = [0.8, 0.15].map(F => s.t.map(v => T(v, F)))

function loss(P, sub = S) {
  let e = 0, wsum = 0
  for (const s of sub) {
    const v = evalModel(P, s.d, s.m)
    for (let k = 0; k < 2; k++) { const F = k ? 0.15 : 0.8; for (let c = 0; c < 3; c++) { const dd = T(v[c], F) - s.tt[k][c]; e += s.w * dd * dd } }
    wsum += s.w * 6
  }
  return e / wsum
}

// ---- 约束（每步投影回去）
function project(P) {
  P.Hs[0] = P.Hs[0].map(v => Math.max(0, v)); P.Hg[0] = P.Hg[0].map(v => Math.max(0, v))
  for (const key of ['Zs', 'Ng', 'Avg']) P[key] = P[key].map(v => Math.max(0, v))
  P.ps = Math.min(6, Math.max(0.15, P.ps)); P.pg = Math.min(6, Math.max(0.15, P.pg))
  for (let i = 0; i < MIPS; i++) {
    P.lam[i] = Math.max(1, P.lam[i]); P.w[i] = Math.min(1, Math.max(0.005, P.w[i]))
    P.y0[i] = Math.min(0.3, Math.max(-0.3, P.y0[i])); P.k[i] = Math.min(1, Math.max(0, P.k[i]))
  }
  for (let i = 1; i < MIPS; i++) P.lam[i] = Math.min(P.lam[i], P.lam[i - 1])  // 越往后越糊
  for (const Lb of P.lobes) { Lb.lam = Math.min(3000, Math.max(2, Lb.lam)); Lb.el = Math.min(89, Math.max(-89, Lb.el)); Lb.rgb = Lb.rgb.map(v => Math.max(0, v)) }
  return P
}

const STEP = { col: 0.05, harm: 0.03, exp: 0.05, w: 0.01, y0: 0.01, k: 0.02, ang: 2, lcol: 0.1 }
/** Adam（数值梯度、按参数量级给步长）；每步随机抽一部分样本 */
function optimize(P, iters) {
  const nl = P.lobes.length
  let { v, kinds } = flatten(P)
  const scale = v.map((x, i) => kinds[i] === 'lam' ? Math.max(1, Math.abs(x) * 0.1) : STEP[kinds[i]])
  const m1 = v.map(() => 0), m2 = v.map(() => 0)
  const b1 = 0.9, b2 = 0.999, lr = 0.05
  let best = { l: loss(P), v: v.slice() }
  for (let it = 1; it <= iters; it++) {
    const sub = []
    for (let i = 0; i < 1500; i++) sub.push(S[(Math.random() * S.length) | 0])
    const g = v.map((x, i) => {
      const h = scale[i] * 0.05
      const a = v.slice(); a[i] = x + h
      const b = v.slice(); b[i] = x - h
      return (loss(project(unflatten(a, nl)), sub) - loss(project(unflatten(b, nl)), sub)) / (2 * h) * scale[i]
    })
    for (let i = 0; i < v.length; i++) {
      m1[i] = b1 * m1[i] + (1 - b1) * g[i]; m2[i] = b2 * m2[i] + (1 - b2) * g[i] * g[i]
      const mh = m1[i] / (1 - Math.pow(b1, it)), vh = m2[i] / (1 - Math.pow(b2, it))
      v[i] -= lr * scale[i] * mh / (Math.sqrt(vh) + 1e-12)
    }
    v = flatten(project(unflatten(v, nl))).v
    if (it % 100 === 0 || it === iters) {
      const l = loss(unflatten(v, nl))
      if (l < best.l) best = { l, v: v.slice() }
      console.log(`  第 ${it} 步：误差 ${Math.sqrt(l).toFixed(4)}（屏幕 0–1 的均方根）`)
    }
  }
  return project(unflatten(best.v, nl))
}

/** 残差最大的方向（屏幕色里模型比环境图暗得最多，mip 1.5 和 3 两级加起来；离已有的瓣 20° 以内的不要） */
function residualPeak(P) {
  let best = null
  const far = d => P.lobes.every(l => {
    const ly = l.yaw * Math.PI / 180, le = l.el * Math.PI / 180
    return d[0] * Math.sin(ly) * Math.cos(le) + d[1] * Math.sin(le) + d[2] * Math.cos(ly) * Math.cos(le) < Math.cos(20 * Math.PI / 180)
  })
  for (const d of dirs) {
    if (!far(d)) continue
    let r = 0
    for (const m of [1.5, 3]) {
      const t = sampleEnv(d, m), v = evalModel(P, d, m)
      for (let c = 0; c < 3; c++) r += T(t[c], 0.8) - T(v[c], 0.8)
    }
    if (!best || r > best.r) best = { r, d }
  }
  const t = sampleEnv(best.d, 1.5), v = evalModel(P, best.d, 1.5)
  const yaw = Math.atan2(best.d[0], best.d[2]) * 180 / Math.PI, el = Math.asin(best.d[1]) * 180 / Math.PI
  return { yaw: (yaw + 360) % 360, el, rgb: t.map((x, c) => Math.max(0.05, x - v[c])) }
}

let P
if (opt('init')) {
  P = JSON.parse(readFileSync(opt('init'), 'utf8')).P
  // 接着已有的结果再优化（--refine 步数）
  if (opt('refine')) { console.log('接着优化：'); P = optimize(P, Number(opt('refine'))) }
} else {
  const z = () => [0, 0, 0]
  P = {
    Hs: [[1.4, 1.65, 1.8], z(), z(), z(), z()], Hg: [[0.55, 0.45, 0.25], z(), z()], Zs: [0.7, 0.85, 1.0], Ng: [0.09, 0.07, 0.03], Avg: [0.6, 0.65, 0.65], ps: 0.6, pg: 0.6,
    lam: [600, 250, 80, 30, 12, 6, 3], w: [0.02, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3], y0: [0, 0, 0, 0, 0, 0, 0], k: [0, 0, 0.05, 0.15, 0.3, 0.5, 0.7], lobes: [],
  }
  console.log('上下分布：')
  P = optimize(P, Math.round(ITERS / 2))
}
while (P.lobes.length < NL) {
  const pk = residualPeak(P)
  P.lobes.push({ yaw: pk.yaw, el: pk.el, lam: 20, rgb: pk.rgb.map(x => x * 1.5) })
  console.log(`加第 ${P.lobes.length} 个瓣：方位 ${pk.yaw.toFixed(0)}°、仰角 ${pk.el.toFixed(0)}°`)
  P = optimize(P, ITERS)
}
const rms = Math.sqrt(loss(P))
console.log(`最终误差 ${rms.toFixed(4)}`)
mkdirSync(join(root, '.cache/metalenv2'), { recursive: true })
writeFileSync(OUT, JSON.stringify({ rms, P }, null, 1))
console.log('写了 ' + OUT)
