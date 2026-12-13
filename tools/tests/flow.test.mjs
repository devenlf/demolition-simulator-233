// main.lua 里抽出来的规则（game/flow.ts）：
//   工具栏直接买（钱够买下 / 钱不够弹「金币不够」/ 已有·炸药·本段不卖不管）、收回试用武器换回哪把、炸药许可、
//   付耗材（试用 / 免耗材道具不收、付不起白挥 + 限频提示 + 弹免耗材补给条）、炸药点火 / 贴包查钱、
//   满袋黑洞炮压缩折现、粉碎机 / 道具 / 保险箱进账、换单二次确认、首页背景挑哪单（对拍原版）、自由拆、每秒查成就和称号。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua } from './_lua.mjs'

const M = await load(['assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/run', 'assets/scripts/game/contract',
  'assets/scripts/game/upkeep', 'assets/scripts/game/buffs', 'assets/scripts/game/ads', 'assets/scripts/game/hooks', 'assets/scripts/game/records',
  'assets/scripts/game/resume', 'assets/scripts/game/config-fn'])
const { Flow, State, Run, Contract, Upkeep, Buffs, AdService, AdOffers, Records, Resume, setHooks, CONTRACTS, CONTRACT_ORDER, toolDef, CFG } = M

const toasts = []
const events = []
const floats = []
setHooks({ toast: (t, k) => toasts.push([t, k]), logEvent: (e, p) => events.push([e, p]), float: (p, t) => floats.push(t) })
AdService.provider = async () => ({ ok: true })
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } }
State.ads = { day: AdService.todayKey(), counts: {} }

function start(id) {
  Flow.prepareContract(id)
  Contract.setup(id, null, () => ({ total: 1000, gone: 100, mainTotal: 1000, mainGone: 100 }))
  return Flow.beginContract()
}

// ---------------------------------------------------------------- 工具栏直接买 / 金币不够
start('villa') // 第 2 段：大锤 · 撬棍 · 电锤 · 风镐 · 切割机 · 吸渣机
State.coins = 0
assert.equal(Flow.tryBuyFromBar('sledge'), 'none', '已有')
assert.equal(Flow.tryBuyFromBar('dynamite'), 'none', '炸药不是商品')
assert.equal(Flow.tryBuyFromBar('ball'), 'none', '本段不卖')
assert.equal(Flow.tryBuyFromBar('drill'), 'short', '钱不够 → 弹「金币不够」')
assert.equal(State.owned.drill, undefined)
const si = Flow.shortInfo('drill')
assert.deepEqual([si.price, si.have, si.gap, si.canAd], [Run.toolPrice('drill'), 0, Run.toolPrice('drill'), false])
State.coins = Run.toolPrice('drill')
assert.equal(Flow.tryBuyFromBar('drill'), 'bought')
assert.equal(State.coins, 0)
assert.equal(State.tool, 'drill')
const tb = events.filter(e => e[0] === 'tool_buy').pop()[1]
assert.deepEqual([tb.id, tb.via, tb.price, tb.contract], ['drill', 'bar', Run.toolPrice('drill'), 'villa'])
assert.ok(floats.pop().startsWith('−'), '飘字只写花了多少（原版 bbb1d77 删掉「买下X」）')
assert.equal(Records.data.tools.drill, true)
assert.equal(Flow.shortInfo('drill'), null, '已经有了不弹')
// 工具棚买 / 升级 / 通用升级
State.coins = 1e6
assert.equal(Flow.buyFromShop('jackhammer'), true)
assert.equal(Flow.buyFromShop('jackhammer'), false)
for (let i = 0; i < 9; i++) Flow.buyToolLevel('jackhammer')
assert.equal(State.toolLevel('jackhammer'), 10)
assert.deepEqual(Flow.buyToolLevel('jackhammer'), [false, '已满级'])
assert.equal(Records.data.flags.maxLevel, true)
assert.equal(Flow.buyUpgrade('bag'), true)
assert.equal(events.filter(e => e[0] === 'upgrade_level').pop()[1].lv, 1)

// ---------------------------------------------------------------- 收回试用武器（原版 main.reclaimTrial）
function reclaimCase(recent, owned, tool, room) {
  start('lv30')
  for (const t of owned) State.owned[t] = true
  State.recentTools = recent.slice()
  State.setTrialTool('ad_rocket')
  State.tool = tool
  const r = Flow.reclaimTrial(room === undefined ? undefined : () => room)
  return { r: r ?? '', tool: State.tool, trial: State.trialTool ?? '' }
}
const rcases = [
  [['excavator', 'shears', 'sledge'], ['excavator', 'shears'], 'ad_rocket', false],
  [['excavator', 'shears', 'sledge'], ['excavator', 'shears'], 'ad_rocket', true],
  [['dynamite', 'ad_rocket', 'shears'], ['shears', 'dynamite'], 'ad_rocket', true],
  [['ball'], [], 'ad_rocket', true],
  [['shears'], ['shears'], 'shears', true],
]
const rts = rcases.map(c => reclaimCase(...c))
const rlua = runLua(`
local S = require('Game.State'); local R = require('Game.Run'); local C = require('Game.Config')
local out = {}
for i, c in ipairs(${toLua(rcases)}) do
  R.Reset(C.Contracts.lv30)
  for _, t in ipairs(c[2]) do S.owned[t] = true end
  S.recentTools = {} for k, v in ipairs(c[1]) do S.recentTools[k] = v end
  S.SetTrialTool('ad_rocket')
  S.tool = c[3]
  local room = c[4]
  -- main.lua 第 1264–1282 行（去掉 Tools / Player / 埋点）
  local id = S.trialTool
  local r = ''
  S.SetTrialTool(nil)
  if S.tool == id then
    local entry = R.Entry()
    local fallback = entry
    for _, t in ipairs(S.recentTools or {}) do
      if t ~= id and S.owned[t] and t ~= 'dynamite' then fallback = t; break end
    end
    local fd = S.ToolDef(fallback)
    if fd and fd.vehicle and not room then fallback, fd = entry, S.ToolDef(entry) end
    S.tool = fallback
    r = fallback
  end
  out[i] = { r = r, tool = S.tool, trial = S.trialTool or '' }
end
print(json(out))`)
assert.deepEqual(rts, rlua)

// ---------------------------------------------------------------- 炸药许可
start('tower')
assert.equal(Flow.blastAllowed(), true)
start('lv28')
assert.equal(Flow.blastAllowed(), true, '分段起爆')
start('villa')
assert.equal(Flow.blastAllowed(), false)
start('octagon')
Flow.settleContract('settle')
assert.equal(Flow.blastAllowed(), true, '爆破单收工后自由拆照样能用')
Flow.enterFreeMode()
assert.equal(Contract.state, 'free')
assert.equal(Flow.blastAllowed(), true)

// ---------------------------------------------------------------- 付耗材
start('lv30')
State.coins = 0
const drill = toolDef('excavator')
const shears = toolDef('shears')
toasts.length = 0
assert.equal(Flow.payUpkeep(toolDef('sledge'), null), true, '大锤没有耗材')
assert.equal(Flow.payUpkeep(shears, null), false, '付不起白挥')
assert.equal(Flow.payUpkeep(shears, null), false)
assert.equal(toasts.filter(t => t[0].startsWith('付不起')).length, 1, '提示限频')
assert.equal(AdOffers.bannerKind(), 'free_upkeep', '弹免耗材补给条')
Flow.update(3.6)
assert.equal(Flow.payUpkeep(shears, null), false)
assert.equal(toasts.filter(t => t[0].startsWith('付不起')).length, 2)
State.setTrialTool('shears')
assert.equal(Flow.payUpkeep(shears, null), true, '试用武器免耗材')
State.setTrialTool(null)
Buffs.add('free', 10)
assert.equal(Flow.payUpkeep(drill, null), true, '免耗材道具')
Buffs.clear()
State.coins = 10000
floats.length = 0
assert.equal(Flow.payUpkeep(shears, { x: 0, y: 0, z: 0 }), true)
assert.equal(State.coins, 10000 - Math.floor(shears.upkeep.per * Upkeep.scale()))
assert.ok(floats[0].startsWith('电费 -'))
// 炸药
start('tower')
const pack = Upkeep.packPrice()
State.coins = pack * 2
assert.equal(Flow.canPlaceCharge(2), true)
assert.equal(Flow.canPlaceCharge(3), false)
assert.equal(Flow.payCharges(3), null, '付不起不点火')
assert.equal(State.coins, pack * 2)
assert.equal(Flow.payCharges(2), ` · 炸药 2 包 -${M.formatNum(pack * 2)}`)
assert.equal(State.coins, 0)
Buffs.add('free', 30)
assert.equal(Flow.payCharges(5), ' · 免耗材道具：5 包炸药不收钱')
assert.equal(Flow.canPlaceCharge(99), true)
Buffs.clear()
assert.equal(Flow.payCharges(0), '')

// ---------------------------------------------------------------- 进账
start('lv30')
State.coins = 0
State.up.bag = 0
for (let i = 0; i < State.bagCap(); i++) State.addToBag(1, 'brick', 1)
assert.equal(Flow.onCollect(100, 'rc', 4, toolDef('vac_mid')), 'bagged', '不是黑洞炮：照样进袋（袋满由调用方拦）')
assert.equal(Flow.onCollect(100, 'rc', 4, toolDef('vac_pro')), 'compressed')
assert.equal(State.coins, Math.max(1, Math.floor(100 * State.grinderPriceMul() * 0.85 + 0.5)))
assert.equal(Contract.delivered, 4)
Flow.onGrinderPayout(500)
Flow.onGrinderFeed(10)
assert.deepEqual([Contract.debris, Contract.delivered], [500, 14])
assert.equal(Flow.onPropBreak(30, false), 0, '读档重摆的道具不给现金')
assert.equal(Flow.onPropBreak(30, true), 30)
assert.equal(State.stats.props >= 2, true)
const safes0 = State.stats.safes
assert.equal(Flow.onSafeCells(3, 1, true), 3 * CFG.Materials.safe.loot)
assert.equal(State.stats.safes, safes0 + 1)

// ---------------------------------------------------------------- 换单二次确认、首页背景
start('lv30')
toasts.length = 0
assert.equal(Flow.boardPick('lv31'), 'confirm')
assert.equal(Flow.boardPick('lv31'), 'start', '3 秒内再点一次')
assert.equal(Flow.boardPick('lv32'), 'confirm')
Flow.update(3.1)
assert.equal(Flow.boardPick('lv32'), 'confirm', '过了 3 秒要重新确认')
Contract.abandon()
assert.equal(Flow.boardPick('lv32'), 'start', '没在干直接接')
const recSets = [{}, { shack: { stars: 1 } }, Object.fromEntries(CONTRACT_ORDER.slice(0, 12).map(id => [id, { stars: 3 }])),
  Object.fromEntries(CONTRACT_ORDER.slice(0, 30).map(id => [id, { stars: 2 }]))]
const bgTs = recSets.map(c => { State.contracts = JSON.parse(JSON.stringify(c)); State.unlockAll = false; return Flow.homeBackdropContract() })
State.unlockAll = true
bgTs.push(Flow.homeBackdropContract())
State.unlockAll = false
const bgLua = runLua(`
local S = require('Game.State'); local C = require('Game.Config')
local out = {}
local sets = ${toLua(recSets)}
sets[#sets + 1] = 'all'
for i, c in ipairs(sets) do
  if c == 'all' then S.unlockAll = true else S.contracts = c; S.unlockAll = false end
  -- main.lua 第 1579–1583 行
  local bg = C.ContractOrder[1]
  for _, id in ipairs(C.ContractOrder) do
    local d = C.Contracts[id]
    if d and d.building and S.ContractUnlocked(id) then bg = id end
  end
  out[i] = bg
end
print(json(out))`)
assert.deepEqual(bgTs, bgLua)
assert.equal(Flow.prepareHomeBackdrop(), bgTs[3])
assert.equal(Run.def.id, bgTs[3])
assert.equal(Contract.state, 'none')

// ---------------------------------------------------------------- 每秒查成就 / 称号；加时沙漏
State.contracts = {}
State.achieved = {}
State.stats = M.newStats()
Records.data = M.emptyRecords()
start('shack')
Flow.noteHit(35)
let u = Flow.update(0.5)
assert.deepEqual(u, { achievements: [], titles: [] })
u = Flow.update(0.6)
assert.deepEqual(u.achievements.map(a => a.id), ['big_hit'])
Flow.noteCells(20000)
Flow.update(1)
assert.equal(Records.isUnlocked('D01'), true)
const t0 = Contract.timeLeft
Buffs.add('hourglass', 60)
assert.equal(Contract.timeLeft, t0 + 60, '加时沙漏：工期 +60 秒')
// 合同条
const hud = Flow.contractHud()
assert.equal(hud.title, '路边小平房')
assert.equal(hud.met, false)

// ---------------------------------------------------------------- 每帧：工期 / 道具倒计时、达标、超时（救援 / 直接收工）
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } }
start('bungalow')
Buffs.add('speed', 30)
let f = Flow.frame(10, true)
assert.equal(Buffs.remain('speed'), 30, '弹窗时暂停')
f = Flow.frame(10, false)
assert.equal(Buffs.remain('speed'), 20)
assert.equal(f.event, undefined)
Contract.measure = () => ({ total: 1000, gone: 900, mainTotal: 1000, mainGone: 900 })
assert.equal(Flow.frame(0.1, false).event, 'reached')
assert.equal(Flow.frame(0.1, false).event, undefined, '达标只报一次')
Contract.measure = () => ({ total: 1000, gone: 100, mainTotal: 1000, mainGone: 100 })
Contract.timeLeft = 0.05
assert.equal(Flow.frame(0.1, false).event, 'offerOvertime', '没达标、救援能出')
Contract.overtimeUsed = true
assert.equal(Flow.frame(0.1, false).event, 'settleTimeout')
setHooks({ toast: () => {}, logEvent: () => {}, float: () => {} })
console.log('flow ok：工具栏直接买 / 金币不够 / 收回试用（对拍）/ 炸药许可 / 付耗材 / 炸药钱 / 压缩折现 / 进账 / 换单确认 / 首页背景（对拍）/ 每秒查成就称号 / 每帧工期与超时')
