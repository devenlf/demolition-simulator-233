// 对拍：限时道具叠加（同类只延长、封顶 180 / 看过广告 300）、倒计时、立即生效（加时沙漏）、效果倍率、界面列表、存档往返（含脏数据）；
// 成就判定（同一组统计 / 合同记录下原版和 TS 达成的成就和顺序一样）
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/buffs', 'assets/scripts/game/achieve', 'assets/scripts/game/state'])
const { Buffs, Achieve, State, newStats } = M

let seed = 99
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const ids = ['speed', 'power', 'noload', 'double', 'magnet', 'free', 'hourglass', 'crit', 'nope']
const steps = []
for (let k = 0; k < 300; k++) {
  const u = rnd()
  if (u < 0.5) steps.push(['add', ids[Math.floor(rnd() * ids.length)], Math.floor(rnd() * 80) - 5, rnd() < 0.2])
  else if (u < 0.85) steps.push(['tick', Math.floor(rnd() * 400) / 10])
  else if (u < 0.92) steps.push(['snap'])
  else if (u < 0.95) steps.push(['clear'])
  else steps.push(['restore', [{ id: 'power', remain: 999, total: 5, ad: true }, { id: 'hourglass', remain: 10 }, { id: 'speed', remain: -1 },
    { id: 'crit', remain: 12.5 }, 'junk', { id: 'zzz', remain: 3 }, { id: 'free', remain: 400 }]])
}

function runTs() {
  const instants = []
  Buffs.onInstant = (id, sec) => instants.push([id, sec])
  Buffs.clear()
  const out = []
  for (const [op, a, b, c] of steps) {
    let r
    if (op === 'add') r = Buffs.add(a, b, c)
    else if (op === 'tick') Buffs.tick(a)
    else if (op === 'snap') { const s = Buffs.snapshot().sort((x, y) => (x.id < y.id ? -1 : 1)); Buffs.restore(JSON.parse(JSON.stringify(s))); r = s }
    else if (op === 'clear') Buffs.clear()
    else if (op === 'restore') Buffs.restore(a)
    out.push({
      r, list: Buffs.list(), n: Buffs.count(),
      fx: [Buffs.moveMul(), Buffs.swingMul(), Buffs.damageMul(), Buffs.ignoreLoad(), Buffs.priceMul(), Buffs.critMul(), Buffs.magnetRange(), Buffs.freeUpkeep(),
        Buffs.remain('power'), Buffs.active('free')],
    })
  }
  return { out, instants }
}
const lua = runLua(`
local B = require('Game.Buffs')
local instants = {}
B.onInstant = function(id, sec) instants[#instants + 1] = { id, sec } end
B.Clear()
local steps = ${toLua(steps)}
local out = {}
for i, st in ipairs(steps) do
  local op, a, b, c = st[1], st[2], st[3], st[4]
  local r
  if op == 'add' then r = B.Add(a, b, c)
  elseif op == 'tick' then B.Tick(a)
  elseif op == 'snap' then local s = B.Snapshot(); table.sort(s, function(x, y) return x.id < y.id end); B.Restore(s); r = s
  elseif op == 'clear' then B.Clear()
  elseif op == 'restore' then B.Restore(a) end
  out[i] = { r = r, list = B.List(), n = B.Count(),
    fx = { B.MoveMul(), B.SwingMul(), B.DamageMul(), B.IgnoreLoad(), B.PriceMul(), B.CritMul(), B.MagnetRange(), B.FreeUpkeep(),
      B.Remain('power'), B.Active('free') } }
end
print(json({ out = out, instants = instants }))`)
const ts = runTs()
for (let i = 0; i < steps.length; i++) {
  const a = JSON.parse(JSON.stringify(ts.out[i])), b = lua.out[i]
  if (!Array.isArray(b.list)) b.list = []
  if (b.r !== undefined && !Array.isArray(b.r) && typeof b.r === 'object') b.r = []
  close(a, b, `#${i} ${JSON.stringify(steps[i]).slice(0, 60)}`)
}
close(ts.instants, Array.isArray(lua.instants) ? lua.instants : [], 'instants')
assert.ok(ts.instants.length > 3)
assert.deepEqual(Buffs.def('crit').order, 8)

// ---------------------------------------------------------------- 成就
const states = [
  { stats: {}, contracts: {} },
  { stats: { contracts: 1, bestHit: 29, bigCollapse: 300, bestCombo: 49 }, contracts: { shack: { stars: 2 } } },
  { stats: { bestHit: 30, bestCombo: 50, perfectClear: 1, safes: 3, cleanPrecision: 1, toppleZone: 1, blasts: 8, cells: 50000 },
    contracts: { shack: { stars: 3 } } },
  { stats: { blasts: 7, cells: 49999.5 }, contracts: Object.fromEntries(['shack', 'bungalow', 'shop', 'oldhouse', 'villa', 'tube', 'factory', 'mall',
    'chimney', 'tower', 'row', 'corner', 'village', 'estate', 'compound'].map(id => [id, { stars: 3 }])) },
]
const achTs = states.map(s => {
  State.stats = { ...newStats(), ...s.stats }
  State.contracts = JSON.parse(JSON.stringify(s.contracts))
  State.achieved = {}
  const got = Achieve.check().map(a => a.id)
  const again = Achieve.check().map(a => a.id)
  return { got, again, prog: Achieve.progress() }
})
const achLua = runLua(`
local S = require('Game.State'); local A = require('Game.Achieve')
S.Save = function() end
local states = ${toLua(states)}
local out = {}
for i, s in ipairs(states) do
  S.stats = { cells = 0, earned = 0, walls = 0, bestCombo = 0, bigCollapse = 0, safes = 0, blasts = 0, contracts = 0, bestHit = 0,
    perfectClear = 0, toppleZone = 0, cleanPrecision = 0, stuns = 0, upkeep = 0, netSum = 0 }
  for k, v in pairs(s.stats) do S.stats[k] = v end
  S.contracts = s.contracts
  S.achieved = {}
  local got, again = {}, {}
  for _, a in ipairs(A.Check(S)) do got[#got + 1] = a.id end
  for _, a in ipairs(A.Check(S)) do again[#again + 1] = a.id end
  out[i] = { got = got, again = again, prog = { A.Progress(S) } }
end
print(json(out))`)
achLua.forEach(o => { for (const k of ['got', 'again']) if (!Array.isArray(o[k])) o[k] = [] })
close(achTs, achLua, 'achieve')
assert.equal(achTs[2].got.length, 9)
console.log(`buffs ok：${steps.length} 步叠加 / 倒计时 / 存档逐步一致；成就 ${states.length} 组判定一致`)
