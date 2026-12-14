// wall.ts 对拍原版 Wall.lua（maker-pin，1c2e7b6 起含 resolveAnchors：开局钉子只保连着真支撑的那一片）：同一栋楼（程序生成的 box 蓝图 / 城市包外壳楼 / 片区 / 变体）、同一串操作，
// 逐步比：射线命中（t、格子、法线）、伤害（destroyed 格子集合、damaged、blocked、命中材质）、每次伤害后 SolveSupport
// 掉下来的格子集合、剩余实心格、Progress、DestroyBox 打断支撑后的塌落集合、AnchorLoose 钉住的格子、跨楼支撑（elevated + attach）、
// TakeAbove / LayerStats / LoadAbove / TopBelow / OverlapsAABB / IsSolidAt / CrumbleAll / Fill，
// 以及网格（整栋合计的断面数、顶点位置和、材质颜色和、外壳顶点数和位置和；原版 2bf27d7 分块 14 格、233 版 8 格，不逐块比）。
// 最后打印性能基线：5 万格的楼建完整网格、100 次伤害 + 求支撑。
import assert from 'node:assert/strict'
import { runLua } from '../parity/run-lua.mjs'
import { loadVoxel, LUA_PRE, lcg, near, ms } from './_voxel.mjs'

const S = await loadVoxel(['assets/scripts/game/wall'])
const { Wall } = S
Wall.slotCollide = false   // 每种材质各自一组（见 LUA_RUN 开头：原版那边关掉槽号颜色缓存）

// Buildings.lua 第 319–345 行的材质组（测试里照抄，两边一样）
const MAT_BRICK = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'brick', span: 16, name: '屋面' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'brick', span: 10, name: '砖柱' },
}
const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}
const MAT_SHOP = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'cement', span: 16, name: '预制板屋顶' },
  slab: { base: 'cement', span: 16, name: '预制板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'brick', span: 10, name: '砖柱' },
}

/** JS 值 → Lua 字面量 */
function lua(v) {
  if (v === null || v === undefined) return 'nil'
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : JSON.stringify(v)
  if (typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v)
  if (Array.isArray(v)) return '{' + v.map(lua).join(',') + '}'
  return '{' + Object.entries(v).map(([k, x]) => `[${JSON.stringify(k)}]=${lua(x)}`).join(',') + '}'
}
/** Lua 空表编码成 {}：换回 [] */
function norm(v) {
  if (Array.isArray(v)) return v.map(norm)
  if (v && typeof v === 'object') return Object.keys(v).length === 0 ? [] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]))
  return v
}
function cmp(a, b, path, tol) {
  if (typeof a === 'number' && typeof b === 'number') return near(a, b, tol, path)
  if (Array.isArray(a) || Array.isArray(b)) {
    assert.ok(Array.isArray(a) && Array.isArray(b), path + ' 类型不同')
    assert.equal(a.length, b.length, path + ' 长度')
    for (let i = 0; i < a.length; i++) cmp(a[i], b[i], `${path}[${i}]`, tol)
    return
  }
  assert.equal(a, b, path)
}

// ---------------------------------------------------------------- 两边同一个操作执行器
const LUA_RUN = `
local Synty = require('Game.Synty')
local Wall = require('Game.Wall')
local Buildings = require('Game.Buildings')
-- 原版 2bf27d7 的断面颜色缓存（Wall.lua slotStyle 的 styleCache_，按槽号、整个进程一份）关掉：每次都按这格自己的材质算颜色，
-- 和 TS 这边 Wall.slotCollide = false（每种材质各自一组）逐面比；撞号串色的差别见 PLAN 第 6 节
do
  local function upval(f, name)
    for i = 1, 200 do
      local n, v = debug.getupvalue(f, i)
      if not n then return nil end
      if n == name then return v, i end
    end
  end
  local slotStyle = upval(Wall.BuildChunkSkin, 'slotStyle')
  local _, ci = upval(slotStyle, 'styleCache_')
  debug.setupvalue(slotStyle, ci, setmetatable({}, { __newindex = function() end }))
end
local scene = NewNode('scene')
local function cellsSorted(w, list)
  local t = {}
  for k, c in ipairs(list) do t[k] = c.x + w.nx * (c.y + w.ny * c.z) end
  table.sort(t)
  return t
end
-- 原版 2bf27d7 分块从 8 格改成 14 格（Urho 合批，233 版仍 8 格）：网格按整栋楼合计比（每个面只出现在它所在的那一块里，合计和分块大小无关）
local function meshSummary(w)
  local faces, fpos, fcol, skinV, skinPos = 0, 0.0, 0.0, 0, 0.0
  for ci, ch in ipairs(w.chunks) do
    local g = ch.geom
    for gi = 0, (g.n or 0) - 1 do
      local G = g.geoms[gi]
      if G and #G.v > 0 then
        if G.col then
          -- 原版 2bf27d7：断面按不透明 / 半透明合成一批，颜色是顶点色（每面 6 个顶点同色）；按面累加和老算法一样
          local nf = #G.v // 18
          faces = faces + nf
          for i = 1, #G.v, 3 do fpos = fpos + G.v[i] + 2 * G.v[i + 1] + 3 * G.v[i + 2] end
          for f = 0, nf - 1 do
            local c = G.col[f * 6 + 1]
            fcol = fcol + (c.r + 2 * c.g + 3 * c.b + 5 * c.a)
          end
        elseif #G.uv > 0 then
          skinV = skinV + #G.v // 3
          for i = 1, #G.v, 3 do skinPos = skinPos + G.v[i] + 2 * G.v[i + 1] + 3 * G.v[i + 2] end
        else
          local nf = #G.v // 18
          faces = faces + nf
          for i = 1, #G.v, 3 do fpos = fpos + G.v[i] + 2 * G.v[i + 1] + 3 * G.v[i + 2] end
          local c = g.mats[gi].params.MatDiffColor
          fcol = fcol + (c.r + 2 * c.g + 3 * c.b + 5 * c.a) * nf
        end
      end
    end
  end
  return { faces, fpos, fcol, skinV, skinPos }
end
local function info(w)
  local s = 0
  for i = 1, #w.cellb do s = s + string.byte(w.cellb, i) * ((i - 1) % 8191 + 1) end
  local an = {}
  for i, v in pairs(w.anchors) do an[#an + 1] = (i - 1) * 4 + (v == 2 and 2 or 1) end
  table.sort(an)
  return { total = w.total, solid = w.solid, cellb = s, pal = w.pal, anchors = an, nchunks = #w.chunks, jitter = w.jitter,
    hasStairs = w.hasStairs and 1 or 0 }
end
local function V(t) return Vector3(t[1], t[2], t[3]) end
local function runOps(w, ops)
  local res = {}
  for k, op in ipairs(ops) do
    local r
    if op.k == 'ray' then
      local t, x, y, z, a, b, c = w:Raycast(V(op.o), V(op.d), op.max)
      r = t and { t, x, y, z, a, b, c } or { -1 }
    elseif op.k == 'dmg' then
      local t, x, y, z = w:Raycast(V(op.o), V(op.d), 40)
      if t then
        local px, py, pz = op.o[1] + op.d[1] * t, op.o[2] + op.d[2] * t, op.o[3] + op.d[3] * t
        local hx, hy, hz = x, y, z
        if op.nohit then hx, hy, hz = nil, nil, nil end
        local d, n, bl, m = w:ApplyDamage(px, py, pz, op.r, op.dmg, op.pow, hx, hy, hz, op.bonus)
        local fallen = w:SolveSupport()
        r = { t, x, y, z, #d, n, bl and 1 or 0, m, cellsSorted(w, d), cellsSorted(w, fallen), w.solid, w:Progress() }
      else
        r = { -1, w.solid }
      end
    elseif op.k == 'box' then
      local d = w:DestroyBox(op.a[1], op.a[2], op.a[3], op.b[1], op.b[2], op.b[3])
      local fallen = w:SolveSupport()
      r = { cellsSorted(w, d), cellsSorted(w, fallen), w.solid, w:Progress() }
    elseif op.k == 'take' then
      local d = w:TakeAbove(op.y)
      r = { cellsSorted(w, d), w.solid }
    elseif op.k == 'stats' then
      local n, cx, cz = w:LayerStats(op.y)
      r = { n, cx, cz }
    elseif op.k == 'load' then
      r = { w:LoadAbove(op.x, op.y, op.z) }
    elseif op.k == 'top' then
      r = { w:TopBelow(op.a[1], op.a[2], op.a[3], op.a[4], op.a[5], op.a[6]) or -999 }
    elseif op.k == 'aabb' then
      r = { w:OverlapsAABB(op.a[1], op.a[2], op.a[3], op.a[4], op.a[5], op.a[6]) and 1 or 0 }
    elseif op.k == 'solidat' then
      r = { w:IsSolidAt(op.p[1], op.p[2], op.p[3]) and 1 or 0, w:SolidAt(op.p[1], op.p[2], op.p[3]) and 1 or 0 }
    elseif op.k == 'mesh' then
      w:RebuildDirty()
      r = meshSummary(w)
    elseif op.k == 'crumble' then
      local d = w:CrumbleAll()
      r = { #d, w.solid, w:Progress() }
    elseif op.k == 'fill' then
      w:Fill(op.rows)
      r = { w.solid }
    elseif op.k == 'attach' then
      -- 跨楼支撑：架空 + 挂上一圈格子（探针按 ok 字段）
      w.elevated = true
      w.attach = {}
      for _, a in ipairs(op.list) do w.attach[#w.attach + 1] = { i = a[1] + 1, px = 0, py = 0, pz = 0, dx = 0, dy = 0, dz = 0, ok = a[2] == 1 } end
      w.attachProbe = function(a) return a.ok end
      local fallen = w:SolveSupport()
      r = { cellsSorted(w, fallen), w.solid }
    end
    res[k] = r
  end
  return res
end
`

function cellsSorted(w, list) {
  return list.map(c => c.x + w.nx * (c.y + w.ny * c.z)).sort((a, b) => a - b)
}
function meshSummary(w, cache) {
  for (const m of w.rebuildDirty()) cache[m.chunk.index] = m
  let faces = 0, fpos = 0, fcol = 0, skinV = 0, skinPos = 0
  for (const ch of w.chunks) {
    const m = cache[ch.index]
    for (const part of [m && m.solid, m && m.alpha]) {
      if (!part) continue
      for (let k = 0; k < part.indexCount; k++) {
        const v = part.indices[k] * 3
        fpos += part.positions[v] + 2 * part.positions[v + 1] + 3 * part.positions[v + 2]
      }
      for (const g of part.groups) {
        const nf = g.count / 6
        faces += nf
        fcol += (g.spec.r + 2 * g.spec.g + 3 * g.spec.b + 5 * g.spec.a) * nf
        // 顶点色 = 材质色
        const v0 = part.indices[g.start] * 4
        near(part.colors[v0], g.spec.r, 1e-6); near(part.colors[v0 + 3], g.spec.a, 1e-6)
      }
    }
    if (m && m.skin) {
      const n = m.skin.vertexCount
      skinV += n
      for (let v = 0; v < n; v++) skinPos += m.skin.positions[v * 3] + 2 * m.skin.positions[v * 3 + 1] + 3 * m.skin.positions[v * 3 + 2]
    }
  }
  return [faces, fpos, fcol, skinV, skinPos]
}
function info(w) {
  let s = 0
  for (let i = 0; i < w.cellb.length; i++) s += w.cellb[i] * ((i % 8191) + 1)
  const an = [...w.anchors].map(([i, v]) => i * 4 + v).sort((a, b) => a - b)
  return { total: w.total, solid: w.solid, cellb: s, pal: w.pal.slice(1), anchors: an, nchunks: w.chunks.length, jitter: w.jitter, hasStairs: w.hasStairs ? 1 : 0 }
}
function runOps(w, ops) {
  const cache = []
  return ops.map(op => {
    if (op.k === 'ray') {
      const h = w.raycast({ x: op.o[0], y: op.o[1], z: op.o[2] }, { x: op.d[0], y: op.d[1], z: op.d[2] }, op.max)
      return h ? [h.t, h.x, h.y, h.z, h.nx, h.ny, h.nz] : [-1]
    }
    if (op.k === 'dmg') {
      const h = w.raycast({ x: op.o[0], y: op.o[1], z: op.o[2] }, { x: op.d[0], y: op.d[1], z: op.d[2] }, 40)
      if (!h) return [-1, w.solid]
      const px = op.o[0] + op.d[0] * h.t, py = op.o[1] + op.d[1] * h.t, pz = op.o[2] + op.d[2] * h.t
      const r = op.nohit ? w.applyDamage(px, py, pz, op.r, op.dmg, op.pow, null, null, null, op.bonus)
        : w.applyDamage(px, py, pz, op.r, op.dmg, op.pow, h.x, h.y, h.z, op.bonus)
      const fallen = w.solveSupport()
      return [h.t, h.x, h.y, h.z, r.destroyed.length, r.damaged, r.blocked ? 1 : 0, r.matKey, cellsSorted(w, r.destroyed), cellsSorted(w, fallen), w.solid, w.progress()]
    }
    if (op.k === 'box') {
      const d = w.destroyBox(op.a[0], op.a[1], op.a[2], op.b[0], op.b[1], op.b[2])
      const fallen = w.solveSupport()
      return [cellsSorted(w, d), cellsSorted(w, fallen), w.solid, w.progress()]
    }
    if (op.k === 'take') { const d = w.takeAbove(op.y); return [cellsSorted(w, d), w.solid] }
    if (op.k === 'stats') { const s = w.layerStats(op.y); return [s.n, s.cx, s.cz] }
    if (op.k === 'load') return [w.loadAbove(op.x, op.y, op.z)]
    if (op.k === 'top') { const t = w.topBelow(...op.a); return [t === null ? -999 : t] }
    if (op.k === 'aabb') return [w.overlapsAABB(...op.a) ? 1 : 0]
    if (op.k === 'solidat') return [w.isSolidAt(...op.p) ? 1 : 0, w.solidAt(...op.p) ? 1 : 0]
    if (op.k === 'mesh') return meshSummary(w, cache)
    if (op.k === 'crumble') { const d = w.crumbleAll(); return [d.length, w.solid, w.progress()] }
    if (op.k === 'fill') { w.fill(op.rows); return [w.solid] }
    if (op.k === 'attach') {
      w.elevated = true
      w.attach = op.list.map(a => ({ i: a[0], px: 0, py: 0, pz: 0, dx: 0, dy: 0, dz: 0, ok: a[1] === 1 }))
      w.attachProbe = a => a.ok
      const fallen = w.solveSupport()
      return [cellsSorted(w, fallen), w.solid]
    }
    throw new Error(op.k)
  })
}

// ---------------------------------------------------------------- 生成操作串（确定性）
function makeOps(w, seed) {
  const R = lcg(seed)
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const rad = Math.max(x1 - x0, z1 - z0) / 2 + 3
  const ray = () => {
    const a = R() * Math.PI * 2
    const o = [cx + rad * Math.cos(a), y0 + R() * (y1 - y0 + 1), cz + rad * Math.sin(a)]
    const t = [x0 + R() * (x1 - x0), y0 + R() * (y1 - y0), z0 + R() * (z1 - z0)]
    let d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]
    const l = Math.hypot(...d)
    d = d.map(v => v / l)
    return { o, d }
  }
  const ops = []
  for (let k = 0; k < 30; k++) ops.push({ k: 'ray', ...ray(), max: 10 + R() * 30 })
  // 轴向的射线（方向分量正好为 0 的分支）
  ops.push({ k: 'ray', o: [cx + 0.1, y0 + 1.1, z0 - 3], d: [0, 0, 1], max: 30 })
  ops.push({ k: 'ray', o: [x0 - 3, y0 + 0.6, cz + 0.05], d: [1, 0, 0], max: 30 })
  ops.push({ k: 'ray', o: [cx + 0.3, y1 + 4, cz - 0.2], d: [0, -1, 0], max: 30 })
  ops.push({ k: 'mesh' })
  const RADII = [0.12, 0.3, 0.6, 1.2], DMGS = [0.8, 3, 8, 20]
  const wallKey = w.pal[1]
  const dmg = n => {
    for (let k = 0; k < n; k++) {
      const op = { k: 'dmg', ...ray(), r: RADII[Math.floor(R() * 4)], dmg: DMGS[Math.floor(R() * 4)], pow: 1 + Math.floor(R() * 6) }
      if (R() < 0.15) op.nohit = true
      if (R() < 0.2) op.bonus = { glass: 3, [wallKey]: 1.5 }
      ops.push(op)
    }
  }
  dmg(25)
  ops.push({ k: 'mesh' })
  // 打断支撑：一楼靠左 60% 宽度、离地 1–3 格的一圈全打掉
  const H = w.cell
  ops.push({ k: 'box', a: [x0 - 1, y0 + H * 1, z0 - 1], b: [x0 + (x1 - x0) * 0.6, y0 + H * 3.5, z1 + 1] })
  ops.push({ k: 'mesh' })
  dmg(15)
  ops.push({ k: 'box', a: [x0 + (x1 - x0) * 0.6, y0 + H * 2, z0 - 1], b: [x1 + 1, y0 + H * 2.5, z0 + (z1 - z0) * 0.5] })
  for (let k = 0; k < 6; k++) ops.push({ k: 'stats', y: Math.floor(R() * w.ny) })
  for (let k = 0; k < 6; k++) ops.push({ k: 'load', x: Math.floor(R() * w.nx), y: Math.floor(R() * w.ny), z: Math.floor(R() * w.nz) })
  for (let k = 0; k < 6; k++) {
    const ax = x0 + R() * (x1 - x0), az = z0 + R() * (z1 - z0)
    ops.push({ k: 'top', a: [ax, az, ax + 0.4 + R(), az + 0.4 + R(), y0 + R() * (y1 - y0 + 2), y0 + R() * 2] })
    ops.push({ k: 'aabb', a: [ax, y0 + R() * (y1 - y0), az, ax + 0.5, y0 + R() * (y1 - y0) + 1.6, az + 0.5] })
    ops.push({ k: 'solidat', p: [ax, y0 + R() * (y1 - y0), az] })
  }
  ops.push({ k: 'mesh' })
  ops.push({ k: 'take', y: Math.floor(w.ny * 0.6) })
  ops.push({ k: 'mesh' })
  ops.push({ k: 'crumble' })
  ops.push({ k: 'fill', rows: w.ny })
  ops.push({ k: 'mesh' })
  return ops
}

// ---------------------------------------------------------------- 楼
const setups = [
  {
    name: 'oldhouse（box 蓝图）', box: 'oldhouse', seed: 101,
  },
  {
    name: 'factory（box 蓝图，铁皮 / 钢梁）', box: 'factory', seed: 102,
  },
  {
    name: 'syn_shack（House_01 外壳）', seed: 103,
    lua: `Synty.Blueprint('SM_Bld_House_01', { name = 'syn_shack', label = '路边小平房', contract = true, seed = 11, materials = ${lua(MAT_HOUSE)}, origin = Vector3(-4, 0, 1.5) })`,
    ts: () => S.blueprint('SM_Bld_House_01', { name: 'syn_shack', label: '路边小平房', contract: true, seed: 11, materials: MAT_HOUSE, origin: { x: -4, y: 0, z: 1.5 } }),
  },
  {
    name: '片区 House_02+09+03（每栋自己的材质组）', seed: 104,
    lua: `Synty.Blueprint('syn_row', { name = 'syn_row', label = '一排平房', contract = true, seed = 111, materials = ${lua(MAT_BRICK)},
      regionMaterials = { SM_Bld_House_02 = ${lua(MAT_HOUSE)}, SM_Bld_House_09 = ${lua(MAT_HOUSE)}, SM_Bld_House_03 = ${lua(MAT_SHOP)} },
      data = Synty.Combine('syn_row', { { 'SM_Bld_House_02', 0, 0 }, { 'SM_Bld_House_09', 30, 0 }, { 'SM_Bld_House_03', 72, 0 } }), origin = Vector3(-12, 0, 1.5) })`,
    ts: () => S.blueprint('syn_row', { name: 'syn_row', label: '一排平房', contract: true, seed: 111, materials: MAT_BRICK,
      regionMaterials: { SM_Bld_House_02: MAT_HOUSE, SM_Bld_House_09: MAT_HOUSE, SM_Bld_House_03: MAT_SHOP },
      data: S.combine('syn_row', [['SM_Bld_House_02', 0, 0], ['SM_Bld_House_09', 30, 0], ['SM_Bld_House_03', 72, 0]]), origin: { x: -12, y: 0, z: 1.5 } }),
  },
  {
    name: '变体 Apartments_02 r90 镜像 换色4', seed: 105,
    lua: `Synty.Blueprint('x', { name = 'apt', seed = 21, materials = ${lua(MAT_BRICK)}, jitter = 0.03,
      data = Synty.LoadVariant('SM_Bld_Apartments_02', { rot = 90, mirror = true, pal = 4 }), origin = Vector3(3, 0.5, -2) })`,
    ts: () => S.blueprint('x', { name: 'apt', seed: 21, materials: MAT_BRICK, jitter: 0.03,
      data: S.loadVariant('SM_Bld_Apartments_02', { rot: 90, mirror: true, pal: 4 }), origin: { x: 3, y: 0.5, z: -2 } }),
  },
]

for (const st of setups) {
  // Lua 侧蓝图：box 楼记下 set 的调用（TS 按同样顺序重放），外壳楼直接用 Synty.Blueprint
  let def
  if (st.box) {
    const rec = runLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('${st.box}')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
  origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }))`)
    def = {
      name: rec.name, nx: rec.nx, ny: rec.ny, nz: rec.nz, material: rec.material, patterns: norm(rec.patterns), seed: rec.seed,
      origin: { x: rec.origin[0], y: rec.origin[1], z: rec.origin[2] },
      build: set => { for (const r of rec.rec) set(r[0], r[1], r[2], r[3]) },
    }
    if (Array.isArray(def.patterns)) def.patterns = {}
  } else {
    def = st.ts()
  }
  const w = new Wall(def)
  const anchored = w.anchorLoose()
  const ops = makeOps(w, st.seed)
  const luaDef = st.box ? `require('Game.Buildings').Get('${st.box}')` : st.lua
  const L = norm(runLua(LUA_PRE + LUA_RUN + `
local w = Wall.new(scene, ${luaDef})
local anchored = w:AnchorLoose()
local inf = info(w)
inf.anchored = anchored
local res = runOps(w, ${lua(ops)})
print(json({ info = inf, res = res }))`))
  const I = info(w)
  for (const k of ['total', 'solid', 'cellb', 'hasStairs']) assert.equal(I[k], L.info[k], `${st.name} ${k}`)   // nchunks 不比：原版 2bf27d7 分块 14 格
  assert.equal(anchored, L.info.anchored, st.name + ' AnchorLoose 钉住格数')
  assert.deepEqual(I.anchors, L.info.anchors, st.name + ' 钉住的格子')
  assert.deepEqual(I.pal, L.info.pal, st.name + ' 调色板')
  near(I.jitter, L.info.jitter)
  const T = runOps(w, ops)
  let rays = 0, hits = 0, destroyed = 0, fallen = 0, maxFall = 0
  for (let k = 0; k < ops.length; k++) {
    const tol = ops[k].k === 'mesh' ? 2e-6 : 1e-12
    cmp(T[k], L.res[k], `${st.name} 第 ${k} 步 ${ops[k].k}`, tol)
    if (ops[k].k === 'ray') { rays++; if (T[k][0] >= 0) hits++ }
    if (ops[k].k === 'dmg' && T[k][0] >= 0) { destroyed += T[k][4]; fallen += T[k][9].length; maxFall = Math.max(maxFall, T[k][9].length) }
    if (ops[k].k === 'box') { fallen += T[k][1].length; maxFall = Math.max(maxFall, T[k][1].length) }
  }
  console.log(`  ${st.name}: ${w.nx}x${w.ny}x${w.nz} 实心 ${w.total} 钉住 ${anchored}；射线 ${hits}/${rays} 命中；` +
    `伤害打碎 ${destroyed} 格、塌落 ${fallen} 格（单次最多 ${maxFall}）；${ops.length} 步全部一致`)
}

// ---------------------------------------------------------------- 跨楼支撑：架空 + attach（探针挡掉一半）
{
  const rec = runLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('oldhouse')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec }))`).rec
  const def = { name: 'oldhouse', nx: 32, ny: 25, nz: 24, material: 'brick', patterns: { wood: 'floor' }, seed: 11, origin: { x: -4, y: 0, z: 3.5 },
    build: set => { for (const r of rec) set(r[0], r[1], r[2], r[3]) } }
  const w = new Wall(def)
  // x = 0 那面墙的底下 6 层挂在“别的楼”上；z < 12 的探针说对面还在
  const list = []
  for (let z = 0; z < 24; z++) for (let y = 0; y < 6; y++) list.push([w.index(0, y, z), z < 12 ? 1 : 0])
  const ops = [{ k: 'attach', list }, { k: 'box', a: [-4, 0, 3.5], b: [-3.7, 1, 5] }, { k: 'mesh' }]
  const L = norm(runLua(LUA_PRE + LUA_RUN + `
local w = Wall.new(scene, require('Game.Buildings').Get('oldhouse'))
print(json(runOps(w, ${lua(ops)})))`))
  const T = runOps(w, ops)
  ops.forEach((op, k) => cmp(T[k], L[k], '跨楼支撑 第 ' + k + ' 步', op.k === 'mesh' ? 2e-6 : 1e-12))
  console.log(`  跨楼支撑（elevated + attach）：架空后塌 ${T[0][0].length} 格，再打断塌 ${T[1][1].length} 格，一致`)
}

// ---------------------------------------------------------------- 重砌、杂项
{
  const w = new Wall({ name: 'practice', origin: { x: 0, y: 0, z: 0 }, nx: 12, ny: 20, nz: 2, material: 'brick' })
  assert.equal(w.total, 480)
  assert.equal(w.progress(), 0)
  w.startRebuild()
  assert.equal(w.solid, 0)
  let done = false, steps = 0
  while (!done) { done = w.updateRebuild(0.05); steps++ }
  assert.equal(w.solid, 480)
  assert.equal(steps, 20)   // ny = 20 > 16：每行 0.05 秒
  assert.equal(w.index(3, 4, 1), 3 + 12 * (4 + 20 * 1))
  assert.deepEqual(w.bounds(), [0, 0, 0, 3, 5, 0.5])
  // 打掉中间一列让上面悬空 → 掉落
  const r = w.applyDamage(1.5, 2.5, 0.25, 0.6, 50, 6)
  assert.ok(r.destroyed.length > 0)
  const c = w.cellCenter(0, 0, 0)
  assert.deepEqual([c.x, c.y, c.z], [0.125, 0.125, 0.125])
}

// ---------------------------------------------------------------- 性能基线：5 万格的楼
{
  const data = S.combine('perf', [['SM_Bld_Apartments_Block_02', 0, 0], ['SM_Bld_Apartments_01', 90, 0]])
  const bp = S.blueprint('perf', { name: 'perf', origin: { x: -15, y: 0, z: 1.5 }, seed: 7, materials: MAT_BRICK, data })
  let w
  const tNew = ms(() => { w = new Wall(bp) })
  let anch = 0
  const tAnchor = ms(() => { anch = w.anchorLoose() })
  let meshes
  const tMesh = ms(() => { meshes = w.buildAll() })
  let faces = 0, skinV = 0
  for (const m of meshes) {
    if (m.solid) faces += m.solid.indexCount / 6
    if (m.alpha) faces += m.alpha.indexCount / 6
    if (m.skin) skinV += m.skin.vertexCount
  }
  const R = lcg(7)
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  let dmgMs = 0, solveMs = 0, meshMs = 0, fallen = 0, destroyed = 0, rebuilt = 0
  for (let k = 0; k < 100; k++) {
    const o = { x: x0 + R() * (x1 - x0), y: y0 + R() * (y1 - y0), z: z0 - 4 }
    const tgt = { x: x0 + R() * (x1 - x0), y: y0 + R() * (y1 - y0) * 0.6, z: z0 + R() * (z1 - z0) }
    const l = Math.hypot(tgt.x - o.x, tgt.y - o.y, tgt.z - o.z)
    const d = { x: (tgt.x - o.x) / l, y: (tgt.y - o.y) / l, z: (tgt.z - o.z) / l }
    const h = w.raycast(o, d, 60)
    if (!h) continue
    let r
    dmgMs += ms(() => { r = w.applyDamage(o.x + d.x * h.t, o.y + d.y * h.t, o.z + d.z * h.t, 1.0, 20, 6, h.x, h.y, h.z) })
    destroyed += r.destroyed.length
    solveMs += ms(() => { fallen += w.solveSupport().length })
    meshMs += ms(() => { rebuilt += w.rebuildDirty().length })
  }
  console.log(`  性能基线（${w.nx}x${w.ny}x${w.nz} 网格、实心 ${w.total} 格、${w.chunks.length} 块）：建 Wall ${tNew.toFixed(1)} ms，` +
    `AnchorLoose ${tAnchor.toFixed(1)} ms（钉住 ${anch}），整栋网格 ${tMesh.toFixed(1)} ms（断面 ${faces} 个、外壳顶点 ${skinV}）；` +
    `100 次伤害 ${dmgMs.toFixed(1)} ms + 求支撑 ${solveMs.toFixed(1)} ms（平均 ${(solveMs / 100).toFixed(2)} ms/次）+ 重建脏块 ${meshMs.toFixed(1)} ms（${rebuilt} 块），` +
    `打碎 ${destroyed} 格、塌落 ${fallen} 格`)
  assert.ok(w.total >= 50000, '性能用的楼要有 5 万格')
}

console.log('wall ok')
