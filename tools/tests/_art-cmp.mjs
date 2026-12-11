// 美术对拍的比较辅助：TS 的 ModelNode / BuiltMesh / MatSpec 和原版 Lua 跑出来的节点树（tools/parity/art-urho.lua 的 DumpNode）逐项比
import assert from 'node:assert/strict'

export const EPS = 1e-6
/** Lua 的空表 json 出来是 {}，当空数组用 */
export const arr = x => (Array.isArray(x) ? x : [])

export function close(a, b, what, eps = EPS) {
  if (!(Math.abs(a - b) < eps)) throw new Error(`${what}：TS ${a} vs Lua ${b}`)
}

/** 逐个比（误差 < 1e-6）。a 是 Float32Array（网格顶点）时允许 float32 自身的舍入：max(1e-6, |v|·2⁻²³)
 *  —— 原版 UrhoX 的顶点也是 float32 存的，世界坐标几十米的警示条 1e-6 本来就存不下 */
export function closeArr(a, b, what, eps = EPS) {
  b = arr(b)
  assert.equal(a.length, b.length, `${what} 长度 TS ${a.length} vs Lua ${b.length}`)
  const f32 = a instanceof Float32Array
  for (let i = 0; i < a.length; i++) {
    const e = f32 ? Math.max(eps, Math.abs(b[i]) * 1.1920929e-7) : eps
    if (!(Math.abs(a[i] - b[i]) < e)) throw new Error(`${what}[${i}]：TS ${a[i]} vs Lua ${b[i]}`)
  }
}

/** 四元数比较（q 与 -q 同一个旋转） */
export function closeQuat(q, l, what) {
  const d1 = Math.max(...q.map((v, i) => Math.abs(v - l[i])))
  const d2 = Math.max(...q.map((v, i) => Math.abs(v + l[i])))
  if (!(Math.min(d1, d2) < EPS)) throw new Error(`${what}：TS [${q}] vs Lua [${l}]`)
}

/** MatSpec 和原版 Material 的 technique / 参数一致 */
export function cmpMat(spec, m, what) {
  assert.ok(m, `${what}：Lua 没有材质`)
  assert.equal(spec.technique, m.tech, `${what} technique`)
  closeArr([spec.r, spec.g, spec.b, spec.a], m.diff, `${what} 颜色`)
  if (spec.kind === 'color' || spec.kind === 'alpha' || spec.kind === 'glow') {
    close(spec.metallic, m.metal, `${what} 金属度`)
    close(spec.roughness, m.rough, `${what} 粗糙度`)
    close(spec.specular, m.spec[0], `${what} 高光`)
  }
  if (spec.kind === 'glow') closeArr(spec.emissive, m.emis.slice(0, 3), `${what} 自发光`)
  else assert.ok(!m.emis, `${what}：原版有自发光`)
}

/** BuiltMesh 和原版 CustomGeometry 组件（每个子几何：顶点、法线、材质）一致；返回三角形数 */
export function cmpMesh(mesh, comp, what) {
  assert.equal(comp?.type, 'CustomGeometry', `${what}：Lua 没有 CustomGeometry`)
  const geoms = arr(comp.geoms)
  assert.equal(mesh.parts.length, geoms.length, `${what} 材质桶数 TS ${mesh.parts.length} vs Lua ${geoms.length}`)
  let tris = 0
  mesh.parts.forEach((p, i) => {
    const g = geoms[i]
    closeArr(p.positions, g.v, `${what} 桶${i} 顶点`)
    closeArr(p.normals, g.n, `${what} 桶${i} 法线`)
    assert.equal(p.indices.length, p.positions.length / 3, `${what} 桶${i} 索引数`)
    if (g.mat) cmpMat(p.material, g.mat, `${what} 桶${i} 材质`)
    tris += p.positions.length / 9
  })
  return tris
}

/** 节点树逐项比：名字、位置、旋转（TS 欧拉 → 四元数）、缩放、网格、内置模型零件、子节点顺序。返回 { nodes, tris, parts } */
export function cmpNode(ts, lua, euler, what = ts.name, stat = { nodes: 0, tris: 0, parts: 0, buckets: 0 }) {
  assert.equal(ts.name, lua.name, `${what} 名字`)
  closeArr(ts.position, lua.pos, `${what} 位置`)
  closeQuat(ts.quat ?? euler(...ts.rotation).toArray(), lua.rot, `${what} 旋转`)
  closeArr(ts.scale, lua.scale, `${what} 缩放`)
  const comps = arr(lua.comps)
  const geo = comps.find(c => c.type === 'CustomGeometry')
  if (ts.mesh) {
    stat.tris += cmpMesh(ts.mesh, geo, `${what}/网格`)
    stat.buckets += ts.mesh.parts.length
    if (ts.castShadows !== undefined) assert.equal(!!ts.castShadows, !!geo.shadow, `${what} 投影`)
  } else {
    assert.ok(!geo || arr(geo.geoms).length === 0, `${what}：Lua 有网格 TS 没有`)
  }
  const sm = comps.find(c => c.type === 'StaticModel')
  if (ts.part) {
    assert.ok(sm, `${what}：Lua 没有 StaticModel`)
    if (ts.part.model === 'Ring') assert.ok(sm.geoms, `${what}：Lua 不是程序圆环`)
    else assert.equal(`Models/${ts.part.model}.mdl`, sm.model, `${what} 内置模型`)
    cmpMat(ts.part.material, sm.mat, `${what} 零件材质`)
    if (ts.castShadows !== undefined) assert.equal(!!ts.castShadows, !!sm.shadow, `${what} 零件投影`)
    stat.parts++
  } else {
    assert.ok(!sm, `${what}：Lua 有 StaticModel TS 没有`)
  }
  const kids = arr(lua.kids)
  assert.equal(ts.children.map(c => c.name).join(','), kids.map(c => c.name).join(','), `${what} 子节点`)
  ts.children.forEach((c, i) => cmpNode(c, kids[i], euler, `${what}/${c.name}`, stat))
  stat.nodes++
  return stat
}

/** JS 数组 → Lua 表字面量 */
export const luaLit = v => JSON.stringify(v).replace(/\[/g, '{').replace(/\]/g, '}')

/** 特效实例（FxInst）和原版节点这一帧的记录 [可见, x, y, z, qw, qx, qy, qz, sx, sy, sz, 材质] 一致（不可见时只比可见性） */
export function cmpInst(inst, rec, what) {
  assert.equal(inst.visible ? 1 : 0, rec[0], `${what} 可见`)
  if (!rec[0]) return
  closeArr([inst.px, inst.py, inst.pz], rec.slice(1, 4), `${what} 位置`)
  closeQuat([inst.qw, inst.qx, inst.qy, inst.qz], rec.slice(4, 8), `${what} 旋转`)
  closeArr([inst.sx, inst.sy, inst.sz], rec.slice(8, 11), `${what} 缩放`)
  if (rec[11]) cmpMat(inst.material, rec[11], `${what} 材质`)
}

/** Geometry 和原版 CustomGeometry 子几何 { v, n } 一致 */
export function cmpGeom(g, lg, what) {
  closeArr(g.positions, lg.v, `${what} 顶点`)
  closeArr(g.normals, lg.n ?? lg.nrm, `${what} 法线`)
  return g.positions.length / 9
}

/** 和 art-urho.lua 的 Lcg 一样的 Park–Miller 随机数 */
export function lcg(seed) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}
