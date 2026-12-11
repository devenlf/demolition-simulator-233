// 取截图上几块区域的平均颜色（对照原版截图调光照用）：用本机 Chrome 解码图片（png / jpg 都行），按区域求平均。
//   node tools/render-preview/pixels.mjs <图片> x,y[,w,h] [x,y[,w,h] ...]      坐标是图片像素，w/h 默认 6
//   node tools/render-preview/pixels.mjs <图片> --grid 8x5                     整张图按格子打印平均色
// 输出每块的 sRGB（0–255）和 0–1 小数。
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import puppeteer from 'puppeteer-core'

const [file, ...rest] = process.argv.slice(2)
if (!file) { console.log('用法：pixels.mjs <图片> x,y[,w,h] ...'); process.exit(1) }
const mime = extname(file).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg'
const url = `data:${mime};base64,` + (await readFile(file)).toString('base64')
const gi = rest.indexOf('--grid')
const grid = gi >= 0 ? rest[gi + 1].split('x').map(Number) : null
const boxes = rest.filter((a, i) => /^\d/.test(a) && !(gi >= 0 && i === gi + 1) && rest[i - 1] !== '--mark').map(s => {
  const [x, y, w = 6, h = 6] = s.split(',').map(Number)
  return { x, y, w, h }
})

const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' })
const page = await browser.newPage()
const out = await page.evaluate(async (url, boxes, grid) => {
  const img = new Image()
  img.src = url
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0)
  const avg = (x, y, w, h) => {
    const d = g.getImageData(x, y, w, h).data
    let r = 0, gg = 0, b = 0
    const n = d.length / 4
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2] }
    return [r / n, gg / n, b / n]
  }
  const res = { size: [img.width, img.height], boxes: [] }
  if (grid) {
    const [gx, gy] = grid
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const w = Math.floor(img.width / gx), h = Math.floor(img.height / gy)
      res.boxes.push({ x: i * w, y: j * h, w, h, c: avg(i * w, j * h, w, h) })
    }
  }
  for (const b of boxes) res.boxes.push({ ...b, c: avg(b.x, b.y, b.w, b.h) })
  // 标出采样框（红框）另存一张，方便核对位置
  g.strokeStyle = '#f00'; g.lineWidth = 2; g.font = '14px sans-serif'; g.fillStyle = '#f00'
  boxes.forEach((b, i) => { g.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); g.fillText(String(i + 1), b.x + b.w + 4, b.y + 12) })
  res.marked = c.toDataURL('image/png')
  return res
}, url, boxes, grid)
const mi = rest.indexOf('--mark')
if (mi >= 0) {
  const { writeFile } = await import('node:fs/promises')
  await writeFile(rest[mi + 1], Buffer.from(out.marked.split(',')[1], 'base64'))
}
console.log(`${file}  ${out.size[0]}x${out.size[1]}`)
for (const b of out.boxes) {
  const c = b.c.map(v => Math.round(v))
  console.log(`(${b.x},${b.y} ${b.w}x${b.h})  rgb ${c.join(',').padEnd(12)}  ${b.c.map(v => (v / 255).toFixed(3)).join(' ')}`)
}
await browser.close()
