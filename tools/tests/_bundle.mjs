// 测试辅助：把 assets/scripts 下的 TS 模块用 esbuild 打包成一个 ESM，在 node 里直接 import（纯逻辑模块不能 import 'cc'）
import { resolve } from 'node:path'
import { build } from 'esbuild'

/** @param {string[]} modules 相对工程根目录的模块路径，如 'assets/scripts/game/wall' */
export async function load(modules) {
  const bundle = await build({
    stdin: { contents: modules.map(m => `export * from './${m}'`).join('\n'), resolveDir: resolve('.') },
    bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'error',
  })
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
}
