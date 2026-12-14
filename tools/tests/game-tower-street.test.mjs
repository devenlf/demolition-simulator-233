// 主循环整局（NullWorld）：爬塔里街边清运设施照原版 1.0.30：
//   1. 进塔：粉碎机藏起、旁边黄线（Street.SetTowerMode）一起藏
//   2. 塔里粉碎机不处理排队的碎渣（main.lua 第 5986 行跳过倒料 / Grinder.Update；Grinder.lua 第 360 行藏着直接返回）
//   3. 退塔：粉碎机和黄线放回来，排队的碎渣接着处理
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

{ let s0 = 777; Math.random = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 } }
const T = await loadGame()
const { UiGlue, Tower } = T.M
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }

const g = T.newGame()
await g.boot()
await settle()
const cb = new UiGlue(g).callbacks()
assert.ok(!g.world.hiddenGroups.has('grinder_line'), '街道：黄线在')

cb.onHomeTower()
await settle()
assert.ok(Tower.active(), '进塔')
assert.equal(g.grinder.visible, false, '塔里粉碎机藏起')
assert.ok(g.world.hiddenGroups.has('grinder_line'), '塔里粉碎机旁黄线藏起')

g.grinder.queue = 5
g.grinder.queueValue = 50
T.run(g, 2.0)
assert.equal(g.grinder.queue, 5, `塔里粉碎机不处理：剩 ${g.grinder.queue}`)

Tower.exit()
await settle()
T.run(g, 0.2)
assert.ok(!Tower.active(), '退塔')
assert.equal(g.grinder.visible, true, '退塔粉碎机放回')
assert.ok(!g.world.hiddenGroups.has('grinder_line'), '退塔黄线放回')
T.run(g, 3.0)
assert.ok(g.grinder.queue < 5, `退塔后接着处理：剩 ${g.grinder.queue}`)

console.log('game-tower-street：塔里粉碎机 / 黄线藏起且不处理，退塔放回接着处理 全部通过')
