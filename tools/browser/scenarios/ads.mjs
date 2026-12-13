// 验收 D1 激励视频（构建产物 + 本地 Mock SDK，真实广告只能在 233 App 里验）：
//   node tools/browser/run.mjs tools/browser/scenarios/ads.mjs            # 支持激励视频：看完 / 关闭 / 跳过 / 失败 / 迟到的 status 4 / 重复点
//   node tools/browser/run.mjs tools/browser/scenarios/ads.mjs --ad none  # 不支持：入口和引导文案全隐藏（含爬塔：通关 / 失败卡、整备、巨锤引导）
//   爬塔 7 个点位（原版 2bf27d7）：零合同也能看、免广告卡不管；失败卡「看视频续 30 秒」走一遍真按钮
// 判定写在 assert 里；结果打印成一行行「通过：…」，截图在 .cache/browser/ads[-none]/。
import assert from 'node:assert/strict'
import { until } from './_flow.mjs'

const AD_TEXT = /看视频|看广告|视频|广告/

export default async function (t) {
  const none = t.opt('ad', 'complete') === 'none'
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  /** 回首页点「无限爬塔」（第一次直接开打第 1 层） */
  const enterTower = async () => {
    await t.ev(() => { const g = globalThis.__chailou.game; g.popups.closeAll(); g.openHome() })
    await t.wait(400)
    await t.cb('onHomeTower')
    await waitFloor(1)
  }
  /** 不支持视频：爬塔各处没有看视频的按钮 / 字样（巨锤引导卡也不弹） */
  const towerNoAds = async () => {
    await enterTower()
    await t.ev(() => globalThis.__chailou.towerWin())
    await t.wait(600)
    let txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `爬塔通关卡不该有广告字样：${txt.join(' / ')}`)
    await t.shot('tower-win-none')
    await t.cb('onTowerCard', 'winPrep')
    await t.wait(500)
    txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `整备面板不该有广告字样：${txt.join(' / ')}`)
    await t.ev(() => { globalThis.__chailou.towerSave.data.starter = 0; globalThis.__chailou.tower.selectFloor(4) })
    await t.cb('onTowerPrepAction', 'start')
    await waitFloor(4)
    const guide = await t.ev(() => globalThis.__chailou.towerCards.view().starterOpen)
    assert.equal(guide, false, '巨锤引导卡（看视频强化）不弹，直接开打')
    await t.ev(() => { globalThis.__chailou.towerSetConsecFails(1); globalThis.__chailou.towerFail() })
    await t.wait(600)
    txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `失败卡不该有广告字样：${txt.join(' / ')}`)
    await t.shot('tower-fail-none')
    ok('爬塔不支持视频：通关卡 / 整备 / 失败卡没有看视频按钮和字样，巨锤引导卡不弹')
    // 爬塔 M4a / M4b：超武面板（首领都打过了）——9 把超武都没有「视频解锁」按钮 / 字样（拉到底看 M4b 四把），点了也不拉视频
    await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerSave.data.best = 120; c.tower.openPrep(); c.game.tower.openSuper(true) })
    await t.wait(600)
    txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `超武面板不该有广告字样：${txt.join(' / ')}`)
    await t.ev(() => { const el = document.getElementById('tower_super_view'); if (el) el.scrollTop = el.scrollHeight })
    await t.wait(300)
    txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `超武面板拉到底（M4b 四把）不该有广告字样：${txt.join(' / ')}`)
    const sh0 = await t.adShows()
    for (const id of ['chain_hammer', 'black_hole', 'nuke']) {
      await t.cb('onTowerSuperAction', 'watch', id)
      await t.wait(500)
    }
    assert.equal(await t.adShows(), sh0, '不支持视频：点了也不拉视频')
    assert.deepEqual(await t.ev(() => ['chain_hammer', 'black_hole', 'nuke'].map(id => globalThis.__chailou.towerSave.hasWeapon(id))), [false, false, false])
    await t.shot('tower-super-none')
    ok('爬塔 M4a / M4b 不支持视频：超武面板没有「视频解锁」、不拉视频、拿不到超武（不给替代）')
  }
  await t.open()
  await t.ready()
  await t.wait(800)
  const ok = msg => console.log('通过：' + msg)

  // 过了新手期（第 1 单不出广告按钮）：测试口全解锁
  await t.ev(() => { globalThis.__chailou.state.unlockAll = true })
  await t.cb('onHomeBoard')
  await t.wait(500)
  await t.cb('onBoardPick', 'bungalow')
  await t.wait(400)
  if (!(await t.ev(() => globalThis.__chailou.game.popups.list().includes('brief')))) await t.cb('onBoardPick', 'bungalow')
  await t.wait(1500)
  const brief = await t.ev(() => {
    const c = globalThis.__chailou
    const v = c.glue.build(() => null)
    return { supply: v.brief ? v.brief.supply : 'nobrief', hasAds: c.platform.hasAds(), canShow: Object.keys(c.ads.PLACEMENTS).map(k => [k, c.ads.canShow(k)]) }
  })
  await t.shot(none ? 'brief-none' : 'brief')

  if (none) {
    assert.equal(brief.hasAds, false)
    assert.equal(brief.supply, null, '不支持时合同书上没有「开工补给」按钮')
    for (const [k, v] of brief.canShow) assert.equal(v, false, `不支持时 ${k} 不出`)
    const txt = await t.visibleText(AD_TEXT)
    assert.deepEqual(txt, [], `合同书上不该有广告字样：${txt.join(' / ')}`)
    assert.equal(brief.canShow.length, 16, '9 + 7 个点位（原版 7dfc5a9 加了一键满级、看视频拿工具；2bf27d7 爬塔 7 个）')
    ok('不支持激励视频：16 个点位全不出，合同书无「开工补给」按钮、无广告字样')
    // 开工后：金色箱捡起来直接发替代奖励（不弹领取、不提广告），气泡也不写「看视频领」
    await t.cb('onBriefBegin')
    await t.wait(1200)
    const gold = await t.ev(() => {
      const c = globalThis.__chailou, g = c.game
      const p = g.player
      const b = c.crates.spawnBubble('weapon', p.x, p.y + 1, p.z, { tool: 'ad_rocket' })
      const bubble = b ? c.crates.bubbleText(b) : ''
      c.crates.pickBubble(b)
      return { bubble, popups: g.popups.list(), toasts: c.toasts().slice(-3) }
    })
    await t.wait(400)
    await t.shot('gold-none')
    assert.equal(gold.bubble, '金色军火箱')
    assert.ok(!gold.popups.includes('crateOffer'), '不弹领取武器弹窗')
    assert.ok(gold.toasts.some(s => s.startsWith('改发力量增幅')) && !gold.toasts.some(s => AD_TEXT.test(s)), `替代奖励提示不提广告：${gold.toasts.join(' / ')}`)
    ok(`金色箱：气泡「${gold.bubble}」，捡起直接发替代奖励「${gold.toasts[gold.toasts.length - 1]}」`)
    const hud = await t.visibleText(AD_TEXT)
    assert.deepEqual(hud, [], `局内不该有广告字样：${hud.join(' / ')}`)
    ok('局内界面无广告字样')
    // 爬塔（用户 2026-12-13 定：同原版规则隐藏、不给替代）：通关卡 / 失败卡 / 整备上的看视频按钮和文案都不出
    await towerNoAds()
    assert.equal(await t.adShows(), 0)
    ok('全程没有拉起视频（showAd 0 次）')
    return
  }

  // ---------------------------------------------------------------- 支持：开工补给（合同书按钮，玩家主动点）
  assert.equal(brief.hasAds, true)
  assert.ok(brief.supply && !brief.supply.done, '合同书上有「开工补给」按钮')
  ok(`合同书「${brief.supply.text}」按钮在（本单剩 ${brief.supply.remain}/${brief.supply.total}）`)
  const shows0 = await t.adShows()
  await t.cb('onBriefSupply')
  await t.cb('onBriefSupply') // 连点：不重复拉起
  await t.wait(250)
  const during = await t.ev(() => ({ playing: globalThis.__chailou.platform.adPlaying(), muted: globalThis.__chailou.sfx.paused === true }))
  await t.wait(1200)
  const after = await t.ev(() => {
    const c = globalThis.__chailou
    return { supplyAd: c.run.supplyAd, used: c.ads.usedThisContract('start_supply'), playing: c.platform.adPlaying(), muted: c.sfx.paused === true }
  })
  assert.equal((await t.adShows()) - shows0, 1, '连点两下只拉起一次')
  assert.deepEqual([during.playing, during.muted], [true, true], '播放期间静音')
  assert.deepEqual([after.supplyAd, after.used, after.playing, after.muted], [true, 1, false, false], '看完发奖、占 1 次、恢复声音')
  await t.shot('brief-supply-done')
  ok('看完（status 4）：开工补给到账、占 1 次；连点只拉起 1 次；播放中游戏静音、播完恢复')

  // ---------------------------------------------------------------- 其他结果（直接走 AdService：和按钮同一条路）
  await t.cb('onBriefBegin')
  await t.wait(1000)
  const run = async (mode, placement) => {
    await t.setAd(mode)
    const before = await t.ev(p => globalThis.__chailou.ads.usedToday(p), placement)
    const r = await t.ev(p => globalThis.__chailou.ads.show(p, { contract: 'test' }), placement)
    const used = await t.ev(p => globalThis.__chailou.ads.usedToday(p), placement)
    return { ok: r.ok, reason: r.reason, delta: used - before }
  }
  let r = await run('cancel', 'free_upkeep')
  assert.deepEqual([r.ok, r.delta], [false, 0]); ok(`关闭（status 1）：不发奖、不扣次数（${r.reason}）`)
  r = await run('skip', 'free_upkeep')
  assert.deepEqual([r.ok, r.delta], [false, 0]); ok(`跳过（status 2）：不发奖、不扣次数（${r.reason}）`)
  r = await run('fail', 'free_upkeep')
  assert.deepEqual([r.ok, r.delta], [false, 0]); ok(`播放失败（code -1）：不发奖、不扣次数（${r.reason}）`)
  r = await run('slow', 'free_upkeep')
  assert.deepEqual([r.ok, r.delta], [true, 1]); ok('先关闭、1 秒后才回 status 4：在 1.5 秒宽限内，照样发奖')
  r = await run('late', 'free_upkeep')
  assert.deepEqual([r.ok, r.delta], [false, 0]); ok('先关闭、2.5 秒后才回 status 4：超过宽限，按没看完处理')
  // 同时两个请求：第二个直接 busy
  await t.setAd('complete')
  const both = await t.ev(async () => {
    const a = globalThis.__chailou.ads
    const p1 = a.show('free_upkeep', { contract: 'test' })
    const p2 = a.show('overtime', { contract: 'test' })
    return [(await p1).ok, (await p2).reason]
  })
  assert.deepEqual(both, [true, 'busy']); ok('同一时间只允许一个请求（第二个 busy）')
  // ---------------------------------------------------------------- 爬塔 7 个点位：零合同也能看（豁免新手保护）、免广告卡不管；失败卡「看视频续 30 秒」
  const tw = await t.ev(() => {
    const c = globalThis.__chailou
    c.state.unlockAll = false
    c.state.contracts = {}
    c.ads.resetContract()
    const ids = ['tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']
    return { newbie: c.ads.newbieProtected(), overtime: c.ads.canShow('overtime'), tower: ids.map(k => [k, c.ads.canShow(k), c.ads.coveredByCard(k)]) }
  })
  assert.equal(tw.newbie, true)
  assert.equal(tw.overtime, false, '合同点位新手期不出')
  for (const [k, can, card] of tw.tower) { assert.equal(can, true, `零合同能看 ${k}`); assert.equal(card, false, `免广告卡不管 ${k}`) }
  ok('爬塔 7 个点位：零合同也能看、免广告卡不管')
  await enterTower()
  await t.ev(() => globalThis.__chailou.towerStart(2))
  await waitFloor(2)
  await t.ev(() => globalThis.__chailou.setTimeLeft(0.2)) // 工期真的走完（续时是在剩余工期上加 30 秒）
  await until(t, () => globalThis.__chailou.tower.phase() === 'fail', 15000)
  await t.wait(600)
  const fail = await t.ev(() => globalThis.__chailou.glue.build(() => null).towerCards.fail.reviveBtn)
  assert.equal(fail.visible, true, '失败卡有「看视频续 30 秒」')
  await t.shot('tower-fail')
  const s0 = await t.adShows()
  await t.cb('onTowerCard', 'failRevive')
  await until(t, () => globalThis.__chailou.tower.phase() === 'play', 15000)
  const rv = await t.ev(() => ({ left: globalThis.__chailou.contract.timeLeft, used: globalThis.__chailou.ads.usedToday('tower_revive') }))
  assert.equal((await t.adShows()) - s0, 1, '拉起一次视频')
  assert.ok(rv.left > 25 && rv.left <= 30.1 && rv.used === 1, `续 30 秒、占 1 次：${JSON.stringify(rv)}`)
  ok(`爬塔失败卡「看视频续 30 秒」：看完续时（剩 ${rv.left.toFixed(1)} 秒）、占 1 次`)
  // ---------------------------------------------------------------- 爬塔 M2：通关卡「免费升级 +1」（tower_free_up）、整备战前助推「狂暴」（tower_overdrive）——看完 / 关闭 / 失败
  const freeUp = async mode => {
    await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerSave.data.freeUps = 0; c.towerStart(3) })
    await waitFloor(3)
    await t.ev(() => globalThis.__chailou.towerWin())
    await until(t, () => globalThis.__chailou.towerCards.view().winOpen, 15000)
    await t.wait(400)
    await t.setAd(mode)
    const b = await t.ev(() => ({ f: globalThis.__chailou.towerSave.data.freeUps || 0, used: globalThis.__chailou.ads.usedToday('tower_free_up') }))
    const btn = await t.ev(() => globalThis.__chailou.glue.build(() => null).towerCards.win.freeUpBtn)
    assert.equal(btn.visible, true, '通关卡有「看视频领免费升级」')
    await t.cb('onTowerCard', 'winFreeUp')
    await t.wait(4500)
    const a = await t.ev(() => ({ f: globalThis.__chailou.towerSave.data.freeUps || 0, used: globalThis.__chailou.ads.usedToday('tower_free_up') }))
    return [a.f - b.f, a.used - b.used]
  }
  assert.deepEqual(await freeUp('cancel'), [0, 0]); ok('tower_free_up 关闭：不发奖、不扣次数')
  assert.deepEqual(await freeUp('fail'), [0, 0]); ok('tower_free_up 播放失败：不发奖、不扣次数')
  await t.shot('tower-win-freeup')
  assert.deepEqual(await freeUp('complete'), [1, 1]); ok('tower_free_up 看完：免费升级 +1、占 1 次')
  const overdrive = async mode => {
    await t.ev(() => {
      const c = globalThis.__chailou
      c.towerCards.closeAll(); c.towerSetConsecFails(1); c.towerSave.data.floor = 4; c.tower.openPrep()
    })
    await t.wait(500)
    await t.setAd(mode)
    const p = await t.ev(() => globalThis.__chailou.glue.build(() => null).towerPrep)
    assert.ok(p && p.overdrive && p.overdrive.frenzy, '整备有战前助推「狂暴」')
    await t.cb('onTowerPrepAction', 'frenzy')
    await t.wait(4500)
    return await t.ev(() => { const o = globalThis.__chailou.tower.overdriveState(); return !!(o && o.kind === 'frenzy' && o.armedForFloor === 4) })
  }
  assert.equal(await overdrive('cancel'), false); ok('tower_overdrive 关闭：不准备助推')
  assert.equal(await overdrive('fail'), false); ok('tower_overdrive 播放失败：不准备助推')
  await t.shot('tower-prep-overdrive')
  assert.equal(await overdrive('complete'), true); ok('tower_overdrive 看完：本层狂暴 30 秒已准备')
  // ---------------------------------------------------------------- 爬塔 M4a / M4b：超武面板「视频解锁」（tower_weapon）——关闭 / 失败 / 看完
  const unlock = async (mode, id) => {
    await t.ev(() => {
      const c = globalThis.__chailou
      c.towerCards.closeAll(); c.towerSave.data.best = 120; c.towerStart(5)
    })
    await waitFloor(5)
    await t.ev(() => { const c = globalThis.__chailou; c.tower.openPrep(); c.game.tower.openSuper(true) })
    await t.wait(500)
    await t.setAd(mode)
    const row = await t.ev(id => globalThis.__chailou.glue.build(() => null).towerPrep.super.rows.find(r => r.id === id), id)
    assert.ok(row.watch.visible && row.watch.text === '视频解锁', `超武面板：${id}「视频解锁」`)
    const s0 = await t.adShows()
    await t.cb('onTowerSuperAction', 'watch', id)
    await t.wait(4500)
    const a = await t.ev(id => ({ owned: globalThis.__chailou.towerSave.hasWeapon(id), eq: globalThis.__chailou.towerSave.data.equipped, toasts: globalThis.__chailou.toasts().slice(-4) }), id)
    return { shows: (await t.adShows()) - s0, owned: a.owned, eq: a.eq, toasts: a.toasts }
  }
  for (const id of ['chain_hammer', 'nuke']) {
    let ul = await unlock('cancel', id)
    assert.deepEqual([ul.shows, ul.owned], [1, false]); ok(`超武「视频解锁」${id} 关闭：拉起 1 次、不给武器`)
    ul = await unlock('fail', id)
    assert.deepEqual([ul.shows, ul.owned], [1, false]); ok(`超武「视频解锁」${id} 播放失败：不给武器`)
    if (id === 'nuke') {
      await t.ev(() => { const el = document.getElementById('tower_super_view'); if (el) el.scrollTop = el.scrollHeight })
      await t.wait(300)
    }
    await t.shot(`tower-super-unlock-${id}`)
    ul = await unlock('complete', id)
    assert.deepEqual([ul.shows, ul.owned, ul.eq], [1, true, id], JSON.stringify(ul))
    assert.ok(!ul.toasts.includes('暂未实装'), '不再「暂未实装」')
    ok(`超武「视频解锁」${id} 看完：永久拥有、直接装上`)
  }
  const shows = await t.adShows()
  console.log(`本场景共拉起视频 ${shows} 次`)
}
