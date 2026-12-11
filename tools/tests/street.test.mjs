// 街道（street.ts）和街边可砸道具（props.ts）对拍原版 Street.lua / Props.lua：
//   街道整套场景清单（地面、路、标线、围挡、花坛、装饰楼、树、远景、工具棚、碰撞盒）；
//   街边道具摆位 → 每件的缩放、占地、高度、挡人碰撞盒；第三至五章 60 单的街边道具同样逐件比；
//   伤害规则（威力不够打折、箱子只有撬棍能撬、砸坏、范围伤害）
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, normScene, stripParent, propFields, arr } from './_levels.mjs'

const M = await load(['assets/scripts/game/street', 'assets/scripts/game/props', 'assets/scripts/game/level-site'])
const { streetBuild, streetProps, SHED_POS, propsInit, propsSpawn, propsClear, propsList, propsDamage, propsDamageSphere, propsRaycast,
  PROP_TYPES, propsAliveCount, setPropsOnBreak, propsUpdate, propsFragments, levelSiteLoad, levelSitePlaceProps, LEVEL_LIST } = M

// ---------------- 街道场景
const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local Street = require('Game.Street')
ResetLog()
Street.Build(FakeScene(), function(a, b, c, d, tag) LOG.colliders[#LOG.colliders + 1] = { minx = a, minz = b, maxx = c, maxz = d, tag = tag } end)
local scene = DumpScene()
-- 街边道具：真 Props.Spawn（节点是假的），记下每件和它的挡人碰撞盒
local Props = require('Game.Props')
local boxes = {}
Props.Init(FakeScene(), function(a, b, c, d, tag, y0, y1) boxes[#boxes + 1] = { a, b, c, d, tag, y0, y1 } end, function() end)
Street.PlaceProps()
local props = {}
for _, p in ipairs(Props.list) do props[#props + 1] = { name = p.name, x = p.x, z = p.z, yaw = p.yaw, scale = p.scale, y = p.y, hp = p.hp, tag = p.tag,
  minx = p.minx, miny = p.miny, minz = p.minz, maxx = p.maxx, maxy = p.maxy, maxz = p.maxz } end
print(json({ scene = scene, props = props, boxes = boxes }))
`)
same(normScene(streetBuild()), stripParent(lua.scene, { Shed: [SHED_POS.x, SHED_POS.y, SHED_POS.z] }), '街道场景')

const boxes = []
propsInit({ addBox: (a, b, c, d, tag, y0, y1) => boxes.push([a, b, c, d, tag, y0, y1]) })
propsClear()
for (const p of streetProps()) propsSpawn(p.name, p.x, p.z, p.yaw)
// 原版的 seq_ 从 1 开始数、清空不归零：标签前缀一致即可，按顺序重排编号比
const renum = (l, k) => l.map((x, i) => ({ ...x, [k]: 'prop' + (i + 1) }))
same(renum(propsList.map(propFields), 'tag'), renum(lua.props, 'tag'), '街边道具', 1e-12)
same(boxes.map(b => b.filter((_, i) => i !== 4)), arr(lua.boxes).map(b => b.filter((_, i) => i !== 4)), '道具碰撞盒', 1e-12)
const sc = streetBuild()
console.log(`street 对拍：场景一致（零件 ${sc.parts.length}、装饰 ${sc.decor.length}、碰撞盒 ${sc.colliders.length}），街边道具 ${propsList.length} 件、挡人盒 ${boxes.length} 个一致`)

// ---------------- 60 单的街边道具（摆位已在 level-site 对拍里比过；这里比实际摆出来的每件）
const luaLv = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local LevelSite = require('Game.LevelSite')
local Props = require('Game.Props')
Props.Init(FakeScene(), function() end, function() end)
local out = {}
for _, no in ipairs(${luaTable(LEVEL_LIST.map(l => l.no))}) do
  local info = LevelSite.Load(FakeScene(), no, nil, {})
  Props.Clear()
  LevelSite.PlaceProps(info)
  local l = {}
  for _, p in ipairs(Props.list) do l[#l + 1] = { name = p.name, x = p.x, z = p.z, yaw = p.yaw, scale = p.scale, y = p.y, hp = p.hp,
    minx = p.minx, miny = p.miny, minz = p.minz, maxx = p.maxx, maxy = p.maxy, maxz = p.maxz } end
  out[#out + 1] = l
end
print(json(out))
`)
let nLv = 0
LEVEL_LIST.forEach((lv, i) => {
  propsClear()
  const r = levelSiteLoad(lv.no, {})
  for (const p of levelSitePlaceProps(r.info)) propsSpawn(p.name, p.x, p.z, p.yaw)
  same(propsList.map(p => { const f = propFields(p); delete f.tag; return f }), arr(luaLv[i]), `#${lv.no} 街边道具`, 1e-12)
  nLv += propsList.length
})
console.log(`  第三至五章 60 单街边道具 ${nLv} 件逐件一致`)

// ---------------- 伤害规则
const luaDmg = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local Synty = require('Game.Synty')
Synty.DecorModel = function() return nil end
local Props = require('Game.Props')
Props.Init(FakeScene(), function() end, function() end)
Props.TYPES.TestCrate = { h = 1.0, hp = 10, power = 3, coins = 99, label = '箱子', strict = true, pry = { crowbar = 0.5 } }
Synty.RegisterDecor('TestCrate', Synty.LoadDecor('SM_Prop_PowerBox_01'))
local broke = {}
Props.onBreak = function(p, coins) broke[#broke + 1] = { p.name, coins } end
local out = {}
local function hit(p, dmg, pow, tool)
  local a, b = Props.Damage(p, dmg, pow, 1, 0, tool)
  out[#out + 1] = { p.name, a, b, p.hp, p.alive }
end
local lamp = Props.Spawn('SM_Prop_StreetLight_01', 0, 0, 90)
hit(lamp, 3, 1) hit(lamp, 3, 2) hit(lamp, 3, 2)
local car = Props.Spawn('SM_Veh_Car_Sedan_01', 5, 0, 0)
hit(car, 10, 1) hit(car, 10, 3) hit(car, 20, 3)
local crate = Props.Spawn('TestCrate', 10, 0, 0)
hit(crate, 5, 1) hit(crate, 5, 1, 'crowbar') hit(crate, 5, 1, 'hammer') hit(crate, 4, 3) hit(crate, 40, 1, 'crowbar')
local cone = Props.Spawn('SM_Prop_Roadcone_01', 20, 0, 0)
local bench = Props.Spawn('SM_Prop_ParkBench_01', 21, 0, 0)
local n = Props.DamageSphere(20.5, 0.5, 0, 1.5, 5, 1)
print(json({ hits = out, sphere = n, alive = Props.AliveCount(), broke = broke }))
`)
propsClear()
PROP_TYPES.TestCrate = { h: 1.0, hp: 10, power: 3, coins: 99, label: '箱子', strict: true, pry: { crowbar: 0.5 } }
const broke = []
setPropsOnBreak((p, coins) => broke.push([p.name, coins]))
const hits = []
const hit = (p, dmg, pow, tool) => { const [a, b] = propsDamage(p, dmg, pow, 1, 0, tool); hits.push([p.name, a, b, p.hp, p.alive]) }
const lamp = propsSpawn('SM_Prop_StreetLight_01', 0, 0, 90)
hit(lamp, 3, 1); hit(lamp, 3, 2); hit(lamp, 3, 2)
const car = propsSpawn('SM_Veh_Car_Sedan_01', 5, 0, 0)
hit(car, 10, 1); hit(car, 10, 3); hit(car, 20, 3)
assert.ok(propsFragments().length > 0, '砸坏有碎片')
propsUpdate(5)
assert.equal(propsFragments().length, 0, '碎片到时变碎石')
// 射线：从车旁边水平打过去先打到路灯（路灯在 x=0，车在 x=5 已砸坏）
const [hitP] = propsRaycast({ x: -3, y: 1, z: (lamp.minz + lamp.maxz) / 2 }, { x: 1, y: 0, z: 0 }, 20)
assert.equal(hitP, lamp)
console.log(`  伤害规则（路灯 / 车）一致：${JSON.stringify(hits.map(h => h.slice(1)))}`)
same(hits, arr(luaDmg.hits).slice(0, hits.length), '伤害', 1e-12)
// 箱子（strict / pry）：TS 这边直接造一个同定义的道具（装饰数据借配电箱的）
const box = { ...propsSpawn('SM_Prop_PowerBox_01', 10, 0, 0), name: 'TestCrate', def: PROP_TYPES.TestCrate, hp: 10 }
propsList.push(box)
const h2 = []
const hit2 = (dmg, pow, tool) => { const [a, b] = propsDamage(box, dmg, pow, 1, 0, tool); h2.push(['TestCrate', a, b, box.hp, box.alive]) }
hit2(5, 1); hit2(5, 1, 'crowbar'); hit2(5, 1, 'hammer'); hit2(4, 3); hit2(40, 1, 'crowbar')
same(h2, arr(luaDmg.hits).slice(6, 11), '箱子撬开规则', 1e-12)
propsSpawn('SM_Prop_Roadcone_01', 20, 0, 0)
propsSpawn('SM_Prop_ParkBench_01', 21, 0, 0)
const n = propsDamageSphere(20.5, 0.5, 0, 1.5, 5, 1)
assert.equal(n, luaDmg.sphere, '范围伤害砸坏数')
same(broke.map(b => b[1]), arr(luaDmg.broke).map(b => b[1]), '砸坏奖励')
console.log(`  箱子撬开规则、范围伤害（砸坏 ${n} 件）、砸坏奖励一致；还剩 ${propsAliveCount()} 件`)
console.log('street ok')
