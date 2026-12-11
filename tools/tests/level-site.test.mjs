// 第三至五章 60 单大地块（level-site.ts / district.ts / districts.ts / hazard-tape.ts）和原版 LevelSite / District / Districts / HazardTape 对拍：
//   每单：楼列表（模型、位置、朝向 / 镜像 / 配色、生成楼的参数）、按栋激活的每栋外接框 / 格子数 / 体积、出生点、活动范围、地块、粉碎机、
//   整张场景清单（地面 / 道路 / 标线零件、合批长方体（铁路 / 围墙 / 河道 / 远处剪影 / 警示条）、装饰楼 / 树 / 远景、邻地代理、碰撞盒）、
//   街边可砸道具摆位、邻地统计、拆除区光墙（原版 bf6a7dc LightWall：沿警示带一圈、门口 / 河面不立，逐顶点 + 「拆除区」字的位置）；
//   另外 28 栋小镇样机 / 变体样机的布局
// 原版的场景节点用 tools/parity/stubs-levels.lua 的假节点记录下来
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, normScene as norm, stripParent } from './_levels.mjs'

const M = await load(['assets/scripts/game/level-site', 'assets/scripts/game/district', 'assets/scripts/game/districts'])
const { levelSiteLoad, levelSitePlaceProps, levelSiteNeighborStats, levelSiteInZone, levelSiteUnload, LEVEL_LIST, District, town28, variantsShowcase, levelSitePlain } = M

// 已拆平的合同记录（测持久地图的空地 / 邻地代理分支）
const CLEARED = { lv41: { stars: 2 }, lv42: true, lv43: { stars: 0 }, lv61: { stars: 1 }, lv65: true, lv70: { stars: 3 } }
const nos = LEVEL_LIST.map(l => l.no)

function slotDefs(list) {
  return list.map(b => b.gen
    ? { gen: b.gen.gen, label: b.label, seed: b.seed, keep: b.keep, main: b.main, contract: b.contract, baseY: b.gen.baseY }
    : { model: b.model, x: b.x, z: b.z, rot: b.rot, mirror: b.mirror, pal: b.pal, fixRot: b.fixRot, label: b.label, keep: b.keep, main: b.main, contract: b.contract })
}

function slotGeo(slots) {
  return slots.map(s => ({ id: s.id, model: s.gen ? null : s.model, key: s.gen ? null : s.key, label: s.label, x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1,
    y0: s.y0, y1: s.y1, cells: s.cells, vol: s.vol, state: s.state }))
}

// ---------------- TS
const t0 = performance.now()
const ts = []
let genMs = 0
for (const no of nos) {
  const r = levelSiteLoad(no, CLEARED)
  const info = r.info
  const tg = performance.now()
  const d = new District()
  const ext = d.load(info.list, 'level:' + no)
  genMs += performance.now() - tg
  ts.push({
    no, list: slotDefs(info.list), start: [info.start.x, info.start.y, info.start.z], bounds: info.bounds, region: info.region,
    crushers: info.crushers.map(c => [c.x, c.y, c.z]), scene: norm(r.scene), props: levelSitePlaceProps(info), lightWalls: r.lightWalls,
    stats: levelSiteNeighborStats(), slots: slotGeo(d.slots()), ext,
  })
}
const tsMs = performance.now() - t0
levelSiteUnload()

// ---------------- Lua
const tl = performance.now()
const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local LevelSite = require('Game.LevelSite')
local District = require('Game.District')
local Props = require('Game.Props')
local cleared = ${luaTable(CLEARED)}
local spawned = {}
Props.Spawn = function(name, x, z, yaw) spawned[#spawned + 1] = { name = name, x = x, z = z, yaw = yaw } end
local out = {}
for _, no in ipairs(${luaTable(nos)}) do
  ResetLog()
  local scene = FakeScene()
  local info = LevelSite.Load(scene, no, function(a, b, c, d, tag) LOG.colliders[#LOG.colliders + 1] = { minx = a, minz = b, maxx = c, maxz = d, tag = tag } end, cleared)
  local dump = DumpScene()
  local lightWalls = DumpLightWalls()
  local list = {}
  for _, b in ipairs(info.list) do
    if b.gen then
      list[#list + 1] = { gen = b.gen.gen, label = b.label, seed = b.seed, keep = b.keep, main = b.main, contract = b.contract, baseY = b.gen.baseY }
    else
      list[#list + 1] = { model = b.model, x = b.x, z = b.z, rot = b.rot, mirror = b.mirror, pal = b.pal, fixRot = b.fixRot, label = b.label, keep = b.keep, main = b.main, contract = b.contract }
    end
  end
  spawned = {}
  LevelSite.PlaceProps(info)
  local props = spawned
  local stats = LevelSite.NeighborStats()
  ResetLog()
  District.Init(FakeScene(), {})
  local a, b, c, d = District.Load(info.list, 'level:' .. no)
  local slots = {}
  for _, s in ipairs(District.Slots()) do
    slots[#slots + 1] = { id = s.id, model = (not s.gen) and s.model or nil, key = (not s.gen) and s.key or nil, label = s.label,
      x0 = s.x0, z0 = s.z0, x1 = s.x1, z1 = s.z1, y0 = s.y0, y1 = s.y1, cells = s.cells, vol = s.vol, state = s.state }
  end
  out[#out + 1] = { no = no, list = list, start = { info.start.x, info.start.y, info.start.z }, bounds = info.bounds, region = info.region,
    crushers = (function() local t = {} for _, v in ipairs(info.crushers) do t[#t + 1] = { v.x, v.y, v.z } end return t end)(),
    scene = dump, lightWalls = lightWalls, props = props, stats = { map = stats.map, activeNo = stats.activeNo, clearedPlots = stats.clearedPlots,
      standingPlots = stats.standingPlots, neighborModels = stats.neighborModels }, slots = slots, ext = { a, b, c, d } }
end
print(json(out))
`)
const luaMs = performance.now() - tl

assert.equal(lua.length, ts.length)
let nParts = 0, nDecor = 0, nProxy = 0, nBoxes = 0, nSlots = 0, nProps = 0, nWalls = 0, nWallTexts = 0
for (let i = 0; i < ts.length; i++) {
  const a = ts[i], b = lua[i]
  stripParent(b.scene)
  const tag = `#${a.no}`
  same(a.list, b.list, `${tag} 楼列表`)
  same(a.start, b.start, `${tag} 出生点`)
  same(a.bounds, b.bounds, `${tag} 活动范围`)
  same(a.region, b.region, `${tag} 地块`)
  same(a.crushers, b.crushers, `${tag} 粉碎机`)
  same(a.slots, b.slots, `${tag} 按栋激活的楼`)
  same(a.ext, b.ext, `${tag} 整块地范围`)
  same(a.stats, b.stats, `${tag} 邻地统计`)
  same(a.props, b.props, `${tag} 街边道具`)
  for (const k of ['parts', 'decor', 'proxies', 'colliders']) {
    assert.equal(a.scene[k].length, Array.isArray(b.scene[k]) ? b.scene[k].length : 0, `${tag} 场景 ${k} 个数`)
  }
  same(a.scene, b.scene, `${tag} 场景`)
  // 拆除区光墙：每单一圈（归属 level），逐段逐顶点、字的位置 / 缩放 / 文字一致，默认显示、不投影
  const lb = Array.isArray(b.lightWalls) ? b.lightWalls : []
  assert.equal(a.lightWalls.length, lb.length, `${tag} 光墙圈数`)
  a.lightWalls.forEach((w, k) => {
    const l = lb[k]
    assert.equal(w.owner, l.owner, `${tag} 光墙归属`)
    same(w.rect, l.rect, `${tag} 光墙矩形`)
    assert.equal(w.edges.length, l.edges, `${tag} 光墙段数`)
    assert.equal(w.texts.length, l.texts, `${tag} 光墙字数`)
    assert.equal(l.enabled, true, `${tag} 光墙默认显示`)
    assert.equal(!!l.shadow, false, `${tag} 光墙不投影`)
    assert.equal(w.mesh.parts.length, l.geoms.length, `${tag} 光墙网格段数`)
    w.mesh.parts.forEach((p, gi) => {
      const lv = l.geoms[gi]
      assert.equal(p.positions.length, lv.length, `${tag} 光墙第 ${gi} 段顶点数`)
      for (let q = 0; q < lv.length; q++) {
        if (!(Math.abs(p.positions[q] - lv[q]) <= Math.max(1e-6, Math.abs(lv[q]) * 1.2e-7))) throw new Error(`${tag} 光墙第 ${gi} 段顶点[${q}]：TS ${p.positions[q]} vs Lua ${lv[q]}`)
      }
    })
    same(w.texts.map(t => [t[0], t[1], t[2], 1.4, '拆除区']), l.textNodes, `${tag} 光墙的字`)
    nWalls++; nWallTexts += w.texts.length
  })
  nParts += a.scene.parts.length; nDecor += a.scene.decor.length; nProxy += a.scene.proxies.length; nSlots += a.slots.length; nProps += a.props.length
  for (const bt of a.scene.batches) for (const g of bt.groups) nBoxes += g.boxes.length
}
console.log(`level-site 对拍：60 单全部一致（楼 ${nSlots} 栋、零件 ${nParts}、合批长方体 ${nBoxes}、装饰 ${nDecor}、邻地代理 ${nProxy}、街边道具 ${nProps}、拆除区光墙 ${nWalls} 圈 / 字 ${nWallTexts} 个）`)
console.log(`  60 单全部装一遍（场景清单 + 楼列表 + 按栋激活的 ${nSlots} 栋，含生成全部 gen 楼）：TS ${tsMs.toFixed(0)} ms（其中生成楼 ${genMs.toFixed(0)} ms），原版 Lua ${luaMs.toFixed(0)} ms`)

// InZone：第一单有落区的，落区中心在、远处不在
const withZone = LEVEL_LIST.find(l => Array.isArray(l.zones) && l.zones.length > 0)
levelSiteLoad(withZone.no, null)
const z0 = withZone.zones[0]
const zx = 2000 + (z0[0] === 'rect' ? z0[1] + z0[3] / 2 : z0[1]), zz = (z0[0] === 'rect' ? z0[2] + z0[4] / 2 : z0[2])
assert.equal(levelSiteInZone(zx, zz), true)
assert.equal(levelSiteInZone(zx + 500, zz), false)

// 28 栋样机 / 变体样机
const luaDemo = runLua(`
require('stubs-levels')
local Districts = require('Game.Districts')
local function pick(l) local t = {} for _, b in ipairs(l) do t[#t + 1] = { model = b.model, x = b.x, z = b.z, rot = b.rot, mirror = b.mirror, pal = b.pal, label = b.label } end return t end
print(json({ town = pick(Districts.town28()), var = pick(Districts.variants(nil, 2000)) }))
`)
const pick = l => l.map(b => ({ model: b.model, x: b.x, z: b.z, rot: b.rot, mirror: b.mirror, pal: b.pal, label: b.label }))
same(pick(town28()), luaDemo.town, '28 栋样机')
same(pick(variantsShowcase(undefined, 2000)), luaDemo.var, '变体样机')
assert.equal(levelSitePlain(0, 0, 10, 10).parts.length, 1)
console.log('level-site ok')
