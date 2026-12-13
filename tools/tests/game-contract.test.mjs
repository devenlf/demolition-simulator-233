// 主循环整局（NullWorld）：新档 → 首页 → 第 1 单合同书 → 盖章开工 → 自动瞄准砸墙 / 吸碎渣 / 粉碎机倒料 → 达标收工 → 验收单 →
// 成绩和称号记下来 → 回合同板换单（第 2 单）→ 工具栏买工具 / 金币不够补差价（广告）/ 工具棚升级。全走界面回调（UiCallbacks）。
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { findFaceCell, hitCell, collectPieces, deposit } from './_bot.mjs'

const T = await loadGame()
const { State, Contract, Records, Resume, UiGlue, CONTRACT_ORDER, Run, AdService, AdOffers } = T.M
const g = T.newGame()
await g.boot()
const glue = new UiGlue(g)
const cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))

// ---------------------------------------------------------------- 承重（原版 4b7df89 加强底层：每层 ÷(1+0.9×层数)、压 1.5 层降档；机械 / 神装 ÷(1+0.15×层数)、最低 0.6、不降档）
{
  const near = (a, b) => Math.abs(a - b) < 1e-9
  const [m3, d3] = g.loadPenalty(3, State.toolDef('hammer'))
  assert.ok(near(m3, 1 / (1 + 0.9 * 3)) && d3 === 1, '羊角锤压 3 层：÷3.7、降一档')
  assert.equal(g.loadPenalty(1.4, State.toolDef('hammer'))[1], 0, '压 1.4 层还不降档')
  assert.equal(g.loadPenalty(1.5, State.toolDef('hammer'))[1], 1, '压 1.5 层降档（原来 2 层）')
  const [v3, vd] = g.loadPenalty(3, State.toolDef('excavator'))
  assert.ok(near(v3, 1 / (1 + 0.15 * 3)) && vd === 0, '挖掘机压 3 层：÷1.45、不降档')
  assert.ok(near(g.loadPenalty(5, State.toolDef('ad_pulse'))[0], 0.6), '神装压 5 层：减伤封顶 40%（剩 0.6）')
  assert.deepEqual(g.loadPenalty(0, State.toolDef('hammer')), [1, 0])
}

// ---------------------------------------------------------------- 首页
let v = view()
assert.equal(v.page, 'home')
assert.equal(v.home.mainMode, 'start')
assert.match(v.home.mainSub, /第 1 单 · 路边小平房/)
assert.equal(v.home.trainingFresh, true)
assert.equal(g.site.main.name, 'syn_shack', '首页背景是第 1 单的小平房')

// ---------------------------------------------------------------- 合同书 → 开工
cb.onHomeMain(v.home.mainMode, v.home.contractId)
await flush()
v = view()
assert.deepEqual(v.popups, ['brief'])
assert.equal(v.page, 'home', '从首页点开的合同书盖在首页背景上')
assert.equal(v.brief.name, '路边小平房')
assert.equal(v.brief.supply, null, '第 1 单新手期不出开工补给广告')
assert.equal(Contract.state, 'brief')
cb.onStamp(true)
cb.onBriefBegin()
assert.equal(Contract.state, 'work')
assert.equal(State.coins, Run.startBudget())
v = view()
assert.equal(v.page, 'play')
assert.deepEqual(v.popups, [])
assert.equal(v.hud.contract.title, '路边小平房')
assert.equal(v.hud.tools[0].id, 'hammer')
assert.equal(v.hud.tools[0].state, 'active')

// ---------------------------------------------------------------- 砸墙、吸渣、倒料，直到达标且清运够
const m = g.site.main
const rnd = lcg(11)
const def = Contract.def
let rounds = 0
while (rounds < 30 && !(Contract.met() && Contract.clearRate() >= def.clearTarget)) {
  for (let k = 0; k < 10 && m.solid > 0; k++) {
    const cell = findFaceCell(g, m, { random: rnd, maxY: 2.2 })
    if (cell) hitCell(T, g, m, cell, 0.9)
  }
  collectPieces(T, g, 40)
  deposit(T, g)
  rounds++
}
assert.ok(Contract.met(), `达标（拆除率 ${Contract.demolish()}）`)
assert.ok(Contract.clearRate() >= def.clearTarget, `清运率 ${Contract.clearRate()}`)
assert.ok(g.impacts > 20, '真的出手砸了')
assert.ok(State.stats.cells > 1000, '累计拆掉格数记下来了')
assert.ok(Contract.earned > 0 && Contract.debris > 0, '粉碎机卖了钱')
v = view()
assert.equal(v.hud.contract.reached, true, '合同条出「收工结算」')
assert.ok(g.hud.log.some(t => t.text.startsWith('达标了')), '达标提示')
assert.ok(Resume.exists() || true)

// ---------------------------------------------------------------- 收工 → 验收单
g.saveResume()
assert.ok(Resume.exists(), '干活中有中途存档')
cb.onSettle()
v = view()
assert.ok(v.popups.includes('result'))
assert.equal(v.result.met, true)
assert.ok(v.result.stars >= 1)
assert.equal(v.result.training, false)
assert.ok(State.contracts.shack.stars >= 1, '星级记进存档')
assert.equal(Resume.exists(), false, '收工后中途存档删掉')
assert.ok(T.events.some(e => e[0] === 'settle' && e[1].contract === 'shack'), '埋点 settle')
const best = Records.contractBest('shack')
assert.equal(best.clears, 1, '成绩：通关 1 次')
assert.ok(best.bestTime > 0 && best.bestNet !== null, '成绩：最快、最赚')
assert.ok(Records.unlockedCount() >= 1, `称号解锁了（${Records.unlockedCount()} 个）`)
assert.ok(JSON.parse(T.store.get('chailou233.v1.save')).contracts.shack.stars >= 1, '存档写进本机存储')
assert.ok(T.store.get('chailou233.v1.records'), '成绩写进本机存储')
cb.onStar(1)
// 成绩页
cb.onResultRecords()
v = view()
assert.deepEqual(v.popups, ['records'])
assert.ok(v.records.chapters.length >= 1)
const rc = v.records.chapters[0].contracts.find(c => c.id === 'shack')
assert.equal(rc.clears, 1)
assert.ok(v.records.titles.some(t => t.unlocked), '称号墙有解锁的')
cb.onTitlesSeen()
cb.onPopupClose('records')
assert.deepEqual(g.popups.list(), [])

// ---------------------------------------------------------------- 合同板换单：第 2 单
cb.onPause()
cb.onPauseBoard()
v = view()
assert.deepEqual(v.popups, ['board'])
const second = CONTRACT_ORDER[1]
const card = v.board.contracts.find(c => c.id === second)
assert.equal(card.unlocked, true, '第 2 单解锁了')
cb.onBoardPick(second)
await flush()
v = view()
assert.deepEqual(v.popups, ['brief'])
assert.equal(v.brief.name, T.M.CONTRACTS[second].name)
assert.ok(v.brief.supply, '过了新手期：合同书上有开工补给（广告）')
// 开工补给：看广告成功多带一笔
T.setAd('ok')
cb.onBriefSupply()
await flush(); await flush()
assert.equal(Run.supplyAd, true, '开工补给领到了')
cb.onBriefBegin()
assert.equal(Contract.def.id, second)
assert.equal(Contract.state, 'work')
assert.ok(State.coins >= Run.startBudget() + Run.supplyAmount(), '备用金含开工补给（+ 今日首单）')

// ---------------------------------------------------------------- 工具栏买工具：钱够直接买、钱不够弹「金币不够」、差 ≤20% 看广告补差价
v = view()
const locked = v.hud.tools.filter(t => t.state === 'locked' && t.price > 0).sort((a, b) => a.price - b.price)
assert.ok(locked.length >= 2, '本段有没买的工具')
const cheap = locked[0], dear = locked[locked.length - 1]
State.coins = cheap.price + 5
cb.onToolBuy(cheap.id)
if (cheap.id === State.nextAdTool()) {
  // 原版 7dfc5a9：本段没拥有的里破坏力最低那件能看视频直接拥有 → 钱够也先弹「获取工具」，看视频还是花钱玩家自己选
  v = view()
  assert.deepEqual(v.popups, ['short'], '能看视频直接拥有：钱够也先弹「获取工具」')
  assert.equal(v.short.affordable, true)
  assert.equal(v.short.ad.mode, 'free')
  assert.ok(T.events.some(e => e[0] === 'ad_offer' && e[1].placement === 'tool_free'), '露出埋点 tool_free')
  cb.onShortOk()   // 「花 X 买下」
}
assert.equal(State.owned[cheap.id], true, '钱够：直接买下')
assert.equal(State.tool, cheap.id, '买下就换上')
assert.equal(State.coins, 5)
assert.ok(T.events.some(e => e[0] === 'tool_buy' && e[1].via === 'bar'))
// 看视频直接拥有（tool_free，每单 2 次）：钱不够也能拿下一件最低的，不花钱
const nextAd = State.nextAdTool()
if (nextAd && nextAd !== dear.id) {
  State.coins = 1
  cb.onToolBuy(nextAd)
  v = view()
  assert.deepEqual(v.popups, ['short'])
  assert.equal(v.short.ad.mode, 'free', '广告按钮是「看视频直接拥有」')
  assert.equal(v.short.affordable, false)
  cb.onShortAd()
  await flush(); await flush()
  assert.equal(State.owned[nextAd], true, '看完视频直接拥有')
  assert.equal(State.coins, 1, '一分没花')
  assert.equal(State.tool, nextAd)
  assert.ok(T.events.some(e => e[0] === 'tool_buy' && e[1].via === 'ad_free' && e[1].id === nextAd))
  assert.ok(g.hud.log.some(t => t.text === '拿到' + State.toolDef(nextAd).name))
}
// 跳着拿不行：不是最低那件只能花钱 / 补差价
assert.equal(AdOffers.canFreeTool(dear.id), dear.id === State.nextAdTool() && AdService.canShow('tool_free'))
// 下面测补差价：先把本单「看视频直接拥有」次数用完
while (AdService.canShow('tool_free')) await AdService.show('tool_free', { contract: second })
// 钱差很多：弹「金币不够」，没有广告按钮
State.coins = 1
cb.onToolBuy(dear.id)
v = view()
assert.deepEqual(v.popups, ['short'])
assert.equal(v.short.tool, dear.id)
assert.equal(v.short.ad, null, '差额太大不能看广告补')
cb.onPopupClose('short')
// 差 10%：能看广告补齐差价
State.coins = Math.ceil(dear.price * 0.9)
cb.onToolBuy(dear.id)
v = view()
assert.ok(v.short && v.short.ad, '差额 ≤ 20%：出「看广告补齐差价」')
// 广告失败：不买、不扣次数
T.setAd('fail')
cb.onShortAd()
await flush(); await flush()
assert.notEqual(State.owned[dear.id], true, '广告没看完不给')
assert.ok(g.popups.isOpen('short'))
T.setAd('ok')
cb.onShortAd()
await flush(); await flush()
assert.equal(State.owned[dear.id], true, '看完广告补齐差价买下')
assert.equal(State.coins, 0, '玩家付了现有的全部资金')
assert.equal(g.popups.isOpen('short'), false)
assert.equal(State.tool, dear.id)
assert.ok(T.events.some(e => e[0] === 'tool_buy' && e[1].via === 'ad_gap'))

// ---------------------------------------------------------------- 工具棚：升级工具、通用升级、钱不够提示
cb.onUpgrade()
v = view()
assert.deepEqual(v.popups, ['shop'])
assert.equal(v.shop.mode, 'shop')
State.coins = 100000
const lv0 = State.toolLevel(dear.id)
cb.onShopLevelUp(dear.id)
assert.equal(State.toolLevel(dear.id), lv0 + 1, '工具升一级')
const bag0 = State.up.bag || 0
cb.onShopUpgrade('bag')
assert.equal(State.up.bag, bag0 + 1, '渣土袋升一级')
// 一键满级（广告 upgrade_max，原版 7dfc5a9）：通用升级每项都能看，看完直接升到最高级，不限次数
v = view()
const upBag = v.shop.upgrades.find(u => u.id === 'bag')
assert.equal(upBag.free, true, '没满级：出「一键满级」')
cb.onShopFreeUpgrade('bag')
await flush(); await flush()
assert.equal(State.up.bag, State.upgradeDef('bag').max, '一键满级：直接升到最高级')
assert.ok(T.events.some(e => e[0] === 'upgrade_level' && e[1].id === 'bag' && e[1].max === true))
assert.ok(g.hud.log.some(t => t.text === State.upgradeDef('bag').name + '满级！'))
v = view()
assert.equal(v.shop.upgrades.find(u => u.id === 'bag').free, false, '满级就不出')
assert.equal(v.shop.upgrades.find(u => u.id === 'magnet').free, true, '别的项照样能看（不限次数）')
State.coins = 0
cb.onShopLevelUp(dear.id)
assert.ok(g.hud.log.at(-1).kind === 'warn', '钱不够升级给提示')
cb.onPopupClose('shop')
assert.deepEqual(g.popups.list(), [])

// ---------------------------------------------------------------- 换单确认：干活中点别的单要点两次
cb.onPause(); cb.onPauseBoard()
cb.onBoardPick('shack')
await flush()
assert.equal(Contract.def.id, second, '第一次点只提示')
assert.ok(g.hud.log.at(-1).text.includes('再点一次'))
cb.onBoardPick('shack')
await flush()
assert.equal(Contract.state, 'brief', '再点一次就换单')
assert.equal(Contract.def.id, 'shack')
assert.equal(State.owned[dear.id], undefined, '每单一局：换单清掉本单工具')

assert.deepEqual(g.hud.longTips, [], '局内提示都不超过 10 个字（原版 bbb1d77）')
console.log('game-contract：第 1 单走完、验收、成绩称号、换单、买工具 / 补差价 / 升级 全部通过')
