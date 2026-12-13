// 主循环整局（NullWorld）：第三 / 四 / 五章各一单能装场景、开工、按栋激活、砸楼计进片区拆除率、中途存档读回（片区格子编码 +1 修正）；
// 第五章 #77 夜班开头灯、回首页关掉；分段起爆单（#78 三栋高层）按顺序贴炸药起爆 / 顺序错了少一星；第一章定向爆破（#10）贴红叉起爆、
// 定向倒塌（#9 水塔）砸断支架倒下来。顺带量每帧逻辑耗时（按栋激活的帧预算）。
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { findFaceCell, hitCell, aimAt } from './_bot.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, district, CONTRACTS, interiorList } = T.M
const perf = []
let furnished = 0

async function fresh(opts = {}) {
  const g = T.newGame(opts)
  State.unlockAll = true
  State.contracts.shack = { stars: 3, best: 3, runs: 1 }
  await g.boot()
  const glue = new UiGlue(g)
  return { g, cb: glue.callbacks(), view: () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z)) }
}

/** 走到某栋跟前，等它激活成格子楼 */
function activate(g, slot, maxSec = 8) {
  g.player.teleport((slot.x0 + slot.x1) / 2, slot.z0 - 2.5, 0)
  let t = 0
  while (t < maxSec && slot.state !== 'active') { T.run(g, 0.25); t += 0.25 }
  return slot.state === 'active'
}

function measure(g, sec) {
  const ms = []
  T.run(g, sec, () => {})
  return ms
}

// ================================================================ 第三 / 四 / 五章各一单
for (const id of ['lv22', 'lv44', 'lv66']) {
  const { g, cb, view } = await fresh()
  const def = CONTRACTS[id]
  await g.requestStart(id)
  let v = view()
  assert.deepEqual(v.popups, ['brief'], id + ' 弹合同书')
  assert.equal(v.brief.level, true)
  cb.onBriefBegin()
  assert.equal(Contract.state, 'work')
  assert.ok(district.loaded(), '片区装好了')
  const slots = district.slots()
  assert.ok(slots.length >= 3, `${id} 有 ${slots.length} 栋`)
  assert.ok(g.world.scenes.has('level'), '场景清单交给渲染层')
  assert.ok(g.world.count('synty:proxy') + g.world.count('mesh') >= 1, '远处的楼是代理')
  assert.ok(g.player.x > 1000, '玩家站在关卡入口（关卡世界偏移 2000）')
  // 走到主楼跟前 → 激活；量每帧耗时
  const main = slots.find(s => s.def.main && !s.def.keep) || slots.find(s => !s.def.keep)
  const logic = []
  g.player.teleport((main.x0 + main.x1) / 2, main.z0 - 2.5, 0)
  for (let i = 0; i < 480 && main.state !== 'active'; i++) { T.run(g, 1 / 60); logic.push(g.updateMs) }
  assert.equal(main.state, 'active', id + ' 主楼激活成格子楼')
  for (let i = 0; i < 120; i++) { T.run(g, 1 / 60); logic.push(g.updateMs) }
  logic.sort((a, b) => a - b)
  // 原版 4b7df89：大地块的合同主楼激活时也摆家具（每栋最多 48 件，都在这栋楼的占地里）
  //（一单可能有几栋合同主楼，走过去时旁边的也会激活：按栋数）
  const furn = interiorList().filter(p => p.alive)
  const mains = slots.filter(s => s.wall && s.def.main && !s.def.keep && s.def.contract !== false && s.origin.y <= 0.01)
  const inWall = (p, w) => p.minx >= w.ox - 0.5 && p.maxx <= w.ox + w.nx * w.cell + 0.5 && p.minz >= w.oz - 0.5 && p.maxz <= w.oz + w.nz * w.cell + 0.5
  for (const s of mains) {
    const n = furn.filter(p => inWall(p, s.wall)).length
    assert.ok(n <= 48, `${id} 主楼「${s.label}」家具封顶 48（${n}）`)
  }
  for (const p of furn) assert.ok(mains.some(s => inWall(p, s.wall)), `${id} 家具 ${p.name} 在激活的合同主楼里`)
  furnished += furn.length
  perf.push(`${id}「${def.name}」${slots.length} 栋（激活的合同主楼 ${mains.length} 栋摆家具 ${furn.length} 件）：每帧逻辑 中位 ${logic[logic.length >> 1].toFixed(2)} ms · 最慢 ${logic[logic.length - 1].toFixed(1)} ms · 按栋激活单步最慢 ${district.stats().maxStepMs.toFixed(1)} ms`)
  // 用挖掘机砸主楼一楼
  g.debugApi().equipForce('excavator')
  const w = main.wall
  const d0 = Contract.demolish()
  const rnd = lcg(9)
  for (let k = 0; k < 12; k++) {
    const c = findFaceCell(g, w, { random: rnd, maxY: 3.0 })
    if (c) hitCell(T, g, w, c, 0.8, 2.2)
  }
  assert.ok(Contract.demolish() > d0, `${id} 片区拆除率涨了（${d0} → ${Contract.demolish()}）`)
  // 中途存档 → 重进读回：片区里拆过的格子复原
  const gone = w.total - w.solid
  assert.ok(gone > 0)
  g.saveResume()
  const r = await fresh({ keepStore: true })
  assert.equal(Contract.def.id, id, '读回同一单')
  const slot2 = district.slots()[main.id - 1]
  assert.equal(slot2.state, 'frozen', '拆过的楼读档后先冻结（走近再复原）')
  assert.ok(activate(r.g, slot2), '走近复原')
  assert.equal(slot2.wall.total - slot2.wall.solid, gone, `${id} 拆掉的 ${gone} 格原样复原`)
  // 收工（没达标：违约结算也要出验收单）
  r.cb.onHomeMain('continue', null)
  r.g.settleContract('settle')
  v = r.view()
  assert.ok(v.popups.includes('result'), id + ' 出验收单')
  console.log(`  ${id} ✓`)
}

// ================================================================ #77 夜班：夜色 + 头灯；回首页换回白天
{
  const { g, cb, view } = await fresh()
  await g.requestStart('lv77')
  assert.equal(g.world.night, true, '夜班单：夜色')
  cb.onBriefBegin()
  T.run(g, 0.5)
  cb.onPause()
  cb.onPauseHome()
  assert.equal(view().page, 'home')
  await g.exitTraining() // 回首页背景（≈ 放弃回首页再选别的单）
  assert.equal(g.world.night, false, '离开大地块换回白天')
  console.log('  #77 夜班 ✓')
}

// ================================================================ 分段起爆：#78 三栋高层 西 → 中 → 东
async function sequenceRun(order) {
  const { g, cb } = await fresh()
  await g.requestStart('lv78')
  cb.onBriefBegin()
  assert.equal(g.seqTargets.length, 3, '三个目标')
  assert.equal(g.blastAllowed(), true, '分段起爆单有爆破许可')
  State.coins = 1e6
  g.debugApi().equipForce('dynamite')
  order.forEach((ti, gi) => {
    const t = g.seqTargets[ti]
    assert.ok(activate(g, t.slot), t.label + ' 激活')
    g.blast.setGroup(gi + 1)
    const c = findFaceCell(g, t.slot.wall, { random: lcg(3 + gi), maxY: 1.6 })
    g.player.teleport(c.c.x + c.n[0] * 1.2, c.c.z + c.n[2] * 1.2, 0)
    aimAt(g, c.c.x, c.c.y, c.c.z)
    g.onImpact(State.toolDef('dynamite'), 0)
  })
  assert.equal(g.blast.count(), 3, '贴了三包')
  g.player.teleport(g.player.x, g.player.z - 25, 0)
  g.detonate()
  assert.equal(g.blast.armed(), true)
  T.run(g, State.toolDef('dynamite').fuse + 3)
  assert.equal(g.blast.count(), 0, '全炸了')
  assert.equal(g.blasted, true)
  assert.ok(g.hud.log.some(x => x.text.includes('秒起爆')))   // 原版 bbb1d77：「顺序对了！N秒起爆」
  return Contract.seqWrong
}
assert.equal(await sequenceRun([0, 1, 2]), false, '顺序对：不扣星')
assert.equal(await sequenceRun([2, 1, 0]), true, '顺序反了：记顺序错（少一星）')
console.log('  分段起爆 ✓')

// ================================================================ 第一章定向爆破：#10 贴一楼红叉 → 起爆 → 塌
{
  const { g, cb, view } = await fresh()
  await g.requestStart('tower')
  cb.onBriefBegin()
  const marks = g.site.def.charges
  assert.ok(marks && marks.length >= 2, '有红叉')
  State.coins = 1e6
  cb.onToolClick('dynamite')
  assert.equal(State.tool, 'dynamite')
  for (const m of marks) {
    g.player.teleport(m.x + m.nx * 1.3, m.z + m.nz * 1.3, 0)
    aimAt(g, m.x - m.nx * 0.1, m.y, m.z - m.nz * 0.1)
    g.onImpact(State.toolDef('dynamite'), 0)
  }
  assert.equal(g.blast.count(), marks.length, '每个红叉贴一包')
  let v = view()
  assert.match(v.hud.contract.special, /已贴\d+\//)   // 原版 bbb1d77「已贴N/M包」
  const solid0 = g.site.main.solid
  g.player.teleport(0, -12, 0)
  T.run(g, 0.1, inp => { inp.keys.add('f') })
  assert.ok(g.blast.armed(), 'F 点火')
  T.run(g, State.toolDef('dynamite').fuse + 6)
  assert.ok(g.site.main.solid < solid0, '炸掉了一楼')
  assert.ok(g.blasted)
  v = view()
  assert.match(v.hud.contract.special, /已起爆【达成】/)
  console.log('  定向爆破 ✓')
}

// ================================================================ 第一章定向倒塌：#9 水塔砸断支架 → 倒下
{
  const { g, cb } = await fresh()
  await g.requestStart('chimney')
  cb.onBriefBegin()
  const w = g.site.main
  const tp = g.site.def.topple
  assert.ok(tp, '水塔有倾倒参数')
  g.debugApi().equipForce('excavator')
  const rnd = lcg(21)
  let n = 0
  while (!g.toppleDone && n < 80) {
    // 砸支架所在的那几层（朝马路一侧）
    const c = findFaceCell(g, w, { random: rnd, maxY: (tp.maxY + 1) * w.cell + w.oy })
    if (c) hitCell(T, g, w, c, 0.6, 2.4)
    n++
  }
  assert.ok(g.toppleDone, '砸断支架后倾倒 / 塌下')
  T.run(g, 8)
  assert.ok(Contract.toppled !== undefined, `倾倒判定：${Contract.toppled}`)
  console.log(`  定向倒塌（${Contract.toppled}）✓`)
}

// 街边粉碎机挡人框（原版 2bf27d7 起记成 grinder_site）：从大地块回到街道（街边单 / 首页背景）时 leaveLevel 把街边这台的挡人框加回来
// （2bf27d7 原样只收不加，回到街道后能走进粉碎机里；两边一起修，PLAN §6）。233 还没接爬塔主循环，只测大地块往返
{
  const { g } = await fresh()
  const grinderBoxes = () => g.player.boxes.filter(b => b.tag === 'grinder_site')
  const streetFp = g.grinder.footprint()
  /** 只有一个 grinder_site，正好是街边那台的占地 */
  const streetBoxOnly = () => {
    const bs = grinderBoxes()
    return bs.length === 1 && [bs[0].minx, bs[0].minz, bs[0].maxx, bs[0].maxz].every((v, i) => Math.abs(v - streetFp[i]) < 1e-6)
  }
  /** 站到街边粉碎机正中会不会卡住（挡人框不限高度，站进去就算）；探完放回原处 */
  const blockedAtStreetGrinder = () => {
    const { x, z, y } = g.player
    g.player.teleport((streetFp[0] + streetFp[2]) / 2, (streetFp[1] + streetFp[3]) / 2, 0)
    const hit = g.player.embedded()
    g.player.teleport(x, z, y)
    return hit
  }
  assert.ok(streetBoxOnly() && blockedAtStreetGrinder(), '开局：街边粉碎机挡人（标签 grinder_site）')
  await g.requestStart('lv21')
  assert.ok(g.district.loaded() && g.grinder.siteCount() >= 1)
  assert.equal(grinderBoxes().length, g.grinder.siteCount(), '大地块：每台粉碎机都挡人')
  await g.requestStart('chimney')
  assert.ok(!g.district.loaded() && g.grinder.siteCount() === 1)
  assert.ok(streetBoxOnly(), '大地块回街边单：街边粉碎机的挡人框加回来了（只有一个，位置是街边那台）')
  assert.ok(blockedAtStreetGrinder(), '大地块回街边单：站不进街边粉碎机')
  await g.requestStart('lv21')
  g.loadHomeBackdrop()
  assert.ok(!g.district.loaded() && g.grinder.siteCount() === 1)
  assert.ok(streetBoxOnly(), '大地块回首页背景：街边粉碎机的挡人框加回来了')
  assert.ok(blockedAtStreetGrinder(), '大地块回首页背景：站不进街边粉碎机')
  console.log('  街边粉碎机挡人框：大地块回街边单 / 首页背景后照样挡人 ✓')
}

assert.ok(furnished > 0, '三单里至少有一栋主楼摆了家具')
console.log('game-levels：' + perf.join('\n  '))
console.log('game-levels：第三 / 四 / 五章、夜班、分段起爆、定向爆破、定向倒塌 全部通过')
