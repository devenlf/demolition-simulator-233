// 新手训练场：
//   对拍原版 Training.lua 的 15 站数据（键、标题、电脑 / 手机说明、讲解步按钮、靶子、漏斗节点名）、场地坐标（TrainYard.lua），
//   以及同一组计数下每站的完成判定、进度文字、场景目标；
//   靶子复原 + 逐站埋点（原版 822cd97 / 2bf27d7）：同一串操作（拆靶子、塌落、跳站、站内打烂、贴炸药、退出）下
//   重砌了哪面墙、提示、事件（training_start / step_end / end / target_restore、旧事件）、里程碑、「正在练」存档和原版逐条一致；
//   流程（TS）：开始 → 免费广告 → 逐站完成（停 0.8 秒进下一站）→ 跳过补工具 → 训练场补贴 → 炸药第 13 站起 → 最后一站才能收工 → 收工记已完成。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/training', 'assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/ads', 'assets/scripts/game/crates', 'assets/scripts/game/hooks', 'assets/scripts/game/upkeep',
  'assets/scripts/game/config-fn'])
const { Training, TRAIN_STEPS, TRAIN_YARD, Flow, State, Run, Contract, AdService, Crates, Upkeep, CONTRACTS, setHooks } = M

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
for i, s in ipairs(T.STEPS) do steps[i] = { key = s.key, title = s.title, pc = s.pc, mobile = s.mobile, button = s.button, skip = s.skip ~= nil, setup = s.setup ~= nil,
  point = s.point, restore = s.restore or false, refill = s.refill ~= nil } end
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
print(json({ funnel = T.FunnelPoints(), steps = steps, yard = { MOVE_MARK = TY.MOVE_MARK, WALL = TY.WALL, PAVILION = TY.PAVILION, CRATES = TY.CRATES, BOOTH = TY.BOOTH,
  PIER = TY.PIER, KEEP = TY.KEEP }, res = res }))`)

close(TRAIN_STEPS.map(s => ({ key: s.key, title: s.title, pc: s.pc, mobile: s.mobile, button: s.button, skip: !!s.skip, setup: !!s.setup,
  point: s.point, restore: s.restore || false, refill: !!s.refill })), luaData.steps, 'steps')
close(Training.funnelPoints(), luaData.funnel, '漏斗节点')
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

// ---------------------------------------------------------------- 靶子复原 + 逐站埋点（同一串操作，对拍原版）
const ops = [
  ['entry', 'ask'], ['start'], ['upd', 0.5, 2], ['goto', 6],
  // 第 7 站：门架提前拆到只剩 10%、还有碎块在掉 → 等塌落停下再砌；砌好后站内打烂（< 50%）→ 补砌，最多 3 次
  ['set', 'train_pavilion', 'solid', 10], ['coll', 2], ['skip'], ['upd', 0.5, 3], ['coll', 0], ['upd', 0.1, 1], ['snap'], ['upd', 0.1, 2], ['done', 'train_pavilion'],
  ['upd', 0.1, 1], ['set', 'train_pavilion', 'solid', 40], ['upd', 0.1, 1], ['done', 'train_pavilion'], ['set', 'train_pavilion', 'solid', 30], ['upd', 0.1, 1],
  ['done', 'train_pavilion'], ['set', 'train_pavilion', 'solid', 30], ['upd', 0.1, 2], ['snap'],
  ['c', 'fall', 8], ['upd', 0.5, 3], ['snap'],
  // 第 11 站：岗亭剩 75%、碎块一直在掉 → 最多等 2.5 秒就砌
  ['goto', 10], ['set', 'train_booth', 'solid', 150], ['coll', 5], ['skip'], ['upd', 1.0, 3], ['snap'], ['done', 'train_booth'], ['coll', 0],
  // 第 12 站：岗亭完好不砌；挖掘机还没挖够、岗亭被打得只剩不到三成 → 补砌；挖够了就不管
  ['skip'], ['upd', 0.1, 1], ['snap'], ['set', 'train_booth', 'solid', 50], ['upd', 0.1, 1], ['done', 'train_booth'], ['c', 'vcells', 40],
  ['set', 'train_booth', 'solid', 10], ['upd', 0.1, 1], ['upd', 0.5, 2], ['snap'],
  // 第 13 站：墩子好的；贴了包以后打掉一半多不补，没包了才补
  ['upd', 0.1, 1], ['set', 'train_pier', 'solid', 20], ['blast', 1], ['upd', 0.1, 2], ['snap'], ['blast', 0], ['upd', 0.1, 1], ['snap'],
  ['upd', 2.0, 3], ['exit'], ['snap'],
]
const wallsInit = { train_pavilion: 100, train_booth: 200, train_pier: 50 }
const luaRestore = runLua(`
local W = {}
W.__index = W
function W.new(o) return setmetatable({ text = (type(o) == 'table' and o.text) or '', vis = true }, W) end
function W:SetVisible(v) self.vis = v end
function W:IsVisible() return self.vis end
function W:SetText(t) self.text = t end
function W:GetText() return self.text end
function W:SetStyle() end
function W:GetAbsoluteLayout() return { x = 0, y = 0, w = 0, h = 0 } end
function W:FindById() return nil end
local any = setmetatable({}, { __index = function(t) return t end, __call = function(t) return t end, __newindex = function() end })
package.loaded['urhox-libs/UI'] = setmetatable({ GetRoot = function() return W.new() end }, { __index = function() return W.new end })
package.loaded['Game.Theme'] = { C = any, FS = any, Button = W.new }
package.loaded['Game.Buildings'] = any
package.loaded['Game.Mat'] = any
package.loaded['Game.Sfx'] = any
package.loaded['Game.Player'] = { x = 0, y = 0, z = -7.2, grounded = true, vehicle = false }
local out = { log = {}, snaps = {} }
local function rec(x) out.log[#out.log + 1] = x end
package.loaded['Game.Hud'] = setmetatable({ Format = function(n) return tostring(math.floor(n + 0.5)) end,
  Toast = function(text) rec({ 'toast', text }) end, IsModalOpen = function() return false end }, { __index = function() return function() return nil end end })
package.loaded['Game.Crates'] = { Opened = function() return {} end, Bubbles = function() return {} end, pickCount = 0,
  TYPES = { wood = { label = '木箱' }, toolbox = { label = '铁皮工具箱' }, safe = { label = '保险柜' } }, SpawnAt = function() return nil end }
local AdService = require('Game.AdService')
local Growth = require('Game.Growth')
local S = require('Game.State'); local R = require('Game.Run'); local C = require('Game.Config')
S.Save = function() end
AdService.LogEvent = function(name, p)
  local q = {}
  for k, v in pairs(p or {}) do if k ~= 'run_id' then q[k] = v end end
  rec({ 'ev', name, q })
end
Growth.MilestoneOf = function(t, point) rec({ 'milestone', t, point }) end
local T = require('Game.Training')
T.Build()
R.Reset(C.Contracts.training)
S.tutorialDone = false
local walls = {}
for name, total in pairs(${toLua(wallsInit)}) do walls[name] = { name = name, total = total, solid = total, rebuildRow = -1 } end
local falling, packs = 0, 0
T.Init({
  equip = function() end, grant = function(id) S.owned[id] = true end, resetUnstuck = function() end, unstuckCount = function() return 0 end,
  grinderPos = function() return nil end, blastCount = function() return packs end, exit = function() T.Stop('home') end,
  wall = function(n) return walls[n] end,
  restoreWall = function(n)
    local w = walls[n]
    if not w or w.rebuildRow >= 0 then return false end
    rec({ 'restore', n })
    w.rebuildRow = 0
    return true
  end,
  collapsing = function() return falling end,
})
for _, op in ipairs(${toLua(ops)}) do
  local k = op[1]
  if k == 'entry' then T.SetEntry(op[2])
  elseif k == 'start' then T.Start()
  elseif k == 'goto' then T.Goto(op[2])
  elseif k == 'skip' then T.Skip()
  elseif k == 'exit' then T.Exit()
  elseif k == 'set' then walls[op[2]][op[3]] = op[4]
  elseif k == 'done' then walls[op[2]].rebuildRow = -1; walls[op[2]].solid = walls[op[2]].total
  elseif k == 'coll' then falling = op[2]
  elseif k == 'blast' then packs = op[2]
  elseif k == 'c' then T.state.c[op[2]] = op[3]
  elseif k == 'upd' then for _ = 1, op[3] do T.Update(op[2]) end
  elseif k == 'snap' then
    local st = T.state
    local L = S.trainingLive
    out.snaps[#out.snaps + 1] = { step = st.i, stepRestores = st.stepRestores, restores = st.restores, pend = st.pend ~= nil, doneN = st.doneN,
      skipped = st.skipped, active = st.active, runNo = st.runNo, entry = st.entry, live = L and { L.step, L.key, L.stepRestores, L.restores, L.doneN } or false }
  end
end
print(json(out))`)
{
  Training._resetForTest()
  Run.reset(CONTRACTS.training)
  State.tutorialDone = false
  State.trainingRuns = 0
  State.trainingLive = null
  const log = [], snaps = []
  const prev = setHooks({
    toast: text => log.push(['toast', text]),
    logEvent: (name, p) => {
      if (name === 'milestone') { log.push(['milestone', p.type, p.point]); return }
      const q = { ...p }
      delete q.run_id
      log.push(['ev', name, q])
    },
  })
  const walls = {}
  for (const [name, total] of Object.entries(wallsInit)) walls[name] = { name, total, solid: total, rebuildRow: -1 }
  let falling = 0, packs = 0
  Training.init({
    isMobile: () => false, equip: () => {}, grant: id => { State.owned[id] = true }, resetUnstuck: () => {}, unstuckCount: () => 0,
    grinderPos: () => null, blastCount: () => packs, exit: () => Training.stop('home'), walls: () => [],
    player: () => ({ x: 0, y: 0, z: -7.2, grounded: true, vehicle: false }),
    wall: n => walls[n] || null,
    restoreWall: n => {
      const w = walls[n]
      if (!w || w.rebuildRow >= 0) return false
      log.push(['restore', n])
      w.rebuildRow = 0
      return true
    },
    collapsing: () => falling,
  })
  for (const op of ops) {
    const [k, a, b, c] = op
    if (k === 'entry') Training.setEntry(a)
    else if (k === 'start') Training.start()
    else if (k === 'goto') Training.goto(a)
    else if (k === 'skip') Training.skip()
    else if (k === 'exit') Training.exit()
    else if (k === 'set') walls[a][b] = c
    else if (k === 'done') { walls[a].rebuildRow = -1; walls[a].solid = walls[a].total }
    else if (k === 'coll') falling = a
    else if (k === 'blast') packs = a
    else if (k === 'c') Training.state.c[a] = b
    else if (k === 'upd') for (let i = 0; i < b; i++) Training.update(a)
    else if (k === 'snap') {
      const st = Training.state, L = State.trainingLive
      snaps.push({ step: st.i, stepRestores: st.stepRestores, restores: st.restores, pend: st.pend !== null, doneN: st.doneN,
        skipped: st.skipped, active: st.active, runNo: st.runNo, entry: st.entry, live: L ? [L.step, L.key, L.stepRestores, L.restores, L.doneN] : false })
    }
  }
  setHooks(prev)
  // 233 版旧事件 training_step 等走 AdService.logEvent，原版也是；里程碑原版走 Growth（这里两边都记成 milestone）
  close(snaps, luaRestore.snaps, '靶子复原快照')
  const norm = l => l.filter(x => !(x[0] === 'ev' && x[1] === 'training_step')).map(x => JSON.stringify(x[0] === 'ev' ? [x[0], x[1], Object.keys(x[2]).sort().map(k => [k, x[2][k]])] : x))
  const tsLog = norm(log), luaLog = norm(luaRestore.log)
  for (let i = 0; i < Math.max(tsLog.length, luaLog.length); i++) assert.equal(tsLog[i], luaLog[i], `靶子复原 / 埋点第 ${i} 条`)
  const restores = log.filter(x => x[0] === 'restore').map(x => x[1])
  assert.deepEqual(restores, ['train_pavilion', 'train_pavilion', 'train_pavilion', 'train_booth', 'train_booth', 'train_pier'], '重砌顺序')
  assert.ok(log.some(x => x[0] === 'toast' && x[1] === '门架补好了'))
  assert.equal(State.trainingLive, null, '退出：「正在练」清掉')
  // 杀进程补报
  State.trainingLive = { run: 'att_x', step: 5, key: 'buy', stepT: 12, runT: 80, entry: 'home', first: true, runNo: 2, doneN: 1, skipped: 3, restores: 0, stepRestores: 0, subsidy: 50 }
  const evs = []
  const prev2 = setHooks({ logEvent: (name, p) => evs.push([name, p]) })
  assert.equal(Training.reportStale(), true)
  assert.equal(Training.reportStale(), false, '补完清掉，不重复补')
  setHooks(prev2)
  assert.deepEqual(evs.map(e => [e[0], e[1].result, e[1].step ?? e[1].last_step]), [['training_step_end', 'quit_app', 5], ['training_end', 'quit_app', 5]])
  assert.equal(evs[1][1].entry, 'home')
  console.log(`  靶子复原 + 逐站埋点：${log.length} 条记录（重砌 ${restores.length} 次）和原版逐条一致；杀进程补报 quit_app ✓`)
}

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
