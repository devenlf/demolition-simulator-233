// 主循环整局（NullWorld）：超时救援（广告成功加工期 / 用过一次再超时直接违约结算）、中途存档后「杀进程重进」读回接着干、
// 楼内开箱的两个广告点位：金色军火箱领武器、铁皮工具箱开箱加倍——广告成功 / 失败 / 免广告卡直接领（不放视频）。
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { findFaceCell, hitCell, collectPieces, aimAt } from './_bot.mjs'

const T = await loadGame()
const { State, Contract, Resume, UiGlue, Crates, AdService, Buffs, Debris } = T.M
const settle = async () => { await flush(); await flush(); await flush() }

/** 新档，先把第 1 单记成过了（过了新手期，广告点位才出） */
async function fresh(opts = {}) {
  const g = T.newGame(opts)
  State.contracts.shack = { stars: 2, best: 2, runs: 1 }
  await g.boot()
  const glue = new UiGlue(g)
  return { g, glue, cb: glue.callbacks(), view: () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z)) }
}

// ================================================================ 超时救援
{
  const { g, cb, view } = await fresh()
  await g.requestStart('bungalow')
  cb.onBriefBegin()
  Contract.timeLeft = 0.3
  T.run(g, 0.6)
  let v = view()
  assert.deepEqual(v.popups, ['overtime'], '工期到了没达标：弹超时救援')
  assert.ok(v.overtime && v.overtime.demolish < v.overtime.target)
  const t0 = Contract.timeLeft
  T.run(g, 1.0)
  assert.equal(Contract.timeLeft, t0, '超时救援开着时工期暂停')
  // 广告失败：弹窗留着
  T.setAd('fail')
  cb.onOvertimeAd()
  await settle()
  assert.ok(g.popups.isOpen('overtime'), '广告没看完：弹窗留着')
  T.setAd('ok')
  cb.onOvertimeAd()
  await settle()
  assert.equal(g.popups.isOpen('overtime'), false, '看完广告关弹窗')
  assert.ok(Contract.timeLeft >= 119, `工期 +120 秒（现在 ${Contract.timeLeft}）`)
  assert.equal(Contract.state, 'work')
  // 再超时：救援用过了，直接违约结算
  Contract.timeLeft = 0.2
  T.run(g, 0.5)
  v = view()
  assert.ok(v.popups.includes('result'), '第二次超时直接结算')
  assert.equal(v.result.met, false)
  assert.equal(v.result.reason, 'timeout')
  assert.equal(State.contracts.bungalow?.stars ?? 0, 0)
  console.log('  超时救援 ✓')
}

// ================================================================ 中途存档 → 重进读回
{
  const { g, cb, view } = await fresh()
  await g.requestStart('bungalow')
  cb.onBriefBegin()
  const m = g.site.main
  const rnd = lcg(5)
  for (let k = 0; k < 14; k++) {
    const c = findFaceCell(g, m, { random: rnd, maxY: 2.2 })
    if (c) hitCell(T, g, m, c, 0.8)
  }
  collectPieces(T, g, 10)
  T.run(g, 1.0)
  State.coins += 777
  const snap = { solid: m.solid, coins: State.coins, bag: State.bag.count, time: Contract.timeLeft, earned: Contract.earned, tool: State.tool }
  assert.ok(snap.solid < m.total, '拆掉了一些')
  // 切后台：存中途存档
  g.onHide()
  assert.ok(Resume.exists())
  // 杀进程重进
  const r = await fresh({ keepStore: true })
  const g2 = r.g
  let v = r.view()
  assert.equal(v.page, 'home')
  assert.equal(v.home.mainMode, 'continue', '首页主按钮是「继续施工」')
  assert.equal(Contract.state, 'work')
  assert.equal(Contract.def.id, 'bungalow')
  assert.equal(g2.site.main.solid, snap.solid, '已拆的格子复原')
  assert.equal(State.coins, snap.coins, '本单资金复原')
  assert.equal(State.bag.count, snap.bag, '渣土袋复原')
  assert.ok(Math.abs(Contract.timeLeft - snap.time) < 0.5, '剩余工期复原')
  assert.equal(Contract.earned, snap.earned)
  r.cb.onHomeMain('continue', null)
  v = r.view()
  assert.equal(v.page, 'play')
  assert.deepEqual(v.popups, [])
  T.run(g2, 1.0)
  assert.ok(Contract.timeLeft < snap.time, '接着计时')
  assert.ok(g2.hud.log.some(t => t.text.startsWith('接着干，剩')))   // 原版 bbb1d77
  console.log('  中途存档读回 ✓')
}

// ================================================================ 楼内开箱：金色军火箱 / 开箱加倍 × 广告成功 / 失败 / 免广告卡
/** 在玩家面前摆一个箱子并砸开 */
function smashCrate(g, type, toolId) {
  const x = -12, z = -6
  const c = Crates.spawnAt(type, x, z, 0)
  assert.ok(c, '摆好箱子')
  g.debugApi().equipForce(toolId)
  g.player.teleport(x, z - 1.4, 0)
  const p = c.prop
  aimAt(g, (p.minx + p.maxx) / 2, (p.miny + p.maxy) / 2, (p.minz + p.maxz) / 2)
  // 按住 0.3 秒、松开 0.3 秒（大锤是蓄力工具：松手才砸）
  for (let k = 0; k < 40 && p.alive; k++) {
    T.run(g, 0.3, inp => { inp.fire = true; aimAt(g, (p.minx + p.maxx) / 2, (p.miny + p.maxy) / 2, (p.minz + p.maxz) / 2) })
    T.run(g, 0.3)
  }
  assert.equal(p.alive, false, type + ' 砸开了')
  return c
}

let boostSeen = 0
for (const mode of ['fail', 'ok', 'adfree']) {
  T.adFree = mode === 'adfree'
  const { g, cb, view } = await fresh()
  Crates.debugGold = 'ad_rocket'
  await g.requestStart('bungalow')
  cb.onBriefBegin()
  T.setAd(mode === 'adfree' ? 'fail' : mode) // 免广告卡：就算视频放不出来也直接领
  const vids0 = T.events.filter(e => e[0] === 'ad_show' || e[0] === 'ad_request').length
  // ---- 金色军火箱
  smashCrate(g, 'gold', 'sledge')
  let v = view()
  assert.deepEqual(v.popups, ['crateOffer'], '亲手砸开金色箱：弹领取窗')
  assert.equal(v.crateOffer.tool, 'ad_rocket')
  assert.equal(!!v.crateOffer.adFree, mode === 'adfree', '免广告卡：按钮写直接领')
  cb.onCrateWatch()
  await settle()
  if (mode === 'fail') {
    assert.notEqual(State.trialTool, 'ad_rocket', '广告失败不给')
    assert.ok(Crates.offer(), '5 分钟内还能再领')
    cb.onCrateLater()
    v = view()
    assert.deepEqual(v.popups, [])
    T.run(g, 0.1)
    v = view()
    assert.equal(v.hud.offer?.key, 'gold', '右上角留着待领武器倒计时')
    assert.equal(v.hud.offer?.icon, 'tool_ad_rocket')
    assert.equal(v.hud.offer?.count, 1)
  } else {
    assert.equal(State.trialTool, 'ad_rocket', '领到试用武器')
    assert.equal(State.tool, 'ad_rocket', '直接换上')
    assert.equal(g.popups.isOpen('crateOffer'), false)
    const ev = T.events.filter(e => e[0] === 'crate_reward' && String(e[1].reward).startsWith('trial:')).pop()
    assert.ok(ev, '埋点 crate_reward')
    assert.equal(ev[1].via, mode === 'adfree' ? 'ad_free' : undefined, '免广告卡发奖记 via=ad_free')
  }
  // ---- 铁皮工具箱 → 开箱加倍（道具时长 ×3）
  const n0 = Crates.bubbles().length
  smashCrate(g, 'toolbox', 'sledge')
  T.run(g, 0.05)
  v = view()
  if (Crates.boost()) {
    boostSeen++
    assert.ok(v.hud.boost, '出开箱加倍卡片')
    assert.equal(!!v.hud.boost.adFree, mode === 'adfree')
    const b = Crates.boost().bubble
    const sec0 = b ? b.seconds : 0
    cb.onBoostWatch()
    await settle()
    if (mode === 'fail') {
      assert.ok(Crates.boost(), '广告失败：卡片留着')
    } else {
      assert.equal(Crates.boost(), null, '加倍了，卡片收起')
      if (b) assert.equal(b.seconds, sec0 * 3, '气泡时长 ×3')
    }
  } else {
    assert.ok(Crates.bubbles().length >= n0, '工具箱开出了东西')
  }
  // 免广告卡时一次视频也没放
  if (mode === 'adfree') {
    const shows = T.events.filter(e => (e[0] === 'ad_show' || e[0] === 'ad_request') && e[1] && e[1].via !== 'ad_free').length
    assert.equal(shows, vids0, '免广告卡：没有放视频')
  }
  // 非开箱点位照旧要看视频：免耗材补给条
  Crates.debugGold = undefined
  console.log(`  开箱广告（${mode}）✓`)
}
T.adFree = false
assert.equal(boostSeen, 3, '三种情况都出了开箱加倍卡片')

console.log('game-resume-ads：超时救援、中途存档读回、开箱广告成功 / 失败 / 免广告卡 全部通过')
