// 浏览器验收场景的公共外壳（迁移验收第 4 章 A3 / C1 / D1 / D4 / D5 / E1–E4 都用它）：
// 静态服务 build/web-mobile，用 puppeteer-core 驱动本机 Chrome（无头），模拟横屏手机（触摸、安卓 Chrome 80 的 UA）。
// 233 激励视频 SDK 的 CDN 请求在网络层换成本地 Mock（只在本工具里，不进包）；其他外网请求一律拦下并记录（D5：0 个 TapTap 请求）。
// 百度统计：页面加载前塞一个记录用的 window._hmt 队列（不发真实请求），场景里用 t.hmt() 读出所有上报命令（D4：查隐私字段）。
//
//   node tools/browser/run.mjs <场景.mjs> [--size 844x390@3] [--ad complete|cancel|skip|fail|none|slow|late] [--gpu] [--webgl1] [--headful]
//        [--port 18520] [--dir build/web-mobile] [--out .cache/browser/<场景名>] [--pc]
//
// 场景模块：export default async function (t) { … }。t 提供：
//   open(query) / reload() / ready()（等 __chailou.ready）/ wait(ms) / ev(fn, ...args)（页面里执行）/ cb(name, ...args)（界面回调）
//   shot(name) / tap(x, y) / setAd(mode) / adShows() / hmt() / visibleText(re) / logs / external / viewport / outDir
//   init(fn, ...args)（页面加载前注入）/ crashAndNewPage()（模拟后台被杀：渲染进程崩掉、换新页面，存储还在）
// 场景共用步骤（接单开工、站到楼前、切后台）在 scenarios/_flow.mjs。
// 端口段：拆楼 18500–18599（play 18501/18502，render-preview 18601+，本工具默认 18520，233 preview 18591）。
import { createServer } from 'node:http'
import { readFile, stat, mkdir, writeFile, rm } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def }
const flag = name => args.includes('--' + name)
const scenarioPath = args.find(a => a.endsWith('.mjs'))
if (!scenarioPath) { console.error('usage: node tools/browser/run.mjs <scenario.mjs> [options]'); process.exit(2) }

const port = Number(opt('port', '18520'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const outDir = resolve(root, opt('out', `.cache/browser/${basename(scenarioPath, '.mjs')}`))
const pc = flag('pc')
const [, cw, ch, cdpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(opt('size', pc ? '1280x720@1' : '844x390@3')) || []
const viewport = { width: +cw, height: +ch, deviceScaleFactor: +(cdpr || 3), isMobile: !pc, hasTouch: !pc, isLandscape: true }
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.txt': 'text/plain',
}

// ---- 只在本工具里的 233 MetaH5Ad Mock（换掉 CDN 脚本）。window.__mockAdMode：
//   complete 看完（0 → 4 → 1）/ cancel 关闭（0 → 1）/ skip 跳过（0 → 2）/ fail 播放失败（code -1）/ none 不支持（isAdSupport data 0）
//   slow 先关闭、1 秒后才回 4（应在 1.5 秒宽限里发奖）/ late 先关闭、2.5 秒后才回 4（超过宽限，不发奖）
const MOCK_SDK = `(function(){
  var log = function(m){ (window.__mockAdLog = window.__mockAdLog || []).push(m) }
  window.MetaH5Ad = {
    isAdSupport: function(type, cb){
      var mode = window.__mockAdMode || 'complete'
      setTimeout(function(){ cb({ adType: 1, code: 0, message: 'success', data: mode === 'none' ? 0 : 1 }) }, 30)
    },
    showAd: function(type, cb){
      var mode = window.__mockAdMode || 'complete'
      window.__mockAdShows = (window.__mockAdShows || 0) + 1
      log('show ' + mode)
      var send = function(code, status){ cb({ adType: 1, code: code, message: code === 0 ? 'success' : 'error', data: { type: 1, status: status } }) }
      setTimeout(function(){ send(0, 0) }, 80)
      setTimeout(function(){
        if (mode === 'complete') { send(0, 4); setTimeout(function(){ send(0, 1) }, 50) }
        else if (mode === 'cancel') send(0, 1)
        else if (mode === 'skip') send(0, 2)
        else if (mode === 'slow') { send(0, 1); setTimeout(function(){ send(0, 4) }, 1000) }
        else if (mode === 'late') { send(0, 1); setTimeout(function(){ send(0, 4) }, 2500) }
        else send(-1, -1)
      }, 500)
    }
  }
})();`

// 百度统计记录队列：和 hm.js 一样是 _hmt.push([...])，只记不发
const HMT_RECORDER = `window.__hmtLog = []; window._hmt = { push: function(c){ window.__hmtLog.push(JSON.parse(JSON.stringify(c))); return window.__hmtLog.length } };`

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x')
    let p = decodeURIComponent(url.pathname)
    if (p.endsWith('/')) p += 'index.html'
    if (p === '/favicon.ico') { res.writeHead(204); res.end(); return } // 包里没有图标，免得每个场景都记一条 404
    const file = join(dir, p)
    if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return }
    const st = await stat(file)
    if (!st.isFile()) throw new Error('not a file')
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(await readFile(file))
  } catch {
    res.writeHead(404); res.end('not found')
  }
})
await new Promise(r => server.listen(port, '127.0.0.1', r))

await mkdir(outDir, { recursive: true })
const profile = join(outDir, 'profile-' + process.pid)
// --gpu：本机 GPU（ANGLE Metal）量帧率；默认 SwiftShader 软件渲染，只看对错。--webgl1：关掉 WebGL2（Cocos 退回 WebGL1，查 WebGL1 能不能跑）
const gl = flag('gpu') ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
if (flag('webgl1')) gl.push('--disable-webgl2')
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: flag('headful') ? false : 'new',
  userDataDir: profile,
  args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', ...gl, `--window-size=${viewport.width},${viewport.height + 120}`],
  defaultViewport: viewport,
})
let adMode = opt('ad', 'complete')
const external = []
const logs = []
const initScripts = []
/** 建一个配好的页面（手机 UA、Mock 广告 SDK、百度记录队列、外网拦截、日志）；t.newPage() 换页时也走这里 */
async function setupPage() {
  const p = await browser.newPage()
  if (!pc) await p.setUserAgent('Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.162 Mobile Safari/537.36')
  await p.evaluateOnNewDocument((mode, hmt) => { window.__mockAdMode = mode; (0, eval)(hmt) }, adMode, HMT_RECORDER)
  for (const [fn, args] of initScripts) await p.evaluateOnNewDocument(fn, ...args)
  await p.setRequestInterception(true)
  p.on('request', r => {
    const u = r.url()
    if (u.includes('cdn.233xyx.com/h5ad/metah5ad')) return r.respond({ status: 200, contentType: 'text/javascript', body: MOCK_SDK })
    if (fake233(r)) return // 233DS 替身：端内、马上登录、可玩（tools/browser/fake233ds.mjs）
    if (!u.startsWith(`http://127.0.0.1:${port}/`) && !u.startsWith('data:') && !u.startsWith('blob:')) {
      external.push(u)
      return r.abort()
    }
    r.continue()
  })
  p.on('console', m => { const s = `[${m.type()}] ${m.text()}`; logs.push(s); if (flag('verbose')) console.log(s) })
  p.on('response', r => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`) })
  p.on('pageerror', e => { const s = `[pageerror] ${e.message}`; logs.push(s); console.log(s) })
  return p
}
let page = await setupPage()

const t = {
  page, logs, external, viewport, outDir, port, flag, opt,
  /** 页面加载前先跑的脚本（之后 open / reload / newPage 都带上），如 mem 场景的 WebGL 显存计数 */
  async init(fn, ...args) { initScripts.push([fn, args]); await page.evaluateOnNewDocument(fn, ...args) },
  /** 让当前页面的渲染进程直接崩掉（≈ 系统在后台杀掉 WebView：不跑 pagehide / beforeunload），换一个新页面（同一个浏览器存储） */
  async crashAndNewPage() {
    const old = page
    try { const s = await old.target().createCDPSession(); await s.send('Page.crash') } catch { /* 崩溃时 CDP 会断开 */ }
    // 先开新页面再关崩掉的旧页面：浏览器里一个页面都不剩时无头 Chrome 会直接退出（第二次崩会断连）
    page = await setupPage()
    t.page = page
    await old.close().catch(() => {})
  },
  async open(query = '') { await page.goto(`http://127.0.0.1:${port}/index.html${query}`, { waitUntil: 'load' }) },
  async reload() { await page.reload({ waitUntil: 'load' }) },
  wait: ms => new Promise(r => setTimeout(r, ms)),
  /** 等主循环建好（首页出来）；返回从打开页面算起的毫秒数 */
  async ready(timeout = 90000) {
    await page.waitForFunction(() => !!(globalThis.__chailou && globalThis.__chailou.ready), { timeout, polling: 100 })
    const ms = await page.evaluate(() => Math.round(performance.now()))
    await page.evaluate(() => document.fonts && document.fonts.ready)
    return ms
  },
  ev: (fn, ...a) => page.evaluate(fn, ...a),
  /** 界面回调（≈ 玩家点按钮）：cb('onHomeBoard')、cb('onBoardPick', 'shack') */
  cb: (name, ...a) => page.evaluate((n, a) => globalThis.__chailou.glue.callbacks()[n](...a), name, a),
  async tap(x, y, hold = 60) {
    if (pc) { await page.mouse.click(x, y, { delay: hold }); return }
    await page.touchscreen.touchStart(x, y)
    await t.wait(hold)
    await page.touchscreen.touchEnd()
  },
  async shot(name) {
    const file = join(outDir, name.endsWith('.png') ? name : name + '.png')
    await page.screenshot({ path: file })
    return file
  },
  async setAd(mode) { adMode = mode; await page.evaluate(m => { window.__mockAdMode = m }, mode) },
  adShows: () => page.evaluate(() => window.__mockAdShows || 0),
  /** 页面上报给百度的全部命令（[['_trackEvent', 分类, 动作, 标签, 值], ['_trackPageview', 路径] …]） */
  hmt: () => page.evaluate(() => window.__hmtLog || []),
  /** 屏幕上看得见的、文字匹配 re 的文字（祖先都没 display:none / opacity 0 / 0 尺寸） */
  visibleText: re => page.evaluate(src => {
    const rx = new RegExp(src)
    const out = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const s = (n.textContent || '').trim()
      if (!s || !rx.test(s)) continue
      const el = n.parentElement
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      let hidden = false
      for (let p = el; p; p = p.parentElement) {
        const cs = getComputedStyle(p)
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') { hidden = true; break }
      }
      if (!hidden) out.push(s.slice(0, 40))
    }
    return out
  }, re.source),
}

let failed = false
try {
  const mod = await import(pathToFileURL(resolve(process.cwd(), scenarioPath)).href)
  await mod.default(t)
} catch (e) {
  failed = true
  console.error('SCENARIO FAILED:', e && e.stack || e)
  try { await t.shot('failure') } catch {}
}
await writeFile(join(outDir, 'console.log'), logs.join('\n'))
const errs = logs.filter(l => /pageerror|\[error\]/.test(l))
if (errs.length) console.log(`页面报错 ${errs.length} 条（前 5 条）：\n  ` + errs.slice(0, 5).join('\n  '))
const ext = Array.from(new Set(external))
console.log(`外网请求 ${ext.length} 个（已拦）${ext.length ? '：\n  ' + ext.join('\n  ') : ''}`)
await browser.close()
server.close()
await rm(profile, { recursive: true, force: true })
process.exit(failed ? 1 : (process.exitCode || 0))
