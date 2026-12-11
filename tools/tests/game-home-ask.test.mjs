// 主循环整局（NullWorld）：新玩家第一次进首页问「要不要开始新手教程」（原版 bf6a7dc：Home.lua ask_ / ShouldAskTutorial / AnswerTutorial，
// State.tutorialAsked 进存档）。流程照原版 Dev/home_test.lua 新加的那几条：
//   第一次进首页问；没答就去合同板再回首页还问；「先不用」→ 记成问过、留在首页、再进首页 / 重开游戏都不问；
//   清档后又是新玩家再问；「开始新手教程」→ 记成问过、直接进训练场；
//   有活在干（主按钮「继续施工」）、测试全开时不问。
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, SAVE_KEY } = T.M
const settle = async () => { await flush(); await flush(); await flush() }

function wire(g) {
  const glue = new UiGlue(g)
  const cb = glue.callbacks()
  const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
  return { cb, view }
}
const saved = () => JSON.parse(T.store.get(SAVE_KEY) || '{}')

// ---------------------------------------------------------------- 新玩家：第一次进首页问；去合同板再回来还问；「先不用」
{
  const g = T.newGame()
  await g.boot()
  const { cb, view } = wire(g)
  let v = view()
  assert.equal(v.page, 'home')
  assert.equal(v.home.mainMode, 'start')
  assert.equal(v.home.askTutorial, true, '新玩家第一次进首页：问要不要先玩新手教程')
  assert.equal(State.tutorialAsked, false)

  // 没答就点了合同板（原版 ask 盖着首页，测试里直接调）：合同板 ✕ 回首页还问
  cb.onHomeBoard()
  v = view()
  assert.ok(v.popups.includes('board'))
  cb.onPopupClose('board')
  v = view()
  assert.equal(v.page, 'home')
  assert.equal(v.home.askTutorial, true, '没回答过：回首页还问')

  // 「先不用，直接开工」：记成问过（写进存档）、留在首页
  cb.onHomeTutorialAnswer(false)
  await settle()
  v = view()
  assert.equal(State.tutorialAsked, true)
  assert.equal(v.home.askTutorial, false, '点「先不用」：关掉')
  assert.equal(v.page, 'home', '留在首页')
  assert.equal(Contract.working(), false, '不进训练场')
  assert.equal(saved().tutorialAsked, true, '「问过」写进存档')
  assert.ok(T.events.some(([e, p]) => e === 'home_click' && p.button === 'tutorial_ask_no'), '记一笔点击 tutorial_ask_no')

  // 再进首页、重开游戏都不问
  g.openHome()
  assert.equal(view().home.askTutorial, false, '问过了：再进首页不问')
  const g2 = T.newGame({ keepStore: true })
  await g2.boot()
  assert.equal(State.tutorialAsked, true, '读档读回「问过」')
  assert.equal(wire(g2).view().home.askTutorial, false, '重开游戏不再问')

  // 清档：又是新玩家，再问；「开始新手教程」→ 直接进训练场
  const w2 = wire(g2)
  await g2.resetProgress()
  let v2 = w2.view()
  assert.equal(State.tutorialAsked, false, '清档清掉「问过」')
  assert.equal(saved().tutorialAsked, undefined, '没问过不写这个字段（同原版 tutorialAsked or nil）')
  assert.equal(v2.home.askTutorial, true, '清档后再问要不要先玩新手教程')
  w2.cb.onHomeTutorialAnswer(true)
  await settle()
  v2 = w2.view()
  assert.equal(State.tutorialAsked, true, '点「开始新手教程」：记成问过')
  assert.equal(Contract.def && Contract.def.id, 'training', '点「开始新手教程」：进新手训练场')
  assert.equal(v2.page, 'play', '首页关掉')
  assert.ok(T.events.some(([e, p]) => e === 'home_click' && p.button === 'tutorial_ask_yes'), '记一笔点击 tutorial_ask_yes')
  console.log('  首页问新手教程：第一次问、回来还问、先不用、重开不问、清档再问、开始教程进训练场 ✓')
}

// ---------------------------------------------------------------- 有活在干（继续施工）不问；测试全开不问
{
  const g = T.newGame()
  await g.boot()
  const { cb, view } = wire(g)
  assert.equal(view().home.askTutorial, true)
  cb.onHomeMain('start', null)    // 新玩家点「开始拆楼」直接接第 1 单（没回答提问）
  await settle()
  assert.equal(Contract.def.id, 'shack')
  cb.onBriefBegin()
  T.run(g, 0.2)
  assert.equal(Contract.working(), true)
  cb.onPause()
  cb.onPauseHome()
  let v = view()
  assert.equal(v.page, 'home')
  assert.equal(v.home.mainMode, 'continue')
  assert.equal(v.home.askTutorial, false, '主按钮是「继续施工」：不问')
  assert.equal(State.tutorialAsked, false, '没问过（下次空着手进首页还会问）')

  const g2 = T.newGame()
  await g2.boot()
  const w2 = wire(g2)
  assert.equal(w2.view().home.askTutorial, true)
  State.unlockAll = true
  assert.equal(w2.view().home.askTutorial, false, '测试全开：不问')
  State.unlockAll = false
  console.log('  继续施工 / 测试全开时不问 ✓')
}

console.log('game-home-ask：首页第一次问要不要开始新手教程 全部通过')
