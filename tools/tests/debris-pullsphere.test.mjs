// debris.ts 球形吸附 pullSphere 对拍原版 2bf27d7 Debris.PullSphere（爬塔 M4b：黑洞 / 龙卷风经 ctx.PullDebris 用）：
// 两边装同一个确定性随机数（voxel-stubs.lua 的 lcg 与 _voxel.mjs 的 lcg 同公式），同一栋 box 楼（oldhouse）被同一串伤害打碎（BreakCell 出碎块 + 碎屑），
// 碎块落地后在几个中心点反复 PullSphere（新卷入 / 已在吸的改目标点 / 球外的不动 / 玩家磁吸中的不抢），跑帧看碎块飞到中心（合同模式收集回调）、
// 碎屑直奔中心消失；再切成爬塔「碎渣生成即折现」（onTowerSpawn）：新打碎的只出碎屑，已有碎块被吸到中心直接折现（回调带中心坐标）。
// 每步比：本次新卷入数 / 吸附中总数；每隔几帧比各类粒子数、碎块 / 碎屑位置与缩放校验和、吸渣数、收集回调、折现回调。
import assert from 'node:assert/strict'
import { runLua } from '../parity/run-lua.mjs'
import { loadVoxel, LUA_PRE, lcg, near } from './_voxel.mjs'

const S = await loadVoxel(['assets/scripts/game/wall', 'assets/scripts/game/debris'])

const recs = runLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('oldhouse')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
  origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }))`)
const boxWall = () => new S.Wall({
  name: recs.name, nx: recs.nx, ny: recs.ny, nz: recs.nz, material: recs.material,
  patterns: Array.isArray(recs.patterns) || Object.keys(recs.patterns).length === 0 ? {} : recs.patterns, seed: recs.seed,
  origin: { x: recs.origin[0], y: recs.origin[1], z: recs.origin[2] },
  build: set => { for (const c of recs.rec) set(c[0], c[1], c[2], c[3]) },
})

// hit：打一下（ApplyDamage + BreakCell）；frames：跑 n 帧（玩家站在 P，磁吸 0.5 米：只有走近的才被玩家吸）；
// sphere：PullSphere(中心, 半径, 强度)；chips：撒几块碎屑；tower：切成爬塔折现模式；magnet：这几帧玩家站在碎渣堆旁边（磁吸半径大）
const P = [6, 0, -6]
const script = [
  ['hit', [-1.5, 1.6, -2], [0.2, -0.05, 1], 1.4, 30, 6],
  ['hit', [2.5, 0.6, -2], [-0.1, 0.02, 1], 0.9, 20, 6],
  ['hit', [0.0, 2.2, -2], [0.0, -0.1, 1], 1.2, 30, 6],
  ['frames', 45], ['snap'],
  ['sphere', [-1.0, 1.2, -0.6], 1.6, 24],
  ['frames', 6], ['snap'],
  ['sphere', [0.5, 1.6, -1.2], 3.5, 36],
  ['sphere', [0.5, 1.6, -1.2], 3.5, null],
  ['frames', 20], ['snap'],
  ['chips', [1.0, 1.5, -1.0], 6],
  ['sphere', [1.2, 2.0, -1.5], 2.5, 42],
  ['frames', 4], ['snap'],
  ['sphere', [9.0, 1.0, 9.0], 0.1, 2],
  ['frames', 40], ['snap'],
  ['hit', [-2.5, 1.0, -2], [0.3, 0.0, 1], 1.0, 25, 6],
  ['frames', 30],
  ['magnet', 8],
  ['sphere', [-0.5, 1.0, -1.0], 6.0, 28],
  ['frames', 30, [-0.5, 0, -1.6]], ['snap'],
  ['tower'],
  ['hit', [1.5, 2.6, -2], [-0.1, -0.1, 1], 1.2, 30, 6],
  ['sphere', [1.0, 2.0, -1.0], 4.0, 40],
  ['frames', 10], ['snap'],
  ['sphere', [1.5, 2.4, -0.8], 8.0, 38],
  ['frames', 60], ['snap'],
  ['clearAll'], ['snap'],
]

const LUA_SCRIPT = `
lcg(4242)
os.clock = function() return 0 end
local Debris = require('Game.Debris')
local Wall = require('Game.Wall')
local B = require('Game.Buildings')
local scene = NewNode('scene')
local w = Wall.new(scene, B.Get('oldhouse'))
Debris.Init(scene, { w })
local log = { collected = { 0, 0, 0 }, tower = {} }
local P = ${JSON.stringify(P).replace('[', '{').replace(']', '}')}
local magnet = 0.5
local function canSuck() return Debris.suckCount < 30 end
local function onCollect(v, m, c) log.collected[1] = log.collected[1] + v; log.collected[2] = log.collected[2] + c; log.collected[3] = log.collected[3] + 1 end
local snaps, extra = {}, {}
local function child(name)
  for _, c in ipairs(scene.children) do if c.name == name then return c end end
end
local function snap()
  local s = { Debris.PieceCount(), Debris.suckCount, log.collected[1], log.collected[2], log.collected[3], #log.tower }
  local v, c = Debris.Totals()
  s[#s + 1] = v
  s[#s + 1] = c
  local n, sp, ss = 0, 0.0, 0.0
  for _, nd in ipairs(child('Debris').children) do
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
  local tw = 0.0
  for _, e in ipairs(log.tower) do tw = tw + e[1] + 2 * e[2] + 3 * e[3] + e[4] + e[6] end
  s[#s + 1] = tw
  snaps[#snaps + 1] = s
end
for _, op in ipairs(__SCRIPT__) do
  local k = op[1]
  if k == 'hit' then
    local o, d = Vector3(op[2][1], op[2][2], op[2][3]), Vector3(op[3][1], op[3][2], op[3][3]):Normalized()
    local t, x, y, z, nx, ny, nz = w:Raycast(o, d, 30)
    if t then
      local destroyed = w:ApplyDamage(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t, op[4], op[5], op[6], x, y, z)
      for _, c in ipairs(destroyed) do Debris.BreakCell(w, c, nx, ny, nz, 0.6, 1.0) end
      extra[#extra + 1] = { #destroyed }
    else
      extra[#extra + 1] = { -1 }
    end
  elseif k == 'frames' then
    local Q = op[3] or P
    for _ = 1, op[2] do Debris.Update(1 / 60, Q[1], Q[2], Q[3], magnet, canSuck, onCollect, nil) end
    magnet = 0.5
  elseif k == 'magnet' then
    magnet = op[2]
  elseif k == 'sphere' then
    local g, a = Debris.PullSphere(op[2][1], op[2][2], op[2][3], op[3], op[4])
    extra[#extra + 1] = { g, a }
  elseif k == 'chips' then
    for i = 1, op[3] do
      Debris.SpawnChip(op[2][1] + i * 0.1, op[2][2], op[2][3], (math.random() - 0.5) * 4, 2 + math.random() * 2, (math.random() - 0.5) * 4, 0.06, 'brick', 2, i % 3 == 0)
    end
  elseif k == 'tower' then
    Debris.onTowerSpawn = function(x, y, z, v, m, c) log.tower[#log.tower + 1] = { x, y, z, v, m, c } end
  elseif k == 'clearAll' then
    Debris.ClearAll()
  elseif k == 'snap' then
    snap()
  end
end
print(json({ snaps = snaps, extra = extra }))
`
function luaLit(v) {
  if (v === null) return 'nil'
  if (Array.isArray(v)) return '{' + v.map(luaLit).join(',') + '}'
  if (typeof v === 'string') return JSON.stringify(v)
  return Number.isInteger(v) ? String(v) : JSON.stringify(v)
}
const L = runLua(LUA_PRE + LUA_SCRIPT.replace('__SCRIPT__', luaLit(script)))

// ---------------------------------------------------------------- 233 照同一份脚本
const R = lcg(4242)
const D = new S.DebrisSystem()
D.random = R
const w = boxWall()
D.init([w])
const log = { collected: [0, 0, 0], tower: [] }
let magnet = 0.5
const canSuck = () => D.suckCount < 30
const onCollect = (v, m, c) => { log.collected[0] += v; log.collected[1] += c; log.collected[2]++ }
const snaps = [], extra = []
const unit = d => { const l = Math.hypot(...d); return d.map(x => x / l) }
let sphereNew = 0, arrivedTower = 0
function snap() {
  const t = D.totals()
  const s = [D.pieceCount(), D.suckCount, ...log.collected, log.tower.length, t.value, t.cells]
  let n = 0, sp = 0, ss = 0
  for (const list of [D.pieces, D.chips, D.dust, D.coins, D.flyers]) {
    for (const p of list) { n++; sp += p.rx + 2 * p.ry + 3 * p.rz; ss += p.sx + p.sy + p.sz }
  }
  s.push(n, sp, ss)
  let tw = 0
  for (const e of log.tower) tw += e[0] + 2 * e[1] + 3 * e[2] + e[3] + e[5]
  s.push(tw)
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
      extra.push([r.destroyed.length])
    } else extra.push([-1])
  } else if (k === 'frames') {
    const Q = op[2] || P
    for (let f = 0; f < op[1]; f++) D.update(1 / 60, Q[0], Q[1], Q[2], magnet, canSuck, onCollect, null)
    magnet = 0.5
  } else if (k === 'magnet') {
    magnet = op[1]
  } else if (k === 'sphere') {
    const [g, a] = D.pullSphere(op[1][0], op[1][1], op[1][2], op[2], op[3])
    sphereNew += g
    extra.push([g, a])
  } else if (k === 'chips') {
    for (let i = 1; i <= op[2]; i++) {
      const vx = (R() - 0.5) * 4, vy = 2 + R() * 2, vz = (R() - 0.5) * 4
      D.spawnChip(op[1][0] + i * 0.1, op[1][1], op[1][2], vx, vy, vz, 0.06, 'brick', 2, i % 3 === 0)
    }
  } else if (k === 'tower') {
    D.onTowerSpawn = (x, y, z, v, m, c) => log.tower.push([x, y, z, v, m, c])
  } else if (k === 'clearAll') {
    D.clearAll()
  } else if (k === 'snap') snap()
}

const NAMES = ['碎块数', '吸渣数', '收集价值', '收集格数', '收集块数', '折现回调数', '地上价值', '地上格数', '粒子数', '粒子位置和', '粒子缩放和', '折现回调校验和']
assert.equal(extra.length, L.extra.length, '操作结果条数')
extra.forEach((e, i) => e.forEach((v, j) => near(v, L.extra[i][j], 1e-9, `操作 ${i}[${j}]`)))
assert.equal(snaps.length, L.snaps.length)
snaps.forEach((s, i) => s.forEach((v, j) => near(v, L.snaps[i][j], 1e-9, `第 ${i} 次摘要 ${NAMES[j]}`)))
arrivedTower = log.tower.length
assert.ok(sphereNew > 20, `剧本确实卷入了碎渣（${sphereNew}）`)
assert.ok(log.collected[2] > 0, '合同模式：被吸到中心的碎块走收集回调')
assert.ok(arrivedTower > 0, '爬塔：被吸到中心的碎块直接折现（onTowerSpawn）')
assert.ok(log.tower.some(e => Math.abs(e[0] - 1.5) < 1e-9 && Math.abs(e[1] - 2.4) < 1e-9 && Math.abs(e[2] + 0.8) < 1e-9), '折现回调带漩涡中心坐标')
// 合同模式不调 pullSphere 时一切照旧：池里拿出来的碎块 / 碎屑不带球形吸附
for (const p of [...D.pieces, ...D.chips]) assert.equal(p.pullMode, null)
console.log(`debris-pullsphere ok：${script.length} 步、${snaps.length} 次摘要与原版 2bf27d7 Debris.PullSphere 一致（卷入 ${sphereNew} 次、合同收集 ${log.collected[2]} 块、爬塔折现 ${arrivedTower} 块）`)
