// 跑全部纯逻辑测试：tools/tests/*.test.mjs（每个文件自己 assert，失败抛错）
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const dir = 'tools/tests'
const only = process.argv[2]
const files = readdirSync(dir).filter(f => f.endsWith('.test.mjs') && (!only || f.includes(only))).sort()
let failed = 0
for (const f of files) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [join(dir, f)], { stdio: 'inherit' })
  const ok = r.status === 0
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${f} (${Date.now() - t0} ms)`)
}
console.log(`${files.length - failed}/${files.length} 通过`)
process.exit(failed ? 1 : 0)
