// 爬塔数据一条命令重导：按 tools/parity/tower-pin.json 的提交号，把原版（只读 git 仓库）git archive 解到 .cache/maker-<提交号>，
// 再跑 tools/export-tower.lua 写 assets/scripts/game/data/tower-*.ts。原版爬塔数值还在调，同步时：
//   node tools/export-tower.mjs                 用 pin 里的提交号
//   node tools/export-tower.mjs <提交号>         换个提交号导（顺手改 pin，对拍测试也跟着用新快照）
//   MAKER_DIR=<目录> node tools/export-tower.mjs  直接导某个目录（比如原版当前工作区；pin 不变）
// 导完跑 npm test（tower-*.test.mjs 会拿同一份快照对拍）。
import { execSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const pinFile = join(here, 'parity/tower-pin.json')
const live = resolve(root, '../TapTap/maker工程')

let pin = JSON.parse(readFileSync(pinFile, 'utf8'))
const want = process.argv[2]
if (want && want !== pin.commit) {
  const full = execSync(`git -C ${JSON.stringify(live)} rev-parse --short=7 ${want}`, { encoding: 'utf8' }).trim()
  pin = { ...pin, commit: full }
  writeFileSync(pinFile, JSON.stringify(pin, null, 0).replace(/,"/g, ', "').replace('{"', '{ "').replace(/}$/, ' }') + '\n')
  console.log('tower-pin.json →', full)
}

let dir, rev
if (process.env.MAKER_DIR) {
  dir = resolve(process.env.MAKER_DIR)
  rev = execSync(`git -C ${JSON.stringify(dir)} log -1 --format=%h`, { encoding: 'utf8' }).trim() + '+工作区'
} else {
  dir = join(root, '.cache/maker-' + pin.commit)
  rev = pin.commit
  if (!existsSync(join(dir, 'scripts/Data/TowerTune.lua'))) {
    mkdirSync(dir, { recursive: true })
    execSync(`git -C ${JSON.stringify(live)} archive ${pin.commit} scripts assets docs | tar -x -C ${JSON.stringify(dir)}`)
  }
}
const r = spawnSync('lua', [join(here, 'export-tower.lua'), dir, join(root, 'assets/scripts/game/data'), rev], { stdio: 'inherit' })
process.exit(r.status ?? 1)
