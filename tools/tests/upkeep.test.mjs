// 对拍：Upkeep 扣费序列（电费 / 油费按本单系数 × 本段倍数，炸药按包价；零头攒够 1 金币再扣；付不起整笔不扣）、
// 合计 / 结算明细 / 中途存档往返；单价系数和包价在每单都和原版一致
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/upkeep', 'assets/scripts/game/state', 'assets/scripts/game/run', 'assets/scripts/game/contract',
  'assets/scripts/game/config-fn'])
const { Upkeep, State, Run, Contract, CONTRACTS, CONTRACT_ORDER, TOOLS } = M

// 每单的系数和包价
const scaleTs = [...CONTRACT_ORDER, 'training'].map(id => { Run.reset(CONTRACTS[id]); return [Upkeep.scale(), Upkeep.packPrice()] })
const scaleLua = runLua(`
local C = require('Game.Config'); local R = require('Game.Run'); local U = require('Game.Upkeep')
local out = {}
local ids = {} for _, id in ipairs(C.ContractOrder) do ids[#ids + 1] = id end ids[#ids + 1] = 'training'
for i, id in ipairs(ids) do R.Reset(C.Contracts[id]); out[i] = { U.Scale(), U.PackPrice() } end
print(json(out))`)
assert.deepStrictEqual(scaleTs, scaleLua)

// 扣费序列：每单开工给一笔钱，用该段工具的耗材单价连续付，夹几次付不起、免费（amount ≤ 0）、炸药
let seed = 777
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const upkeepTools = TOOLS.filter(t => t.upkeep && t.upkeep.kind !== 'explosive')
const scripts = []
for (const id of ['shack', 'villa', 'mall', 'tower', 'estate', 'lv25', 'lv40', 'lv58', 'lv80', 'training']) {
  const steps = []
  for (let k = 0; k < 120; k++) {
    const u = rnd()
    if (u < 0.08) steps.push(['coins', Math.floor(rnd() * 200)])
    else if (u < 0.15) steps.push(['pay', 'explosive', Math.floor(rnd() * 3000)])
    else if (u < 0.18) steps.push(['pay', 'power', 0])
    else {
      const t = upkeepTools[Math.floor(rnd() * upkeepTools.length)]
      steps.push(['pay', t.upkeep.kind, t.upkeep.per])
    }
  }
  scripts.push({ id, budget: Math.floor(rnd() * 5000), steps })
}

function runTs() {
  const out = []
  for (const s of scripts) {
    Run.reset(CONTRACTS[s.id]); Upkeep.reset(); State.stats.upkeep = 0
    State.coins = s.budget
    const log = []
    for (const [op, a, b] of s.steps) {
      if (op === 'coins') State.coins += a
      else log.push([Upkeep.pay(a, b), State.coins, Upkeep.frac])
    }
    const snap = Upkeep.snapshot()
    const settle = Upkeep.settle()
    Upkeep.reset()
    Upkeep.restore(JSON.parse(JSON.stringify(snap)))
    out.push({ log, total: Upkeep.total(), settle, snap: Upkeep.snapshot(), stat: State.stats.upkeep, fund: Upkeep.fund() })
  }
  return out
}
const lua = runLua(`
local S = require('Game.State'); local R = require('Game.Run'); local C = require('Game.Config'); local U = require('Game.Upkeep')
local scripts = ${toLua(scripts)}
local out = {}
for i, s in ipairs(scripts) do
  R.Reset(C.Contracts[s.id]); U.Reset(); S.stats.upkeep = 0
  S.coins = s.budget
  local log = {}
  for _, st in ipairs(s.steps) do
    if st[1] == 'coins' then S.coins = S.coins + st[2]
    else log[#log + 1] = { U.Pay(st[2], st[3]), S.coins, U.frac } end
  end
  local snap = U.Snapshot()
  local settle = U.Settle()
  U.Reset()
  U.Restore(snap)
  out[i] = { log = log, total = U.Total(), settle = settle, snap = U.Snapshot(), stat = S.stats.upkeep, fund = U.Fund() }
end
print(json(out))`)
close(runTs(), lua, 'upkeep')

// 没有 Run.def 时（首页背景以前的老路径）按 Contract.def 取价
Run.def = null
Contract.setup('lv40', null, null)
assert.equal(Upkeep.packPrice(), Run.packPrice(CONTRACTS.lv40))
let fails = 0
for (const s of runTs()) fails += s.log.filter(l => !l[0]).length
assert.ok(fails > 10, '用例里要有付不起的')
console.log(`upkeep ok：81 单系数 / 包价一致；${scripts.length} 段扣费序列（${scripts.reduce((n, s) => n + s.steps.length, 0)} 步）逐笔一致`)
