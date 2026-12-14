// 同步原版新改动的验收截图（构建产物 build/web-mobile）：做法同 play.mjs（静态服务 + 本机 Chrome + 调试口 globalThis.__chailou）。
//   原版 bf6a7dc：新玩家第一次进首页的提问卡、拆除区光墙（街边单 + 大地块）、粉碎机大字招牌、合同条收起 / 展开、设置里关光墙；
//   原版 0976541：工具栏按破坏力排、手机没有「切换」键、室内家具成套摆（街边单 + 大地块主楼）。
//   node tools/browser/sync-shots.mjs                 # 手机横屏 844x390@2（带触摸，看得到手机按键）
//   node tools/browser/sync-shots.mjs --pc            # 电脑 1280x590
// 截图 .cache/sync-shots/<mobile|pc>/NN_名字.png；打印每张的状态、页面报错。
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const mobile = !args.includes('--pc')
const port = Number(opt('port', mobile ? '18512' : '18511'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const size = opt('size', mobile ? '844x390@2' : '1280x590@1')
const out = resolve(root, opt('out', `.cache/sync-shots/${mobile ? 'mobile' : 'pc'}`))
const [, cw, ch, cdpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(size)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.css': 'text/css', '.wasm': 'application/wasm' }

const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (p.endsWith('/')) p += 'index.html'
    const file = join(dir, p)
    await stat(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' })
    res.end(await readFile(file))
  } catch {
    res.writeHead(404); res.end()
  }
}).listen(port)

await mkdir(out, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: args.includes('--headful') ? false : 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage()
if (mobile) {
  await page.setUserAgent('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')
}
await page.setViewport({ width: +cw, height: +ch, deviceScaleFactor: +(cdpr || 1), isMobile: mobile, hasTouch: mobile, isLandscape: true })
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`))
page.on('response', r => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`) })
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu|mgsapi/.test(r.url()) ? r.abort() : r.continue()))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ev = (fn, ...a) => page.evaluate(fn, ...a)
const shot = async (name, note = '') => {
  await page.screenshot({ path: join(out, name + '.png') })
  const st = await ev(() => {
    const c = globalThis.__chailou
    if (!c || !c.game) return ''
    const g = c.game
    return `弹窗 [${g.popups.list().join(',')}] · 合同 ${c.contract.state}${c.contract.def ? ' ' + c.contract.def.id : ''}`
  }).catch(() => '')
  console.log('截图', name, '|', st, note)
}
const cb = (name, ...a) => ev((n, a) => globalThis.__chailou.glue.callbacks()[n](...a), name, a)
/** 站到 (x, z)，看向 (tx, tz)（原版坐标：yaw 0 = +z、90 = +x；pitch 正 = 低头） */
const lookFrom = (x, z, tx, tz, pitch = 4, y) => ev((x, z, tx, tz, pitch, y) => {
  const g = globalThis.__chailou.game
  g.player.teleport(x, z, y)
  g.player.yaw = Math.atan2(tx - x, tz - z) * 180 / Math.PI
  g.player.pitch = pitch
}, x, z, tx, tz, pitch, y ?? null)

await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
try {
  await page.waitForFunction(() => !!(globalThis).__chailou?.ready, { timeout: 90000 })
} catch {
  console.log('没等到 ready')
  console.log(logs.slice(-30).join('\n'))
  await page.screenshot({ path: join(out, 'fail.png') })
  await browser.close(); server.close(); process.exit(1)
}
await sleep(1800)

// ---------------------------------------------------------------- 1. 新玩家第一次进首页：问要不要先走一遍新手教程
await shot('01_home_ask', '（新档首页盖着提问卡）')
await cb('onHomeTutorialAnswer', false)
await sleep(600)
await shot('02_home_after', '（点了「先不用」）')

// ---------------------------------------------------------------- 2. 街边单（第 1 单小平房）：光墙、工具栏顺序、手机按键、合同条
await cb('onHomeBoard')
await sleep(700)
await cb('onBoardPick', 'shack')
await sleep(1400)
await shot('03_brief', '（合同书「本单工具」按破坏力排）')
await cb('onBriefBegin')
await sleep(1200)
const site = await ev(() => {
  const c = globalThis.__chailou, g = c.game
  const lw = g.lightWalls.list.map(e => ({ owner: e.owner, rect: e.rect, texts: e.texts, edges: e.edges }))
  return { lw }
})
console.log('光墙登记', JSON.stringify(site.lw))
const st = site.lw.find(e => e.owner === 'site')
if (st) {
  const [x0, z0, x1, z1] = st.rect
  // 从东边外面斜着看过去：能看到东墙、南墙（门口那一边）和「拆除区」字
  await lookFrom(x1 + 7, z0 - 5, (x0 + x1) / 2, (z0 + z1) / 2, 2)
  await sleep(900)
  await shot('04_lightwall_street', `（光墙 ${st.edges} 段、${st.texts} 个字）`)
  // 近看东边那道墙：下深上浅、贴地亮线、字
  await lookFrom(x1 + 3.2, (z0 + z1) / 2 - 1.5, x1, (z0 + z1) / 2 + 0.5, 6)
  await sleep(700)
  await shot('04b_lightwall_close', '（近看：8 层下深上浅 + 贴地亮线 + 「拆除区」）')
  // 站在警示带里面往外看：从里面看光墙也是下深上浅、字是正的
  await lookFrom((x0 + x1) / 2, z0 + 1.2, (x0 + x1) / 2 + 3, z0 - 10, 2)
  await sleep(700)
  await shot('05_lightwall_inside', '（从拆除区里面往外看）')
}
// 合同条：展开 / 收起
await lookFrom(-2, -9, 0, 4, 6)
await sleep(500)
await cb('onContractMini', false)
await sleep(500)
await shot('06_bar_expanded', '（合同条展开；底部工具栏按破坏力排，吸渣机最右）')
await cb('onContractMini', true)
await sleep(500)
await shot('07_bar_collapsed', '（合同条收起）')
await cb('onContractMini', false)
await sleep(300)

// ---------------------------------------------------------------- 3. 粉碎机大字招牌（远处看 / 走近了让到合同条下面）
await lookFrom(-9 + 9, -4.6 - 7, -9, -4.6, 6)
await sleep(800)
await shot('08_grinder_sign_far', '（粉碎机头顶大字招牌）')
await lookFrom(-9 + 3.2, -4.6 - 1.4, -9, -4.6, -8)
await sleep(800)
await shot('09_grinder_sign_near', '（走近了：招牌投到屏幕顶上时让到合同条下面）')

// ---------------------------------------------------------------- 4. 室内家具（街边单：小平房里）
const inside = await ev(() => {
  const g = globalThis.__chailou.game, m = g.site.main
  return { b: m.bounds() }
})
{
  const [x0, , z0, x1, , z1] = inside.b
  await lookFrom((x0 + x1) / 2 - 0.6, z0 + 1.6, (x0 + x1) / 2 + 0.6, z1, 14)
  await sleep(900)
  await shot('10_interior_shack', '（小平房屋里：家具）')
}

// ---------------------------------------------------------------- 5. 设置 · 画面：关掉拆除区光墙
await ev(() => globalThis.__chailou.game.openSettings('graphics'))
await sleep(700)
await shot('11_settings_graphics', '（设置 · 画面：拆除区光墙开关）')
await cb('onSetting', 'lightWall', false)
await sleep(400)
await shot('12_settings_lightwall_off', '（关掉以后）')
await cb('onPopupClose', 'settings')
await sleep(400)
if (st) {
  const [x0, z0, x1, z1] = st.rect
  await lookFrom(x1 + 7, z0 - 5, (x0 + x1) / 2, (z0 + z1) / 2, 2)
  await sleep(700)
  await shot('13_lightwall_off_scene', '（同一个位置：光墙全藏了）')
}
await cb('onSetting', 'lightWall', true)
await sleep(300)

// ---------------------------------------------------------------- 6. 大地块（第 22 单）：光墙、主楼家具
await ev(() => { globalThis.__chailou.state.unlockAll = true })
await cb('onPause')
await sleep(300)
await cb('onPauseHome')
await sleep(600)
await cb('onHomeBoard')
await sleep(600)
await cb('onBoardPick', 'lv22')
await sleep(300)
await cb('onBoardPick', 'lv22')
await sleep(2500)
await cb('onBriefBegin')
await sleep(1200)
const lv = await ev(() => {
  const c = globalThis.__chailou, g = c.game
  return {
    lw: g.lightWalls.list.filter(e => e.owner === 'level').map(e => ({ rect: e.rect, texts: e.texts, edges: e.edges })),
    mains: c.district.slots().filter(s => s.def.main && !s.def.keep).map(s => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, label: s.label })),
  }
})
console.log('大地块光墙', JSON.stringify(lv.lw), '主楼', JSON.stringify(lv.mains))
const big = lv.lw.slice().sort((a, b) => (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1]) - (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]))[0]
if (big) {
  const [x0, z0, x1, z1] = big.rect
  await lookFrom(x0 - 8, z0 - 8, (x0 + x1) / 2, (z0 + z1) / 2, 3)
  await sleep(4500)
  await shot('14_lightwall_level', `（大地块光墙 ${big.edges} 段、${big.texts} 个字）`)
}
const m = lv.mains[0]
if (m) {
  // 走到主楼跟前等它激活成格子楼（激活时摆家具），再进楼看
  await lookFrom((m.x0 + m.x1) / 2, m.z0 - 3, (m.x0 + m.x1) / 2, m.z1, 0)
  await page.waitForFunction(() => {
    const c = globalThis.__chailou
    const s = c.district.slots().find(s => s.def.main && !s.def.keep)
    return s && s.state === 'active'
  }, { timeout: 30000 }).catch(() => console.log('主楼 30 秒没激活'))
  await sleep(2500)
  const info = await ev(() => {
    const c = globalThis.__chailou, g = c.game
    const s = c.district.slots().find(s => s.def.main && !s.def.keep)
    const w = s.wall
    return { ox: w.ox, oz: w.oz, oy: w.oy, sx: w.nx * w.cell, sz: w.nz * w.cell, name: w.skin && w.skin.name }
  })
  await lookFrom(info.ox + 1.5, info.oz + 1.5, info.ox + info.sx, info.oz + info.sz, 12, info.oy)
  await sleep(1200)
  await shot('15_level_interior', `（大地块主楼 ${String(info.name).split(',')[0]} 屋里：激活时摆的家具）`)
}

const errs = logs.filter(l => /pageerror|\[error\]|\[http/i.test(l))
console.log(errs.slice(0, 20).join('\n') || '无报错')
console.log('截图目录', out)
await browser.close()
server.close()
