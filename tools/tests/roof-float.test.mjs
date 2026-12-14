// 房顶悬空回归 + 对拍（≈ 原版 1c2e7b6 Dev/roof_float_test.lua，4f66ffd 修房顶悬空）：
//   每栋楼（街道 20 单合同 + 大地块第 21–80 单里出现的楼，按原版同一个键去重，共 589 栋）开局稳一下
//   （街道单照 Site.Load：外壳楼 AnchorLoose、格子楼 SolveSupport + 补回；大地块照 District：Blueprint + Wall.new + AnchorLoose），
//   先看完好时 SolveSupport 掉不掉东西，再把底下 1.5 米全拆掉、反复算支撑直到不再掉，剩下的格子都算悬空。
//   原版断言：0 栋悬空、完好时 0 栋掉东西；这里另外逐栋对拍原版（钉住格数 / 孤立小块 / 开局掉落 / 拆掉 / 掉落 / 轮数 / 剩余 / 剩余钉子 / 剩余高度范围）。
// 原版那边不走 Site.Load / 场景帧（V.atFrame），只照抄它建楼和 probe 的那几行（Site.lua stabilize 里的 RebuildDirty 只建网格，不影响格子）。
import assert from 'node:assert/strict'
import { runLua } from '../parity/run-lua.mjs'
import { loadVoxel, LUA_PRE } from './_voxel.mjs'

const M = await loadVoxel(['assets/scripts/game/wall', 'assets/scripts/game/buildings', 'assets/scripts/game/level-site', 'assets/scripts/game/gen'])
const { Wall, getBuilding, levelSiteSlots, LEVEL_BY_NO, genBuild, loadVariant, blueprint, variantKey, CONFIG } = M

// ---------------------------------------------------------------- 原版那边
const t0 = performance.now()
const L = runLua(LUA_PRE + `
local Config = require('Game.Config')
local Wall = require('Game.Wall')
local Synty = require('Game.Synty')
local Gen = require('Game.Gen')
local Buildings = require('Game.Buildings')
local Levels = require('Data/Levels')
local LevelSite = require('Game.LevelSite')
local scene = NewNode('scene')
-- 原版问题（PLAN 第 6 节）：Wall.lua 的 LOSS_BY_CS 按格子尺寸缓存「材质 → 横向衰减」，表在这个尺寸第一次求支撑时按当时 Config.Materials 建好，
-- 之后才注册的城市包材质（Synty.RegisterMaterials 按楼注册）求支撑时查不到、一律按砖算——同一栋楼的结果随前面建过哪栋楼变。
-- 原版 feat/tower 3f29302（WIP，还没进 origin/main）已改成按需补查，和 233 的每栋楼自己的 palLoss 一样。这里每栋楼前清空这张表（= 每栋都像本进程第一栋）
do
  local function upval(f, name)
    for i = 1, 200 do
      local n, v = debug.getupvalue(f, i)
      if not n then return nil end
      if n == name then return v end
    end
  end
  local core = upval(Wall.SolveSupport, 'solveSupportCore')
  local ltf = upval(core, 'lossTableFor')
  LOSS_BY_CS_ = upval(ltf, 'LOSS_BY_CS')
  assert(type(LOSS_BY_CS_) == 'table', '原版 Wall.lua 改了：找不到 LOSS_BY_CS')
end

-- roof_float_test.lua probe（逐行照抄，只把 print 换成返回一行摘要）
local function probe(w, tag)
  local hp, nx, ny, nz = w.hp, w.nx, w.ny, w.nz
  local nxy = nx * ny
  local anchored, lone = 0, 0
  for i, v in pairs(w.anchors) do
    if hp[i] > 0 then
      anchored = anchored + 1
      if v == 2 then lone = lone + 1 end
    end
  end
  if w.elevated then return { tag, w.total, anchored, lone, -1 } end
  local loose0 = #w:SolveSupport()
  if loose0 > 0 then w:Fill(w.ny) end
  local cut = math.max(1, math.ceil(1.5 / w.cell))
  local removed = 0
  for z = 0, nz - 1 do
    for y = 0, math.min(cut, ny) - 1 do
      for x = 0, nx - 1 do
        local i = 1 + x + nx * (y + ny * z)
        if hp[i] > 0 then hp[i] = 0; w.solid = w.solid - 1; removed = removed + 1 end
      end
    end
  end
  local fell, rounds = 0, 0
  for _ = 1, 20 do
    local f = w:SolveSupport()
    rounds = rounds + 1
    fell = fell + #f
    if #f == 0 then break end
  end
  local remain, remA, ymin, ymax = 0, 0, -1, -1
  for i = 1, nxy * nz do
    if hp[i] > 0 then
      remain = remain + 1
      if w.anchors[i] then remA = remA + 1 end
      local y = ((i - 1) // nx) % ny
      if ymin < 0 or y < ymin then ymin = y end
      if y > ymax then ymax = y end
    end
  end
  return { tag, w.total, anchored, lone, loose0, cut, removed, fell, rounds, remain, remA, ymin, ymax }
end

local jobs = {}
for _, id in ipairs(Config.ContractOrder) do
  local def = Config.Contracts[id]
  if not def.level then jobs[#jobs + 1] = { kind = "site", id = id, b = def.building } end
end
local seen = {}
for no = 21, 80 do
  local lv = Levels.byNo[no]
  if lv then
    for _, b in ipairs(LevelSite.Slots(lv)) do
      local key = b.gen and ("gen:" .. tostring(b.gen.gen) .. ":" .. tostring(b.gen.label)) or Synty.VariantKey(b.model, b)
      if not seen[key] then
        seen[key] = true
        jobs[#jobs + 1] = { kind = "district", id = "#" .. no .. " " .. tostring(b.label or key), b = b }
      end
    end
  end
end

local out = {}
for k, job in ipairs(jobs) do
  for cs in pairs(LOSS_BY_CS_) do LOSS_BY_CS_[cs] = nil end
  local w
  if job.kind == "site" then
    -- Site.Load → stabilize（Site.lua 第 64–79 行）
    w = Wall.new(scene, Buildings.Get(job.b))
    if w.skin then
      w:AnchorLoose()
    else
      local loose = w:SolveSupport()
      if #loose > 0 then w:Fill(w.ny) end
    end
  else
    local b = job.b
    local data, mats
    if b.gen then
      local d, _, m = Gen.Build(b.gen, b.seed)
      data, mats = d, m
    else
      data = Synty.LoadVariant(b.model, b)
    end
    local bp = Synty.Blueprint(b.gen and data.name or b.model, {
      name = "roof", label = job.id, origin = Vector3(0, 0, 0), contract = true,
      seed = 100, materials = b.gen and mats or b.materials,
      data = data, cell = data.cell,
    })
    w = Wall.new(scene, bp)
    w:AnchorLoose()
  end
  out[k] = probe(w, job.id)
end
print(json(out))
`)
const tLua = performance.now() - t0

// ---------------------------------------------------------------- 233 这边（同样的楼、同样的 probe）
function probe(w, tag) {
  const hp = w.hp, nx = w.nx, ny = w.ny, nz = w.nz
  const nxy = nx * ny
  let anchored = 0, lone = 0
  for (const [i, v] of w.anchors) {
    if (hp[i] > 0) { anchored++; if (v === 2) lone++ }
  }
  if (w.elevated) return [tag, w.total, anchored, lone, -1]
  const loose0 = w.solveSupport().length
  if (loose0 > 0) w.fill(w.ny)
  const cut = Math.max(1, Math.ceil(1.5 / w.cell))
  let removed = 0
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < Math.min(cut, ny); y++) {
      for (let x = 0; x < nx; x++) {
        const i = x + nx * (y + ny * z)
        if (hp[i] > 0) { hp[i] = 0; w.solid--; removed++ }
      }
    }
  }
  let fell = 0, rounds = 0
  for (let r = 0; r < 20; r++) {
    const f = w.solveSupport()
    rounds++
    fell += f.length
    if (f.length === 0) break
  }
  let remain = 0, remA = 0, ymin = -1, ymax = -1
  for (let i = 0; i < nxy * nz; i++) {
    if (hp[i] > 0) {
      remain++
      if (w.anchors.has(i)) remA++
      const y = Math.floor(i / nx) % ny
      if (ymin < 0 || y < ymin) ymin = y
      if (y > ymax) ymax = y
    }
  }
  return [tag, w.total, anchored, lone, loose0, cut, removed, fell, rounds, remain, remA, ymin, ymax]
}

const t1 = performance.now()
const jobs = []
for (const id of CONFIG.ContractOrder) {
  const def = CONFIG.Contracts[id]
  if (!def.level) jobs.push({ kind: 'site', id, b: def.building })
}
const seen = new Set()
for (let no = 21; no <= 80; no++) {
  const lv = LEVEL_BY_NO[no]
  if (!lv) continue
  for (const b of levelSiteSlots(lv)) {
    const key = b.gen ? `gen:${b.gen.gen}:${b.gen.label}` : variantKey(b.model, b)
    if (seen.has(key)) continue
    seen.add(key)
    jobs.push({ kind: 'district', id: `#${no} ${b.label ?? key}`, b })
  }
}
const T = []
for (const job of jobs) {
  let w
  if (job.kind === 'site') {
    w = new Wall(getBuilding(job.b))
    if (w.skin) w.anchorLoose()
    else if (w.solveSupport().length > 0) w.fill(w.ny)
  } else {
    const b = job.b
    let data, mats
    if (b.gen) { const g = genBuild(b.gen, b.seed); data = g.d; mats = g.mats } else data = loadVariant(b.model, b)
    const bp = blueprint(b.gen ? data.name : b.model, {
      name: 'roof', label: job.id, origin: { x: 0, y: 0, z: 0 }, contract: true,
      seed: 100, materials: b.gen ? mats : b.materials, data, cell: data.cell,
    })
    w = new Wall(bp)
    w.anchorLoose()
  }
  T.push(probe(w, job.id))
}
const tTs = performance.now() - t1

// ---------------------------------------------------------------- 比
assert.equal(T.length, L.length, `楼的个数 233 ${T.length} / 原版 ${L.length}`)
const FIELDS = ['名字', '格数', '钉住', '孤立小块', '开局掉落', '拆几层', '拆掉', '掉落', '轮数', '剩余', '剩余钉子', '剩余最低层', '剩余最高层']
for (let k = 0; k < T.length; k++) {
  const a = T[k], b = L[k]
  for (let f = 0; f < Math.max(a.length, b.length); f++) assert.equal(a[f], b[f], `第 ${k + 1} 栋 ${b[0]} 的${FIELDS[f]}：233 ${a[f]} / 原版 ${b[f]}`)
}

// 原版 roof_float_test 的两条断言
const bad = T.filter(r => r[4] >= 0 && r[9] > 0).map(r => `${r[0]}=${r[9]}`)
const shaky = T.filter(r => r[4] > 0).map(r => `${r[0]}=${r[4]}`)
assert.equal(bad.length, 0, '底下拆空后不应有格子悬空：' + bad.join(' '))
assert.equal(shaky.length, 0, '完好时不应掉东西：' + shaky.join(' '))

const withAnchor = T.filter(r => r[2] > 0)
const sum = (rs, f) => rs.reduce((s, r) => s + r[f], 0)
const elevated = T.filter(r => r[4] < 0).length
console.log(`roof-float ok：${T.length} 栋（街道 ${jobs.filter(j => j.kind === 'site').length} + 大地块 ${jobs.filter(j => j.kind === 'district').length}，架空跳过 ${elevated}）逐栋和原版 1c2e7b6 一致；` +
  `有钉子的 ${withAnchor.length} 栋共钉住 ${sum(withAnchor, 2)} 格（孤立小块 ${sum(withAnchor, 3)}），拆掉底下 1.5 米后掉 ${sum(T.filter(r => r[4] >= 0), 7)} 格、0 格悬空，完好时 0 格掉落` +
  `（原版 ${(tLua / 1000).toFixed(1)} 秒，233 ${(tTs / 1000).toFixed(1)} 秒）`)
