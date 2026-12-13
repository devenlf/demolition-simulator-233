// 对比拼图：每个镜头一行「原版手机 | 233 高 | 233 低 | 233 校色前（高）」，图上标镜头名和列名（puppeteer 画布画字，本机 ImageMagick 没中文字体）。
//   node tools/lookcal/sheet.mjs [--out .cache/lookcal] [--cols high,low,master]
// 读 .cache/lookcal/shots/<列>/<镜头>.png 和 资料/手机实录-原版/adb/<镜头>.png，输出 <out>/cmp_<镜头>.png 和总表 <out>/cmp_all.png。
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { PHONE_DIR } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const out = resolve(root, opt('out', '.cache/lookcal'))
const shots = resolve(root, '.cache/lookcal/shots')
const COLS = (opt('cols', 'high,low,master')).split(',')
const COL_NAME = { high: '233 高（校色后）', mid: '233 中（校色后）', low: '233 低（校色后）', master: '233 高（校色前，master 7c21788）' }

/** 镜头：[标题, 手机文件, 233 文件（没给 = 同名）] */
const ROWS = [
  ['01 第 1 单出生点（天、雾、马路、人行道、墙、拆除区光墙）', '01_street_idle_1'],
  ['03 原地转 90°（受光马路、车影、羊角锤镀铬面反光）', '03_turn360_090度'],
  ['03 原地转 180°（背光面、锤头）', '03_turn360_180度'],
  ['03 原地转 270°（出租车、锤头背光）', '03_turn360_270度'],
  ['05 粉碎机近景', '05_grinder_3_粉碎机近景'],
  ['07 粉碎机旁人行道（树、长椅、投影）', '07_street_shadow_粉碎机旁街景树影长椅'],
  ['02 砸墙粉尘（手机 02_3 / 233 连打第 1 张，时机对不上）', '02_street_hit_3_砸中碎块粉尘', '02_street_hit_burst_01'],
  ['11 起爆火球（手机训练场砖墙 5 包 12 米 / 233 小平房红墙 5 包 12 米）', '11_blast_frame_006', '11_blast_burst_01'],
  ['11 起爆烟团（手机 0.3–0.5 秒后 / 233 0.3 秒后）', '11_blast_frame_008', '11_blast_burst_02'],
]

await mkdir(out, { recursive: true })
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' })
const page = await browser.newPage()
const enc = async p => (existsSync(p) ? 'data:image/png;base64,' + (await readFile(p)).toString('base64') : null)
const W = 800, H = 360, HEAD = 34, GAP = 6
const rowsData = []
for (const [title, phone, ours] of ROWS) {
  const imgs = [await enc(join(PHONE_DIR, phone + '.png'))]
  for (const c of COLS) imgs.push(await enc(join(shots, c, (ours || phone) + '.png')))
  if (!imgs[0] || imgs.slice(1).every(x => !x)) continue
  rowsData.push({ title, name: ours || phone, imgs })
}
const labels = ['原版手机（一加 8T，画质高）', ...COLS.map(c => COL_NAME[c] || c)]
const draw = async (rows, file) => {
  const data = await page.evaluate(async (rows, labels, W, H, HEAD, GAP) => {
    const load = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.src = src })
    const c = document.createElement('canvas')
    c.width = labels.length * (W + GAP) - GAP
    c.height = rows.length * (H + HEAD + GAP) + 26
    const g = c.getContext('2d')
    g.fillStyle = '#1e1e1e'; g.fillRect(0, 0, c.width, c.height)
    g.font = 'bold 17px "PingFang SC", sans-serif'; g.fillStyle = '#fff'
    labels.forEach((l, i) => g.fillText(l, i * (W + GAP) + 6, 19))
    for (let r = 0; r < rows.length; r++) {
      const y = 26 + r * (H + HEAD + GAP)
      g.font = '16px "PingFang SC", sans-serif'; g.fillStyle = '#ffd36b'
      g.fillText(rows[r].title, 6, y + 22)
      for (let k = 0; k < rows[r].imgs.length; k++) {
        const im = await load(rows[r].imgs[k])
        if (im) g.drawImage(im, k * (W + GAP), y + HEAD, W, H)
        else { g.fillStyle = '#444'; g.fillRect(k * (W + GAP), y + HEAD, W, H) }
      }
    }
    return c.toDataURL('image/png')
  }, rows, labels, W, H, HEAD, GAP)
  await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
  console.log('拼图', file)
}
for (const r of rowsData) await draw([r], join(out, `cmp_${r.name}.png`))
await draw(rowsData, join(out, 'cmp_all.png'))
await browser.close()
