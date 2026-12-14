// 格子墙顶点样式（≈ Wall.lua slotStyle）对拍原版：半透明（玻璃）粗糙度 = def.roughness 或 0.1、金属度 0；
// 碎渣 / 塌落块仍用 Wall.SlotMaterial（Mat.Alpha 粗糙度 1）；不透明材质两者一样
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const { slotMaterial, slotStyleMaterial } = await load(['assets/scripts/game/mat'])

const g = slotStyleMaterial('glass', 1, false)
assert.equal(g.kind, 'alpha')
assert.equal(g.roughness, 0.1, `玻璃格子墙粗糙度 0.1：${g.roughness}`)
assert.equal(g.metallic, 0)
assert.equal(g.a, 0.42)
assert.equal(slotMaterial('glass', 1, false).roughness, 1, '玻璃碎渣（Mat.Alpha）粗糙度 1')
const gc = slotStyleMaterial('glass', 2, true)
assert.ok(gc.r < 0.55 && gc.key !== g.key, '开裂、第 2 色调：变暗、另一份')
for (const m of ['brick', 'steel', 'concrete']) {
  assert.equal(slotStyleMaterial(m, 1, false), slotMaterial(m, 1, false), `${m}：不透明材质同 SlotMaterial`)
}
console.log('mat-style：玻璃格子墙粗糙度 0.1、碎渣仍 1、不透明材质不变 全部通过')
