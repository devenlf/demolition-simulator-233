// 验收 C4 安全区 / D4 统计 / D5 外网请求（照农场 tools/acceptance/preview233.mjs）：用本机 Chrome（无头）打开 `233 preview` 的预览页，
// 逐个参考机型：重载 → 等首页 → 233「检查当前屏幕」→ 第 1 单合同书 → 盖章开工 → 局内 → 开暂停，每步检查一次；读 window.__233PreviewReport
// （横向溢出、进安全区的控件 / 文字）。只换 233DS 的 sdk.js（替身，tools/browser/fake233ds.mjs），其余外网请求不拦：233 激励视频 SDK 走真 CDN（普通浏览器里 isAdSupport 不支持 = 顺带验证
// 「不支持时入口全隐藏」），有百度站点 ID 时记 hm.js / hm.gif，另外数 TapTap 域名请求（应为 0）。
//   PREVIEW=1 sh tools/pack.sh           # 先起预览（18591）
//   node tools/acceptance/preview233.mjs [机型 id …]   # 默认全部 10 个参考机型
// 结果：.cache/acceptance/preview233/summary.json + 每机型截图。
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from '../browser/fake233ds.mjs'

const URL0 = `http://127.0.0.1:${process.env.PREVIEW_PORT || 18591}/?orientation=landscape`
const OUT = fileURLToPath(new URL('../../.cache/acceptance/preview233/', import.meta.url))
const ALL = ['redmi-note-13', 'xiaomi-14', 'vivo-x100-pro', 'oppo-reno11', 'redmi-9a', 'vivo-y17s', 'oppo-a17', 'iphone-14-pro', 'iphone-14-pro-max', 'compact']
const profiles = process.argv.slice(2).length ? process.argv.slice(2) : ALL
await mkdir(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--window-size=1500,1100'],
  defaultViewport: { width: 1500, height: 1000 },
})
const wait = ms => new Promise(r => setTimeout(r, ms))
const summary = []

for (const prof of profiles) {
  const page = await browser.newPage()
  const hm = [], sdk = [], tap = [], errors = []
  // 233DS 换成替身（端内、马上登录、可玩），不然普通浏览器里是端外没登录、游戏被登录遮罩挡住；其余请求照常走网络
  await page.setRequestInterception(true)
  page.on('request', r => { if (!fake233(r)) r.continue() })
  page.on('request', r => {
    const u = r.url()
    if (u.includes('hm.baidu.com')) {
      const q = new URL(u).searchParams
      hm.push(u.includes('hm.gif') ? `hm.gif ${q.get('ep') ? 'ep=' + q.get('ep') : 'pv'}` : 'hm.js ' + u.split('?')[1])
    }
    if (/233xyx|233leyuan|metaapp/.test(u)) sdk.push(u.split('?')[0])
    if (/tap(tap|api|apis|img|db)|taptap/i.test(new URL(u).hostname)) tap.push(u)
  })
  page.on('requestfailed', r => { if (/baidu|233/.test(r.url())) errors.push(`[failed] ${r.url()} ${r.failure()?.errorText}`) })
  page.on('console', m => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 200)}`) })
  page.on('pageerror', e => errors.push(`[pageerror] ${e.message}`))

  await page.goto(URL0, { waitUntil: 'load' })
  await page.select('#profile', prof)
  await wait(500)
  const t0 = Date.now()
  await page.click('#reload')
  const frameOf = () => page.frames().find(f => f.url().includes('/game/'))
  let ready = false
  while (Date.now() - t0 < 90000) {
    const f = frameOf()
    ready = !!f && await f.evaluate(() => !!(globalThis.__chailou && globalThis.__chailou.ready)).catch(() => false)
    if (ready) break
    await wait(300)
  }
  const bootMs = Date.now() - t0
  const f = frameOf()
  const view = await page.$eval('#game', el => ({ w: el.clientWidth, h: el.clientHeight }))
  const shots = {}
  /** 233 页面的「检查当前屏幕」：横向溢出、进安全区的控件 / 文字 */
  const check = async name => {
    await page.click('#check')
    await wait(800)
    const r = await page.evaluate(() => {
      const r = window.__233PreviewReport
      if (!r) return null
      const pick = x => (x && (x.text || x.label || x.selector || x.name || JSON.stringify(x))).toString().slice(0, 60)
      return { overflow: !!r.horizontalOverflow, controls: (r.unsafeControls || []).map(pick), texts: (r.unsafeTexts || []).map(pick), notes: r.notes || [] }
    })
    await page.screenshot({ path: `${OUT}${prof}-${name}.png` })
    shots[name] = r
  }
  if (ready) {
    await wait(2500)
    await check('1-home')
    const ads = await f.evaluate(() => ({ hasAds: globalThis.__chailou.platform.hasAds(), sdk: typeof window.MetaH5Ad }))
    // 首页「开始拆楼」→ 合同书（先在合同书上检查一次）→ 盖章开工 → 局内
    await f.evaluate(() => globalThis.__chailou.glue.callbacks().onHomeMain('start', 'shack'))
    await f.waitForFunction(() => { const c = globalThis.__chailou; return c.contract.working() || c.game.popups.list().includes('brief') }, { timeout: 60000, polling: 300 }).catch(() => {})
    await wait(1500)
    if (await f.evaluate(() => globalThis.__chailou.game.popups.list().includes('brief'))) {
      await check('2-brief')
      await f.evaluate(() => globalThis.__chailou.glue.callbacks().onBriefBegin())
    }
    await f.waitForFunction(() => { const c = globalThis.__chailou; return c.contract.working() && c.game.popups.list().length === 0 }, { timeout: 60000, polling: 300 }).catch(() => {})
    await wait(2500)
    await check('3-play')
    await f.evaluate(() => globalThis.__chailou.glue.callbacks().onPause())
    await wait(900)
    await check('4-pause')
    shots.ads = ads
  }
  summary.push({ prof, viewport: `${view.w}x${view.h}`, ready, bootMs, shots, hm: Array.from(new Set(hm)), sdk: Array.from(new Set(sdk)), taptap: tap, errors: errors.slice(0, 10) })
  await page.close()
}
await writeFile(`${OUT}summary.json`, JSON.stringify(summary, null, 2))
for (const s of summary) {
  const sh = s.shots
  const fmt = k => (sh[k] ? `溢出${sh[k].overflow ? '有' : '无'} 控件${sh[k].controls.length} 文字${sh[k].texts.length}` : '没测')
  console.log(`== ${s.prof} ${s.viewport} 进首页=${s.ready} ${s.bootMs}ms · 首页[${fmt('1-home')}] 合同书[${fmt('2-brief')}] 局内[${fmt('3-play')}] 暂停[${fmt('4-pause')}] · 激励视频 ${sh.ads ? (sh.ads.hasAds ? '可用' : '不可用（SDK ' + sh.ads.sdk + '）') : '?'}`)
  for (const k of ['1-home', '2-brief', '3-play', '4-pause']) if (sh[k] && (sh[k].controls.length || sh[k].texts.length)) console.log(`   ${k}：控件 ${sh[k].controls.join(' | ')}；文字 ${sh[k].texts.join(' | ')}`)
  console.log(`   百度：${s.hm.join(' | ') || '无请求'} · 233：${s.sdk.join(' | ') || '无'} · TapTap 请求 ${s.taptap.length} 个`)
  if (s.errors.length) console.log('   报错：' + s.errors.join('\n         '))
}
await browser.close()
