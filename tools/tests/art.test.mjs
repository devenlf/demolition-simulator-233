// 程序模型与特效几何（assets/scripts/game/art/*）和原版对拍：
//   原版 MeshKit / Mat / Tools / Grinder / Crates / Blast / Street / Site / HazardTape（+ LightWall 拆除区光墙）/ VacuumFx / AdWeaponFx 用本机 lua 原样跑
//   （tools/parity/art-urho.lua 提供真四元数和记录用的 Node / CustomGeometry / Material），
//   逐个模型、逐个材质桶比三角形数、顶点、法线（误差 < 1e-6）、材质参数和节点树；特效逐帧比实例位置 / 旋转 / 缩放 / 材质。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { arr, close, closeArr, closeQuat, cmpGeom, cmpInst, cmpMat, cmpMesh, cmpNode, lcg, luaLit } from './_art-cmp.mjs'

const A = await load(['assets/scripts/game/art/index', 'assets/scripts/game/tools'])
const { euler, v3, Builder, node, meshChild } = A
const LW = await load(['assets/scripts/game/light-wall'])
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
  // 原版 2bf27d7 起 Tools.Init 还会建爬塔的破城巨锤（tower_hammer，Blender 网格），合同模式用不上，这里不比（爬塔另行移植）
  const kids = arr(lua.kids).filter(c => c.name !== 'tower_hammer')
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


// ---------------------------------------------------------------- 3. 粉碎机：模型、摆放几何（料斗 / 标签 / 占地）、齿辊与机身抖动
{
  const sites = [[30, 0, 12], [70, 0, 12], [110, 0, -3]]
  const lua = runLua(`
require('art-urho')
math.random = Lcg(7)
package.loaded['Game.Debris'] = AutoStub()
package.loaded['Game.Sfx'] = AutoStub()
local Grinder = require('Game.Grinder')
local scene = NewNode('Scene')
Grinder.Build(scene, Vector3(-9, 0, -4.6), 90)
local out = { tree = DumpNode(scene:GetChild('Grinder')), hopper = DumpV(Grinder.HopperPos()), label = DumpV(Grinder.LabelPos()), foot = { Grinder.Footprint() } }
local list = {}
for i, p in ipairs(${luaLit(sites)}) do list[i] = Vector3(p[1], p[2], p[3]) end
Grinder.SetSites(list, 0)
out.sites = {}
for i = 1, Grinder.SiteCount() do out.sites[i] = { Grinder.SiteFootprint(i) } end
out.hopper2 = DumpV(Grinder.HopperPos())
Grinder.shake = 0.8
local frames = {}
local body = scene:GetChild('Grinder'):GetChild('Body')
for f = 1, 40 do
  Grinder.Update(f % 3 == 0 and 1 / 30 or 1 / 60, 4, 1)
  frames[f] = { Grinder.spin, Grinder.shake, DumpQ(body:GetChild('Roller1').rotation), DumpQ(body:GetChild('Roller2').rotation), DumpV(body.position) }
end
out.frames = frames
print(json(out))`)
  const g = A.buildGrinder('Grinder')
  const st = cmpNode(g, Object.assign({}, lua.tree, { pos: [0, 0, 0], rot: [1, 0, 0, 0] }), euler, 'grinder')
  const pl = A.grinderPlace([-9, 0, -4.6], 90)
  closeArr(pl.position, lua.tree.pos, '粉碎机摆放位置')
  closeQuat(euler(...pl.rotation).toArray(), lua.tree.rot, '粉碎机朝向')
  closeArr(pl.hopper, lua.hopper, '料斗口')
  closeArr(A.grinderLabelPos(pl.hopper), lua.label, '头顶标签')
  closeArr(A.grinderFootprint([-9, 0, -4.6], 90), lua.foot, '占地（朝 X）')
  sites.forEach((p, i) => closeArr(A.grinderFootprint(p, 0), lua.sites[i], `第 ${i + 1} 台占地（朝 Z）`))
  closeArr(A.grinderPlace(sites[0], 0).hopper, lua.hopper2, '挪过去后的料斗口')
  const anim = new A.GrinderAnim()
  anim.rand = lcg(7)
  anim.shake = 0.8
  lua.frames.forEach((fr, i) => {
    const f = i + 1
    anim.step(f % 3 === 0 ? 1 / 30 : 1 / 60, false)
    close(anim.spin, fr[0], `第 ${f} 帧齿辊转速`)
    close(anim.shake, fr[1], `第 ${f} 帧抖动`)
    closeQuat(euler(...A.rollerRotation(anim, 0)).toArray(), fr[2], `第 ${f} 帧齿辊 1`)
    closeQuat(euler(...A.rollerRotation(anim, 1)).toArray(), fr[3], `第 ${f} 帧齿辊 2`)
    closeArr(anim.bodyOffset, fr[4], `第 ${f} 帧机身抖动`)
  })
  report.push(`粉碎机 ${st.tris} 个三角形 / ${st.buckets} 个材质桶、摆放几何 4 台、齿辊与抖动 ${lua.frames.length} 帧一致`)
}

// ---------------------------------------------------------------- 4. 工地警示条（入口、默认参数、太短的边、skipFn 留缝）
{
  const cases = [[-6.3, 0.35, 7.1, 12.4, { gateX: 0.4, gateW: 5.4 }], [-3, 2, 30, 40, null], [0, 0, 2, 0.5, null], [-10, -8, 10, 8, 'skip'],
    [-2, 1, 2.5, 6, { gateW: 20 }]]
  const lua = runLua(`
require('art-urho')
local HT = require('Game.HazardTape')
local root = NewNode('Root')
for _, c in ipairs(${luaLit(cases.map(c => c.slice(0, 4)))}) do end
HT.Build(root, -6.3, 0.35, 7.1, 12.4, { gateX = 0.4, gateW = 5.4 })
HT.Build(root, -3, 2, 30, 40)
HT.Build(root, 0, 0, 2, 0.5)
HT.Build(root, -10, -8, 10, 8, { skipFn = function(x, z) return x > 4 and z > 0 end })
HT.Build(root, -2, 1, 2.5, 6, { gateW = 20 })
print(json(DumpNode(root)))`)
  const root = A.node('Root')
  let walls = 0, texts = 0
  for (const [x0, z0, x1, z1, o] of cases) {
    const opts = o === 'skip' ? { skipFn: (x, z) => x > 4 && z > 0 } : (o ?? undefined)
    root.children.push(A.buildHazardTape(x0, z0, x1, z1, opts))
    // 原版 bf6a7dc：HazardTape.Build 末尾顺手立光墙（同一个父节点，紧跟在警示条后面；太小的区域不立）
    const lw = LW.lightWallForTape(x0, z0, x1, z1, opts, undefined)
    if (lw) { root.children.push(LW.lightWallNode(lw)); walls++; texts += lw.texts.length }
  }
  const st = cmpNode(root, lua, euler)
  report.push(`工地警示条 ${cases.length} 种围法 + 拆除区光墙 ${walls} 圈（「拆除区」字 ${texts} 个）共 ${st.tris} 个三角形一致`)
}

// ---------------------------------------------------------------- 5. 开箱：四种箱子外观、头顶标记 / 光晕 / 金星、道具气泡，外观动画 90 帧
{
  const lua = runLua(`
require('art-urho')
for _, m in ipairs({ 'Game.Synty', 'Game.Props', 'Game.Interior', 'Game.AdService', 'Game.Contract', 'Game.Player', 'Game.Hud',
  'Game.Sfx', 'Game.CratePanel', 'Game.Run' }) do package.loaded[m] = AutoStub() end
package.loaded['Game.Buffs'] = setmetatable({ Def = function() return { color = { 0.3, 0.8, 1.0 } } end }, { __index = AutoStub() })
package.loaded['Game.State'] = setmetatable({ ToolDef = function() return { name = 'x' } end }, { __index = AutoStub() })
local Crates = require('Game.Crates')
local scene = NewNode('Scene')
SetUpvalue(Crates.SpawnAt, 'scene_', scene)
local croot = NewNode('Crates')
SetUpvalue(Crates.SpawnBubble, 'root_', croot)
local attachVisual = FindUpvalue(Crates.SpawnAt, 'attachVisual')
local crates = FindUpvalue(Crates.Update, 'crates_')
local out = { types = {}, frames = {} }
local list = {}
for k, t in ipairs({ 'wood', 'toolbox', 'safe', 'gold' }) do
  local prop = NewNode('Prop')
  local c = { type = t, prop = { node = prop, alive = false }, phase = ((k - 1) * 0.37) % 6.28, checkT = 0 }
  attachVisual(c)
  crates[#crates + 1] = c
  list[k] = c
  out.types[k] = DumpNode(prop)
end
Crates.SpawnBubble('buff', 1, 2, 3, { buff = 'speed', seconds = 20 })
Crates.SpawnBubble('weapon', 4, 5, 6, { tool = 'drill' })
out.bubbles = DumpNode(croot)
for f = 1, 90 do
  Crates.Update(1 / 60, f % 4 == 0 and 1 / 30 or 1 / 60, true)
  local fr = { c = {} }
  for k, c in ipairs(list) do
    local sp = {}
    for i, s in ipairs(c.sparks or {}) do sp[i] = DumpV(s.position) end
    fr.c[k] = { DumpV(c.marker.position), DumpQ(c.marker.rotation), c.halo and DumpV(c.halo.scale) or false, sp }
  end
  local bs = {}
  for i, b in ipairs(croot.children) do bs[i] = { DumpV(b.position), DumpQ(b.rotation) } end
  fr.b = bs
  out.frames[f] = fr
end
out.types2 = { Crates.TYPES.wood.size, Crates.TYPES.toolbox.size, Crates.TYPES.safe.size, Crates.TYPES.gold.size,
  Crates.TYPES.wood.marker, Crates.TYPES.toolbox.marker, Crates.TYPES.safe.marker, Crates.TYPES.gold.marker }
print(json(out))`)
  const kinds = ['wood', 'toolbox', 'safe', 'gold']
  kinds.forEach((t, k) => {
    closeArr(A.CRATE_LOOK[t].size, lua.types2[k], `${t} 尺寸`)
    closeArr(A.CRATE_LOOK[t].marker, lua.types2[4 + k], `${t} 标记色`)
  })
  let tris = 0
  const fxs = kinds.map((t, k) => {
    // 原版 CrateVisual 是 StaticModel（FillModel 出来的模型 + 每段材质），换成 CustomGeometry 的样子比
    const lp = lua.types[k]
    for (const kid of arr(lp.kids)) {
      if (kid.name !== 'CrateVisual') continue
      const sm = arr(kid.comps).find(c => c.type === 'StaticModel')
      kid.comps = [{ type: 'CustomGeometry', shadow: sm.shadow, geoms: arr(sm.geoms).map((g, i) => ({ v: g.v, n: g.n, mat: arr(sm.mats)[i] })) }]
    }
    const prop = A.node('Prop')
    const fx = A.buildCrateFx(t)
    prop.children.push(A.buildCrateVisual(t), fx.fx)
    tris += cmpNode(prop, lp, euler, t).tris
    return fx
  })
  const bub = A.node('Crates')
  const b1 = A.buildBubble('buff', [0.3, 0.8, 1.0]), b2 = A.buildBubble('weapon', A.BUBBLE_GOLD)
  A.poseBubble(b1, 1, 2, 3, 0); A.poseBubble(b2, 4, 5, 6, 0)
  bub.children.push(b1, b2)
  cmpNode(bub, lua.bubbles, euler, 'bubbles')
  const phase = kinds.map((_, k) => A.cratePhase0(k))
  let bt = 0
  lua.frames.forEach((fr, i) => {
    const f = i + 1
    const rdt = f % 4 === 0 ? 1 / 30 : 1 / 60
    bt += rdt
    kinds.forEach((t, k) => {
      phase[k] += rdt
      A.poseCrateFx(t, fxs[k], phase[k])
      const [mp, mr, hs, sp] = fr.c[k]
      closeArr(fxs[k].marker.position, mp, `第 ${f} 帧 ${t} 标记位置`)
      closeQuat(euler(...fxs[k].marker.rotation).toArray(), mr, `第 ${f} 帧 ${t} 标记旋转`)
      if (hs) closeArr(fxs[k].halo.scale, hs, `第 ${f} 帧 ${t} 光晕`)
      else assert.equal(fxs[k].halo, null)
      arr(sp).forEach((p, j) => closeArr(fxs[k].sparks[j].position, p, `第 ${f} 帧 ${t} 金星 ${j + 1}`))
    })
    A.poseBubble(b1, 1, 2, 3, bt); A.poseBubble(b2, 4, 5, 6, bt)
    ;[b1, b2].forEach((b, j) => {
      closeArr(b.position, fr.b[j][0], `第 ${f} 帧气泡 ${j + 1} 位置`)
      closeQuat(euler(...b.rotation).toArray(), fr.b[j][1], `第 ${f} 帧气泡 ${j + 1} 旋转`)
    })
  })
  report.push(`开箱 4 种箱子外观 ${tris} 个三角形、标记 / 光晕 / 金星 / 气泡、外观动画 ${lua.frames.length} 帧一致`)
}

// ---------------------------------------------------------------- 6. 炸药包：5 个编组颜色、各种墙面法线（含正对 / 背对 +Z）、火球缩放与渐隐材质
{
  const places = [[[1, 2, 3], [0, 0, -1], 1], [[-2, 1.5, 4], [1, 0, 0], 3], [[0.5, 0.8, 2], [0.6, 0, 0.8], 5], [[0, 1, 0], [0, 0, 1], 2],
    [[3, 0.4, -1], [0, 1, 0], 4]]
  const lua = runLua(`
require('art-urho')
math.random = Lcg(3)
package.loaded['Game.Debris'] = AutoStub()
package.loaded['Game.Sfx'] = AutoStub()
local Blast = require('Game.Blast')
local scene = NewNode('Scene')
Blast.Init(scene)
local root = scene:GetChild('Blast')
for _, p in ipairs(${luaLit(places)}) do
  Blast.Place(Vector3(p[1][1], p[1][2], p[1][3]), Vector3(p[2][1], p[2][2], p[2][3]), 10, p[3])
end
local out = { tree = DumpNode(root) }
local spawnFire = FindUpvalue(Blast.UpdateSequence, 'spawnFire')
spawnFire(1, 2, 3, 3.4)
local fire = root.children[#root.children]
out.fire0 = InstRec(fire, true, true)
local frames = {}
for f = 1, 34 do
  Blast.Update(f % 2 == 0 and 1 / 30 or 1 / 60)
  if fire.removed then frames[f] = false else frames[f] = InstRec(fire, true, true) end
end
out.frames = frames
print(json(out))`)
  const root = A.node('Blast')
  for (const [p, n, g] of places) root.children.push(A.buildCharge(p, n, g))
  const st = cmpNode(root, lua.tree, euler, 'Blast')
  // 火球：出现时缩放 0.3、第 1 档材质；之后按 fireballFrame
  closeArr([0.3, 0.3, 0.3], lua.fire0.slice(8, 11), '火球初始缩放')
  cmpMat(A.FIRE_MATS[0], lua.fire0[11], '火球初始材质')
  let t = 0, n = 0
  lua.frames.forEach((fr, i) => {
    const f = i + 1
    t += f % 2 === 0 ? 1 / 30 : 1 / 60
    const ff = A.fireballFrame(t)
    if (fr === false) { assert.ok(ff.done, `第 ${f} 帧火球该没了`); return }
    assert.ok(!ff.done, `第 ${f} 帧火球还在`)
    closeArr(ff.scale, fr.slice(8, 11), `第 ${f} 帧火球缩放`)
    cmpMat(ff.material, fr[11], `第 ${f} 帧火球材质`)
    n++
  })
  report.push(`炸药包 ${places.length} 包（5 个编组色）${st.tris} 个三角形、指示灯、火球 ${n} 帧一致`)
}

// ---------------------------------------------------------------- 7. 场地标记：警示条范围（贴保留建筑收窄）、倒向区域、炸药红叉
{
  const walls = [{ bounds: [-4, 0, 2, 5, 8, 11] }, { bounds: [6, 0, 3, 9, 6, 9], protected: true }, { bounds: [-9, 0, 1, -5.5, 5, 7], protected: true },
    { bounds: [-2, 0, 9, 3, 4, 18.5] }]
  const zone = { x0: -3, z0: 12, x1: 4, z1: 20 }
  const charges = [{ x: 1, y: 0.5, z: 2, nx: 0, nz: -1 }, { x: -4, y: 1, z: 6, nx: -1, nz: 0 }, { x: 0, y: 1, z: 0, nx: 0.6, nz: 0.8 }]
  const lua = runLua(`
require('art-urho')
for _, m in ipairs({ 'Game.Wall', 'Game.Buildings', 'Game.Synty', 'Game.Props' }) do package.loaded[m] = AutoStub() end
local Site = require('Game.Site')
local scene = NewNode('Scene')
local walls = {}
Site.Init(scene, walls, nil, nil)
local prot = {}
for i, w in ipairs(${luaLit(walls.map(w => [w.bounds, w.protected ? 1 : 0]))}) do
  local b = w[1]
  walls[i] = { protected = w[2] == 1, Bounds = function() return b[1], b[2], b[3], b[4], b[5], b[6] end }
  if w[2] == 1 then prot[#prot + 1] = walls[i] end
end
Site.protected = prot
local buildMarkers = FindUpvalue(Site.Load, 'buildMarkers')
buildMarkers({ zone = { x0 = -3, z0 = 12, x1 = 4, z1 = 20 }, charges = {
  { x = 1, y = 0.5, z = 2, nx = 0, nz = -1 }, { x = -4, y = 1, z = 6, nx = -1, nz = 0 }, { x = 0, y = 1, z = 0, nx = 0.6, nz = 0.8 } } })
local out = { a = DumpNode(scene:GetChild('SiteMarkers')) }
scene:GetChild('SiteMarkers'):Remove()
for i = #walls, 1, -1 do walls[i] = nil end
Site.protected = {}
buildMarkers({})
out.b = DumpNode(scene:GetChild('SiteMarkers'))
print(json(out))`)
  // 原版 bf6a7dc：警示条后面多一个 LightWall 子节点（光墙）；233 版光墙另走 main/light-walls.ts，这里拆出来单独比
  const lwA = arr(lua.a.kids).filter(k => k.name === 'LightWall')
  lua.a.kids = arr(lua.a.kids).filter(k => k.name !== 'LightWall')
  assert.equal(lwA.length, 1, '本单警示条那一圈有光墙')
  const r = A.siteTapeRect(walls)
  const lw = LW.lightWallForTape(r[0], r[1], r[2], r[3], { gateX: (r[0] + r[2]) * 0.5, gateW: 5.4 }, 'site')
  cmpNode(LW.lightWallNode(lw), lwA[0], euler, 'SiteMarkers/LightWall')
  assert.equal(lwA[0].enabled, true, '光墙默认显示')
  const m = A.buildSiteMarkers(walls, zone, charges)
  const st = cmpNode(m, lua.a, euler, 'SiteMarkers')
  assert.equal(arr(lua.b.kids).some(k => k.name === 'LightWall'), false, '没有可拆的楼：不围警示条也没有光墙')
  cmpNode(A.buildSiteMarkers([], null, null), lua.b, euler, 'SiteMarkers(空)')
  assert.equal(A.chargeMarkNodes(m).length, 3)
  const blocks = A.flattenParts(m)
  report.push(`场地标记（警示条 ${st.tris} 个三角形 + ${st.parts} 个方块：倒向区域、炸药红叉）一致，平铺 ${blocks.length} 块`)
}

// ---------------------------------------------------------------- 8. 街道方块（地面 / 马路 / 人行道 / 路缘 / 斑马线 / 围挡 / 花坛 / 工具棚 / 黄线）
{
  const lua = runLua(`
require('art-urho')
package.loaded['Game.Synty'] = setmetatable({ LoadDecor = function() return nil end }, { __index = AutoStub() })
package.loaded['Game.Props'] = AutoStub()
local Street = require('Game.Street')
local scene = NewNode('Scene')
Street.Build(scene, function() end)
print(json({ tree = DumpNode(scene:GetChild('Street')), shed = DumpV(Street.SHED_POS), grinder = DumpV(Street.GRINDER_POS) }))`)
  closeArr(A.STREET_SHED_POS, lua.shed, '工具棚位置')
  closeArr(A.STREET_GRINDER_POS, lua.grinder, '粉碎机位置')
  const st = cmpNode(A.buildStreet(), lua.tree, euler, 'Street')
  const blocks = A.streetBlocks()
  assert.equal(blocks.length, st.parts)
  // 平铺后的世界坐标：工具棚的门 = 棚位置 + 本地偏移
  const door = blocks.find(b => b.parent === 'Shed' && Math.abs(b.size[0] - 0.8) < 1e-9)
  closeArr(door.center, [9.6 + 1.1, 1.0, -9.0 + 1.21], '工具棚门的世界坐标')
  report.push(`街道 ${st.parts} 个方块（含工具棚 5 块）一致`)
}

// ---------------------------------------------------------------- 9. 吸渣旋风：圆环 / 碎石网格、三档逐帧实例（风丝 / 碎石 / 气环 / 核心）
{
  const script = []
  for (let f = 0; f < 150; f++) {
    const dt = f % 5 === 0 ? 1 / 30 : 1 / 60
    if (f < 40) script.push([dt, 1, 1, 0.2, 1.4, 0.3, 0.1, -0.05, 1, 3 + f * 0.05, 2.4])
    else if (f < 46) script.push([dt, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])
    else if (f < 90) script.push([dt, 1, 3, -0.4, 1.5, 2, 0.02, 1, 0.05, 12, 3.2])        // 朝正上方（换基向量）
    else if (f < 130) script.push([dt, 1, 2, 1, 1.2, -2, -0.6, -0.3, -0.7, 0.2, 0])        // 墙很近 + 吸口半径 0
    else script.push([dt, 1, f < 140 ? 7 : -2, 0, 1, 0, 0, 0, 1, 5, 1.8])                  // 档位越界夹回 1..3
  }
  const lua = runLua(`
require('art-urho')
local VacuumFx = require('Game.VacuumFx')
local scene = NewNode('Scene')
VacuumFx.Init(scene)
local root = scene:GetChild('VacuumFx')
local frames = {}
for f, s in ipairs(${luaLit(script)}) do
  if s[2] == 1 then VacuumFx.Update(s[1], true, s[3], Vector3(s[4], s[5], s[6]), Vector3(s[7], s[8], s[9]), s[10], s[11])
  else VacuumFx.Update(s[1], false, 1, nil, nil, 0, 0) end
  local fr = {}
  for i, c in ipairs(root.children) do fr[i] = InstRec(c, root.enabled and c.enabled, f % 7 == 1) end
  frames[f] = fr
end
local ring = root:GetChild('VacRing_1'):GetComponent('StaticModel').model.geoms[1]
local chunk = root:GetChild('VacRock_1'):GetComponent('StaticModel').model.geoms[1]
print(json({ frames = frames, ring = ring, chunk = chunk, active = VacuumFx.IsActive() }))`)
  const ringTris = cmpGeom(A.vacRingGeometry(), lua.ring, '吸渣气环网格')
  const chunkTris = cmpGeom(A.vacChunkGeometry(), lua.chunk, '吸渣碎石网格')
  const fx = new A.VacuumFx()
  let n = 0
  script.forEach((s, i) => {
    if (s[1]) fx.update(s[0], true, s[2], [s[3], s[4], s[5]], [s[6], s[7], s[8]], s[9], s[10])
    else fx.update(s[0], false, 1, null, null, 0, 0)
    const all = fx.all()
    assert.equal(all.length, lua.frames[i].length)
    all.forEach((inst, k) => cmpInst(inst, lua.frames[i][k], `第 ${i + 1} 帧吸渣实例 ${k + 1}`))
    n += all.filter(x => x.visible).length
  })
  assert.equal(fx.isActive(), lua.active)
  // 纯函数版：同一累计时间、同一档位直接算出来的实例和逐帧 update 的一样（最后一帧）
  const last = script[script.length - 1]
  const tierLast = Math.max(1, Math.min(3, last[2]))
  A.vacuumFrame(fx.time, tierLast, [last[3], last[4], last[5]], [last[6], last[7], last[8]], last[9], last[10])
    .forEach((inst, k) => cmpInst(inst, lua.frames[script.length - 1][k], `纯函数 vacuumFrame 实例 ${k + 1}`))
  fx.clear()
  assert.ok(fx.all().every(x => !x.visible))
  report.push(`吸渣旋风：气环 ${ringTris}△、碎石 ${chunkTris}△ 网格一致，三档 ${script.length} 帧共 ${n} 个可见实例逐个一致`)
}

// ---------------------------------------------------------------- 10. 激励武器特效：光束 / 闪光 / 火箭弹 / 奇点弹（撞墙、落地、飞满射程）/ 爆炸
{
  const script = []
  for (let f = 1; f <= 160; f++) {
    const dt = f % 6 === 0 ? 1 / 30 : 1 / 60
    let beam = [0, 0, 0, 0, 0, 0, 0]
    if (f <= 59) beam = [1, 0.3, 1.5, 0, 0.5 + f * 0.01, 1.4, 8 - f * 0.02]
    else if (f === 60) beam = [1, 0.3, 1.5, 0, 0.32, 1.5, 0.01]                       // 太短：关
    else if (f <= 70) beam = [1, 0.3, 1.5, 0, 0.3, -3, 0]                             // 正下方
    else if (f <= 99) beam = [1, -1, 2, 1, 4, 0.5, 6]
    let launch = [0, 0, 0, 0, 0, 0, 0, -1, 0]
    if (f === 5) launch = [1, 0, 1.6, 0, 0, 0, 1, -1, 1]                              // 火箭弹撞 z=9 墙（有法线）
    if (f === 10) launch = [2, 0.2, 1.5, 0.5, 0.2, -0.05, 1, -1, 1]                   // 奇点弹撞墙
    if (f === 20) launch = [1, 0, 1.6, 0, 0, -0.4, 1, -1, 0]                          // 火箭弹落地
    if (f === 25) launch = [1, 0, 1.6, 0, 1, 0, 0.05, -1, 1]                          // 撞 x=6 墙（无法线 → 反向飞行方向）
    if (f === 30) launch = [2, 0, 1.6, 0, 0, 0.3, -1, 5, 0]                           // 奇点弹飞满 5 米
    if (f === 31) launch = [1, 0, 1.6, 0, 0.3, 0.2, -1, -1, 0]                        // 火箭弹默认射程 32 米
    const pulse = f === 1 || f === 50 ? [1, 1, 1, 2] : [0, 0, 0, 0]
    script.push([dt, ...beam, ...launch, ...pulse])
  }
  const lua = runLua(`
require('art-urho')
math.random = Lcg(11)
local dust, sfx, hits = {}, {}, {}
package.loaded['Game.Debris'] = { SpawnDust = function(...) dust[#dust + 1] = { ... } end }
package.loaded['Game.Sfx'] = { Play = function(name, o) sfx[#sfx + 1] = { name, o.gain, o.minGap } end }
local Fx = require('Game.AdWeaponFx')
local scene = NewNode('Scene')
Fx.Init(scene)
local root = scene:GetChild('AdWeaponFx')
local beamRoot = root:GetChild('PlasmaBeam')
local pulse = root:GetChild('PulseFlash')
local function ray(o, d, dist)
  if d.z > 1e-6 then
    local t = (9 - o.z) / d.z
    if t >= 0 and t <= dist then return t, Vector3(0, 0, -1) end
  end
  if d.x > 1e-6 then
    local t = (6 - o.x) / d.x
    if t >= 0 and t <= dist then return t end
  end
  return nil
end
local frames, trees, burstTrees, seen = {}, {}, {}, {}
for f, s in ipairs(${luaLit(script)}) do
  if s[18] == 1 then Fx.PulseFlash(Vector3(s[19], s[20], s[21])) end
  if s[9] > 0 then
    Fx.Launch(s[9] == 1 and 'rocket' or 'singularity', Vector3(s[10], s[11], s[12]), Vector3(s[13], s[14], s[15]),
      s[16] > 0 and s[16] or nil, s[17] == 1 and ray or nil,
      function(pos, n) hits[#hits + 1] = { f, pos.x, pos.y, pos.z, n.x, n.y, n.z } end)
    trees[#trees + 1] = DumpNode(root.children[#root.children])
  end
  if s[2] == 1 then Fx.SetPlasmaBeam(true, Vector3(s[3], s[4], s[5]), Vector3(s[6], s[7], s[8]))
  else Fx.SetPlasmaBeam(false, nil, nil) end
  Fx.Update(s[1])
  local fr = { beam = {}, projs = {}, bursts = {} }
  for i, c in ipairs(beamRoot.children) do fr.beam[i] = InstRec(c, beamRoot.enabled and c.enabled, f % 9 == 1) end
  fr.pulse = InstRec(pulse, pulse.enabled, f % 9 == 1)
  for _, c in ipairs(root.children) do
    if c.name == 'SingularityOrb' or c.name == 'RocketProj' then
      fr.projs[#fr.projs + 1] = { c.name, DumpV(c.position), DumpQ(c.rotation) }
    elseif c.name == 'Burst' then
      fr.bursts[#fr.bursts + 1] = { DumpV(c.position), DumpV(c:GetChild('Orb').scale), DumpV(c:GetChild('Wave').scale) }
      if not seen[c] then seen[c] = true; burstTrees[#burstTrees + 1] = { f, DumpNode(c) } end
    end
  end
  fr.count = Fx.ProjectileCount()
  fr.beamOn = Fx.IsBeamActive()
  frames[f] = fr
end
local ring = beamRoot:GetChild('Ring1'):GetComponent('StaticModel').model.geoms[1]
Fx.Clear()
print(json({ frames = frames, trees = trees, burstTrees = burstTrees, dust = dust, sfx = sfx, hits = hits, ring = ring,
  afterClear = { Fx.ProjectileCount(), Fx.IsBeamActive() } }))`)
  const ringTris = cmpGeom(A.adRingGeometry(), lua.ring, '激励武器光环网格')
  const dust = [], sfx = [], hits = []
  const fx = new A.AdWeaponFx({ rand: lcg(11), dust: (...a) => dust.push(a), sound: (n, o) => sfx.push([n, o.gain, o.minGap]) })
  const rayFn = (o, d, dist) => {
    if (d[2] > 1e-6) { const t = (9 - o[2]) / d[2]; if (t >= 0 && t <= dist) return { t, normal: [0, 0, -1] } }
    if (d[0] > 1e-6) { const t = (6 - o[0]) / d[0]; if (t >= 0 && t <= dist) return { t } }
    return null
  }
  let launched = 0, burstSeen = new Set(), burstIdx = 0, projFrames = 0
  script.forEach((s, i) => {
    const f = i + 1
    if (s[17] === 1) fx.pulseFlash([s[18], s[19], s[20]])
    if (s[8] > 0) {
      const kind = s[8] === 1 ? 'rocket' : 'singularity'
      const p = fx.launch(kind, [s[9], s[10], s[11]], [s[12], s[13], s[14]], s[15] > 0 ? s[15] : null, s[16] === 1 ? rayFn : null,
        (pos, n) => hits.push([f, ...pos, ...n]))
      const pn = A.buildProjectile(kind)
      pn.position = p.pos.toArray()
      pn.quat = A.projectileQuat(p)
      cmpNode(pn, lua.trees[launched++], euler, `第 ${f} 帧发射的 ${kind}`)
    }
    if (s[1] === 1) fx.setPlasmaBeam(true, [s[2], s[3], s[4]], [s[5], s[6], s[7]])
    else fx.setPlasmaBeam(false)
    fx.update(s[0])
    const fr = lua.frames[i]
    const B = fx.beam
    ;[B.core, B.outer, B.hitOrb, ...B.rings].forEach((inst, k) => cmpInst(inst, fr.beam[k], `第 ${f} 帧光束 ${k + 1}`))
    cmpInst(fx.pulse, fr.pulse, `第 ${f} 帧脉冲闪光`)
    assert.equal(fx.isBeamActive(), fr.beamOn, `第 ${f} 帧光束开关`)
    assert.equal(fx.projectileCount(), fr.count, `第 ${f} 帧在飞的弹数`)
    const projs = arr(fr.projs)
    assert.equal(fx.projectiles.length, projs.length, `第 ${f} 帧弹数`)
    fx.projectiles.forEach((p, k) => {
      assert.equal(p.kind === 'singularity' ? 'SingularityOrb' : 'RocketProj', projs[k][0])
      closeArr(p.pos.toArray(), projs[k][1], `第 ${f} 帧弹 ${k + 1} 位置`)
      closeQuat(A.projectileQuat(p), projs[k][2], `第 ${f} 帧弹 ${k + 1} 旋转`)
      projFrames++
    })
    const bursts = arr(fr.bursts)
    assert.equal(fx.bursts.length, bursts.length, `第 ${f} 帧爆炸数`)
    fx.bursts.forEach((b, k) => {
      closeArr(b.pos, bursts[k][0], `第 ${f} 帧爆炸 ${k + 1} 位置`)
      closeArr(b.orbScale, bursts[k][1], `第 ${f} 帧爆炸 ${k + 1} 火球`)
      closeArr(b.waveScale, bursts[k][2], `第 ${f} 帧爆炸 ${k + 1} 冲击波`)
      if (!burstSeen.has(b.id)) {
        burstSeen.add(b.id)
        const [bf, tree] = lua.burstTrees[burstIdx++]
        assert.equal(bf, f, '爆炸出现的帧')
        const bn = A.buildBurst(b.violet)
        bn.position = b.pos
        bn.children[0].scale = b.orbScale
        bn.children[1].scale = b.waveScale
        cmpNode(bn, tree, euler, `第 ${f} 帧爆炸`)
      }
    })
  })
  assert.equal(launched, lua.trees.length)
  assert.equal(burstIdx, lua.burstTrees.length)
  assert.equal(dust.length, arr(lua.dust).length, '扬尘次数')
  dust.forEach((d, k) => {
    const l = lua.dust[k]
    assert.equal(d[4], l[4], `扬尘 ${k + 1} 种类`)
    closeArr(d.filter((_, j) => j !== 4), l.filter((_, j) => j !== 4), `扬尘 ${k + 1}`)
  })
  assert.deepEqual(sfx.map(x => x[0]), arr(lua.sfx).map(x => x[0]), '音效')
  sfx.forEach((x, k) => closeArr(x.slice(1), lua.sfx[k].slice(1), `音效 ${k + 1} 参数`))
  assert.equal(hits.length, arr(lua.hits).length, '命中回调次数')
  hits.forEach((h, k) => closeArr(h, lua.hits[k], `命中 ${k + 1}`))
  fx.clear()
  assert.deepEqual([fx.projectileCount(), fx.isBeamActive()], lua.afterClear)
  report.push(`激励武器特效：光环 ${ringTris}△ 网格、光束 / 闪光 ${script.length} 帧、${launched} 发弹（撞墙 / 落地 / 飞满射程）${projFrames} 弹帧、` +
    `${burstIdx} 次爆炸、扬尘 ${dust.length} 次、命中 ${hits.length} 次逐帧一致`)
}

// ---------------------------------------------------------------- 11. tools.ts 的姿态摆到模型上（poseViewModel）= 原版 Tools.Update 摆出来的节点
{
  const IDS = ['hammer', 'sledge', 'drill', 'cutter', 'shears', 'vac_mid', 'vac_pro', 'ad_plasma', 'ad_pulse', 'excavator', 'longarm', 'ball', 'jackhammer', 'dynamite']
  const script = []
  for (const id of IDS) for (let i = 0; i < 90; i++) script.push([id, i % 4 === 0 ? 1 / 30 : 1 / 60, (i % 50) < 32 ? 1 : 0, 0.6, i * 0.13, i % 9 === 0 ? 1 : 0, i % 41 === 0 ? 0.3 : 10])
  const PARTS = ['spin', 'rotor', 'midRotor', 'jawR', 'jawL', 'arm', 'boom', 'pendulum']
  const lua = runLua(`
require('art-urho')
math.random = Lcg(5)
local Tools = require('Game.Tools')
local cam = NewNode('Camera')
Tools.Init(cam, function() end, function() end)
local root = cam:GetChild('ViewModel', false)
local frames = {}
for f, s in ipairs(${luaLit(script)}) do
  Tools.Equip(s[1])
  Tools.SetWallClearance(s[7])
  Tools.Update(s[2], s[3] == 1, s[4], s[5], s[6] == 1)
  local m = root:GetChild(s[1], false)
  local parts = {}
  for i, name in ipairs(${luaLit(PARTS)}) do
    local n = m:GetChild(name, true)
    parts[i] = n and DumpQ(n.rotation) or false
  end
  frames[f] = { root.scale.x, DumpV(m.position), DumpQ(m.rotation), parts }
end
print(json(frames))`)
  const { models, root } = A.buildViewModels()
  const t = new A.Tools(() => {}, () => {})
  t.rand = lcg(5)
  let cur = null, since = 0, checked = 0
  script.forEach(([id, dt, held, bob, ph, weak, clr], i) => {
    if (id !== cur) { cur = id; since = 0 }
    const before = since   // 这一帧之前切换动画走了多久（原版 switchT_）
    since += dt
    t.equip(id)
    t.setWallClearance(clr)
    t.update(dt, !!held, bob, ph, !!weak)
    const m = models[id]
    A.poseViewModel(root, m, t.cur, t.pose)
    const [sc, pos, rot, parts] = lua[i]
    close(root.scale[0], sc, `第 ${i + 1} 帧 ${id} 微缩`)
    closeArr(m.position, pos, `第 ${i + 1} 帧 ${id} 位置`)
    closeQuat(euler(...m.rotation).toArray(), rot, `第 ${i + 1} 帧 ${id} 旋转`)
    if (before < 0.18) return   // 切换动画（含走完的那一帧）里原版不转子部件
    PARTS.forEach((name, k) => {
      const n = A.findChild(m, name, true)
      assert.equal(!!n, !!parts[k], `${id} 有没有 ${name}`)
      if (n) { closeQuat(A.nodeQuat(n).toArray(), parts[k], `第 ${i + 1} 帧 ${id}/${name}`); checked++ }
    })
  })
  report.push(`tools.ts 姿态 → poseViewModel 摆节点：${IDS.length} 把工具 ${script.length} 帧的位置 / 旋转 / 微缩、${checked} 次子部件角度与原版一致`)
}

console.log('art ok：\n  ' + report.join('\n  '))
