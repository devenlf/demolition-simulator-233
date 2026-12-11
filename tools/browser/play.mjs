// 可玩切片的自动试玩：静态服务 build/web-mobile，用本机 Chrome 打开，按一段脚本操作玩家（走过去、抬头、按住出手），
// 沿途截图并打印左上角的帧率 / 状态文字、页面报错。
//   node tools/browser/play.mjs [--port 18501] [--size 1280x590@1] [--out .cache/play] [--script shack]
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const port = Number(opt('port', '18501'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const out = resolve(root, opt('out', '.cache/play'))
const [, cw, ch, cdpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(opt('size', '1280x590@1'))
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
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage()
await page.setViewport({ width: +cw, height: +ch, deviceScaleFactor: +(cdpr || 1) })
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`))
await page.setRequestInterception(true)
page.on('request', r => (/233xyx|233leyuan|baidu/.test(r.url()) ? r.abort() : r.continue()))
await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
try {
  await page.waitForFunction(() => !!(globalThis).__chailou?.ready, { timeout: 40000 })
} catch {
  console.log('没等到 ready')
  console.log(logs.slice(-30).join('\n'))
  await page.screenshot({ path: join(out, 'fail.png') })
  await browser.close(); server.close(); process.exit(1)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const status = () => page.evaluate(() => document.querySelector('div[style*="monospace"]')?.textContent || '')
const shot = async name => { await page.screenshot({ path: join(out, name + '.png') }); console.log('截图', name, '|', (await status()).replace(/\n/g, ' / ')) }
const ev = (fn, ...a) => page.evaluate(fn, ...a)

await sleep(1200)
await shot('01_start')
// 走近房子：朝 +z 走
await ev(() => { const g = globalThis.__chailou.game; g.player.pitch = 0 })
await ev(() => globalThis.__chailou.keys.press('w', true))
await sleep(2600)
await ev(() => globalThis.__chailou.keys.press('w', false))
await sleep(300)
await shot('02_near')
const info = await ev(() => { const g = globalThis.__chailou.game; const w = g.main; return { p: [g.player.x, g.player.y, g.player.z], o: [w.ox, w.oy, w.oz], n: [w.nx, w.ny, w.nz], solid: w.solid, total: w.total } })
console.log('玩家 / 主楼', JSON.stringify(info))
// 对准门左边窗下的墙，按住砸 4 秒
await ev(() => { const g = globalThis.__chailou.game; g.player.yaw = -28; g.player.pitch = 28 })
await ev(() => globalThis.__chailou.keys.setFire(true))
await sleep(4000)
await shot('03_hitting')
await ev(() => globalThis.__chailou.keys.setFire(false))
// 看看砸的洞：退后一点
await ev(() => globalThis.__chailou.keys.press('s', true))
await sleep(500)
await ev(() => globalThis.__chailou.keys.press('s', false))
await sleep(800)
await shot('04_hole')
// 挖穿底层：低头砸墙根让上面塌
await ev(() => { const g = globalThis.__chailou.game; g.player.pitch = 25 })
await ev(() => globalThis.__chailou.keys.press('w', true))
await sleep(500)
await ev(() => globalThis.__chailou.keys.press('w', false))
for (let k = 0; k < 6; k++) {
  await ev(k => { const g = globalThis.__chailou.game; g.player.yaw = -30 + k * 12; globalThis.__chailou.keys.setFire(true) }, k)
  await sleep(900)
}
await ev(() => globalThis.__chailou.keys.setFire(false))
await shot('05_base')
await sleep(1500)
await ev(() => { const g = globalThis.__chailou.game; g.player.teleport(6, -9); g.player.yaw = -25; g.player.pitch = 5 })
await sleep(600)
await shot('06_overview')
const end = await ev(() => { const g = globalThis.__chailou.game; return { stats: g.stats, impacts: g.impacts, solid: g.main.solid, total: g.main.total } })
console.log('结束', JSON.stringify(end))
console.log(logs.filter(l => /error|Error|错误|warn/i.test(l)).slice(0, 15).join('\n') || '无报错')
await browser.close()
server.close()
