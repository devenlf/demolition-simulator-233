// 对拍：80 单 + 训练场每单的物价表（Config.lua 函数 + Run.lua 物价 / 窗口）——
// PriceBase、每件工具价格、开工备用金、补给额、炸药包价、工具等级价、通用升级价、工期、星级线、耗材系数、收入系数、
// 本段主力、金色箱候选、工具栏、旧经济的 UpgradeCost / ToolLevelCost / PackPrice
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { close } from './_lua.mjs'

const M = await load(['assets/scripts/game/run', 'assets/scripts/game/config-fn', 'assets/scripts/game/state'])
const { Run, CFG, TOOLS, UPGRADES, CONTRACT_ORDER, CONTRACTS, upkeepScale, packPrice, incomeMul, starLine, upgradeCost, toolLevelCost } = M

const NIL = -1
const ids = [...CONTRACT_ORDER, 'training']

// ---------------------------------------------------------------- TS 这边
function tsTable() {
  const out = {}
  ids.forEach((id, i) => {
    const d = CONTRACTS[id]
    const n = id === 'training' ? 0 : i + 1
    out[id] = {
      time: d.time, unlock: d.unlock, no: d.no,
      starLine: id === 'training' ? 0 : starLine(n, d.unlock),
      upkeepScale: upkeepScale(d), packOld: packPrice(d), incomeMul: incomeMul(d),
      priceBase: Run.priceBase(d), startBudget: Run.startBudget(d), supply: Run.supplyAmount(d), pack: Run.packPrice(d),
      tools: TOOLS.map(t => Run.toolPrice(t.id, d) ?? NIL),
      levels: Array.from({ length: 12 }, (_, lv) => Run.levelCost(lv, d) ?? NIL),
      ups: UPGRADES.map(u => Array.from({ length: u.max + 2 }, (_, lv) => Run.upgradeCost(u.id, lv, d))),
      main: Run.mainTool(d) ?? '', gold: Run.goldPool(d), bar: Run.toolIds(d), win: Run.windowIndex(d), entry: Run.entry(d),
      dyn: Run.hasDynamite(d),
    }
  })
  return out
}

// ---------------------------------------------------------------- 原版
const lua = runLua(`
local C = require('Game.Config'); local R = require('Game.Run')
local ids = {}
for _, id in ipairs(C.ContractOrder) do ids[#ids + 1] = id end
ids[#ids + 1] = 'training'
local NIL = ${NIL}
local out = {}
for i, id in ipairs(ids) do
  local d = C.Contracts[id]
  local n = id == 'training' and 0 or i
  local tools = {}
  for k, t in ipairs(C.Tools) do tools[k] = R.ToolPrice(t.id, d) or NIL end
  local levels = {}
  for lv = 0, 11 do levels[lv + 1] = R.LevelCost(lv, d) or NIL end
  local ups = {}
  for k, u in ipairs(C.Upgrades) do
    local row = {}
    for lv = 0, u.max + 1 do row[lv + 1] = R.UpgradeCost(u.id, lv, d) end
    ups[k] = row
  end
  out[id] = {
    time = d.time, unlock = d.unlock, no = d.no, starLine = id == 'training' and 0 or C.StarLine(n, d.unlock),
    upkeepScale = C.UpkeepScale(d), packOld = C.PackPrice(d), incomeMul = C.IncomeMul(d),
    priceBase = R.PriceBase(d), startBudget = R.StartBudget(d), supply = R.SupplyAmount(d), pack = R.PackPrice(d),
    tools = tools, levels = levels, ups = ups, main = R.MainTool(d) or '', gold = R.GoldPool(d), bar = R.ToolIds(d),
    win = R.WindowIndex(d), entry = R.Entry(d), dyn = R.HasDynamite(d),
  }
end
-- 旧经济的价格表 + 工期倍数 + 星数线（任意 old）
local oldUp, oldLv, tm, sl = {}, {}, {}, {}
for k, u in ipairs(C.Upgrades) do local row = {} for lv = 0, u.max do row[lv + 1] = C.UpgradeCost(u, lv) end oldUp[k] = row end
for k, t in ipairs(C.Tools) do local row = {} for lv = 0, 11 do row[lv + 1] = C.ToolLevelCost(t, lv) or NIL end oldLv[k] = row end
for no = 1, 80 do tm[no] = R.TimeMul(no) end
for n = 1, 90 do sl[n] = C.StarLine(n, 7) end
local noDef = { scale = C.UpkeepScale(nil), pack = C.PackPrice(nil), inc = C.IncomeMul(nil), pb = R.PriceBase(nil) }
print(json({ t = out, oldUp = oldUp, oldLv = oldLv, tm = tm, sl = sl, noDef = noDef }))
`)

const ts = tsTable()
for (const id of ids) {
  const a = ts[id], b = lua.t[id]
  if (!Array.isArray(b.gold)) b.gold = [] // 空表在 Lua json 里是 {}
  assert.deepStrictEqual(a, b, id) // 浮点也逐位相等
}

// 旧经济 + 工期倍数 + 星数线
close(UPGRADES.map(u => Array.from({ length: u.max + 1 }, (_, lv) => upgradeCost(u, lv))), lua.oldUp, 'oldUp')
close(TOOLS.map(t => Array.from({ length: 12 }, (_, lv) => toolLevelCost(t, lv) ?? NIL)), lua.oldLv, 'oldLv')
close(Array.from({ length: 80 }, (_, i) => Run.timeMul(i + 1)), lua.tm, 'timeMul')
close(Array.from({ length: 90 }, (_, i) => starLine(i + 1, 7)), lua.sl, 'starLine')
close({ scale: upkeepScale(null), pack: packPrice(null), inc: incomeMul(null), pb: Run.priceBase(null) }, lua.noDef, 'noDef')

// 抽查几个原版验收文档里的数（docs/每单一局-验收.md 的表是旧初值，这里只核结构）
assert.equal(ts.shack.entry, 'hammer')
assert.equal(ts.training.priceBase, 1000)
assert.equal(ts.lv80.bar.includes('ad_plasma'), true)
assert.equal(Run.windowCount(), 7)
console.log(`econ ok：${ids.length} 单 × ${TOOLS.length} 件工具的价格 / 备用金 / 补给 / 炸药 / 等级 / 升级 / 工期 / 星数线 和原版一致`)
