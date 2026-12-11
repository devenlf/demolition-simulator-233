// 从原版 Maker 工程搬资源（原版只读）：
//   城市包建筑 / 装饰 / 代理模型数据 assets/Data/Synty/{,Decor,Proxy}/*.json（base64 二进制）
//     → assets/resources/synty/{bld,decor,proxy}/<名字>.bin（原样解 base64，省 25%）
//     楼梯连通楼层（served）写进 assets/scripts/game/data/synty-served.ts
//   城市包贴图集 Textures/Synty/PolygonMinis_Texture_01.png → assets/resources/textures/synty_atlas.png
//   界面图标 Textures/Pad/*.png → static-ui/（DOM 界面直接引用 ./ui/<名字>.png）
//   音效 audio/sfx/*.wav → assets/resources/sound/<名字>.mp3（ffmpeg，单声道 96k）
// 用法：node tools/sync-assets.mjs [原版工程目录]
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const maker = resolve(process.argv[2] ?? join(root, '../TapTap/maker工程'))
const A = join(maker, 'assets')
if (!existsSync(join(A, 'Data/Synty'))) throw new Error('找不到原版工程：' + maker)

const res = join(root, 'assets/resources')
const served = {}
let bytes = 0
for (const [from, to] of [['Data/Synty', 'synty/bld'], ['Data/Synty/Decor', 'synty/decor'], ['Data/Synty/Proxy', 'synty/proxy']]) {
  const outDir = join(res, to)
  await mkdir(outDir, { recursive: true })
  const files = (await readdir(join(A, from))).filter(f => f.endsWith('.json'))
  for (const f of files) {
    const j = JSON.parse(await readFile(join(A, from, f), 'utf8'))
    const bin = Buffer.from(j.b64, 'base64')
    bytes += bin.length
    await writeFile(join(outDir, j.name + '.bin'), bin)
    if (j.served) served[j.name] = j.served
  }
  console.log(`  ${to}: ${files.length} 个`)
}
await writeFile(join(root, 'assets/scripts/game/data/synty-served.ts'),
  '// 由 tools/sync-assets.mjs 从原版 Synty 数据导出，勿手改：每栋城市包楼楼梯连通的各层地面高度（格）\n' +
  'export const SYNTY_SERVED: Record<string, number[]> = ' + JSON.stringify(served, null, 2) + '\n')
console.log(`  城市包数据共 ${(bytes / 1048576).toFixed(1)} MB`)

await mkdir(join(res, 'textures'), { recursive: true })
await copyFile(join(A, 'Textures/Synty/PolygonMinis_Texture_01.png'), join(res, 'textures/synty_atlas.png'))

const ui = join(root, 'static-ui')
await mkdir(ui, { recursive: true })
for (const f of (await readdir(join(A, 'Textures/Pad'))).filter(f => f.endsWith('.png'))) {
  await copyFile(join(A, 'Textures/Pad', f), join(ui, f))
}

const snd = join(res, 'sound')
await mkdir(snd, { recursive: true })
for (const f of (await readdir(join(A, 'audio/sfx'))).filter(f => f.endsWith('.wav'))) {
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', join(A, 'audio/sfx', f), '-ac', '1', '-b:a', '96k',
    join(snd, f.replace(/\.wav$/, '.mp3'))])
}
console.log('  贴图、图标、音效已同步')
