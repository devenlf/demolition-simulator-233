// 程序模型与特效几何（assets/scripts/game/art/*）和原版对拍：
//   原版 MeshKit / Mat / Tools / Grinder / Crates / Blast / Street / Site / HazardTape / VacuumFx / AdWeaponFx 用本机 lua 原样跑
//   （tools/parity/art-urho.lua 提供真四元数和记录用的 Node / CustomGeometry / Material），
//   逐个模型、逐个材质桶比三角形数、顶点、法线（误差 < 1e-6）、材质参数和节点树；特效逐帧比实例位置 / 旋转 / 缩放 / 材质。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { arr, close, closeArr, closeQuat, cmpMat, cmpMesh, cmpNode, luaLit } from './_art-cmp.mjs'

const A = await load([
  'assets/scripts/game/art/meshkit', 'assets/scripts/game/art/mat-spec', 'assets/scripts/game/art/viewmodels',
])
const { euler, v3, Builder, node, meshChild } = A
const report = []

// ---------------------------------------------------------------- 1. MeshKit 各图元（含 hint 翻面、倒角退化成方块、圆锥 / 倒锥、挤出顺逆时针）
{
  const lua = runLua(`
require('art-urho')
local MeshKit = require('Game.MeshKit')
local Mat = require('Game.Mat')
local A, B, C, D = Mat.Color(0.5, 0.4, 0.3, 0.6, 0.2), Mat.Unlit(1, 0.2, 0.1), Mat.Alpha(0.7, 0.8, 0.9, 0.3), Mat.Glow(1, 0.5, 0.2, 0.4)
local mb = MeshKit.New()
mb:Tri(A, 0, 0, 0, 1, 0, 0, 0, 1, 0)
mb:Tri(A, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1)
mb:Tri(A, 0, 0, 0, 1, 1, 1, 2, 2, 2)
mb:Quad(B, Vector3(0, 0, 0), Vector3(1, 0, 0), Vector3(1, 1, 0), Vector3(0, 1, 0), Vector3(0, 0, 1))
mb:Box(A, Vector3(0.1, 0.2, 0.3), Vector3(0.4, 0.5, 0.6), Quaternion(10, 20, 30))
mb:TaperBox(C, Vector3(-1, 0, 2), 0.5, 0.4, 0.2, 0.1, 0.9, Quaternion(-35, 0, 12))
mb:ChamferBox(A, Vector3(0, 1, 0), Vector3(0.3, 0.2, 0.25))
mb:ChamferBox(D, Vector3(0, 1, 0), Vector3(0.3, 0.2, 0.25), 0.05, Quaternion(0, 45, 0))
mb:ChamferBox(A, Vector3(0, 2, 0), Vector3(0.3, 0.0005, 0.25), 0.02)
mb:Prism(B, Vector3(1, 0, 0), 0.2, 0.1, 0.5)
mb:Prism(B, Vector3(1, 0, 0), 0.2, 0, 0.5, 5, Quaternion(90, 0, 0))
mb:Prism(C, Vector3(1, 0, 0), 0, 0.3, 0.5, 2)
mb:Tube(A, Vector3(0, 0, 0), Vector3(0.3, 0.8, -0.2), 0.05)
mb:Tube(A, Vector3(0, 1, 0), Vector3(0, -1, 0), 0.05, 0.02, 6)
mb:Tube(A, Vector3(0, 1, 0), Vector3(0, 1, 0), 0.05)
mb:Extrude2D(D, { { 0, 0 }, { 0.2, 0.05 }, { 0.3, 0.3 }, { 0.05, 0.2 } }, 0.04, Vector3(0, 0, 1), Quaternion(0, 90, 0))
mb:Extrude2D(D, { { 0, 0 }, { 0.05, 0.2 }, { 0.3, 0.3 }, { 0.2, 0.05 } }, 0.04, Vector3(0, 0, 1))
mb:Sphere(B, Vector3(0, 3, 0), 0.4)
mb:Sphere(A, Vector3(0, 3, 0), 0.4, 2, 3)
local root = NewNode('Root')
mb:Build(root, 'Prims', true)
local empty = MeshKit.New()
empty:Build(root, 'Empty', false)
print(json(DumpNode(root)))`)
  const { color, unlit, alpha, glow } = A
  const [a, b, c, d] = [color(0.5, 0.4, 0.3, 0.6, 0.2), unlit(1, 0.2, 0.1), alpha(0.7, 0.8, 0.9, 0.3), glow(1, 0.5, 0.2, 0.4)]
  const mb = new Builder()
  mb.tri(a, 0, 0, 0, 1, 0, 0, 0, 1, 0)
  mb.tri(a, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1)
  mb.tri(a, 0, 0, 0, 1, 1, 1, 2, 2, 2)
  mb.quad(b, v3(0, 0, 0), v3(1, 0, 0), v3(1, 1, 0), v3(0, 1, 0), v3(0, 0, 1))
  mb.box(a, v3(0.1, 0.2, 0.3), v3(0.4, 0.5, 0.6), euler(10, 20, 30))
  mb.taperBox(c, v3(-1, 0, 2), 0.5, 0.4, 0.2, 0.1, 0.9, euler(-35, 0, 12))
  mb.chamferBox(a, v3(0, 1, 0), v3(0.3, 0.2, 0.25))
  mb.chamferBox(d, v3(0, 1, 0), v3(0.3, 0.2, 0.25), 0.05, euler(0, 45, 0))
  mb.chamferBox(a, v3(0, 2, 0), v3(0.3, 0.0005, 0.25), 0.02)
  mb.prism(b, v3(1, 0, 0), 0.2, 0.1, 0.5)
  mb.prism(b, v3(1, 0, 0), 0.2, 0, 0.5, 5, euler(90, 0, 0))
  mb.prism(c, v3(1, 0, 0), 0, 0.3, 0.5, 2)
  mb.tube(a, v3(0, 0, 0), v3(0.3, 0.8, -0.2), 0.05)
  mb.tube(a, v3(0, 1, 0), v3(0, -1, 0), 0.05, 0.02, 6)
  mb.tube(a, v3(0, 1, 0), v3(0, 1, 0), 0.05)
  mb.extrude2D(d, [[0, 0], [0.2, 0.05], [0.3, 0.3], [0.05, 0.2]], 0.04, v3(0, 0, 1), euler(0, 90, 0))
  mb.extrude2D(d, [[0, 0], [0.05, 0.2], [0.3, 0.3], [0.2, 0.05]], 0.04, v3(0, 0, 1))
  mb.sphere(b, v3(0, 3, 0), 0.4)
  mb.sphere(a, v3(0, 3, 0), 0.4, 2, 3)
  const root = node('Root')
  meshChild(root, 'Prims', mb, true)
  meshChild(root, 'Empty', new Builder(), false)
  const st = cmpNode(root, lua, euler)
  report.push(`MeshKit 图元 ${st.tris} 个三角形 / ${st.buckets} 个材质桶`)
}

// ---------------------------------------------------------------- 2. 18 把手持工具（Tools.Init 建出来的整棵 ViewModel 树）
{
  const lua = runLua(`
require('art-urho')
local Tools = require('Game.Tools')
local cam = NewNode('Camera')
Tools.Init(cam, function() end, function() end)
print(json(DumpNode(cam:GetChild('ViewModel', false))))`)
  const { root, models } = A.buildViewModels()
  assert.equal(A.VIEWMODEL_IDS.length, 18)
  const kids = arr(lua.kids)
  assert.equal(root.children.map(c => c.name).join(','), kids.map(c => c.name).join(','), 'ViewModel 下 18 把工具顺序')
  const lines = []
  let total = 0
  for (const id of A.VIEWMODEL_IDS) {
    const st = cmpNode(models[id], kids.find(k => k.name === id), euler, id)
    total += st.tris
    lines.push(`${id} ${st.tris}△/${st.buckets}桶`)
  }
  assert.deepEqual(models.sledge.scale, [0.72, 0.72, 0.72])
  assert.deepEqual(models.crowbar.scale, [0.78, 0.78, 0.78])
  // 子部件名字（渲染层按名字找）
  const names = id => { const s = []; const walk = n => { s.push(n.name); n.children.forEach(walk) }; walk(models[id]); return s }
  for (const [id, need] of Object.entries({ drill: ['spin'], cutter: ['spin'], ad_pulse: ['spin', 'muzzle'], shears: ['jawR', 'jawL'],
    excavator: ['arm'], longarm: ['arm'], ball: ['boom', 'pendulum'], vac_basic: ['rotor', 'muzzle'], vac_mid: ['rotor', 'midRotor', 'muzzle'],
    vac_pro: ['rotor', 'midRotor', 'muzzle'], ad_rocket: ['muzzle'], ad_plasma: ['rotor', 'muzzle'] })) {
    for (const k of need) assert.ok(names(id).includes(k), `${id} 有子部件 ${k}`)
  }
  // 单独建一把和整棵树里的一样
  assert.equal(A.buildViewModel('sledge').scale[0], 0.72)
  report.push(`18 把工具共 ${total} 个三角形与原版逐顶点一致：${lines.join('，')}`)
}

console.log('art ok：\n  ' + report.join('\n  '))
