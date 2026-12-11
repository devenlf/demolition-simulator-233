// 程序生成的楼（gen/*、gen.ts）和原版 Gen/*.lua 对拍：60 单里每一块 gen 楼（全部 179 块）逐块比
//   格子尺寸、实心格数、各种类格数、各颜色格数、全部格子（种类 + 颜色）的哈希、碎块、外壳顶点 / 三角形的哈希、格子原点、材质组、断面颜色
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'

const M = await load(['assets/scripts/game/gen', 'assets/scripts/game/data/levels'])
const { LEVELS, genMake, genKey, genSetOnPodium, genBuild, Core } = M

const h32 = (h, v) => (Math.imul(h, 31) + v) >>> 0

function stats(made, d) {
  const g = made.g
  const N = g.nx * g.ny * g.nz
  const kc = {}, pc = {}
  let h = 0
  for (let i = 0; i < N; i++) {
    const k = g.k[i], p = g.paint[i]
    h = h32(h, k * 128 + p)
    kc[k] = (kc[k] || 0) + 1
    if (k >= 10) pc[p] = (pc[p] || 0) + 1
  }
  let hg = 0
  const nv = d.vx.length
  for (let i = 0; i < nv; i++) {
    hg = h32(hg, Math.floor(d.vx[i] * 1000 + 0.5))
    hg = h32(hg, Math.floor(d.vy[i] * 1000 + 0.5))
    hg = h32(hg, Math.floor(d.vz[i] * 1000 + 0.5))
    hg = h32(hg, Math.floor(d.vu[i] * 1048576 + 0.5))
    hg = h32(hg, Math.floor(d.vv[i] * 1048576 + 0.5))
  }
  let ht = 0
  for (let i = 0; i < d.tri.length; i++) ht = h32(ht, d.tri[i])
  let hp = 0
  for (let p = 0; p < d.pieceAnchor.length; p++) {
    hp = h32(hp, d.pieceAnchor[p]); hp = h32(hp, d.pieceTriStart[p]); hp = h32(hp, d.pieceTriCount[p])
  }
  let hpo = 0
  for (let i = 0; i < N; i++) hpo = h32(hpo, d.pieceOf[i] + 1)
  return {
    nx: g.nx, ny: g.ny, nz: g.nz, cell: g.cell, solid: d.solid, np: d.pieceAnchor.length, nv, nt: d.tri.length / 3,
    kc, pc, hk: h, hg, ht, hp, hpo, place: [made.place.x, made.place.y, made.place.z], mats: made.mats,
    wallColor: d.wallColor, roofColor: d.roofColor,
  }
}

// 60 单里全部 gen 块（种子 = 合同号 × 100 + 块序号（1 起），和 LevelSite.Slots 一样；站在裙楼上的塔楼先算 baseY）
const jobs = []
for (const lv of LEVELS.list) {
  const pods = {}
  lv.pieces.forEach(p => { if (p.gen === 'podium') pods[p.ref] = p })
  lv.pieces.forEach((p, i) => {
    if (!p.gen) return
    if (p.on && pods[p.on]) genSetOnPodium(p, pods[p.on])
    jobs.push({ no: lv.no, i: i + 1, p })
  })
}

const t0 = performance.now()
let slow = { ms: 0, tag: '' }
const ts = jobs.map(j => {
  const t1 = performance.now()
  const made = genMake(j.p, j.no * 100 + j.i)
  const d = made.g.finish(genKey(j.p, j.no * 100 + j.i))
  const ms = performance.now() - t1
  if (ms > slow.ms) slow = { ms, tag: `#${j.no} ${j.p.gen}「${j.p.label}」${made.g.nx}×${made.g.ny}×${made.g.nz}` }
  return stats(made, d)
})
const tsMs = performance.now() - t0 - 0

const names = JSON.stringify(Core.SW_NAMES).replace('[', '{').replace(/]$/, '}')
const tl = performance.now()
const lua = runLua(`
require('stubs-levels')
local Levels = require('Data.Levels')
local Gen = require('Game.Gen')
local Parts = require('Game.Gen.Parts')
local Mains = require('Game.Gen.Mains')
local names = ${names}
local out = {}
for _, lv in ipairs(Levels.list) do
  local pods = {}
  for _, p in ipairs(lv.pieces) do if p.gen == 'podium' then pods[p.ref] = p end end
  for i, p in ipairs(lv.pieces) do
    if p.gen then
      if p.on and pods[p.on] then Gen.SetOnPodium(p, pods[p.on]) end
      local seed = lv.no * 100 + i
      local f = Parts[p.gen] or Mains[p.gen]
      local g, place, mats = f(p, p.grid or 0.25, seed)
      local d = g:Finish(Gen.Key(p, seed))
      out[#out + 1] = genStats(g, d, place, mats, names)
    end
  end
end
print(json(out))
`)
const luaMs = performance.now() - tl

assert.equal(lua.length, jobs.length, 'gen 块数')
const kinds = {}
let cells = 0
for (let i = 0; i < jobs.length; i++) {
  const j = jobs[i], a = ts[i], b = lua[i]
  const tag = `#${j.no} 第 ${j.i} 块 ${j.p.gen}「${j.p.label}」`
  for (const k of ['nx', 'ny', 'nz', 'cell', 'solid', 'np', 'nv', 'nt']) assert.equal(a[k], b[k], `${tag} ${k}`)
  assert.deepEqual(Object.fromEntries(Object.entries(a.kc).map(([k, v]) => [String(k), v])), b.kc, `${tag} 各种类格数`)
  assert.deepEqual(Object.fromEntries(Object.entries(a.pc).map(([k, v]) => [String(k), v])), Array.isArray(b.pc) ? {} : b.pc, `${tag} 各颜色格数`)
  assert.equal(a.hk, b.hk, `${tag} 全部格子（种类 + 颜色）`)
  assert.equal(a.hpo, b.hpo, `${tag} 格 → 碎块`)
  assert.equal(a.hp, b.hp, `${tag} 碎块表`)
  assert.equal(a.hg, b.hg, `${tag} 外壳顶点`)
  assert.equal(a.ht, b.ht, `${tag} 外壳三角形`)
  assert.deepEqual(a.place, b.place, `${tag} 格子原点`)
  assert.deepEqual(a.mats, b.mats, `${tag} 材质组`)
  assert.deepEqual(a.wallColor, b.wallColor, `${tag} 墙色`)
  assert.deepEqual(a.roofColor, b.roofColor, `${tag} 屋顶色`)
  kinds[j.p.gen] = (kinds[j.p.gen] || 0) + 1
  cells += a.nx * a.ny * a.nz
}
console.log(`gen 对拍：${jobs.length} 块全部一致（${Object.entries(kinds).map(([k, v]) => k + '×' + v).join(' ')}；格子共 ${(cells / 1e6).toFixed(1)} M）`)
console.log(`  耗时（生成 + 打包 + 统计）：TS ${tsMs.toFixed(0)} ms，原版 Lua ${luaMs.toFixed(0)} ms；TS 最慢一栋 ${slow.ms.toFixed(1)} ms（${slow.tag}）`)

// 缓存：同参数同种子拿到同一份
const j0 = jobs[0]
assert.equal(genBuild(j0.p, j0.no * 100 + j0.i), genBuild(j0.p, j0.no * 100 + j0.i))
console.log('gen ok')
