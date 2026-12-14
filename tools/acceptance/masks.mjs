// 验收 C1 蒙层铺满 + C3 / C4 按钮不被裁（照农场 tools/acceptance/masks.mjs，改成拆楼的弹窗）：
//   逐个打开弹窗截图，再把整个界面层临时藏掉截一张「只有 3D 画面」的基准图（同一时刻、同一机位），比较屏幕四角、四边中点
//   8 个点的亮度：蒙层盖到的地方明显变暗（比值 < 0.9）。基准不用「首页 / 局内无弹窗」截图：首页自带左侧压暗渐变，开弹窗时首页层会藏起来，
//   拿它当基准会把正常的蒙层算成「变亮」。
//   爬塔（原版 2bf27d7）：首页「无限爬塔」、爬塔 HUD（含右上「超武」方块）、整备（武器 / 技能）、超武（超级武器 / 巨锤进阶）、
//   通关 / 失败 / 巨锤引导 / 三选一卡、搬运中遮罩也一起查；爬塔 M3 加整图层（第 41 / 45 层）的通关卡、三选一卡和右上「直达下一栋」；
//   爬塔 M5 加第 90 层 Boss 卡、第 120 层通关卡（「已开启无限加固！」）、无限圈第 130 层 Boss 卡和第 121 层 HUD；
//   爬塔 M4b 加超武面板拉到底（M4b 四把）和手上核爆弹放完大招的 HUD。
//   同时把最上层弹窗里所有可点的控件（.ia）量一遍：整个在屏幕里、不进 233 安全区（横屏左右 47、底 21）；
//   出了屏幕但在可滚动的列表里的算「能滚到」，不算裁切。首页 / 局内 HUD 的按钮也查安全区。
//   node tools/browser/run.mjs tools/acceptance/masks.mjs --gpu --size 844x390@2 --out .cache/acceptance/masks-844x390
// 截图和 report.json 在 --out 目录。退出码非 0 = 有漏光或裁切。
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { enterContract, faceMain, until } from '../browser/scenarios/_flow.mjs'

/** 8 个采样点的平均亮度（截图在页面里解码，不依赖 ffmpeg） */
async function lum(t, png) {
  const dpr = t.viewport.deviceScaleFactor || 1
  return t.ev(async (b64, dpr) => {
    // 不走 fetch(data:)：几 MB 的 data URL 会被拒（ERR_INVALID_URL）
    const bin = atob(b64)
    const u8 = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
    const bmp = await createImageBitmap(new Blob([u8], { type: 'image/png' }))
    const c = document.createElement('canvas')
    c.width = bmp.width; c.height = bmp.height
    const g = c.getContext('2d')
    g.drawImage(bmp, 0, 0)
    const W = bmp.width, H = bmp.height, s = Math.round(6 * dpr)
    const pts = { tl: [2, 2], tm: [W / 2 - s / 2, 2], tr: [W - s - 2, 2], ml: [2, H / 2], mr: [W - s - 2, H / 2], bl: [2, H - s - 2], bm: [W / 2 - s / 2, H - s - 2], br: [W - s - 2, H - s - 2] }
    const out = {}
    for (const [k, [x, y]] of Object.entries(pts)) {
      const d = g.getImageData(Math.round(x), Math.round(y), s, s).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      out[k] = sum / (d.length / 4)
    }
    return out
  }, Buffer.from(png).toString('base64'), dpr)
}

/** 量可点控件：scope = 'popup'（最上层蒙层里）/ 'screen'（不在任何蒙层里的：首页、HUD） */
const measure = (t, scope) => t.ev(scope => {
  const W = innerWidth, H = innerHeight
  const safe = { left: 47, right: 47, bottom: 21 }
  const visible = el => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false
    }
    const r = el.getBoundingClientRect()
    return r.width > 1 && r.height > 1
  }
  let root = document.getElementById('cl-ui-root')
  if (scope === 'popup') {
    let best = null, bz = -1
    for (const o of document.querySelectorAll('.overlay')) {
      if (!visible(o)) continue
      const z = +(getComputedStyle(o).zIndex) || 0
      if (z >= bz) { bz = z; best = o }
    }
    if (!best) return { error: '没有打开的弹窗' }
    root = best
  }
  const scroller = el => {
    for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if ((/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1)) return p
    }
    return null
  }
  // 被 overflow:hidden 的祖先截掉一部分（不可滚动）
  const clippedBy = (el, r) => {
    for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
      const cs = getComputedStyle(p)
      if (cs.overflow === 'visible' && cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const q = p.getBoundingClientRect()
      if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) return p
    }
    return null
  }
  const label = el => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 16) || el.className.split(' ').slice(0, 2).join('.')
  const rows = { total: 0, offscreen: [], scrollable: [], clipped: [], intoSafe: [] }
  for (const el of root.querySelectorAll('.ia')) {
    if (!visible(el)) continue
    if (scope === 'screen' && el.closest('.overlay')) continue
    rows.total++
    const r = el.getBoundingClientRect()
    const name = `${label(el)}@${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`
    const out = r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1
    const sc = scroller(el)
    if (out || clippedBy(el, r)) {
      if (sc) rows.scrollable.push(name)
      else if (out) rows.offscreen.push(name)
      else rows.clipped.push(name)
      continue
    }
    if (W >= H && (r.left < safe.left - 1 || r.right > W - safe.right + 1 || r.bottom > H - safe.bottom + 1)) rows.intoSafe.push(name)
  }
  return rows
}, scope)

export default async function (t) {
  const tag = `${t.viewport.width}x${t.viewport.height}`
  const report = { size: tag, popups: [], screens: [] }
  let bad = 0
  await t.open()
  await t.ready()
  await t.wait(1500)

  const shot = async name => {
    const png = await t.page.screenshot()
    await writeFile(join(t.outDir, `${tag}-${name}.png`), png)
    return png
  }
  const checkScreen = async name => {
    const m = await measure(t, 'screen')
    report.screens.push({ name, ...m })
    const n = m.offscreen.length + m.clipped.length + m.intoSafe.length
    if (n) bad++
    console.log(`[${name}] 按钮 ${m.total} 个 · 出屏 ${m.offscreen.length} · 被裁 ${m.clipped.length} · 进安全区 ${m.intoSafe.length}` +
      (n ? '\n    ' + [...m.offscreen, ...m.clipped, ...m.intoSafe].join('\n    ') : ''))
  }
  /** 同一时刻只有 3D 画面（界面层临时藏掉）的截图：亮度基准 */
  const rawShot = async name => {
    await t.ev(() => { document.getElementById('cl-ui-root').style.visibility = 'hidden' })
    await t.wait(150)
    const png = await shot(name + '-raw')
    await t.ev(() => { document.getElementById('cl-ui-root').style.visibility = '' })
    return png
  }
  const check = async (name, open, close) => {
    await open()
    await t.wait(900)
    const pops = await t.ev(() => globalThis.__chailou.game.popups.list())
    const L = await lum(t, await shot(name))
    const base = await lum(t, await rawShot(name))
    const ratio = Object.fromEntries(Object.entries(L).map(([k, v]) => [k, base[k] > 8 ? +(v / base[k]).toFixed(2) : null]))
    const leaks = Object.entries(ratio).filter(([, v]) => v !== null && v >= 0.9).map(([k]) => k)
    const m = await measure(t, 'popup')
    const row = { name, popups: pops, leaks, ratio, buttons: m }
    report.popups.push(row)
    const n = m.error ? 1 : m.offscreen.length + m.clipped.length + m.intoSafe.length
    if (leaks.length || n) bad++
    console.log(`${name.padEnd(11)} 弹窗[${pops.join(',')}] 漏光[${leaks.join(',')}] ${JSON.stringify(ratio)}`)
    console.log(`            按钮 ${m.total ?? 0} 个 · 出屏 ${m.offscreen?.length ?? '?'} · 被裁 ${m.clipped?.length ?? '?'} · 进安全区 ${m.intoSafe?.length ?? '?'} · 列表里能滚到 ${m.scrollable?.length ?? '?'}` +
      (m.error ? ` · ${m.error}` : n ? '\n    ' + [...m.offscreen, ...m.clipped, ...m.intoSafe].join('\n    ') : ''))
    if (close) await close()
    await t.wait(500)
  }
  const closeAll = () => t.ev(() => globalThis.__chailou.game.popups.closeAll())
  const back = name => () => t.cb('onPopupClose', name)

  // ---------------------------------------------------------------- 首页上开的弹窗
  // 免广告卡入口：233 包里没配 appKey 不显示；这里假装配置好了，把入口和购买弹窗也查一遍
  await t.ev(() => {
    globalThis.__chailou.glue.opts.iap = () => ({ priceText: '¥4.9', owned: false, productName: '永久免广告卡',
      description: '金色军火箱、开箱加倍不用看视频直接领（其余看视频的地方照旧）。', busy: false, message: '', retrySave: false })
  })
  await t.wait(500)
  await shot('home')
  await checkScreen('首页')
  await check('board', () => t.cb('onHomeBoard'), back('board'))
  await check('catalog', () => t.cb('onHomeCatalog'), back('shop'))
  await check('achieve', () => t.cb('onHomeAchieve'), back('achieve'))
  await check('records', () => t.cb('onHomeRecords'), back('records'))
  await check('titles', () => t.ev(() => globalThis.__chailou.game.openRecords(null, 'titles')), back('records'))
  await check('settings', () => t.cb('onHomeSettings'), back('settings'))
  await check('reset-ask', async () => { await t.cb('onHomeSettings'); await t.wait(300); await t.ev(() => globalThis.__chailou.ui.debugResetConfirm()) }, closeAll)
  await check('iap', () => t.cb('onIapOpen'), back('iap'))
  await t.ev(() => { globalThis.__chailou.glue.opts.iap = () => null })
  await t.ev(() => { globalThis.__chailou.state.unlockAll = true })
  await check('brief', async () => {
    await t.cb('onHomeBoard'); await t.wait(400)
    await t.cb('onBoardPick', 'bungalow'); await t.wait(300)
    if (!(await t.ev(() => globalThis.__chailou.game.popups.list().includes('brief')))) await t.cb('onBoardPick', 'bungalow')
    await until(t, () => globalThis.__chailou.game.popups.list().includes('brief'), 60000)
    await t.wait(1200)
  }, null)

  // ---------------------------------------------------------------- 局内
  await t.cb('onBriefBegin')
  await until(t, () => { const c = globalThis.__chailou; return c.contract.working() && c.game.popups.list().length === 0 }, 90000)
  await faceMain(t)
  await t.wait(1500)
  await shot('play')
  await checkScreen('局内 HUD')
  // 触控面板（画在 canvas 上，233 预览的 DOM 报告看不到）：每个按键圆盘离屏幕左右 / 底边多远（CSS 像素）。
  // 面板自己的安全区是左右 18、底 14（同大海捞针，按键离边近好按），这里只报告，不算失败。
  const pad = await t.ev(() => {
    const p = globalThis.__chailou.ui.pad, u = p.unitPx, W = innerWidth, H = innerHeight
    const out = {}
    for (const k of ['stick', 'hit', 'loop', 'blast', 'jump', 'skill']) { // 原版 4b7df89 去掉「切换」、2bf27d7 加「技能」
      const [x, y, r] = p.geom(k)
      out[k] = { left: Math.round((x - r) * u), right: Math.round(W - (x + r) * u), bottom: Math.round(H - (y + r) * u) }
    }
    return out
  })
  report.pad = pad
  const near = Object.entries(pad).filter(([, v]) => v.left < 47 || v.right < 47 || v.bottom < 21)
  console.log(`[触控按键] 离边（左 / 右 / 底，CSS px）：${Object.entries(pad).map(([k, v]) => `${k} ${v.left}/${v.right}/${v.bottom}`).join('  ')}` +
    (near.length ? `；进 47 / 21 检查带的：${near.map(([k]) => k).join(' ')}（只报告）` : '；都在 47 / 21 检查带外'))
  // 右上「待领」（原版 0d4b045）：塞两条开箱加倍进待领，HUD 上出「待领」按钮 → 查安全区；再打开待领列表弹窗
  await t.ev(() => {
    const c = globalThis.__chailou
    const pend = c.crates.pending()
    pend.push({ seq: 901, kind: 'time', type: 'toolbox', bubble: null, buff: 'speed', seconds: 30, coins: 0, remain: 300, total: 300 })
    pend.push({ seq: 902, kind: 'coins', type: 'safe', bubble: null, seconds: 0, coins: 1200, remain: 200, total: 300 })
  })
  await t.wait(800)
  await shot('play-pending')
  await checkScreen('局内 HUD（待领）')
  await check('cratePend', () => t.cb('onOffer'), back('cratePend'))
  await t.ev(() => { globalThis.__chailou.crates.pending().length = 0 })
  await check('pause', () => t.cb('onPause'), back('pause'))
  await check('shop', () => t.cb('onUpgrade'), back('shop'))
  await check('short', () => t.ev(() => {
    const c = globalThis.__chailou
    const tools = c.glue.build(() => null).hud.tools || []
    for (const x of tools) { if (x.state !== 'locked') continue; c.game.openShort(x.id); if (c.game.popups.list().includes('short')) return x.id }
    return null
  }), back('short'))
  // 「获取工具」（原版 7dfc5a9 / 0d4b045：钱够也先弹，买下 / 看视频直接拿）
  await check('short-get', () => t.ev(() => {
    const c = globalThis.__chailou
    c.state.coins = 1e9
    const tools = c.glue.build(() => null).hud.tools || []
    for (const x of tools) { if (x.state !== 'locked') continue; c.game.openShort(x.id); if (c.game.popups.list().includes('short')) return x.id }
    return null
  }), back('short'))
  await check('crateOffer', () => t.ev(() => {
    const c = globalThis.__chailou, p = c.game.player
    const b = c.crates.spawnBubble('weapon', p.x, p.y + 1, p.z, { tool: 'ad_rocket' })
    if (b) c.crates.pickBubble(b)
  }), back('crateOffer'))
  await check('overtime', async () => {
    await t.ev(() => globalThis.__chailou.setTimeLeft(0.3))
    await until(t, () => globalThis.__chailou.game.popups.list().includes('overtime'), 15000).catch(() => {})
  }, null)
  await check('result', async () => {
    await t.cb('onOvertimeSkip')
    await until(t, () => globalThis.__chailou.game.popups.list().includes('result'), 15000).catch(() => {})
    await t.wait(4000)
  }, null)

  // 自由拆：右上「首页」（原版 bbb1d77）
  await t.cb('onResultFree')
  await until(t, () => globalThis.__chailou.contract.state === 'free', 15000).catch(() => {})
  await t.wait(800)
  await shot('free')
  await checkScreen('自由拆 HUD')

  // ---------------------------------------------------------------- 爬塔（原版 2bf27d7）：局内 HUD、整备（武器 / 技能）、通关 / 失败 / 巨锤引导 / 三选一卡、搬运中
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  await t.cb('onFreeHome')
  await until(t, () => globalThis.__chailou.game.popups.list().includes('home'), 30000).catch(() => {})
  await t.wait(800)
  await shot('home-tower')
  await checkScreen('首页（无限爬塔）')
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.wait(1500)
  await shot('tower-play')
  await checkScreen('爬塔 HUD')
  // 右上「超武」方块（原版 2bf27d7 Hud.lua 第 1156 行 hud_tower_super，在「整备」和「脱困」之间）：要有、整个在屏幕里、不进安全区、
  // 不和中间的楼层条叠在一起（上面 checkScreen 已经把它算进 HUD 按钮了，这里单独点名）
  const superTile = await t.ev(() => {
    const el = document.getElementById('hud_tower_super')
    if (!el || getComputedStyle(el).display === 'none') return { ok: false, why: '没有「超武」方块' }
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight
    const prep = document.getElementById('hud_tower_prep'), bar = document.getElementById('hud_tower_bar')
    const pr = prep ? prep.getBoundingClientRect() : null
    const order = !!pr && pr.right <= r.left + 1
    const ct = bar ? bar.closest('.ct') : null
    const br = ct ? ct.getBoundingClientRect() : null
    const overBar = !!br && br.width > 0 && pr && !(pr.left >= br.right - 1 || r.bottom <= br.top || r.top >= br.bottom)
    const inSafe = r.left >= 0 && r.top >= 0 && r.right <= W - 47 + 1 && r.bottom <= H - 21 + 1
    return { ok: order && inSafe && !overBar, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], order, inSafe, overBar }
  })
  report.superTile = superTile
  if (!superTile.ok) bad++
  console.log(`[爬塔 HUD 超武方块] ${superTile.ok ? '✓' : '✗'} ${JSON.stringify(superTile)}`)
  const closeTower = () => t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.game.tower.prepOpen = false })
  await check('towerWin', () => t.ev(() => globalThis.__chailou.towerWin()), closeTower)
  await check('towerPrep', () => t.ev(() => globalThis.__chailou.tower.openPrep()), null)
  await check('towerSkills', () => t.cb('onTowerPrepTab', 'skills'), () => t.cb('onTowerPrepAction', 'close'))
  // 超武面板（原版 TowerPanel super 视图）：局内右上「超武」直接打开 → 超级武器页、巨锤进阶页；「返回」关掉回本层
  await check('towerSuper', async () => { await t.cb('onTowerSuperTab', 'supers'); await t.cb('onTowerSuper') }, null)
  await check('towerHammer', () => t.cb('onTowerSuperTab', 'hammer'), async () => {
    await t.cb('onTowerSuperAction', 'back')
    await t.cb('onTowerSuperTab', 'supers')
  })
  await check('towerFail', async () => {
    await t.ev(() => globalThis.__chailou.towerStart(2))
    await waitFloor(2)
    await t.ev(() => { globalThis.__chailou.towerSetConsecFails(1); globalThis.__chailou.towerFail() })
  }, closeTower)
  await check('towerStarter', async () => {
    await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.starter = 0; c.tower.requestStartFloor(4) })
  }, () => t.cb('onTowerCard', 'starterGo'))
  await check('towerBuff', async () => {
    await t.ev(() => globalThis.__chailou.towerStart(5))
    await waitFloor(5)
    await t.ev(() => globalThis.__chailou.towerWin())
    await t.wait(300)
    await t.cb('onTowerCard', 'winBuff')
  }, closeTower)
  await check('towerLoading', () => t.ev(() => { globalThis.__chailou.game.tower.loadingText = '搬运中…' }),
    () => t.ev(() => { globalThis.__chailou.game.tower.loadingText = null }))

  // 爬塔 M3：41–80 整图过图时右上「直达下一栋」（原版 2bf27d7 Hud.lua 第 1158 行 hud_tower_next，在「待领」下面）——整个在屏幕里、
  // 不进安全区、不压中间的楼层条；整图层的 HUD 按钮也查一遍；整图层的通关卡 / 三选一卡再查一次蒙层
  await t.ev(() => globalThis.__chailou.towerStart(41))
  await waitFloor(41)
  await t.wait(1500)
  await check('towerWinWorld', () => t.ev(() => globalThis.__chailou.towerWin()), null)
  await t.cb('onTowerCard', 'winNext')
  await until(t, () => globalThis.__chailou.game.tower.nextVisible, 10000).catch(() => {})
  await t.wait(400)
  await shot('tower-next')
  await checkScreen('爬塔整图 HUD（直达下一栋）')
  const nextTile = await t.ev(() => {
    const el = document.getElementById('hud_tower_next')
    if (!el || getComputedStyle(el).display === 'none') return { ok: false, why: '没有「直达下一栋」' }
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight
    const bar = document.getElementById('hud_tower_bar')
    const ct = bar ? bar.closest('.ct') : null
    const br = ct ? ct.getBoundingClientRect() : null
    const overBar = !!br && br.width > 0 && !(r.left >= br.right - 1 || r.right <= br.left + 1 || r.bottom <= br.top || r.top >= br.bottom)
    const inSafe = r.left >= 0 && r.top >= 0 && r.right <= W - 47 + 1 && r.bottom <= H - 21 + 1
    // 尺寸按 HUD 的缩放比：原版 104×38，「超武」方块原版 50 宽
    const sup = document.getElementById('hud_tower_super')
    const k = sup ? sup.getBoundingClientRect().width / 50 : 1
    const sizeOk = Math.abs(r.width - 104 * k) <= 3 && Math.abs(r.height - 38 * k) <= 3
    return { ok: inSafe && !overBar && sizeOk, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], scale: +k.toFixed(3), inSafe, overBar, sizeOk }
  })
  report.nextTile = nextTile
  if (!nextTile.ok) bad++
  console.log(`[爬塔整图 直达下一栋] ${nextTile.ok ? '✓' : '✗'} ${JSON.stringify(nextTile)}`)
  await t.cb('onTowerNext')
  await t.wait(600)
  await check('towerBuffWorld', async () => {
    await t.ev(() => globalThis.__chailou.towerStart(45))
    await waitFloor(45)
    await t.ev(() => globalThis.__chailou.towerWin())
    await t.wait(300)
    await t.cb('onTowerCard', 'winBuff')
  }, closeTower)

  // 爬塔 M5：81–120 全城加固 / 121 起无限层——第 90 层 Boss 卡（大地块：「解锁空袭信标」+「Boss奖励×2」+ 免费升级三条广告）、
  // 第 120 层通关卡（多一行「已开启无限加固！」，最高的一张通关卡）、无限圈第 130 层 Boss 卡（没有解锁按钮）、无限层 HUD（第 121 层）
  for (const [name, n] of [['towerWinBoss90', 90], ['towerWin120', 120], ['towerWinLoop130', 130]]) {
    await check(name, async () => {
      await t.ev(n => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerStart(n) }, n)
      await waitFloor(n)
      await t.ev(() => globalThis.__chailou.towerWin())
      await t.wait(300)
    }, closeTower)
  }
  await t.ev(() => globalThis.__chailou.towerStart(121))
  await waitFloor(121)
  await t.wait(1200)
  await shot('tower-loop')
  await checkScreen('爬塔无限层 HUD（第 121 层）')

  // 爬塔 M4b：超武面板拉到底（黑洞 / 空袭 / 龙卷风 / 核爆四行「视频解锁」）、手上双模超武放大招时的 HUD（技能键 + 冷却、出手键「投雷」）
  await check('towerSuperM4b', async () => {
    await t.ev(() => { const c = globalThis.__chailou; c.towerSave.data.best = 120; c.tower.openPrep(); c.game.tower.openSuper(true) })
    await t.wait(400)
    await t.ev(() => { const el = document.getElementById('tower_super_view'); if (el) el.scrollTop = el.scrollHeight })
  }, async () => { await t.cb('onTowerSuperAction', 'back'); await t.cb('onTowerPrepAction', 'close') })
  await t.ev(() => { const c = globalThis.__chailou; c.towerOwn('nuke'); c.tower.equipWeapon('nuke') })
  await until(t, () => { const vm = globalThis.__chailou.game.viewModels.get('nuke'); return vm && !vm.fallback }, 15000).catch(() => {})
  await faceMain(t)
  await t.ev(() => { const c = globalThis.__chailou; c.game.skillCds.clear(); c.skill() })
  await t.wait(1500)
  await shot('tower-m4b-hud')
  await checkScreen('爬塔 HUD（手上核爆弹放完大招：技能键冷却、出手键「投雷」）')

  await writeFile(join(t.outDir, `${tag}-report.json`), JSON.stringify(report, null, 2))
  console.log(`== ${tag}：${report.popups.length} 个弹窗，${bad ? bad + ' 处有问题' : '全部铺满、按钮完整'}`)
  if (bad) process.exitCode = 1
}
