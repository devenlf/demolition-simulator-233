// 爬塔 M4a 验收截图（run.mjs 外壳）：5 把单发超武（链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机）各截 待机模型、普攻命中、命中后、强化（Lv10 / 20 / 30），
// 加超武面板（5 把可视频解锁）、Boss 通关卡「解锁链锤」、失败卡「试用」。对照 资料/超武与首页入口-截图（super_list 等）、资料/爬塔验收 里的 M4a 图。
//   node tools/browser/run.mjs tools/browser/tower-m4a-shots.mjs --gpu --size 844x390@2 --port 18530 --out .cache/tower-m4a-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-m4a-shots.mjs --gpu --pc --size 1280x590@1 --port 18531 --out .cache/tower-m4a-shots/pc
// 每张打印：工具 / 阶段 / glow / 模型（glb / 占位）/ TowerFx 实例数 / 超武节点数 / 分帧队列 / 每帧峰值格数。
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
    return `工具 ${cur ? cur.id : '-'} · ${g.tools.phase()} · glow ×${g.tools.glowPulse().toFixed(2)} · 模型 ${vm ? (vm.fallback ? '占位' : 'glb') : '-'}` +
      ` · TowerFx ${c.towerFx.list().filter(i => i.visible).length} 个 · 超武节点 ${a.fxNodes} · 队列 ${a.sliced}/${a.deferred} · 峰值 ${a.maxSlicedCells} 格 · 准星 ${g.aim.text || '-'}`
  })
  const shot = async (name, note = '') => {
    await t.shot(name)
    console.log('截图', name, '|', await st(), note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  /** 站到主楼正前方、朝楼中心（pitch 度），沿视线走到离第一面墙 dist 米；yawOff 偏一点换一块完好的墙面 */
  const face = (dist = 3, pitch = 4, yawOff = 0) => t.ev((dist, pitch, yawOff) => {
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
    const yr = g.player.yaw * Math.PI / 180, hd = r.t * Math.cos(pitch * Math.PI / 180)
    const mv = Math.max(0, hd - dist)
    g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
    return 'ok ' + g.aimRay(60).t.toFixed(2)
  }, dist, pitch, yawOff)
  const press = on => t.ev(on => { globalThis.__chailou.hold(on) }, on)
  const untilRaf = (cond, timeout, arg) => t.page.waitForFunction(cond, { timeout, polling: 'raf' }, arg)
  const impacts = () => t.ev(() => globalThis.__chailou.game.impacts)
  /** 按住 hold 毫秒再松，等到出手那一帧 */
  const fireAndWait = async (hold = 40, n = 1) => {
    // 楼拆得差不多会弹通关卡（出手冻结）：收起卡片、重开本层、装回手上那把
    await t.ev(() => {
      const c = globalThis.__chailou, g = c.game
      if (c.tower.phase() !== 'play' || g.isModal()) {
        const id = g.tools.current().id, f = c.tower.displayFloor()
        c.towerCards.closeAll(); c.towerStart(f); c.tower.equipWeapon(id)
      }
    })
    await t.wait(300)
    const i0 = await impacts()
    await t.ev(() => globalThis.__chailou.game.tools.resetTowerCooldowns())
    await press(true)
    await t.wait(hold)
    await press(false)
    await untilRaf(a => globalThis.__chailou.game.impacts >= a[0] + a[1], 5000, [i0, n]).catch(() => console.log('（这一下没出手）'))
  }
  /** 拥有 + 等级 + 开第 floor 层 + 装上，等 .glb 读到（懒加载） */
  const equip = async (id, lv, floor) => {
    await t.ev((id, lv, floor) => {
      const c = globalThis.__chailou
      c.towerOwn(id); c.towerSetWeaponLevel(id, lv)
      c.towerSave.data.best = Math.max(c.towerSave.data.best || 0, 100)
      c.towerStart(floor)
    }, id, lv, floor)
    await waitFloor(floor)
    await t.ev(id => { const c = globalThis.__chailou; c.tower.equipWeapon(id) }, id)
    await until(t, id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, 15000, id)
    await t.wait(400)
  }

  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetCoins(88000) })

  // ---------------------------------------------------------------- 超武面板（5 把可视频解锁）
  await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.best = 100; c.tower.openPrep(); c.game.tower.openSuper(true) })
  await t.wait(600)
  await shot('00_super_list', '（对照 超武与首页入口-截图/super_list.png：首领已击破 →「视频解锁」）')
  await t.ev(() => { const g = globalThis.__chailou.game; g.tower.backFromSuper(); g.tower.prepAction('close') })
  await t.wait(300)

  // ---------------------------------------------------------------- 链锤
  await equip('chain_hammer', 1, 5)
  await face(5, 4)
  await t.wait(900)
  await shot('10_chain_idle', '（链锤待机：深蓝锤头 + 电青发光、单手手套）')
  await fireAndWait()
  await shot('11_chain_hit', '（普攻：甩链光束 + 命中爆点 + 4 道跳跃电弧）')
  await t.wait(180)
  await shot('12_chain_after', '（命中后：电弧 / 坑 / 碎块）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('chain_hammer', 30); c.towerArsenal.get('chain_hammer').Clear() })
  for (let k = 0; k < 4; k++) { await face(5, 4, (k - 2) * 7); await fireAndWait(); await t.wait(420) }
  await face(5, 4, 9)
  await fireAndWait()
  await t.wait(30)
  await shot('13_chain_lv30_thunder', '（Lv20 起每 5 击天雷：14 米光柱 + 电弧 + 3 米贴地环；Lv10 6 跳、Lv30 不衰减）')

  // ---------------------------------------------------------------- 集束枪
  await equip('cluster_gun', 1, 6)
  await face(6, 3)
  await t.wait(900)
  await shot('20_cluster_idle', '（集束枪待机：军绿枪身 + 橙色发光、双手；准星「粘弹 6/6」）')
  const d0 = await t.ev(() => globalThis.__chailou.towerArsenal.get('cluster_gun')._DebugState().detonations)
  for (let k = 0; k < 3; k++) { await face(6, 3, (k - 1) * 6); await fireAndWait(); await t.wait(30) }
  await shot('21_cluster_stuck', '（粘弹贴墙：军绿弹壳 + 发光橙核脉动，1 秒后起爆）')
  await untilRaf(d0 => globalThis.__chailou.towerArsenal.get('cluster_gun')._DebugState().detonations > d0, 5000, d0)
  await shot('22_cluster_detonate', '（起爆：爆点 + 贴地环 + 相邻 2 米连环引爆的光束）')
  await t.wait(300)
  await shot('23_cluster_after', '（连爆后的坑）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('cluster_gun', 30); c.towerArsenal.get('cluster_gun').Clear() })
  for (let k = 0; k < 8; k++) { await face(6, 3, (k - 3.5) * 2); await fireAndWait(); await t.wait(80) }
  await t.wait(200)
  await shot('24_cluster_lv30', '（Lv10 弹匣 10、Lv20 引信 0.5 秒、Lv30 连爆 3 米：一串连环引爆）')

  // ---------------------------------------------------------------- 链枷（按住型）
  await equip('flail', 1, 7)
  await face(2.6, 4)
  await t.wait(900)
  await shot('30_flail_idle', '（链枷待机：铁黑 + 红色发光、双手）')
  const f0 = await impacts()
  await t.ev(() => globalThis.__chailou.game.tools.resetTowerCooldowns())
  await press(true)
  await untilRaf(f0 => globalThis.__chailou.game.impacts > f0, 5000, f0)
  await shot('31_flail_sweep', '（按住：挥出去沿弧线 4 点横扫，红色爆点 + 甩球残影）')
  await t.wait(400)
  await shot('32_flail_holding', '（按着：停在 hold 姿态，glow 1.5 + 0.4·sin(10t)）')
  await press(false)
  await untilRaf(f0 => globalThis.__chailou.game.impacts > f0 + 1, 5000, f0)
  await shot('33_flail_return', '（松手：收回再扫一遍）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('flail', 30) })
  await face(2.6, 4, 15)
  await t.ev(() => globalThis.__chailou.game.tools.resetTowerCooldowns())
  const f1 = await impacts()
  await press(true)
  await untilRaf(f1 => globalThis.__chailou.game.impacts > f1, 5000, f1)
  await t.wait(200)
  await press(false)
  await untilRaf(f1 => globalThis.__chailou.game.impacts > f1 + 1, 5000, f1)
  await shot('34_flail_lv30_shock', '（Lv20 双球、Lv30 收回冲击波：贴地环 + 大爆点）')

  // ---------------------------------------------------------------- 轨道炮（蓄力型）
  await equip('railgun', 1, 8)
  await face(7, 3)
  await t.wait(900)
  await shot('40_rail_idle', '（轨道炮待机：陶瓷白炮身 + 电蓝发光、双手）')
  await t.ev(() => globalThis.__chailou.game.tools.resetTowerCooldowns())
  await press(true)
  await t.wait(900)
  await shot('41_rail_charging', '（蓄力中：glow 1.2 + 3.2·蓄力）')
  const r0 = await impacts()
  await press(false)
  await untilRaf(r0 => globalThis.__chailou.game.impacts > r0, 5000, r0)
  await shot('42_rail_fire', '（松开：贯穿光束 + 隧道爆点 + 每 4 米横切冲击波）')
  await t.wait(250)
  await shot('43_rail_after', '（贯穿隧道）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('railgun', 30) })
  await face(7, 3, 12)
  await fireAndWait(950)
  await t.wait(230)
  await shot('44_rail_lv30_endblast', '（Lv10 隧道 2 米、Lv20 蓄力 0.8 秒、Lv30 末端 0.2 秒后二次爆裂）')

  // ---------------------------------------------------------------- 打桩机
  await equip('quake_piler', 1, 9)
  await face(2.5, 6)
  await t.wait(900)
  await shot('50_quake_idle', '（打桩机待机：工程黄 + 土橙发光、双手）')
  await fireAndWait()
  await shot('51_quake_hit', '（砸地：双层贴地环 + 爆点 + 碎块，专打底层 3.5 米承重）')
  await t.wait(500)
  await shot('52_quake_after', '（抽底后的塌方）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerSetWeaponLevel('quake_piler', 30) })
  await face(2.5, 6, 20)
  await fireAndWait()
  await t.wait(620)
  await shot('53_quake_lv30_aftershock', '（Lv10 半径 14、Lv20 冷却 2.5 秒、Lv30 0.55 / 1.1 秒两次余震）')

  // ---------------------------------------------------------------- Boss 卡「解锁链锤」、失败卡「试用」
  await t.ev(() => {
    const c = globalThis.__chailou, d = c.towerSave.data
    for (const id of ['chain_hammer', 'cluster_gun', 'flail', 'railgun', 'quake_piler']) if (d.weapons) delete d.weapons[id]
    for (const id of ['ad_pulse', 'ad_rocket', 'ad_plasma']) c.towerOwn(id) // M2 三把先拿着（失败卡「试用」才轮到链锤）
    d.equipped = 'tower_hammer'
  })
  await t.ev(() => { const c = globalThis.__chailou; c.towerStart(30) })
  await waitFloor(30)
  await t.ev(() => { globalThis.__chailou.towerWin() })
  await t.wait(800)
  await shot('60_boss_win_unlock', '（第 30 层 Boss 通关卡：「解锁链锤」看视频按钮，对照 爬塔验收 M3r3 m3_03）')
  await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerSave.data.consecFails = 1; c.towerSave.data.adUsed = {}; c.towerStart(31) })
  await waitFloor(31)
  await t.ev(() => { globalThis.__chailou.towerFail() })
  await t.wait(800)
  await shot('61_fail_trial', '（失败卡：战前助推「试用链锤」）')

  const peak = await t.ev(() => globalThis.__chailou.game.arsenal.stats().maxSlicedCells)
  console.log('超武每帧峰值格数', peak)
  console.log('页面报错', errors.length, errors.slice(0, 3).join(' | '))
}
