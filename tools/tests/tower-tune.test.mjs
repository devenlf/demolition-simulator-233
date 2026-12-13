// 爬塔数值对拍（原版 2bf27d7，tools/parity/tower-pin.json）：
//   · 导出数据和原版运行时的表逐项一致（TowerTune 全部非函数字段、TowerFloors 1–120、TowerBuffs.POOL、TowerWeapons.LIST / EVO_DESCS、
//     AdService.TOWER_PLACEMENTS、9 个武器模块的规范化 tool / _meta / skill（TowerArsenal.Register 之后））；
//   · TowerTune 全部公式：第 1–400 层（含 121+ 无限 3 圈）的 FloorMeta / Kind / TargetCells / ClearWorkMul / Hardness / ExpectedRate /
//     FloorIncome / CoinPerCellMul / ClearBonus / TimeLimit（加时 0 / 5 / 10 级）/ 疲软 0–14 连败 / 词缀抽取（含 special 互斥）/ 紧凑文本；
//     武器买价、升级价 Lv1–30、档位、Lv 加成、面板倍率、单武器调参（含破城巨锤 1/2/3 段）、技能价与效果文案、TuneHash、短名、按解锁层查武器。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runTowerLua, norm } from './_tower.mjs'
import { close } from './_lua.mjs'

const M = await load(['assets/scripts/game/tower/tower-tune', 'assets/scripts/game/tower/tower-weapons', 'assets/scripts/game/tower/tower-buffs',
  'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/data/tower-tune', 'assets/scripts/game/data/tower-floors',
  'assets/scripts/game/data/tower-buffs', 'assets/scripts/game/data/tower-weapons'])
const { TowerTune, TowerWeapons, TowerBuffs, TowerArsenal, TOWER_TUNE, TOWER_FLOORS, TOWER_BUFFS, TOWER_WEAPONS } = M

// ---------------------------------------------------------------- 1. 导出数据 = 原版运行时
const luaData = runTowerLua(`
local TT = require('Data.TowerTune')
local TF = require('Data.TowerFloors')
local TB = require('Game.TowerBuffs')
local TW = require('Game.TowerWeapons')
local adStub = package.loaded['Game.AdService']
package.loaded['Game.AdService'] = nil
local AS = require('Game.AdService')
package.loaded['Game.AdService'] = adStub
local TA = require('Game.TowerArsenal')
local tune = {}
for k, v in pairs(TT) do if type(v) ~= 'function' then tune[k] = v end end
local evo = {}
for k, v in pairs(TW.EVO_DESCS) do evo[k] = v end
local ars = {}
for i, w in ipairs(TA.All()) do
  ars[i] = { id = w.id, seq = w._seq, tool = w.tool, meta = w._meta, skill = w.skill, evo = TW.EVO_DESCS[w.id] }
end
print(json({ tune = tune, floors = TF, buffs = { MAX_SLOTS = TB.MAX_SLOTS, POOL = TB.POOL }, list = TW.LIST, evo = evo, ads = AS.TOWER_PLACEMENTS, ars = ars }))`)

// REGION_BUMP 是整数键表：Lua json 成 {"21":…}，导出也是 {"21":…}
close(norm(TOWER_TUNE), norm(luaData.tune), 'TOWER_TUNE')
close(norm(TOWER_FLOORS), norm(luaData.floors), 'TOWER_FLOORS')
close(norm(TOWER_BUFFS), norm(luaData.buffs), 'TOWER_BUFFS')
close(norm(TOWER_WEAPONS.LIST), norm(luaData.list), 'TowerWeapons.LIST')
close(norm(TOWER_WEAPONS.EVO_DESCS), norm(luaData.evo), 'EVO_DESCS')
close(norm(TOWER_WEAPONS.TOWER_PLACEMENTS), norm(luaData.ads), 'TOWER_PLACEMENTS')
assert.equal(TOWER_FLOORS.length, 120)

// 注册表：顺序、_seq、规范化后的 tool / _meta / skill、Lv10/20/30 描述
const tsArs = TowerArsenal.all().map(w => ({ id: w.id, seq: w._seq, tool: w.tool, meta: w._meta, skill: w.skill ?? undefined, evo: TowerWeapons.evoDescs(w.id) }))
close(norm(JSON.parse(JSON.stringify(tsArs))), norm(luaData.ars), 'TowerArsenal')
assert.equal(tsArs.length, 9)

// ---------------------------------------------------------------- 2. 公式
const floors = []
for (let n = 1; n <= 400; n++) floors.push(n)
floors.push(0, -3, 1000, 4321)
const specials = [null, 'topple', 'sequence', 'blast', 'precision']
const coinIds = TOWER_TUNE.COIN_TOOLS.map(w => w.id)
const superIds = TOWER_TUNE.SUPER_WEAPONS.map(w => w.id)
const allIds = [...coinIds, ...superIds, 'nope']
const skillIds = TOWER_TUNE.SKILLS.map(s => s.id).concat(['nope'])

function tsRun() {
  const out = { floors: [], weapons: {}, skills: {}, misc: {} }
  for (const n of floors) {
    const aff = specials.map(sp => TowerTune.floorAffixes(n, sp).map(a => a.id))
    const affDefs = TowerTune.floorAffixes(n, null)
    out.floors.push({
      n, meta: TowerTune.floorMeta(n), kind: TowerTune.kind(n), tr: TowerTune.targetRatio(n), etr: TowerTune.effectiveTargetRatio(n),
      tc: TowerTune.targetCells(n), cwm: TowerTune.clearWorkMul(n), h: TowerTune.hardness(n), er: TowerTune.expectedRate(n),
      fi: TowerTune.floorIncome(n), cpc: [TowerTune.coinPerCellMul(n, 0), TowerTune.coinPerCellMul(n, 7), TowerTune.coinPerCellMul(n, null)],
      cb: [TowerTune.clearBonus(n, 0), TowerTune.clearBonus(n, 13)], tl: [TowerTune.timeLimit(n, 0), TowerTune.timeLimit(n, 5), TowerTune.timeLimit(n, 10)],
      wk: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(f => TowerTune.weakenMul(f, n)),
      aff, fmt: TowerTune.formatAffixesShort(affDefs),
    })
  }
  for (const id of allIds) {
    const ups = []
    for (let lv = 0; lv <= 31; lv++) ups.push(TowerTune.weaponUpCost(id, lv))
    const boosts = []
    for (const lv of [1, 2, 9, 10, 11, 19, 20, 29, 30]) for (const st of [null, 1, 2, 3, 5]) boosts.push([TowerTune.weaponBoost(id, lv, st), TowerTune.weaponPanelStats(id, lv, st)])
    const tunes = [null, 0, 1, 2, 3, 4].map(st => TowerTune.tune(id, st))
    out.weapons[id] = {
      price: TowerTune.coinToolPrice(id), ups, tier: [TowerTune.weaponTierMul(id, null), TowerTune.weaponTierMul(id, 2), TowerTune.weaponTierMul(id, 3)],
      boosts, tunes, short: TowerTune.weaponShortName(id), meta: TowerTune.weaponMeta(id),
    }
  }
  for (const id of skillIds) {
    const costs = [], texts = []
    for (let lv = -1; lv <= 21; lv++) { costs.push(TowerTune.skillUpCost(id, lv)); texts.push(TowerTune.skillEffectText(id, lv)) }
    out.skills[id] = { costs, texts, meta: TowerTune.skillMeta(id) ?? null }
  }
  out.misc = {
    hash: TowerTune.tuneHash(),
    byUnlock: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 5].map(f => (TowerTune.weaponByUnlockFloor(f) || {}).id ?? null),
    allSuperIds: TowerTune.allSuperWeaponIds(null),
    allSuperIdsFn: TowerTune.allSuperWeaponIds(id => (id === 'chain_hammer' ? {} : null)),
    allSuperMetas: TowerTune.allSuperMetas().map(m => m.id),
    superWeaponMetas: TowerWeapons.superWeaponMetas().map(m => m.id),
    hammerEvo: [1, 9, 10, 19, 20, 29, 30].map(lv => TowerWeapons.hammerEvo(lv)),
    hammerPower: [0, 1, 2, 3].map(s => TowerWeapons.hammerPower(s)),
    shortNone: TowerTune.weaponShortName(null),
    rolls: [1, 5, 10, 15, 20, 25, 40, 80, 120, 121, 999].flatMap(f => [0, 1, 2, 7].map(r => TowerBuffs.rollChoices(f, r, r > 0 ? ['wall_dmg', 'fast_cd', 'coin_bonus'] : null).map(d => d.id))),
    fmtCases: [[], ['reinforced'], ['reinforced', 'coin_floor'], ['reinforced', 'heavy_load', 'rush_time'], ['blast_proof', 'rickety', 'crate_floor', 'rush_start']]
      .map(ids => TowerTune.formatAffixesShort(ids.map(i => TowerTune.affixDef(i)))),
  }
  return out
}

const lua = runTowerLua(`
local TT = require('Data.TowerTune')
local TW = require('Game.TowerWeapons')
local TB = require('Game.TowerBuffs')
local floors = ${JSON.stringify(floors).replace('[', '{').replace(/]$/, '}')}
local specials = { 'none', 'topple', 'sequence', 'blast', 'precision' }
local allIds = { ${allIds.map(i => JSON.stringify(i)).join(',')} }
local skillIds = { ${skillIds.map(i => JSON.stringify(i)).join(',')} }
local function ids(list) local o = {} for i, a in ipairs(list) do o[i] = a.id end return o end
local function pair(a, b) return { a, b } end
local out = { floors = {}, weapons = {}, skills = {}, misc = {} }
for i, n in ipairs(floors) do
  local aff = {}
  for k, sp in ipairs(specials) do aff[k] = ids(TT.FloorAffixes(n, sp ~= 'none' and sp or nil)) end
  local wk = {}
  for f = 0, 14 do wk[#wk + 1] = TT.WeakenMul(f, n) end
  out.floors[i] = { n = n, meta = TT.FloorMeta(n), kind = TT.Kind(n), tr = TT.TargetRatio(n), etr = TT.EffectiveTargetRatio(n),
    tc = TT.TargetCells(n), cwm = TT.ClearWorkMul(n), h = TT.Hardness(n), er = TT.ExpectedRate(n), fi = TT.FloorIncome(n),
    cpc = { TT.CoinPerCellMul(n, 0), TT.CoinPerCellMul(n, 7), TT.CoinPerCellMul(n, nil) },
    cb = { TT.ClearBonus(n, 0), TT.ClearBonus(n, 13) }, tl = { TT.TimeLimit(n, 0), TT.TimeLimit(n, 5), TT.TimeLimit(n, 10) },
    wk = wk, aff = aff, fmt = TT.FormatAffixesShort(TT.FloorAffixes(n, nil)) }
end
for _, id in ipairs(allIds) do
  local ups = {}
  for lv = 0, 31 do ups[#ups + 1] = TT.WeaponUpCost(id, lv) or 'nil' end
  local boosts = {}
  for _, lv in ipairs({ 1, 2, 9, 10, 11, 19, 20, 29, 30 }) do
    for _, st in ipairs({ 'nil', 1, 2, 3, 5 }) do
      local s = st ~= 'nil' and st or nil
      boosts[#boosts + 1] = { { TT.WeaponBoost(id, lv, s) }, { TT.WeaponPanelStats(id, lv, s) } }
    end
  end
  local tunes = {}
  for _, st in ipairs({ 'nil', 0, 1, 2, 3, 4 }) do tunes[#tunes + 1] = TT.Tune(id, st ~= 'nil' and st or nil) end
  out.weapons[id] = { price = TT.CoinToolPrice(id) or 'nil', ups = ups, tier = { TT.WeaponTierMul(id, nil), TT.WeaponTierMul(id, 2), TT.WeaponTierMul(id, 3) },
    boosts = boosts, tunes = tunes, short = TT.WeaponShortName(id), meta = TT.WeaponMeta(id) or 'nil' }
end
for _, id in ipairs(skillIds) do
  local costs, texts = {}, {}
  for lv = -1, 21 do costs[#costs + 1] = TT.SkillUpCost(id, lv) or 'nil'; texts[#texts + 1] = TT.SkillEffectText(id, lv) end
  out.skills[id] = { costs = costs, texts = texts, meta = TT.SkillMeta(id) or 'nil' }
end
local byUnlock = {}
for _, f in ipairs({ 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 5 }) do local w = TT.WeaponByUnlockFloor(f); byUnlock[#byUnlock + 1] = w and w.id or 'nil' end
local hevo, hpow = {}, {}
for _, lv in ipairs({ 1, 9, 10, 19, 20, 29, 30 }) do hevo[#hevo + 1] = TW.HammerEvo(lv) end
for _, s in ipairs({ 0, 1, 2, 3 }) do hpow[#hpow + 1] = TW.HammerPower(s) end
local rolls = {}
for _, f in ipairs({ 1, 5, 10, 15, 20, 25, 40, 80, 120, 121, 999 }) do
  for _, r in ipairs({ 0, 1, 2, 7 }) do rolls[#rolls + 1] = ids(TB.RollChoices(f, r, r > 0 and { 'wall_dmg', 'fast_cd', 'coin_bonus' } or nil)) end
end
local fmtCases = {}
for i, idl in ipairs({ {}, { 'reinforced' }, { 'reinforced', 'coin_floor' }, { 'reinforced', 'heavy_load', 'rush_time' }, { 'blast_proof', 'rickety', 'crate_floor', 'rush_start' } }) do
  local defs = {}
  for k, a in ipairs(idl) do defs[k] = TT.AffixDef(a) end
  fmtCases[i] = TT.FormatAffixesShort(defs)
end
local metas = {}
for i, m in ipairs(TT.AllSuperMetas()) do metas[i] = m.id end
local smetas = {}
for i, m in ipairs(TW.SuperWeaponMetas()) do smetas[i] = m.id end
out.misc = { hash = TT.TuneHash(), byUnlock = byUnlock, allSuperIds = TT.AllSuperWeaponIds(nil),
  allSuperIdsFn = TT.AllSuperWeaponIds(function(id) return id == 'chain_hammer' and {} or nil end),
  allSuperMetas = metas, superWeaponMetas = smetas, hammerEvo = hevo, hammerPower = hpow, shortNone = TT.WeaponShortName(nil),
  rolls = rolls, fmtCases = fmtCases }
print(json(out))`)

const ts = JSON.parse(JSON.stringify(tsRun(), (k, v) => (v === null ? 'nil' : v)))
// Lua 的 nil 在数组里写成了 'nil'；TS 的 null 同样换成 'nil'（上面的 replacer）
for (let i = 0; i < floors.length; i++) {
  const a = norm(ts.floors[i]), b = norm(lua.floors[i])
  close(a, b, `第 ${floors[i]} 层`)
}
for (const id of allIds) close(norm(ts.weapons[id]), norm(lua.weapons[id]), `武器 ${id}`)
for (const id of skillIds) close(norm(ts.skills[id]), norm(lua.skills[id]), `技能 ${id}`)
for (const k of Object.keys(ts.misc)) close(norm(ts.misc[k]), norm(lua.misc[k]), `misc.${k}`)

// 几个关键数值留个底（原版数值还在调：对不上时先看是不是原版改了，再 node tools/export-tower.mjs 重导）
assert.equal(TowerTune.FULL_CLEAR, 0.96)
assert.equal(TowerTune.kind(10), 'boss')
assert.equal(TowerTune.kind(121), TowerTune.kind(81))
assert.ok(TowerTune.hardness(121) > TowerTune.hardness(81) * 2.4)
assert.equal(TowerTune.weakenMul(2, 5), 0.88)
assert.equal(TowerTune.weakenMul(100, 5), 0.5)
console.log(`tower-tune ok：数据 6 张表、9 个武器模块一致；${floors.length} 层 × 公式、${allIds.length} 把武器、${skillIds.length} 项技能、三选一 ${ts.misc.rolls.length} 次一致；TuneHash ${ts.misc.hash}`)
