// 分段起爆顺序（sequence.ts）对拍原版 Sequence.lua：
//   3 单 sequence（#28 五边形、#36 双塔连体、#78 三栋高层）+ 几单普通多栋地块的目标、顺序说明；
//   地块周围一圈网格点的归属（Classify）；正确顺序 / 倒序 / 一组炸两栋 / 随机分组的判定（Check）和提示文字
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'
import { same, luaTable, arr } from './_levels.mjs'

const M = await load(['assets/scripts/game/sequence', 'assets/scripts/game/district', 'assets/scripts/game/level-site'])
const { sequenceTargets, sequenceClassify, sequenceCheck, sequenceDescribe, District, levelSiteLoad, LEVEL_BY_NO } = M

const NOS = [28, 36, 78, 21, 40, 60, 80]

// 和 voxel 测试同一个确定性随机数
function lcg(seed) {
  let s = seed % 2147483648
  return () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 2147483648 }
}

// 每单：目标、网格点、若干组炸药（两边用同一份输入）
const cases = NOS.map(no => {
  const r = levelSiteLoad(no, {})
  const d = new District()
  d.load(r.info.list, 'level:' + no)
  const targets = sequenceTargets(d.slots())
  const lv = LEVEL_BY_NO[no]
  const [rx, rz, rw, rd] = lv.region
  const pts = []
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) pts.push([2000 + rx - 6 + (rw + 12) * i / 24, rz - 6 + (rd + 12) * j / 24])
  const rnd = lcg(no * 7 + 1)
  const sets = []
  // 正确顺序：每个目标中心一包，组号递增
  sets.push(targets.map((t, i) => ({ x: t.cx + (t.a0 !== undefined ? 10 * Math.cos((t.a0 + 36) * Math.PI / 180) : 0), z: t.cz + (t.a0 !== undefined ? 10 * Math.sin((t.a0 + 36) * Math.PI / 180) : 0), group: i + 1 })))
  // 倒序
  sets.push(sets[0].map((c, i) => ({ ...c, group: sets[0].length - i })))
  // 一组炸两栋
  if (sets[0].length >= 2) sets.push(sets[0].map((c, i) => ({ ...c, group: i < 2 ? 1 : i })))
  // 随机：地块里随机点、随机组号
  for (let k = 0; k < 6; k++) {
    const n = 2 + Math.floor(rnd() * 8)
    const l = []
    for (let m = 0; m < n; m++) l.push({ x: 2000 + rx + rw * rnd(), z: rz + rd * rnd(), group: 1 + Math.floor(rnd() * 4) })
    sets.push(l)
  }
  const cls = pts.map(p => sequenceClassify(targets, p[0], p[1]) + 1)       // 原版 1 基
  const checks = sets.map(s => sequenceCheck(targets, s))
  return { no, targets: targets.map(t => ({ label: t.label, cx: t.cx, cz: t.cz, a0: t.a0, a1: t.a1 })), desc: sequenceDescribe(targets), pts, sets, cls, checks }
})

const lua = runLua(`
require('stubs-levels')
StubSyntyPlacement()
local LevelSite = require('Game.LevelSite')
local District = require('Game.District')
local Sequence = require('Game.Sequence')
District.Init(FakeScene(), {})
local cases = ${luaTable(cases.map(c => ({ no: c.no, pts: c.pts, sets: c.sets })))}
local out = {}
for _, c in ipairs(cases) do
  local info = LevelSite.Load(FakeScene(), c.no, nil, {})
  District.Load(info.list, 'level:' .. c.no)
  local targets = Sequence.Targets(District.Slots())
  local tl = {}
  for i, t in ipairs(targets) do tl[i] = { label = t.label, cx = t.cx, cz = t.cz, a0 = t.a0, a1 = t.a1 } end
  local cls = {}
  for i, p in ipairs(c.pts) do cls[i] = Sequence.Classify(targets, p[1], p[2]) end
  local checks = {}
  for i, s in ipairs(c.sets) do local ok, why = Sequence.Check(targets, s); checks[i] = { ok, why } end
  out[#out + 1] = { targets = tl, desc = Sequence.Describe(targets), cls = cls, checks = checks }
end
print(json(out))
`)

let nPts = 0, nChecks = 0, bad = 0
cases.forEach((c, i) => {
  const b = lua[i]
  same(c.targets, arr(b.targets), `#${c.no} 目标`)
  assert.equal(c.desc, b.desc, `#${c.no} 顺序说明`)
  same(c.cls, arr(b.cls), `#${c.no} 归属`)
  same(c.checks, arr(b.checks), `#${c.no} 判定`)
  nPts += c.cls.length
  nChecks += c.checks.length
  bad += c.checks.filter(x => !x[0]).length
})
for (const c of cases.slice(0, 3)) console.log(`  #${c.no}：${c.desc}；倒序：${c.checks[1][1]}`)
console.log(`sequence 对拍：${cases.length} 单目标 / 说明一致，${nPts} 个点的归属、${nChecks} 组判定（其中 ${bad} 组顺序不对）一致`)
assert.equal(cases[0].checks[0][0], true, '#28 正确顺序判对')
console.log('sequence ok')
