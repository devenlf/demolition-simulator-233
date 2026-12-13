// 爬塔 M4b 验收截图（run.mjs 外壳）：4 把双模清屏超武（黑洞 / 空袭 / 龙卷风 / 核爆）各截 待机模型、普攻命中、大招持续体几个阶段（照原版
// 资料/爬塔验收/M4b截图2 的 ult1 / ult2 / ult3 时间点：按下大招后 黑洞 0.45 / 1.74 / 3.35 秒、空袭 1.28 / 3.69 / 4.32、龙卷风 0.8 / 2.74 / 5.18、
// 核爆 0.29 / 0.6 / 1.54）+ Lv30 强化（黑洞两个 / 空袭巨弹 / 龙卷风终点爆开 / 核爆二次冲击波），加超武面板（9 把都能视频解锁）、
// 第 90 层 Boss 卡「解锁空袭信标」（看完到手）、失败卡「试用」。原版截图在第 20 层（首领层），这里同一层、出生点机位。
//   node tools/browser/run.mjs tools/browser/tower-m4b-shots.mjs --gpu --size 844x390@2 --port 18540 --out .cache/tower-m4b-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-m4b-shots.mjs --gpu --pc --size 1280x590@1 --port 18541 --out .cache/tower-m4b-shots/pc
// 每张打印：工具 / 阶段 / glow / 模型 / TowerFx 实例数 / M4b 特效节点实例数 / 分帧队列 / 每帧峰值格数 / 武器统计。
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
    const vm = cur ? g.viewModels.get(cur.id) : null
    const a = g.arsenal.stats()
    const m4b = g.arsenal.m4bScene.collect().length
    const W = cur ? c.towerArsenal.get(cur.id) : null
    const s = W && W.GetStats ? W.GetStats() : null
    const brief = s ? Object.entries(s).filter(([k, v]) => typeof v === 'number' && v && !/^last|max|Ms$/.test(k)).map(([k, v]) => `${k}=${Math.round(v * 100) / 100}`).join(' ') : ''
    return `工具 ${cur ? cur.id : '-'} · ${g.tools.phase()} · glow ×${g.tools.glowPulse().toFixed(2)} · 模型 ${vm ? (vm.fallback ? '占位' : 'glb') : '-'}` +
      ` · TowerFx ${c.towerFx.list().filter(i => i.visible).length} · M4b 节点 ${m4b} · 队列 ${a.sliced}/${a.deferred} · 峰值 ${a.maxSlicedCells} 格 · ${brief}`
  })
  const shot = async (name, note = '') => {
    await t.shot(name)
    console.log('截图', name, '|', await st(), note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  /** 出生点朝主楼（pitch 度、yawOff 偏一点）；dist 给了就沿视线走到离第一面墙 dist 米（null = 站在出生点，同原版截图机位） */
  const face = (dist = null, pitch = 4, yawOff = 0) => t.ev((dist, pitch, yawOff) => {
    const g = globalThis.__chailou.game, m = g.site.main
    if (!m) return 'no main'
    g.placeTowerFloorStart(null, null, m)
    const [x0, , z0, x1, , z1] = m.bounds()
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const px = g.player.x, pz = g.player.z
    g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI + yawOff
    g.player.pitch = pitch
    g.player.stun = 0
    const r = g.aimRay(60)
    if (!r.wall) return 'no wall'
    if (dist == null) return 'spawn ' + r.t.toFixed(2)
    const yr = g.player.yaw * Math.PI / 180, hd = r.t * Math.cos(pitch * Math.PI / 180)
    const mv = Math.max(0, hd - dist)
    g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
    return 'ok ' + g.aimRay(60).t.toFixed(2)
  }, dist, pitch, yawOff)
  const press = on => t.ev(on => { globalThis.__chailou.hold(on) }, on)
  const untilRaf = (cond, timeout, arg) => t.page.waitForFunction(cond, { timeout, polling: 'raf' }, arg)
  const impacts = () => t.ev(() => globalThis.__chailou.game.impacts)
  const fireAndWait = async (hold = 40) => {
    const i0 = await impacts()
    await t.ev(() => globalThis.__chailou.game.tools.resetTowerCooldowns())
    await press(true)
    await t.wait(hold)
    await press(false)
    await untilRaf(a => globalThis.__chailou.game.impacts > a, 5000, i0).catch(() => console.log('（这一下没出手）'))
  }
  /** 放大招（清掉冷却），返回按下的 performance.now() */
  const ult = () => t.ev(() => { const c = globalThis.__chailou; c.game.skillCds.clear(); c.skill(); return performance.now() })
  /** 等到按下大招后 sec 秒（真实时间，同原版截图按真实时间截） */
  const at = async (t0, sec) => { const now = await t.ev(() => performance.now()); const left = t0 + sec * 1000 - now; if (left > 0) await t.wait(left) }
  void at
  /** 拥有 + 等级 + 开第 floor 层 + 装上，等 .glb 读到（懒加载） */
  const equip = async (id, lv, floor) => {
    await t.ev((id, lv, floor) => {
      const c = globalThis.__chailou
      c.towerOwn(id); c.towerSetWeaponLevel(id, lv)
      c.towerSave.data.best = Math.max(c.towerSave.data.best || 0, 120)
      c.towerCards.closeAll()
      c.towerStart(floor)
    }, id, lv, floor)
    await waitFloor(floor)
    await t.ev(id => { const c = globalThis.__chailou; c.tower.equipWeapon(id); c.towerArsenal.get(id).Clear() }, id)
    await until(t, id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, 15000, id)
    await t.wait(400)
  }
  const idle = id => until(t, id => !globalThis.__chailou.towerArsenal.get(id).HasActive(), 20000, id).catch(() => {})

  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetCoins(88000) })

  // ---------------------------------------------------------------- 超武面板（9 把可视频解锁，拉到底看 M4b 四把）
  await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.best = 120; c.tower.openPrep(); c.game.tower.openSuper(true) })
  await t.wait(600)
  await t.ev(() => { const el = document.getElementById('tower_super_view'); if (el) el.scrollTop = el.scrollHeight })
  await t.wait(300)
  await shot('00_super_list_m4b', '（超武面板拉到底：黑洞坍缩器 / 空袭信标 / 龙卷风发生器 / 微型核爆弹 首领已击破 →「视频解锁」，不再「暂未实装」）')
  await t.ev(() => { const g = globalThis.__chailou.game; g.tower.backFromSuper(); g.tower.prepAction('close') })
  await t.wait(300)

  // 大招三个阶段：原版 M4b截图2 按真实时间截（按下后 黑洞 0.45 / 1.74 / 3.35 秒、空袭 1.28 / 3.69 / 4.32、龙卷风 0.8 / 2.74 / 5.18、核爆 0.29 / 0.6 / 1.54）；
  // 这里按游戏里的状态截同样的阶段（无头 Chrome 帧率波动 + 顿帧 / 慢动作会让真实时间和游戏时间对不上）
  const PLAN = {
    black_hole: { n: 1, pitch: 6, phase: [
      ['s.holes.length > 0', 60, '刚展开：品红展开爆点 + 暗核 + 能量球 + 吸积环'],
      ['s.holes.length > 0 && s.holes[0].t >= 1.6', 0, '剥蚀中：暗核 + 品红能量球 + 两道吸积环 + 14 个绕行碎块，碎屑被吸进涡心'],
      ['s.stats.implodes > 0', 90, '内爆：双层立体冲击环（一道斜 64°）+ 塌方'],
    ] },
    airstrike: { n: 2, pitch: 5, phase: [
      ['s.beacons.length > 0 && s.beacons[0].state === "arming" && s.beacons[0].t >= 0.9', 0, '信标落地预警：红灯闪 + 24 米红色引导光柱 + 区域环 + 立面 4 个呼吸预警圈'],
      ['s.stats.bombsSpawned >= 3', 0, '投弹中：沙黄航弹斜向俯冲、白橘烟尾、落点圈收缩'],
      ['s.stats.bombsExploded >= 5', 40, '地毯轰炸：一串红橙爆点 + 贴地环 + 塌方'],
    ] },
    tornado: { n: 3, pitch: 4, phase: [
      ['s.cyclones.length > 0 && s.cyclones[0].t >= 0.7', 0, '风柱放出：14 条青绿螺旋风带 + 4 层涡环 + 8 颗石块，11.5 米高'],
      ['s.cyclones.length > 0 && s.cyclones[0].t >= 2.6', 0, '直行贯穿：每 0.25 秒三高度拆墙、碎屑卷进风柱'],
      ['s.cyclones.length > 0 && s.cyclones[0].t >= 5.0', 0, '走进楼里：沿路撕开的通道'],
    ] },
    nuke: { n: 4, pitch: 6, phase: [
      ['s.projs.some(p => p.kind === "nuke" && p.traveled >= 5)', 0, '弹头飞行：橄榄弹体 + 黄色弹尖'],
      ['s.stats.nukesDetonated > 0', 60, '引爆闪白（0.34 秒暖白）+ 蘑菇云起 + 两道冲击环、0.4 秒内 5 圈结算'],
      ['s.clouds.length > 0 && s.clouds[0].t >= 1.0', 0, '蘑菇云升起（茎 2 → 13.5 米、帽压扁 0.58）+ 冲击环到 R 12，Boss 层封顶 60%'],
    ] },
  }
  const phaseOf = (id, cond) => untilRaf(a => {
    const s = globalThis.__chailou.towerArsenal.get(a[0])._DebugState()
    return new Function('s', 'return ' + a[1])(s)
  }, 20000, [id, cond]).catch(() => console.log('（没等到：' + cond + '）'))
  for (const id of ['black_hole', 'airstrike', 'tornado', 'nuke']) {
    const p = PLAN[id]
    await equip(id, 1, 20)
    console.log('机位', await face(null, p.pitch))
    await t.wait(900)
    await shot(`${p.n}0_${id}_hold`, `（对照 M4b截图2/m4b_${id}_hold：待机模型）`)
    await fireAndWait()
    await t.wait(id === 'airstrike' ? 30 : (id === 'nuke' ? 650 : 250))
    await shot(`${p.n}1_${id}_fire`, `（对照 M4全部截图/m4_${id}_fire：普攻 ${{ black_hole: '引力脉冲弹', airstrike: '激光点射', tornado: '风刃', nuke: '微核手雷' }[id]}）`)
    await idle(id)
    await face(null, p.pitch)
    await t.wait(300)
    await ult()
    for (let k = 0; k < 3; k++) {
      const [cond, ms, note] = p.phase[k]
      await phaseOf(id, cond)
      if (ms) await t.wait(ms)
      await shot(`${p.n}${k + 2}_${id}_ult${k + 1}`, `（对照 M4b截图2/m4b_${id}_ult${k + 1}：${note}）`)
    }
    await idle(id)
  }

  // ---------------------------------------------------------------- Lv30 强化
  // Lv30 在第 19 层（街边单、不是首领层：没有 60% 封顶；核爆除外），出生点机位
  await equip('black_hole', 30, 19)
  await face(null, 6, -8)
  await t.wait(600)
  await ult()
  await t.wait(500)
  await face(null, 6, 8)
  await t.wait(100)
  await ult()
  await phaseOf('black_hole', 's.holes.length === 2 && s.holes[1].t >= 0.8')
  await shot('50_black_hole_lv30_two', '（Lv10 吸附 8 米、Lv20 冷却 4 秒、Lv30 场上两个黑洞）')
  await phaseOf('black_hole', 's.holes.some(h => h.shrinkStarted && h.t >= 2.9)')
  await shot('51_black_hole_compress', '（最后 0.22 秒 u² 压缩：暗核 / 能量球 / 吸积环收缩、压缩环由 3.8 收到 0.3）')
  await idle('black_hole')
  await equip('airstrike', 30, 19)
  await face(null, 5)
  await t.wait(500)
  await ult()
  await phaseOf('airstrike', 's.bombs.some(b => b.isMega && b.traveled >= 4)')
  await shot('52_airstrike_lv30_mega', '（Lv10 12 枚、Lv30 收尾巨弹：大一号弹体 + 3.4 米落点圈）')
  await phaseOf('airstrike', 's.stats.megaBombsExploded > 0')
  await t.wait(60)
  await shot('52b_airstrike_lv30_mega_hit', '（巨弹落地：大爆点 + 贴地环）')
  await idle('airstrike')
  await equip('tornado', 30, 19)
  await face(null, 4)
  await t.wait(500)
  await ult()
  await phaseOf('tornado', 's.stats.endBursts > 0')
  await t.wait(60)
  await shot('53_tornado_lv30_endburst', '（Lv10 持续 12 秒、Lv20 两个、Lv30 终点强力爆开）')
  await idle('tornado')
  await equip('nuke', 30, 20) // 第 20 层首领层：60% 封顶，楼还在，看得见二次冲击波（第 19 层一发就夷平、直接弹通关卡）
  await face(null, 6)
  await t.wait(500)
  await ult()
  await phaseOf('nuke', 's.stats.secondWaves > 0')
  await t.wait(80)
  await shot('54_nuke_lv30_second_wave', '（Lv10 冷却 22 秒、Lv20 半径 16 米、Lv30 0.44 秒后 1.25 倍二次冲击波）')
  await idle('nuke')

  // ---------------------------------------------------------------- 第 90 层 Boss 卡「解锁空袭信标」、失败卡「试用」
  await t.ev(() => {
    const c = globalThis.__chailou, d = c.towerSave.data
    for (const id of ['black_hole', 'airstrike', 'tornado', 'nuke']) if (d.weapons) delete d.weapons[id]
    for (const id of ['chain_hammer', 'cluster_gun', 'flail', 'railgun', 'quake_piler', 'ad_pulse', 'ad_rocket', 'ad_plasma']) c.towerOwn(id)
    d.equipped = 'tower_hammer'
    c.towerCards.closeAll()
    c.towerStart(90)
  })
  await waitFloor(90)
  await t.ev(() => { const c = globalThis.__chailou; c.tower.onReached() })
  await t.wait(800)
  await shot('60_f90_boss_unlock', '（对照 M5floors截图3 m5_03：第 90 层 Boss 卡「解锁空袭信标」）')
  await t.cb('onTowerCard', 'winWeapon')
  await t.wait(1500)
  await shot('61_f90_unlocked', '（看完视频：空袭信标到手（m5_04），不再「暂未实装」）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerSave.data.consecFails = 1; c.towerSave.data.adUsed = {}; c.towerStart(91) })
  await waitFloor(91)
  await t.ev(() => { globalThis.__chailou.towerFail() })
  await t.wait(800)
  await shot('62_fail_trial', '（失败卡：战前助推「试用黑洞器」）')

  const toasts = await t.ev(() => globalThis.__chailou.toasts())
  console.log('局内提示', toasts.filter(x => x.length > 10).length, '条超过 10 字', toasts.includes('暂未实装') ? '（有「暂未实装」！）' : '')
  const peak = await t.ev(() => globalThis.__chailou.game.arsenal.stats())
  console.log('超武每帧峰值格数', peak.maxSlicedCells, '· M4b 节点实例峰值', peak.m4bPeak)
  console.log('页面报错', errors.length, errors.slice(0, 3).join(' | '))
}
