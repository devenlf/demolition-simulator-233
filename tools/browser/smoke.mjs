// 冒烟 / 测速：静态服务 build/web-mobile，用 puppeteer-core 驱动本机 Chrome（横屏手机尺寸、触摸），
// 跑一段脚本（默认：按住屏幕在墙上来回划 8 秒），读页面左上角的 FPS 文字、截图。
//   node tools/browser/smoke.mjs [--port 18500] [--size 844x390@2] [--headful] [--secs 8] [--out .cache/browser]
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const port = Number(opt('port', '18500'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const out = resolve(root, opt('out', '.cache/browser'))
const secs = Number(opt('secs', '8'))
const [, cw, ch, cdpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(opt('size', '844x390@2'))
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
await page.setViewport({ width: +cw, height: +ch, deviceScaleFactor: +(cdpr || 2), isMobile: true, hasTouch: true, isLandscape: true })
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`))
// 233 SDK 的 CDN 请求拦掉（本地没有）
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu/.test(r.url()) ? r.abort() : r.continue()))
await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
await page.waitForFunction(() => !!(globalThis).__chailou, { timeout: 30000 })
await new Promise(r => setTimeout(r, 1500))
await page.screenshot({ path: join(out, 'smoke_start.png') })
// 按住来回划
const W = +cw, H = +ch
await page.touchscreen.touchStart(W * 0.3, H * 0.4)
const t0 = Date.now()
let k = 0
while (Date.now() - t0 < secs * 1000) {
  k++
  const x = W * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(k * 0.05)))
  const y = H * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(k * 0.031)))
  await page.touchscreen.touchMove(x, y)
  await new Promise(r => setTimeout(r, 16))
}
const fps = await page.evaluate(() => document.querySelector('div[style*="monospace"]')?.textContent || '')
await page.screenshot({ path: join(out, 'smoke_hit.png') })
await page.touchscreen.touchEnd()
console.log('FPS 文字：', fps)
console.log(logs.filter(l => /error|Error|错误/.test(l)).slice(0, 10).join('\n') || '无报错')
await browser.close()
server.close()
