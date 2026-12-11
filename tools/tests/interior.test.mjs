// 室内道具摆放（interior.ts）对拍原版 Interior.lua：同一栋楼（完好时的格子）上 Furnish 摆出来的每件家具
//   （名字、位置、朝向、缩放、高度、占地）和挡人碰撞盒逐件比；覆盖住宅 / 商店 / 车站 / 办公四种主题、
//   转向镜像换色的变体、片区（几栋拼一块地，按栋换主题）、程序生成的楼；另比家具模型（包围盒、碎片三角形数）
import assert from 'node:assert/strict'
import { loadVoxel } from './_voxel.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, arr, propFields } from './_levels.mjs'

const M = await loadVoxel(['assets/scripts/game/interior', 'assets/scripts/game/props', 'assets/scripts/game/decor',
  'assets/scripts/game/gen', 'assets/scripts/game/buildings', 'assets/scripts/game/data/levels'])
const { furnish, interiorReset, propsInit, propsClear, propsList, buildModels, decorInfo, genBuild, getBuilding, LEVELS } = M

// 两栋生成的楼：第一块 0.25 米格的板楼类（shell 盖的：有楼板、房间）和第一栋塔楼（0.5 米格；Interior 按 0.25 米算位置，照搬原版）
const gens = []
for (const want of [p => ['podium', 'shaped', 'box', 'clock'].includes(p.gen) && (p.grid ?? 0.25) === 0.25, p => p.gen === 'tower' && !p.on]) {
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
  { kind: 'gen', g: 0 },
  { kind: 'gen', g: 1 },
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
  const wall = { kinds: d.kinds, skin: d, nx: d.nx, ny: d.ny, nz: d.nz, hp, ox: ORIGIN[0], oy: ORIGIN[1], oz: ORIGIN[2] }
  propsClear(); interiorReset(); boxes.length = 0
  const n = furnish(wall, d.name)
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
  local wall = { kinds = d.kinds, skin = d, nx = d.nx, ny = d.ny, nz = d.nz, hp = hp, ox = ${ORIGIN[0]}, oy = ${ORIGIN[1]}, oz = ${ORIGIN[2]} }
  Props.Clear(); Interior.Reset(); boxes = {}
  local n = Interior.Furnish(wall, d.name)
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

buildModels()
for (const id of Object.keys(lua.furn)) {
  const d = decorInfo('Furn_' + id), b = lua.furn[id]
  same({ min: d.min, size: d.size, color: d.color, tc: d.pieces.map(p => p.triCount), nv: d.vx.length, ntri: d.tri.length / 3, h: M.PROP_TYPES['Furn_' + id].h },
    b, '家具 ' + id, 1e-12)
}
console.log(`  家具模型 ${Object.keys(lua.furn).length} 种（包围盒、碎片三角形数、顶点数）一致；TS 摆 ${CASES.length} 栋 ${tsMs.toFixed(0)} ms`)
console.log('interior ok')
