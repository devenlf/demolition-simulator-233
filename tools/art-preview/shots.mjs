// 程序模型预览截图：esbuild 打包 tools/art-preview/entry.ts（IIFE）到 .cache/art-preview/，用 puppeteer-core 驱动本机 Chrome
// 打开 index.html#场景名 逐个截图到 .cache/art-shots/<场景名>.png。
//   node tools/art-preview/shots.mjs [场景名过滤…] [--headful]
// 只想看：node tools/art-preview/shots.mjs --build-only，然后浏览器打开 .cache/art-preview/index.html
import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const filters = args.filter(a => !a.startsWith('--'))
const outDir = resolve(root, '.cache/art-preview')
const shotDir = resolve(root, '.cache/art-shots')
await mkdir(outDir, { recursive: true })
await mkdir(shotDir, { recursive: true })
await build({
  entryPoints: [join(root, 'tools/art-preview/entry.ts')], bundle: true, format: 'iife', platform: 'browser',
  outfile: join(outDir, 'bundle.js'), logLevel: 'error', target: 'es2020',
})
await copyFile(join(root, 'tools/art-preview/index.html'), join(outDir, 'index.html'))
const url = pathToFileURL(join(outDir, 'index.html')).href
console.log('预览页：', url)
if (args.includes('--build-only')) process.exit(0)

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: args.includes('--headful') ? false : 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
await page.setViewport({ width: 1280, height: 752, deviceScaleFactor: 1 })
await page.goto(url + '?shot', { waitUntil: 'load' })
const scenes = (await page.evaluate(() => window.ART.scenes)).filter(s => !filters.length || filters.some(f => s.includes(f)))
for (const s of scenes) {
  await page.goto(`${url}?shot#${encodeURIComponent(s)}`, { waitUntil: 'load' })
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__ready === true, { timeout: 20000 })
  await page.screenshot({ path: join(shotDir, s + '.png') })
  console.log('截图', s)
}
await browser.close()
if (errors.length) { console.error('页面报错：\n' + errors.join('\n')); process.exit(1) }
console.log(`${scenes.length} 张 → ${shotDir}`)
