// 渲染预览截图：静态服务 build/web-mobile，用本机 Chrome 打开 ?preview=…，摆相机截图，量帧率 / 绘制次数，和原版截图拼成对照图。
//   node tools/render-preview/shots.mjs [组名…] [--size 1280x720] [--out .cache/render-shots] [--cpu 4] [--light '{"exposure":1.1}'] [--quality low|mid|high]
//   组名：street level train models（不给 = 全部）；--cpu N 模拟慢 N 倍的手机 CPU；--only 名字片段 只截名字里带它的
// 输出：<out>/<名字>.png（我们的）、<out>/cmp_<名字>.png（左原版 / 右我们，同尺寸），<out>/report.json（每张的统计）。
import { createServer } from 'node:http'
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from '../browser/fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const groups = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')))
const port = Number(opt('port', '18601'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const out = resolve(root, opt('out', '.cache/render-shots'))
const [W, H] = opt('size', '1280x720').split('x').map(Number)
const cpu = Number(opt('cpu', '0'))
const only = opt('only', '')
const light = opt('light', '')
const quality = opt('quality', '')
const ORIG = resolve(root, '..')
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.css': 'text/css', '.wasm': 'application/wasm' }

// 原版截图（对照用）：相对 $ROOT
const O = {
  street_west: 'TapTap/maker工程/docs/screenshots/street/03_street_west.jpg',
  level60: '发布素材/TapTap/截图/10-老厂区钟楼.jpg',
  level80: '发布素材/TapTap/截图/备选/清河镇钟楼广场.jpg',
  site_estate: 'TapTap/maker工程/docs/screenshots/contract/c10_site_estate.jpg',
}

/** 每组：url + 一串镜头（cam = 原版坐标 x, y, z, pitch, yaw, fov；或 look = [eye, target, fov]） */
const PLAN = {
  street: {
    url: 'preview=street',
    shots: [
      { name: 'street_west', cam: [0, 1.62, -7.2, -1.5, -90, 72], orig: O.street_west },
      { name: 'street_lot', cam: [0, 1.62, -7.2, 4, 0, 72] },
      { name: 'street_east', cam: [0, 1.62, -7.2, 2, 90, 72] },
      { name: 'street_shed', look: [[4.5, 1.62, -5.5], [9.6, 1.2, -9.0], 72] },
      { name: 'street_grinder', look: [[-4.5, 1.62, -2.5], [-9.0, 0.9, -4.6], 72] },
      { name: 'street_air', look: [[-14, 22, -34], [0, 0, 2], 60] },
    ],
  },
  level: {
    urls: [
      { url: 'preview=level&no=21', shots: [{ name: 'level21', start: 2 }] },
      { url: 'preview=level&no=40', shots: [{ name: 'level40', start: -8 }, { name: 'level40_air', air: true }] },
      { url: 'preview=level&no=41', shots: [{ name: 'level41', start: 2 }] },
      { url: 'preview=level&no=60', shots: [{ name: 'level60', orig: O.level60, start: -12 }, { name: 'level60_air', air: true }] },
      { url: 'preview=level&no=61', shots: [{ name: 'level61', start: 2 }] },
      { url: 'preview=level&no=77', shots: [{ name: 'level77_night', start: 2 }, { name: 'level77_night_air', air: true }] },
      { url: 'preview=level&no=80', shots: [{ name: 'level80', orig: O.level80, tall: [22, -26] }, { name: 'level80_start', start: 2 }, { name: 'level80_air', air: true }] },
    ],
  },
  train: {
    url: 'preview=train',
    shots: [{ name: 'train' }, { name: 'train_side', look: [[13, 2.2, -4], [8, 1, 4], 72] }],
  },
  models: { url: 'preview=models', items: true },
}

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
const sleep = ms => new Promise(r => setTimeout(r, ms))
const report = {}

async function open(url) {
  const page = await browser.newPage()
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 })
  const logs = []
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`))
  await page.setRequestInterception(true)
  page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu/.test(r.url()) ? r.abort() : r.continue()))
  if (cpu > 1) { const c = await page.createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: cpu }) }
  const full = `http://localhost:${port}/index.html?${url}&hud=0${light ? '&light=' + encodeURIComponent(light) : ''}${quality ? '&quality=' + quality : ''}`
  const t0 = Date.now()
  await page.goto(full, { waitUntil: 'load' })
  try {
    await page.waitForFunction(() => globalThis.__preview?.ready || globalThis.__preview?.error, { timeout: 90000 })
  } catch {
    console.log('没等到 ready：', url, '\n' + logs.slice(-20).join('\n'))
  }
  const err = await page.evaluate(() => globalThis.__preview?.error)
  if (err) console.log('预览出错：', url, err)
  const info = await page.evaluate(() => ({ buildMs: globalThis.__preview?.buildMs, info: globalThis.__preview?.info }))
  return { page, logs, loadMs: Date.now() - t0, info }
}

async function shoot(page, s, info) {
  await page.evaluate((s, info) => {
    const P = globalThis.__preview
    if (s.cam) P.setCam(...s.cam)
    else if (s.look) P.lookAt(...s.look)
    else if (s.tall && info?.info?.tall) {
      // 最高那栋正南 tall[0] 米、抬头 tall[1] 度（原版截图是走到楼前抬头看）
      const m = info.info.tall, cx = (m.x0 + m.x1) / 2
      P.setCam(cx, 1.62, m.z0 - s.tall[0], s.tall[1], 0, 72)
    } else if (s.start !== undefined && info?.info?.start) {
      // 出生点，朝地块中心，俯仰 start 度
      const st = info.info.start, r = info.info.region, cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2
      P.setCam(st.x, 1.62, st.z, s.start, Math.atan2(cx - st.x, cz - st.z) * 180 / Math.PI, 72)
    } else if (s.air && info?.info?.region) {
      const r = info.info.region, cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2
      P.lookAt([cx - 40, 45, cz - 70], [cx, 0, cz], 60)
    }
  }, s, info)
  await sleep(500)
  const perf = await page.evaluate(() => globalThis.__preview.perf(90))
  const file = join(out, s.name + '.png')
  await page.screenshot({ path: file })
  report[s.name] = { ...perf, buildMs: info.buildMs, info: info.info }
  console.log(`${s.name.padEnd(22)} ${String(perf.fps).padStart(5)} fps · 帧 ${String(perf.avgMs).padStart(5)} ms · 忙 ${String(perf.busyMs).padStart(5)} ms (95% ${perf.busyP95Ms}) · 绘制 ${perf.drawCalls} · 三角形 ${Math.round(perf.tris)} · ` +
    `墙 ${perf.walls} 栋 ${perf.wallDraws} 份 ${perf.wallVerts} 顶点 · 场景 ${perf.sceneDraws} 份 ${perf.sceneVerts} 顶点 · 摆件 ${perf.synty} · 模型 ${perf.models} · 特效 ${perf.fxDraws}`)
  if (s.orig) await compare(page, resolve(ORIG, s.orig), file, join(out, 'cmp_' + s.name + '.png'))
}

/** 左原版、右我们（原版去掉窗口标题栏，缩到同高） */
async function compare(page, origPath, oursPath, outPath) {
  const enc = async p => `data:${p.endsWith('.png') ? 'image/png' : 'image/jpeg'};base64,` + (await readFile(p)).toString('base64')
  const data = await page.evaluate(async (a, b) => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src })
    const [ia, ib] = await Promise.all([load(a), load(b)])
    // 原版截图上面有一条 macOS 标题栏（约 4.3% 高），裁掉
    const top = Math.round(ia.height * 0.043)
    const h = 540, wa = Math.round((ia.width / (ia.height - top)) * h), wb = Math.round((ib.width / ib.height) * h)
    const c = document.createElement('canvas')
    c.width = wa + wb + 8; c.height = h + 24
    const g = c.getContext('2d')
    g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(ia, 0, top, ia.width, ia.height - top, 0, 24, wa, h)
    g.drawImage(ib, wa + 8, 24, wb, h)
    g.fillStyle = '#fff'; g.font = '16px sans-serif'
    g.fillText('原版（TapTap / UrhoX）', 8, 18); g.fillText('233 H5（Cocos）', wa + 16, 18)
    return c.toDataURL('image/png')
  }, await enc(origPath), await enc(oursPath))
  await writeFile(outPath, Buffer.from(data.split(',')[1], 'base64'))
}

/** 小图拼成一张总览（每行 6 张，带名字） */
async function sheet(page, list, outPath) {
  const imgs = []
  for (const [name, p] of list) imgs.push([name, 'data:image/png;base64,' + (await readFile(p)).toString('base64')])
  const data = await page.evaluate(async imgs => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src })
    const cols = 6, w = 320, h = 180
    const c = document.createElement('canvas')
    c.width = cols * w; c.height = Math.ceil(imgs.length / cols) * (h + 18)
    const g = c.getContext('2d')
    g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height)
    g.font = '13px sans-serif'
    for (let i = 0; i < imgs.length; i++) {
      const im = await load(imgs[i][1])
      const x = (i % cols) * w, y = Math.floor(i / cols) * (h + 18)
      g.drawImage(im, x, y + 18, w, h)
      g.fillStyle = '#fff'; g.fillText(imgs[i][0], x + 4, y + 13)
    }
    return c.toDataURL('image/png')
  }, imgs)
  await writeFile(outPath, Buffer.from(data.split(',')[1], 'base64'))
}

const want = g => !groups.length || groups.includes(g)
for (const [g, plan] of Object.entries(PLAN)) {
  if (!want(g)) continue
  const runs = plan.urls || [{ url: plan.url, shots: plan.shots, items: plan.items }]
  for (const run of runs) {
    const shots = (run.shots || []).filter(s => !only || s.name.includes(only))
    if (!run.items && !shots.length) continue
    const { page, logs, loadMs, info } = await open(run.url)
    console.log(`— ${run.url}：打开 ${loadMs} ms，建场景 ${info.buildMs} ms`, info.info ? JSON.stringify(info.info) : '')
    for (const s of shots) await shoot(page, s, info)
    if (run.items) {
      const items = await page.evaluate(() => globalThis.__preview.items)
      const done = []
      for (const it of items.filter(n => !only || n.includes(only))) {
        await page.evaluate(it => globalThis.__preview.show(it), it)
        await shoot(page, { name: 'model_' + it }, info)
        done.push(it)
      }
      if (done.length > 1) await sheet(page, done.map(it => [it, join(out, 'model_' + it + '.png')]), join(out, 'models_sheet.png'))
    }
    const bad = logs.filter(l => /error|Error|错误/.test(l))
    if (bad.length) console.log(bad.slice(0, 10).join('\n'))
    await page.close()
  }
}
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
await browser.close()
server.close()
console.log('截图在', out)
