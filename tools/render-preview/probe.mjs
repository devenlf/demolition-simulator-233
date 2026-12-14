// 调试：打开一个预览页，打印控制台、执行一段表达式（在页面里，能用 globalThis.__preview）、可选截图。
//   node tools/render-preview/probe.mjs 'preview=street' ['表达式'] [--shot 文件.png] [--wait 毫秒]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from '../browser/fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const [query, expr] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')))
const dir = resolve(root, 'build/web-mobile')
const port = 18650 + Math.floor(Math.random() * 100)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.bin': 'application/octet-stream' }
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (p.endsWith('/')) p += 'index.html'
    const file = join(dir, p)
    await stat(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' })
    res.end(await readFile(file))
  } catch {
    console.log('404', req.url)
    res.writeHead(404); res.end()
  }
}).listen(port)
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 720 })
page.on('console', m => console.log(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => console.log(`[pageerror] ${e.message}`))
page.on('requestfailed', r => console.log('[requestfailed]', r.url(), r.failure()?.errorText))
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu/.test(r.url()) ? r.abort() : r.continue()))
await page.goto(`http://localhost:${port}/index.html?${query}`, { waitUntil: 'load' })
await page.waitForFunction(() => globalThis.__preview?.ready || globalThis.__preview?.error, { timeout: 90000 }).catch(() => console.log('没等到 ready'))
await new Promise(r => setTimeout(r, Number(opt('wait', '500'))))
if (expr) console.log('=>', JSON.stringify(await page.evaluate(expr), null, 1))
if (opt('shot')) await page.screenshot({ path: opt('shot') })
await browser.close()
server.close()
