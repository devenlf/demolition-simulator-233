// 格子墙测试（synty / wall / collapse / debris）共用的辅助：
//   loadVoxel()   打包 game/synty、wall、collapse、debris…，并把城市包数据的读取接到 assets/resources/synty/*.bin
//   LUA_PRE       Lua 侧前置代码（设 MAKER、装 voxel-stubs.lua 的桩）
//   lcg(seed)     和 voxel-stubs.lua 里 lcg() 同公式的确定性随机数
//   near(a, b)    浮点近似相等
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { load } from './_bundle.mjs'
import { MAKER } from '../parity/run-lua.mjs'

export const LUA_PRE = `MAKER = ${JSON.stringify(MAKER)}\nrequire('voxel-stubs')\n`

export async function loadVoxel(extra = []) {
  const M = await load(['assets/scripts/game/data/config', 'assets/scripts/game/synty', 'assets/scripts/game/geom', 'assets/scripts/game/mat', ...extra])
  M.setLoader((dir, name) => {
    const f = `assets/resources/synty/${dir}/${name}.bin`
    return existsSync(f) ? new Uint8Array(readFileSync(f)) : null
  })
  return M
}

/** 与 voxel-stubs.lua 的 lcg 同公式：s = (s × 1103515245 + 12345) mod 2^31；random() = s / 2^31 */
export function lcg(seed) {
  let s = seed % 2147483648
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff
    return s / 2147483648
  }
}

export function near(a, b, tol = 1e-9, msg = '') {
  const d = Math.abs(a - b)
  const scale = Math.max(1, Math.abs(a), Math.abs(b))
  assert.ok(d <= tol * scale, `${msg} ${a} ≠ ${b}（差 ${d}）`)
}

/** 计时：返回毫秒 */
export function ms(fn) {
  const t0 = performance.now()
  fn()
  return performance.now() - t0
}
