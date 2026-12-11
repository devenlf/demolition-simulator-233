// 对拍：State + Run 的一局流程（同一串操作在原版和 TS 各跑一遍，每步比返回值和本单状态）：
// 接单 / 开工 / 补给 / 买工具 / 升等级 / 通用升级 / 差价 / 补差价买 / 免费升级 / 试用 / 渣土袋 / 各种倍率 / 合同记录 / 资质 / 中途存档；
// 再比存档：Save 写出的对象、Load 读脏数据（未知合同、字符串数字、下线广告点位、坏的按键布局）后的结果、TS 的 JSON 往返。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/state', 'assets/scripts/game/run', 'assets/scripts/game/ads', 'assets/scripts/game/config-fn'])
const { State, Run, toolDef, setSaveSink, SAVE_KEY, CONTRACTS } = M

// ---------------------------------------------------------------- 操作序列（[操作, ...参数]）
const ops = [
  ['reset', 'oldhouse'], ['begin'], ['coins'], ['buyTool', 'crowbar'], ['buyTool', 'drill'], ['addCoins', 3000], ['buyTool', 'drill'],
  ['buyTool', 'drill'], ['buyTool', 'excavator'], ['buyTool', 'dynamite'], ['toolLevelCost', 'drill'], ['buyToolLevel', 'drill'],
  ['buyToolLevel', 'drill'], ['buyToolLevel', 'hammer'], ['buyToolLevel', 'sledge'], ['buyUpgrade', 'strength'], ['buyUpgrade', 'bag'],
  ['buyUpgrade', 'nope'], ['upgradeNextCost', 'helmet'], ['canAfford'], ['shortfall', 'cutter'], ['shortfall', 'drill'], ['shortfall', 'ball'],
  ['adGap', 'cutter', 0.2], ['spend', 100000], ['adGap', 'jackhammer', 0.2], ['adGap', 'jackhammer'], ['canFreeLevel', 'weapon', 'drill'],
  ['grantFreeLevel', 'weapon', 'drill'], ['grantFreeLevel', 'upgrade', 'helmet'], ['grantFreeLevel', 'upgrade', 'helmet'],
  ['grantFreeLevel', 'upgrade', 'helmet'], ['grantFreeLevel', 'upgrade', 'helmet'], ['canFreeLevel', 'upgrade', 'helmet'],
  ['setTrial', 'ad_rocket'], ['hasTool', 'ad_rocket'], ['toolVisible', 'ad_rocket'], ['toolVisible', 'cutter'], ['toolVisible', 'dynamite'],
  ['toolUnlocked', 'ball'], ['toolUnlocked', 'cutter'], ['unlockText', 'ball'], ['nextLocked'], ['touch', 'sledge'], ['touch', 'drill'],
  ['touch', 'ad_rocket'], ['mults', 'drill'], ['mults', 'vac_basic'], ['mults', 'ad_rocket'],
  ['addToBag', 3.5, 'brick', 2], ['addToBag', 1.25, 'wood', 1], ['addToBag', 9, 'steel', 4], ['addToBag', 2, 'brick'],
  ['take', 3], ['take', 1], ['take', 1], ['bagFull'], ['take', 1], ['take', 1],
  ['snapshot'], ['grantSupplyAd'], ['grantSupplyAd'], ['grantDaily'], ['grantDaily'], ['end'],
  ['reset', 'lv62'], ['grantSupplyAd'], ['begin'], ['grantDaily'], ['coins'], ['nextLocked'], ['canAfford'], ['addCoins', 1e6],
  ['buyTool', 'ad_plasma'], ['setTrial', 'ad_plasma'], ['setTrial', 'ad_pulse'], ['buyTool', 'ad_pulse'], ['hasTool', 'ad_pulse'],
  ['restore', {
    coins: '1234', owned: ['ball', 'nope', 7], toolLv: { ball: 99, longarm: 3 }, up: { strength: '4', bag: 99 }, tool: 'ball',
    bag: { count: 3.7, value: 12.5, byMat: { brick: 3 } }, supplyAd: true, budget: 55.9, spent: '7',
  }],
  ['snapshot'],
  ['record', 'shack', 1, 170.5], ['record', 'shack', 3, 150, true, true], ['record', 'shack', 2, 120], ['bonusPaid', 'shack'],
  ['record', 'bungalow', 0, 99], ['bonusPaid', 'bungalow'], ['recordNet', 'shack', true, 333.7], ['recordNet', 'shack', true, 100],
  ['recordNet', 'bungalow', false, 500], ['addNet', -50.5], ['addNet', 1000], ['rank'], ['unlocked', 'shop'], ['unlocked', 'lv80'],
  ['record', 'shop', 3, 200], ['record', 'oldhouse', 3, 200], ['rank'], ['unlocked', 'villa'], ['unlocked', 'zzz'],
  ['reset', 'training'], ['begin'], ['coins'], ['buyTool', 'sledge'], ['canAfford'],
]

// ---------------------------------------------------------------- TS 解释器
function runTs() {
  const picks = []
  State.randInt = (lo, hi) => {
    const v = picks.shift()
    assert.ok(v >= lo && v <= hi, `randInt ${lo}..${hi} 拿到 ${v}`)
    return v
  }
  const digest = () => ({
    coins: State.coins, owned: Object.keys(State.owned).filter(k => State.owned[k]).sort(), toolLv: { ...State.toolLv }, up: { ...State.up },
    tool: State.tool, recent: [...State.recentTools], trial: State.trialTool ?? undefined,
    bag: { count: State.bag.count, value: State.bag.value, cells: State.bag.cells, byMat: { ...State.bag.byMat } },
    run: { active: Run.active, supplyAd: Run.supplyAd, supplyDaily: Run.supplyDaily, budget: Run.budget, spent: Run.spent },
  })
  const pair = (t) => ({ a: t[0], b: t[1], c: t[2] })
  const one = (op, a, b, c, d) => {
    switch (op) {
      case 'reset': return void Run.reset(CONTRACTS[a])
      case 'begin': return void Run.begin()
      case 'end': return void Run.end()
      case 'grantDaily': return Run.grantDaily()
      case 'grantSupplyAd': return Run.grantSupplyAd()
      case 'coins': return State.coins
      case 'addCoins': return void State.addCoins(a)
      case 'spend': return State.spend(a)
      case 'buyTool': return State.buyTool(a)
      case 'toolLevelCost': return State.toolLevelCost(a)
      case 'buyToolLevel': return pair(State.buyToolLevel(a))
      case 'buyUpgrade': return State.buyUpgrade(a)
      case 'upgradeNextCost': return State.upgradeNextCost(a)
      case 'canAfford': return State.canAffordSomething()
      case 'shortfall': return pair(State.toolShortfall(a))
      case 'adGap': return pair(State.buyToolAdGap(a, b))
      case 'canFreeLevel': return State.canFreeLevel(a, b)
      case 'grantFreeLevel': return State.grantFreeLevel(a, b)
      case 'setTrial': return void State.setTrialTool(a ?? null)
      case 'hasTool': return State.hasTool(a)
      case 'toolVisible': return State.toolVisible(a)
      case 'toolUnlocked': return pair(State.toolUnlocked(a))
      case 'unlockText': return State.toolUnlockText(a)
      case 'nextLocked': return State.nextLockedTool()?.id
      case 'touch': return void State.touchTool(a)
      case 'mults': {
        const t = toolDef(a)
        return {
          dmg: State.damageMul(), spd: State.speedMul(), stun: State.stunMul(), mag: State.magnetR(), cap: State.bagCap(),
          gr: State.grinderRate(), gp: State.grinderPriceMul(), tb: State.toolBoost(t), vb: State.vacBoost(t), lv: State.toolLevel(a),
          lve: State.toolLevelEff(a), tier: State.toolTier(a), trial: State.isTrialTool(a),
        }
      }
      case 'addToBag': return void State.addToBag(a, b, c)
      case 'take': picks.push(a); return pair(State.takeFromBag())
      case 'bagFull': return State.bagFull()
      case 'snapshot': return Run.snapshot()
      case 'restore': return void Run.restore(a)
      case 'record': return State.recordContract(a, b, c, d, arguments[5])
      case 'bonusPaid': return pair(State.bonusPaid(a))
      case 'recordNet': return State.recordNet(a, b, c)
      case 'addNet': return void State.addNet(a)
      case 'rank': { const [x, y, z] = State.rank(); return { a: x, b: y, c: z, total: State.totalStars(), done: State.completedCount(), wealth: State.wealth() } }
      case 'unlocked': return pair(State.contractUnlocked(a))
    }
    throw new Error('未知操作 ' + op)
  }
  return ops.map(o => ({ op: o[0], r: one(...o), s: digest() }))
}

// ---------------------------------------------------------------- 原版解释器
function runLuaOps() {
  return runLua(`
local S = require('Game.State'); local R = require('Game.Run'); local C = require('Game.Config'); require('Game.AdService')
local picks = {}
math.random = function(lo, hi) local v = table.remove(picks, 1); assert(v >= lo and v <= hi); return v end
local function keys(t) local o = {} for k, v in pairs(t) do if v then o[#o + 1] = k end end table.sort(o) return o end
local function copy(t) local o = {} for k, v in pairs(t) do o[k] = v end return o end
local function digest()
  local b = S.bag
  return { coins = S.coins, owned = keys(S.owned), toolLv = copy(S.toolLv), up = copy(S.up), tool = S.tool, recent = copy(S.recentTools),
    trial = S.trialTool, bag = { count = b.count, value = b.value, cells = b.cells, byMat = copy(b.byMat) },
    run = { active = R.active, supplyAd = R.supplyAd, supplyDaily = R.supplyDaily, budget = R.budget, spent = R.spent } }
end
local function pair(a, b, c) return { a = a, b = b, c = c } end
local ops = ${toLua(ops)}
local out = {}
for i, o in ipairs(ops) do
  local op, a, b, c, d, e = o[1], o[2], o[3], o[4], o[5], o[6]
  local r
  if op == 'reset' then R.Reset(C.Contracts[a])
  elseif op == 'begin' then R.Begin()
  elseif op == 'end' then R.End()
  elseif op == 'grantDaily' then r = R.GrantDaily()
  elseif op == 'grantSupplyAd' then r = R.GrantSupplyAd()
  elseif op == 'coins' then r = S.coins
  elseif op == 'addCoins' then S.AddCoins(a)
  elseif op == 'spend' then r = S.Spend(a)
  elseif op == 'buyTool' then r = S.BuyTool(a)
  elseif op == 'toolLevelCost' then r = S.ToolLevelCost(a)
  elseif op == 'buyToolLevel' then r = pair(S.BuyToolLevel(a))
  elseif op == 'buyUpgrade' then r = S.BuyUpgrade(a)
  elseif op == 'upgradeNextCost' then r = S.UpgradeNextCost(a)
  elseif op == 'canAfford' then r = S.CanAffordSomething()
  elseif op == 'shortfall' then r = pair(S.ToolShortfall(a))
  elseif op == 'adGap' then r = pair(S.BuyToolAdGap(a, b))
  elseif op == 'canFreeLevel' then r = S.CanFreeLevel(a, b)
  elseif op == 'grantFreeLevel' then r = S.GrantFreeLevel(a, b)
  elseif op == 'setTrial' then S.SetTrialTool(a)
  elseif op == 'hasTool' then r = S.HasTool(a)
  elseif op == 'toolVisible' then r = S.ToolVisible(a)
  elseif op == 'toolUnlocked' then r = pair(S.ToolUnlocked(a))
  elseif op == 'unlockText' then r = S.ToolUnlockText(a)
  elseif op == 'nextLocked' then local t = S.NextLockedTool(); r = t and t.id or nil
  elseif op == 'touch' then S.TouchTool(a)
  elseif op == 'mults' then
    local t = S.ToolDef(a)
    r = { dmg = S.DamageMul(), spd = S.SpeedMul(), stun = S.StunMul(), mag = S.MagnetR(), cap = S.BagCap(), gr = S.GrinderRate(),
      gp = S.GrinderPriceMul(), tb = { S.ToolBoost(t) }, vb = { S.VacBoost(t) }, lv = S.ToolLevel(a), lve = S.ToolLevelEff(a),
      tier = S.ToolTier(a), trial = S.IsTrialTool(a) }
  elseif op == 'addToBag' then S.AddToBag(a, b, c)
  elseif op == 'take' then picks[#picks + 1] = a; r = pair(S.TakeFromBag())
  elseif op == 'bagFull' then r = S.BagFull()
  elseif op == 'snapshot' then r = R.Snapshot()
  elseif op == 'restore' then R.Restore(a)
  elseif op == 'record' then r = S.RecordContract(a, b, c, d, e)
  elseif op == 'bonusPaid' then r = pair(S.BonusPaid(a))
  elseif op == 'recordNet' then r = S.RecordNet(a, b, c)
  elseif op == 'addNet' then S.AddNet(a)
  elseif op == 'rank' then local x, y, z = S.Rank(); r = { a = x, b = y, c = z, total = S.TotalStars(), done = S.CompletedCount(), wealth = S.Wealth() }
  elseif op == 'unlocked' then r = pair(S.ContractUnlocked(a))
  else error('未知操作 ' .. op) end
  out[i] = { op = op, r = r, s = digest() }
end
print(json(out))
`)
}

const ts = runTs()
const lu = runLuaOps()
assert.equal(ts.length, lu.length)
for (let i = 0; i < ts.length; i++) {
  const a = JSON.parse(JSON.stringify(ts[i])), b = lu[i]
  // Lua 的空表编成 {}：数组字段对齐一下
  for (const k of ['owned', 'recent']) if (!Array.isArray(b.s[k])) b.s[k] = []
  if (b.r && b.r.owned && !Array.isArray(b.r.owned)) b.r.owned = []
  close(a, b, `#${i + 1} ${ops[i][0]}(${ops[i].slice(1).map(x => JSON.stringify(x)).join(', ')})`)
}

// ---------------------------------------------------------------- 存档：Save 写出的对象
const dirty = {
  v: 3,
  stats: { cells: '1234', earned: 55.5, blasts: 8, crates: 3, weird: 'x', netSum: -20 },
  contracts: {
    shack: { stars: '3', best: 61.25, runs: 4, net: 999.9, b2: true, b3: 'yes' },
    lv40: { stars: 2.7, best: 'bad', runs: 1 },
    gone: { stars: 3 }, bungalow: 'oops',
  },
  achieved: { first_job: true, big_hit: false, combo: 1 },
  tutorialDone: true,
  tutorialAsked: true,
  rankPending: { shack: true },
  unlockAll: 'no',
  pad: { sens: 9, floating: false, layout: { hit: { ax: 'r', ay: 'b', x: '12', y: 30, size: 'big' }, bad: 3 } },
  ads: { day: 20431.9, counts: { crate_boost: '2', settle_double: 3, overtime: -1, tool_short: 1.6 } },
  daily: { day: '20431', used: 1 },
  crates: { miss: '2.9' },
}

function freshTs() {
  State.stats = M.newStats(); State.contracts = {}; State.achieved = {}; State.tutorialDone = false; State.tutorialAsked = false; State.unlockAll = false
  State.pad = { layout: {}, sens: 1.0, floating: true }; State.ads = { day: 0, counts: {} }; State.daily = { day: 0, used: false }
  State.crates = { miss: 0 }
}
freshTs()
assert.equal(State.load(dirty), true)
const tsSaved = State.toSave()

const luaSaved = runLua(`
local S = require('Game.State'); require('Game.AdService')
local CAP
cjson = { encode = function(t) CAP = t; return 'x' end, decode = function() return ${toLua(dirty)} end }
FILE_READ, FILE_WRITE = 0, 1
File = function() return { IsOpen = function() return true end, WriteString = function() end, ReadString = function() return 'x' end, Close = function() end } end
fileSystem = { FileExists = function() return true end }
S.Load()
S.Save()
print(json(CAP))
`)
delete luaSaved.rankPending // 233 版没有云排行榜，不存待传
delete luaSaved.v
const tsCmp = JSON.parse(JSON.stringify(tsSaved))
delete tsCmp.v
close(tsCmp, luaSaved, 'Load 脏数据后 Save')

// TS 的 JSON 往返：写出 → 读回 → 再写出一样
let sunk = null
setSaveSink((key, data) => { assert.equal(key, SAVE_KEY); sunk = JSON.stringify(data); return true })
State.dirty = true
State.save()
assert.equal(State.dirty, false)
freshTs()
State.load(sunk)
assert.deepEqual(State.toSave(), JSON.parse(sunk))
// 坏档不动现有数据
assert.equal(State.load('{bad json'), false)
assert.equal(State.load([1, 2]), false)
assert.equal(State.contracts.shack.stars, 3)
// 8 秒一存
State.dirty = true
sunk = null
State.tick(7.9)
assert.equal(sunk, null)
State.tick(0.2)
assert.ok(sunk)
// 重置进度：跨合同记录全清，操作设置不清
State.pad.sens = 1.7
State.reset()
assert.deepEqual(State.contracts, {})
assert.equal(State.pad.sens, 1.7)
assert.equal(State.tool, 'hammer')
setSaveSink(null)
console.log(`state ok：${ops.length} 步操作逐步和原版一致；存档读脏数据 / 写出 / JSON 往返一致`)
