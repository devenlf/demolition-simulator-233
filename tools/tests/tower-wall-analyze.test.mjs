// wall.ts 的只读支撑分析器对拍原版 1c2e7b6 的 Wall.lua（tools/parity/tower-pin.json）：BeginAnalyzeSupport / StepAnalyzeSupport（分帧预算推进、
// 每步 done / usedWork）、AnalyzeSupport、DetachCells（按批抠格）、damageSeq（ApplyDamage 打碎东西 / DestroyBox 时 +1）。
// 剧本里分析做到一半时再打墙（爬塔分帧塌落的真实情形：分析器读的是活的血量）、危楼支撑倍率、碎块预演（外壳楼最多再算两轮）都覆盖到；
// 第 4 栋（syn_bungalow，开局钉住 46 格、孤立小块 38 格）覆盖 1c2e7b6 的 resolveAnchors（钉子只保连着真支撑的那一片，分析器只读、不删钉子）。
// 每步比：分析的 done / usedWork（含小数记法）/ 失去支撑的格子（box 楼按顺序比，外壳楼按集合比——原版碎块格子表用 pairs 建，碎块内顺序不定）、
// 抠掉的格子、剩余实心格、damageSeq。另查：一口气分析的结果 = SolveSupport 塌下来的格子集合（同一状态的两份拷贝）。
import assert from 'node:assert/strict'
import { runTowerLua, TOWER_MAKER } from './_tower.mjs'
import { loadVoxel, lcg, near } from './_voxel.mjs'
import { toLua } from './_lua.mjs'

const S = await loadVoxel(['assets/scripts/game/wall', 'assets/scripts/game/data/config', 'assets/scripts/game/buildings'])
const { Wall } = S

const LUA_PRE = `MAKER = ${JSON.stringify(TOWER_MAKER)}\nrequire('voxel-stubs')\ncache.GetResourceFileName = function(_, p) return MAKER .. '/assets/' .. p end\n`
const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}

const LUA_RUN = `
local Wall = require('Game.Wall')
local scene = NewNode('scene')
local function idx(w, list)
  local t = {}
  for k, c in ipairs(list) do t[k] = c.x + w.nx * (c.y + w.ny * c.z) end
  return t
end
local function sorted(t) local o = {} for k, v in ipairs(t) do o[k] = v end table.sort(o) return o end
local function V(t) return Vector3(t[1], t[2], t[3]) end
local function runOps(w, ops, skin)
  local res = {}
  local st, last = nil, {}
  for k, op in ipairs(ops) do
    local r
    if op.k == 'dmg' then
      local t, x, y, z = w:Raycast(V(op.o), V(op.d), 40)
      if t then
        local px, py, pz = op.o[1] + op.d[1] * t, op.o[2] + op.d[2] * t, op.o[3] + op.d[3] * t
        local d = w:ApplyDamage(px, py, pz, op.r, op.dmg, op.pow, x, y, z, nil, nil)
        r = { #d, w.solid, w.damageSeq or -1 }
      else
        r = { -1, w.solid, w.damageSeq or -1 }
      end
    elseif op.k == 'begin' then st = w:BeginAnalyzeSupport(); r = { st.nTotal }
    elseif op.k == 'step' then
      local done, fallen, used = w:StepAnalyzeSupport(st, op.b)
      local rep = done and not st._rep
      if done then last = fallen; st._rep = true end
      local fi = rep and idx(w, fallen) or {}
      r = { done and 1 or 0, used, rep and #fallen or -1, skin and sorted(fi) or fi }
    elseif op.k == 'detach' then
      local out = {}
      local i = op.from
      while i <= math.min(#last, op.to) do
        local batch = {}
        for j = i, math.min(i + op.n - 1, op.to, #last) do batch[#batch + 1] = last[j] end
        local det = w:DetachCells(batch)
        for _, c in ipairs(det) do out[#out + 1] = c.x + w.nx * (c.y + w.ny * c.z) end
        i = i + op.n
      end
      r = { skin and sorted(out) or out, w.solid, w.damageSeq or -1 }
    elseif op.k == 'slm' then w:SetTowerSupportLossMul(op.v); r = { w.towerSupportLossMul }
    elseif op.k == 'box' then
      local d = w:DestroyBox(op.a[1], op.a[2], op.a[3], op.b[1], op.b[2], op.b[3])
      r = { #d, w.solid, w.damageSeq or -1 }
    elseif op.k == 'full' then
      local f = w:AnalyzeSupport()
      r = { sorted(idx(w, f)), w.solid }
    end
    res[k] = r
  end
  return res
end
`

function idx(w, list) { return list.map(c => c.x + w.nx * (c.y + w.ny * c.z)) }
const sorted = a => [...a].sort((x, y) => x - y)
function runOps(w, ops, skin) {
  let st = null, last = [], rep = false
  return ops.map(op => {
    if (op.k === 'dmg') {
      const h = w.raycast({ x: op.o[0], y: op.o[1], z: op.o[2] }, { x: op.d[0], y: op.d[1], z: op.d[2] }, 40)
      if (!h) return [-1, w.solid, w.damageSeq ?? -1]
      const px = op.o[0] + op.d[0] * h.t, py = op.o[1] + op.d[1] * h.t, pz = op.o[2] + op.d[2] * h.t
      const r = w.applyDamage(px, py, pz, op.r, op.dmg, op.pow, h.x, h.y, h.z, null, null)
      return [r.destroyed.length, w.solid, w.damageSeq ?? -1]
    }
    if (op.k === 'begin') { st = w.beginAnalyzeSupport(); rep = false; return [st.nTotal] }
    if (op.k === 'step') {
      const [done, fallen, used] = w.stepAnalyzeSupport(st, op.b)
      const first = done && !rep
      if (done) { last = fallen; rep = true }
      const fi = first ? idx(w, fallen) : []
      return [done ? 1 : 0, used, first ? fallen.length : -1, skin ? sorted(fi) : fi]
    }
    if (op.k === 'detach') {
      const out = []
      for (let i = op.from - 1; i < Math.min(last.length, op.to); i += op.n) {
        const det = w.detachCells(last.slice(i, Math.min(i + op.n, op.to, last.length)))
        for (const c of det) out.push(c.x + w.nx * (c.y + w.ny * c.z))
      }
      return [skin ? sorted(out) : out, w.solid, w.damageSeq ?? -1]
    }
    if (op.k === 'slm') { w.setTowerSupportLossMul(op.v ?? null); return [w.towerSupportLossMul] }
    if (op.k === 'box') {
      const d = w.destroyBox(op.a[0], op.a[1], op.a[2], op.b[0], op.b[1], op.b[2])
      return [d.length, w.solid, w.damageSeq ?? -1]
    }
    if (op.k === 'full') return [sorted(idx(w, w.analyzeSupport())), w.solid]
    throw new Error(op.k)
  })
}

function makeOps(w, seed) {
  const R = lcg(seed)
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const rad = Math.max(x1 - x0, z1 - z0) / 2 + 3
  const ray = () => {
    const a = R() * Math.PI * 2
    const o = [cx + rad * Math.cos(a), y0 + R() * (y1 - y0 + 1), cz + rad * Math.sin(a)]
    const t = [x0 + R() * (x1 - x0), y0 + R() * (y1 - y0), z0 + R() * (z1 - z0)]
    const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]
    const l = Math.hypot(...d)
    return { o, d: d.map(v => v / l) }
  }
  const dmg = n => Array.from({ length: n }, () => ({ k: 'dmg', ...ray(), r: [0.6, 1.2, 2.0, 2.8][Math.floor(R() * 4)], dmg: [9, 30, 400][Math.floor(R() * 3)], pow: 6 }))
  // 一次分析：按预算 b 推进到做完（最多 400 步），中途可以在第 midAt 步之后插几下打墙
  const analyze = (b, midAt = -1, midN = 0) => {
    const ops = [{ k: 'begin' }]
    for (let s = 0; s < 250; s++) {
      ops.push({ k: 'step', b })
      if (s === midAt) ops.push(...dmg(midN))
    }
    return ops
  }
  const H = w.cell
  const nx = w.nx, ny = w.ny, nz = w.nz
  const bigB = nx * ny * nz * 4
  return [
    ...dmg(10), { k: 'full' },
    ...analyze(bigB), { k: 'detach', from: 1, to: 1e9, n: 1e9 },
    { k: 'box', a: [x0 - 1, y0 + H * 1, z0 - 1], b: [x0 + (x1 - x0) * 0.45, y0 + H * 4.5, z1 + 1] }, { k: 'full' },
    ...analyze(Math.floor(nx * ny * 0.6)), { k: 'detach', from: 1, to: 300, n: 37 }, { k: 'detach', from: 280, to: 1e9, n: 512 },
    ...dmg(6), { k: 'slm', v: 1.8 }, { k: 'full' },
    ...analyze(800, 3, 4), { k: 'detach', from: 1, to: 1e9, n: 3000 },
    { k: 'box', a: [x0 + (x1 - x0) * 0.5, y0 + H * 2, z0 - 1], b: [x1 + 1, y0 + H * 3.5, z0 + (z1 - z0) * 0.55] },
    ...analyze(120), { k: 'detach', from: 1, to: 1e9, n: 64 },
    { k: 'slm', v: 2.6 }, ...dmg(4), ...analyze(nx * ny * 2.1), { k: 'detach', from: 5, to: 1e9, n: 200 },
    { k: 'slm', v: null }, ...analyze(1), { k: 'full' },
  ]
}

const setups = [
  { name: 'oldhouse', box: 'oldhouse', seed: 401 },
  { name: 'factory', box: 'factory', seed: 402 },
  {
    name: 'syn_shack（外壳碎块）', seed: 403, skin: true,
    lua: `require('Game.Synty').Blueprint('SM_Bld_House_01', { name = 'syn_shack', contract = true, seed = 11, materials = ${toLua(MAT_HOUSE)}, origin = Vector3(-4, 0, 1.5) })`,
    ts: () => S.blueprint('SM_Bld_House_01', { name: 'syn_shack', contract: true, seed: 11, materials: MAT_HOUSE, origin: { x: -4, y: 0, z: 1.5 } }),
  },
  {
    name: 'syn_bungalow（外壳 + 开局钉子）', seed: 404, skin: true, anchor: true,
    lua: `require('Game.Buildings').Get('syn_bungalow')`,
    ts: () => S.getBuilding('syn_bungalow'),
  },
]

let steps = 0, detached = 0, partialSteps = 0
for (const st of setups) {
  let def
  if (st.box) {
    const rec = runTowerLua(LUA_PRE + `
local bp = require('Game.Buildings').Get('${st.box}')
local rec = {}
bp.build(function(x, y, z, m) rec[#rec + 1] = { x, y, z, m or false } end)
print(json({ rec = rec, nx = bp.nx, ny = bp.ny, nz = bp.nz, material = bp.material, patterns = bp.patterns or {}, seed = bp.seed,
  origin = { bp.origin.x, bp.origin.y, bp.origin.z }, name = bp.name }))`, { stubs: false })
    def = {
      name: rec.name, nx: rec.nx, ny: rec.ny, nz: rec.nz, material: rec.material, patterns: Array.isArray(rec.patterns) ? {} : rec.patterns, seed: rec.seed,
      origin: { x: rec.origin[0], y: rec.origin[1], z: rec.origin[2] },
      build: set => { for (const r of rec.rec) set(r[0], r[1], r[2], r[3]) },
    }
  } else {
    def = st.ts()
  }
  const w = new Wall(def)
  const anchored = st.anchor ? w.anchorLoose() : 0
  const ops = makeOps(w, st.seed)
  const luaDef = st.box ? `require('Game.Buildings').Get('${st.box}')` : st.lua
  const L = runTowerLua(LUA_PRE + LUA_RUN + `
local w = Wall.new(scene, ${luaDef})
${st.anchor ? `local an = w:AnchorLoose()
-- 钉子表按下标从小到大遍历（233 孤立小块按下标查；原版 pairs 顺序只影响 resolveAnchors 的工作量，PLAN 第 6 节）
do
  local mark, rawpairs = w.anchors, pairs
  pairs = function(t)
    if t ~= mark then return rawpairs(t) end
    local ks = {}
    for k in rawpairs(t) do ks[#ks + 1] = k end
    table.sort(ks)
    local i = 0
    return function()
      i = i + 1
      while ks[i] ~= nil and t[ks[i]] == nil do i = i + 1 end
      local k = ks[i]
      if k ~= nil then return k, t[k] end
    end, t, nil
  end
end` : 'local an = 0'}
local res = runOps(w, ${toLua(ops)}, ${st.skin ? 'true' : 'false'})
print(json({ res = res, an = an }))`, { stubs: false })
  assert.equal(anchored, L.an, `${st.name} 开局钉住格数`)
  const T = runOps(w, ops, st.skin)
  for (let k = 0; k < ops.length; k++) {
    const t = T[k], l = L.res[k], where = `${st.name} 第 ${k} 步 ${JSON.stringify(ops[k]).slice(0, 50)}`
    const flat = (a, b, path) => {
      if (typeof a === 'number') return near(a, b, 1e-9, path)
      if (Array.isArray(a)) {
        const bb = Array.isArray(b) ? b : (b && typeof b === 'object' && Object.keys(b).length === 0 ? [] : b)
        assert.ok(Array.isArray(bb), path + ' 类型')
        assert.equal(a.length, bb.length, path + ' 长度')
        a.forEach((x, i) => flat(x, bb[i], `${path}[${i}]`))
        return
      }
      assert.equal(a, b, path)
    }
    flat(t, l, where)
    if (ops[k].k === 'step') { steps++; if (t[0] === 0) partialSteps++ }
    if (ops[k].k === 'detach') detached += t[0].length
  }
  console.log(`  ${st.name}：${ops.length} 步一致（实心 ${w.total}${anchored ? `，开局钉住 ${anchored}、最后还钉着 ${[...w.anchors.keys()].filter(i => w.hp[i] > 0).length}` : ''}，最后剩 ${w.solid}，damageSeq ${w.damageSeq}）`)
}
assert.ok(partialSteps > 50, '分帧（没做完就让出）确实发生了')
assert.ok(detached > 200, '按批抠格确实发生了')

// 一口气分析 = SolveSupport 塌下来的集合；分析不改网格；同一份分析拆成任意预算结果一样
{
  const mk = () => new Wall(setups[2].ts())
  const a = mk(), b = mk()
  const R = lcg(9)
  for (let k = 0; k < 30; k++) {
    const x = -4 + R() * 8, y = R() * 3, z = 1.5 + R() * 6
    a.applyDamage(x, y, z, 1.6, 400, 6, null, null, null, null)
    b.applyDamage(x, y, z, 1.6, 400, 6, null, null, null, null)
    const solid0 = a.solid
    const an = a.analyzeSupport()
    assert.equal(a.solid, solid0, '分析不改网格')
    const st = a.beginAnalyzeSupport()
    let r = a.stepAnalyzeSupport(st, 37)
    while (!r[0]) r = a.stepAnalyzeSupport(st, 37)
    assert.deepEqual(sorted(idx(a, r[1])), sorted(idx(a, an)), '小预算分帧 = 一口气')
    const sv = b.solveSupport()
    assert.deepEqual(sorted(idx(a, an)), sorted(idx(b, sv)), `第 ${k} 下：分析结果 = SolveSupport`)
    a.detachCells(an)
    assert.equal(a.solid, b.solid, '抠完实心数一致')
  }
}
console.log(`tower-wall-analyze ok：${setups.length} 栋楼只读支撑分析器（分帧 ${steps} 步，其中没做完让出 ${partialSteps} 步）/ DetachCells（抠 ${detached} 格）/ damageSeq / 开局钉子与原版 1c2e7b6 一致；分析 = SolveSupport`)
