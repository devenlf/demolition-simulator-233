// 手机真机 vs 233 截图逐区域对色（纯 JS 解 PNG，tools/lookcal/png.mjs）。
//   node tools/lookcal/compare.mjs [--shots .cache/lookcal/shots/high] [--label 233高] [--only 01,03]
//        [--json out.json]（区域平均色存下来，给前后对比用）[--marks]（出标了区域框的图 <shots>/marks/）
// 区域按镜头定义在 REGIONS（坐标是画面比例 x0, y0, x1, y1；2400×1080 两边一样）；手机和 233 机位不完全一样的镜头可以给 alt（233 那边用的框）。
// 区域都避开 HUD（左上金币、上方合同条、右上按钮、左下摇杆、下方工具栏、右下出手键、手里的锤子）。
// 差值：每个通道 233 − 手机（sRGB 0–255）、ΔE（CIE76，Lab）。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPng, regionMode, regionStats, rect, writePng } from './png.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const PHONE_DIR = resolve(root, '../资料/手机实录-原版/adb')

/**
 * 镜头 → 区域：[名称, [x0, y0, x1, y1], 233 那边的框（没给 = 同一个）, 取法]。取法：'mean' 平均（默认）、'mode' 框里最多的那种颜色
 * （框没对准、混进别的东西时稳）、'top' 最亮的 10% 像素（金属高光）。
 */
export const REGIONS = {
  '01_street_idle_1': [
    ['天空', [0.705, 0.135, 0.745, 0.235]],
    ['远景雾楼（房后）', [0.50, 0.24, 0.53, 0.27], null, 'mode'],
    ['远景雾楼（左）', [0.24, 0.20, 0.27, 0.27], null, 'mode'],
    ['马路（受光）', [0.24, 0.70, 0.34, 0.80]],
    ['人行道（受光）', [0.20, 0.585, 0.27, 0.62], null, 'mode'],
    ['红墙朝街面（受光）', [0.467, 0.46, 0.483, 0.53]],
    ['小平房灰屋顶', [0.45, 0.335, 0.55, 0.37]],
    ['左邻棕墙（受光）', [0.205, 0.44, 0.24, 0.52]],
    ['左邻深色屋顶', [0.08, 0.335, 0.20, 0.37]],
    ['右邻蓝墙屋檐下', [0.82, 0.37, 0.87, 0.40]],
    ['右邻屋顶', [0.86, 0.32, 0.95, 0.34]],
    ['光墙上部（透出棕墙）', [0.30, 0.45, 0.33, 0.50], null, 'mode'],
    ['光墙下部亮带', [0.31, 0.55, 0.39, 0.575], null, 'mode'],
  ],
  '03_turn360_090度': [
    ['天空', [0.26, 0.10, 0.33, 0.20]],
    ['马路（受光）', [0.22, 0.60, 0.28, 0.65]],
    ['马路（车 / 路灯影里）', [0.25, 0.55, 0.42, 0.68], null, 'dark'],
    ['左楼蓝墙（受光）', [0.03, 0.38, 0.12, 0.47], null, 'mode'],
    ['右侧人行道（受光）', [0.56, 0.62, 0.62, 0.68], null, 'mode'],
  ],
  '05_grinder_3_粉碎机近景': [
    ['粉碎机黄色正面', [0.47, 0.25, 0.55, 0.33], [0.45, 0.32, 0.53, 0.40], 'mode'],
    ['马路（受光）', [0.30, 0.75, 0.36, 0.80], null, 'mode'],
  ],
  '07_street_shadow_粉碎机旁街景树影长椅': [
    ['人行道（受光）', [0.30, 0.73, 0.37, 0.78], [0.30, 0.76, 0.38, 0.80], 'mode'],
    ['左侧深色楼', [0.02, 0.35, 0.08, 0.45], null, 'mode'],
    ['天空', [0.69, 0.12, 0.75, 0.22], null, 'mode'],
  ],
}
// 06 三档画质和 01 同机位
for (const n of ['06_quality_cmp_1_高_默认', '06_quality_cmp_2_中', '06_quality_cmp_3_低']) REGIONS[n] = REGIONS['01_street_idle_1']
// 03 每个朝向都量手里羊角锤：镀铬锤面（最亮 10%）、黑钢锤身（框里最多的颜色）
for (const a of ['000', '045', '090', '135', '180', '225', '270', '315']) {
  const n = `03_turn360_${a}度`
  REGIONS[n] = [...(REGIONS[n] || []),
    ['锤头镀铬面（最亮 10%）', [0.672, 0.505, 0.692, 0.55], null, 'top'],
    ['锤头黑钢', [0.715, 0.535, 0.76, 0.585], null, 'mode']]
}
// 08 爬塔第 1 层破城巨锤（port/fxcolor；233 那边是 tools/browser/fxcolor-shots.mjs 的同名截图，手持模型挂在镜头上，框两边一样）：
//   08_tower_1 出生点开局、08_tower_9 仰视天空（手机朝向不知道，233 按原版环境图推算选的 yaw 0 / pitch -55）。
const px = (x0, y0, x1, y1) => [x0 / 2400, y0 / 1080, x1 / 2400, y1 / 1080]
const HAMMER = [
  ['巨锤暗钢正面', px(1950, 290, 2030, 440), null, 'mode'],
  ['巨锤暗钢侧面', px(2060, 260, 2170, 420), null, 'mode'],
  ['巨锤暗钢下沿', px(1760, 490, 1840, 540), null, 'mode'],
  ['巨锤金色竖条', px(1880, 300, 1900, 420), null, 'mode'],
  ['巨锤金色下颚', px(1900, 520, 1960, 560), null, 'mode'],
  ['巨锤发光菱形', px(1760, 360, 1805, 380), null, 'mode'],
]
// port/glowbloom：发光件旁边、光晕落下的暗钢（窄条，取法 'align'：每张图先在锤头那一块找和手机最对得上的平移（待机呼吸每帧位置不同），框跟着挪）
REGIONS['08_tower_1_开局手持破城巨锤'] = HAMMER.concat([['发光条下暗钢（光晕）', px(1836, 378, 1866, 385), null, 'align']])
REGIONS['08_tower_9_仰视天空与巨锤金属'] = HAMMER.slice(0, 3).concat([HAMMER[5], ['菱形左下暗钢块（光晕）', px(1704, 403, 1732, 409), null, 'align']])
/** 锤头那一块（2400×1080 坐标）：'align' 取法用它找平移 */
const ALIGN_WIN = [1660, 300, 1900, 440]
function findShift(P, O) {
  const L = (I, x, y) => { const o = (Math.round(y * I.height / 1080) * I.width + Math.round(x * I.width / 2400)) * 4; return 0.2126 * I.data[o] + 0.7152 * I.data[o + 1] + 0.0722 * I.data[o + 2] }
  let best = null
  for (let dy = -16; dy <= 16; dy++) for (let dx = -16; dx <= 16; dx++) {
    let sad = 0
    for (let y = ALIGN_WIN[1]; y < ALIGN_WIN[3]; y += 3) for (let x = ALIGN_WIN[0]; x < ALIGN_WIN[2]; x += 3) sad += Math.abs(L(P, x, y) - L(O, x + dx, y + dy))
    if (!best || sad < best.sad) best = { dx, dy, sad }
  }
  return best
}
// 11 起爆火球：手机训练场 / 233 小平房，场景不同，只比火球本身（框里最多的颜色，避开飘字）
REGIONS['11_blast_frame_006'] = [['起爆火球', [0.47, 0.36, 0.53, 0.42], [0.44, 0.515, 0.48, 0.545], 'mode']]
/** 233 那边的文件名和手机不同的镜头 */
export const OURS_FILE = { '08_tower_1_开局手持破城巨锤': '08_tower_1', '08_tower_9_仰视天空与巨锤金属': '08_tower_9', '11_blast_frame_006': '11_blast_burst_01' }

// ---------------------------------------------------------------- 颜色
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
export function lab(rgb) {
  const [r, g, b] = rgb.map(lin)
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
export const deltaE = (a, b) => { const A = lab(a), B = lab(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) }
export const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

/** 最亮 10% 像素的平均（金属高光） */
function regionTop(img, x0, y0, x1, y1) {
  const px = []
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
    const o = (y * img.width + x) * 4
    px.push([img.data[o], img.data[o + 1], img.data[o + 2]])
  }
  px.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]))
  const k = Math.max(1, Math.floor(px.length * 0.1))
  const m = [0, 0, 0]
  for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) m[c] += px[i][c] / k
  return { mean: m, sd: 0, n: k }
}

/** 框里受光地面 + 投影混在一起时取投影：按亮度分两堆（2-means），取暗的那堆的平均（太暗的杂物不算） */
function regionDark(img, x0, y0, x1, y1) {
  const px = []
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
    const o = (y * img.width + x) * 4
    px.push([img.data[o], img.data[o + 1], img.data[o + 2]])
  }
  const lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
  const L = px.map(lum), sorted = [...L].sort((a, b) => a - b)
  const med = sorted[Math.floor(sorted.length / 2)]
  let lo = sorted[Math.floor(sorted.length * 0.2)], hi = sorted[Math.floor(sorted.length * 0.8)]
  for (let it = 0; it < 20; it++) {
    let sl = 0, nl = 0, sh = 0, nh = 0
    for (const v of L) { if (v < med * 0.6) continue; if (Math.abs(v - lo) < Math.abs(v - hi)) { sl += v; nl++ } else { sh += v; nh++ } }
    lo = sl / Math.max(1, nl); hi = sh / Math.max(1, nh)
  }
  let sel = px.filter((c, i) => L[i] >= med * 0.6 && Math.abs(L[i] - lo) < Math.abs(L[i] - hi) && Math.abs(L[i] - lo) < 8)
  // 两堆差不到 8 级、或者暗的那堆太少：框里没有投影（比如低画质关了阴影），就取整个框里最多的颜色
  if (!(hi - lo >= 8) || sel.length < px.length * 0.05) return regionMode(img, x0, y0, x1, y1)
  const mean = [0, 1, 2].map(i => sel.reduce((t, c) => t + c[i], 0) / Math.max(1, sel.length))
  return { mean, sd: 0, n: sel.length }
}

export function measure(img, box, how) {
  const b = box.map((v, i) => Math.round(v * (i % 2 ? img.height : img.width)))
  return how === 'mode' ? regionMode(img, ...b) : how === 'top' ? regionTop(img, ...b) : how === 'dark' ? regionDark(img, ...b) : regionStats(img, ...b)
}

/** 一个镜头：手机 / 233 两张图逐区域取色 */
export function compareShot(name, phonePath, oursPath) {
  const P = readPng(phonePath), O = readPng(oursPath)
  const rows = []
  let shift = null
  for (const [label, box, alt, how] of REGIONS[name] || []) {
    let obox = alt || box
    if (how === 'align') {
      shift = shift || findShift(P, O)
      obox = [box[0] + shift.dx / 2400, box[1] + shift.dy / 1080, box[2] + shift.dx / 2400, box[3] + shift.dy / 1080]
    }
    const a = measure(P, box, how), b = measure(O, obox, how)
    rows.push({ label, phone: a.mean, ours: b.mean, d: b.mean.map((v, i) => v - a.mean[i]), dE: deltaE(a.mean, b.mean) })
  }
  return { rows, P, O }
}

/**
 * 02 砸墙粉尘：手机 02_street_hit_4（粉尘散开）里粉尘团盖在红墙上的那块 vs 同位置 02_street_hit_2 的红墙；
 * 233 是连打截图（02_street_hit_burst_*），每张和站位那张（02_street_hit_0_站位，同机位没粉尘）比，红墙上变亮的像素里最多的那种颜色，
 * 取变亮最多的一张。粉尘每 0.2 秒换一档透明度（0.34 → 0.05），两边对不上帧，主要看「盖在红墙上能亮多少、偏什么色」。
 */
export function dustReport(phoneDir, shotsDir) {
  const p2 = join(phoneDir, '02_street_hit_2_砸中碎块.png'), p4 = join(phoneDir, '02_street_hit_4_粉尘散开.png')
  const base = join(shotsDir, '02_street_hit_0_站位.png')
  if (!existsSync(p4) || !existsSync(base)) return null
  const box = [0.45, 0.005, 0.55, 0.05]
  const wallP = measure(readPng(p2), box, 'mode').mean, dustP = measure(readPng(p4), box, 'mode').mean
  const B = readPng(base)
  let best = null
  for (let k = 0; k < 6; k++) {   // 前 6 张（0.4–1.2 秒）：再往后墙砸穿了，站位那张的红墙已经不在
    const f = join(shotsDir, `02_street_hit_burst_${String(k).padStart(2, '0')}.png`)
    if (!existsSync(f)) break
    const S = readPng(f)
    const bins = new Map()
    for (let y = Math.round(0.2 * B.height); y < Math.round(0.85 * B.height); y++) for (let x = Math.round(0.25 * B.width); x < Math.round(0.85 * B.width); x++) {
      const o = (y * B.width + x) * 4
      const br = B.data[o], bg = B.data[o + 1], bb = B.data[o + 2]
      if (!(br > bg + 25 && br < 130)) continue   // 站位那张是红墙
      const sr = S.data[o], sg = S.data[o + 1], sb = S.data[o + 2]
      // 变亮、偏粉白（红墙的粉尘 = 墙色 × 0.6 + 灰白：红比绿高一点、蓝不比绿低），排除飘字 / 白边、墙洞里的室内米色和青色光墙
      if ((sr + sg + sb) - (br + bg + bb) < 30 || sr > 240 || sr - sg < 6 || sr - sg > 50 || sb < sg - 4) continue
      const key = `${br >> 3},${bg >> 3},${bb >> 3}|${sr >> 3},${sg >> 3},${sb >> 3}`
      const e = bins.get(key) || { n: 0, w: [0, 0, 0], d: [0, 0, 0] }
      e.n++; e.w[0] += br; e.w[1] += bg; e.w[2] += bb; e.d[0] += sr; e.d[1] += sg; e.d[2] += sb
      bins.set(key, e)
    }
    let top = null
    for (const e of bins.values()) if (!top || e.n > top.n) top = e
    if (!top || top.n < 500) continue
    const wall = top.w.map(v => v / top.n), dust = top.d.map(v => v / top.n)
    const lift = (dust[0] + dust[1] + dust[2]) - (wall[0] + wall[1] + wall[2])
    if (!best || lift > best.lift) best = { k, wall, dust, lift, n: top.n }
  }
  return { wallP, dustP, best }
}

export function markRegions(img, name, useAlt) {
  for (const [, box, alt] of REGIONS[name] || []) {
    const b = (useAlt && alt ? alt : box).map((v, i) => Math.round(v * (i % 2 ? img.height : img.width)))
    rect(img, b[0], b[1], b[2], b[3], [255, 0, 255], 3)
  }
  return img
}

const fmt = c => c.map(v => String(Math.round(v)).padStart(3)).join(',')
const fmtD = d => d.map(v => (v >= 0 ? '+' : '') + Math.round(v)).map(s => s.padStart(4)).join(',')

// ---------------------------------------------------------------- 命令行
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2)
  const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
  const shots = resolve(root, opt('shots', '.cache/lookcal/shots/high'))
  const label = opt('label', '233')
  const only = (opt('only', '') || '').split(',').filter(Boolean)
  const all = {}
  let sumDE = 0, nDE = 0
  for (const name of Object.keys(REGIONS)) {
    if (only.length && !only.some(o => name.startsWith(o))) continue
    const pp = join(PHONE_DIR, name + '.png'), op = join(shots, (OURS_FILE[name] || name) + '.png')
    if (!existsSync(pp) || !existsSync(op)) continue
    const { rows, P, O } = compareShot(name, pp, op)
    all[name] = rows
    console.log(`\n## ${name}（手机 | ${label} | 差 ${label}−手机 | ΔE）`)
    for (const r of rows) {
      console.log(`  ${r.label.padEnd(14, '　')} ${fmt(r.phone)} ${hex(r.phone)} | ${fmt(r.ours)} ${hex(r.ours)} | ${fmtD(r.d)} | ${r.dE.toFixed(1).padStart(5)}`)
      sumDE += r.dE; nDE++
    }
    if (args.includes('--marks')) {
      const md = join(shots, 'marks')
      mkdirSync(md, { recursive: true })
      writePng(join(md, name + '_手机.png'), markRegions(P, name, false))
      writePng(join(md, name + '_233.png'), markRegions(O, name, true))
    }
  }
  const dust = (!only.length || only.some(o => '02'.startsWith(o) || o.startsWith('02'))) ? dustReport(PHONE_DIR, shots) : null
  if (dust && dust.best) {
    const { wallP, dustP, best } = dust
    console.log(`\n## 02 砸墙粉尘盖在红墙上（手机 02_street_hit_4 | ${label} 连打第 ${best.k} 张）`)
    console.log(`  红墙　　　　　 ${fmt(wallP)} ${hex(wallP)} | ${fmt(best.wall)} ${hex(best.wall)}`)
    console.log(`  粉尘 + 红墙　　 ${fmt(dustP)} ${hex(dustP)} | ${fmt(best.dust)} ${hex(best.dust)} | 变亮 手机 ${fmtD(dustP.map((v, i) => v - wallP[i]))}、${label} ${fmtD(best.dust.map((v, i) => v - best.wall[i]))}`)
    all['02_dust'] = dust
  }
  console.log(`\n平均 ΔE ${(sumDE / Math.max(1, nDE)).toFixed(2)}（${nDE} 个区域）`)
  const j = opt('json', '')
  if (j) writeFileSync(resolve(root, j), JSON.stringify(all, null, 1))
}
