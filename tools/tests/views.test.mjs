// 视图构建器（assets/scripts/main/views.ts）和玩家偏好（main/prefs.ts）：
//   新档首页 = 「开始拆楼 · 第 1 单 · …」；接第 2 单的合同书字段；首页「继续施工」；工具栏顺序（原版 4b7df89 起按破坏力从低到高，炸药在武器后、吸渣机最右）；
//   收工后验收单字段；成绩页字段和 records.ts 对得上；工具棚 / 图鉴；合同板；训练任务卡的指向；触控面板布局存取；Prefs 存取往返。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/main/views', 'assets/scripts/main/prefs', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/flow', 'assets/scripts/game/records', 'assets/scripts/game/ads',
  'assets/scripts/game/config-fn', 'assets/scripts/game/training', 'assets/scripts/game/hooks'])
const {
  State, Run, Contract, Flow, Records, AdService, AdOffers, Training, CONTRACTS, CONTRACT_ORDER, CFG, TITLE_DEFS, TITLE_CATEGORIES, UPGRADES,
  sortByPower, TOOL_POWER_RANK,
  Prefs, PREFS_KEY, applySetting, vibrate, formatNum,
  homeView, briefView, resultView, toolbarIds, toolbarView, upgradeDot, recordsView, shopView, shopOpenDefaults, shopFocusDone, boardView,
  pauseView, settingsView, achieveView, overtimeView, trainingView, uiTarget, padLayoutFromState, padLayoutToState, contractBarView,
  contractSpecial, hudHint, recommendText, contractIndex, formatDuration, GAME_VERSION,
} = M

const ORDER = CONTRACT_ORDER
/** 从左到右破坏力不降（≈ run_test：Config.ToolPowerRank，不认识的当 99） */
function powerSorted(ids) {
  let last = 0
  for (const id of ids) {
    const r = TOOL_POWER_RANK[id] ?? 99
    if (r < last) return false
    last = r
  }
  return true
}
// Config.SortByPower：吸渣机最右、炸药在武器后面、不认识的排在武器后吸渣机前、同名次保持原顺序
assert.deepEqual(sortByPower(['vac_basic', 'dynamite', 'ball', 'hammer', 'xx', 'yy', 'fist']), ['fist', 'hammer', 'ball', 'xx', 'yy', 'dynamite', 'vac_basic'])   // 不认识的工具按 15.5 排：原版 2bf27d7 排序表多了爬塔巨锤，炸药变 16，就排到炸药前面了（同原版）
const full = () => ({ total: 1000, gone: 950, mainTotal: 1000, mainGone: 950 })
function start(id) {
  Flow.prepareContract(id)
  Contract.setup(id, null, full)
}

// ---------------------------------------------------------------- 新档首页
State.reset()
Records.reset()
{
  const h = homeView(null)
  assert.equal(h.mainMode, 'start')
  assert.equal(h.mainSub, `第 1 单 · ${CONTRACTS[ORDER[0]].name}`)
  assert.equal(h.contractId, ORDER[0])
  assert.deepEqual([h.rank, h.totalStars, h.completed, h.trainingFresh, h.daily], [CFG.Ranks[0].name, 0, 0, true, null])
  assert.equal(h.dots.records, false)
}

// ---------------------------------------------------------------- 第 1 单验收过 → 首页「接下一单」、接第 2 单的合同书
State.contracts[ORDER[0]] = { stars: 2, best: 100, runs: 1 }
{
  const h = homeView({ title: '今日首单补给', sub: '开工多带一笔备用金' })
  assert.equal(h.mainMode, 'next')
  const d2 = CONTRACTS[ORDER[1]]
  assert.equal(h.mainSub, `#2 ${d2.name} · 价款 ${formatNum(d2.pay)}`)
  assert.equal(h.contractId, ORDER[1])
  assert.equal(h.completed, 1)
  assert.equal(h.daily.title, '今日首单补给')
}
start(ORDER[1])
{
  const def = CONTRACTS[ORDER[1]]
  const b = briefView(7, AdOffers.supplyInfo(), AdOffers.dailyNote())
  assert.equal(b.seq, 7)
  assert.equal(b.index, 2)
  assert.equal(b.chapterName, CFG.Chapters[0].name)
  assert.deepEqual([b.name, b.client, b.time, b.pay, b.target, b.clearTarget, b.timeStar, b.bonus2, b.bonus3],
    [def.name, def.client, def.time, def.pay, def.target, def.clearTarget, def.timeStar, def.bonus2, def.bonus3])
  assert.equal(b.company, '砸墙拆除工程队')
  assert.deepEqual(b.tools.map(t => t.id), sortByPower(Run.toolIds(def)), '合同书「本单工具」按破坏力排')
  assert.ok(powerSorted(b.tools.map(t => t.id)))
  const entry = Run.entry(def)
  assert.equal(b.entryName, State.toolDef(entry).name)
  assert.ok(b.tools.find(t => t.id === entry).entry)
  for (const t of b.tools) if (!t.entry) assert.equal(t.price, Run.toolPrice(t.id, def), t.id)
  assert.equal(b.startBudget, Run.startBudget(def))
  assert.equal(b.replayPay, null, '第一次接：不是再承包')
  assert.equal(b.supply, null, '没有广告通道：不出开工补给按钮')
  assert.ok(b.daily > 0 && b.daily === Run.supplyAmount(def), '过了新手期（第 1 单验收过）：今日首单补给那一行')
  assert.deepEqual([b.rank, b.totalStars], [State.rank()[0], 2])
  // 推荐工具素材和原版 RecommendText 拼出来一样
  let s = `开工带「${b.entryName}」`
  if (b.mainName) s += `；本段主力「${b.mainName}」${b.mainIsReq ? '（这单的硬骨头靠它：不用开工前买，单内卖渣攒钱买）' : '（单内卖渣攒钱买）'}`
  if (b.otherNames.length) s += '；另有 ' + b.otherNames.join('、')
  assert.equal(s + '。', recommendText(def))
  // 再承包：第 1 单以前达标过
  const b1 = briefView(1, null, 0, CONTRACTS[ORDER[0]])
  assert.equal(b1.replayPay, CFG.Econ.replayPay)
  assert.equal(b1.index, 1)
}

// ---------------------------------------------------------------- 开工 → 首页「继续施工」、工具栏、暂停菜单、合同条
Flow.beginContract()
{
  const h = homeView(null)
  assert.equal(h.mainMode, 'continue')
  assert.equal(h.mainSub, `#2 ${CONTRACTS[ORDER[1]].name} · 拆除 95%`)
  assert.equal(h.contractId, ORDER[1])

  const ids = toolbarIds()
  assert.deepEqual(ids, sortByPower(Run.toolIds().filter(id => id !== 'dynamite')), '非爆破单：没有炸药；按破坏力从低到高')
  assert.ok(powerSorted(ids) && ids[ids.length - 1].startsWith('vac'), '吸渣机最右')
  const bar = toolbarView(State.tool)
  assert.equal(bar.find(t => t.id === Run.entry()).state, 'active', '入门工具在手')
  for (const t of bar.filter(t => t.id !== Run.entry())) {
    assert.equal(t.state, 'locked')
    assert.equal(t.price, Run.toolPrice(t.id))
    assert.equal(t.canBuy, t.price > 0 && State.coins >= t.price)
  }
  State.setTrialTool('ad_rocket')
  assert.deepEqual(toolbarIds(), sortByPower([...ids, 'ad_rocket']), '试用武器临时多一格（按破坏力排在武器最右，吸渣机还在最右）')
  assert.equal(toolbarIds().filter(id => !id.startsWith('vac')).pop(), 'ad_rocket')
  const tr = toolbarView(State.tool).find(t => t.id === 'ad_rocket')
  assert.deepEqual([tr.id, tr.state, tr.trial], ['ad_rocket', 'usable', true])
  State.setTrialTool(null)
  assert.equal(upgradeDot(), State.canAffordSomething())

  const p = pauseView()
  assert.deepEqual([p.state, p.index, p.name, p.coins], ['working', 2, CONTRACTS[ORDER[1]].name, State.coins])

  const cb = contractBarView()
  assert.deepEqual([cb.title, cb.target, cb.met, cb.special], [CONTRACTS[ORDER[1]].name, CONTRACTS[ORDER[1]].target, true, ''])
  assert.equal(hudHint(), undefined)
}
// 爆破单：炸药跟在本段窗口后面
start('tower')
Flow.beginContract()
{
  const ids = toolbarIds()
  assert.equal(ids.filter(id => !id.startsWith('vac')).pop(), 'dynamite', '炸药排在本段工具后面（吸渣机固定最右）')
  assert.deepEqual(ids, sortByPower(Run.toolIds()))
  assert.equal(toolbarView(State.tool).find(t => t.id === 'dynamite').state, 'usable')
  // 原版 bbb1d77：合同条特殊条件 ≤10 字
  assert.deepEqual(contractSpecial({ blastCount: 3, maxCharges: 24 }), ['已贴3/24包', true])
  assert.deepEqual(contractSpecial({ blastCount: 3, maxCharges: 24, mobile: true }), ['已贴3/24包', true])
  assert.deepEqual(contractSpecial({ blastArmed: true, blastFuse: 2.34, blastCount: 3 }), ['起爆倒计时2.3秒', false])
  assert.equal(contractSpecial()[0], '点「炸药」贴红叉')
  assert.deepEqual(contractSpecial({ blasted: true }), ['已起爆【达成】', true])
}

// ---------------------------------------------------------------- 收工 → 验收单
start(ORDER[1])
Flow.beginContract()
Contract.timeLeft = CONTRACTS[ORDER[1]].time * 0.6
const out = Flow.settleContract('settle')
{
  const def = CONTRACTS[ORDER[1]]
  const r = out.result
  const v = resultView(r, def, 3, out.training, [{ text: '碎渣收入 ×2 +100', emph: true }])
  assert.equal(v.seq, 3)
  assert.equal(v.index, 2)
  assert.deepEqual([v.name, v.client, v.training, v.met, v.reason, v.stars], [def.name, def.client, false, true, 'settle', r.stars])
  assert.deepEqual([v.target, v.clearTarget, v.timeStar], [def.target, def.clearTarget, def.timeStar])
  assert.deepEqual([v.pay, v.bonus, v.deduct, v.debris, v.earned], [r.pay, r.bonus, r.deduct, r.debris, r.earned])
  assert.equal(v.replay, null)
  assert.equal(v.net, r.net)
  assert.equal(v.runLeft, r.runLeft)
  assert.deepEqual(v.upkeep, { spent: r.upkeep.spent, explosive: r.upkeep.explosive, fuel: r.upkeep.fuel, power: r.upkeep.power })
  assert.deepEqual(v.extraLines, [{ text: '碎渣收入 ×2 +100', emph: true }])
  assert.equal(pauseView().state, 'none', '收工后（done）暂停菜单写「还没接活」')
}

// ---------------------------------------------------------------- 成绩页 ↔ records.ts
{
  const v = recordsView(5, 9, 'records', ORDER[1])
  assert.deepEqual([v.openSeq, v.rev, v.tab, v.select], [5, 9, 'records', ORDER[1]])
  const top = Records.topContract({ stats: State.stats, contracts: State.contracts, tutorialDone: State.tutorialDone })
  assert.deepEqual(v.top, { index: top.no, id: top.id, name: top.name })
  assert.equal(v.top.index, 2)
  assert.deepEqual([v.rank, v.totalStars], [State.rank()[0], State.totalStars()])
  assert.deepEqual(v.totals, { clears: Records.totalClears(), net: State.wealth(), cells: Math.floor(State.stats.cells), days: Records.data.days.length })
  assert.equal(v.chapters.reduce((n, c) => n + c.contracts.length, 0), ORDER.length)
  assert.equal(v.chapters[0].name, CFG.Chapters[0].name)
  const c2 = v.chapters[0].contracts.find(c => c.id === ORDER[1])
  const best = Records.contractBest(ORDER[1])
  assert.deepEqual([c2.index, c2.clears, c2.bestTime, c2.bestNet, c2.lastAt, c2.stars],
    [2, best.clears, best.bestTime, best.bestNet, best.lastAt, State.contracts[ORDER[1]].stars])
  assert.equal(c2.bestTime, out.result.timeUsed)
  const c1 = v.chapters[0].contracts[0]
  assert.deepEqual([c1.clears, c1.bestTime, c1.stars], [0, null, 2], '第 1 单只有合同记录、没有成绩')
  assert.equal(v.recent.length, Records.data.recent.length)
  const r0 = v.recent[0], rr = Records.data.recent[0]
  assert.deepEqual([r0.id, r0.index, r0.name, r0.stars, r0.met, r0.time, r0.net, r0.pbTime, r0.pbNet, r0.replay, r0.reason],
    [rr.id, rr.no, rr.name, rr.stars, rr.met, rr.timeUsed, rr.net, rr.pbTime, rr.pbNet, rr.replay, rr.reason])
  assert.equal(r0.pbTime, true)
  assert.equal(v.titles.length, TITLE_DEFS.length)
  assert.deepEqual(v.titleCats, TITLE_CATEGORIES.map(c => ({ id: c.id, name: c.name })))
  const c01 = v.titles.find(t => t.id === 'C01')
  assert.deepEqual([c01.unlocked, c01.fresh, c01.rarity, c01.rarityName, c01.cat], [true, true, 'common', '普通', 'contract'])
  assert.equal(c01.at, Records.data.titles.C01.at)
  const s02 = v.titles.find(t => t.id === 'S02')
  assert.equal(s02.unlocked, false)
  assert.deepEqual(s02.progress, Records.titleProgress(TITLE_DEFS.find(d => d.id === 'S02')))
  const v03 = v.titles.find(t => t.id === 'V03')
  assert.deepEqual([v03.hidden, v03.hint], [true, TITLE_DEFS.find(d => d.id === 'V03').hint])
  assert.equal(v.equipped, null)
  assert.equal(homeView(null).dots.records, true, '有没看过的新称号：首页「成绩」红点')
  Records.equip('C01')
  Records.markSeen()
  const v2 = recordsView(6, 10, 'titles', 'nope')
  assert.deepEqual([v2.equipped, v2.tab, v2.select], ['C01', 'titles', null])
  assert.equal(v2.titles.find(t => t.id === 'C01').fresh, false)
  assert.equal(homeView(null).dots.records, false)
}

// ---------------------------------------------------------------- 工具棚 / 图鉴
start('villa')
Flow.beginContract()
{
  State.coins = 10
  const v = shopView('shop', 1, 1, shopOpenDefaults())
  assert.deepEqual(v.tools.map(t => t.id), sortByPower(Run.toolIds().filter(id => id !== 'dynamite')), '本段工具页按破坏力排')
  assert.equal(v.tab, 'tools')
  assert.equal(v.select, State.nextLockedTool().id, '默认选中本段还没买的最便宜那件')
  const e = v.tools.find(t => t.id === Run.entry())
  assert.deepEqual([e.owned, e.using, e.level, e.maxLevel, e.levelCost, e.price], [true, true, 1, Run.levelMax(), State.toolLevelCost(e.id), 0])
  for (const t of v.tools) {
    assert.equal(t.tier, State.toolTier(t.id))
    for (const n of t.stats.norm) assert.ok(n >= 0 && n <= 1, t.id)
  }
  assert.equal(v.tools.find(t => t.id === 'vac_basic').stats.suck, true)
  assert.deepEqual(v.upgrades.map(u => u.id), UPGRADES.map(u => u.id))
  assert.equal(v.upgrades[0].cost, State.upgradeNextCost(UPGRADES[0].id))
  assert.equal(v.freeUpgrade, null, '没有广告通道：没有免费升级')
  assert.equal(v.dots.tools, false)
  State.coins = 1e6
  assert.equal(shopView('shop', 1, 2).dots.tools, true)
  assert.deepEqual(shopOpenDefaults('drill'), { tab: 'tools', select: 'drill' })
  assert.equal(shopFocusDone('drill', 'drill', false), false, '还没买到')
  State.buyTool('drill')
  assert.equal(shopFocusDone('drill', 'drill', false), true, '从工具栏点进来买到了 → 关')
  assert.equal(shopFocusDone(null, 'drill', false), false)
  assert.equal(shopFocusDone('drill', 'drill', true), false, '本来就有（装备）不关')

  const c = shopView('catalog', 2, 1, {})
  assert.equal(c.segs.length, Run.windowCount())
  assert.equal(c.seg, Run.windowIndex() - 1)
  assert.equal(c.segs[0].name, '新手')
  assert.equal(c.segs[0].range, `#${Run.Tune.windows[0].from}–${Run.Tune.windows[0].to}`)
  for (let k = 1; k <= Run.windowCount(); k++) {
    assert.deepEqual(c.segs[k - 1].tools.map(t => t.id), sortByPower(Run.windowTools(k)), `图鉴第 ${k} 段按破坏力排`)
  }
  assert.equal(c.segs[0].tools.find(t => t.entry).id, Run.Tune.windows[0].entry)
}

// ---------------------------------------------------------------- 合同板、设置、成就、超时救援
{
  const b = boardView(1, 1, true)
  assert.equal(b.contracts.length, ORDER.length)
  assert.equal(b.chapters.length, 5)
  assert.equal(b.chapters[0].maxStars, b.contracts.filter(c => c.chapter === 1).length * 3)
  assert.equal(b.recommended, ORDER.find(id => State.contractUnlocked(id)[0] && !(State.contracts[id]?.stars > 0)))
  assert.equal(b.contracts[1].stars, State.contracts[ORDER[1]].stars)
  const tw = b.contracts.find(c => c.id === 'tower')
  assert.equal(tw.special, 'blast')
  assert.equal(b.dev, true)

  const s = settingsView(1, 'graphics', false, false)
  assert.deepEqual([s.page, s.fps, s.sens, s.floating, s.version, s.dev], ['graphics', 60, State.pad.sens, true, GAME_VERSION, null])
  assert.deepEqual(settingsView(1, null, true, true).dev, { unlockAll: State.unlockAll })

  const a = achieveView(3)
  assert.equal(a.list.find(x => x.id === 'first_job').done, true)

  const o = overtimeView()
  assert.deepEqual([o.target, o.total], [CONTRACTS.villa.target, AdService.PLACEMENTS.overtime.dailyCap])
}

// ---------------------------------------------------------------- 训练任务卡
assert.deepEqual(uiTarget('tool:sledge'), { tool: 'sledge' })
assert.deepEqual(['hud_upgrade', 'hud_unstuck', 'hud_settle', 'x', null].map(uiTarget), ['upgrade', 'unstuck', 'settle', null, null])
start('training')
Flow.beginTraining()
Training.goto(5)
{
  const card = Training.card()
  const t = trainingView(card)
  assert.deepEqual([t.step, t.total, t.title, t.canSkip], [5, Training.STEPS.length, card.title, true])
  assert.deepEqual(t.pointAt, { tool: 'sledge' })
}
Training.stop()

// ---------------------------------------------------------------- 触控面板布局：存档 ↔ PadLayout
State.pad.layout = {
  hit: { ax: 'r', ay: 'b', x: 200, y: 210, size: 9, alpha: 0.1 },
  stick: { ax: 'x', ay: 'b', x: 1, y: 2, size: 1, alpha: 1 },
  jump: { ax: 'l', ay: 't', x: 'a', y: 2, size: 1, alpha: 1 },
  loop: { ax: 'l', ay: 't', x: 10, y: 20 },
}
assert.deepEqual(padLayoutFromState(), {
  hit: { ax: 'r', ay: 'b', x: 200, y: 210, size: 1.6, alpha: 0.3 },
  loop: { ax: 'l', ay: 't', x: 10, y: 20, size: 1, alpha: 1 },
}, '坏的整项丢掉，大小 / 透明度夹住')
State.pad.layout = {}
assert.equal(padLayoutFromState(), null)
const lay = {
  stick: { ax: 'l', ay: 'b', x: 255, y: 250, size: 1.2, alpha: 0.8 }, hit: { ax: 'r', ay: 'b', x: 225, y: 215, size: 1, alpha: 1 },
  loop: { ax: 'r', ay: 'b', x: 172, y: 478, size: 1, alpha: 1 },
  blast: { ax: 'r', ay: 't', x: 360, y: 505, size: 0.7, alpha: 0.5 }, jump: { ax: 'r', ay: 'b', x: 455, y: 120, size: 1, alpha: 1 },
  skill: { ax: 'r', ay: 'b', x: 490, y: 350, size: 1.1, alpha: 0.9 }, // 原版 2bf27d7 加的「技能」键
}
State.dirty = false
padLayoutToState({ ...lay, swap: { ax: 'r', ay: 'b', x: 505, y: 330, size: 1, alpha: 1 } })
assert.equal(State.dirty, true)
assert.deepEqual(padLayoutFromState(), lay)
assert.deepEqual(State.toSave().pad.layout, lay, '进常规存档（原版 4b7df89 去掉了「切换」键：不再存）')
State.pad.layout = { ...lay, swap: { ax: 'r', ay: 'b', x: 505, y: 330, size: 1, alpha: 1 } }
assert.deepEqual(padLayoutFromState(), lay, '老存档里的「切换」位置读出来不用')
State.pad.layout = {}
padLayoutToState(lay)

// ---------------------------------------------------------------- Prefs 存取往返、设置项
{
  const mem = {}
  Prefs.storage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v } }
  const applied = []
  Prefs.onApply = (p, what) => applied.push([what, p.sfx, p.mute, p.quality, p.fps])
  Prefs._resetForTest()
  assert.equal(Prefs.load(), false, '还没存过')
  applySetting('sfx', 0.5)
  applySetting('mute', true)
  applySetting('quality', 'mid')
  applySetting('fps', 30)
  applySetting('quality', 'ultra') // 不认识的不改
  Prefs.setHudMini(true)
  applySetting('lightWall', false) // 拆除区光墙（原版 bf6a7dc）：关了也记进偏好
  assert.deepEqual(applied.map(a => a[0]), ['audio', 'audio', 'quality', 'fps'])
  assert.equal(Prefs.gain(), 0, '静音')
  const saved = JSON.parse(mem[PREFS_KEY])
  assert.deepEqual(saved, { sfx: 0.5, mute: true, quality: 'mid', fps: 30, vibrate: true, hudMini: true, lightWall: false })
  Prefs._resetForTest()
  assert.deepEqual(Prefs.data(), { sfx: 1, mute: false, quality: 'high', fps: null, vibrate: true, hudMini: false, lightWall: true })
  assert.equal(Prefs.load(), true)
  assert.deepEqual(Prefs.data(), saved, '存取往返')
  const sv = settingsView(2, null, true, false)
  assert.deepEqual([sv.sfx, sv.mute, sv.quality, sv.fps, sv.vibrate, sv.lightWall], [0.5, true, 'mid', 30, true, false])
  // 坏档：保留能读的、其余默认
  mem[PREFS_KEY] = JSON.stringify({ sfx: 7, quality: 'ultra', fps: 45, vibrate: false })
  Prefs._resetForTest()
  Prefs.load()
  assert.deepEqual(Prefs.data(), { sfx: 1, mute: false, quality: 'high', fps: null, vibrate: false, hudMini: false, lightWall: true },
    '老偏好文件没有 lightWall：默认开')
  mem[PREFS_KEY] = '{bad json'
  assert.equal(Prefs.load(), false)
  // 震动：开着才震，0.3 秒内只震一次；打开开关时轻震一下
  const buzz = []
  let now = 100
  Prefs.now = () => now
  Prefs.vibrateImpl = k => buzz.push(k)
  Prefs._resetForTest()
  vibrate('heavy')
  now += 0.1
  vibrate('heavy')
  now += 0.25
  vibrate()
  assert.deepEqual(buzz, ['heavy', 'medium'])
  applySetting('vibrate', false)
  now += 1
  vibrate('heavy')
  assert.equal(buzz.length, 2, '关了不震')
  applySetting('vibrate', true)
  assert.deepEqual(buzz, ['heavy', 'medium', 'light'])
  // 操作设置改 State.pad
  State.dirty = false
  applySetting('sens', 1.7)
  applySetting('stick', 'fixed')
  assert.deepEqual([State.pad.sens, State.pad.floating, State.dirty], [1.7, false, true])
  applySetting('sens', 9)
  applySetting('stick', 'float')
  assert.deepEqual([State.pad.sens, State.pad.floating], [2.5, true])
  // 没注入存储：只在内存里
  Prefs.storage = null
  assert.equal(Prefs.save(), false)
}

// ---------------------------------------------------------------- 小拼字函数
assert.equal(contractIndex('training'), 0)
assert.equal(contractIndex(ORDER[9]), 10)
assert.deepEqual([formatDuration(180), formatDuration(200)], ['3 分钟', '3 分 20 秒'])
console.log('views ok')
