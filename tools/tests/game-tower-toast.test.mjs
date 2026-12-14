// 主循环整局（NullWorld）：原版 1.0.30（ac0ffdf / 1a36961）进层提示遇弹窗延后，照原版 tower_m2_test.lua 第 120–128 秒那段：
//   1. 进第 2 层弹「第2层·开拆」
//   2. 进层后马上开整备：提示立刻收起；切超武、从超武回整备期间一直不出
//   3. 关整备回到局内：把挂起的提示补出来（时长 = 被打断时剩下的）
//   4. 整备开着时发进层提示（deferOnModal）：不出；从整备点「回首页」退塔：挂起的清掉，回首页也不出
//   5. 再进第 2 层正常出；弹通关卡：提示收起（TowerCards 压提示条）
//   6. 不带 deferOnModal 的普通提示碰上弹窗：收起、不补
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

{ let s0 = 4321; Math.random = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 } }
const T = await loadGame()
const { UiGlue, Tower, TowerSave, TowerCards } = T.M
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }

const g = T.newGame()
await g.boot()
await settle()
const longTips = []
g.hud.onLongTip = m => longTips.push(m)
const glue = new UiGlue(g)
const cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const shown = () => g.hud.visibleToast()
const frame = () => T.run(g, 1 / 60)

cb.onHomeTower()
await settle()
assert.ok(Tower.active(), '进塔')

async function enterF2() {
  TowerCards.closeAll()
  TowerSave.data.consecFails = 0
  Tower.startFloor(2)
  await settle()
}

// 1. 局内进第 2 层
await enterF2()
assert.equal(shown(), '第2层·开拆', `局内进第2层正常弹出「第2层·开拆」：${shown()}`)
T.run(g, 1.0)
assert.equal(shown(), '第2层·开拆', '一秒后还在')

// 2. 开整备 → 收起；超武 / 回整备期间不出
g.tower.openPrep()
frame()
assert.ok(g.isModal(), '进层后快速打开整备面板')
assert.equal(shown(), null, `打开整备后进层提示立即隐藏：${shown()}`)
assert.equal(view().toast.text, '', '界面：提示条收起事件')
g.tower.openSuper(true)
T.run(g, 0.5)
assert.equal(shown(), null, '整备切入超武期间进层提示保持隐藏')
g.tower.backFromSuper()
T.run(g, 3.0)
assert.equal(shown(), null, '从超武回整备期间进层提示保持隐藏（挂起的不计时）')

// 3. 关整备 → 补出，时长 = 剩下的（2.2 − 1.0 − 1 帧）
g.tower.prepAction('close')
frame()
assert.ok(!g.isModal(), '关闭整备回到本层局内')
assert.equal(shown(), '第2层·开拆', `整备关闭后延后显示进层提示：${shown()}`)
const dur = view().toast.dur
assert.ok(dur > 1.1 && dur < 1.21, `补出的提示时长按剩下的算（${dur.toFixed(3)} 秒）`)
T.run(g, 1.3)
assert.equal(shown(), null, '剩下的时长走完收起')

// 4. 整备开着时发进层提示：不出；回首页退塔清掉
g.tower.openPrep()
frame()
g.hud.showToast('第4层·开拆', 'gold', 2.2, { deferOnModal: true })
frame()
assert.equal(shown(), null, '整备开启期间 deferOnModal 进层提示不可见')
g.tower.prepAction('home')
await settle()
T.run(g, 0.5)
assert.ok(!Tower.active(), '从整备点回首页退塔')
assert.equal(shown(), null, `回首页后已延后的进层提示被清空：${shown()}`)

// 5. 再进 F2 → 正常出；通关卡 → 收起
cb.onHomeTower()
await settle()
await enterF2()
frame()
assert.equal(shown(), '第2层·开拆', '再次进 F2 局内正常显示')
Tower.onReached() // ≈ 原版 D.TowerWin
await settle()
frame()
assert.ok(TowerCards.isOpen(), '弹出通关卡')
assert.equal(shown(), null, `通关卡弹出时进层提示隐藏不压卡：${shown()}`)
g.hud.showToast('测试', 'white', 2.0)
frame()
assert.equal(shown(), null, '卡片开着时提示条整个压掉（TowerCards 是提示条拦截者）')
TowerCards.closeAll()

// 6. 普通提示（不带 deferOnModal）碰上弹窗：收起、关了也不补
await enterF2()
T.run(g, 2.5)
g.hud.showToast('普通提示', 'white', 2.0)
frame()
assert.equal(shown(), '普通提示')
g.tower.openPrep()
frame()
assert.equal(shown(), null, '弹窗开了：普通提示收起')
g.tower.prepAction('close')
T.run(g, 0.2)
assert.equal(shown(), null, '弹窗关了：普通提示不补')

Tower.exit()
await settle()
assert.deepEqual(longTips, [], `局内提示都不超过 10 个字：${longTips.join(' / ')}`)
console.log('game-tower-toast：原版 1.0.30 进层提示遇整备 / 超武 / 卡片延后、回首页清空、通关卡压住、普通提示不补 全部通过')
