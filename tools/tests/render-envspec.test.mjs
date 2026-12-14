// 高 / 中画质环境高光（port/metalenv2）：look.ts envSpecEval（同 chailou.effect envSpec）和拟合脚本的模型（tools/lookcal/envspec-model.mjs）同一个公式；
// uniform 打包；原版选级 mip = 6 r (1.7 − 0.7 r)；夹在 0–6；亮区方向换到世界坐标（环境角）
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { evalModel } from '../lookcal/envspec-model.mjs'

const R = await load(['assets/scripts/render/look'])
const F = R.ENV_SPEC
// 拟合脚本的参数格式（P）
const P = { Hs: F.skyH, Hg: F.gndH, Zs: F.skyZ, Ng: F.gndN, Avg: F.avg, ps: F.ps, pg: F.pg,
  lam: F.mips.map(m => m[0]), w: F.mips.map(m => m[1]), y0: F.mips.map(m => m[2]), k: F.mips.map(m => m[3]), lobes: F.lobes }
assert.ok(F.lobes.length <= R.ENV_SG_MAX, `亮区最多 ${R.ENV_SG_MAX} 个`)
assert.equal(F.mips.length, 7, '7 级 mip')

// 选级
assert.equal(R.envMipOf(0), 0)
assert.ok(Math.abs(R.envMipOf(0.16) - 6 * 0.16 * (1.7 - 0.7 * 0.16)) < 1e-12, '镀铬 0.16 → mip 1.52')
assert.equal(R.envMipOf(1), 6)

// envmap 坐标 → 世界：T 是对称正交（和 shUniforms 同一个），环境坐标 (x, y, z) = T · 世界
const a = R.DAYTIME_ENV_ANGLE * Math.PI / 180, S = Math.sin(a), C = Math.cos(a)
const toEnv = n => [C * n[0] - S * n[2], n[1], -S * n[0] - C * n[2]]
for (const [yaw, el] of [[0, 0], [90, 10], [213, -40]]) {
  const w = R.envDirToWorld(yaw, el)
  const e = toEnv(w), y = yaw * Math.PI / 180, l = el * Math.PI / 180
  const want = [Math.sin(y) * Math.cos(l), Math.sin(l), Math.cos(y) * Math.cos(l)]
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(e[k] - want[k]) < 1e-9, `方位 ${yaw} 仰角 ${el} 换回环境坐标`)
}

// 同一个公式：随机方向 × 粗糙度
let s0 = 7
const rnd = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 }
let worst = 0
for (let i = 0; i < 400; i++) {
  const z = rnd() * 2 - 1, ph = rnd() * 2 * Math.PI, r = Math.sqrt(1 - z * z)
  const w = [r * Math.cos(ph), z, r * Math.sin(ph)]
  const rough = 0.04 + rnd() * 0.96
  const got = R.envSpecEval(w, rough), want = evalModel(P, toEnv(w), R.envMipOf(rough))
  for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(got[k] - want[k]))
  for (let k = 0; k < 3; k++) assert.ok(got[k] >= 0 && got[k] <= 6, '夹在 0–6')
}
assert.ok(worst < 1e-9, `envSpecEval 和拟合模型一致（最大差 ${worst}）`)

// uniform 打包
const u = R.envSpecUniforms()
assert.deepEqual(u.envSkyH0, [...F.skyH[0], F.ps]); assert.deepEqual(u.envSkyH1, [...F.skyH[1], F.pg])
assert.ok(Math.abs(u.envGndH0[3] - C) < 1e-12 && Math.abs(u.envGndH1[3] - S) < 1e-12, '环境角 cos / sin 放在 envGndH0.w / envGndH1.w')
for (let i = 0; i < 7; i++) assert.deepEqual(u['envMip' + i], F.mips[i])
for (let i = 0; i < R.ENV_SG_MAX; i++) {
  const l = F.lobes[i]
  if (!l) { assert.deepEqual(u['envSgC' + i], [0, 0, 0, 0], `第 ${i} 个亮区空着`); continue }
  assert.equal(u['envSgA' + i][3], l.lam)
  assert.deepEqual(u['envSgA' + i].slice(0, 3), R.envDirToWorld(l.yaw, l.el))
}
const all = R.lookUniforms(R.LOOK_DAY)
for (const k of Object.keys(u)) assert.deepEqual(all[k], u[k], `lookUniforms 带上 ${k}`)
console.log(`render-envspec：环境高光拟合模型 / shader 镜像一致（最大差 ${worst.toExponential(1)}）、原版选级、坐标换算、uniform 打包 全部通过`)
