// 主循环整局（NullWorld）：新手训练场靶子复原（原版 822cd97）+ 逐站埋点（原版 2bf27d7），照原版 Dev/training_restore_test.lua：
//   · 首页询问 → 开始新手教程：tutorial_ask shown（同一次启动只记一次）/ yes，training_start entry=ask、run_no=1、first_run
//   · 第 7 站门架、第 11 站岗亭、第 13 站水泥墩：进站前先拆掉 → 进站后等塌落停下，从底往上砌回 100%，飘「××补好了」；
//     砌回来的门架照样能砸断柱子塌；重砌时人站在墙里会被推出来
//   · 第 12 站：岗亭是好的不砌；站内挖掘机还没挖够、岗亭被打烂 → 补砌（phase=refill）；第 13 站贴了炸药就不再补砌
//   · 任务卡退出：step_end exit 带进度那行字、training_end 汇总、每站只报一次、存档里的「正在练」清掉
//   · 杀进程：存档留着「正在练」→ 下次启动补报 quit_app；再练 → 收工：step_end / training_end done、里程碑「训练完成」；
//     验收单「再练一遍」：entry=restart、first_run=false
//   · 里程碑 new_user（进入首页、开工第1单）/ training（逐站）；所有事件翻成百度统计后标签只有安全字符、不带 run_id / 中文进度
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'
import { load } from './_bundle.mjs'

const T = await loadGame()
const { State, Contract, Training, UiGlue, Collapse, SAVE_KEY } = T.M
const settle = async () => { await flush(); await flush(); await flush() }
const all = []
const ev = (name, f) => T.events.filter(([e, p]) => e === name && (!f || f(p))).map(([, p]) => p)
const last = (name, f) => { const l = ev(name, f); return l[l.length - 1] }
const step = () => Training.step()[0]
const key = () => Training.step()[1]

function wire(g) {
  const glue = new UiGlue(g)
  const cb = glue.callbacks()
  const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
  return { cb, view }
}
const wallOf = (g, name) => g.walls.find(w => w.name === name)
/** 拆掉一面墙：只打掉底下 lowY 米（上面没了支撑整个塌下来）；不给 lowY = 整个拆光 */
function wreck(g, name, lowY) {
  const w = wallOf(g, name)
  const [x0, y0, z0, x1, y1, z1] = w.bounds()
  w.destroyBox(x0 - 0.05, y0 - 0.05, z0 - 0.05, x1 + 0.05, lowY !== undefined ? y0 + lowY : y1 + 0.05, z1 + 0.05)
  g.settleStructure(w)
  return w
}
/** 等墙砌回来（最多 sec 秒） */
function waitRebuilt(g, w, sec = 8) {
  for (let t = 0; t < sec; t += 0.1) {
    if (w.rebuildRow < 0 && w.solid === w.total && Training.state.stepRestores > 0) return true
    T.run(g, 0.1)
  }
  return false
}

// ================================================================ 0. 首页询问 → 开始新手教程
const g = T.newGame()
await g.boot()
let { cb, view } = wire(g)
let v = view()
assert.equal(v.home.askTutorial, true, '新玩家第一次进首页：问要不要开始新手教程')
assert.equal(ev('tutorial_ask', p => p.answer === 'shown').length, 1, 'tutorial_ask shown 记了 1 次')
cb.onHomeBoard(); view(); cb.onPopupClose('board'); view()
assert.equal(ev('tutorial_ask', p => p.answer === 'shown').length, 1, '同一次启动再回首页不重复记 shown')
assert.ok(last('milestone', p => p.type === 'new_user' && p.key === 'home' && p.point === '进入首页'), '里程碑：进入首页')
cb.onHomeTutorialAnswer(true)
await settle()
assert.equal(last('tutorial_ask').answer, 'yes', '点「开始新手教程」：tutorial_ask yes')
assert.ok(Training.isActive() && step() === 1, '进训练场第 1 站')
let st = last('training_start')
assert.ok(st && st.entry === 'ask' && st.run_no === 1 && st.first_run === true && st.completed === 0, `training_start entry=ask run_no=1 first_run：${JSON.stringify(st)}`)
assert.ok(typeof st.run_id === 'string' && st.run_id.length > 0)
assert.ok(last('milestone', p => p.type === 'training' && p.point === '第1站·走动和跳跃' && p.key === 's1_move'), '里程碑：第1站·走动和跳跃')
assert.equal(State.trainingLive.step, 1, '存档里记着正在练第 1 站')
assert.equal(JSON.parse(T.store.get(SAVE_KEY)).trainingLive.step, 1, '进站马上写存档')
console.log('  首页询问 → 训练场：tutorial_ask shown / yes、training_start、里程碑 ✓')

// ================================================================ 2. 第 7 站：门架提前塌掉 → 等塌落停下 → 砌回
Training.goto(6)
assert.equal(step(), 6)
const P = wreck(g, 'train_pavilion', 1.0)
assert.ok(P.solid < P.total * 0.95, `门架塌了：${P.solid}/${P.total}`)
const falling0 = Collapse.count()
cb.onTrainSkip()
assert.ok(step() === 7 && key() === 'collapse', '进第 7 站')
assert.ok(Training.state.pend, '进站：靶子坏了，排上重砌')
if (falling0 > 0) {
  T.run(g, 1 / 60)
  assert.equal(P.rebuildRow, -1, `还有 ${falling0} 块在往下掉：先不砌`)
}
assert.ok(waitRebuilt(g, P), '门架砌回 100%')
let r = last('training_target_restore')
assert.ok(r && r.step === 7 && r.target === 'train_pavilion' && r.phase === 'enter' && r.remain_pct < 95, `training_target_restore 第 7 站门架 enter：${JSON.stringify(r)}`)
assert.ok(g.hud.log.some(t => t.text === '门架补好了'), '飘「门架补好了」')
assert.equal(Training.state.stepRestores, 1)
// 砌回来的门架照样能砸断左柱塌
{
  const p = T.M.TRAIN_YARD.PAVILION // 原版测试：DamageBox(p.x - 1.55, 0.45, p.z - 0.3, p.x - 0.95, 0.95, p.z + 0.3)
  P.destroyBox(p.x - 1.55, 0.45, p.z - 0.3, p.x - 0.95, 0.95, p.z + 0.3)
  g.settleStructure(P)
}
assert.ok((Training.state.c.fall || 0) >= 6, `砌回来的门架：砸断左柱照样塌（塌落 ${Training.state.c.fall} 格）`)
for (let t = 0; t < 4 && step() === 7; t += 0.1) T.run(g, 0.1)
assert.ok((ev('training_step_end', p => p.step === 7)[0] || {}).result === 'done', '砌回来的门架：砸断左柱照样塌，第 7 站做完')
let e = last('training_step_end', p => p.step === 7)
assert.ok(e.restores === 1 && e.progress === undefined, '第 7 站 step_end done、restores=1、做完的站不带进度')
const sk = last('training_step_end', p => p.step === 3)
assert.ok(sk && sk.result === 'skip' && typeof sk.progress === 'string', '跳过的站 result=skip、带进度那行字')
console.log(`  第 7 站：门架塌了等落完再砌（剩 ${r.remain_pct}%）、砌回来照样能塌 ✓`)

// ================================================================ 3. 第 11 站：岗亭拆光、人站在墙里 → 砌回、推出来
Training.goto(10)
const B = wreck(g, 'train_booth')
assert.ok(B.solid < B.total * 0.2, '岗亭基本拆光了')
{
  const [x0, , z0, , , z1] = B.bounds()
  g.player.teleport(x0 + 0.12, (z0 + z1) * 0.5, 0)
}
cb.onTrainSkip()
assert.ok(step() === 11 && key() === 'gold', '进第 11 站')
assert.ok(waitRebuilt(g, B), '岗亭砌回 100%')
assert.equal(g.player.insideWall(B), false, '重砌后人没卡在墙里')
r = last('training_target_restore')
assert.ok(r.step === 11 && r.target === 'train_booth' && r.phase === 'enter', '第 11 站重砌岗亭 phase=enter')
assert.ok(g.hud.log.some(t => t.text === '岗亭补好了'))

// ================================================================ 4. 第 12 站：岗亭好的不砌；站内打烂 → 补砌
const n12 = ev('training_target_restore').length
cb.onTrainSkip()
assert.ok(step() === 12 && key() === 'vehicle', '进第 12 站')
T.run(g, 0.2)
assert.equal(Training.state.pend, null)
assert.equal(ev('training_target_restore').length, n12, '岗亭完好：进站不重砌')
g.player.teleport(B.ox - 2, B.oz - 6, 0)
wreck(g, 'train_booth')
assert.ok((Training.state.c.vcells || 0) < 30)
assert.ok(waitRebuilt(g, B), '站内补砌')
r = last('training_target_restore')
assert.ok(r.step === 12 && r.phase === 'refill', '第 12 站站内补砌 phase=refill')

// ================================================================ 5. 第 13 站：墩子拆光 → 砌回；贴了炸药不再补
const PI = wreck(g, 'train_pier')
assert.ok(PI.solid < PI.total * 0.2, '水泥墩基本拆光了')
cb.onTrainSkip()
assert.ok(step() === 13 && key() === 'blast', '进第 13 站')
assert.ok(waitRebuilt(g, PI), '水泥墩砌回')
r = last('training_target_restore')
assert.ok(r.step === 13 && r.target === 'train_pier')
assert.equal(g.debugApi().placeMarkedCharges(), 2, '红叉上贴了两包')
const n13 = Training.state.stepRestores
{
  const [x0, y0, z0, x1, , z1] = PI.bounds()
  PI.destroyBox(x0, y0 + 1.2, z0, x1, y0 + 2.6, z1)
  g.settleStructure(PI)
}
T.run(g, 1.0)
assert.ok(Training.state.stepRestores === n13 && PI.rebuildRow < 0, '贴了炸药：墩子坏了也不补砌')
g.blast.clear()
console.log('  第 11 / 12 / 13 站：岗亭砌回推开人、完好不砌、站内补砌、贴了炸药不补 ✓')

// ================================================================ 6. 任务卡退出
cb.onTrainExit()
await settle()
assert.equal(Training.isActive(), false, '退出训练')
e = last('training_step_end')
assert.ok(e.step === 13 && e.result === 'exit' && typeof e.progress === 'string' && e.progress !== '', `退出：第 13 站 step_end exit 带进度：${JSON.stringify(e)}`)
let en = last('training_end')
assert.ok(en.result === 'exit' && en.last_step === 13 && en.entry === 'ask' && en.restores >= 4 && en.steps_done === 1,
  `training_end exit 汇总：${JSON.stringify(en)}`)
for (let i = 1; i <= 13; i++) assert.equal(ev('training_step_end', p => p.step === i).length, 1, `第 ${i} 站 step_end 只有 1 条`)
for (const pt of ['第13站·炸药', '第12站·重型机械']) assert.equal(ev('milestone', p => p.point === pt).length, 1, '里程碑：' + pt)
assert.equal(State.trainingLive, null, '正常结束：存档里的「正在练」清掉')
assert.equal(JSON.parse(T.store.get(SAVE_KEY)).trainingLive, undefined)
console.log(`  任务卡退出：step_end exit 带进度、training_end 汇总（重砌 ${en.restores} 次）、每站 1 条、清掉「正在练」 ✓`)

// ================================================================ 7. 杀进程补报
cb.onHomeTraining()
await settle()
st = last('training_start')
assert.ok(Training.isActive() && step() === 1 && st.entry === 'home' && st.run_no === 2, '首页小按钮再进训练场：entry=home run_no=2')
Training.goto(5)
assert.ok(State.trainingLive.step === 5 && State.trainingLive.run === st.run_id, '存档记着第 5 站、run_id')
all.push(...T.events)
const g2 = T.newGame({ keepStore: true }) // 杀进程重进
await g2.boot()
e = last('training_step_end')
assert.ok(e && e.result === 'quit_app' && e.step === 5 && e.run_id === st.run_id, '下次启动补报第 5 站 step_end quit_app（同一个 run_id）')
en = last('training_end')
assert.ok(en && en.result === 'quit_app' && en.last_step === 5 && en.entry === 'home', '补报 training_end quit_app')
assert.ok(State.trainingLive === null && State.trainingRuns === 2, '补完清掉；进训练场次数读回 2')
assert.equal(Training.reportStale(), false, '不重复补')
console.log('  杀进程：下次启动补报 quit_app ✓')

// ================================================================ 8. 再练 → 收工 → 再练一遍；开工第 1 单
;({ cb, view } = wire(g2))
cb.onHomeTraining()
await settle()
Training.goto(15)
assert.equal(step(), 15)
cb.onSettle()
v = view()
assert.ok(v.popups.includes('result') && State.tutorialDone === true, '收工：训练完成')
e = last('training_step_end')
assert.ok(e.step === 15 && e.result === 'done', '第 15 站 step_end done')
en = last('training_end')
assert.ok(en.result === 'done' && en.last_step === 15 && en.steps_done === 1 && en.steps_skipped === 14, `training_end done：${JSON.stringify(en)}`)
assert.ok(last('milestone', p => p.type === 'training' && p.point === '训练完成' && p.key === 'done'), '里程碑：训练完成')
assert.equal(State.trainingLive, null, '收工清掉「正在练」')
cb.onResultRestart()
await settle()
st = last('training_start')
assert.ok(Training.isActive() && st.entry === 'restart' && st.first_run === false && st.run_no === 4, `再练一遍：${JSON.stringify(st)}`)
assert.equal(last('training_end').result, 'done', '上一轮收工时已经报过 done：再练一遍不重复报')
cb.onTrainExit()
await settle()
cb.onHomeMain('start', 'shack')
await settle()
if (g2.popups.isOpen('brief')) cb.onBriefBegin()
assert.ok(Contract.working() && Contract.def.id === 'shack')
assert.ok(last('milestone', p => p.type === 'new_user' && p.key === 'first_start' && p.point === '开工第1单'), '里程碑：开工第1单')
all.push(...T.events)
console.log('  再练 → 收工 done、里程碑「训练完成」、再练一遍 entry=restart、开工第1单 ✓')

// ================================================================ 9. 翻成百度统计：标签安全、不带 run_id / 中文
{
  const A = await load(['assets/scripts/Analytics'])
  A.resetAnalyticsForTest()
  const q = []
  globalThis.window = { _hmt: q }
  const store = new Map()
  A.startSession({ getItem: k => store.get(k) ?? null, setItem: (k, val) => store.set(k, val) })
  for (const [name, p] of all) A.logGameEvent(name, p)
  delete globalThis.window
  const evs = q.filter(c => c[0] === '_trackEvent')
  const keys = new Set(evs.map(c => `${c[1]}/${c[2]}`))
  for (const k of ['ui/tutorial_ask', 'training/start', 'training/step_end', 'training/end', 'training/target_restore', 'funnel/training', 'funnel/new_user']) {
    assert.ok(keys.has(k), '百度有 ' + k)
  }
  const bad = evs.filter(c => c.slice(1).some(x => (typeof x === 'string' && !/^[A-Za-z0-9_.:/-]*$/.test(x)) || (typeof x === 'number' && !Number.isInteger(x))))
  assert.deepEqual(bad, [], '标签只有安全字符、数值都是整数')
  assert.ok(!JSON.stringify(q).includes('att_'), '不报 run_id')
  const funnel = evs.filter(c => c[1] === 'funnel' && c[2] === 'training').map(c => c[3])
  assert.equal(funnel.length, new Set(funnel).size, '里程碑每个节点只报一次')
  console.log(`  百度统计：${evs.length} 条事件、标签安全；训练漏斗 ${funnel.length} 个节点（${funnel.slice(0, 3).join(' ')} …） ✓`)
}
console.log('game-training-restore：靶子复原 + 逐站埋点 全部通过')
