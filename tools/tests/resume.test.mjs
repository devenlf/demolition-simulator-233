// 对拍：中途存档的位图编码（base64、变长整数行程、下标差分）和原版逐字节一样；ApplyWall 复原；
// 整份存档（合同 + 本单经济 + 耗材 + 试用 + 开箱 + 道具 + 本单广告次数）写进存储、坏档回退备份、读回复原
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { toLua } from './_lua.mjs'

const M = await load(['assets/scripts/game/resume', 'assets/scripts/game/flow', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/contract', 'assets/scripts/game/upkeep', 'assets/scripts/game/buffs', 'assets/scripts/game/ads', 'assets/scripts/game/crates',
  'assets/scripts/game/config-fn'])
const { Resume, b64, unb64, encodeWall, applyWall, encodeIndices, decodeIndices, Flow, State, Run, Contract, Upkeep, Buffs, AdService, Crates, CONTRACTS } = M

let seed = 2024
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648

// 几面墙：实心格 / 已拆格随机分布（含整段已拆、开头就是已拆、几乎全拆、全没拆）
const walls = []
for (const [n, pSolid, pGone] of [[1, 1, 1], [2, 1, 0], [500, 0.7, 0.3], [5000, 0.5, 0.02], [20000, 0.9, 0.97], [3000, 0.6, 0], [130, 1, 0.5]]) {
  const cellb = [], hp = []
  let run = 0
  for (let i = 0; i < n; i++) {
    cellb.push(rnd() < pSolid ? 4 + Math.floor(rnd() * 3) : Math.floor(rnd() * 4))
    if (run <= 0) run = Math.floor(rnd() * 300) * (rnd() < pGone ? -1 : 1)
    hp.push(run < 0 ? 0 : 1 + rnd() * 5)
    run += run < 0 ? 1 : -1
  }
  walls.push({ name: 'w' + walls.length, total: cellb.filter(c => c >= 4).length, solid: 0, cellb, hp })
}
for (const w of walls) w.solid = w.cellb.reduce((n, c, i) => n + (c >= 4 && w.hp[i] > 0 ? 1 : 0), 0)
const lists = [[], [1], [1, 2, 3], [5, 200, 201, 70000, 70001, 3000000], Array.from({ length: 300 }, (_, i) => i * i + 1)]
const strings = [[], [0], [255, 1], [1, 2, 3], [0, 0, 0, 0], Array.from({ length: 77 }, (_, i) => (i * 37) % 256)]

const ts = {
  b64: strings.map(s => b64(s)),
  enc: walls.map(w => encodeWall(w)),
  idx: lists.map(l => encodeIndices(l)),
}
ts.dec = ts.idx.map(e => decodeIndices(e))
ts.un = ts.b64.map(e => unb64(e))
// 复原：一面全新的墙（hp 全满）按编码拆回去
ts.apply = walls.map((w, i) => {
  const fresh = { ...w, hp: w.hp.map(() => 9), solid: w.total, chunks: [{ dirty: false }] }
  const gone = applyWall(fresh, ts.enc[i][0])
  return [gone, fresh.solid, fresh.hp.map((h, j) => (w.cellb[j] >= 4 ? (h <= 0 ? 1 : 0) : 2)).join('').length, fresh.chunks[0].dirty,
    fresh.hp.every((h, j) => w.cellb[j] < 4 || (h <= 0) === (w.hp[j] <= 0))]
})

const lua = runLua(`
local R = require('Game.Resume')
local b64 = (function() for i = 1, 30 do local n, v = debug.getupvalue(R.EncodeIndices, i) if n == 'b64' then return v end end end)()
local unb64 = (function() for i = 1, 30 do local n, v = debug.getupvalue(R.DecodeIndices, i) if n == 'unb64' then return v end end end)()
local function str(t) local p = {} for i = 1, #t, 4000 do p[#p + 1] = string.char(table.unpack(t, i, math.min(#t, i + 3999))) end return table.concat(p) end
local function bytes(s) local o = {} for i = 1, #s do o[i] = s:byte(i) end return o end
local walls = ${toLua(walls)}
local lists = ${toLua(lists)}
local strings = ${toLua(strings)}
local out = { b64 = {}, enc = {}, idx = {}, dec = {}, un = {}, apply = {} }
for i, s in ipairs(strings) do out.b64[i] = b64(str(s)); out.un[i] = bytes(unb64(out.b64[i])) end
for i, w in ipairs(walls) do
  local lw = { cellb = str(w.cellb), hp = w.hp, total = w.total, solid = w.solid, chunks = {} }
  local e, g = R.EncodeWall(lw)
  out.enc[i] = { e, g }
  local hp = {} for j = 1, #w.hp do hp[j] = 9 end
  local fresh = { cellb = lw.cellb, hp = hp, total = w.total, solid = w.total, chunks = { { dirty = false } } }
  local gone = R.ApplyWall(fresh, e)
  local same = true
  for j = 1, #w.hp do if w.cellb[j] >= 4 and ((hp[j] <= 0) ~= (w.hp[j] <= 0)) then same = false end end
  out.apply[i] = { gone, fresh.solid, #w.hp, fresh.chunks[1].dirty, same }
end
for i, l in ipairs(lists) do out.idx[i] = R.EncodeIndices(l); out.dec[i] = R.DecodeIndices(out.idx[i]) end
print(json(out))`)
for (const k of ['dec', 'un']) lua[k] = lua[k].map(x => (Array.isArray(x) ? x : []))
assert.deepStrictEqual(ts.b64, lua.b64)
assert.deepStrictEqual(ts.un, lua.un)
assert.deepStrictEqual(ts.enc, lua.enc)
assert.deepStrictEqual(ts.idx, lua.idx)
assert.deepStrictEqual(ts.dec, lua.dec)
assert.deepStrictEqual(ts.apply, lua.apply)
assert.ok(ts.apply.every(a => a[4]), '复原后已拆格子一致')
assert.deepStrictEqual(ts.dec, lists.map(l => l))

// ---------------------------------------------------------------- 整份存档：写 / 读 / 坏档回退 / 复原
const mem = new Map()
const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }
Resume.setStorage(storage)
State.contracts = { shack: { stars: 1, best: 1, runs: 1 } }
AdService.provider = async () => ({ ok: true })
Crates._resetForTest()
Flow.prepareContract('lv45')
Contract.setup('lv45', null, () => ({ total: 1000, gone: 300, mainTotal: 100, mainGone: 20 }))
Crates.beginContract(CONTRACTS.lv45, { slots: [], cash: true })
Flow.beginContract()
State.addCoins(50000)
State.buyTool('shears')
State.buyToolLevel('shears')
State.buyUpgrade('grinder')
State.addToBag(12.5, 'rc', 3)
State.setTrialTool('ad_rocket')
Upkeep.pay('power', 7.3)
Buffs.add('double', 40)
await AdService.show('crate_boost')
Contract.delivered = 123.5
Contract.earned = 4567
Contract.debris = 4000
Contract.protectedDamage = 3
Contract.timeLeft = 777.7
const ctx = { walls: [walls[2]], player: { x: 1, y: 2, z: 3, yaw: 90, pitch: -5, vehicle: true }, charges: [{ x: 1, y: 1, z: 1, nx: 0, ny: 0, nz: 1, group: 2 }],
  piles: [{ x: 3, z: 4, value: 50, cells: 9, mat: 'rc' }], flags: { toppleDone: false, blasted: true } }
const save1 = Resume.buildSave(ctx)
assert.equal(Resume.write(save1), true)
const before = { coins: State.coins, owned: { ...State.owned }, lv: State.toolLevel('shears'), up: { ...State.up }, bag: { ...State.bag },
  trial: State.trialTool, upk: Upkeep.total(), buff: Buffs.remain('double'), ad: AdService.usedThisContract('crate_boost'), run: Run.snapshot() }
Resume.write({ ...save1, timeLeft: 1 }) // 第二份：上一份挪进备份
assert.equal(Resume.exists(), true)
let [data, from] = Resume.read()
assert.equal(from, 'main')
assert.equal(data.timeLeft, 1)
mem.set(Resume.KEY, '{坏了')
;[data, from] = Resume.read()
assert.equal(from, 'backup', '坏档回退到备份')
assert.equal(data.timeLeft, 777.7)
mem.set(Resume.BAK, JSON.stringify({ ...save1, v: 99 }))
assert.deepEqual(Resume.read(), [null, null], '版本不对不认')
mem.set(Resume.BAK, JSON.stringify(save1))

// 模拟退出重进：内存全乱掉，再按存档复原
State.coins = 0; Buffs.clear(); AdService.resetContract(); Upkeep.reset(); State.setTrialTool(null)
;[data] = Resume.read()
Crates._resetForTest()
Flow.prepareContract(data.contract, true)
Contract.setup(data.contract, null, () => ({ total: 1000, gone: 300, mainTotal: 100, mainGone: 20 }))
Crates.beginContract(CONTRACTS[data.contract], { resuming: true, saved: data.crates, slots: [], cash: false })
Contract.begin()
const fresh = { ...walls[2], hp: walls[2].hp.map(() => 9), solid: walls[2].total }
assert.equal(applyWall(fresh, data.walls[walls[2].name].bits), data.walls[walls[2].name].gone)
Resume.restoreRules(data)
assert.equal(State.coins, before.coins)
assert.deepEqual(State.owned, before.owned)
assert.equal(State.toolLevel('shears'), before.lv)
assert.deepEqual(State.up, before.up)
assert.deepEqual(State.bag, before.bag)
assert.equal(State.trialTool, before.trial)
assert.equal(Upkeep.total(), before.upk)
assert.equal(Buffs.remain('double'), before.buff)
assert.equal(AdService.usedThisContract('crate_boost'), before.ad)
assert.deepEqual(Run.snapshot(), before.run)
assert.equal(Contract.timeLeft, 777.7)
assert.equal(Contract.protectedDamage, 3)
assert.equal(Contract.earned, 4567)
assert.equal(Run.active, true)
assert.equal(data.player.vehicle, true)
assert.deepEqual(data.flags, ctx.flags)
// 收工：删掉
Contract.measure = () => ({ total: 1000, gone: 900, mainTotal: 100, mainGone: 95 })
Flow.settleContract('settle')
assert.equal(Resume.exists(), false)
console.log(`resume ok：base64 / ${walls.length} 面墙位图 / 下标差分和原版逐字节一致，ApplyWall 复原一致；整份存档写读、坏档回退、复原本单经济`)
