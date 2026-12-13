// 验收 A3 存档（233 没有云存档，只存本机）：开工砸一会儿 → 切后台（不等 60 秒自动存档）→ 渲染进程直接崩掉（≈ 后台被系统杀掉，
// 不跑 pagehide / beforeunload）→ 新开页面：首页是「继续施工」，进去以后拆除进度、碎渣格数、金币和切后台那一刻一样。
// 爬塔（M1）：干到一半进塔 → 砸出塔钱包 → 切后台（塔存档马上落盘）→ 后台被杀 → 重开：塔钱包一分不少、合同照样「继续施工」。
//   node tools/browser/run.mjs tools/browser/scenarios/persist.mjs
import assert from 'node:assert/strict'
import { background, enterContract, faceMain, hit, until } from './_flow.mjs'

const snap = t => t.ev(() => {
  const c = globalThis.__chailou, g = c.game, m = g.site.main
  return {
    id: c.contract.def && c.contract.def.id,
    demolish: +c.contract.demolish().toFixed(4),
    solid: m ? m.solid : -1,
    coins: c.state.coins,
    timeLeft: Math.round(c.contract.timeLeft),
  }
})

export default async function (t) {
  const ok = msg => console.log('通过：' + msg)
  await t.open()
  await t.ready()
  await t.wait(800)
  await enterContract(t, 'bungalow')
  await faceMain(t)
  await t.wait(400)
  await hit(t, 4000)
  await t.wait(1500)
  const before = await snap(t)
  assert.ok(before.demolish > 0, `砸掉了一些：${JSON.stringify(before)}`)
  const savedBefore = await t.ev(() => localStorage.getItem('chailou233.v1.resume'))
  await t.shot('1-before')

  await background(t)
  await t.wait(500)
  const saved = await t.ev(() => {
    const s = localStorage.getItem('chailou233.v1.resume')
    return s ? s.length : 0
  })
  const savedChanged = await t.ev(prev => localStorage.getItem('chailou233.v1.resume') !== prev, savedBefore)
  assert.ok(saved > 0 && savedChanged, '切后台时写了中途存档')
  ok(`切后台：马上写了中途存档（${saved} 字节，键 chailou233.v1.resume）；砸前 ${JSON.stringify(before)}`)

  await t.crashAndNewPage()
  await t.open()
  await t.ready()
  await t.wait(800)
  const home = await t.ev(() => {
    const c = globalThis.__chailou
    const v = c.glue.build(() => null)
    return { page: v.page, mode: v.home.mainMode, sub: v.home.mainSub }
  })
  await t.shot('2-home-after')
  assert.equal(home.mode, 'continue', `首页主按钮：${JSON.stringify(home)}`)
  ok(`后台被杀后重开：首页主按钮是「继续施工」（${home.sub}）`)

  await t.cb('onHomeMain', 'continue', before.id)
  await until(t, () => globalThis.__chailou.game.popups.list().length === 0, 30000)
  await t.wait(800)
  const after = await snap(t)
  await t.shot('3-after')
  assert.equal(after.id, before.id)
  assert.equal(after.solid, before.solid, '碎掉的格子一格不差')
  assert.equal(after.demolish, before.demolish)
  assert.equal(after.coins, before.coins)
  assert.ok(Math.abs(after.timeLeft - before.timeLeft) <= 3, `工期：${before.timeLeft} → ${after.timeLeft}`)
  ok(`继续施工：同一单、拆除进度 ${(after.demolish * 100).toFixed(1)}%、主楼剩 ${after.solid} 格、金币 ${after.coins}、工期 ${after.timeLeft} 秒，和切后台前一致`)

  // ---------------------------------------------------------------- 爬塔：塔钱包切后台落盘、后台被杀后余额不丢
  await t.ev(() => globalThis.__chailou.game.openHome())
  await t.wait(400)
  await t.cb('onHomeTower')
  await until(t, () => { const c = globalThis.__chailou; return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f1' && c.contract.working() }, 60000)
  await t.ev(() => { const g = globalThis.__chailou.game; g.placeTowerFloorStart(g.site.main) })
  await faceMain(t)
  await hit(t, 3500)
  await t.wait(1500)
  await background(t)
  await t.wait(500)
  const tw = await t.ev(() => {
    const c = globalThis.__chailou
    const s = localStorage.getItem('chailou233.v1.tower')
    return { coins: c.towerSave.data.coins, saved: s ? JSON.parse(s).coins : -1 }
  })
  assert.ok(tw.coins > 0, `爬塔砸出金币：${JSON.stringify(tw)}`)
  assert.equal(tw.saved, tw.coins, '切后台时塔存档落盘')
  await t.shot('4-tower-before')
  ok(`爬塔：砸出 ${tw.coins} 金币，切后台马上落塔存档（键 chailou233.v1.tower）`)
  await t.crashAndNewPage()
  await t.open()
  await t.ready()
  await t.wait(800)
  const back = await t.ev(() => {
    const c = globalThis.__chailou
    const v = c.glue.build(() => null)
    return { coins: c.towerSave.data.coins, active: c.tower.active(), mode: v.home.mainMode, sub: v.home.tower ? v.home.tower.sub : null }
  })
  await t.shot('5-tower-after')
  assert.equal(back.coins, tw.coins, '后台被杀后塔钱包一分不少')
  assert.equal(back.active, false)
  assert.equal(back.mode, 'continue', '进塔前存的合同中途存档还在')
  ok(`爬塔：后台被杀后重开，塔钱包 ${back.coins} 不丢、首页「无限爬塔 / ${back.sub}」、合同照样「继续施工」`)
}
