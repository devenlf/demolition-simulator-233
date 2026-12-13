// 对拍：开箱的规则部分——
//   确定性随机（rng / strHash / seedFor，从原版的局部函数里取出来比）、CountsFor、RollReward、RollGold、GoldCandidates + PickGold（81 单）、
//   开箱计划 BeginContract（第 1–20 单的楼当场摆：每栋几个箱子、金色箱放哪栋、FindSpots 摆的位置；第 21 单起按楼位定计划、楼激活时摆）
// 原版 Crates.lua 依赖引擎（Props / Mat / Hud …），这里用桩顶上，只跑规则；掷骰 Crates.rand 两边换成同一串固定随机数。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/crates', 'assets/scripts/game/state', 'assets/scripts/game/run', 'assets/scripts/game/config-fn'])
const { Crates, State, Run, CONTRACTS, CONTRACT_ORDER, rng, strHash, seedFor, countsFor, rollReward, rollGold, goldCandidates, pickGold, findSpots, themeFor } = M

/** 原版 Crates 的桩（引擎相关模块），之后 require('Game.Crates') 就能跑规则 */
const LUA_PRELUDE = `
local any = setmetatable({}, { __index = function(t) return t end, __call = function(t) return t end, __newindex = function() end })
local spawned = {}
package.loaded['Game.Synty'] = { K_OUT = 0, K_AIR = 1, K_SHALLOW = 2, K_OPEN = 3, K_PATH = 4, RegisterDecor = function() end,
  LoadDecor = function() return { size = { 1, 1, 1 } } end }
package.loaded['Game.Props'] = { list = {}, TYPES = {}, Remove = function() end,
  Spawn = function(name, x, z, yaw, y) local p = { node = any, alive = true, name = name, x = x, z = z, yaw = yaw, y = y }
    spawned[#spawned + 1] = p; return p end }
package.loaded['Game.Mat'] = any
package.loaded['Game.MeshKit'] = any
package.loaded['Game.Interior'] = { SWC = {}, EmitBox = function() end, ThemeFor = function(modelName)
  if modelName:find('Shop') then return 'shop' end
  if modelName:find('Station') then return 'station' end
  if modelName:find('Office') or modelName:find('CityHall') then return 'office' end
  return 'house' end }
package.loaded['Game.Player'] = any
package.loaded['Game.Hud'] = any
package.loaded['Game.Sfx'] = any
package.loaded['Game.CratePanel'] = any
local Crates = require('Game.Crates')
local function upv(f, name, depth)
  depth = depth or 0
  for i = 1, 60 do
    local n, v = debug.getupvalue(f, i)
    if not n then break end
    if n == name then return v end
    if type(v) == 'function' and depth < 2 then local r = upv(v, name, depth + 1) if r then return r end end
  end
end
local function bytes(t)
  local parts = {}
  for i = 1, #t, 4000 do parts[#parts + 1] = string.char(table.unpack(t, i, math.min(#t, i + 3999))) end
  return table.concat(parts)
end
`

// ---------------------------------------------------------------- 确定性随机
const keys = ['plan', 'w1', 'w2r3', 's17', 's5#n', '训练', 'w1#n', '']
const rngTs = keys.map((k, i) => {
  const s = seedFor(i * 7 + 1, k)
  const r = rng(s)
  return { h: strHash(k), s, r: [r(), r(), r(), r(), r()] }
})
rngTs.push({ neg: [rng(0)(), rng(-5)(), rng(2147483647)(), rng(2147483648)()] })
const rngLua = runLua(LUA_PRELUDE + `
local seedFor = upv(Crates.BeginContract, 'seedFor')
local strHash = upv(seedFor, 'strHash')
local rng = Crates.Rng
local keys = ${toLua(keys)}
local out = {}
for i, k in ipairs(keys) do
  local s = seedFor((i - 1) * 7 + 1, k)
  local r = rng(s)
  out[i] = { h = strHash(k), s = s, r = { r(), r(), r(), r(), r() } }
end
out[#out + 1] = { neg = { rng(0)(), rng(-5)(), rng(2147483647)(), rng(2147483648)() } }
print(json(out))`)
assert.deepStrictEqual(rngTs, rngLua)
// 种子：0–120 单 × 一批楼键（含长键、中文键，乘积超过 2^53 的情况）
const seedKeys = ['plan', 's1', 's1#n', 'w1r2', 'w12r9#n', 'debug:3', '长长的楼键'.repeat(5), 'x'.repeat(200)]
const seedTs = []
for (let no = 0; no <= 120; no++) for (const k of seedKeys) seedTs.push(seedFor(no, k))
const seedLua = runLua(LUA_PRELUDE + `
local seedFor = upv(Crates.BeginContract, 'seedFor')
local out = {}
for no = 0, 120 do for _, k in ipairs(${toLua(seedKeys)}) do out[#out + 1] = seedFor(no, k) end end
print(json(out))`)
assert.deepStrictEqual(seedTs, seedLua)

// ---------------------------------------------------------------- CountsFor / RollReward / RollGold
let seed = 4242
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const SEQ = Array.from({ length: 20000 }, () => rnd())
const countCases = []
for (const vol of [0, 1000, 3000, 5999, 6000, 12000, 23999, 24000, 50000, 200000, 1e6, 5e6])
  for (const theme of ['house', 'shop', 'office'])
    for (const no of [1, 2, 3, 40]) countCases.push([vol, theme, no, 1000 + countCases.length * 13])
const rewardCases = []
for (const t of ['wood', 'toolbox', 'safe', 'gold'])
  for (const cash of [true, false])
    for (let k = 0; k < 60; k++) rewardCases.push([t, { bpay: Math.floor(rnd() * 100000), pay: Math.floor(rnd() * 500000), cash }])
const goldCases = []
for (let no = 0; no <= 81; no += 3) for (let miss = -1; miss <= 3; miss++) goldCases.push([no, miss])

function tsRolls() {
  let k = 0
  const r = () => SEQ[k++ % SEQ.length]
  return {
    counts: countCases.map(([vol, theme, no, s]) => countsFor(vol, theme, no, rng(s))),
    rewards: rewardCases.map(([t, ctx]) => rollReward(t, r, ctx)),
    gold: goldCases.map(([no, miss]) => rollGold(no, miss, r)),
    used: k,
  }
}
const rollsLua = runLua(LUA_PRELUDE + `
local SEQ = ${toLua(SEQ)}
local k = 0
local function r() k = k + 1; return SEQ[(k - 1) % #SEQ + 1] end
local out = { counts = {}, rewards = {}, gold = {} }
for i, c in ipairs(${toLua(countCases)}) do out.counts[i] = { Crates.CountsFor(c[1], c[2], c[3], Crates.Rng(c[4])) } end
for i, c in ipairs(${toLua(rewardCases)}) do out.rewards[i] = Crates.RollReward(c[1], r, c[2]) end
for i, c in ipairs(${toLua(goldCases)}) do out.gold[i] = { Crates.RollGold(c[1], c[2], r) } end
out.used = k
print(json(out))`)
const rollsTs = JSON.parse(JSON.stringify(tsRolls()))
close(rollsTs, rollsLua, 'rolls')

// ---------------------------------------------------------------- GoldCandidates + PickGold（81 单 × 拥有情况）
const ownSets = [[], ['excavator', 'cutter'], ['ad_pulse', 'ball', 'vac_pro', 'longarm'], ['ad_rocket', 'ad_plasma']]
const picks = [0, 0.05, 0.2, 0.39, 0.4, 0.41, 0.6, 0.8, 0.999999]
function tsGold() {
  const out = []
  for (const id of [...CONTRACT_ORDER, 'training']) {
    for (const own of ownSets) {
      Run.reset(CONTRACTS[id])
      for (const t of own) State.owned[t] = true
      const c = goldCandidates()
      out.push({ c, p: picks.map(v => pickGold(c, () => v) ?? '') })
    }
  }
  return out
}
const goldLua = runLua(LUA_PRELUDE + `
local C = require('Game.Config'); local R = require('Game.Run'); local S = require('Game.State')
local ids = {} for _, id in ipairs(C.ContractOrder) do ids[#ids + 1] = id end ids[#ids + 1] = 'training'
local out = {}
for _, id in ipairs(ids) do
  for _, own in ipairs(${toLua(ownSets)}) do
    R.Reset(C.Contracts[id])
    for _, t in ipairs(own) do S.owned[t] = true end
    local c = Crates.GoldCandidates()
    local p = {}
    for i, v in ipairs(${toLua(picks)}) do p[i] = Crates.PickGold(c, function() return v end) or '' end
    out[#out + 1] = { c = c, p = p }
  end
end
print(json(out))`)
goldLua.forEach(o => { if (!Array.isArray(o.c)) o.c = [] })
close(tsGold(), goldLua, 'gold')

// ---------------------------------------------------------------- 假楼：给 FindSpots / BeginContract 用
/**
 * 造一栋格子楼（0 基）：外墙一圈、每 floorH 格一层楼板、屋顶；有 kinds 时：楼里的空气 K_AIR、外面 K_OUT、门洞 K_OPEN、楼梯 K_PATH。
 * 返回 { nx, ny, nz, cellb: number[], kinds?: number[] }
 */
function makeBuilding(nx, ny, nz, floorH, withKinds, seedB) {
  let s = seedB
  const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
  const cellb = new Array(nx * ny * nz).fill(0)
  const kinds = withKinds ? new Array(nx * ny * nz).fill(0) : null
  const idx = (x, y, z) => x + nx * (y + ny * z)
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const edge = x === 0 || z === 0 || x === nx - 1 || z === nz - 1
    const slab = y % floorH === 0 || y === ny - 1
    const inner = x > 0 && z > 0 && x < nx - 1 && z < nz - 1
    let solidC = slab ? inner || edge : edge
    // 内墙 + 随机家具块
    if (!slab && x === Math.floor(nx / 2) && z % 7 !== 3) solidC = true
    if (!slab && inner && r() < 0.01) solidC = true
    // 门洞
    if (edge && z === 0 && x >= 4 && x <= 6 && y % floorH >= 1 && y % floorH <= 8) solidC = false
    cellb[idx(x, y, z)] = solidC ? 4 + Math.floor(r() * 6) : Math.floor(r() * 4)
    if (kinds) {
      let k = inner ? 1 : 0
      if (edge && z === 0 && x >= 3 && x <= 7) k = 3
      if (inner && x >= nx - 4 && z >= nz - 4) k = 4
      kinds[idx(x, y, z)] = k
    }
  }
  return { nx, ny, nz, cellb, kinds }
}

const B1 = makeBuilding(36, 40, 28, 12, false, 11) // 没有房间数据（老式蓝图）
const B2 = makeBuilding(30, 26, 24, 12, true, 22) // 有房间数据
const B3 = makeBuilding(44, 14, 40, 13, true, 33) // 平房片区（分 region）
const B4 = makeBuilding(12, 10, 12, 13, false, 44) // 很小的附楼

function tsGrid(b, extra = {}) {
  return {
    nx: b.nx, ny: b.ny, nz: b.nz, cell: 0.25, ox: extra.ox ?? 0, oy: extra.oy ?? 0, oz: extra.oz ?? 0,
    solidAt: i => b.cellb[i] >= 4, kindAt: b.kinds ? i => b.kinds[i] : undefined, served: extra.served,
  }
}

// 第 1–20 单：几组场地（主楼 + 附楼 + 保留建筑 + 分 region 的片区）
const sites = [
  { id: 'shack', miss: 0, walls: [{ b: B4, label: 'SM_Bld_House_01', total: 900 }] },
  { id: 'shop', miss: 1, walls: [{ b: B1, label: 'SM_Bld_Shop_01', total: 20000, vol: 1 }, { b: B4, label: 'x', total: 800, protected: true }],
    safeSpots: [[8, 6], [20, 9]] },
  { id: 'oldhouse', miss: 0, walls: [{ b: B2, label: 'SM_Bld_Apartment', total: 14000, hasStairs: true, served: [0, 12, 24] }] },
  { id: 'mall', miss: 2, walls: [{ b: B1, label: 'SM_Bld_Office_02', total: 30000, vol: 1, hasStairs: true }, { b: B4, total: 700, label: 'SM_Station' }],
    debugGold: 'excavator' },
  { id: 'row', miss: 0, walls: [{ b: B3, label: 'row', total: 18000, regions: [{ name: 'SM_Bld_House', x0: 1, x1: 14 }, { name: 'SM_Bld_Shop_03', x0: 15, x1: 29, z0: 2, z1: 30 }, { name: 'h', x0: 30, x1: 42 }] }] },
  { id: 'block2', miss: 3, walls: [{ b: B2, label: 'SM_Bld_CityHall', total: 50000, vol: 2, hasStairs: true }, { b: B4, total: 100, district: true }] },
  { id: 'tower', miss: 0, walls: [{ b: B1, label: 'SM_Bld_Office', total: 40000, ox: 10, oy: 0, oz: -3 }], debugGold: false },
]
// 第 21 单起：楼位
const slotSites = [
  { id: 'lv21', miss: 0, slots: [{ id: 1, def: { main: true }, origin: { y: 0 }, cells: 30000, model: 'SM_Bld_Office_01' }, { id: 2, def: {}, origin: { y: 0 }, cells: 9000 },
    { id: 3, def: { keep: true }, origin: { y: 0 }, cells: 5000 }, { id: 4, def: { contract: false }, origin: { y: 0 }, cells: 5000 },
    { id: 5, def: {}, origin: { y: 6 }, cells: 2000 }], activate: [[1, B2, true], [2, B1, false], [3, B4, false]] },
  { id: 'lv64', miss: 1, slots: [{ id: 7, def: {}, origin: { y: 0 }, cells: 12000, vol: 2, model: 'SM_Station_x' }, { id: 9, def: {}, origin: { y: 0.005 }, cells: 12000, vol: 2 }],
    activate: [[9, B1, true], [7, B2, false]] },
]

function tsPlans() {
  let k = 0
  Crates.rand = () => SEQ[k++ % SEQ.length]
  const spawned = []
  Crates.ui.spawn = c => { spawned.push(c); return true }
  const out = []
  for (const s of sites) {
    Crates._resetForTest()
    Crates.rand = () => SEQ[k++ % SEQ.length]
    Crates.debugGold = s.debugGold
    spawned.length = 0
    Run.reset(CONTRACTS[s.id])
    State.crates.miss = s.miss
    const walls = s.walls.map(w => ({
      protected: w.protected, district: w.district, total: w.total, vol: w.vol, nz: w.b.nz, label: w.label, hasStairs: w.hasStairs,
      skin: w.regions || w.served ? { regions: w.regions, served: w.served } : undefined,
      grid: tsGrid(w.b, w),
    }))
    Crates.beginContract(CONTRACTS[s.id], { walls, cash: true, safeSpots: s.safeSpots })
    out.push({ plan: Crates.plan(), crates: spawned.map(c => [c.key, c.type, c.spot.x, c.spot.y, c.spot.z, c.spot.yaw, c.tool ?? '']), k })
  }
  for (const s of slotSites) {
    Crates._resetForTest()
    Crates.rand = () => SEQ[k++ % SEQ.length]
    spawned.length = 0
    Run.reset(CONTRACTS[s.id])
    State.crates.miss = s.miss
    Crates.beginContract(CONTRACTS[s.id], { slots: s.slots, cash: false })
    for (const [sid, b, stairs] of s.activate) Crates.onSlotActive(sid, tsGrid(b, { ox: sid, oy: 0, oz: -sid }), stairs)
    out.push({ plan: Crates.plan(), crates: spawned.map(c => [c.key, c.type, c.spot.x, c.spot.y, c.spot.z, c.spot.yaw, c.tool ?? '']), k })
  }
  return out
}

const plansLua = runLua(LUA_PRELUDE + `
local C = require('Game.Config'); local R = require('Game.Run'); local S = require('Game.State')
local SEQ = ${toLua(SEQ)}
local k = 0
Crates.rand = function() k = k + 1; return SEQ[(k - 1) % #SEQ + 1] end
local B = { B1 = ${toLua(B1)}, B2 = ${toLua(B2)}, B3 = ${toLua(B3)}, B4 = ${toLua(B4)} }
for _, b in pairs(B) do b.cellS = bytes(b.cellb); if b.kinds then b.kindS = bytes(b.kinds) end end
local function wallOf(b, w)
  return { nx = b.nx, ny = b.ny, nz = b.nz, cell = 0.25, ox = w.ox or 0, oy = w.oy or 0, oz = w.oz or 0, cellb = b.cellS, kinds = b.kindS,
    total = w.total, vol = w.vol, label = w.label, protected = w.protected, district = w.district, hasStairs = w.hasStairs,
    skin = (w.regions or w.served) and { regions = w.regions, served = w.served } or nil }
end
local names = ${toLua(Object.fromEntries([[B1, 'B1'], [B2, 'B2'], [B3, 'B3'], [B4, 'B4']].map(([b, n]) => [n, n])))}
local out = {}
local Props = package.loaded['Game.Props']
local function crates()
  local o = {}
  for i, c in ipairs(Crates.List()) do
    local p = c.prop
    o[i] = { c.key, c.type, p.x, p.y, p.z, p.yaw, c.tool or '' }
  end
  return o
end
local sites = ${toLua(sites.map(s => ({ ...s, walls: s.walls.map(w => ({ ...w, b: [B1, B2, B3, B4].indexOf(w.b) + 1 })) })))}
for _, s in ipairs(sites) do
  Crates.EndContract()
  Crates.debugGold = s.debugGold
  R.Reset(C.Contracts[s.id])
  S.crates.miss = s.miss
  local walls = {}
  for i, w in ipairs(s.walls) do walls[i] = wallOf(B['B' .. w.b], w) end
  Crates.BeginContract(C.Contracts[s.id], { walls = walls, cash = true, safeSpots = s.safeSpots })
  out[#out + 1] = { plan = Crates.Plan(), crates = crates(), k = k }
end
Crates.debugGold = nil
local slotSites = ${toLua(slotSites.map(s => ({ ...s, activate: s.activate.map(([sid, b, st]) => [sid, [B1, B2, B3, B4].indexOf(b) + 1, st]) })))}
for _, s in ipairs(slotSites) do
  Crates.EndContract()
  R.Reset(C.Contracts[s.id])
  S.crates.miss = s.miss
  Crates.BeginContract(C.Contracts[s.id], { slots = s.slots, cash = false })
  for _, a in ipairs(s.activate) do
    local b = B['B' .. a[2]]
    local w = wallOf(b, { ox = a[1], oy = 0, oz = -a[1], total = 1 })
    w.hasStairs = a[3]
    Crates.OnSlotActive({ id = a[1] }, w)
  end
  out[#out + 1] = { plan = Crates.Plan(), crates = crates(), k = k }
end
print(json(out))`)

const plansTs = JSON.parse(JSON.stringify(tsPlans()))
assert.equal(plansTs.length, plansLua.length)
let nCrates = 0, nGold = 0
for (let i = 0; i < plansTs.length; i++) {
  const a = plansTs[i], b = plansLua[i]
  if (!Array.isArray(b.crates)) b.crates = []
  if (!Array.isArray(b.plan.order)) b.plan.order = []
  // 原版 2bf27d7 的计划多了爬塔用的 tower / noGold / luckLv（合同里恒为 false / false / 0，233 合同版不带；爬塔另行移植）
  assert.ok(b.plan.tower === false && b.plan.noGold === false && b.plan.luckLv === 0, `计划 #${i} 爬塔字段在合同里应是中性值`)
  delete b.plan.tower; delete b.plan.noGold; delete b.plan.luckLv
  // 原版的 plan 里 counted / safeSpots 是附带的；TS 的 safeSpots 一样带着
  close(a.plan, b.plan, `计划 #${i}`)
  close(a.crates, b.crates, `摆放 #${i}`)
  assert.equal(a.k, b.k, `掷骰次数 #${i}`)
  nCrates += a.crates.length
  nGold += a.crates.filter(c => c[1] === 'gold').length
}
assert.ok(nCrates > 40 && nGold >= 2, `摆了 ${nCrates} 个箱子、${nGold} 个金色箱`)

// FindSpots 单独：region 越界 / 指定格子 / 楼梯层
const spotTs = findSpots(tsGrid(B2, { served: [12] }), rng(5), [{ type: 'gold', policy: 'upper' }, { type: 'safe', policy: 'any', fixed: [3, 3] },
  { type: 'toolbox', policy: 'core' }, { type: 'wood', policy: 'any' }], { region: { x0: 2, x1: 20, z0: 1 } })
const spotBad = findSpots(tsGrid(B2), rng(5), [{ type: 'wood', policy: 'any' }], { region: { x0: 40, x1: 50 } })
const spotLua = runLua(LUA_PRELUDE + `
local b = ${toLua(B2)}
local w = { nx = b.nx, ny = b.ny, nz = b.nz, cell = 0.25, ox = 0, oy = 0, oz = 0, cellb = bytes(b.cellb), kinds = bytes(b.kinds), skin = { served = { 12 } } }
local a = Crates.FindSpots(w, Crates.Rng(5), { { type = 'gold', policy = 'upper' }, { type = 'safe', policy = 'any', fixed = { 3, 3 } },
  { type = 'toolbox', policy = 'core' }, { type = 'wood', policy = 'any' } }, { region = { x0 = 2, x1 = 20, z0 = 1 } })
w.skin = nil
local bad = Crates.FindSpots(w, Crates.Rng(5), { { type = 'wood', policy = 'any' } }, { region = { x0 = 40, x1 = 50 } })
print(json({ a = a, bad = bad }))`)
close(spotTs, spotLua.a, 'findSpots')
close(spotBad, spotLua.bad, 'findSpots 越界')
assert.equal(themeFor('SM_Bld_Station_02'), 'station')
console.log(`crates ok：随机 / CountsFor ${countCases.length} / RollReward ${rewardCases.length} / RollGold ${goldCases.length} / 金色箱候选 ${81 * ownSets.length} 组一致；` +
  `开箱计划 ${plansTs.length} 个场地、摆 ${nCrates} 个箱子（金色 ${nGold}）位置逐个一致`)
