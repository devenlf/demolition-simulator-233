// 验收 D4 统计 / D5 外网请求 / A4 233 有意改动（构建产物 + 本地记录队列，不发真实请求）：
//   走一遍：启动 → 首页（点合同板）→ 第 1 单开工 → 砸一会儿 → 收工验收单 → 回首页 → 看一次视频（Mock）→ 切后台再回来 →
//   爬塔（第 1 层保留巨锤、第 2 层续时 / 助推、第 5 层换一批 / 选卡、整备升级：TowerGrowth 8 个 tower_* 事件 + /tower/* 页面，M5 加）；
//   收集页面推给百度 _hmt 的全部命令，检查：有 pv（/home、/playing/<单>、/result/<单>）、启动（app_start / load_* / game_ready）、
//   激励视频支持（ad/ad_support）、首页按钮（ui/home_click）、接单 / 收工（contract/start、finish）、广告漏斗（ad/request、complete）、前后台；
//   每个标签只有 [A-Za-z0-9_.:/-]、数值都是整数、没有长串数字（账号 / 订单号）。
//   全程外网请求 0 个（Mock 的激励视频 SDK 除外；构建默认带了本游戏的百度站点 ID 以后，页面会去拉 hm.baidu.com/hm.js?<本站 ID>，
//   run.mjs 照样拦下不发，这一条算预期，别的一律不许）、没有 TapTap 域名；各界面上看不到排行榜 / 兑换码 / 社群 / TapTap 字样。
//   node tools/browser/run.mjs tools/browser/scenarios/analytics.mjs
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { background, enterContract, faceMain, hit, until } from './_flow.mjs'

const TAPTAP_TEXT = /TapTap|taptap|排行榜|兑换码|社群|QQ ?群|加群|评论区|好评/

export default async function (t) {
  const ok = msg => console.log('通过：' + msg)
  await t.open()
  await t.ready()
  await t.wait(1500)
  const texts = []
  const grab = async where => {
    const s = await t.ev(() => document.getElementById('cl-ui-root').innerText)
    texts.push([where, s])
  }
  await grab('首页')

  await t.cb('onHomeBoard'); await t.wait(600); await grab('合同板')
  await t.cb('onPopupClose', 'board'); await t.wait(300)
  await t.cb('onHomeRecords'); await t.wait(600); await grab('成绩')
  await t.cb('onPopupClose', 'records'); await t.wait(300)
  await t.cb('onHomeSettings'); await t.wait(600); await grab('设置')
  await t.cb('onPopupClose', 'settings'); await t.wait(300)
  await t.cb('onHomeAchieve'); await t.wait(600); await grab('成就')
  await t.cb('onPopupClose', 'achieve'); await t.wait(300)

  // 第 1 单：首页主按钮「开始拆楼」直接接第 1 单（原版如此）
  await t.cb('onHomeMain', 'start', 'shack')
  await until(t, () => { const c = globalThis.__chailou; return c.contract.working() || c.game.popups.list().includes('brief') }, 60000)
  if (await t.ev(() => globalThis.__chailou.game.popups.list().includes('brief'))) await t.cb('onBriefBegin')
  await until(t, () => { const c = globalThis.__chailou; return c.contract.working() && c.game.popups.list().length === 0 }, 60000)
  await faceMain(t)
  await hit(t, 2500)
  await grab('局内')
  await t.ev(() => { const c = globalThis.__chailou; c.cheatClear(); c.contract.reached = true })
  await t.wait(400)
  await t.cb('onSettle')
  await until(t, () => globalThis.__chailou.game.popups.list().includes('result'), 20000)
  await t.wait(4500)
  await grab('验收单')
  await t.cb('onResultHome')
  await t.wait(1200)

  // 第 2 单里看一次视频（Mock 看完）
  await enterContract(t, 'bungalow')
  const r = await t.ev(() => globalThis.__chailou.ads.show('free_upkeep', { contract: 'bungalow' }))
  assert.equal(r.ok, true)
  await background(t); await t.wait(400); await background(t, true); await t.wait(400)

  // 爬塔（TowerGrowth 8 个事件 → 百度，原版 2bf27d7 的时机）：首页进塔第 1 层 → 通关看视频保留巨锤（weapon_unlock）→ 第 2 层超时、续时（revive）、
  // 再超时看助推（overdrive，先补一条 floor_end lose）→ 重开通关 → 第 5 层精英通关、换一批（reroll）、选卡（buff_pick）→ 整备升级大锤（upgrade）→ 回首页
  const towerGo = async n => {
    await until(t, n => {
      const c = globalThis.__chailou
      return c.tower.active() && c.tower.phase() === 'play' && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
    }, 60000, n)
  }
  await t.ev(() => globalThis.__chailou.game.openHome())
  await t.wait(600)
  await t.cb('onHomeTower')
  await towerGo(1)
  await hit(t, 1200)
  await t.ev(() => globalThis.__chailou.towerWin())
  await t.wait(500)
  await grab('爬塔通关卡')
  await t.cb('onTowerCard', 'winStarter'); await t.wait(1500)
  await t.cb('onTowerCard', 'winNext')
  await towerGo(2)
  await t.ev(() => globalThis.__chailou.towerFail()); await t.wait(400)
  await grab('爬塔失败卡')
  await t.cb('onTowerCard', 'failRevive'); await t.wait(1500)
  await towerGo(2)
  await t.ev(() => globalThis.__chailou.towerFail()); await t.wait(400)
  await t.cb('onTowerCard', 'failFrenzy'); await t.wait(1500)
  await towerGo(2)
  await t.ev(() => globalThis.__chailou.towerWin()); await t.wait(400)
  await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerStart(5) })
  await towerGo(5)
  await t.ev(() => globalThis.__chailou.towerWin()); await t.wait(400)
  await t.cb('onTowerCard', 'winBuff'); await t.wait(300)
  await t.cb('onTowerCard', 'buffReroll'); await t.wait(1500)
  await t.cb('onTowerCard', 'buffCard', 0); await t.wait(300)
  await t.cb('onTowerCard', 'winPrep'); await t.wait(500)
  await grab('爬塔整备')
  await t.ev(() => globalThis.__chailou.towerSetCoins(1e6))
  await t.cb('onTowerPrepAction', 'up', 'sledge'); await t.wait(300)
  // 关整备回通关卡：原版只有这时报「爬塔·结算」页面（Tower.ClosePrep 第 1846 行；弹通关卡本身不报，照搬）
  await t.cb('onTowerPrepAction', 'close'); await t.wait(300)
  await t.cb('onTowerCard', 'winHome')
  await until(t, () => !globalThis.__chailou.tower.active() && globalThis.__chailou.game.popups.list().includes('home'), 30000)

  const cmds = await t.hmt()
  await writeFile(join(t.outDir, 'hmt.json'), JSON.stringify(cmds, null, 1))
  const pages = cmds.filter(c => c[0] === '_trackPageview').map(c => c[1])
  const events = cmds.filter(c => c[0] === '_trackEvent')
  const keys = Array.from(new Set(events.map(c => `${c[1]}/${c[2]}`)))
  console.log(`百度命令 ${cmds.length} 条：页面 ${pages.length} 次（${Array.from(new Set(pages)).join(' ')}），事件 ${events.length} 次、${keys.length} 种：\n  ${keys.join('  ')}`)
  const has = k => keys.includes(k)
  for (const p of ['/home', '/playing/shack', '/result/shack', '/playing/bungalow']) assert.ok(pages.includes(p), `有页面 ${p}`)
  const want = ['flow/app_start', 'lifecycle/load_home', 'lifecycle/game_ready', 'ad/ad_support', 'ui/home_click', 'contract/start', 'contract/finish',
    'ad/request', 'ad/complete', 'flow/background', 'flow/foreground']
  for (const k of want) assert.ok(has(k), `有事件 ${k}`)
  const homeClicks = events.filter(c => c[1] === 'ui' && c[2] === 'home_click').map(c => c[3])
  ok(`页面浏览、启动里程碑、激励视频支持、首页按钮（${homeClicks.join(' ')}）、接单 / 收工、广告请求 / 看完、切后台 / 回前台都有上报`)

  // 爬塔：8 个事件、3 个虚拟页面；时机（标签里的层号 / 结果）照原版
  for (const p of ['/tower/play', '/tower/result', '/tower/prep']) assert.ok(pages.includes(p), `有页面 ${p}`)
  const tw = events.filter(c => c[1] === 'tower').map(c => `${c[2]} ${c[3]}${c[4] !== undefined ? ' =' + c[4] : ''}`)
  for (const k of ['floor_start', 'floor_end', 'weapon_unlock', 'upgrade', 'revive', 'overdrive', 'reroll', 'buff_pick']) assert.ok(has('tower/' + k), `有事件 tower/${k}`)
  const lab = k => events.filter(c => c[1] === 'tower' && c[2] === k).map(c => c[3])
  assert.ok(lab('floor_start').some(s => /^1:normal:tower_hammer$/.test(s)), `第 1 层开打（巨锤试用）：${lab('floor_start')}`)
  assert.deepEqual(lab('floor_end').filter(s => s.startsWith('2:')), ['2:lose:revived', '2:win'], `第 2 层：续过时再超时、看助推先补 lose，重开通关：${lab('floor_end')}`)
  assert.ok(lab('weapon_unlock').includes('tower_hammer:ad:s1'), '保留巨锤（看视频 1 段）')
  assert.deepEqual([lab('revive'), lab('overdrive')], [['2'], ['2:frenzy']])
  assert.ok(lab('reroll')[0] === '5:elite' && /:1:reroll$/.test(lab('buff_pick')[0]), `第 5 层换一批、选卡：${lab('reroll')} / ${lab('buff_pick')}`)
  assert.ok(lab('upgrade').includes('weapon:sledge:paid'), `整备升级大锤：${lab('upgrade')}`)
  ok(`爬塔 8 个事件都有、时机对（${tw.length} 条：${tw.join(' | ')}）；页面 /tower/play、/tower/result、/tower/prep`)

  // 隐私：标签只有安全字符、值都是整数、没有 8 位以上的数字串（账号 / 订单号）
  const bad = []
  for (const c of cmds) {
    const strs = c.slice(1).filter(x => typeof x === 'string')
    const nums = c.slice(1).filter(x => typeof x === 'number')
    for (const s of strs) if (!/^[A-Za-z0-9_.:/-]*$/.test(s) || /\d{8,}/.test(s)) bad.push(JSON.stringify(c))
    for (const n of nums) if (!Number.isInteger(n)) bad.push(JSON.stringify(c))
  }
  assert.deepEqual(bad, [], '没有可疑字段')
  ok(`${cmds.length} 条命令的标签都只有字母数字和 _.:/-、数值都是整数、没有 8 位以上的数字串（不带账号 / 订单号 / 存档 / 报错原文）`)

  // TapTap 字样
  const hits = texts.filter(([, s]) => TAPTAP_TEXT.test(s)).map(([w, s]) => `${w}：${s.match(TAPTAP_TEXT)[0]}`)
  assert.deepEqual(hits, [], '界面上没有 TapTap 专有内容')
  ok(`${texts.map(x => x[0]).join('、')} 界面文字里没有排行榜 / 兑换码 / 社群 / QQ 群 / 评论区 / 好评 / TapTap`)
  const tap = t.external.filter(u => /tap/i.test(new URL(u).hostname))
  assert.equal(tap.length, 0)
  const baidu = u => { const x = new URL(u); return x.hostname === 'hm.baidu.com' && x.pathname === '/hm.js' && /^[0-9a-f]{32}$/.test(x.search.slice(1)) }
  const others = t.external.filter(u => !baidu(u))
  assert.equal(others.length, 0, `外网请求：${others.join(' ')}`)
  ok(`全程 0 个其他外网请求、0 个 TapTap 域名请求（激励视频 SDK 走本地 Mock${t.external.length ? '；百度统计脚本 hm.js 1 个，已拦下不发' : ''}）`)
}
