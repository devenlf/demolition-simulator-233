// 合同蓝图（buildings.ts / train-yard.ts）和原版 Buildings.lua / TrainYard.lua 对拍：
//   第一、二章 20 单街道合同用的 20 个 syn_* 城市包蓝图 + 早期 8 个程序蓝图 + 新手训练场，逐个比
//   名字 / 尺寸 / 原点 / 材质键 / 每种材质的格子数 / 全部 set 调用序列的哈希；保留建筑（extras）同样逐个比；
//   装饰邻楼、炸药标记、倒向区域、倾倒参数、保险柜位置
import assert from 'node:assert/strict'
import { loadVoxel } from './_voxel.mjs'
import { runLua } from '../parity/run-lua.mjs'

const M = await loadVoxel(['assets/scripts/game/buildings', 'assets/scripts/game/train-yard'])
const { getBuilding, hasBuilding, CONFIG } = M

const h32 = (h, v) => (Math.imul(h, 31) + v) >>> 0
const strHash = s => { let h = 0; for (const b of Buffer.from(String(s), 'utf8')) h = h32(h, b); return h }

function wallStats(def) {
  const out = {
    name: def.name, label: def.label, nx: def.nx, ny: def.ny, nz: def.nz, origin: [def.origin.x, def.origin.y, def.origin.z],
    material: def.material, innerMat: def.innerMat, jitter: def.jitter, seed: def.seed, contract: def.contract, protected: def.protected,
    patterns: def.patterns, hasBuild: !!def.build, hasSkin: !!def.skin, skinName: def.skin ? def.skin.name : undefined,
  }
  if (def.build) {
    const N = def.nx * def.ny * def.nz
    const grid = new Array(N).fill(false)
    let calls = 0, h = 0
    def.build((x, y, z, m) => {
      calls++
      h = h32(h, x + def.nx * (y + def.ny * z) + 7)
      h = h32(h, strHash(m === false || m == null ? 'false' : m))
      if (x >= 0 && y >= 0 && z >= 0 && x < def.nx && y < def.ny && z < def.nz) grid[x + def.nx * (y + def.ny * z)] = m || false
    })
    const counts = {}
    let total = 0
    for (const m of grid) if (m) { counts[m] = (counts[m] || 0) + 1; total++ }
    Object.assign(out, { calls, hash: h, counts, total })
  }
  return out
}

function bpStats(bp) {
  return {
    main: wallStats(bp),
    extras: (bp.extras || []).map(wallStats),
    decor: bp.decor, charges: bp.charges, topple: bp.topple, zone: bp.zone, safes: bp.safes,
  }
}

const ids = [...CONFIG.ContractOrder.slice(0, 20).map(id => CONFIG.Contracts[id].building),
  'shack', 'oldhouse', 'shop', 'tube', 'factory', 'mall', 'chimney', 'tower', 'train_yard']
for (const id of ids) assert.ok(hasBuilding(id), '有蓝图 ' + id)
assert.ok(!hasBuilding('nope'))

const t0 = performance.now()
const ts = ids.map(id => bpStats(getBuilding(id)))
const tsMs = performance.now() - t0

const lua = runLua(`
require('stubs-levels')
local Buildings = require('Game.Buildings')
require('Game.TrainYard')
local function h32(h, v) return (h * 31 + v) & 0xffffffff end
local function strHash(s) local h = 0 for i = 1, #s do h = h32(h, s:byte(i)) end return h end
local function wallStats(def)
  local o = { name = def.name, label = def.label, nx = def.nx, ny = def.ny, nz = def.nz, origin = { def.origin.x, def.origin.y, def.origin.z },
    material = def.material, innerMat = def.innerMat, jitter = def.jitter, seed = def.seed, contract = def.contract, protected = def.protected,
    patterns = def.patterns, hasBuild = def.build ~= nil, hasSkin = def.skin ~= nil, skinName = def.skin and def.skin.name or nil }
  if def.build then
    local N = def.nx * def.ny * def.nz
    local grid = {}
    local calls, h = 0, 0
    def.build(function(x, y, z, m)
      calls = calls + 1
      h = h32(h, x + def.nx * (y + def.ny * z) + 7)
      h = h32(h, strHash(m and m or 'false'))
      if x >= 0 and y >= 0 and z >= 0 and x < def.nx and y < def.ny and z < def.nz then grid[x + def.nx * (y + def.ny * z)] = m or false end
    end)
    local counts, total = {}, 0
    for i = 0, N - 1 do local m = grid[i] if m then counts[m] = (counts[m] or 0) + 1; total = total + 1 end end
    o.calls, o.hash, o.counts, o.total = calls, h, counts, total
  end
  return o
end
local out = {}
for _, id in ipairs(${JSON.stringify(ids).replace('[', '{').replace(/]$/, '}')}) do
  local bp = Buildings.Get(id)
  local ex = {}
  for _, e in ipairs(bp.extras or {}) do ex[#ex + 1] = wallStats(e) end
  out[#out + 1] = { main = wallStats(bp), extras = ex, decor = bp.decor, charges = bp.charges, topple = bp.topple, zone = bp.zone, safes = bp.safes }
end
print(json(out))
`)

function same(a, b, path) {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return
  if (Array.isArray(b) && a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).length === 0 && b.length === 0) return
  if (Array.isArray(a) && b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).length === 0 && a.length === 0) return
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) throw new Error(`${path}: 类型不同 ${JSON.stringify(a).slice(0, 300)} / ${JSON.stringify(b).slice(0, 300)}`)
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) same(a[k], b[k], `${path}.${k}`)
    return
  }
  if (a !== b) throw new assert.AssertionError({ message: `${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`, actual: a, expected: b })
}

assert.equal(lua.length, ts.length)
let cells = 0, extras = 0, charges = 0
for (let i = 0; i < ids.length; i++) {
  same(ts[i], lua[i], ids[i])
  cells += ts[i].main.total || 0
  for (const e of ts[i].extras) cells += e.total || 0
  extras += ts[i].extras.length
  charges += (ts[i].charges || []).length
}
const syn = ts.slice(0, 20)
console.log(`buildings 对拍：${ids.length} 个蓝图全部一致（20 单街道合同 syn_* + 8 个程序蓝图 + 训练场；保留建筑 / 附属 ${extras} 栋、炸药标记 ${charges} 个、格子共 ${cells}）`)
console.log(`  20 单 syn_* 主楼格子：${syn.map((s, i) => ids[i] + ' ' + s.main.total).join('、')}`)
console.log(`  TS 出 ${ids.length} 个蓝图（含解码城市包数据、build 一遍）${tsMs.toFixed(0)} ms`)

// 没有这栋 → 两层老宅
assert.equal(getBuilding('nope').name, 'oldhouse')
console.log('buildings ok')
