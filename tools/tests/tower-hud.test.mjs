// 爬塔顶栏一行对拍：把原版 1c2e7b6 Hud.lua 里 UpdateContract 爬塔分支算文字 / 刻度 / 紧急 / 脉动的那几行原样抠出来在 lua 里跑，
// 和 game/tower/tower-hud.ts 的 towerHudLine 逐项比（拆平 0.96 按 100% 显示、过图「前往目标」、剩 ≤30 秒警告脉动）；
// crumbleRestTargets（拆平时一次塌光哪些楼）按 main.lua crumbleTowerRest 的条件单测。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from './_bundle.mjs'
import { runTowerLua, TOWER_MAKER } from './_tower.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/tower/tower-hud'])
const { towerHudLine, crumbleRestTargets } = M

const hud = readFileSync(join(TOWER_MAKER, 'scripts/Game/Hud.lua'), 'utf8').split('\n')
const i0 = hud.findIndex(l => l.includes('local secs = math.max(0, math.ceil(info.timeLeft or 0))'))
const i1 = hud.findIndex((l, i) => i > i0 && l.includes('or string.format("第%d层 · %s · %d%%/%d%%"'))
const iMark = hud.findIndex((l, i) => i > i1 && l.includes('v2_.towerMarker:SetStyle({ left = 120 * ('))
const iUrg = hud.findIndex((l, i) => i > i1 && l.includes('local urgent = (not info.inTransit)'))
const iPulse = hud.findIndex((l, i) => i > i1 && l.includes('local pulse = 1.0 + 0.08'))
assert.ok(i0 > 0 && i1 > i0 && iMark > 0 && iUrg > 0 && iPulse > 0, 'Hud.lua 变了：先核对爬塔顶栏那几行')
const block = hud.slice(i0, i1 + 1).join('\n')
const markExpr = /left = 120 \* \((.*)\) - 1/.exec(hud[iMark])[1]
const urgLine = hud[iUrg]
const pulseLine = hud[iPulse].replace('local pulse', 'pulse')   // 放进 if 块里，去掉 local 免得遮住外层

const infos = []
for (const fl of [1, 9, 37, 121, 999]) {
  for (const tl of [0, 0.2, 29.4, 30, 30.1, 59.6, 61, 125.5, 599]) {
    for (const [dem, tgt, met] of [[0, 0.96, false], [0.4567, 0.96, false], [0.955, 0.96, false], [0.96, 0.96, true], [0.5, 0.8, false], [0.85, 0.85, true], [1, 0.954, true]]) {
      infos.push({ floor: fl, timeLeft: tl, demolish: dem, target: tgt, met, inTransit: tl === 61 })
    }
  }
}
infos.push({}, { inTransit: true }, { timeLeft: -3, demolish: 0.004 })

const lua = runTowerLua(`
local function calc(info)
${block}

${urgLine}
  local pulse = 1.0
  if urgent then
${pulseLine}
  end
  return { line = line, marker = (${markExpr.replace(/info\.target/g, '(info.target or 0.8)')}), urgent = urgent, pulse = pulse,
    barOk = (info.met or (info.demolish or 0) >= (info.target or 0.8)) and true or false }
end
local infos = ${toLua(infos)}
local out = {}
for i, info in ipairs(infos) do out[i] = calc(info) end
print(json(out))`)

infos.forEach((info, i) => {
  const t = towerHudLine(info)
  close({ line: t.line, marker: t.marker, urgent: t.urgent, pulse: t.pulse, barOk: !!t.barOk }, lua[i], `#${i} ${JSON.stringify(info)}`)
})

// 拆平一次塌光的楼
const W = (o) => ({ solid: 10, protected: false, cleared: false, ...o })
const a = W({}), b = W({ protected: true }), c = W({ cleared: true }), d = W({ solid: 0 }), e = W({}), f = W({})
const got = crumbleRestTargets([
  { wall: a, def: { main: true } }, { wall: b, def: { main: true } }, { wall: c, def: { main: true } }, { wall: d, def: { main: true } },
  { wall: e, def: { main: true, keep: true } }, { wall: f, def: { main: false } }, { wall: null, def: { main: true } }, { wall: W({}), def: null },
])
assert.deepEqual(got, [a])
console.log(`tower-hud ok：顶栏 ${infos.length} 组（拆平 96% → 100%、前往目标、≤30 秒警告脉动、进度条达标）与原版 Hud.lua 一致；拆平塌光目标单测通过`)
