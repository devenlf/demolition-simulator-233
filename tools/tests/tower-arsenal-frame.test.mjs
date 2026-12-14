// 超级武器框架纯逻辑对拍（原版 1c2e7b6，tools/parity/tower-pin.json）：
//   · ArsenalFrame ↔ main.lua 的 ars_（直接把原版 main.lua 的 ars_ 表 … cdKey 和 ctx.BeginQuota 函数体按标记抠出来在 lua 里跑）：
//     每帧 3000 格预算（beginFrame / recordCellsUsed / remainingCellBudget 含上限与配额）、配额句柄（开 / 用 / 作废 / 按模块作废）、
//     蓝焰炮爬塔冷却键；
//   · ArsenalShared ↔ Game/Arsenal/_shared.lua（真模块）：Boss 层大招 60% 配额（同一波共用、主楼换了重开、持有者计数释放 / 转交 / 按模块清）、
//     Settle 返回值解析、Boss 收尾塌方队列（每次 2600 格、隔一帧、2 秒超时）、ResolveCtx 倍率合并（boost / 暴击 / 等级 / Boss / shockMul）。
// 大招冷却（skillCds_ / ultCd_）原版是 main.lua 的局部变量，和出手 / 特效 / 界面写在同一个函数里抠不出来：按原版逐行搬，下面单测。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from './_bundle.mjs'
import { runTowerLua, TOWER_MAKER, norm } from './_tower.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/tower/arsenal-frame', 'assets/scripts/game/tower/tower-arsenal'])
const { ArsenalFrame, ArsenalShared, parseSettleRet, TowerArsenal } = M

// 原版 main.lua 片段
// 按标记找行（原版 main.lua 每次同步行号都会挪；1c2e7b6 是第 1067–1397 行、第 2140–2163 行）
const mainLines = readFileSync(join(TOWER_MAKER, 'scripts/main.lua'), 'utf8').split('\n')
const findLine = (pred, from = 0) => { for (let i = from; i < mainLines.length; i++) if (pred(mainLines[i])) return i; throw new Error('main.lua 找不到片段') }
const arsStart = findLine(l => l === 'ars_ = {')
const arsEnd = findLine(l => l === 'end', findLine(l => l.startsWith('function ars_.cdKey'), arsStart))
const arsChunk = mainLines.slice(arsStart, arsEnd + 1).join('\n')       // ars_ 表 … cdKey
const bqStart = findLine(l => l.includes('local cap = max(0, floor(totalCap or 0))'))
const beginQuotaBody = mainLines.slice(bqStart, findLine(l => l.trim() === 'return q', bqStart) + 1).join('\n')  // BeginQuota 的函数体，到 return q
assert.ok(arsChunk.startsWith('ars_ = {') && arsChunk.includes('function ars_.cdKey'), 'main.lua 行号变了：先核对 ars_ 片段')
assert.ok(beginQuotaBody.includes('local cap = max(0, floor(totalCap or 0))') && beginQuotaBody.trim().endsWith('return q'), 'main.lua 行号变了：先核对 BeginQuota')

// ---------------------------------------------------------------- 剧本
const ops = [
  ['frame'], ['budget', null, null], ['use', 1200], ['budget', 500, null], ['budget', 5000, null],
  ['begin', 900, 'nuke'], ['budget', null, 'q1'], ['consume', 'q1', 300], ['budget', null, 'q1'], ['use', 1700], ['budget', null, 'q1'], ['use', 400],
  ['budget', 10, null], ['frame'], ['begin', 50.7, 'nuke'], ['begin', 0, null], ['begin', -5, 'tornado'], ['consume', 'q2', 60], ['qrem', 'q2'],
  ['retire', 'q1'], ['budget', null, 'q1'], ['qrem', 'q1'], ['retireMod', 'nuke'], ['qrem', 'q2'], ['retireMod', 'nope'], ['callId', 'black_hole'],
  ['begin', 1000, null], ['callId', null], ['retireMod', 'black_hole'],
  ['cd', 'ad_plasma', true], ['cd', 'ad_plasma', false], ['cd', 'nuke', true], ['cd', null, true],
  // Boss 配额
  ['boss', { isBoss: false, main: 'A', remaining: 5000 }, 'nuke', 'o1', null, null],
  ['boss', { isBoss: true, main: 'A', remaining: 5000 }, 'nuke', 'o1', null, null],
  ['boss', { isBoss: true, main: 'A', remaining: 1000 }, 'nuke', 'o2', null, null],
  ['boss', { isBoss: true, main: 'B', remaining: 1000 }, 'airstrike', 'o3', 0.5, null],
  ['transfer', 'o3', 'o4', null], ['transfer', 'zz', 'o5', 'tornado'], ['release', 'o4'], ['release', 'o5'],
  ['boss', { main: 'B', remaining: 777, boostBoss: true }, 'tornado', 'o6', null, null],
  ['boss', { isBoss: false, main: 'B', remaining: 777 }, 'tornado', 'o7', null, true],
  ['clearMod', 'tornado'], ['boss', { isBoss: true, main: 'C', walls: [400, 300, 'p:999'] }, 'nuke', 'o8', null, null],
  ['boss', { isBoss: true, remaining: 10 }, 'nuke', null, null, null], ['release', 'o8'],
  ['parse', [true, 30]], ['parse', [false, 30]], ['parse', [false]], ['parse', [120, 400]], ['parse', [120, true]], ['parse', [120, false]],
  ['parse', [500, 100]], ['parse', [{ done: false, cells: 70.6 }]], ['parse', [{ cells: 3 }]], ['parse', ['x']], ['parse', [-4]],
  // 收尾队列：Settle 按剧本返回 [done, cells]，每次消耗配额
  ['boss', { isBoss: true, main: 'D', remaining: 8000 }, 'nuke', 'tok', null, null],
  ['settleScript', [[false, 2600], [false, 2600], [false, 2600], [true, 100]]],
  ['finish', 'tok', { walls: 2, maxCells: 0 }], ['tick', 0.016], ['tick', 0.016], ['tick', 0.016], ['tick', 0.016], ['tick', 0.016], ['tick', 0.016],
  ['boss', { isBoss: true, main: 'E', remaining: 3000 }, 'nuke', 'tok2', null, null],
  ['settleScript', [[false, 900], [false, 900], [false, 900]]],
  ['finish', 'tok2', { walls: 1 }], ['tick', 0.5], ['tick', 0.5], ['tick', 0.5], ['tick', 0.6], ['tick', 0.6],
  ['finish', 'tok3', { walls: 0 }], ['finishNoQuota', 'tok4', { walls: 3, maxCells: 1200 }],
  // ResolveCtx
  ['ctx', { boost: 1.5 }], ['ctx', { dmgMul: 2, boost: { dmg: 3, radius: 0.5, range: 1.2, isCrit: true, critMul: 3.5, lv: 12, power: 7, isBoss: true, shockMul: 0.7 } }],
  ['ctx', { boost: { dmgMul: 2, radiusMul: 1.5, rangeAdd: 4, isCrit: false } }], ['ctx', { isCrit: true, critMul: 2.5, level: '9', power: '4' }],
  ['ctx', { roll: [2.75, true] }], ['ctx', { roll: [3, false], lv: 0 }], ['ctx', { boost: { dmg: 0, power: 0, level: 0 } }], ['ctx', { shockMul: '1.3', isBoss: false }],
]

// ---------------------------------------------------------------- TS
function runTs() {
  ArsenalFrame._resetForTest()
  ArsenalShared._resetForTest()
  const quotas = [], walls = {}, owners = {}, settleLog = []
  let script = [], tail = [], curCall = null
  const wallOf = name => (walls[name] ??= { name, solid: 0, protected: false })
  const ownerOf = name => (name == null ? null : (owners[name] ??= { name }))
  const qName = q => { if (!q) return 'nil'; let i = quotas.indexOf(q); if (i < 0) { quotas.push(q); i = quotas.length - 1 } return 'q' + (i + 1) }
  const qByName = n => (n == null ? null : quotas[Number(n.slice(1)) - 1])
  const beginQuota = (cap, mod) => { const q = ArsenalFrame.beginQuota(cap, mod); qName(q); return q }
  const settleCtx = {
    Settle: (wl, arg) => {
      const r = script.shift() || [true, 0]
      settleLog.push([Array.isArray(wl) ? wl.length : 1, typeof arg === 'number' ? arg : arg.maxCells, typeof arg === 'number' ? 'nil' : qName(arg.quota)])
      if (typeof arg !== 'number' && arg.quota) ArsenalFrame.consumeQuota(arg.quota, Math.min(r[1], arg.quota.remaining()))
      return r
    },
  }
  const mkCtx = c => {
    const ctx = { BeginQuota: cap => beginQuota(cap, curCall) }
    if (c.isBoss !== undefined) ctx.isBoss = c.isBoss
    if (c.boostBoss) ctx.boost = { isBoss: true }
    if (c.main) ctx.MainWall = () => wallOf(c.main)
    if (c.remaining !== undefined) ctx.GetRemainingCells = () => c.remaining
    if (c.walls) { const ws = c.walls.map((n, i) => (typeof n === 'string' ? { solid: 999, protected: true } : { solid: n, protected: false })); ctx.Walls = () => ws }
    return ctx
  }
  const mkWalls = n => Array.from({ length: n }, (_, i) => ({ solid: 100 + i, protected: false }))
  const out = []
  for (const [op, a, b, c, d, e] of ops) {
    let r = 'nil'
    settleLog.length = 0
    switch (op) {
      case 'frame': ArsenalFrame.beginFrame(); break
      case 'budget': r = ArsenalFrame.remainingCellBudget(a, qByName(b)); break
      case 'use': ArsenalFrame.recordCellsUsed(a); break
      case 'begin': r = qName(beginQuota(a, b ?? curCall)); break
      case 'consume': ArsenalFrame.consumeQuota(qByName(a), b); break
      case 'qrem': r = ArsenalFrame.quotaRemaining(qByName(a)) ?? 'nil'; break
      case 'retire': ArsenalFrame.retireQuota(qByName(a)); break
      case 'retireMod': ArsenalFrame.retireQuotasForMod(a); break
      case 'callId': curCall = a; break
      case 'cd': r = ArsenalFrame.cdKey(a ? { id: a } : null, b) ?? 'nil'; break
      case 'boss': r = qName(ArsenalShared.acquireBossQuota(mkCtx(a), b, ownerOf(c), d, e)); break
      case 'transfer': ArsenalShared.transferBossQuota(ownerOf(a), ownerOf(b), c); break
      case 'release': ArsenalShared.releaseBossQuota(ownerOf(a)); break
      case 'clearMod': ArsenalShared.clearBossQuotaForMod(a); break
      case 'parse': r = parseSettleRet(a[0], a[1]); break
      case 'settleScript': script = a.map(x => [...x]); break
      case 'finish': ArsenalShared.finishOrQueueBossSettle(tail, settleCtx, ArsenalShared.bossQuota(), ownerOf(a), { walls: mkWalls(b.walls), maxCells: b.maxCells }); break
      case 'finishNoQuota': ArsenalShared.finishOrQueueBossSettle(tail, settleCtx, null, ownerOf(a), { walls: mkWalls(b.walls), maxCells: b.maxCells }); break
      case 'tick': ArsenalShared.tickTailSettles(tail, a, settleCtx); break
      case 'ctx': {
        const ctx = { ...a, origin: { x: 1, y: 2, z: 3 }, dir: { x: 0, y: 0, z: 2 } }
        if (a.roll) { const rr = a.roll; ctx.RollCrit = () => rr; delete ctx.roll }
        const R = ArsenalShared.resolveCtx(ctx, { id: 'nuke', power: 6 }, { origin: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, level: () => 4, isBoss: () => false, now: () => 0 })
        r = [R.dmgMul, R.radiusMul, R.rangeMul, R.rangeAdd, R.critMul, R.shockMul, R.isCrit, R.level, R.power, R.isBoss, R.dir.z, R.muzzle.z]
      } break
    }
    out.push({
      r, frame: [ArsenalFrame.simStep, ArsenalFrame.frameCellsUsed, ArsenalFrame.frameCap ?? 'nil', ArsenalFrame.maxSlicedCells],
      quotas: quotas.map(q => [q.cap, q.used, q.retired, q.ownerModId ?? 'nil', q.remaining(), q.exhausted()]),
      last: qName(ArsenalFrame.lastBossQuota), boss: qName(ArsenalShared.bossQuota()), owners: ArsenalShared.bossOwnerCount(),
      tail: tail.map(t => [t.t, t.cooldown, qName(t.quota), t.token ? t.token.name : 'nil']), settle: settleLog.map(x => [...x]),
      mods: ['nuke', 'tornado', 'black_hole', 'airstrike'].map(m => ArsenalFrame.modQuotaCount(m)),
    })
  }
  return out
}

// ---------------------------------------------------------------- 原版
const lua = runTowerLua(`
package.loaded['Game.Arsenal._shared'] = nil
package.loaded['Game.Player'] = { EyePos = function() return Vector3(0, 0, 0) end, AimDir = function() return Vector3(0, 0, 1) end }
local Shared = require('Game.Arsenal._shared')
local min, max, floor = math.min, math.max, math.floor
local CUR_CALL = nil
local TOWER_ON = false
V2 = { Tower = { Active = function() return TOWER_ON end }, TowerArsenal = { CurrentCallId = function() return CUR_CALL end } }
${arsChunk}
local function BeginQuota(totalCap, modIdOverride)
${beginQuotaBody}
end
local quotas, walls, owners, settleLog = {}, {}, {}, {}
local script, tail = {}, {}
local function wallOf(n) walls[n] = walls[n] or { name = n, solid = 0, protected = false }; return walls[n] end
local function ownerOf(n) if n == nil then return nil end owners[n] = owners[n] or { name = n }; return owners[n] end
local function qName(q)
  if not q then return 'nil' end
  for i, x in ipairs(quotas) do if x == q then return 'q' .. i end end
  quotas[#quotas + 1] = q
  return 'q' .. #quotas
end
local function qByName(n) if n == nil then return nil end return quotas[tonumber(n:sub(2))] end
local function beginQ(cap, mod) local q = BeginQuota(cap, mod); qName(q); return q end
local settleCtx = {
  Settle = function(wl, arg)
    local r = table.remove(script, 1) or { true, 0 }
    local isNum = type(arg) == 'number'
    settleLog[#settleLog + 1] = { (wl.solid ~= nil) and 1 or #wl, isNum and arg or arg.maxCells, isNum and 'nil' or qName(arg.quota) }
    if not isNum and arg.quota then ars_.consumeQuota(arg.quota, math.min(r[2], arg.quota.Remaining())) end
    return r[1], r[2]
  end,
}
local function mkCtx(c)
  local ctx = { BeginQuota = function(cap) return beginQ(cap, CUR_CALL) end }
  if c.isBoss ~= nil then ctx.isBoss = c.isBoss end
  if c.boostBoss then ctx.boost = { isBoss = true } end
  if c.main then ctx.MainWall = function() return wallOf(c.main) end end
  if c.remaining ~= nil then ctx.GetRemainingCells = function() return c.remaining end end
  if c.walls then
    local ws = {}
    for i, n in ipairs(c.walls) do ws[i] = type(n) == 'string' and { solid = 999, protected = true } or { solid = n, protected = false } end
    ctx.Walls = function() return ws end
  end
  return ctx
end
local function mkWalls(n) local ws = {} for i = 1, n do ws[i] = { solid = 100 + i - 1, protected = false } end return ws end
local function bossQ() local i = 1 while true do local nm, v = debug.getupvalue(Shared.ReleaseBossQuota, i) if not nm then return nil end if nm == 'bossQuota_' then return v end i = i + 1 end end
local function ownerCount() local i = 1 while true do local nm, v = debug.getupvalue(Shared.ReleaseBossQuota, i) if not nm then return 0 end if nm == 'bossOwners_' then local n = 0 for _ in pairs(v) do n = n + 1 end return n end i = i + 1 end end
local ops = ${toLua(ops)}
local out = {}
for i, st in ipairs(ops) do
  local op, a, b, c, d, e = st[1], st[2], st[3], st[4], st[5], st[6]
  local r = 'nil'
  settleLog = {}
  if op == 'frame' then ars_.beginFrame()
  elseif op == 'budget' then r = ars_.remainingCellBudget(a, qByName(b))
  elseif op == 'use' then ars_.recordCellsUsed(a)
  elseif op == 'begin' then r = qName(beginQ(a, b or CUR_CALL))
  elseif op == 'consume' then ars_.consumeQuota(qByName(a), b)
  elseif op == 'qrem' then r = ars_.quotaRemaining(qByName(a)) or 'nil'
  elseif op == 'retire' then ars_.retireQuota(qByName(a))
  elseif op == 'retireMod' then ars_.retireQuotasForMod(a)
  elseif op == 'callId' then CUR_CALL = a
  elseif op == 'cd' then TOWER_ON = b; r = ars_.cdKey(a and { id = a } or nil) or 'nil'
  elseif op == 'boss' then r = qName(Shared.AcquireBossQuota(mkCtx(a), b, ownerOf(c), d, e))
  elseif op == 'transfer' then Shared.TransferBossQuota(ownerOf(a), ownerOf(b), c)
  elseif op == 'release' then Shared.ReleaseBossQuota(ownerOf(a))
  elseif op == 'clearMod' then Shared.ClearBossQuotaForMod(a)
  elseif op == 'parse' then
    -- parseSettleRet 是局部函数：经 Shared.Settle 走一遍（ctx.Settle 原样返回剧本值）
    local pr = a
    r = { Shared.Settle({ Settle = function() return pr[1], pr[2] end }, { wall = { solid = 1 } }) }
  elseif op == 'settleScript' then script = a
  elseif op == 'finish' then Shared.FinishOrQueueBossSettle(tail, settleCtx, bossQ(), ownerOf(a), { walls = mkWalls(b.walls), maxCells = b.maxCells })
  elseif op == 'finishNoQuota' then Shared.FinishOrQueueBossSettle(tail, settleCtx, nil, ownerOf(a), { walls = mkWalls(b.walls), maxCells = b.maxCells })
  elseif op == 'tick' then Shared.TickTailSettles(tail, a, settleCtx)
  elseif op == 'ctx' then
    local ctx = {}
    for k, v in pairs(a) do ctx[k] = v end
    ctx.origin = Vector3(1, 2, 3); ctx.dir = Vector3(0, 0, 2)
    if a.roll then local rr = a.roll; ctx.RollCrit = function() return rr[1], rr[2] end; ctx.roll = nil end
    package.loaded['Game.TowerSave'] = { WeaponLevel = function() return 4 end }
    local R = Shared.ResolveCtx(ctx, { id = 'nuke', power = 6 })
    r = { R.dmgMul, R.radiusMul, R.rangeMul, R.rangeAdd, R.critMul, R.shockMul, R.isCrit, R.level, R.power, R.isBoss, R.dir.z, R.muzzle.z }
  end
  local qs = {}
  for k, q in ipairs(quotas) do qs[k] = { q.cap, q.used, q.retired, q.ownerModId or 'nil', q.Remaining(), q.Exhausted() } end
  local tl = {}
  for k, t in ipairs(tail) do tl[k] = { t.t, t.cooldown, qName(t.quota), t.token and t.token.name or 'nil' } end
  local mods = {}
  for k, m in ipairs({ 'nuke', 'tornado', 'black_hole', 'airstrike' }) do local n = 0 for _ in pairs(ars_.modQuotas[m] or {}) do n = n + 1 end mods[k] = n end
  out[i] = { r = r, frame = { ars_.simStep, ars_.frameCellsUsed, ars_.frameCap or 'nil', ars_.maxSlicedCells }, quotas = qs,
    last = qName(ars_.lastBossQuota), boss = qName(bossQ()), owners = ownerCount(), tail = tl, settle = settleLog, mods = mods }
end
print(json(out))`)

// ResolveCtx 的 isBoss 回退：原版查 Tower.Active()（桩里不在塔里 → false），TS 传 isBoss: () => false，一样
const ts = runTs()
for (let i = 0; i < ops.length; i++) close(norm(JSON.parse(JSON.stringify(ts[i]))), norm(lua[i]), `#${i} ${JSON.stringify(ops[i]).slice(0, 90)}`)

// ---------------------------------------------------------------- 大招冷却（按原版逐行搬的单测）
ArsenalFrame._resetForTest()
const plasma = { id: 'ad_plasma', skill: { name: '奇点炮', icon: 'tool_ad_plasma', cd: 10 } }
const nuke = { id: 'nuke', arsenal: true, skill: { name: '核爆', cd: 30 } }
let t = ArsenalFrame.tryUltimate(plasma, false)
assert.deepEqual([t.ok, t.key, t.cd], [true, 'ad_plasma', 10])
ArsenalFrame.commitUltimate(t.key, t.cd)
t = ArsenalFrame.tryUltimate(plasma, true, () => 7)      // 爬塔里蓝焰炮另一个键，合同模式的冷却不挡
assert.deepEqual([t.ok, t.key, t.cd], [true, 'tower:ad_plasma', 7])
ArsenalFrame.commitUltimate(t.key, t.cd)
ArsenalFrame.tickCooldowns(2.5, false, 'tower:ad_plasma')
assert.equal(ArsenalFrame.ultCd, 4.5)
t = ArsenalFrame.tryUltimate(plasma, true, () => 7)
assert.deepEqual([t.ok, t.text], [false, '充能中，还剩5秒'])
ArsenalFrame.tickCooldowns(100, true, 'tower:ad_plasma')   // 弹窗 / 加载 / 广告：冻结
assert.equal(ArsenalFrame.skillCd('tower:ad_plasma'), 4.5)
ArsenalFrame.commitUltimate('nuke', 96)
t = ArsenalFrame.tryUltimate(nuke, true, () => 96)        // 原版 1c2e7b6：一分钟以上「冷却中 m:ss」
assert.deepEqual([t.ok, t.text], [false, '冷却中 1:36'])
ArsenalFrame.clear(true, id => id === 'nuke', { tool: plasma, key: 'ad_plasma', towerActive: false })   // 退塔 / 换层：原版 1c2e7b6 起大招冷却都留着
assert.equal(ArsenalFrame.skillCd('tower:ad_plasma'), 4.5)
assert.equal(ArsenalFrame.skillCd('nuke'), 96)
assert.equal(ArsenalFrame.skillCd('ad_plasma'), 7.5)
assert.equal(ArsenalFrame.ultCd, 7.5)
ArsenalFrame.clear(true, id => id === 'nuke', { tool: nuke, key: 'nuke', towerActive: true })   // 进塔拿着核爆：ultCd 读核爆那份
assert.equal(ArsenalFrame.ultCd, 96)
assert.deepEqual(ArsenalFrame.skillStatus(nuke, true, () => 96), { name: '核爆', icon: undefined, cd: 96, cdMax: 96 })
ArsenalFrame.clear(false, () => false)
assert.equal(ArsenalFrame.skillCd('ad_plasma'), 0)

// 模块出错被停用 → 它的配额作废
ArsenalFrame._resetForTest()
const W = TowerArsenal.get('flail')
const qa = ArsenalFrame.beginQuota(500, 'flail')
W.Fire = () => { throw new Error('boom') }
TowerArsenal.safeCall(W, 'Fire', {})
assert.ok(qa.retired && TowerArsenal.isDisabled('flail'))
console.log(`tower-arsenal-frame ok：${ops.length} 步（每帧 3000 格预算、配额、Boss 60% 配额、收尾塌方、Settle 解析、ResolveCtx）与原版 ars_ / _shared.lua 一致；大招冷却与模块停用单测通过`)
