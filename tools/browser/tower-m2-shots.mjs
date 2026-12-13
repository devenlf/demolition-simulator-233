// 爬塔 M2 手感验收截图（run.mjs 外壳）：破城巨锤（.glb 模型、轻点 / 蓄力 / 蓄满砸中 / 冲击波 / Lv30 震裂区）、火箭攻击键倒计时、蓝焰大招技能键，
// 对照 资料/巨锤手感-截图（hammer_tap / hammer_charged / rocket_cooldown，电脑预览 1.0.25+）和手机实录 资料/手机实录-原版/adb/08_tower_*.png（1.0.24，看质感）。
//   node tools/browser/run.mjs tools/browser/tower-m2-shots.mjs --gpu --size 844x390@2 --port 18571 --out .cache/tower-m2-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-m2-shots.mjs --gpu --pc --size 1280x590@1 --port 18572 --out .cache/tower-m2-shots/pc
// 每张打印：工具 / 阶段 / 蓄力 / glow 倍数 / 冲击波次数 / TowerFx 实例数 / 闪屏不透明度 / 攻击键倒计时。
import { until } from './scenarios/_flow.mjs'

export default async function (t) {
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1200)
  const st = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game
    const cur = g.tools.current()
    return `工具 ${cur ? cur.id : '-'} · ${g.tools.phase()} · 蓄力 ${g.tools.chargeLevel().toFixed(2)} · glow ×${g.tools.glowPulse().toFixed(2)} · 冲击波 ${g.hammerShockwaves} · 震裂区 ${g.hammerQuakes}` +
      ` · TowerFx ${c.towerFx.list().filter(i => i.visible).length} 个 · 闪屏 ${g.hud.flashOpacity().toFixed(2)} · 攻击键 ${g.atkCd.left.toFixed(1)} 秒 · 大招 ${g.ultCd.toFixed(1)} 秒` +
      ` · 模型 ${g.viewModels.get('tower_hammer') ? (g.viewModels.get('tower_hammer').fallback ? '借大锤' : 'glb') : '-'}`
  })
  const shot = async (name, note = '') => {
    await t.shot(name)
    console.log('截图', name, '|', await st(), note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  /** 站到主楼正前方、朝楼中心（低头 pitch 度），沿视线走到离第一面墙 dist 米（巨锤够得着 3.1 米）；yawOff 偏一点换一块完好的墙面 */
  const face = (dist = 1.4, pitch = 4, yawOff = 0) => t.ev((dist, pitch, yawOff) => {
    const g = globalThis.__chailou.game, m = g.site.main
    if (!m) return 'no main'
    g.placeTowerFloorStart(m)
    const [x0, , z0, x1, , z1] = m.bounds()
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const px = g.player.x, pz = g.player.z
    g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI + yawOff
    g.player.pitch = pitch
    g.player.stun = 0
    const r = g.aimRay(60)
    if (!r.wall) return 'no wall'
    const yr = g.player.yaw * Math.PI / 180, hd = r.t * Math.cos(pitch * Math.PI / 180)
    const mv = Math.max(0, hd - dist)
    g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
    return 'ok ' + g.aimRay(4).t.toFixed(2)
  }, dist, pitch, yawOff)
  const press = on => t.ev(on => { globalThis.__chailou.hold(on) }, on)
  /** 每帧查（砸中那一帧的特效只有 0.14–0.4 秒） */
  const untilRaf = (cond, timeout, arg) => t.page.waitForFunction(cond, { timeout, polling: 'raf' }, arg)
  /** 点一下，等到砸中那一帧（g.impacts 变了）再截 */
  const tapAndWaitImpact = async () => {
    const i0 = await t.ev(() => globalThis.__chailou.game.impacts)
    await press(true)
    await t.wait(40)
    await press(false)
    await untilRaf(i0 => globalThis.__chailou.game.impacts > i0, 3000, i0)
  }

  // ---------------------------------------------------------------- 第 1 层：破城巨锤
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetCoins(8800) })
  await face(2.4, 2)
  await t.wait(1800)
  await shot('01_hammer_idle', '（对照 hammer_tap.png 右侧巨锤 / 手机 08_tower_1：金色高光偏暖黄、发光菱形呼吸、双手手套）')
  await face(1.5, 6, -10)
  await t.wait(500)
  await tapAndWaitImpact()
  await shot('02_hammer_tap_hit', '（对照 hammer_tap.png / 08_tower_2：轻点一锤，命中闪光 + 贴墙圆环 + 碎块粉尘，烟尘偏白）')
  await t.wait(350)
  await shot('03_hammer_tap_after', '（对照 08_tower_3：碎块 / 粉尘散开，金币飘字）')
  // 蓄力
  await face(1.6, 6, 8)
  await press(true)
  await t.wait(500)
  await shot('04_hammer_charging', '（对照 08_tower_4：举锤蓄力，glow 变亮、蓄力圈）')
  await t.wait(700)
  await shot('05_hammer_charged_full', '（蓄满 ×4.2：发光菱形最亮、锤身抖）')
  const i0 = await t.ev(() => globalThis.__chailou.game.impacts)
  await press(false)
  await t.wait(30)
  await shot('06_hammer_swing_trail', '（对照 08_tower_5：蓄满挥下的金色拖尾）')
  await untilRaf(i0 => globalThis.__chailou.game.impacts > i0, 3000, i0)
  await shot('07_hammer_charged_hit', '（对照 hammer_charged.png / 08_tower_6：蓄满砸中双环 + 暖金闪屏 + 冲击波贴地双环 + 余波环 + 火星）')
  await t.wait(250)
  await shot('08_hammer_shock_after', '（对照 08_tower_7：烟尘散开、冲击波余波环外扩）')
  // 第 3 锤冲击波（轻点 3 下）
  await t.ev(() => { globalThis.__chailou.tower.resetHammerHits() })
  for (let k = 0; k < 2; k++) { await face(1.5, 6, 12 + k * 4); await tapAndWaitImpact(); await t.wait(450) }
  await face(1.5, 6, -14)
  await tapAndWaitImpact()
  await t.wait(60)
  await shot('09_hammer_third_shockwave', '（每 3 锤一圈冲击波：贴地双环 + 余波环）')
  await t.wait(400)
  await shot('09b_hammer_after_three', '（冲击波拆出的坑）')
  // Lv30 震裂区
  await t.ev(() => { const c = globalThis.__chailou; c.towerStart(1) })
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.starter = 1; c.towerSetWeaponLevel('tower_hammer', 30); c.tower.resetHammerHits() })
  await face(1.6, 6, 8)
  await press(true)
  await t.wait(1150)
  const iq = await t.ev(() => globalThis.__chailou.game.impacts)
  await press(false)
  await untilRaf(iq => globalThis.__chailou.game.impacts > iq, 3000, iq)
  await t.wait(500)
  await shot('10_hammer_lv30_quake', '（Lv30：蓄满落地留 3 秒震裂区，金边圈 + 半透明发光圆盘，每 0.5 秒一跳）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('tower_hammer', 1) })

  // ---------------------------------------------------------------- 火箭：攻击键冷却倒计时
  await t.ev(() => { const c = globalThis.__chailou; c.towerStart(1) })
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerOwn('ad_rocket'); c.game.equip('ad_rocket') })
  await face(6, 4)
  await t.wait(600)
  await press(true)
  await t.wait(60)
  await press(false)
  await t.wait(1400)
  await shot('11_rocket_cooldown', '（对照 rocket_cooldown.png：攻击键暗扇形 + 蓝圈 + 剩余秒数；手机触控面板才有，电脑没有攻击键）')

  // ---------------------------------------------------------------- 蓝焰：技能键大招冷却
  await t.ev(() => { const c = globalThis.__chailou; c.towerOwn('ad_plasma'); c.game.equip('ad_plasma') })
  await t.wait(500)
  await face(5, 4)
  await t.ev(() => { globalThis.__chailou.skill() })
  await t.wait(700)
  await shot('12_plasma_skill_cooldown', '（技能键「奇点炮」冷却圈；电脑是左边技能按钮 + 冷却圈）')

  console.log('页面报错', errors.length, errors.slice(0, 3).join(' | '))
}
