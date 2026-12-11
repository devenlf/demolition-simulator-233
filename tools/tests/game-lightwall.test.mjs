// 主循环整局（NullWorld）：拆除区光墙（原版 bf6a7dc Game/LightWall.lua）和顶部合同条收起（原版 427fb63 Hud.SetContractMini）。
//   光墙：街边单 / 首页背景的场地沿警示带立一圈（归属 site，门口留空、每面写「拆除区」）；设置·画面里的开关立刻全藏 / 全显示、记进偏好，
//   关着时新建的光墙也藏着；进大地块（#39）只剩大地块那一圈（归属 level），街边单的忘掉并删掉；离开大地块再忘掉 level 那一圈。
//   和原版 Dev/ui_theme_test 第 22 帧、ch3_contract_test #39 新加的检查对应（那边看节点，这边看渲染句柄）。
//   合同条：收起 / 展开记进偏好（只在变了时存），收起时收工结算、免耗材补给条照常给。
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, Prefs, PREFS_KEY, CONTRACTS } = T.M
const settle = async () => { await flush(); await flush(); await flush() }

function wire(g) {
  const glue = new UiGlue(g)
  return { cb: glue.callbacks(), view: () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z)) }
}
/** 还挂着的光墙句柄（NullWorld） */
function walls(g, owner) {
  const out = []
  for (const h of g.world.handles.values()) if (h.kind === 'lightWall' && !h.removed && (!owner || h.info.owner === owner)) out.push(h)
  return out
}
const prefsSaved = () => JSON.parse(T.store.get(PREFS_KEY) || '{}')

Prefs._resetForTest()

// ---------------------------------------------------------------- 街边单：一圈光墙、设置开关
{
  const g = T.newGame()
  await g.boot()
  const { cb, view } = wire(g)
  // 首页背景就是第 1 单的场地：已经围上
  let site = walls(g, 'site')
  assert.equal(site.length, 1, '首页背景的场地有一圈光墙')
  assert.equal(g.lightWalls.list.length, 1)
  cb.onHomeMain('start', null)
  await settle()
  cb.onBriefBegin()
  T.run(g, 0.1)
  assert.equal(Contract.def.id, 'shack')
  site = walls(g, 'site')
  assert.equal(site.length, 1, '换场地：旧的忘掉，本单一圈')
  const w = site[0]
  assert.ok(w.info.edges >= 4 && w.info.texts >= 3, `四面都围上（门口留空），每面写「拆除区」：${w.info.edges} 段 ${w.info.texts} 个字`)
  assert.equal(w.visible, true, '默认显示')
  const e = g.lightWalls.list[0]
  // 和警示条同一个矩形、南边门口不立墙
  const [x0, z0, x1, z1] = e.rect
  const south = e.geom.edges.filter(ed => ed[0] && ed[1] === z0)
  assert.equal(south.length, 2, '南边门口两侧各一段')
  assert.ok(south[0][3] < (x0 + x1) / 2 && south[1][2] > (x0 + x1) / 2, '门口在正中')
  assert.ok(e.geom.texts.every(t => t[1] === 1.7), '字在 1.7 米高')

  // 设置 → 画面 → 拆除区光墙：关 → 立刻藏起来、记进偏好；开 → 立刻显示
  g.openSettings()
  let v = view()
  assert.equal(v.settings.lightWall, true, '设置里开关默认开')
  cb.onSetting('lightWall', false)
  v = view()
  assert.equal(w.visible, false, '关掉：光墙立刻藏起来')
  assert.equal(Prefs.lightWall, false)
  assert.equal(prefsSaved().lightWall, false, '记进偏好文件')
  assert.equal(v.settings.lightWall, false)
  cb.onSetting('lightWall', true)
  assert.equal(w.visible, true, '再打开：立刻显示')
  assert.equal(prefsSaved().lightWall, true)

  // 关着的时候新建的光墙也藏着（换单）
  cb.onSetting('lightWall', false)
  cb.onPopupClose('settings')
  await g.requestStart('bungalow')
  cb.onBriefBegin()
  T.run(g, 0.1)
  site = walls(g, 'site')
  assert.equal(site.length, 1)
  assert.notEqual(site[0], w, '换了一单：新的一圈')
  assert.equal(w.removed, true, '上一单的光墙删掉了')
  assert.equal(site[0].visible, false, '开关关着：新建的光墙也藏着')
  cb.onSetting('lightWall', true)
  assert.equal(site[0].visible, true)
  console.log(`  街边单：一圈光墙（${w.info.edges} 段、${w.info.texts} 个「拆除区」）、设置开关立刻生效并记进偏好、换单删旧建新 ✓`)
}

// ---------------------------------------------------------------- 大地块：#39 一圈（level），街边单的忘掉；离开大地块再忘掉
{
  const g = T.newGame()
  State.unlockAll = true
  await g.boot()
  const { cb } = wire(g)
  assert.equal(walls(g, 'site').length, 1)
  const id = Object.keys(CONTRACTS).find(k => CONTRACTS[k].level === 39)
  await g.requestStart(id)
  cb.onBriefBegin()
  T.run(g, 0.1)
  const lv = walls(g, 'level')
  assert.equal(walls(g, 'site').length, 0, '进大地块：街边单的光墙已经忘掉')
  assert.equal(lv.length, 1, '#39 拆除区有一圈光墙')
  assert.ok(lv[0].info.edges >= 3, '#39 光墙至少三面')
  assert.equal(g.lightWalls.list.length, 1)
  // 回街边单：大地块那一圈忘掉
  await g.requestStart('shack')
  cb.onBriefBegin()
  T.run(g, 0.1)
  assert.equal(walls(g, 'level').length, 0, '离开大地块：level 那一圈删掉')
  assert.equal(walls(g, 'site').length, 1)
  State.unlockAll = false
  console.log(`  大地块 #39：一圈光墙（${lv[0].info.edges} 段、${lv[0].info.texts} 个字），进出时街边 / 大地块的各自忘掉 ✓`)
}

// ---------------------------------------------------------------- 顶部合同条收起 / 展开（原版 427fb63）
{
  Prefs._resetForTest()
  const g = T.newGame()
  await g.boot()
  const { cb, view } = wire(g)
  await g.requestStart('shack')
  cb.onBriefBegin()
  T.run(g, 0.1)
  let v = view()
  assert.equal(v.hud.contractMini, false, '默认展开')
  T.store.delete(PREFS_KEY)
  cb.onContractMini(true)
  v = view()
  assert.equal(v.hud.contractMini, true, '点「收起」：收起成一行')
  assert.equal(prefsSaved().hudMini, true, '记进偏好')
  T.store.set(PREFS_KEY, 'marker')
  cb.onContractMini(true)
  assert.equal(T.store.get(PREFS_KEY), 'marker', '没变不重复存')
  Prefs.save()
  // 收起时到线了照样出「收工结算」（≈ ui_theme_test 第 23 帧）：数据层照给，界面收起时只藏标题 / 进度条 / 耗材 / 特殊说明
  for (const w of g.walls) if (!w.protected) w.solid = 0
  T.run(g, 0.2)
  v = view()
  assert.equal(v.hud.contract.reached, true, '收起时到线了照样出「收工结算」')
  // 重开游戏照旧收起
  Prefs._resetForTest()
  assert.equal(Prefs.hudMini, false)
  Prefs.load()
  assert.equal(Prefs.hudMini, true, '收起状态存进偏好文件，读回来还是收起')
  cb.onContractMini(false)
  assert.equal(view().hud.contractMini, false, '点那一行：展开')
  assert.equal(prefsSaved().hudMini, false, '展开也记进偏好')
  console.log('  合同条收起 / 展开记进偏好、收起时照样出收工结算 ✓')
}

console.log('game-lightwall：拆除区光墙（街边单 / 大地块 / 设置开关）、合同条收起 全部通过')
