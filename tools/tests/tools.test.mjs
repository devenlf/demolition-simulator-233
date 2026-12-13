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

// ---------------------------------------------------------------- 爬塔模式（原版 2bf27d7 Tools.lua：每把武器单独冷却、ToolCdMul 折算 + 动作加速、
// 暂停冻结、0.45 秒点按缓冲、破城巨锤无冷却 / 蓄力 / 待机按真实时间、glow 呼吸）。同一串输入（含快速连点、顿帧、暂停）逐帧对拍
// 命中 / 挥动（帧、工具、蓄力）、每帧蓄力 / 冷却倒计时 / 巨锤自发光倍数
{
  const { towerToolDef } = await load(['assets/scripts/game/tower/tower-weapons'])
  const CDMUL = { tower_hammer: 1, ad_rocket: 0.5, sledge: 1.6, drill: 0.8 }
  const TIDS = ['tower_hammer', 'ad_rocket', 'sledge', 'tower_hammer', 'drill']
  const tscript = []
  for (const id of TIDS) for (let i = 0; i < 220; i++) {
    // 连点：每 7 帧按 1 帧（比巨锤一挥快，靠点按缓冲补出）；第 120–160 帧按住蓄力；第 170–185 帧暂停；每 23 帧一帧顿帧（dt × 0.05）
    let held = (i % 7 === 0) ? 1 : 0
    if (i >= 120 && i < 160) held = 1
    const paused = (i >= 170 && i < 185) ? 1 : 0
    const realDt = 1 / 60
    const dt = (i % 23 === 5) ? realDt * 0.05 : realDt
    tscript.push([id, dt, held, paused, realDt])
  }
  const tts = (() => {
    const ev = []
    let frame = 0
    let paused = false
    const t = new Tools((tool, c) => ev.push(['impact', frame, tool.id, c]), (tool, c) => ev.push(['swing', frame, tool.id, c ?? 0]))
    t.rand = () => 0.5
    t.defResolver = id => towerToolDef(id, true)
    t.tower = { active: () => true, cooldownPaused: () => paused, cdMul: id => CDMUL[id] ?? 1 }
    const rows = []
    for (const [id, dt, held, ps, realDt] of tscript) {
      frame++
      paused = !!ps
      t.equip(id)
      t.update(dt, !!held, 0.3, frame * 0.1, false, realDt)
      const [cl, cf] = t.cooldownStatus()
      rows.push([t.chargeLevel(), cl, cf, t.glowPulse()])
    }
    return { ev, rows }
  })()
  const tlua = runLua(`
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
package.loaded['Game.MeshData'] = stub()
package.loaded['Data.WeaponMeshes.titan_hammer'] = {}
-- 巨锤 glow 材质：记下每帧设的 MatEmissiveColor
local lastGlow = 0
Material = { new = function()
  return setmetatable({}, { __index = function(_, k)
    if k == 'SetShaderParameter' then return function(_, name, v) if name == 'MatEmissiveColor' and type(v) == 'table' and v.r then lastGlow = v.r end end end
    return function() return stub() end
  end })
end }
Variant = function(v) return v end
Color = function(r, g, b, a) return { r = r, g = g, b = b, a = a } end
cache = stub()
local State = require('Game.State')
local paused = false
local CDMUL = ${JSON.stringify(CDMUL).replace(/"(\w+)":/g, '$1 = ').replace(/^\{/, '{').replace(/\}$/, '}')}
State.towerProvider = { Active = function() return true end, IsCooldownPaused = function() return paused end,
  ToolCdMul = function(id) return CDMUL[id] or 1 end }
local Tools = require('Game.Tools')
local frame = 0
local ev = {}
local cam = stub()
Tools.Init(cam, function(tool, c) ev[#ev + 1] = { 'impact', frame, tool.id, c } end, function(tool, c) ev[#ev + 1] = { 'swing', frame, tool.id, c or 0 } end)
local script = ${JSON.stringify(tscript).replace(/\[/g, '{').replace(/\]/g, '}')}
local rows = {}
for _, s in ipairs(script) do
  frame = frame + 1
  paused = s[4] == 1
  Tools.Equip(s[1])
  lastGlow = 0
  Tools.Update(s[2], s[3] == 1, 0.3, frame * 0.1, false, s[5])
  local cl, cf = Tools.CooldownStatus()
  rows[#rows + 1] = { Tools.Charge(), cl, cf, (s[1] == 'tower_hammer') and lastGlow or 0 }
end
print(json({ ev = ev, rows = rows }))`)
  assert.deepEqual(tts.ev.map(e => e.slice(0, 3)), tlua.ev.map(e => e.slice(0, 3)), '爬塔：命中 / 挥动事件的帧和工具一致')
  for (let i = 0; i < tts.ev.length; i++) assert.ok(Math.abs(tts.ev[i][3] - tlua.ev[i][3]) < 1e-9, `爬塔第 ${i} 个事件的蓄力一致`)
  for (let i = 0; i < tts.rows.length; i++) {
    const a = tts.rows[i], b = tlua.rows[i]
    for (let j = 0; j < 4; j++) assert.ok(Math.abs(a[j] - b[j]) < 1e-9, `爬塔第 ${i} 帧第 ${j} 项 TS ${a[j]} vs Lua ${b[j]}（蓄力 / 冷却剩余 / 冷却比例 / 巨锤自发光）`)
  }
  const hImp = tts.ev.filter(e => e[0] === 'impact' && e[2] === 'tower_hammer').length
  assert.ok(hImp >= 12, `巨锤连点（每 7 帧点一下）靠点按缓冲连出 ${hImp} 锤`)
  console.log(`tools（爬塔）ok：${TIDS.length} 段 ${tts.rows.length} 帧，命中 ${tts.ev.filter(e => e[0] === 'impact').length} 次（巨锤 ${hImp} 锤）与原版逐帧一致`)
}
