// 按栋激活接渲染层（render/district-host.ts 的 makeDistrictHost）：用一个记账的假 GameWorld 跑一单大地块，
// 看代理怎么摆（城市包 placeSynty kind 'proxy'、生成楼 placeMesh）、走近的楼怎么分帧建（先藏、一块块 applyChunk、再显示、代理藏掉），
// 冻结 / 复原 / 卸载时句柄有没有收干净。
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/render/district-host', 'assets/scripts/game/district', 'assets/scripts/game/level-site', 'assets/scripts/game/synty'])
M.setLoader((dir, name) => { const p = `assets/resources/synty/${dir}/${name}.bin`; return existsSync(p) ? new Uint8Array(readFileSync(p)) : null })

/** 记账的假 World：句柄是普通对象，记着可见 / 删除 */
function fakeWorld() {
  const log = { synty: 0, mesh: 0, chunks: 0, visible: new Map(), removed: 0, frozen: 0, walls: new Set() }
  const handles = new Set()
  const h = (kind, extra) => { const o = { kind, on: true, ...extra }; handles.add(o); return o }
  return {
    log, handles,
    placeSynty: p => { log.synty++; assert.equal(p.kind, 'proxy'); assert.ok(p.scale === 6.5 && [0, 90, 180, 270].includes(((p.yaw % 360) + 360) % 360)); return h('synty', { p }) },
    placeMesh: (mesh, origin, textured) => { log.mesh++; assert.ok(mesh.vertexCount > 0 && textured); return h('mesh', { origin }) },
    applyChunk: (w, mesh) => { log.chunks++; log.walls.add(w); assert.ok(mesh.chunk) },
    setWallVisible: (w, on) => { log.visible.set(w, on) },
    removeWall: w => { log.walls.delete(w) },
    freezeWall: w => { log.frozen++; log.walls.delete(w); return h('frozen', {}) },
    setVisible: (x, on) => { x.on = on },
    remove: x => { if (handles.delete(x)) log.removed++ },
  }
}

const report = []
for (const no of [41, 61]) {
  const r = M.levelSiteLoad(no, {})
  const world = fakeWorld()
  const d = new M.District()
  d.init(M.makeDistrictHost(world), [])
  d.frameMs = 1e9
  d.load(r.info.list, 'level:' + no)
  const slots = d.slots()
  const nSyn = slots.filter(s => !s.gen).length, nGen = slots.filter(s => s.gen).length
  assert.equal(world.log.synty, nSyn, '每栋城市包楼一个代理')
  assert.equal(world.log.mesh, nGen, '每栋生成楼一个整栋外壳')
  // 站在出生点走几帧：附近的楼激活
  for (let k = 0; k < 40; k++) d.update(1 / 30, r.info.start.x, r.info.start.z)
  const active = slots.filter(s => s.state === 'active')
  assert.ok(active.length > 0, '出生点附近有楼激活')
  for (const s of active) {
    assert.equal(world.log.visible.get(s.wall), true, '建好的楼显示出来')
    assert.equal(s.proxy.on, false, '代理藏掉')
  }
  assert.ok(world.log.chunks > 0)
  // 走到地图另一头：超预算时冻结远处的楼（这里把预算压低逼它冻结）
  d.budget = 1
  const far = slots.reduce((a, s) => (s.x0 > a.x0 ? s : a), slots[0])
  for (let k = 0; k < 400; k++) d.update(1 / 30, far.x1 + 30, far.z1 + 30)
  // 卸载：所有句柄（代理、外壳、冻结外观）都要删掉
  d.unload()
  assert.equal(world.handles.size, 0, `卸载后还剩 ${world.handles.size} 个句柄`)
  report.push(`#${no}：${nSyn} 个城市包代理 + ${nGen} 个生成楼外壳；出生点激活 ${active.length} 栋、交来 ${world.log.chunks} 块网格；冻结 ${world.log.frozen} 次；卸载后句柄清零`)
}
console.log('render-district 通过\n' + report.join('\n'))
