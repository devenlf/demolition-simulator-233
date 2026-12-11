// collapse.ts + debris.ts 对拍原版 Collapse.lua / Debris.lua：两边装同一个确定性随机数（voxel-stubs.lua 的 lcg 与 _voxel.mjs 的 lcg 同公式），
// 同一栋 box 楼（oldhouse）被同一串伤害打碎（BreakCell）、失去支撑的部分整块塌落（Spawn → 抖动 → 下落 → 落地摔碎），
// 老烟囱整体倾倒（TakeAbove → Topple → 落地），中途撒金币、倒料飞块、远程吸渣（PullCone），玩家站在旁边吸碎渣（Update 磁吸 + 收集回调）。
// 每隔几帧比一次：各类粒子数、碎渣位置 / 价值校验和、吸附数、整块数、倾倒体数、落地冲击回调、砸到玩家回调、收集回调累计；
// 以及 Piles / Totals / PendingDebris / ClearInside / ClearAll、碎石模型（buildRock）顶点。
import assert from 'node:assert/strict'
import { runLua } from '../parity/run-lua.mjs'
import { loadVoxel, LUA_PRE, lcg, near } from './_voxel.mjs'

const S = await loadVoxel(['assets/scripts/game/wall', 'assets/scripts/game/debris', 'assets/scripts/game/collapse'])

function norm(v) {
  if (Array.isArray(v)) return v.map(norm)
  if (v && typeof v === 'object') return Object.keys(v).length === 0 ? [] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]))
  return v
}
function cmp(a, b, path, tol = 1e-9) {
  if (typeof a === 'number' && typeof b === 'number') return near(a, b, tol, path)
  if (Array.isArray(a) || Array.isArray(b)) {
    assert.ok(Array.isArray(a) && Array.isArray(b), path + ' 类型不同')
    assert.equal(a.length, b.length, path + ' 长度')
    for (let i = 0; i < a.length; i++) cmp(a[i], b[i], `${path}[${i}]`, tol)
    return
  }
  assert.equal(a, b, path)
}

// box 楼的 set 调用（TS 重放）
const recs = runLua(LUA_PRE + `
local out = {}
for _, id in ipairs({ 'oldhouse', 'chimney' }) do
  local bp = require('Game.Buildings').Get(id)
  local rec = {}
  bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
  out[id] = { rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
    origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }
end
print(json(out))`)
function boxWall(id) {
  const r = recs[id]
  const patterns = Array.isArray(norm(r.patterns)) ? {} : r.patterns
  return new S.Wall({
    name: r.name, nx: r.nx, ny: r.ny, nz: r.nz, material: r.material, patterns, seed: r.seed,
    origin: { x: r.origin[0], y: r.origin[1], z: r.origin[2] },
    build: set => { for (const c of r.rec) set(c[0], c[1], c[2], c[3]) },
  })
}

// 操作脚本：两边照同一份执行
// hit：从 o 朝 d 打一下（伤害 + BreakCell + SolveSupport + Spawn）；frames：跑 n 帧；coin / flyer / pull / topple / snap（记一次摘要）
const PLAYER = [0.5, 0, 1.2]
const script = [
  ['hit', [-1.5, 1.6, -2], [0.2, -0.05, 1], 1.2, 25, 6],
  ['hit', [2.5, 0.6, -2], [-0.1, 0.02, 1], 0.6, 8, 3],
  ['frames', 20],
  ['snap'],
  // 一楼左边打穿：上面整片塌下来
  ['box', [-4.5, 0.2, 3], [0.5, 1.0, 10]],
  ['snap'],
  ['frames', 60, [-2, 0, 6]], ['snap'],
  ['coin', [0, 1, 2], [1, 3, -1]], ['coin', [0.5, 1, 2], [-1, 4, 0.5]],
  ['flyer', [0.5, 1.2, 1.2], [3, 1.5, -1]],
  ['frames', 30], ['snap'],
  ['pull', [0.5, 1.6, 1.0], [0, -0.3, 0.95], 14, 3.5, 24, 30],
  ['frames', 30], ['snap'],
  ['topple'],
  ['frames', 40, [-1.7, 2.0, 3.9]], ['snap'],
  ['hit', [0.0, 2.5, -2], [0.0, 0.0, 1], 1.0, 20, 6],
  ['frames', 60], ['snap'],
  ['piles'],
  ['clearInside'],
  ['frames', 60], ['snap'],
  ['clearAll'], ['snap'],
]

const LUA_SCRIPT = `
lcg(12345)
os.clock = function() return 0 end
local Debris = require('Game.Debris')
local Collapse = require('Game.Collapse')
local Wall = require('Game.Wall')
local B = require('Game.Buildings')
local scene = NewNode('scene')
local w = Wall.new(scene, B.Get('oldhouse'))
local w2 = Wall.new(scene, B.Get('chimney'))
local walls = { w, w2 }
Debris.Init(scene, walls)
Collapse.Init(scene, walls)
local log = { impacts = {}, hits = 0, topples = {}, collected = { 0, 0, 0 }, arrived = 0, sfx = 0 }
Collapse.onImpact = function(x, y, z, n, sp) log.impacts[#log.impacts + 1] = { x, y, z, n, sp } end
Collapse.onPlayerHit = function(ch) log.hits = log.hits + 1 end
Collapse.onTopple = function(x, z, dx, dz, L) log.topples[#log.topples + 1] = { x, z, dx, dz, L } end
local P = ${JSON.stringify(PLAYER).replace('[', '{').replace(']', '}')}
local function canSuck() return Debris.suckCount < 30 end
local function onCollect(v, m, c) log.collected[1] = log.collected[1] + v; log.collected[2] = log.collected[2] + c; log.collected[3] = log.collected[3] + 1 end
local snaps = {}
local function child(name)
  for _, c in ipairs(scene.children) do if c.name == name then return c end end
end
local function snap()
  -- 场景里所有碎块节点（Debris 根节点下的子节点）按原版字段算摘要
  local s = { Debris.PieceCount(), Debris.suckCount, Collapse.Count(), Collapse.ToppleCount(), #log.impacts, log.hits, #log.topples,
    log.collected[1], log.collected[2], log.collected[3], log.arrived }
  local v, c = Debris.Totals()
  s[#s + 1] = v
  s[#s + 1] = c
  -- 碎块位置（Debris 根节点下启用的节点：pieces / chips / dust / coins / flyers 都在这里）
  local root = child('Debris')
  local n, sp, ss = 0, 0.0, 0.0
  for _, nd in ipairs(root.children) do
    if nd.enabled and nd.name == 'P' then
      n = n + 1
      local p = nd.position
      sp = sp + p.x + 2 * p.y + 3 * p.z
      local sc = nd.scale
      ss = ss + sc.x + sc.y + sc.z
    end
  end
  s[#s + 1] = n
  s[#s + 1] = sp
  s[#s + 1] = ss
  -- 整块节点
  local croot = child('Collapse')
  local cn, cp = 0, 0.0
  for _, nd in ipairs(croot.children) do
    if not nd.removed then
      cn = cn + 1
      local p = nd.position
      cp = cp + p.x + 2 * p.y + 3 * p.z
      local q = nd.rotation
      cp = cp + q.w + q.x + 2 * q.y + 3 * q.z
    end
  end
  s[#s + 1] = cn
  s[#s + 1] = cp
  local pd = 0.0
  for _, e in ipairs(Collapse.PendingDebris()) do pd = pd + e.x + e.z + e.value + e.cells end
  s[#s + 1] = pd
  snaps[#snaps + 1] = s
end
local extra = {}
for _, op in ipairs(__SCRIPT__) do
  local k = op[1]
  if k == 'hit' then
    local o, d = Vector3(op[2][1], op[2][2], op[2][3]), Vector3(op[3][1], op[3][2], op[3][3]):Normalized()
    local t, x, y, z, nx, ny, nz = w:Raycast(o, d, 30)
    if t then
      local px, py, pz = o.x + d.x * t, o.y + d.y * t, o.z + d.z * t
      local destroyed = w:ApplyDamage(px, py, pz, op[4], op[5], op[6], x, y, z)
      for _, c in ipairs(destroyed) do Debris.BreakCell(w, c, nx, ny, nz, 0.6, 1.0) end
      local fallen = w:SolveSupport()
      if #fallen > 0 then Collapse.Spawn(w, fallen, 1.0) end
      extra[#extra + 1] = { #destroyed, #fallen }
    else
      extra[#extra + 1] = { -1 }
    end
  elseif k == 'box' then
    local d = w:DestroyBox(op[2][1], op[2][2], op[2][3], op[3][1], op[3][2], op[3][3])
    for _, c in ipairs(d) do Debris.BreakCell(w, c, 0, 0, -1, 0.3, 1.0) end
    local fallen = w:SolveSupport()
    if #fallen > 0 then Collapse.Spawn(w, fallen, 1.0) end
    extra[#extra + 1] = { #d, #fallen }
  elseif k == 'frames' then
    local Q = op[3] or P
    for _ = 1, op[2] do
      Collapse.Update(1 / 60, Q[1], Q[2], Q[3], 0.35, 1.7)
      Debris.Update(1 / 60, Q[1], Q[2], Q[3], 2.2, canSuck, onCollect, nil)
    end
  elseif k == 'coin' then
    Debris.SpawnCoin(op[2][1], op[2][2], op[2][3], op[3][1], op[3][2], op[3][3])
  elseif k == 'flyer' then
    Debris.SpawnFlyer(op[2][1], op[2][2], op[2][3], Vector3(op[3][1], op[3][2], op[3][3]), 'brick', 2, function() log.arrived = log.arrived + 1 end)
  elseif k == 'pull' then
    local d = Vector3(op[3][1], op[3][2], op[3][3]):Normalized()
    local g, a = Debris.PullCone(op[2][1], op[2][2], op[2][3], d.x, d.y, d.z, op[4], op[5], op[6], op[7], canSuck)
    extra[#extra + 1] = { g, a }
  elseif k == 'topple' then
    local cells = w2:TakeAbove(12)
    local x0, y0, z0, x1, y1, z1 = w2:Bounds()
    Collapse.Topple(w2, cells, Vector3((x0 + x1) * 0.5, 12 * 0.25, (z0 + z1) * 0.5), Vector3(1, 0, -0.6), 1.0)
    extra[#extra + 1] = { #cells }
  elseif k == 'piles' then
    local ps = Debris.Piles(4)
    local t = {}
    for _, p in ipairs(ps) do t[#t + 1] = { p.x, p.z, p.value, p.cells, p.mat } end
    extra[#extra + 1] = t
  elseif k == 'clearInside' then
    Debris.ClearInside(w)
  elseif k == 'clearAll' then
    Debris.ClearAll()
    Collapse.Clear()
  elseif k == 'snap' then
    snap()
  end
end
-- 碎石模型
local rocks = {}
for _, nd in ipairs(child('Debris').children) do
  if nd.name == 'RockBuilder' then
    local g = nd.components[1].geoms[0]
    local s = 0.0
    for i = 1, #g.v, 3 do s = s + g.v[i] + 2 * g.v[i + 1] + 3 * g.v[i + 2] + g.nrm[i] * 5 end
    rocks[#rocks + 1] = { #g.v // 3, s }
  end
end
print(json({ snaps = snaps, extra = extra, impacts = log.impacts, topples = log.topples, rocks = rocks }))
`

function luaLit(v) {
  if (Array.isArray(v)) return '{' + v.map(luaLit).join(',') + '}'
  if (typeof v === 'string') return JSON.stringify(v)
  return Number.isInteger(v) ? String(v) : JSON.stringify(v)
}
const L = norm(runLua(LUA_PRE + LUA_SCRIPT.replace('__SCRIPT__', luaLit(script))))

// ---------------------------------------------------------------- TS 侧照同一份脚本
const R = lcg(12345)
const D = new S.DebrisSystem()
const Co = new S.CollapseSystem()
D.random = R; Co.random = R; Co.clock = () => 0; Co.debris = D
const w = boxWall('oldhouse'), w2 = boxWall('chimney')
D.init([w, w2]); Co.init([w, w2])
const log = { impacts: [], hits: 0, topples: [], collected: [0, 0, 0], arrived: 0 }
Co.onImpact = (x, y, z, n, sp) => log.impacts.push([x, y, z, n, sp])
Co.onPlayerHit = () => { log.hits++ }
Co.onTopple = (x, z, dx, dz, Lh) => log.topples.push([x, z, dx, dz, Lh])
const alive = new Map()
Co.onAdd = b => alive.set(b.id, b)
Co.onRemove = b => alive.delete(b.id)
const canSuck = () => D.suckCount < 30
const onCollect = (v, m, c) => { log.collected[0] += v; log.collected[1] += c; log.collected[2]++ }
const snaps = [], extra = []
const unit = d => { const l = Math.hypot(...d); return d.map(v => v / l) }
function snap() {
  const t = D.totals()
  const s = [D.pieceCount(), D.suckCount, Co.count(), Co.toppleCount(), log.impacts.length, log.hits, log.topples.length,
    ...log.collected, log.arrived, t.value, t.cells]
  let n = 0, sp = 0, ss = 0
  for (const list of [D.pieces, D.chips, D.dust, D.coins, D.flyers]) {
    for (const p of list) {
      n++
      sp += p.rx + 2 * p.ry + 3 * p.rz
      ss += p.sx + p.sy + p.sz
    }
  }
  s.push(n, sp, ss)
  let cn = 0, cp = 0
  for (const b of alive.values()) {
    cn++
    cp += b.rx + 2 * b.ry + 3 * b.rz + b.rot.w + b.rot.x + 2 * b.rot.y + 3 * b.rot.z
  }
  s.push(cn, cp)
  let pd = 0
  for (const e of Co.pendingDebris()) pd += e.x + e.z + e.value + e.cells
  s.push(pd)
  snaps.push(s)
}
for (const op of script) {
  const k = op[0]
  if (k === 'hit') {
    const o = { x: op[1][0], y: op[1][1], z: op[1][2] }
    const dd = unit(op[2]), d = { x: dd[0], y: dd[1], z: dd[2] }
    const h = w.raycast(o, d, 30)
    if (h) {
      const r = w.applyDamage(o.x + d.x * h.t, o.y + d.y * h.t, o.z + d.z * h.t, op[3], op[4], op[5], h.x, h.y, h.z)
      for (const c of r.destroyed) D.breakCell(w, c, h.nx, h.ny, h.nz, 0.6, 1.0)
      const fallen = w.solveSupport()
      if (fallen.length > 0) Co.spawn(w, fallen, 1.0)
      extra.push([r.destroyed.length, fallen.length])
    } else extra.push([-1])
  } else if (k === 'box') {
    const d = w.destroyBox(...op[1], ...op[2])
    for (const c of d) D.breakCell(w, c, 0, 0, -1, 0.3, 1.0)
    const fallen = w.solveSupport()
    if (fallen.length > 0) Co.spawn(w, fallen, 1.0)
    extra.push([d.length, fallen.length])
  } else if (k === 'frames') {
    const Q = op[2] || PLAYER
    for (let f = 0; f < op[1]; f++) {
      Co.update(1 / 60, Q[0], Q[1], Q[2], 0.35, 1.7)
      D.update(1 / 60, Q[0], Q[1], Q[2], 2.2, canSuck, onCollect, null)
    }
  } else if (k === 'coin') {
    D.spawnCoin(...op[1], ...op[2])
  } else if (k === 'flyer') {
    D.spawnFlyer(...op[1], { x: op[2][0], y: op[2][1], z: op[2][2] }, 'brick', 2, () => { log.arrived++ })
  } else if (k === 'pull') {
    const dd = unit(op[2])
    const r = D.pullCone(...op[1], ...dd, op[3], op[4], op[5], op[6], canSuck)
    extra.push([r.grabbed, r.active])
  } else if (k === 'topple') {
    const cells = w2.takeAbove(12)
    const [x0, , z0, x1, , z1] = w2.bounds()
    Co.topple(w2, cells, { x: (x0 + x1) * 0.5, y: 12 * 0.25, z: (z0 + z1) * 0.5 }, { x: 1, z: -0.6 }, 1.0)
    extra.push([cells.length])
  } else if (k === 'piles') {
    extra.push(D.piles(4).map(p => [p.x, p.z, p.value, p.cells, p.mat]))
  } else if (k === 'clearInside') {
    D.clearInside(w)
  } else if (k === 'clearAll') {
    D.clearAll(); Co.clear()
  } else if (k === 'snap') snap()
}

const NAMES = ['碎渣数', '吸附中', '整块数', '倾倒体数', '冲击回调数', '砸到玩家', '倾倒落地', '收集价值', '收集格数', '收集块数', '飞块到达',
  '地上价值', '地上格数', '粒子数', '粒子位置和', '粒子缩放和', '整块数（节点）', '整块位置旋转和', 'PendingDebris']
cmp(extra, L.extra, '操作结果')
assert.equal(snaps.length, L.snaps.length)
snaps.forEach((s, i) => s.forEach((v, j) => near(v, L.snaps[i][j], 1e-9, `第 ${i} 次摘要 ${NAMES[j]}`)))
cmp(log.impacts, L.impacts, '落地冲击回调')
cmp(log.topples, L.topples, '倾倒落地回调')
// 碎石模型
for (let r = 1; r <= 4; r++) {
  const m = S.rockMesh(r)
  let s = 0
  for (let v = 0; v < m.vertexCount; v++) s += m.positions[v * 3] + 2 * m.positions[v * 3 + 1] + 3 * m.positions[v * 3 + 2] + m.normals[v * 3] * 5
  assert.equal(m.vertexCount, L.rocks[r - 1][0])
  near(s, L.rocks[r - 1][1], 1e-6, '碎石 ' + r)
}
const maxP = Math.max(...snaps.map(s => s[0]))
assert.ok(log.hits >= 2, '整块和倾倒体都砸到过玩家：' + log.hits)
console.log(`  ${script.length} 步脚本、${snaps.length} 次摘要一致：打碎 / 塌落 ${extra.slice(0, 3).map(e => e.join('/')).join('、')}，` +
  `冲击回调 ${log.impacts.length} 次、砸到玩家 ${log.hits} 次、倾倒落地 ${log.topples.length} 次，最多同时 ${maxP} 块碎渣，` +
  `收集 ${log.collected[2]} 块（价值 ${log.collected[0].toFixed(1)}），倒料飞块到达 ${log.arrived}`)

// ---------------------------------------------------------------- 外壳楼的整块网格（BuildGeometry）：有外壳三角形、只画断面
{
  const bp = S.blueprint('SM_Bld_House_01', { name: 'x', origin: { x: 0, y: 0, z: 0 }, seed: 11 })
  const ww = new S.Wall(bp)
  const cells = ww.takeAbove(10)
  const m = S.buildCellsMesh(ww, cells, null, 1, 2, 3, lcg(1))
  assert.ok(m.skin && m.skin.vertexCount > 0, '外壳三角形')
  assert.ok(m.solid === null || m.solid.groups.every(g => g.count % 6 === 0))
  const C = new S.CollapseSystem()
  C.random = lcg(3); C.clock = () => 0; C.debris = new S.DebrisSystem(); C.debris.random = C.random
  C.init([ww])
  C.spawn(ww, cells, 1)
  assert.ok(C.count() > 0)
  let frames = 0
  while (C.count() > 0 && frames < 600) { C.update(1 / 60, 50, 0, 50, 0.35, 1.7); C.debris.update(1 / 60, 50, 0, 50, 2, () => true, () => {}); frames++ }
  assert.equal(C.count(), 0, '整块都落地了')
  assert.ok(C.debris.pieceCount() > 0)
}

console.log('collapse / debris ok')
