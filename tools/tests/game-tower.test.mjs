// 主循环整局（NullWorld）：爬塔「拆遍全城」M1 骨架（≈ 原版 2bf27d7 Dev/tower_m1_test.lua 的 9 项，按 233 的接法）：
//   1. 零合同直接进塔：7 个 tower_* 点位豁免新手保护，合同点位照旧不出
//   2. 首页第二按钮「无限爬塔」小字；第一次进塔跳过整备直接开打第 1 层（破城巨锤免费试用）
//   3. 局内：顶栏「第N层 · mm:ss · d%/100%」、渣土袋 / 耗材行 / 粉碎机 / 工具棚浮牌藏起来、免耗材、不出金色箱、碎渣直接折现进塔钱包
//   4. 拆到 96% 剩下的自动塌、显示 100% → 通关卡（不走合同验收）；保留巨锤看视频；三选一；巨锤引导；首页一路打通 1–20 层
//   5. 超时 → 失败卡：金币保留、不清档、结构疲软；续时 30 秒；重来本层
//   6. towerHpMul：同一把武器打穿同一格的次数比 ≈ H(20)/H(1)
//   7. 塔存档：花钱立刻落盘、阈值 / 定时落盘、切后台落盘、杀进程重读余额不丢
//   8. 整备面板：武器 / 技能两页、买金币工具、携带勾选、开始第 N 层；Esc / B 开关
//   9. 退塔：合同统计 / 成就 / 成绩 / 地块进度 / 中途存档零污染，干到一半的合同接着干；粉碎机放回、挡人框恢复；全程提示 ≤10 字
//   另：不支持激励视频时爬塔所有看视频按钮不出（引导卡不弹、直接开打）
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'

const T = await loadGame()
const M = T.M
const { State, Contract, UiGlue, AdService, Resume, Records, Tower, TowerSave, TowerCards, TowerTune, Debris, Crates, Collapse, Flow, Achieve } = M
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }

let g = T.newGame()
await g.boot()
let glue = new UiGlue(g)
let cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const api = () => g.debugApi()

/** 把主楼拆到 ratio（随机打点）；返回实际进度 */
function demolishTo(ratio) {
  const w = g.site.main
  let guard = 0
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  const rnd = lcg(3)
  while (w.progress() < ratio && guard++ < 4000) {
    const x = x0 + (x1 - x0) * rnd(), y = y0 + (y1 - y0) * rnd(), z = z0 + (z1 - z0) * rnd()
    const r = w.progress() > ratio - 0.05 ? 0.45 : 1.2
    for (const ww of g.walls.slice()) {
      const res = ww.applyDamage(x, y, z, r, 9999, 9, null, null, null, null)
      if (res.destroyed.length > 0) {
        g.scatter(ww, res.destroyed, 0, 0.5, -1, 0.6, 1.0)
        Flow.noteCells(res.destroyed.length * ww.vol)
        if (ww === w && w.progress() >= 0.9) continue
        g.settleStructure(ww)
      }
    }
  }
  return w.progress()
}

/** 整栋拆光（不置 cleared，让主循环自己判达标） */
function demolishAll() {
  const w = g.site.main
  const rest = w.crumbleAll()
  Debris.collapse(w, rest, 1.0)
}

const eventsSeen = new Set()
const longTipsSeen = []
const contractBase = {
  stats: JSON.stringify(State.stats), contracts: JSON.stringify(State.contracts), achieved: JSON.stringify(State.achieved),
  best: JSON.stringify(Records.data.best), recent: JSON.stringify(Records.data.recent), counters: JSON.stringify(Records.data.counters),
}

// ---------------------------------------------------------------- 1. 零合同：爬塔点位豁免新手保护
{
  assert.equal(State.completedCount(), 0)
  assert.equal(AdService.newbieProtected(), true)
  assert.equal(AdService.canShow('overtime'), false, '合同点位新手期不出')
  for (const id of ['tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']) {
    assert.equal(AdService.canShow(id), true, `零合同能看 ${id}`)
  }
  console.log('  零合同：7 个爬塔点位豁免新手保护 ✓')
}

// ---------------------------------------------------------------- 2. 首页「无限爬塔」+ 第一次直接开打第 1 层
{
  const v = view()
  assert.equal(v.page, 'home')
  assert.equal(v.home.tower.sub, '从第 1 层开拆')
  assert.equal(Tower.isFirstEntry(), true)
  cb.onHomeTower()
  assert.ok(Tower.active(), '进塔')
  assert.equal(Tower.phase(), 'play')
  assert.equal(g.tower.prepOpen, false, '第一次进塔跳过整备')
  assert.equal(Contract.def.id, 'tower_f1')
  assert.ok(Contract.working())
  assert.equal(g.popups.isOpen('home'), false)
  assert.equal(State.tool, 'tower_hammer', '第 1 层手持破城巨锤（免费试用）')
  assert.equal(g.tools.current().id, 'tower_hammer')
  assert.ok(Tower.isF1HammerTrial())
  console.log('  首页「无限爬塔」：第一次直接开打第 1 层，手持破城巨锤 ✓')
}

// ---------------------------------------------------------------- 3. 局内顶栏、清运设施、金色箱、折现
{
  T.run(g, 0.5)
  const v = view()
  assert.equal(v.page, 'play')
  assert.ok(v.hud.tower && v.hud.tower.bar, '爬塔顶栏')
  assert.match(v.hud.tower.bar.line, /^第1层 · \d\d:\d\d · \d+%\/100%$/, v.hud.tower.bar.line)
  assert.equal(v.hud.contract, null, '合同条换成爬塔顶栏')
  assert.equal(v.hud.cost, null, '耗材行藏起来')
  assert.equal(v.hud.hideUpgrade, true, '「升级」藏起来（换整备）')
  assert.equal(v.hud.freeHome, true, '右上有「首页」')
  assert.ok(v.hud.tools.some(t => t.id === 'tower_hammer' && t.state === 'active'), '工具栏：破城巨锤在手')
  assert.ok(v.hud.tools.some(t => t.id === 'sledge'), '工具栏：大锤')
  assert.equal(g.grinder.visible, false, '粉碎机藏起来')
  assert.equal(g.player.boxes.some(b => b.tag === 'grinder_site'), false, '粉碎机不挡人')
  assert.equal(v.hud.labels.some(l => l.id === 1 || l.id === 4), false, '粉碎机招牌、工具棚浮牌不出')
  const plan = Crates.plan()
  assert.ok(plan && plan.tower && plan.noGold && !plan.gold, '爬塔层不出金色箱')
  assert.equal(Crates.list().some(c => c.type === 'gold'), false)
  const w = g.site.main
  assert.ok(Math.abs(w.towerHpMul - Tower.hpMul(1)) < 1e-9, 'towerHpMul 生效')
  const c0 = TowerSave.data.coins
  demolishTo(0.3)
  T.run(g, 0.2)
  assert.ok(TowerSave.data.coins > c0, `碎渣直接折现：${c0} → ${TowerSave.data.coins}`)
  assert.equal(State.coins, TowerSave.data.coins, '左上金币 = 塔钱包')
  assert.equal(Debris.pieces.length, 0, '不生成可收集碎块（没有渣土袋）')
  assert.equal(State.bag.count, 0)
  console.log(`  局内：顶栏 ${v.hud.tower.bar.line}、清运设施藏起来、不出金色箱、碎渣折现 ${TowerSave.data.coins - c0} 金币 ✓`)
}

// ---------------------------------------------------------------- 4a. 拆到 96%：剩下自动塌、100%、通关卡
{
  const w = g.site.main
  const p = demolishTo(0.962)
  assert.ok(p >= 0.96 && p < 1, `拆到 96%：${p}`)
  T.run(g, 0.1)
  assert.equal(Tower.phase(), 'win', '达标弹通关卡')
  assert.equal(w.solid, 0, '剩下的残渣自动塌光')
  const v = view()
  assert.ok(v.towerCards && v.towerCards.winOpen)
  assert.equal(v.towerCards.win.headline.text, '第 1 层 通关！')
  assert.equal(v.towerCards.win.starterBtn.visible, true, '第 1 层：保留巨锤(1/3)')
  assert.equal(v.towerCards.win.nextBtn.text, '去第 2 层')
  assert.equal(TowerSave.data.best, 1)
  assert.equal(Records.towerBest(), 1, '成绩：爬塔最高层 1')
  assert.equal(TowerSave.data.floor, 2)
  assert.equal(g.popups.isOpen('result'), false, '不走合同验收单')
  assert.ok(g.isModal())
  assert.match(v.hud.tower.bar.line, /^第1层 · \d\d:\d\d · 100%\/100%$/, `拆平显示 100%：${v.hud.tower.bar.line}`)
  const tl = Contract.timeLeft
  T.run(g, 1)
  assert.equal(Contract.timeLeft, tl, '通关卡开着：倒计时停')
  assert.equal(v.hud.tools.find(t => t.id === 'tower_hammer').name, '破城巨锤')
  // 看视频保留巨锤
  cb.onTowerCard('winStarter')
  await settle()
  assert.equal(TowerSave.data.starter, 1, '巨锤保留（1/3）')
  assert.ok(TowerSave.hasWeapon('tower_hammer'))
  assert.equal(TowerCards.view().win.adHint.text, '巨锤已保留！')
  console.log('  96% → 剩下自动塌光、通关卡、最高层 1、看视频保留破城巨锤 ✓')
}

// ---------------------------------------------------------------- 4b. 一路打通 2–20 层
{
  const floors = []
  let guides = 0, picks = 0
  while (TowerSave.data.floor <= 20) {
    const f = TowerSave.data.floor
    // 通关卡 → 下一层（有三选一先选）
    cb.onTowerCard('winNext')
    if (TowerCards.view().buffOpen) {
      picks++
      const bv = TowerCards.view().buff
      assert.ok(bv.cards[0].card.visible, '三选一有卡')
      cb.onTowerCard('buffCard', 0)
    }
    if (TowerCards.view().starterOpen) {
      guides++
      const sv = TowerCards.view().starter
      assert.match(sv.title.text, /破城巨锤 · \d\/3 段进阶/)
      cb.onTowerCard('starterGo')
    }
    assert.equal(Tower.phase(), 'play', `第 ${f} 层开打`)
    assert.equal(Contract.def.id, 'tower_f' + f)
    const w = g.site.main
    const kind = TowerTune.kind(f)
    if (kind === 'fragile') assert.equal(w.towerFragile, true, `第 ${f} 层极脆`)
    else assert.ok(Math.abs(w.towerHpMul - Tower.hpMul(f)) < 1e-9, `第 ${f} 层 towerHpMul = ${Tower.hpMul(f)}`)
    assert.equal(Crates.list().some(c => c.type === 'gold'), false, `第 ${f} 层没有金色箱`)
    T.run(g, 0.3)
    if (kind === 'gold_rush') {
      // 黄金屋：时间到也算通关
      Contract.timeLeft = 0.01
      T.run(g, 0.1)
    } else {
      demolishAll()
      T.run(g, 0.1)
    }
    assert.equal(Tower.phase(), 'win', `第 ${f} 层通关`)
    floors.push(f)
  }
  assert.equal(floors.length, 19)
  assert.equal(TowerSave.data.best, 20)
  assert.equal(Records.towerBest(), 20, '成绩：爬塔最高层 20')
  assert.ok(guides >= 1, '第 4–5 / 8–10 层开打前弹过巨锤引导')
  assert.ok(picks >= 3, '精英 / Boss / 每 5 层弹三选一')
  const wv = TowerCards.view().win
  assert.equal(wv.headline.text, '第 20 层 通关！')
  console.log(`  一路打通 2–20 层（巨锤引导 ${guides} 次、三选一 ${picks} 次、黄金屋时间到算通关），最高层 20 ✓`)
}

// ---------------------------------------------------------------- 5. 失败：金币保留、不清档、疲软、续时、重来
{
  TowerCards.closeAll()
  Tower.selectFloor(18)
  cb.onTowerCard && Tower.openPrep()
  assert.equal(g.tower.prepOpen, true)
  g.tower.prepAction('start')
  assert.equal(Tower.phase(), 'play')
  assert.equal(Contract.def.id, 'tower_f18')
  const coins = TowerSave.data.coins
  const best = TowerSave.data.best
  Contract.timeLeft = 0.02
  T.run(g, 0.1)
  assert.equal(Tower.phase(), 'fail', '时间到弹失败卡')
  let fv = TowerCards.view().fail
  assert.equal(fv.headline.text, '第 18 层 · 时间到！')
  assert.ok(fv.info.text.startsWith('本次金币已保留'))
  assert.equal(TowerSave.data.coins, coins, '金币保留')
  assert.equal(TowerSave.data.best, best, '不清档')
  assert.equal(TowerSave.data.floor, 18)
  assert.equal(TowerSave.data.consecFails, 1)
  assert.equal(fv.weakenBox.visible, false, '第 1 次失败还不疲软（连败 2 次起 −12%）')
  assert.equal(fv.reviveBtn.visible, true, '能看视频续时')
  // 续 30 秒
  cb.onTowerCard('failRevive')
  await settle()
  assert.equal(Tower.phase(), 'play', '续时回到本层')
  assert.ok(Contract.timeLeft >= 29.9 && Contract.timeLeft <= 30.1, `续 30 秒：${Contract.timeLeft}`)
  Contract.timeLeft = 0.02
  T.run(g, 0.1)
  assert.equal(Tower.phase(), 'fail')
  fv = TowerCards.view().fail
  assert.equal(fv.reviveBtn.visible, false, '本层续过一次就不出了')
  assert.equal(TowerSave.data.consecFails, 2)
  assert.equal(fv.weakenBox.visible, true, '连败 2 次：墙体疲软')
  assert.equal(fv.weakenLabel.text, '墙体已疲软 -12%（下次进层生效）')
  // 重来本层：疲软生效
  const hp0 = Tower.hpMul(18)
  cb.onTowerCard('failRetry')
  assert.equal(Tower.phase(), 'play')
  assert.ok(Math.abs(g.site.main.towerHpMul - hp0) < 1e-9 && hp0 < TowerTune.hardness(18) * 1.5, `疲软后耐久 ×${hp0}`)
  assert.equal(TowerSave.data.coins, coins)
  console.log(`  失败：金币保留、不清档、疲软（耐久 ×${hp0.toFixed(2)}）、续时 30 秒一次、重来本层 ✓`)
}

// ---------------------------------------------------------------- 6. towerHpMul：打穿同一格的次数比 ≈ H(20)/H(1)
{
  // ≈ 原版 tower_m1_test.lua 第 360–400 行：同一种材质的探针墙按 H(1) / H(20) 建，电锤一下下打到碎；再确认两层主楼的 towerHpMul
  TowerSave.data.consecFails = 0
  const h1 = Tower.hpMul(1), h20 = Tower.hpMul(20)
  const ratio = h20 / h1
  const tool = State.toolDef('drill')
  const hitsToBreak = mul => {
    const w = new M.Wall({ name: 'tower_hp_probe', origin: { x: 0, y: 0, z: 0 }, nx: 2, ny: 2, nz: 2, material: 'concrete', towerHpMul: mul,
      build: put => put(0, 0, 0, 'concrete') })
    const hp = w.hp[0]
    let hits = 0
    while (w.solid > 0 && hits < 200) { hits++; w.applyDamage(0.12, 0.12, 0.12, 0.0, tool.damage, tool.power, 0, 0, 0, tool.bonus) }
    return [hits, hp]
  }
  const [hits1, hp1] = hitsToBreak(h1)
  const [hits20, hp20] = hitsToBreak(h20)
  assert.ok(Math.abs(hp20 / hp1 - ratio) < 1e-4, '格子血量缩放比 = H(20)/H(1)')
  assert.ok(Math.abs(hits20 / hits1 - ratio) <= 0.25, `电锤打穿次数比 ${hits20}/${hits1} ≈ ${ratio.toFixed(2)}`)
  Tower.startFloor(1)
  assert.ok(Math.abs(g.site.main.towerHpMul - h1) < 1e-9, '第 1 层主楼 towerHpMul = H(1)')
  Tower.startFloor(20)
  assert.ok(Math.abs(g.site.main.towerHpMul - h20) < 1e-9, '第 20 层八角大楼 towerHpMul = H(20)')
  console.log(`  towerHpMul：电锤打穿混凝土格 第 20 层 ${hits20} 下 / 第 1 层 ${hits1} 下（耐久比 ${ratio.toFixed(2)}），两层主楼倍率对 ✓`)
}

// ---------------------------------------------------------------- 7. 整备面板
{
  Tower.selectFloor(10)
  api().towerSetCoins(50000)
  Tower.openPrep()
  let v = view()
  assert.ok(v.towerPrep, '整备面板')
  assert.match(v.towerPrep.summary, /^第10层 · 最高20 · 免费升×\d（今日剩\d\/6）$/, v.towerPrep.summary)
  assert.equal(v.towerPrep.startText, '开始第 10 层')
  assert.equal(v.towerPrep.weapons.length, TowerTune.COIN_TOOLS.length)
  const drill = v.towerPrep.weapons.find(r => r.id === 'drill')
  assert.match(drill.act.text, /^买 /, '电锤（第 3 层解锁）能买')
  cb.onTowerPrepAction('act', 'drill')
  assert.ok(TowerSave.hasWeapon('drill'), '买下电锤')
  assert.equal(TowerSave.data.coins, 50000 - TowerTune.coinToolPrice('drill'), '花钱')
  assert.equal(JSON.parse(T.store.get(M.TOWER_SAVE_KEY)).coins, TowerSave.data.coins, '花钱立刻落盘')
  v = view()
  assert.equal(v.towerPrep.weapons.find(r => r.id === 'drill').pin.text, '✓携带')
  cb.onTowerPrepAction('up', 'drill')
  assert.equal(TowerSave.weaponLevel('drill'), 2, '升级电锤')
  cb.onTowerPrepTab('skills')
  v = view()
  assert.equal(v.towerPrep.tab, 'skills')
  assert.equal(v.towerPrep.skills.length, TowerTune.SKILLS.length)
  cb.onTowerPrepAction('skillUp', 'strength')
  assert.equal(Tower.skillLevel('strength'), 1, '技能升级')
  cb.onTowerPrepAction('pin', 'drill')
  assert.equal(TowerSave.isPinned('drill'), false, '取消携带')
  // Esc 关整备（回到本层）
  g.handleKeys(new Set(['escape']), [])
  assert.equal(g.tower.prepOpen, false)
  // B 开整备、再按关
  g.handleKeys(new Set(['b']), [])
  assert.equal(g.tower.prepOpen, true)
  g.handleKeys(new Set(['b']), [])
  assert.equal(g.tower.prepOpen, false)
  console.log('  整备：武器 / 技能两页、买电锤（立刻落盘）、升级、技能、携带勾选、Esc / B 开关 ✓')
}

// ---------------------------------------------------------------- 8. 塔存档：切后台落盘、杀进程重读
{
  Tower.startFloor(5)
  demolishTo(0.4)
  T.run(g, 0.2)
  const coins0 = TowerSave.data.coins
  g.onHide()
  const coins = TowerSave.data.coins
  assert.ok(coins >= coins0, '还在塌的碎块先折进钱包')
  assert.equal(JSON.parse(T.store.get(M.TOWER_SAVE_KEY)).coins, coins, '切后台落盘')
  // 再赚一点、不切后台：5 秒定时落盘
  demolishTo(0.7)
  T.run(g, 4) // 塌落落地、碎块折现完
  assert.equal(Collapse.count(), 0)
  T.run(g, 6)
  const coins2 = TowerSave.data.coins
  assert.ok(coins2 > coins)
  assert.equal(JSON.parse(T.store.get(M.TOWER_SAVE_KEY)).coins, coins2, '3–5 秒自动落盘')
  // 杀进程：单例回到刚启动、从存储重读
  for (const e of T.events) eventsSeen.add(e[0])
  longTipsSeen.push(...g.hud.longTips)
  g = T.newGame({ keepStore: true })
  await g.boot()
  glue = new UiGlue(g)
  cb = glue.callbacks()
  assert.equal(Tower.active(), false)
  assert.equal(TowerSave.data.coins, coins2, '杀进程后余额不丢')
  assert.equal(TowerSave.data.best, 20)
  assert.equal(view().home.tower.sub, `第 ${TowerSave.data.floor} 层 · 最高 20 层`)
  console.log(`  塔存档：切后台落盘、定时落盘、杀进程重读余额 ${coins2} 不丢 ✓`)
}

// ---------------------------------------------------------------- 9. 合同干到一半进塔、退塔接着干；零污染
{
  State.unlockAll = true
  await g.requestStart('bungalow')
  await settle()
  if (g.popups.isOpen('brief')) cb.onBriefBegin()
  assert.ok(Contract.working() && Contract.def.id === 'bungalow')
  const main0 = g.site.main
  api().damage(main0.ox + 1, main0.oy + 1, main0.oz + 0.5, 1.0)
  const coinsContract = State.coins
  const statsBefore = JSON.stringify(State.stats)
  g.openHome()
  cb.onHomeTower()
  assert.ok(Tower.active())
  assert.equal(g.tower.prepOpen, true, '不是第一次进塔：先到整备')
  assert.ok(Resume.read()[0] && Resume.read()[0].contract === 'bungalow', '进塔前存了合同中途存档')
  assert.equal(State.coins, TowerSave.data.coins, '进塔：左上换成塔钱包')
  g.tower.prepAction('start')
  if (TowerCards.view().starterOpen) cb.onTowerCard('starterGo') // 第 4–5 / 8–10 层开打前的巨锤引导
  assert.ok(Contract.def.id.startsWith('tower_f'), '开打爬塔层')
  assert.ok(Crates.plan().tower, '开箱计划是爬塔的')
  demolishTo(0.5)
  T.run(g, 0.5)
  // 右上「首页」退塔
  cb.onFreeHome()
  await settle()
  assert.equal(Tower.active(), false)
  assert.ok(g.popups.isOpen('home'), '退塔回首页')
  assert.ok(Contract.working() && Contract.def.id === 'bungalow', '合同接着干')
  assert.equal(State.coins, coinsContract, '本单资金还原')
  assert.equal(JSON.stringify(State.stats), statsBefore, '合同统计零污染（爬塔拆的格子不算）')
  assert.equal(g.grinder.visible, true, '粉碎机放回来')
  assert.equal(g.player.boxes.some(b => b.tag === 'grinder_site'), true, '粉碎机挡人框恢复')
  assert.equal(Debris.onTowerSpawn, null)
  assert.equal(Crates.onTowerCoins, null)
  const v = view()
  assert.equal(v.home.mainMode, 'continue')
  console.log('  合同干到一半进塔、退塔接着干；资金 / 统计还原 ✓')
}

// ---------------------------------------------------------------- 10. 不支持激励视频：爬塔看视频按钮全不出
{
  const keep = AdService.provider
  AdService.provider = null
  g.openHome()
  cb.onHomeTower()
  TowerSave.data.starter = 0
  Tower.selectFloor(4)
  g.tower.prepAction('start') // 第 4 层开打前本该弹巨锤引导：不支持视频不弹、直接开打
  assert.equal(TowerCards.view().starterOpen, false, '引导卡不弹')
  assert.equal(Tower.phase(), 'play')
  assert.equal(Contract.def.id, 'tower_f4')
  Contract.timeLeft = 0.02
  T.run(g, 0.1)
  let v = view()
  assert.ok(v.towerCards.failOpen)
  assert.equal(v.towerCards.fail.reviveBtn.visible, false, '续时不出')
  assert.equal(v.towerCards.fail.odBox.visible, false, '助推不出')
  cb.onTowerCard('failRetry')
  demolishAll()
  T.run(g, 0.1)
  v = view()
  assert.ok(v.towerCards.winOpen)
  assert.equal(v.towerCards.win.freeUpBtn.visible, false, '免费升级看视频不出')
  assert.equal(v.towerCards.win.adStrip.visible, false)
  cb.onTowerCard('winPrep')
  v = view()
  assert.equal(v.towerPrep.overdrive, null, '整备里战前助推不出')
  AdService.provider = keep
  cb.onTowerPrepAction('home')
  await settle()
  assert.equal(Tower.active(), false)
  console.log('  不支持激励视频：引导卡不弹、续时 / 助推 / 免费升级按钮不出 ✓')
}

// ---------------------------------------------------------------- 零污染 + 提示字数
{
  const fresh = JSON.parse(contractBase.stats)
  void fresh
  assert.equal(JSON.stringify(State.achieved), contractBase.achieved, '成就零污染')
  assert.equal(JSON.stringify(Records.data.counters.crates), JSON.stringify(JSON.parse(contractBase.counters).crates), '开箱成绩零污染')
  assert.ok(!Object.keys(State.contracts).some(k => k.startsWith('tower_')), '合同记录里没有爬塔层')
  assert.ok(!Object.keys(Records.data.best).some(k => k.startsWith('tower_')), '成绩里没有爬塔层')
  assert.ok(!Object.keys(State.ads.counts).some(k => !AdService.PLACEMENTS[k]), '广告次数只记已知点位')
  longTipsSeen.push(...g.hud.longTips)
  assert.deepEqual(longTipsSeen, [], `局内提示都 ≤10 字：${longTipsSeen.join(' / ')}`)
  for (const e of T.events) eventsSeen.add(e[0])
  for (const e of ['tower_floor_start', 'tower_floor_end', 'tower_weapon_unlock', 'tower_upgrade', 'tower_revive', 'tower_buff_pick', 'ad_result']) {
    assert.ok(eventsSeen.has(e), `埋点 ${e}`)
  }
  console.log('  零污染（成就 / 开箱成绩 / 合同记录 / 成绩）、局内提示 ≤10 字、TowerGrowth 埋点 ✓')
}

console.log('game-tower：爬塔 M1 骨架（首页进塔、1–20 层、通关 / 失败 / 引导 / 三选一、整备、塔存档、零污染、不支持视频）全部通过')
