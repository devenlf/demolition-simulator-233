// 主循环整局（NullWorld）：主动技能 + 出手冷却（原版 2bf27d7）：
//   · 带 skill 的武器（超载蓝焰拆楼炮「奇点炮」）：电脑上出按钮（名字 / 冷却总长照 Config skill）、按 Q 放；手机上不出按钮，
//     触控面板给「技能」键（PadView.skill），按一下放（GameInput.press.skill），冷却中再按提示还剩几秒
//   · 不带 skill 的工具：没按钮、没技能键
//   · 合同模式的出手冷却在接单 / 自由拆 / 开合同板时清零（Tools.ResetContractCooldown）
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, newGameInput, toolbarIdsSafe } = T.M
const settle = async () => { await flush(); await flush(); await flush() }
const skillDef = State.toolDef('ad_plasma').skill
assert.ok(skillDef && skillDef.name === '奇点炮' && skillDef.cd === 10, 'Config：超载蓝焰拆楼炮带 skill')

async function start(mobile) {
  const g = T.newGame({ mobile })
  await g.boot()
  const glue = new UiGlue(g)
  const cb = glue.callbacks()
  const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))
  cb.onHomeMain('start', 'shack')
  await settle()
  if (g.popups.isOpen('brief')) cb.onBriefBegin()
  assert.ok(Contract.working())
  return { g, cb, view }
}
function frame(g, press) {
  const inp = newGameInput()
  inp.press = press
  g.update(1 / 60, inp, toolbarIdsSafe())
}

// ---------------------------------------------------------------- 电脑
{
  const { g, cb, view } = await start(false)
  let v = view()
  assert.equal(v.hud.ult, null, '羊角锤：没有技能按钮')
  assert.equal(v.pad.skill ?? null, null)
  g.debugApi().equipForce('ad_plasma')
  v = view()
  assert.deepEqual(v.hud.ult, { cd: 0, cdMax: 10, name: '奇点炮' }, '电脑：出技能按钮（名字 / 冷却总长照 Config skill）')
  T.run(g, 0.1, inp => { inp.keys.add('q') })
  assert.ok(g.ultCd > 9.5, '按 Q 放技能，冷却 10 秒')
  v = view()
  assert.ok(v.hud.ult.cd > 9 && v.hud.ult.cdMax === 10)
  // 出手冷却：接单 / 自由拆 / 开合同板清零
  g.tools.cds.set('__contract__', 3) // 合同模式那一份出手冷却（tools.ts CONTRACT_CD_KEY）
  cb.onPause(); cb.onPauseBoard()
  assert.equal(g.tools.cooldownOf(), 0, '开合同板：出手冷却清零')
  cb.onPopupClose('board')
  g.tools.cds.set('__contract__', 3) // 合同模式那一份出手冷却（tools.ts CONTRACT_CD_KEY）
  g.freeMode()
  assert.equal(g.tools.cooldownOf(), 0, '自由拆：出手冷却清零')
  g.tools.cds.set('__contract__', 3) // 合同模式那一份出手冷却（tools.ts CONTRACT_CD_KEY）
  await g.requestStart('shack')
  await settle()
  assert.equal(g.tools.cooldownOf(), 0, '接单：出手冷却清零')
  console.log('  电脑：技能按钮、Q 放、冷却；接单 / 自由拆 / 开合同板清出手冷却 ✓')
}

// ---------------------------------------------------------------- 手机
{
  const { g, view } = await start(true)
  g.debugApi().equipForce('ad_plasma')
  let v = view()
  assert.equal(v.hud.ult, null, '手机：不出技能按钮（由触控面板的技能键负责）')
  assert.deepEqual(v.pad.skill, { name: '奇点炮', icon: 'tool_ad_plasma', cd: 0, cdMax: 10 }, '触控面板给「技能」键')
  frame(g, { skill: true })
  assert.ok(g.ultCd > 9.5, '按技能键放技能')
  frame(g, { skill: true })
  assert.match(g.hud.log.at(-1).text, /^充能中，还剩\d+秒$/, '冷却中再按：提示还剩几秒')
  v = view()
  assert.ok(v.pad.skill.cd > 9)
  g.debugApi().equipForce('sledge')
  assert.equal(view().pad.skill, null, '换成不带技能的工具：技能键收起')
  console.log('  手机：技能键、按一下放、冷却提示、换工具收起 ✓')
}
console.log('game-skill：主动技能（电脑按钮 / 手机技能键）+ 出手冷却清零 全部通过')
