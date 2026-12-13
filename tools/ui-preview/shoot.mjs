// 界面逐屏截图：打包预览 → 起静态服务 → 用 puppeteer-core 驱动本机 Chrome，按 844×390@2 和 1280×590@1 两种尺寸
// 把每个场景截到 .cache/ui-shots/<尺寸>/<场景>.png，和原版截图（../资料/…，场景里 ref 字段）逐屏对比。
//   node tools/ui-preview/shoot.mjs [--only 场景1,场景2] [--sizes 844x390@2,1280x590@1,568x320@2] [--port 18610] [--out .cache/ui-shots] [--headful]
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { buildPreview, serve } from './build.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const port = Number(opt('port', '18610'))
const sizes = opt('sizes', '844x390@2,1280x590@1').split(',')
const only = opt('only', '')
const out = resolve(root, opt('out', '.cache/ui-shots'))

await buildPreview()
const server = serve(port)
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: args.includes('--headful') ? false : 'new',
  args: ['--font-render-hinting=none'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

// 场景表
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 })
await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'load' })
await page.waitForFunction(() => globalThis.__ready === true)
let scenes = await page.evaluate(() => globalThis.__scenes)
if (only) scenes = scenes.filter(s => only.split(',').includes(s))

const index = []
for (const size of sizes) {
  const [, w, h, dpr] = /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(size)
  const dir = join(out, `${w}x${h}`)
  await mkdir(dir, { recursive: true })
  await page.setViewport({ width: +w, height: +h, deviceScaleFactor: +(dpr || 1), isMobile: true, hasTouch: true, isLandscape: true })
  for (const s of scenes) {
    await page.goto(`http://localhost:${port}/index.html?s=${s}&freeze=1`, { waitUntil: 'load' })
    await page.waitForFunction(() => globalThis.__ready === true, { timeout: 10000 })
    const file = join(dir, `${s}.png`)
    await page.screenshot({ path: file })
    index.push(file)
  }
  console.log(`${size}：${scenes.length} 张 → ${dir}`)
}
await writeFile(join(out, 'index.txt'), index.join('\n') + '\n')
if (errors.length) console.log('页面报错：\n' + [...new Set(errors)].slice(0, 20).join('\n'))
else console.log('无报错')
await browser.close()
server.close()
