// 对着手机真机校色的截图（构建产物 build/web-mobile，真实主循环）：镜头和 资料/手机实录-原版/adb/ 的 PNG 一一对应，
// 画面和手机一样 2400×1080（20:9，CSS 800×360@3；游戏 DPR 封顶 1.5，3D 画在 1200×540 再放大，HUD 是满分辨率）。
// 对色：tools/lookcal/compare.mjs（逐区域取色、出对照表），拼图：tools/lookcal/sheet.mjs。
//   node tools/browser/lookcal-shots.mjs [--quality high|mid|low] [--only 01,03,…] [--port 18560] [--out .cache/lookcal/shots] [--tag 目录名]
//        [--dir build/web-mobile]（换一份构建，比如校色前的 master 构建做基线）
//        [--look '{"exposure":0.9}']（临时覆盖白天的 look.ts 参数，不用重新构建就能试；envLobe / lamp 这种嵌套的可以只给一部分）
//        [--post '{"enabled":false}']（临时改泛光 pass 的字段：enabled / threshold / weight）
//        [--turnpos / --turnyaw / --grinderpos / --shadowpos / --hitpos '{…}']（调机位）
// 输出 <out>/<tag 或画质>/<和手机同名>.png（例如 01_street_idle_1.png）；02 是连打截图 02_street_hit_burst_NN，11（起爆）只在 --only 11 时跑。
// 截图前清掉屏幕中间的局内提示；03 起收起合同条（手机上是「继续自由拆」，不显示合同条）。
//
// 机位（原版坐标：x 右、z 前，yaw 0 = +z、90 = +x，pitch 正 = 低头；竖直视角 72°，原版 main.lua cam.fov = 72 / 233 同）：
//   01 / 06：第 1 单开工的出生点 Street.PLAYER_START (0, -7.2)、yaw 0、pitch 4（原版 main.lua 第 3530 行，233 同），和手机逐像素对得上。
//   03：手机是自由拆模式下站在马路上原地右转：按 225° / 270° 出租车（-3.2, -9.6）贴脸、90° 面包车（5.6, -9.6）居中推出在 (-0.6, -9.6)；
//       手机是手指划的「约 45°」，每张差几度。
//   02：小平房正面门和右窗之间的红墙前 0.45 米（墙面 z = 2.5），面朝墙按住砸，连拍（粉尘时刻对不上帧，只比粉尘团盖在红墙上的颜色）。
//   05：粉碎机近景（大致对上）；07：按长椅 / 垃圾桶 / 树 / 蓝车四个物件在画面里的方位反解出 (-9.4, -6.8)、yaw 215.5、略抬头。
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from './fake233ds.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const port = Number(opt('port', '18560'))
const dir = resolve(root, opt('dir', 'build/web-mobile'))
const quality = opt('quality', 'high')
const only = (opt('only', '') || '').split(',').filter(Boolean)
const outRoot = resolve(root, opt('out', '.cache/lookcal/shots'))
const out = join(outRoot, opt('tag', quality))
const lookOverride = JSON.parse(opt('look', 'null') || 'null')
const postOverride = JSON.parse(opt('post', 'null') || 'null')
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2' }

/** 03 原地转一圈的机位（见文件头） */
const TURN_POS = { x: -0.6, z: -9.6, pitch: 7, ...JSON.parse(opt('turnpos', 'null') || 'null') }
/** 每张的朝向（手机是手指划的「约 45°」，逐张对着画面推） */
const TURN_YAW = JSON.parse(opt('turnyaw', 'null') || 'null') || [0, 45, 90, 135, 180, 225, 270, 315]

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
await page.setViewport({ width: 800, height: 360, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true })
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`))
await page.setRequestInterception(true)
page.on('request', r => (fake233(r) ? undefined : /233xyx|233leyuan|baidu|mgsapi/.test(r.url()) ? r.abort() : r.continue()))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ev = (fn, ...a) => page.evaluate(fn, ...a)
const cb = (name, ...a) => ev((n, a) => globalThis.__chailou.glue.callbacks()[n](...a), name, a)
const want = name => !only.length || only.some(o => name.startsWith(o))

async function shot(name, note = '', clearToasts = true) {
  const file = join(out, name + '.png')
  // 局内提示（「楼里藏着宝箱！」之类）会盖在画面中间：截图前清掉（手机截图时机不同，有没有提示对不上）
  if (clearToasts) {
    await ev(() => { const h = globalThis.__chailou.game.hud; h.toastSeq++; h.toast = { seq: h.toastSeq, text: ' ', color: 'white', dur: 0.01 } })
    await sleep(200)
  }
  await page.screenshot({ path: file })
  const st = await ev(() => {
    const w = globalThis.__chailou.world, s = w.stats()
    return `画质 ${w.quality} · 绘制 ${s.drawCalls} · 三角形 ${s.tris}`
  }).catch(() => '')
  console.log('截图', name.padEnd(30), '|', st, note)
}
const place = (x, z, yaw, pitch = 6) => ev((x, z, yaw, pitch) => {
  const g = globalThis.__chailou.game
  g.player.teleport(x, z)
  g.player.yaw = yaw
  g.player.pitch = pitch
}, x, z, yaw, pitch)
const setQuality = q => cb('onSetting', 'quality', q)
/** 白天参数临时覆盖（--look）：在 LOOK_DAY 的当前值上改，立刻生效 */
async function applyOverrides() {
  if (lookOverride) {
    await ev(o => {
      const w = globalThis.__chailou.world
      const l = JSON.parse(JSON.stringify(w.look))
      for (const k of Object.keys(o)) l[k] = (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? { ...l[k], ...o[k] } : o[k]
      w.applyLook(l)
    }, lookOverride)
  }
  if (postOverride) await ev(o => { const p = globalThis.__chailou.world.post.pass; Object.assign(p, o) }, postOverride)
  // --atlas-mip none|linear|nearest（port/quality 查贴图墙偏红用）：临时换城市包贴图集的 mip 过滤
  const atlasMip = opt('atlas-mip', '')
  if (atlasMip) await ev(m => {
    const cc = globalThis.cc, F = cc.Texture2D.Filter
    cc.assetManager.assets.forEach(a => { if (a instanceof cc.Texture2D && /synty_atlas/.test(a.nativeUrl || a._nativeUrl || a.name || '')) a.setMipFilter(F[m.toUpperCase()]) })
  }, atlasMip)
}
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
await applyOverrides()

await enter('shack')
// 工期别走完（截图要一阵子）
await ev(() => { globalThis.__chailou.setTimeLeft(170) })
const start = await ev(() => { const p = globalThis.__chailou.game.player; return { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch } })
console.log('出生点', JSON.stringify(start))

// ---------------------------------------------------------------- 01 / 06：出生点、出生朝向不动
if (want('01') || want('06')) {
  await place(start.x, start.z, start.yaw, start.pitch)
  await sleep(1200)
  if (want('01')) await shot('01_street_idle_1')
  if (want('06') && quality === 'high') {
    for (const [q, n] of [['high', '06_quality_cmp_1_高_默认'], ['mid', '06_quality_cmp_2_中'], ['low', '06_quality_cmp_3_低']]) {
      await setQuality(q); await sleep(1200); await applyOverrides()
      await place(start.x, start.z, start.yaw, start.pitch); await sleep(400)
      await shot(n)
    }
    await setQuality(quality); await sleep(800); await applyOverrides()
  }
}

// 手机上 03 以后都是「继续自由拆」（合同条不显示）：233 把合同条收起来，少挡一块画面
await cb('onContractMini', true).catch(() => {})
await sleep(200)

// ---------------------------------------------------------------- 03：原地转一圈
// --refl（新构建才有 world.fxDebug）：同一帧冻结后再截一张反射方向 <名>_refl.png（tools/lookcal/envfit.mjs 按原版环境图推算锤头颜色）
const refl = args.includes('--refl') && await ev(() => typeof globalThis.__chailou.world.fxDebug === 'function')
if (want('03')) {
  const names = ['000度', '045度', '090度', '135度', '180度', '225度', '270度', '315度']
  for (let k = 0; k < 8; k++) {
    await place(TURN_POS.x, TURN_POS.z, TURN_YAW[k], TURN_POS.pitch)
    await sleep(700)
    if (refl) await ev(() => { globalThis.__chailou.game.frozen = true })
    await shot('03_turn360_' + names[k])
    if (refl) {
      await ev(() => globalThis.__chailou.world.fxDebug('refl'))
      await sleep(400)
      await page.screenshot({ path: join(out, '03_turn360_' + names[k] + '_refl.png') })
      await ev(() => { const c = globalThis.__chailou; c.world.fxDebug('off'); c.game.frozen = false })
      await sleep(300)
    }
  }
}

// ---------------------------------------------------------------- 07：粉碎机旁人行道（树影、长椅）
const SHADOW_POS = { x: -9.4, z: -6.8, yaw: 215.5, pitch: -4, ...JSON.parse(opt('shadowpos', 'null') || 'null') }
if (want('07')) {
  await place(SHADOW_POS.x, SHADOW_POS.z, SHADOW_POS.yaw, SHADOW_POS.pitch)
  await sleep(900)
  await shot('07_street_shadow_粉碎机旁街景树影长椅')
}

// ---------------------------------------------------------------- 05：粉碎机近景
const GRINDER_POS = { x: -5.4, z: -6.0, yaw: 300, pitch: 2, ...JSON.parse(opt('grinderpos', 'null') || 'null') }
if (want('05')) {
  await place(GRINDER_POS.x, GRINDER_POS.z, GRINDER_POS.yaw, GRINDER_POS.pitch)
  await sleep(1200)
  await shot('05_grinder_3_粉碎机近景')
}

// ---------------------------------------------------------------- 02：红墙前砸墙（门和右窗之间）
const HIT_POS = { dx: 0.6, dz: 0.45, pitch: -2, ...JSON.parse(opt('hitpos', 'null') || 'null') }
if (want('02')) {
  const b = await ev(() => { const m = globalThis.__chailou.game.site.main; return m.bounds() })
  const [x0, , z0, x1] = b
  console.log('小平房包围盒', JSON.stringify(b.map(v => +v.toFixed(2))))
  await place((x0 + x1) / 2 + HIT_POS.dx, z0 - HIT_POS.dz, 0, HIT_POS.pitch)
  await sleep(800)
  console.log('站位 / 准星', JSON.stringify(await ev(() => {
    const g = globalThis.__chailou.game, p = g.player, r = g.aimRay(3)
    return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), yaw: p.yaw, pitch: p.pitch, hit: !!r.wall, t: +r.t.toFixed(2), y: +r.y.toFixed(2) }
  })))
  await shot('02_street_hit_0_站位')
  await ev(() => globalThis.__chailou.hold(true))
  // 连打：每 150 毫秒一张（羊角锤 ~0.45 秒一下），粉尘颜色由 compare.mjs 拿「和站位那张不一样的像素」取
  const t0 = Date.now()
  for (let k = 0; k < 12; k++) {
    const w = 400 + k * 150 - (Date.now() - t0)
    if (w > 0) await sleep(w)
    await shot('02_street_hit_burst_' + String(k).padStart(2, '0'), '', false)
  }
  await ev(() => globalThis.__chailou.hold(false))
}

// ---------------------------------------------------------------- 11：起爆（手机：新手训练场红砖练习墙贴 5 包、站在马路上约 12 米、光墙关）。
// 233 在第 1 单小平房的红墙上贴 5 包（门和窗之间，用准星打到的墙面位置），站在马路上 12 米外，同样关光墙。
// 只拿火球 / 烟团本身的颜色、亮度和有没有光晕对（训练场的墙是孤立的小构筑物，233 这里后面是房子）。只有 --only 11 时跑。
if (only.includes('11')) {
  await cb('onSetting', 'lightWall', false).catch(() => {})
  // 小平房正面墙面在 z = 2.5（站在 (0.6, 1.05) 朝北准星 1.45 米打到），门两边各贴几包，离地 1–1.4 米
  const hits = [[-1.7, 1.1], [-1.2, 1.3], [1.2, 1.3], [1.7, 1.1], [2.2, 1.2]].map(([x, y]) => ({ x, y, z: 2.48, nx: 0, nz: -1 }))
  const n = await ev(hs => {
    const c = globalThis.__chailou, g = c.game
    c.equipForce('dynamite')
    c.state.coins = 9999999
    for (const h of hs) g.blast.place({ x: h.x, y: h.y, z: h.z }, { x: h.nx, y: 0, z: h.nz }, 99)
    return g.blast.count()
  }, hits)
  const wz = 2.5
  await place(0.3, wz - 12, 0, 2)
  await sleep(900)
  await shot('11_blast_frame_004', `（贴了 ${n} 包，墙在 z ${wz.toFixed(2)}）`)
  await ev(() => globalThis.__chailou.detonate())
  await page.waitForFunction(() => globalThis.__chailou.game.blast.fuse < 0, { timeout: 15000, polling: 16 }).catch(() => {})
  const t0 = Date.now()
  for (let k = 0; k < 10; k++) {
    const w = k * 60 - (Date.now() - t0)
    if (w > 0) await sleep(w)
    await shot('11_blast_burst_' + String(k).padStart(2, '0'), `（起爆后 ${((Date.now() - t0) / 1000).toFixed(2)} 秒）`, false)
  }
  await cb('onSetting', 'lightWall', true).catch(() => {})
}

const errs = logs.filter(l => /pageerror|\[error\]/i.test(l) && !/ERR_FAILED|404/.test(l))
console.log(errs.slice(0, 15).join('\n') || '无页面报错')
console.log('截图目录', out)
await browser.close()
server.close()
