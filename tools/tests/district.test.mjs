// 按栋激活（district.ts）对拍原版 District.lua 的状态机：两边用同一个「假格子墙」（按蓝图数格子、记血量，不建网格），
// 同样走一条路（每步 3 秒），比每步每栋的状态（代理 / 排队 / 激活 / 冻结）、占用预算、激活 / 冻结 / 复原次数、
// 架空楼挂在哪栋上（跨楼支撑）、量方；中途拆掉一些格子，存档 → 重新装地块 → 读档 → 再走一遍，比复原后的结果。
// 假墙：total = 蓝图里有材质的格子数、hp 1 / 0、cellb 4 / 0、分块数 = ⌈n/8⌉³、SolidAt 同原版公式；AnchorLoose / BuildChunk 空的。
// 分帧预算 frameMs 设成很大（每次 Update 把队列建完），两边才确定。
import assert from 'node:assert/strict'
import { loadVoxel } from './_voxel.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, arr } from './_levels.mjs'

const M = await loadVoxel(['assets/scripts/game/district', 'assets/scripts/game/level-site', 'assets/scripts/game/wall'])
const { District, levelSiteLoad, LEVEL_BY_NO, Wall } = M

const NOS = [21, 36, 26, 45, 70]
const BUDGET = 70000
const DT = 3.0

/** 一单的路线：出生点 → 地块中心 → 四个角 → 回到出生点（世界坐标），再加一个爆炸点 */
function route(no) {
  const lv = LEVEL_BY_NO[no]
  const [rx, rz, rw, rd] = lv.region
  const O = 2000
  const s = [O + lv.start[0], lv.start[1]]
  const c = [O + rx + rw / 2, rz + rd / 2]
  const pts = [s, c, [O + rx, rz], [O + rx + rw, rz], [O + rx + rw, rz + rd], [O + rx, rz + rd], c, s]
  const out = []
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 3; k++) {
      const t = k / 3
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t])
    }
  }
  out.push(s)
  return { path: out, wake: [c[0], c[1], 30] }
}

// ---------------- TS 的假墙
function mockWall(bp) {
  const nx = bp.nx, ny = bp.ny, nz = bp.nz
  const N = nx * ny * nz
  const hp = new Float32Array(N), cellb = new Uint8Array(N)
  if (bp.build) {
    const base = new Array(N).fill(false)
    bp.build((x, y, z, m) => { if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) base[x + nx * (y + ny * z)] = m || false })
    for (let i = 0; i < N; i++) if (base[i]) { hp[i] = 1; cellb[i] = 4 }
  } else {
    hp.fill(1); cellb.fill(4)
  }
  let total = 0
  for (let i = 0; i < N; i++) if (cellb[i]) total++
  const cell = bp.cell ?? 0.25
  const C8 = n => Math.ceil(n / 8)
  const w = {
    name: bp.name, nx, ny, nz, cell, ox: bp.origin.x, oy: bp.origin.y, oz: bp.origin.z, hp, cellb, total, solid: total,
    vol: (cell / 0.25) ** 3, chunks: Array.from({ length: C8(nx) * C8(ny) * C8(nz) }, () => ({ dirty: true })),
    anchorLoose() { return 0 }, buildChunk() {},
    solidAt(x, y, z) {
      const ix = Math.floor((x - w.ox) / cell), iy = Math.floor((y - w.oy) / cell), iz = Math.floor((z - w.oz) / cell)
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return false
      return hp[ix + nx * (iy + ny * iz)] > 0
    },
  }
  return w
}

const host = {
  loadVariant: (m, v) => M.loadVariant(m, v), loadSynty: m => M.load(m), blueprint: (m, def) => M.blueprint(m, def),
  newWall: bp => mockWall(bp), setWallEnabled() {}, destroyWall() {}, freezeWall: w => ({ frozen: w.name }),
  placeProxy: () => ({}), placeGenProxy: () => ({}), setNodeEnabled() {}, removeNode() {},
  isSyntyLoaded: k => M.isLoaded(k), releaseSynty: k => M.release(k), log: () => {},
}

function snapState(d) {
  const st = d.stats()
  return {
    states: d.slots().map(s => s.state), active: d.activeCells(),
    stats: { activations: st.activations, restores: st.restores, freezes: st.freezes, overBudget: st.overBudget, maxActive: st.maxActive, builds: st.builds.length },
    measure: d.measure(), progress: d.progress(),
  }
}

/** 把每栋活着的楼每 7 个实心格拆一个（两边按格子顺序数，拆的是同一批） */
function chip(d) {
  for (const s of d.slots()) {
    const w = s.wall
    if (!w) continue
    let k = 0, n = 0
    for (let i = 0; i < w.hp.length; i++) {
      if (w.hp[i] > 0) { if (k % 7 === 0) { w.hp[i] = 0; n++ } k++ }
    }
    w.solid -= n
    d.touch(w)
  }
}

const ts = []
const t0 = performance.now()
for (const no of NOS) {
  const r = levelSiteLoad(no, {})
  const { path, wake } = route(no)
  const d = new District()
  d.init(host, [])
  d.budget = BUDGET
  d.frameMs = 1e9
  d.load(r.info.list, 'level:' + no)
  const steps = []
  path.forEach((p, i) => {
    d.update(DT, p[0], p[1])
    if (i === 4) chip(d)
    if (i === 6) d.wake(wake[0], wake[1], wake[2])
    steps.push(snapState(d))
  })
  const deps = d.slots().map(s => (s.dependents || []).map(x => x.id))
  const attach = d.slots().map(s => s.wall && s.wall.attach ? s.wall.attach.map(a => [a.i, a.host.id]) : null)
  const snap = d.snapshotSlots()
  // 重新装、读档、再走一遍
  const d2 = new District()
  d2.init(host, [])
  d2.budget = BUDGET
  d2.frameMs = 1e9
  d2.load(r.info.list, 'level:' + no)
  const restored = d2.restoreSlots(snap)
  const steps2 = [snapState(d2)]
  for (const p of path) { d2.update(DT, p[0], p[1]); steps2.push(snapState(d2)) }
  ts.push({ no, steps, deps, attach, snap: Object.fromEntries(Object.entries(snap).map(([k, l]) => [k, l.map(i => i + 1)])), restored, steps2 })
}
const tsMs = performance.now() - t0

// ---------------- Lua：同样的假墙
const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local MockWall = {}
MockWall.__index = MockWall
function MockWall.new(_, bp)
  local self = setmetatable({}, MockWall)
  local nx, ny, nz = bp.nx, bp.ny, bp.nz
  local N = nx * ny * nz
  self.name, self.nx, self.ny, self.nz = bp.name, nx, ny, nz
  self.cell = bp.cell or 0.25
  self.ox, self.oy, self.oz = bp.origin.x, bp.origin.y, bp.origin.z
  local base = {}
  if bp.build then
    bp.build(function(x, y, z, m) if x >= 0 and y >= 0 and z >= 0 and x < nx and y < ny and z < nz then base[1 + x + nx * (y + ny * z)] = m or false end end)
  end
  local hp, cb = {}, {}
  local total = 0
  for i = 1, N do
    local has = (not bp.build) or (base[i] and true or false)
    hp[i] = has and 1 or 0
    cb[i] = string.char(has and 4 or 0)
    if has then total = total + 1 end
  end
  self.hp, self.cellb, self.total, self.solid = hp, table.concat(cb), total, total
  self.vol = (self.cell / 0.25) ^ 3
  self.chunks = {}
  for i = 1, math.ceil(nx / 8) * math.ceil(ny / 8) * math.ceil(nz / 8) do self.chunks[i] = { dirty = true } end
  self.node = FakeNode('Wall')
  return self
end
function MockWall:AnchorLoose() return 0 end
function MockWall:BuildChunk() end
function MockWall:SolidAt(wx, wy, wz)
  local c = self.cell
  local x, y, z = math.floor((wx - self.ox) / c), math.floor((wy - self.oy) / c), math.floor((wz - self.oz) / c)
  if x < 0 or y < 0 or z < 0 or x >= self.nx or y >= self.ny or z >= self.nz then return false end
  return self.hp[1 + x + self.nx * (y + self.ny * z)] > 0
end
package.loaded['Game.Wall'] = MockWall
local LevelSite = require('Game.LevelSite')
local District = require('Game.District')
local Resume = require('Game.Resume')
local function snapState()
  local st = District.Stats()
  local states = {}
  for i, s in ipairs(District.Slots()) do states[i] = s.state end
  return { states = states, active = District.ActiveCells(),
    stats = { activations = st.activations, restores = st.restores, freezes = st.freezes, overBudget = st.overBudget, maxActive = st.maxActive, builds = #st.builds },
    measure = District.Measure(), progress = District.Progress() }
end
local function chip()
  for _, s in ipairs(District.Slots()) do
    local w = s.wall
    if w then
      local k, n = 0, 0
      for i = 1, #w.hp do
        if w.hp[i] > 0 then if k % 7 == 0 then w.hp[i] = 0; n = n + 1 end; k = k + 1 end
      end
      w.solid = w.solid - n
      District.Touch(w)
    end
  end
end
local cases = ${luaTable(NOS.map(no => ({ no, ...route(no) })))}
local out = {}
for _, c in ipairs(cases) do
  District.Init(FakeScene(), {})
  District.budget = ${BUDGET}
  District.frameMs = 1e9
  local info = LevelSite.Load(FakeScene(), c.no, nil, {})
  District.Load(info.list, 'level:' .. c.no)
  local steps = {}
  for i, p in ipairs(c.path) do
    District.Update(${DT}, p[1], p[2])
    if i == 5 then chip() end
    if i == 7 then District.Wake(c.wake[1], c.wake[2], c.wake[3]) end
    steps[#steps + 1] = snapState()
  end
  local deps, attach = {}, {}
  for i, s in ipairs(District.Slots()) do
    local l = {}
    for _, d in ipairs(s.dependents or {}) do l[#l + 1] = d.id end
    deps[i] = l
    if s.wall and s.wall.attach then
      local a = {}
      for _, r in ipairs(s.wall.attach) do a[#a + 1] = { r.i - 1, r.host.id } end
      attach[i] = a
    else attach[i] = false end
  end
  local snap = District.SnapshotSlots()
  local dec = {}
  for k, enc in pairs(snap) do dec[k] = Resume.DecodeIndices(enc) end
  District.Unload()
  District.Load(info.list, 'level:' .. c.no)
  local restored = District.RestoreSlots(snap)
  local steps2 = { snapState() }
  for _, p in ipairs(c.path) do District.Update(${DT}, p[1], p[2]); steps2[#steps2 + 1] = snapState() end
  District.Unload()
  out[#out + 1] = { no = c.no, steps = steps, deps = deps, attach = attach, snap = dec, restored = restored, steps2 = steps2 }
end
print(json(out))
`)

let nSteps = 0, nAct = 0, nFreeze = 0, nRestore = 0, nAttach = 0
ts.forEach((a, i) => {
  const b = lua[i]
  const tag = `#${a.no}`
  same(a.steps, arr(b.steps), `${tag} 走第一遍`)
  same(a.deps, arr(b.deps), `${tag} 挂在哪栋上`)
  same(a.attach.map(x => x === null ? false : x), arr(b.attach), `${tag} 跨楼支撑格`)
  same(a.snap, b.snap, `${tag} 存档（已拆格子，1 基比）`)
  assert.equal(a.restored, b.restored, `${tag} 读档恢复栋数`)
  same(a.steps2, arr(b.steps2), `${tag} 读档后再走一遍`)
  nSteps += a.steps.length + a.steps2.length
  const last = a.steps[a.steps.length - 1].stats, last2 = a.steps2[a.steps2.length - 1].stats
  nAct += last.activations; nFreeze += last.freezes + last2.freezes; nRestore += last2.restores
  for (const x of a.attach) if (x) nAttach += x.length
})
console.log(`district 对拍：${NOS.length} 单 × 两遍共 ${nSteps} 步状态一致（激活 ${nAct} 次、冻结 ${nFreeze} 次、读档复原 ${nRestore} 次、跨楼支撑格 ${nAttach} 个；预算 ${BUDGET} 格）`)
console.log(`  TS ${tsMs.toFixed(0)} ms`)

// ---------------- 接真的格子墙（wall.ts）：状态 / 量方要和假墙那一遍完全一样；分块网格交给 applyChunk
for (const k of [0, 1]) {
  const no = NOS[k]
  const r = levelSiteLoad(no, {})
  const { path, wake } = route(no)
  let chunks = 0
  const real = { ...host, newWall: bp => new Wall(bp), applyChunk: (w, ch, mesh) => { if (mesh && mesh.chunk === ch) chunks++ } }
  const d = new District()
  d.init(real, [])
  d.budget = BUDGET
  d.frameMs = 1e9
  d.load(r.info.list, 'level:' + no)
  const t1 = performance.now()
  path.forEach((p, i) => {
    d.update(DT, p[0], p[1])
    if (i === 4) chip(d)
    if (i === 6) d.wake(wake[0], wake[1], wake[2])
    same(snapState(d), ts[k].steps[i], `#${no} 真格子墙 第 ${i + 1} 步`)
  })
  assert.ok(chunks > 0, '分块网格交给了渲染层')
  console.log(`  #${no} 接真的 wall.ts：${path.length} 步和假墙一致，建了 ${chunks} 个分块网格（${(performance.now() - t1).toFixed(0)} ms）`)
}
console.log('district ok')
