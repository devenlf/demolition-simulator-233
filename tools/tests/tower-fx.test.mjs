// 爬塔武器特效（assets/scripts/game/art/tower-fx.ts ≈ 原版 Game/TowerFx.lua 1c2e7b6）：
//   1. 和原版逐帧对拍（本机 lua 原样跑 TowerFx.lua，tools/parity/art-urho.lua 提供节点 / 材质 / 四元数）：
//      程序圆环网格；每帧 spawn 之后、update 之后两个时刻的全部实例（位置 / 旋转 / 缩放 / 模型 / 材质）；
//      碎屑 / 粉尘调用参数、屏闪、震裂区 onPulse（含回调里再 spawn / clear 的重入）、地面查找参数、计数与 DebugState
//   2. 原版震裂区 onPulse 实际次数（各种帧间隔）
//   3. 单测：每种 spawn 的实例数 / 模型 / 材质、寿命结束不可见、上限淘汰、蓄满屏闪、clear、list 长度峰值、对象复用（不新建实例）
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { arr, close, cmpGeom, cmpInst, lcg, luaLit } from './_art-cmp.mjs'

const A = await load(['assets/scripts/game/art/tower-fx', 'assets/scripts/render/model-geo'])
const K = await load(['assets/scripts/game/art/meshkit'])
const { TowerFx: fx, TOWER_MATS: MATS, TOWER_FX_LIMITS: LIM, towerRingGeometry, modelGeo } = A
const report = []

// ---------------------------------------------------------------- 命令（JS / Lua 两边同一份脚本）
// 下标（JS 0 基）：
//   ['init'] / ['clear']
//   ['swing', sx,sy,sz, dx,dy,dz, charged]                 ['hammer', px,py,pz, nx,ny,nz, radius, charged, matKey]
//   ['hit', px,py,pz, radius, charged]                      ['sub', px,py,pz, radius]
//   ['shock', px,py,pz, radius, nx,ny,nz]                   ['quake', px,py,pz, radius, dur, interval, pulseMode]
//   ['arc', ax,ay,az, bx,by,bz]                             ['burst', px,py,pz, maxR, color, life]
//   ['ring', px,py,pz, maxR, color, life, rx,ry,rz(欧拉)]    ['beam', ax,ay,az, bx,by,bz, radius, color, life]
//   ['chain', ax,ay,az, bx,by,bz, color, segs, jitter, life] ['debris', px,py,pz, count, matKey, spark, speed]
// pulseMode：0 = 不给 onPulse；1 = 只记录；2 = 回调里 spawnBurst；3 = 回调里 clear；4 = 回调里再建一个震裂区（只一次）
const D = 1 / 60
const frames = []
const add = (dt, ...cmds) => frames.push([dt, cmds])
add(D, ['burst', 0, 1, 0], ['swing', 0, 1.6, 0, 0, 0, 1, true], ['debris', 0, 1, 2], ['init'])   // Init 前 spawn 不画，碎屑照喷
add(D, ['swing', 0, 1.6, 0, 0.2, -0.1, 1, false])
add(1 / 30, ['swing', 0, 1.6, 0, 0, 1, 0, true])                                                // 正上方：right 退化成 (1,0,0)
add(D, ['hammer', 0.3, 1.2, 4.92, 0, 0, -1, 1.1, false, 'brick'])
add(D)
add(D, ['hammer', -0.4, 1.8, 4.9, null, null, null, 0.5, true, null])                           // 无法线、半径夹到 0.6、蓄满
add(0.0025)                                                                                      // 顿帧
add(0.0025, ['hammer', 0.2, 2.9, 1.0, 0, -1, 0, 2.0, true, 'glass'])                             // 天花板（法线与 UP 反向）
add(0, ['hammer', 0, 1, 3, 0, 0, 0, 1.0, false, 'wood'], ['swing', 0, 1.6, 0, 0, 0, 0, false])   // 零法线、零方向
add(D, ['hit', 1, 1, 1, 3, true], ['hit', 1.5, 1, 1, 0.5, false])
add(D)
add(D, ['sub', 1, 1, 1, 1.08], ['sub', 2, 1.15, 0, null])
add(D)
add(D, ['shock', 0.5, 1.4, 5, 2.2, 0, 0, -1])                                                   // 竖墙：水平外移 0.38 找地面
add(D, ['shock', 6, 3, 2, 2.0, 0, -1, 0])                                                       // 天花板：下移；x > 4 地面查找返回 nil → 0.08
add(D, ['shock', 1, 0.5, 1, 0.9, null, null, null])                                             // 无法线、半径夹到 1.2
add(D, ['shock', 2, 0.1, 1, 3.0, 0.05, 0.99, 0.02])                                             // 地面：不外移
for (let k = 0; k < 3; k++) add(D)
add(D, ['quake', 0, 0.02, 3, 2.0, null, null, 1])                                               // 默认 3 秒 / 0.5 秒
add(D)
add(D, ['quake', 1, 1.2, 3, 1.5, 1.0, 0.3, 0])
add(D)
add(D, ['quake', 2, 0.5, 3, 1.0, 0.8, 0.12, 2])
add(D, ['quake', 3, 0.5, 3, 1.0, 0.8, 0.12, 4])
add(D, ['quake', 4, 0.5, 3, 1.2, 0.9, 0.1, 1])                                                  // 第 5 个：淘汰最老的
for (let k = 0; k < 8; k++) add(k % 3 === 0 ? 1 / 30 : D)
add(D, ['arc', 0, 1, 0, 1, 1.5, 0.5], ['arc', 0, 2, 0, 0, 1, 0], ['arc', 0, 1, 0, 0.01, 1.02, 0])   // 正下方 / 太短
add(D, ['burst', 0, 1, 2], ['burst', 1, 1, 2, 5, [0.3, 0.6], 0.01], ['burst', 2, 1, 2, 0.1, [0.2, 0.4, 0.9], 1.0],
  ['burst', 3, 1, 2, 0.5, [0.951, 0.5, 0.1], 0.2], ['burst', 4, 1, 2, 0.5, [0.954, 0.5, 0.1], 0.2])  // 同 %.2f 键沿用第一次的颜色
add(D, ...Array.from({ length: 26 }, (_, k) => ['burst', k * 0.1, 2, 0, 0.3 + k * 0.01, [0.9, 0.5 + k * 0.01, 0.1], 0.2]))
add(D, ['ring', 0, 1, 0], ['ring', 1, 2, 0, 0.1, [0.2, 0.8, 1.0], 0.5, 90, 0, 0])
add(D, ...Array.from({ length: 22 }, (_, k) => ['ring', k * 0.2, 1, 1, 1 + k * 0.1, null, 0.25 + k * 0.01, 10 * k, 5, 0]))
add(D, ['beam', 0, 1, 0, 0, 1, 5], ['beam', 0, 3, 0, 0, 1, 0], ['beam', 0, 1, 0, 0.01, 1.02, 0.01], ['beam', 0, 1, 0, 2, 0.5, 1, 0.2, [0.9], 0.4])
add(D, ...Array.from({ length: 26 }, (_, k) => ['beam', 0, 1, k * 0.1, 3, 1.2 + k * 0.05, k * 0.1, 0.05, null, 0.3]))
add(D, ['chain', 0, 1, 0, 2, 1.5, 1], ['chain', 0, 1, 0, 0, 3, 0, [1, 0.3, 0.2], 6, 0.6, 0.3], ['chain', 0, 1, 0, 1, 1, 1, null, 10],
  ['chain', 0, 1, 0, 1, 1, 0, null, 0], ['chain', 0, 1, 0, 1, 2, 0, null, 2.5, 0.1, 0.5], ['chain', 0, 1, 0, 0.05, 1, 0, null, 3, 0])
add(D, ...Array.from({ length: 6 }, (_, k) => ['chain', k, 1, 0, k, 3, 1, null, 6, 0.2, 0.25]))
add(D, ['debris', 0, 0.05, 0, 15, 'wood', true, 8], ['debris', 1, 1, 1, 0], ['debris', 1, 1, 1, 2.5, null, false, null])
for (let k = 0; k < 20; k++) add(k % 4 === 1 ? 1 / 30 : k === 7 ? 0.05 : D)
add(D, ['clear'])
add(D, ['hammer', 0, 1.5, 4.9, 0, 0, -1, 1.2, true, 'concrete'], ['shock', 0, 1.5, 4.9, 2.4, 0, 0, -1],
  ['quake', 0, 1.5, 4.9, 2.4, 3.0, 0.5, 1], ['swing', 0, 1.6, 0, 0, 0, 1, true])
for (let k = 0; k < 200; k++) add(k % 7 === 3 ? 1 / 30 : k % 23 === 5 ? 0.0025 : k === 50 ? 0.05 : k === 51 ? 0 : D)
add(D, ['quake', 0, 0, 0, 1, 1.0, 0.2, 3], ['burst', 0, 1, 0], ['beam', 0, 1, 0, 0, 2, 0], ['chain', 0, 1, 0, 1, 1, 1], ['swing', 0, 1.6, 0, 1, 0, 0, false])
for (let k = 0; k < 16; k++) add(D)
add(D, ['burst', 0, 1, 0], ['ring', 0, 1, 0], ['init'], ['beam', 0, 1, 0, 0, 2, 0])
for (let k = 0; k < 15; k++) add(D)

// ---------------------------------------------------------------- 1. 原版逐帧对拍
{
  const lua = runLua(`
require('art-urho')
math.random = Lcg(7)
local F = 0
local chips, dust, flashes, pulses, gcalls = {}, {}, {}, {}, {}
package.loaded['Game.Debris'] = {
  SpawnChip = function(...) chips[#chips + 1] = { F, ... } end,
  SpawnDust = function(...) dust[#dust + 1] = { F, ... } end,
}
local TowerFx = require('Game.TowerFx')
local scene = NewNode('Scene')
TowerFx.SetGroundFinder(function(x, y, z)
  gcalls[#gcalls + 1] = { F, x, y, z }
  if x > 4 then return nil end
  return y * 0.5 - 0.1
end)
TowerFx.SetFlashHandler(function(c, d, a) flashes[#flashes + 1] = { F, c, d, a } end)
local function mkPulse(mode)
  if mode == 0 or mode == nil then return nil end
  local done = false
  return function(x, y, z, r)
    pulses[#pulses + 1] = { F, mode, x, y, z, r }
    if mode == 2 then TowerFx.SpawnBurst(Vector3(x, y + 1, z), r * 0.3, { 0.9, 0.4, 0.1 }, 0.2)
    elseif mode == 3 then TowerFx.Clear()
    elseif mode == 4 and not done then done = true; TowerFx.SpawnQuakeZone(Vector3(x + 1, y, z), r * 0.5, 0.6, 0.2, nil) end
  end
end
local function V(c, i) if c[i] == nil then return nil end return Vector3(c[i], c[i + 1], c[i + 2]) end
local function run(c)
  local op = c[1]
  if op == 'init' then TowerFx.Init(scene)
  elseif op == 'clear' then TowerFx.Clear()
  elseif op == 'swing' then TowerFx.SpawnSwingTrail(V(c, 2), V(c, 5), c[8])
  elseif op == 'hammer' then TowerFx.SpawnHammerImpact(V(c, 2), V(c, 5), c[8], c[9], c[10])
  elseif op == 'hit' then TowerFx.SpawnHammerHit(V(c, 2), c[5], c[6])
  elseif op == 'sub' then TowerFx.SpawnSubExplosion(V(c, 2), c[5])
  elseif op == 'shock' then TowerFx.SpawnShockwave(V(c, 2), c[5], V(c, 6))
  elseif op == 'quake' then TowerFx.SpawnQuakeZone(V(c, 2), c[5], c[6], c[7], mkPulse(c[8]))
  elseif op == 'arc' then TowerFx.SpawnArc(V(c, 2), V(c, 5))
  elseif op == 'burst' then TowerFx.SpawnBurst(V(c, 2), c[5], c[6], c[7])
  elseif op == 'ring' then TowerFx.SpawnRing(V(c, 2), c[5], c[6], c[7], c[8] and Quaternion(c[8], c[9], c[10]) or nil)
  elseif op == 'beam' then TowerFx.SpawnBeam(V(c, 2), V(c, 5), c[8], c[9], c[10])
  elseif op == 'chain' then TowerFx.SpawnArcChain(V(c, 2), V(c, 5), c[8], c[9], c[10], c[11])
  elseif op == 'debris' then TowerFx.SpawnDebrisBurst(V(c, 2), c[5], c[6], c[7], c[8])
  else error('未知命令 ' .. tostring(op)) end
end
-- 一个节点的世界变换记录（子节点 = 父位置 + 父旋转·(父缩放 × 本地位置)，旋转相乘，缩放相乘）
local function rec(n, parent)
  local sm = n:GetComponent('StaticModel')
  local pos, rot, sc = n.position, n.rotation, n.scale
  if parent then
    pos = parent.position + parent.rotation * (parent.scale * n.position)
    rot = parent.rotation * n.rotation
    sc = parent.scale * n.scale
  end
  local model = sm.model.geoms and 'Ring' or sm.model.name:match('Models/(%a+)%.mdl')
  return { 1, pos.x, pos.y, pos.z, rot.w, rot.x, rot.y, rot.z, sc.x, sc.y, sc.z, DumpMat(sm.material), model, sm.castShadows }
end
local function snap()
  local out = {}
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'trails_')) do out[#out + 1] = rec(e.node) end
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'bursts_')) do out[#out + 1] = rec(e.node) end
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'shocks_')) do out[#out + 1] = rec(e.r1, e.node); out[#out + 1] = rec(e.r2, e.node) end
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'quakes_')) do out[#out + 1] = rec(e.rim, e.node); out[#out + 1] = rec(e.disc, e.node) end
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'arcs_')) do out[#out + 1] = rec(e.node) end
  for _, e in ipairs(FindUpvalue(TowerFx.Update, 'beams_')) do out[#out + 1] = rec(e.node) end
  return out
end
local res = {}
for f, fr in ipairs(${luaLit(frames)}) do
  F = f
  for _, c in ipairs(fr[2]) do run(c) end
  local pre = snap()
  TowerFx.Update(fr[1])
  res[f] = { pre = pre, post = snap(), counts = { TowerFx.Count(), TowerFx.QuakeCount(), TowerFx.ShockwaveCount() }, dbg = TowerFx.DebugState() }
end
local ring = FindUpvalue(TowerFx.SpawnRing, 'ringModel_').geoms[1]
print(json({ frames = res, chips = chips, dust = dust, flashes = flashes, pulses = pulses, gcalls = gcalls, ring = ring }))`)

  const ringTris = cmpGeom(towerRingGeometry(), lua.ring, '爬塔圆环网格')

  let F = 0
  const chips = [], dust = [], flashes = [], pulses = [], gcalls = []
  fx.setRandom(lcg(7))
  fx.setDebris({ spawnChip: (...a) => chips.push([F, ...a]), spawnDust: (...a) => dust.push([F, ...a]) })
  fx.setGroundFinder((x, y, z) => { gcalls.push([F, x, y, z]); return x > 4 ? null : y * 0.5 - 0.1 })
  fx.setFlashHandler((c, d, a) => flashes.push([F, c, d, a]))
  const mkPulse = mode => {
    if (!mode) return null
    let done = false
    return (x, y, z, r) => {
      pulses.push([F, mode, x, y, z, r])
      if (mode === 2) fx.spawnBurst({ x, y: y + 1, z }, r * 0.3, [0.9, 0.4, 0.1], 0.2)
      else if (mode === 3) fx.clear()
      else if (mode === 4 && !done) { done = true; fx.spawnQuakeZone({ x: x + 1, y, z }, r * 0.5, 0.6, 0.2, null) }
    }
  }
  const V = (c, i) => (c[i] === null || c[i] === undefined ? null : { x: c[i], y: c[i + 1], z: c[i + 2] })
  const run = c => {
    switch (c[0]) {
      case 'init': fx.init(); break
      case 'clear': fx.clear(); break
      case 'swing': fx.spawnSwingTrail(V(c, 1), V(c, 4), c[7]); break
      case 'hammer': fx.spawnHammerImpact(V(c, 1), V(c, 4), c[7], c[8], c[9]); break
      case 'hit': fx.spawnHammerHit(V(c, 1), c[4], c[5]); break
      case 'sub': fx.spawnSubExplosion(V(c, 1), c[4]); break
      case 'shock': fx.spawnShockwave(V(c, 1), c[4], V(c, 5)); break
      case 'quake': fx.spawnQuakeZone(V(c, 1), c[4], c[5], c[6], mkPulse(c[7])); break
      case 'arc': fx.spawnArc(V(c, 1), V(c, 4)); break
      case 'burst': fx.spawnBurst(V(c, 1), c[4], c[5], c[6]); break
      case 'ring': fx.spawnRing(V(c, 1), c[4], c[5], c[6], c[7] === null || c[7] === undefined ? null : K.euler(c[7], c[8], c[9])); break
      case 'beam': fx.spawnBeam(V(c, 1), V(c, 4), c[7], c[8], c[9]); break
      case 'chain': fx.spawnArcChain(V(c, 1), V(c, 4), c[7], c[8], c[9], c[10]); break
      case 'debris': fx.spawnDebrisBurst(V(c, 1), c[4], c[5], c[6], c[7]); break
      default: throw new Error('未知命令 ' + c[0])
    }
  }
  const cmpList = (recs, what) => {
    recs = arr(recs)
    const list = fx.list()
    assert.equal(list.length, recs.length, `${what} 实例数`)
    list.forEach((inst, k) => {
      cmpInst(inst, recs[k], `${what} 实例 ${k + 1}`)
      assert.equal(inst.model, recs[k][12], `${what} 实例 ${k + 1} 模型`)
      assert.equal(recs[k][13], false, `${what} 实例 ${k + 1}：原版投影`)
    })
    return list.length
  }
  let insts = 0, peak = 0
  frames.forEach(([dt, cmds], i) => {
    F = i + 1
    const L = lua.frames[i]
    for (const c of cmds) run(c)
    cmpList(L.pre, `第 ${F} 帧 spawn 后`)
    fx.update(dt)
    const n = cmpList(L.post, `第 ${F} 帧 update 后`)
    insts += n; peak = Math.max(peak, n)
    assert.deepEqual([fx.count(), fx.quakeCount(), fx.shockwaveCount()], L.counts, `第 ${F} 帧计数`)
    const dbg = fx.debugState()
    for (const k of Object.keys(L.dbg)) close(dbg[k], L.dbg[k], `第 ${F} 帧 DebugState.${k}`)
    assert.equal(Object.keys(dbg).length, Object.keys(L.dbg).length, 'DebugState 字段数')
  })
  const cmpCalls = (ts, lu, what) => {
    lu = arr(lu)
    assert.equal(ts.length, lu.length, `${what} 次数 TS ${ts.length} vs Lua ${lu.length}`)
    ts.forEach((c, k) => {
      const l = arr(lu[k])
      assert.equal(c.length, l.length, `${what} ${k + 1} 参数个数`)
      c.forEach((v, j) => {
        if (typeof v === 'number') close(v, l[j], `${what} ${k + 1} 参数 ${j}`)
        else if (Array.isArray(v)) assert.deepEqual(v, l[j], `${what} ${k + 1} 参数 ${j}`)
        else assert.equal(v, l[j], `${what} ${k + 1} 参数 ${j}`)
      })
    })
  }
  cmpCalls(chips, lua.chips, '碎屑 spawnChip')
  cmpCalls(dust, lua.dust, '粉尘 spawnDust')
  cmpCalls(flashes, lua.flashes, '屏闪')
  cmpCalls(pulses, lua.pulses, '震裂区 onPulse')
  cmpCalls(gcalls, lua.gcalls, '地面查找')
  assert.ok(pulses.some(p => p[1] === 2) && pulses.some(p => p[1] === 3) && pulses.some(p => p[1] === 4), '三种重入都走到了')
  report.push(`原版逐帧对拍：圆环 ${ringTris}△ 网格一致；${frames.length} 帧 × spawn 后 / update 后共 ${insts} 个实例（峰值 ${peak}）逐个一致；` +
    `碎屑 ${chips.length} 次、粉尘 ${dust.length} 次、屏闪 ${flashes.length} 次、onPulse ${pulses.length} 次（含回调里 spawn / clear / 再建震裂区）、地面查找 ${gcalls.length} 次参数一致`)
}

// ---------------------------------------------------------------- 2. 震裂区 onPulse 实际次数（原版跑出来的为准）
{
  const dts = [1 / 60, 1 / 30, 0.05, 1 / 144, 0.0025, 0.7]
  const lua = runLua(`
require('art-urho')
package.loaded['Game.Debris'] = { SpawnChip = function() end, SpawnDust = function() end }
local TowerFx = require('Game.TowerFx')
local out = {}
for i, dt in ipairs(${luaLit(dts)}) do
  TowerFx.Init(NewNode('Scene'))
  local n, t, times = 0, 0.0, {}
  TowerFx.SpawnQuakeZone(Vector3(0, 0, 0), 2.0, 3.0, 0.5, function() n = n + 1; times[#times + 1] = t end)
  local frames = 0
  while TowerFx.QuakeCount() > 0 do t = t + dt; TowerFx.Update(dt); frames = frames + 1 end
  out[i] = { n, frames, times }
end
print(json(out))`)
  fx.init()
  fx.setDebris({ spawnChip() {}, spawnDust() {} })
  const got = dts.map((dt, i) => {
    fx.clear()
    let n = 0, t = 0, frames = 0
    const times = []
    fx.spawnQuakeZone({ x: 0, y: 0, z: 0 }, 2.0, 3.0, 0.5, () => { n++; times.push(t) })
    while (fx.quakeCount() > 0) { t += dt; fx.update(dt); frames++ }
    assert.equal(n, lua[i][0], `dt=${dt} onPulse 次数`)
    assert.equal(frames, lua[i][1], `dt=${dt} 存活帧数`)
    arr(lua[i][2]).forEach((lt, k) => close(times[k], lt, `dt=${dt} 第 ${k + 1} 次震击时刻`))
    return n
  })
  // 3 秒 / 0.5 秒：60 帧 5 次（到 3 秒那一帧先删、不打第 6 次）；dt 比间隔大时一帧只打一次
  assert.equal(got[0], 5, '60 帧 / 秒 3 秒震裂区打 5 次')
  assert.equal(got[5], 4, 'dt 0.7：一帧最多一次')
  report.push(`震裂区 3 秒 / 0.5 秒 onPulse 次数和原版一致：${dts.map((dt, i) => `dt ${+dt.toFixed(4)} → ${got[i]} 次`).join('、')}`)
}

// ---------------------------------------------------------------- 3. 单测
const chips = [], dusts = [], flashes = []
fx.setRandom(lcg(3))
fx.setDebris({ spawnChip: (...a) => chips.push(a), spawnDust: (...a) => dusts.push(a) })
fx.setFlashHandler((c, d, a) => flashes.push([c, d, a]))
fx.setGroundFinder(() => 0.3)
const reset = () => { fx.init(); chips.length = 0; dusts.length = 0; flashes.length = 0 }
const shape = () => fx.list().map(i => `${i.model}:${i.material.kind}`).join(',')
const P = (x, y, z) => ({ x, y, z })

// 3.1 每种 spawn 的实例数 / 模型 / 材质
{
  reset()
  fx.spawnSwingTrail(P(0, 1.6, 0), P(0, 0, 1), true)
  assert.equal(shape(), 'Box:add,Box:add,Box:add,Box:add,Box:add', '蓄满拖尾 5 片')
  assert.deepEqual(fx.list().map(i => i.material), [MATS.goldCore, MATS.goldOuter, MATS.goldCore, MATS.goldOuter, MATS.goldCore])
  assert.deepEqual(fx.list().map(i => [i.sx, i.sy, i.sz]), Array(5).fill([0.055, 0.42, 0.018]))
  reset(); fx.spawnSwingTrail(P(0, 1.6, 0), P(1, 0, 0), false)
  assert.equal(fx.list().length, 3, '轻挥拖尾 3 片')

  reset(); fx.spawnHammerHit(P(0, 1, 0), 2, true)
  assert.equal(shape(), 'Sphere:add'); assert.equal(fx.list()[0].material, MATS.goldFlash)
  assert.deepEqual([fx.debugState().lastBurstLife, fx.debugState().lastBurstMaxR], [0.09, 0.4])

  reset(); fx.spawnHammerImpact(P(0, 1, 4.9), P(0, 0, -1), 1.0, false, 'brick')
  assert.equal(shape(), 'Sphere:add,Ring:add,Ring:add', '轻点：闪爆 + 一圈金环（两道）')
  assert.equal(chips.length, 7); assert.deepEqual(chips.map(c => c[9]), [true, true, false, false, false, false, false])
  assert.ok(chips.every(c => c[7] === 'brick' && c[8] === 1))
  assert.equal(flashes.length, 0, '轻点不闪屏')
  const nz = fx.list()[1]
  assert.ok(Math.abs(nz.pz - 4.86) < 1e-9, '冲击环沿法线外移 0.04')
  assert.ok(Math.abs(Math.abs(nz.qx) - Math.SQRT1_2) < 1e-9, '冲击环转到贴墙（UP → -Z）')

  reset(); fx.spawnHammerImpact(P(0, 1, 4.9), P(0, 0, -1), 1.0, true, null)
  assert.equal(shape(), 'Sphere:add' + ',Ring:add'.repeat(6), '蓄满：闪爆 + 金 / 橙 / 红三圈')
  assert.deepEqual(flashes, [[[1.0, 0.78, 0.30], 0.16, 0.24]], '蓄满屏闪 (1, 0.78, 0.30) 0.16 秒 0.24')
  assert.equal(chips.length, 12); assert.equal(chips.filter(c => c[9]).length, 4); assert.ok(chips.every(c => c[7] === 'concrete'))
  assert.equal(fx.shockwaveCount(), 3)

  reset(); fx.spawnSubExplosion(P(1, 1, 1), 1.08)
  assert.equal(shape(), 'Sphere:add'); assert.equal(fx.list()[0].material, MATS.goldOuter)
  assert.deepEqual([fx.debugState().lastSubLife, fx.debugState().lastSubMaxR], [0.24, 1.08 * 0.90])

  reset()
  const gArgs = []
  fx.setGroundFinder((x, y, z) => { gArgs.push([x, y, z]); return 0.3 })
  fx.spawnShockwave(P(0.5, 1.4, 5), 2.2, P(0, 0, -1))
  assert.deepEqual(gArgs, [[0.5, 1.4, 5 - 0.38]], '竖墙沿法线外移 0.38 找地面')
  assert.equal(shape(), 'Ring:add,Ring:add,Ring:add,Ring:add', '金色双环 + 橙色余波双环')
  const L = fx.list()
  assert.deepEqual([L[0].material, L[1].material], [MATS.goldCore, MATS.goldOuter])
  assert.deepEqual([L[2].material.r, L[2].material.g, L[2].material.b], [1.0, 0.52, 0.12])
  assert.deepEqual([L[0].py, L[2].py], [0.3, 0.3 + 0.04])
  assert.equal(fx.debugState().lastShockY, 0.3)
  assert.equal(chips.length, 10); assert.ok(chips.every(c => c[9] === true && c[6] === 0.055 && c[1] === 0.3 + 0.15))
  fx.setGroundFinder(() => null)
  fx.spawnShockwave(P(0, 2, 0), 1, null)
  assert.equal(fx.debugState().lastShockY, 0.08, '地面查找返回 null → 0.08')
  fx.setGroundFinder(null)

  reset(); fx.spawnQuakeZone(P(0, 0.01, 0), 2, 3, 0.5, null)
  assert.equal(shape(), 'Ring:add,Cylinder:glow', '震裂区：金边圈 + 半透明发光圆盘')
  const disc = fx.list()[1]
  assert.equal(disc.material, MATS.quakeRing); assert.ok(disc.material.alpha && !disc.material.additive && disc.material.emissive)
  assert.deepEqual([disc.py, disc.sx, disc.sy], [0.06, 3.8, 0.03])

  reset(); fx.spawnArc(P(0, 1, 0), P(1, 1, 0))
  assert.equal(shape(), 'Cylinder:add'); assert.equal(fx.list()[0].material, MATS.cyanCore)
  assert.deepEqual([fx.list()[0].sx, fx.list()[0].sy], [0.04, 1])
  fx.spawnArc(P(0, 1, 0), P(0.01, 1, 0)); assert.equal(fx.list().length, 1, '短于 0.05 米的电弧不画')

  reset(); fx.spawnBurst(P(0, 1, 0))
  assert.equal(shape(), 'Sphere:add'); assert.deepEqual([fx.debugState().lastBurstLife, fx.debugState().lastBurstMaxR], [0.14, 0.45])
  reset(); fx.spawnRing(P(0, 1, 0), 3, [0.2, 0.8, 1], 0.4)
  assert.equal(shape(), 'Ring:add,Ring:add'); assert.equal(fx.list()[0].material, fx.list()[1].material)
  reset(); fx.spawnBeam(P(0, 1, 0), P(0, 1, 4), 0.1, null, null)
  assert.equal(shape(), 'Cylinder:add'); assert.deepEqual([fx.list()[0].sx, fx.list()[0].sy, fx.list()[0].pz], [0.2, 4, 2])
  fx.spawnBeam(P(0, 1, 0), P(0, 1, 0.04)); assert.equal(fx.list().length, 1, '短于 0.05 米的光柱不画')
  reset(); fx.spawnArcChain(P(0, 1, 0), P(4, 1, 0), null, 4, 0.2)
  assert.equal(shape(), 'Cylinder:add,Cylinder:add,Cylinder:add,Cylinder:add', '折线电弧 4 段')
  reset(); fx.spawnArcChain(P(0, 1, 0), P(0.06, 1, 0), null, 3, 0)
  assert.equal(fx.list().length, 0, '每段都短于 0.04 米：一段也不画')

  reset(); fx.spawnDebrisBurst(P(0, 1, 0), 15, 'wood', true, 8)
  assert.equal(fx.list().length, 0); assert.equal(chips.length, 10, '碎屑最多 10 块')
  assert.ok(chips.every(c => c[7] === 'wood' && c[9] === true))
  chips.length = 0; fx.spawnDebrisBurst(P(0, 1, 0), 0); assert.equal(chips.length, 1, '至少 1 块')
  assert.ok(chips[0][9] === false && chips[0][7] === 'concrete')
  report.push('每种 spawn 的实例数 / 模型 / 材质 / 碎屑数正确（拖尾 5/3 Box、闪爆 Sphere、冲击环 2 Ring、震裂区 Ring + 发光圆盘、电弧 / 光柱 Cylinder）')
}

// 3.2 寿命结束后不可见、清空
{
  reset()
  fx.spawnSwingTrail(P(0, 1.6, 0), P(0, 0, 1), true)
  fx.spawnHammerImpact(P(0, 1, 4.9), P(0, 0, -1), 1.0, true, null)
  fx.spawnShockwave(P(0, 1, 4.9), 2, P(0, 0, -1))
  fx.spawnSubExplosion(P(1, 1, 1), 1)
  fx.spawnQuakeZone(P(0, 0, 0), 2, 3, 0.5, null)
  fx.spawnArc(P(0, 1, 0), P(1, 1, 0))
  fx.spawnBurst(P(0, 1, 0), 1, null, 0.35)
  fx.spawnBeam(P(0, 1, 0), P(0, 2, 0))
  fx.spawnArcChain(P(0, 1, 0), P(2, 1, 0))
  const all = [...fx.list()]
  assert.ok(all.every(i => i.visible))
  let t = 0
  const alive = []
  while (fx.count() > 0) { fx.update(D); t += D; alive.push(fx.list().length) }
  assert.ok(t > 2.99 && t < 3.02, `最长的是 3 秒震裂区（${t}）`)
  assert.equal(fx.list().length, 0)
  assert.ok(all.every(i => !i.visible), '寿命结束的实例都藏起来了')
  // 0.6 秒时只剩震裂区（冲击波余波 0.55 秒最长）
  assert.equal(alive[Math.round(0.6 / D)], 2, '0.6 秒后只剩震裂区两件')
  report.push(`寿命：除 3 秒震裂区外 0.55 秒内全部结束，到期实例 visible = false`)
}

// 3.3 上限与淘汰
{
  reset()
  for (let k = 0; k < 30; k++) fx.spawnBurst(P(k, 1, 0))
  assert.equal(fx.debugState().burstCount, LIM.bursts)
  assert.deepEqual(fx.list().map(i => i.px), Array.from({ length: 24 }, (_, k) => k + 6), '爆点满 24 淘汰最老的')
  reset()
  for (let k = 0; k < 25; k++) fx.spawnRing(P(k, 1, 0))
  assert.equal(fx.shockwaveCount(), LIM.shocks); assert.equal(fx.list().length, 40)
  assert.equal(fx.list()[0].px, 5, '冲击环满 20 淘汰最老的')
  reset()
  for (let k = 0; k < 30; k++) fx.spawnBeam(P(k, 1, 0), P(k, 2, 0))
  assert.equal(fx.debugState().beamCount, LIM.beams); assert.equal(fx.list()[0].px, 6, '光柱满 24 淘汰最老的')
  reset()
  for (let k = 0; k < 7; k++) fx.spawnArcChain(P(k, 0, 0), P(k, 6, 0), null, 6, 0)
  assert.equal(fx.debugState().arcCount, LIM.arcs, '电弧满 32 段')
  // 7×6 = 42 段 → 淘汰最老的 10 段（第 1 条全部 + 第 2 条前 4 段），最老的剩第 2 条的第 5 段（y 4→5）
  assert.deepEqual([fx.list()[0].px, fx.list()[0].py], [1, 4.5], '每加一段淘汰最老的一段')
  reset()
  for (let k = 0; k < 6; k++) fx.spawnQuakeZone(P(k, 0, 0), 1, 3, 0.5, null)
  assert.equal(fx.quakeCount(), LIM.quakes); assert.deepEqual(fx.list().filter((_, j) => j % 2 === 0).map(i => i.px), [2, 3, 4, 5], '震裂区满 4 个淘汰最老的')
  // 原版：SpawnHammerHit / SpawnSubExplosion / SpawnShockwave 主环 / SpawnArc 不查上限，满了以后 SpawnBurst 也只淘汰一个
  reset()
  for (let k = 0; k < 30; k++) fx.spawnHammerHit(P(k, 1, 0), 1, false)
  assert.equal(fx.debugState().burstCount, 30, '命中闪爆不查上限（原版）')
  fx.spawnBurst(P(99, 1, 0)); assert.equal(fx.debugState().burstCount, 30, 'SpawnBurst 只淘汰一个')
  for (let k = 0; k < 40; k++) fx.spawnArc(P(0, 0, 0), P(0, 1, 0))
  assert.equal(fx.debugState().arcCount, 40, 'SpawnArc 不查上限（原版）')
  report.push('上限：爆点 24、冲击环 20、光柱 24、电弧 32 段、震裂区 4 满了淘汰最老的；原版不查上限的几处照搬')
}

// 3.4 clear / init
{
  reset()
  fx.spawnHammerImpact(P(0, 1, 4.9), P(0, 0, -1), 1.0, true, null)
  fx.spawnQuakeZone(P(0, 0, 0), 2, 3, 0.5, () => { throw new Error('clear 之后不该再震') })
  fx.spawnBeam(P(0, 1, 0), P(0, 2, 0)); fx.spawnArc(P(0, 1, 0), P(1, 1, 0)); fx.spawnSwingTrail(P(0, 1.6, 0), P(0, 0, 1), true)
  const all = [...fx.list()]
  const arrRef = fx.list()
  const dbg = fx.debugState()
  fx.clear()
  assert.equal(fx.list(), arrRef, 'list() 一直是同一个数组')
  assert.equal(fx.list().length, 0); assert.equal(fx.count(), 0); assert.equal(fx.quakeCount(), 0); assert.equal(fx.shockwaveCount(), 0)
  assert.ok(all.every(i => !i.visible))
  assert.equal(fx.debugState().lastBurstMaxR, dbg.lastBurstMaxR, 'Clear 不清调试值（原版）')
  for (let k = 0; k < 240; k++) fx.update(D)
  report.push('clear：实例全部藏起、计数归零、onPulse 不再回调')
}

// 3.5 list 峰值 + 每帧不新建实例对象
{
  // 爬塔 M2 实际用法：每 0.5 秒一记蓄满巨锤（拖尾 + 命中整套 + 落地冲击波 + Lv30 震裂区）
  const hammer = () => {
    let peak = 0
    for (let f = 0; f < 600; f++) {
      if (f % 30 === 0) {
        fx.spawnSwingTrail(P(0, 1.6, 0), P(0, 0, 1), true)
        fx.spawnHammerImpact(P(0, 1.4, 4.9), P(0, 0, -1), 1.2, true, null)
        fx.spawnShockwave(P(0, 1.4, 4.9), 2.4, P(0, 0, -1))
        fx.spawnQuakeZone(P(0, 1.4, 4.9), 2.4, 3, 0.5, null)
      }
      fx.update(D)
      peak = Math.max(peak, fx.list().length)
    }
    return peak
  }
  // 压力：每帧 2 个爆点（0.35 秒）/ 1 圈冲击环（0.55 秒）/ 3 根光柱 / 6 段折线电弧，把各上限打满；每 0.5 秒再来一套巨锤 + 子爆 + 短电弧
  const stress = seen => {
    let peak = 0
    const per = { bursts: 0, shocks: 0, arcs: 0, beams: 0, quakes: 0 }
    for (let f = 0; f < 300; f++) {
      fx.spawnBurst(P(f * 0.01, 1, 0), 0.5, null, 0.35)
      fx.spawnBurst(P(f * 0.01, 2, 0), 0.5, null, 0.35)
      fx.spawnRing(P(0, 1, f * 0.01), 2, null, 0.55)
      for (let k = 0; k < 3; k++) fx.spawnBeam(P(k, 1, 0), P(1, 2, f * 0.01))
      fx.spawnArcChain(P(0, 1, 0), P(3, 2, 1), null, 6, 0.3)
      if (f % 30 === 0) {
        fx.spawnArc(P(0, 1, 0), P(0, 2, 0.5))
        fx.spawnSwingTrail(P(0, 1.6, 0), P(0, 0, 1), true)
        fx.spawnHammerImpact(P(0, 1.4, 4.9), P(0, 0, -1), 1.2, true, null)
        fx.spawnShockwave(P(0, 1.4, 4.9), 2.4, P(0, 0, -1))
        fx.spawnQuakeZone(P(0, 1.4, 4.9), 2.4, 3, 0.5, null)
        fx.spawnSubExplosion(P(2, 1, 2), 1.5)
      }
      fx.update(D)
      const l = fx.list()
      peak = Math.max(peak, l.length)
      const s = fx.debugState()
      per.bursts = Math.max(per.bursts, s.burstCount); per.shocks = Math.max(per.shocks, s.shockCount)
      per.arcs = Math.max(per.arcs, s.arcCount); per.beams = Math.max(per.beams, s.beamCount); per.quakes = Math.max(per.quakes, s.quakeCount)
      for (const i of l) seen.add(i)
    }
    return { peak, per }
  }
  reset()
  const arrRef = fx.list()
  const hPeak = hammer()
  fx.clear()
  fx.setRandom(lcg(5))
  const seen1 = new Set()
  const s1 = stress(seen1)
  fx.clear()
  fx.setRandom(lcg(5))
  const seen2 = new Set()
  const s2 = stress(seen2)
  assert.equal(fx.list(), arrRef, 'list() 一直是同一个数组')
  assert.deepEqual(s2, s1)
  for (const i of seen2) assert.ok(seen1.has(i), '第二轮没有新建任何实例对象（全从池里复用）')
  // 同一特效在存活期间每帧是同一个对象
  reset()
  fx.spawnBurst(P(0, 1, 0), 1, null, 0.3)
  const b = fx.list()[0]
  for (let k = 0; k < 10; k++) { fx.update(D); assert.equal(fx.list()[0], b) }
  for (let k = 0; k < 20; k++) fx.update(D)
  assert.equal(fx.list().length, 0); assert.equal(b.visible, false)
  fx.spawnBurst(P(5, 1, 0))
  assert.equal(fx.list()[0], b, '到期的实例回池，下次 spawn 复用同一个对象')
  assert.ok(hPeak <= 30, `巨锤实际用法峰值 ${hPeak}`)
  assert.equal(s1.per.beams, LIM.beams); assert.equal(s1.per.quakes, LIM.quakes)
  assert.equal(s1.per.shocks, LIM.shocks + 1, '冲击环 20 + 落地冲击波主环（不查上限）')
  assert.ok(s1.peak <= 180, `压力峰值 ${s1.peak}`)
  report.push(`list 峰值：巨锤每 0.5 秒蓄满一记（含冲击波 + 震裂区）${hPeak} 个；压力（各上限打满 + 巨锤 + 子爆）${s1.peak} 个` +
    `（爆点 ${s1.per.bursts}、冲击环 ${s1.per.shocks}×2、电弧 ${s1.per.arcs}、光柱 ${s1.per.beams}、震裂区 ${s1.per.quakes}×2）；` +
    `池里共 ${seen1.size} 个实例对象，第二轮 0 新建`)
}

// 3.6 圆环网格 + 渲染层按层选圆环
{
  const g = towerRingGeometry()
  assert.equal(g.positions.length / 3, 24 * 6 * 6, '24 段 × 6 边 × 2 三角形')
  let maxY = 0, minR = 9, maxR = 0
  for (let i = 0; i < g.positions.length; i += 3) {
    const x = g.positions[i], y = g.positions[i + 1], z = g.positions[i + 2]
    maxY = Math.max(maxY, Math.abs(y))
    const r = Math.hypot(x, z)
    minR = Math.min(minR, r); maxR = Math.max(maxR, r)
  }
  assert.ok(maxY <= 0.0551 && minR >= 0.9449 && maxR <= 1.0551, '躺在 XZ 平面、R = 1、管径 0.055')
  const r1 = modelGeo('Ring', 'towerfx')
  assert.equal(modelGeo('Ring', 'towerfx'), r1, '懒缓存')
  assert.notEqual(modelGeo('Ring', 'adfx'), r1); assert.notEqual(modelGeo('Ring', 'vacuum'), r1)
  assert.equal(r1.positions.length, g.positions.length)
  report.push('modelGeo(\'Ring\', \'towerfx\') 用爬塔圆环（24×6、管径 0.055、XZ 平面），其余层不变')
}

console.log('tower-fx：\n  ' + report.join('\n  '))
