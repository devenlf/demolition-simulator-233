// 新手训练场：
//   对拍原版 Training.lua 的 15 站数据（键、标题、电脑 / 手机说明、讲解步按钮）、场地坐标（TrainYard.lua），
//   以及同一组计数下每站的完成判定、进度文字、场景目标；
//   流程（TS）：开始 → 免费广告 → 逐站完成（停 0.8 秒进下一站）→ 跳过补工具 → 训练场补贴 → 炸药第 13 站起 → 最后一站才能收工 → 收工记已完成。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/training', 'assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/ads', 'assets/scripts/game/crates', 'assets/scripts/game/hooks', 'assets/scripts/game/upkeep',
  'assets/scripts/game/config-fn'])
const { Training, TRAIN_STEPS, TRAIN_YARD, Flow, State, Run, Contract, AdService, Crates, Upkeep, CONTRACTS } = M

// ---------------------------------------------------------------- 原版的数据和判定
const scenarios = [
  { c: {} }, { c: { reached: true } }, { c: { reached: true, jumped: true } }, { c: { brick: 7.5, hard: true } }, { c: { brick: 8, hard: true } },
  { c: { del0: 2 }, bag: 7, delivered: 3 }, { c: { del0: 2 }, bag: 0, delivered: 3 }, { c: { del0: 0, bag0: 5 }, bag: 3, delivered: 6 },
  { c: { sum0: 2 }, coins: 1234567 }, { c: { fall: 6 } }, { c: { concrete: 9.2, up0: 0 }, upkeep: 3 }, { c: { concrete: 9, up0: 5 }, upkeep: 5 },
  { c: { trial: 1 } }, { c: { vcells: 31.7 } }, { c: { blasts: 1 } }, { c: { confirmed: true } }, { c: {}, trial: 'ad_rocket', tool: 'dynamite' },
]

const luaData = runLua(`
local any = setmetatable({}, { __index = function(t) return t end, __call = function(t) return t end, __newindex = function() end })
package.loaded['urhox-libs/UI'] = any
package.loaded['Game.Theme'] = { C = any, FS = any }
package.loaded['Game.Buildings'] = any
package.loaded['Game.Mat'] = any
package.loaded['Game.Sfx'] = any
package.loaded['Game.Player'] = { x = 0, y = 0, z = 0, grounded = true, vehicle = false }
local fmt = function(n)
  n = math.floor(n + 0.5)
  local neg = n < 0
  local s = tostring(neg and -n or n)
  local out = s:reverse():gsub("(%d%d%d)", "%1,"):reverse()
  if out:sub(1, 1) == "," then out = out:sub(2) end
  return neg and ("-" .. out) or out
end
package.loaded['Game.Hud'] = setmetatable({ Format = fmt }, { __index = function() return any end })
local opened = {}
package.loaded['Game.Crates'] = { Opened = function() return opened end, Bubbles = function() return {} end, pickCount = 0,
  TYPES = { wood = { label = '木箱' }, toolbox = { label = '铁皮工具箱' }, safe = { label = '保险柜' } }, SpawnAt = function() return nil end }
local T = require('Game.Training'); local TY = require('Game.TrainYard')
local S = require('Game.State'); local K = require('Game.Contract'); local U = require('Game.Upkeep'); local R = require('Game.Run'); local C = require('Game.Config')
R.Reset(C.Contracts.training)
T.state.ctx.grinderPos = function() return Vector3(-9, 3, -4.6) end   -- 粉碎机站的目标：料斗那一截（原版 bf6a7dc）
local steps = {}
for i, s in ipairs(T.STEPS) do steps[i] = { key = s.key, title = s.title, pc = s.pc, mobile = s.mobile, button = s.button, skip = s.skip ~= nil, setup = s.setup ~= nil } end
local res = {}
for j, sc in ipairs(${toLua(scenarios)}) do
  local row = {}
  for i, s in ipairs(T.STEPS) do
    T.state.c = {}
    for k, v in pairs(sc.c) do T.state.c[k] = v end
    T.state.crates = {}
    S.bag.count = sc.bag or 0
    K.delivered = sc.delivered or 0
    S.coins = sc.coins or 0
    U.spent = { power = sc.upkeep or 0, fuel = 0, explosive = 0 }
    S.trialTool = sc.trial
    S.tool = sc.tool or 'hammer'
    local tpos, ttext = nil, nil
    if s.target then tpos, ttext = s.target() end
    row[i] = { check = s.check(), progress = s.progress and s.progress() or '', target = tpos and { tpos.x, tpos.y, tpos.z, ttext } or 'none' }
  end
  res[j] = row
end
print(json({ steps = steps, yard = { MOVE_MARK = TY.MOVE_MARK, WALL = TY.WALL, PAVILION = TY.PAVILION, CRATES = TY.CRATES, BOOTH = TY.BOOTH,
  PIER = TY.PIER, KEEP = TY.KEEP }, res = res }))`)

close(TRAIN_STEPS.map(s => ({ key: s.key, title: s.title, pc: s.pc, mobile: s.mobile, button: s.button, skip: !!s.skip, setup: !!s.setup })),
  luaData.steps, 'steps')
close(TRAIN_YARD, luaData.yard, 'TrainYard')

Training._resetForTest()
Training.init({ player: () => ({ x: 0, y: 0, z: 0, grounded: true, vehicle: false }), grinderPos: () => ({ x: -9, y: 3, z: -4.6 }) })
Run.reset(CONTRACTS.training)
scenarios.forEach((sc, j) => {
  TRAIN_STEPS.forEach((s, i) => {
    Training.state.c = { ...sc.c }
    Training.state.crates = {}
    State.bag.count = sc.bag || 0
    Contract.delivered = sc.delivered || 0
    State.coins = sc.coins || 0
    Upkeep.spent = { power: sc.upkeep || 0, fuel: 0, explosive: 0 }
    State.trialTool = sc.trial ?? null
    State.tool = sc.tool || 'hammer'
    const t = s.target ? s.target() : null
    const row = { check: s.check(), progress: s.progress ? s.progress() : '', target: t ? [t.pos.x, t.pos.y, t.pos.z, t.text] : 'none' }
    close(row, luaData.res[j][i], `场景 #${j} 第 ${i + 1} 站 ${s.key}`)
  })
})

// ---------------------------------------------------------------- 流程
const granted = []
let unstuck = 0
const player = { x: 0, y: 0, z: -7.2, grounded: true, vehicle: false }
let mobile = false
Training._resetForTest()
Training.init({
  isMobile: () => mobile, equip: () => {}, grant: (id, eq) => { granted.push(id); State.owned[id] = true; State.toolLv[id] = 1; if (eq) State.tool = id },
  resetUnstuck: () => {}, unstuckCount: () => unstuck, grinderPos: () => ({ x: -9, y: 3, z: -4.6 }), blastCount: () => 0, exit: () => Training.stop(),
  walls: () => [{ total: 100, solid: 40 }, { total: 50, solid: 50, protected: true }], player: () => player,
})
State.tutorialDone = false
Crates._resetForTest()
const prep = Flow.prepareContract('training')
assert.equal(prep.training, true)
Contract.setup('training', null, () => Training.measure())
Flow.beginTraining()
assert.equal(State.coins, 40, '开工备用金 40（物价基数 1000 × 4%）')
assert.equal(AdService.freeMode, true)
assert.equal(AdService.canShow('crate_weapon'), true)
assert.equal(Training.card().no, '新手训练 1/15')
assert.equal(Training.showMoveMark(), true)
assert.deepEqual(Training.measure(), { total: 100, gone: 60, mainTotal: 100, mainGone: 60 })
// 第 1 站：走进黄圈 + 跳
player.x = -4.6; player.z = -3.4
Training.update(0.1)
assert.equal(Training.step()[0], 1)
player.grounded = false; player.y = 0.5
Training.update(0.1)
assert.equal(Training.card().done, true)
Training.update(0.5)
assert.equal(Training.step()[0], 1)
Training.update(0.31)
assert.equal(Training.step()[1], 'smash')
// 第 2 站：命中事件
Training.noteHit('train_wall', 5, false, 'brick')
Training.noteHit('other', 50, false, 'brick')
Training.noteHit('train_wall', 3, false, 'brick')
Training.noteHit('train_wall', 0, true, 'concrete')
Training.update(0.1)
Training.update(0.8)
assert.equal(Training.step()[1], 'collect')
// 第 3、4 站跳过；第 5 站买大锤：钱补到大锤价 + 10
Training.skip(); Training.skip()
assert.equal(Training.step()[1], 'buy')
assert.equal(State.coins, Run.toolPrice('sledge') + 10)
assert.equal(Training.card().ui, 'tool:sledge')
assert.equal(Flow.tryBuyFromBar('sledge'), 'bought')
Training.update(0.1); Training.update(0.8)
assert.equal(Training.step()[1], 'upgrade')
// 训练场补贴：钱快花光（< 25）就补到 120
State.coins = 3
Training.update(1.5)
assert.equal(State.coins, 120)
assert.ok(Training.state.subsidy > 0)
// 跳到第 13 站：跳过的「买工具」不会再给；电锤、挖掘机按跳过补
Training.goto(13)
assert.equal(Training.step()[1], 'blast')
assert.deepEqual(granted, ['drill', 'excavator'], '跳过耗材站补电锤、机械站借挖掘机（setup 里借）')
assert.equal(Flow.blastAllowed(), true, '第 13 站起工具栏出炸药')
Flow.noteBlast(2)
Training.update(0.1); Training.update(0.8)
assert.equal(Training.step()[1], 'special')
assert.equal(Training.card().button, '明白了')
mobile = true
assert.ok(Training.card().body.length > 0)
Training.confirm()
Training.update(0.1); Training.update(0.8)
assert.equal(Training.step()[1], 'settle')
assert.equal(Training.canSettle(), true)
assert.equal(Training.card().canSkip, false)
assert.equal(Flow.contractHud().reached, true, '最后一站才出「收工结算」')
const out = Flow.settleContract('settle')
assert.equal(out.training, true)
assert.equal(State.tutorialDone, true)
assert.equal(AdService.freeMode, false, '离开训练场广告恢复')
assert.equal(Training.isActive(), false)
// 第 1 单新手提示：做过训练就不提示
Flow.prepareContract('shack')
Contract.setup('shack', null, null)
Flow.beginContract()
assert.equal(Flow.firstHintSeconds(), 0)
State.tutorialDone = false
assert.equal(Flow.firstHintSeconds(), 20)
console.log(`training ok：15 站数据 / 场地坐标 / ${scenarios.length} 组计数下的判定·进度·目标和原版一致；流程（完成、跳过补给、补贴、炸药、收工记完成）`)
