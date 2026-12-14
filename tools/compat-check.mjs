// 构建产物兼容性复查（迁移验收 F1 / F2，233 上传前代码检查基线：Android Chrome / System WebView 80、iOS Safari / WKWebView 15）：
//   1. 语法：每个 .js 再按 chrome80 + safari15 过一遍 esbuild，输出要和原文一样（= 没有剩下需要降级的新语法）
//   2. API：grep 基线以上才有的 API（.at(、replaceAll、structuredClone、Object.hasOwn、findLast、Promise.any、WeakRef …）
//   3. CSS（界面样式写在 JS 字符串里，也查 .css / .html）：flex gap、inset 简写、aspect-ratio、:is / :where / :has、dvh、color-mix …
//   4. 包结构：没有 .wasm（不用 SIMD）、sourcemap、.ts 源码、Mock SDK 标记（__mock、MOCK_）、非 ASCII 路径
//   5. TapTap 专有（验收 A4 / D5）：把 \uXXXX 转回汉字后查 TapTap 域名 / 文案、兑换码（排行榜 2026-12-14 起走 233DS，不再算 TapTap 专有）、社群、QQ 群、评论区、好评
// 命中的地方会打印上下文；确认是误报（如 minidom 自己的 CSS 解析表、对象字段名）的写进 ALLOW。
//   node tools/compat-check.mjs [build/web-mobile]      退出码 0 = 通过
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = resolve(root, process.argv[2] || 'build/web-mobile')

const JS_API = [
  ['??= / ||= / &&=', /\?\?=|\|\|=|&&=/],
  ['Array/String .at()', /\.at\(/],
  ['replaceAll', /\.replaceAll\(/],
  ['structuredClone', /\bstructuredClone\b/],
  ['Object.hasOwn', /Object\.hasOwn\b/],
  ['findLast / findLastIndex', /\.findLast(Index)?\(/],
  ['toSorted / toReversed / toSpliced / with', /\.(toSorted|toReversed|toSpliced)\(/],
  ['Promise.any / AggregateError', /Promise\.any\b|\bAggregateError\b/],
  ['WeakRef / FinalizationRegistry', /\bWeakRef\b|\bFinalizationRegistry\b/],
  ['crypto.randomUUID', /randomUUID/],
  ['Intl.Segmenter', /Intl\.Segmenter/],
  ['OffscreenCanvas', /\bOffscreenCanvas\b/],
  ['requestIdleCallback', /\brequestIdleCallback\b/],
  ['screen.orientation（iOS 16.4）', /screen\.orientation/],
  ['Element.replaceChildren', /\.replaceChildren\(/],
  ['class static block', /static\s*\{/],
  ['top-level await / import.meta', /\bimport\.meta\b/],
]
const CSS = [
  ['flex gap', /(^|[;{"'\s])(row-|column-)?gap\s*:\s*[\d.]+(px|em|rem|%)/],
  ['inset 简写', /(^|[;{"'\s])inset\s*:\s*[\d.-]/],
  ['aspect-ratio', /aspect-ratio\s*:/],
  [':is / :where / :has', /:(is|where|has)\(/],
  ['dvh / svh / lvh', /\d(dvh|svh|lvh)\b/],
  ['color-mix', /color-mix\(/],
  ['@container', /@container/],
  ['overflow: clip', /overflow\s*:\s*clip/],
  ['单独的 translate / scale / rotate 属性', /[;{"']\s*(translate|scale|rotate)\s*:\s*[-\d]/],
  ['backdrop-filter（Safari 要 -webkit-）', /(^|[^-])backdrop-filter\s*:/],
]
const MOCK = [['Mock SDK 标记', /__mock|MOCK_/]]
const TAPTAP = [['TapTap 专有内容', /taptap|tapapis|tapimg|tapdb|兑换码|社群|QQ ?群|加群|评论区|好评/i]]

/** 已确认的误报：[文件后缀, 规则名, 上下文里要出现的字] */
const ALLOW = [
  ['assets/main/index.js', 'Element.replaceChildren', 'replaceChildren = function'], // minidom 自己实现的 DOM 方法，不是调浏览器的
  // Cocos 3.8.8 引擎判断横屏左右：先 o = screen.orientation，o 存在才读 .type（iOS 15 没有就走 matchMedia），还有一处是设置项赋值
  ['cocos-js/cc.js', 'screen.orientation（iOS 16.4）', ''],
]

async function list(d) {
  const out = []
  for (const name of await readdir(d)) {
    const full = join(d, name)
    if ((await stat(full)).isDirectory()) out.push(...await list(full))
    else out.push(full)
  }
  return out
}

const files = await list(dir)
const problems = []
const note = (file, rule, ctx) => {
  const rel = relative(dir, file)
  if (ALLOW.some(([f, r, s]) => rel.endsWith(f) && r === rule && ctx.includes(s))) return
  problems.push(`${rel} · ${rule} · …${ctx.replace(/\s+/g, ' ').slice(0, 160)}…`)
}
let jsCount = 0, syntaxOk = 0
for (const f of files) {
  const rel = relative(dir, f)
  if (/[^\x20-\x7e]/.test(rel)) problems.push(`${rel} · 非 ASCII 路径`)
  if (/\.(map|ts|wasm)$/.test(rel)) problems.push(`${rel} · 包里不该有 .map / .ts / .wasm`)
  if (!/\.(js|css|html)$/.test(f)) continue
  const s = await readFile(f, 'utf8')
  const rules = f.endsWith('.js') ? [...JS_API, ...CSS, ...MOCK] : [...CSS, ...MOCK]
  for (const [name, re] of rules) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    for (const m of s.matchAll(g)) note(f, name, s.slice(Math.max(0, m.index - 70), m.index + 70))
  }
  const text = s.replace(/\\u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
  for (const [name, re] of TAPTAP) {
    for (const m of text.matchAll(new RegExp(re.source, 'gi'))) note(f, name, text.slice(Math.max(0, m.index - 70), m.index + 70))
  }
  if (f.endsWith('.js')) {
    jsCount++
    const { code } = await transform(s, { loader: 'js', target: ['chrome80', 'safari15'], minify: false, legalComments: 'inline' })
    if (code === s) syntaxOk++
    else problems.push(`${rel} · esbuild 按 chrome80 / safari15 还能再降级（有新语法没转译）`)
  }
}
console.log(`兼容复查 ${relative(root, dir) || dir}：${files.length} 个文件，${jsCount} 个 JS（语法已全部在 chrome80 / safari15 以内：${syntaxOk}/${jsCount}）`)
if (problems.length) {
  console.log(`发现 ${problems.length} 处：\n  ` + problems.join('\n  '))
  process.exit(1)
}
console.log('COMPAT_OK：没有基线以上的 API / CSS，没有 sourcemap / 源码 / wasm / Mock 标记 / 中文路径，没有 TapTap 专有内容')
