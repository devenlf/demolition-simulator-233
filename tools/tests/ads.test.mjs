// 广告规则：
//   对拍原版 AdService——点位表、无填充判定、失败提示、能不能出（新手期 / 全解锁 / 训练场免费 / 每单 / 每日上限 / 北京时间零点重置 / 没有通道）、
//   看完 / 没看完 / 无填充时的次数、本单次数的存档往返；
//   233 版新增：永久免广告卡只管 crate_weapon / crate_boost（不放视频直接发奖，照样占次数、埋点 via = ad_free），其余点位照旧看视频；
//   AdOffers 各点位发奖：开工补给、今日首单补给、免耗材、超时救援、免费升级、补差价买工具（差额 ≤ 20%）。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/flow', 'assets/scripts/game/ads', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/buffs', 'assets/scripts/game/hooks', 'assets/scripts/game/config-fn'])
const { AdService, AdOffers, PLACEMENTS, State, Run, Contract, Buffs, Flow, setHooks, CONTRACTS } = M

// ---------------------------------------------------------------- 点位表
// 原版 2bf27d7 另有爬塔 7 个点位（AdService.TOWER_PLACEMENTS，tower = true）：233 并进同一张表
const luaPl = runLua(`local A = require('Game.AdService'); local pl = {}
for k, v in pairs(A.PLACEMENTS) do pl[k] = v end
for k, v in pairs(A.TOWER_PLACEMENTS or {}) do pl[k] = v end
print(json({ pl = pl, newbie = A.NEWBIE_CONTRACTS, timeout = A.timeoutSec }))`)
close(PLACEMENTS, luaPl.pl, 'PLACEMENTS')
{
  // 爬塔点位豁免合同新手保护（原版 CanShow：not def.tower and NewbieProtected()）；免广告卡不管它们（用户 2026-12-13 定）
  const keep = [AdService.provider, AdService.allowMock, State.contracts, State.unlockAll, AdService.adFree]
  AdService.provider = async () => ({ ok: true })
  State.contracts = {}
  State.unlockAll = false
  AdService.resetContract()
  assert.equal(AdService.newbieProtected(), true)
  assert.equal(AdService.canShow('overtime'), false, '合同点位新手期不出')
  for (const id of ['tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']) {
    assert.equal(AdService.canShow(id), true, `零合同也能看 ${id}`)
  }
  AdService.adFree = () => true
  for (const id of ['tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']) {
    assert.equal(AdService.coveredByCard(id), false, `免广告卡不管 ${id}`)
  }
  assert.equal(State.adKeys.tower_free_up, true, '读档保留爬塔点位的每日次数')
  ;[AdService.provider, AdService.allowMock, State.contracts, State.unlockAll, AdService.adFree] = keep
  AdService.resetContract()
}
assert.equal(AdService.NEWBIE_CONTRACTS, luaPl.newbie)
assert.equal(AdService.timeoutSec, luaPl.timeout)

// ---------------------------------------------------------------- 操作序列对拍
const DAY = 86400
const ops = [
  ['canShow', 'crate_weapon'], ['failText', 'crate_weapon', 'unavailable'], ['contracts', 1], ['canShow', 'crate_weapon'],
  ['provider', true], ['canShow', 'crate_weapon'], ['canShow', 'nope'], ['show', 'crate_weapon', { success: true }], ['canShow', 'crate_weapon'],
  ['failText', 'crate_weapon', 'unavailable'], ['show', 'crate_weapon', { success: true }], ['remainC', 'crate_weapon'], ['remainC', 'free_upkeep'],
  ['show', 'free_upkeep', { success: false, code: 1004 }], ['show', 'free_upkeep', { success: false, code: -1, msg: 'embed manual close' }],
  ['show', 'free_upkeep', { success: false }], ['show', 'free_upkeep', { success: true }], ['show', 'free_upkeep', { success: true }],
  ['show', 'free_upkeep', { success: true }], ['show', 'free_upkeep', { success: true }], ['remaining', 'free_upkeep'], ['canShow', 'free_upkeep'],
  ['failText', 'free_upkeep', 'unavailable'], ['now', 1 * DAY - 8 * 3600 + 5], ['remaining', 'free_upkeep'], ['canShow', 'free_upkeep'],
  ['show', 'crate_boost', { success: true }], ['show', 'crate_boost', { success: true }], ['show', 'crate_boost', { success: true }],
  ['show', 'crate_boost', { success: true }], ['remainC', 'crate_boost'], ['snapshot'], ['resetContract'], ['remainC', 'crate_boost'],
  ['restore', { crate_boost: '2', overtime: 1.7, gone: 5, 3: 1 }], ['remainC', 'crate_boost'], ['used', 'overtime'], ['canShow', 'overtime'],
  ['unlockAll', true], ['contracts', 0], ['canShow', 'start_supply'], ['unlockAll', false], ['canShow', 'start_supply'],
  ['free', true], ['canShow', 'start_supply'], ['show', 'start_supply', { success: false }], ['used', 'start_supply'], ['free', false],
  ['provider', false], ['contracts', 2], ['canShow', 'tool_short'], ['show', 'tool_short', { success: true }],
  ['failText', 'x', 'code_1004'], ['failText', 'x', 'code_999'], ['failText', 'x', 'timeout'], ['failText', 'x', 'busy'], ['failText', 'x', 'closed'],
  ['noFill', 'unavailable'], ['noFill', 'sdk_rejected'], ['noFill', 'unsupported platform'], ['noFill', 'embed fetch failed'], ['noFill', 'code_1000'],
  ['noFill', 'code_2005'], ['noFill', 'code_-1'], ['noFill', 'code_12x'], ['noFill', 'timeout'], ['noFill', null], ['noFill', 'closed'],
]

function luaReason(res) {
  const ok = res.success === true
  if (ok) return [true, 'success']
  if (res.code != null && res.code !== -1) return [false, 'code_' + res.code]
  return [false, String(res.msg || res.errCode || res.reason || 'closed')]
}

async function runTs() {
  AdService._resetForTest()
  AdService.allowMock = false
  let clock = 0
  AdService.now = () => clock
  State.contracts = {}
  State.unlockAll = false
  State.ads = { day: 0, counts: {} }
  AdService.freeMode = false
  AdService.provider = null
  AdService.adFree = () => false
  const setCompleted = n => { State.contracts = {}; for (let i = 0; i < n; i++) State.contracts[M.CONTRACT_ORDER[i]] = { stars: 1, best: 1, runs: 1 } }
  let next = null
  const out = []
  for (const [op, a, b] of ops) {
    let r
    switch (op) {
      case 'contracts': setCompleted(a); break
      case 'provider': AdService.provider = a ? async () => { const [ok, reason] = luaReason(next); return { ok, reason } } : null; break
      case 'canShow': r = AdService.canShow(a); break
      case 'failText': r = AdService.failText(a, b); break
      case 'show': next = b; { const x = await AdService.show(a); r = { ok: x.ok, reason: x.reason } } break
      case 'remainC': r = AdService.remainingThisContract(a); break
      case 'remaining': r = AdService.remaining(a); break
      case 'used': r = AdService.usedThisContract(a); break
      case 'now': clock = a; break
      case 'snapshot': r = AdService.contractSnapshot(); break
      case 'resetContract': AdService.resetContract(); break
      case 'restore': AdService.restoreContract(a); break
      case 'unlockAll': State.unlockAll = a; break
      case 'free': AdService.freeMode = a; break
      case 'noFill': r = AdService.isNoFill(a ?? undefined); break
    }
    out.push({ r, day: { ...State.ads.counts } })
  }
  return out
}

const lua = runLua(`
local A = require('Game.AdService'); local S = require('Game.State'); local C = require('Game.Config')
S.Save = function() end
A.allowMock = false
local clock = 0
A.now = function() return clock end
S.contracts = {}
S.ads = { day = 0, counts = {} }
local next = nil
local function setCompleted(n) S.contracts = {} for i = 1, n do S.contracts[C.ContractOrder[i]] = { stars = 1, best = 1, runs = 1 } end end
local ops = ${toLua(ops)}
local out = {}
for i, o in ipairs(ops) do
  local op, a, b = o[1], o[2], o[3]
  local r
  if op == 'contracts' then setCompleted(a)
  elseif op == 'provider' then
    if a then sdk = { ShowRewardVideoAd = function(self, cb) cb(next) return true end } else sdk = nil end
  elseif op == 'canShow' then r = A.CanShow(a)
  elseif op == 'failText' then r = A.FailText(a, b)
  elseif op == 'show' then next = b; A.Show(a, function(ok, reason) r = { ok = ok, reason = reason } end)
  elseif op == 'remainC' then r = A.RemainingThisContract(a)
  elseif op == 'remaining' then r = A.Remaining(a)
  elseif op == 'used' then r = A.UsedThisContract(a)
  elseif op == 'now' then clock = a
  elseif op == 'snapshot' then r = A.ContractSnapshot()
  elseif op == 'resetContract' then A.ResetContract()
  elseif op == 'restore' then A.RestoreContract(a)
  elseif op == 'unlockAll' then S.unlockAll = a
  elseif op == 'free' then A.freeMode = a
  elseif op == 'noFill' then r = A.IsNoFill(a) end
  local day = {} for k, v in pairs(S.ads.counts) do day[k] = v end
  out[i] = { r = r, day = day }
end
print(json(out))`)
const ts = await runTs()
for (let i = 0; i < ops.length; i++) {
  const a = JSON.parse(JSON.stringify(ts[i])), b = lua[i]
  if (Array.isArray(b.day)) b.day = {}
  if (Array.isArray(b.r)) b.r = {}
  close(a, b, `#${i + 1} ${JSON.stringify(ops[i])}`)
}

// ---------------------------------------------------------------- 233 版：永久免广告卡
const events = []
setHooks({ logEvent: (e, p) => events.push([e, p]) })
AdService._resetForTest()
let calls = 0
let card = false
AdService.provider = async () => { calls++; return { ok: true } }
AdService.adFree = () => card
AdService.freeMode = false
State.unlockAll = false
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } }
State.ads = { day: AdService.todayKey(), counts: {} }
card = true
let r = await AdService.show('crate_weapon', { contract: 'lv30' })
assert.deepEqual([r.ok, r.reason, r.via, calls], [true, 'ad_free', 'ad_free', 0], '有卡：金色箱不放视频直接发')
assert.equal(AdService.usedThisContract('crate_weapon'), 1, '有卡也占每单次数')
assert.equal(AdService.usedToday('crate_weapon'), 1, '有卡也占每日次数')
assert.equal(AdService.canShow('crate_weapon'), false, '每单 1 次用完了')
r = await AdService.show('crate_weapon')
assert.equal(r.reason, 'unavailable')
const res = events.filter(e => e[0] === 'ad_result' && e[1].placement === 'crate_weapon')
assert.equal(res.length, 1)
assert.equal(res[0][1].via, 'ad_free', '埋点标 via = ad_free')
assert.equal(events.find(e => e[0] === 'ad_click')[1].via, 'ad_free')
for (let k = 0; k < 3; k++) assert.equal((await AdService.show('crate_boost')).via, 'ad_free')
assert.equal(calls, 0)
assert.equal((await AdService.show('crate_boost')).ok, false, '开箱加倍每单 3 次照样封顶')
r = await AdService.show('overtime')
assert.deepEqual([r.ok, r.via, calls], [true, 'video', 1], '有卡：超时救援照旧看视频')
// 没有广告通道：卡管的点位照样能出，其余不出
AdService.provider = null
AdService.allowMock = false
AdService.resetContract()
assert.equal(AdService.canShow('crate_weapon'), true)
assert.equal(AdService.canShow('crate_boost'), true)
assert.equal(AdService.canShow('free_upgrade'), false)
// 没卡：照旧要通道
card = false
assert.equal(AdService.canShow('crate_weapon'), false)
// 新手期有卡也不出（第 1 单不出任何「广告位」按钮，免费加倍也算）
card = true
State.contracts = {}
assert.equal(AdService.canShow('crate_boost'), false)
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } }
card = false

// 超时（45 秒）、正忙、切后台暂停
AdService._resetForTest()
let resolveLater
AdService.provider = () => new Promise(res => { resolveLater = res })
const p1 = AdService.show('overtime')
assert.equal(AdService.isBusy(), true)
assert.equal((await AdService.show('free_upgrade')).reason, 'busy')
AdService.setPaused(true)
AdService.update(100)
assert.equal(AdService.isBusy(), true, '暂停时不计超时')
AdService.setPaused(false)
AdService.update(30) // 恢复后第一帧跳过
AdService.update(44)
assert.equal(AdService.isBusy(), true)
AdService.update(1.5)
const r1 = await p1
assert.deepEqual([r1.ok, r1.reason], [false, 'timeout'])
resolveLater({ ok: true }) // 迟到的回调不发奖
await new Promise(res => setTimeout(res, 0))
assert.equal(AdService.usedThisContract('overtime'), 0)

// ---------------------------------------------------------------- AdOffers 发奖
AdService._resetForTest()
AdService.provider = async () => ({ ok: true })
State.ads = { day: 0, counts: {} }
State.daily = { day: 0, used: false }
State.contracts = {}
// 第 1 单新手期：没有开工补给按钮、没有首单补给
Flow.prepareContract('shack')
Contract.setup('shack', null, null)
assert.equal(AdOffers.supplyInfo(), null)
assert.equal(AdOffers.dailyAvailable(), false)
assert.equal(Flow.beginContract().daily, 0)
// 第 2 单起
State.contracts = { shack: { stars: 2, best: 100, runs: 1 } }
Flow.prepareContract('villa')
Contract.setup('villa', null, null)
const sup = Run.supplyAmount()
assert.equal(AdOffers.supplyInfo().text.includes('开工补给 +'), true)
assert.equal(AdOffers.offerSupply(), true)
assert.equal(await AdOffers.watchSupply(), true)
assert.equal(AdOffers.supplyInfo().done, true)
assert.equal(await AdOffers.watchSupply(), false, '每单 1 次')
const begin = Flow.beginContract()
assert.equal(begin.daily, sup, '今日首单补给 = supplyRatio × 物价基数')
assert.equal(State.coins, Run.startBudget() + 2 * sup)
assert.equal(AdOffers.onContractBegin(), 0, '今天用过了')
AdService.now = () => Date.now() / 1000 + DAY
assert.equal(AdOffers.dailyAvailable(), true, '过了北京时间零点又有')
AdService.now = () => Date.now() / 1000
// 免耗材：付不起才弹、点「不用」这单不再出、看完 180 秒（看过广告封顶 300）
State.coins = 0
assert.equal(AdOffers.offerUpkeep(), true)
assert.equal(AdOffers.bannerKind(), 'free_upkeep')
assert.equal(await AdOffers.trigger('free_upkeep'), true)
assert.equal(Buffs.remain('free'), 180)
assert.equal(AdOffers.bannerKind(), null)
assert.equal(AdOffers.offerUpkeep(), false, '免耗材中不出')
Buffs.clear()
AdOffers.dismiss('free_upkeep')
assert.equal(AdOffers.offerUpkeep(), false, '点了不用')
// 超时救援：没达标、没用过才出；看完 +120 秒
Contract.measure = () => ({ total: 100, gone: 10, mainTotal: 100, mainGone: 10 })
Contract.timeLeft = 0
assert.equal(Flow.onTimeout(), 'offer')
assert.equal(await AdOffers.watchOvertime(), true)
assert.equal(Contract.timeLeft, 120)
assert.equal(Flow.onTimeout(), 'settle', '每单 1 次')
// 免费升级：每单 1 次，不扣钱
State.coins = 0
assert.equal(AdOffers.canFreeUpgrade('weapon', 'sledge'), true)
assert.equal(await AdOffers.watchUpgrade('weapon', 'sledge'), 2)
assert.equal(State.toolLevel('sledge'), 2)
assert.equal(AdOffers.canFreeUpgrade('upgrade', 'bag'), false)
// 补差价买工具：差额 ≤ 价格 × 20% 才出；玩家付现有的、广告出差额
const price = Run.toolPrice('jackhammer')
State.coins = Math.ceil(price * 0.79)
assert.equal(AdOffers.canCoverGap('jackhammer'), false, '差 21%')
assert.equal(Flow.shortInfo('jackhammer').canAd, false)
State.coins = Math.ceil(price * 0.8)
const info = Flow.shortInfo('jackhammer')
assert.equal(info.canAd, true)
assert.equal(info.gap, price - State.coins)
const have = State.coins
const spent0 = Run.spent
assert.equal(await Flow.watchShort('jackhammer'), true)
assert.equal(State.owned.jackhammer, true)
assert.equal(State.coins, 0)
assert.equal(Run.spent - spent0, have, '本单花费只记玩家付的')
const buy = events.filter(e => e[0] === 'tool_buy').pop()[1]
assert.deepEqual([buy.via, buy.paid, buy.gap], ['ad_gap', have, price - have])
// 钱已经够了：点广告按钮也按原价直接买，不放视频、不占次数
const used = AdService.usedThisContract('tool_short')
State.coins = Run.toolPrice('cutter') + 5
assert.equal(Flow.shortInfo('cutter'), null, '钱够了不弹「金币不够」')
assert.equal(await Flow.watchShort('cutter'), true)
assert.equal(AdService.usedThisContract('tool_short'), used)
assert.equal(events.filter(e => e[0] === 'tool_buy').pop()[1].via, 'bar')
// 没开工不出补差价
Run.active = false
State.coins = Math.ceil(Run.toolPrice('excavator') * 0.95)
assert.equal(AdOffers.canCoverGap('excavator'), false)
// 233 版：不支持激励视频（没有通道、不模拟）时：7 个点位按钮全不出，引导文案去掉「看视频」；支持时原样
{
  const keep = [AdService.provider, AdService.allowMock, AdService.freeMode]
  AdService.provider = null
  AdService.allowMock = false
  AdService.freeMode = false
  AdService.adFree = () => false
  AdService.resetContract()
  for (const id of Object.keys(PLACEMENTS)) assert.equal(AdService.canShow(id), false, `不支持激励视频时 ${id} 不出`)
  assert.equal(AdService.adsSupported(), false)
  const tip = '金色箱开出高级武器，看视频本单能用（训练场免费）。砸开它领「火箭筒」，对着岗亭打一发！'
  assert.equal(AdService.adWording(tip), '金色箱开出高级武器，本单能用（训练场免费）。砸开它领「火箭筒」，对着岗亭打一发！')
  assert.equal(AdService.adWording('x\n平时要看一段视频，训练场免费领；这一单都能用'), 'x\n训练场免费领；这一单都能用')
  AdService.provider = async () => ({ ok: true })
  assert.equal(AdService.adsSupported(), true)
  assert.equal(AdService.adWording(tip), tip, '支持激励视频时文案不变')
  ;[AdService.provider, AdService.allowMock, AdService.freeMode] = keep
}
setHooks({ logEvent: () => {} })
console.log(`ads ok：点位表、${ops.length} 步次数 / 上限 / 提示和原版一致；免广告卡（金色箱、开箱加倍直接发、占次数、via=ad_free，其余照旧）；超时 / 正忙；AdOffers 六个点位发奖`)
