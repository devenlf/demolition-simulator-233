// 自动试玩（构建产物 build/web-mobile）：静态服务 + 本机 Chrome（puppeteer-core），通过调试口 globalThis.__chailou 按界面回调一路玩：
//   加载页 → 首页 → 合同板 → 合同书 → 开工砸墙（按住出手）→ 工具棚 → 收工验收单 → 新手训练场前几站 → 第三章一单（大地块按栋激活）。
// 每一步截图（.cache/play/<pc|mobile>/NN_名字.png），打印页面报错、每帧逻辑耗时。
//   node tools/browser/play.mjs                              # 电脑 1280x590
//   node tools/browser/play.mjs --mobile                      # 手机横屏 844x390@2，带触摸
//   node tools/browser/play.mjs --size 1280x590@1 --out .cache/play/pc
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const mobile = args.includes('--mobile')
const port = Number(opt('port', mobile ? '18502' : '18501'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const size = opt('size', mobile ? '844x390@2' : '1280x590@1')
const out = resolve(root, opt('out', `.cache/play/${mobile ? 'mobile' : 'pc'}`))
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
page.on("pageerror", e => logs.push(`[pageerror] ${e.message}\n${(e.stack || "").split("\n").slice(0, 6).join("\n")}`))
page.on('response', r => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`) })
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu|mgsapi/.test(r.url()) ? r.abort() : r.continue()))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ev = (fn, ...a) => page.evaluate(fn, ...a)
const shot = async (name, note = '') => {
  const file = join(out, name + '.png')
  await page.screenshot({ path: file })
  const st = await ev(() => {
    const c = globalThis.__chailou
    if (!c || !c.game) return ''
    const g = c.game
    return `逻辑 ${g.updateMs.toFixed(2)} ms · 弹窗 [${g.popups.list().join(',')}] · 合同 ${c.contract.state}${c.contract.def ? ' ' + c.contract.def.id : ''}`
  }).catch(() => '')
  console.log('截图', name, '|', st, note)
}

await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
await sleep(900)
await shot('00_loading')
try {
  await page.waitForFunction(() => !!(globalThis).__chailou?.ready, { timeout: 60000 })
} catch {
  console.log('没等到 ready')
  console.log(logs.slice(-30).join('\n'))
  await page.screenshot({ path: join(out, 'fail.png') })
  await browser.close(); server.close(); process.exit(1)
}
const cb = (name, ...a) => ev((n, a) => globalThis.__chailou.glue.callbacks()[n](...a), name, a)
await sleep(1500)
await shot('01_home')

// ---------------------------------------------------------------- 合同板 → 合同书
await cb('onHomeBoard')
await sleep(900)
await shot('02_board')
await cb('onBoardPick', 'shack')
await sleep(1500)
await shot('03_brief')
await cb('onBriefBegin')
await sleep(1200)

// ---------------------------------------------------------------- 局内：走到墙前，对准，按住砸
await ev(() => {
  const c = globalThis.__chailou, g = c.game, m = g.site.main
  const [x0, , z0, x1] = m.bounds()
  g.player.teleport((x0 + x1) / 2 - 1.5, z0 + 0.6, 0)
  g.player.yaw = 0; g.player.pitch = 12
})
await sleep(400)
await shot('04_play')
await ev(() => { globalThis.__chailou.hold(true) })
await sleep(3500)
await ev(() => { globalThis.__chailou.hold(false) })
await sleep(500)
await shot('05_hitting')
await ev(() => { const g = globalThis.__chailou.game; g.player.teleport(0, -6.5, 0); g.player.yaw = 0; g.player.pitch = 8 })
await sleep(900)
await shot('06_damage')

// ---------------------------------------------------------------- 工具棚
await cb('onUpgrade')
await sleep(900)
await shot('07_shop')
await cb('onPopupClose', 'shop')
await sleep(300)

// ---------------------------------------------------------------- 收工验收单（测试口：瞬间拆平 + 清运 95%）
await ev(() => { const c = globalThis.__chailou; c.cheatClear(); c.contract.reached = true })
await sleep(500)
await cb('onSettle')
await sleep(4200)
await shot('08_result')

// ---------------------------------------------------------------- 新手训练场
await cb('onResultHome')
await sleep(800)
await cb('onHomeTraining')
await sleep(2200)
await shot('09_training_1')
await cb('onTrainSkip')
await sleep(1200)
await shot('10_training_2')
await cb('onTrainSkip')
await cb('onTrainSkip')
await sleep(1200)
await shot('11_training_4')

// ---------------------------------------------------------------- 第三章一单：大地块按栋激活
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
await shot('12_level_brief')
await cb('onBriefBegin')
await sleep(800)
await ev(() => {
  const c = globalThis.__chailou, g = c.game
  const s = c.district.slots().find(s => s.def.main) || c.district.slots()[0]
  g.player.teleport((s.x0 + s.x1) / 2, s.z0 - 9, 0)
  g.player.yaw = 0; g.player.pitch = -4
})
await sleep(4000)
await shot('13_level')
const perf = await ev(() => {
  const c = globalThis.__chailou, g = c.game
  const st = c.district.stats()
  const logic = g.perf.logic.slice().sort((a, b) => a - b)
  return { 最近120帧逻辑中位ms: +(logic[logic.length >> 1] || 0).toFixed(2), 本局最慢一帧逻辑ms: +g.perf.maxLogic.toFixed(2), 活跃格子: c.district.activeCells(),
    按栋激活单步最慢ms: +st.maxStepMs.toFixed(2), 各步最慢ms: Object.fromEntries(Object.entries(st.stepMs).map(([k, v]) => [k, +v.toFixed(1)])),
    各栋: c.district.slots().map(s => s.state).join(',') }
})
console.log('性能', JSON.stringify(perf))
const errs = logs.filter(l => /pageerror|\[error\]|\[http/i.test(l))
console.log(errs.slice(0, 20).join('\n') || '无报错')
console.log('截图目录', out)
await browser.close()
server.close()
