// 对拍：Contract.Settle 的全部字段（星级、价款、扣款、奖金、再承包、特殊合同、主楼分项）——
// 同一组输入（合同 × 拆除 / 主楼 / 清运 / 剩余工期 / 保留建筑损伤 / 倾倒结果 / 起爆顺序 / 以前的记录）在原版和 TS 各算一遍；
// 再比收工流程（≈ main.settleContract）补上的 upkeep / net / runLeft / runSpent / improved / bestNet 和累计统计；
// 以及 Tick 的 reached / timeout 事件、单栋楼读墙的量法、超时救援延长工期。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/flow', 'assets/scripts/game/contract', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/upkeep', 'assets/scripts/game/records', 'assets/scripts/game/config-fn'])
const { Contract, State, Run, Upkeep, Flow, Records, CONTRACTS, newStats } = M

// ---------------------------------------------------------------- 用例（固定种子的 LCG 生成，两边吃同一份）
let seed = 12345
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const pick = a => a[Math.floor(rnd() * a.length)]
const ids = ['shack', 'bungalow', 'mall', 'chimney', 'tower', 'octagon', 'lv24', 'lv28', 'lv30', 'lv32', 'lv36', 'lv40', 'lv51', 'lv77', 'lv80', 'training']
const recs = [null, { stars: 1, best: 100, runs: 1 }, { stars: 2, best: 90, runs: 2 }, { stars: 3, best: 80, runs: 5 },
  { stars: 2, best: 70, runs: 2, b2: true }, { stars: 1, best: 60, runs: 1, b3: true }, { stars: 0, best: 0, runs: 3 }]
const cases = []
for (let k = 0; k < 400; k++) {
  const id = ids[k % ids.length]
  const def = CONTRACTS[id]
  const total = 1000 + Math.floor(rnd() * 9000)
  const gone = Math.floor(total * pick([0, 0.5, 0.84, 0.85, 0.86, 0.95, 1, rnd()]))
  const mainTotal = Math.floor(total * 0.3)
  const mainGone = Math.floor(mainTotal * pick([0.5, 0.89, 0.9, 0.95, 1, rnd()]))
  cases.push({
    id, total, gone, mainTotal, mainGone,
    delivered: Math.floor(gone * pick([0, 0.5, 0.69, 0.7, 0.75, 0.8, 0.85, 1, 1.2, rnd()])),
    timeLeft: Math.floor(def.time * pick([0, 0.1, 0.19, 0.2, 0.25, 0.3, 0.9, rnd()]) * 10) / 10,
    protectedDamage: pick([0, 0, 0, 1, 7, 100000]),
    toppled: pick([null, 'zone', 'zone', 'miss', 'down']),
    seqWrong: rnd() < 0.3,
    rec: pick(recs),
    reason: pick(['settle', 'timeout']),
    earned: Math.floor(rnd() * 50000),
    debris: Math.floor(rnd() * 40000),
    pays: [rnd() * 50, rnd() * 3, rnd() * 400],
    coins: Math.floor(rnd() * 3000),
    spent: Math.floor(rnd() * 900),
  })
}

// ---------------------------------------------------------------- TS
function runTs() {
  const out = []
  for (const c of cases) {
    State.stats = newStats()
    State.contracts = c.rec ? { [c.id]: { ...c.rec } } : {}
    Flow.prepareContract(c.id)
    Contract.setup(c.id, null, () => ({ total: c.total, gone: c.gone, mainTotal: c.mainTotal, mainGone: c.mainGone }))
    Contract.begin()
    Run.begin()
    State.coins = 1e7
    Upkeep.pay('power', c.pays[0]); Upkeep.pay('fuel', c.pays[1]); Upkeep.pay('explosive', c.pays[2])
    State.coins = c.coins
    Run.spent = c.spent
    Contract.delivered = c.delivered
    Contract.timeLeft = c.timeLeft
    Contract.protectedDamage = c.protectedDamage
    Contract.toppled = c.toppled ?? undefined
    Contract.seqWrong = c.seqWrong
    Contract.earned = c.earned
    Contract.debris = c.debris
    const res = Flow.settleContract(c.reason)
    out.push({ r: JSON.parse(JSON.stringify(res.result)), rec: State.contracts[c.id] || null, stats: { ...State.stats }, coins: State.coins, state: Contract.state })
  }
  return out
}

// ---------------------------------------------------------------- 原版（收工流程照抄 main.lua 第 1500–1544 行的规则部分）
function runLuaCases() {
  return runLua(`
local C = require('Game.Config'); local S = require('Game.State'); local R = require('Game.Run')
local K = require('Game.Contract'); local U = require('Game.Upkeep')
local cases = ${toLua(cases)}
local out = {}
for i, c in ipairs(cases) do
  S.stats = { cells = 0, earned = 0, walls = 0, bestCombo = 0, bigCollapse = 0, safes = 0, blasts = 0, contracts = 0, bestHit = 0,
    perfectClear = 0, toppleZone = 0, cleanPrecision = 0, stuns = 0, upkeep = 0, netSum = 0 }
  S.contracts = {}
  if c.rec then local r = {} for k, v in pairs(c.rec) do r[k] = v end S.contracts[c.id] = r end
  local def = C.Contracts[c.id]
  R.Reset(def); U.Reset()
  K.Setup(c.id, nil, function() return { total = c.total, gone = c.gone, mainTotal = c.mainTotal, mainGone = c.mainGone } end)
  K.Begin(); R.Begin()
  S.coins = 1e7
  U.Pay('power', c.pays[1]); U.Pay('fuel', c.pays[2]); U.Pay('explosive', c.pays[3])
  S.coins = c.coins
  R.spent = c.spent
  K.delivered = c.delivered; K.timeLeft = c.timeLeft; K.protectedDamage = c.protectedDamage
  K.toppled = c.toppled; K.seqWrong = c.seqWrong; K.earned = c.earned; K.debris = c.debris
  local r = K.Settle(c.reason)
  local up = U.Settle()
  r.upkeep = up
  r.net = r.earned + r.pay + r.bonus - up.spent
  r.runLeft = S.coins
  r.runSpent = R.spent
  if def.special ~= 'training' then
    r.improved = S.RecordContract(def.id, r.stars, r.timeUsed, r.paidB2, r.paidB3)
    r.bestNet = S.RecordNet(def.id, r.met, r.net)
    S.AddNet(r.net)
    if r.met then
      S.stats.contracts = (S.stats.contracts or 0) + 1
      if r.clear >= 0.995 then S.stats.perfectClear = (S.stats.perfectClear or 0) + 1 end
      if def.special == 'precision' and r.protectedDamage == 0 then S.stats.cleanPrecision = (S.stats.cleanPrecision or 0) + 1 end
    end
  end
  R.End()
  out[i] = { r = r, rec = S.contracts[c.id], stats = S.stats, coins = S.coins, state = K.state }
end
print(json(out))
`)
}

const ts = runTs()
const lu = runLuaCases()
let met = 0, three = 0, replay = 0, deduct = 0
for (let i = 0; i < cases.length; i++) {
  const a = ts[i], b = lu[i]
  if (a.r.stats === undefined) delete a.r.stats
  // TS 收工后 upkeep 等字段都在 r 上；训练场原版也算 upkeep / net（main.lua 第 1508–1512 行）
  close(a.r, b.r, `#${i} ${cases[i].id} r`)
  close(a.rec ?? null, b.rec ?? null, `#${i} ${cases[i].id} 记录`)
  close(a.stats, b.stats, `#${i} ${cases[i].id} 统计`)
  assert.equal(a.coins, b.coins)
  assert.equal(a.state, b.state)
  if (a.r.met) met++
  if (a.r.stars === 3) three++
  if (a.r.replay) replay++
  if (a.r.deduct > 0) deduct++
}
assert.ok(met > 50 && three > 10 && replay > 50 && deduct > 5, `用例覆盖：达标 ${met}、三星 ${three}、再承包 ${replay}、扣款 ${deduct}`)

// ---------------------------------------------------------------- Tick 事件、单栋楼读墙、超时救援
const tickTs = (() => {
  const wall = { total: 1000, solid: 1000, vol: 2, progress() { return (this.total - this.solid) / this.total } }
  Contract.setup('bungalow', wall, null)
  const ev = []
  ev.push(Contract.tick(1)) // brief：不走
  Contract.begin()
  ev.push(Contract.tick(10))
  wall.solid = 140
  ev.push(Contract.tick(10), Contract.tick(10), Contract.destroyed(), Contract.clearRate())
  Contract.delivered = 500
  ev.push(Contract.clearRate())
  ev.push(Contract.tick(1000))
  Contract.extendTime()
  ev.push(Contract.timeLeft, Contract.overtimeUsed)
  ev.push(Contract.tick(200), Contract.formatTime(125.2), Contract.formatTime(-3))
  return ev
})()
const tickLua = runLua(`
local K = require('Game.Contract')
local wall = { total = 1000, solid = 1000, vol = 2 }
function wall:Progress() return (self.total - self.solid) / self.total end
K.Setup('bungalow', wall, nil)
local ev, n = {}, 0
local function push(...) local t = table.pack(...) for i = 1, t.n do n = n + 1; local v = t[i]; ev[n] = v == nil and 'nil' or v end end
push(K.Tick(1))
K.Begin()
push(K.Tick(10))
wall.solid = 140
push(K.Tick(10)); push(K.Tick(10)); push(K.Destroyed(), K.ClearRate())
K.delivered = 500
push(K.ClearRate())
push(K.Tick(1000))
K.ExtendTime()
push(K.timeLeft, K.overtimeUsed)
push(K.Tick(200)); push(K.FormatTime(125.2), K.FormatTime(-3))
print(json(ev))
`)
close(tickTs.map(v => (v === undefined ? 'nil' : v)), tickLua, 'tick')

// 训练场：收工不计星、不进成绩、记已完成
State.contracts = {}
Records.data.recent = []
Flow.prepareContract('training')
Contract.setup('training', null, () => ({ total: 100, gone: 60, mainTotal: 100, mainGone: 60 }))
Flow.beginTraining()
Contract.delivered = 60
const tr = Flow.settleContract('settle')
assert.equal(tr.training, true)
assert.deepEqual(State.contracts, {})
assert.equal(State.tutorialDone, true)
assert.equal(Records.data.recent.length, 0)
assert.equal(tr.result.stars, 3)
console.log(`contract ok：${cases.length} 组结算全部字段 + 收工统计和原版一致（达标 ${met}、三星 ${three}、再承包 ${replay}、扣款 ${deduct}）；Tick / 读墙 / 超时救援一致；训练场不计成绩`)
