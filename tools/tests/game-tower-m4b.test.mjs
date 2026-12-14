// 主循环整局（NullWorld）：爬塔 M4b「4 把双模清屏超级武器」（原版 2bf27d7，TOWER-PLAN §8 M4b 行）：
//   1. 注册表：9 把都已移植；黑洞 / 空袭 / 龙卷风 / 核爆双模（W.Skill → tool.skill：黑洞 / 空袭 / 龙卷风 / 核爆，冷却 6 / 9 / 12 / 30 秒），出手键动词
//   2. 解锁只能看视频（tower_weapon）：超武面板「视频解锁」看完 → 永久拥有并装备，关闭 / 失败不发奖不计次；Boss 卡（第 90 层）「解锁空袭信标」；
//      失败卡战前助推「试用<M4b 武器>」；不支持激励视频时按钮 / 字样不出；免广告卡不覆盖（有卡照样要看视频）
//   3. 第一人称模型（.glb：Body / Body_Glow / 手套×2 / muzzle，自建调色板，glow 走自发光通道每帧 colors.glow × 呼吸）
//   4. 每把真打：普攻伤害 / 半径（= 工具数值 × 爬塔倍率）/ 冷却（× ToolCdMul）、技能键放大招（冷却 = SkillCooldown(Lv) × 调参，充能中再按提示）、
//      持续体（黑洞 3 秒、最后 0.22 秒 u² 压缩后内爆、吸碎渣；龙卷风柱 11.5 米每秒转 420°、3.8 米 / 秒直行、每 0.25 秒一批；
//      空袭信标 3 秒后每 0.15 秒一枚、8 / 12 枚；核爆闪白 + 0.4 秒内 5 圈 + 蘑菇云 2.1 秒 + 冲击波 R 12 / 16）、Lv10 / 20 / 30 强化、切枪后持续体照跑完
//   5. 每帧掉落 / 打碎 ≤ 3000 格；Boss 层（第 10 层）四把大招各自 ≤ 剩余目标格 60%
//   6. 换层 / 退塔清持续体和特效节点；局内提示 ≤10 字
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'
import { readWeaponGlb } from './_glb.mjs'
import { aimAt as aimAtBot, findFaceCell } from './_bot.mjs'

{ let s0 = 2468; Math.random = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 } }
const T = await loadGame([
  'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/tower/arsenal-frame', 'assets/scripts/game/tower/arsenal/settle',
  'assets/scripts/game/tower/arsenal/index', 'assets/scripts/game/tower/arsenal/view', 'assets/scripts/game/tower/arsenal/shared',
  'assets/scripts/game/tower/arsenal/fx-scene', 'assets/scripts/game/art/meshkit',
])
const M = T.M
const { State, UiGlue, Tower, TowerSave, TowerTune, TowerCards, AdService, TowerArsenal, ArsenalFrame, ArsenalShared, ArsenalSettle, arsenalPorted,
  towerSuperPorted, Collapse, Debris, Buffs, euler } = M
const IDS = ['black_hole', 'airstrike', 'tornado', 'nuke']
const glbs = {}
for (const id of IDS) glbs[id] = readWeaponGlb(`assets/resources/weapons/${id}.glb`, id)
glbs.tower_hammer = readWeaponGlb('assets/resources/weapons/titan_hammer.glb', 'tower_hammer')
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }

let g = T.newGame({ weaponMesh: id => glbs[id] ?? null })
await g.boot()
await settle()
const longTips = []
g.hud.onLongTip = m => longTips.push(m)
const glue = new UiGlue(g)
const cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const rnd = (() => { let s = 31; return () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 2147483648 } })()
function aimAt(gg, x, y, z) { gg.player.stun = 0; aimAtBot(gg, x, y, z) }
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol
/** 爬塔大招冷却 = 模块 W.SkillCooldown(Lv) × 单武器调参 ultCdMul（原版 1c2e7b6 M5tune 起四把 ultCdMul 12.25 / 18.17 / 24 / 32，2bf27d7 是 1.0） */
const ultCdOf = (id, base) => base * TowerTune.tune(id).ultCdMul

// 每帧掉落 / 打碎格数的峰值
let frameMax = 0
{
  const orig = ArsenalFrame.beginFrame
  ArsenalFrame.beginFrame = function () { frameMax = Math.max(frameMax, ArsenalFrame.frameCellsUsed); return orig.call(this) }
}
async function startFloor(n) {
  TowerCards.closeAll()
  Tower.startFloor(n)
  await settle()
  T.run(g, 0.3)
}
function faceWall(dist = 3, wall = null) {
  const w = wall || g.site.main
  let cell = null
  for (let k = 0; k < 60; k++) {
    cell = findFaceCell(g, w, { random: rnd, maxY: 1.8 })
    if (!cell) break
    const [x0, , z0, x1, , z1] = w.bounds()
    const px = cell.c.x + cell.n[0] * dist, pz = cell.c.z + cell.n[2] * dist
    if (px < x0 - 0.3 || px > x1 + 0.3 || pz < z0 - 0.3 || pz > z1 + 0.3) break
  }
  assert.ok(cell, '找得到一格外露面')
  g.player.teleport(cell.c.x + cell.n[0] * dist, cell.c.z + cell.n[2] * dist, 0)
  aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  return cell
}
function shoot(cell, hold = 0, after = 0.6) {
  const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  T.run(g, 2 / 60, () => aim())
  T.run(g, Math.max(1 / 60, hold), inp => { inp.fire = true; aim() })
  T.run(g, after, () => aim())
}
/** 按一下技能键（≈ TouchPad 通用技能键 / 电脑 Q）；先瞄两帧（刚 teleport 时手上模型 / 枪口还在上一帧的位置） */
function skill(cell) {
  if (cell) T.run(g, 2 / 60, () => aimAt(g, cell.c.x, cell.c.y, cell.c.z))
  T.run(g, 1 / 60, inp => { inp.press.skill = true; if (cell) aimAt(g, cell.c.x, cell.c.y, cell.c.z) })
}
const W = id => TowerArsenal.get(id)
const owned = id => TowerSave.hasWeapon(id)
async function equipAt(id, lv, floor = 7) {
  TowerSave.ownWeapon(id, false)
  TowerSave.setWeaponLevel(id, lv)
  await startFloor(floor)
  Tower.equipWeapon(id)
  T.run(g, 0.2)
  await settle() // .glb 第一次装备时才读（懒加载）
  T.run(g, 0.2)
  assert.equal(g.tools.current().id, id, `装上 ${id}`)
  g.tools.resetTowerCooldowns()
  g.skillCds.clear()
  W(id).Clear()
}
/** 跑到这把武器的持续体结束（最多 sec 秒） */
function runUntilIdle(id, sec = 15) {
  for (let t = 0; t < sec && W(id).HasActive(); t += 0.25) T.run(g, 0.25)
  return !W(id).HasActive()
}

// ---------------------------------------------------------------- 1. 注册表
cb.onHomeTower()
await settle()
T.run(g, 0.3)
const SKILL = { black_hole: ['黑洞', 6, '脉冲'], airstrike: ['空袭', 9, '点射'], tornado: ['龙卷风', 12, '风刃'], nuke: ['核爆', 30, '投雷'] }
{
  assert.equal(TowerArsenal.all().length, 9)
  for (const id of TowerArsenal.ids()) assert.ok(arsenalPorted(id) && towerSuperPorted(id), `${id} 已移植`)
  for (const id of IDS) {
    const w = W(id)
    for (const fn of ['Fire', 'Skill', 'Update', 'HasActive', 'Release', 'Clear', 'SkillCooldown', 'BuildView']) assert.equal(typeof w[fn], 'function', `${id}.${fn}`)
    const [label, cd, verb] = SKILL[id]
    assert.deepEqual([w.tool.skill.label, w.tool.skill.cd], [label, cd], `${id} 大招 ${label} ${cd} 秒`)
    assert.equal(w.tool.verb, verb, `${id} 出手键动词 ${verb}`)
    assert.equal(State.toolDef(id).skill.label, label, `${id} 工具定义带大招（技能键 / 电脑按钮）`)
  }
  assert.equal(W('airstrike').tool.barLabel, '空袭标', '空袭信标工具栏短名')
  console.log('  注册表：9 把都已移植；M4b 四把双模（黑洞 6 / 空袭 9 / 龙卷风 12 / 核爆 30 秒）、动词 脉冲 / 点射 / 风刃 / 投雷 ✓')
}

// ---------------------------------------------------------------- 2. 解锁：超武面板视频解锁三分支、Boss 卡、失败卡试用、不支持视频、免广告卡不覆盖
{
  TowerSave.data.best = 60
  await startFloor(5)
  Tower.openPrep()
  g.tower.openSuper(true)
  T.run(g, 0.1)
  let v = view()
  const row = id => v.towerPrep.super.rows.find(r => r.id === id)
  for (const id of IDS) assert.ok(row(id), `超武面板有 ${id}`)
  assert.equal(row('black_hole').watch.visible, false, '第 70 层首领没打过：没有视频解锁')
  assert.equal(Tower.watchWeaponUnlock('black_hole'), false, '没打过首领层不能看')
  TowerSave.data.best = 120
  T.run(g, 0.05)
  g.tower.prepRev++
  v = view()
  for (const id of IDS) assert.ok(row(id).watch.visible && row(id).watch.text === '视频解锁', `${id}：首领已击破 → 视频解锁按钮`)
  const counts = () => JSON.stringify(State.ads.counts)
  const unlock = async (id, mode) => {
    T.setAd(mode)
    const c0 = counts()
    cb.onTowerSuperAction('watch', id)
    await settle()
    T.run(g, 0.05)
    return { owned: owned(id), counted: counts() !== c0 }
  }
  for (const mode of ['fail', 'none']) {
    const r = await unlock('black_hole', mode)
    assert.deepEqual([r.owned, r.counted], [false, false], `解锁 ${mode === 'fail' ? '关闭' : '失败'}：不发奖、不计次 ${JSON.stringify(r)}`)
  }
  // 免广告卡不覆盖爬塔点位：有卡也要看视频（视频失败照样拿不到）
  T.adFree = true
  {
    const r = await unlock('black_hole', 'none')
    assert.equal(r.owned, false, '免广告卡不覆盖 tower_weapon：视频失败照样不给')
  }
  T.adFree = false
  const ok = await unlock('black_hole', 'ok')
  assert.deepEqual([ok.owned, ok.counted], [true, true], '解锁看完：永久拥有、计次')
  assert.equal(TowerSave.data.equipped, 'black_hole', '看完直接装上')
  assert.ok(!g.hud.log.some(t => t.text === '暂未实装'), '不再提示「暂未实装」')
  // 不支持激励视频：看视频按钮不出、字样不出、点了也不拉视频
  const keep = AdService.provider
  AdService.provider = null
  g.tower.prepRev++
  v = view()
  for (const id of ['airstrike', 'tornado', 'nuke']) {
    assert.equal(row(id).watch.visible, false, `不支持视频：${id} 视频解锁按钮不出`)
    assert.equal(row(id).stat, '', `不支持视频：${id}「可看视频…」字样不出`)
  }
  {
    const sv = v.towerPrep.super
    const shown = [sv.intro || '', sv.note || '', ...sv.rows.flatMap(r => [r.stat, r.desc, r.lv, r.watch.visible ? r.watch.text : '', r.act.visible ? r.act.text : ''])]
    assert.ok(!shown.some(t => t.includes('看视频') || t.includes('视频解锁')), '不支持视频：超武面板看得见的字里没有「看视频」')
  }
  cb.onTowerSuperAction('watch', 'nuke')
  await settle()
  assert.ok(!owned('nuke'), '不支持视频：点了也拿不到（不给替代）')
  AdService.provider = keep
  g.tower.backFromSuper()
  g.tower.prepAction('close')
  T.run(g, 0.1)

  // Boss 卡：第 90 层通关 → 「解锁空袭信标」看完到手（第 110 / 120 层同理：龙卷风 / 核爆弹）
  T.setAd('ok')
  if (TowerSave.data.weapons) delete TowerSave.data.weapons.airstrike
  TowerSave.data.equipped = 'tower_hammer'
  await startFloor(90)
  Tower.onReached()
  T.run(g, 0.1)
  v = view()
  assert.ok(v.towerCards.winOpen && v.towerCards.win.weaponBtn.visible, '第 90 层 Boss 卡有解锁按钮')
  assert.ok(v.towerCards.win.weaponBtn.text.startsWith('解锁') && v.towerCards.win.weaponBtn.text.includes('空袭'), `Boss 卡：${v.towerCards.win.weaponBtn.text}`)
  cb.onTowerCard('winWeapon')
  await settle()
  T.run(g, 0.1)
  assert.ok(owned('airstrike'), 'Boss 卡看完：空袭信标到手')
  // 失败卡「试用」：最高 120 层、只差龙卷风 / 核爆 → 试用龙卷风
  TowerCards.closeAll()
  for (const id of TowerArsenal.ids()) if (!['tornado', 'nuke'].includes(id)) TowerSave.ownWeapon(id, false)
  for (const id of ['ad_pulse', 'ad_rocket', 'ad_plasma']) TowerSave.ownWeapon(id, false)
  for (const id of ['tornado', 'nuke']) if (TowerSave.data.weapons) delete TowerSave.data.weapons[id]
  const next = Tower.nextLockedSuperWeapon()
  assert.equal(next && next.id, 'tornado', `下一把没拥有的超武是龙卷风（${next && next.id}）`)
  await startFloor(6)
  TowerSave.data.consecFails = 1
  if (TowerSave.data.adUsed) TowerSave.data.adUsed = {}
  Tower.onTimeout()
  T.run(g, 0.1)
  v = view()
  assert.ok(v.towerCards.failOpen && v.towerCards.fail.trialBtn.visible, '失败卡有「试用」')
  cb.onTowerCard('failTrial')
  await settle()
  T.run(g, 0.5)
  assert.equal(Tower.trialWeapon(), 'tornado', '试用龙卷风')
  assert.equal(g.tools.current().id, 'tornado', '重开本层手上就是龙卷风')
  console.log('  解锁：首领层没打不能看、看完拥有并装上、关闭 / 失败不发奖不计次、免广告卡不覆盖、不支持视频按钮和字样不出、Boss 卡「解锁空袭信标」、失败卡「试用龙卷风」✓')
}

// ---------------------------------------------------------------- 3. 模型
{
  const MAIN = { black_hole: ['purple_dark', [0.11, 0.06, 0.18]], airstrike: ['sand', [0.78, 0.60, 0.24]], tornado: ['teal_metal', [0.10, 0.56, 0.52]], nuke: ['olive', [0.26, 0.35, 0.16]] }
  for (const id of IDS) {
    await equipAt(id, 1)
    const vm = g.viewModels.get(id)
    assert.ok(vm && !vm.fallback, `${id}：.glb 模型（不是占位）`)
    const m = vm.model
    const names = []
    const walk = n => { names.push(n.name); n.children.forEach(walk) }
    walk(m)
    for (const nm of ['Body', 'Body_Glow', 'Hands', 'muzzle']) assert.ok(names.includes(nm), `${id}：有 ${nm}`)
    const glowNode = m.children.find(c => c.name === 'Body_Glow')
    const ch = glowNode.mesh.parts[0].material.glow
    assert.ok(ch && ch.key === id + '.glow', `${id}：glow 槽走自发光通道`)
    const [slot, rgb] = MAIN[id]
    const bodyMats = m.children.find(c => c.name === 'Body').mesh.parts.map(p => p.material)
    assert.ok(bodyMats.some(mt => near(mt.r, rgb[0], 1e-9) && near(mt.g, rgb[1], 1e-9) && near(mt.b, rgb[2], 1e-9)), `${id}：${slot} 用模块自建调色板 ${rgb}`)
    const hands = m.children.find(c => c.name === 'Hands')
    assert.ok(hands.mesh && hands.mesh.parts.length >= 3, `${id}：两只劳保手套`)
    T.run(g, 0.2)
    const pulse = g.tools.glowPulse()
    const cg = W(id).colors.glow
    assert.ok(near(ch.mult, pulse, 1e-9) && ch.rgb.every((x, i) => near(x, cg[i], 1e-9)), `${id}：glow 每帧 = colors.glow × 呼吸`)
  }
  console.log('  模型：4 把 .glb（Body / Body_Glow / 两只手套 / muzzle）、自建调色板、glow 自发光通道每帧 colors.glow × 呼吸 ✓')
}

// ---------------------------------------------------------------- 4. 每把真打
/** 拦 ctx.Damage 记参数 */
function spyDamage() {
  const calls = []
  const orig = g.arsenal.ctx.Damage
  g.arsenal.ctx.Damage = function (x, y, z, r, d, p, o) { calls.push({ x, y, z, r, d, p, o }); return orig.call(this, x, y, z, r, d, p, o) }
  return { calls, stop() { g.arsenal.ctx.Damage = orig } }
}
const boostOf = (id, isSkill) => {
  const tool = State.toolDef(id)
  const [bd, br] = State.toolBoost(tool)
  const [ud, ur] = State.ultBoost(tool)
  const dm = State.damageMul() * Buffs.damageMul()
  return isSkill ? { dmg: ud * dm, radius: ur } : { dmg: bd * dm, radius: br }
}
const results = {}
frameMax = 0
{
  // 普攻：伤害 / 半径 / 冷却（每把 Lv1）
  for (const id of IDS) {
    await equipAt(id, 1)
    const s0 = g.site.main.solid
    const spy = spyDamage()
    const c = faceWall(id === 'nuke' ? 6 : 5)
    shoot(c, 0, 0)
    let atk = 0
    T.run(g, 1.4, () => { aimAt(g, c.c.x, c.c.y, c.c.z); atk = Math.max(atk, g.atkCd.left) })
    spy.stop()
    const t = W(id).tool, b = boostOf(id, false)
    const first = spy.calls[0]
    assert.ok(first, `${id}：普攻打到墙`)
    assert.ok(near(first.r, t.radius * b.radius) && near(first.d, t.damage * b.dmg), `${id} 普攻：半径 ${first.r.toFixed(2)} = ${t.radius}×${b.radius.toFixed(2)}、伤害 ${first.d.toFixed(1)} = ${t.damage}×${b.dmg.toFixed(2)}`)
    const want = t.cooldown * State.toolCdMul(id) / (Buffs.swingMul() * Tower.swingMul())
    assert.ok(atk > 0.05 && atk <= want + 1e-6, `${id} 普攻冷却 ${t.cooldown} 秒 × ToolCdMul → 攻击键倒计时 ${atk.toFixed(2)}（满 ${want.toFixed(2)}）`)
    assert.ok(g.site.main.solid < s0, `${id} 普攻拆掉了格子`)
    // 按住连发：3 秒里出手次数 = 冷却决定的节奏（冷却从按下算；命中的顿帧会拖慢一点游戏时间，所以下限放一次）
    const f0 = W(id).GetStats().fires
    T.run(g, 3.0, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) })
    const fires = W(id).GetStats().fires - f0
    const expect = 3.0 / want
    assert.ok(fires >= Math.floor(expect) - 1 && fires <= Math.ceil(expect) + 1, `${id} 按住 3 秒出手 ${fires} 次（冷却 ${want.toFixed(2)} 秒 → 约 ${expect.toFixed(1)} 次）`)
    T.run(g, 1.5)
    results[id] = { normal: s0 - g.site.main.solid, fires }
  }

  // 黑洞：大招 3 秒、最后 0.22 秒 u² 压缩、内爆、吸碎渣；Lv10 吸附 8 米、Lv20 冷却 4、Lv30 两个
  {
    await equipAt('black_hole', 1)
    const bh = W('black_hole')
    const c = faceWall(6)
    skill(c)
    const cd = Tower.skillCooldown(State.toolDef('black_hole'))
    assert.ok(near(g.ultCd, cd, 0.05) && near(cd, ultCdOf('black_hole', 6.0)), `黑洞大招冷却 6 秒 × 调参（${g.ultCd.toFixed(2)} / ${cd}）`)
    skill(c)
    // 原版 1c2e7b6（f0f143e）：一分钟以上提示「冷却中 m:ss」，不到一分钟「充能中，还剩N秒」
    const cdTip = g.hud.log.map(t => t.text).filter(t => t.startsWith('充能中') || t.startsWith('冷却中')).pop()
    const cc = Math.ceil(g.ultCd)
    assert.equal(cdTip, cc >= 60 ? `冷却中 ${Math.floor(cc / 60)}:${String(cc % 60).padStart(2, '0')}` : `充能中，还剩${cc}秒`, `冷却中再按：${cdTip}`)
    assert.ok(cdTip.length <= 10, '提示 ≤10 字')
    assert.equal(bh.GetStats().skills, 1, '冷却中没放出去')
    // 种子飞到墙前展开
    let holeT = null, spawnAt = null, compressAt = null, implodeAt = null, pulledChips = 0, coreMin = 9
    const t0 = g.arsenal.time
    for (let k = 0; k < 300 && implodeAt == null; k++) {
      T.run(g, 1 / 60)
      const st = bh._DebugState()
      if (st.holes.length && spawnAt == null) { spawnAt = g.arsenal.time; holeT = st.holes[0] }
      if (st.stats.compressCount && compressAt == null) compressAt = g.arsenal.time
      if (st.stats.implodes && implodeAt == null) implodeAt = g.arsenal.time
      pulledChips = Math.max(pulledChips, Debris.chips.filter(p => p.pullMode === 'sphere').length)
      if (holeT && holeT.core && !st.stats.implodes) coreMin = Math.min(coreMin, holeT.core.scale.x)
    }
    assert.ok(spawnAt != null && implodeAt != null, '黑洞展开 → 内爆')
    assert.ok(near(implodeAt - spawnAt, 3.0, 0.035), `黑洞存在 3 秒（${(implodeAt - spawnAt).toFixed(3)}）`)
    assert.ok(near(implodeAt - compressAt, 0.22, 0.035), `最后 0.22 秒压缩（${(implodeAt - compressAt).toFixed(3)}）`)
    assert.ok(coreMin < 0.62 * 0.35, `压缩到 u² 末端暗核缩到 ${coreMin.toFixed(3)}（0.62 × max(0.14, 1 − 0.84u²)）`)
    assert.ok(near(holeT.attractR, 5.5 * boostOf('black_hole', true).radius), `Lv1 吸附半径 5.5 米（${holeT.attractR.toFixed(2)}）`)
    assert.ok(pulledChips > 0, `黑洞吸碎渣：球形吸附中的碎屑 ${pulledChips}`)
    assert.equal(Debris.pieces.length, 0, '爬塔里碎渣生成即折现（没有可收集碎块）')
    assert.ok(g.arsenal.m4bPeak >= 20, `黑洞特效节点（暗核 / 能量球 / 2 吸积环 / 14 绕行块 / 压缩环）进了 drawFx（峰值 ${g.arsenal.m4bPeak}）`)
    runUntilIdle('black_hole')
    // Lv10 / 20 / 30
    await equipAt('black_hole', 10)
    skill(faceWall(6)); T.run(g, 0.8)
    assert.ok(near(bh._DebugState().holes[0].attractR, 8.0 * boostOf('black_hole', true).radius), 'Lv10 吸附 / 剥蚀范围 8 米')
    runUntilIdle('black_hole')
    await equipAt('black_hole', 20)
    assert.ok(near(Tower.skillCooldown(State.toolDef('black_hole')), ultCdOf('black_hole', 4.0)), 'Lv20 大招冷却 4 秒 × 调参')
    await equipAt('black_hole', 30)
    for (let k = 0; k < 3; k++) { g.skillCds.clear(); skill(faceWall(6)); T.run(g, 0.7) }
    assert.equal(bh.GetStats().maxActiveHoles, 2, 'Lv30 场上最多 2 个黑洞（第 3 个顶掉最老的）')
    assert.ok(bh.GetStats().implodes >= 1, '第 3 个放出去时最老的先内爆')
    runUntilIdle('black_hole')
    results.black_hole.skill = true
  }

  // 空袭：信标 3 秒前不投弹、之后每 0.15 秒一枚、8 枚（Lv10 12 枚）、Lv20 冷却 6、Lv30 巨弹
  {
    await equipAt('airstrike', 1)
    const as = W('airstrike')
    const c = faceWall(8)
    skill(c)
    const t0 = g.arsenal.time - 1 / 60 // 按下那一帧的 Update 已经算进去了
    assert.ok(near(Tower.skillCooldown(State.toolDef('airstrike')), ultCdOf('airstrike', 9.0)), '空袭冷却 9 秒 × 调参')
    const spawnTimes = []
    let last = 0
    for (let k = 0; k < 360 && (as._DebugState().beacons.length || as._DebugState().bombs.length || k < 10); k++) {
      T.run(g, 1 / 60)
      const n = as.GetStats().bombsSpawned
      for (let i = last; i < n; i++) spawnTimes.push(g.arsenal.time - t0)
      last = n
    }
    assert.equal(spawnTimes.length, 8, 'Lv1 一共 8 枚航弹')
    assert.ok(spawnTimes[0] >= 2.98 && spawnTimes[0] <= 3.05, `扔出去 3 秒后才投第一枚（${spawnTimes[0].toFixed(3)}）`)
    const gaps = spawnTimes.slice(1).map((t, i) => t - spawnTimes[i])
    assert.ok(gaps.every(gp => near(gp, 0.15, 0.02)), `每 0.15 秒一枚（${gaps.map(x => x.toFixed(3)).join(' ')}）`)
    assert.equal(as.GetStats().bombsExploded, 8, '8 枚都炸了')
    assert.ok(as.GetStats().warnRingsCreated >= 4 + 8, '立面上 4 个预警圈 + 每枚航弹一个落点圈')
    runUntilIdle('airstrike')
    await equipAt('airstrike', 10)
    skill(faceWall(8)); runUntilIdle('airstrike')
    assert.equal(as.GetStats().bombsExploded, 12, 'Lv10 12 枚')
    await equipAt('airstrike', 20)
    assert.ok(near(Tower.skillCooldown(State.toolDef('airstrike')), ultCdOf('airstrike', 6.0)), 'Lv20 冷却 6 秒 × 调参')
    await equipAt('airstrike', 30)
    skill(faceWall(8)); runUntilIdle('airstrike')
    assert.deepEqual([as.GetStats().bombsExploded, as.GetStats().megaBombsExploded], [13, 1], 'Lv30 12 枚 + 1 枚巨弹')
    results.airstrike.skill = true
  }

  // 龙卷风：沿瞄准方向直行 8 秒（Lv10 12 秒）、3.8 米 / 秒、每 0.25 秒一批、柱高 11.5 米每秒转 420°、Lv20 两个、Lv30 终点爆开
  {
    await equipAt('tornado', 1)
    const tw = W('tornado')
    const c = faceWall(9)
    skill(c)
    assert.ok(near(Tower.skillCooldown(State.toolDef('tornado')), ultCdOf('tornado', 12.0)), '龙卷风冷却 12 秒 × 调参')
    T.run(g, 1.0)
    const cy = tw._DebugState().cyclones[0]
    assert.ok(cy && cy.node, '风柱在场')
    const top = Math.max(...cy.strips.map(s => s.node.position.y))
    assert.ok(top > 9.5 && top <= 11.5, `风带螺旋排到 11.5 米高（最高一条 ${top.toFixed(2)}）`)
    const want = euler(0, (cy.t * 420.0) % 360.0, 0)
    assert.ok(['w', 'x', 'y', 'z'].every(k => near(cy.node.rotation[k], want[k], 1e-9)), '整柱每秒转 420°（只转父节点）')
    assert.ok(near(cy.distMoved, cy.t * 3.8, 1e-6), `3.8 米 / 秒直行（${cy.distMoved.toFixed(2)} 米 / ${cy.t.toFixed(2)} 秒）`)
    assert.equal(cy.batchRuns, Math.floor(cy.t / 0.25 + 1e-6), '每 0.25 秒一批')
    // 切枪：持续体照跑完（HasActive 驱动 Update）
    Tower.equipWeapon('airstrike')
    T.run(g, 0.3)
    assert.equal(g.tools.current().id, 'airstrike')
    assert.ok(tw.HasActive(), '切到空袭信标后龙卷风还在')
    runUntilIdle('tornado')
    const st = tw.GetStats()
    assert.ok(near(st.lastTravelDist, 8 * 3.8, 0.1) && st.batchRuns === 32, `8 秒走完 ${st.lastTravelDist.toFixed(1)} 米、32 批（${st.batchRuns}）`)
    await equipAt('tornado', 10)
    skill(faceWall(9)); runUntilIdle('tornado')
    assert.ok(near(tw.GetStats().lastTravelDist, 12 * 3.8, 0.1) && tw.GetStats().batchRuns === 48, 'Lv10 持续 12 秒（48 批）')
    await equipAt('tornado', 20)
    for (let k = 0; k < 3; k++) { g.skillCds.clear(); skill(faceWall(9)); T.run(g, 0.3) }
    assert.equal(tw.GetStats().maxActiveCyclones, 2, 'Lv20 场上最多 2 个龙卷风')
    runUntilIdle('tornado')
    await equipAt('tornado', 30)
    skill(faceWall(9)); runUntilIdle('tornado')
    assert.equal(tw.GetStats().endBursts, 1, 'Lv30 结束时终点爆开')
    results.tornado.skill = true
  }

  // 核爆：闪白 + 慢动作、0.4 秒内由内向外 5 圈、蘑菇云 2.1 秒、冲击波 R 12（Lv20 16）、Lv10 冷却 22、Lv30 二次冲击波
  {
    await equipAt('nuke', 1)
    const nk = W('nuke')
    const c = faceWall(10)
    skill(c)
    assert.ok(near(Tower.skillCooldown(State.toolDef('nuke')), ultCdOf('nuke', 30.0)), '核爆冷却 30 秒 × 调参')
    let detonAt = null, flash = null, cloudGoneAt = null, cloudSeen = false, w1Max = 0
    for (let k = 0; k < 400; k++) {
      T.run(g, 1 / 60)
      const st = nk._DebugState()
      if (st.stats.nukesDetonated && detonAt == null) {
        detonAt = g.arsenal.time
        flash = { ...g.hud.flash }
      }
      if (st.clouds.length) {
        cloudSeen = true
        const cl = st.clouds[0]
        w1Max = Math.max(w1Max, cl.wave1.scale.x)
      }
      if (cloudSeen && !st.clouds.length && cloudGoneAt == null) { cloudGoneAt = g.arsenal.time; break }
    }
    const s = nk.GetStats()
    assert.ok(detonAt != null, '核弹落地引爆')
    assert.ok(flash && flash.dur > 0.3 && flash.dur <= 0.35 && flash.alpha > 0.7, `闪白 0.34 秒（${flash && flash.dur}，不透明度 ${flash && flash.alpha}）`)
    assert.equal(s.ringsProcessed, 5, '由内向外 5 圈')
    assert.ok(s.lastNukeDuration <= 0.40 + 1 / 60 + 1e-6, `0.4 秒内分圈结算完（${s.lastNukeDuration.toFixed(3)} 秒）`)
    assert.ok(s.maxSingleFrameKilled <= 3000, `核爆单帧 ≤ 3000 格（${s.maxSingleFrameKilled}）`)
    assert.ok(near(cloudGoneAt - detonAt, 2.1, 0.03), `蘑菇云 2.1 秒（${(cloudGoneAt - detonAt).toFixed(3)}）`)
    assert.ok(near(w1Max, 12 * boostOf('nuke', true).radius, 0.5), `冲击波扩到 R 12（${w1Max.toFixed(2)}）`)
    assert.ok(s.lastNukeKilled > 500, `一发拆掉 ${s.lastNukeKilled} 格`)
    runUntilIdle('nuke')
    await equipAt('nuke', 10)
    assert.ok(near(Tower.skillCooldown(State.toolDef('nuke')), ultCdOf('nuke', 22.0)), 'Lv10 冷却 22 秒 × 调参')
    await equipAt('nuke', 20)
    skill(faceWall(10))
    for (let k = 0; k < 200 && !nk._DebugState().blasts.length; k++) T.run(g, 1 / 60)
    assert.ok(near(nk._DebugState().blasts[0].radius, 16 * boostOf('nuke', true).radius), 'Lv20 毁伤半径 16 米')
    runUntilIdle('nuke')
    await equipAt('nuke', 30)
    skill(faceWall(10)); runUntilIdle('nuke')
    assert.equal(nk.GetStats().secondWaves, 1, 'Lv30 二次冲击波')
    // 普攻手雷在核爆结算期间同时扔：共享单帧预算
    await equipAt('nuke', 30, 8)
    const c2 = faceWall(9)
    skill(c2)
    for (let k = 0; k < 200 && !nk._DebugState().blasts.length; k++) T.run(g, 1 / 60)
    g.tools.resetTowerCooldowns(); shoot(c2, 0, 0.1); g.tools.resetTowerCooldowns(); shoot(c2, 0, 0.1)
    runUntilIdle('nuke')
    assert.ok(nk.GetStats().maxSingleFrameKilled <= 3000, '核爆 + 手雷同时：单帧 ≤ 3000')
    results.nuke.skill = true
  }
  assert.ok(frameMax <= 3000, `M4b 出手期间每帧掉落 / 打碎 ≤ 3000 格（峰值 ${frameMax}）`)
  console.log(`  4 把真打：普攻伤害 / 半径 / 冷却、大招冷却 / 充能中、黑洞 3 秒 + 0.22 秒压缩 + 吸碎渣、空袭 3 秒后每 0.15 秒 8 / 12 枚 + 巨弹、龙卷风 3.8 米 / 秒 · 420°/秒 · 每 0.25 秒一批、核爆闪白 + 0.4 秒 5 圈 + 蘑菇云 2.1 秒 + R 12 / 16、Lv10 / 20 / 30、切枪照跑；每帧峰值 ${frameMax} 格 ✓`)
}

// ---------------------------------------------------------------- 5. Boss 层 60%：四把大招各自封顶
{
  const lost = {}
  for (const id of IDS) {
    await equipAt(id, 30, 10)
    assert.equal(TowerTune.kind(Tower.displayFloor()), 'boss')
    const main = g.site.main
    const start = main.solid
    let quota = null
    const c = faceWall(id === 'nuke' ? 10 : (id === 'tornado' ? 9 : 7))
    skill(c)
    for (let k = 0; k < 60 && !quota; k++) { T.run(g, 1 / 60); quota = ArsenalShared.bossQuota() }
    assert.ok(quota, `${id}：Boss 层开到配额`)
    const cap = quota.cap
    assert.ok(Math.abs(cap - Math.floor(start * 0.6)) <= Math.max(2, start * 0.02), `${id}：配额 ${cap} ≈ 剩余 ${start} × 60%`)
    runUntilIdle(id, 20)
    T.run(g, 3) // 分帧塌落 / 碎块落地收尾
    lost[id] = start - main.solid
    assert.ok(quota.used <= cap, `${id}：配额用量 ${quota.used} ≤ ${cap}`)
    assert.ok(lost[id] <= cap + 1, `${id}：Boss 层大招打掉 ${lost[id]} 格 ≤ 60%（${cap}）`)
    assert.equal(ArsenalShared.bossOwnerCount(), 0, `${id}：大招结束、配额句柄放掉`)
  }
  console.log(`  Boss 层（第 10 层）四把 Lv30 大招各自 ≤ 60%：${IDS.map(id => `${id} ${lost[id]}`).join('、')} ✓`)
}

// ---------------------------------------------------------------- 6. 换层清理、提示、退塔
{
  await equipAt('tornado', 1)
  skill(faceWall(9))
  T.run(g, 0.5)
  await equipAt('black_hole', 1, 7)
  // equipAt 里换层：龙卷风持续体 / 特效节点清掉
  assert.equal(W('tornado').HasActive(), false, '换层：龙卷风清掉')
  skill(faceWall(6))
  T.run(g, 0.6)
  assert.ok(g.arsenal.m4bScene.root.children.length > 0)
  await startFloor(8)
  assert.equal(W('black_hole').HasActive(), false, '换层：黑洞清掉')
  assert.equal(g.arsenal.m4bScene.root.children.length, 0, '换层：特效节点清掉')
  assert.equal(ArsenalSettle.jobs().length, 0, '换层：分帧队列清空')
  assert.deepEqual(longTips, [], `局内提示都不超过 10 个字：${longTips.join(' / ')}`)
  Tower.exit()
  await settle()
  T.run(g, 0.3)
  assert.equal(Tower.active(), false)
  assert.equal(g.arsenal.m4bScene.root.children.length, 0)
  console.log('  换层 / 退塔清持续体、特效节点、队列；局内提示 ≤10 字 ✓')
}
console.log('game-tower-m4b：4 把双模清屏超武（解锁三分支 / 不支持视频 / 模型 / 普攻 / 大招 / 持续体 / 强化 / 每帧 3000 / Boss 60%）全部通过')
