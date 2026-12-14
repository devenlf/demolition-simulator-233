// 主循环整局（NullWorld）：爬塔 M4a「超级武器框架 + 5 把单发超武」（原版 2bf27d7，TOWER-PLAN §8 M4 行）：
//   1. 注册表：9 个模块照常加载，5 把（链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机）已移植（M4b 四把另见 game-tower-m4b）
//   2. 解锁只能看视频（tower_weapon）：超武面板「视频解锁」看完 → 永久拥有并装备；关闭 / 失败不发奖不计次；首领层没打通不能看；
//      Boss 通关卡「解锁<短名>」、失败卡战前助推「试用<武器>」对这 5 把打通；不支持激励视频时按钮 / 字样不出、不拉视频
//   3. 每把装上真打：第一人称模型（.glb：Body / Body_Glow / 手套 / muzzle，原版调色板，glow 走自发光通道、每帧 colors.glow × 呼吸）、
//      普攻伤害 / 特效 / 冷却（× 单武器 ToolCdMul）、Lv10 / 20 / 30 强化（链锤跳 6 次 / 落雷 / 不衰减，集束枪弹匣 10 / 引信 0.5 / 连爆 3 米，
//      链枷 3 米 / 双球 / 收回冲击波，轨道炮 2 米 / 蓄力 0.8 / 末端爆裂，打桩机 14 米 / 冷却 2.5 / 两次余震）、集束枪准星「粘弹 n/m」
//   4. 分帧塌落：爬塔里塌落 / 范围伤害进超武队列，每帧掉落 ≤ 3000 格；Boss 层大招配额 60%（ArsenalShared + ctx，配额用完截断、碎块落地砸击也算进配额）
//   5. 出错自动停用（模块抛错 → 停用、配额作废、主循环照跑）；换层 / 退塔清持续体（粘弹 / 残影 / 队列）
//   6. 局内提示 ≤10 字
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'
import { readWeaponGlb } from './_glb.mjs'
import { aimAt as aimAtBot, findFaceCell } from './_bot.mjs'

{ let s0 = 4321; Math.random = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 } }
const T = await loadGame([
  'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/tower/arsenal-frame', 'assets/scripts/game/tower/arsenal/settle',
  'assets/scripts/game/tower/arsenal/index', 'assets/scripts/game/tower/arsenal/view',
])
const M = T.M
const { State, UiGlue, Tower, TowerSave, TowerTune, TowerFx, TowerCards, AdService, TowerArsenal, ArsenalFrame, ArsenalShared, ArsenalSettle, arsenalPorted,
  towerSuperPorted, Collapse } = M
const IDS = ['chain_hammer', 'cluster_gun', 'flail', 'railgun', 'quake_piler']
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
const rnd = (() => { let s = 29; return () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 2147483648 } })()
function aimAt(gg, x, y, z) { gg.player.stun = 0; aimAtBot(gg, x, y, z) }

// 每帧掉落 / 打碎格数的峰值（超武出手期间）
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
/** 站到主楼一格外露面前 dist 米、对准（站位落在楼里就换一格） */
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
/** 按住 hold 秒（0 = 点一下）再等 after 秒，跟着瞄准 */
function shoot(cell, hold = 0, after = 0.6) {
  const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  T.run(g, Math.max(1 / 60, hold), inp => { inp.fire = true; aim() })
  T.run(g, after, () => aim())
}
const W = id => TowerArsenal.get(id)
const owned = id => TowerSave.hasWeapon(id)

// ---------------------------------------------------------------- 1. 注册表
cb.onHomeTower()
await settle()
T.run(g, 0.3)
{
  assert.equal(TowerArsenal.all().length, 9, '9 个超级武器模块都注册了')
  for (const id of IDS) {
    assert.ok(arsenalPorted(id) && towerSuperPorted(id), `${id} 已移植`)
    const w = W(id)
    assert.ok(typeof w.Fire === 'function' && typeof w.Clear === 'function', `${id} 有 Fire / Clear`)
    assert.equal(w.tool.power, 6)
    assert.equal(w.tool.loadCap, true)
  }
  for (const id of ['black_hole', 'airstrike', 'tornado', 'nuke']) assert.ok(arsenalPorted(id) && towerSuperPorted(id), `${id} 已移植（M4b）`)
  assert.equal(W('flail').tool.hold, true, '链枷是按住型')
  assert.equal(W('railgun').tool.charge, 1.2, '轨道炮蓄力 1.2 秒')
  console.log('  注册表：9 个模块都已移植（M4a 5 把 + M4b 4 把）✓')
}

// ---------------------------------------------------------------- 2. 解锁（tower_weapon 看视频）三分支 + 不支持视频
{
  TowerSave.data.best = 25
  await startFloor(5)
  Tower.openPrep()
  g.tower.openSuper(true)
  T.run(g, 0.1)
  let v = view()
  const row = id => v.towerPrep.super.rows.find(r => r.id === id)
  assert.ok(row('chain_hammer'), '超武面板有链锤')
  assert.equal(row('chain_hammer').watch.visible, false, '第 30 层首领没打过：没有视频解锁')
  assert.equal(Tower.watchWeaponUnlock('chain_hammer'), false, '没打过首领层不能看')
  TowerSave.data.best = 100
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
    const r = await unlock('chain_hammer', mode)
    assert.deepEqual([r.owned], [false], `解锁 ${mode === 'fail' ? '关闭' : '失败'}：不发奖 ${JSON.stringify(r)}`)
  }
  assert.ok(!g.hud.log.some(t => t.text === '暂未实装'), '这 5 把不再提示「暂未实装」')
  const ok = await unlock('chain_hammer', 'ok')
  assert.deepEqual([ok.owned, ok.counted], [true, true], `解锁看完：永久拥有、计次 ${JSON.stringify(ok)}`)
  assert.equal(TowerSave.data.equipped, 'chain_hammer', '看完直接装上')
  // 不支持激励视频：看视频按钮不出、字样不出
  const keep = AdService.provider
  AdService.provider = null
  g.tower.prepRev++
  v = view()
  assert.equal(row('cluster_gun').watch.visible, false, '不支持视频：视频解锁按钮不出')
  assert.equal(row('cluster_gun').stat, '', '不支持视频：「可看视频…」字样不出')
  {
    const sv = v.towerPrep.super
    const shown = [sv.intro || '', sv.note || '', ...sv.rows.flatMap(r => [r.stat, r.desc, r.lv, r.watch.visible ? r.watch.text : '', r.act.visible ? r.act.text : ''])]
    assert.ok(!shown.some(t => t.includes('看视频') || t.includes('视频解锁')), '不支持视频：超武面板看得见的字里没有「看视频」：' + shown.filter(t => t.includes('视频')).join(' / '))
  }
  AdService.provider = keep
  g.tower.backFromSuper()
  g.tower.prepAction('close')
  T.run(g, 0.1)
  console.log('  解锁：首领层没打不能看、看完拥有并装上、关闭 / 失败不发奖、不支持视频按钮和字样不出 ✓')
}

// ---------------------------------------------------------------- 3. Boss 通关卡「解锁<短名>」、失败卡「试用<武器>」
{
  T.setAd('ok')
  // Boss 卡：第 30 层通关 → 解锁链锤（先把链锤收回成没拥有）
  if (TowerSave.data.weapons) delete TowerSave.data.weapons.chain_hammer
  TowerSave.data.equipped = 'tower_hammer'
  assert.ok(!owned('chain_hammer'))
  await startFloor(30)
  g.crumbleTowerRest(); Tower.onReached()
  T.run(g, 0.1)
  let v = view()
  assert.ok(v.towerCards.winOpen && v.towerCards.win.weaponBtn.visible, 'Boss 通关卡有解锁按钮')
  assert.equal(v.towerCards.win.weaponBtn.text, '解锁链锤', 'Boss 卡：解锁 + 武器短名')
  cb.onTowerCard('winWeapon')
  await settle()
  T.run(g, 0.1)
  assert.ok(owned('chain_hammer'), 'Boss 卡看完：链锤到手')
  // 失败卡「试用」：最高 60 层、没有集束枪 → 战前助推试用集束枪
  TowerCards.closeAll()
  TowerSave.data.best = 60
  for (const id of ['cluster_gun', 'flail', 'railgun', 'quake_piler']) if (TowerSave.data.weapons) delete TowerSave.data.weapons[id]
  for (const id of ['ad_pulse', 'ad_rocket', 'ad_plasma']) TowerSave.ownWeapon(id, false) // M2 那三把先拿着（解锁层更低，会排在前面）
  const next = Tower.nextLockedSuperWeapon()
  assert.ok(next && IDS.includes(next.id), `下一把没拥有的超武是 M4a 的（${next && next.id}）`)
  await startFloor(6)
  TowerSave.data.consecFails = 1
  if (TowerSave.data.adUsed) TowerSave.data.adUsed = {}
  Tower.onTimeout()
  T.run(g, 0.1)
  v = view()
  assert.ok(v.towerCards.failOpen && v.towerCards.fail.trialBtn.visible, '失败卡有「试用」')
  assert.ok(v.towerCards.fail.trialBtn.text.includes(TowerTune.weaponShortName(next.id)), `试用按钮带武器名：${v.towerCards.fail.trialBtn.text}`)
  cb.onTowerCard('failTrial')
  await settle()
  T.run(g, 0.5)
  assert.equal(Tower.trialWeapon(), next.id, '试用武器就是它')
  assert.equal(g.tools.current().id, next.id, '重开本层手上就是试用武器')
  console.log(`  Boss 卡「解锁链锤」看完到手；失败卡「试用${TowerTune.weaponShortName(next.id)}」看完重开本层直接拿在手上 ✓`)
}

// ---------------------------------------------------------------- 4. 5 把装上真打
const lvEffects = {}
async function equipAt(id, lv, floor = 7) {
  TowerSave.ownWeapon(id, false)
  TowerSave.setWeaponLevel(id, lv)
  await startFloor(floor)
  Tower.equipWeapon(id)
  T.run(g, 0.2)
  await settle() // .glb 第一次装备时才读（懒加载）：读到之前是占位模型
  T.run(g, 0.2)
  assert.equal(g.tools.current().id, id, `装上 ${id}`)
  g.tools.resetTowerCooldowns()
}
{
  // 模型 + glow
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
    const spec = W(id).viewSpec
    const bodyMats = m.children.find(c => c.name === 'Body').mesh.parts.map(p => p.material)
    const main = bodyMats.find(mt => Math.abs(mt.r - spec.mainRgb[0]) < 1e-9 && Math.abs(mt.g - spec.mainRgb[1]) < 1e-9 && Math.abs(mt.b - spec.mainRgb[2]) < 1e-9)
    assert.ok(main, `${id}：主色槽 ${spec.mainSlot} 用原版调色板 ${spec.mainRgb}`)
    T.run(g, 0.2)
    const pulse = g.tools.glowPulse()
    const cg = W(id).colors.glow
    assert.ok(Math.abs(ch.mult - pulse) < 1e-9 && ch.rgb.every((x, i) => Math.abs(x - cg[i]) < 1e-9), `${id}：glow 每帧 = colors.glow × 呼吸（${pulse.toFixed(2)}）`)
    assert.ok(pulse > 0.75 && pulse < 1.35, '待机呼吸 1.05 ± 0.25')
  }
  console.log('  模型：5 把 .glb（Body / Body_Glow / 手套 / muzzle）、原版调色板、glow 自发光通道每帧 colors.glow × 呼吸 ✓')

  frameMax = 0
  // 链锤：普攻 + 跳电弧；Lv10 6 跳、Lv20 每 5 击落雷、Lv30 不衰减
  {
    const res = {}
    for (const lv of [1, 10, 20, 30]) {
      await equipAt('chain_hammer', lv)
      W('chain_hammer').Clear()
      const w = g.site.main, s0 = w.solid
      let maxJumps = 0, thunder = false, ratios = null
      for (let k = 0; k < 14 && W('chain_hammer')._DebugState().hitCount < 5; k++) {
        const c = faceWall(4)
        g.tools.resetTowerCooldowns()
        shoot(c, 0, 0.55)
        const st = W('chain_hammer')._DebugState()
        maxJumps = Math.max(maxJumps, st.lastShot.jumps)
        if (st.lastShot.thunder) thunder = true
        if (st.lastShot.jumpDmgs.length >= 2) ratios = st.lastShot.jumpDmgs[1] / st.lastShot.jumpDmgs[0]
      }
      res[lv] = { gone: s0 - w.solid, maxJumps, thunder, ratio: ratios }
    }
    assert.ok(res[1].gone > 0 && res[1].maxJumps <= 4 && res[1].maxJumps >= 1 && !res[1].thunder, `链锤 Lv1：普攻打碎 + 最多 4 跳 ${JSON.stringify(res[1])}`)
    assert.ok(Math.abs(res[1].ratio - 0.82) < 1e-9, '链锤 Lv1：跳跃伤害每跳 × 0.82')
    assert.ok(res[10].maxJumps > 4 && res[10].maxJumps <= 6, `链锤 Lv10：6 跳 ${JSON.stringify(res[10])}`)
    assert.ok(res[20].thunder && !res[10].thunder, '链锤 Lv20：每 5 击落雷')
    assert.ok(Math.abs(res[30].ratio - 1) < 1e-9, '链锤 Lv30：跳跃不衰减')
    lvEffects.chain_hammer = res
  }
  // 集束枪：粘弹 1 秒起爆、连环；Lv10 弹匣 10、Lv20 引信 0.5、Lv30 连爆 3 米；打空装弹；准星文字
  {
    await equipAt('cluster_gun', 1)
    const cg = W('cluster_gun')
    cg.Clear()
    T.run(g, 0.05)
    assert.equal(g.aim.text, '粘弹 6/6', '准星：粘弹 6/6')
    const c = faceWall(5)
    const s0 = g.site.main.solid
    for (let k = 0; k < 6; k++) { g.tools.resetTowerCooldowns(); shoot(c, 0, 0.3) }
    let st = cg._DebugState()
    assert.ok(st.reloading, '打满 6 发进入装弹')
    assert.equal(g.aim.text, '装弹中')
    g.tools.resetTowerCooldowns()
    shoot(c, 0, 0.1)
    assert.ok(g.hud.log.some(t => t.text === '装弹中'), '装弹中再按：提示「装弹中」')
    T.run(g, 1.6)
    st = cg._DebugState()
    assert.ok(st.detonations >= 6 && !st.reloading && st.ammo === 6, `1 秒后起爆、连爆、装好弹 ${JSON.stringify({ d: st.detonations, c: st.chainDetonations, ammo: st.ammo })}`)
    assert.ok(g.site.main.solid < s0, '集束枪打碎了墙')
    assert.ok(st.chainDetonations >= 1, '相邻 2 米连环引爆')
    // 粘弹模型挂在 ArsenalFxRoot（世界模型）。前面 6 发起爆后原来瞄的那格可能已经没了（分帧塌落按墙钟预算，机器忙时塌得慢、快时塌得多），
    // 重新找一格还在的外露面再打，不然粘弹会从洞里穿过去、贴不上（全量并行跑测试时偶发失败）
    T.run(g, 1.0)
    const c2 = faceWall(5)
    g.tools.resetTowerCooldowns()
    shoot(c2, 0, 0.05)
    // 前面塌方触发的顿帧 / 慢动作还没过时游戏时间走得慢，粘弹飞到墙上要多等几帧：一小步一小步推进，贴上就停（引信 1 秒，等不到起爆）
    for (let k = 0; k < 40 && g.arsenal.fxRoot.count() === 0; k++) T.run(g, 0.05, () => aimAt(g, c2.c.x, c2.c.y, c2.c.z))
    assert.equal(g.arsenal.fxRoot.count(), 1, '贴上的粘弹有模型')
    const bomb = g.arsenal.fxRoot.node.children[0]
    const core = bomb.children.find(n => n.name === 'Core')
    assert.ok(core.part.material.glow && core.part.material.glow.key === 'cluster_gun.bomb', '粘弹发光核：不透明自发光（原版 Mat.Glow 1.55 的问题按不透明处理）')
    T.run(g, 2.5) // 起爆的顿帧 / 塌方慢动作会拖慢游戏时间
    assert.equal(g.arsenal.fxRoot.count(), 0, '起爆后模型删掉')
    await equipAt('cluster_gun', 10); cg.Clear(); T.run(g, 0.05)
    assert.equal(g.aim.text, '粘弹 10/10', 'Lv10 弹匣 10')
    await equipAt('cluster_gun', 20); cg.Clear()
    shoot(faceWall(5), 0, 0.2)
    assert.equal(cg._DebugState().bombs[0].maxFuse, 0.5, 'Lv20 引信 0.5 秒')
    await equipAt('cluster_gun', 30); cg.Clear()
    shoot(faceWall(5), 0, 0.2)
    assert.equal(cg._DebugState().bombs[0].chainRadius, 3.0, 'Lv30 连爆 3 米')
    T.run(g, 1.0)
  }
  // 链枷：按住挥出去打一遍、松手收回再打一遍；Lv10 球径 3、Lv20 双球、Lv30 收回冲击波
  {
    const fl = W('flail')
    const res = {}
    for (const lv of [1, 10, 20, 30]) {
      await equipAt('flail', lv)
      fl.Clear()
      const dmgR = []
      const orig = g.arsenal.ctx.Damage
      g.arsenal.ctx.Damage = function (x, y, z, r, d, p, o) { dmgR.push(r); return orig.call(this, x, y, z, r, d, p, o) }
      const s0 = g.site.main.solid
      const c = faceWall(2.2)
      shoot(c, 1.2, 1.2)
      g.arsenal.ctx.Damage = orig
      const st = fl._DebugState()
      res[lv] = { fwd: st.forwardSweeps, ret: st.returnSweeps, shock: st.shockwaves, gone: s0 - g.site.main.solid, rMax: Math.max(...dmgR), n: dmgR.length }
    }
    assert.ok(res[1].fwd === 1 && res[1].ret === 1 && res[1].gone > 0, `链枷：按住挥出去一遍、松手收回一遍 ${JSON.stringify(res[1])}`)
    assert.ok(res[1].n === 8 && Math.abs(res[1].rMax / 2.5 - Math.round(res[1].rMax / 2.5 * 100) / 100) < 1, '链枷 Lv1：两遍各 4 点')
    assert.ok(res[10].rMax > res[1].rMax, `链枷 Lv10：球径变大 ${res[1].rMax.toFixed(2)} → ${res[10].rMax.toFixed(2)}`)
    assert.equal(res[20].n, 16, '链枷 Lv20：双球（每点多一球）')
    assert.ok(res[30].shock === 1 && res[30].n === 17, `链枷 Lv30：收回冲击波 ${JSON.stringify(res[30])}`)
    lvEffects.flail = res
  }
  // 轨道炮：蓄力（Lv20 0.8 秒）、隧道（Lv10 2 米）、每 4 米横切、Lv30 末端爆裂
  {
    const rg = W('railgun')
    const res = {}
    for (const lv of [1, 10, 20, 30]) {
      await equipAt('railgun', lv)
      rg.Clear()
      const s0 = g.site.main.solid
      const c = faceWall(6)
      shoot(c, 1.3, 0.6)
      const st = rg._DebugState()
      res[lv] = { gone: s0 - g.site.main.solid, tw: st.baseTunnelW, trans: st.transverseCount, end: st.endBlast, charge: rg.tool.charge }
    }
    assert.ok(res[1].gone > 0 && res[1].tw === 1.5 && res[1].trans >= 1 && res[1].charge === 1.2, `轨道炮 Lv1：隧道 1.5 米 + 横切 ${JSON.stringify(res[1])}`)
    assert.equal(res[10].tw, 2.0, '轨道炮 Lv10：隧道 2 米')
    assert.equal(res[20].charge, 0.8, '轨道炮 Lv20：蓄力 0.8 秒')
    assert.ok(res[30].end && !res[20].end, '轨道炮 Lv30：末端二次爆裂')
    lvEffects.railgun = res
  }
  // 打桩机：底层承重；Lv10 半径 14、Lv20 冷却 2.5、Lv30 两次余震；冷却 × ToolCdMul（攻击键倒计时）
  {
    const qp = W('quake_piler')
    const res = {}
    for (const lv of [1, 10, 20, 30]) {
      await equipAt('quake_piler', lv)
      qp.Clear()
      const s0 = g.site.main.solid
      const c = faceWall(2)
      shoot(c, 0, 0.5)
      const atk = g.atkCd.left
      T.run(g, 1.4)
      const st = qp._DebugState()
      res[lv] = { gone: s0 - g.site.main.solid, r: st.baseRadius, cd: qp.tool.cooldown, after: st.aftershocksTriggered, atk }
    }
    assert.ok(res[1].gone > 0 && res[1].r === 10 && res[1].cd === 4.0, `打桩机 Lv1 ${JSON.stringify(res[1])}`)
    const want = 4.0 * State.toolCdMul('quake_piler') / (M.Buffs.swingMul() * Tower.swingMul())
    assert.ok(res[1].atk > 0.05 && res[1].atk <= want + 1e-6, `打桩机冷却 4 秒 × ToolCdMul → 攻击键倒计时 ${res[1].atk.toFixed(2)}（满 ${want.toFixed(2)}）`)
    assert.equal(res[10].r, 14, '打桩机 Lv10：半径 14 米')
    assert.equal(res[20].cd, 2.5, '打桩机 Lv20：冷却 2.5 秒')
    assert.equal(res[30].after, 2, '打桩机 Lv30：两次余震')
    lvEffects.quake_piler = res
  }
  assert.ok(frameMax <= 3000, `超武出手期间每帧掉落 / 打碎 ≤ 3000 格（峰值 ${frameMax}）`)
  console.log(`  5 把真打：普攻 / Lv10 / 20 / 30 强化 / 冷却 / 准星都对；每帧峰值 ${frameMax} 格 ✓`)
}

// ---------------------------------------------------------------- 5. 分帧塌落：大塌方切成多帧、每帧 ≤ 3000；Boss 60% 配额
{
  // 整栋抽底：打桩机 Lv30 加大伤害，把第 30 层大地块的主楼底层抽空，看塌方分几帧掉
  frameMax = 0
  const perFrame = []
  let bigInfo = null
  {
    const orig = ArsenalFrame.beginFrame
    ArsenalFrame.beginFrame = function () { perFrame.push(ArsenalFrame.frameCellsUsed); return orig.call(this) }
    TowerSave.ownWeapon('railgun', false)
    TowerSave.setWeaponLevel('railgun', 30)
    await startFloor(21)
    Tower.equipWeapon('railgun')
    T.run(g, 0.4)
    // 大地块：主楼由 District 管（不是 site.main），挑本层最大的那栋走过去等它激活
    const big = () => g.walls.filter(x => !x.protected).sort((a, b) => b.solid - a.solid)[0]
    let w = big()
    g.player.teleport((w.ox + w.nx * w.cell / 2), w.oz - 6, 0)
    T.run(g, 2)
    w = big()
    const s0 = w.solid
    for (let k = 0; k < 8; k++) { g.tools.resetTowerCooldowns(); shoot(faceWall(6, w), 1.0, 0.4) }
    T.run(g, 3)
    // ctx.HpScale（原版 1c2e7b6 7956a10）大地块分支：本层地块里格数最多的激活主楼 hpMul × towerHpMul（街边单是 site.main）
    {
      const srcNo = TowerTune.floorMeta(Tower.displayFloor()).srcNo
      const mains = g.district.plotSlots(srcNo).filter(s => s.wall && !s.wall.protected && s.state === 'active' && s.def && s.def.main && !s.def.keep)
      const top = mains.reduce((a, s) => (!a || (s.cells || 0) > (a.cells || 0) ? s : a), null)
      assert.ok(top && g.site.main == null, '第 21 层主楼由 District 管')
      const want = (top.wall.hpMul ?? 1) * (top.wall.towerHpMul ?? 1)
      assert.ok(Math.abs(g.arsenal.ctx.HpScale() - want) < 1e-9 && want > 1, `ctx.HpScale = 本层最大激活主楼 hpMul × towerHpMul（${g.arsenal.ctx.HpScale()} / ${want}）`)
    }
    ArsenalFrame.beginFrame = orig
    const busy = perFrame.filter(n => n > 0)
    assert.ok(s0 - w.solid > 2000, `大地块主楼被打掉一大片（${s0 - w.solid} 格）`)
    assert.ok(Math.max(...busy) <= 3000, `每帧 ≤ 3000（峰值 ${Math.max(...busy)}，有塌方的帧 ${busy.length} 个）`)
    bigInfo = { gone: s0 - w.solid, peak: Math.max(...busy), frames: busy.length, name: w.name }
  }
  // Boss 60%：第 10 层（Boss）用 ctx 开配额，连打带塌，打掉的不超过开打时剩余目标格的 60%
  await startFloor(10)
  assert.equal(TowerTune.kind(Tower.displayFloor()), 'boss')
  const main = g.site.main
  T.run(g, 0.2)
  const tool = State.toolDef('railgun')
  const ctx = g.arsenal.makeCtx(tool, { equipped: true, held: false, rollCrit: false, isSkill: false, needMuzzle: true, realDt: null })
  const start = main.solid
  const owner = {}
  const q = ArsenalShared.acquireBossQuota(ctx, 'railgun', owner, null, null)
  assert.ok(q, 'Boss 层：开到配额')
  assert.equal(q.cap, Math.floor(start * 0.6), `配额 = 剩余目标格 ${start} × 60%`)
  let chunkQ = 0
  const origImpact = Collapse.onImpact
  Collapse.onImpact = (x, y, z, n, sp, qq) => { if (qq === q) chunkQ++; return origImpact(x, y, z, n, sp, qq) }
  const [x0, y0, z0, x1, y1, z1] = main.bounds()
  for (let k = 0; k < 60 && !q.exhausted(); k++) {
    const px = x0 + (x1 - x0) * rnd(), py = y0 + 0.3 + Math.min(4, y1 - y0) * rnd(), pz = z0 + (z1 - z0) * rnd()
    ctx.Damage(px, py, pz, 2.5, 5000, 9, { maxCells: 2400, deferSettle: k % 2 === 0, quota: q })
    ctx.Settle([main], { maxCells: 2600, quota: q })
    T.run(g, 0.1)
  }
  T.run(g, 4)
  Collapse.onImpact = origImpact
  ArsenalShared.releaseBossQuota(owner)
  const lost = start - main.solid
  assert.ok(q.used <= q.cap, `配额用量 ${q.used} ≤ 上限 ${q.cap}`)
  assert.ok(lost <= q.cap + 1, `Boss 层：打掉 ${lost} 格 ≤ 60%（${q.cap}）——直伤 / 分帧塌落 / 碎块落地都算进配额`)
  assert.ok(q.exhausted() && lost > q.cap * 0.8, `配额用满才停（${q.used}/${q.cap}）`)
  console.log(`  分帧塌落：第 21 层「${bigInfo.name}」轨道炮 Lv30 连轰打掉 ${bigInfo.gone} 格，${bigInfo.frames} 帧有掉落、每帧峰值 ${bigInfo.peak} ≤ 3000；Boss 层配额 ${q.used}/${q.cap}（剩余 ${start} × 60%），打掉 ${lost} 格、带配额的碎块落地 ${chunkQ} 次 ✓`)
}

// ---------------------------------------------------------------- 6. 出错自动停用、换层清理
{
  await equipAt('railgun', 1)
  const rg = W('railgun')
  const origFire = rg.Fire
  rg.Fire = () => { throw new Error('测试：模块出错') }
  const warn = console.warn
  console.warn = () => {}
  g.tools.resetTowerCooldowns()
  shoot(faceWall(6), 1.3, 0.3)
  console.warn = warn
  assert.ok(TowerArsenal.isDisabled('railgun'), '模块抛错 → 自动停用')
  T.run(g, 0.5)
  assert.equal(Tower.phase(), 'play', '主循环照跑')
  rg.Fire = origFire
  TowerArsenal.register(rg) // 重新注册（≈ 原版重载模块）解除停用
  assert.ok(!TowerArsenal.isDisabled('railgun'))
  // 换层：粘弹 / 队列 / 持续体清掉
  await equipAt('cluster_gun', 1)
  W('cluster_gun').Clear()
  shoot(faceWall(5), 0, 0.2)
  assert.ok(g.arsenal.fxRoot.count() > 0 && W('cluster_gun').HasActive())
  await startFloor(8)
  assert.equal(g.arsenal.fxRoot.count(), 0, '换层：粘弹模型清掉')
  assert.equal(W('cluster_gun').HasActive(), false, '换层：持续体清掉')
  assert.equal(ArsenalSettle.jobs().length, 0, '换层：分帧队列清空')
  console.log('  出错自动停用（主循环照跑）、换层清持续体 / 队列 ✓')
}

// ---------------------------------------------------------------- 7. 提示 ≤10 字、退塔
{
  assert.deepEqual(longTips, [], `局内提示都不超过 10 个字：${longTips.join(' / ')}`)
  Tower.exit()
  await settle()
  T.run(g, 0.3)
  assert.equal(Tower.active(), false)
  assert.equal(g.arsenal.fxRoot.count(), 0)
  console.log('  局内提示 ≤10 字、退塔清理 ✓')
}
console.log('game-tower-m4a：超武框架（分帧塌落 / 每帧 3000 格 / Boss 60% / 出错停用）+ 5 把单发超武（模型 / 普攻 / 强化 / 冷却）+ 解锁三分支 / 不支持视频 全部通过')
