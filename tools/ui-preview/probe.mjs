// 调试：打开某个预览场景，在页面里执行一段 JS，打印结果（查布局 / 样式用）。
//   node tools/ui-preview/probe.mjs <场景> '<函数体，return 结果>' [--size 844x390] [--nobuild]
import puppeteer from 'puppeteer-core'
import { buildPreview, serve } from './build.mjs'

const [scene = 'home_new', body = 'return document.title'] = process.argv.slice(2).filter(a => !a.startsWith('--'))
const i = process.argv.indexOf('--size')
const [w, h] = (i >= 0 ? process.argv[i + 1] : '844x390').split('x').map(Number)
if (!process.argv.includes('--nobuild')) await buildPreview()
const server = serve(18620)
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' })
const page = await browser.newPage()
page.on('pageerror', e => console.log('[pageerror]', e.message))
await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true })
await page.goto(`http://localhost:18620/index.html?s=${scene}&freeze=1`)
await page.waitForFunction(() => globalThis.__ready === true)
console.log(JSON.stringify(await page.evaluate(new Function(body)), null, 1))
await browser.close()
server.close()
