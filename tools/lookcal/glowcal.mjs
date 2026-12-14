// 发光件光晕强度标定（port/glowbloom）：手机 08_tower_1 / 08_tower_9 vs 233 同姿态冻结、扫 pulse × gain 的截图
// （tools/browser/glowbloom-shots.mjs --cal '{"pose":"t1"|"t9","pulse":[…],"gain":[…]}'，输出 cal_<姿态>_p<pulse>_g<gain>.png / _noglow.png）。
// 手持模型挂在镜头上，两边几何逐像素同一个位置（233 比手机高几像素：t1 是 4、t9 是 6，帧差对齐量的）。
// 底色（暗钢偏蓝、钢背板反射的环境）两边本来就不一样，所以比「光晕把暗钢提亮了多少」：
//   手机：发光件旁边那一点 − 同一块暗钢远处的那一点（假定底色一样；远处自己也带一点光晕，所以手机这个数偏小几级）；233：同一点 开光晕 − 停掉光晕。
// 只在 pulse 冻结的那一帧里比（换 pulse 时解冻过，锤子位置会晃，不同 pulse 之间别横着比）。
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
const files = existsSync(dir) ? readdirSync(dir) : []
for (const [pose, cfg] of Object.entries(POSES)) {
  const P = readPng(join(PHONE_DIR, cfg.phone))
  const shots = files.filter(f => f.startsWith(`cal_${pose}_p`) && !f.endsWith('_noglow.png')).sort()
  if (!shots.length) continue
  console.log(`\n## ${pose}（${cfg.phone}；233 y = 手机 y ${cfg.dy}）`)
  for (const [name, near, far] of cfg.probes) {
    const ph = lum(P, near[0], near[1]) - lum(P, far[0], far[1])
    const row = shots.map(f => {
      const p = /_p([\d.]+)_g([\d.]+)\.png$/.exec(f)
      const G = readPng(join(dir, f)), N = readPng(join(dir, `cal_${pose}_p${p[1]}_noglow.png`))
      const x = near[0], y = near[1] + cfg.dy
      return `p${p[1]} g${p[2]} ${(lum(G, x, y) - lum(N, x, y)).toFixed(1)}`
    })
    console.log(`  ${name.padEnd(12, '　')} 手机提亮 ${ph.toFixed(1)} 级 | 233：${row.join(' · ')}`)
  }
}
