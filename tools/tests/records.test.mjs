// 成绩 + 称号墙（233 版新增，替代云排行榜）：
//   称号表（40–60 个、编号 / 名字 / 图标不重复、分类和稀有度有效、docs/records-titles.md 列全）；
//   每个称号空档锁着、条件满足就解锁（「收藏家」类多走几遍）；
//   收工记成绩（最快 / 最赚只算达标、新纪录、最近 20 条、速度 / 精打细算 / 特殊单标记）；最高合同和原版 Ranking.TopContract / TopScore 同口径；
//   存档往返和脏数据；佩戴 / 已读；训练场不进成绩。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua } from './_lua.mjs'

const M = await load(['assets/scripts/game/records', 'assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/contract',
  'assets/scripts/game/run', 'assets/scripts/game/config-fn'])
const { Records, TITLE_DEFS, TITLE_CATEGORIES, RARITY_NAMES, emptyRecords, normalizeRecords, setRecordsSink, RECORDS_KEY, Flow, State, Contract,
  CONTRACT_ORDER, CONTRACTS, newStats } = M

// ---------------------------------------------------------------- 称号表
assert.ok(TITLE_DEFS.length >= 40 && TITLE_DEFS.length <= 60, `称号 ${TITLE_DEFS.length} 个`)
for (const k of ['id', 'name', 'icon']) assert.equal(new Set(TITLE_DEFS.map(t => t[k])).size, TITLE_DEFS.length, `${k} 不重复`)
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
console.log(`records ok：${TITLE_DEFS.length} 个称号（文档齐全）空档全锁、满档全解；成绩记录 / 新纪录 / 最近 20 条 / 标记；最高合同和原版同口径；存档往返`)
