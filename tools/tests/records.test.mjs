// 成绩 + 称号墙（233 版新增，替代云排行榜）：
//   称号表（编号 / 名字不重复、同一分类里图标不重复、分类和稀有度有效、docs/records-titles.md 列全、第 4 节标题的个数对得上）；
//   每个称号空档锁着、条件满足就解锁（「收藏家」类多走几遍）；
//   收工记成绩（最快 / 最赚只算达标、新纪录、最近 20 条、速度 / 精打细算 / 特殊单标记）；最高合同和原版 Ranking.TopContract / TopScore 同口径；
//   存档往返和脏数据；佩戴 / 已读；训练场不进成绩；
//   爬塔称号 T01–T13（Records.onTowerEvent 的判定边界、和合同称号互不串、收藏家计数含爬塔；Tower 发事件那一半在 tower-titles.test）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua } from './_lua.mjs'

const M = await load(['assets/scripts/game/records', 'assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/contract',
  'assets/scripts/game/run', 'assets/scripts/game/config-fn'])
const { Records, TITLE_DEFS, TITLE_CATEGORIES, RARITY_NAMES, emptyRecords, normalizeRecords, setRecordsSink, RECORDS_KEY, Flow, State, Contract,
  CONTRACT_ORDER, CONTRACTS, newStats, emptyTowerProgress, towerLoopEnd } = M

// ---------------------------------------------------------------- 称号表
for (const k of ['id', 'name']) assert.equal(new Set(TITLE_DEFS.map(t => t[k])).size, TITLE_DEFS.length, `${k} 不重复`)
// 图标：同一分类里不重复（爬塔 13 个的图标是用户 2026-12-13 定的名单，有 5 个和别的分类撞了，照名单不改）
for (const c of TITLE_CATEGORIES) {
  const icons = TITLE_DEFS.filter(t => t.cat === c.id).map(t => t.icon)
  assert.equal(new Set(icons).size, icons.length, `${c.name} 分类里图标不重复`)
}
const cats = new Set(TITLE_CATEGORIES.map(c => c.id))
for (const t of TITLE_DEFS) {
  assert.ok(cats.has(t.cat), t.id)
  assert.ok(RARITY_NAMES[t.rarity], t.id)
  assert.ok(t.desc.length > 4 && typeof t.progress === 'function', t.id)
  if (t.hidden) assert.ok(t.hint, t.id + ' 隐藏称号要有提示')
}
const doc = readFileSync('docs/records-titles.md', 'utf8')
for (const t of TITLE_DEFS) {
  assert.ok(doc.includes(`| ${t.id} |`) && doc.includes(t.name) && doc.includes(t.desc), `文档里要有 ${t.id} ${t.name}`)
}
// 文档第 4 节的表：每行的分类 / 图标 / 名字 / 条件 / 稀有度 / 隐藏和代码逐条一致，标题里的个数对得上
const catName = Object.fromEntries(TITLE_CATEGORIES.map(c => [c.id, c.name]))
for (const t of TITLE_DEFS) {
  const row = doc.split('\n').find(l => l.startsWith(`| ${t.id} |`))
  const cells = row.split('|').slice(1, -1).map(s => s.trim())
  assert.deepEqual(cells.slice(0, 6), [t.id, catName[t.cat], t.icon, t.name, t.desc, RARITY_NAMES[t.rarity]], `文档第 4 节 ${t.id} 一行`)
  assert.equal(cells[6].startsWith('隐藏'), !!t.hidden, `${t.id} 隐藏`)
  if (t.hidden) assert.ok(cells[6].includes(`「${t.hint}」`), `${t.id} 提示`)
}
{
  const m = doc.match(/## 4\. 称号表（共 (\d+) 个：传说 (\d+)、史诗 (\d+)、稀有 (\d+)、普通 (\d+)；隐藏 (\d+)）/)
  assert.ok(m, '文档第 4 节标题')
  const n = r => TITLE_DEFS.filter(t => t.rarity === r).length
  assert.deepEqual(m.slice(1).map(Number), [TITLE_DEFS.length, n('legend'), n('epic'), n('rare'), n('common'), TITLE_DEFS.filter(t => t.hidden).length],
    '文档第 4 节标题里的个数')
  assert.equal(doc.match(/^\| [A-Z]\d\d \|/gm).length, TITLE_DEFS.length, '文档第 4 节没有多余的行')
  assert.ok(doc.includes('- 分类：' + TITLE_CATEGORIES.map(c => c.name).join(' / ') + '；'), '文档第 3 节分类列表')
}

// ---------------------------------------------------------------- 每个称号：空档锁着，满足条件解锁
const emptyView = { stats: newStats(), contracts: {}, tutorialDone: false }
Records.data = emptyRecords()
for (const t of TITLE_DEFS) {
  const [c, m] = Records.titleProgress(t, emptyView)
  assert.ok(c < m, `${t.id} ${t.name} 空档不该解锁（${c}/${m}）`)
}
assert.deepEqual(Records.checkTitles(1, emptyView), [])
// 满档：全部解锁（含「称号收藏家」「拆楼模拟器本楼」）
const full = emptyRecords()
full.flags = { fast50: true, fast70: true, clutch: true, night: true, frugal: true, fullKit: true, maxLevel: true }
full.tools = Object.fromEntries(['ad_pulse', 'ad_rocket', 'ad_plasma', 'excavator', 'longarm', 'ball'].map(id => [id, true]))
full.counters = { ...full.counters, settles: 200, clears: 200, crates: { safe: 20, gold: 20 }, toppleOk: 1, seqOk: 1, bridgeOk: 1, nightOk: 1,
  blastStar3: 3, netMax: 1e6, spentMax: 1 }
full.counters.buffs = Object.fromEntries(['speed', 'power', 'noload', 'double', 'magnet', 'free', 'hourglass', 'crit'].map(b => [b, 1]))
full.days = Array.from({ length: 7 }, (_, i) => `2026-12-0${i + 1}`)
full.tower = { best: 240, at: 1 }
full.towerProg = { ...emptyTowerProgress(), streakMax: 5, fast: true, gold: 1, fragile: 1, skillsMaxed: 9 }
const fullView = {
  stats: { ...newStats(), cells: 1e7, bestHit: 100, bestCombo: 100, bigCollapse: 2000, perfectClear: 1, blasts: 24, cleanPrecision: 5, crates: 300,
    stuns: 30, netSum: 5e7 },
  contracts: Object.fromEntries(CONTRACT_ORDER.map(id => [id, { stars: 3, best: 1, runs: 1 }])), tutorialDone: true,
}
Records.data = full
const all = Records.checkTitles(5, fullView)
assert.equal(all.length, TITLE_DEFS.length, `满档全部解锁（差 ${TITLE_DEFS.filter(t => !all.includes(t.id)).map(t => t.id)}）`)
// 逐个：只把这一条的门槛降一格就锁回去（门槛是「≥」）
const thresholds = { D01: ['cells', 1e4], D02: ['cells', 1e5], D03: ['cells', 1e6], D04: ['cells', 1e7], D05: ['bestHit', 100], D06: ['bestCombo', 100],
  D07: ['bigCollapse', 2000], P02: ['blasts', 8], P03: ['blasts', 24], P05: ['cleanPrecision', 5], K02: ['crates', 300], F03: ['stuns', 30], M04: ['netSum', 1e6], M05: ['netSum', 5e7] }
for (const [id, [key, n]] of Object.entries(thresholds)) {
  const t = TITLE_DEFS.find(d => d.id === id)
  const v = { ...fullView, stats: { ...fullView.stats, [key]: n - 1 } }
  Records.data = emptyRecords()
  const [c1, m1] = Records.titleProgress(t, v)
  assert.ok(c1 < m1, `${id} ${key} = ${n - 1} 不该解锁`)
  const [c2, m2] = Records.titleProgress(t, { ...v, stats: { ...v.stats, [key]: n } })
  assert.ok(c2 >= m2, `${id} ${key} = ${n} 该解锁`)
}
// 合同进度：拆到第 N 单 = 第 N 单达标（不要求前面每单都过）
Records.data = emptyRecords()
const only = n => ({ ...emptyView, contracts: { [CONTRACT_ORDER[n - 1]]: { stars: 1, best: 1, runs: 1 } } })
const tdef = id => TITLE_DEFS.find(d => d.id === id)
assert.deepEqual(Records.titleProgress(tdef('C04'), only(20)), [20, 20])
assert.deepEqual(Records.titleProgress(tdef('C04'), only(19)), [19, 20])
assert.deepEqual(Records.titleProgress(tdef('C07'), only(80)), [80, 80])

// ---------------------------------------------------------------- 最高合同：和原版 Ranking 同口径
const sets = [{}, { shack: { stars: 2 } }, { shack: { stars: 3 }, mall: { stars: 1 }, lv40: { stars: 0 } }, { lv80: { stars: 3 }, lv79: { stars: 2 }, tower: { stars: 3 } }]
const lua = runLua(`
local S = require('Game.State'); local Rk = require('Game.Ranking')
local out = {}
for i, c in ipairs(${toLua(sets)}) do S.contracts = c; local no, id = Rk.TopContract(); out[i] = { no = no, id = id or '', score = Rk.TopScore(), stars = S.TotalStars() } end
print(json(out))`)
sets.forEach((c, i) => {
  const tc = Records.topContract({ stats: newStats(), contracts: c, tutorialDone: false })
  assert.deepEqual({ no: tc.no, id: tc.id || '', score: tc.no > 0 ? tc.no * 1000 + Math.min(999, tc.stars) : 0, stars: tc.stars }, lua[i])
})

// ---------------------------------------------------------------- 收工记成绩（走 Flow.settleContract）
Records.data = emptyRecords()
State.stats = newStats()
State.contracts = {}
State.tutorialDone = false
let now = new Date(2026, 11, 12, 3, 30).getTime() // 凌晨 3 点半
Records.now = () => now
function play(id, { gone = 900, delivered = 900, timeLeftRatio = 0.3, coins = 0, spend = 0 } = {}) {
  Flow.prepareContract(id)
  Contract.setup(id, null, () => ({ total: 1000, gone, mainTotal: 1000, mainGone: gone }))
  Flow.beginContract()
  State.coins += coins
  if (spend) State.buyTool(spend)
  Contract.delivered = delivered
  Contract.timeLeft = CONTRACTS[id].time * timeLeftRatio
  Contract.earned = 100
  return Flow.settleContract('settle')
}
let o = play('shack', { timeLeftRatio: 0.3 })
assert.equal(o.result.met, true)
assert.equal(o.pbTime, true)
assert.ok(o.titles.includes('C01') && o.titles.includes('F02'), '开工大吉 + 夜猫子（凌晨收工）')
const best1 = Records.contractBest('shack')
assert.equal(best1.clears, 1)
now += 3600e3
o = play('shack', { timeLeftRatio: 0.6 })
assert.equal(o.pbTime, true, '更快 = 新纪录')
assert.equal(Records.data.flags.fast50, true)
o = play('shack', { gone: 100 })
assert.equal(o.result.met, false)
assert.equal(o.pbTime, false)
assert.equal(Records.contractBest('shack').runs, 3)
assert.equal(Records.contractBest('shack').clears, 2)
assert.equal(Records.data.recent[0].met, false)
// 精打细算：第 4 单起一件不买就达标；买了不算
o = play('oldhouse', { coins: 5000, spend: 'crowbar' })
assert.equal(Records.data.flags.frugal, undefined)
o = play('oldhouse')
assert.equal(Records.data.flags.frugal, true)
assert.ok(o.titles.includes('M06'))
// 定向倒塌：倒进黄区且零损伤才记
Flow.prepareContract('chimney')
Contract.setup('chimney', null, () => ({ total: 1000, gone: 900, mainTotal: 1000, mainGone: 900 }))
Flow.beginContract()
Contract.toppled = 'miss'
Flow.settleContract('settle')
assert.equal(Records.data.counters.toppleOk, 0)
Flow.prepareContract('chimney')
Contract.setup('chimney', null, () => ({ total: 1000, gone: 900, mainTotal: 1000, mainGone: 900 }))
Flow.beginContract()
Contract.toppled = 'zone'
o = Flow.settleContract('settle')
assert.equal(Records.data.counters.toppleOk, 1)
assert.ok(o.titles.includes('P06'))
// 最近 20 条
for (let i = 0; i < 25; i++) play('bungalow')
assert.equal(Records.data.recent.length, 20)
assert.equal(Records.totalClears() >= 25, true)
assert.equal(Records.topContract().no, 9)
// 合同模式成绩解锁不了爬塔称号，也不写爬塔数据
assert.ok(!Object.keys(Records.data.titles).some(id => TITLE_DEFS.find(d => d.id === id).cat === 'tower'), '合同成绩解锁不了爬塔称号')
assert.equal(Records.data.tower, undefined)
assert.equal(Records.data.towerProg, undefined)

// ---------------------------------------------------------------- 存档 / 佩戴 / 已读
let sunk = null
setRecordsSink((key, data) => { assert.equal(key, RECORDS_KEY); sunk = JSON.stringify(data) })
assert.ok(Records.unseenCount() > 0)
assert.equal(Records.equip('C07'), false, '没解锁的戴不上')
assert.equal(Records.equip('C01'), true)
assert.equal(Records.equippedTitle().name, '开工大吉')
Records.markSeen()
assert.equal(Records.unseenCount(), 0)
Records.save()
const saved = JSON.parse(sunk)
Records.load(sunk)
assert.deepEqual(Records.toSave(), saved)
Records.load('{坏档')
assert.deepEqual(Records.data, emptyRecords())
const junk = normalizeRecords({
  best: { shack: { runs: 2, clears: 1, bestTime: -5, bestNet: 9, bestStars: 7 }, nope: { runs: 1 } },
  recent: [{ id: 'nope' }, { id: 'shack', stars: 3, met: true }, 5], titles: { C01: { at: 1, seen: 1 }, ZZZ: { at: 1 } }, equipped: 'ZZZ',
  counters: { clears: 'x', crates: { gold: 2, bad: 'y' } }, days: ['2026-12-01', 3], flags: { night: 1, zero: 0 },
})
assert.deepEqual(Object.keys(junk.best), ['shack'])
assert.equal(junk.best.shack.bestTime, null)
assert.equal(junk.best.shack.bestStars, 3)
assert.equal(junk.recent.length, 1)
assert.deepEqual(Object.keys(junk.titles), ['C01'])
assert.equal(junk.equipped, null)
assert.deepEqual(junk.counters.crates, { gold: 2, bad: 0 })
assert.deepEqual(junk.days, ['2026-12-01'])
assert.deepEqual(junk.flags, { night: true })
Records.reset()
assert.equal(Records.unlockedCount(), 0)
setRecordsSink(null)

// ---------------------------------------------------------------- 爬塔称号 T01–T13（Records 层：事件 → 判定边界）
{
  const tStart = (floor, kind = 'normal') => Records.onTowerEvent({ type: 'start', floor, kind })
  const tFail = floor => Records.onTowerEvent({ type: 'fail', floor, kind: 'normal' })
  const tClear = (floor, o = {}) => {
    const boss = o.boss ?? floor % 10 === 0
    Records.onTowerEvent({ type: 'clear', floor, kind: o.kind ?? (boss ? 'boss' : 'normal'), boss, firstTry: o.firstTry ?? true,
      revived: o.revived ?? false, timeLeft: o.timeLeft ?? 10, timeLimit: o.timeLimit ?? 100 })
  }
  const tPlay = (floor, o) => { tStart(floor, o && o.kind); tClear(floor, o) }
  const got = id => Records.isUnlocked(id)
  const check = () => Records.checkTowerTitles(7, emptyView)
  const prog = id => Records.titleProgress(tdef(id), emptyView)
  const fresh = () => { Records.data = emptyRecords() }

  // T01–T07：通关第 N 层（已通关的最高层，差一层不算）
  for (const [id, n] of [['T01', 1], ['T02', 10], ['T03', 20], ['T04', 40], ['T05', 80], ['T06', 100], ['T07', 120], ['T08', 160], ['T09', 240]]) {
    fresh()
    if (n > 1) { tPlay(n - 1); assert.ok(!check().includes(id), `${id} 通关第 ${n - 1} 层不该解锁`) }
    tPlay(n)
    assert.ok(check().includes(id), `${id} 通关第 ${n} 层解锁`)
  }
  // T08 / T09：无限模式每圈 40 层，第 1 圈跑完 = 160、第 3 圈 = 240（和 tower-tune 的核对在 tower-titles.test）
  assert.equal(towerLoopEnd(1), 160)
  assert.equal(towerLoopEnd(3), 240)
  fresh(); Records.data.tower = { best: 239, at: 1 }
  assert.deepEqual(prog('T09'), [239, 240])
  assert.deepEqual(prog('T08'), [160, 160])
  // 最高层只升不降；通关事件也补记最高层
  fresh(); tPlay(30); tPlay(12)
  assert.equal(Records.towerBest(), 30)

  // T10 Boss 连斩：连续 5 个 Boss 层一次打过
  fresh()
  for (let f = 1; f <= 49; f++) tPlay(f)
  assert.ok(!check().includes('T10'), '4 个 Boss 不够')
  assert.deepEqual(prog('T10'), [4, 5])
  tPlay(50)
  assert.ok(check().includes('T10'), '第 5 个 Boss 一次打过 → 解锁')
  // 中间（非 Boss 层）失败就断：10、20 过了，25 失败一次再过，30 / 40 / 50 只算 3 个
  fresh()
  for (let f = 1; f <= 24; f++) tPlay(f)
  tStart(25); tFail(25); tStart(25); tClear(25, { firstTry: false })
  for (let f = 26; f <= 50; f++) tPlay(f)
  assert.ok(!check().includes('T10'), '中间失败断连')
  assert.equal(Records.data.towerProg.streak, 3)
  assert.equal(Records.data.towerProg.streakMax, 3)
  for (let f = 51; f <= 70; f++) tPlay(f)
  assert.ok(check().includes('T10'), '断了以后重新连满 5 个')
  // Boss 层自己失败过（重来后通关）不算一次打过，连斩清零
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  tStart(50); tFail(50); tStart(50); tClear(50, { firstTry: false })
  assert.equal(Records.data.towerProg.streak, 0)
  assert.ok(!check().includes('T10'))
  // Tower 说 firstTry（连败 0、没续时）但这一层开打过两次（中途回首页 / 整备里重开 / 关页面）：不算，而且上一次没结算就重开也断连
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  tStart(50); tStart(50); tClear(50)
  assert.equal(Records.data.towerProg.streak, 0, '重开过的 Boss 层不算一次打过')
  fresh()
  for (let f = 1; f <= 44; f++) tPlay(f)
  tStart(45); tStart(45); tClear(45)
  assert.equal(Records.data.towerProg.streak, 0, '非 Boss 层中途重开也断连')
  // 关页面：开打了没结算就存档退出，下次再进开打 → 断
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  tStart(41)
  Records.load(JSON.stringify(Records.toSave()))
  assert.equal(Records.data.towerProg.open, true)
  tStart(41); tClear(41)
  assert.equal(Records.data.towerProg.streak, 0, '关页面再进也断连')
  // 续时（看视频）后通关不算一次打过
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  tStart(50); tFail(50); tClear(50, { firstTry: false, revived: true })
  assert.equal(Records.data.towerProg.streak, 0)
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  tStart(50); tClear(50, { revived: true })
  assert.equal(Records.data.towerProg.streak, 0, '没失败事件、只有续时标记也不算')
  // Boss 层号不升（清塔存档后从头打）：重新从 1 算
  fresh()
  for (let f = 1; f <= 40; f++) tPlay(f)
  assert.equal(Records.data.towerProg.streak, 4)
  tPlay(10)
  assert.equal(Records.data.towerProg.streak, 1)
  assert.equal(Records.data.towerProg.streakMax, 4)

  // T11：剩余限时超过一半才算，正好一半不算；续过时的不算；限时 0（没有合同）不算
  fresh()
  tPlay(1, { timeLeft: 50, timeLimit: 100 })
  assert.ok(!check().includes('T11'), '正好一半不算')
  tPlay(2, { timeLeft: 80, timeLimit: 100, revived: true })
  assert.ok(!check().includes('T11'), '续时的不算')
  tPlay(3, { timeLeft: 5, timeLimit: 0 })
  assert.ok(!check().includes('T11'))
  tPlay(4, { timeLeft: 50.5, timeLimit: 100 })
  assert.ok(check().includes('T11'), '超过一半算')

  // T12：9 项全满（差一项不算）；只升不降
  fresh()
  Records.onTowerEvent({ type: 'skill', id: 'crit', lv: 14, maxLv: 15, maxed: 8, total: 9 })
  assert.ok(!check().includes('T12'), '8 项满、最后一项差一级不算')
  assert.deepEqual(prog('T12'), [8, 9])
  Records.onTowerEvent({ type: 'skill', id: 'crit', lv: 15, maxLv: 15, maxed: 9, total: 9 })
  assert.ok(check().includes('T12'))
  Records.onTowerSkills(2)
  assert.equal(Records.data.towerProg.skillsMaxed, 9)

  // T13（隐藏）：黄金屋、极脆层各通关一次；只通关一种不算
  fresh()
  tPlay(3, { kind: 'gold_rush' }); tPlay(12, { kind: 'gold_rush' })
  assert.ok(!check().includes('T13'), '只有黄金屋不算')
  fresh()
  tPlay(6, { kind: 'fragile' })
  assert.ok(!check().includes('T13'), '只有极脆层不算')
  tPlay(3, { kind: 'gold_rush' })
  assert.ok(check().includes('T13'))
  assert.equal(tdef('T13').hidden, true)

  // 爬塔里只判爬塔称号 + 收藏家：合同条件都满足也不在爬塔里解锁合同称号；只判一部分不记 checkedVersion
  fresh()
  for (let f = 1; f <= 10; f++) tPlay(f)
  const ver = Records.checkedVersion
  const inTower = Records.checkTowerTitles(8, fullView)
  assert.deepEqual(inTower.sort(), ['T01', 'T02'], `爬塔里只解锁爬塔称号（${inTower}）`)
  assert.equal(Records.checkedVersion, ver, '只判一部分不记 checkedVersion')
  const later = Records.checkTitles(9, fullView)
  assert.ok(later.includes('C01') && !later.some(id => tdef(id).cat === 'tower'), '回到合同再判，合同称号照常解锁')
  // 爬塔事件不动合同统计 / 计数
  fresh()
  const statsBefore = JSON.stringify(State.stats), countersBefore = JSON.stringify(Records.data.counters)
  for (let f = 1; f <= 12; f++) tPlay(f)
  tFail(13)
  Records.onTowerSkills(3)
  assert.equal(JSON.stringify(State.stats), statsBefore, '合同统计零污染')
  assert.equal(JSON.stringify(Records.data.counters), countersBefore, '成绩计数零污染')
  assert.equal(Object.keys(Records.data.best).length, 0)
  assert.equal(Records.data.recent.length, 0)

  // F05 / F06 计数含爬塔称号
  const others = TITLE_DEFS.filter(d => d.cat !== 'tower' && d.id !== 'F05' && d.id !== 'F06').map(d => d.id)
  fresh()
  for (const id of others.slice(0, 29)) Records.data.titles[id] = { at: 1, seen: true }
  assert.ok(!check().includes('F05'), '29 个不够')
  tPlay(1)
  const f05 = check()
  assert.ok(f05.includes('T01') && f05.includes('F05'), '第 30 个是爬塔称号也算 → 称号收藏家')
  fresh()
  for (const d of TITLE_DEFS) if (d.id !== 'F06' && d.id !== 'T13') Records.data.titles[d.id] = { at: 1, seen: true }
  Records.data.tower = { best: 240, at: 1 }
  assert.ok(!check().includes('F06'), '差 T13 不能拿「拆楼模拟器本楼」')
  assert.deepEqual(prog('F06'), [TITLE_DEFS.length - 2, TITLE_DEFS.length - 1])
  tPlay(3, { kind: 'gold_rush' }); tPlay(6, { kind: 'fragile' })
  assert.deepEqual(check().sort(), ['F06', 'T13'], '爬塔称号补齐 → 本楼')

  // 存档往返 + 脏数据
  fresh()
  tPlay(10); tStart(11); tFail(11); Records.onTowerSkills(4)
  const back = normalizeRecords(JSON.parse(JSON.stringify(Records.toSave())))
  assert.deepEqual(back.towerProg, Records.data.towerProg)
  assert.deepEqual(back.tower, Records.data.tower)
  const bad = normalizeRecords({ towerProg: { streak: -3, streakMax: 'x', fast: 1, gold: 2.7, open: 'yes', failed: true, skillsMaxed: 9 } })
  assert.deepEqual(bad.towerProg, { ...emptyTowerProgress(), gold: 2, failed: true, skillsMaxed: 9 })
  assert.equal(normalizeRecords({ towerProg: 5 }).towerProg, undefined)
  Records.data = emptyRecords()
}
console.log(`records ok：${TITLE_DEFS.length} 个称号（文档齐全）空档全锁、满档全解；成绩记录 / 新纪录 / 最近 20 条 / 标记；最高合同和原版同口径；存档往返；` +
  '爬塔 13 个（通关层 / 圈数 / Boss 连斩断连 / 快手一半边界 / 技能全满 / 黄金屋 + 极脆层、和合同称号互不串、收藏家含爬塔）')
