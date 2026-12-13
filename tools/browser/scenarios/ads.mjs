// 验收 D1 激励视频（构建产物 + 本地 Mock SDK，真实广告只能在 233 App 里验）：
//   node tools/browser/run.mjs tools/browser/scenarios/ads.mjs            # 支持激励视频：看完 / 关闭 / 跳过 / 失败 / 迟到的 status 4 / 重复点
//   node tools/browser/run.mjs tools/browser/scenarios/ads.mjs --ad none  # 不支持：入口和引导文案全隐藏
// 判定写在 assert 里；结果打印成一行行「通过：…」，截图在 .cache/browser/ads[-none]/。
import assert from 'node:assert/strict'

const AD_TEXT = /看视频|看广告|视频|广告/

export default async function (t) {
  const none = t.opt('ad', 'complete') === 'none'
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
    assert.equal(brief.canShow.length, 9, '9 个点位（原版 7dfc5a9 加了一键满级 upgrade_max、看视频拿工具 tool_free）')
    ok('不支持激励视频：9 个点位全不出，合同书无「开工补给」按钮、无广告字样')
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
  const shows = await t.adShows()
  console.log(`本场景共拉起视频 ${shows} 次`)
}
