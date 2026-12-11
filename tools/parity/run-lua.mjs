// 对拍辅助：用本机 lua 解释器跑原版 Lua（../TapTap/maker工程/scripts 在 package.path 里，引擎类型用 stubs.lua 顶上），
// 脚本最后 print 一行 JSON（用 stubs.lua 里的 json(v)），这里解析返回。
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
export const MAKER = resolve(here, '../../../TapTap/maker工程')

/** @param {string} code Lua 代码（可以 require 原版模块；用 json(x) 编码结果并 print） */
export function runLua(code) {
  const prelude = `package.path = ${JSON.stringify(MAKER + '/scripts/?.lua;' + here + '/?.lua;')} .. package.path\nrequire('stubs')\n`
  const r = spawnSync('lua', ['-'], { input: prelude + code, encoding: 'utf8', maxBuffer: 256 << 20 })
  if (r.status !== 0) throw new Error('lua 失败：' + r.stderr)
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}
