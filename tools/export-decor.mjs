// 从原版城市包装饰数据（assets/Data/Synty/Decor/*.json，CHLD 二进制）导出每件装饰的包围盒、主色、碎片表，
// 写成 assets/scripts/game/data/synty-decor.ts。摆放（街道 / 大地块的装饰楼、树、可砸道具的缩放和占地）、道具碎片的金币分配只要这些，
// 不用等渲染层把整份网格读进来。网格本身还是渲染层读 assets/resources/synty/decor/*.bin。
// 用法：node tools/export-decor.mjs [原版工程目录]
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const maker = resolve(process.argv[2] ?? join(root, '../TapTap/maker工程'))
const dir = join(maker, 'assets/Data/Synty/Decor')

const out = {}
for (const f of (await readdir(dir)).filter(f => f.endsWith('.json')).sort()) {
  const j = JSON.parse(await readFile(join(dir, f), 'utf8'))
  const b = Buffer.from(j.b64, 'base64')
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.toString('latin1', 0, 4) !== 'CHLD') throw new Error('不是装饰数据：' + f)
  let pos = 6                                   // "CHLD" + 版本号 u16
  const fl = () => { const x = v.getFloat32(pos, true); pos += 4; return x }
  const u8 = () => v.getUint8(pos++)
  const min = [fl(), fl(), fl()], size = [fl(), fl(), fl()]
  const color = [u8() / 255, u8() / 255, u8() / 255]
  const np = v.getUint16(pos, true); pos += 2
  const pieces = []
  for (let i = 0; i < np; i++) {
    const triCount = v.getUint32(pos, true); pos += 4
    const cx = fl(), cy = fl(), cz = fl()
    pieces.push({ triCount, cx, cy, cz, color: [u8() / 255, u8() / 255, u8() / 255] })
  }
  out[j.name] = { min, size, color, pieces }
}
await writeFile(join(root, 'assets/scripts/game/data/synty-decor.ts'),
  '// 由 tools/export-decor.mjs 从原版城市包装饰数据导出，勿手改：每件装饰的包围盒（min / size，模型原始单位）、主色、碎片（三角形数、中心、颜色）\n' +
  '/* eslint-disable */\n' +
  'export const SYNTY_DECOR: Record<string, { min: number[], size: number[], color: number[], pieces: { triCount: number, cx: number, cy: number, cz: number, color: number[] }[] }> = ' +
  JSON.stringify(out) + '\n')
console.log(`装饰 ${Object.keys(out).length} 件 → assets/scripts/game/data/synty-decor.ts`)
