// 界面预览打包：esbuild 把 tools/ui-preview/preview.ts（连同 assets/scripts/ui/*）打成一个浏览器脚本，
// 'cc' 指到 cc-stub.ts；输出到 .cache/ui-preview/（index.html + preview.js + ui/*.png 图标）。
//   node tools/ui-preview/build.mjs            打包一次
//   node tools/ui-preview/build.mjs --serve    打包并起静态服务（默认 18600 端口），浏览器打开 http://localhost:18600/
import { build } from 'esbuild'
import { cp, mkdir, readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const OUT = resolve(root, '.cache/ui-preview')

export async function buildPreview() {
  await mkdir(OUT, { recursive: true })
  await build({
    entryPoints: [resolve(root, 'tools/ui-preview/preview.ts')],
    bundle: true,
    outfile: join(OUT, 'preview.js'),
    format: 'iife',
    target: ['chrome80', 'safari15'],
    alias: { cc: resolve(root, 'tools/ui-preview/cc-stub.ts') },
    tsconfig: resolve(root, 'tsconfig.ui.json'),
    logLevel: 'warning',
    sourcemap: 'inline',
  })
  await cp(resolve(root, 'tools/ui-preview/index.html'), join(OUT, 'index.html'))
  await cp(resolve(root, 'static-ui'), join(OUT, 'ui'), { recursive: true })
  return OUT
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.css': 'text/css' }

export function serve(port) {
  return createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (p.endsWith('/')) p += 'index.html'
      const file = join(OUT, p)
      await stat(file)
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404)
      res.end()
    }
  }).listen(port)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildPreview()
  console.log('界面预览已打包到', OUT)
  if (process.argv.includes('--serve')) {
    const i = process.argv.indexOf('--port')
    const port = i >= 0 ? Number(process.argv[i + 1]) : 18600
    serve(port)
    console.log(`http://localhost:${port}/`)
  }
}
