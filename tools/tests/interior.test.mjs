// 室内道具摆放（interior.ts）对拍原版 Interior.lua（4b7df89 重写版：密度翻倍、成套摆、每摆一件复核走得通、0.5 米格子楼）：
//   同一栋楼（完好时的格子）上 Furnish 摆出来的每件家具（名字、位置、朝向、缩放、高度、占地）和挡人碰撞盒逐件比；
//   覆盖住宅 / 商店 / 车站 / 办公 / 仓库五种楼型、转向镜像换色的变体、片区（几栋拼一块地，按栋换楼型）、
//   程序生成的楼（0.25 米格的板楼、0.5 米格的塔楼和大跨车间）、小卖部保险柜位置留空（opts.avoid）；
//   大地块主楼激活时摆（FurnishSlot：只摆一次、哪些不摆）；分帧版（生成器）和一口气摆的结果一样；另比家具模型（包围盒、碎片三角形数）
import assert from 'node:assert/strict'
import { loadVoxel } from './_voxel.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, arr, propFields } from './_levels.mjs'

const M = await loadVoxel(['assets/scripts/game/interior', 'assets/scripts/game/synty', 'assets/scripts/game/props', 'assets/scripts/game/decor',
  'assets/scripts/game/gen', 'assets/scripts/game/buildings', 'assets/scripts/game/data/levels'])
const { furnish, furnishSteps, furnishSlot, interiorReset, propsInit, propsClear, propsList, buildModels, decorInfo, genBuild, getBuilding,
  LEVELS, YieldBatch } = M

// 三栋生成的楼：第一块 0.25 米格的板楼类（shell 盖的：有楼板、房间）、第一栋塔楼和第一座大跨车间（都是 0.5 米格）
const gens = []
for (const want of [p => ['podium', 'shaped', 'box', 'clock'].includes(p.gen) && (p.grid ?? 0.25) === 0.25, p => p.gen === 'tower' && !p.on,
  p => p.gen === 'hall']) {
  let hit = null
  for (const lv of LEVELS.list) lv.pieces.forEach((p, i) => { if (!hit && want(p)) hit = { p, seed: lv.no * 100 + i + 1 } })
  assert.ok(hit, '找到 gen 楼')
  gens.push(hit)
}

const CASES = [
  { kind: 'syn', model: 'SM_Bld_House_01' },
  { kind: 'syn', model: 'SM_Bld_House_07' },
  { kind: 'syn', model: 'SM_Bld_Shop_01' },
  { kind: 'syn', model: 'SM_Bld_Apartments_01' },
  { kind: 'syn', model: 'SM_Bld_Station_02' },
  { kind: 'syn', model: 'SM_Bld_OfficeOld_Large_01' },
  { kind: 'syn', model: 'SM_Bld_CityHall_01' },
  { kind: 'var', model: 'SM_Bld_House_07', v: { rot: 90, mirror: true, pal: 3 } },
  { kind: 'var', model: 'SM_Bld_Shop_02', v: { rot: 180, mirror: false, pal: 1 } },
  { kind: 'combo', id: 'syn_row' },
  { kind: 'combo', id: 'syn_compound' },
  { kind: 'combo', id: 'syn_shop', avoid: true },
  { kind: 'gen', g: 0 },
  { kind: 'gen', g: 1 },
  { kind: 'gen', g: 2 },
]
const ORIGIN = [12.5, 0, 3.25]

function dataFor(c) {
  if (c.kind === 'syn') return M.load(c.model)
  if (c.kind === 'var') return M.loadVariant(c.model, c.v)
  if (c.kind === 'combo') return getBuilding(c.id).skin
  return genBuild(gens[c.g].p, gens[c.g].seed).d
}

// ---------------- TS
const boxes = []
propsInit({ addBox: (a, b, c, d, tag, y0, y1) => boxes.push([a, b, c, d, y0, y1]) })
const ts = []
const t0 = performance.now()
for (const c of CASES) {
  const d = dataFor(c)
  const hp = new Float32Array(d.kinds.length)
  for (let i = 0; i < hp.length; i++) hp[i] = d.kinds[i] >= 10 ? 1 : 0
  const wall = { kinds: d.kinds, skin: d, nx: d.nx, ny: d.ny, nz: d.nz, cell: d.cell, hp, ox: ORIGIN[0], oy: ORIGIN[1], oz: ORIGIN[2] }
  propsClear(); interiorReset(); boxes.length = 0
  const n = furnish(wall, d.name, c.avoid ? { avoid: getBuilding(c.id).safes } : undefined)
  ts.push({ name: d.name, n, props: propsList.map(p => { const f = propFields(p); delete f.tag; return f }), boxes: boxes.slice() })
}
const tsMs = performance.now() - t0

// ---------------- Lua
const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local Synty = require('Game.Synty')
local Props = require('Game.Props')
local Interior = require('Game.Interior')
local Buildings = require('Game.Buildings')
local Gen = require('Game.Gen')
local Levels = require('Data.Levels')
local boxes = {}
Props.Init(FakeScene(), function(a, b, c, d, tag, y0, y1) boxes[#boxes + 1] = { a, b, c, d, y0, y1 } end, function() end)
local gens = { ${gens.map(g => `{ p = Levels.byNo[${Math.floor(g.seed / 100)}].pieces[${g.seed % 100}], seed = ${g.seed} }`).join(', ')} }
local cases = ${luaTable(CASES)}
local out = {}
for _, c in ipairs(cases) do
  local d
  if c.kind == 'syn' then d = Synty.Load(c.model)
  elseif c.kind == 'var' then d = Synty.LoadVariant(c.model, c.v)
  elseif c.kind == 'combo' then d = Buildings.Get(c.id).skin
  else local g = gens[c.g + 1]; d = Gen.Build(g.p, g.seed) end
  local hp = {}
  for i = 1, #d.kinds do hp[i] = string.byte(d.kinds, i) >= 10 and 1 or 0 end
  local wall = { kinds = d.kinds, skin = d, nx = d.nx, ny = d.ny, nz = d.nz, cell = d.cell, hp = hp, ox = ${ORIGIN[0]}, oy = ${ORIGIN[1]}, oz = ${ORIGIN[2]} }
  Props.Clear(); Interior.Reset(); boxes = {}
  local n = Interior.Furnish(wall, d.name, c.avoid and { avoid = Buildings.Get(c.id).safes } or nil)
  local l = {}
  for _, p in ipairs(Props.list) do l[#l + 1] = { name = p.name, x = p.x, z = p.z, yaw = p.yaw, scale = p.scale, y = p.y, hp = p.hp,
    minx = p.minx, miny = p.miny, minz = p.minz, maxx = p.maxx, maxy = p.maxy, maxz = p.maxz } end
  out[#out + 1] = { name = d.name, n = n, props = l, boxes = boxes }
end
-- 家具模型
local furn = {}
for id in pairs(Interior.FURN) do
  local d = Synty.LoadDecor('Furn_' .. id)
  local tc = {}
  for i, p in ipairs(d.pieces) do tc[i] = p.triCount end
  furn[id] = { min = d.min, size = d.size, color = d.color, tc = tc, nv = d.nv, ntri = #d.tri // 3, h = Props.TYPES['Furn_' .. id].h }
end
print(json({ out = out, furn = furn }))
`)

let total = 0
CASES.forEach((c, i) => {
  const a = ts[i], b = lua.out[i]
  assert.equal(a.name, b.name)
  assert.equal(a.n, b.n, `${a.name} 件数`)
  // 位置 / 朝向含三角函数（cos/sin 在 V8 和 C 库里个别输入可能差最后一位），按 1e-9 相对误差比
  same(a.props, arr(b.props), `${a.name} 家具`, 1e-9)
  same(a.boxes, arr(b.boxes), `${a.name} 碰撞盒`, 1e-9)
  total += a.n
})
console.log(`interior 对拍：${CASES.length} 栋楼摆放一致（共 ${total} 件：${ts.map(t => t.name.replace(/^gen:([a-z]+).*/, 'gen:$1') + ' ' + t.n).join('、')}）`)

// ---------------- 分帧版（大地块按栋激活时在后台摆）：攒够一批让出一次，摆出来的和一口气摆的一样
function wallOf(d) {
  const hp = new Float32Array(d.kinds.length)
  for (let k = 0; k < hp.length; k++) hp[k] = d.kinds[k] >= 10 ? 1 : 0
  return { kinds: d.kinds, skin: d, nx: d.nx, ny: d.ny, nz: d.nz, cell: d.cell, hp, ox: ORIGIN[0], oy: ORIGIN[1], oz: ORIGIN[2] }
}
const propsNow = () => propsList.map(p => { const f = propFields(p); delete f.tag; return f })
{
  const i = CASES.findIndex(c => c.kind === 'syn' && c.model === 'SM_Bld_OfficeOld_Large_01')
  const d = dataFor(CASES[i])
  propsClear(); interiorReset(); boxes.length = 0
  const g = furnishSteps(wallOf(d), d.name, null, new YieldBatch())
  let steps = 0, r = g.next()
  while (!r.done) { steps++; r = g.next() }
  assert.ok(steps > 10, `分帧版应让出多次（${steps}）`)
  assert.equal(r.value, ts[i].n)
  same(propsNow(), ts[i].props, '分帧版家具', 0)
  console.log(`  分帧版：${d.name} 让出 ${steps} 次，摆的 ${r.value} 件和一口气摆的一样`)
}

// ---------------- 大地块主楼激活时摆（≈ Interior.FurnishSlot）：只摆合同主楼、只摆一次、整栋最多 48 件；
//                  架在别的楼上的、保留的、不算合同的、非主楼、冷却塔这类没屋子的生成楼不摆
{
  const tower = genBuild(gens[1].p, gens[1].seed).d
  const SLOTS = [
    { id: 3, key: 'k3', def: { main: true }, origin: { y: 0 } },
    { id: 3, key: 'k3', def: { main: true }, origin: { y: 0 } },          // 同一栋再激活（冻结后复原）：不重摆
    { id: 4, key: 'k4', def: { main: true, keep: true }, origin: { y: 0 } },
    { id: 5, key: 'k5', def: { main: true, contract: false }, origin: { y: 0 } },
    { id: 6, key: 'k6', def: { main: true }, origin: { y: 12 } },
    { id: 7, key: 'k7', def: {}, origin: { y: 0 } },
    { id: 8, key: 'k8', def: { main: true }, origin: { y: 0 }, cooling: true },
  ]
  propsClear(); interiorReset()
  const tsN = SLOTS.map(s => {
    const w = wallOf(tower)
    if (s.cooling) w.skin = { ...tower, name: 'gen:cooling,5801' }
    return furnishSlot(s, w)
  })
  const tsProps = propsNow()
  const luaS = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local Props = require('Game.Props')
local Interior = require('Game.Interior')
local Gen = require('Game.Gen')
local Levels = require('Data.Levels')
Props.Init(FakeScene(), function() end, function() end)
local d = Gen.Build(Levels.byNo[${Math.floor(gens[1].seed / 100)}].pieces[${gens[1].seed % 100}], ${gens[1].seed})
local slots = ${luaTable(SLOTS)}
Props.Clear(); Interior.Reset()
local ns = {}
for i, s in ipairs(slots) do
  local hp = {}
  for k = 1, #d.kinds do hp[k] = string.byte(d.kinds, k) >= 10 and 1 or 0 end
  local skin = d
  if s.cooling then skin = setmetatable({ name = 'gen:cooling,5801' }, { __index = d }) end
  local w = { kinds = d.kinds, skin = skin, nx = d.nx, ny = d.ny, nz = d.nz, cell = d.cell, hp = hp, ox = ${ORIGIN[0]}, oy = ${ORIGIN[1]}, oz = ${ORIGIN[2]} }
  ns[i] = Interior.FurnishSlot(s, w)
end
local l = {}
for _, p in ipairs(Props.list) do l[#l + 1] = { name = p.name, x = p.x, z = p.z, yaw = p.yaw, scale = p.scale, y = p.y, hp = p.hp,
  minx = p.minx, miny = p.miny, minz = p.minz, maxx = p.maxx, maxy = p.maxy, maxz = p.maxz } end
print(json({ ns = ns, props = l }))
`)
  assert.deepEqual(tsN, arr(luaS.ns), 'FurnishSlot 各槽件数')
  assert.ok(tsN[0] > 0 && tsN[0] <= 48 && tsN.slice(1).every(n => n === 0), `只有第一栋摆（${tsN.join(',')}）`)
  same(tsProps, arr(luaS.props), 'FurnishSlot 家具', 1e-9)
  console.log(`  大地块主楼（FurnishSlot）：塔楼摆 ${tsN[0]} 件（封顶 48），再激活 / 保留 / 不算合同 / 架高 / 非主楼 / 冷却塔都不摆，和原版一致`)
}

buildModels()
for (const id of Object.keys(lua.furn)) {
  const d = decorInfo('Furn_' + id), b = lua.furn[id]
  same({ min: d.min, size: d.size, color: d.color, tc: d.pieces.map(p => p.triCount), nv: d.vx.length, ntri: d.tri.length / 3, h: M.PROP_TYPES['Furn_' + id].h },
    b, '家具 ' + id, 1e-12)
}
console.log(`  家具模型 ${Object.keys(lua.furn).length} 种（包围盒、碎片三角形数、顶点数）一致；TS 摆 ${CASES.length} 栋 ${tsMs.toFixed(0)} ms`)
console.log('interior ok')
