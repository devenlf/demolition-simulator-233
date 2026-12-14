// wall.ts 的爬塔字段对拍原版 1c2e7b6 的 Wall.lua（tools/parity/tower-pin.json）：towerHpMul（建楼时给 / SetTowerHpMul 中途改，裂纹阈值跟着变）、
// towerSupportLossMul（危楼：横向支撑衰减 / 下挂衰减 × 倍率）、towerFragile（全格 1 血、每格至少 1 点伤害不看硬度、连环脆裂、
// 每帧全局 420 格预算 Wall.BeginFrame）、SetTowerFragile 开 / 关恢复、ApplyDamage 的 maxCells（0 / 5 / 40 / 不限，碎块也按上限截断）。
// 每步比：打碎格子（box 楼按顺序比，外壳楼按集合比——原版碎块格子表用 pairs 建，截断时先掉哪几格顺序不定）、damaged、blocked、
// 随后 SolveSupport 塌下来的格子、剩余实心格、全部格子血量的加权和、开裂格数。
// 中性检查：合同模式（不碰这些字段）在 tools/tests/wall.test.mjs 里照旧对拍原版 4b7df89。
import assert from 'node:assert/strict'
import { runTowerLua, TOWER_MAKER } from './_tower.mjs'
import { loadVoxel, lcg, near } from './_voxel.mjs'
import { toLua } from './_lua.mjs'

const S = await loadVoxel(['assets/scripts/game/wall', 'assets/scripts/game/data/config'])
const { Wall, CONFIG } = S

// 2bf27d7 的 Synty.lua 先用 cache:GetResourceFileName 拿磁盘路径直接读（voxel-stubs 没这个函数）
const LUA_PRE = `MAKER = ${JSON.stringify(TOWER_MAKER)}\nrequire('voxel-stubs')\ncache.GetResourceFileName = function(_, p) return MAKER .. '/assets/' .. p end\n`
const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}

const LUA_RUN = `
local Wall = require('Game.Wall')
local Config = require('Game.Config')
local scene = NewNode('scene')
local function idx(w, list)
  local t = {}
  for k, c in ipairs(list) do t[k] = c.x + w.nx * (c.y + w.ny * c.z) end
  return t
end
local function sorted(t) local o = {} for k, v in ipairs(t) do o[k] = v end table.sort(o) return o end
local function hpSum(w)
  local s, cracked = 0.0, 0
  for i = 1, w.nx * w.ny * w.nz do
    local h = w.hp[i]
    if h > 0 then
      s = s + h * ((i - 1) % 8191 + 1)
      local def = Config.Materials[w.mat[i]]
      if h < def.hp * w.hpMul * (w.towerHpMul or 1.0) * Config.CRACK_RATIO then cracked = cracked + 1 end
    end
  end
  return { s, cracked }
end
local function V(t) return Vector3(t[1], t[2], t[3]) end
local function runOps(w, ops, skin)
  local res = {}
  for k, op in ipairs(ops) do
    local r
    if op.k == 'dmg' then
      local t, x, y, z = w:Raycast(V(op.o), V(op.d), 40)
      if t then
        local px, py, pz = op.o[1] + op.d[1] * t, op.o[2] + op.d[2] * t, op.o[3] + op.d[3] * t
        local d, n, bl = w:ApplyDamage(px, py, pz, op.r, op.dmg, op.pow, x, y, z, nil, op.max)
        local fallen = w:SolveSupport()
        local di = idx(w, d)
        r = { #d, n, bl and 1 or 0, skin and sorted(di) or di, sorted(idx(w, fallen)), w.solid, hpSum(w) }
      else
        r = { -1, w.solid }
      end
    elseif op.k == 'hp' then w:SetTowerHpMul(op.v); r = { w.towerHpMul, hpSum(w), w.solid }
    elseif op.k == 'slm' then w:SetTowerSupportLossMul(op.v); r = { w.towerSupportLossMul }
    elseif op.k == 'frag' then w:SetTowerFragile(op.v); r = { w.towerFragile and 1 or 0, hpSum(w), w.solid }
    elseif op.k == 'frame' then Wall.BeginFrame(); r = { 0 }
    elseif op.k == 'box' then
      local d = w:DestroyBox(op.a[1], op.a[2], op.a[3], op.b[1], op.b[2], op.b[3])
      local fallen = w:SolveSupport()
      r = { sorted(idx(w, d)), sorted(idx(w, fallen)), w.solid }
    end
    res[k] = r
  end
  return res
end
`

function hpSum(w) {
  let s = 0, cracked = 0
  for (let i = 0; i < w.hp.length; i++) {
    const h = w.hp[i]
    if (h > 0) {
      s += h * ((i % 8191) + 1)
      const def = CONFIG.Materials[w.matAt(i)]
      if (h < def.hp * w.hpMul * w.towerHpMul * CONFIG.CRACK_RATIO) cracked++
    }
  }
  return [s, cracked]
}
function runOps(w, ops, skin) {
  return ops.map(op => {
    if (op.k === 'dmg') {
      const h = w.raycast({ x: op.o[0], y: op.o[1], z: op.o[2] }, { x: op.d[0], y: op.d[1], z: op.d[2] }, 40)
      if (!h) return [-1, w.solid]
      const px = op.o[0] + op.d[0] * h.t, py = op.o[1] + op.d[1] * h.t, pz = op.o[2] + op.d[2] * h.t
      const r = w.applyDamage(px, py, pz, op.r, op.dmg, op.pow, h.x, h.y, h.z, null, op.max ?? null)
      const fallen = w.solveSupport()
      const di = r.destroyed.map(c => c.x + w.nx * (c.y + w.ny * c.z))
      return [r.destroyed.length, r.damaged, r.blocked ? 1 : 0, skin ? [...di].sort((a, b) => a - b) : di,
        fallen.map(c => c.x + w.nx * (c.y + w.ny * c.z)).sort((a, b) => a - b), w.solid, hpSum(w)]
    }
    if (op.k === 'hp') { w.setTowerHpMul(op.v ?? null); return [w.towerHpMul, hpSum(w), w.solid] }
    if (op.k === 'slm') { w.setTowerSupportLossMul(op.v ?? null); return [w.towerSupportLossMul] }
    if (op.k === 'frag') { w.setTowerFragile(op.v); return [w.towerFragile ? 1 : 0, hpSum(w), w.solid] }
    if (op.k === 'frame') { Wall.beginFrame(); return [0] }
    if (op.k === 'box') {
      const d = w.destroyBox(op.a[0], op.a[1], op.a[2], op.b[0], op.b[1], op.b[2])
      const fallen = w.solveSupport()
      return [d.map(c => c.x + w.nx * (c.y + w.ny * c.z)).sort((a, b) => a - b), fallen.map(c => c.x + w.nx * (c.y + w.ny * c.z)).sort((a, b) => a - b), w.solid]
    }
    throw new Error(op.k)
  })
}

function makeOps(w, seed, skin) {
  const R = lcg(seed)
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const rad = Math.max(x1 - x0, z1 - z0) / 2 + 3
  const ray = () => {
    const a = R() * Math.PI * 2
    const o = [cx + rad * Math.cos(a), y0 + R() * (y1 - y0 + 1), cz + rad * Math.sin(a)]
    const t = [x0 + R() * (x1 - x0), y0 + R() * (y1 - y0), z0 + R() * (z1 - z0)]
    let d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]
    const l = Math.hypot(...d)
    return { o, d: d.map(v => v / l) }
  }
  // 外壳楼不在碎块中途截断（原版碎块格子表用 pairs 建，截断时先掉哪几格不定，状态会分叉）：只用 不限 / 0；截断单独在下面查上限
  const MAXES = skin ? [null, null, 0] : [null, null, 0, 5, 40, 200]
  const dmg = (n, big) => {
    const ops = []
    for (let k = 0; k < n; k++) {
      ops.push({ k: 'dmg', ...ray(), r: [0.3, 0.6, 1.2, 2.0][Math.floor(R() * 4)], dmg: big ? 400 : [0.6, 3, 9, 30][Math.floor(R() * 4)],
        pow: 1 + Math.floor(R() * 6), max: MAXES[Math.floor(R() * MAXES.length)] })
    }
    return ops
  }
  const H = w.cell
  return [
    ...dmg(12),
    { k: 'hp', v: 3.1 }, ...dmg(10),
    { k: 'slm', v: 1.8 },
    { k: 'box', a: [x0 - 1, y0 + H * 1, z0 - 1], b: [x0 + (x1 - x0) * 0.45, y0 + H * 3.5, z1 + 1] },
    ...dmg(6),
    { k: 'slm', v: 0 }, { k: 'hp', v: 0.4 }, ...dmg(4),
    { k: 'frag', v: true }, { k: 'frame' }, ...dmg(10), { k: 'frame' }, ...dmg(6, true), { k: 'frame' }, ...dmg(3),
    { k: 'hp', v: 2.0 }, { k: 'frag', v: false }, ...dmg(5),
    { k: 'hp', v: null }, { k: 'frag', v: false }, { k: 'slm', v: 2.6 },
    { k: 'box', a: [x0 + (x1 - x0) * 0.5, y0 + H * 2, z0 - 1], b: [x1 + 1, y0 + H * 2.5, z0 + (z1 - z0) * 0.5] },
    ...dmg(4),
  ]
}

const setups = [
  { name: 'oldhouse', box: 'oldhouse', seed: 301, hpMul: 2.37 },
  { name: 'factory', box: 'factory', seed: 302, hpMul: 1.0, fragile: true },
  {
    name: 'syn_shack（外壳碎块）', seed: 303, skin: true, hpMul: 1.6,
    lua: `require('Game.Synty').Blueprint('SM_Bld_House_01', { name = 'syn_shack', contract = true, seed = 11, materials = ${toLua(MAT_HOUSE)}, origin = Vector3(-4, 0, 1.5) })`,
    ts: () => S.blueprint('SM_Bld_House_01', { name: 'syn_shack', contract: true, seed: 11, materials: MAT_HOUSE, origin: { x: -4, y: 0, z: 1.5 } }),
  },
]

let total = 0, chain = 0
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
  def.towerHpMul = st.hpMul
  if (st.fragile) def.towerFragile = true
  Wall.beginFrame()
  const w = new Wall(def)
  const ops = makeOps(w, st.seed, st.skin)
  const luaDef = st.box ? `require('Game.Buildings').Get('${st.box}')` : st.lua
  const L = runTowerLua(LUA_PRE + LUA_RUN + `
local def = ${luaDef}
def.towerHpMul = ${st.hpMul}
${st.fragile ? 'def.towerFragile = true' : ''}
Wall.BeginFrame()
local w = Wall.new(scene, def)
local init = { hpSum(w), w.solid }
local res = runOps(w, ${toLua(ops)}, ${st.skin ? 'true' : 'false'})
print(json({ init = init, res = res }))`, { stubs: false })
  const init = [hpSum(w), w.solid]
  near(init[0][0], L.init[0][0], 1e-12, st.name + ' 建楼血量')
  assert.equal(init[0][1], L.init[0][1], st.name + ' 建楼开裂格数')
  assert.equal(init[1], L.init[1], st.name + ' 建楼实心格')
  const T = runOps(w, ops, st.skin)
  let fragOn = !!st.fragile
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].k === 'frag') fragOn = ops[k].v
    const t = T[k], l = L.res[k], where = `${st.name} 第 ${k} 步 ${JSON.stringify(ops[k]).slice(0, 60)}`
    const flat = (a, b, path) => {
      if (typeof a === 'number') return near(a, b, 1e-11, path)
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
    if (ops[k].k === 'dmg' && t[0] > 0) { total += t[0]; if (fragOn) chain += t[0] }
  }
  console.log(`  ${st.name}：${ops.length} 步一致（实心 ${w.total}，最后剩 ${w.solid}）`)
}
assert.ok(chain > 300, '极脆层连环脆裂确实发生了')
// 外壳楼 + maxCells：打掉的格数（含碎块整块带下来的）不超过上限
{
  const w = new Wall(setups[2].ts())
  const R = lcg(7)
  let capped = 0
  for (let k = 0; k < 40; k++) {
    const max = [1, 5, 40, 120][k % 4]
    const r = w.applyDamage(-4 + R() * 8, R() * 4, 1.5 + R() * 6, 1.5, 50, 6, null, null, null, null, max)
    assert.ok(r.destroyed.length <= max, `外壳楼 maxCells ${max} 打掉 ${r.destroyed.length}`)
    if (r.destroyed.length === max) capped++
    w.solveSupport()
  }
  assert.ok(capped > 5)
}
console.log(`tower-wall ok：3 栋楼 towerHpMul / 危楼支撑 / 极脆连环（每帧 420 格）/ maxCells 截断与原版 1c2e7b6 一致；打碎 ${total} 格（极脆层 ${chain}）`)
