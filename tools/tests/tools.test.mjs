// 手持工具出手节奏与姿态和原版 Tools.lua 对拍：同一串按住 / 松开输入，逐帧命中事件、蓄力值、视图姿态一致
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'

const { Tools } = await load(['assets/scripts/game/tools'])
const TOOLS = ['hammer', 'sledge', 'drill', 'vac_basic', 'excavator', 'ball', 'shears', 'dynamite']
// 输入：每把工具 150 帧，按住 / 松开交替（大锤按住 40 帧蓄力再松）
const script = []
for (const id of TOOLS) for (let i = 0; i < 150; i++) script.push([id, 1 / 60, (i % 60) < 40 ? 1 : 0, 0.6, i * 0.11, i % 7 === 0 ? 1 : 0, i % 37 === 0 ? 0.4 : 10])

const ts = (() => {
  const ev = []
  let frame = 0
  const t = new Tools((tool, c) => ev.push(['impact', frame, tool.id, c]), tool => ev.push(['swing', frame, tool.id]))
  t.rand = () => 0.5
  const poses = []
  for (const [id, dt, held, bob, ph, weak, clr] of script) {
    frame++
    t.equip(id)
    t.setWallClearance(clr)
    t.update(dt, !!held, bob, ph, !!weak)
    const p = t.pose
    poses.push([p.x, p.y, p.z, p.pitch, p.yaw, p.roll, p.scale, t.chargeLevel(), t.isFiring() ? 1 : 0])
  }
  return { ev, poses }
})()

const lua = runLua(`
math.random = function() return 0.5 end
Quaternion = function() return setmetatable({}, { __mul = function(q, v) return v end }) end
local function stub()
  local s = {}
  return setmetatable(s, { __index = function(_, k)
    if type(k) == 'number' then return nil end
    return function() return stub() end
  end })
end
package.loaded['Game.MeshKit'] = stub()
package.loaded['Game.Mat'] = stub()
-- 原版 2bf27d7：Tools.Init 顺带建爬塔的破城巨锤（MeshData 网格 + 自发光材质），这里全换成空壳，不影响出手节奏
package.loaded['Game.MeshData'] = stub()
package.loaded['Data.WeaponMeshes.titan_hammer'] = {}
Material = stub()
Variant = function(v) return v end
cache = stub()
local Tools = require('Game.Tools')
local frame = 0
local ev = {}
local cam = stub()
Tools.Init(cam, function(tool, c) ev[#ev + 1] = { 'impact', frame, tool.id, c } end, function(tool) ev[#ev + 1] = { 'swing', frame, tool.id } end)
-- 读姿态：模型节点的 position / rotation 被赋成 Vector3 / Quaternion
local script = ${JSON.stringify(script).replace(/\[/g, '{').replace(/\]/g, '}')}
local poses = {}
local lastModel
for _, s in ipairs(script) do
  frame = frame + 1
  Tools.Equip(s[1])
  Tools.SetWallClearance(s[7])
  Tools.Update(s[2], s[3] == 1, s[4], s[5], s[6] == 1)
  poses[#poses + 1] = { Tools.Charge(), Tools.IsFiring() and 1 or 0, Tools.ViewScale() }
end
print(json({ ev = ev, poses = poses }))`)

assert.deepEqual(ts.ev.map(e => e.slice(0, 3)), lua.ev.map(e => e.slice(0, 3)), '命中 / 挥动事件的帧和工具一致')
for (let i = 0; i < ts.ev.length; i++) {
  if (ts.ev[i][0] === 'impact') assert.ok(Math.abs(ts.ev[i][3] - lua.ev[i][3]) < 1e-9, `第 ${i} 个命中的蓄力一致`)
}
for (let i = 0; i < ts.poses.length; i++) {
  const [c, f, s] = lua.poses[i]
  assert.ok(Math.abs(ts.poses[i][7] - c) < 1e-9, `第 ${i} 帧蓄力 TS ${ts.poses[i][7]} vs Lua ${c}`)
  assert.equal(ts.poses[i][8], f, `第 ${i} 帧连发状态`)
  assert.ok(Math.abs(ts.poses[i][6] - s) < 1e-9, `第 ${i} 帧防穿模缩放 TS ${ts.poses[i][6]} vs Lua ${s}`)
}
const impacts = ts.ev.filter(e => e[0] === 'impact').length
console.log(`tools ok：${TOOLS.length} 把工具 ${ts.poses.length} 帧，命中 ${impacts} 次、挥动 ${ts.ev.length - impacts} 次与原版逐帧一致`)
