// 233DS 真 SDK 冒烟（普通浏览器 = 端外）：打开 `233 preview` 的游戏页（PREVIEW=1 sh tools/pack.sh 起的 18591），不拦 sdk.js，
// 应该：SDK 加载、init 成功（platform outside）、没有登录态 → 登录遮罩出「登录 233 账号」按钮，游戏停住；再换替身确认遮罩收起、能进首页。
//   node tools/acceptance/sdk233-real.mjs
// 结果截图：.cache/acceptance/sdk233-real/
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { fake233 } from '../browser/fake233ds.mjs'

const GAME = `http://127.0.0.1:${process.env.PREVIEW_PORT || 18591}/game/index.html`
const OUT = fileURLToPath(new URL('../../.cache/acceptance/sdk233-real/', import.meta.url))
await mkdir(OUT, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 844, height: 390, deviceScaleFactor: 2 },
})
const wait = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const ok = (c, m) => { console.log(`${c ? '通过' : '失败'}：${m}`); if (!c) failed++ }

// ---- 真 SDK（端外，没登录态）
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (/233DS/.test(m.text())) console.log('   [console] ' + m.text().slice(0, 160)) })
  await page.goto(GAME, { waitUntil: 'load' })
  const t0 = Date.now()
  let st = null
  while (Date.now() - t0 < 90000) {
    st = await page.evaluate(() => {
      const c = globalThis.__chailou
      const sdk = c && c.platform && c.platform.sdk
      const gate = document.getElementById('cl-gate')
      return {
        ready: !!(c && c.ready), state: sdk ? sdk.state : null, platform: sdk ? sdk.platform : null,
        hasSdk: typeof window['233DS'], gate: gate && gate.style.display !== 'none' ? gate.innerText.replace(/\s+/g, ' ') : null,
      }
    }).catch(() => null)
    if (st && st.ready && st.state && st.state !== 'loading') break
    await wait(500)
  }
  await wait(1500)
  await page.screenshot({ path: OUT + '1-real-outside.png' })
  console.log('   状态：' + JSON.stringify(st))
  ok(st && st.hasSdk === 'object', '线上 sdk.js 加载上了（window["233DS"]）')
  ok(st && st.platform === 'outside', 'init 成功，普通浏览器识别为端外')
  ok(st && st.state === 'need_login', '没有登录态 → need_login（不自动弹登录）')
  ok(st && st.gate && st.gate.includes('登录 233 账号'), '遮罩显示「登录 233 账号」按钮')
  ok(!errors.length, '没有页面报错' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''))
  await page.close()
}

// ---- 替身（端内，马上登录）：遮罩收起，能进首页，排行榜按钮出现
{
  const page = await browser.newPage()
  await page.setRequestInterception(true)
  page.on('request', r => { if (!fake233(r)) r.continue() })
  await page.goto(GAME, { waitUntil: 'load' })
  await page.waitForFunction(() => globalThis.__chailou && globalThis.__chailou.ready, { timeout: 90000, polling: 300 }).catch(() => {})
  await wait(1500)
  const st = await page.evaluate(() => ({
    state: globalThis.__chailou.platform.sdk.state,
    gate: (() => { const g = document.getElementById('cl-gate'); return !!g && g.style.display !== 'none' })(),
  }))
  ok(st.state === 'ready' && !st.gate, '端内登录好：ready，遮罩不出')
  await page.evaluate(() => globalThis.__chailou.glue.callbacks().onHomeRecords())
  await wait(1200)
  const lb = await page.evaluate(() => { const b = document.getElementById('records_leaderboard'); return !!b && getComputedStyle(b).display !== 'none' })
  await page.screenshot({ path: OUT + '2-records-leaderboard.png' })
  ok(lb, '成绩页标题栏有「排行榜」按钮')
  await page.evaluate(() => globalThis.__chailou.glue.callbacks().onOpenLeaderboard())
  await wait(300)
  ok(await page.evaluate(() => (window.__fake233.opened || 0) >= 1), '点「排行榜」打开平台榜单页（openLeaderboard）')
  // 玩到一半时长用完 → 遮罩盖上、游戏停；恢复 → 收起
  await page.evaluate(() => window.__fake233Status({ allowed: false, reason: 'PLAY_TIME_LIMIT' }))
  await wait(500)
  const blocked = await page.evaluate(() => { const g = document.getElementById('cl-gate'); return g && g.style.display !== 'none' ? g.innerText.replace(/\s+/g, ' ') : null })
  await page.screenshot({ path: OUT + '3-blocked.png' })
  ok(blocked && blocked.includes('暂时不能游戏'), '不可玩 → 遮罩「暂时不能游戏」')
  await page.evaluate(() => window.__fake233Status({ allowed: true }))
  await wait(500)
  ok(await page.evaluate(() => { const g = document.getElementById('cl-gate'); return !g || g.style.display === 'none' }), '恢复可玩 → 遮罩收起')
  await page.close()
}
await browser.close()
console.log(failed ? `${failed} 项失败` : '全部通过')
process.exit(failed ? 1 : 0)
