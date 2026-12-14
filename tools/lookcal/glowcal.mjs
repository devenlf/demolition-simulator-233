// 发光件光晕标定（port/glowbloom），两部分：
// 一、扩散（线扩散）：手机 08_tower_9 里两处亮源外的光晕剖面（金色竖条亮边 → 暗钢、右端白板 → 天空；逐行找亮边、往外量），
//    换成曝光后的 HDR 增量（T⁻¹(观测) − T⁻¹(底色)，T = ACES → sRGB），按离亮边 8 像素处归一化，和几种模糊核的一维模拟比：
//      原版（原生 2400 宽渲染，泛光 1/4 起 = 一个纹素 4 像素）、233 现在（第 0 级 = 1/2 画布 = 4 像素，GLOW.levelPx 4）、
//      233 以前（第 0 级 = 1/4 画布 = 8 像素）。画布 = 屏幕一半（3 倍屏手机 / 截图 800x360@3）。
//    两处亮源都是金属反射环境图亮区（不是发光件），只拿来量核的形状。
// 二、强度：手机 08_tower_1 / 08_tower_9 vs 233 同姿态冻结、扫 pulse × gain 的截图
//    （tools/browser/glowbloom-shots.mjs --cal '{"pose":"t1"|"t9","pulse":[…],"gain":[…]}'，输出 cal_<姿态>_p<pulse>_g<gain>.png / _noglow.png）。
//    手持模型挂在镜头上，两边几何逐像素同一个位置（233 比手机高几像素：t1 是 4、t9 是 6，帧差对齐量的）。
//    底色（暗钢偏蓝、钢背板反射的环境）两边本来就不一样，所以比「光晕把暗钢提亮了多少」：
//      手机：发光件旁边那一点 − 同一块暗钢远处的那一点（假定底色一样；远处自己也带一点光晕，所以手机这个数偏小几级）；233：同一点 开光晕 − 停掉光晕。
//    只在 pulse 冻结的那一帧里比（换 pulse 时解冻过，锤子位置会晃，不同 pulse 之间别横着比）。
//   node tools/lookcal/glowcal.mjs [--dir .cache/glowbloom/cal]
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPng } from './png.mjs'
import { PHONE_DIR } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const dir = resolve(root, opt('dir', '.cache/glowbloom/cal'))

// ---------------------------------------------------------------- 一、扩散

const decS = v => Math.pow((v + 0.055) / 1.055, 2.4)
const acesInv = y => { y = Math.min(y, 0.9999); const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y, c = -0.14 * y; return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) }
const T1 = v => acesInv(decS(v / 255))
const lumOf = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const RS = [1, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 60, 80]

/** 手机剖面：每行在 [xa, xb] 里找亮边（fromRight：从右往左第一个亮度 ≥ thr 的像素，否则从左往右亮段的末尾），往右量 RS；底色 base 给定或取 +far 处 */
function phoneProfile(P, { y0, y1, xa, xb, thr, fromRight, base, far }) {
  const px = (x, y) => { const o = (y * P.width + x) * 4; return [P.data[o], P.data[o + 1], P.data[o + 2]] }
  const acc = RS.map(() => ({ lv: 0, h: 0, n: 0 }))
  for (let y = y0; y <= y1; y++) {
    let e = -1
    if (fromRight) { for (let x = xb; x >= xa; x--) if (lumOf(px(x, y)) >= thr) { e = x; break } }
    else for (let x = xa; x <= xb; x++) { if (lumOf(px(x, y)) >= thr) e = x; else if (e >= 0) break }
    if (e < 0) continue
    const b = base || px(e + far, y)
    RS.forEach((r, i) => {
      const c = px(e + r, y)
      acc[i].lv += lumOf(c) - lumOf(b)
      acc[i].h += lumOf([0, 1, 2].map(k => T1(c[k]) - T1(b[k])))
      acc[i].n++
    })
  }
  return acc.map(a => ({ lv: a.lv / a.n, h: a.h / a.n }))
}

/** 一维模拟：屏幕 2400 像素、亮线 [x0, x0 + w) 值 1；发光件图纹素 srcT、第 0 级纹素 l0T（屏幕像素），4 级；返回合成时的泛光 f(x) */
function chain1d(srcT, l0T, w, x0 = 1200, S = 2400) {
  const bil = (a, t, x) => { const u = x / t - 0.5, i = Math.floor(u), f = u - i, g = k => a[Math.min(a.length - 1, Math.max(0, k))]; return g(i) * (1 - f) + g(i + 1) * f }
  const src = Float64Array.from({ length: Math.ceil(S / srcT) }, (_, i) => Math.max(0, Math.min((i + 1) * srcT, x0 + w) - Math.max(i * srcT, x0)) / srcT)
  const d = [], t = []
  let prev = src, pt = srcT
  for (let l = 0; l < 4; l++) {
    const tt = l === 0 ? l0T : t[l - 1] * 2
    // 第 0 级和发光件图一样大时就是它本身（post.ts l0IsSrc）；否则 ±0.5 纹素 4 点平均降一级
    const a = l === 0 && tt === pt ? Float64Array.from(prev) : Float64Array.from({ length: Math.ceil(S / tt) }, (_, i) => 0.5 * (bil(prev, pt, (i + 0.5) * tt - pt / 2) + bil(prev, pt, (i + 0.5) * tt + pt / 2)))
    d.push(a); t.push(tt); prev = a; pt = tt
  }
  for (let l = 2; l >= 0; l--) {
    const o = t[l + 1] * 0.643135
    for (let i = 0; i < d[l].length; i++) { const x = (i + 0.5) * t[l]; d[l][i] += 0.5 * (bil(d[l + 1], t[l + 1], x - o) + bil(d[l + 1], t[l + 1], x + o)) }
  }
  return x => bil(d[0], t[0], x)
}

{
  const P9 = readPng(join(PHONE_DIR, '08_tower_9_仰视天空与巨锤金属.png'))
  const fmt = (a, k = 2) => a.map(v => v.toFixed(k).padStart(6)).join('')
  const norm = a => { const r = a[RS.indexOf(8)]; return a.map(v => v / r) }
  const rms = (a, b) => Math.sqrt(RS.reduce((s, r, i) => s + (r <= 60 ? (a[i] - b[i]) ** 2 : 0), 0) / RS.filter(r => r <= 60).length)
  console.log('## 一、线扩散（08_tower_9；离亮边 r 像素，HDR 增量按 r = 8 归一化；RMS 只算 r ≤ 60）')
  console.log('r'.padEnd(30), RS.map(r => String(r).padStart(6)).join(''))
  const phones = {
    '手机 金色竖条亮边 → 暗钢': phoneProfile(P9, { y0: 320, y1: 420, xa: 1880, xb: 1960, thr: 230, far: 96 }),
    '手机 右端白板 → 天空': phoneProfile(P9, { y0: 300, y1: 440, xa: 2200, xb: 2310, thr: 235, fromRight: true, base: [205, 213, 218] }),
  }
  for (const [k, p] of Object.entries(phones)) {
    console.log((k + '（级）').padEnd(26), fmt(p.map(x => x.lv), 1))
    console.log((k + '（归一）').padEnd(26), fmt(norm(p.map(x => x.h))))
  }
  const sims = { '原版（原生渲染，1/4 屏起）': [4, 4], '233 现在（第 0 级 = 发光件图）': [8, 8], '233 以前（第 0 级 1/4 画布）': [8, 16] }
  for (const w of [10, 40]) {
    for (const [k, [sT, lT]] of Object.entries(sims)) {
      // 原版亮部直接在 1/4 屏（4 像素）上取；233 发光件图 1/2 画布 = 1/4 屏（画布 = 屏幕一半）也是 4 像素——这里 sT / lT 用「屏幕像素 × 2」再除回来
      const f = sT === 4 ? chain1d(4, 4, w) : chain1d(sT / 2, lT / 2, w)
      const v = norm(RS.map(r => f(1200 + w + r)))
      const e = Object.values(phones).map(p => rms(v, norm(p.map(x => x.h))).toFixed(2)).join(' / ')
      console.log(`模拟 亮线 ${w} 像素 ${k}`.padEnd(26), fmt(v), ` | 对两处手机 RMS ${e}`)
    }
  }
}

// ---------------------------------------------------------------- 二、强度

/** 姿态 → 手机文件、对齐（233 y = 手机 y + dy）、取样点 [名称, 近处 [x, y], 远处 [x, y]]（手机坐标，2400×1080，3×3 平均） */
const POSES = {
  t1: { phone: '08_tower_1_开局手持破城巨锤.png', dy: -4, probes: [
    ['右侧发光条下暗钢（离 6 像素）', [1844, 379], [1844, 403]],
    ['右侧发光条下暗钢（离 9 像素）', [1844, 382], [1844, 403]],
  ] },
  t9: { phone: '08_tower_9_仰视天空与巨锤金属.png', dy: -6, probes: [
    ['左下暗钢块（近菱形端）', [1732, 406], [1706, 406]],
  ] },
}
const lum = (I, x, y) => {
  let s = 0
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = ((y + j) * I.width + x + i) * 4; s += 0.2126 * I.data[o] + 0.7152 * I.data[o + 1] + 0.0722 * I.data[o + 2] }
  return s / 9
}
/** 每张 233 截图和手机对齐（锤头那一块 SAD 最小的平移；换 pulse 时解冻过，锤子位置会晃几个像素，固定 dy 会落到别的面上） */
const WIN = [1660, 300, 1900, 440]
function shiftOf(P, O, dy0) {
  const L1 = (I, x, y) => { const o = (y * I.width + x) * 4; return 0.2126 * I.data[o] + 0.7152 * I.data[o + 1] + 0.0722 * I.data[o + 2] }
  let best = null
  for (let dy = dy0 - 10; dy <= dy0 + 10; dy++) for (let dx = -10; dx <= 10; dx++) {
    let sad = 0
    for (let y = WIN[1]; y < WIN[3]; y += 2) for (let x = WIN[0]; x < WIN[2]; x += 2) sad += Math.abs(L1(P, x, y) - L1(O, x + dx, y + dy))
    if (!best || sad < best.sad) best = { dx, dy, sad }
  }
  return best
}
const files = existsSync(dir) ? readdirSync(dir) : []
for (const [pose, cfg] of Object.entries(POSES)) {
  const P = readPng(join(PHONE_DIR, cfg.phone))
  const shots = files.filter(f => f.startsWith(`cal_${pose}_p`) && !f.endsWith('_noglow.png')).sort()
  if (!shots.length) continue
  console.log(`\n## 二、强度 ${pose}（${cfg.phone}；每张按锤头对齐，开光晕 − 同一帧停掉光晕）`)
  const shifts = {}
  for (const [name, near, far] of cfg.probes) {
    const ph = lum(P, near[0], near[1]) - lum(P, far[0], far[1])
    const row = shots.map(f => {
      const p = /_p([\d.]+)_g([\d.]+)\.png$/.exec(f)
      const G = readPng(join(dir, f)), N = readPng(join(dir, `cal_${pose}_p${p[1]}_noglow.png`))
      const s = shifts[p[1]] || (shifts[p[1]] = shiftOf(P, N, cfg.dy))
      const x = near[0] + s.dx, y = near[1] + s.dy
      return `p${p[1]} g${p[2]} ${(lum(G, x, y) - lum(N, x, y)).toFixed(1)}`
    })
    console.log(`  ${name.padEnd(12, '　')} 手机提亮 ${ph.toFixed(1)} 级 | 233：${row.join(' · ')}`)
  }
  console.log('  对齐：' + Object.entries(shifts).map(([p, s]) => `p${p} (${s.dx}, ${s.dy})`).join(' · '))
}
