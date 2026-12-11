// 第一人称角色和原版 Player.lua 对拍：同一串摇杆 / 跳 / 视角输入，逐帧位置、速度、落地状态一致
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'

const { Player } = await load(['assets/scripts/game/player'])
// 输入脚本：[dt, mx, mz, jump, dyaw, dpitch]
const steps = []
for (let i = 0; i < 240; i++) {
  steps.push([1 / 60, Math.sin(i * 0.05) * 0.8, i < 120 ? 1 : -0.6, i % 50 === 10 ? 1 : 0, i < 60 ? 0.7 : -0.4, i % 30 < 15 ? 0.3 : -0.3])
}
// 障碍：一个能站上去的箱子（顶 0.5 米）、一面挡路的墙块、一个高台阶（1.2 米）
const boxes = [[1.5, 2, 3, 3.5, 'crate', 0, 0.5], [-2, 4, 2, 4.4, 'wall'], [-3, 1, -2, 2, 'step', 0, 1.2]]
const ts = (() => {
  const p = new Player([])
  p.setBounds(-14, -9, 14, 12)
  for (const b of boxes) p.addBox(...b)
  p.teleport(0, 0)
  const out = []
  for (const [dt, mx, mz, jump, dy, dp] of steps) {
    if (jump) p.requestJump()
    p.look(dy, dp)
    p.update(dt, mx, mz)
    out.push([p.x, p.y, p.z, p.vy, p.grounded ? 1 : 0, p.jumps, p.bobPhase, p.eye])
  }
  return out
})()
const lua = runLua(`
time = { elapsedTime = 0 }
local P = require('Game.Player')
P.Init({ GetComponent = function() return { fov = 72 } end }, {})
P.SetBounds(-14, -9, 14, 12)
local boxes = ${JSON.stringify(boxes).replace(/\[/g, '{').replace(/\]/g, '}')}
for _, b in ipairs(boxes) do P.AddBox(table.unpack(b)) end
P.Teleport(0, 0)
local steps = ${JSON.stringify(steps).replace(/\[/g, '{').replace(/\]/g, '}')}
local out = {}
for _, s in ipairs(steps) do
  if s[4] == 1 then P.RequestJump() end
  P.Look(s[5], s[6])
  P.Update(s[1], s[2], s[3])
  out[#out + 1] = { P.x, P.y, P.z, P.vy, P.grounded and 1 or 0, P.jumps, P.bobPhase, P.eye }
end
print(json(out))`)
assert.equal(ts.length, lua.length)
let maxErr = 0
for (let i = 0; i < ts.length; i++) {
  for (let k = 0; k < ts[i].length; k++) {
    const e = Math.abs(ts[i][k] - lua[i][k])
    if (e > maxErr) maxErr = e
    assert.ok(e < 1e-9, `第 ${i} 帧第 ${k} 项不一致：TS ${ts[i][k]} vs Lua ${lua[i][k]}`)
  }
}
const jumps = ts[ts.length - 1][5]
assert.ok(jumps >= 2, '跳了几次')
console.log(`player ok：${ts.length} 帧逐项一致（最大误差 ${maxErr.toExponential(1)}），起跳 ${jumps} 次`)
