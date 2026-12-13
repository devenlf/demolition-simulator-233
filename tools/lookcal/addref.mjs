// 叠加特效按原版公式出逐像素参照（纯 JS 解 PNG），对比 233 的叠加近似。
//   node tools/lookcal/addref.mjs --shots .cache/fxcolor/shots/high [--names charged_hit,tap_hit] [--out .cache/fxcolor]
// 读 tools/browser/fxcolor-shots.mjs 在同一冻结帧上截的几张：
//   <名>.png（233 现在的画法）、<名>_old.png（改前的 screen 近似，同一帧）、<名>_noadd.png（藏掉叠加 = 背景 D）、
//   <名>_raw.png / <名>_raw_noadd.png（叠加按线性 HDR × 0.75 / 8 相加、别的画黑；相减去掉界面）。
// 原版：线性 HDR 里 背景 + Σ叠加色，整张 ×0.75 → ACES → sRGB，即 参照 = sRGB(ACES(ACES⁻¹(解码(D)) + 8 × (raw − raw_noadd)))。
// 只统计叠加真正盖到的像素（raw − raw_noadd > 2/255），出：平均 ΔE（CIE76）、平均 RGB 差、按亮背景 / 暗背景分开，
// 和对比拼图 <out>/addref_<名>.png（参照 | 233 现在 | 改前 | 背景）。
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPng, writePng, blank, paste, resize } from './png.mjs'
import { deltaE } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const shots = resolve(root, opt('shots', '.cache/fxcolor/shots/high'))
const out = resolve(root, opt('out', '.cache/fxcolor'))
const names = (opt('names', 'charged_hit,tap_hit')).split(',')

const aces = x => { if (!(x > 0)) return 0; x = Math.min(x, 8); const v = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return v > 1 ? 1 : v }
const acesInv = y => { if (!(y > 0)) return 0; if (y >= 0.9999) return 8; const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y, c = -0.14 * y; return Math.min(8, (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)) }
const enc = x => { if (!(x > 0)) return 0; const v = Math.pow(x, 1 / 2.4) * 1.055 - 0.055; return v < 0 ? 0 : v > 1 ? 1 : v }
const dec = v => (v > 0 ? Math.pow((v + 0.055) / 1.055, 2.4) : 0)

export function addRef(name) {
  const f = s => join(shots, name + s + '.png')
  for (const s of ['', '_noadd', '_raw', '_raw_noadd']) if (!existsSync(f(s))) return null
  const A = readPng(f('')), D = readPng(f('_noadd')), S = readPng(f('_raw')), S0 = readPng(f('_raw_noadd'))
  const O = existsSync(f('_old')) ? readPng(f('_old')) : null
  const Rf = blank(A.width, A.height, [0, 0, 0])
  const acc = () => ({ n: 0, dE: 0, d: [0, 0, 0] })
  const st = { all: { now: acc(), old: acc() }, bright: { now: acc(), old: acc() }, dark: { now: acc(), old: acc() } }
  // 界面层（DOM，盖在画面上）：raw_noadd 里 3D 全黑，剩下的就是界面 / 全屏闪光叠上去的部分 U。
  // 实心的界面（U 亮度和 > 45）不算；淡的（蓄满砸中的暖色闪屏冻结在那一帧）近似成「画面 + U」，各图先减掉 U 再比
  const add = (a, ref, img, o) => {
    const p = [0, 1, 2].map(c => Math.max(0, img.data[o + c] - S0.data[o + c]))
    a.n++; a.dE += deltaE(p, ref); for (let c = 0; c < 3; c++) a.d[c] += p[c] - ref[c]
  }
  for (let o = 0; o < A.data.length; o += 4) {
    const ref = [0, 0, 0]
    let lift = 0
    for (let c = 0; c < 3; c++) {
      const s = Math.max(0, S.data[o + c] - S0.data[o + c]) / 255
      lift = Math.max(lift, s)
      const d = Math.max(0, D.data[o + c] - S0.data[o + c]) / 255
      ref[c] = Math.round(enc(aces(acesInv(dec(d)) + 8 * s)) * 255)
      Rf.data[o + c] = Math.min(255, ref[c] + S0.data[o + c])
    }
    if (lift <= 2 / 255) { Rf.data[o] = D.data[o]; Rf.data[o + 1] = D.data[o + 1]; Rf.data[o + 2] = D.data[o + 2]; continue }
    if (S0.data[o] + S0.data[o + 1] + S0.data[o + 2] > 45) continue
    const L = 0.2126 * D.data[o] + 0.7152 * D.data[o + 1] + 0.0722 * D.data[o + 2]
    const band = L >= 150 ? st.bright : st.dark
    add(st.all.now, ref, A, o); add(band.now, ref, A, o)
    if (O) { add(st.all.old, ref, O, o); add(band.old, ref, O, o) }
  }
  const fin = a => a.n ? { n: a.n, dE: a.dE / a.n, d: a.d.map(v => v / a.n) } : { n: 0, dE: 0, d: [0, 0, 0] }
  const res = {}
  for (const k of Object.keys(st)) res[k] = { now: fin(st[k].now), old: fin(st[k].old) }
  // 拼图：参照 | 现在 | 改前 | 背景（各缩到 800 宽）
  const W = 800, H = Math.round(A.height * W / A.width)
  const tiles = [Rf, A, O, D].filter(Boolean).map(i => resize(i, W, H))
  const sheet = blank(tiles.length * (W + 6) - 6, H, [30, 30, 30])
  tiles.forEach((t, i) => paste(sheet, t, i * (W + 6), 0))
  writePng(join(out, `addref_${name}.png`), sheet)
  writePng(join(shots, name + '_ref.png'), Rf)
  return res
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const fmtD = d => d.map(v => (v >= 0 ? '+' : '') + v.toFixed(1)).join(' / ')
  for (const n of names) {
    const r = addRef(n)
    if (!r) { console.log(n, '缺截图（要新构建的 fxcolor-shots：_noadd / _raw / _raw_noadd）'); continue }
    console.log(`\n## ${n}（叠加盖到的 ${r.all.now.n} 个像素；对原版公式参照）`)
    for (const k of ['all', 'bright', 'dark']) {
      const t = { all: '全部', bright: '亮背景（亮度 ≥150）', dark: '暗背景' }[k]
      const a = r[k]
      console.log(`  ${t.padEnd(12, '　')} 现在 ΔE ${a.now.dE.toFixed(2)}（RGB 差 ${fmtD(a.now.d)}，${a.now.n} 像素）| 改前 ΔE ${a.old.dE.toFixed(2)}（RGB 差 ${fmtD(a.old.d)}）`)
    }
  }
}
