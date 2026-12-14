// 爬塔 M4b 四把双模超级武器整条链对拍原版 1c2e7b6（tools/parity/tower-pin.json）：
//   原版那边：真 Wall.lua 墙 + main.lua 按标记抠出来的 ars_ 分帧塌落队列（ars_ 表 … expandPiecesCapped、damageWallSelective … finishHit）+ ctx（ensureCtx，带 HpScale）
//            + 真 Game/Arsenal/_shared.lua + 真武器模块 Game/Arsenal/<id>.lua（black_hole / airstrike / tornado / nuke，经 TowerArsenal.Register 规范化）；
//            _shared.lua 依赖的 Game.Mat / Game.Debris / Game.Player / Game.Tower 换成记录用的桩，假场景节点（voxel-stubs 的 NewNode 补上 GetChild / GetChildren /
//            摘掉父节点的 Remove）当 ctx.scene，四元数换成 Urho3D 语义的（欧拉 / 角 + 轴 / 两向量之间）；
//   233 那边：wall.ts + game/tower/arsenal/settle.ts（ArsenalSettle）+ damage.ts / ctx.ts + shared.ts / fx-scene.ts + 注册表里装好的 4 个武器模块。
// 同一套剧本（站位、朝向、等级、boost 倍率、暴击、Boss、普攻 / 大招、帧推进 dt / 真实 dt）两边各跑一遍，每一步比：
//   音效（名字 / 音量 / 音调）、震屏 / 顿帧 / 慢动作、闪白（颜色 / 时长 / 不透明度）、每次 Damage 打碎的格数、Props.DamageSphere、喷碎渣（scatter）、
//   飞溅碎屑 / 粉尘（Debris.SpawnChip / SpawnDust 全部参数，随机数同一个 LCG）、吸碎渣（ctx.PullDebris 中心 / 半径 / 强度）、
//   分帧塌落批次（Collapse.Spawn 格数 + 配额来源）、塌落飘字、每栋墙剩余实心格、这一帧用掉的格数（≤ 3000）、队列长度、挂着的 deferSettle 数、
//   武器统计（GetStats：核爆分圈数 / 单帧最多格数 / 黑洞剥蚀步数 / 龙卷风批次 / 航弹数 …）、
//   特效节点（ArsenalM4bFx 下每个带模型的节点：名字、模型、材质颜色、是否启用、世界位置 / 四元数 / 缩放）。
// 第二组楼（1c2e7b6 ea83b40 新逻辑）：0.5 / 1 米格的楼（Shared.GridRadius 放宽半径，核爆切片球 / 层距、黑洞剥蚀 / 龙卷风每次上限）、
//   架空 14 米的楼（空袭立面从 oy + 1.4 分排、龙卷风从楼底面高度起）。
// 时间预算（os.clock 6 / 18 毫秒）两边都用常数时钟关掉，只比格数 / 工作量预算。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runTowerLua, TOWER_MAKER } from './_tower.mjs'
import { loadVoxel, lcg, near } from './_voxel.mjs'
import { toLua } from './_lua.mjs'

const S = await loadVoxel([
  'assets/scripts/game/wall', 'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/tower/arsenal-frame',
  'assets/scripts/game/tower/arsenal/settle', 'assets/scripts/game/tower/arsenal/damage', 'assets/scripts/game/tower/arsenal/ctx',
  'assets/scripts/game/tower/arsenal/shared', 'assets/scripts/game/tower/arsenal/fx-scene',
])
const { Wall, TowerArsenal, ArsenalFrame, ArsenalSettle, ArsenalShared, Shared, setM4bEnv, FxScene, dumpFxScene, createArsenalCtx } = S

const mainLines = readFileSync(join(TOWER_MAKER, 'scripts/main.lua'), 'utf8').split('\n')
// 按标记抠片段（原版 main.lua 每次同步行号都会挪；1c2e7b6 是第 1067–1432、1478–2084、2086–2626 行）
const findLine = (pred, from = 0) => { for (let i = from; i < mainLines.length; i++) if (pred(mainLines[i])) return i; throw new Error('main.lua 找不到片段') }
const endOf = i => findLine(l => l === 'end', i + 1)
const span = (a, b) => mainLines.slice(a, b + 1).join('\n')
const c1a = findLine(l => l === 'ars_ = {')
const C1 = span(c1a, endOf(findLine(l => l.startsWith('function ars_.expandPiecesCapped'), c1a)))   // ars_ 表 … expandPiecesCapped
const c2a = findLine(l => l.startsWith('--- 内部辅助：按球体范围损伤单个 Wall'))
const C2 = span(c2a, endOf(findLine(l => l.startsWith('function ars_.finishHit'), c2a)))   // damageWallSelective … finishHit
const c3a = findLine(l => l === 'function ars_.ensureCtx()')
const C3 = span(c3a, endOf(c3a))   // ensureCtx（1c2e7b6 起带 HpScale）
assert.ok(C1.startsWith('ars_ = {') && C1.includes('function ars_.expandPiecesCapped'), 'main.lua 片段变了：ars_ 片段')
assert.ok(C2.includes('local function damageWallSelective') && C2.includes('groundBandHeight') && C2.trim().endsWith('end') && C2.includes('function ars_.finishHit'), 'main.lua 片段变了：damageWallSelective / finishHit')
assert.ok(C3.startsWith('function ars_.ensureCtx()') && C3.trim().endsWith('end') && C3.includes('HpScale = function') && C3.includes('PullDebris = function'), 'main.lua 片段变了：ensureCtx')

const LUA_PRE = `MAKER = ${JSON.stringify(TOWER_MAKER)}\nrequire('voxel-stubs')\ncache.GetResourceFileName = function(_, p) return MAKER .. '/assets/' .. p end\n`
const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}

// ---------------------------------------------------------------- 原版那边
const LUA_ENV = `
os.clock = function() return 0 end
local Config = require('Game.Config')
local Wall = require('Game.Wall')
local scene = NewNode('scene')
local min, max, floor, random, sqrt, abs = math.min, math.max, math.floor, math.random, math.sqrt, math.abs
local LOG = {}
local function lg(e) LOG[#LOG + 1] = e end
local function A(v)
  if v == nil then return false end
  if type(v) == 'table' then
    if v.x ~= nil then return { v.x, v.y, v.z } end
    local o = {} for i = 1, #v do o[i] = v[i] end return o
  end
  return v
end
local walls_ = {}
local ars_
local frame_ = 0
local pendingSettle_ = {}
local hitstop_, slowmo_, arsenalTime_ = 0, 0, 0
local comboTimer_, combo_ = 0, 0
local skillCds_, ultCd_ = {}, 0
local Site = { main = nil }
local Scene_ = nil
local function tryTopple(w) return false end
local function onMainCleared(w) end
local function addCellsStat(n) end
local function hurtProtected(w, n) end
local function emitCollapseFeedback(w, cells, showCount, doFloat, doToast) lg({ 'fb', w.name, #cells, showCount, doFloat ~= false, doToast ~= false }) return false end
local function scatter(w, destroyed, nx, ny, nz, p01, vm) lg({ 'scatter', w.name, #destroyed, ny, p01, vm }) end
local function lootSafes(w, d) end
local function isCurrentTowerPlotWall(w) return true end
local function finishTransitIfTargetHit(w, n, damaged) end
local function loadStoreys(w, ix, iy, iz) return (iy % 7) * 0.35 end
local function loadPenalty(s, tool) if s <= 0 then return 1.0, 0 end return max(0.6, 1.0 / (1.0 + 0.1 * s)), (s >= 2.0) and 1 or 0 end
local Collapse = { Spawn = function(w, cells, vm, q) lg({ 'spawn', w.name, #cells, q and q.tag or 'nil' }) end }
local District = { DependentsOf = function() return {} end, Wake = function() end, Loaded = function() return false end, PlotSlots = function() return {} end, Slots = function() return {} end }
local Contract = { def = nil }
-- ctx.HpScale（1c2e7b6）读的：Site.main（剧本 hpenv 设）/ 爬塔兜底 Tower.DisplayFloor / IsFragile / HpMul
HPENV = {}
local Props = { DamageSphere = function(x, y, z, r, d, p) lg({ 'props', x, y, z, r, d, p }) end, Raycast = function() return nil end }
local Crates = { SetPlayerHit = function() end, NoteTrialCells = function() end }
local State = { stats = {}, ToolDef = function() return nil end }
local Player = {
  x = 0, y = 0, z = 0, eye = 1.6,
  AddTrauma = function(t) lg({ 'shake', t }) end, KickFov = function(d) lg({ 'kfov', d }) end, KickPitch = function(d) lg({ 'kpitch', d }) end,
}
local Hud = { GOLD = 'gold', WARN = 'warn', WHITE = 'white', Toast = function(t, c, d) lg({ 'toast', t, d }) end, Float = function(p, t, c, s) lg({ 'float', A(p), t, s }) end }
local Sfx = { Play = function(n, o) lg({ 'sfx', n, o and o.gain or false, o and o.pitch or false }) end }
local Debris = { PullSphere = function(cx, cy, cz, r, s) lg({ 'pull', cx, cy, cz, r, s }) return 2, 5 end }
local Tools = {}
local function aimRay() return nil end
local Fx = { Root = function() return nil end, ScreenFlash = function(c, d, a) lg({ 'flash', A(c), d, a }) end }
for _, nm in ipairs({ 'SpawnBurst', 'SpawnRing', 'SpawnBeam', 'SpawnArcChain', 'SpawnDebrisBurst' }) do
  Fx[nm] = function(...)
    local n = select('#', ...)
    local e = { 'fx', nm }
    for i = 1, n do e[#e + 1] = A((select(i, ...))) end
    lg(e)
  end
end
local V2 = {
  TowerArsenal = require('Game.TowerArsenal'),
  Tower = { Active = function() return true end, InTransit = function() return false end, MaxStat = function() end, RollCrit = function() return 1.0, false end,
    DisplayFloor = function() return HPENV.floor end, IsFragile = function() return HPENV.fragile == true end, HpMul = function() return HPENV.towerHpMul end },
  TowerTune = { FloorMeta = function() return nil end },
  Training = { Note = function() end },
  TowerFx = Fx,
}
`
// _shared.lua 的依赖 + 场景节点补全 + Urho3D 四元数（墙建好之后再换，墙不受影响）
const LUA_SHARED = `
do
  local NM = getmetatable(NewNode('probe')).__index
  function NM:GetChild(name, recursive)
    for _, c in ipairs(self.children) do
      if c.name == name then return c end
      if recursive then local r = c:GetChild(name, true) if r then return r end end
    end
    return nil
  end
  function NM:GetChildren() return self.children end
  function NM:Remove()
    local p = self.parent
    if p then
      for i, c in ipairs(p.children) do if c == self then table.remove(p.children, i) break end end
      self.parent = nil
    end
    self.removed = true
  end
end
do
  local Q = {}
  Q.__index = Q
  local function quat(w, x, y, z) return setmetatable({ w = w, x = x, y = y, z = z }, Q) end
  local D2R2 = math.pi / 360
  local function fromEuler(x, y, z)
    x, y, z = x * D2R2, y * D2R2, z * D2R2
    local sx, cx, sy, cy, sz, cz = math.sin(x), math.cos(x), math.sin(y), math.cos(y), math.sin(z), math.cos(z)
    return quat(cy * cx * cz + sy * sx * sz, cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz)
  end
  local function fromAngleAxis(angle, axis)
    local n = axis:Normalized()
    local a = angle * D2R2
    local s = math.sin(a)
    return quat(math.cos(a), n.x * s, n.y * s, n.z * s)
  end
  local function fromRotationTo(a, b)
    a, b = a:Normalized(), b:Normalized()
    local d = a:DotProduct(b)
    if d > -1 + 1e-6 then
      local c = a:CrossProduct(b)
      local s = math.sqrt((1 + d) * 2)
      local inv = 1 / s
      return quat(0.5 * s, c.x * inv, c.y * inv, c.z * inv)
    end
    local axis = Vector3(1, 0, 0):CrossProduct(a)
    if axis:Length() < 1e-6 then axis = Vector3(0, 1, 0):CrossProduct(a) end
    return fromAngleAxis(180, axis)
  end
  Q.__mul = function(a, b)
    if getmetatable(b) == Q then
      return quat(a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
        a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
        a.w * b.y + a.y * b.w + a.z * b.x - a.x * b.z,
        a.w * b.z + a.z * b.w + a.x * b.y - a.y * b.x)
    end
    local c1x, c1y, c1z = a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x
    local c2x, c2y, c2z = a.y * c1z - a.z * c1y, a.z * c1x - a.x * c1z, a.x * c1y - a.y * c1x
    return Vector3(b.x + 2 * (c1x * a.w + c2x), b.y + 2 * (c1y * a.w + c2y), b.z + 2 * (c1z * a.w + c2z))
  end
  Quaternion = function(a, b, c, d)
    if a == nil then return quat(1, 0, 0, 0) end
    if type(a) == 'table' and type(b) == 'table' then return fromRotationTo(a, b) end
    if type(a) == 'number' and type(b) == 'table' then return fromAngleAxis(a, b) end
    if d ~= nil then return quat(a, b, c, d) end
    if c ~= nil then return fromEuler(a, b, c) end
    return fromAngleAxis(a, Vector3(0, 0, 1))
  end
  QIDENT = quat(1, 0, 0, 0)
end
package.loaded['Game.Mat'] = {
  Color = function(r, g, b, rough, metal) return { kind = 'color', r = r, g = g, b = b } end,
  Model = function(name) return { name = name } end,
}
package.loaded['Game.Debris'] = {
  SpawnChip = function(x, y, z, vx, vy, vz, size, mat, tone, spark) lg({ 'chip', x, y, z, vx, vy, vz, size, mat, tone, spark }) end,
  SpawnDust = function(x, y, z, size, mat, vx, vy, vz) lg({ 'dust', x, y, z, size, mat, vx, vy, vz }) end,
}
package.loaded['Game.Player'] = Player
package.loaded['Game.Tower'] = { Active = function() return true end, IsPaused = function() return false end, InTransit = function() return false end, Phase = function() return 'play' end }
local Shared = require('Game.Arsenal._shared')
`
const LUA_RUN = `
local ctx = ars_.ensureCtx()
ctx.scene = scene
ctx.Hitstop = function(s) lg({ 'hitstop', s }) end
ctx.Slowmo = function(s) lg({ 'slowmo', s }) end
local rawDamage = ctx.Damage
ctx.Damage = function(...) local n, info = rawDamage(...) lg({ 'dmg', n, info.damaged }) return n, info end
local function setCtx(op)
  ctx.origin = Vector3(op.o[1], op.o[2], op.o[3])
  ctx.dir = Vector3(op.d[1], op.d[2], op.d[3])
  ctx.muzzle = ctx.origin + ctx.dir * 0.5
  ctx.level, ctx.lv, ctx.isBoss = op.lv, op.lv, op.boss == true
  local b = ctx.boost
  b.dmg, b.radius, b.range, b.shockMul, b.power = op.b.dmg, op.b.radius, op.b.range, op.b.shockMul, op.b.power
  b.isCrit, b.critMul, b.critRolled = op.b.crit, op.b.critMul, true
  ars_.tool, ars_.pow, ars_.towerOn, ars_.isBoss = W.tool, op.b.power, true, op.boss == true
end
local function deep(v)
  if type(v) ~= 'table' then return v end
  if v.x ~= nil and v.y ~= nil and v.z ~= nil then return { v.x, v.y, v.z } end
  local o = {}
  for k, x in pairs(v) do o[k] = deep(x) end
  return o
end
local RING = nil
local function dumpFx()
  local out = {}
  local top = scene:GetChild('ArsenalM4bFx', false)
  if not top then return out end
  RING = RING or Shared.GetRingModel(scene)
  local function walk(n, pp, pq, ps)
    local lp = n.position
    local pos = pp + pq * Vector3(lp.x * ps.x, lp.y * ps.y, lp.z * ps.z)
    local q = pq * n.rotation
    local s = Vector3(ps.x * n.scale.x, ps.y * n.scale.y, ps.z * n.scale.z)
    local sm = n.components[1]
    if sm and sm.model then
      local m = sm.material
      local kind, r, g, b
      if m.params then local c = m.params.MatDiffColor kind, r, g, b = 'add', c.r, c.g, c.b else kind, r, g, b = 'color', m.r, m.g, m.b end
      out[#out + 1] = { n.name, sm.model == RING and 'Ring' or sm.model.name, kind, r, g, b, n.enabled ~= false, pos.x, pos.y, pos.z, q.w, q.x, q.y, q.z, s.x, s.y, s.z }
    end
    for _, c in ipairs(n.children) do walk(c, pos, q, s) end
  end
  walk(top, Vector3(0, 0, 0), QIDENT, Vector3(1, 1, 1))
  return out
end
local function snap()
  local s = {}
  for i, w in ipairs(walls_) do s[i] = w.solid end
  local dn = 0
  for _, t in pairs(ars_.deferred) do for _ in pairs(t) do dn = dn + 1 end end
  local log = LOG
  LOG = {}
  return { log = log, solid = s, used = ars_.frameCellsUsed, maxUsed = ars_.maxSlicedCells, q = #ars_.sliced, def = dn,
    fx = dumpFx(), stats = deep(W.GetStats()), active = W.HasActive() }
end
local res = {}
for k, op in ipairs(OPS) do
  if op.k == 'fire' then setCtx(op); W.Fire(ctx, 0)
  elseif op.k == 'skill' then setCtx(op); W.Skill(ctx)
  elseif op.k == 'frame' then
    for i = 1, op.n do
      ars_.beginFrame()
      frame_ = frame_ + 1
      arsenalTime_ = arsenalTime_ + op.dt
      ctx.realDt = op.rdt or op.dt
      W.Update(op.dt, ctx)
      ars_.flushSlicedSettle()
    end
  elseif op.k == 'clear' then W.Clear()
  end
  res[k] = snap()
end
print(json({ res = res }))
`

// ---------------------------------------------------------------- 233 这边
function makeTs(walls, seed) {
  let LOG = []
  const A = v => (v === undefined || v === null ? false : (Array.isArray(v) ? [...v] : (typeof v === 'object' && 'x' in v ? [v.x, v.y, v.z] : v)))
  const lg = e => LOG.push(e)
  let frame = 0, now = 0, boss = false
  const host = {
    towerOn: () => true, frame: () => frame, clock: () => 0, isLive: w => walls.includes(w),
    tryToppleMain: () => false, checkMainCleared: () => {}, dependentsOf: () => [],
    spawnFallen: (w, slice, q) => lg(['spawn', w.name, slice.length, (q && q.tag) || 'nil']),
    collapseFeedback: (w, cells, showCount, doFloat, doToast) => { lg(['fb', w.name, cells.length, showCount, doFloat !== false, doToast !== false]); return false },
    noteBigCollapse: () => {}, scatter: (w, d, nx, ny, nz, p01, vm) => lg(['scatter', w.name, d.length, ny, p01, vm]),
    afterHit: () => {}, clearPendingSettle: () => {}, shakeMinCells: 30, blockSize: 8,
  }
  ArsenalSettle.setHost(host)
  const dhost = {
    walls: () => walls, inTransit: () => false, isCurrentPlotWall: () => true, wake: () => {},
    loadStoreys: (w, ix, iy, iz) => (iy % 7) * 0.35,
    loadPenalty: (s) => (s <= 0 ? [1.0, 0] : [Math.max(0.6, 1.0 / (1.0 + 0.1 * s)), s >= 2.0 ? 1 : 0]),
    finishTransit: () => {}, propsDamageSphere: (x, y, z, r, d, p) => lg(['props', x, y, z, r, d, p]),
    noteTrial: () => {}, noteBestHit: () => {}, bumpCombo: () => {},
  }
  const fx = { Root: () => null, ScreenFlash: (c, d, a) => lg(['flash', A(c), d, a]) }
  for (const nm of ['SpawnBurst', 'SpawnRing', 'SpawnBeam', 'SpawnArcChain', 'SpawnDebrisBurst']) fx[nm] = (...args) => lg(['fx', nm, ...args.map(A)])
  const st = { tool: null, pow: 6, towerOn: true }
  const ctx = createArsenalCtx({
    damage: dhost, state: st, isBoss: () => boss, rollCrit: () => [1.0, false], mainWall: () => null, fx,
    sfx: (n, o) => lg(['sfx', n, o && o.gain != null ? o.gain : false, o && o.pitch != null ? o.pitch : false]),
    shake: t => lg(['shake', t]), kickFov: d => lg(['kfov', d]), kickPitch: d => lg(['kpitch', d]),
    hitstop: s => lg(['hitstop', s]), slowmo: s => lg(['slowmo', s]),
    toast: (t, c, d) => lg(['toast', t, d]), float: (p, t, c, s) => lg(['float', A(p), t, s]), now: () => now,
    pullDebris: (c, r, s) => { lg(['pull', c.x, c.y, c.z, r, s]); return [2, 5] },
  })
  const rawDamage = ctx.Damage
  ctx.Damage = (...a) => { const n = rawDamage(...a); lg(['dmg', n, ctx.lastDamageInfo.damaged]); return n }
  const scene = new FxScene()
  setM4bEnv({
    scene, random: lcg(seed), clock: () => 0, towerState: () => null,
    spawnChip: (x, y, z, vx, vy, vz, size, mat, tone, spark) => lg(['chip', x, y, z, vx, vy, vz, size, mat, tone, spark]),
    spawnDust: (x, y, z, size, mat, vx, vy, vz) => lg(['dust', x, y, z, size, mat, vx, vy, vz]),
  })
  return {
    ctx, st, scene,
    setBoss(b) { boss = b },
    take() { const l = LOG; LOG = []; return l },
    tick(dt) { ArsenalSettle.beginFrame(); frame++; now += dt },
  }
}

function buildWalls(defs) {
  return defs.map(d => new Wall(d.ts()))
}

/** JSON 化（向量 → 数组、null 字段去掉，同 Lua json） */
function deepTs(v) {
  if (v === null || v === undefined) return undefined
  if (Array.isArray(v)) return v.map(deepTs)
  if (typeof v === 'object') {
    if ('x' in v && 'y' in v && 'z' in v && Object.keys(v).length === 3) return [v.x, v.y, v.z]
    const o = {}
    for (const k of Object.keys(v)) { const x = deepTs(v[k]); if (x !== undefined) o[k] = x }
    return o
  }
  return v
}

function runTs(id, wallDefs, ops, seed, protect = []) {
  ArsenalFrame._resetForTest()
  ArsenalSettle.clear()
  ArsenalShared._resetForTest()
  Shared._resetForTest()
  TowerArsenal._resetForTest()
  const walls = buildWalls(wallDefs)
  for (const i of protect) walls[i].protected = true
  const T = makeTs(walls, seed)
  const W = TowerArsenal.get(id)
  W.Clear()
  const ctx = T.ctx
  ArsenalFrame.onRetire = q => ArsenalSettle.onQuotaRetired(q)
  const setCtx = op => {
    ctx.origin = { x: op.o[0], y: op.o[1], z: op.o[2] }
    ctx.dir = { x: op.d[0], y: op.d[1], z: op.d[2] }
    ctx.muzzle = { x: ctx.origin.x + ctx.dir.x * 0.5, y: ctx.origin.y + ctx.dir.y * 0.5, z: ctx.origin.z + ctx.dir.z * 0.5 }
    ctx.level = ctx.lv = op.lv; ctx.isBoss = op.boss === true
    const b = ctx.boost
    b.dmg = op.b.dmg; b.radius = op.b.radius; b.range = op.b.range; b.shockMul = op.b.shockMul; b.power = op.b.power
    b.isCrit = op.b.crit; b.critMul = op.b.critMul; b.critRolled = true
    T.st.tool = W.tool; T.st.pow = op.b.power; T.st.towerOn = true
    T.setBoss(op.boss === true)
  }
  const res = []
  for (const op of ops) {
    if (op.k === 'fire') { setCtx(op); W.Fire(ctx, 0) }
    else if (op.k === 'skill') { setCtx(op); W.Skill(ctx) }
    else if (op.k === 'frame') {
      for (let i = 0; i < op.n; i++) {
        T.tick(op.dt)
        ctx.realDt = op.rdt ?? op.dt
        W.Update(op.dt, ctx)
        ArsenalSettle.flushSlicedSettle()
      }
    } else if (op.k === 'clear') W.Clear()
    res.push({
      log: T.take(), solid: walls.map(w => w.solid), used: ArsenalFrame.frameCellsUsed, maxUsed: ArsenalFrame.maxSlicedCells,
      q: ArsenalSettle.jobs().length, def: ArsenalSettle.deferredCount(), fx: dumpFxScene(T.scene), stats: deepTs(W.GetStats()), active: W.HasActive(),
    })
  }
  return { res }
}
function runLua(id, wallDefs, ops, seed, protect = []) {
  const walls = wallDefs.map((d, i) => `walls_[${i + 1}] = Wall.new(scene, ${d.lua})` + (protect.includes(i) ? `\nwalls_[${i + 1}].protected = true` : '')).join('\n')
  // 原版碎块格子表 pieceCells 用 pairs(d.pieceOf) 建（Wall.lua 第 317 行，碎块内先后不定）；233 按下标从小到大，对拍时把原版的也排成按下标（同 M4a）
  const norm = 'for _, w in ipairs(walls_) do if w.pieceCells then for _, l in pairs(w.pieceCells) do table.sort(l) end end end'
  return runTowerLua(LUA_PRE + LUA_ENV + C1 + '\n' + C2 + '\n' + C3 + '\n' + `${walls}\n${norm}\n` + LUA_SHARED +
    `lcg(${seed})\nW = require('Game.Arsenal.${id}'); V2.TowerArsenal.Register(W)\nW.Clear()\nlocal OPS = ${toLua(ops)}\n` + LUA_RUN, { stubs: false })
}

// ---------------------------------------------------------------- 楼和剧本
function boxDef(id, origin, cell, name) {
  const rec = runTowerLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('${id}')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
  origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }))`, { stubs: false })
  const o = origin ?? rec.origin
  return {
    lua: origin ? `(function() local bp = require('Game.Buildings').Get('${id}'); bp.origin = Vector3(${o[0]}, ${o[1]}, ${o[2]})` +
      (cell ? `; bp.cell = ${cell}; bp.name = '${name}'; bp.label = '${name}'` : '') + `; return bp end)()` : `require('Game.Buildings').Get('${id}')`,
    ts: () => ({
      name: name ?? rec.name, ...(name ? { label: name } : {}), nx: rec.nx, ny: rec.ny, nz: rec.nz, material: rec.material, patterns: Array.isArray(rec.patterns) ? {} : rec.patterns, seed: rec.seed,
      origin: { x: o[0], y: o[1], z: o[2] }, ...(cell ? { cell } : {}),
      build: set => { for (const r of rec.rec) set(r[0], r[1], r[2], r[3]) },
    }),
  }
}
const OLDHOUSE = boxDef('oldhouse')
const TOWER = boxDef('tower', [14, 0, 4])   // 24 米高的塔楼（核爆按楼高切层），挪到老房子东边
const SHACK = {
  lua: `require('Game.Synty').Blueprint('SM_Bld_House_01', { name = 'syn_shack', contract = true, seed = 11, materials = ${toLua(MAT_HOUSE)}, origin = Vector3(-34, 0, 1.5) })`,
  ts: () => S.blueprint('SM_Bld_House_01', { name: 'syn_shack', contract: true, seed: 11, materials: MAT_HOUSE, origin: { x: -34, y: 0, z: 1.5 } }),
}
const WALLS = [OLDHOUSE, SHACK, TOWER]
const probe = buildWalls(WALLS)
// 第二组楼（1c2e7b6 新逻辑）：0.5 米格老房子、1 米格小屋、架空在 14 米高的商店（≈ hotel3 塔楼 oy = 14）+ 它底下一栋地面小屋
const BIG_WALLS = [
  boxDef('oldhouse', [30, 0, -2], 0.5, 'oh05'),
  boxDef('shack', [-50, 0, 20], 1.0, 'sh10'),
  boxDef('shop', [0, 14, 40], 0.25, 'shopEl'),
  boxDef('shack', [0.5, 0, 40.5], 0.25, 'shGnd'),
]
const bigProbe = buildWalls(BIG_WALLS)

/** 站在楼外 dist 米、朝楼上随机一点（第 wi 栋）；yMax 限制瞄准高度 */
function aim(R, wi, dist, yMax = 3.5, walls = probe) {
  const [x0, y0, z0, x1, y1, z1] = walls[wi].bounds()
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const t = [x0 + (x1 - x0) * (0.2 + 0.6 * R()), y0 + Math.min(yMax, (y1 - y0)) * (0.15 + 0.7 * R()), z0 + (z1 - z0) * (0.2 + 0.6 * R())]
  const a = R() * Math.PI * 2
  const rad = Math.max(x1 - x0, z1 - z0) / 2 + dist
  const o = [cx + rad * Math.cos(a), 1.6, cz + rad * Math.sin(a)]
  const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]
  const l = Math.hypot(...d)
  return { o, d: d.map(x => x / l) }
}
const boost = (R, crit = false) => ({ dmg: [0.6, 1.0, 1.7, 3.2][Math.floor(R() * 4)], radius: [1.0, 1.15, 0.9][Math.floor(R() * 3)], range: [1.0, 1.2][Math.floor(R() * 2)], shockMul: [1.0, 1.3][Math.floor(R() * 2)], power: 6, crit, critMul: crit ? 2.0 : 1.0 })

/** 每把：Lv1 / 10 / 20 / 30 各几发普攻（等落地）+ 一次大招（持续体跑完，中间分段快照）；Lv20 那次大招在 Boss 层（60% 配额） */
function weaponOps(id, seed) {
  const R = lcg(seed)
  const ops = []
  const frames = (n, dt = 1 / 60, rdt) => ops.push({ k: 'frame', n, dt, ...(rdt ? { rdt } : {}) })
  const ultFrames = { nuke: [26, 8], black_hole: [26, 8], tornado: [34, 12], airstrike: [30, 9] }[id]
  for (const lv of [1, 10, 20, 30]) {
    for (let s = 0; s < 3; s++) {
      const wi = s === 2 ? 1 : 0
      const a = aim(R, wi, 3 + R() * 5)
      ops.push({ k: 'fire', ...a, lv, b: boost(R, s === 1) })
      for (let f = 0; f < 4; f++) frames(6)
    }
    const boss = lv === 20
    const a = id === 'tornado' ? aim(R, 0, 6, 2.5) : aim(R, lv === 30 ? 2 : 0, id === 'nuke' ? 8 : 5, 3)
    ops.push({ k: 'skill', ...a, lv, boss, b: boost(R, lv === 10) })
    // 大招放出去马上再打一发普攻（核爆 / 黑洞 / 龙卷风的持续体和普攻同时在场）
    frames(2)
    ops.push({ k: 'fire', ...aim(R, 0, 4), lv, boss, b: boost(R) })
    const [chunks, per] = ultFrames
    for (let c = 0; c < chunks; c++) {
      if (c === 3) frames(3, 0.0025, 1 / 60) // 顿帧：游戏时间 × 0.05，真实时间照走（核爆闪白按真实时间退）
      else frames(per, c % 5 === 4 ? 1 / 30 : 1 / 60)
    }
    // Lv30：场上最多 2 个黑洞 / 2 个龙卷风（Lv20 起），连放两次
    if (lv === 30 && (id === 'black_hole' || id === 'tornado')) {
      ops.push({ k: 'skill', ...aim(R, 0, 5, 2.5), lv, b: boost(R) })
      frames(10)
      ops.push({ k: 'skill', ...aim(R, 2, 5, 2.5), lv, b: boost(R) })
      frames(10)
      ops.push({ k: 'skill', ...aim(R, 0, 5, 2.5), lv, b: boost(R) })
      for (let c = 0; c < 16; c++) frames(10)
    }
  }
  // 没打中（朝天）+ 中途清掉
  ops.push({ k: 'fire', o: [0, 1.6, -30], d: [0, 0.6, 0.8], lv: 30, b: boost(R) })
  ops.push({ k: 'skill', o: [0, 1.6, -30], d: [0, 0.6, 0.8], lv: 30, b: boost(R) })
  frames(20)
  ops.push({ k: 'clear' })
  frames(5)
  return ops
}

const unitTo = (o, t) => { const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]; const l = Math.hypot(...d); return { o, d: d.map(x => x / l) } }

/**
 * 1c2e7b6 新逻辑剧本（第二组楼）：0.5 / 1 米格的楼普攻 + 大招（GridRadius 放宽半径、核爆切片球 / 层距、黑洞剥蚀 600 格、龙卷风 850 格），
 * 架空楼（站在 14 米高的裙楼上 / 站地上朝上：空袭立面从 oy + 1.4 分排、龙卷风从楼底面高度起）
 */
function bigOps(id, seed) {
  const R = lcg(seed)
  const ops = []
  const frames = (n, dt = 1 / 60) => ops.push({ k: 'frame', n, dt })
  const [chunks, per] = { nuke: [22, 8], black_hole: [24, 8], tornado: [30, 12], airstrike: [28, 9] }[id]
  const ult = () => { for (let c = 0; c < chunks; c++) frames(per, c % 5 === 4 ? 1 / 30 : 1 / 60) }
  for (const lv of [1, 30]) {
    for (const wi of [0, 1]) {
      for (let s = 0; s < 2; s++) {
        ops.push({ k: 'fire', ...aim(R, wi, 3 + R() * 4, 4.0, bigProbe), lv, b: boost(R, s === 1) })
        for (let f = 0; f < 4; f++) frames(6)
      }
      ops.push({ k: 'skill', ...aim(R, wi, id === 'nuke' ? 8 : 5, 3, bigProbe), lv, boss: lv === 30 && wi === 1, b: boost(R) })
      ult()
    }
  }
  const [x0, y0, z0, x1] = bigProbe[2].bounds()
  const cx = (x0 + x1) / 2
  ops.push({ k: 'skill', ...unitTo([cx + 0.2, y0 + 1.6, z0 - 6.0], [cx - 0.3, y0 + 1.5, z0 + 0.1]), lv: 30, b: boost(R) })   // 站裙楼上
  ult()
  ops.push({ k: 'fire', ...unitTo([cx + 0.2, y0 + 1.6, z0 - 6.0], [cx + 0.5, y0 + 1.2, z0 + 0.1]), lv: 10, b: boost(R) })
  for (let f = 0; f < 4; f++) frames(6)
  ops.push({ k: 'skill', ...unitTo([cx + 0.3, 1.6, z0 - 6.0], [cx, y0 + 1.0, z0 + 0.1]), lv: 20, b: boost(R) })            // 站地上朝上
  ult()
  ops.push({ k: 'clear' })
  frames(3)
  return ops
}

function compare(name, T, L) {
  const flat = (a, b, path) => {
    if (typeof a === 'number') return near(a, b, 1e-9, path)
    if (Array.isArray(a)) {
      const bb = Array.isArray(b) ? b : (b && typeof b === 'object' && Object.keys(b).length === 0 ? [] : b)
      assert.ok(Array.isArray(bb), path + ' 类型：' + JSON.stringify(b)?.slice(0, 200))
      assert.equal(a.length, bb.length, path + ' 长度\n233：' + JSON.stringify(a).slice(0, 900) + '\n原版：' + JSON.stringify(bb).slice(0, 900))
      a.forEach((x, i) => flat(x, bb[i], `${path}[${i}]`))
      return
    }
    if (a && typeof a === 'object') {
      const bo = (Array.isArray(b) && b.length === 0) ? {} : b
      for (const k of Object.keys(a)) flat(a[k], bo[k], `${path}.${k}`)
      for (const k of Object.keys(bo || {})) assert.ok(k in a, `${path}.${k} 原版有、233 没有`)
      return
    }
    assert.equal(a, b, path)
  }
  for (let k = 0; k < T.res.length; k++) flat(T.res[k], L.res[k], `${name} 第 ${k} 步`)
}

let maxFrameUsed = 0, spawns = 0, dmgCalls = 0, fxNodesPeak = 0, chips = 0, pulls = 0
const stat = T => {
  for (const r of T.res) {
    maxFrameUsed = Math.max(maxFrameUsed, r.maxUsed)
    fxNodesPeak = Math.max(fxNodesPeak, r.fx.length)
    for (const e of r.log) { if (e[0] === 'spawn') spawns += e[2]; if (e[0] === 'dmg') dmgCalls++; if (e[0] === 'chip') chips++; if (e[0] === 'pull') pulls++ }
  }
}
const IDS = ['black_hole', 'airstrike', 'tornado', 'nuke']
const summary = {}
IDS.forEach((id, i) => {
  const ops = weaponOps(id, 701 + i)
  const seed = 9100 + i
  const L = runLua(id, WALLS, ops, seed)
  const T = runTs(id, WALLS, ops, seed)
  compare(id, T, L)
  stat(T)
  const last = T.res[T.res.length - 1]
  const peakFx = Math.max(...T.res.map(r => r.fx.length))
  const st = T.res.reduce((m, r) => r.stats, null)
  summary[id] = { steps: ops.length, peakFx }
  console.log(`  ${id}：${ops.length} 步一致（特效节点峰值 ${peakFx}；三栋楼剩 ${last.solid.join(' / ')} 格）`)
  // 剧本确实走到了各自的大招机制
  const allStats = T.res.map(r => r.stats)
  const maxOf = k => Math.max(...allStats.map(s => s[k] ?? 0))
  if (id === 'nuke') {
    assert.ok(maxOf('nukesDetonated') >= 4 && maxOf('ringsProcessed') >= 20 && maxOf('secondWaves') >= 1, '核爆：引爆 / 分圈 / Lv30 二次冲击波都走到了')
    assert.ok(T.res.some(r => r.log.some(e => e[0] === 'flash')), '核爆：闪白')
  }
  if (id === 'black_hole') assert.ok(maxOf('implodes') >= 4 && maxOf('compressCount') >= 4 && maxOf('maxActiveHoles') === 2 && maxOf('erodeSteps') > 50, '黑洞：剥蚀 / 压缩 / 内爆 / Lv30 两个')
  if (id === 'tornado') assert.ok(maxOf('batchRuns') > 100 && maxOf('endBursts') >= 1 && maxOf('maxActiveCyclones') === 2, '龙卷风：批处理 / Lv30 终点爆开 / 两个')
  if (id === 'airstrike') assert.ok(maxOf('bombsExploded') >= 8 + 12 + 12 + 13 && maxOf('megaBombsExploded') >= 1 && maxOf('warnRingsCreated') > 40, '空袭：8 / 12 枚 + Lv30 巨弹 + 预警圈')
  void st
})
// 第二组楼：大体素 / 架空
const bigSeen = {}
IDS.forEach((id, i) => {
  const ops = bigOps(id, 801 + i)
  const seed = 9300 + i
  const L = runLua(id, BIG_WALLS, ops, seed)
  const T = runTs(id, BIG_WALLS, ops, seed)
  compare(id + '（大体素 / 架空）', T, L)
  stat(T)
  const last = T.res[T.res.length - 1]
  const cells = new Set(T.res.map(r => r.stats.lastTargetCell))
  bigSeen[id] = cells
  if (id === 'airstrike') {
    const ys = T.res.flatMap(r => (r.stats.lastBombTargets || []).map(p => p[1]))
    assert.ok(ys.some(y => y >= 15.4 - 1e-6) && ys.some(y => y < 6), `空袭：架空楼立面从 oy + 1.4 = 15.4 米起分排、地面楼照旧（航弹落点高度 ${Math.min(...ys).toFixed(2)}–${Math.max(...ys).toFixed(2)}）`)
  }
  if (id === 'tornado') {
    const ys = T.res.map(r => r.stats.lastEndPos && r.stats.lastEndPos[1]).filter(y => y != null)
    assert.ok(ys.some(y => y >= 14 - 1e-9 && y < 15), `龙卷风：站地上瞄架空楼，从楼底面 14 米起（终点高度 ${[...new Set(ys)].join(' / ')}）`)
  }
  console.log(`  ${id}（大体素 / 架空）：${ops.length} 步一致（目标格子 ${[...cells].join(' / ')}；四栋楼剩 ${last.solid.join(' / ')} 格）`)
})
for (const id of IDS) assert.ok(bigSeen[id].has(0.5) && bigSeen[id].has(1), `${id}：0.5 / 1 米格的楼都打到了（GridRadius）`)
// 龙卷风碰到保留楼：沿表面切向滑行、不拆它（老房子当保留楼，从外面斜着放过去）
{
  const R = lcg(777)
  const ops = []
  const [x0, , z0, x1, , z1] = probe[0].bounds()
  for (const [ox, oz, tx, tz] of [[x0 - 7, (z0 + z1) / 2 - 1.2, x1, (z0 + z1) / 2 + 0.8], [(x0 + x1) / 2 + 1, z0 - 7, (x0 + x1) / 2 - 1.5, z1]]) {
    const d = [tx - ox, 0, tz - oz], l = Math.hypot(...d)
    // 伤害压到拆不动（保留楼墙面完好，风柱的前向射线才打得到它）
    ops.push({ k: 'skill', o: [ox, 1.6, oz], d: d.map(x => x / l), lv: 20, b: { ...boost(R), dmg: 0.01 } })
    for (let c = 0; c < 24; c++) ops.push({ k: 'frame', n: 10, dt: 1 / 60 })
  }
  const L = runLua('tornado', WALLS, ops, 9200, [0])
  const T = runTs('tornado', WALLS, ops, 9200, [0])
  compare('龙卷风遇保留楼', T, L)
  stat(T)
  // 第一次放出去 4 秒后：直走该在 o + d × (2.5 + 走过的路)；碰到保留楼改成沿墙面切向走，位置偏开直线
  const op0 = ops[0], st0 = T.res[24].stats
  const dd = 2.5 + st0.lastTravelDist
  const straight = [op0.o[0] + op0.d[0] * dd, op0.o[2] + op0.d[2] * dd]
  const off = Math.hypot(st0.lastEndPos[0] - straight[0], st0.lastEndPos[2] - straight[1])
  assert.ok(off > 0.5 && Math.abs(st0.lastTravelDist - 3.8 * 4) < 0.1, `碰到保留楼沿表面滑行（偏开直线 ${off.toFixed(2)} 米，走了 ${st0.lastTravelDist.toFixed(2)} 米）`)
  console.log(`  tornado 遇保留楼：${ops.length} 步一致（沿墙面滑行，终点偏开直线 ${off.toFixed(1)} 米）`)
}
assert.ok(maxFrameUsed <= 3000, `单帧 ≤3000 格（实测 ${maxFrameUsed}）`)
assert.ok(spawns > 1000 && dmgCalls > 500 && chips > 300 && pulls > 50, `剧本确实打出了东西（塌落 ${spawns} 格、Damage ${dmgCalls} 次、碎屑 ${chips}、吸渣 ${pulls}）`)
console.log(`tower-arsenal-m4b ok：4 把双模超武（普攻 + 大招 + 持续体）+ _shared.lua 与原版 1c2e7b6 逐步一致（Damage ${dmgCalls} 次、分帧塌落 ${spawns} 格、碎屑 ${chips} 块、吸渣 ${pulls} 次、单帧最多 ${maxFrameUsed} 格、特效节点峰值 ${fxNodesPeak}）`)
