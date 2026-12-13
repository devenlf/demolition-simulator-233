// 主循环整局（NullWorld）：爬塔全流程（TOWER-PLAN §8 M5 ①③；≈ 原版 2bf27d7 Dev/tower_fullrun_test.lua + tower_m5floors_test.lua 的 M5 那几段，按 233 的接法）：
//   · 新档从首页「无限爬塔」一路打到第 240 层（主线 1–120 + 无限 3 圈），每层都走真按钮（通关卡「去第 N 层」/ 三选一 / 巨锤引导 / 直达下一栋）；
//     第 2 层真拆（随机打点，主循环自己按 96% 判达标）量单帧耗时，其余层 ≈ 原版 D.TowerWin（直接 Tower.onReached，不塌楼、不出碎渣）；
//   · 金币独立核算：每层通关奖金按原版测试里的独立公式（常数取导出数据、公式不调 TowerTune）、第 2 层碎渣、切层结清在路上的碎块（Q3）、
//     整备升级扣款、Boss×2 看视频翻倍——塔钱包每层逐一对上；
//   · 整图：同区段同图换层不重载（过图 3 秒「直达下一栋」/ 走进本块结束过图）、换区段 / 换图重装（80→81、100→101、120→121、160→161、200→201 …），
//     cleared 键 park / reinforce_park / endless_<圈>_park 各管各的（81–120 不会把 41–80 拆平的地块当空地）；
//   · 耐久：第 81 / 121 / 161 / 201 层主楼一格实测血量 = 材质 × hpMul × 独立 H(N)（×1.5 加固词缀），去词缀后和第 81 层之比 2.5 / 6.25 / 15.625；
//     第 77 / 166 层连败 2 次实测血量打 88 折（结构疲软）；无限圈的黄金屋（124）45 秒 0 词缀、极脆层（127）0 词缀、精英（125）3 词缀；
//   · 失败卡：续时（无填充提示「暂时没有视频」不扣次数 → 重试成功）、狂暴助推（看完自动重开本层）、连败疲软；
//   · Boss：10 / 20 / 40 层解锁已移植的超级武器（第 10 层先关掉视频、没解锁、再看一次）；30 / 50–120 层「解锁<短名>」指向 M4 还没移植的武器：
//     拦下提示「暂未实装」、不拉视频、不解锁（PLAN §6）；Boss 送免费升级；第 90 层看视频 Boss 奖励×2、第 100 层无填充不扣次数；无限圈 Boss（130）没有解锁按钮；
//   · 三选一：跨段只带区段末 Boss 那一张、第 65 / 135 层换一批、满 4 槽选新卡要先选「槽位 1」替换；
//   · 存档：第 25 / 55 / 95 / 145 / 205 层通关卡「回首页」退塔 → 杀进程重开逐字段核对（层 / 最高层 / 金币 / 巨锤段 / 免费次数 / 武器等级 / 三选一 / cleared / adUsed）→ 首页进塔从整备开打；
//     第 57 层打到一半切后台（落盘）再关页面（Tower.onStop）→ 重开接着打第 57 层；无限第 3 圈（201）起只留当前圈和上一圈的 endless_* / adUsed；
//   · 成绩 / 称号：爬塔最高层逐层刷新；第 100 / 120 / 160 / 240 层通关解锁 T06 加固克星 / T07 塔顶之王 / T08 无尽拆迁 / T09 永不停工；成绩页「无限第 k 圈」；
//   · 埋点：8 个 tower_* 事件逐个核时机（开打 / 过图走到才开打 / 通关 / 失败 / 中途关页面 quit / 解锁 / 升级 / 续时 / 助推 / 换一批 / 选卡），字段只有扁平白名单、没有长串数字；
//   · 合同零污染：合同统计探针 55555 不变、退塔后没有合同中途存档；合同干到一半（资金 77777）进塔、打到一半关页面，重开「继续施工」资金还是 77777；
//   · 全程局内提示 ≤10 字。
// 原版截的是 TapTap 版的界面树（UI.FindWidgetAt 命中测试）；233 的界面按 TowerCards / 整备视图画，这里按同一份控件状态（visible / disabled / text）点按钮。
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'

const T = await loadGame(['assets/scripts/game/level-site', 'assets/scripts/game/tower/tower-hud', 'assets/scripts/game/tower/arsenal/index'])
const M = T.M
const { State, Contract, UiGlue, Resume, Records, Tower, TowerSave, TowerTune, TowerBuffs, TowerCards, Collapse, Flow, district, CFG, TOWER_SAVE_KEY } = M
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }
const t0All = performance.now()
const ulen = s => Array.from(String(s ?? '')).length

// ================================================================ 独立公式（照抄原版 2bf27d7 Dev/tower_fullrun_test.lua 第 125–180 行的 indep*；
// 常数取导出数据（出包前重导数值后跟着变），层型系数 1.18 / 1.35 / 0.25 是原版 TowerTune.lua Hardness 里写死的）
const TD = TowerTune.T
const FLOORS = TowerTune.FLOORS
const indepMeta = n => FLOORS[(n <= FLOORS.length ? Math.max(1, n) : 81 + ((n - 121) % 40)) - 1]
function indepTargetCells(n) {
  const m = indepMeta(n)
  const mc = Math.max(2000, m.mainCells || m.cells || 20000)
  const k = m.kind || 'normal'
  if (k === 'boss') {
    let t = mc * 0.85
    if (t > TD.BOSS_TARGET_CAP) t = TD.BOSS_TARGET_CAP + (t - TD.BOSS_TARGET_CAP) * TD.SOFT_TARGET_SLOPE
    return t
  }
  if (k === 'fragile') {
    let t = mc * 0.85
    if (t > TD.SOFT_TARGET_CAP) t = TD.SOFT_TARGET_CAP + (t - TD.SOFT_TARGET_CAP) * TD.FRAGILE_TARGET_SLOPE
    return t
  }
  let t = mc * 0.80
  if (t > TD.SOFT_TARGET_CAP) t = TD.SOFT_TARGET_CAP + (t - TD.SOFT_TARGET_CAP) * TD.SOFT_TARGET_SLOPE
  return t
}
function indepHardness(n) {
  const ne = n > 120 ? 81 + ((n - 121) % 40) : n
  const k = FLOORS[Math.max(1, ne) - 1].kind || 'normal'
  if (k === 'fragile') return 1.0
  let h = TD.HARD_GROWTH ** Math.max(0, ne - 1)
  for (const s of Object.keys(TD.REGION_BUMP).map(Number).sort((a, b) => a - b)) {
    if (ne >= s) h *= 1.0 + (TD.REGION_BUMP[s] - 1.0) * Math.min(1.0, (ne - s + 1) / TD.REGION_RAMP)
  }
  if (n > 120) h *= TD.INF_CYCLE_MUL ** (Math.floor((n - 121) / 40) + 1)
  if (k === 'elite') h *= 1.18
  else if (k === 'boss') h *= 1.35
  else if (k === 'gold_rush') h *= 0.25
  return h
}
function indepClearBonus(n, fortuneLv, special) {
  const k = indepMeta(n).kind || 'normal'
  const km = TD.CLEAR_KIND_MUL[k] ?? 1.0
  const raw = Math.max(1, Math.floor(indepTargetCells(n) * TD.CLEAR_BONUS * (TD.FLOOR_COIN ** Math.max(0, n - 1)) * km * (1.0 + 0.1 * (fortuneLv || 0)) + 0.5))
  if (special === 'topple' || special === 'sequence') return Math.max(1, Math.floor(raw * 0.7 + 0.5))
  return raw
}
// Boss 层解锁的武器（原版 2bf27d7 tower_fullrun_test.lua 第 182–195 行 EXP_BOSS_WEAPON；短名按子串核对。原版 e62d4ed 起第 90 / 110 层短名改成
// 「空袭标」「风刃枪」（2bf27d7 是「空袭信标」「龙卷风」），这里只核「空袭」「风」，出包前重导数值也照样过）
const EXP_BOSS_WEAPON = {
  10: ['ad_pulse', '脉冲钻'], 20: ['ad_rocket', '火箭筒'], 30: ['chain_hammer', '链锤'], 40: ['ad_plasma', '蓝焰炮'], 50: ['cluster_gun', '集束'],
  60: ['flail', '链枷'], 70: ['black_hole', '黑洞'], 80: ['railgun', '轨道炮'], 90: ['airstrike', '空袭'], 100: ['quake_piler', '打桩机'],
  110: ['tornado', '风'], 120: ['nuke', '核爆弹'],
}
// 已移植能解锁的：合同模式现成三把 + 已装进超武注册表的（M4a 五把；M4b 合进来后自动跟上）
const isPorted = id => ['ad_pulse', 'ad_rocket', 'ad_plasma'].includes(id) || M.arsenalPorted(id)
const EXP_UNLOCKED = Object.keys(EXP_BOSS_WEAPON).map(Number).sort((x, y) => x - y).map(f => EXP_BOSS_WEAPON[f][0]).filter(isPorted)

// ================================================================ 环境
let g, glue, cb
let worldLoadsBase = 0, districtLoads = 0
const longTips = []
const allEvents = []                // 每次杀进程重开 T.events 会清空：先攒下来（埋点核对用）
{
  const orig = district.load
  district.load = function (...a) { districtLoads++; return orig.apply(this, a) }
}
const worldLoads = () => worldLoadsBase + (g ? g.towerWorldLoads : 0)
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
async function boot(keepStore) {
  if (g) { worldLoadsBase += g.towerWorldLoads; longTips.push(...g.hud.longTips); allEvents.push(...T.events) }
  g = T.newGame(keepStore ? { keepStore: true } : {})
  await g.boot()
  glue = new UiGlue(g)
  cb = glue.callbacks()
}
/** 按 1/60 秒推进；返回最慢一帧（毫秒） */
function run(sec) {
  let worst = 0
  const n = Math.round(sec * 60)
  for (let i = 0; i < n; i++) {
    const t = performance.now()
    T.run(g, 1 / 60)
    worst = Math.max(worst, performance.now() - t)
  }
  return worst
}
const lastEv = name => { for (let i = T.events.length - 1; i >= 0; i--) if (T.events[i][0] === name) return T.events[i][1]; return null }
const evCount = name => T.events.filter(e => e[0] === name).length
const toasts = () => g.hud.log.map(x => x.text)
const cards = () => TowerCards.view()

/** 等第 f 层开打（主循环推进；巨锤引导卡点「看视频强化」）≈ 原版 waitFloorReady */
async function waitFloorReady(f, expStarter) {
  for (let i = 0; i < 600; i++) {
    if (cards().starterOpen) {
      assert.match(cards().starter.title.text, /破城巨锤 · \d\/3 段进阶/)
      cb.onTowerCard('starterWatch')
      await settle()
      if (expStarter) assert.equal(Tower.starterStage(), expStarter, `巨锤引导看完进阶到 ${expStarter} 段`)
    }
    if (Tower.active() && Tower.phase() === 'play' && Tower.hasFloorLoaded() && !g.tower.loading() && Contract.def && Contract.def.towerFloor === f &&
      Tower.displayFloor() === f) return
    run(1 / 60)
    if (i % 30 === 29) await settle()
  }
  assert.fail(`第 ${f} 层加载超时（phase ${Tower.phase()}、显示第 ${Tower.displayFloor()} 层、遮罩 ${g.tower.loadingText}）`)
}

/** 本层能拆的主楼（不是保留楼）：大地块 / 整图按块，街边是主楼 */
function activeMainWall(f) {
  const meta = TowerTune.floorMeta(f)
  if (meta.map === 'street') return g.site.main
  const s = district.plotSlots(meta.srcNo).find(s => s.wall && !s.wall.protected && s.def.main)
  return s ? s.wall : null
}
function waitMainWall(f) {
  let t = 0
  while (!activeMainWall(f) && t < 15) { run(0.25); t += 0.25 }
  if (!activeMainWall(f)) {
    // 出生点离主楼远（大地块）：走到最大那栋主楼跟前
    const meta = TowerTune.floorMeta(f)
    const s = district.plotSlots(meta.srcNo).find(s => s.def.main && !s.def.keep)
    if (s) { g.player.teleport((s.x0 + s.x1) / 2, s.z0 - 3, 0); t = 0; while (!activeMainWall(f) && t < 15) { run(0.25); t += 0.25 } }
  }
  const w = activeMainWall(f)
  assert.ok(w, `第 ${f} 层主楼激活`)
  return w
}
/** 一格没伤过的格子：[血量, 材质血量 × hpMul]（≈ 原版 sampleIntactCellHp） */
function sampleIntactCellHp(w) {
  for (let i = 0; i < w.hp.length; i++) {
    if (w.hp[i] > 0) {
      const b = w.cellb[i]
      const m = (b >= 4 && w.pal[b >> 2]) || w.material
      const def = CFG.Materials[m] || CFG.Materials.brick
      return [w.hp[i], def.hp * w.hpMul]
    }
  }
  return [null, null]
}
/** 出生点：离所有没拆空的楼 ≥4 米、朝本层最大的主楼（点积 > 0.7）≈ 原版 tower_m5floors_test assertSafeEntry */
function assertSafeEntry(f, tag) {
  let md = 1e9
  for (const s of district.slots()) {
    if (s.emptyDone || (s.wall && s.wall.solid <= 0)) continue
    const dx = Math.max(s.x0 - g.player.x, 0, g.player.x - s.x1), dz = Math.max(s.z0 - g.player.z, 0, g.player.z - s.z1)
    md = Math.min(md, Math.hypot(dx, dz))
  }
  assert.ok(md >= 4.0, `${tag}：出生离楼 ≥4 米（${md.toFixed(2)}）`)
  let best = null, bs = -1
  for (const s of district.plotSlots(TowerTune.floorMeta(f).srcNo)) {
    if (!s.def.main || s.def.keep || s.emptyDone) continue
    const sc = (s.y1 - s.y0) * 100 + (s.x1 - s.x0) * (s.z1 - s.z0)
    if (sc > bs) { bs = sc; best = s }
  }
  if (best) {
    const dx = (best.x0 + best.x1) / 2 - g.player.x, dz = (best.z0 + best.z1) / 2 - g.player.z, dl = Math.hypot(dx, dz)
    const r = g.player.yaw * Math.PI / 180
    const dot = (dx / dl) * Math.sin(r) + (dz / dl) * Math.cos(r)
    assert.ok(dot > 0.7, `${tag}：出生朝向本层主楼（点积 ${dot.toFixed(3)}）`)
  }
}
const hasAffix = (f, id) => Tower.currentAffixes(f, TowerTune.floorMeta(f)).includes(id)

/** 存档快照（≈ 原版 snapshotTowerData） */
function snap() {
  const d = TowerSave.data
  const weapons = {}
  for (const [k, v] of Object.entries(d.weapons || {})) if (v && v.owned) weapons[k] = Math.max(1, v.lv || 1)
  const bp = TowerSave.buffPicks()
  return {
    floor: d.floor, best: d.best, coins: d.coins, starter: d.starter, freeUps: d.freeUps ?? 0, statsEarned: State.stats.earned,
    weapons, buffSeg: bp.segment, buffList: (bp.list || []).map(x => ({ id: x.id, lv: x.lv || 1 })),
    cleared: JSON.parse(JSON.stringify(d.cleared || {})), adUsed: JSON.parse(JSON.stringify(d.adUsed || {})),
    recordsBest: Records.towerBest(), titles: Object.keys(Records.data.titles).filter(id => id.startsWith('T')).sort(),
  }
}
/** 杀进程重开（单例回到刚启动、从存储重读）后逐字段核对（≈ 原版 verifyColdStartFromDisk） */
async function killAndVerify(exp, tag, contractCheck) {
  await boot(true)
  assert.equal(Tower.active(), false, `${tag}：重开时不在塔里`)
  const got = snap()
  for (const k of ['floor', 'best', 'coins', 'starter', 'freeUps', 'statsEarned', 'buffSeg', 'recordsBest']) assert.equal(got[k], exp[k], `${tag}：${k} 从存储恢复`)
  assert.deepEqual(got.weapons, exp.weapons, `${tag}：武器 / 等级逐把恢复`)
  assert.deepEqual(got.buffList, exp.buffList, `${tag}：三选一逐槽恢复`)
  assert.deepEqual(got.cleared, exp.cleared, `${tag}：cleared 恢复`)
  assert.deepEqual(got.adUsed, exp.adUsed, `${tag}：adUsed 恢复`)
  assert.deepEqual(got.titles, exp.titles, `${tag}：爬塔称号恢复`)
  assert.equal(JSON.parse(T.store.get(TOWER_SAVE_KEY)).coins, exp.coins, `${tag}：存储里的塔钱包`)
  if (contractCheck) {
    const [rd] = Resume.read()
    assert.ok(rd && rd.contract === contractCheck.id && rd.run && rd.run.coins === contractCheck.coins, `${tag}：合同中途存档 ${contractCheck.id} / ${contractCheck.coins}`)
  }
}
/** 首页「无限爬塔」→ 整备 →「开始第 N 层」 */
async function enterFromHome(f) {
  assert.ok(g.popups.isOpen('home'), '在首页')
  cb.onHomeTower()
  assert.equal(g.tower.prepOpen, true, '不是第一次进塔：先到整备')
  assert.equal(view().towerPrep.startText, `开始第 ${f} 层`)
  cb.onTowerPrepAction('start')
  await waitFloorReady(f)
}
/** 三选一：挑一张（默认第 1 张），核对卡面标题 / 标签 ≤10 字；满槽且是新卡时选「槽位 1」替换。返回选中的 id */
function pickBuff(tag, idx = 0) {
  assert.ok(cards().buffOpen, `${tag}：弹出三选一`)
  const bv = cards().buff
  for (let i = 0; i < 3; i++) {
    const c = bv.cards[i]
    assert.ok(c.card.visible && c.id, `${tag}：第 ${i + 1} 张卡`)
    assert.ok(ulen(c.title.text) <= 10 && ulen(c.tag.text) <= 10, `${tag}：卡面标题 / 标签 ≤10 字：${c.title.text} / ${c.tag.text}`)
  }
  const id = bv.cards[idx].id
  cb.onTowerCard('buffCard', idx)
  if (cards().buffOpen && cards().buff.replaceBox.visible) cb.onTowerCard('buffReplace', 1)
  return id
}

// ================================================================ 1. 新档：合同统计探针 + 首页
await boot(false)
State.stats.earned = 55555
State.dirty = true
State.save()
const contractBase = { contracts: JSON.stringify(State.contracts), achieved: JSON.stringify(State.achieved), best: JSON.stringify(Records.data.best) }
assert.equal(view().home.tower.sub, '从第 1 层开拆')
cb.onHomeTower()
assert.ok(Tower.active() && Tower.phase() === 'play', '第一次进塔直接开打第 1 层')
assert.equal(g.tower.prepOpen, false, '第一次进塔不弹整备')

// ================================================================ 2. 第 1–240 层
let expCoins = 0
const segPicks = {}                 // 区段 → { 增益 id: 选了几次 }（不含区段末 Boss 带进下一段那张）
let carryPick = null                // 上一段末 Boss（20 / 40 …）选的卡（带进下一段）
let segWorldLoads = 0, segDistLoads = 0
let prevWholeKind = null, prevWholeSeg = null
let realTransit = 0, walkTransit = 0, failTested = 0, f2MaxMs = 0, killDone = false
let normBase81 = null
const bossUnlocked = [], bossBlocked = []
const titleAt = {}
const t0Floors = performance.now()
const LAST = 240
for (let f = 1; f <= LAST; f++) {
  const expStarter = f === 4 ? 2 : f === 8 ? 3 : null
  await waitFloorReady(f, expStarter)
  if (expStarter) assert.equal(Tower.starterStage(), expStarter)
  const meta = TowerTune.floorMeta(f)
  const isWhole = meta.map === 'park' || meta.map === 'town'
  const seg = TowerSave.segmentOf(f)
  const isSegStart = f > 40 && (f - 1) % 20 === 0

  // ---- 整图：换区段 / 换图重装；同区段同图换层不重载
  if (!isWhole) {
    prevWholeKind = prevWholeSeg = null
  } else if (isSegStart || prevWholeKind !== meta.map || prevWholeSeg !== seg) {
    assert.equal(worldLoads(), segWorldLoads + 1, `第 ${f} 层换图 / 换区段重装整图（${meta.map}）`)
    assert.ok(districtLoads >= segDistLoads + 1)
    segWorldLoads = worldLoads(); segDistLoads = districtLoads
    prevWholeKind = meta.map; prevWholeSeg = seg
    // 刚装好的整图：这个 cleared 键下拆平过的地块不进 District；别的键（41–80 / 上一圈拆平的）照样有楼
    const key = Tower.clearedKey(f, meta.map)
    for (const no of Object.keys(TowerSave.clearedMap(key))) assert.equal(district.hasPlotSlots(Number(no)), false, `第 ${f} 层：${key} 拆平过的第 ${no} 块不进整图`)
    if (f === 81 || f === 121) {
      const prevKey = f === 81 ? 'park' : 'reinforce_park'
      assert.ok(TowerSave.isCleared(prevKey, 41) && district.hasPlotSlots(41), `第 ${f} 层：${prevKey} 拆平过的第 41 块在 ${key} 里照样有楼`)
    }
    if (isSegStart) {
      waitMainWall(f)
      assert.ok(district.activeCells() <= district.budget, `第 ${f} 层可拆格不超预算`)
    }
  } else {
    assert.equal(worldLoads(), segWorldLoads, `第 ${f} 层同区段同图（${meta.map}）换层不重载`)
    assert.equal(districtLoads, segDistLoads)
  }
  if (isWhole) {
    assert.equal(Tower.clearedKey(f, meta.map), f <= 80 ? meta.map : f <= 120 ? 'reinforce_' + meta.map : `endless_${Math.floor((f - 121) / 40) + 1}_${meta.map}`, `第 ${f} 层 cleared 键`)
  }

  // ---- 过图：走路不计时；第 42 / 62 / 82 / 122 / 162 / 202 层等满 3 秒点「直达下一栋」，其余一半直达、一半走进本块
  if (isWhole && Tower.inTransit()) {
    const starts0 = evCount('tower_floor_start')
    const tl0 = Contract.timeLeft
    if ([42, 62, 82, 122, 162, 202].includes(f)) {
      assert.equal(g.tower.nextVisible, false, `第 ${f} 层过图 0 秒不出「直达下一栋」`)
      let t = 0
      while (!g.tower.nextVisible && t < 4) { run(0.25); t += 0.25 }
      assert.ok(g.tower.nextVisible && t >= 3, `第 ${f} 层过图 3 秒出「直达下一栋」（${t} 秒）`)
      assert.equal(Contract.timeLeft, tl0, '过图不计时')
      cb.onTowerNext()
      realTransit++
    } else if (f % 2 === 0) {
      run(3.1)
      cb.onTowerNext()
    } else {
      const c = M.levelSitePlotInfo(meta.srcNo).center
      g.player.teleport(c.x, c.z, 0)
      run(0.25)
      walkTransit++
    }
    assert.ok(!Tower.inTransit() && !g.tower.nextVisible, `第 ${f} 层结束过图`)
    assert.equal(evCount('tower_floor_start'), starts0 + 1, `第 ${f} 层走到了才发 tower_floor_start`)
  }
  assert.equal(lastEv('tower_floor_start').floor, f, `第 ${f} 层 tower_floor_start`)
  if (f === 81 || f === 82 || f === 121) assertSafeEntry(f, `第 ${f} 层`)
  // 第 90 层 Boss（定向爆破）：工具栏有炸药、没有未定义的格子（≈ 原版 S6）
  if (f === 90) {
    const tools = view().hud.tools
    assert.ok(tools.some(t => t.id === 'dynamite') && tools.every(t => M.State.toolDef(t.id)), `第 90 层工具栏：${tools.map(t => t.id)}`)
  }

  // ---- 三选一跨段：区段首层只留上一段末 Boss 带进来的那一张（Lv.1）
  if (f > 20 && (f - 1) % 20 === 0) {
    assert.equal(TowerBuffs.segment(), seg, `第 ${f} 层区段号 ${seg}`)
    const list = TowerBuffs.list()
    assert.ok(list.length <= 1, `第 ${f} 层换段后最多带 1 张`)
    if (carryPick) assert.deepEqual(list.map(x => [x.id, x.lv]), [[carryPick, 1]], `第 ${f} 层只带上一段末 Boss 选的卡`)
    else assert.equal(list.length, 0, `第 ${f} 层上一段末 Boss 跳过：一张不带`)
    for (const pid of Object.keys(segPicks[seg - 1] || {})) if (pid !== carryPick) assert.equal(TowerBuffs.level(pid), 0, `第 ${f} 层清掉上一段的 ${pid}`)
    carryPick = null
  }

  // ---- 顶栏小字 ≤10 字；第 121 层顶栏写「第121层」（原版不写圈数）
  const [sp] = Tower.hudSpecialText()
  if (sp) assert.ok(ulen(sp) <= 10, `第 ${f} 层顶栏小字 ≤10 字：${sp}`)
  const line = view().hud.tower.bar.line
  assert.ok(line.startsWith(`第${f}层 · `) && line.endsWith('/100%'), `第 ${f} 层顶栏：${line}`)

  // ---- 耐久实测：第 81 / 121 / 161 / 201 层主楼一格的血量 = 材质 × hpMul × 独立 H(N)（加固词缀 ×1.5）
  if ([81, 121, 161, 201].includes(f)) {
    const w = waitMainWall(f)
    const [hp, matHp] = sampleIntactCellHp(w)
    const rein = hasAffix(f, 'reinforced')
    const expH = indepHardness(f) * (rein ? 1.5 : 1.0)
    assert.ok(Math.abs(hp - matHp * expH) / (matHp * expH) < 1e-6, `第 ${f} 层实测格子血量对上独立公式（${hp} vs ${matHp * expH}）`)
    const norm = hp / matHp / (rein ? 1.5 : 1.0)
    if (f === 81) normBase81 = norm
    else {
      const want = TD.INF_CYCLE_MUL ** ((f - 81) / 40)
      assert.ok(Math.abs(norm / normBase81 - want) < 1e-6, `第 ${f} / 81 层去词缀血量比 ${want}（实测 ${(norm / normBase81).toFixed(4)}）`)
    }
  }
  // ---- 无限圈的特殊层：黄金屋 45 秒 0 词缀、极脆层 0 词缀、精英 3 词缀
  if (f === 124) {
    assert.equal(TowerTune.kind(124), 'gold_rush')
    assert.equal(Tower.currentAffixes(124).length, 0)
    assert.equal(TowerTune.timeLimit(124, 0), TD.GOLD_RUSH_TIME, '无限黄金屋 45 秒')
    assert.equal(Contract.def.time, TowerTune.timeLimit(124, Tower.skillLevel('overtime')) + TowerBuffs.timeAdd())
  }
  if (f === 127) {
    assert.equal(TowerTune.kind(127), 'fragile')
    assert.equal(Tower.currentAffixes(127).length, 0)
    assert.ok(waitMainWall(127).towerFragile, '无限极脆层墙 1 血')
  }
  if (f === 125) assert.equal(Tower.currentAffixes(125).length, 3, '无限精英层固定 3 词缀')
  if (f === 161 || f === 201) {
    // 无限圈存档只留当前圈和上一圈（≈ 原版 TowerSave.PruneEndless：进层 / 读档 / 通关推进下一层时清）
    const keys = Object.keys(TowerSave.data.cleared), cyc = (f - 121) / 40 + 1
    assert.ok(keys.includes(`endless_${cyc - 1}_park`) && keys.includes(`endless_${cyc - 1}_town`), `第 ${f} 层（第 ${cyc} 圈）留着上一圈：${keys}`)
    if (cyc >= 3) assert.ok(!keys.some(k => k.startsWith(`endless_${cyc - 2}_`)), `第 ${f} 层清掉第 ${cyc - 2} 圈：${keys}`)
    if (f === 201) assert.ok(!TowerSave.adUsed(130, 'double') && TowerSave.adUsed(170, 'double'), '第 201 层：第 1 圈 adUsed 清掉、第 2 圈留着')
  }
  if (f === 117 || f === 157) assert.equal(g.world.night, true, `第 ${f} 层夜间施工`)
  if (f === 118 || f === 158) assert.equal(g.world.night, false, `第 ${f} 层恢复白天`)

  // ---- 第 57 层：打到一半切后台（落盘）再关页面（Tower.onStop）→ 杀进程重开 → 接着打第 57 层
  if (f === 57 && !killDone) {
    killDone = true
    g.onHide()
    assert.equal(JSON.parse(T.store.get(TOWER_SAVE_KEY)).floor, 57, '切后台落盘')
    const exp = snap()
    const ends0 = evCount('tower_floor_end')
    g.onHide(true)
    assert.equal(Tower.active(), false, '关页面：Tower.onStop')
    assert.equal(evCount('tower_floor_end'), ends0 + 1)
    assert.deepEqual([lastEv('tower_floor_end').floor, lastEv('tower_floor_end').result], [57, 'quit'], '中途关页面 tower_floor_end quit')
    await killAndVerify(exp, '第 57 层关页面')
    await enterFromHome(57)
    segWorldLoads = worldLoads(); segDistLoads = districtLoads
    prevWholeKind = meta.map; prevWholeSeg = seg
  }

  // ---- 失败卡：第 6 层续时（无填充 → 重试）、第 48 层狂暴助推、第 77 / 166 层连败疲软
  if (f === 6) {
    Contract.timeLeft = 0.01
    run(0.1)
    assert.ok(cards().failOpen && cards().fail.reviveBtn.visible, '第 6 层超时弹失败卡、能续时')
    const used0 = TowerSave.adUsed(6, 'revive')
    T.setAd('none')
    cb.onTowerCard('failRevive')
    await settle()
    T.setAd('ok')
    assert.equal(cards().fail.adHint.text, '暂时没有视频', '无填充：卡内提示「暂时没有视频」')
    assert.ok(ulen(cards().fail.adHint.text) <= 10)
    assert.equal(Tower.phase(), 'fail')
    assert.equal(TowerSave.adUsed(6, 'revive'), used0, '无填充不扣次数')
    cb.onTowerCard('failRevive')
    await settle()
    assert.ok(!cards().failOpen && Tower.phase() === 'play', '重试看完续时 30 秒')
    assert.equal(lastEv('tower_revive').floor, 6, 'tower_revive')
    failTested++
  } else if (f === 48) {
    Contract.timeLeft = 0.01
    run(0.1)
    assert.ok(cards().failOpen && cards().fail.odBox.visible && cards().fail.frenzyBtn.visible, '第 48 层失败卡有战前助推')
    cb.onTowerCard('failFrenzy')
    await settle()
    assert.deepEqual([lastEv('tower_floor_end').floor, lastEv('tower_floor_end').result], [48, 'lose'], '看完助推先结算 lose')
    assert.deepEqual([lastEv('tower_overdrive').floor, lastEv('tower_overdrive').choice], [48, 'frenzy'], 'tower_overdrive')
    await waitFloorReady(48)
    assert.ok(Tower.isFrenzyActive(), '狂暴生效')
    failTested++
  } else if (f === 77 || f === 166) {
    for (let k = 0; k < 2; k++) {
      Contract.timeLeft = 0.01
      run(0.1)
      assert.ok(cards().failOpen, `第 ${f} 层第 ${k + 1} 次超时`)
      cb.onTowerCard('failRetry')
      assert.deepEqual([lastEv('tower_floor_end').floor, lastEv('tower_floor_end').result], [f, 'lose'])
      await waitFloorReady(f)
    }
    assert.ok(Tower.consecFails() >= 2, `第 ${f} 层连败 2 次`)
    const w = waitMainWall(f)
    const [hp, matHp] = sampleIntactCellHp(w)
    const full = matHp * indepHardness(f) * (hasAffix(f, 'reinforced') ? 1.5 : 1.0)
    assert.ok(Math.abs(hp / full - (1 - TD.WEAKEN_PER_STEP)) < 1e-6, `第 ${f} 层连败 2 次实测血量打 ${1 - TD.WEAKEN_PER_STEP} 折（${(hp / full).toFixed(4)}）`)
    failTested++
  }

  // ---- 通关：第 2 层真拆（量单帧），其余 ≈ 原版 D.TowerWin
  const coinsBefore = TowerSave.data.coins
  const freeBefore = TowerSave.data.freeUps ?? 0
  const special = Contract.def.special ?? null
  const expClear = indepClearBonus(f, Tower.skillLevel('fortune'), special)
  const ends0 = evCount('tower_floor_end')
  if (f === 2) {
    const w = g.site.main
    const [x0, y0, z0, x1, y1, z1] = w.bounds()
    const rnd = lcg(11)
    for (let step = 0; step < 900 && Tower.phase() === 'play'; step++) {
      const t = performance.now()
      for (let k = 0; k < 3; k++) {
        const r = w.applyDamage(x0 + (x1 - x0) * rnd(), y0 + (y1 - y0) * rnd(), z0 + (z1 - z0) * rnd(), 1.2, 9999, 9, null, null, null, null)
        if (r.destroyed.length > 0) {
          g.scatter(w, r.destroyed, 0, 0.5, -1, 0.6, 1.0)
          Flow.noteCells(r.destroyed.length * w.vol)
          g.settleStructure(w)
        }
      }
      T.run(g, 1 / 60)
      f2MaxMs = Math.max(f2MaxMs, performance.now() - t)
    }
    assert.equal(Tower.phase(), 'win', '第 2 层真拆：主循环自己判达标、塌光、弹通关卡')
    assert.ok(f2MaxMs <= 50, `第 2 层真拆单帧 ≤50 ms（${f2MaxMs.toFixed(1)} ms）`)
    const debris = TowerSave.data.coins - coinsBefore - expClear
    assert.ok(debris > 0, `第 2 层碎渣折现 ${debris}`)
    expCoins += debris + expClear
  } else {
    Tower.onReached()
    expCoins += expClear
  }
  assert.ok(cards().winOpen, `第 ${f} 层通关卡`)
  assert.equal(cards().win.headline.text, `第 ${f} 层 通关！`)
  assert.equal(TowerSave.data.coins, expCoins, `第 ${f} 层塔钱包独立核算（${expCoins}）`)
  assert.equal(evCount('tower_floor_end'), ends0 + 1)
  assert.deepEqual([lastEv('tower_floor_end').floor, lastEv('tower_floor_end').result, lastEv('tower_floor_end').revived], [f, 'win', f === 6], `第 ${f} 层 tower_floor_end win`)
  assert.equal(TowerSave.data.best, f)
  assert.equal(Records.towerBest(), f, `第 ${f} 层成绩：爬塔最高层`)
  if (meta.map === 'park' || meta.map === 'town') assert.ok(TowerSave.isCleared(Tower.clearedKey(f, meta.map), meta.srcNo), `第 ${f} 层拆平记进 ${Tower.clearedKey(f, meta.map)}`)
  for (const [id, fl] of [['T06', 100], ['T07', 120], ['T08', 160], ['T09', 240]]) {
    const has = !!Records.data.titles[id]
    if (has && !titleAt[id]) titleAt[id] = f
    assert.equal(has, f >= fl, `第 ${f} 层：称号 ${id}（第 ${fl} 层）`)
  }
  const coinsBeforeExit = TowerSave.data.coins
  const pendingQ3 = f === 2 ? Collapse.flushPendingCoins() : 0

  // ---- 第 1 层：看视频保留巨锤（1/3）
  if (f === 1) {
    assert.ok(cards().win.starterBtn.visible)
    cb.onTowerCard('winStarter')
    await settle()
    assert.equal(Tower.starterStage(), 1)
    assert.equal(cards().win.starterBtn.visible, false, '保留后按钮不出')
    assert.deepEqual([lastEv('tower_weapon_unlock').weapon, lastEv('tower_weapon_unlock').via, lastEv('tower_weapon_unlock').stage], ['tower_hammer', 'ad', 1])
  }
  // ---- 第 12 层：免费升级无填充（不扣）→ 重试成功 → 领完按钮变灰、再点不加
  if (f === 12) {
    const daily0 = Tower.dailyFreeUpInfo()[0], fu0 = TowerSave.data.freeUps ?? 0
    T.setAd('none')
    cb.onTowerCard('winFreeUp')
    await settle()
    T.setAd('ok')
    assert.equal(cards().win.adHint.text, '暂时没有视频')
    assert.deepEqual([TowerSave.data.freeUps ?? 0, Tower.dailyFreeUpInfo()[0]], [fu0, daily0], '无填充不扣次数')
    cb.onTowerCard('winFreeUp')
    await settle()
    assert.deepEqual([TowerSave.data.freeUps, Tower.dailyFreeUpInfo()[0]], [fu0 + 1, daily0 + 1], '重试领到免费升级')
    assert.ok(cards().win.freeUpBtn.disabled, '领完变灰')
    cb.onTowerCard('winFreeUp')
    await settle()
    assert.equal(TowerSave.data.freeUps, fu0 + 1, '变灰后再点不重复加')
  }
  // ---- 第 120 层：「已开启无限加固！」「去第 121 层」
  if (f === 120) {
    assert.ok(cards().win.note.visible && cards().win.note.text === '已开启无限加固！' && ulen(cards().win.note.text) <= 10)
    assert.equal(cards().win.nextBtn.text, '去第 121 层')
  } else {
    assert.equal(cards().win.nextBtn.text, `去第 ${f + 1} 层`)
  }
  // ---- Boss：送免费升级；解锁武器（已移植的看视频解锁；还没移植的拦下「暂未实装」）；×2
  if (TowerTune.kind(f) === 'boss') {
    assert.equal(TowerSave.data.freeUps, Math.min(TD.FREE_UP_MAX_STOCK, freeBefore + 1), `第 ${f} 层 Boss 送免费升级`)
    assert.equal(cards().win.bossFreeBadge.visible, freeBefore < TD.FREE_UP_MAX_STOCK, '「Boss 通关赠送：免费升级 +1」（库存满了不送、不出）')
    const ew = EXP_BOSS_WEAPON[f]
    const bw = Tower.lastWinCardInfo().bossWeapon
    if (ew) {
      assert.ok(bw && bw.id === ew[0], `第 ${f} 层 Boss 解锁 ${ew[0]}（${bw && bw.id}）`)
      assert.ok(cards().win.weaponBtn.visible && cards().win.weaponBtn.text.includes(ew[1]), `第 ${f} 层按钮「${cards().win.weaponBtn.text}」`)
      if (isPorted(ew[0])) {
        if (f === 10) {
          T.setAd('fail')
          cb.onTowerCard('winWeapon')
          await settle()
          T.setAd('ok')
          assert.equal(cards().win.adHint.text, '没看完，没扣次数')
          assert.equal(TowerSave.hasWeapon(ew[0]), false, '关掉视频没解锁')
        }
        cb.onTowerCard('winWeapon')
        await settle()
        assert.ok(TowerSave.hasWeapon(ew[0]) && !cards().win.weaponBtn.visible, `第 ${f} 层解锁 ${ew[0]}`)
        assert.equal(State.owned[ew[0]], true)
        assert.deepEqual([lastEv('tower_weapon_unlock').weapon, lastEv('tower_weapon_unlock').via], [ew[0], 'ad'])
        bossUnlocked.push(ew[0])
      } else {
        const nLog = g.hud.log.length, unlocks0 = evCount('tower_weapon_unlock'), ads0 = evCount('ad_result')
        cb.onTowerCard('winWeapon')
        await settle()
        assert.ok(g.hud.log.slice(nLog).some(x => x.text === '暂未实装'), `第 ${f} 层 M4 武器：提示「暂未实装」`)
        assert.equal(TowerSave.hasWeapon(ew[0]), false)
        assert.equal(evCount('tower_weapon_unlock'), unlocks0)
        assert.equal(evCount('ad_result'), ads0, '不拉视频')
        bossBlocked.push(`${f}:${ew[0]}`)
      }
    } else {
      assert.equal(bw, null, `第 ${f} 层（无限圈）没有新武器`)
      assert.equal(cards().win.weaponBtn.visible, false)
    }
    assert.ok(cards().win.doubleBtn.visible, `第 ${f} 层 Boss奖励×2`)
    if (f === 90 || f === 130 || f === 170) {
      const gain = Tower.lastWinCardInfo().totalGain
      cb.onTowerCard('winDouble')
      await settle()
      expCoins += Math.max(1, gain)
      assert.equal(TowerSave.data.coins, expCoins, `第 ${f} 层 Boss 奖励×2`)
      assert.ok(TowerSave.adUsed(f, 'double') && !cards().win.doubleBtn.visible)
      assert.equal(cards().win.adHint.text, '奖励已翻倍！')
    } else if (f === 100) {
      T.setAd('none')
      cb.onTowerCard('winDouble')
      await settle()
      T.setAd('ok')
      assert.equal(TowerSave.data.coins, expCoins, '无填充不加钱')
      assert.ok(!TowerSave.adUsed(100, 'double') && cards().win.doubleBtn.visible, '无填充不扣次数')
    }
  }
  // ---- 第 30 层：通关卡进整备，免费次数升大锤、花金币再升一级，关整备回通关卡
  if (f === 30) {
    cb.onTowerCard('winPrep')
    assert.ok(g.tower.prepOpen)
    const row = () => view().towerPrep.weapons.find(r => r.id === 'sledge')
    assert.ok(row().free.visible, '有免费升')
    const lv0 = TowerSave.weaponLevel('sledge'), fu0 = TowerSave.data.freeUps
    cb.onTowerPrepAction('free', 'sledge')
    assert.deepEqual([TowerSave.weaponLevel('sledge'), TowerSave.data.freeUps], [lv0 + 1, fu0 - 1], '免费次数升级')
    assert.deepEqual([lastEv('tower_upgrade').item_id, lastEv('tower_upgrade').free], ['sledge', true])
    const cost = TowerTune.weaponUpCost('sledge', lv0 + 1)
    cb.onTowerPrepAction('up', 'sledge')
    expCoins -= cost
    assert.deepEqual([TowerSave.weaponLevel('sledge'), TowerSave.data.coins], [lv0 + 2, expCoins], `花 ${cost} 金币升级`)
    assert.deepEqual([lastEv('tower_upgrade').item_id, lastEv('tower_upgrade').free, lastEv('tower_upgrade').cost], ['sledge', false, cost])
    cb.onTowerPrepAction('close')
    assert.ok(!g.tower.prepOpen && cards().winOpen, '关整备回通关卡')
  }

  // ---- 三选一 + 存档重开点
  const reload = [25, 55, 95, 145, 205].includes(f)
  if (f === 65 || f === 135) {
    cb.onTowerCard('winBuff')
    const ids0 = cards().buff.cards.map(c => c.id)
    cb.onTowerCard('buffReroll')
    await settle()
    assert.equal(cards().buff.statusLabel.text, '已换一批增益！')
    assert.ok(cards().buff.cards.every(c => !ids0.includes(c.id)), '换来的都是新卡')
    assert.equal(lastEv('tower_reroll').floor, f, 'tower_reroll')
    const pid = pickBuff(`第 ${f} 层`)
    assert.deepEqual([lastEv('tower_buff_pick').buff_id, lastEv('tower_buff_pick').rerolled], [pid, true])
    ;(segPicks[seg] ||= {})[pid] = 1
    assert.ok(cards().winOpen && cards().win.buffBtn.disabled, '选完回通关卡、按钮变灰')
    cb.onTowerCard('winBuff')
    assert.equal(cards().buffOpen, false, '变灰后点不开')
  } else if (reload && Tower.buffOffer()) {
    cb.onTowerCard('winBuff')
    const pid = pickBuff(`第 ${f} 层`)
    ;(segPicks[seg] ||= {})[pid] = 1
    assert.ok(cards().winOpen)
  }

  if (reload) {
    const exp = snap()
    cb.onTowerCard('winHome')
    await settle()
    assert.ok(!Tower.active() && g.popups.isOpen('home'), `第 ${f} 层退塔回首页`)
    assert.equal(State.stats.earned, 55555, '合同统计零污染')
    assert.equal(Resume.read()[0], null, '没有合同中途存档')
    await killAndVerify(exp, `第 ${f} 层退塔重开`)
    assert.equal(view().home.tower.sub, `第 ${f + 1} 层 · 最高 ${f} 层`)
    await enterFromHome(f + 1)
    // 进来的这一层照常从循环顶上过一遍检查（整图的话算刚重装过一次）
    prevWholeKind = prevWholeSeg = null
    const nm = TowerTune.floorMeta(f + 1)
    segWorldLoads = worldLoads() - (nm.map === 'park' || nm.map === 'town' ? 1 : 0)
    segDistLoads = districtLoads - 1
    continue
  }
  if (f < LAST) {
    cb.onTowerCard('winNext')
    if (f === 2) {
      const gain = TowerSave.data.coins - coinsBeforeExit
      assert.ok(gain > 0 && Math.abs(gain - pendingQ3) <= 1.0, `切层结清在路上的碎块金币（≈${pendingQ3.toFixed(1)}，实际 +${gain}）`)
      expCoins += gain
    }
    if (cards().buffOpen) {
      if (f === 40 || f === 60 || f === 100 || f === 180) cb.onTowerCard('buffSkip')
      else {
        const pid = pickBuff(`第 ${f} 层`)
        assert.equal(lastEv('tower_buff_pick').buff_id, pid)
        if (f % 20 === 0) carryPick = pid
        else (segPicks[seg] ||= {})[pid] = 1
      }
    }
  }
}
const floorsSec = (performance.now() - t0Floors) / 1000
assert.ok(realTransit >= 5 && walkTransit >= 5, `真等 3 秒直达 ${realTransit} 次、走进本块 ${walkTransit} 次`)
assert.equal(failTested, 4)
assert.deepEqual(bossUnlocked, EXP_UNLOCKED)
assert.equal(bossBlocked.length, Object.keys(EXP_BOSS_WEAPON).length - EXP_UNLOCKED.length)
assert.deepEqual(titleAt, { T06: 100, T07: 120, T08: 160, T09: 240 }, '加固克星 / 塔顶之王 / 无尽拆迁 / 永不停工按真实楼层解锁')
console.log(`  第 1–${LAST} 层逐层打通（${floorsSec.toFixed(1)} 秒）：整图装 ${worldLoads()} 次、District 装 ${districtLoads} 次；过图真等 3 秒直达 ${realTransit} 次 / 走进本块 ${walkTransit} 次；` +
  `失败卡 ${failTested} 次；第 2 层真拆单帧最慢 ${f2MaxMs.toFixed(1)} ms；Boss 解锁 ${bossUnlocked.join(' ')}、拦下 M4 ${bossBlocked.length} 把；塔钱包 ${expCoins} ✓`)

// ================================================================ 3. 无限圈存档只留当前圈和上一圈：打完第 240 层、下一层 241 是第 4 圈 → 第 1、2 圈的 endless_* / adUsed 都清掉
{
  assert.equal(TowerSave.data.floor, 241)
  const keys = Object.keys(TowerSave.data.cleared)
  assert.ok(!keys.some(k => /^endless_[12]_/.test(k)), `到第 4 圈清掉第 1、2 圈的拆平记录：${keys}`)
  assert.ok(['park', 'town', 'reinforce_park', 'reinforce_town', 'endless_3_park', 'endless_3_town'].every(k => keys.includes(k)), `主线和第 3 圈留着：${keys}`)
  assert.ok(!TowerSave.adUsed(130, 'double') && !TowerSave.adUsed(170, 'double'), '第 1、2 圈的 adUsed 清掉')
  assert.ok(TowerSave.adUsed(90, 'double'), '主线 adUsed 留着')
  console.log(`  无限存档：第 201 层（第 3 圈）清第 1 圈、第 241 层（第 4 圈）清第 2 圈；现留 ${keys.join(' ')} ✓`)
}

// ================================================================ 4. 三选一满 4 槽：再来一张新卡要先选「槽位 1」替换（≈ 原版 D.TowerStart 重打本段精英 / Boss 层拿卡）
{
  const seg = TowerSave.segmentOf(TowerSave.data.floor)
  const replay = [245, 250, 255]
  let guard = 0
  const newCardIdx = () => cards().buff.cards.findIndex(c => c.id && TowerBuffs.level(c.id, Tower.buffOffer().targetSegment) === 0)
  const playFloor = async n => {
    TowerCards.closeAll()
    Tower.startFloor(n)
    await waitFloorReady(n)
    Tower.onReached()
    cb.onTowerCard('winBuff')
    assert.ok(cards().buffOpen)
    if (newCardIdx() < 0) { cb.onTowerCard('buffReroll'); await settle() }
  }
  while (TowerBuffs.count(seg) < TowerBuffs.MAX_SLOTS && guard < 12) {
    await playFloor(replay[guard % 3])
    const i = newCardIdx()
    if (i >= 0) cb.onTowerCard('buffCard', i)
    else cb.onTowerCard('buffSkip')
    guard++
  }
  assert.equal(TowerBuffs.count(seg), TowerBuffs.MAX_SLOTS, '装满 4 槽')
  const before = TowerBuffs.list().map(x => x.id)
  let i = -1
  for (let k = 0; k < 6 && i < 0; k++) { await playFloor(replay[k % 3]); i = newCardIdx(); if (i < 0) cb.onTowerCard('buffSkip') }
  assert.ok(i >= 0, '拿到一张没装过的卡')
  const nid = cards().buff.cards[i].id
  cb.onTowerCard('buffCard', i)
  const bv = cards().buff
  assert.ok(cards().buffOpen && bv.replaceBox.visible && bv.replaceBtns.every(b => b.visible), '满槽：先选替换哪一槽')
  assert.ok(ulen(bv.replaceTitle.text) > 0)
  cb.onTowerCard('buffReplace', 1)
  const after = TowerBuffs.list()
  assert.equal(after.length, TowerBuffs.MAX_SLOTS)
  assert.deepEqual([after[0].id, after[0].lv], [nid, 1], '槽位 1 换成新卡 Lv.1')
  assert.deepEqual(after.slice(1).map(x => x.id), before.slice(1), '别的槽不动')
  assert.equal(lastEv('tower_buff_pick').buff_id, nid)
  console.log(`  三选一满 4 槽：${before.join(' ')} → 槽位 1 换成 ${nid} ✓`)
}

// ================================================================ 4b. 81–120 真拆压测（≈ 原版 tower_m5floors_test F3：第 116 / 114 / 108 / 90 层大地块 + 第 106 层厂区整图，
// Lv30 破城巨锤 / 火箭筒 / 蓝焰炮每 0.25 秒轮换朝主楼 35–40% 高处外露的格子出手，每层 2.15 秒、合计 ≥10 秒；同时可拆 ≤10 万格、稳态单帧 ≤50 ms（node 计时，不代表手机））
let f3 = null
{
  for (const id of ['tower_hammer', 'ad_rocket', 'ad_plasma']) { TowerSave.ownWeapon(id, false); TowerSave.setWeaponLevel(id, 30) }
  TowerSave.setSkillLevel('strength', 20)
  const api = g.debugApi()
  const findExposed = (w, iy, ixStart) => {
    const y = Math.max(1, Math.min(w.ny - 2, iy))
    for (let step = 0; step < w.nx; step++) {
      const ix = (ixStart + step) % w.nx
      for (let iz = 0; iz < w.nz; iz++) if (w.isSolid(ix, y, iz)) { const c = w.cellCenter(ix, y, iz); return [c.x, c.y, c.z, ix] }
    }
    return [w.ox + w.nx * w.cell * 0.5, w.oy + 1.5, w.oz, 0]
  }
  const gone = slots => slots.reduce((n, s) => n + (s.wall ? s.wall.total - s.wall.solid : (s.destroyed ? s.destroyed.length : 0)), 0)
  let combat = 0, destroyed = 0, maxCells = 0, maxMs = 0, worst = ''
  for (const f of [116, 114, 108, 90, 106]) {
    TowerCards.closeAll()
    Tower.startFloor(f)
    await waitFloorReady(f)
    const pSlots = district.plotSlots(TowerTune.floorMeta(f).srcNo)
    const s = pSlots.find(s => s.def.main && !s.def.keep)
    g.player.teleport(s.x0 - 2.2, s.z0 - 2.2, 0)
    district.freezeOutside((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, district.radius + 6.0)
    district.request(s, true)
    for (let i = 0; i < 600 && !(s.state === 'active' && s.wall && s.wall.solid > 0); i++) run(1 / 60)
    assert.ok(s.wall, `第 ${f} 层压测主楼激活`)
    const w = s.wall
    const before = gone(pSlots)
    let shot = 0, fire = 0, scan = 0
    const n = Math.round(2.15 * 60)
    for (let step = 1; step <= n; step++) {
      const t = performance.now()
      if (fire <= 0) {
        shot++
        const wep = shot % 3 === 0 ? 'ad_rocket' : shot % 3 === 1 ? 'ad_plasma' : 'tower_hammer'
        const [wx, wy, wz, ix] = findExposed(w, Math.floor(w.ny * 0.35) + (shot % 3), scan + (shot % 3 === 0 ? 2 : 0))
        scan = ix
        api.equipForce(wep)
        const stand = wep === 'tower_hammer' ? 1.8 : 5.5
        const gy = Math.max(0, wy - 1.5)
        api.place(wx, wz - stand, 0, -Math.atan2(wy - (gy + 1.62), stand) * 180 / Math.PI, gy)
        api.impact(wep, 1.0)
        fire = 0.25
      }
      T.run(g, 1 / 60)
      fire -= 1 / 60
      const ms = performance.now() - t
      const ac = district.activeCells()
      maxCells = Math.max(maxCells, ac)
      if (step > 3 && ms > maxMs) { maxMs = ms; worst = `第 ${f} 层第 ${step} 帧` }
      assert.ok(ac <= 100000, `第 ${f} 层实拆可拆格 ${ac} ≤ 10 万`)
    }
    run(0.25)
    destroyed += Math.max(0, gone(pSlots) - before)
    combat += 2.15
  }
  assert.ok(combat >= 10 && destroyed > 0, `真拆 ${combat.toFixed(2)} 秒、打掉 ${destroyed} 格`)
  assert.ok(maxMs <= 50, `81–120 真拆稳态单帧 ≤50 ms（${maxMs.toFixed(1)} ms，${worst}）`)
  f3 = { combat, destroyed, maxCells, maxMs }
  console.log(`  81–120 真拆压测（第 116 / 114 / 108 / 90 / 106 层各 2.15 秒，Lv30 巨锤 / 火箭 / 蓝焰轮换）：打掉 ${destroyed} 格、同时可拆最多 ${maxCells}、稳态单帧最慢 ${maxMs.toFixed(1)} ms（${worst}）✓`)
  Tower.startFloor(TowerSave.data.best + 1)
  await waitFloorReady(TowerSave.data.best + 1)
  Tower.onReached()
}

// ================================================================ 5. 成绩页「爬塔最高层」写圈数；退塔合同零污染
{
  assert.ok(cards().winOpen)
  cb.onTowerCard('winHome')
  await settle()
  assert.ok(!Tower.active() && g.popups.isOpen('home'))
  assert.equal(State.stats.earned, 55555, '合同统计探针不变')
  assert.equal(Resume.read()[0], null, '爬塔全程不写合同中途存档')
  assert.equal(JSON.stringify(State.contracts), contractBase.contracts, '合同进度零污染（lv41 / lv80 …）')
  assert.equal(JSON.stringify(State.achieved), contractBase.achieved, '成就零污染')
  assert.equal(JSON.stringify(Records.data.best), contractBase.best, '合同成绩零污染')
  cb.onHomeRecords()
  const rv = view().records
  assert.ok(rv && rv.tower, '成绩页有爬塔最高层')
  const best = TowerSave.data.best
  assert.equal(rv.tower.best, best)
  assert.equal(rv.tower.loop, Math.floor((best - 121) / 40) + 1, `无限第 ${rv.tower.loop} 圈`)
  cb.onPopupClose('records')
  console.log(`  成绩页：爬塔最高层 ${rv.tower.best}（无限第 ${rv.tower.loop} 圈）；合同统计 / 进度 / 成就 / 成绩零污染、没有合同中途存档 ✓`)
}

// ================================================================ 6. 合同干到一半（资金 77777）进塔、打到一半关页面 → 重开「继续施工」资金还是 77777
{
  State.unlockAll = true
  await g.requestStart('shack')
  await settle()
  if (g.popups.isOpen('brief')) cb.onBriefBegin()
  assert.ok(Contract.working() && Contract.def.id === 'shack')
  State.coins = 77777
  cb.onPause()
  cb.onPauseHome()
  await settle()
  assert.ok(g.popups.isOpen('home'))
  const f = TowerSave.data.floor
  await enterFromHome(f)
  const exp = snap()
  exp.floor = f
  g.onHide(true)
  assert.equal(lastEv('tower_floor_end').result, 'quit')
  await killAndVerify(exp, '合同暂停进塔关页面', { id: 'shack', coins: 77777 })
  assert.equal(view().home.mainMode, 'continue', '首页主按钮「继续施工」')
  cb.onHomeMain('continue')
  await settle()
  if (g.popups.isOpen('brief')) cb.onBriefBegin()
  for (let i = 0; i < 60 && !Contract.working(); i++) { run(1 / 60); await settle() }
  assert.ok(Contract.working() && Contract.def.id === 'shack', '接着干合同')
  assert.equal(State.coins, 77777, '资金 77777')
  assert.equal(State.stats.earned, 55555)
  Contract.abandon()
  Resume.clear()
  console.log('  合同干到一半进塔、关页面重开：「继续施工」资金 77777、统计不变 ✓')
}

// ================================================================ 7. 埋点：8 个 tower_* 事件都有、字段只有扁平白名单、没有长串数字
{
  const FIELDS = {
    tower_floor_start: ['floor', 'segment', 'kind', 'affix', 'weapon', 'attempt_no', 'weaken', 'overdrive'],
    tower_floor_end: ['floor', 'segment', 'kind', 'affix', 'weapon', 'time_s', 'result', 'win', 'revived', 'attempt_no', 'weaken', 'coins'],
    tower_weapon_unlock: ['weapon', 'via', 'price', 'stage', 'floor', 'segment'],
    tower_upgrade: ['kind', 'item_id', 'lv', 'cost', 'free', 'floor', 'segment'],
    tower_revive: ['floor', 'segment'],
    tower_overdrive: ['floor', 'segment', 'choice', 'tool'],
    tower_reroll: ['floor', 'segment', 'kind'],
    tower_buff_pick: ['floor', 'segment', 'buff_id', 'lv', 'rerolled'],
  }
  const counts = {}
  const bad = []
  const evs = allEvents.concat(T.events)
  for (const [name, p] of evs) {
    if (!name.startsWith('tower_')) continue
    counts[name] = (counts[name] || 0) + 1
    const allow = FIELDS[name]
    if (!allow) { bad.push(name); continue }
    for (const [k, v] of Object.entries(p)) {
      if (!allow.includes(k)) bad.push(`${name}.${k}`)
      if (!['string', 'number', 'boolean'].includes(typeof v)) bad.push(`${name}.${k}:${typeof v}`)
      if (typeof v === 'string' && (/\d{8,}/.test(v) || !/^[A-Za-z0-9_,.-]*$/.test(v))) bad.push(`${name}.${k}=${v}`)
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${name}.${k}=${v}`)
    }
  }
  assert.deepEqual(bad, [], `埋点字段：${bad.slice(0, 8).join(' ')}`)
  for (const name of Object.keys(FIELDS)) assert.ok(counts[name] > 0, `埋点 ${name}`)
  // 开打 / 结束一一对应（中途关页面补 quit、失败再开打先补 lose）
  const starts = counts.tower_floor_start, ends = counts.tower_floor_end
  assert.equal(starts, ends, `tower_floor_start ${starts} 次 = tower_floor_end ${ends} 次`)
  const res = {}
  for (const [name, p] of evs) if (name === 'tower_floor_end') res[p.result] = (res[p.result] || 0) + 1
  console.log(`  埋点：${Object.entries(counts).map(([k, v]) => `${k}×${v}`).join(' ')}；结束 ${JSON.stringify(res)}；字段都在白名单里、没有长串数字 ✓`)
}

longTips.push(...g.hud.longTips)
assert.deepEqual(longTips, [], `局内提示 ≤10 字：${longTips.join(' / ')}`)
console.log(`game-tower-fullrun：爬塔全流程（1–240 层逐层、主线 120 + 无限 3 圈、失败 / 疲软 / 换一批 / Boss / 满槽替换 / 切后台 / 杀进程 / 合同零污染 / 埋点）全部通过（${((performance.now() - t0All) / 1000).toFixed(1)} 秒）`)
