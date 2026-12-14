// 对比拼图：每个镜头一行「原版手机 | 233 高 | 233 低 | 233 校色前（高）」，图上标镜头名和列名（puppeteer 画布画字，本机 ImageMagick 没中文字体）。
//   node tools/lookcal/sheet.mjs [--out .cache/lookcal] [--cols high,low,master]
// 读 .cache/lookcal/shots/<列>/<镜头>.png 和 资料/手机实录-原版/adb/<镜头>.png，输出 <out>/cmp_<镜头>.png 和总表 <out>/cmp_all.png。
//   node tools/lookcal/sheet.mjs --set fxcolor [--out .cache/fxcolor] [--cols after-high,after-low,before-high]
// 巨锤 / 爬塔特效那一套（port/fxcolor）：巨锤镜头读 .cache/fxcolor/shots/<列>/，街景镜头读 .cache/fxcolor/lookcal/<列>/，
// 砸中冲击环的手机参照是录像帧（.cache/fxcolor/ref/，tools/browser/fxcolor-shots.mjs 文件头写了怎么抽）。
//   node tools/lookcal/sheet.mjs --set glowbloom [--out .cache/glowbloom] [--cols high,mid,low,before]
// 发光件光晕（port/glowbloom）：读 .cache/glowbloom/shots/<列>/（tools/browser/glowbloom-shots.mjs），每行「原版手机 | 233 高 | 233 中 | 233 低 | 改前（master 高）」（超武没有手机实录，第一列空），
// 另出一张放大的局部（巨锤头右半边 / 超武）cmpzoom_<镜头>.png。
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { PHONE_DIR } from './compare.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d }
const FX = opt('set', '') === 'fxcolor'
const GB = opt('set', '') === 'glowbloom'
const out = resolve(root, opt('out', FX ? '.cache/fxcolor' : GB ? '.cache/glowbloom' : '.cache/lookcal'))
const shots = resolve(root, '.cache/lookcal/shots')
const COLS = (opt('cols', FX ? 'after-high,after-low,before-high' : GB ? 'high,mid,low,before' : 'high,low,master')).split(',')
const COL_NAME = {
  high: '233 高（校色后）', mid: '233 中（校色后）', low: '233 低（校色后）', master: '233 高（校色前，master 7c21788）',
  'after-high': '233 高（port/fxcolor）', 'after-low': '233 低（port/fxcolor）', 'before-high': '233 高（改前，master 570b58a）', 'before-low': '233 低（改前）',
  ...(GB ? { high: '233 高（port/glowbloom，光晕开）', mid: '233 中（光晕开）', low: '233 低（不开光晕）', before: '233 高（改前：master，没有光晕）', metal: '233 高（金属高光也进光晕，默认关）' } : {}),
}
/**
 * glowbloom：[标题, 手机文件（null = 没有手机实录）, 233 文件, 局部放大的框（2400×1080：x, y, 宽, 高）]（233 读 .cache/glowbloom/shots/<列>/）。
 * 改前列缺图（改前构建没有的武器，如 M4b 核爆弹）时用高画质同一帧停掉光晕的 <名>_noglow.png 顶上（渲染和改前一样）。
 */
const HEAD_CROP = [1640, 150, 700, 420], WEAPON_CROP = [1500, 480, 900, 540]
const GB_ROWS = [
  ['08 巨锤待机（出生点开局，pulse ≈ 1.10 冻结；手机呼吸相位不知道）', '08_tower_1_开局手持破城巨锤', '08_tower_1', HEAD_CROP],
  ['08 仰视天空与巨锤金属（手机朝向不知道，233 yaw +30 / pitch -55；手机右端白板和金色竖条旁亮边是金属反射，不是发光件）', '08_tower_9_仰视天空与巨锤金属', '08_tower_9', HEAD_CROP],
  ['蓄满 glow ×4.2 放在仰视姿态（蓄力时锤头在画面外；手机列是仰视那张）', '08_tower_9_仰视天空与巨锤金属', 'glow42', HEAD_CROP],
  ['蓄满（手机 08_tower_4 蓄力中 / 233 蓄满 ×4.2；锤头不在画面里，光晕整段跳过）', '08_tower_4_蓄力中', 'charge_full', null],
  ['超武 链锤 Lv30 待机（第 21 层；原版手机没有超武实录，第一列空）', null, 'arsenal_chain_hammer', WEAPON_CROP],
  ['超武 链锤 Lv30 按住打（满屏特效；特效是叠加 / 半透明，不进光晕）', null, 'arsenal_chain_hammer_fire', WEAPON_CROP],
  ['超武 核爆弹（M4b 新武器，glow 槽自动进光晕；改前列 = 同一帧停掉光晕）', null, 'arsenal_nuke', WEAPON_CROP],
]
/** fxcolor：[标题, 手机文件（绝对路径或手机目录下的名字）, 233 文件, 233 目录（tower = .cache/fxcolor/shots、street = .cache/fxcolor/lookcal）] */
const FX_ROWS = [
  ['08 巨锤待机（暗钢 / 金 / 发光菱形；出生点开局）', '08_tower_1_开局手持破城巨锤', '08_tower_1', 'tower'],
  ['08 仰视天空与巨锤金属（手机朝向不知道，233 yaw 0 / pitch -55）', '08_tower_9_仰视天空与巨锤金属', '08_tower_9', 'tower'],
  ['蓄满（手机 08_tower_4 蓄力中 / 233 蓄满 ×4.2）', '08_tower_4_蓄力中', 'charge_full', 'tower'],
  ['蓄满 glow ×4.2 放在待机姿态（泛光关，233 各列；手机列是仰视那张：右端发光处有一圈淡淡的外溢）', '08_tower_9_仰视天空与巨锤金属', 'glow42', 'tower'],
  ['蓄满砸中冲击环（手机：蓄力两锤录像 2.27 秒那一帧；233：砸中后 90 毫秒冻结）', join(root, '.cache/fxcolor/ref/08_tower_charged_hit_video.png'), 'charged_hit', 'tower'],
  ['轻点砸中（手机 08_tower_2 / 233 砸中后 90 毫秒）', '08_tower_2_轻点一锤', 'tap_hit', 'tower'],
  ['11 起爆火球（手机训练场 / 233 小平房，场景不同只比火球）', '11_blast_frame_006', '11_blast_burst_01', 'street'],
  ['01 拆除区光墙（出生点）', '01_street_idle_1', '01_street_idle_1', 'street'],
  ['02 砸墙粉尘（手机 02_3 / 233 连打第 1 张，时机对不上）', '02_street_hit_3_砸中碎块粉尘', '02_street_hit_burst_01', 'street'],
  ['03 原地转 90°（羊角锤镀铬面 / 黑钢）', '03_turn360_090度', '03_turn360_090度', 'street'],
  ['03 原地转 135°（羊角锤黑钢）', '03_turn360_135度', '03_turn360_135度', 'street'],
]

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
if (GB) {
  for (const [title, phone, ours, crop] of GB_ROWS) {
    const imgs = [phone ? await enc(join(PHONE_DIR, phone + '.png')) : null]
    const sd = c => join(root, '.cache/glowbloom/shots', c)
    for (const c of COLS) {
      let f = join(sd(c), ours + '.png')
      if (c === 'before' && !existsSync(f)) f = join(sd('high'), ours + '_noglow.png')
      imgs.push(await enc(f))
    }
    if ((phone && !imgs[0]) || imgs.slice(1).every(x => !x)) continue
    rowsData.push({ title, name: ours, imgs, crop })
  }
} else if (FX) {
  for (const [title, phone, ours, where] of FX_ROWS) {
    const imgs = [await enc(isAbsolute(phone) ? phone : join(PHONE_DIR, phone + '.png'))]
    const base = resolve(root, where === 'tower' ? '.cache/fxcolor/shots' : '.cache/fxcolor/lookcal')
    for (const c of COLS) imgs.push(await enc(join(base, c, ours + '.png')))
    if (!imgs[0] || imgs.slice(1).every(x => !x)) continue
    rowsData.push({ title, name: ours, imgs })
  }
} else for (const [title, phone, ours] of ROWS) {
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
/** 放大局部（2400×1080 坐标里的一块，按 W 宽画）：glowbloom 看巨锤头右半边的光晕 */
const drawZoom = async (r, file, crop) => {
  const data = await page.evaluate(async (r, labels, crop, W) => {
    const load = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.src = src })
    const [cx, cy, cw, ch] = crop, H = Math.round(W * ch / cw), HEAD = 30, GAP = 6
    const c = document.createElement('canvas')
    c.width = labels.length * (W + GAP) - GAP; c.height = H + HEAD + 26
    const g = c.getContext('2d')
    g.fillStyle = '#1e1e1e'; g.fillRect(0, 0, c.width, c.height)
    g.font = 'bold 15px "PingFang SC", sans-serif'; g.fillStyle = '#fff'
    labels.forEach((l, i) => g.fillText(l, i * (W + GAP) + 6, 19))
    g.font = '14px "PingFang SC", sans-serif'; g.fillStyle = '#ffd36b'; g.fillText(r.title + '（局部放大）', 6, 26 + 20)
    for (let k = 0; k < r.imgs.length; k++) {
      const im = await load(r.imgs[k])
      if (!im) continue
      const sx = im.width / 2400
      g.imageSmoothingEnabled = false
      g.drawImage(im, cx * sx, cy * sx, cw * sx, ch * sx, k * (W + GAP), 26 + HEAD, W, H)
    }
    return c.toDataURL('image/png')
  }, r, labels, crop, 520)
  await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
  console.log('拼图', file)
}
for (const r of rowsData) await draw([r], join(out, `cmp_${r.name}.png`))
await draw(rowsData, join(out, 'cmp_all.png'))
if (GB) for (const r of rowsData) if (r.crop) await drawZoom(r, join(out, `cmpzoom_${r.name}.png`), r.crop)
await browser.close()
