// 爬塔 M3：41–80 整图（level-site.ts levelSiteLoadTowerWorld / levelSiteSwitchTowerPlot / levelSitePlotInfo、district.ts 爬塔模式、
// art/tower-beacon.ts）对拍原版 1c2e7b6 LevelSite.LoadTowerWorld / SwitchTowerPlot / PlotInfo / SetTowerBeacon 和 District 爬塔分支：
//   1. 整图清单：厂区（第 47 层、已拆平 41 / 42 / 50，换到 49）、小镇（第 61 层、已拆平 62 / 70，换到 68）——大地形零件 / 合批 / 装饰（含树 125、远景 240 米绘制距离）、
//      本层叠加（黄区 + 警示条，原版 PlotFx 节点下）、光墙、楼列表（含 floorNo）、info（出生点 / 中心 / 整图范围 / 地块）
//   2. 换层：SwitchTowerPlot 换到别的地块，只重建叠加层和光墙，info 一致
//   3. PlotInfo、指路光柱（两个零件的位置 / 尺寸 / 材质 / 不投影）
//   4. District 爬塔模式（towerMode + towerWholeWorld，假格子墙同 district.test）：WakePlot 本层主楼插队、沿路走 + 预算紧张时的兜底冻结、
//      拆空的楼 emptyDone 不再复建、FreezeOutside（换栋立刻放预算）、ResetSlotsWhere（重开本层只复原这一块）、MeasurePlot / HasPlotSlots / PlotSlots；
//      每步每栋的状态、占用、计数一致
//   5. 大地块层（21–40，towerMode 不带 wholeWorld，原版 1c2e7b6 e2deba7 lot 空壳预算修复）：第 22 / 34 层预算收紧、拆空几栋，
//      拆空的活楼 0.25 秒后马上冻结（emptyDone、不再复建）、腾预算 / 超预算先冻结空壳、0.5 秒退避只在真腾不出时生效——每步每栋状态一致
// 另：普通合同的大地块（levelSiteLoad / District 不带 opts）由 level-site.test / district.test 照旧对拍，结果不变。
import assert from 'node:assert/strict'
import { loadVoxel } from './_voxel.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, arr } from './_levels.mjs'

const M = await loadVoxel(['assets/scripts/game/district', 'assets/scripts/game/level-site', 'assets/scripts/game/art/tower-beacon', 'assets/scripts/game/art/meshkit'])
const { District, levelSiteLoadTowerWorld, levelSiteSwitchTowerPlot, levelSitePlotInfo, levelSitePlotClearedSlab, levelSiteUnload, buildTowerBeacon,
  LEVEL_BY_NO, flattenParts, levelSiteLoad } = M

const CASES = [
  { map: 'park', first: 47, cleared: { lv41: true, lv42: true, lv50: true }, switchTo: 49 },
  { map: 'town', first: 61, cleared: { lv62: true, lv70: true }, switchTo: 68 },
]
const BUDGET = 90000
const DT = 3.0
// 大地块层（lot）：预算收紧到装不下整块地，逼出腾预算 / 超预算 / 空壳冻结
const LOTS = [22, 34]
const LOT_BUDGET = 45000
const LOT_DT = 0.6
/** 大地块层的路线（同 district.test：出生点 → 中心 → 地块四角 → 中心 → 出生点） */
function lotRoute(no) {
  const lv = LEVEL_BY_NO[no]
  const [rx, rz, rw, rd] = lv.region
  const O = 2000
  const s = [O + lv.start[0], lv.start[1]]
  const c = [O + rx + rw / 2, rz + rd / 2]
  const pts = [s, c, [O + rx, rz], [O + rx + rw, rz], [O + rx + rw, rz + rd], [O + rx, rz + rd], c, s]
  const out = []
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 3; k++) {
      const t = k / 3
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t])
    }
  }
  out.push(s)
  return out
}

// ---------------------------------------------------------------- 场景清单比较用的形状（和 _levels.mjs normScene 一样，加装饰的绘制距离）
const okBox = b => b[3] > b[0] && b[4] > b[1] && b[5] > b[2]
function normScene(s) {
  return {
    parts: s.parts.map(p => ({ model: p.model, pos: p.pos, size: p.size, mat: p.mat, castShadows: p.castShadows })),
    batches: s.batches.map(b => ({ name: b.name, groups: b.groups.map(g => ({ boxes: g.boxes.filter(okBox), mat: g.mat })) })),
    decor: s.decor.map(d => ({ model: d.model, x: d.x, y: d.y, z: d.z, yaw: d.yaw, scale: d.scale, castShadows: d.castShadows, drawDistance: d.drawDistance ?? 0 })),
    proxies: s.proxies.map(p => ({ model: p.model, x: p.x, z: p.z })),
  }
}
function slotDefs(list) {
  return list.map(b => b.gen
    ? { gen: b.gen.gen, label: b.label, seed: b.seed, keep: b.keep, main: b.main, contract: b.contract, floorNo: b.floorNo }
    : { model: b.model, x: b.x, z: b.z, rot: b.rot, mirror: b.mirror, pal: b.pal, label: b.label, keep: b.keep, main: b.main, contract: b.contract, floorNo: b.floorNo })
}
const v3 = p => [p.x, p.y, p.z]
function infoOf(info) {
  return { level: info.level.no, map: info.map, start: v3(info.start), center: info.center ? v3(info.center) : null, bounds: info.bounds, region: info.region, wholeWorld: !!info.wholeWorld }
}
const lwOf = list => list.map(w => ({ owner: w.owner, rect: w.rect, edges: w.edges.length, texts: w.texts.length }))

// ---------------------------------------------------------------- 假格子墙（同 district.test）
function mockWall(bp) {
  const nx = bp.nx, ny = bp.ny, nz = bp.nz
  const N = nx * ny * nz
  const hp = new Float32Array(N), cellb = new Uint8Array(N)
  if (bp.build) {
    const base = new Array(N).fill(false)
    bp.build((x, y, z, m) => { if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) base[x + nx * (y + ny * z)] = m || false })
    for (let i = 0; i < N; i++) if (base[i]) { hp[i] = 1; cellb[i] = 4 }
  } else {
    hp.fill(1); cellb.fill(4)
  }
  let total = 0
  for (let i = 0; i < N; i++) if (cellb[i]) total++
  const cell = bp.cell ?? 0.25
  const C8 = n => Math.ceil(n / 8)
  const w = {
    name: bp.name, nx, ny, nz, cell, ox: bp.origin.x, oy: bp.origin.y, oz: bp.origin.z, hp, cellb, total, solid: total,
    vol: (cell / 0.25) ** 3, chunks: Array.from({ length: C8(nx) * C8(ny) * C8(nz) }, () => ({ dirty: true })),
    anchorLoose() { return 0 }, buildChunk() {},
    solidAt(x, y, z) {
      const ix = Math.floor((x - w.ox) / cell), iy = Math.floor((y - w.oy) / cell), iz = Math.floor((z - w.oz) / cell)
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return false
      return hp[ix + nx * (iy + ny * iz)] > 0
    },
  }
  return w
}
const proxyRender = []
const host = {
  loadVariant: (m, v) => M.loadVariant(m, v), loadSynty: m => M.load(m), blueprint: (m, def) => M.blueprint(m, def),
  newWall: bp => mockWall(bp), setWallEnabled() {}, destroyWall() {}, freezeWall: w => ({ frozen: w.name }),
  placeProxy: () => ({}), placeGenProxy: () => ({}), setNodeEnabled() {}, removeNode() {},
  isSyntyLoaded: k => M.isLoaded(k), releaseSynty: k => M.release(k), log: () => {},
  setProxyRender: (n, cast, dist) => proxyRender.push([cast, dist]),
}
function snapState(d) {
  const st = d.stats()
  return {
    states: d.slots().map(s => s.state), empty: d.slots().map(s => !!s.emptyDone), active: d.activeCells(),
    stats: { activations: st.activations, restores: st.restores, freezes: st.freezes, overBudget: st.overBudget, maxActive: st.maxActive, builds: st.builds.length },
  }
}
/** 这一层（floorNo）活着的楼：第一栋整栋拆空，别的每 5 格拆 1 格 */
function chipPlot(d, floorNo) {
  let first = true
  for (const s of d.slots()) {
    const w = s.wall
    if (!w || !s.def || s.def.floorNo !== floorNo) continue
    let k = 0, n = 0
    for (let i = 0; i < w.hp.length; i++) {
      if (w.hp[i] > 0) { if (first || k % 5 === 0) { w.hp[i] = 0; n++ } k++ }
    }
    w.solid -= n
    first = false
    d.touch(w)
  }
}
/** 大地块层：活着的楼里前 n 栋整栋拆空，别的每 7 格拆 1 格 */
function chipLot(d, n) {
  let k0 = 0
  for (const s of d.slots()) {
    const w = s.wall
    if (!w || s.state !== 'active' || w.solid <= 0) continue
    const full = k0 < n
    let k = 0, m = 0
    for (let i = 0; i < w.hp.length; i++) {
      if (w.hp[i] > 0) { if (full || k % 7 === 0) { w.hp[i] = 0; m++ } k++ }
    }
    w.solid -= m
    k0++
    d.touch(w)
  }
}
/** 路线：本层出生点 → 本层中心 → 换层目标中心（过图）→ 目标出生点 */
function route(c) {
  const a = levelSitePlotInfo(c.first), b = levelSitePlotInfo(c.switchTo)
  const pts = [[a.start.x, a.start.z], [a.center.x, a.center.z], [b.center.x, b.center.z], [b.start.x, b.start.z]]
  const out = []
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 4; k++) {
      const t = k / 4
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t])
    }
  }
  out.push(pts[pts.length - 1])
  return out
}

// ---------------------------------------------------------------- TS
const ts = []
for (const c of CASES) {
  const r = levelSiteLoadTowerWorld(c.map, c.cleared, c.first)
  const out = { map: c.map, scene: normScene(r.scene), overlay: normScene(r.overlay), lw: lwOf(r.lightWalls), list: slotDefs(r.info.list), info: { ...infoOf(r.info), center: undefined } }
  // 拆平底坪：本层那块（不在 cleared 里）换色后的零件
  const slab = levelSitePlotClearedSlab(c.first)
  out.clearedSlab = slab ? normScene(slab).parts : null
  const sw = levelSiteSwitchTowerPlot(c.switchTo)
  out.sw = { overlay: normScene(sw.overlay), lw: lwOf(sw.lightWalls), info: infoOf(sw.info) }
  out.plotInfo = [c.first, c.switchTo, 79].map(no => { const p = levelSitePlotInfo(no); return { start: v3(p.start), center: v3(p.center), region: p.region } })
  out.beacon = flattenParts(buildTowerBeacon(out.plotInfo[1].center[0], out.plotInfo[1].center[2])).map(b => ({ model: b.model, pos: b.center, size: b.size,
    mat: b.material.kind === 'glow' ? { kind: 'glow', r: b.material.r, g: b.material.g, b: b.material.b, a: b.material.a }
      : { kind: 'color', r: b.material.r, g: b.material.g, b: b.material.b, rough: b.material.roughness, metal: b.material.metallic },
    castShadows: b.castShadows }))
  // District 爬塔模式
  proxyRender.length = 0
  const d = new District()
  d.init(host, [])
  d.budget = BUDGET
  d.frameMs = 1e9
  d.load(r.info.list, 'tower_' + c.map, { towerMode: true, wholeWorld: true })
  out.proxyRender = { n: proxyRender.length, cast: proxyRender.every(p => p[0] === false), dist: proxyRender.every(p => p[1] === 170) }
  out.flags = [d.towerMode, d.towerWholeWorld]
  const steps = []
  d.wakePlot(c.first)
  steps.push(snapState(d))
  const path = route(c)
  path.forEach((p, i) => {
    d.update(DT, p[0], p[1])
    if (i === 2) chipPlot(d, c.first)
    if (i === 7) {
      // 换层（≈ onSwitchFloor 非过图 / onTeleportNext）：别的层的楼冻结、优先目标层
      const pi = levelSitePlotInfo(c.switchTo)
      steps.push({ frozeOutside: d.freezeOutside(pi.start.x, pi.start.z, d.radius + 6.0, c.switchTo) })
      d.wakePlot(c.switchTo)
    }
    steps.push(snapState(d))
  })
  // 重开本层（≈ onSwitchFloor 里的 ResetSlotsWhere）
  const n = d.resetSlotsWhere(s => {
    if (!(s.def && s.def.floorNo === c.first)) return false
    if (s.destroyed && s.destroyed.length > 0) return true
    if (s.wall && s.wall.solid < s.wall.total) return true
    return false
  })
  steps.push({ reset: n }, snapState(d))
  out.steps = steps
  out.measure = [d.measurePlot(c.first, true), d.measurePlot(c.first, false), d.measurePlot(c.switchTo, true)]
  out.has = [d.hasPlotSlots(c.first), d.hasPlotSlots(c.switchTo), d.hasPlotSlots(21)]
  out.plotIds = d.plotSlots(c.switchTo).map(s => s.id)
  d.setTowerMode(false, false)
  out.flags2 = [d.towerMode, d.towerWholeWorld]
  d.unload()
  out.flags3 = [d.towerMode, d.towerWholeWorld]
  ts.push(out)
}
levelSiteUnload()
const tsLots = []
for (const no of LOTS) {
  const r = levelSiteLoad(no, {})
  const d = new District()
  d.init(host, [])
  d.budget = LOT_BUDGET
  d.frameMs = 1e9
  d.load(r.info.list, 'tower_lot_' + no, { towerMode: true })
  const steps = [[d.towerMode, d.towerWholeWorld]]
  d.wakePlot(no)
  steps.push(snapState(d))
  lotRoute(no).forEach((p, i) => {
    d.update(LOT_DT, p[0], p[1])
    if (i === 3) chipLot(d, 2)
    if (i === 9) chipLot(d, 3)
    if (i === 15) chipLot(d, 99)
    steps.push(snapState(d))
  })
  tsLots.push(steps)
  d.unload()
  levelSiteUnload()
}

// ---------------------------------------------------------------- Lua
const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local MockWall = {}
MockWall.__index = MockWall
function MockWall.new(_, bp)
  local self = setmetatable({}, MockWall)
  local nx, ny, nz = bp.nx, bp.ny, bp.nz
  local N = nx * ny * nz
  self.name, self.nx, self.ny, self.nz = bp.name, nx, ny, nz
  self.cell = bp.cell or 0.25
  self.ox, self.oy, self.oz = bp.origin.x, bp.origin.y, bp.origin.z
  local base = {}
  if bp.build then
    bp.build(function(x, y, z, m) if x >= 0 and y >= 0 and z >= 0 and x < nx and y < ny and z < nz then base[1 + x + nx * (y + ny * z)] = m or false end end)
  end
  local hp, cb = {}, {}
  local total = 0
  for i = 1, N do
    local has = (not bp.build) or (base[i] and true or false)
    hp[i] = has and 1 or 0
    cb[i] = string.char(has and 4 or 0)
    if has then total = total + 1 end
  end
  self.hp, self.cellb, self.total, self.solid = hp, table.concat(cb), total, total
  self.anchors = {}
  self.vol = (self.cell / 0.25) ^ 3
  self.chunks = {}
  for i = 1, math.ceil(nx / 8) * math.ceil(ny / 8) * math.ceil(nz / 8) do self.chunks[i] = { dirty = true } end
  self.node = FakeNode('Wall')
  return self
end
function MockWall:AnchorLoose() return 0 end
function MockWall:BuildChunk() end
function MockWall:RebuildDirty() end   -- 原版 1c2e7b6 District.Freeze：爬塔拆空的楼冻结前重建脏块（只管网格）
function MockWall:SolidAt(wx, wy, wz)
  local c = self.cell
  local x, y, z = math.floor((wx - self.ox) / c), math.floor((wy - self.oy) / c), math.floor((wz - self.oz) / c)
  if x < 0 or y < 0 or z < 0 or x >= self.nx or y >= self.ny or z >= self.nz then return false end
  return self.hp[1 + x + self.nx * (y + self.ny * z)] > 0
end
package.loaded['Game.Wall'] = MockWall
local LevelSite = require('Game.LevelSite')
local District = require('Game.District')
local LightWall = require('Game.LightWall')

-- 场景记录 → 大地形 / 本层叠加（父节点是 PlotFx 的零件和合批）
local function parentName(n) return n and n.parent and n.parent.name or nil end
local function dumpSplit()
  local s = DumpScene()
  local main = { parts = {}, batches = {}, decor = {}, proxies = s.proxies }
  local ov = { parts = {}, batches = {}, decor = {}, proxies = {} }
  for _, p in ipairs(s.parts) do
    local t = p.parent == 'PlotFx' and ov or main
    p.parent = nil
    t.parts[#t.parts + 1] = p
  end
  local bi = 0
  for _, b in ipairs(LOG.batches) do
    if b.name ~= 'LightWall' then
      bi = bi + 1
      -- 警示条的合批节点挂在 HazardTape.Build(parent) 的 parent 下
      local par = b.comp.node.parent
      local inFx = par and (par.name == 'PlotFx' or (par.parent and par.parent.name == 'PlotFx'))
      local t = inFx and ov or main
      t.batches[#t.batches + 1] = s.batches[bi]
    end
  end
  for i, d in ipairs(LOG.decor) do
    local e = s.decor[i]
    e.drawDistance = d.sm.drawDistance or 0
    main.decor[#main.decor + 1] = e
  end
  return main, ov
end
local function lwList()
  local out = {}
  for _, w in ipairs(LightWall.List()) do out[#out + 1] = { owner = w.owner, rect = w.rect, edges = w.edges, texts = w.texts } end
  return out
end
local function v3(p) return { p.x, p.y, p.z } end
local function infoOf(info)
  return { level = info.level.no, map = info.map, start = v3(info.start), center = info.center and v3(info.center) or nil,
    bounds = info.bounds, region = info.region, wholeWorld = info.wholeWorld and true or false }
end
local function slotDefs(list)
  local out = {}
  for _, b in ipairs(list) do
    if b.gen then
      out[#out + 1] = { gen = b.gen.gen, label = b.label, seed = b.seed, keep = b.keep, main = b.main, contract = b.contract, floorNo = b.floorNo }
    else
      out[#out + 1] = { model = b.model, x = b.x, z = b.z, rot = b.rot, mirror = b.mirror, pal = b.pal, label = b.label, keep = b.keep, main = b.main, contract = b.contract, floorNo = b.floorNo }
    end
  end
  return out
end
local function snapState()
  local st = District.Stats()
  local states, empty = {}, {}
  for i, s in ipairs(District.Slots()) do states[i] = s.state; empty[i] = s.emptyDone and true or false end
  return { states = states, empty = empty, active = District.ActiveCells(),
    stats = { activations = st.activations, restores = st.restores, freezes = st.freezes, overBudget = st.overBudget, maxActive = st.maxActive, builds = #st.builds } }
end
local function chipPlot(floorNo)
  local first = true
  for _, s in ipairs(District.Slots()) do
    local w = s.wall
    if w and s.def and s.def.floorNo == floorNo then
      local k, n = 0, 0
      for i = 1, #w.hp do
        if w.hp[i] > 0 then if first or k % 5 == 0 then w.hp[i] = 0; n = n + 1 end; k = k + 1 end
      end
      w.solid = w.solid - n
      first = false
      District.Touch(w)
    end
  end
end

local cases = ${luaTable(CASES.map(c => ({ ...c, path: null })))}
local paths = ${luaTable(CASES.map(c => { const a = levelSitePlotInfo(c.first), b = levelSitePlotInfo(c.switchTo); return { route: route(c), sw: [b.start.x, b.start.z] } }))}
local out = {}
for ci, c in ipairs(cases) do
  ResetLog()
  local scene = FakeScene()
  local info = LevelSite.LoadTowerWorld(scene, c.map, c.cleared, c.first)
  local main, ov = dumpSplit()
  local o = { map = c.map, scene = main, overlay = ov, lw = lwList(), list = slotDefs(info.list), info = infoOf(info) }
  ResetLog()
  local sw = LevelSite.SwitchTowerPlot(scene, c.switchTo)
  local _, ov2 = dumpSplit()
  o.sw = { overlay = ov2, lw = lwList(), info = infoOf(sw) }
  o.plotInfo = {}
  for _, no in ipairs({ c.first, c.switchTo, 79 }) do
    local p = LevelSite.PlotInfo(no)
    o.plotInfo[#o.plotInfo + 1] = { start = v3(p.start), center = v3(p.center), region = p.region }
  end
  ResetLog()
  LevelSite.SetTowerBeacon(LevelSite.PlotInfo(c.switchTo).center)
  local bc = {}
  for _, p in ipairs(LOG.parts) do bc[#bc + 1] = { model = p.model, pos = p.pos, size = p.size, mat = p.mat, castShadows = p.sm.castShadows } end
  o.beacon = bc
  -- District 爬塔模式
  District.Init(FakeScene(), {})
  District.budget = ${BUDGET}
  District.frameMs = 1e9
  local nProxy, castAll, distAll = 0, true, true
  District.Load(info.list, 'tower_' .. c.map, { towerMode = true, wholeWorld = true })
  for _, s in ipairs(District.Slots()) do
    if s.proxy then
      nProxy = nProxy + 1
      local sm = s.proxy:GetComponent('StaticModel')
      if sm.castShadows ~= false then castAll = false end
      if sm.drawDistance ~= 170.0 then distAll = false end
    end
  end
  o.proxyRender = { n = nProxy, cast = castAll, dist = distAll }
  o.flags = { District.towerMode, District.towerWholeWorld }
  local steps = {}
  District.WakePlot(c.first)
  steps[#steps + 1] = snapState()
  for i, p in ipairs(paths[ci].route) do
    District.Update(${DT}, p[1], p[2])
    if i == 3 then chipPlot(c.first) end
    if i == 8 then
      steps[#steps + 1] = { frozeOutside = District.FreezeOutside(paths[ci].sw[1], paths[ci].sw[2], District.radius + 6.0, c.switchTo) }
      District.WakePlot(c.switchTo)
    end
    steps[#steps + 1] = snapState()
  end
  local n = District.ResetSlotsWhere(function(s)
    if not (s.def and s.def.floorNo == c.first) then return false end
    if s.destroyed and #s.destroyed > 0 then return true end
    if s.wall and s.wall.solid < s.wall.total then return true end
    return false
  end)
  steps[#steps + 1] = { reset = n }
  steps[#steps + 1] = snapState()
  o.steps = steps
  o.measure = { District.MeasurePlot(c.first, true), District.MeasurePlot(c.first, false), District.MeasurePlot(c.switchTo, true) }
  o.has = { District.HasPlotSlots(c.first), District.HasPlotSlots(c.switchTo), District.HasPlotSlots(21) }
  local ids = {}
  for _, s in ipairs(District.PlotSlots(c.switchTo)) do ids[#ids + 1] = s.id end
  o.plotIds = ids
  District.SetTowerMode(false, false)
  o.flags2 = { District.towerMode, District.towerWholeWorld }
  District.Unload()
  o.flags3 = { District.towerMode, District.towerWholeWorld }
  LevelSite.Unload()
  out[#out + 1] = o
end
-- 大地块层（lot，towerMode 不带 wholeWorld）
local lotNos = ${luaTable(LOTS)}
local lots = {}
local function chipLot(n)
  local k0 = 0
  for _, s in ipairs(District.Slots()) do
    local w = s.wall
    if w and s.state == 'active' and w.solid > 0 then
      local full = k0 < n
      local k, m = 0, 0
      for i = 1, #w.hp do
        if w.hp[i] > 0 then if full or k % 7 == 0 then w.hp[i] = 0; m = m + 1 end; k = k + 1 end
      end
      w.solid = w.solid - m
      k0 = k0 + 1
      District.Touch(w)
    end
  end
end
local lotPaths = ${luaTable(LOTS.map(no => lotRoute(no)))}
for li, no in ipairs(lotNos) do
  ResetLog()
  local info = LevelSite.Load(FakeScene(), no, nil, {})
  District.Init(FakeScene(), {})
  District.budget = ${LOT_BUDGET}
  District.frameMs = 1e9
  District.Load(info.list, 'tower_lot_' .. no, { towerMode = true })
  local steps = { { District.towerMode, District.towerWholeWorld } }
  District.WakePlot(no)
  steps[#steps + 1] = snapState()
  for i, p in ipairs(lotPaths[li]) do
    District.Update(${LOT_DT}, p[1], p[2])
    if i == 4 then chipLot(2) end
    if i == 10 then chipLot(3) end
    if i == 16 then chipLot(99) end
    steps[#steps + 1] = snapState()
  end
  lots[#lots + 1] = steps
  District.Unload()
  LevelSite.Unload()
end
print(json({ out = out, lots = lots }))
`)

let nParts = 0, nDecor = 0, nSlots = 0, nSteps = 0
ts.forEach((a, i) => {
  const b = lua.out[i]
  const tag = a.map
  same(a.scene, b.scene, `${tag} 大地形`)
  same(a.overlay, b.overlay, `${tag} 本层叠加（黄区 + 警示条）`)
  same(a.lw, arr(b.lw), `${tag} 光墙`)
  same(a.list, arr(b.list), `${tag} 楼列表`)
  same(a.info, b.info, `${tag} info`)
  same(a.sw, b.sw, `${tag} 换层`)
  same(a.plotInfo, b.plotInfo, `${tag} PlotInfo`)
  same(a.beacon, arr(b.beacon), `${tag} 指路光柱`)
  same(a.proxyRender, b.proxyRender, `${tag} 代理投影 / 绘制距离`)
  same(a.flags, b.flags, `${tag} 开关`)
  same(a.steps, arr(b.steps), `${tag} District 爬塔模式逐步`)
  same(a.measure, arr(b.measure), `${tag} MeasurePlot`)
  same(a.has, arr(b.has), `${tag} HasPlotSlots`)
  same(a.plotIds, arr(b.plotIds), `${tag} PlotSlots`)
  same(a.flags2, b.flags2, `${tag} SetTowerMode(false)`)
  same(a.flags3, b.flags3, `${tag} Unload 复位`)
  // 拆平底坪：TS 只出这一块、材质换成拆平色，位置尺寸和原来那块一样
  const orig = a.scene.parts.find(p => a.clearedSlab && p.pos[0] === a.clearedSlab[0].pos[0] && p.pos[2] === a.clearedSlab[0].pos[2] && p.size[0] === a.clearedSlab[0].size[0])
  assert.ok(a.clearedSlab && a.clearedSlab.length === 1 && orig, `${tag} 拆平底坪对得上原来那块`)
  assert.notDeepEqual(orig.mat, a.clearedSlab[0].mat, `${tag} 拆平底坪换了色`)
  const st = a.steps.filter(s => s.stats)
  const last = st[st.length - 1].stats
  assert.ok(last.activations > 0 && last.freezes > 0, `${tag} 激活 / 冻结都走到了`)
  assert.ok(st.some(s => s.empty.some(Boolean)), `${tag} 拆空的楼标了 emptyDone`)
  nParts += a.scene.parts.length + a.overlay.parts.length
  nDecor += a.scene.decor.length
  nSlots += a.list.length
  nSteps += a.steps.length
  console.log(`  ${tag}：大地形零件 ${a.scene.parts.length} / 合批 ${a.scene.batches.length} / 装饰 ${a.scene.decor.length}（绘制距离 125 / 240：${a.scene.decor.filter(d => d.drawDistance === 125).length} / ${a.scene.decor.filter(d => d.drawDistance === 240).length}）、` +
    `本层叠加 零件 ${a.overlay.parts.length} / 合批 ${a.overlay.batches.length}、换到第 ${CASES[i].switchTo} 块叠加 零件 ${a.sw.overlay.parts.length} / 合批 ${a.sw.overlay.batches.length}、光墙 ${a.sw.lw.length} 圈、楼 ${a.list.length} 栋；District ${a.steps.length} 步（激活 ${last.activations}、冻结 ${last.freezes}、超预算 ${last.overBudget}、FreezeOutside ${a.steps.find(s => s.frozeOutside !== undefined).frozeOutside}、重开复原 ${a.steps.find(s => s.reset !== undefined).reset} 栋）`)
})
tsLots.forEach((a, i) => {
  const b = arr(lua.lots[i])
  same(a, b, `第 ${LOTS[i]} 层（大地块 lot）District 逐步`)
  const st = a.filter(s => s.stats)
  const last = st[st.length - 1].stats
  assert.ok(a[0][0] === true && a[0][1] === false, `第 ${LOTS[i]} 层 towerMode 开、wholeWorld 关`)
  assert.ok(st.some(s => s.empty.some(Boolean)), `第 ${LOTS[i]} 层拆空的楼标了 emptyDone（1c2e7b6 起大地块层也标）`)
  assert.ok(last.freezes > 0, `第 ${LOTS[i]} 层冻结走到了`)
  console.log(`  第 ${LOTS[i]} 层（大地块 lot，预算 ${LOT_BUDGET}）：${a.length - 1} 步一致（激活 ${last.activations}、冻结 ${last.freezes}、超预算 ${last.overBudget}、拆空不再复建 ${st[st.length - 1].empty.filter(Boolean).length} 栋）`)
})
console.log(`level-site-tower 对拍：厂区 + 小镇整图一致（零件 ${nParts}、装饰 ${nDecor}、楼 ${nSlots} 栋、District 爬塔模式 ${nSteps} 步）`)
console.log('level-site-tower ok')
