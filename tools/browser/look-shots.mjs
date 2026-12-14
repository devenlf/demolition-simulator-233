// 校色用的固定镜头清单（构建产物 build/web-mobile，真实主循环，手机横屏 844×390@3）：和让用户在手机上录原版的那几段一一对应，
// 以后拿到 资料/手机实录-原版/ 的录像，逐镜对色（参数都在 assets/scripts/render/look.ts）。
//   1 第 1 单路边小平房开工、原地不动的街景            01_street_start（+ 01b 朝西街景，和原版电脑截图 03_street_west 拼对照）
//   2 走近砸墙（碎块、粉尘、手持锤子）                  02_smash_hold / 02_smash_dust
//   3 原地慢慢转一圈                                    03_turn_000 … 03_turn_315（每 45°）
//   4 爆破单起爆、整栋塌（第 10 单「高楼」贴好标记的炸药） 04_blast_0.2s / 0.8s / 2s / 4s
//   5 吸渣机吸渣 + 粉碎机倒料                           05_vacuum / 05_grinder
//   6 大地块远景（#80 钟楼广场出生点）                  06_district_far
//   7 #77 夜班（出生点远景 + 走到楼前看头灯）           07_night_far / 07_night_lamp
//   8 同一位置分别用画质中、低                          08_<mid|low>_street / district / night
//   node tools/browser/look-shots.mjs [--quality high] [--only 04] [--port 18533] [--out .cache/look-shots]
// 截图 <out>/<画质>/NN_名字.png，总览 <out>/<画质>/sheet.png；对照 <out>/<画质>/cmp_01b_street_west.png（左原版电脑预览、右 233）。
import { createServer } from 'node:http'
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const port = Number(opt('port', '18533'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const quality = opt('quality', 'high')
const only = opt('only', '')
const outRoot = resolve(root, opt('out', '.cache/look-shots'))
const out = join(outRoot, quality)
const [, cw, ch, cdpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(opt('size', '844x390@3'))
const ORIG_STREET_WEST = resolve(root, '../TapTap/maker工程/docs/screenshots/street/03_street_west.jpg')
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2' }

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
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage()
await page.setUserAgent('Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.162 Mobile Safari/537.36')
await page.setViewport({ width: +cw, height: +ch, deviceScaleFactor: +(cdpr || 1), isMobile: true, hasTouch: true, isLandscape: true })
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`))
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu|mgsapi/.test(r.url()) ? r.abort() : r.continue()))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ev = (fn, ...a) => page.evaluate(fn, ...a)
const cb = (name, ...a) => ev((n, a) => globalThis.__chailou.glue.callbacks()[n](...a), name, a)
const shots = []
const want = name => !only || name.startsWith(only) || name.includes(only)
async function shot(name, note = '') {
  if (!want(name)) return
  const file = join(out, name + '.png')
  await page.screenshot({ path: file })
  const st = await ev(() => {
    const c = globalThis.__chailou, w = c.world, s = w.stats()
    return `画质 ${w.quality} · 绘制 ${s.drawCalls} · 三角形 ${s.tris}`
  }).catch(() => '')
  shots.push([name, file])
  console.log('截图', name.padEnd(22), '|', st, note)
}
/** 站到 (x, z) 朝 yaw / pitch（原版坐标：yaw 0 = +z、90 = +x；pitch 正 = 低头） */
const place = (x, z, yaw, pitch = 4, y) => ev((x, z, yaw, pitch, y) => {
  const g = globalThis.__chailou.game
  g.player.teleport(x, z, y ?? undefined)
  g.player.yaw = yaw
  g.player.pitch = pitch
}, x, z, yaw, pitch, y ?? null)
const lookAt = (x, z, tx, tz, pitch = 4, y) => place(x, z, Math.atan2(tx - x, tz - z) * 180 / Math.PI, pitch, y)
const setQuality = q => cb('onSetting', 'quality', q)
async function enter(id) {
  await ev(() => { globalThis.__chailou.state.unlockAll = true })
  await ev(() => { const c = globalThis.__chailou; c.game.popups.closeAll && c.game.popups.closeAll() })
  if (await ev(() => globalThis.__chailou.contract.working())) {
    await ev(() => { const c = globalThis.__chailou; c.game.popups.closeAll(); c.settle() })
    await sleep(1200)
    await cb('onResultHome').catch(() => {})
    await sleep(800)
  }
  await cb('onHomeBoard'); await sleep(500)
  await cb('onBoardPick', id); await sleep(400)
  if (!(await ev(() => globalThis.__chailou.game.popups.list().includes('brief')))) await cb('onBoardPick', id)
  await page.waitForFunction(() => globalThis.__chailou.game.popups.list().includes('brief'), { timeout: 60000 })
  await sleep(600)
  await cb('onBriefBegin')
  await page.waitForFunction(want => {
    const c = globalThis.__chailou
    return c.contract.def && c.contract.def.id === want && c.contract.working() && c.game.popups.list().length === 0
  }, { timeout: 90000 }, id)
  await sleep(1500)
}

await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
await page.waitForFunction(() => !!globalThis.__chailou?.ready, { timeout: 120000 })
await sleep(1500)
await cb('onHomeTutorialAnswer', false).catch(() => {})
await setQuality(quality)
await sleep(300)

// ---------------------------------------------------------------- 1. 第 1 单开工，原地不动
await enter('shack')
const start = await ev(() => { const p = globalThis.__chailou.game.player; return { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch } })
await sleep(800)
await shot('01_street_start', `（出生点 ${start.x.toFixed(1)}, ${start.z.toFixed(1)} 朝 ${start.yaw.toFixed(0)}°）`)
await place(0, -7.2, -90, -1.5)
await sleep(800)
await shot('01b_street_west', '（同原版电脑截图 03_street_west 的机位）')

// ---------------------------------------------------------------- 3. 原地转一圈
for (let k = 0; k < 8; k++) {
  await place(start.x, start.z, start.yaw + k * 45, start.pitch)
  await sleep(500)
  await shot(`03_turn_${String(k * 45).padStart(3, '0')}`)
}

// ---------------------------------------------------------------- 2. 走近砸墙
await ev(() => {
  const c = globalThis.__chailou, g = c.game, m = g.site.main
  const [x0, , z0, x1] = m.bounds()
  g.player.teleport((x0 + x1) / 2 - 1.5, z0 - 1.0, 0)
  g.player.yaw = 0; g.player.pitch = 6
})
await sleep(600)
await ev(() => globalThis.__chailou.hold(true))
await sleep(1300)
await shot('02_smash_hold', '（按住出手 1.3 秒：锤子、碎块、粉尘）')
await ev(() => globalThis.__chailou.hold(false))
await sleep(350)
await shot('02_smash_dust', '（松手 0.35 秒：粉尘飘散、碎渣落地）')

// ---------------------------------------------------------------- 5. 吸渣 + 粉碎机倒料
await ev(() => {
  const c = globalThis.__chailou, g = c.game, m = g.site.main
  const [x0, y0, z0, x1] = m.bounds()
  // 先多打出一堆碎渣
  for (let i = 0; i < 6; i++) c.damage(x0 + 1 + i * 0.6, y0 + 0.6, z0 + 0.2, 0.7)
  c.equipForce('vac_pro')
  g.player.teleport((x0 + x1) / 2 - 1.5, z0 - 2.4, 0)
  g.player.yaw = 10; g.player.pitch = 16
})
await sleep(900)
await ev(() => globalThis.__chailou.hold(true))
await sleep(1500)
await shot('05_vacuum', '（顶级吸渣机吸碎渣：旋风叠加特效）')
await ev(() => globalThis.__chailou.hold(false))
await ev(() => {
  const c = globalThis.__chailou, g = c.game
  const gp = g.grinder.pos || { x: -9, z: -4.6 }
  g.player.teleport(gp.x + 2.6, gp.z - 1.2, 0)
  g.player.yaw = Math.atan2(gp.x - (gp.x + 2.6), gp.z - (gp.z - 1.2)) * 180 / Math.PI
  g.player.pitch = 12
})
await sleep(1600)
await shot('05_grinder', '（走到粉碎机料斗旁：倒料飞块、齿辊）')

// ---------------------------------------------------------------- 4. 爆破单：第 10 单「高楼」，贴好标记的炸药起爆
if (want('04')) {
  await enter('tower')
  const info = await ev(() => {
    const c = globalThis.__chailou, g = c.game
    c.equipForce('dynamite')
    c.state.coins = 9999999
    const n = c.placeMarkedCharges()
    const [x0, , z0, x1, y1, z1] = g.site.main.bounds()
    return { n, x0, z0, x1, z1, y1 }
  })
  const cx = (info.x0 + info.x1) / 2
  console.log('楼', JSON.stringify(info))
  // 楼正前方 10 米、偏右 2 米，抬头看（原版截图 docs/screenshots/27_tower_blast 也是站在楼前看底层）
  await lookAt(cx + 2, info.z0 - 10, cx, info.z0, -16)
  await sleep(800)
  await shot('04_blast_before', `（${info.n} 包炸药，楼高 ${info.y1.toFixed(0)} 米）`)
  await ev(() => globalThis.__chailou.detonate())
  // 引信：等到真的炸（Blast 起爆倒计时走完：fuse 回到 -1）
  const armed = await ev(() => globalThis.__chailou.game.blast.armed())
  if (!armed) console.log('没点着火（炸药钱？）')
  await page.waitForFunction(() => globalThis.__chailou.game.blast.fuse < 0, { timeout: 15000, polling: 16 }).catch(() => {})
  const t0 = Date.now()
  for (const t of [0.2, 0.8, 2.0, 4.0]) {
    const wait = t * 1000 - (Date.now() - t0)
    if (wait > 0) await sleep(wait)
    await shot(`04_blast_${t.toFixed(1)}s`)
  }
}

// ---------------------------------------------------------------- 6. 大地块远景（#80 出生点）
await enter('lv80')
// 出生点朝整块地的中心看（所有楼的包围盒中心）
const lv = await ev(() => {
  const c = globalThis.__chailou, g = c.game, p = g.player
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9
  for (const s of c.district.slots()) { x0 = Math.min(x0, s.x0); z0 = Math.min(z0, s.z0); x1 = Math.max(x1, s.x1); z1 = Math.max(z1, s.z1) }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  return { x: p.x, z: p.z, yaw: Math.atan2(cx - p.x, cz - p.z) * 180 / Math.PI }
})
await place(lv.x, lv.z, lv.yaw, -3)
await sleep(2500)
await shot('06_district_far', '（#80 钟楼广场出生点）')

// ---------------------------------------------------------------- 7. 夜班
await enter('lv77')
const nv = await ev(() => {
  const c = globalThis.__chailou, g = c.game, p = g.player
  const s = c.district.slots().find(s => s.def.main) || c.district.slots()[0]
  return { x: p.x, z: p.z, yaw: p.yaw, s: s ? { x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1 } : null }
})
await place(nv.x, nv.z, nv.yaw, -2)
await sleep(2500)
await shot('07_night_far', '（#77 夜班出生点）')
if (nv.s) {
  await lookAt((nv.s.x0 + nv.s.x1) / 2, nv.s.z0 - 5, (nv.s.x0 + nv.s.x1) / 2, nv.s.z1, 4)
  await sleep(2500)
  await shot('07_night_lamp', '（走到主楼前 5 米：头灯）')
}

// ---------------------------------------------------------------- 8. 同一位置换画质（中、低）
if (quality === 'high') {
  for (const q of ['mid', 'low']) {
    await setQuality(q)
    await sleep(800)
    if (nv.s) { await shot(`08_${q}_night_lamp`) }
    await place(nv.x, nv.z, nv.yaw, -2)
    await sleep(800)
    await shot(`08_${q}_night_far`)
  }
  await setQuality('high')
  await enter('lv80')
  await place(lv.x, lv.z, lv.yaw, -3)
  await sleep(2000)
  for (const q of ['mid', 'low']) {
    await setQuality(q)
    await sleep(1000)
    await shot(`08_${q}_district_far`)
  }
  await setQuality('high')
  await enter('shack')
  await place(start.x, start.z, start.yaw, start.pitch)
  await sleep(1200)
  for (const q of ['mid', 'low']) {
    await setQuality(q)
    await sleep(1000)
    await shot(`08_${q}_street_start`)
  }
  await setQuality('high')
}

// ---------------------------------------------------------------- 总览 + 和原版电脑截图拼对照
async function sheet(list, outPath) {
  const imgs = []
  for (const [name, p] of list) imgs.push([name, 'data:image/png;base64,' + (await readFile(p)).toString('base64')])
  const data = await ev(async imgs => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src })
    const cols = 4, w = 422, h = 195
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
async function compare(origPath, oursPath, outPath) {
  const enc = async p => `data:${p.endsWith('.png') ? 'image/png' : 'image/jpeg'};base64,` + (await readFile(p)).toString('base64')
  const data = await ev(async (a, b) => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src })
    const [ia, ib] = await Promise.all([load(a), load(b)])
    const top = Math.round(ia.height * 0.043)
    const h = 480, wa = Math.round((ia.width / (ia.height - top)) * h), wb = Math.round((ib.width / ib.height) * h)
    const c = document.createElement('canvas')
    c.width = wa + wb + 8; c.height = h + 24
    const g = c.getContext('2d')
    g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(ia, 0, top, ia.width, ia.height - top, 0, 24, wa, h)
    g.drawImage(ib, wa + 8, 24, wb, h)
    g.fillStyle = '#fff'; g.font = '16px sans-serif'
    g.fillText('原版电脑预览（SSAO + LUT，手机上应更亮更平）', 8, 18); g.fillText('233 H5', wa + 16, 18)
    return c.toDataURL('image/png')
  }, await enc(origPath), await enc(oursPath))
  await writeFile(outPath, Buffer.from(data.split(',')[1], 'base64'))
}
if (shots.length > 1) await sheet(shots, join(out, 'sheet.png'))
const sw = shots.find(s => s[0] === '01b_street_west')
if (sw) await compare(ORIG_STREET_WEST, sw[1], join(out, 'cmp_01b_street_west.png')).catch(e => console.log('对照图失败', e.message))
const errs = logs.filter(l => /pageerror|\[error\]/i.test(l) && !/ERR_FAILED|404/.test(l))
console.log(errs.slice(0, 15).join('\n') || '无页面报错')
console.log('截图目录', out)
await browser.close()
server.close()
