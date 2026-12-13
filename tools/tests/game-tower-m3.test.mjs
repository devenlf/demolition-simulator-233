// 主循环整局（NullWorld）：爬塔「拆遍全城」M3 区段与规则（21–80 层，原版 2bf27d7，TOWER-PLAN §8 M3 行）：
//   1. 每个区段各抽 3 层实打（主循环自己按 96% 判达标 → 塌光 → 通关卡）：
//      21–40 大地块：第 21 层（普通）、第 26 层（极脆层）、第 30 层（Boss·保留建筑）
//      41–60 整图（向阳机械厂）：第 41 层（整图装好）、第 42 层（过图走路 + 直达下一栋）、第 43 层（走到本层结束过图 + 定向倒塌）
//      61–80 整图（清河镇）：第 61 层、第 62 层、第 70 层（Boss·分段起爆）
//   2. 41–80 同区段换层不重载（整图只装一次、District 不重装、楼还是那些对象），过图走路不计时、3 秒后出「直达下一栋」、
//      过图途中只伤得到本层的楼、打中本层就结束过图；通关的地块底坪换成拆平色；失败重开本层只复原这一块
//   3. Boss 四种规则：precision 误伤扣塔钱包、保留楼碎渣不折现；topple / sequence 达成 +40%、没达成 −30%；blast 送免费炸药
//   4. 词缀：第 21–80 层抽到的词缀互斥规则（倒塌 / 爆破层不抽承重加厚、倒塌 / 分段 / 爆破层不抽防爆墙）；7 种词缀的效果在装好的层上生效
//      （钢筋加固 ×1.5 血、承重加厚 +1 层、限时 −25%、防爆 ×0.6、危楼支撑 ×1.8 / 砸晕 ×1.5、金币楼 ×2、宝箱楼 +3 箱、开局加速卡 30 秒）
//   5. 黄金屋（45 秒不判败、+5 保险柜）、极脆层（墙 1 血、每帧 Wall.beginFrame）；三选一 + 换一批；结构疲软（连败后墙血打折）
//   6. 夜间层（第 77 层）切夜班光照、离开恢复；整图里的楼的投影 / 绘制距离（本层 195 米投影、别的地块 165 米不投影，代理 170、道具 68 米不投影）
//   7. 合同地块进度零污染：State.contracts / 统计 / 成绩不变，拆平只记在塔存档 cleared；退塔后再接合同大地块照旧
//   另：同时可拆格子 ≤ 10 万（District 预算）；局内提示全部 ≤10 字
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { findFaceCell } from './_bot.mjs'

const T = await loadGame(['assets/scripts/game/level-site', 'assets/scripts/game/sequence', 'assets/scripts/game/tower/tower-hud'])
const M = T.M
const { State, Contract, UiGlue, Tower, TowerSave, TowerTune, TowerBuffs, TowerCards, district, Crates, Debris, Flow, Wall, Records, Buffs, AdService,
  LEVEL_BY_NO, levelSitePlotInfo, isPlotCleared, towerToolbarIds } = M
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }
const t0All = performance.now()

let g = T.newGame()
await g.boot()
let glue = new UiGlue(g)
let cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const longTips = []
const contractBase = {
  stats: JSON.stringify(State.stats), contracts: JSON.stringify(State.contracts), achieved: JSON.stringify(State.achieved),
  best: JSON.stringify(Records.data.best), recent: JSON.stringify(Records.data.recent),
}

// Crates.beginContract 的参数（黄金屋 +5 保险柜、宝箱楼 +3 箱）
let lastCratesCtx = null
{
  const orig = Crates.beginContract
  Crates.beginContract = (def, ctx) => { lastCratesCtx = ctx; return orig.call(Crates, def, ctx) }
}
// 每帧 Wall.beginFrame（极脆层连环脆裂预算）
let beginFrames = 0
{
  const orig = Wall.beginFrame
  Wall.beginFrame = (...a) => { beginFrames++; return orig.apply(Wall, a) }
}
let maxActive = 0
const run = (sec, input) => {
  const n = Math.round(sec * 4)
  for (let i = 0; i < n; i++) {
    T.run(g, 0.25, input)
    maxActive = Math.max(maxActive, district.activeCells())
  }
}

/** 当前层（Tower.displayFloor）的关卡号 */
const srcOf = f => TowerTune.floorMeta(f).srcNo
/** 这一块地要拆的主楼（不是保留楼、算合同的） */
const plotMains = srcNo => district.plotSlots(srcNo).filter(s => s.def.main && !s.def.keep && s.def.contract !== false)
/** 这栋拆完了没有（活着的看格子，冻结的看记下的已拆格数） */
const slotDone = s => (s.wall && s.wall.solid <= 0) || (s.state === 'frozen' && s.destroyed && s.destroyed.length >= s.cells)

/**
 * 实打一层：走到本层每栋主楼跟前等它激活，整栋拆光（不置 cleared，让主循环自己按 96% 判达标、塌光残渣、弹通关卡）
 * @returns 用了几秒（游戏时间）
 */
function playPlot(srcNo, label) {
  let sec = 0
  for (let guard = 0; guard < 80 && Tower.phase() === 'play'; guard++) {
    const todo = plotMains(srcNo).filter(s => !slotDone(s))
    if (todo.length === 0) { run(0.25); sec += 0.25; continue }
    const s = todo[0]
    if (s.state !== 'active') {
      g.player.teleport((s.x0 + s.x1) / 2, s.z0 - 3.0, 0)
      let t = 0
      while (s.state !== 'active' && t < 14) { run(0.25); t += 0.25; sec += 0.25 }
      assert.equal(s.state, 'active', `${label}：主楼「${s.label}」走近激活（${s.state}）`)
    }
    const w = s.wall
    const rest = w.crumbleAll()
    Debris.collapse(w, rest, 1.0)
    run(0.25); sec += 0.25
  }
  assert.equal(Tower.phase(), 'win', `${label}：拆平弹通关卡`)
  return sec
}

/** 本层（srcNo）活着的格子楼 / 别的地块活着的格子楼 */
const curWalls = srcNo => district.plotSlots(srcNo).filter(s => s.wall).map(s => s.wall)
const otherWalls = srcNo => district.slots().filter(s => s.wall && s.def.floorNo !== srcNo).map(s => s.wall)
/** 等本层主楼至少有一栋激活 */
function waitActive(srcNo, sec = 10) {
  let t = 0
  while (t < sec && !plotMains(srcNo).some(s => s.state === 'active')) { run(0.25); t += 0.25 }
  assert.ok(plotMains(srcNo).some(s => s.state === 'active'), `第 ${srcNo} 块主楼激活`)
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b))
const bonusOf = f => TowerTune.clearBonus(f, Tower.skillLevel('fortune'))

// ================================================================ 进塔
cb.onHomeTower()
assert.ok(Tower.active())
run(0.25)
// 跳到第 21 层（≈ 调试命令 TowerStart；一路打上来的流程 M1 测过）
TowerSave.data.floor = 21
TowerSave.data.best = 20
TowerSave.data.starter = 3 // 破城巨锤满段（M2 已测；这里只要好拆）

// ================================================================ 21–40：大地块
{
  // ---- 第 21 层：普通
  Tower.startFloor(21)
  run(0.25)
  assert.equal(Contract.def.id, 'tower_f21')
  assert.ok(district.loaded() && district.towerMode && !district.towerWholeWorld, '大地块：District 爬塔模式、不是整图')
  assert.ok(g.world.scenes.has('level') && !g.world.scenes.has('level-plotfx'), '大地块：一份场景清单，没有整图叠加层')
  assert.equal(g.player.boxes.some(b => b.tag === 'level_decor'), false, '原版爬塔大地块不传 addCollider：周边装饰楼不挡人（PLAN §6）')
  assert.equal(g.grinder.visible, false, '粉碎机藏着')
  const proxies = [...g.world.handles.values()].filter(h => h.kind === 'synty:proxy')
  assert.ok(proxies.length > 0 && proxies.every(h => h.render && h.render.castShadows === false && h.render.drawDistance === 170), '代理：不投影、170 米')
  const props = [...g.world.handles.values()].filter(h => h.kind === 'synty:decor' && h.render)
  assert.ok(props.length > 0 && props.every(h => h.render.castShadows === false && h.render.drawDistance === 68), '街边道具：不投影、68 米（Props.SetTowerMode）')
  waitActive(21)
  for (const w of curWalls(21)) {
    if (w.protected) continue
    assert.ok(near(w.towerHpMul, Tower.hpMul(21)), '本层墙耐久 × H(21)')
    assert.ok(near(w.incomeMul, Tower.incomeMul(21)), '本层碎渣卖价')
    assert.deepEqual(g.world.wallRender.get(w), { castShadows: true, drawDistance: 195 }, '本层墙投影、195 米')
  }
  const c0 = TowerSave.data.coins
  const sec = playPlot(21, '第 21 层')
  assert.ok(TowerSave.data.coins > c0, '碎渣折现进塔钱包')
  assert.equal(TowerSave.data.best, 21)
  assert.equal(TowerSave.data.floor, 22)
  const v = view()
  assert.ok(v.towerCards.winOpen && v.towerCards.win.headline.text === '第 21 层 通关！')
  assert.equal(v.towerCards.win.nextBtn.text, '去第 22 层')
  console.log(`  第 21 层（大地块 ${district.slots().length} 栋）：实打 ${sec.toFixed(1)} 秒通关，金币 +${TowerSave.data.coins - c0} ✓`)
  longTips.push(...g.hud.longTips)
}
{
  // ---- 第 22 层：黄金屋（45 秒不判败、+5 保险柜）
  Tower.nextFloor()
  run(0.25)
  assert.equal(Contract.def.id, 'tower_f22')
  assert.equal(TowerTune.kind(22), 'gold_rush')
  assert.equal(lastCratesCtx.extraSafes, 5, '黄金屋 +5 保险柜')
  assert.equal(Contract.def.time, TowerTune.timeLimit(22, Tower.skillLevel('overtime')) + TowerBuffs.timeAdd(), '黄金屋工期')
  assert.deepEqual(Tower.hudSpecialText(), ['黄金屋·金币×2', true])
  const fails = TowerSave.data.consecFails
  Contract.timeLeft = 0.05
  run(0.5)
  assert.equal(Tower.phase(), 'win', '黄金屋时间到不判败，直接算通关')
  assert.equal(TowerSave.data.consecFails, fails, '不记连败')
  console.log(`  第 22 层（黄金屋）：工期 ${Contract.def.time} 秒、+5 保险柜、时间到算通关 ✓`)
}
{
  // ---- 第 26 层：极脆层（实打）
  Tower.startFloor(26)
  run(0.25)
  assert.equal(TowerTune.kind(26), 'fragile')
  assert.equal(Tower.hpMul(26), 1.0, '极脆层耐久倍率 1')
  waitActive(26)
  for (const w of curWalls(26)) if (!w.protected) assert.equal(w.towerFragile, true, '本层墙极脆')
  const bf = beginFrames
  run(1)
  assert.ok(beginFrames - bf >= 4, `每帧 Wall.beginFrame（1 秒 ${beginFrames - bf} 次）`)
  const sec = playPlot(26, '第 26 层')
  console.log(`  第 26 层（极脆层）：墙 1 血、每帧 Wall.beginFrame、实打 ${sec.toFixed(1)} 秒通关 ✓`)
}
{
  // ---- 第 30 层：Boss·保留建筑（precision：误伤扣塔钱包、保留楼碎渣不折现；Boss 送免费升级、三选一 + 换一批）
  Tower.startFloor(30)
  run(0.25)
  assert.equal(TowerTune.kind(30), 'boss')
  assert.equal(Contract.def.special, 'precision')
  const keep = district.plotSlots(30).find(s => s.def.keep)
  assert.ok(keep, '有保留楼')
  g.player.teleport((keep.x0 + keep.x1) / 2, keep.z0 - 3, 0)
  let t = 0
  while (keep.state !== 'active' && t < 14) { run(0.25); t += 0.25 }
  const pw = keep.wall
  assert.ok(pw && pw.protected && pw.incomeMul === 0, '保留楼：protected、碎渣卖价 0')
  // 误伤：打掉 n 格 → 塔钱包扣 penalty × n
  TowerSave.data.coins = 100000; State.coins = 100000
  g.protectedToastTimer = 0
  const fc = findFaceCell(g, pw, { random: lcg(5), maxY: pw.oy + 3.0 })
  assert.ok(fc, '保留楼上找一格外露的')
  const r = pw.applyDamage(fc.c.x, fc.c.y, fc.c.z, 0.6, 9999, 9, null, null, null, null)
  const n = r.destroyed.length
  assert.ok(n > 0)
  const before = TowerSave.data.coins
  g.hurtProtected(pw, n)
  assert.equal(before - TowerSave.data.coins, Math.max(1, Math.floor(Contract.def.penalty * n + 0.5)), '误伤扣塔钱包 penalty × 格数')
  assert.ok(Contract.protectedDamage >= n)
  // 保留楼的碎渣不折现
  const c1 = TowerSave.data.coins
  Debris.collapse(pw, r.destroyed, 1.0)
  run(0.25)
  assert.equal(TowerSave.data.coins, c1, '保留楼碎渣不折现')
  assert.ok(view().hud.labels.some(l => l.id === 3 && /保留建筑/.test(l.text)), '标「保留建筑，别碰坏」')
  const free0 = TowerSave.data.freeUps ?? 0
  const sec = playPlot(30, '第 30 层')
  const info = Tower.lastWinCardInfo()
  assert.equal(info.bossFreeGranted, true, 'Boss 送 1 次免费升级')
  assert.ok((TowerSave.data.freeUps ?? 0) >= free0)
  // Boss 卡「解锁<武器>」：第 30 层是雷霆链锤——M3 时还没移植、拦下提示「暂未实装」；M4a 起已移植，看完视频直接到手
  assert.ok(info.bossWeapon && info.bossWeapon.id, `第 30 层 Boss 解锁 ${info.bossWeapon && info.bossWeapon.id}`)
  const bw = info.bossWeapon.id
  const nLog = g.hud.log.length
  g.tower.cardAction('winWeapon')
  await settle()
  assert.equal(TowerSave.hasWeapon(bw), true, `Boss 卡看完：${bw} 到手（M4a 起已移植）`)
  assert.ok(!g.hud.log.slice(nLog).some(x => x.text === '暂未实装'), '不再提示「暂未实装」')
  // 三选一 + 换一批（tower_reroll）
  const offer = Tower.buffOffer()
  assert.ok(offer && offer.cards.length === 3 && !offer.rerolled, 'Boss 层三选一')
  const ids0 = offer.cards.map(c => c.id)
  let rr = null
  Tower.watchReroll((ok, reason) => { rr = [ok, reason] })
  await settle()
  assert.deepEqual(rr, [true, 'ok'], '看视频换一批')
  assert.ok(offer.rerolled && offer.cards.length === 3)
  assert.ok(offer.cards.every(c => !ids0.includes(c.id)), '换来的三张都是新的')
  Tower.watchReroll((ok, reason) => { rr = [ok, reason] })
  assert.deepEqual(rr, [false, 'used'], '一张卡只能换一次')
  const [ok, lv] = Tower.pickBuff(offer.cards[0].id, null)
  assert.ok(ok && lv >= 1, '选了一张')
  assert.ok(TowerBuffs.level(offer.cards[0].id) >= 1, '三选一记进存档')
  console.log(`  第 30 层（Boss·保留建筑）：误伤扣钱 ${before - c1} 金币、保留楼不折现、实打 ${sec.toFixed(1)} 秒、Boss 送免费升级、三选一换一批 ✓`)
  longTips.push(...g.hud.longTips)
}

console.log(`  （21–40 用时 ${((performance.now() - t0All) / 1000).toFixed(1)} 秒）`)

// ================================================================ 41–60：整图（向阳机械厂）
let parkSlots = null
{
  // ---- 第 41 层：整图一次装好
  const loads0 = g.towerWorldLoads
  Tower.startFloor(41)
  run(0.25)
  assert.equal(Contract.def.id, 'tower_f41')
  assert.equal(g.towerWorldLoads, loads0 + 1, '第 41 层装整图')
  assert.ok(district.towerMode && district.towerWholeWorld, 'District 整图模式')
  parkSlots = district.slots().slice()
  const nPark = Object.values(LEVEL_BY_NO).filter(l => l.map === 'park').reduce((n, l) => n + l.pieces.length, 0)
  assert.equal(parkSlots.length, nPark, `整图：厂区 20 块地 ${nPark} 栋全进 District（没拆平的）`)
  assert.ok(g.world.scenes.has('level') && g.world.scenes.has('level-plotfx'), '大地形 + 本层叠加层')
  const b = g.player.boxes
  assert.ok(g.player.x > 2000 && levelSitePlotInfo(41), '站在厂区')
  waitActive(41)
  // 整图里别的地块的楼：不折现、不投影、165 米；本层的投影、195 米（走到最近的别的地块跟前激活一栋看看）
  const p41 = levelSitePlotInfo(41).center
  const nb = district.slots().filter(s => s.def.floorNo !== 41 && s.origin.y <= 0.01)
    .sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - p41.x, (a.z0 + a.z1) / 2 - p41.z) - Math.hypot((b.x0 + b.x1) / 2 - p41.x, (b.z0 + b.z1) / 2 - p41.z))[0]
  g.player.teleport((nb.x0 + nb.x1) / 2, nb.z0 - 3, 0)
  { let t = 0; while (nb.state !== 'active' && t < 14) { run(0.25); t += 0.25 } }
  assert.equal(nb.state, 'active', '别的地块的楼走近也激活')
  const others = otherWalls(41)
  assert.ok(others.length > 0)
  for (const w of curWalls(41)) assert.deepEqual(g.world.wallRender.get(w), { castShadows: true, drawDistance: 195 })
  for (const w of others) {
    assert.equal(w.incomeMul, 0, '别的地块的楼不折现')
    assert.equal(w.protected, false)
    assert.deepEqual(g.world.wallRender.get(w), { castShadows: false, drawDistance: 165 })
  }
  void b
  const sec = playPlot(41, '第 41 层')
  assert.deepEqual(TowerSave.data.cleared.park, { lv41: true }, '拆平记进塔存档 cleared.park')
  assert.ok(g.world.scenes.has('level-plot41'), '第 41 块底坪换成拆平色')
  console.log(`  第 41 层（整图 ${parkSlots.length} 栋、别的地块激活的 ${others.length} 栋不折现 / 不投影）：实打 ${sec.toFixed(1)} 秒通关、底坪换拆平色 ✓`)
}
{
  // ---- 第 42 层：同区段换层不重载 + 过图走路不计时 + 3 秒后「直达下一栋」
  const loads0 = g.towerWorldLoads, sw0 = g.towerSwitches
  Tower.nextFloor()
  assert.equal(g.towerWorldLoads, loads0, '同区段换层不重载整图')
  assert.equal(g.towerSwitches, sw0 + 1)
  assert.ok(district.slots().every((s, i) => s === parkSlots[i]), 'District 不重装（楼还是那些对象）')
  assert.equal(Contract.def.id, 'tower_f42')
  assert.ok(Tower.inTransit(), '过图中')
  const pi = levelSitePlotInfo(42)
  assert.deepEqual(g.beaconPos, { x: pi.center.x, z: pi.center.z }, '指路光柱立在第 42 块中心')
  assert.equal(Tower.isPaused(), true, '过图不计时')
  const tl = Contract.timeLeft
  run(2)
  assert.equal(Contract.timeLeft, tl, '走路 2 秒工期不动')
  assert.equal(g.tower.nextVisible, false, '不到 3 秒没有「直达下一栋」')
  assert.match(view().hud.tower.bar.line, /^第42层·前往目标$/, '顶栏「第N层·前往目标」')
  // 过图途中别的地块的楼打不动
  const ow = otherWalls(42).find(w => w.solid > 0)
  if (ow) {
    const s0 = ow.solid
    const [x0, y0, z0, x1, , z1] = ow.bounds()
    g.onExplode((x0 + x1) / 2, y0 + 1.0, (z0 + z1) / 2, 0, 0, -1)
    assert.equal(ow.solid, s0, '过图途中炸不到别的地块的楼')
    assert.ok(Tower.inTransit())
  }
  run(1.25)
  assert.equal(g.tower.nextVisible, true, '3 秒后出「直达下一栋」')
  assert.equal(view().hud.tower.next, true, '界面：右上「直达下一栋」')
  cb.onTowerNext()
  assert.equal(Tower.inTransit(), false, '直达：过图结束')
  assert.equal(g.tower.nextVisible, false)
  assert.equal(g.beaconPos, null, '光柱收起')
  assert.ok(g.inTowerRegion(g.towerPlotRegion(42), 10), '传到第 42 块')
  // 233 版省内存（District.leanFreeze）：直达时冻结的别的地块的楼，没拆过的退回代理、拆空的不留外观，只有拆了一部分的留冻结外观
  assert.equal(district.leanFreeze, true)
  const fr = district.slots().filter(s => s.state === 'frozen')
  assert.ok(fr.every(s => (s.destroyed && s.destroyed.length > 0)), '冻结的都是拆过的')
  assert.ok(fr.filter(s => s.emptyDone).every(s => s.frozenNode == null), '拆空的不留冻结外观')
  assert.ok(fr.some(s => s.emptyDone), '第 41 块拆空的楼冻结了（emptyDone）')
  const tl2 = Contract.timeLeft
  run(1)
  assert.ok(Contract.timeLeft < tl2, '到了开始计时')
  const sec = playPlot(42, '第 42 层')
  assert.equal(g.towerWorldLoads, loads0, '打完还是那一份整图')
  console.log(`  第 42 层：同区段换层不重载（整图 ${g.towerWorldLoads} 次）、过图走路工期不动、3 秒出「直达下一栋」、过图炸不到别的地块、实打 ${sec.toFixed(1)} 秒 ✓`)
}
{
  // ---- 第 43 层：走到本层地块结束过图 + 定向倒塌（倒进黄区 +40%）
  Tower.nextFloor()
  assert.ok(Tower.inTransit())
  assert.equal(Contract.def.special, 'topple')
  const [aff] = Tower.previewAffixes(43)
  assert.ok(!aff.some(a => a.id === 'heavy_load' || a.id === 'blast_proof'), '倒塌层不抽承重加厚 / 防爆墙')
  const pi = levelSitePlotInfo(43)
  g.player.teleport(pi.start.x, pi.start.z, 0)
  run(0.25)
  assert.equal(Tower.inTransit(), false, '走进本层地块（外扩 10 米）就结束过图')
  assert.equal(g.beaconPos, null)
  // 原版数据第 43 块（食堂与澡堂）规则是「定向倒塌」，但关卡表里没有落区：塌够 400 格只能判倒偏（照搬，见 PLAN §6）
  assert.ok(!Array.isArray(LEVEL_BY_NO[43].zones) || LEVEL_BY_NO[43].zones.length === 0, '第 43 块没有落区')
  const pc = levelSitePlotInfo(43).center
  g.onChunkImpact(pc.x, 0.5, pc.z, 400, 6)
  assert.equal(Contract.toppled, 'miss', '没有落区：倒偏')
  playPlot(43, '第 43 层')
  assert.equal(Tower.lastWinCardInfo().bonus, Math.max(1, Math.floor(bonusOf(43) * 0.7 + 0.5)), '倒偏了：通关奖 ×0.7')
  console.log(`  第 43 层（定向倒塌）：走到就开工、倒偏通关奖 ×0.7（${Tower.lastWinCardInfo().bonus}）✓`)
}
{
  // ---- 第 44 层：失败 → 结构疲软 → 重开本层（只复原这一块拆过的楼，不重载）
  Tower.nextFloor()
  Tower.teleportToNext()
  waitActive(44)
  const s = plotMains(44).find(x => x.state === 'active')
  const w = s.wall
  const rest = w.crumbleAll()
  Debris.collapse(w, rest.slice(0, Math.floor(rest.length / 3)), 1.0)
  assert.ok(w.solid < w.total)
  Contract.timeLeft = 0.05
  run(0.5)
  assert.equal(Tower.phase(), 'fail', '时间到 → 失败卡')
  assert.equal(TowerSave.data.consecFails, 1)
  const loads0 = g.towerWorldLoads
  Tower.retryFloor()
  run(0.25)
  assert.equal(g.towerWorldLoads, loads0, '重开本层不重载整图')
  assert.ok(s.wall === null || s.wall.solid === s.wall.total, '拆过的那栋复原')
  assert.ok(near(Tower.hpMul(44), TowerTune.hardness(44) * (Tower.hasAffix('reinforced') ? 1.5 : 1)), '连败 1 次还不疲软（每 2 次一档）')
  // 再败一次：连败 2 → 疲软一档（−12%）
  Contract.timeLeft = 0.05
  run(0.5)
  assert.equal(Tower.phase(), 'fail')
  assert.equal(TowerSave.data.consecFails, 2)
  Tower.retryFloor()
  run(0.25)
  assert.equal(g.towerWorldLoads, loads0, '再重开也不重载')
  waitActive(44)
  const hm = Tower.hpMul(44)
  assert.ok(near(hm, TowerTune.hardness(44) * TowerTune.weakenMul(2, 44) * (Tower.hasAffix('reinforced') ? 1.5 : 1)), '连败 2 次：墙体疲软一档')
  assert.ok(TowerTune.weakenMul(2, 44) < 1)
  for (const cw of curWalls(44)) if (!cw.protected) assert.ok(near(cw.towerHpMul, hm), '本层墙按疲软后的耐久')
  assert.match(String(Tower.hudSpecialText()[0]), /^疲软-\d+%$/)
  playPlot(44, '第 44 层')
  assert.equal(TowerSave.data.consecFails, 0, '通关清连败')
  console.log(`  第 44 层：连败 2 次结构疲软（疲软 ×${TowerTune.weakenMul(2, 44).toFixed(2)}，墙耐久 ×${hm.toFixed(2)}）、重开只复原本块不重载 ✓`)
}
{
  // ---- 第 46 层（黄金屋）、第 47 层（极脆层）：整图里直接开打（调试 startFloor = 不走过图，传送）
  Tower.startFloor(46)
  run(0.25)
  assert.equal(Tower.inTransit(), false, '直接开打不走过图')
  assert.equal(lastCratesCtx.extraSafes, 5)
  Contract.timeLeft = 0.05
  run(0.5)
  assert.equal(Tower.phase(), 'win', '黄金屋时间到算通关')
  Tower.startFloor(47)
  waitActive(47)
  run(2)
  for (const w of curWalls(47)) if (!w.protected) assert.equal(w.towerFragile, true, '第 47 块的墙极脆')
  for (const w of otherWalls(47)) assert.equal(w.towerFragile, false, '别的地块不极脆')
  console.log('  第 46 层（黄金屋）/ 第 47 层（极脆层）：整图里规则只作用在本块 ✓')
}
{
  // ---- 第 50 层（Boss·定向倒塌，第 54 块：倒进黄区 +40%）、第 58 层（定向爆破：免费炸药）
  Tower.startFloor(50)
  run(0.25)
  assert.equal(TowerTune.kind(50), 'boss')
  assert.equal(Contract.def.special, 'topple')
  assert.equal(srcOf(50), 54)
  assert.ok(view().hud.labels.some(l => l.id === 5 && l.text === '倒向区域'), '标「倒向区域」')
  const z = LEVEL_BY_NO[54].zones[0]
  g.onChunkImpact(2000 + z[1] + z[3] / 2, 0.5, z[2] + z[4] / 2, 400, 6)
  assert.equal(Contract.toppled, 'zone', '整块落进黄区')
  playPlot(54, '第 50 层')
  assert.equal(Tower.lastWinCardInfo().bonus, Math.max(1, Math.floor(bonusOf(50) * 1.4 + 0.5)), '倒进黄区：通关奖 ×1.4')
  Tower.startFloor(58)
  assert.equal(Contract.def.special, 'blast')
  assert.ok(g.blastAllowed(), '定向爆破层有爆破许可')
  assert.ok(towerToolbarIds(g.blastAllowed()).includes('dynamite'), '工具栏有炸药')
  const c0 = TowerSave.data.coins
  assert.equal(Flow.payCharges(6), '', '爬塔炸药不要钱')
  assert.equal(TowerSave.data.coins, c0)
  const [aff] = Tower.previewAffixes(58)
  assert.ok(!aff.some(a => a.id === 'heavy_load' || a.id === 'blast_proof'), '爆破层不抽承重加厚 / 防爆墙')
  console.log(`  第 50 层（Boss·定向倒塌）倒进黄区通关奖 ×1.4、第 58 层（定向爆破）炸药免费 ✓`)
}
console.log(`  （41–60 用时 ${((performance.now() - t0All) / 1000).toFixed(1)} 秒，同时可拆最多 ${maxActive} 格）`)
longTips.push(...g.hud.longTips)

// ================================================================ 61–80：整图（清河镇）
{
  // ---- 第 61 层：换区段 → 重装小镇整图
  const loads0 = g.towerWorldLoads
  Tower.startFloor(61)
  run(0.25)
  assert.equal(g.towerWorldLoads, loads0 + 1, '换区段（厂区 → 小镇）重装整图')
  assert.equal(levelSitePlotInfo(61).level.map, 'town')
  const sec = playPlot(61, '第 61 层')
  // ---- 第 62 层：过图走过去
  Tower.nextFloor()
  assert.ok(Tower.inTransit() && g.towerWorldLoads === loads0 + 1, '同区段不重载')
  const pi = levelSitePlotInfo(62)
  g.player.teleport(pi.center.x, pi.region[1] - 5, 0)
  run(0.25)
  assert.equal(Tower.inTransit(), false)
  const sec2 = playPlot(62, '第 62 层')
  assert.deepEqual(TowerSave.data.cleared.town, { lv61: true, lv62: true })
  console.log(`  第 61 层（小镇整图 ${district.slots().length} 栋）实打 ${sec.toFixed(1)} 秒、第 62 层走过去实打 ${sec2.toFixed(1)} 秒 ✓`)
}
{
  // ---- 第 70 层：Boss·分段起爆（seqDone ×1.4；再打一次没按顺序 ×0.7）
  Tower.startFloor(70)
  run(0.25)
  assert.equal(Contract.def.special, 'sequence')
  assert.equal(g.seqTargets.length, 3, '三栋按顺序起爆')
  const [aff] = Tower.previewAffixes(70)
  assert.ok(!aff.some(a => a.id === 'blast_proof'), '分段层不抽防爆墙')
  Contract.seqDone = true
  const sec = playPlot(78, '第 70 层')
  assert.equal(Tower.lastWinCardInfo().bonus, Math.max(1, Math.floor(bonusOf(70) * 1.4 + 0.5)), '按顺序起爆：×1.4')
  Tower.startFloor(70)
  run(0.25)
  assert.equal(Contract.seqDone, false)
  playPlot(78, '第 70 层（重打）')
  assert.equal(Tower.lastWinCardInfo().bonus, Math.max(1, Math.floor(bonusOf(70) * 0.7 + 0.5)), '没按顺序：×0.7')
  console.log(`  第 70 层（Boss·分段起爆）：按顺序 ×1.4、没按 ×0.7，实打 ${sec.toFixed(1)} 秒 ✓`)
}
{
  // ---- 第 77 层：夜间施工（夜班光照，离开恢复）
  assert.equal(g.world.night, false)
  Tower.startFloor(77)
  run(0.25)
  assert.equal(TowerTune.floorMeta(77).night, true)
  assert.equal(g.world.night, true, '夜间层切夜班光照')
  Tower.startFloor(78)
  run(0.25)
  assert.equal(g.world.night, false, '下一层恢复白天')
  Tower.startFloor(77)
  run(0.25)
  assert.equal(g.world.night, true)
  console.log('  第 77 层（夜间施工）：夜班光照、离开恢复 ✓')
}
console.log(`  （61–80 用时 ${((performance.now() - t0All) / 1000).toFixed(1)} 秒）`)
longTips.push(...g.hud.longTips)

// ================================================================ 词缀：互斥规则（21–80 全部层）+ 7 种效果
{
  const seen = {}
  let nAff = 0
  for (let n = 21; n <= 80; n++) {
    const meta = TowerTune.floorMeta(n)
    const [defs, sp] = Tower.previewAffixes(n)
    nAff += defs.length
    assert.ok(defs.length <= (meta.affixes || 0), `第 ${n} 层词缀数 ≤ ${meta.affixes}`)
    assert.equal(new Set(defs.map(a => a.id)).size, defs.length, `第 ${n} 层词缀不重复`)
    const rules = (meta.rules || []).join('|')
    const forbidHeavy = sp === 'topple' || sp === 'blast' || /倒塌|爆破/.test(rules)
    const forbidProof = sp === 'topple' || sp === 'sequence' || sp === 'blast' || /倒塌|爆破|分段|顺序/.test(rules)
    if (forbidHeavy) assert.ok(!defs.some(a => a.id === 'heavy_load'), `第 ${n} 层（${sp || rules}）不抽承重加厚`)
    if (forbidProof) assert.ok(!defs.some(a => a.id === 'blast_proof'), `第 ${n} 层（${sp || rules}）不抽防爆墙`)
    if (meta.kind === 'gold_rush' || meta.kind === 'fragile') assert.equal(defs.length, 0, `第 ${n} 层（${meta.kindLabel}）没有词缀`)
    for (const a of defs) if (!seen[a.id]) seen[a.id] = n
  }
  const ids = ['reinforced', 'heavy_load', 'rush_time', 'blast_proof', 'rickety', 'coin_floor', 'crate_floor', 'rush_start']
  for (const id of ids) assert.ok(seen[id], `21–80 层里抽得到「${id}」`)
  const checked = []
  for (const id of ids) {
    const n = seen[id]
    Tower.startFloor(n)
    run(0.25)
    assert.ok(Tower.hasAffix(id), `第 ${n} 层带「${id}」`)
    const src = srcOf(n)
    if (['reinforced', 'heavy_load', 'rickety', 'coin_floor'].includes(id)) waitActive(src)
    const ws = curWalls(src).filter(w => !w.protected)
    const fails = TowerSave.data.consecFails
    switch (id) {
      case 'reinforced':
        assert.ok(near(Tower.hpMul(n), TowerTune.hardness(n) * TowerTune.weakenMul(fails, n) * 1.5), '钢筋加固：耐久 ×1.5')
        for (const w of ws) assert.ok(near(w.towerHpMul, Tower.hpMul(n)))
        break
      case 'heavy_load': {
        // 同一格：带词缀比不带多 1 层承重
        const w = ws.reduce((a, b) => (b.ny * b.cell > a.ny * a.cell ? b : a))
        const ix = Math.floor(w.nx / 2), iz = Math.floor(w.nz / 2)
        const st1 = g.loadStoreys(w, ix, 1, iz)
        Tower.setCurrentAffixes(Tower.currentAffixes().filter(x => x !== 'heavy_load'))
        const st0 = g.loadStoreys(w, ix, 1, iz)
        Tower.setCurrentAffixes(TowerTune.floorAffixes(n, Contract.def.special))
        assert.ok(st1 > st0 && near(st1 - st0, 1) || (st0 === 0 && st1 > 0), `承重加厚：承重多 1 层（${st0} → ${st1}）`)
        break
      }
      case 'rush_time':
        assert.equal(Contract.def.time, Math.max(20, Math.floor(TowerTune.timeLimit(n, Tower.skillLevel('overtime')) * 0.75 + 0.5)) + TowerBuffs.timeAdd(), '限时抢工：工期 −25%')
        break
      case 'blast_proof':
        assert.equal(Tower.explosiveMul(), 0.6, '防爆墙：爆炸伤害 ×0.6')
        break
      case 'rickety':
        assert.equal(Tower.supportLossMul(), 1.8)
        for (const w of ws) assert.equal(w.towerSupportLossMul, 1.8, '危楼支撑：墙的支撑衰减 ×1.8')
        assert.ok(near(g.stunMul(), State.stunMul() * 1.5), '危楼：被砸晕 ×1.5')
        break
      case 'coin_floor':
        assert.ok(near(Tower.incomeMul(n), TowerTune.coinPerCellMul(n, Tower.skillLevel('fortune')) * 2 * TowerBuffs.coinMul()), '金币楼：碎渣 ×2')
        for (const w of ws) assert.ok(near(w.incomeMul, Tower.incomeMul(n)))
        break
      case 'crate_floor':
        assert.equal(lastCratesCtx.extraCrates, 3, '宝箱楼：多 3 个箱子')
        break
      case 'rush_start': {
        const b = Buffs.list().find(x => x.id === 'speed')
        assert.ok(b && b.remain > 29 && b.remain <= 30, '开局加速：送加速卡 30 秒')
        break
      }
    }
    checked.push(`${id}@${n}`)
    longTips.push(...g.hud.longTips)
  }
  console.log(`  词缀：21–80 层共抽 ${nAff} 条、互斥规则全对；效果逐个装层核对 ${checked.join('、')} ✓`)
}

// ================================================================ 局内提示 ≤10 字、同时可拆 ≤10 万
assert.ok(maxActive <= 100000, `同时可拆格子 ≤ 10 万（最多 ${maxActive}）`)
longTips.push(...g.hud.longTips)
assert.deepEqual([...new Set(longTips)], [], `局内提示都 ≤10 字：${[...new Set(longTips)].join(' / ')}`)

// ================================================================ 退塔：合同地块进度零污染
{
  assert.ok(Object.keys(TowerSave.data.cleared).length >= 2, '拆平只记在塔存档 cleared')
  Tower.exit()
  await settle()
  assert.equal(Tower.active(), false)
  assert.equal(g.world.night, false, '退塔恢复白天')
  assert.equal(g.beaconPos, null)
  assert.equal(g.world.scenes.has('level-plotfx'), false, '整图叠加层收掉了')
  assert.equal(district.towerMode || district.towerWholeWorld, false, 'District 回到普通模式')
  assert.equal(JSON.stringify(State.contracts), contractBase.contracts, '合同记录（地块进度）没变')
  assert.equal(JSON.stringify(State.stats), contractBase.stats, '合同统计没变')
  assert.equal(JSON.stringify(State.achieved), contractBase.achieved, '成就没变')
  assert.equal(JSON.stringify(Records.data.best), contractBase.best, '每单最佳成绩没变')
  assert.equal(JSON.stringify(Records.data.recent), contractBase.recent, '最近战绩没变')
  for (const no of [41, 42, 43, 61, 62]) assert.equal(isPlotCleared(no, State.contracts), false, `合同第 ${no} 单地块没被标拆平`)
  // 再接合同的大地块：普通模式、没有爬塔的东西
  State.unlockAll = true
  await g.requestStart('lv44')
  await settle()
  assert.equal(Contract.def.id, 'lv44')
  assert.ok(district.loaded() && !district.towerMode && !district.towerWholeWorld, '合同大地块：District 普通模式')
  assert.equal(g.world.scenes.has('level-plotfx'), false)
  assert.ok(g.grinder.siteCount() >= 1 && g.grinder.visible, '合同大地块：粉碎机在')
  console.log('  退塔：合同记录 / 统计 / 成就 / 成绩 / 地块拆平零污染，再接合同大地块是普通模式 ✓')
}
console.log(`game-tower-m3：爬塔 M3 区段与规则（21–80 层、整图同区段不重载、过图 / 直达下一栋、Boss 四规则、词缀、黄金屋 / 极脆层、三选一换一批、结构疲软、夜间层、零污染）全部通过（${((performance.now() - t0All) / 1000).toFixed(1)} 秒）`)
