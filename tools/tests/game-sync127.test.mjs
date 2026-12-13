// 主循环整局（NullWorld）：原版 2bf27d7 合同模式那几处主循环 / HUD 改动：
//   · 开工「先上顶层，往下拆」提示条（0d4b045 topDownTip）：楼能走楼梯上二楼才提醒；定向倒塌 / 爆破 / 分段起爆 / 训练场不提醒
//   · 砸承重层「底层难砸，上楼更快」每 60 秒最多一次（LOAD_TIP_GAP）
//   · 金币下面的耗材行（Hud.CostLine）按种类上色；合同条资金行带分项（电 / 油 / 炸药）和「占进账 N%」
//   · 自由拆右上「首页」（bbb1d77）；局内提示都不超过 10 个字（整局跑下来没有 [LongTip]）
//   · 激励视频：点了马上「视频加载中…」、请求结束记 ad_timing；看视频时切后台不当场存档，视频结束下一帧补存（7dfc5a9）
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { findFaceCell, hitCell } from './_bot.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, AdService, Resume } = T.M
const settle = async () => { await flush(); await flush(); await flush() }
const g = T.newGame()
State.unlockAll = true
await g.boot()
const glue = new UiGlue(g)
const cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const notices = () => g.hud.log.filter(t => t.kind === 'notice').map(t => t.text)

async function begin(id) {
  await g.requestStart(id)
  await settle()
  if (g.popups.isOpen('brief')) cb.onBriefBegin()
  assert.ok(Contract.working() && Contract.def.id === id)
}

// ---------------------------------------------------------------- 先拆上层提示条
{
  const n0 = notices().length
  await begin('shack')
  assert.equal(notices().length, n0, '第 1 单小平房（1 层）：不提醒')
  await begin('oldhouse')
  assert.ok(g.contractFloors() >= 2)
  assert.equal(notices().at(-1), '先上顶层，往下拆', '老房子（能上楼）：开工提醒「先上顶层，往下拆」')
  const v = view()
  assert.equal(v.notice.text, '先上顶层，往下拆')
  assert.equal(v.notice.dur, 5, '提示条 5 秒')
  const n1 = notices().length
  await begin('tower')
  assert.ok(g.contractFloors() >= 2)
  assert.equal(notices().length, n1, '定向爆破单：不提醒（本来就从底下下手）')
  console.log('  先上顶层提示条：1 层不提醒、能上楼提醒 5 秒、爆破单不提醒 ✓')
}

// ---------------------------------------------------------------- 承重提示 60 秒一次 + 耗材行 + 合同条资金分项
{
  await begin('oldhouse')
  const w = g.site.main
  g.debugApi().equipForce('drill')
  let v = view()
  assert.ok(v.hud.cost && /^电锤：电费 约 \d+\/秒$/.test(v.hud.cost.text) && v.hud.cost.kind === 'power', `耗材行：${JSON.stringify(v.hud.cost)}`)
  const rnd = lcg(5)
  const tip = '底层难砸，上楼更快'
  const count = () => g.hud.log.filter(t => t.text === tip).length
  for (let k = 0; k < 6 && count() === 0; k++) hitCell(T, g, w, findFaceCell(g, w, { random: rnd, maxY: w.oy + 1.0 }), 0.6)
  assert.equal(count(), 1, '砸到承重层：提示一次')
  assert.ok(g.loadTipT > 55, '冷却 60 秒')
  for (let k = 0; k < 3; k++) hitCell(T, g, w, findFaceCell(g, w, { random: rnd, maxY: w.oy + 1.0 }), 0.6)
  assert.equal(count(), 1, '60 秒内再砸不重复提示')
  g.loadTipT = 0.01
  for (let k = 0; k < 4 && count() === 1; k++) hitCell(T, g, w, findFaceCell(g, w, { random: rnd, maxY: w.oy + 1.0 }), 0.6)
  assert.equal(count(), 2, '过了 60 秒再砸：再提示')
  v = view()
  const c = v.hud.contract
  assert.ok(c.spentPower > 0 && c.spent === c.spentPower, `合同条：电费分项 ${c.spentPower}`)
  assert.equal(typeof c.earned, 'number')
  // 试用武器：耗材全免
  State.trialTool = 'ad_plasma'
  g.debugApi().equipForce('ad_plasma')
  v = view()
  assert.equal(v.hud.cost.kind, 'free')
  assert.match(v.hud.cost.text, /全免（试用武器）$/)
  State.trialTool = null
  g.debugApi().equipForce('hammer')
  assert.equal(view().hud.cost.text, '羊角锤：不花耗材')
  console.log('  承重提示 60 秒一次、耗材行上色、合同条电费分项 ✓')
}

// ---------------------------------------------------------------- 自由拆「首页」
{
  assert.equal(view().hud.freeHome, false, '干活时不出')
  g.freeMode()
  let v = view()
  assert.equal(Contract.state, 'free')
  assert.equal(v.hud.freeHome, true, '自由拆：右上出「首页」')
  cb.onFreeHome()
  v = view()
  assert.equal(v.page, 'home', '点了回首页')
  console.log('  自由拆右上「首页」 ✓')
}

// ---------------------------------------------------------------- 激励视频：加载中提示、计时埋点、切后台延后存档
{
  await begin('bungalow')
  T.events.length = 0
  const p = AdService.show('free_upkeep', { contract: 'bungalow' })
  assert.equal(g.hud.log.at(-1).text, '视频加载中…', '点了马上提示「视频加载中…」')
  assert.ok(AdService.isBusy())
  // 视频放着时切后台：不当场存，等视频结束下一帧补存
  Resume.clear()
  g.onHide()
  assert.equal(g.saveAfterAd, true)
  assert.equal(Resume.read()[0], null, '看视频时切走不当场存中途存档')
  const r = await p
  assert.equal(r.ok, true)
  T.run(g, 1 / 60)
  assert.equal(g.saveAfterAd, false)
  assert.equal(Resume.read()[0]?.contract, 'bungalow', '视频结束下一帧补存')
  const tm = T.events.find(([e]) => e === 'ad_timing')
  assert.ok(tm && tm[1].placement === 'free_upkeep' && tm[1].result === 'success' && tm[1].total_ms >= 0, `ad_timing：${JSON.stringify(tm)}`)
  // 页面要关了（force）照样马上存
  Resume.clear()
  const p2 = AdService.show('overtime', { contract: 'bungalow' })
  g.onHide(true)
  assert.equal(Resume.read()[0]?.contract, 'bungalow', '页面要关：看视频也马上存')
  await p2
  console.log('  视频加载中提示、ad_timing、看视频切后台延后存档 / 关页面马上存 ✓')
}

// ---------------------------------------------------------------- 局内提示都不超过 10 个字
{
  const long = g.hud.longTips.slice()
  assert.deepEqual(long, [], `整局下来局内提示都 ≤ 10 字：${long.join(' / ')}`)
  console.log(`  局内提示 ${g.hud.log.length} 条，没有超过 10 个字的 ✓`)
}
console.log('game-sync127：先拆上层 / 承重提示 / 耗材行 / 资金分项 / 自由拆首页 / 视频加载中 / ad_timing / 延后存档 / 提示字数 全部通过')
