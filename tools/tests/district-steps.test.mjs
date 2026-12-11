// 按栋激活分帧建楼（≈ 原版 Yield.tick）：synty.ts 的 loadVariantSteps、wall.ts 的 Wall.build / anchorLooseSteps、
// district.ts 的 DistrictHost.loadVariantSteps / newWallSteps。
//   0) 城市包解析：三单里的楼型 / 变体 + 几栋最重的，分帧解析（loadVariantSteps）和一次解析（loadVariant）逐项一致。
//   1) lv22 / lv44 / lv28 的主楼：分帧建（Wall.build + anchorLooseSteps，一步一步推）和一次建（new Wall + anchorLoose）
//      出来的楼逐格一致：hp、cellb、调色板（含血量 / 裂纹 / 衰减 / 槽号缓存）、total、solid、钉子 anchors、分块、
//      外壳碎块表、整栋每一块的网格；打印每一步耗时（步数、最大、平均）。
//      分帧时每一步之间插一个别的墙做同步求支撑（模拟主循环在两步之间塌楼），检查分帧求解没和它共用暂存。
//   2) 接 District：host 给 newWallSteps = Wall.build、每帧 frameMs = 4 毫秒推，建好的楼（格子、钉子、跨楼挂点、
//      交给渲染层的每块网格）和一次建完（newWall + anchorLoose，frameMs 很大）完全一样；打印每类步骤的最大单步耗时。
//      另外挑一栋架空的楼（连廊 / 桥面）走一遍，覆盖分帧找挂点（attachElevated）。
// 耗时只打印、不判（机器快慢不一样）；判的是“确实分成了很多步”和结果一致。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { loadVoxel } from './_voxel.mjs'

const M = await loadVoxel(['assets/scripts/game/district', 'assets/scripts/game/level-site', 'assets/scripts/game/wall'])
const { District, levelSiteLoad, Wall } = M

const NOS = [22, 44, 28]
const FAR = -1e6

const sha = buf => createHash('sha1').update(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)).digest('hex')

/** 一块网格的摘要（几个 TypedArray 的哈希 + 分段） */
function meshSum(m) {
  if (!m) return null
  const one = d => d ? { pos: sha(d.positions), nrm: sha(d.normals), col: d.colors ? sha(d.colors) : null, uv: d.uvs ? sha(d.uvs) : null,
    idx: sha(d.indices), vc: d.vertexCount, ic: d.indexCount, groups: JSON.stringify(d.groups) } : null
  return { index: m.chunk.index, solid: one(m.solid), alpha: one(m.alpha), skin: one(m.skin) }
}

/** 城市包解析结果的摘要（TypedArray 取哈希，别的原样） */
function dataSum(d) {
  if (!d) return null
  const out = {}
  for (const k of Object.keys(d).sort()) {
    const v = d[k]
    out[k] = ArrayBuffer.isView(v) ? `${v.constructor.name}:${v.length}:${sha(v)}` : JSON.stringify(v)
  }
  return out
}

/** 一栋楼要比的东西（不含网格） */
function wallSum(w) {
  const arr = a => a ? sha(a) : null
  return {
    skin: dataSum(w.skin),
    dims: [w.nx, w.ny, w.nz, w.cell, w.ox, w.oy, w.oz], total: w.total, solid: w.solid,
    hp: sha(w.hp), cellb: sha(w.cellb), pal: w.pal,
    palHp: arr(w.palHp), palCrack: arr(w.palCrack), palLoss: arr(w.palLoss), palSlot: arr(w.palSlot), palSlotSkin: arr(w.palSlotSkin), palAlpha: arr(w.palAlpha),
    anchors: [...w.anchors].sort((a, b) => a[0] - b[0]).map(x => x.join(':')).join(','),
    chunks: JSON.stringify(w.chunks), ncxyz: [w.ncx, w.ncy, w.ncz],
    kinds: w.kinds === w.skin?.kinds, pieceOf: w.pieceOf === w.skin?.pieceOf, pieceStart: arr(w.pieceStart), pieceCells: arr(w.pieceCells),
    chunkPieces: JSON.stringify(w.chunkPieces ?? null), seenStamp: w.seenStamp ? w.seenStamp.length : null, hasStairs: w.hasStairs,
    jitter: w.jitter, innerMat: w.innerMat, material: w.material, elevated: !!w.elevated,
    attach: w.attach ? JSON.stringify(w.attach.map(a => [a.i, a.host.id, a.px, a.py, a.pz, a.dx, a.dy, a.dz])) : null,
    _expanding: w._expanding,
  }
}

/** 一步步推一个生成器，记下每一步（每次 next）的毫秒数；between = 每两步之间要做的事 */
function drive(gen, times, between) {
  for (;;) {
    const t0 = performance.now()
    const r = gen.next()
    times.push(performance.now() - t0)
    if (r.done) return r.value
    if (between) between()
  }
}

/** 楼的名字（生成的楼没起名时用生成器类型） */
const nameOf = s => s.label || (s.gen ? `生成楼 ${s.gen.gen}` : s.model)

function fmt(times) {
  const max = Math.max(...times), sum = times.reduce((a, b) => a + b, 0)
  return `${times.length} 步，最大 ${max.toFixed(2)} ms，平均 ${(sum / times.length).toFixed(3)} ms，合计 ${sum.toFixed(1)} ms`
}

const baseHost = {
  loadVariant: (m, v) => M.loadVariant(m, v), loadSynty: m => M.load(m), blueprint: (m, def) => M.blueprint(m, def),
  newWall: bp => new Wall(bp), setWallEnabled() {}, destroyWall() {}, freezeWall: () => ({}),
  placeProxy: () => ({}), placeGenProxy: () => ({}), setNodeEnabled() {}, removeNode() {},
  isSyntyLoaded: k => M.isLoaded(k), releaseSynty: k => M.release(k), log: m => console.log(m),
}

/**
 * 在 District 里把第 idx 栋（0 基）建起来：stepped = 用 newWallSteps（Wall.build）+ anchorLooseSteps、每帧 4 毫秒；
 * 否则一次建完（newWall + anchorLoose，frameMs 很大）。返回楼、交给渲染层的网格、帧数、统计
 */
function districtBuild(no, idx, stepped, between) {
  const r = levelSiteLoad(no, {})
  const meshes = []
  let bp = null
  const host = {
    ...baseHost,
    newWall: b => {
      bp = b
      const w = new Wall(b)
      if (!stepped) w.anchorLooseSteps = undefined   // 一次建完：District 退回同步的 anchorLoose
      return w
    },
    applyChunk: (_w, _ch, mesh) => meshes.push(meshSum(mesh)),
  }
  if (stepped) {
    host.newWallSteps = function* (b) { bp = b; return yield* Wall.build(b) }
    host.loadVariantSteps = (m, v) => M.loadVariantSteps(m, v)
  }
  const d = new District()
  d.init(host, [])
  d.frameMs = stepped ? 4 : 1e9
  d.load(r.info.list, 'level:' + no)
  const s = d.slots()[idx]
  // 解析缓存放掉，让这一遍真的去解析（分帧时走 loadVariantSteps）
  if (!s.gen) { M.release(s.key); M.release(s.model) }
  assert.ok(d.request(s, true), `#${no} 第 ${idx + 1} 栋排上队`)
  let frames = 0
  while (s.state !== 'active') {
    d.update(1 / 60, FAR, FAR)
    frames++
    if (between) between()
    assert.ok(frames < 5000, `#${no} 建不完`)
  }
  return { s, w: s.wall, bp, meshes, frames, stats: d.stats() }
}

// ---------------------------------------------------------------- 0) 城市包解析：分帧（loadVariantSteps）vs 一次（loadVariant）
// 三单里的城市包楼（含变体）+ 几栋最重的（大板楼镜像换色、车站、转 270° 的房子）
console.log('城市包解析（Synty.loadVariantSteps）vs 一次解析（loadVariant）：')
{
  const want = new Map()
  for (const no of NOS) for (const b of levelSiteLoad(no, {}).info.list) if (b.model) want.set(M.variantKey(b.model, b), [b.model, b])
  for (const [m, v] of [['SM_Bld_Apartments_Block_01', { rot: 0, mirror: true, pal: 1 }], ['SM_Bld_Apartments_Block_02', { rot: 0, mirror: true, pal: 6 }],
    ['SM_Bld_Station_01', { rot: 0, mirror: true, pal: 2 }], ['SM_Bld_House_11', { rot: 270, pal: 3 }]]) want.set(M.variantKey(m, v), [m, v])
  let worst = null
  for (const [key, [m, v]] of want) {
    M.release(key); M.release(m)
    let t0 = performance.now()
    const a = M.loadVariant(m, v)
    const tSync = performance.now() - t0
    M.release(key); M.release(m)
    const times = []
    const b = drive(M.loadVariantSteps(m, v), times)
    assert.ok(a && b, `${key} 解析出来了`)
    assert.deepEqual(dataSum(b), dataSum(a), `${key} 分帧解析和一次解析不一样`)
    assert.equal(M.loadVariant(m, v), b, `${key} 分帧解析的结果进了缓存`)
    const max = Math.max(...times)
    if (!worst || tSync > worst.tSync) worst = { key, tSync, times, max }
  }
  console.log(`  ${want.size} 个楼型 / 变体逐项一致（格子种类、碎块、顶点、三角形、换色）`)
  console.log(`  最重的 ${worst.key}：一次解析 ${worst.tSync.toFixed(2)} ms；分帧 ${fmt(worst.times)}`)
}

// ---------------------------------------------------------------- 1) 主楼：分帧建 vs 一次建，逐格比
console.log('分帧建楼（Wall.build + anchorLooseSteps）vs 一次建（new Wall + anchorLoose）：')
for (const no of NOS) {
  const r = levelSiteLoad(no, {})
  const mi = r.info.list.findIndex(b => b.main)
  assert.ok(mi >= 0, `#${no} 有主楼`)
  // 先在 District 里一次建完一遍，拿到它用的蓝图（和激活时一模一样）
  const ref = districtBuild(no, mi, false)
  const bp = ref.bp
  assert.ok(bp, `#${no} 拿到蓝图`)
  assert.ok(typeof bp.build?.steps === 'function', `#${no} 蓝图带分帧版 build.steps`)

  // 一次建
  let t0 = performance.now()
  const a = new Wall(bp)
  const tNew = performance.now() - t0
  t0 = performance.now()
  const nA = a.anchorLoose()
  const tAnchor = performance.now() - t0

  // 分帧建；每两步之间让另一堵墙做一次同步求支撑（会用共用暂存；分帧那边要不受影响）
  const other = new Wall(bp)
  other.anchorLoose()
  let hit = 0
  const between = () => {
    // 每次拆掉 other 第一层的一格，再求支撑（掉一些格子），模拟主循环在两步之间塌楼
    for (let k = 0; k < 64 && hit < other.hp.length; k++, hit++) {
      const i = hit * 7 % other.hp.length
      if (other.hp[i] > 0) { other.hp[i] = 0; other.solid--; break }
    }
    other.solveSupport()
  }
  const tWall = [], tSup = []
  const b = drive(Wall.build(bp), tWall, between)
  const nB = drive(b.anchorLooseSteps(), tSup, between)

  assert.equal(nB, nA, `#${no} 钉住格数`)
  const sa = wallSum(a), sb = wallSum(b)
  for (const k of Object.keys(sa)) assert.deepEqual(sb[k], sa[k], `#${no} 主楼 ${k} 分帧建和一次建不一样`)
  // 和 District 里一次建完的那栋也一样（District 还建了网格，dirty 已清；比格子和钉子）
  const sr = wallSum(ref.w)
  for (const k of ['hp', 'cellb', 'pal', 'total', 'solid', 'anchors', 'pieceStart', 'pieceCells', 'chunkPieces']) assert.deepEqual(sb[k], sr[k], `#${no} 和 District 一次建的 ${k} 不一样`)
  // 每一块的网格
  let nMesh = 0
  for (let c = 0; c < a.chunks.length; c++) {
    assert.deepEqual(meshSum(b.buildChunk(b.chunks[c])), meshSum(a.buildChunk(a.chunks[c])), `#${no} 第 ${c} 块网格`)
    nMesh++
  }
  assert.ok(tWall.length >= 5, `#${no} 建墙确实分成了很多步（${tWall.length}）`)
  if (nA > 0) assert.ok(tSup.length >= 3, `#${no} 钉悬空装饰确实分成了很多步（${tSup.length}）`)
  console.log(`  #${no} 主楼「${nameOf(ref.s)}」${a.nx}×${a.ny}×${a.nz}（实心 ${a.total} 格，钉住 ${nA}，${nMesh} 块网格）逐格一致`)
  console.log(`      一次建：new Wall ${tNew.toFixed(2)} ms，anchorLoose ${tAnchor.toFixed(2)} ms`)
  console.log(`      分帧建：建墙 ${fmt(tWall)}`)
  console.log(`              钉装饰 ${fmt(tSup)}`)
  console.log(`      每步耗时（ms）建墙：${tWall.map(t => t.toFixed(2)).join(' ')}`)
  console.log(`      每步耗时（ms）钉装饰：${tSup.map(t => t.toFixed(2)).join(' ')}`)
}

// ---------------------------------------------------------------- 2) 接 District：每帧 4 毫秒推，和一次建完一样
console.log('接 District（newWallSteps = Wall.build，frameMs = 4）：')
/** 找一栋架空的楼（连廊、桥面），覆盖分帧找挂点 */
function findElevated() {
  for (const no of [36, 21, 26, 45, 70]) {
    const r = levelSiteLoad(no, {})
    const d = new District()
    d.init({ ...baseHost }, [])
    d.load(r.info.list, 'level:' + no)
    const i = d.slots().findIndex(s => s.origin.y > 0.01)
    if (i >= 0) return [no, i]
  }
  return null
}
const cases = NOS.map(no => [no, levelSiteLoad(no, {}).info.list.findIndex(b => b.main)])
const el = findElevated()
assert.ok(el, '找到一栋架空的楼')
cases.push(el)
for (const [no, idx] of cases) {
  const one = districtBuild(no, idx, false)
  const st = districtBuild(no, idx, true)
  const sa = wallSum(one.w), sb = wallSum(st.w)
  for (const k of Object.keys(sa)) assert.deepEqual(sb[k], sa[k], `#${no} 第 ${idx + 1} 栋 District 分帧建 ${k} 不一样`)
  assert.deepEqual(st.meshes, one.meshes, `#${no} 第 ${idx + 1} 栋交给渲染层的网格`)
  assert.equal(st.s.cells, one.s.cells, `#${no} 预算格数`)
  if (one.w.attach) assert.ok(one.w.attach.length > 0, `#${no} 架空楼有挂点`)
  const sm = st.stats.stepMs
  const parts = Object.entries(sm).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('，')
  console.log(`  #${no} 第 ${idx + 1} 栋「${nameOf(st.s)}」${one.w.attach ? `（架空，挂点 ${one.w.attach.length} 个）` : ''}：` +
    `${st.frames} 帧建好、和一次建完一致；单步最大 ${st.stats.maxStepMs.toFixed(2)} ms（一次建完时 ${one.stats.maxStepMs.toFixed(2)} ms）`)
  console.log(`      各步骤最大单步（ms）：${parts}`)
}
console.log('district-steps ok')
