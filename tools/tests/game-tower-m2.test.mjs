// 主循环整局（NullWorld）：爬塔 M2「武器与升级」（原版 2bf27d7；TOWER-PLAN §8 M2 行）：
//   1. 破城巨锤模型：.glb 几何（Body 三槽 / Body_Glow / 双手手套 / muzzle）+ 原版调色板；glow 待机呼吸、蓄力最高 ×4.2
//   2. 三段：1 段（含第 1 层试用）硬度 5、2 / 3 段 6；伤害 / 冲击倍率按段调参
//   3. 无冷却：连点出锤只受动作长短限制，攻击键不出倒计时；对照大锤（有冷却）
//   4. 0.45 秒点按缓冲：收招期间点一下，能出手时自动补出
//   5. 每 3 锤一圈冲击波（蓄满必出并重新数）；Lv10 范围 ×1.5、Lv20 每 2 锤、Lv30 震裂区 3 秒 / 0.5 秒一跳；打击特效 / 拖尾 / 闪屏
//   6. 武器升级价、升级效果对拍 TowerTune；9 项技能价格和效果接进手感（伤害 / 出手速度 / 范围 / 移速 / 承重 / 暴击 / 限时 / 收入 / 宝箱）
//   7. 现成三把的爬塔档位：火箭 Lv10 双发 / Lv20 子爆 / Lv30 三发；脉冲 Lv10 双束 / Lv20 穿透 / Lv30 电弧；蓝焰 Lv10 光束 ×1.65、Lv20 大招冷却 −30%、Lv30 三发
//   8. 技能键驱动蓝焰炮大招：爬塔冷却（Tower.SkillCooldown）、弹层时冻结、和合同那份分开；有冷却的武器攻击键显示倒计时
//   9. tower_free_up / tower_overdrive：看完 / 关闭 / 失败三个分支
//  10. 局内提示 ≤10 字
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'
import { readWeaponGlb } from './_glb.mjs'
import { aimAt as aimAtBot, findFaceCell } from './_bot.mjs'

// 固定随机数（特效 / 碎渣 / 塌落里用 Math.random 的地方），整局可复现
{ let s0 = 12345; Math.random = () => { s0 = (Math.imul(s0, 1103515245) + 12345) & 0x7fffffff; return s0 / 2147483648 } }
const T = await loadGame()
const M = T.M
const { State, UiGlue, Tower, TowerSave, TowerTune, TowerFx, TowerCards, Buffs, HAMMER_GLOW_RGB } = M
const glb = readWeaponGlb('assets/resources/weapons/titan_hammer.glb', 'tower_hammer')
const settle = async () => { for (let i = 0; i < 4; i++) await flush() }

let g = T.newGame({ weaponMesh: id => (id === 'tower_hammer' ? glb : null) })
await g.boot()
await settle()
const longTips = []
g.hud.onLongTip = m => longTips.push(m)
let glue = new UiGlue(g)
let cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
const rnd = (() => { let s = 11; return () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 2147483648 } })()

// 测试只量出手：不让塌下来的碎块 / 落地把人砸晕（砸晕会冻结出手、清点按缓冲），也不让「轰塌」的 0.25 秒慢动作拖长收招
const origAim = aimAtBot
function aimAt(gg, x, y, z) { gg.player.stun = 0; gg.slowmo = 0; origAim(gg, x, y, z) }
/** 站到主楼一格外露面前、对准（每下都换一格新的，免得打空） */
/** 楼拆得差不多了（冲击波 / 震裂区拆得快）或者已经通关：重开这一层，楼复原（node 里楼型同步读，startFloor 当场装好；会重数巨锤锤数） */
function freshFloor(limit = 0.4) {
  if (Tower.phase() === 'play' && g.site.main.progress() <= limit) return
  const keep = g.tools.current() ? g.tools.current().id : null
  TowerCards.closeAll()
  Tower.startFloor(TowerSave.data.floor ?? 1)
  T.run(g, 0.3)
  if (keep && g.tools.current().id !== keep && Tower.canEquip(keep)) { g.equip(keep); T.run(g, 0.3) }
}
function faceWall(dist = 1.3) {
  freshFloor(0.9)
  const w = g.site.main
  // 外露面也可能朝着屋里（房间内墙）：站位落在楼的包围盒里就换一格（M4a 起爬塔塌落走分帧队列，随机数序列跟着变，曾挑到朝里的面）
  let cell = null
  for (let k = 0; k < 40; k++) {
    cell = findFaceCell(g, w, { random: rnd, maxY: 1.8 })
    if (!cell) break
    const [x0, , z0, x1, , z1] = w.bounds()
    const px = cell.c.x + cell.n[0] * dist, pz = cell.c.z + cell.n[2] * dist
    if (dist < 2 || px < x0 - 0.3 || px > x1 + 0.3 || pz < z0 - 0.3 || pz > z1 + 0.3) break
  }
  assert.ok(cell, '找得到一格外露面')
  g.player.teleport(cell.c.x + cell.n[0] * dist, cell.c.z + cell.n[2] * dist, 0)
  aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  return cell
}
/** 点一下（按 1 帧）再等 sec 秒，跟着瞄准 */
function tap(sec = 0.5, cell = faceWall()) {
  const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  T.run(g, sec, () => aim())
}
/** 巨锤砸实墙一下（打空 / 打到道具不算，换一格再来；按 Tower.recordHammerHit 计数） */
let hammerHitCalls = 0
{
  const orig = Tower.recordHammerHit
  Tower.recordHammerHit = function (...a) { hammerHitCalls++; return orig.apply(this, a) }
}
function hammerHit(sec = 0.55) {
  const n0 = hammerHitCalls
  for (let k = 0; k < 6 && hammerHitCalls === n0; k++) tap(sec)
  assert.equal(hammerHitCalls, n0 + 1, '巨锤砸实一下')
}
/** 按住蓄力 holdSec 再松手，等 after 秒 */
function charged(holdSec = 1.0, after = 0.5) {
  const cell = faceWall()
  const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  T.run(g, holdSec, inp => { inp.fire = true; aim() })
  T.run(g, after, () => aim())
}
/** 记 main 楼 applyDamage 的参数 */
function spyWall() {
  const w = g.site.main
  const calls = []
  const orig = w.applyDamage
  // 只记出手那一下（onImpact 带命中格 hx/hy/hz；范围爆 / 塌落砸击传 null）
  w.applyDamage = function (...a) { if (a[6] != null) calls.push(a); return orig.apply(this, a) }
  return { calls, restore: () => { w.applyDamage = orig } }
}
/** 重开当前层（整栋楼复原，免得拆光了打空） */
async function restartFloor(n) {
  TowerCards.closeAll()
  Tower.startFloor(n)
  await settle()
  T.run(g, 0.3)
}

// ---------------------------------------------------------------- 1. 破城巨锤模型
cb.onHomeTower()
assert.ok(Tower.active() && Tower.isF1HammerTrial(), '第一次进塔：第 1 层巨锤免费试用')
T.run(g, 0.5)
{
  assert.equal(g.tools.current().id, 'tower_hammer')
  assert.ok(g.world.calls.loadWeaponMesh >= 1, '开机读了武器模型（world.loadWeaponMesh）')
  const vm = g.viewModels.get('tower_hammer')
  assert.ok(vm && !vm.fallback, '手持的是 .glb 的破城巨锤（不是借来的大锤）')
  const m = vm.model
  const kid = name => m.children.find(c => c.name === name)
  const body = kid('Body'), gl = kid('Body_Glow'), hands = kid('Hands'), mz = kid('muzzle')
  assert.ok(body && gl && hands && mz, 'Body / Body_Glow / Hands / muzzle 都在')
  assert.deepEqual(body.mesh.parts.map(p => p.indices.length / 3), [376, 1480, 556], 'Body 三槽三角形数同原版（dark_steel / gold / steel）')
  assert.deepEqual(body.mesh.parts.map(p => [p.material.r, p.material.g, p.material.b, p.material.roughness, p.material.metallic]),
    [[0.14, 0.16, 0.20, 0.36, 0.86], [0.96, 0.72, 0.16, 0.18, 0.95], [0.68, 0.72, 0.78, 0.22, 0.92]], '调色板照原版 Tools.lua 第 1078–1083 行')
  assert.equal(gl.mesh.parts[0].indices.length / 3, 132, 'glow_gold 132 个三角形')
  assert.deepEqual(mz.position.map(v => +v.toFixed(3)), [0, 0.86, 0.39], 'muzzle 换回原版坐标')
  assert.equal(m.scale[0], 1, '巨锤不像大锤那样再缩 0.72')
  assert.equal(g.tools.pose.scale.toFixed(3), (0.24).toFixed(3), '视野缩放 VIEW_FIT.tower_hammer = 0.24')
  // glow：不透明自发光材质（原版第 1070–1076 行：底色 (1.0, 0.84, 0.26)、金属 0.05、粗糙 0.32、MatSpecColor 最大分量 0.25），
  // 自发光走通道：每帧 (1.0, 0.76, 0.16) × pulse（第 1670 行），不量化、网格不换；待机 1.1 ± 0.25、蓄满 4.2
  const gm = gl.mesh.parts[0].material
  assert.deepEqual([gm.r, gm.g, gm.b, gm.roughness, gm.metallic, gm.specular, gm.emissive], [1.0, 0.84, 0.26, 0.32, 0.05, 0.25, null], 'glow_gold 材质照原版')
  const ch = gm.glow
  assert.ok(ch, 'glow_gold 带自发光通道')
  const glowMesh0 = gl.mesh
  const pulse0 = g.tools.glowPulse()
  assert.ok(pulse0 >= 0.85 - 1e-9 && pulse0 <= 1.35 + 1e-9, `待机呼吸 ${pulse0}`)
  assert.deepEqual(ch.rgb, [...HAMMER_GLOW_RGB], '自发光色 (1.0, 0.76, 0.16)（原版第 1670 行，不是底色 × 倍数）')
  assert.ok(Math.abs(ch.mult - pulse0) < 1e-9, `自发光倍数 = pulse（不量化）：${ch.mult} / ${pulse0}`)
  faceWall()
  T.run(g, 1.2, inp => { inp.fire = true })
  const pc = g.tools.glowPulse()
  assert.ok(Math.abs(pc - 4.2) < 1e-9, `蓄满 ×4.2：${pc}`)
  assert.ok(Math.abs(ch.mult - 4.2) < 1e-9, `蓄满自发光 ×4.2：${ch.mult}`)
  assert.equal(gl.mesh, glowMesh0, 'glow 网格不换（亮度走材质 uniform）')
  T.run(g, 0.6)
  console.log(`  破城巨锤模型：.glb 三槽 + glow + 双手手套 + muzzle、原版调色板、glow 待机 ${pulse0.toFixed(2)} / 蓄满 ${pc.toFixed(2)} ✓`)
}

// ---------------------------------------------------------------- 2. 三段：硬度 5 / 6 / 6
{
  const def = State.toolDef('tower_hammer')
  const sp = spyWall()
  const rows = []
  for (const st of [0, 1, 2, 3]) {
    TowerSave.data.starter = st
    const eff = Tower.effectiveStarterStage()
    sp.calls.length = 0
    tap(0.5)
    const hit = sp.calls[0]
    assert.ok(hit, `${st} 段：砸到墙`)
    // 出手伤害 = 基础 × 伤害乘区 × 武器加成（等级 × 段位调参）× 道具 ×（承重 ≤1）；技能暴击 0 级不暴击
    const full = def.damage * State.damageMul() * Tower.toolBoost(def)[0] * Buffs.damageMul()
    rows.push([st, eff, Tower.effectivePower(def), hit[5], hit[4] / full])
  }
  sp.restore()
  assert.deepEqual(rows.map(r => r[1]), [1, 1, 2, 3], '生效段数：第 1 层试用算 1 段')
  assert.deepEqual(rows.map(r => r[2]), [5, 5, 6, 6], '硬度档：1 段 5、2 / 3 段 6（TowerWeapons.HammerPower）')
  for (const r of rows) assert.ok(r[3] === r[2] || r[3] === r[2] - 1, `出手的硬度参数 ${r[3]}（承重降档最多 −1）`)
  // 点一下也蓄了 1 帧力（1/60 ÷ 0.85 × (1.8 − 1) ≈ +1.6%）
  const tapCharge = 1 + (def.chargeDamageMul - 1) * (1 / 60) / def.charge
  for (const r of rows) assert.ok(r[4] <= tapCharge + 1e-6 && r[4] >= 0.2, `出手伤害 / 满额 = ${r[4].toFixed(4)}（只差承重减伤和 1 帧蓄力）`)
  // 段位调参：1 / 2 段 dmgMul 一样、3 段 0.36（TowerTune.WEAPON_TUNE）；冲击倍率 0.644 / 0.782 / 0.92
  const bst = s => { TowerSave.data.starter = s; return Tower.toolBoost(def)[0] }
  const tb = s => TowerTune.weaponBoost('tower_hammer', 1, s)[0] * TowerTune.tune('tower_hammer', s).dmgMul
  for (const s of [1, 2, 3]) assert.ok(Math.abs(bst(s) - tb(s)) < 1e-9, `${s} 段伤害加成 = WeaponBoost(段位档) × 段位调参`)
  assert.deepEqual([1, 2, 3].map(s => TowerTune.tune('tower_hammer', s).shockMul), [0.644, 0.782, 0.92], '冲击倍率按段')
  TowerSave.data.starter = 0
  console.log(`  三段：生效段 ${rows.map(r => r[1]).join('/')}，硬度 ${rows.map(r => r[2]).join('/')} ✓`)
}

// ---------------------------------------------------------------- 3. 无冷却：连点只受动作长短限制；对照大锤
{
  await restartFloor(1)
  const def = State.toolDef('tower_hammer')
  assert.equal(def.cooldown, 0, '破城巨锤 cooldown = 0')
  const i0 = g.impacts
  let maxCd = 0, maxAtk = 0
  for (let k = 0; k < 30; k++) {
    const cell = faceWall()
    T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, cell.c.x, cell.c.y, cell.c.z) })
    T.run(g, 5 / 60, () => { maxCd = Math.max(maxCd, g.tools.cooldownOf()); maxAtk = Math.max(maxAtk, g.atkCd.left) })
  }
  const hammerHits = g.impacts - i0
  assert.equal(maxCd, 0, '巨锤出手冷却一直是 0')
  assert.equal(maxAtk, 0, '巨锤攻击键不出倒计时')
  // 6 帧点一下、共 180 帧（3 秒）：一锤 = 蓄力 1 帧 + 落锤 0.09 + 收招 0.25 秒 + 命中顿帧 0.05 秒（×0.05 慢放）≈ 25 帧 → 7 锤上下
  assert.ok(hammerHits >= 6 && hammerHits <= 10, `3 秒连点出 ${hammerHits} 锤（只受动作长短限制）`)
  // 大锤（cooldown 0.55 × 爬塔 ToolCdMul 1.135）：同样的点法少得多，攻击键有倒计时
  g.equip('sledge')
  T.run(g, 0.4)
  const s0 = g.impacts
  let sAtk = 0
  for (let k = 0; k < 30; k++) {
    const cell = faceWall()
    T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, cell.c.x, cell.c.y, cell.c.z) })
    T.run(g, 5 / 60, () => { sAtk = Math.max(sAtk, g.atkCd.left) })
  }
  const sledgeHits = g.impacts - s0
  assert.ok(sledgeHits < hammerHits, `大锤同样点法 ${sledgeHits} 下 < 巨锤 ${hammerHits} 锤`)
  g.equip('tower_hammer')
  T.run(g, 0.4)
  console.log(`  无冷却：3 秒连点巨锤 ${hammerHits} 锤、出手冷却 0、攻击键无倒计时；大锤 ${sledgeHits} 下 ✓`)
}

// ---------------------------------------------------------------- 4. 点按缓冲 0.45 秒
{
  const cell = faceWall()
  const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
  const i0 = g.impacts
  // 第 1 下；落锤中途（第 8 帧，收招前）再点一下，之后不再按
  const ph = []
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  T.run(g, 7 / 60, () => { aim(); ph.push(g.tools.phase()) })
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  if (process.env.DBG) console.log(ph.join(','), g.tools.phase(), g.tools.tapBuffer(), g.player.stunned(), g.isModal())
  assert.ok(g.tools.tapBuffer() > 0.4, `收招期间点的那一下记进缓冲：${g.tools.tapBuffer().toFixed(2)} 秒`)
  T.run(g, 1.0, () => aim())
  assert.equal(g.impacts - i0, 2, '缓冲里那一下能出手时自动补出（共 2 锤）')
  // 超过 0.45 秒才能出手的不补：大锤冷却 0.62 秒，刚挥完就点、不再按 → 只有 1 下
  g.equip('sledge')
  T.run(g, 0.4)
  const s0 = g.impacts
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  T.run(g, 2 / 60, () => aim())
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  T.run(g, 1.5, () => aim())
  assert.equal(g.impacts - s0, 1, '大锤：0.45 秒内出不了手的那一下不补')
  // 弹层打开时清掉缓冲
  g.equip('tower_hammer')
  T.run(g, 0.4)
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  T.run(g, 3 / 60, inp => { inp.fire = false; aim() })
  T.run(g, 1 / 60, inp => { inp.fire = true; aim() })
  g.tower.openPrep()
  T.run(g, 1 / 60)
  assert.equal(g.tools.tapBuffer(), 0, '整备打开：缓冲清掉')
  g.tower.prepAction('close')
  T.run(g, 0.6)
  console.log('  点按缓冲：收招期间点一下自动补出、0.45 秒外不补、弹层打开清掉 ✓')
}

// ---------------------------------------------------------------- 5. 每 3 锤冲击波 / 蓄满必出 / Lv10 / Lv20 / Lv30 震裂区 / 特效
{
  await restartFloor(1)
  TowerSave.data.starter = 1
  Tower.resetHammerHits()
  g.hammerShockwaves = 0
  const radial = []
  const origRad = g.applyRadialDemolish
  g.applyRadialDemolish = function (...a) { radial.push(a); return origRad.apply(this, a) }
  const seq = []
  for (let k = 0; k < 6; k++) { hammerHit(); seq.push(g.hammerShockwaves) }
  assert.deepEqual(seq, [0, 0, 1, 1, 1, 2], `每 3 锤一圈冲击波：${seq.join(',')}`)
  assert.ok(TowerFx.shockwaveCount() >= 1 || g.world.fxPeak.get('towerfx') > 0, '冲击波特效')
  const shock = radial.find(a => a[6] && a[6].id === 'tower_hammer')
  const hdef = State.toolDef('tower_hammer')
  const br = Tower.toolBoost(hdef)[1]
  assert.ok(shock && Math.abs(shock[2] - 2.0 * br) < 1e-9, `冲击波半径 = shockBaseR 2 × 范围加成 ${br.toFixed(3)}：${shock && shock[2]}`)
  // 蓄满必出冲击波并重新数：蓄满一锤（第 1 锤）出、再点 2 下不出、第 3 下出
  freshFloor()
  g.hammerShockwaves = 0
  Tower.resetHammerHits()
  hammerHit()
  {
    // 蓄满 1 秒松手，跑到砸中那一帧：闪屏（暖金 0.16 秒 0.24）、拖尾、双环
    const cell = faceWall()
    const aim = () => aimAt(g, cell.c.x, cell.c.y, cell.c.z)
    T.run(g, 1.0, inp => { inp.fire = true; aim() })
    const i0 = g.impacts
    let k = 0
    while (g.impacts === i0 && k++ < 60) T.run(g, 1 / 60, () => aim())
    assert.ok(g.hud.flashOpacity() > 0.15, `蓄满一锤：闪屏 ${g.hud.flashOpacity().toFixed(3)}`)
    assert.deepEqual([g.hud.flash.r, g.hud.flash.g, g.hud.flash.b], [255, 199, 77], '闪屏颜色 (1, 0.78, 0.30)')
    const vf = view()
    assert.ok(vf.hud.screenFlash && vf.hud.screenFlash.opacity > 0, '闪屏层给界面')
    T.run(g, 0.5, () => aim())
    assert.equal(g.hud.flashOpacity(), 0, '0.16 秒后闪屏消失')
  }
  assert.equal(g.hammerShockwaves, 1, '蓄满必出冲击波（第 2 锤就出）')
  hammerHit(); hammerHit()
  assert.equal(g.hammerShockwaves, 1, '蓄满后重新数：再 2 锤不出')
  hammerHit()
  assert.equal(g.hammerShockwaves, 2, '第 3 锤出')
  // Lv10：冲击波范围 ×1.5
  TowerSave.setWeaponLevel('tower_hammer', 10)
  freshFloor()
  Tower.resetHammerHits()
  radial.length = 0
  const sw0 = g.hammerShockwaves, im0 = g.impacts
  hammerHit(); hammerHit(); hammerHit()
  if (process.env.DBG) console.log('lv10', g.hammerShockwaves - sw0, g.impacts - im0, radial.length, radial.map(a => [a[2], a[6] && a[6].id]), 2.0 * Tower.toolBoost(hdef)[1] * 1.5)
  const s10 = radial.filter(a => a[6] && a[6].id === 'tower_hammer')
  const br10 = Tower.toolBoost(hdef)[1]
  assert.ok(s10.length >= 1 && Math.abs(s10[0][2] - 2.0 * br10 * 1.5) < 1e-9, `Lv10 冲击波半径 ×1.5：${s10[0] && s10[0][2]}`)
  // Lv20：每 2 锤
  await restartFloor(1)
  TowerSave.setWeaponLevel('tower_hammer', 20)
  Tower.resetHammerHits()
  g.hammerShockwaves = 0
  const s20 = []
  for (let k = 0; k < 4; k++) { hammerHit(); s20.push(g.hammerShockwaves) }
  assert.deepEqual(s20, [0, 1, 1, 2], `Lv20 每 2 锤：${s20.join(',')}`)
  // Lv30：冲击波时落地留 3 秒震裂区，每 0.5 秒一跳（伤害 × 0.45 × 冲击倍率）
  TowerSave.setWeaponLevel('tower_hammer', 30)
  freshFloor()
  Tower.resetHammerHits()
  g.hammerQuakes = 0
  hammerHit(0.05); hammerHit()
  assert.equal(g.hammerQuakes, 1, 'Lv30：冲击波那一锤留震裂区')
  assert.ok(TowerFx.quakeCount() >= 1, '震裂区特效在')
  radial.length = 0
  T.run(g, 3.2)
  const pulses = radial.filter(a => a[6] && a[6].id === 'tower_hammer' && a[1][1] === 1 && a[1][0] === 0)
  assert.ok(pulses.length >= 5 && pulses.length <= 6, `震裂区 3 秒 / 0.5 秒：跳了 ${pulses.length} 次`)
  assert.equal(TowerFx.quakeCount(), 0, '3 秒后震裂区消失')
  g.applyRadialDemolish = origRad
  // 换层清特效
  hammerHit(0.05)
  assert.ok(TowerFx.count() > 0, '换层前：有巨锤特效')
  // 换层那一刻清空（≈ onLoadFloor V2.TowerFx.Clear()）；原版换层不打断手上的挥锤，之后接着落下的那一下照常拉拖尾，所以不在跑帧以后查
  TowerCards.closeAll()
  Tower.startFloor(1)
  assert.equal(TowerFx.count(), 0, '换层：TowerFx 清空')
  await settle()
  T.run(g, 0.3)
  TowerSave.setWeaponLevel('tower_hammer', 1)
  assert.ok(g.world.fxPeak.get('towerfx') > 0, `TowerFx 画出来了（峰值 ${g.world.fxPeak.get('towerfx')} 个实例）`)
  console.log(`  冲击波：每 3 锤 ${seq.join(',')}、蓄满必出、Lv10 ×1.5、Lv20 每 2 锤、Lv30 震裂区跳 ${pulses.length} 次；特效峰值 ${g.world.fxPeak.get('towerfx')} ✓`)
}

// ---------------------------------------------------------------- 6. 武器升级 / 9 项技能：价格和效果对拍 TowerTune
{
  await restartFloor(1)
  TowerSave.data.coins = 50_000_000
  State.coins = TowerSave.data.coins
  const sdef = State.toolDef('sledge')
  g.equip('sledge')
  T.run(g, 0.4)
  // 升级价 Lv1→Lv30
  for (let lv = 1; lv < 30; lv++) {
    const c0 = TowerSave.data.coins
    const [ok] = Tower.upgradeWeapon('sledge', false)
    assert.ok(ok, `大锤升到 Lv${lv + 1}`)
    assert.equal(c0 - TowerSave.data.coins, TowerTune.weaponUpCost('sledge', lv), `Lv${lv}→${lv + 1} 价格 = TowerTune.WeaponUpCost`)
    const [dm, rm] = Tower.toolBoost(sdef)
    const [bd, brr] = TowerTune.weaponBoost('sledge', lv + 1, TowerSave.data.starter ?? 0)
    const tn = TowerTune.tune('sledge')
    assert.ok(Math.abs(dm - bd * tn.dmgMul) < 1e-9 && Math.abs(rm - brr * tn.radiusMul) < 1e-9, `Lv${lv + 1} 加成 = WeaponBoost × 调参`)
  }
  assert.equal(Tower.upgradeWeapon('sledge', false)[0], false, 'Lv30 满级')
  // 效果真接进出手：伤害 / 半径 = 基础 × State.ToolBoost
  const sp = spyWall()
  tap(0.9)
  const [dm, rm] = State.toolBoost(sdef)
  const h = sp.calls[0]
  assert.ok(h, '大锤砸到墙')
  // 点一下也蓄了 1 帧力（大锤 charge 0.9 秒）
  const ck = (1 / 60) / sdef.charge
  const rExpect = sdef.radius * (1 + ((sdef.chargeRadiusMul ?? 1) - 1) * ck) * rm
  assert.ok(Math.abs(h[3] - rExpect) < 1e-6, `出手半径 = 基础 × 范围加成：${h[3]} vs ${rExpect}`)
  const dmgBase = sdef.damage * State.damageMul() * dm * Buffs.damageMul()
  assert.ok(h[4] <= dmgBase * 2 * 1.0001 && h[4] >= dmgBase * 0.1, `出手伤害带上武器加成：${h[4].toFixed(2)} vs ${dmgBase.toFixed(2)}（承重 / 暴击另乘）`)
  sp.restore()

  // 9 项技能：价格 = TowerTune.SkillUpCost；效果
  const before = { dmg: Tower.damageMul(), swing: Tower.swingMul(), speed: Tower.speedMul(), r: Tower.toolBoost(sdef)[1], time: TowerTune.timeLimit(5, 0) }
  for (const sk of TowerTune.SKILLS) {
    for (let lv = 0; lv < sk.maxLv; lv++) {
      const c0 = TowerSave.data.coins
      const [ok] = Tower.upgradeSkill(sk.id, false)
      assert.ok(ok, `${sk.id} 升到 Lv${lv + 1}`)
      assert.equal(c0 - TowerSave.data.coins, TowerTune.skillUpCost(sk.id, lv), `${sk.id} Lv${lv}→${lv + 1} 价格`)
    }
    assert.equal(Tower.upgradeSkill(sk.id, false)[0], false, `${sk.id} 满级`)
  }
  const L = id => Tower.skillLevel(id)
  assert.ok(Math.abs(Tower.damageMul() - (1 + 0.08 * L('strength'))) < 1e-9, `臂力：伤害 ×${Tower.damageMul()}`)
  assert.ok(Math.abs(Tower.swingMul() - 1 / Math.max(0.25, 1 - 0.025 * L('speed'))) < 1e-9, `手速：出手 ×${Tower.swingMul().toFixed(3)}`)
  assert.ok(Math.abs(Tower.speedMul() - (1 + 0.06 * L('boots'))) < 1e-9, '劳保鞋：移速')
  assert.ok(Math.abs(Tower.toolBoost(sdef)[1] / before.r - (1 + 0.05 * L('area'))) < 1e-9, '范围：半径 ×(1+5%/级)')
  assert.ok(Math.abs(Tower.applyLoadBuster(0.5) - (1 - 0.5 * Math.max(0, 1 - 0.06 * L('load')))) < 1e-9, '承重克星')
  // 效果真接进手感：移速（player.speedMul）、出手速度（同样按住 3 秒出手次数变多）、伤害
  T.run(g, 0.1)
  assert.ok(Math.abs(g.player.speedMul - State.speedMul() * Buffs.moveMul()) < 1e-9 && State.speedMul() > 1.2, `移速接进 Player：×${g.player.speedMul.toFixed(2)}`)
  const sp2 = spyWall()
  tap(0.9)
  const h2 = sp2.calls[0]
  sp2.restore()
  assert.ok(h2 && h2[4] > h[4] * 1.5, `臂力满级后同一把锤伤害变大：${h[4].toFixed(1)} → ${h2[4].toFixed(1)}`)
  const ck2 = (1 / 60) * Buffs.swingMul() * Tower.swingMul() / sdef.charge // 手速满级：1 帧蓄得更多
  const r2Expect = sdef.radius * (1 + ((sdef.chargeRadiusMul ?? 1) - 1) * ck2) * State.toolBoost(sdef)[1]
  assert.ok(Math.abs(h2[3] - r2Expect) < 1e-6, `范围技能接进出手半径：${h2[3]} vs ${r2Expect}`)
  // 暴击：每级 +2%（满级 30%），出手掷暴击
  let crits = 0
  const N = 2000
  for (let i = 0; i < N; i++) if (Tower.rollCrit()[1]) crits++
  assert.ok(Math.abs(crits / N - 0.02 * L('crit')) < 0.04, `暴击率 ≈ ${(0.02 * L('crit') * 100).toFixed(0)}%：${(crits / N * 100).toFixed(1)}%`)
  // 加时 / 招财 / 宝箱运气
  assert.equal(Tower.buildContractDef(5)[0].time, TowerTune.timeLimit(5, L('overtime')) + 0, '加时：限时')
  assert.ok(TowerTune.timeLimit(5, L('overtime')) > before.time, '加时生效')
  assert.ok(Math.abs(TowerTune.coinPerCellMul(5, L('fortune')) / TowerTune.coinPerCellMul(5, 0) - 1) > 0.1, '招财：碎渣折现系数变大')
  // 宝箱运气：下一层开箱用技能等级
  await restartFloor(1)
  assert.equal(M.Crates.plan().luckLv, L('luck'), '宝箱运气等级给开箱')
  // 出手速度：手速技能接进出手节奏（tools.update 拿到的模拟时间 = dt × 道具加速 × Tower.SwingMul；没顿帧的帧）
  g.equip('tower_hammer')
  T.run(g, 0.4)
  const ratioAt = lv => {
    TowerSave.data.skills.speed = lv
    const rs = []
    const orig = g.tools.update
    g.tools.update = function (dt, held, bob, ph, weak, realDt) { if (g.hitstop <= 0 && g.slowmo <= 0) rs.push(dt / realDt); return orig.call(this, dt, held, bob, ph, weak, realDt) }
    T.run(g, 0.2)
    g.tools.update = orig
    return rs[rs.length - 1]
  }
  const slowR = ratioAt(0), fastR = ratioAt(10)
  assert.ok(Math.abs(fastR / slowR - 1 / Math.max(0.25, 1 - 0.025 * 10)) < 1e-9, `手速 Lv10：出手节奏 ×${(fastR / slowR).toFixed(3)}`)
  let i0 = g.impacts
  TowerSave.data.skills.speed = 0
  for (let k = 0; k < 60; k++) { const c = faceWall(); T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) }); T.run(g, 5 / 60, () => aimAt(g, c.c.x, c.c.y, c.c.z)) }
  const slow = g.impacts - i0
  TowerSave.data.skills.speed = 10
  i0 = g.impacts
  for (let k = 0; k < 60; k++) { const c = faceWall(); T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) }); T.run(g, 5 / 60, () => aimAt(g, c.c.x, c.c.y, c.c.z)) }
  const fast = g.impacts - i0
  assert.ok(fast >= slow, `手速 Lv10：同样点法 ${slow} → ${fast} 锤（命中顿帧按真实时间，不跟着变快）`)
  console.log(`  升级：大锤 Lv1→30 价格 / 加成对拍 TowerTune；9 项技能价格对拍、效果接进出手（伤害 ${h[4].toFixed(1)}→${h2[4].toFixed(1)}、手速 ${slow}→${fast}、移速、范围、暴击、承重、限时、招财、宝箱） ✓`)
}

// ---------------------------------------------------------------- 7. 现成三把的爬塔档位
{
  await restartFloor(1)
  for (const id of ['ad_pulse', 'ad_rocket', 'ad_plasma']) TowerSave.ownWeapon(id, false)
  // 火箭：Lv1 一发、Lv10 两发、Lv30 三发；Lv20 落点 3 个子爆
  const fire = () => { const c = faceWall(4); T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) }); T.run(g, 1.0, () => aimAt(g, c.c.x, c.c.y, c.c.z)) }
  g.equip('ad_rocket')
  T.run(g, 0.4)
  const shots = {}
  for (const lv of [1, 10, 20, 30]) {
    TowerSave.setWeaponLevel('ad_rocket', lv)
    g.tools.resetTowerCooldowns()
    const n0 = g.adWeaponFx.seq ?? 0
    let maxProj = 0
    const c = faceWall(6)
    T.run(g, 1 / 60, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) })
    T.run(g, 0.25, () => { maxProj = Math.max(maxProj, g.adWeaponFx.projectiles.length) })
    shots[lv] = maxProj
    void n0
    T.run(g, 1.0)
  }
  assert.deepEqual([shots[1], shots[10], shots[20], shots[30]], [1, 2, 2, 3], `火箭发数：${JSON.stringify(shots)}`)
  // 攻击键倒计时：火箭冷却 0.95 × ToolCdMul 4.765 ≈ 4.5 秒（÷ 出手加速）
  g.tools.resetTowerCooldowns()
  fire()
  const v = view()
  const atkLeft = g.atkCd.left
  const sw = Buffs.swingMul() * Tower.swingMul()
  const expect = 0.95 * Tower.toolCdMul('ad_rocket') / sw
  assert.ok(g.atkCd.left > 0.5 && g.atkCd.left <= expect + 1e-6, `火箭攻击键倒计时 ${g.atkCd.left.toFixed(2)} 秒（满 ${expect.toFixed(2)}）`)
  assert.equal(v.pad.cdLeft, g.atkCd.left, '倒计时给触控面板')
  assert.ok(v.pad.cdFrac > 0 && v.pad.cdFrac <= 1)
  // 脉冲：爬塔里每一拍都走强化（towerPulseEvo）；Lv10 第二束（右 0.42 米、半径 × 0.85）、Lv20 穿透（半径 × 0.6）、Lv30 电弧 + 1.6 米范围爆。
  // 主束打出的坑（半径 ≈0.7 米）常常把旁边 0.42 米那一束「让」进楼里（原版也是），所以强化本身在完好的墙面上直接调一次核
  g.equip('ad_pulse')
  TowerSave.data.skills = {}
  T.run(g, 0.4)
  const pdef = State.toolDef('ad_pulse')
  {
    let evoCalls = 0
    const origEvo = g.towerPulseEvo
    g.towerPulseEvo = function (...a) { evoCalls++; return origEvo.apply(this, a) }
    const c = faceWall(1.6)
    T.run(g, 0.8, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) })
    g.towerPulseEvo = origEvo
    assert.ok(evoCalls >= 1, `爬塔里脉冲每拍都走强化：${evoCalls} 次`)
  }
  const pulseKinds = {}
  // 期望的强化组合；楼面几何（第二束打不打得到墙、命中点背后够不够厚、外壳碎块整块掉）每次随机挑的格子都不同，
  // 原版也是第二束先打、可能把穿透那一下的目标打掉（见第 6 节），所以每级最多换 20 个格子，直到看到这一级该有的那一下
  const WANT = { 1: { beam2: false, pierce: false, arcs: 0 }, 10: { beam2: true, pierce: false, arcs: 0 }, 20: { beam2: true, pierce: true, arcs: 0 }, 30: { beam2: true, arcs: 1 } }
  for (const lv of [1, 10, 20, 30]) {
    TowerSave.setWeaponLevel('ad_pulse', lv)
    for (let k = 0; k < 20; k++) {
      freshFloor(0.05)
      faceWall(1.6)
      const hit = g.aimRay(pdef.range)
      assert.ok(hit.wall, '对准完好的墙面')
      const eye = g.eye(), dir = g.aimDir()
      const px = eye.x + dir.x * hit.t, py = eye.y + dir.y * hit.t, pz = eye.z + dir.z * hit.t
      const br = State.toolBoost(pdef)[1]
      const r0 = pdef.radius * br
      const rs = []
      const spies = g.walls.map(w => { const o = w.applyDamage; w.applyDamage = function (...a) { rs.push(a[3] / r0); return o.apply(this, a) }; return [w, o] })
      let arcs = 0
      const origRad = g.applyRadialDemolish
      g.applyRadialDemolish = function (...a) { arcs++; return origRad.apply(this, a) }
      // 原版 1.0.30（6aeb039）起多传原始半径、格子倍数（0.25 米格 = r0 / 1，不放大）
      g.towerPulseEvo(pdef, hit.wall, px, py, pz, hit.nx, hit.ny, hit.nz, r0, r0, 1, 50, 1, 6, 0, 0.5, 1, 0, br, 1)
      g.applyRadialDemolish = origRad
      for (const [w, o] of spies) w.applyDamage = o
      pulseKinds[lv] = { beam2: rs.some(x => Math.abs(x - 0.85) < 1e-6), pierce: rs.some(x => Math.abs(x - 0.6) < 1e-6), arcs }
      const want = WANT[lv]
      if (Object.keys(want).every(key => pulseKinds[lv][key] === want[key])) break
    }
  }
  assert.deepEqual(pulseKinds[1], { beam2: false, pierce: false, arcs: 0 }, `脉冲 Lv1：没有强化 ${JSON.stringify(pulseKinds[1])}`)
  assert.deepEqual(pulseKinds[10], { beam2: true, pierce: false, arcs: 0 }, `脉冲 Lv10：双束 ${JSON.stringify(pulseKinds[10])}`)
  assert.deepEqual(pulseKinds[20], { beam2: true, pierce: true, arcs: 0 }, `脉冲 Lv20：双束 + 穿透 ${JSON.stringify(pulseKinds[20])}`)
  // （穿透要命中点后面 0.55 米内还有墙，看格子；Lv20 已经核过）
  assert.ok(pulseKinds[30].beam2 && pulseKinds[30].arcs === 1, `脉冲 Lv30：再加电弧 + 范围爆 ${JSON.stringify(pulseKinds[30])}`)
  const pulseCalls = { 30: { radial: pulseKinds[30].arcs } }
  // 蓝焰：Lv10 光束 ×1.65 × 单武器范围调参（主循环每帧 setPlasmaBeam 的宽度倍率）
  g.equip('ad_plasma')
  T.run(g, 0.4)
  const beamMul = lv => {
    TowerSave.setWeaponLevel('ad_plasma', lv)
    const ws = []
    const orig = g.adWeaponFx.setPlasmaBeam
    g.adWeaponFx.setPlasmaBeam = function (on, a, b, wm) { if (on) ws.push(wm); return orig.call(this, on, a, b, wm) }
    const c = faceWall(3)
    T.run(g, 0.3, inp => { inp.fire = true; aimAt(g, c.c.x, c.c.y, c.c.z) })
    g.adWeaponFx.setPlasmaBeam = orig
    T.run(g, 0.2)
    return ws[ws.length - 1]
  }
  const w1 = beamMul(1), w10 = beamMul(10)
  const tm = Tower.toolRadiusTuneMul('ad_plasma')
  assert.ok(Math.abs(w1 - tm) < 1e-9 && Math.abs(w10 - 1.65 * tm) < 1e-9, `蓝焰光束宽：Lv1 ×${w1}、Lv10 ×${w10}（1.65 × 调参 ${tm}）`)
  // 光束模型按倍率放大（AdWeaponFx 原版 2bf27d7 widthMul）
  const t0 = g.adWeaponFx.time
  g.adWeaponFx.setPlasmaBeam(true, [0, 1, 0], [0, 1, 5], 1.65)
  const pulse = 1 + Math.sin(t0 * 42) * 0.22
  assert.ok(Math.abs(g.adWeaponFx.beam.outer.sx - 0.115 * pulse * 1.65) < 1e-9, '光束外层按宽度倍率放大')
  g.adWeaponFx.setPlasmaBeam(false, null, null, 1.0)
  console.log(`  现成三把：火箭发数 ${JSON.stringify(shots)}、攻击键倒计时 ${atkLeft.toFixed(1)} 秒；脉冲 Lv10 双束 / Lv20 穿透 / Lv30 电弧 ${pulseCalls[30].radial} 次；蓝焰 Lv10 光束 ×1.65 ✓`)
}

// ---------------------------------------------------------------- 8. 技能键：蓝焰炮大招（爬塔冷却、弹层冻结、和合同那份分开）
{
  g.equip('ad_plasma')
  TowerSave.setWeaponLevel('ad_plasma', 1)
  T.run(g, 0.4)
  const def = State.toolDef('ad_plasma')
  const cd1 = Tower.skillCooldown(def)
  assert.ok(Math.abs(cd1 - 10 * TowerTune.tune('ad_plasma').ultCdMul) < 1e-9, `爬塔大招冷却 = skill.cd 10 × 调参 ultCdMul：${cd1}`)
  let v = view()
  assert.ok(v.hud.ult && v.hud.ult.cdMax === cd1 && v.hud.ult.cd === 0, '电脑：技能按钮冷却总长按爬塔')
  faceWall(6)
  T.run(g, 1 / 60, inp => { inp.press.skill = true })
  assert.ok(Math.abs(g.ultCd - cd1) < 0.05, `技能键放大招，冷却 ${g.ultCd.toFixed(2)}`)
  assert.ok(g.skillCds.has('tower:ad_plasma'), '爬塔蓝焰炮冷却记在 tower:ad_plasma')
  assert.ok(g.adWeaponFx.projectiles.length >= 1, '奇点弹出膛')
  T.run(g, 1.0)
  const cdA = g.ultCd
  assert.ok(cdA < cd1 - 0.9, '冷却在走')
  // 原版 1c2e7b6（f0f143e）：整备开着冷却照走（2bf27d7 是冻结），只有暂停菜单开着 / 正在看视频才冻结
  g.tower.openPrep()
  T.run(g, 1.0)
  assert.ok(Math.abs(g.ultCd - (cdA - 1.0)) < 0.03, `整备开着冷却照走：${cdA.toFixed(2)} → ${g.ultCd.toFixed(2)}`)
  g.tower.prepAction('close')
  T.run(g, 0.1)
  const cdB = g.ultCd
  g.openPause()
  T.run(g, 1.0)
  assert.ok(Math.abs(g.ultCd - cdB) < 1e-6, `暂停菜单开着冷却不走：${cdB.toFixed(2)} → ${g.ultCd.toFixed(2)}`)
  g.closePause()
  // 换层 / 进出塔（≈ ars_.clear(true)）：大招冷却跨层保留（原版 1c2e7b6，2bf27d7 是清掉）
  g.clearTowerSkillCds()
  assert.ok(Math.abs(g.ultCd - cdB) < 1e-6 && g.skillCds.has('tower:ad_plasma'), `换层后大招冷却留着：${g.ultCd.toFixed(2)}`)
  // 冷却中再按：一分钟以上提示「冷却中 m:ss」，不到一分钟「充能中，还剩N秒」（≤10 字）
  T.run(g, 1 / 60, inp => { inp.press.skill = true })
  v = view()
  assert.ok(v.hud.ult.cd > 0, '冷却中')
  {
    const tip = g.hud.log.map(t => t.text).filter(t => t.startsWith('充能中') || t.startsWith('冷却中')).pop()
    const c = Math.ceil(g.ultCd)
    assert.equal(tip, c >= 60 ? `冷却中 ${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}` : `充能中，还剩${c}秒`, `冷却中再按：${tip}`)
  }
  // Lv20：冷却 −30%；Lv30：一次三发
  TowerSave.setWeaponLevel('ad_plasma', 20)
  assert.ok(Math.abs(Tower.skillCooldown(def) - cd1 * 0.7) < 1e-9, 'Lv20 大招冷却 −30%')
  TowerSave.setWeaponLevel('ad_plasma', 30)
  g.skillCds.clear()
  T.run(g, 1 / 60)
  const p0 = g.adWeaponFx.projectiles.length
  faceWall(6)
  T.run(g, 1 / 60, inp => { inp.press.skill = true })
  assert.equal(g.adWeaponFx.projectiles.length - p0, 3, 'Lv30 一次三发')
  // 手机：技能键状态
  T.run(g, 0.2)
  console.log(`  技能键：爬塔大招冷却 ${cd1.toFixed(1)} 秒、整备时照走 / 暂停菜单冻结、换层保留、一分钟以上「冷却中 m:ss」、Lv20 −30%、Lv30 三发 ✓`)
}

// ---------------------------------------------------------------- 9. tower_free_up / tower_overdrive：看完 / 关闭 / 失败
{
  const counts = () => JSON.stringify(State.ads.counts)
  // free_up：通关卡上「免费升级 +1」
  const freeUp = async (mode) => {
    await restartFloor(2)
    TowerSave.data.freeUps = 0
    g.crumbleTowerRest(); Tower.onReached()
    T.run(g, 0.1)
    T.setAd(mode)
    const f0 = TowerSave.data.freeUps ?? 0, c0 = counts(), d0 = Tower.dailyFreeUpInfo()[0]
    const v = view()
    assert.ok(v.towerCards && v.towerCards.winOpen, '通关卡')
    const btn = v.towerCards.win.freeUpBtn
    assert.ok(btn.visible, '通关卡有「免费升级」看视频按钮')
    cb.onTowerCard('winFreeUp')
    await settle()
    T.run(g, 0.1)
    return { got: (TowerSave.data.freeUps ?? 0) - f0, counted: counts() !== c0, daily: Tower.dailyFreeUpInfo()[0] - d0 }
  }
  const ok = await freeUp('ok')
  assert.deepEqual([ok.got, ok.counted, ok.daily], [1, true, 1], `free_up 看完：免费升级 +1、计次：${JSON.stringify(ok)}`)
  const cancel = await freeUp('fail')
  assert.deepEqual([cancel.got, cancel.daily], [0, 0], `free_up 关闭：不发奖、不计今日次数：${JSON.stringify(cancel)}`)
  const fail = await freeUp('none')
  assert.deepEqual([fail.got, fail.daily], [0, 0], `free_up 失败：不发奖：${JSON.stringify(fail)}`)
  // 免费升级次数接进升级：用掉一次免费升，金币不动
  TowerSave.data.freeUps = 1
  const c0 = TowerSave.data.coins, lv0 = TowerSave.weaponLevel('ad_pulse')
  assert.equal(Tower.upgradeWeapon('ad_pulse', true)[0], lv0 < 30)
  if (lv0 < 30) assert.equal(TowerSave.data.coins, c0, '免费升不花金币')

  // overdrive：失败过 1 次后整备里「狂暴 30 秒」
  const od = async (mode) => {
    TowerCards.closeAll()
    TowerSave.data.floor = 3
    TowerSave.data.consecFails = 1
    if (TowerSave.data.adUsed) TowerSave.data.adUsed = {}
    Tower.openPrep()
    T.run(g, 0.1)
    T.setAd(mode)
    let v = view()
    assert.ok(v.towerPrep && v.towerPrep.overdrive && v.towerPrep.overdrive.frenzy, '整备：战前助推「狂暴」')
    cb.onTowerPrepAction('frenzy')
    await settle()
    T.run(g, 0.1)
    v = view()
    const st = Tower.overdriveState()
    return { armed: !!(st && st.armedForFloor === 3 && st.kind === 'frenzy') }
  }
  const odCancel = await od('fail')
  assert.equal(odCancel.armed, false, 'overdrive 关闭：不准备助推')
  const odFail = await od('none')
  assert.equal(odFail.armed, false, 'overdrive 失败：不准备助推')
  const odOk = await od('ok')
  assert.equal(odOk.armed, true, 'overdrive 看完：本层狂暴已准备')
  // 开打：狂暴生效（伤害 ×2、出手 ×1.5）
  const d0 = Tower.damageMul(), s0 = Tower.swingMul()
  g.tower.prepAction('start')
  await settle()
  T.run(g, 0.3)
  assert.ok(Tower.isFrenzyActive(), '狂暴生效')
  assert.ok(Math.abs(Tower.damageMul() / d0 - 2) < 1e-9 && Math.abs(Tower.swingMul() / s0 - 1.5) < 1e-9, '狂暴：伤害 ×2、出手 ×1.5')
  T.setAd('ok')
  console.log('  广告：tower_free_up / tower_overdrive 看完发奖、关闭 / 失败不发奖不计次 ✓')
}

// ---------------------------------------------------------------- 10. 提示 ≤10 字、退塔
{
  assert.deepEqual(longTips, [], `局内提示都不超过 10 个字：${longTips.join(' / ')}`)
  const keepCd = g.skillCds.get('tower:ad_plasma') ?? 0
  assert.ok(keepCd > 1, `退塔前爬塔蓝焰炮还在冷却（${keepCd.toFixed(1)} 秒）`)
  Tower.exit()
  await settle()
  T.run(g, 0.2)
  assert.equal(Tower.active(), false)
  assert.equal(TowerFx.count(), 0, '退塔：TowerFx 清空')
  // 原版 1c2e7b6（f0f143e）：大招冷却本次启动里跨层 / 退塔保留（2bf27d7 退塔清掉），按真实时间接着走
  const leftCd = g.skillCds.get('tower:ad_plasma') ?? 0
  assert.ok(leftCd > 0 && leftCd <= keepCd, `退塔：爬塔大招冷却留着（${keepCd.toFixed(1)} → ${leftCd.toFixed(1)} 秒）`)
  console.log('  局内提示 ≤10 字、退塔清特效、大招冷却留着 ✓')
}

console.log('game-tower-m2：破城巨锤模型 / 三段 / 无冷却 / 点按缓冲 / 冲击波 / 震裂区、升级与技能、三把档位、技能键、free_up / overdrive 广告 全部通过')
