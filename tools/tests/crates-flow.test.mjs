// 开箱的状态机（照原版 Crates.lua 的流程）：开箱发奖 → 气泡 → 捡起生效；铁皮工具箱 / 保险柜的「看视频加倍」卡片（20 秒）；
// 金色箱：亲手砸开弹领取窗、摔开变武器气泡、5 分钟过期、放弃、无填充改发替代奖励、看完拿到本单试用；保底计数（开工才落账）；
// 233 版免广告卡：金色箱和加倍直接领；中途存档（开过的箱子、气泡、待领武器、试用计时）往返。
// 原版 0d4b045「待领」：加倍卡片 20 秒不点 / 点「不用」/ 被新的顶掉 → 留进右上待领 5 分钟（条数不超过本单剩余次数），
// 只有金色箱一条点了直接开领取窗，否则列表；列表里各自看视频领 / 放弃 / 过期；存档带着走。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/game/crates', 'assets/scripts/game/ads', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/buffs', 'assets/scripts/game/hooks', 'assets/scripts/game/records', 'assets/scripts/game/flow', 'assets/scripts/game/config-fn'])
const { Crates, AdService, State, Run, Contract, Buffs, Records, Flow, setHooks, CONTRACTS } = M

const events = []
const toasts = []
setHooks({ logEvent: (e, p) => events.push([e, p]), toast: t => toasts.push(t) })
const ui = { offer: null, boost: null, pending: null, pendList: null, bubbles: new Set(), label: null }
Object.assign(Crates.ui, {
  spawn: () => true,
  showOffer: info => { ui.offer = info },
  hideOffer: () => { ui.offer = null },
  isOfferOpen: () => ui.offer !== null,
  setPending: p => { ui.pending = p },
  showPendList: l => { ui.pendList = l },
  updatePendList: l => { ui.pendList = l },
  hidePendList: () => { ui.pendList = null },
  isPendListOpen: () => ui.pendList !== null,
  showBoost: b => { ui.boost = b },
  spawnBubble: b => ui.bubbles.add(b),
  removeBubble: b => ui.bubbles.delete(b),
  setBubbleLabel: (pos, text) => { ui.label = pos ? text : null },
})
const box = (x = 0, z = 0) => ({ minx: x - 0.3, maxx: x + 0.3, miny: 0, minz: z - 0.3, maxz: z + 0.3 })
let card = false
AdService.adFree = () => card
let adResult = { ok: true }
let adCalls = 0
AdService.provider = async () => { adCalls++; return adResult }
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } } // 过了新手期
State.ads = { day: AdService.todayKey(), counts: {} }

function startSite(id) {
  Crates._resetForTest()
  AdService.resetContract()
  Flow.prepareContract(id)
  Contract.setup(id, null, null)
  Crates.beginContract(CONTRACTS[id], { slots: [], cash: true })
  Flow.beginContract()
}
// 固定掷骰
const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
let k = 0
Crates.rand = () => seq[k++ % seq.length]

// ---------------------------------------------------------------- 工具箱：道具气泡 + 加倍（时长 ×3）
startSite('lv30')
const tb = Crates.spawnAt('toolbox', 1, 2)
k = 0
Crates.open(tb, true, box(1, 2))
assert.equal(Crates.bubbles().length, 1)
const bub = Crates.bubbles()[0]
assert.ok(ui.boost && ui.boost.button.includes('时长×3'))
assert.equal(Crates.opened()[tb.key], true)
assert.equal(State.stats.crates >= 1, true)
assert.equal(await Crates.watchBoost(), true)
assert.equal(adCalls, 1)
assert.equal(bub.seconds, (Buffs.def(bub.buff).base) * 3)
assert.equal(bub.ad, true)
assert.equal(ui.boost, null)
// 走过去捡起来
Crates.update(0.016, false, { player: { x: 1, y: 0, z: 2 }, eye: { x: 1, y: 1.6, z: 2 }, dir: { x: 0, y: 0, z: 1 } })
assert.equal(Crates.bubbles().length, 0)
assert.equal(Buffs.active(bub.buff) || Buffs.def(bub.buff).instant, true)
assert.equal(Crates.pickCount, 1)

// 保险柜：金币进本单资金，加倍再拿一份（免广告卡直接加倍，不放视频）
card = true
const coins0 = State.coins
const sf = Crates.spawnAt('safe', 3, 3)
k = 0
Crates.open(sf, true, box(3, 3))
const got = State.coins - coins0
assert.ok(got > 0)
assert.equal(ui.boost.free, true, '有卡：卡片标免费')
adCalls = 0
assert.equal(Crates.onInteractKey(), true, 'E 键 = 加倍')
await new Promise(r => setTimeout(r, 0))
assert.equal(adCalls, 0)
assert.equal(State.coins - coins0, got * 2)
assert.equal(events.filter(e => e[0] === 'crate_reward').pop()[1].via, 'ad_free')
card = false
// 加倍卡片 20 秒没点就收起，留进右上「待领」（本单加倍还剩 1 次，最多留 1 条）
const tb2 = Crates.spawnAt('toolbox', 0, 0)
Crates.open(tb2, false, box())
assert.ok(ui.boost)
Crates.update(5, true) // 弹窗时不倒计时
assert.ok(ui.boost)
Crates.update(20.1, false)
assert.equal(ui.boost, null)
assert.equal(Crates.pending().length, 1, '20 秒没点：留进待领')
assert.ok(toasts.includes('已存入右上待领'))
Crates.update(0.01, false) // 原版每帧先刷「待领」按钮、后走卡片倒计时：留进去的下一帧才上按钮
assert.equal(ui.pending.length, 1)
assert.equal(ui.pending[0].name, '开箱加倍')
assert.equal(Math.round(ui.pending[0].remain), 300)

// ---------------------------------------------------------------- 金色箱
// 亲手砸开 → 领取窗 → 看完 → 本单试用
const gold = Crates.spawnAt('gold', 5, 5)
gold.tool = 'ad_rocket'
Crates.open(gold, true, box(5, 5))
assert.ok(ui.offer)
assert.equal(ui.offer.tool, 'ad_rocket')
assert.equal(ui.offer.free, undefined)
adResult = { ok: false, reason: 'closed' }
assert.equal(await Crates.watchWeapon(), false)
assert.ok(Crates.offer(), '没看完：5 分钟内还能再领')
Crates.laterOffer()
Crates.update(1, false)
assert.equal(ui.pending.length, 2, '右上角留倒计时，还有一条没看的加倍')
assert.ok(ui.pending[0].remain <= ui.pending[1].remain, '最快过期的排前面')
const ge = ui.pending.find(e => e.key === 'gold')
assert.equal(ge.id, 'ad_rocket')
assert.equal(ge.title, '金色军火箱：' + State.toolDef('ad_rocket').name)
adResult = { ok: true }
assert.equal(await Crates.watchWeapon(), true)
assert.equal(State.trialTool, 'ad_rocket')
assert.equal(State.hasTool('ad_rocket'), true)
assert.equal(Records.data.tools.ad_rocket, true)
Crates.update(0.01, false)
assert.deepEqual(ui.pending.map(e => e.key), ['b' + Crates.pending()[0].seq], '金色箱领了，只剩加倍')
Crates.noteTrialCells(40)
Crates.update(2, false)
Crates.update(3, true) // 弹窗时不计时
assert.equal(Math.round(Crates.trialInfo().t * 100) / 100, 2.01) // 上面多走了一帧 0.01 秒
Flow.reclaimTrial()
assert.equal(State.trialTool, null)
const tu = events.filter(e => e[0] === 'trial_use').pop()[1]
assert.deepEqual([tu.tool, tu.seconds, tu.cells], ['ad_rocket', 2, 40])

// 无填充：改发替代奖励（力量增幅 60 秒 + 价款 3%）
startSite('lv31')
Buffs.clear()
const g2 = Crates.spawnAt('gold', 0, 0)
g2.tool = 'ball'
Crates.open(g2, true, box())
adResult = { ok: false, reason: 'code_1004' }
const c0 = State.coins
assert.equal(await Crates.watchWeapon(), false)
assert.equal(Crates.offer(), null)
assert.equal(Buffs.remain('power'), 60)
assert.equal(State.coins - c0, Math.floor(CONTRACTS.lv31.pay * 0.03 + 0.5))
// 楼塌了摔开：变成武器气泡，捡起来才弹窗；5 分钟过期；免广告卡直接领
card = true
startSite('lv33')
const g3 = Crates.spawnAt('gold', 0, 0)
g3.tool = 'longarm'
Crates.ui.ground = () => -3
Crates.open(g3, false, box())
assert.equal(ui.offer, null)
const wb = Crates.bubbles()[0]
assert.equal(wb.kind, 'weapon')
assert.equal(wb.y, -3 + 0.95)
assert.ok(Crates.bubbleText(wb).includes('免广告卡'))
Crates.pickBubble(wb)
assert.equal(ui.offer.free, 'ad_free')
assert.equal(ui.offer.watchText, '免费领取（免广告卡）')
Crates.update(299, false)
assert.ok(Crates.offer())
Crates.update(1.5, false)
assert.equal(Crates.offer(), null, '5 分钟过期')
assert.ok(events.some(e => e[0] === 'crate_reward' && e[1].reward === 'expired:longarm'))
// 放弃
const g4 = Crates.spawnAt('gold', 0, 0)
g4.tool = 'longarm'
AdService.resetContract()
Crates.open(g4, true, box())
Crates.declineOffer()
assert.equal(Crates.offer(), null)
assert.equal(State.trialTool, null)
card = false
delete Crates.ui.ground

// ---------------------------------------------------------------- 金色箱保底：开工才落账，读档接着干不重复
State.crates.miss = 1
Crates._resetForTest()
Crates.rand = () => 0.99 // 不出
Run.reset(CONTRACTS.lv40)
Crates.beginContract(CONTRACTS.lv40, { slots: [], cash: true })
assert.equal(Crates.plan().rolled, true)
assert.equal(Crates.plan().goldProb, 0.85)
assert.equal(State.crates.miss, 1, '没盖章不算')
Crates.onBegin()
Crates.onBegin()
assert.equal(State.crates.miss, 2)
Crates._resetForTest()
Crates.rand = () => 0.5 // 出
Run.reset(CONTRACTS.lv41)
Crates.beginContract(CONTRACTS.lv41, { slots: [{ id: 1, def: { main: true }, origin: { y: 0 }, cells: 9000 }], cash: true })
assert.ok(Crates.plan().gold)
assert.equal(Crates.plan().goldB, 's1')
Crates.onBegin()
assert.equal(State.crates.miss, 0)

// ---------------------------------------------------------------- 中途存档往返
Crates._resetForTest()
Contract.setup('lv42', null, null)
Contract.begin()
Run.reset(CONTRACTS.lv42)
Crates.beginContract(CONTRACTS.lv42, { slots: [{ id: 3, def: {}, origin: { y: 0 }, cells: 20000 }], cash: true })
const a1 = Crates.spawnAt('wood', 1, 1)
k = 5
Crates.open(a1, true, box(1, 1))
Crates.spawnBubble('buff', 2, 1, 2, { buff: 'magnet', seconds: 30, ad: true })
const g5 = Crates.spawnAt('gold', 9, 9)
g5.tool = 'ball'
Crates.open(g5, true, box(9, 9))
Crates.update(10, false)
State.setTrialTool('ad_pulse')
Crates.update(4, false)
const snap = JSON.parse(JSON.stringify(Crates.snapshot()))
assert.equal(snap.contract, 'lv42')
assert.equal(snap.offer.tool, 'ball')
assert.equal(snap.trial.tool, 'ad_pulse')
assert.ok(snap.opened.includes(a1.key))
const nBub = snap.bubbles.length
Crates._resetForTest()
Crates.beginContract(CONTRACTS.lv42, { resuming: true, saved: snap, slots: [{ id: 3, def: {}, origin: { y: 0 }, cells: 20000 }], cash: false })
assert.equal(Crates.plan().cash, true, '现金资格跟存档走')
assert.equal(Crates.bubbles().length, nBub)
assert.equal(Crates.offer().tool, 'ball')
assert.equal(Math.round(Crates.offer().remain), 286)
assert.equal(Crates.opened()[a1.key], true)
assert.deepEqual(JSON.parse(JSON.stringify(Crates.snapshot())), snap)
// 别的单的存档不认
Crates.beginContract(CONTRACTS.lv43, { resuming: true, saved: snap, slots: [], cash: true })
assert.equal(Crates.offer(), null)
// 收摊：合同不在干了
Contract.state = 'done'
Crates.update(0.1, false)
assert.equal(Crates.plan(), null)

// ---------------------------------------------------------------- 待领（原版 0d4b045）
{
  startSite('lv34')
  card = false
  adResult = { ok: true }
  toasts.length = 0
  ui.pendList = null
  // 「不用」：不作废，留进待领
  const t1 = Crates.spawnAt('toolbox', 0, 0)
  k = 0
  Crates.open(t1, true, box())
  assert.ok(ui.boost)
  Crates.dismissBoost()
  assert.equal(ui.boost, null)
  assert.equal(Crates.pending().length, 1, '点了不用：留进待领')
  // 又开出一个：旧卡片顶掉也留进待领；第三个
  const s1 = Crates.spawnAt('safe', 1, 1)
  k = 0
  Crates.open(s1, true, box(1, 1))
  const t2 = Crates.spawnAt('toolbox', 2, 2)
  k = 0
  Crates.open(t2, true, box(2, 2))
  assert.equal(Crates.pending().length, 2, '新卡片顶掉的旧卡片也留进待领')
  assert.equal(toasts.filter(t => t === '已存入右上待领').length, 1, '提示只说一次')
  // 本单 3 次：第三张卡片再不点，最多留 3 条
  Crates.update(20.1, false)
  assert.equal(Crates.pending().length, 3)
  // 点右上「待领」：不止金色箱 → 列表
  Crates.openPending()
  assert.ok(ui.pendList && ui.pendList.length === 3, '列表弹窗')
  // 各自计时：过 100 秒（弹窗时不走，先关掉）
  ui.pendList = null
  Crates.update(100, false)
  assert.ok(Crates.pending().every(e => Math.round(e.remain) <= 200))
  // 列表里看视频领第一条（保险柜金币 ×2 补领）
  const coinE = Crates.pending().find(e => e.kind === 'coins')
  const c0 = State.coins
  assert.equal(await Crates.watchPending('b' + coinE.seq), true)
  assert.equal(State.coins - c0, coinE.coins, '补领金币 ×2')
  assert.ok(events.some(e => e[0] === 'crate_reward' && e[1].reward === 'late_boost_coins:' + coinE.coins))
  assert.equal(Crates.pending().length, 2)
  // 放弃一条
  const drop = Crates.pending()[0]
  Crates.dropPending('b' + drop.seq)
  assert.equal(Crates.pending().length, 1)
  assert.ok(events.some(e => e[0] === 'crate_reward' && e[1].reward === 'boost_declined'))
  // 没看完：不扣次数、待领还在
  adResult = { ok: false, reason: 'closed' }
  const last = Crates.pending()[0]
  assert.equal(await Crates.watchPending('b' + last.seq), false)
  assert.equal(Crates.pending().length, 1)
  adResult = { ok: true }
  // 存档带着走（读档后 bubble 没了，补领改成同款道具再加原时长 ×2）
  const snap2 = JSON.parse(JSON.stringify(Crates.snapshot()))
  assert.equal(snap2.boosts.length, 1)
  Crates._resetForTest()
  ui.pending = null   // 「杀进程」：界面也是新的
  Crates.beginContract(CONTRACTS.lv34, { resuming: true, saved: snap2, slots: [], cash: true })
  assert.equal(Crates.pending().length, 1)
  assert.equal(Crates.pending()[0].bubble, null)
  Crates.update(0.01, false)
  assert.equal(ui.pending.length, 1, '读档后待领按钮回来')
  // 5 分钟到点作废
  Crates.update(400, false)
  assert.equal(Crates.pending().length, 0)
  assert.ok(toasts.includes('开箱加倍过期了'))
  assert.ok(events.some(e => e[0] === 'crate_reward' && e[1].reward === 'boost_expired'))
  assert.equal(ui.pending, null, '都没了：按钮收起')
  // 次数用完：看完一条后多出来的作废
  startSite('lv35')
  toasts.length = 0
  for (let i = 0; i < 3; i++) {
    const t = Crates.spawnAt('toolbox', i, 0)
    k = 0
    Crates.open(t, true, box(i, 0))
    Crates.dismissBoost()
  }
  assert.equal(Crates.pending().length, 3)
  AdService.resetContract()
  for (let i = 0; i < 2; i++) await AdService.show('crate_boost', { contract: 'lv35' })   // 别处已经用掉 2 次
  const first = Crates.pending()[0]
  assert.equal(await Crates.watchPending('b' + first.seq), true)
  assert.equal(Crates.pending().length, 0, '本单次数用完：其余待领作废')
  assert.ok(toasts.includes('加倍次数用完了'))
  // 只有金色箱一条：点「待领」直接开领取弹窗；免广告卡：条目标直接领
  startSite('lv36')
  card = true
  const g6 = Crates.spawnAt('gold', 0, 0)
  g6.tool = 'ball'
  Crates.open(g6, true, box())
  Crates.laterOffer()
  Crates.update(0.1, false)
  assert.equal(ui.pending.length, 1)
  assert.equal(ui.pending[0].free, true, '有卡：直接领')
  ui.pendList = null
  Crates.openPending()
  assert.equal(ui.pendList, null)
  assert.ok(ui.offer, '只有金色箱：直接开领取弹窗')
  Crates.update(0.01, true)
  assert.equal(ui.pending, null, '领取窗开着时按钮收起')
  card = false
  ui.offer = null
}

// 准星提示（原版 bbb1d77：≤10 字）
const tool = id => State.toolDef(id)
assert.deepEqual(Crates.aimText('safe', tool('crowbar')), ['撬棍慢慢撬', false])
assert.deepEqual(Crates.aimText('safe', tool('hammer')), ['要电锤才砸得开', true])
assert.deepEqual(Crates.aimText('gold', tool('hammer')), ['砸开领神装试用', false])
assert.deepEqual(Crates.aimText('wood', tool('hammer')), ['木箱·砸开', false])
assert.equal(Crates.hardText('toolbox'), '要大锤才砸得开')
setHooks({ logEvent: () => {}, toast: () => {} })
console.log('crates-flow ok：开箱发奖 / 气泡 / 加倍 / 待领（不用·顶掉·20 秒没点留进待领、列表各自领 / 放弃 / 过期、次数用完作废、存档）/ 金色箱领取·过期·放弃·替代奖励 / 保底计数 / 免广告卡直接领 / 中途存档往返')
