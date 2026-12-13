// 爬塔对拍辅助：原版快照按 tools/parity/tower-pin.json（独立于合同模式的 maker-pin.json），解到 .cache/maker-<提交号>；
// runTowerLua(code) 在 stubs.lua + stubs-tower.lua 之后跑一段 Lua（可以 require Game.Tower 等），最后一行 print(json(...))。
// norm(v)：Lua 的空表编码成 {}，TS 那边是 []；比之前两边都把空数组 / 空对象统一成 {}。
import { spawnSync, execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { MAKER_LIVE } from '../parity/run-lua.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const parity = resolve(here, '../parity')
export const TOWER_PIN = JSON.parse(readFileSync(join(parity, 'tower-pin.json'), 'utf8')).commit

function pinned() {
  const dir = resolve(here, '../../.cache/maker-' + TOWER_PIN)
  if (!existsSync(join(dir, 'scripts/Data/TowerTune.lua')) || !existsSync(join(dir, 'scripts/main.lua'))) {
    mkdirSync(dir, { recursive: true })
    execSync(`git -C ${JSON.stringify(MAKER_LIVE)} archive ${TOWER_PIN} scripts assets | tar -x -C ${JSON.stringify(dir)}`)
  }
  return dir
}
/** 爬塔对拍用的原版目录（环境变量 TOWER_MAKER_DIR 可指定别的，比如原版当前工作区） */
export const TOWER_MAKER = process.env.TOWER_MAKER_DIR ? resolve(process.env.TOWER_MAKER_DIR) : pinned()

/** @param {string} code */
export function runTowerLua(code, { stubs = true } = {}) {
  const prelude = `package.path = ${JSON.stringify(TOWER_MAKER + '/scripts/?.lua;' + parity + '/?.lua;')} .. package.path\n` +
    `require('stubs')\n` + (stubs ? `require('stubs-tower')\n` : '')
  const r = spawnSync('lua', ['-'], { input: prelude + code, encoding: 'utf8', maxBuffer: 256 << 20 })
  if (r.status !== 0) throw new Error('lua 失败：' + r.stderr + '\n' + r.stdout.slice(-2000))
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

/** 空数组 / 空对象统一成 {}（Lua json 分不出），undefined 字段去掉 */
export function norm(v) {
  if (Array.isArray(v)) return v.length === 0 ? {} : v.map(norm)
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).filter(k => v[k] !== undefined && v[k] !== null)
    if (keys.length === 0) return {}
    const o = {}
    for (const k of keys) o[k] = norm(v[k])
    return o
  }
  return v
}
