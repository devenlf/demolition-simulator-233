// 对拍辅助：用本机 lua 解释器跑原版 Lua（原版快照的 scripts 在 package.path 里，引擎类型用 stubs.lua 顶上），
// 脚本最后 print 一行 JSON（用 stubs.lua 里的 json(v)），这里解析返回。
import { spawnSync, execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'

const here = dirname(fileURLToPath(import.meta.url))
/** 原版工程（git 仓库，只读） */
export const MAKER_LIVE = resolve(here, '../../../TapTap/maker工程')
/**
 * 对拍用的原版快照：钉在移植基线（tools/parity/maker-pin.json 的 commit，= game/data/source.ts 的导出版本），
 * 用 git archive 解到 .cache/maker-<commit>（只读原版仓库，不碰它的工作区）。原版在别的会话里继续改，不影响对拍；
 * 同步原版新改动时：重新导出数据、改 pin、补移植、再跑测试。
 * 环境变量 MAKER_DIR 可指定别的目录（比如直接对拍原版当前工作区：MAKER_DIR=../TapTap/maker工程）。
 */
export const MAKER_PIN = JSON.parse(readFileSync(join(here, 'maker-pin.json'), 'utf8')).commit
function pinned() {
  const dir = resolve(here, '../../.cache/maker-' + MAKER_PIN)
  if (!existsSync(join(dir, 'scripts/main.lua'))) {
    mkdirSync(dir, { recursive: true })
    execSync(`git -C ${JSON.stringify(MAKER_LIVE)} archive ${MAKER_PIN} scripts assets | tar -x -C ${JSON.stringify(dir)}`)
  }
  return dir
}
export const MAKER = process.env.MAKER_DIR ? resolve(process.env.MAKER_DIR) : pinned()

/** @param {string} code Lua 代码（可以 require 原版模块；用 json(x) 编码结果并 print） */
export function runLua(code) {
  const prelude = `package.path = ${JSON.stringify(MAKER + '/scripts/?.lua;' + here + '/?.lua;')} .. package.path\nrequire('stubs')\n`
  const r = spawnSync('lua', ['-'], { input: prelude + code, encoding: 'utf8', maxBuffer: 256 << 20 })
  if (r.status !== 0) throw new Error('lua 失败：' + r.stderr)
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}
