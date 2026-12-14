// 构建 233 H5 包（Cocos Creator 3.8.8 → build/web-mobile），再做 233 需要的后处理：
//   标题、viewport-fit、安全底色、233 激励视频 SDK、233DS SDK、百度统计；static-ui 图标拷进 ui/、static-fonts 字体拷进 fonts/
//   （MiSans + Twemoji 子集，tools/fonts.mjs 生成，首屏两个字重 preload）；转译到 Chrome 80 / Safari 15；
//   检查产物里没有中文路径和 sourcemap。
//   npm run build
//   COCOS_REAL_ROOT="$(pwd -P)" npm run build        # Agent 后台环境：经系统启动器（open）跑 Cocos
//   BAIDU_TONGJI_ID=<32 位统计代码 ID> npm run build   # 百度统计站点；空字符串 = 不接
// 233DS SDK（登录 / 可玩校验 / 内购 / 排行榜，assets/scripts/Sdk233.ts）：<body> 里第一个 <script> 前插一行远程 <script>，
//   不下载、不打进包；独立内购 SDK mta-h5-api.js 不再注入（两套不能同时加载）。
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'
import { baiduBootstrap } from './analytics-bootstrap.mjs'

const TITLE = '拆楼模拟器：从砸墙开始'
// 百度统计站点 chailou.233leyuan.com（siteId 23773073，账号 10000746297，行业 游戏-手机游戏，2026-12-11 建）的 32 位统计代码 ID
// （tongji.baidu.com「获取代码」里 hm.js? 后面那串）；环境变量 BAIDU_TONGJI_ID 优先（设成空串 = 这次构建不接统计）。
const DEFAULT_BAIDU_TONGJI_ID = '251b634a334b0ad99651100bac5668ab'
const BAIDU_TONGJI_ID = (process.env.BAIDU_TONGJI_ID ?? DEFAULT_BAIDU_TONGJI_ID).trim()
const BAIDU_TAG = BAIDU_TONGJI_ID ? `<script id="baidu-tongji-sdk">${baiduBootstrap(BAIDU_TONGJI_ID)}</script>` : ''
console.log(BAIDU_TONGJI_ID ? `[build] 百度统计：站点 ${BAIDU_TONGJI_ID.slice(0, 6)}…` : '[build] 百度统计：没配置站点 ID，这次构建不接（游戏里统计调用全部静默）')
const root = fileURLToPath(new URL('../', import.meta.url))
const iapSource = await readFile(join(root, 'assets/scripts/Iap.ts'), 'utf8')
const iapConst = name => {
  const m = new RegExp(`export const ${name}\\s*=\\s*'([^']*)'`).exec(iapSource)
  if (!m) throw new Error(`Iap.ts 里找不到 ${name}`)
  return m[1].trim()
}
const IAP_ON = iapConst('IAP_APP_KEY') !== '' && iapConst('IAP_CP_ID') !== ''
console.log(IAP_ON ? '[build] 内购已配置（走 233DS pay）' : '[build] 内购没配置 appKey / cpId：内购入口不显示')
const executable = process.env.COCOS_CREATOR ?? '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator'
const sceneUuid = JSON.parse(await readFile(join(root, 'assets/scene/Main.scene.meta'), 'utf8')).uuid
const platform = 'web-mobile'

async function listFiles(dir) {
  const out = []
  for (const name of await readdir(dir)) {
    const full = join(dir, name)
    if ((await stat(full)).isDirectory()) out.push(...await listFiles(full))
    else out.push(full)
  }
  return out
}

const configDir = join(root, 'local/build-config')
await mkdir(configDir, { recursive: true })
const configPath = join(configDir, `${platform}.json`)
await writeFile(configPath, JSON.stringify({
  name: 'chailou-233', platform, buildPath: 'project://build', outputName: platform, taskName: platform,
  startScene: sceneUuid, scenes: [{ url: 'db://assets/scene/Main.scene', uuid: sceneUuid }],
  debug: false, md5Cache: false, sourceMaps: false, mangleProperties: false,
  engineModulesConfigKey: 'defaultConfig',
  packages: { [platform]: { orientation: 'landscape' } },
}, null, 2))

// 3.8.8 命令行偶发：导入器没注册完就开资源库，.meta 被改成 importer "*"、产物为空。构建前后修一遍 meta，空包就重试。
function fixMetas() {
  const r = spawnSync('python3', [join(root, 'tools/fix-metas.py')], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`fix-metas 失败：${r.stderr}`)
  return Number(r.stdout.trim().split('\n').pop())
}
async function bundleHasScene() {
  try {
    const cfg = JSON.parse(await readFile(join(root, 'build', platform, 'assets/main/config.json'), 'utf8'))
    return Object.keys(cfg.scenes ?? {}).length > 0
  } catch {
    return false
  }
}
// Agent 后台直接起 Cocos 会导入失败；经 open 在桌面会话里跑正常。open -W 拿不到退出码，改查产物是不是这次写的、脚本包够大
const realRoot = process.env.COCOS_REAL_ROOT
async function freshBuild(sinceMs) {
  try {
    const html = await stat(join(root, 'build', platform, 'index.html'))
    const main = await stat(join(root, 'build', platform, 'assets/main/index.js'))
    return html.mtimeMs >= sinceMs && main.size >= 60 * 1024
  } catch {
    return false
  }
}

for (let attempt = 1; ; attempt++) {
  fixMetas()
  const startedAt = Date.now() - 1000
  let result
  if (realRoot) {
    const app = process.env.COCOS_APP ?? '/Applications/Cocos/Creator/3.8.8/CocosCreator.app'
    const realConfig = join(realRoot, 'local/build-config', `${platform}.json`)
    result = spawnSync('open', ['-W', '-n', '-a', app, '--args', '--project', realRoot, '--build', `configPath=${realConfig}`], { stdio: 'inherit' })
    if (result.error) throw result.error
    result = { status: await freshBuild(startedAt) ? 36 : result.status }
  } else {
    result = spawnSync(executable, ['--project', resolve(root), '--build', `configPath=${configPath}`], { stdio: 'inherit' })
    if (result.error) throw result.error
  }
  const repaired = fixMetas()
  if (result.status === 36 && repaired === 0 && await bundleHasScene()) break
  if (attempt >= 3) throw new Error(`Cocos 构建失败：退出状态 ${result.status ?? result.signal}，修复 meta ${repaired} 个`)
  console.warn(`[build] 第 ${attempt} 次产物不完整（退出 ${result.status}，修复 meta ${repaired} 个），重试`)
}

const webDir = join(root, 'build', platform)
const entry = join(webDir, 'index.html')
let html = await readFile(entry, 'utf8')
if (!html.includes('</head>')) throw new Error('index.html 缺少 </head>')
html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${TITLE}</title>`)
html = html.replace('tabindex="99"', 'tabindex="-1"')
html = html.replace(/(<meta\s+name="viewport"\s+content="[^"]*)"/i,
  (_m, prefix) => (prefix.includes('viewport-fit=cover') ? `${prefix}"` : `${prefix},viewport-fit=cover"`))
const additions = [
  '<style id="233-safe-style">html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#1d2126;}</style>',
  // 界面字体（ui/style.ts 的 @font-face）：加载页就要用，提前下
  '<link id="font-preload-regular" rel="preload" href="fonts/MiSans-Regular.woff2" as="font" type="font/woff2" crossorigin>',
  '<link id="font-preload-bold" rel="preload" href="fonts/MiSans-Bold.woff2" as="font" type="font/woff2" crossorigin>',
  ...(BAIDU_TAG ? [BAIDU_TAG] : []),
  '<script id="233-reward-sdk" async src="https://cdn.233xyx.com/h5ad/metah5ad_v1.min.js"></script>',
].filter(tag => !html.includes(tag.match(/id="([^"]+)"/)[0]))
if (additions.length) html = html.replace('</head>', `  ${additions.join('\n  ')}\n</head>`)
// 233DS SDK（登录 / 可玩校验 / 内购 / 排行榜，assets/scripts/Sdk233.ts）：只用线上地址，放在 body 里游戏脚本之前（.233-agent/skills/233-ds/SKILL.md）；
// 不再注入独立内购 SDK mta-h5-api.js（两套不能同时加载，内购改走 233DS.pay）
const SDK233_TAG = '<script id="233ds-sdk" src="https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js"></script>'
if (!html.includes('id="233ds-sdk"')) {
  const at = html.indexOf('<script', html.indexOf('<body'))
  if (at < 0) throw new Error('index.html body 里没有脚本，233DS SDK 放不进去')
  html = html.slice(0, at) + SDK233_TAG + '\n' + html.slice(at)
}
await writeFile(entry, html)

// 界面图标（纯 ASCII 文件名）→ build/web-mobile/ui/
await mkdir(join(webDir, 'ui'), { recursive: true })
for (const name of await readdir(join(root, 'static-ui'))) await copyFile(join(root, 'static-ui', name), join(webDir, 'ui', name))
// 界面字体（只拷 woff2；chars.txt 是子集字表，不进包）
await mkdir(join(webDir, 'fonts'), { recursive: true })
for (const name of (await readdir(join(root, 'static-fonts'))).filter(n => n.endsWith('.woff2'))) {
  await copyFile(join(root, 'static-fonts', name), join(webDir, 'fonts', name))
}

const files = await listFiles(webDir)
for (const file of files.filter(f => f.endsWith('.js'))) {
  const source = await readFile(file, 'utf8')
  const { code } = await transform(source, { loader: 'js', target: ['chrome80', 'safari15'], minify: false, legalComments: 'inline' })
  if (code !== source) await writeFile(file, code)
}
const bad = files.map(f => relative(webDir, f)).filter(p => /[^\x20-\x7e]/.test(p) || p.endsWith('.map'))
if (bad.length) throw new Error(`构建产物含中文路径或 sourcemap：\n${bad.join('\n')}`)
console.log(`PASS ${platform}: ${webDir} (${files.length} files)`)
