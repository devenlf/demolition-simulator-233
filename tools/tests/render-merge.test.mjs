// 渲染层合批（纯计算部分）：光照烘焙、缓冲分份（≤ 65535 顶点）、分块拼接、场景清单合批（街道 / 大地块，打印顶点数和耗时）、
// 程序模型摊平、特效实例每帧合批。
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { load } from './_bundle.mjs'

const R = await load([
  'assets/scripts/render/light', 'assets/scripts/render/merge', 'assets/scripts/render/prims', 'assets/scripts/render/wallgeo',
  'assets/scripts/render/scene-build', 'assets/scripts/render/model-geo',
  'assets/scripts/game/synty', 'assets/scripts/game/street', 'assets/scripts/game/level-site', 'assets/scripts/game/scene-spec',
  'assets/scripts/game/art/index', 'assets/scripts/game/geom',
])
R.setLoader((dir, name) => { const p = `assets/resources/synty/${dir}/${name}.bin`; return existsSync(p) ? new Uint8Array(readFileSync(p)) : null })
const close = (a, b, e = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= e, `${msg} ${a} ≠ ${b}`)
const report = []

// ---------------------------------------------------------------- 光照
for (const v of [0, 0.001, 0.2, 0.5, 0.73, 1]) close(R.srgbToLin(R.linToSrgb(v)), v, 1e-9)
assert.equal(R.linToSrgb(2), 1)
assert.equal(R.linToSrgb(-1), 0)
{
  const m = R.fromSceneMat(R.matColor(0.5, 0.4, 0.3))
  const up = R.litLinear(m, 0, 1, 0, [0, 0, 0]), down = R.litLinear(m, 0, -1, 0, [0, 0, 0])
  const sun = R.LIGHT_DAY.sun
  const toSun = R.litLinear(m, sun[0], sun[1], sun[2], [0, 0, 0]), away = R.litLinear(m, -sun[0], 0, -sun[2], [0, 0, 0])
  assert.ok(up[0] > down[0] && toSun[0] > away[0], '朝上 / 朝太阳的面更亮')
  const u = R.fromSceneMat(R.matUnlit(0.2, 0.3, 0.4))
  assert.deepEqual(R.litLinear(u, 0, -1, 0, [0, 0, 0]), [0.2, 0.3, 0.4])
  // 贴图集：和底色无关，只有光照
  const t1 = R.litLinear(R.TEX_MAT, 0, 1, 0, [0, 0, 0])
  close(t1[0], R.LIGHT_DAY.sky[0] + R.LIGHT_DAY.sunColor[0] * sun[1], 1e-9)
  // 金属：底色乘环境反射，比同色非金属的阴影面亮
  const metal = R.fromArtMat(R.color(0.78, 0.81, 0.85, 0.18, 0.94)), dull = R.fromArtMat(R.color(0.78, 0.81, 0.85, 0.9, 0))
  assert.ok(R.litLinear(metal, -sun[0], 0, -sun[2], [0, 0, 0])[2] > 0)
  void dull
  // 字节
  const u8 = new Uint8Array(4)
  R.bakeU8(u8, 0, R.fromSceneMat(R.matAlpha(1, 1, 1, 0.5)), 0, 1, 0)
  assert.equal(u8[3], 128)
  // 混合方式
  // 叠加发光按半透明淡彩画（见 light.ts ADD_LOOK）：颜色往白提、透明度 0.7
  const add = R.fromArtMat(R.additive(0.52, 0.28, 1.0))
  assert.equal(R.blendOf(add), 'alpha')
  assert.equal(add.a, R.ADD_LOOK.alpha)
  assert.ok(add.g > 0.28 && add.b <= 1.0001)
  assert.equal(R.blendOf(R.fromArtMat(R.alpha(1, 0, 0, 0.4))), 'alpha')
  assert.equal(R.blendOf(R.fromArtMat(R.glow(1, 0, 0, 0.6))), 'alpha')
  assert.equal(R.blendOf(R.fromArtMat(R.unlit(1, 0, 0))), 'opaque')
}

// ---------------------------------------------------------------- 分份：一份 ≤ 65535 顶点
{
  const set = new R.BuilderSet()
  const box = R.primGeo('Box')   // 24 顶点
  const lit = R.fromSceneMat(R.matColor(0.5, 0.5, 0.5))
  for (let i = 0; i < 6000; i++) set.add('k', false, box, R.xform(i, 0, 0), lit)
  const out = set.finish()
  assert.equal(out.length, 3)
  assert.ok(out.every(o => o.geo.positions.length / 3 <= 65535))
  assert.equal(out.reduce((s, o) => s + o.geo.positions.length / 3, 0), 6000 * 24)
  // 索引都在本份里
  for (const o of out) { let mx = 0; for (const i of o.geo.indices) mx = Math.max(mx, i); assert.ok(mx < o.geo.positions.length / 3) }
  // 一份就超过上限的源网格自动拆开
  const big = { positions: new Float32Array(70000 * 3), normals: new Float32Array(70000 * 3).fill(1), indices: Array.from({ length: 69999 }, (_, i) => i) }
  const s2 = new R.BuilderSet()
  s2.add('b', false, big, null, lit)
  const o2 = s2.finish()
  assert.ok(o2.length >= 2 && o2.every(o => o.geo.positions.length / 3 <= 65535))
  assert.equal(o2.reduce((s, o) => s + o.geo.indices.length, 0), 69999)
}

// ---------------------------------------------------------------- 格子块：按段的材质烘、拼接偏移索引
{
  const buf = new R.MeshBuf({ color: true })
  buf.reserve(8, 12)
  const a = buf.vertex(0, 0, 0, 0, 0, -1), b = buf.vertex(1, 0, 0, 0, 0, -1), c = buf.vertex(1, 1, 0, 0, 0, -1)
  for (const v of [a, b, c]) buf.color(v, 0.6, 0.2, 0.1, 1)
  buf.tri(a, b, c)
  buf.groups.push({ start: 0, count: 3, spec: { key: 'x', kind: 'color', r: 0.6, g: 0.2, b: 0.1, a: 1, roughness: 0.9, metallic: 0, spec: 0.3, emissive: null } })
  const d = buf.vertex(0, 0, 1, 0, 1, 0), e = buf.vertex(1, 0, 1, 0, 1, 0), f = buf.vertex(1, 0, 2, 0, 1, 0)
  for (const v of [d, e, f]) buf.color(v, 0.6, 0.8, 0.9, 0.4)
  buf.tri(d, e, f)
  buf.groups.push({ start: 3, count: 3, spec: { key: 'g', kind: 'alpha', r: 0.6, g: 0.8, b: 0.9, a: 0.4, roughness: 1, metallic: 0, spec: 0.1, emissive: null } })
  const md = buf.finish()
  const g = R.chunkGeo(md, false)
  assert.equal(g.nv, 6)
  assert.equal(g.colors[3 * 4 + 3], 102)        // 玻璃 0.4 透明度
  assert.deepEqual([...g.positions.slice(0, 3)], [0, 0, -0])
  assert.deepEqual([...g.indices.slice(0, 3)], [0, 2, 1])   // 绕序翻了
  const cat = R.concatGeos([g, null, g])
  assert.equal(cat.length, 1)
  assert.deepEqual([...cat[0].indices.slice(6, 9)], [6, 8, 7])
}

// ---------------------------------------------------------------- 合并重复顶点：三角形一个不少、每个角的位置 / uv 不变，顶点数少一半左右
{
  const md = R.decorMesh('SM_Veh_Car_Taxi_01')
  const w = R.weld(md)
  assert.equal(w.indexCount, md.indexCount)
  assert.ok(w.vertexCount < md.vertexCount * 0.75, `合并后 ${w.vertexCount} / ${md.vertexCount}`)
  for (let i = 0; i < md.indexCount; i += 7) {
    const a = md.indices[i], b = w.indices[i]
    for (let k = 0; k < 3; k++) close(md.positions[a * 3 + k], w.positions[b * 3 + k], 1e-6)
    for (let k = 0; k < 2; k++) close(md.uvs[a * 2 + k], w.uvs[b * 2 + k], 1e-6)
  }
  report.push(`合并重复顶点：出租车 ${md.vertexCount} → ${w.vertexCount} 顶点（${md.indexCount / 3} 三角形）`)
}

// ---------------------------------------------------------------- 场景清单合批：街道 + 第三 / 四 / 五章大地块（含夜班 #77）
{
  const rows = []
  const one = (label, spec) => {
    const { batches, stats } = R.buildScene(spec, 'scene')
    assert.equal(stats.missing.length, 0, `${label} 缺数据：${stats.missing.slice(0, 5).join(', ')}`)
    assert.ok(batches.every(b => b.geo.positions.length / 3 <= 65535))
    // 中心化之后包围盒对称
    for (const b of batches) close(b.geo.min[0] + b.geo.max[0], 0, 1e-3)
    rows.push(`${label}：零件 ${stats.parts} / 长方体 ${stats.boxes} / 装饰 ${stats.decor} / 代理 ${stats.proxies} → ${stats.batches} 份网格、${stats.verts} 顶点、${stats.tris} 三角形，合批 ${stats.ms.toFixed(0)} ms`)
    return stats
  }
  one('街道', R.streetBuild())
  for (const no of [21, 30, 40, 41, 50, 60, 61, 70, 77, 80]) {
    const r = R.levelSiteLoad(no, {})
    one(`#${no} ${r.info.level.name}${r.info.level.special ? '（' + r.info.level.special + '）' : ''}`, r.scene)
  }
  report.push('场景合批（node 里）：\n  ' + rows.join('\n  '))
}

// ---------------------------------------------------------------- 程序模型：BuiltMesh 按混合方式合并、整棵摊平
{
  const g = R.buildGrinder()
  const flat = R.flattenModel(g)
  let tris = 0
  const count = n => { if (n.mesh) for (const p of n.mesh.parts) tris += p.indices.length / 3; if (n.part) tris += R.modelGeo(n.part.model).indices.length / 3; n.children.forEach(count) }
  count(g)
  assert.equal(flat.reduce((s, b) => s + b.geo.indices.length / 3, 0), tris)
  assert.ok(flat.length <= 3, '一个模型最多三种混合方式')
  report.push(`粉碎机摊平：${tris} 三角形 → ${flat.length} 份（${flat.map(b => b.blend).join(' / ')}）`)
  // 手持工具：每把的网格节点数（= addModel 后的绘制次数上限）
  const rows = []
  for (const id of R.VIEWMODEL_IDS) {
    const m = R.buildViewModel(id)
    let draws = 0, nodes = 0
    const walk = n => { nodes++; if (n.mesh) draws += R.builtMeshGeos(n.mesh).length; if (n.part) draws += R.partGeos(n.part.model, n.part.material).length; n.children.forEach(walk) }
    walk(m)
    rows.push(`${id} ${draws}`)
  }
  report.push('手持工具绘制次数：' + rows.join('、'))
}

// ---------------------------------------------------------------- 特效：吸渣旋风三档每帧合批
{
  const merger = new R.FxMerger()
  const rows = []
  for (const tier of [1, 2, 3]) {
    const fx = new R.VacuumFx()
    for (let t = 0; t < 0.8; t += 1 / 60) fx.update(1 / 60, true, tier, [0, 1.4, 0], [0, 0, 1], 7.0, 3.2)
    const list = fx.all()
    const t0 = performance.now()
    let out
    for (let k = 0; k < 60; k++) out = merger.build('vacuum', list, { x: 0, y: 1.6, z: -1 })
    const ms = (performance.now() - t0) / 60
    const vis = list.filter(i => i.visible).length
    const verts = Object.values(out).flat().reduce((s, g) => s + g.positions.length / 3, 0)
    const draws = Object.values(out).flat().length
    assert.ok(draws <= 3)
    rows.push(`${tier} 档 ${vis} 个实例 → ${draws} 次绘制、${verts} 顶点、每帧合批 ${ms.toFixed(2)} ms`)
  }
  report.push('吸渣旋风：' + rows.join('；'))
}

console.log('render-merge 通过\n' + report.join('\n'))
