// 把拟合结果（envspec-fit.mjs 写的 .cache/metalenv2/fit.json）写进 assets/scripts/render/look.ts 的 ENV_SPEC 块（「ENV_SPEC 开始 / 结束」两行之间）。
//   node tools/lookcal/envspec-ts.mjs [.cache/metalenv2/fit.json]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const src = process.argv[2] || join(root, '.cache/metalenv2/fit.json')
const { P, rms } = JSON.parse(readFileSync(src, 'utf8'))
const n = (x, d = 3) => String(+x.toFixed(d))
const c = v => `[${v.map(x => n(x)).join(', ')}]`
const body = `export const ENV_SPEC: EnvSpecFit = {
  // 拟合误差：屏幕色（0–1）均方根 ${rms.toFixed(4)}（tools/lookcal/envspec-fit.mjs）
  skyH: [${P.Hs.map(c).join(', ')}],
  gndH: [${P.Hg.map(c).join(', ')}],
  skyZ: ${c(P.Zs)}, gndN: ${c(P.Ng)}, avg: ${c(P.Avg)}, ps: ${n(P.ps)}, pg: ${n(P.pg)},
  mips: [${P.lam.map((l, i) => `[${n(l, 2)}, ${n(P.w[i])}, ${n(P.y0[i])}, ${n(P.k[i])}]`).join(', ')}],
  lobes: [
${P.lobes.map(l => `    { yaw: ${n(((l.yaw % 360) + 360) % 360, 1)}, el: ${n(l.el, 1)}, lam: ${n(l.lam, 2)}, rgb: ${c(l.rgb)} },`).join('\n')}
  ],
}`
const p = join(root, 'assets/scripts/render/look.ts')
const s = readFileSync(p, 'utf8')
const a = s.indexOf('// ENV_SPEC 开始'), b = s.indexOf('// ENV_SPEC 结束')
if (a < 0 || b < 0) throw Error('look.ts 里找不到 ENV_SPEC 开始 / 结束')
const head = s.slice(a, s.indexOf('\n', a) + 1)
writeFileSync(p, s.slice(0, a) + head + body + '\n' + s.slice(b))
console.log('写进 look.ts ENV_SPEC（' + src + '）')
