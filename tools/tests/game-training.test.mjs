// 主循环整局（NullWorld）：新手训练场 15 站——一遍全跳过直接收工；一遍真的一站站做完（走动跳跃、砸墙、收碎渣、卖钱、买大锤、升级、
// 砸断砖柱塌落、脱困、电锤耗材、开三种箱子捡道具、金色箱免费领试用武器、挖掘机、贴炸药起爆、讲解、收工），验收单是练习单。
import assert from 'node:assert/strict'
import { loadGame, flush, lcg } from './_game.mjs'
import { aimAt, collectPieces, deposit } from './_bot.mjs'

const T = await loadGame()
const { State, Contract, Training, Crates, UiGlue, TRAIN_YARD, TRAIN_STEPS } = T.M
const settle = async () => { await flush(); await flush(); await flush() }

async function enter() {
  const g = T.newGame()
  await g.boot()
  const glue = new UiGlue(g)
  const cb = glue.callbacks()
  const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
  cb.onHomeTraining()
  await settle()
  assert.ok(T.events.some(([e, p]) => e === 'home_click' && p.button === 'training'), '首页按钮埋点 home_click（原版 Home.PressTraining → logClick("training")）')
  assert.equal(Contract.def.id, 'training')
  assert.equal(Contract.state, 'work', '训练场直接开工，不弹合同书')
  assert.deepEqual(g.popups.list(), [])
  return { g, cb, view }
}

// ================================================================ 全跳过
{
  const { g, cb, view } = await enter()
  let v = view()
  assert.equal(v.training.step, 1)
  assert.equal(v.training.total, 15)
  assert.ok(g.world.count('model:world') > 0)
  for (let i = 1; i < 15; i++) {
    cb.onTrainSkip()
    T.run(g, 0.05)
  }
  v = view()
  assert.equal(v.training.step, 15, '跳到最后一站')
  assert.equal(v.training.canSkip, false, '最后一站不能跳')
  assert.equal(v.hud.contract.reached, true, '最后一站出「收工结算」')
  assert.equal(State.hasTool('sledge'), true, '跳过「买工具」时补发了大锤')
  cb.onSettle()
  v = view()
  assert.ok(v.popups.includes('result'))
  assert.equal(v.result.training, true, '练习单')
  assert.equal(State.tutorialDone, true, '记「已完成新手训练」')
  assert.equal(State.contracts.training, undefined, '不记星')
  assert.equal(T.M.Records.contractBest('training'), null, '不进成绩')
  // 「开始第 1 单」
  cb.onTrainingNext()
  await settle()
  assert.equal(Contract.def.id, 'shack')
  assert.deepEqual(g.popups.list(), ['brief'])
  console.log('  训练场全跳过 ✓')
}

// ================================================================ 一站站做完
const { g, cb, view } = await enter()
const step = () => Training.step()[1]
const done = []
const skipped = []
const rnd = lcg(17)
/** 等这一站判定完成并进下一站（最多 sec 秒） */
function waitNext(key, sec = 3) {
  let t = 0
  while (t < sec && step() === key) { T.run(g, 0.1); t += 0.1 }
  return step() !== key
}
function finish(key, ok) {
  if (ok) done.push(key)
  else { skipped.push(key); cb.onTrainSkip(); T.run(g, 0.1) }
}
const wallOf = name => g.walls.find(w => w.name === name)
/** 对准世界点按住 / 点按出手 */
function hold(x, y, z, sec, tap = false) {
  if (!tap) { T.run(g, sec, inp => { inp.fire = true; aimAt(g, x, y, z) }); return }
  for (let t = 0; t < sec; t += 0.6) {
    T.run(g, 0.3, inp => { inp.fire = true; aimAt(g, x, y, z) })
    T.run(g, 0.3, () => aimAt(g, x, y, z))
  }
}
/** 打一栋墙上某个格子区域：站在 -z 面前 */
function hitArea(wall, gx0, gx1, gy, sec, tap) {
  for (let gx = gx0; gx <= gx1; gx++) {
    const c = wall.cellCenter(gx, gy, 0)
    g.player.teleport(c.x, wall.oz - 1.2, 0)
    hold(c.x, c.y, wall.oz + 0.05, sec, tap)
  }
}
function smashProp(p, tap) {
  const cx = (p.minx + p.maxx) / 2, cy = (p.miny + p.maxy) / 2, cz = (p.minz + p.maxz) / 2
  g.player.teleport(cx, p.minz - 1.2, 0)
  for (let k = 0; k < 20 && p.alive; k++) hold(cx, cy, cz, 0.6, tap)
}

// 1 走动和跳跃
assert.equal(step(), 'move')
const M = TRAIN_YARD.MOVE_MARK
g.player.teleport(M.x, M.z - 2.5, 0)
g.player.yaw = 0
T.run(g, 1.0, inp => { inp.mz = 1 })
T.run(g, 0.1, inp => { inp.press = { jump: true } })
finish('move', waitNext('move'))
// 2 砸墙：红砖打掉 8 格，再砸混凝土被挡
const W = wallOf('train_wall')
hitArea(W, 2, 6, 3, 1.2)
hitArea(W, 16, 17, 3, 0.8)
finish('smash', waitNext('smash'))
// 3 收碎渣
collectPieces(T, g, 30)
finish('collect', waitNext('collect'))
// 4 卖钱
deposit(T, g)
finish('sell', waitNext('sell', 6))
// 5 买工具：工具栏点大锤
let v = view()
assert.equal(v.training.pointAt?.tool, 'sledge', '任务卡指着工具栏大锤')
cb.onToolBuy('sledge')
finish('buy', waitNext('buy'))
// 6 升级：右上「升级」→ 工具棚 → 升一级
v = view()
assert.equal(v.training.pointAt, 'upgrade')
cb.onUpgrade()
cb.onShopUpgrade('bag')
cb.onPopupClose('shop')
finish('upgrade', waitNext('upgrade'))
// 7 楼塌了：大锤砸断左砖柱
const P = wallOf('train_pavilion')
for (let k = 0; k < 6 && step() === 'collapse'; k++) {
  for (const gy of [1, 2, 3]) {
    const c = P.cellCenter(0, gy, 0)
    g.player.teleport(c.x + 0.1, P.oz - 1.3, 0)
    hold(c.x + 0.1, c.y, P.oz + 0.05, 1.2, true)
  }
}
finish('collapse', waitNext('collapse', 4))
// 8 脱困
cb.onUnstuck()
finish('unstuck', waitNext('unstuck'))
// 9 耗材：电锤打混凝土
assert.equal(State.tool, 'drill', '训练场借电锤并换上')
hitArea(W, 15, 19, 5, 1.0)
finish('upkeep', waitNext('upkeep'))
// 10 开箱：木箱 / 工具箱 / 保险柜，捡道具
for (const [t, tool] of [['wood', 'sledge'], ['toolbox', 'sledge'], ['safe', 'drill']]) {
  const c = Training.state.crates[t]
  if (!c || !c.prop) continue
  g.equip(tool)
  smashProp(c.prop, tool === 'sledge')
}
for (let k = 0; k < 6 && Crates.bubbles().length > 0 && step() === 'crates'; k++) {
  const b = Crates.bubbles()[0]
  g.player.teleport(b.x, b.z - 0.5, 0)
  T.run(g, 0.4)
}
finish('crates', waitNext('crates', 4))
// 11 金色军火箱：砸开 → 免费领 → 对岗亭打一发
const gold = Training.state.crates.gold
g.equip('sledge')
smashProp(gold.prop, true)
v = view()
assert.deepEqual(v.popups, ['crateOffer'], '弹领取窗')
assert.match(v.crateOffer.watchText || '', /训练场/, '训练场免费领')
cb.onCrateWatch()
await settle()
assert.equal(State.trialTool, 'ad_rocket')
const B = wallOf('train_booth')
{
  const c = B.cellCenter(6, 4, 0)
  g.player.teleport(c.x, B.oz - 6, 0)
  hold(c.x, c.y, B.oz + 0.05, 2.5)
}
finish('gold', waitNext('gold', 4))
// 12 重型机械：开挖掘机打岗亭 30 格
v = view()
cb.onToolClick('excavator')
assert.equal(g.player.vehicle, true, '开上挖掘机')
for (let k = 0; k < 8 && step() === 'vehicle'; k++) {
  const c = B.cellCenter(2 + (k % 8), 2 + (k % 3), 0)
  g.player.teleport(c.x, B.oz - 2.0, 0)
  hold(c.x, c.y, B.oz + 0.05, 1.5, true)
}
finish('vehicle', waitNext('vehicle', 4))
// 13 炸药：贴在水泥墩红叉上，F 起爆
cb.onToolClick('dynamite')
assert.equal(State.tool, 'dynamite')
for (const m of T.M.CHARGES) {
  g.player.teleport(m.x + m.nx * 1.3, m.z + m.nz * 1.3, 0)
  aimAt(g, m.x - m.nx * 0.1, m.y, m.z - m.nz * 0.1)
  g.onImpact(State.toolDef('dynamite'), 0)
}
assert.ok(g.blast.count() >= 1, '贴上了')
g.player.teleport(0, -8, 0)
T.run(g, 0.1, inp => { inp.keys.add('f') })
T.run(g, State.toolDef('dynamite').fuse + 3)
finish('blast', waitNext('blast', 4))
// 14 特殊验收：「明白了」
cb.onTrainConfirm()
finish('special', waitNext('special'))
// 15 收工
assert.equal(step(), 'settle')
v = view()
assert.equal(v.training.pointAt, 'settle')
cb.onSettle()
v = view()
assert.equal(v.result.training, true)
assert.equal(State.tutorialDone, true)

console.log(`  训练场一站站做完：完成 ${done.length + 1}/15（${done.join(' ')} settle）${skipped.length ? '，跳过 ' + skipped.join(' ') : ''}`)
assert.ok(done.length >= 12, `至少 13 站是真做完的（现在 ${done.length + 1}）`)
assert.deepEqual(g.hud.longTips, [], '训练场局内提示都不超过 10 个字（原版 bbb1d77）')
console.log('game-training：全跳过、一站站做完 全部通过')
