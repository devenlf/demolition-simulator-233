// 爬塔称号 T01–T13 的 Tower 那一半（233 版新增；Records 的判定边界在 records.test）：
//   · records.ts 的圈长 / 技能项数和 tower-tune 一致（无限 121 层起按 81–120 循环、每圈 40 层，第 1 圈止于 160、第 3 圈止于 240；SKILLS 9 项）；
//   · Tower 在开打 / 通关 / 超时失败 / 技能升级时发 env.onTitleEvent（层号、种类、Boss、一次打过、续时、剩余 / 总限时、升满项数），黄金屋超时算通关；
//   · 照 main/tower-glue.ts 的接法喂进 Records（onTowerEvent + checkTowerTitles）：一路打上去解锁对应称号，清塔存档后称号和爬塔成绩照旧。
// 不加流水：tower-flow.test 的 env 不接 onTitleEvent（默认空函数），对拍照旧。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/game/tower/tower', 'assets/scripts/game/tower/tower-save', 'assets/scripts/game/tower/tower-tune',
  'assets/scripts/game/records', 'assets/scripts/game/state'])
const { Tower, TowerSave, TowerTune, Records, emptyRecords, State, TOWER_MAIN_FLOORS, TOWER_LOOP_FLOORS, TOWER_SKILL_COUNT, towerLoopEnd } = M

// ---------------------------------------------------------------- 圈长 / 技能项数核对 tower-tune
assert.equal(TowerTune.FLOORS.length, TOWER_MAIN_FLOORS, '主线 120 层')
for (let n = TOWER_MAIN_FLOORS + 1; n <= 400; n++) {
  const a = TowerTune.floorMeta(n), b = TowerTune.floorMeta(n - TOWER_LOOP_FLOORS)
  assert.equal(a.name + a.kind + a.src, b.name + b.kind + b.src, `第 ${n} 层和第 ${n - TOWER_LOOP_FLOORS} 层同一栋（每圈 40 层）`)
}
// 圈数：第 120 + 40k 层是第 k 圈的最后一层（耐久 ×INF_CYCLE_MUL^k，同一栋第 120 层的 k 次方）
const inf = TowerTune.T.INF_CYCLE_MUL
for (const k of [1, 2, 3]) {
  const end = towerLoopEnd(k)
  assert.ok(Math.abs(TowerTune.hardness(end) / TowerTune.hardness(120) - inf ** k) < 1e-9, `第 ${end} 层在第 ${k} 圈`)
  assert.ok(Math.abs(TowerTune.hardness(end + 1) / TowerTune.hardness(81) - inf ** (k + 1)) < 1e-9, `第 ${end + 1} 层在第 ${k + 1} 圈`)
}
assert.deepEqual([towerLoopEnd(1), towerLoopEnd(3)], [160, 240])
assert.equal(TowerTune.SKILLS.length, TOWER_SKILL_COUNT, '技能 9 项')
assert.equal(TowerTune.kind(10), 'boss', '第 10 层是第一个 Boss')
for (let f = 1; f < 10; f++) assert.notEqual(TowerTune.kind(f), 'boss')

// ---------------------------------------------------------------- 环境：内存存档、合同桩、记录 onTitleEvent 并照 tower-glue 喂进 Records
let disk = null
TowerSave.setStorage({ read: () => disk, write: (_k, t) => { disk = t; return true } })
TowerSave.setState(State)
TowerSave.reset()
Records.data = emptyRecords()
Records.now = () => 1000
const C = { def: null, timeLeft: 0, working: true }
const EV = []
const unlocked = []
Tower.setEnv({
  ads: {
    canShow: () => true, isBusy: () => false, isUserCancel: r => r === 'cancel', todayKey: () => 20000, trackOffer: () => {}, resetContract: () => {},
    show: (_p, cb) => { cb(true, 'ok'); return true },
  },
  contract: {
    get def() { return C.def }, get toppled() { return null }, get seqDone() { return false }, get timeLeft() { return C.timeLeft },
    working: () => C.working, extendTime: s => { C.timeLeft += s },
  },
  onTitleEvent: e => {
    EV.push(e)
    Records.onTowerEvent(e)
    unlocked.push(...Records.checkTowerTitles())
  },
})
const last = () => EV[EV.length - 1]
/** 开打的那一层：合同桩换成这一层的 def，剩余限时按比例 */
function arm(ratio) {
  C.def = Tower.env.contracts['tower_f' + TowerSave.data.floor]
  C.timeLeft = C.def.time * ratio
}

// 第 1 层（第一次进塔直接开打）：剩 60% 通关 → 初登塔楼 + 塔中快手
Tower.enterFromHome()
assert.deepEqual(last(), { type: 'start', floor: 1, kind: 'normal' })
arm(0.6)
Tower.onReached()
let e = last()
assert.equal(e.type, 'clear')
assert.deepEqual([e.floor, e.kind, e.boss, e.firstTry, e.revived], [1, 'normal', false, true, false])
assert.equal(e.timeLimit, C.def.time)
assert.ok(Math.abs(e.timeLeft - C.def.time * 0.6) < 1e-9)
assert.ok(unlocked.includes('T01') && unlocked.includes('T11'), `第 1 层：${unlocked}`)
TowerSave.data.starter = 3 // 跳过第 4–5 / 8–10 层的巨锤引导卡（没接界面回调）

// 第 2 层：超时失败 → fail；重来、再超时、看视频续时后通关 → 不算一次打过、续过时
Tower.nextFloor()
assert.deepEqual(last(), { type: 'start', floor: 2, kind: 'normal' })
arm(0)
Tower.onTimeout()
assert.deepEqual(last(), { type: 'fail', floor: 2, kind: 'normal' })
Tower.retryFloor()
assert.deepEqual(last(), { type: 'start', floor: 2, kind: 'normal' })
arm(0)
Tower.onTimeout()
assert.equal(Tower.watchRevive(), true)
Tower.onReached()
e = last()
assert.deepEqual([e.type, e.floor, e.firstTry, e.revived], ['clear', 2, false, true])
assert.equal(e.timeLeft, 30, '续时 30 秒')

// 第 3 层黄金屋：超时不败 → 发 clear（不发 fail），剩余 0
Tower.nextFloor()
assert.deepEqual(last(), { type: 'start', floor: 3, kind: 'gold_rush' })
arm(0)
const nFail = EV.filter(x => x.type === 'fail').length
Tower.onTimeout()
e = last()
assert.deepEqual([e.type, e.floor, e.kind, e.timeLeft], ['clear', 3, 'gold_rush', 0])
assert.equal(EV.filter(x => x.type === 'fail').length, nFail, '黄金屋超时不算失败')
assert.ok(!unlocked.includes('T13'), '只有黄金屋不算')

// 第 4–9 层：第 6 层极脆层通关 → 黄金屋常客（隐藏）
for (let f = 4; f <= 9; f++) {
  Tower.nextFloor()
  assert.equal(last().floor, f)
  arm(0.3)
  Tower.onReached()
}
assert.ok(EV.some(x => x.type === 'clear' && x.floor === 6 && x.kind === 'fragile'))
assert.ok(unlocked.includes('T13'), '黄金屋 + 极脆层 → 黄金屋常客')

// 第 10 层 Boss：一次打过 → 首战告捷；整备里中途重开算开打两次
Tower.nextFloor()
assert.deepEqual(last(), { type: 'start', floor: 10, kind: 'boss' })
arm(0.2)
Tower.onReached()
e = last()
assert.deepEqual([e.type, e.floor, e.boss, e.firstTry], ['clear', 10, true, true])
assert.ok(unlocked.includes('T02'))
assert.equal(Records.data.towerProg.streak, 1)
Tower.nextFloor()
Tower.openPrep()
Tower.requestStartFloor(null)
assert.deepEqual(EV.slice(-2).map(x => [x.type, x.floor]), [['start', 11], ['start', 11]], '中途重开再发一次 start')
assert.equal(Records.data.towerProg.streak, 0, '中途重开断连')

// 技能：差一项满级不发全满；最后一级升上去 maxed = 9 → 技能全满。满级再升不发事件
TowerSave.data.coins = 1e15
for (const s of TowerTune.SKILLS) TowerSave.setSkillLevel(s.id, s.maxLv)
TowerSave.setSkillLevel('crit', TowerTune.skillMeta('crit').maxLv - 2)
const [ok1] = Tower.upgradeSkill('crit')
assert.equal(ok1, true)
assert.deepEqual(last(), { type: 'skill', id: 'crit', lv: 14, maxLv: 15, maxed: 8, total: 9 })
assert.ok(!unlocked.includes('T12'), '差一级不算')
Tower.upgradeSkill('crit')
assert.deepEqual([last().maxed, last().total], [9, 9])
assert.ok(unlocked.includes('T12'))
const nEv = EV.length
assert.deepEqual(Tower.upgradeSkill('crit'), [false, '已满级'])
assert.equal(EV.length, nEv, '没升成不发事件')

// 爬塔里不解锁合同称号；称号都是爬塔分类（这里也没到收藏家）
assert.ok(unlocked.every(id => id.startsWith('T')), `${unlocked}`)
// 清塔存档：已解锁的爬塔称号、最高层、判定数据都在成绩存档里，照旧
const before = JSON.stringify([Records.data.titles, Records.data.tower, Records.data.towerProg])
TowerSave.reset()
assert.equal(TowerSave.data.best, 0)
assert.equal(JSON.stringify([Records.data.titles, Records.data.tower, Records.data.towerProg]), before, '清塔存档不影响称号和爬塔成绩')
assert.equal(Records.towerBest(), 10)
Tower.exit()
console.log(`tower-titles ok：圈长 40 / 第 160、240 层圈数 / 技能 9 项和 tower-tune 一致；开打 / 通关 / 失败 / 续时 / 黄金屋超时 / 中途重开 / 技能升满事件；` +
  `接 Records 解锁 ${[...new Set(unlocked)].sort().join(' ')}；清塔存档后照旧`)
