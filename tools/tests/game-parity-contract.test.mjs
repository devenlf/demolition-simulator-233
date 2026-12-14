// 主循环整局（NullWorld）：2026-12-14 对照原版 1.0.30 合同模式的几处修正（port/parity）：
//   1. 达标那一帧不再多报 contract_timeout（只在超时救援 / 超时收工时报）
//   2. Esc 碰到验收单 / 超时救援不响应（原版 HandleKeys 第 4395–4417 行）
//   3. 「金币不够」打开时钱不够（按钮是「知道了」），开着时钱凑够了，点「知道了」只关掉、不买（原版 ShortPanel.Ok）
//   4. 工具棚买到：先换上、后出「买到 X」（原版 onShopTool 的顺序，换工具的提示不再盖掉购买提示）
//   5. 验收单「回合同板」≈ toggleBoard：合同工具冷却复位
import assert from 'node:assert/strict'
import { loadGame, flush } from './_game.mjs'

const T = await loadGame()
const { State, Contract, UiGlue, Flow, Run } = T.M
const g = T.newGame()
await g.boot()
const glue = new UiGlue(g)
const cb = glue.callbacks()
const view = () => glue.build((x, y, z) => g.world.worldToScreen(x, y, z))

// 开第 1 单
let v = view()
cb.onHomeMain(v.home.mainMode, v.home.contractId)
await flush()
cb.onStamp(true)
cb.onBriefBegin()
assert.equal(Contract.state, 'work')

// 1. 达标那一帧不报超时
{
  const orig = Flow.frame
  Flow.frame = (dt, paused) => ({ ...orig.call(Flow, dt, paused), event: 'reached' })
  T.events.length = 0
  T.run(g, 1 / 60)
  Flow.frame = orig
  assert.ok(!T.events.some(([e]) => e === 'contract_timeout'), `达标不报 contract_timeout：${JSON.stringify(T.events.map(e => e[0]))}`)
}

// 2. Esc：验收单 / 超时救援开着不响应；工具棚照旧关
{
  g.popups.open('overtime')
  g.handleKeys(new Set(['escape']), [])
  assert.ok(g.popups.isOpen('overtime') && Contract.state === 'work', 'Esc 不会把超时救援当成违约结算')
  g.popups.close('overtime')
  g.popups.open('result')
  g.handleKeys(new Set(['escape']), [])
  assert.ok(g.popups.isOpen('result'), 'Esc 不关验收单')
  g.popups.close('result')
  g.openShop()
  g.handleKeys(new Set(['escape']), [])
  assert.ok(!g.popups.isOpen('shop'), 'Esc 照旧关工具棚')
}

// 3. 「金币不够」：打开时不够、开着时凑够 → 点「知道了」不买
{
  v = view()
  const locked = v.hud.tools.filter(t => t.state === 'locked' && t.price > 0).sort((a, b) => a.price - b.price)
  assert.ok(locked.length >= 2, `本单工具栏有没买的工具：${JSON.stringify(v.hud.tools.map(t => [t.id, t.state, t.price]))}`)
  const id = locked[0].id
  const price = Run.toolPrice(id)
  globalThis.__shopPick = locked[1].id
  State.coins = Math.max(0, price - 50)
  g.openShort(id)
  v = view()
  assert.ok(v.short, '弹出金币不够')
  State.coins = price + 100
  cb.onShortOk()
  assert.ok(!State.owned[id], '打开时是「知道了」：开着时钱凑够了也不买')
  assert.equal(State.coins, price + 100, '没扣钱')
  assert.ok(!g.popups.isOpen('short'))
  // 打开时就够：「花 X 买下」照常买
  g.openShort(id)
  v = view()
  if (v.short) {
    cb.onShortOk()
    assert.ok(State.owned[id], '打开时钱够：花 X 买下')
    assert.equal(State.tool, id, '买下就换上')
  }
}

// 4. 工具棚买到：最后一条提示是「买到 X」
{
  const id = globalThis.__shopPick
  const price = Run.toolPrice(id)
  if (price !== undefined && !State.owned[id]) {
    State.coins = price + 10
    g.openShop()
    cb.onShopTool(id)
    assert.ok(State.owned[id], '工具棚买到')
    assert.equal(State.tool, id, '买到就换上')
    const last = g.hud.log[g.hud.log.length - 1]
    assert.equal(last.text, '买到' + State.toolDef(id).name, `换工具的提示在前，最后是购买提示：${last.text}`)
    g.popups.close('shop')
  }
}

// 5. 验收单「回合同板」：合同工具冷却复位
{
  let reset = 0
  const orig = g.tools.resetContractCooldown
  g.tools.resetContractCooldown = function (...a) { reset++; return orig.apply(this, a) }
  g.popups.open('result')
  cb.onResultBoard()
  g.tools.resetContractCooldown = orig
  assert.equal(reset, 1, '回合同板时复位合同工具冷却（≈ toggleBoard）')
  assert.ok(g.popups.isOpen('board') && !g.popups.isOpen('result'), '验收单收起、合同板打开')
}

console.log('game-parity-contract：达标不报超时、Esc 不碰验收单 / 超时救援、「知道了」不误买、买到提示在换工具之后、回合同板复位冷却 全部通过')
