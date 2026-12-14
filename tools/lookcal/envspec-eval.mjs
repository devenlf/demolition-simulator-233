// 环境高光拟合的验收：手机区域（08 巨锤暗钢 3 块 + 03 羊角锤 8 个朝向的镀铬 / 黑钢）逐区域 ΔE，三种环境高光：
//   原版图 = 原版环境图按原版选级（× 0.8，手机上量出来的整体系数）；拟合 = envspec-model（× 0.8）；233 旧 = 改前的 SH 放大 + 一个瓣 + 地面项。
//   node tools/lookcal/envspec-eval.mjs [--fit .cache/metalenv2/fit.json] [--tower 目录] [--claw 目录]
import { readFileSync } from 'node:fs'
import { sampleEnv } from './envmap/envmap.mjs'
import { loadRegions, predictRegion, deltaE, toEnv, envMip, DEFAULT_DIRS, L, LOOK, SH, dot } from './envspec-data.mjs'
import { evalModel } from './envspec-model.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const FIT = JSON.parse(readFileSync(opt('fit', '.cache/metalenv2/fit.json'), 'utf8')).P
const SCALE = Number(opt('scale', '0.8'))

/** 改前 233（port/fxcolor 的 chailou.effect：0.8 × (SH(1.5, 4 放大) + 瓣) 混地面），不含环境强度 */
const OLD = { l1: 1.5, l2: 4.0, lobeYaw: 60, lobeEl: 15, lobeS: 16, lobeC: [3.4, 4.0, 3.9], ground: [0.25, 0.19, 0.085], gw: 0.8 }
const oy = OLD.lobeYaw * Math.PI / 180, oe = OLD.lobeEl * Math.PI / 180
const OLOBE = [Math.sin(oy) * Math.cos(oe), Math.sin(oe), -Math.cos(oy) * Math.cos(oe)]
function envOld(R, rough) {
  const gl = 1 - rough, aE = Math.max(rough * rough, 0.002)
  const g1 = 1 + (OLD.l1 - 1) * gl, g2 = 1 + (OLD.l2 - 1) * gl
  const out = [0, 0, 0]
  for (let ch = 0; ch < 3; ch++) {
    const o = ch * 12
    const l1 = SH[o] * R[0] + SH[o + 1] * R[1] + SH[o + 2] * R[2]
    const l2 = SH[o + 4] * R[0] * R[0] + SH[o + 5] * R[1] * R[1] + SH[o + 6] * R[2] * R[2] + SH[o + 8] * R[0] * R[1] + SH[o + 9] * R[1] * R[2] + SH[o + 10] * R[0] * R[2]
    out[ch] = Math.max(0, SH[o + 3] + l1 * g1 + l2 * g2)
  }
  const lobeR = 0.5 / Math.max(aE * aE, 1e-4), lobeS = OLD.lobeS * lobeR / (OLD.lobeS + lobeR)
  const k = (lobeS / OLD.lobeS) * Math.exp(lobeS * (dot(R, OLOBE) - 1))
  const w = Math.min(1, Math.max(0, (0.4 * rough - R[1]) / OLD.gw))
  const ws = w * w * (3 - 2 * w) * Math.min(1, Math.max(0, (0.75 - rough) * 3.3333))
  return out.map((v, ch) => { const sky = v + OLD.lobeC[ch] * k; return 0.8 * (sky + (OLD.ground[ch] - sky) * ws) })
}
const envMap = (R, r) => sampleEnv(toEnv(R), Math.min(6, envMip(r))).map(v => v * SCALE)
const envFit = (R, r) => evalModel(FIT, toEnv(R), Math.min(6, envMip(r))).map(v => v * SCALE)

const regs = loadRegions(opt('tower', DEFAULT_DIRS.tower), opt('claw', DEFAULT_DIRS.claw))
const sum = { map: [], fit: [], old: [], shot: [] }
const f = c => c.map(v => String(Math.round(v)).padStart(3)).join(',')
for (const g of regs) {
  const a = predictRegion(g, envMap), b = predictRegion(g, envFit), c = predictRegion(g, envOld)
  const e = [deltaE(g.phone, a), deltaE(g.phone, b), deltaE(g.phone, c), deltaE(g.phone, g.ours)]
  sum.map.push(e[0]); sum.fit.push(e[1]); sum.old.push(e[2]); sum.shot.push(e[3])
  console.log(`${(g.shot + ' ' + g.label).padEnd(34, '　')} 手机 ${f(g.phone)} | 原版图 ${f(a)} ${e[0].toFixed(1).padStart(4)} | 拟合 ${f(b)} ${e[1].toFixed(1).padStart(4)} | 233 旧 ${f(c)} ${e[2].toFixed(1).padStart(4)}`)
}
const avg = v => (v.reduce((x, y) => x + y, 0) / v.length).toFixed(2)
console.log(`平均 ΔE：原版图 ${avg(sum.map)}、拟合 ${avg(sum.fit)}、233 旧（推算）${avg(sum.old)}、233 旧（截图）${avg(sum.shot)}（${regs.length} 个区域）`)
