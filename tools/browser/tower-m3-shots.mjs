// 爬塔 M3 区段与规则验收截图（run.mjs 外壳）：每个区段（21–40 大地块、41–60 厂区整图、61–80 小镇整图）截
// 开局、搬运中遮罩、指路光柱、「直达下一栋」、Boss 通关卡、工地三选一；外加极脆层 / 黄金屋 / 夜间层开局。
// 对照 资料/爬塔验收/M3截图（m3_01 顶栏、m3_03 Boss 卡、m3_04 三选一、m3_10 / m3_11 直达下一栋）、资料/首页无限爬塔-截图（旧版 80% 顶栏）。
//   node tools/browser/run.mjs tools/browser/tower-m3-shots.mjs --gpu --size 844x390@2 --port 18581 --out .cache/tower-m3-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-m3-shots.mjs --gpu --pc --size 1280x590@1 --port 18582 --out .cache/tower-m3-shots/pc
// 每张打印：层 / 阶段 / 顶栏 / 过图 / 光柱 / 直达下一栋 / District 栋数·激活·可拆格 / 整图装了几次 / 光照。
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
    return `第 ${T.displayFloor()} 层 · ${T.phase()} · 顶栏「${bar ? bar.textContent : ''}」 · 过图 ${T.inTransit() ? '是' : '否'} · 光柱 ${g.beaconPos ? '有' : '无'}` +
      ` · 直达 ${g.tower.nextVisible ? '有' : '无'} · 卡 ${cards || '-'} · District ${d.loaded() ? d.slots().length : 0} 栋 / 激活 ${d.loaded() ? d.slots().filter(s => s.state === 'active').length : 0}` +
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
    return c.district.plotSlots(src).some(s => s.def.main && s.state === 'active')
  }, sec * 1000).catch(() => {})
  /** 朝世界点 (x, y, z) 看 */
  const lookAt = (x, y, z) => t.ev((x, y, z) => { // eslint-disable-line no-unused-vars
    const g = globalThis.__chailou.game
    const e = g.player.eyePos()
    const dx = x - e[0], dy = y - e[1], dz = z - e[2]
    g.player.yaw = Math.atan2(dx, dz) * 180 / Math.PI
    g.player.pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI
  }, x, y, z)
  /** 站到离本层出生点最近的那栋主楼跟前（从楼往出生点的方向、离楼边 dist 米）、朝楼中下部（对照原版验收截图的「楼前」机位） */
  const faceMain = (dist = 12) => t.ev(dist => {
    const c = globalThis.__chailou, g = c.game, src = c.towerTune.floorMeta(c.tower.displayFloor()).srcNo
    const st = c.plotInfo(src).start
    let best = null, bd = 1e9
    for (const s of c.district.plotSlots(src)) {
      if (!s.def.main || s.def.keep || s.origin.y > 0.01) continue
      const dx = Math.max(s.x0 - st.x, 0, st.x - s.x1), dz = Math.max(s.z0 - st.z, 0, st.z - s.z1)
      const d = Math.hypot(dx, dz)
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
    return best.label
  }, dist)
  /** 过图时找个看得见光柱的地方：本层地块外 40 米、不在任何楼里（四个方向挑一个），朝光柱中段 */
  const viewBeacon = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game, b = g.beaconPos
    if (!b) return 'no beacon'
    const src = c.towerTune.floorMeta(c.tower.displayFloor()).srcNo
    const r = c.plotInfo(src).region
    const cands = [[b.x, r[1] - 40], [b.x, r[3] + 40], [r[0] - 40, b.z], [r[2] + 40, b.z]]
    const inside = (x, z) => c.district.slots().some(s => x >= s.x0 - 1 && x <= s.x1 + 1 && z >= s.z0 - 1 && z <= s.z1 + 1)
    const p = cands.find(([x, z]) => !inside(x, z)) || cands[0]
    g.player.teleport(p[0], p[1], 0)
    const e = g.player.eyePos()
    g.player.yaw = Math.atan2(b.x - e[0], b.z - e[2]) * 180 / Math.PI
    g.player.pitch = -Math.atan2(14 - e[1], Math.hypot(b.x - e[0], b.z - e[2])) * 180 / Math.PI
    return `${Math.round(Math.hypot(b.x - p[0], b.z - p[1]))} 米外`
  })
  /** 「搬运中…」：从整备开打（deferLoad），等遮罩出来就截（原版分帧加载 2 帧 + 233 按需读楼型） */
  const startWithMask = async (n, name, note) => {
    await t.ev(n => { const c = globalThis.__chailou; c.towerSave.data.floor = n; c.towerCards.closeAll(); c.tower.requestStartFloor(null, { deferLoad: true }) }, n)
    const seen = await until(t, () => !!globalThis.__chailou.game.tower.loadingText, 3000).then(() => true, () => false)
    if (!seen) await t.ev(() => { globalThis.__chailou.game.tower.loadingText = '搬运中…' })
    await shot(name, note + (seen ? '' : '（遮罩只有两帧没抓到，手动挂上同一个遮罩截）'))
    if (!seen) await t.ev(() => { globalThis.__chailou.game.tower.loadingText = null })
    await waitFloor(n)
  }
  const win = async () => { await t.ev(() => globalThis.__chailou.towerWin()); await t.wait(500) }
  const closeCards = () => t.ev(() => { globalThis.__chailou.towerCards.closeAll() })

  // ---------------------------------------------------------------- 进塔、跳到第 21 层（一路打上来的流程 M1 / 整局测试测过）
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.starter = 3; c.towerSave.data.best = 20; c.towerSetCoins(88000) })

  // ================================================================ 21–40：城区大地块
  await startWithMask(21, '01_f21_loading', '（Hud.SetLoading：大地块每层加载一块地，全屏暗色 + 金边「搬运中…」）')
  await waitActive(12)
  await t.wait(1500)
  await shot('02_f21_start', '（开局机位（出生点）：第 21 层「连廊双拼楼」顶栏「第21层 · mm:ss · 0%/100%」+ 词缀小字、大地块路网 / 警示条 / 光墙）')
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('02b_f21_main', '（对照 m3_01_f21：楼前机位，橙 / 青 / 绿三拼的城市包公寓、右边白蓝办公楼、「拆除区」光墙）')
  await t.ev(() => globalThis.__chailou.towerStart(26))
  await waitFloor(26)
  await waitActive(12)
  await t.wait(1200)
  await shot('03_f26_fragile', '（极脆层：顶栏小字「极脆层·1血全碎」、开场提示「极脆层·一碰就碎」）')
  await t.ev(() => globalThis.__chailou.towerStart(30))
  await waitFloor(30)
  await waitActive(12)
  await t.wait(1200)
  await shot('04_f30_boss_start', '（Boss·医院大院（保留建筑）：顶栏小字「保留楼勿碰」/ 保留楼头顶「保留建筑，别碰坏」）')
  await win()
  await shot('05_f30_boss_win', '（对照 m3_03：「第 30 层 通关！」Boss 送免费升级标签、Boss奖励×2、工地三选一）')
  await t.cb('onTowerCard', 'winBuff')
  await t.wait(500)
  await shot('06_f30_buffpick', '（对照 m3_04：「第 30 层通关奖励 · 已装 a/4 槽」3 张卡、先跳过、看视频换一批）')
  await t.cb('onTowerCard', 'buffReroll')
  await t.wait(1500)
  await shot('06b_f30_buff_rerolled', '（看视频换一批之后：3 张新卡，换一批按钮变灰）')
  await closeCards()

  // ================================================================ 41–60：向阳机械厂整图
  await startWithMask(41, '07_f41_loading', '（整图第一次装：LoadTowerWorld 一次装好整张厂区，「搬运中…」）')
  await waitActive(15)
  await t.wait(2000)
  await shot('08_f41_start', '（开局机位：第 41 层「厂门区」，整张厂区（20 块地的楼都是代理，没拆的照常立着）、本层黄黑警示条 + 光墙、厂门柱子）')
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('08b_f41_main', '（对照 m3_09_f41_park：楼前机位，三拼公寓、顶栏「重压·加速」）')
  await win()
  await shot('09_f41_win', '（通关卡「去第 42 层」；本块底坪换成拆平碎石色）')
  await t.cb('onTowerCard', 'winNext')
  await t.wait(600)
  console.log('  光柱：', await viewBeacon())
  await t.wait(800)
  await shot('10_f42_beacon', '（同区段换层不重载：顶栏「第42层·前往目标」、金色指路光柱立在第 42 块中心，走路不计时）')
  await until(t, () => globalThis.__chailou.game.tower.nextVisible, 8000).catch(() => {})
  await t.wait(300)
  await shot('11_f42_next', '（对照 m3_10 / m3_11：过图 3 秒没走到，右上「待领」下面出金色「直达下一栋」）')
  await t.cb('onTowerNext')
  await waitActive(15)
  await t.wait(1500)
  await shot('12_f42_arrive', '（直达：传到第 42 块出生点、朝本层最大的主楼，光柱收起、开始计时）')
  await t.ev(() => globalThis.__chailou.towerStart(46))
  await waitFloor(46)
  await t.wait(1500)
  await shot('13_f46_goldrush', '（黄金屋·俱乐部与礼堂：顶栏小字「黄金屋·金币×2」，45 秒不判败）')
  await t.ev(() => globalThis.__chailou.towerStart(50))
  await waitFloor(50)
  await waitActive(15)
  await t.wait(1500)
  await shot('14_f50_boss_start', '（Boss·锅炉房与大烟囱（定向倒塌）：黄色倒塌落区 +「倒向区域」标签）')
  await win()
  await shot('15_f50_boss_win', '（Boss 通关卡：免费升级标签、Boss奖励×2、工地三选一）')
  await t.cb('onTowerCard', 'winBuff')
  await t.wait(500)
  await shot('16_f50_buffpick', '（三选一：区段第 3 段的卡）')
  await closeCards()

  // ================================================================ 61–80：清河镇整图
  await startWithMask(61, '17_f61_loading', '（换区段：重装清河镇整图，「搬运中…」）')
  await waitActive(15)
  await t.wait(2000)
  await shot('18_f61_start', '（开局机位：第 61 层「镇口」，整张清河镇、本层警示条）')
  console.log('  楼前：', await faceMain(14))
  await t.wait(800)
  await shot('18b_f61_main', '（对照 m3_12_f61_town：楼前机位）')
  await win()
  await t.cb('onTowerCard', 'winNext')
  await t.wait(600)
  console.log('  光柱：', await viewBeacon())
  await t.wait(800)
  await shot('19_f62_beacon', '（第 62 层过图：指路光柱）')
  await until(t, () => globalThis.__chailou.game.tower.nextVisible, 8000).catch(() => {})
  await t.wait(300)
  await shot('20_f62_next', '（「直达下一栋」）')
  await t.cb('onTowerNext')
  await t.ev(() => globalThis.__chailou.towerStart(70))
  await waitFloor(70)
  await waitActive(15)
  await t.wait(1500)
  await shot('21_f70_boss_start', '（Boss·高层住宅片（分段起爆）：三栋高层，工具栏有炸药）')
  await win()
  await shot('22_f70_boss_win', '（Boss 通关卡）')
  await t.cb('onTowerCard', 'winBuff')
  await t.wait(500)
  await shot('23_f70_buffpick', '（三选一）')
  await closeCards()
  await t.ev(() => globalThis.__chailou.towerStart(77))
  await waitFloor(77)
  await waitActive(15)
  await t.wait(1500)
  await shot('24_f77_night', '（夜间施工·新村：夜班光照（校色后的 LOOK_NIGHT：太阳 0.52 偏蓝、环境 0.48、雾、头灯），顶栏「防爆·重压」）')
  console.log('  楼前：', await faceMain(8))
  await t.wait(800)
  await shot('24b_f77_night_main', '（对照 m3_13_f77_night：楼前，头灯照墙）')
  await t.ev(() => globalThis.__chailou.towerStart(78))
  await waitFloor(78)
  await t.wait(1200)
  await shot('25_f78_day', '（下一层恢复白天）')
  console.log(errors.length ? `页面报错 ${errors.length} 条：\n  ${errors.slice(0, 8).join('\n  ')}` : '页面报错 0 条')
  const longTips = await t.ev(() => globalThis.__chailou.game.hud.longTips)
  console.log(`超长提示 ${longTips.length} 条${longTips.length ? '：' + longTips.join(' / ') : ''}`)
}
