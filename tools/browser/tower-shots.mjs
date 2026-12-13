// 爬塔 M1 / M2 验收截图（run.mjs 外壳：构建产物 + 本地 Mock 激励视频，看得到看视频的按钮），对照原版
// 资料/超武与首页入口-截图（home_new / home_returning / prep_weapons / hud_super_closed / hud_breath_a·b / super_list / super_hammer /
// hud_super_open）和 资料/爬塔验收/M1截图（m1_01–m1_11）：
//   首页「无限爬塔」（新玩家 / 打过）、第 1 层开局（破城巨锤、顶栏、右上「超武」呼吸两帧）、碎渣折现飘字、通关卡、失败卡、巨锤引导卡、工地三选一、
//   整备（武器 / 技能 / 战前助推，底栏「超武」）、超武（超级武器 / 巨锤进阶，从整备进；局内右上直接打开）、第 9 / 20 层、搬运中遮罩、成绩页「爬塔最高层」。
//   node tools/browser/run.mjs tools/browser/tower-shots.mjs --gpu --size 844x390@2 --port 18551 --out .cache/tower-shots/mobile
//   node tools/browser/run.mjs tools/browser/tower-shots.mjs --gpu --pc --size 1280x590@1 --port 18552 --out .cache/tower-shots/pc
// 截图在 --out 目录（NN_名字.png），每张打印当时的爬塔阶段 / 层 / 弹层。
import { until } from './scenarios/_flow.mjs'

export default async function (t) {
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1500)
  const shot = async (name, note = '') => {
    await t.shot(name)
    const st = await t.ev(() => {
      const c = globalThis.__chailou, g = c.game, tw = c.tower
      const cv = c.towerCards.view()
      const cards = ['win', 'fail', 'starter', 'buff'].filter(k => cv[k + 'Open']).join(',')
      const panel = g.tower.prepOpen ? (g.tower.panel === 'super' ? `超武·${g.tower.superTab}${g.tower.superFromPrep ? '（从整备进）' : ''}` : '整备') : '关'
      return `爬塔 ${tw.active() ? tw.phase() + ' 第' + tw.displayFloor() + '层' : '没进'} · 面板 ${panel} · 卡 [${cards}] · 弹窗 [${g.popups.list().join(',')}]`
    })
    console.log('截图', name, '|', st, note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  /** 站到主楼正前方、朝楼 */
  const face = () => t.ev(() => {
    const g = globalThis.__chailou.game, m = g.site.main
    if (!m) return
    g.placeTowerFloorStart(m)
  })

  // ---------------------------------------------------------------- 首页（新玩家：「从第 1 层开拆」）
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(600)
  await shot('01_home_new', '（对照 home_new.png：合同主按钮变窄 + 橙色「无限爬塔 / 从第 1 层开拆」）')

  // ---------------------------------------------------------------- 第一次进塔：直接开打第 1 层（破城巨锤试用）
  await t.cb('onHomeTower')
  await waitFloor(1)
  await face()
  await t.wait(2600)
  await shot('02_f1_start', '（对照 m1_05_f1_start / 手机 08_tower_1：顶栏「第1层 · mm:ss · 0%/100%」、右上整备 / 超武 / 脱困 / 首页 / 暂停、手持破城巨锤）')
  // 右上「超武」呼吸光（Theme.SuperButton 1.8 秒一个来回）：隔半个周期再截一帧，一暗一亮
  const breath = () => t.ev(() => {
    const el = document.getElementById('hud_tower_super')
    return el ? getComputedStyle(el, '::before').backgroundColor : '没有超武方块'
  })
  await shot('02a_hud_super_breath_a', `（对照 hud_breath_a.png：整备和脱困之间紫色「超武」方块；底色 ${await breath()}）`)
  await t.wait(900)
  await shot('02b_hud_super_breath_b', `（对照 hud_breath_b.png：隔 0.9 秒另一帧；底色 ${await breath()}）`)
  // 砸几下：碎渣直接折现飘字
  await t.ev(() => { globalThis.__chailou.hold(true) })
  await t.wait(2200)
  await t.ev(() => { globalThis.__chailou.hold(false) })
  await t.ev(() => {
    const c = globalThis.__chailou, m = c.game.site.main
    const [x0, y0, z0, x1] = m.bounds()
    c.damage((x0 + x1) / 2, y0 + 1.0, z0 + 0.4, 1.4)
  })
  await t.wait(500)
  await shot('03_f1_coins', '（对照 m1_06_f1_coins：碎渣直接折现「+N」金色飘字、左上塔钱包、进度涨）')

  // ---------------------------------------------------------------- 通关卡（第 1 层：保留巨锤 1/3）
  await t.ev(() => globalThis.__chailou.towerWin())
  await t.wait(1200)
  await shot('04_win_f1', '（对照 m1_07_win：「第 1 层 通关！」累计金币、保留巨锤(1/3)、看视频领免费升级、回首页 / 去整备 / 去第 2 层）')

  // ---------------------------------------------------------------- 整备（武器 / 技能）
  await t.ev(() => globalThis.__chailou.towerSetCoins(8800))
  await t.cb('onTowerCard', 'winPrep')
  await t.wait(900)
  await shot('05_prep_weapons', '（对照 prep_weapons.png / m1_02：第N层 · 最高 · 免费升、词缀行、武器行（携带 / 升 / 装备 / 买）、底栏携带 N/9 · 楼名 + 紫色「超武」+ 回首页 + 开始第 N 层）')
  await t.cb('onTowerPrepTab', 'skills')
  await t.wait(600)
  await shot('06_prep_skills', '（对照 m1_03_prep_skills：通用技能 9 项）')
  await t.cb('onTowerPrepTab', 'weapons')

  // ---------------------------------------------------------------- 超武面板（M2）：从整备底栏「超武」进（返回回整备）
  // 照 super_list / super_hammer 的状态：巨锤 2 段 Lv12、脉冲钻 Lv1（都携带）、最高 12 层；截完把塔存档这几项还原，后面的截图照旧
  const keep = await t.ev(() => {
    const S = globalThis.__chailou.towerSave, d = S.data
    const k = JSON.stringify({ starter: d.starter, weapons: d.weapons, toolbarPins: d.toolbarPins, best: d.best, equipped: d.equipped })
    S.setStarter(2); S.setWeaponLevel('tower_hammer', 12)
    S.ownWeapon('ad_pulse'); S.setWeaponLevel('ad_pulse', 1)
    S.setPin('tower_hammer', true); S.setPin('ad_pulse', true)
    d.best = Math.max(d.best || 0, 12)
    S.save()
    return k
  })
  await t.cb('onTowerPrepAction', 'super')
  await t.wait(900)
  await shot('06a_super_list', '（对照 super_list.png：说明条 + 破城巨锤「2段 · Lv.12/30」+ 脉冲钻 Lv.1 + 火箭筒「第20层首领解锁」…；底栏「超级武器看视频永久拥有，金币升级」+ 返回）')
  await t.cb('onTowerSuperTab', 'hammer')
  await t.wait(700)
  await shot('06b_super_hammer', '（对照 super_hammer.png：破城巨锤（2/3）、进度条、看视频强化(3/3)；1、2 段绿、Lv10 绿）')
  await t.cb('onTowerSuperAction', 'back')
  await t.wait(500)
  await shot('06c_super_back_to_prep', '（从整备进的「返回」回整备）')
  await t.cb('onTowerSuperTab', 'supers')
  await t.cb('onTowerSuperAction', 'back')
  await t.ev(k => {
    const S = globalThis.__chailou.towerSave
    Object.assign(S.data, JSON.parse(k))
    S.save()
  }, keep)

  // ---------------------------------------------------------------- 失败卡（第 2 层时间到）
  await t.cb('onTowerPrepAction', 'start')
  await waitFloor(2)
  await face()
  await t.wait(1200)
  await t.ev(() => globalThis.__chailou.towerFail())
  await t.wait(1000)
  await shot('07_fail', '（对照 m1_08_fail：「第 2 层 · 时间到！」金币已保留 · 余额、看视频续 30 秒、去整备 / 重来本层）')
  // 再失败一次：疲软 + 战前助推
  await t.cb('onTowerCard', 'failRetry')
  await waitFloor(2)
  await t.ev(() => globalThis.__chailou.towerFail())
  await t.wait(1000)
  await shot('08_fail_weaken', '（连败 2 次：墙体已疲软 -12%、助推二选一）')
  await t.cb('onTowerCard', 'failPrep')
  await t.wait(800)
  await shot('09_prep_after_fail', '（对照 m1_09_prep_after_fail：战前助推栏 30秒狂暴 / 试用X）')

  // ---------------------------------------------------------------- 巨锤引导卡（第 4 层开打前）
  await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.starter = 1; c.tower.selectFloor(4) })
  await t.cb('onTowerPrepAction', 'start')
  await t.wait(900)
  await shot('10_starter_guide', '（第 4 层开打前「破城巨锤 · 2/3 段进阶」看视频强化 / 直接开打）')
  await t.cb('onTowerCard', 'starterGo')
  await waitFloor(4)

  // ---------------------------------------------------------------- 工地三选一（第 5 层精英）
  await t.ev(() => globalThis.__chailou.towerStart(5))
  await waitFloor(5)
  await t.ev(() => globalThis.__chailou.towerWin())
  await t.wait(600)
  await t.cb('onTowerCard', 'winBuff')
  await t.wait(800)
  await shot('11_buff_pick', '（对照 m3_04：第 5 层通关奖励 · 3 张卡、先跳过 / 看视频换一批）')
  await t.cb('onTowerCard', 'buffCard', 0)
  await t.wait(500)
  await shot('12_win_after_pick', '（选完回通关卡：「已选：X」）')

  // ---------------------------------------------------------------- 第 9 层（水塔·定向倒塌）、第 20 层（Boss）
  await t.ev(() => globalThis.__chailou.towerStart(9))
  await waitFloor(9)
  await face()
  await t.wait(2200)
  await shot('13_f9', '（对照 m1_10_f9：老水塔、词缀小字）')
  // 局内右上「超武」直接打开（≈ onTowerSuper：同整备一样暂停本层），「返回」关掉回本层
  await t.cb('onTowerSuper')
  await t.wait(900)
  await shot('13a_super_hud_open', '（对照 hud_super_open.png：局内直接打开超武，后面 HUD 压暗、倒计时停）')
  await t.cb('onTowerSuperAction', 'back')
  await t.wait(600)
  await shot('13b_super_hud_back', '（局内打开的「返回」：关掉回本层，爬塔 play）')
  await t.ev(() => globalThis.__chailou.towerStart(20))
  await waitFloor(20)
  await face()
  await t.wait(2600)
  await shot('14_f20', '（对照 m1_11_f20：八角大楼、首领层）')
  await t.ev(() => { const c = globalThis.__chailou; c.contract.timeLeft = 25 })
  await t.wait(700)
  await shot('15_f20_urgent', '（剩 ≤30 秒：顶栏橙字脉动）')

  // ---------------------------------------------------------------- 搬运中遮罩
  await t.ev(() => { globalThis.__chailou.game.tower.loadingText = '搬运中…' })
  await t.wait(400)
  await shot('16_loading', '（Hud.SetLoading：全屏暗色 + 金边「搬运中…」）')
  await t.ev(() => { globalThis.__chailou.game.tower.loadingText = null })

  // ---------------------------------------------------------------- 退塔：首页（打过）、成绩页
  await t.cb('onFreeHome')
  await until(t, () => globalThis.__chailou.game.popups.list().includes('home') && !globalThis.__chailou.tower.active(), 90000)
  await t.wait(1200)
  await shot('17_home_returning', '（对照 home_returning.png：「无限爬塔 / 第 N 层 · 最高 M 层」）')
  await t.cb('onHomeRecords')
  await t.wait(600)
  await t.ev(() => {
    const el = [...document.querySelectorAll('.rec-item, .ia')].find(e => (e.textContent || '').includes('爬塔最高层'))
    if (el) el.click()
  })
  await t.wait(600)
  await shot('18_records_tower', '（成绩页「爬塔最高层」：原版 cl_tower 云排行榜换成本机成绩）')

  if (errors.length) console.log('页面报错：\n  ' + errors.join('\n  '))
  else console.log('全程没有页面报错')
}
