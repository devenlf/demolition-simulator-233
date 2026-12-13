// 爬塔存档 + 三选一槽位对拍（原版 2bf27d7 Game/TowerSave.lua / TowerBuffs.lua）：同一串随机操作（固定种子 600 步）在原版和 TS 各跑一遍，
// 每步比返回值、整份存档、coinFrac / dirty / dirtyCoins、落盘次数：
//   钱包（小数累计折现、花钱、扣款不低于 0、50 金币阈值立刻落盘、4 秒定时落盘）、武器拥有 / 等级夹取、携带栏（满 9 格 / 至少 1 把）、
//   工具栏顺序（金币工具线 → 巨锤 → 超级武器按解锁层）+ 临时试用武器、装备（临时武器不写盘）、巨锤段数、技能等级夹取、
//   每日免费升级（换日清零）与库存上限 3、按层广告记录、区段（每 20 层）与增益槽（升阶 / 满 4 槽替换 / 区段末 Boss 计入下一段）、
//   整图通关进度、无尽进度清理（保留当前轮 −1 起）、进塔快照 / 同步 / 退塔恢复；外加读档规整（各种脏数据）。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runTowerLua, norm } from './_tower.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/tower/tower-save', 'assets/scripts/game/tower/tower-buffs', 'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/state', 'assets/scripts/game/run'])
const { TowerSave, TowerBuffs, State, Run } = M

let seed = 20261213
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const pick = a => a[Math.floor(rnd() * a.length)]
const ids = ['sledge', 'drill', 'jackhammer', 'cutter', 'excavator', 'longarm', 'ball', 'tower_hammer', 'ad_pulse', 'ad_rocket', 'ad_plasma',
  'chain_hammer', 'cluster_gun', 'flail', 'railgun', 'quake_piler', 'black_hole', 'airstrike', 'tornado', 'nuke', 'nope']
const skills = ['strength', 'speed', 'area', 'load', 'crit', 'fortune', 'overtime', 'boots', 'luck', 'nope']
const buffs = ['blast_radius', 'wall_dmg', 'load_buster', 'coin_bonus', 'fast_cd', 'extra_time', 'crit_surge', 'aftershock', 'nope']
const floors = [1, 5, 19, 20, 21, 40, 41, 80, 81, 120, 121, 159, 160, 161, 200, 201, 241, 300]
const ops = []
for (let i = 0; i < 600; i++) {
  const u = rnd()
  if (u < 0.10) ops.push(['addCoins', Math.floor(rnd() * 9000) / 100])
  else if (u < 0.13) ops.push(['spend', Math.floor(rnd() * 400)])
  else if (u < 0.15) ops.push(['deduct', Math.floor(rnd() * 300) - 20])
  else if (u < 0.20) ops.push(['own', pick(ids), rnd() < 0.5])
  else if (u < 0.25) ops.push(['pin', pick(ids), rnd() < 0.6])
  else if (u < 0.28) ops.push(['starter', Math.floor(rnd() * 6) - 1])
  else if (u < 0.31) ops.push(['wlv', pick(ids), Math.floor(rnd() * 40) - 3])
  else if (u < 0.34) ops.push(['slv', pick(skills), Math.floor(rnd() * 25) - 2])
  else if (u < 0.37) ops.push(['dailyUsed', 20000 + Math.floor(rnd() * 3)])
  else if (u < 0.40) ops.push(['dailyRec', 20000 + Math.floor(rnd() * 3)])
  else if (u < 0.43) ops.push(['addFree', Math.floor(rnd() * 3)])
  else if (u < 0.45) ops.push(['useFree'])
  else if (u < 0.50) ops.push(['toolbar', rnd() < 0.5 ? [pick(ids), pick(ids)] : null])
  else if (u < 0.53) ops.push(['equipped', rnd() < 0.5 ? { [pick(ids)]: true } : null])
  else if (u < 0.56) ops.push(['setEquipped', pick(ids), rnd() < 0.3 ? { [pick(ids)]: true } : null])
  else if (u < 0.60) ops.push(['adMark', pick(floors), pick(['revive', 'double', 'freeUp', 'overdrive'])])
  else if (u < 0.62) ops.push(['adClear', pick(floors)])
  else if (u < 0.66) ops.push(['seg', pick(floors)])
  else if (u < 0.74) ops.push(['buff', pick(buffs), rnd() < 0.4 ? Math.floor(rnd() * 6) : null, rnd() < 0.3 ? Math.floor(rnd() * 5) + 1 : null])
  else if (u < 0.78) ops.push(['clear', pick(['park', 'town', 'reinforce_park', 'endless_1_park', 'endless_2_town', 'endless_3_park', 'endless_5_town']), pick([41, 55, 61, 80])])
  else if (u < 0.81) ops.push(['prune', pick(floors)])
  else if (u < 0.84) ops.push(['tick', Math.floor(rnd() * 30) / 10])
  else if (u < 0.86) ops.push(['dirty', Math.floor(rnd() * 70)])
  else if (u < 0.90) ops.push(['snap'])
  else if (u < 0.93) ops.push(['restore'])
  else if (u < 0.96) ops.push(['roundtrip'])
  else ops.push(['setFloor', pick(floors)])
}
// 读档规整：各种脏数据
const raws = [
  {}, { version: 0, floor: -4, best: '12', coins: 1e9, starter: 2.7, consecFails: -1, freeUps: '2' },
  { weapons: [1, 2], coinTools: ['drill'], skills: ['x'], toolbarPins: [], cleared: [], adUsed: [], buffPicks: { list: { 1: { id: 'wall_dmg' } } } },
  { weapons: { tower_tornado: { owned: true, lv: 31 }, tornado: { owned: false, lv: 12 }, sledge: { owned: false, lv: 0 } }, toolbarPins: { tower_nuke: true, x: false },
    equipped: '', dailyFreeUp: 'x', buffPicks: 3, floor: 241, adUsed: { 130: { revive: true }, 170: { double: true }, 205: { freeUp: true }, abc: { x: true } },
    cleared: { endless_1_park: { lv41: true }, endless_4_town: { lv61: true }, endless_x: { lv1: true } }, stats: { plays: 'x', earned: '77', bestHit: 9.5 } },
]

function runTs() {
  let saves = 0
  let disk = null
  TowerSave.setStorage({ read: () => disk, write: (_k, t) => { disk = t; saves++; return true } })
  TowerSave.setState(State)
  TowerSave._resetForTest()
  M.TowerArsenal.ensureLoaded()
  let snap = null
  const out = []
  for (const [op, a, b, c] of ops) {
    let r = 'nil'
    switch (op) {
      case 'addCoins': r = TowerSave.addCoins(a); break
      case 'spend': r = TowerSave.spendCoins(a); break
      case 'deduct': r = TowerSave.deductCoins(a); break
      case 'own': TowerSave.ownWeapon(a, b); break
      case 'pin': r = TowerSave.setPin(a, b); r = [r[0], r[1] ?? 'nil']; if (r[1] === 'nil') r.pop(); break
      case 'starter': TowerSave.setStarter(a); break
      case 'wlv': TowerSave.setWeaponLevel(a, b); r = TowerSave.weaponLevel(a); break
      case 'slv': TowerSave.setSkillLevel(a, b); r = TowerSave.skillLevel(a); break
      case 'dailyUsed': r = TowerSave.dailyFreeUpUsed(a); break
      case 'dailyRec': TowerSave.recordDailyFreeUp(a); break
      case 'addFree': r = TowerSave.addFreeUp(a); break
      case 'useFree': r = TowerSave.useFreeUp(); break
      case 'toolbar': r = TowerSave.toolbarIds(a); break
      case 'equipped': r = TowerSave.equipped(a); break
      case 'setEquipped': TowerSave.setEquipped(a, b); break
      case 'adMark': TowerSave.markAdUsed(a, b); r = TowerSave.adUsed(a, b); break
      case 'adClear': TowerSave.clearFloorAdUsed(a); break
      case 'seg': r = [TowerSave.segmentOf(a), TowerSave.ensureBuffSegment(a), TowerBuffs.segment(), TowerBuffs.count(), TowerBuffs.isFull()]; break
      case 'buff': r = [...TowerBuffs.pick(a, b, c), TowerBuffs.list().map(x => [x.id, x.lv]), TowerBuffs.summaryText(),
        TowerBuffs.radiusMul(), TowerBuffs.damageMul(), TowerBuffs.applyLoadBuster(0.4), TowerBuffs.coinMul(), TowerBuffs.swingMul(), TowerBuffs.cooldownMul(),
        TowerBuffs.timeAdd(), TowerBuffs.critChanceAdd(), TowerBuffs.critMulAdd(), TowerBuffs.aftershockInfo(), TowerBuffs.level(a, c)]; break
      case 'clear': TowerSave.markCleared(a, b); r = [TowerSave.isCleared(a, b), Object.keys(TowerSave.clearedMap(a)).sort()]; break
      case 'prune': r = TowerSave.pruneEndless(a); break
      case 'tick': TowerSave.tick(a); break
      case 'dirty': TowerSave.markDirty(a); break
      case 'snap': snap = TowerSave.snapshotAndEnter(State, Run); r = [State.coins, State.tool, Object.keys(State.owned).sort(), { ...State.toolLv }]; break
      case 'restore': TowerSave.restoreState(State, Run, snap); r = [State.coins, State.tool]; break
      case 'roundtrip': TowerSave.save(); r = TowerSave.load(); break
      case 'setFloor': TowerSave.data.floor = a; break
    }
    out.push({ r, data: JSON.parse(JSON.stringify(TowerSave.data)), frac: TowerSave.coinFrac, dirty: TowerSave.dirty, dc: TowerSave.dirtyCoins, saves })
  }
  const loads = raws.map(raw => { TowerSave.loadRaw(raw); return JSON.parse(JSON.stringify(TowerSave.data)) })
  return { out, loads }
}

const lua = runTowerLua(`
local State = require('Game.State')
State.Save = function() end
local Run = require('Game.Run')
local TS = require('Game.TowerSave')
local TB = require('Game.TowerBuffs')
-- 实际游戏里 Tower 一加载就 require 了 TowerWeapons，武器注册表在第一次查元数据时全量加载；这里先加载好（TS 那边同样已加载）
require('Game.TowerWeapons')
require('Game.TowerArsenal').EnsureLoaded()
local function deep(t) if type(t) ~= 'table' then return t end local o = {} for k, v in pairs(t) do o[k] = deep(v) end return o end
local function sortedKeys(t) local o = {} for k in pairs(t or {}) do o[#o + 1] = k end table.sort(o) return o end
local saves = 0
local origFile = File
File = function(name, mode) local f = origFile(name, mode); local w = f.WriteString; f.WriteString = function(self, s) saves = saves + 1; w(self, s) end; return f end
TS.Reset = TS.Reset
TS.data = (function() SET_DISK({}); TS.Load(); return TS.data end)()
TS.coinFrac, TS.dirty, TS.saveTimer, TS.dirtyCoins = 0.0, false, 0.0, 0
local snap = nil
local ops = ${toLua(ops)}
local out = {}
for i, st in ipairs(ops) do
  local op, a, b, c = st[1], st[2], st[3], st[4]
  local r = 'nil'
  if op == 'addCoins' then r = TS.AddCoins(a)
  elseif op == 'spend' then r = TS.SpendCoins(a)
  elseif op == 'deduct' then r = TS.DeductCoins(a)
  elseif op == 'own' then TS.OwnWeapon(a, b)
  elseif op == 'pin' then r = { TS.SetPin(a, b) }
  elseif op == 'starter' then TS.SetStarter(a)
  elseif op == 'wlv' then TS.SetWeaponLevel(a, b); r = TS.WeaponLevel(a)
  elseif op == 'slv' then TS.SetSkillLevel(a, b); r = TS.SkillLevel(a)
  elseif op == 'dailyUsed' then r = TS.DailyFreeUpUsed(a)
  elseif op == 'dailyRec' then TS.RecordDailyFreeUp(a)
  elseif op == 'addFree' then r = TS.AddFreeUp(a)
  elseif op == 'useFree' then r = TS.UseFreeUp()
  elseif op == 'toolbar' then r = TS.ToolbarIds(a)
  elseif op == 'equipped' then r = TS.Equipped(a)
  elseif op == 'setEquipped' then TS.SetEquipped(a, b)
  elseif op == 'adMark' then TS.MarkAdUsed(a, b); r = TS.AdUsed(a, b)
  elseif op == 'adClear' then TS.ClearFloorAdUsed(a)
  elseif op == 'seg' then r = { TS.SegmentOf(a), TS.EnsureBuffSegment(a), TB.Segment(), TB.Count(), TB.IsFull() }
  elseif op == 'buff' then
    local ok, lv = TB.Pick(a, b, c)
    local list = {}
    for k, x in ipairs(TB.List()) do list[k] = { x.id, x.lv } end
    r = { ok, lv, list, TB.SummaryText(), TB.RadiusMul(), TB.DamageMul(), TB.ApplyLoadBuster(0.4), TB.CoinMul(), TB.SwingMul(), TB.CooldownMul(),
      TB.TimeAdd(), TB.CritChanceAdd(), TB.CritMulAdd(), { TB.AftershockInfo() }, TB.Level(a, c) }
  elseif op == 'clear' then TS.MarkCleared(a, b); r = { TS.IsCleared(a, b), sortedKeys(TS.ClearedMap(a)) }
  elseif op == 'prune' then r = TS.PruneEndless(a)
  elseif op == 'tick' then TS.Tick(a)
  elseif op == 'dirty' then TS.MarkDirty(a)
  elseif op == 'snap' then snap = TS.SnapshotAndEnter(State, Run); r = { State.coins, State.tool, sortedKeys(State.owned), deep(State.toolLv) }
  elseif op == 'restore' then TS.RestoreState(State, Run, snap); r = { State.coins, State.tool }
  elseif op == 'roundtrip' then TS.Save(); r = TS.Load()
  elseif op == 'setFloor' then TS.data.floor = a end
  out[i] = { r = deep(r), data = deep(TS.data), frac = TS.coinFrac, dirty = TS.dirty, dc = TS.dirtyCoins, saves = saves }
end
local raws = ${toLua(raws)}
local loads = {}
for i, raw in ipairs(raws) do SET_DISK(raw); TS.Load(); loads[i] = deep(TS.data) end
print(json({ out = out, loads = loads }))`)

const ts = runTs()
for (let i = 0; i < ops.length; i++) {
  close(norm(JSON.parse(JSON.stringify(ts.out[i]))), norm(lua.out[i]), `#${i} ${JSON.stringify(ops[i])}`)
}
for (let i = 0; i < raws.length; i++) close(norm(ts.loads[i]), norm(lua.loads[i]), `读档 #${i}`)
const finalSaves = ts.out[ts.out.length - 1].saves
assert.ok(finalSaves > 50)
assert.ok(ts.out.some(o => Array.isArray(o.r) && o.r[1] === '携带已满9格'))
assert.ok(ts.out.some(o => Array.isArray(o.r) && o.r[0] === false && o.r.length > 3), '增益满槽没传替换位')
console.log(`tower-save ok：${ops.length} 步随机操作（钱包 / 武器 / 携带 / 免费升级 / 广告记录 / 增益槽 / 通关进度 / 无尽清理 / 快照）+ ${raws.length} 份脏存档逐步一致；落盘 ${finalSaves} 次`)
