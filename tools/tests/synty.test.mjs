// synty.ts 对拍原版 Synty.lua：城市包楼解码（尺寸、实心格、碎块、顶点、三角形、抽样格子的 kinds / pieceOf、校验和）、
// 变体（转向 / 镜像 / 换色）、片区拼接、外壳三角形（EmitSkin）、装饰 / 代理解码与模型三角形、Jitter、VariantPoint、Footprint
import assert from 'node:assert/strict'
import { runLua } from '../parity/run-lua.mjs'
import { loadVoxel, LUA_PRE, near } from './_voxel.mjs'

const S = await loadVoxel()

// ---------------------------------------------------------------- Lua 侧：每份数据算一组摘要
const LUA_INFO = `
local Synty = require('Game.Synty')
local function info(d)
  local r = { nx = d.nx, ny = d.ny, nz = d.nz }
  local nsolid, ksum = 0, 0
  for i = 1, #d.kinds do
    local k = string.byte(d.kinds, i)
    ksum = ksum + k * ((i - 1) % 9973 + 1)
    if k >= 10 then nsolid = nsolid + 1 end
  end
  r.nsolid, r.ksum, r.klen = nsolid, ksum, #d.kinds
  local psum, pn = 0, 0
  for i, p in pairs(d.pieceOf) do psum = psum + (p - 1) * ((i - 1) % 7919 + 1); pn = pn + 1 end
  r.psum, r.pn = psum, pn
  r.npieces = #d.pieceAnchor
  local asum, tssum = 0, 0
  for p = 1, #d.pieceAnchor do
    asum = asum + (d.pieceAnchor[p] - 1) * ((p - 1) % 101 + 1)
    tssum = tssum + d.pieceTriStart[p] * 3 + d.pieceTriCount[p] * ((p - 1) % 7 + 1)
  end
  r.asum, r.tssum = asum, tssum
  local nv = 0
  for i in pairs(d.vu) do if i + 1 > nv then nv = i + 1 end end
  local vsum = 0.0
  for i = 0, nv - 1 do vsum = vsum + d.vx[i] + 2 * d.vy[i] + 3 * d.vz[i] + 5 * d.vu[i] + 7 * d.vv[i] end
  r.nverts, r.vsum = nv, vsum
  r.ntri = #d.tri // 3
  -- 抽样格子
  local n = d.nx * d.ny * d.nz
  r.sk, r.sp = {}, {}
  for k = 0, 40 do
    local i0 = (n * k) // 41
    r.sk[#r.sk + 1] = string.byte(d.kinds, i0 + 1)
    r.sp[#r.sp + 1] = d.pieceOf[i0 + 1] and (d.pieceOf[i0 + 1] - 1) or -1
  end
  -- 外壳三角形：全部碎块写进假 CustomGeometry
  local g = NewGeom()
  local all = {}
  for p = 1, #d.pieceAnchor do all[p] = p end
  Synty.EmitSkin(g, 0, d, all, 0.5, 0.25, -1.0)
  local gv = g.geoms[0]
  local sp, sn, su = 0.0, 0.0, 0.0
  for i = 1, #gv.v, 3 do
    local k = (i - 1) // 3
    local w = (k % 5) + 1
    sp = sp + (gv.v[i] + 2 * gv.v[i + 1] + 3 * gv.v[i + 2]) * w
    sn = sn + gv.nrm[i] + 2 * gv.nrm[i + 1] + 3 * gv.nrm[i + 2]
  end
  for i = 1, #gv.uv, 2 do su = su + gv.uv[i] + 2 * gv.uv[i + 1] end
  r.skinVerts, r.skinPos, r.skinNrm, r.skinUv = #gv.v // 3, sp, sn, su
  r.wallColor, r.roofColor, r.cell, r.recolored = d.wallColor, d.roofColor, d.cell, d.recolored
  r.served = d.served
  r.floors = d.floors
  if d.xf then r.xf = d.xf end
  return r
end
`

function info(d) {
  const r = { nx: d.nx, ny: d.ny, nz: d.nz }
  let nsolid = 0, ksum = 0
  for (let i = 0; i < d.kinds.length; i++) {
    const k = d.kinds[i]
    ksum += k * ((i % 9973) + 1)
    if (k >= 10) nsolid++
  }
  Object.assign(r, { nsolid, ksum, klen: d.kinds.length })
  let psum = 0, pn = 0
  for (let i = 0; i < d.pieceOf.length; i++) if (d.pieceOf[i] >= 0) { psum += d.pieceOf[i] * ((i % 7919) + 1); pn++ }
  Object.assign(r, { psum, pn, npieces: d.pieceAnchor.length })
  let asum = 0, tssum = 0
  for (let p = 0; p < d.pieceAnchor.length; p++) {
    asum += d.pieceAnchor[p] * ((p % 101) + 1)
    tssum += d.pieceTriStart[p] * 3 + d.pieceTriCount[p] * ((p % 7) + 1)
  }
  Object.assign(r, { asum, tssum })
  let vsum = 0
  for (let i = 0; i < d.vu.length; i++) vsum += d.vx[i] + 2 * d.vy[i] + 3 * d.vz[i] + 5 * d.vu[i] + 7 * d.vv[i]
  Object.assign(r, { nverts: d.vu.length, vsum, ntri: Math.floor(d.tri.length / 3) })
  const n = d.nx * d.ny * d.nz
  r.sk = []; r.sp = []
  for (let k = 0; k <= 40; k++) {
    const i0 = Math.floor((n * k) / 41)
    r.sk.push(d.kinds[i0]); r.sp.push(d.pieceOf[i0])
  }
  const m = S.skinMesh(d, null, 0.5, 0.25, -1.0)
  let sp = 0, sn = 0, su = 0
  for (let v = 0; v < m.vertexCount; v++) {
    const w = (v % 5) + 1
    sp += (m.positions[v * 3] + 2 * m.positions[v * 3 + 1] + 3 * m.positions[v * 3 + 2]) * w
    sn += m.normals[v * 3] + 2 * m.normals[v * 3 + 1] + 3 * m.normals[v * 3 + 2]
    su += m.uvs[v * 2] + 2 * m.uvs[v * 2 + 1]
  }
  // 索引就是 0..n-1 顺序（每个三角形 3 个独立顶点）
  for (let i = 0; i < m.indexCount; i++) assert.equal(m.indices[i], i)
  Object.assign(r, { skinVerts: m.vertexCount, skinPos: sp, skinNrm: sn, skinUv: su })
  return r
}

function compare(name, L, T) {
  for (const k of ['nx', 'ny', 'nz', 'nsolid', 'ksum', 'klen', 'psum', 'pn', 'npieces', 'asum', 'tssum', 'nverts', 'ntri', 'skinVerts']) {
    assert.equal(T[k], L[k], `${name}.${k}`)
  }
  assert.deepEqual(T.sk, L.sk, `${name} 抽样 kinds`)
  assert.deepEqual(T.sp, L.sp, `${name} 抽样 pieceOf`)
  near(T.vsum, L.vsum, 1e-12, `${name} 顶点校验和`)
  // 外壳网格：TS 输出 Float32，Lua 是双精度
  near(T.skinPos, L.skinPos, 2e-6, `${name} 外壳顶点`)
  near(T.skinNrm, L.skinNrm, 2e-6, `${name} 外壳法线`)
  near(T.skinUv, L.skinUv, 2e-6, `${name} 外壳 uv`)
}

// ---------------------------------------------------------------- (a) 单栋楼 + 变体 + 片区
const cases = [
  ['House_01', `Synty.Load('SM_Bld_House_01')`, () => S.load('SM_Bld_House_01')],
  ['Apartments_01', `Synty.Load('SM_Bld_Apartments_01')`, () => S.load('SM_Bld_Apartments_01')],
  ['OfficeOld_Large_01', `Synty.Load('SM_Bld_OfficeOld_Large_01')`, () => S.load('SM_Bld_OfficeOld_Large_01')],
  ['WaterTower', `Synty.Load('SM_Prop_WaterTower_01')`, () => S.load('SM_Prop_WaterTower_01')],
  ['House_03 r90 镜像 换色2', `Synty.LoadVariant('SM_Bld_House_03', { rot = 90, mirror = true, pal = 2 })`,
    () => S.loadVariant('SM_Bld_House_03', { rot: 90, mirror: true, pal: 2 })],
  ['Apartments_02 r180', `Synty.LoadVariant('SM_Bld_Apartments_02', { rot = 180 })`, () => S.loadVariant('SM_Bld_Apartments_02', { rot: 180 })],
  ['Shop_01 r270 换色5', `Synty.LoadVariant('SM_Bld_Shop_01', { rot = 270, pal = 5 })`, () => S.loadVariant('SM_Bld_Shop_01', { rot: 270, pal: 5 })],
  ['House_11 换色1', `Synty.LoadVariant('SM_Bld_House_11', { pal = 1 })`, () => S.loadVariant('SM_Bld_House_11', { pal: 1 })],
  ['片区 House_02+09+03', `Synty.Combine('t', { { 'SM_Bld_House_02', 0, 0 }, { 'SM_Bld_House_09', 30, 0 }, { 'SM_Bld_House_03', 66, 2 } })`,
    () => S.combine('t', [['SM_Bld_House_02', 0, 0], ['SM_Bld_House_09', 30, 0], ['SM_Bld_House_03', 66, 2]])],
]
const lua = runLua(LUA_PRE + LUA_INFO + `
local out = {}
${cases.map((c, i) => `out[${i + 1}] = info(${c[1]})`).join('\n')}
print(json(out))`)
for (let i = 0; i < cases.length; i++) {
  const [name, , get] = cases[i]
  const d = get()
  assert.ok(d, name + ' 解码失败')
  const L = lua[i], T = info(d)
  compare(name, L, T)
  for (let k = 0; k < 3; k++) {
    near(d.wallColor[k], L.wallColor[k], 1e-12, name + ' wallColor')
    near(d.roofColor[k], L.roofColor[k], 1e-12, name + ' roofColor')
  }
  if (L.recolored !== undefined) assert.equal(d.recolored, L.recolored, name + ' recolored')
  if (L.xf) assert.deepEqual(d.xf, L.xf, name + ' xf')
  assert.deepEqual(d.served, Array.isArray(L.served) ? L.served : [], name + ' served')  // Lua 空表编码成 {}
  assert.equal(d.floors, L.floors ?? undefined, name + ' floors')  // 片区：楼梯能上去的层数（原版 0d4b045）
  console.log(`  ${name}: ${T.nx}x${T.ny}x${T.nz} 实心 ${T.nsolid} 碎块 ${T.npieces} 顶点 ${T.nverts} 三角 ${T.ntri} 外壳顶点 ${T.skinVerts}` +
    (d.recolored ? ` 换色三角 ${d.recolored}` : ''))
}
// 缓存：同一份
assert.equal(S.load('SM_Bld_House_01'), S.load('SM_Bld_House_01'))
assert.equal(S.loadVariant('SM_Bld_House_01', null), S.load('SM_Bld_House_01'))
assert.equal(S.variantKey('SM_Bld_House_03', { rot: 90, mirror: true, pal: 2 }), 'SM_Bld_House_03|r90m|p2')
const rk = S.readKinds('SM_Bld_House_01')
assert.deepEqual([rk.nx, rk.ny, rk.nz], [32, 17, 24])
assert.deepEqual(Array.from(rk.kinds), Array.from(S.load('SM_Bld_House_01').kinds))

// ---------------------------------------------------------------- 装饰 / 代理、Jitter、VariantPoint / Dims、Footprint
const dl = runLua(LUA_PRE + `
local Synty = require('Game.Synty')
local scene = NewNode('scene')
local function decorInfo(name, dir)
  local d = Synty.LoadDecor(name, dir)
  local r = { min = d.min, size = d.size, color = d.color, np = #d.pieces, nt = #d.tri // 3 }
  local nv = 0
  for i in pairs(d.vx) do if i + 1 > nv then nv = i + 1 end end
  r.nv = nv
  local s = 0.0
  for i = 0, nv - 1 do s = s + d.vx[i] + 2 * d.vy[i] + 3 * d.vz[i] + 5 * d.vu[i] + 7 * d.vv[i] end
  r.vsum = s
  r.pieces = {}
  for i, p in ipairs(d.pieces) do r.pieces[i] = { p.triStart, p.triCount, p.cx, p.cy, p.cz, p.color[1], p.color[2], p.color[3] } end
  return r
end
local function modelInfo(name, piece, dir, mirror, pal)
  Synty.DecorModel(scene, name, piece, dir, mirror, pal)
  local b = scene.children[1]
  local g = b.children[#b.children].components[1].geoms[0]
  local sp = 0.0
  for i = 1, #g.v, 3 do sp = sp + (g.v[i] + 2 * g.v[i + 1] + 3 * g.v[i + 2]) * (((i - 1) // 3) % 5 + 1) end
  local su = 0.0
  for i = 1, #g.uv, 2 do su = su + g.uv[i] + 2 * g.uv[i + 1] end
  return { n = #g.v // 3, sp = sp, su = su }
end
local out = {
  barrier = decorInfo('SM_Prop_Barrier_01'), car = decorInfo('SM_Veh_Car_Taxi_01'), proxy = decorInfo('SM_Bld_House_01', 'Proxy'),
  m1 = modelInfo('SM_Veh_Car_Taxi_01', nil), m2 = modelInfo('SM_Veh_Car_Taxi_01', 2), m3 = modelInfo('SM_Bld_House_03', nil, 'Proxy', true, 3),
  jit = {}, vp = {}, fp = {},
}
for k = 0, 30 do
  local a, b, c = Synty.Jitter(k * 7 - 40, k * 3, 200 - k * 11)
  out.jit[#out.jit + 1] = { a, b, c }
end
for _, v in ipairs({ { rot = 0 }, { rot = 90 }, { rot = 180, mirror = true }, { rot = 270 }, { rot = -90, mirror = true } }) do
  local x, z = Synty.VariantPoint(32, 24, 1.3, 4.7, v)
  local X, Z = Synty.VariantDims(32, 24, v)
  out.vp[#out.vp + 1] = { x, z, X, Z }
end
for _, yaw in ipairs({ 0, 30, 90, 200 }) do
  local a, b, c, d = Synty.Footprint('SM_Prop_BusStop_01', 3.0, -2.0, yaw, 6.5, 0.2)
  out.fp[#out.fp + 1] = { a, b, c, d }
end
out.sp = {}
for _, v in ipairs({ { rot = 90, mirror = true, pal = 2 }, { rot = 180 }, { rot = 270, mirror = true } }) do
  local d = Synty.LoadVariant('SM_Bld_House_03', v)
  local t = {}
  for i = 0, 3000, 137 do local x, y, z = Synty.SkinPos(d, i); t[#t + 1] = { x, y, z } end
  out.sp[#out.sp + 1] = t
end
print(json(out))`)

;[{ rot: 90, mirror: true, pal: 2 }, { rot: 180 }, { rot: 270, mirror: true }].forEach((v, k) => {
  const d = S.loadVariant('SM_Bld_House_03', v)
  let n = 0
  for (let i = 0; i <= 3000; i += 137) S.skinPos(d, i).forEach((x, j) => near(x, dl.sp[k][n][j], 1e-12, 'SkinPos')), n++
})

function decorInfo(d) {
  let vsum = 0
  for (let i = 0; i < d.vx.length; i++) vsum += d.vx[i] + 2 * d.vy[i] + 3 * d.vz[i] + 5 * d.vu[i] + 7 * d.vv[i]
  return { min: d.min, size: d.size, color: d.color, np: d.pieces.length, nt: d.tri.length / 3, nv: d.vx.length, vsum,
    pieces: d.pieces.map(p => [p.triStart, p.triCount, p.cx, p.cy, p.cz, ...p.color]) }
}
for (const [key, name, dir] of [['barrier', 'SM_Prop_Barrier_01', null], ['car', 'SM_Veh_Car_Taxi_01', null], ['proxy', 'SM_Bld_House_01', 'Proxy']]) {
  const T = decorInfo(S.loadDecor(name, dir)), L = dl[key]
  for (const k of ['np', 'nt', 'nv']) assert.equal(T[k], L[k], key + '.' + k)
  near(T.vsum, L.vsum, 1e-12, key + ' 顶点')
  for (let i = 0; i < 3; i++) { near(T.min[i], L.min[i]); near(T.size[i], L.size[i]); near(T.color[i], L.color[i]) }
  T.pieces.forEach((p, i) => p.forEach((v, j) => near(v, L.pieces[i][j], 1e-12, `${key} 碎片 ${i}`)))
}
for (const [key, args] of [['m1', ['SM_Veh_Car_Taxi_01', null]], ['m2', ['SM_Veh_Car_Taxi_01', 1]], ['m3', ['SM_Bld_House_03', null, 'Proxy', true, 3]]]) {
  const m = S.decorMesh(...args), L = dl[key]
  assert.equal(m.vertexCount, L.n, key + ' 顶点数')
  let sp = 0, su = 0
  for (let v = 0; v < m.vertexCount; v++) {
    sp += (m.positions[v * 3] + 2 * m.positions[v * 3 + 1] + 3 * m.positions[v * 3 + 2]) * ((v % 5) + 1)
    su += m.uvs[v * 2] + 2 * m.uvs[v * 2 + 1]
  }
  near(sp, L.sp, 2e-6, key + ' 模型顶点'); near(su, L.su, 2e-6, key + ' 模型 uv')
}
dl.jit.forEach((j, k) => assert.deepEqual(S.jitter(k * 7 - 40, k * 3, 200 - k * 11), j, 'Jitter ' + k))
;[{ rot: 0 }, { rot: 90 }, { rot: 180, mirror: true }, { rot: 270 }, { rot: -90, mirror: true }].forEach((v, k) => {
  const [x, z] = S.variantPoint(32, 24, 1.3, 4.7, v)
  const [X, Z] = S.variantDims(32, 24, v)
  near(x, dl.vp[k][0]); near(z, dl.vp[k][1]); assert.equal(X, dl.vp[k][2]); assert.equal(Z, dl.vp[k][3])
})
;[0, 30, 90, 200].forEach((yaw, k) => S.footprint('SM_Prop_BusStop_01', 3.0, -2.0, yaw, 6.5, 0.2).forEach((v, j) => near(v, dl.fp[k][j], 1e-12, 'Footprint')))

// ---------------------------------------------------------------- 蓝图 / 材质注册（键名、克隆出来的色调）
const bl = runLua(LUA_PRE + `
local Synty = require('Game.Synty')
local Config = require('Game.Config')
local km = Synty.RegisterMaterials(Synty.Load('SM_Bld_House_01'), { wall = { base = 'brick', span = 12, name = '砖墙' }, roof = { base = 'wood', span = 14, name = '木屋顶' } })
local out = { keys = {}, tones = Config.Materials[km[10]].tones, span = Config.Materials[km[10]].span, pat = Config.Materials[km[10]].pattern, rspan = Config.Materials[km[11]].span }
for _, k in ipairs({ 10, 11, 12, 13, 14, 15, 16 }) do out.keys[#out.keys + 1] = km[k] end
out.keys[#out.keys + 1] = km.inner
local bp = Synty.Blueprint('SM_Bld_House_01', { name = 'x', origin = Vector3(0, 0, 0), materials = { wall = { base = 'brick', span = 12, name = '砖墙' } } })
local n, h = 0, 0
bp.build(function(x, y, z, m) n = n + 1; h = h + (x + 3 * y + 7 * z) * #m end)
out.n, out.h, out.mat, out.inner, out.jitter = n, h, bp.material, bp.innerMat, bp.jitter
print(json(out))`)
{
  const km = S.registerMaterials(S.load('SM_Bld_House_01'), { wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' } })
  assert.deepEqual([10, 11, 12, 13, 14, 15, 16].map(k => km[k]).concat([km.inner]), bl.keys)
  const wm = S.CONFIG.Materials[km[10]]
  wm.tones.forEach((t, i) => t.forEach((v, j) => near(v, bl.tones[i][j], 1e-12, '克隆色调')))
  assert.equal(wm.span, bl.span); assert.equal(wm.pattern, bl.pat); assert.equal(S.CONFIG.Materials[km[11]].span, bl.rspan)
  const bp = S.blueprint('SM_Bld_House_01', { name: 'x', origin: { x: 0, y: 0, z: 0 }, materials: { wall: { base: 'brick', span: 12, name: '砖墙' } } })
  let n = 0, h = 0
  const utf8len = s => Buffer.byteLength(s, 'utf8')
  bp.build((x, y, z, m) => { n++; h += (x + 3 * y + 7 * z) * utf8len(m) })
  assert.equal(n, bl.n); assert.equal(h, bl.h)
  assert.equal(bp.material, bl.mat); assert.equal(bp.innerMat, bl.inner); assert.equal(bp.jitter, bl.jitter)
}

console.log('synty ok')
