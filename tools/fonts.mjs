// 界面字体（迁移验收 B5）：官方 MiSans Regular / Bold + Twemoji（emoji 兜底），按游戏里实际出现的字子集化成 woff2。
//   node tools/fonts.mjs            # 重新生成 static-fonts/*.woff2 和 static-fonts/chars.txt（改了界面文案、新加了字以后跑一次）
//   node tools/fonts.mjs --check    # 只检查：源码里有没有子集里缺的字（npm test 里的 fonts 测试也查这个）
//
// 来源：官方 engine-res 1.34.10 的 MiSans-Regular / MiSans-Bold / Twemoji.Mozilla（和农场、牛排、拔萝卜 233 版同一批文件，
// 见 $W/ACCEPTANCE-PROGRESS.md 字体一节）。原始 TTF 一个 8MB，不进仓库：第一次跑时从农场工程拷到 .cache/fonts-src/。
// 子集化的字表：assets/scripts 下所有 .ts 里的字符串 / 模板字符串（用 TypeScript 词法扫描，注释不算）+ 可打印 ASCII + 标题。
// 产物 static-fonts/ 提交进仓库（构建不依赖 python）；tools/build.mjs 把它拷到 build/web-mobile/fonts/，ui/style.ts 用 @font-face 引用。
// 子集化脚本照农场 tools/assets/lib/font_subset.py（字形度量不变，所以排版和完整字体一致）。
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const W = join(root, '../..')
const FARM_FONTS = join(W, '农场超市模拟器/233/runtime/vendor/Fonts')
const SRC = join(root, '.cache/fonts-src')
const OUT = join(root, 'static-fonts')
const VENV = join(root, '.cache/venv')
const FONTS = [
  { src: 'MiSans-Regular.ttf', out: 'MiSans-Regular.woff2' },
  { src: 'MiSans-Bold.ttf', out: 'MiSans-Bold.woff2' },
  { src: 'Twemoji.Mozilla.ttf', out: 'Twemoji.woff2', emojiOnly: true },
]
const EXTRA = '拆楼模拟器：从砸墙开始' + '0123456789+-−×÷%‰·…—–“”‘’「」『』《》（）【】、，。！？；：～☆★●○◆◇■□▲△▼▽▶◀←→↑↓✕✓✔✖'

/** 源码里所有字符串字面量 / 模板字符串里的字符 */
export function collectChars() {
  const chars = new Set()
  for (let c = 0x20; c < 0x7f; c++) chars.add(String.fromCharCode(c))
  for (const ch of EXTRA) chars.add(ch)
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) scan(full, readFileSync(full, 'utf8'))
    }
  }
  // 用语法树找字符串（正则字面量、注释里的字不算）
  const K = ts.SyntaxKind
  const TEXT_KINDS = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail])
  const scan = (file, text) => {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    const visit = node => {
      if (TEXT_KINDS.has(node.kind)) for (const ch of node.text) if (ch.codePointAt(0) >= 0x20) chars.add(ch)
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  walk(join(root, 'assets/scripts'))
  return Array.from(chars).sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('')
}

const isEmojiish = ch => {
  const c = ch.codePointAt(0)
  return c >= 0x2190 && !(c >= 0x3000 && c <= 0x9fff) && !(c >= 0xff00 && c <= 0xffef) && !(c >= 0xf900 && c <= 0xfaff)
}

function python() {
  const py = join(VENV, 'bin/python')
  const ok = () => spawnSync(py, ['-c', 'import fontTools, brotli'], { encoding: 'utf8' }).status === 0
  if (existsSync(py) && ok()) return py
  console.log(`[fonts] 建 ${relative(root, VENV)}（fonttools、brotli）…`)
  let r = spawnSync('python3', ['-m', 'venv', VENV], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('python3 -m venv 失败')
  r = spawnSync(py, ['-m', 'pip', 'install', '-q', 'fonttools', 'brotli'], { stdio: 'inherit' })
  if (r.status !== 0 || !ok()) throw new Error('pip install fonttools brotli 失败（要联网）')
  return py
}

const check = process.argv.includes('--check')
const chars = collectChars()
if (check) {
  const have = new Set(readFileSync(join(OUT, 'chars.txt'), 'utf8'))
  const miss = Array.from(chars).filter(ch => !have.has(ch))
  if (miss.length) { console.error(`[fonts] 子集里缺 ${miss.length} 个字：${miss.join('')}\n  跑 node tools/fonts.mjs 重新生成`); process.exit(1) }
  console.log(`[fonts] 子集覆盖源码里全部 ${chars.length} 个字`)
  process.exit(0)
}

mkdirSync(SRC, { recursive: true })
mkdirSync(OUT, { recursive: true })
for (const f of FONTS) {
  const dst = join(SRC, f.src)
  if (!existsSync(dst)) {
    const from = join(FARM_FONTS, f.src)
    if (!existsSync(from)) throw new Error(`找不到 ${from}（官方字体从农场工程拷）`)
    copyFileSync(from, dst)
  }
}
const py = python()
writeFileSync(join(OUT, 'chars.txt'), chars)
const emoji = Array.from(chars).filter(isEmojiish).join('')
const tmp = join(root, '.cache/fonts-emoji.txt')
writeFileSync(tmp, emoji || '▶')
const script = join(root, 'tools/font_subset.py')
let total = 0
for (const f of FONTS) {
  const out = join(OUT, f.out)
  const r = spawnSync(py, ['-I', script, join(SRC, f.src), f.emojiOnly ? tmp : join(OUT, 'chars.txt'), out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`子集化 ${f.src} 失败：${r.stderr}`)
  const info = JSON.parse(r.stdout.trim().split('\n').pop())
  const size = statSync(out).size
  total += size
  console.log(`[fonts] ${f.out}  ${(size / 1024).toFixed(1)} KB  ${info.family}  ${info.chars} 字${info.missing && !f.emojiOnly ? `（字体里没有、走兜底：${info.missing}）` : ''}`)
}
console.log(`[fonts] 共 ${(total / 1024).toFixed(1)} KB；字表 ${chars.length} 字（其中 emoji / 符号 ${emoji.length}：${emoji}）`)
