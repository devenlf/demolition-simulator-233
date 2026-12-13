// 界面交互自检：在预览场景里真点按钮 / 真拖触控面板，核对回调和界面状态。
//   node tools/ui-preview/check.mjs [--nobuild] [--port 18630]
import puppeteer from 'puppeteer-core'
import { buildPreview, serve } from './build.mjs'

if (!process.argv.includes('--nobuild')) await buildPreview()
const pi = process.argv.indexOf('--port')
const port = pi >= 0 ? Number(process.argv[pi + 1]) : 18630
const server = serve(port)
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' })
const page = await browser.newPage()
let logs = []
const errors = []
page.on('console', m => logs.push(m.text()))
page.on('pageerror', e => errors.push(e.message))
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true, isLandscape: true })

let fails = 0
function ok(cond, msg) {
  console.log(`${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fails++
}
async function open(scene) {
  logs = []
  await page.goto(`http://localhost:${port}/index.html?s=${scene}`)
  await page.waitForFunction(() => globalThis.__ready === true)
}
async function center(sel) {
  return page.evaluate(s => {
    const el = typeof s === 'string' ? document.querySelector(s) : null
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, sel)
}
async function tap(sel) {
  const c = await center(sel)
  if (!c) throw new Error('找不到 ' + sel)
  await page.touchscreen.tap(c.x, c.y)
  await new Promise(r => setTimeout(r, 60))
}
async function clickText(text, scope = 'body') {
  const c = await page.evaluate((t, sc) => {
    const els = Array.from(document.querySelectorAll(sc + ' *')).filter(e => e.children.length === 0 && e.textContent === t)
    const el = els.find(e => e.offsetParent !== null)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, text, scope)
  if (!c) throw new Error('找不到文字 ' + text)
  await page.touchscreen.tap(c.x, c.y)
  await new Promise(r => setTimeout(r, 60))
}
const has = s => logs.some(l => l.includes(s))
const wait = ms => new Promise(r => setTimeout(r, ms))

// ---- HUD
await open('hud_seg1')
await tap('.slot:nth-child(2)')
ok(has('[cb] onToolBuy crowbar'), '工具栏点没买的撬棍 → onToolBuy(crowbar)')
await tap('.slot:nth-child(1)')
ok(has('[cb] onToolClick hammer'), '工具栏点在手的羊角锤 → onToolClick(hammer)')
await tap('.tile-up')
ok(has('[cb] onUpgrade'), '右上「升级」→ onUpgrade')
await tap('.ct-fold')
await wait(100)
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.ct-mini')).display !== 'none'), '合同条「收起」→ 收成一行')
await tap('.ct-mini')
await wait(100)
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.ct-mini')).display === 'none'), '点那一行 → 展开')

// ---- 工具棚
await open('shop_tools')
await tap('#shop_card_1')
await wait(50)
ok(await page.evaluate(() => document.querySelector('.shop-detail .b').textContent === '大锤'), '点卡片 → 详情换成大锤')
await clickText('通用升级')
await wait(50)
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#shop_upgrades')).display !== 'none'), '页签「通用升级」→ 升级页')
await tap('#shop_up_strength')
ok(has('[cb] onShopUpgrade strength'), '「升级 1,790」→ onShopUpgrade(strength)')
await tap('[data-popup="shop"] .pclose')
ok(has('[cb] onPopupClose shop'), '✕ → onPopupClose(shop)')

// ---- 合同板
await open('board_ch1')
await tap('#board_card_shack')
ok(has('[cb] onBoardPick shack'), '点已解锁的第 1 单 → onBoardPick(shack)')
await tap('#board_tab_3')
await wait(50)
const ch3 = await page.evaluate(() => Array.from(document.querySelectorAll('.bcard')).filter(e => e.style.display !== 'none').map(e => e.id))
ok(ch3.length === 2 && ch3[0] === 'board_card_lv21', `换到第三章 → 只预告 2 单（${ch3.join(',')}）`)
logs = []
await tap('#board_card_lv21')
ok(!has('onBoardPick'), '点没解锁的 → 不回调')

// ---- 合同书盖章
await open('brief')
await tap('#brief_stamp')
await wait(1500)
ok(has('[cb] onStamp true') && has('[cb] onBriefBegin'), '盖章接单 → 落章 onStamp、放完 onBriefBegin')

// ---- 验收单逐行入账
await open('result')
ok(logs.filter(l => l.startsWith('[cb] onStar')).length === 3 && logs.filter(l => l.startsWith('[cb] onLedger')).length >= 6, '验收单：3 颗星逐颗点亮、账目逐行入账')
await tap('#result_onRank')
ok(has('[cb] onResultRecords'), '「本单成绩」→ onResultRecords')

// ---- 设置滑条
await open('settings_sound')
const sl = await page.evaluate(() => { const r = document.querySelector('#settings_sfx').getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width } })
await page.touchscreen.tap(sl.x + sl.w * 0.5, sl.y)
await wait(50)
ok(has('[cb]') || (await page.evaluate(() => globalThis.__view().settings.sfx)) === 0.5, '拖音效滑条到一半 → sfx = 0.5')
await tap('#settings_mute')
ok((await page.evaluate(() => globalThis.__view().settings.mute)) === true, '静音开关 → mute = true')

// ---- 成绩 / 称号墙
await open('records_titles')
await tap('#title_S06')
await wait(50)
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.t-detail')).display !== 'none'), '点称号牌 → 详情')
await clickText('取消佩戴')
ok(has('[cb] onEquipTitle null'), '「取消佩戴」→ onEquipTitle(null)')

// ---- 训练任务卡
await open('train_buy')
await tap('#train_skip')
ok(has('[cb] onTrainSkip'), '「跳过这步」→ onTrainSkip')
const ring = await page.evaluate(() => { const r = document.querySelector('.train-ring'); const s = document.querySelector('.slot:nth-child(3)'); const a = r.getBoundingClientRect(), b = s.getBoundingClientRect(); return [getComputedStyle(r).display, Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) < 2] })
ok(ring[0] !== 'none' && ring[1], '黄框套在「大锤」格子上')

// ---- 触控面板
await open('pad_play')
const pad = await page.evaluate(() => {
  const ui = globalThis.__ui
  const out = {}
  const w = innerWidth, h = innerHeight
  ui.pad.pointerDown(1, w * 0.15, h * 0.75)
  ui.pad.pointerMove(1, w * 0.15 + 60, h * 0.75)
  out.move = ui.pad.movement()
  ui.pad.pointerUp(1)
  out.moveAfter = ui.pad.movement()
  const [hx, hy] = ui.pad.geom('hit')
  const k = Math.min(w, h) / 1080
  ui.pad.pointerDown(2, hx * k, hy * k)
  out.hit = ui.pad.hitHeld()
  ui.pad.pointerMove(2, hx * k + 20, hy * k + 5)
  out.look = ui.pad.consumeLook()
  ui.pad.pointerUp(2)
  ui.pad.pointerDown(3, w * 0.6, h * 0.3)
  ui.pad.pointerMove(3, w * 0.6 + 30, h * 0.3)
  out.look2 = ui.pad.consumeLook()
  ui.pad.pointerUp(3)
  const [jx, jy] = ui.pad.geom('jump')
  ui.pad.pointerDown(4, jx * k, jy * k)
  ui.pad.pointerUp(4)
  out.jump = ui.pad.consumePress('jump')
  out.jump2 = ui.pad.consumePress('jump')
  return out
})
ok(pad.move[0] > 0.5 && Math.abs(pad.move[1]) < 0.1 && pad.moveAfter[0] === 0, `摇杆往右拖 → 移动向量 (${pad.move.map(v => v.toFixed(2))})，松手归零`)
ok(pad.hit === true && pad.look[0] > 0, '按住出手键 → hitHeld，按住拖动也转视角')
ok(pad.look2[0] > 0, '右半屏空白处拖动 → 视角增量')
ok(pad.jump === true && pad.jump2 === false, '点「跳」→ consumePress(jump) 一次')
// 真触摸：canvas 收到 touch
await page.touchscreen.touchStart(844 * 0.15, 390 * 0.75)
await page.touchscreen.touchMove(844 * 0.15, 390 * 0.75 - 50)
const mv = await page.evaluate(() => globalThis.__ui.pad.movement())
await page.touchscreen.touchEnd()
ok(mv[1] > 0.4, `真触摸拖摇杆往上 → 往前走 (${mv.map(v => v.toFixed(2))})`)

// ---- 布局编辑
await open('pad_edit')
await clickText('保存')
ok(has('[cb] onPadEditEnd true'), '自定义按键「保存」→ onPadEditEnd(true, 布局)')

// ---- 永久免广告卡（233 版）
await open('home_new')
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#home_iap')).display === 'none'), '首页没给 iap → 不显示免广告卡入口')
await open('home_iap')
await tap('#home_iap')
ok(has('[cb] onIapOpen'), '首页「免广告卡」入口 → onIapOpen')
await open('iap')
ok(await page.evaluate(() => document.querySelector('#iap_buy').textContent.includes('¥4.9')), '购买弹窗按钮写着价格')
await tap('#iap_buy')
ok(has('[cb] onIapBuy'), '「¥4.9 购买」→ onIapBuy')
await page.evaluate(() => { const v = globalThis.__view(); v.iap.busy = true; v.iap.message = '正在处理支付，请稍候…' })
await wait(80)
logs = []
await tap('#iap_buy')
ok(!has('onIapBuy') && await page.evaluate(() => getComputedStyle(document.querySelector('#iap_msg')).display !== 'none'), '处理中：按钮不响应、显示提示')
await tap('[data-popup="iap"] .pclose')
ok(has('[cb] onPopupClose iap'), '✕ → onPopupClose(iap)')

// ---- 爬塔 M2：右上「超武」、整备底栏「超武」、超武面板（原版 2bf27d7 TowerPanel super）
await open('tower_hud_super_a')
const order = await page.evaluate(() => [...document.querySelector('#hud_tower_super').parentElement.children]
  .filter(e => getComputedStyle(e).display !== 'none').map(e => e.textContent.trim()))
ok(order.join(',') === '整备,超武,脱困,首页,暂停', `右上方块顺序 整备 → 超武 → 脱困 → 首页 → 暂停（${order.join(',')}）`)
await tap('#hud_tower_super')
ok(has('[cb] onTowerSuper'), '右上「超武」→ onTowerSuper')
await open('tower_prep_super')
await tap('#tower_prep_super')
ok(has('[cb] onTowerPrepAction super'), '整备底栏「超武」→ onTowerPrepAction(super)')
await open('tower_super_list')
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#tower_prep')).display === 'none'
  && getComputedStyle(document.querySelector('#tower_super')).display !== 'none'), '超武开着时整备那块藏起来（applyView）')
await tap('#tower_act_ad_pulse')
ok(has('[cb] onTowerSuperAction act ad_pulse'), '超级武器行「装备」→ onTowerSuperAction(act, ad_pulse)')
await tap('#tower_pin_tower_hammer')
ok(has('[cb] onTowerSuperAction pin tower_hammer'), '巨锤行「✓携带」→ onTowerSuperAction(pin, tower_hammer)')
await clickText('巨锤进阶', '#tower_super')
ok(has('[cb] onTowerSuperTab hammer'), '页签「巨锤进阶」→ onTowerSuperTab(hammer)')
await tap('#tower_super_back')
ok(has('[cb] onTowerSuperAction back'), '「返回」→ onTowerSuperAction(back)')
await tap('[data-popup="towerSuper"] .pclose')
ok(logs.filter(l => l.includes('onTowerSuperAction back')).length === 2, '✕ → onTowerSuperAction(back)')
await open('tower_super_hammer')
await tap('#tower_hammer_watch')
ok(has('[cb] onTowerSuperAction hammerWatch'), '巨锤进阶「看视频强化」→ onTowerSuperAction(hammerWatch)')
await open('tower_super_hammer_noads')
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#tower_hammer_watch')).display === 'none'
  && !document.querySelector('#tower_super').innerText.includes('看视频')), '不支持激励视频：巨锤看视频按钮和「看视频…」字样都不出')

console.log(errors.length ? '页面报错：\n' + errors.join('\n') : '页面无报错')
console.log(fails ? `${fails} 项没过` : '全部通过')
await browser.close()
server.close()
process.exit(fails ? 1 : 0)
