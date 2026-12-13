// 同步原版 2bf27d7（合同模式部分）的验收截图（run.mjs 外壳：构建产物 + 本地 Mock 激励视频，看得到看视频的按钮）：
//   先上顶层提示条、耗材行 + 合同条资金分项（展开 / 收起）、右上「待领」+ 待领列表、「获取工具」、工具棚「一键满级」/「看视频直接拿」、
//   视频加载中、金币飘字合并（同屏 4 条 + 汇总）、主动技能（手机技能键 / 电脑按钮冷却圈）、自由拆右上「首页」、训练场靶子重砌。
//   node tools/browser/run.mjs tools/browser/sync127-shots.mjs --gpu --size 844x390@2 --port 18543 --out .cache/sync127-shots/mobile
//   node tools/browser/run.mjs tools/browser/sync127-shots.mjs --gpu --pc --size 1280x590@1 --port 18544 --out .cache/sync127-shots/pc
// 截图在 --out 目录（NN_名字.png），每张打印当时的弹窗 / 合同状态。
import { enterContract, faceMain, until } from './scenarios/_flow.mjs'

export default async function (t) {
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1500)
  const mobile = await t.ev(() => globalThis.__chailou.game.isMobile)
  const shot = async (name, note = '') => {
    await t.shot(name)
    const st = await t.ev(() => {
      const c = globalThis.__chailou, g = c.game
      return `弹窗 [${g.popups.list().join(',')}] · 合同 ${c.contract.state}${c.contract.def ? ' ' + c.contract.def.id : ''}`
    })
    console.log('截图', name, '|', st, note)
  }

  // ---------------------------------------------------------------- 首页
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(500)
  await shot('01_home')

  // ---------------------------------------------------------------- 先上顶层提示条（老房子 4 层）
  await enterContract(t, 'oldhouse')
  await faceMain(t)
  await t.wait(700)
  await shot('02_topdown_notice', '（开工提示条「先上顶层，往下拆」，5 秒）')

  // ---------------------------------------------------------------- 耗材行 + 合同条资金分项
  await t.ev(() => {
    const c = globalThis.__chailou
    c.state.coins = 50000
    c.equipForce('drill')
  })
  await t.ev(() => { globalThis.__chailou.hold(true) })
  await t.wait(2500)
  await t.ev(() => { globalThis.__chailou.hold(false) })
  await t.ev(() => { globalThis.__chailou.contract.earned = Math.max(globalThis.__chailou.contract.earned || 0, 60) })
  await t.cb('onContractMini', false)
  await t.wait(600)
  await shot('03_cost_fund_expanded', '（金币下面「电锤：电费 约 N/秒」蓝色；合同条资金行：已扣耗材 · 电 N · 占进账 N%，超过 50% 变红）')
  await t.cb('onContractMini', true)
  await t.wait(500)
  await shot('04_fund_collapsed', '（合同条收起也带资金行）')
  await t.cb('onContractMini', false)
  await t.ev(() => globalThis.__chailou.equipForce('hammer'))

  // ---------------------------------------------------------------- 右上「待领」+ 待领列表
  await t.ev(() => {
    const pend = globalThis.__chailou.crates.pending()
    pend.push({ seq: 901, kind: 'time', type: 'toolbox', bubble: null, buff: 'speed', seconds: 30, coins: 0, remain: 300, total: 300 })
    pend.push({ seq: 902, kind: 'coins', type: 'safe', bubble: null, seconds: 0, coins: 1200, remain: 185, total: 300 })
  })
  await t.wait(800)
  await shot('05_pending_button', '（右上「升级」下面「待领」：个数 + 最快过期的倒计时）')
  await t.cb('onOffer')
  await t.wait(800)
  await shot('06_pending_list', '（待领列表：每条单独计时、看视频领取 / 放弃）')
  await t.cb('onPopupClose', 'cratePend')
  await t.ev(() => { globalThis.__chailou.crates.pending().length = 0 })
  await t.wait(300)

  // ---------------------------------------------------------------- 「获取工具」/ 钱不够
  const shortId = await t.ev(() => {
    const c = globalThis.__chailou
    c.state.coins = 1e7
    const tools = c.glue.build(() => null).hud.tools || []
    for (const x of tools) { if (x.state !== 'locked') continue; c.game.openShort(x.id); if (c.game.popups.list().includes('short')) return x.id }
    return null
  })
  await t.wait(800)
  await shot('07_short_get', `（钱够也先弹「获取工具」：花 X 买下 / 看视频直接拿；${shortId}）`)
  await t.cb('onPopupClose', 'short')
  await t.ev(id => { const c = globalThis.__chailou; c.state.coins = 5; if (id) c.game.openShort(id) }, shortId)
  await t.wait(800)
  await shot('08_short_poor', '（钱不够：差多少 + 看视频补差价）')
  await t.cb('onPopupClose', 'short')
  await t.ev(() => { globalThis.__chailou.state.coins = 3000 })

  // ---------------------------------------------------------------- 工具棚：一键满级 / 看视频直接拿
  await t.cb('onUpgrade')
  await t.wait(900)
  await shot('09_shop_tools', '（工具棚：详情里「看视频直接拿」本段最便宜没买的工具）')
  await t.ev(() => globalThis.__chailou.game.openShop({ tab: 'up' }))
  await t.wait(800)
  await shot('10_shop_upgrades', '（通用升级：「一键满级」）')
  await t.cb('onPopupClose', 'shop')
  await t.wait(400)

  // ---------------------------------------------------------------- 视频加载中
  await t.setAd('late')
  await t.ev(() => { globalThis.__chailou.ads.show('free_upkeep', { contract: 'oldhouse' }) })
  await t.wait(250)
  await shot('11_ad_loading', '（点了看视频：「视频加载中…」）')
  await until(t, () => !globalThis.__chailou.ads.isBusy(), 15000).catch(() => {})
  await t.setAd('complete')
  await t.wait(600)

  // ---------------------------------------------------------------- 金币飘字：0.3 秒合并、同屏 4 条 + 汇总
  await faceMain(t)
  await t.wait(300)
  await t.ev(() => {
    // 站在楼前看着楼：飘字放在前方 4 米那一片（原版命中点就在墙面上）
    const c = globalThis.__chailou, g = c.game, p = g.player
    g.player.pitch = 0
    const z = p.z + 4
    for (let i = 0; i < 9; i++) g.hud.float({ x: p.x - 2.4 + (i % 5) * 1.2 + i * 0.07, y: p.y + 1.0 + (i % 3) * 0.7, z }, '+' + (40 + i * 7), 'gold', 20)
    g.hud.float({ x: p.x, y: p.y + 1.6, z }, '+15', 'gold', 20)
    g.hud.float({ x: p.x + 0.2, y: p.y + 1.6, z }, '+15', 'gold', 20)
  })
  await t.wait(350)
  await shot('12_coin_floats', '（普通金币飘字同屏最多 4 条，再来的并进汇总；0.3 秒内挨着的合并；不重叠）')
  await t.wait(1500)

  // ---------------------------------------------------------------- 主动技能（超载蓝焰拆楼炮）
  await t.ev(() => { const c = globalThis.__chailou; c.state.trialTool = 'ad_plasma'; c.equipForce('ad_plasma') })
  await t.wait(600)
  await shot('13_skill_ready', mobile ? '（手机：右侧「技能」键，可用时蓝光）' : '（电脑：右下「⚡ 奇点炮 [Q]」）')
  await t.ev(() => globalThis.__chailou.game.fireUltimate())
  await t.wait(1200)
  await shot('14_skill_cooldown', mobile ? '（技能键冷却：灰盘 + 金色进度圈 + 秒数）' : '（按钮左边冷却圈 +「⚡ 冷却 Ns」）')
  await t.ev(() => { const c = globalThis.__chailou; c.state.trialTool = null; c.equipForce('hammer') })

  // ---------------------------------------------------------------- 自由拆右上「首页」
  await t.ev(() => { globalThis.__chailou.cheatClear(); globalThis.__chailou.contract.reached = true })
  await t.wait(400)
  await t.cb('onSettle')
  await until(t, () => globalThis.__chailou.game.popups.list().includes('result'), 20000).catch(() => {})
  await t.wait(4500)
  await t.cb('onResultFree')
  await t.wait(1200)
  await shot('15_free_home', '（自由拆：右上「首页」）')

  // ---------------------------------------------------------------- 训练场：门架被拆 → 进第 7 站工人从底往上重砌
  await t.cb('onFreeHome')
  await t.wait(600)
  await t.cb('onHomeTraining')
  await until(t, () => { const c = globalThis.__chailou; return c.training.isActive() && c.game.popups.list().length === 0 }, 60000)
  await t.ev(() => {
    const c = globalThis.__chailou, g = c.game
    c.training.goto(6)
    const w = g.walls.find(x => x.name === 'train_pavilion')
    const [x0, y0, z0, x1, , z1] = w.bounds()
    w.destroyBox(x0 - 0.05, y0 - 0.05, z0 - 0.05, x1 + 0.05, y0 + 1.0, z1 + 0.05)
    g.settleStructure(w)
    g.player.teleport((x0 + x1) / 2 - 1.2, z0 - 5.5, 0)
    g.player.yaw = 10; g.player.pitch = 4
  })
  await t.wait(800)
  await t.cb('onTrainSkip')
  await until(t, () => { const w = globalThis.__chailou.game.walls.find(x => x.name === 'train_pavilion'); return w.rebuildRow > 4 }, 8000).catch(() => {})
  await shot('16_train_restore', '（第 7 站：门架剩不到 95%，工人从底往上重砌 +「门架补好了」）')
  await until(t, () => { const w = globalThis.__chailou.game.walls.find(x => x.name === 'train_pavilion'); return w.rebuildRow < 0 }, 8000).catch(() => {})
  await t.wait(300)
  await shot('17_train_restored', '（砌回 100%）')

  console.log(errors.length ? '页面报错：\n' + errors.join('\n') : '页面没有报错')
  if (errors.length) process.exitCode = 1
}
