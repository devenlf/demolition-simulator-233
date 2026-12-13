// 爬塔 M4a 超级武器整条链对拍原版 2bf27d7（tools/parity/tower-pin.json）：
//   原版那边：真 Wall.lua 墙 + main.lua 抠出来的 ars_ 分帧塌落队列（第 1062–1427、1484–2040 行）+ ctx（ensureCtx 第 2042–2527 行）
//            + 真武器模块 Game/Arsenal/<id>.lua（chain_hammer / cluster_gun / flail / railgun / quake_piler，经 TowerArsenal.Register 规范化）；
//   233 那边：wall.ts + game/tower/arsenal/settle.ts（ArsenalSettle）+ damage.ts / ctx.ts + 注册表里装好的 5 个武器模块。
// 同一套剧本（站位、朝向、等级、boost 倍率、蓄力 / 收回、帧推进 dt）两边各跑一遍，每一步比：
//   特效调用（SpawnBurst / Ring / Beam / ArcChain / DebrisBurst 的全部参数）、音效、震屏 / 顿帧 / 镜头踢、飘字 / 提示、每次 Damage 打碎的格数、
//   喷碎渣（scatter）、Props.DamageSphere、分帧塌落掉下来的批次（Collapse.Spawn 的格数 + 配额来源）、塌落飘字（emitCollapseFeedback）、
//   每栋墙剩余实心格、这一帧用掉的格数（≤ 3000 预算）、队列长度、挂着的 deferSettle 数。
// 另一组剧本直接调 ctx.Damage / ctx.Settle 带配额句柄（Boss 60% 那种用法）：配额用完截断、作废、Settle 按配额上限分帧。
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
])
const { Wall, TowerArsenal, ArsenalFrame, ArsenalSettle, createArsenalCtx } = S

const mainLines = readFileSync(join(TOWER_MAKER, 'scripts/main.lua'), 'utf8').split('\n')
const chunk = (a, b) => mainLines.slice(a - 1, b).join('\n')
const C1 = chunk(1062, 1427)   // ars_ 表 … expandPiecesCapped
const C2 = chunk(1484, 2040)   // damageWallSelective … finishHit
const C3 = chunk(2042, 2527)   // ensureCtx
assert.ok(C1.startsWith('ars_ = {') && C1.includes('function ars_.expandPiecesCapped'), 'main.lua 行号变了：ars_ 片段')
assert.ok(C2.includes('local function damageWallSelective') && C2.trim().endsWith('end') && C2.includes('function ars_.finishHit'), 'main.lua 行号变了：damageWallSelective / finishHit')
assert.ok(C3.startsWith('function ars_.ensureCtx()') && C3.trim().endsWith('end'), 'main.lua 行号变了：ensureCtx')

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
local QT = {}
local function QTAG(q) if q == nil then return 'nil' end QT[#QT + 1] = QT[#QT + 1] return q.tag or '?' end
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
local District = { DependentsOf = function() return {} end, Wake = function() end }
local Props = { DamageSphere = function(x, y, z, r, d, p) lg({ 'props', x, y, z, r, d, p }) end, Raycast = function() return nil end }
local Crates = { SetPlayerHit = function() end, NoteTrialCells = function() end }
local State = { stats = {}, ToolDef = function() return nil end }
local Player = {
  x = 0, y = 0, z = 0, eye = 1.6,
  AddTrauma = function(t) lg({ 'shake', t }) end, KickFov = function(d) lg({ 'kfov', d }) end, KickPitch = function(d) lg({ 'kpitch', d }) end,
}
local Hud = { GOLD = 'gold', WARN = 'warn', Toast = function(t, c, d) lg({ 'toast', t, d }) end, Float = function(p, t, c, s) lg({ 'float', A(p), t, s }) end }
local Sfx = { Play = function(n, o) lg({ 'sfx', n, o and o.gain or false }) end }
local Debris = {}
local Tools = {}
local function aimRay() return nil end
local Fx = { Root = function() return nil end }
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
  Tower = { Active = function() return true end, InTransit = function() return false end, MaxStat = function() end, RollCrit = function() return 1.0, false end },
  Training = { Note = function() end },
  TowerFx = Fx,
}
`
const LUA_RUN = `
local ctx = ars_.ensureCtx()
ctx.Hitstop = function(s) lg({ 'hitstop', s }) end
ctx.Slowmo = function(s) lg({ 'slowmo', s }) end
local rawDamage = ctx.Damage
ctx.Damage = function(...) local n, info = rawDamage(...) lg({ 'dmg', n, info.damaged }) return n, info end
local quotas = {}
local function setCtx(op)
  ctx.origin = Vector3(op.o[1], op.o[2], op.o[3])
  ctx.dir = Vector3(op.d[1], op.d[2], op.d[3])
  ctx.muzzle = ctx.origin + ctx.dir * 0.5
  ctx.level, ctx.lv, ctx.isBoss = op.lv, op.lv, false
  local b = ctx.boost
  b.dmg, b.radius, b.range, b.shockMul, b.power = op.b.dmg, op.b.radius, op.b.range, op.b.shockMul, op.b.power
  b.isCrit, b.critMul, b.critRolled = op.b.crit, op.b.critMul, true
  ars_.tool, ars_.pow, ars_.towerOn, ars_.isBoss = W.tool, op.b.power, true, false
end
local function snap()
  local s = {}
  for i, w in ipairs(walls_) do s[i] = w.solid end
  local dn = 0
  for _, t in pairs(ars_.deferred) do for _ in pairs(t) do dn = dn + 1 end end
  local log = LOG
  LOG = {}
  return { log = log, solid = s, used = ars_.frameCellsUsed, maxUsed = ars_.maxSlicedCells, q = #ars_.sliced, def = dn }
end
local res = {}
for k, op in ipairs(OPS) do
  if op.k == 'fire' then setCtx(op); W.Fire(ctx, op.charge)
  elseif op.k == 'swing' then setCtx(op); W.Swing(ctx, op.charge)
  elseif op.k == 'frame' then
    for i = 1, op.n do
      ars_.beginFrame()
      frame_ = frame_ + 1
      arsenalTime_ = arsenalTime_ + op.dt
      if W.Update then W.Update(op.dt, ctx) end
      ars_.flushSlicedSettle()
    end
  elseif op.k == 'clear' then W.Clear()
  elseif op.k == 'quota' then quotas[op.tag] = ctx.BeginQuota(op.cap, 'test'); quotas[op.tag].tag = op.tag
  elseif op.k == 'retire' then ars_.retireQuota(quotas[op.tag])
  elseif op.k == 'dmg' then
    setCtx(op)
    local o = op.opts
    ctx.Damage(op.p[1], op.p[2], op.p[3], op.r, op.dmg, op.b.power, { maxCells = o.maxCells, deferSettle = o.defer, noScatter = o.noScatter, quota = o.quota and quotas[o.quota] or nil })
  elseif op.k == 'settle' then
    local arg = op.max
    if op.quota then arg = { maxCells = op.max, quota = quotas[op.quota] } end
    local a, b = ctx.Settle(op.all and walls_ or nil, arg)
    lg({ 'settle', a, b })
  elseif op.k == 'begin' then ars_.beginFrame(); frame_ = frame_ + 1
  elseif op.k == 'flush' then lg({ 'flush', ars_.flushSlicedSettle(op.max) })
  end
  res[k] = snap()
end
local qs = {}
for tag, q in pairs(quotas) do qs[tag] = { q.used, q.retired and 1 or 0 } end
print(json({ res = res, quotas = qs }))
`

// ---------------------------------------------------------------- 233 这边
function makeTs(walls) {
  let LOG = []
  const A = v => (v === undefined || v === null ? false : (Array.isArray(v) ? [...v] : (typeof v === 'object' && 'x' in v ? [v.x, v.y, v.z] : v)))
  const lg = e => LOG.push(e)
  const host = {
    towerOn: () => true, frame: () => frame, clock: () => 0, isLive: w => walls.includes(w),
    tryToppleMain: () => false, checkMainCleared: () => {}, dependentsOf: () => [],
    spawnFallen: (w, slice, q) => lg(['spawn', w.name, slice.length, q ? q.tag : 'nil']),
    collapseFeedback: (w, cells, showCount, doFloat, doToast) => { lg(['fb', w.name, cells.length, showCount, doFloat !== false, doToast !== false]); return false },
    noteBigCollapse: () => {}, scatter: (w, d, nx, ny, nz, p01, vm) => lg(['scatter', w.name, d.length, ny, p01, vm]),
    afterHit: () => {}, clearPendingSettle: () => {}, shakeMinCells: 30, blockSize: 8,
  }
  let frame = 0, now = 0
  ArsenalSettle.setHost(host)
  const dhost = {
    walls: () => walls, inTransit: () => false, isCurrentPlotWall: () => true, wake: () => {},
    loadStoreys: (w, ix, iy, iz) => (iy % 7) * 0.35,
    loadPenalty: (s) => (s <= 0 ? [1.0, 0] : [Math.max(0.6, 1.0 / (1.0 + 0.1 * s)), s >= 2.0 ? 1 : 0]),
    finishTransit: () => {}, propsDamageSphere: (x, y, z, r, d, p) => lg(['props', x, y, z, r, d, p]),
    noteTrial: () => {}, noteBestHit: () => {}, bumpCombo: () => {},
  }
  const fx = { Root: () => null, ScreenFlash: () => {} }
  for (const nm of ['SpawnBurst', 'SpawnRing', 'SpawnBeam', 'SpawnArcChain', 'SpawnDebrisBurst']) fx[nm] = (...args) => lg(['fx', nm, ...args.map(A)])
  const st = { tool: null, pow: 6, towerOn: true }
  const ctx = createArsenalCtx({
    damage: dhost, state: st, isBoss: () => false, rollCrit: () => [1.0, false], mainWall: () => null, fx,
    sfx: (n, o) => lg(['sfx', n, o && o.gain != null ? o.gain : false]),
    shake: t => lg(['shake', t]), kickFov: d => lg(['kfov', d]), kickPitch: d => lg(['kpitch', d]),
    hitstop: s => lg(['hitstop', s]), slowmo: s => lg(['slowmo', s]),
    toast: (t, c, d) => lg(['toast', t, d]), float: (p, t, c, s) => lg(['float', A(p), t, s]), now: () => now,
  })
  const rawDamage = ctx.Damage
  ctx.Damage = (...a) => { const n = rawDamage(...a); lg(['dmg', n, ctx.lastDamageInfo.damaged]); return n }
  return {
    ctx, st,
    take() { const l = LOG; LOG = []; return l },
    push: lg,
    tick(dt) { ArsenalSettle.beginFrame(); frame++; now += dt },
    begin() { ArsenalSettle.beginFrame(); frame++ },
  }
}

function buildWalls(defs) {
  return defs.map(d => new Wall(d.ts()))
}

function runTs(id, wallDefs, ops) {
  ArsenalFrame._resetForTest()
  ArsenalSettle.clear()
  TowerArsenal._resetForTest()
  const walls = buildWalls(wallDefs)
  const W = id ? TowerArsenal.get(id) : TowerArsenal.get('chain_hammer')
  if (W && W.Clear) W.Clear()
  const T = makeTs(walls)
  const ctx = T.ctx
  // ArsenalFrame.onRetire 每次 _resetForTest 清掉了，接回队列
  ArsenalFrame.onRetire = q => ArsenalSettle.onQuotaRetired(q)
  const quotas = {}
  const setCtx = op => {
    ctx.origin = { x: op.o[0], y: op.o[1], z: op.o[2] }
    ctx.dir = { x: op.d[0], y: op.d[1], z: op.d[2] }
    ctx.muzzle = { x: ctx.origin.x + ctx.dir.x * 0.5, y: ctx.origin.y + ctx.dir.y * 0.5, z: ctx.origin.z + ctx.dir.z * 0.5 }
    ctx.level = ctx.lv = op.lv; ctx.isBoss = false
    const b = ctx.boost
    b.dmg = op.b.dmg; b.radius = op.b.radius; b.range = op.b.range; b.shockMul = op.b.shockMul; b.power = op.b.power
    b.isCrit = op.b.crit; b.critMul = op.b.critMul; b.critRolled = true
    T.st.tool = W.tool; T.st.pow = op.b.power; T.st.towerOn = true
  }
  const res = []
  for (const op of ops) {
    if (op.k === 'fire') { setCtx(op); W.Fire(ctx, op.charge) }
    else if (op.k === 'swing') { setCtx(op); W.Swing(ctx, op.charge) }
    else if (op.k === 'frame') {
      for (let i = 0; i < op.n; i++) {
        T.tick(op.dt)
        if (W.Update) W.Update(op.dt, ctx)
        ArsenalSettle.flushSlicedSettle()
      }
    } else if (op.k === 'clear') W.Clear()
    else if (op.k === 'quota') { quotas[op.tag] = ctx.BeginQuota(op.cap, 'test'); quotas[op.tag].tag = op.tag }
    else if (op.k === 'retire') ArsenalFrame.retireQuota(quotas[op.tag])
    else if (op.k === 'dmg') {
      setCtx(op)
      const o = op.opts
      ctx.Damage(op.p[0], op.p[1], op.p[2], op.r, op.dmg, op.b.power, { maxCells: o.maxCells, deferSettle: o.defer, noScatter: o.noScatter, quota: o.quota ? quotas[o.quota] : null })
    } else if (op.k === 'settle') {
      const arg = op.quota ? { maxCells: op.max, quota: quotas[op.quota] } : op.max
      const [a, b] = ctx.Settle(op.all ? walls : null, arg)
      T.push(['settle', a, b])
    } else if (op.k === 'begin') T.begin()
    else if (op.k === 'flush') T.push(['flush', ArsenalSettle.flushSlicedSettle(op.max)])
    const dn = ArsenalSettle.deferredCount()
    res.push({ log: T.take(), solid: walls.map(w => w.solid), used: ArsenalFrame.frameCellsUsed, maxUsed: ArsenalFrame.maxSlicedCells, q: ArsenalSettle.jobs().length, def: dn })
  }
  const qs = {}
  for (const tag of Object.keys(quotas)) qs[tag] = [quotas[tag].used, quotas[tag].retired ? 1 : 0]
  return { res, quotas: qs }
}
function runLua(id, wallDefs, ops) {
  const walls = wallDefs.map((d, i) => `walls_[${i + 1}] = Wall.new(scene, ${d.lua})`).join('\n')
  const wsel = id ? `W = require('Game.Arsenal.${id}'); V2.TowerArsenal.Register(W)` : `W = require('Game.Arsenal.chain_hammer'); V2.TowerArsenal.Register(W)`
  // 原版碎块格子表 pieceCells 用 pairs(d.pieceOf) 建（Wall.lua 第 317 行，碎块内先后不定）；233 按下标从小到大。
  // 超武每次 Damage 都带 maxCells，截断常落在碎块中途，先后不同就会掉不同的格子——对拍时把原版的也排成按下标
  const norm = 'for _, w in ipairs(walls_) do if w.pieceCells then for _, l in pairs(w.pieceCells) do table.sort(l) end end end'
  return runTowerLua(LUA_PRE + LUA_ENV + C1 + '\n' + C2 + '\n' + C3 + '\n' + `${walls}\n${norm}\nlocal W\n${wsel}\nif W.Clear then W.Clear() end\nlocal OPS = ${toLua(ops)}\n` + LUA_RUN, { stubs: false })
}

// ---------------------------------------------------------------- 楼和剧本
const OLDHOUSE = {
  lua: `require('Game.Buildings').Get('oldhouse')`,
  ts: null, // 下面按原版导出的格子填
}
const SHACK = {
  lua: `require('Game.Synty').Blueprint('SM_Bld_House_01', { name = 'syn_shack', contract = true, seed = 11, materials = ${toLua(MAT_HOUSE)}, origin = Vector3(-34, 0, 1.5) })`,
  ts: () => S.blueprint('SM_Bld_House_01', { name: 'syn_shack', contract: true, seed: 11, materials: MAT_HOUSE, origin: { x: -34, y: 0, z: 1.5 } }),
}
{
  const rec = runTowerLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('oldhouse')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
  origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }))`, { stubs: false })
  OLDHOUSE.ts = () => ({
    name: rec.name, nx: rec.nx, ny: rec.ny, nz: rec.nz, material: rec.material, patterns: Array.isArray(rec.patterns) ? {} : rec.patterns, seed: rec.seed,
    origin: { x: rec.origin[0], y: rec.origin[1], z: rec.origin[2] },
    build: set => { for (const r of rec.rec) set(r[0], r[1], r[2], r[3]) },
  })
}
const WALLS = [OLDHOUSE, SHACK]
const probe = buildWalls(WALLS)

/** 站在楼外 dist 米、朝楼上随机一点（第 wi 栋） */
function aim(R, wi, dist, yMax = 3.5) {
  const [x0, y0, z0, x1, y1, z1] = probe[wi].bounds()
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

function weaponOps(id, seed) {
  const R = lcg(seed)
  const ops = []
  const frames = (n, dt = 1 / 60) => ops.push({ k: 'frame', n, dt })
  for (const lv of [1, 10, 20, 30]) {
    for (let s = 0; s < 4; s++) {
      const wi = s === 3 ? 1 : 0
      const dist = id === 'quake_piler' ? 2 + R() * 3 : (id === 'flail' ? 1.0 + R() * 2 : 2 + R() * 6)
      const a = aim(R, wi, dist)
      const b = boost(R, s === 1)
      if (id === 'flail') {
        ops.push({ k: 'swing', ...a, lv, b, charge: 1.0 }, { k: 'fire', ...a, lv, b, charge: 1.0 })
        frames(3)
        ops.push({ k: 'swing', ...a, lv, b, charge: -1.0 }, { k: 'fire', ...a, lv, b, charge: -1.0 })
      } else if (id === 'railgun') {
        ops.push({ k: 'swing', ...a, lv, b, charge: 0.5 }, { k: 'fire', ...a, lv, b, charge: [0.2, 0.6, 1.0, 1.0][s] })
      } else {
        ops.push({ k: 'swing', ...a, lv, b, charge: 1.0 }, { k: 'fire', ...a, lv, b, charge: 0 })
      }
      frames(id === 'cluster_gun' ? 8 : 2)
    }
    if (id === 'cluster_gun') {
      // 打空弹匣（装弹中）、连射一串让它们连环引爆
      const a = aim(R, 0, 4)
      for (let s = 0; s < 12; s++) { ops.push({ k: 'fire', ...a, lv, b: boost(R) }); frames(1) }
      frames(90)
    }
    frames(id === 'quake_piler' ? 80 : 30, 1 / 30)
  }
  // 没打中（朝天）
  ops.push({ k: 'fire', o: [0, 1.6, -30], d: [0, 0.6, 0.8], lv: 30, b: boost(R), charge: 1.0 })
  frames(20)
  ops.push({ k: 'clear' })
  frames(5)
  return ops
}

function quotaOps(seed) {
  const R = lcg(seed)
  const ops = []
  const pt = wi => { const [x0, y0, z0, x1, y1, z1] = probe[wi].bounds(); return [x0 + (x1 - x0) * R(), y0 + 0.3 + 2.5 * R(), z0 + (z1 - z0) * R()] }
  const dmg = (wi, opts) => ({ k: 'dmg', o: [0, 1.6, 0], d: [0, 0, 1], lv: 1, b: boost(R), p: pt(wi), r: 1.2 + R() * 1.6, dmg: 200, opts })
  ops.push({ k: 'begin' }, { k: 'quota', tag: 'q1', cap: 700 })
  for (let i = 0; i < 6; i++) ops.push(dmg(0, { maxCells: 160, defer: true, quota: 'q1' }))
  ops.push({ k: 'frame', n: 4, dt: 1 / 60 })
  ops.push({ k: 'settle', all: true, max: 300, quota: 'q1' }, { k: 'begin' }, { k: 'settle', all: true, max: 2600, quota: 'q1' })
  ops.push({ k: 'frame', n: 6, dt: 1 / 60 })
  ops.push({ k: 'quota', tag: 'q2', cap: 5000 })
  for (let i = 0; i < 4; i++) ops.push(dmg(1, { defer: i % 2 === 0, quota: 'q2', noScatter: i === 3 }))
  ops.push({ k: 'frame', n: 2, dt: 1 / 60 }, { k: 'retire', tag: 'q2' }, { k: 'frame', n: 4, dt: 1 / 60 })
  for (let i = 0; i < 5; i++) ops.push(dmg(0, { maxCells: 2000, defer: false }))
  ops.push({ k: 'begin' }, { k: 'flush', max: 900 }, { k: 'flush', max: null }, { k: 'frame', n: 12, dt: 1 / 60 })
  ops.push({ k: 'begin' }, { k: 'settle', all: false, max: 0 }, { k: 'settle', all: false, max: null })
  for (let i = 0; i < 3; i++) ops.push(dmg(1, { maxCells: 4000, defer: true }))
  ops.push({ k: 'frame', n: 20, dt: 1 / 60 })
  return ops
}

function compare(name, T, L) {
  const flat = (a, b, path) => {
    if (typeof a === 'number') return near(a, b, 1e-9, path)
    if (Array.isArray(a)) {
      const bb = Array.isArray(b) ? b : (b && typeof b === 'object' && Object.keys(b).length === 0 ? [] : b)
      assert.ok(Array.isArray(bb), path + ' 类型：' + JSON.stringify(b)?.slice(0, 200))
      assert.equal(a.length, bb.length, path + ' 长度\n233：' + JSON.stringify(a).slice(0, 600) + '\n原版：' + JSON.stringify(bb).slice(0, 600))
      a.forEach((x, i) => flat(x, bb[i], `${path}[${i}]`))
      return
    }
    if (a && typeof a === 'object') {
      for (const k of Object.keys(a)) flat(a[k], b[k], `${path}.${k}`)
      return
    }
    assert.equal(a, b, path)
  }
  for (let k = 0; k < T.res.length; k++) flat(T.res[k], L.res[k], `${name} 第 ${k} 步`)
  flat(T.quotas, Array.isArray(L.quotas) ? {} : L.quotas, `${name} 配额`)
}

let maxFrameUsed = 0, spawns = 0, fxCalls = 0, dmgCalls = 0
const stat = T => {
  for (const r of T.res) {
    maxFrameUsed = Math.max(maxFrameUsed, r.maxUsed)
    for (const e of r.log) { if (e[0] === 'spawn') spawns += e[2]; if (e[0] === 'fx') fxCalls++; if (e[0] === 'dmg') dmgCalls++ }
  }
}
const IDS = ['chain_hammer', 'cluster_gun', 'flail', 'railgun', 'quake_piler']
IDS.forEach((id, i) => {
  const ops = weaponOps(id, 501 + i)
  const L = runLua(id, WALLS, ops)
  const T = runTs(id, WALLS, ops)
  compare(id, T, L)
  stat(T)
  const last = T.res[T.res.length - 1]
  console.log(`  ${id}：${ops.length} 步一致（两栋楼剩 ${last.solid.join(' / ')} 格）`)
})
{
  const ops = quotaOps(77)
  const L = runLua(null, WALLS, ops)
  const T = runTs(null, WALLS, ops)
  compare('配额', T, L)
  stat(T)
  console.log(`  配额剧本：${ops.length} 步一致（配额 ${JSON.stringify(T.quotas)}）`)
}
assert.ok(maxFrameUsed <= 3000, `单帧 ≤3000 格（实测 ${maxFrameUsed}）`)
assert.ok(spawns > 1000 && fxCalls > 300 && dmgCalls > 300, '剧本确实打出了东西')
console.log(`tower-arsenal-m4a ok：5 把单发超武 + ctx + 分帧塌落队列与原版 2bf27d7 逐步一致（特效 ${fxCalls} 次、Damage ${dmgCalls} 次、分帧塌落 ${spawns} 格、单帧最多 ${maxFrameUsed} 格）`)
