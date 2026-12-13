// 爬塔 M5（81–120 全城加固 + 121 起无限层）验收截图（run.mjs 外壳）：第 81 / 90 / 100 / 117 / 120 层开局、Boss 卡（第 90 / 100 / 120 层）、
// 「解锁<武器>」指向 M4 未移植武器的拦截提示、超武面板（90–120 层的四把）、「去第 121 层」后的搬运中、无限第 1 圈开局（第 121 层）、
// 无限圈 Boss（第 130 层）开局与通关卡、第 161 层（第 2 圈）、成绩页「爬塔最高层 · 无限第 k 圈」。
// 对照 资料/爬塔验收/M5floors截图3（m5_01_f81 … m5_12_f161；旧截图顶栏是「/80%」，现在是 100%）。
//   node tools/browser/run.mjs tools/browser/tower-m5-shots.mjs --gpu --size 844x390@2 --port 18521 --out .cache/tower-m5-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-m5-shots.mjs --gpu --pc --size 1280x590@1 --port 18522 --out .cache/tower-m5-shots/pc
// 每张打印：层 / 阶段 / 顶栏 / 卡 / District 栋数·激活·可拆格 / 整图装了几次 / 光照 / 遮罩。
import { until } from './scenarios/_flow.mjs'

export default async function (t) {
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1200)
  const st = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game, T = c.tower, d = c.district
    const cv = c.towerCards.view()
    const cards = ['win', 'fail', 'starter', 'buff'].filter(k => cv[k + 'Open']).join(',')
    const bar = document.getElementById('hud_tower_line')
    const win = cv.winOpen ? ` · 通关卡[${[cv.win.weaponBtn, cv.win.doubleBtn, cv.win.freeUpBtn, cv.win.note, cv.win.nextBtn].filter(w => w.visible).map(w => w.text).join(' / ')}]` : ''
    return `第 ${T.displayFloor()} 层 · ${T.phase()} · 顶栏「${bar ? bar.textContent : ''}」 · 卡 ${cards || '-'}${win} · District ${d.loaded() ? d.slots().length : 0} 栋 / 激活 ${d.loaded() ? d.slots().filter(s => s.state === 'active').length : 0}` +
      ` / ${(d.loaded() ? d.activeCells() / 10000 : 0).toFixed(1)} 万格 · 整图装 ${g.towerWorldLoads} 次 · ${c.world.night ? '夜班' : '白天'} · 遮罩 ${g.tower.loadingText || '-'}`
  })
  const shot = async (name, note = '') => {
    await t.shot(name)
    console.log('截图', name, '|', await st(), note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 120000, n)
  /** 等本层主楼激活（最多 sec 秒） */
  const waitActive = sec => until(t, () => {
    const c = globalThis.__chailou, src = c.towerTune.floorMeta(c.tower.displayFloor()).srcNo
    const slots = c.district.loaded() ? c.district.plotSlots(src) : []
    return slots.length === 0 || slots.some(s => s.def.main && s.state === 'active')
  }, sec * 1000).catch(() => {})
  /** 站到离本层出生点最近的那栋主楼（largest = 本层最高大的那栋）跟前（离楼边 dist 米）、朝楼中下部（对照原版验收截图的「楼前」机位） */
  const faceMain = (dist = 12, largest = false) => t.ev((dist, largest) => {
    const c = globalThis.__chailou, g = c.game, src = c.towerTune.floorMeta(c.tower.displayFloor()).srcNo
    const st = c.plotInfo(src).start
    let best = null, bd = 1e9
    for (const s of c.district.plotSlots(src)) {
      if (!s.def.main || s.def.keep || s.origin.y > 0.01) continue
      const dx = Math.max(s.x0 - st.x, 0, st.x - s.x1), dz = Math.max(s.z0 - st.z, 0, st.z - s.z1)
      const d = largest ? -((s.y1 - s.y0) * 100 + (s.x1 - s.x0) * (s.z1 - s.z0)) : Math.hypot(dx, dz)
      if (d < bd) { bd = d; best = s }
    }
    if (!best) return 'no main'
    const cx = (best.x0 + best.x1) / 2, cz = (best.z0 + best.z1) / 2
    let ux = st.x - cx, uz = st.z - cz
    const ul = Math.hypot(ux, uz) || 1
    ux /= ul; uz /= ul
    const half = Math.abs(ux) * (best.x1 - best.x0) / 2 + Math.abs(uz) * (best.z1 - best.z0) / 2
    g.player.teleport(cx + ux * (half + dist), cz + uz * (half + dist), 0)
    const e = g.player.eyePos(), ay = best.y0 + Math.min(10, (best.y1 - best.y0) * 0.45)
    g.player.yaw = Math.atan2(cx - e[0], cz - e[2]) * 180 / Math.PI
    g.player.pitch = -Math.atan2(ay - e[1], Math.hypot(cx - e[0], cz - e[2])) * 180 / Math.PI
    return best.label || best.def.model || '?'
  }, dist, largest)
  /** 「搬运中…」：从整备开打（deferLoad），等遮罩出来就截（原版分帧加载 2 帧 + 233 按需读楼型） */
  const startWithMask = async (n, name, note) => {
    await t.ev(n => { const c = globalThis.__chailou; c.towerSave.data.floor = n; c.towerCards.closeAll(); c.tower.requestStartFloor(null, { deferLoad: true }) }, n)
    const seen = await until(t, () => !!globalThis.__chailou.game.tower.loadingText, 3000).then(() => true, () => false)
    if (!seen) { await t.ev(() => { globalThis.__chailou.game.tower.loadingText = '搬运中…' }); await t.wait(250) }
    await shot(name, note + (seen ? '' : '（遮罩只有两帧没抓到，手动挂上同一个遮罩截）'))
    if (!seen) await t.ev(() => { globalThis.__chailou.game.tower.loadingText = null })
    await waitFloor(n)
  }
  const go = async n => { await t.ev(n => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerStart(n) }, n); await waitFloor(n); await waitActive(15) }
  // 通关：≈ 原版 GameDebug.TowerWin（main.lua 第 5265 行，直接 Tower.OnReached，不塌楼、碎渣 +0；233 调试口 towerWin 会先把整栋塌掉折现）
  const win = async () => { await t.ev(() => globalThis.__chailou.tower.onReached()); await t.wait(600) }
  const closeCards = () => t.ev(() => { globalThis.__chailou.towerCards.closeAll() })

  // ---------------------------------------------------------------- 进塔、跳到第 81 层（一路打上来的流程 node 全流程测试 game-tower-fullrun 测过）
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => {
    const c = globalThis.__chailou
    c.towerSave.data.starter = 3; c.towerSave.data.best = 80; c.towerSetCoins(500000)
    // 和原版截图一样把破城巨锤和 M2 三把超级武器带上（脉冲钻 / 火箭筒 / 蓝焰炮，第 10 / 20 / 40 层 Boss 解锁的）
    for (const id of ['tower_hammer', 'ad_pulse', 'ad_rocket', 'ad_plasma']) c.towerOwn(id)
  })

  // ================================================================ 81–120：全城加固
  await startWithMask(81, '01_f81_loading', '（跨区段 80→81：重装厂区整图（cleared 键 reinforce_park），「搬运中…」）')
  await waitActive(15)
  await t.wait(2000)
  await shot('02_f81_start', '（开局机位（出生点）：第 81 层「厂门区」，顶栏「第81层 · mm:ss · 0%/100%」+ 三条词缀）')
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('02b_f81_main', '（对照 m5_01_f81：楼前机位，橙 / 青 / 绿三拼城市包公寓）')
  await go(90)
  await t.wait(1500)
  await shot('03_f90_boss_start', '（对照 m5_02_f90_boss：Boss·超高层烂尾工地（大地块，定向爆破 + 加固），工具栏带炸药）')
  await win()
  await shot('04_f90_boss_win', '（对照 m5_03_f90_win：「第 90 层 通关！」Boss 送免费升级、「解锁空袭信标」「Boss奖励×2」、免费升级、去第 91 层）')
  await t.cb('onTowerCard', 'winWeapon')
  await t.wait(400)
  await shot('05_f90_unlock_blocked', '（m5_04 原版是解锁后的卡；233 的空袭信标 M4 才移植：拦下、局内提示「暂未实装」、不拉视频）')
  await t.cb('onTowerCard', 'winDouble')
  await t.wait(1500)
  await shot('05b_f90_double', '（看视频 Boss 奖励×2：累计金币翻倍、按钮收起、卡内「奖励已翻倍！」）')
  await t.cb('onTowerCard', 'winPrep')
  await t.wait(500)
  await shot('06_prep_weapons', '（对照 m5_05_prep_weapons：「第 91 层 · 最高 90 …」整备武器页）')
  await t.cb('onTowerPrepAction', 'super')
  await t.wait(500)
  await t.ev(() => { const el = document.getElementById('tower_super_view'); if (el) el.scrollTop = el.scrollHeight })
  await t.wait(300)
  await shot('07_super_m5', '（超武面板拉到底：第 90 / 100 / 110 / 120 层首领解锁的空袭信标 / 打桩机 / 龙卷风 / 核爆弹四行）')
  await t.cb('onTowerSuperAction', 'back')
  await t.cb('onTowerPrepAction', 'close')
  await closeCards()
  await go(100)
  await t.wait(1500)
  await shot('08_f100_boss_start', '（Boss·钟楼主楼（厂区整图，定向爆破 + 加固））')
  await win()
  await shot('09_f100_boss_win', '（第 100 层 Boss 卡：「解锁打桩机」、Boss奖励×2）')
  await closeCards()
  await go(117)
  await t.wait(1500)
  await shot('10_f117_night', '（全城加固·新村夜间施工：夜班光照、头灯）')
  await go(120)
  await t.wait(1500)
  await shot('11_f120_boss_start', '（对照 m5_06_f120_boss：Boss·钟楼广场（小镇整图））')
  await win()
  await shot('12_f120_win', '（对照 m5_07_f120_win：「解锁核爆弹」「Boss奖励×2」、免费升级、「已开启无限加固！」、「去第 121 层」）')

  // ================================================================ 121+：无限层
  await t.cb('onTowerCard', 'winNext')
  await t.wait(300)
  if (await t.ev(() => globalThis.__chailou.towerCards.view().buffOpen)) {
    await shot('13_f120_buffpick', '（第 120 层 Boss 三选一：计入下区段（第 7 段）的卡）')
    await t.cb('onTowerCard', 'buffSkip')
  }
  const seen = await until(t, () => !!globalThis.__chailou.game.tower.loadingText, 3000).then(() => true, () => false)
  // 遮罩只挂两帧（分帧加载 2 帧 + 楼型已读过），等界面画上它就收了：截图时按住同一个遮罩（assetBusy 让 Tower 收遮罩时留着），截完放开
  // 开场提示（词缀）是本层开打时才出的：原版同步装完才弹，截遮罩时先清掉（不然叠在遮罩上，和 m5_08 不好对）
  await t.ev(() => { const g = globalThis.__chailou.game; g.hud.clearToast(); g.tower.assetBusy = true; g.tower.loadingText = '搬运中…' })
  await t.wait(250)
  await shot('14_f121_loading', '（对照 m5_08_after_next：「去第 121 层」→ 跨区段重装厂区整图（endless_1_park），「搬运中…」）' +
    (seen ? '（遮罩只有两帧，截图时按住同一个遮罩）' : '（没等到遮罩，手动挂上同一个遮罩截）'))
  await t.ev(() => { const g = globalThis.__chailou.game; g.tower.assetBusy = false; g.tower.loadingText = null })
  await waitFloor(121)
  await waitActive(15)
  await t.wait(2000)
  await shot('15_f121_start', '（无限第 1 圈开局：顶栏「第121层 · mm:ss · 0%/100%」（原版不写圈数）+ 三条词缀）')
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('15b_f121_main', '（对照 m5_09_f121：楼前机位，和第 81 层同一栋，耐久 ×2.5）')
  await go(130)
  await t.wait(1500)
  await shot('16_f130_boss_start', '（对照 m5_10_f130_boss：无限圈 Boss（第 90 层那栋超高层））')
  await win()
  await shot('17_f130_win', '（对照 m5_11_f130_win：无限圈 Boss 卡——没有解锁按钮，只有 Boss奖励×2 和免费升级）')
  await closeCards()
  await go(161)
  await t.wait(1500)
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('18_f161_main', '（对照 m5_12_f161：无限第 2 圈开局（厂门区，耐久 ×6.25），顶栏「第161层」）')
  await win()
  // 成绩页「爬塔最高层」：无限第 2 圈（通关卡「回首页」退塔）
  await t.cb('onTowerCard', 'winHome')
  await until(t, () => globalThis.__chailou.game.popups.list().includes('home'), 20000).catch(() => {})
  await t.wait(800)
  await shot('19_home', '（首页「无限爬塔」小字「第 162 层 · 最高 161 层」）')
  await t.cb('onHomeRecords')
  await t.wait(800)
  await shot('20_records_tower', '（成绩页「爬塔最高层」：无限第 2 圈 · 第 161 层）')
  console.log(errors.length ? `页面报错 ${errors.length} 条：\n  ${errors.slice(0, 8).join('\n  ')}` : '页面报错 0 条')
  const longTips = await t.ev(() => globalThis.__chailou.game.hud.longTips)
  console.log(`超长提示 ${longTips.length} 条${longTips.length ? '：' + longTips.join(' / ') : ''}`)
}
