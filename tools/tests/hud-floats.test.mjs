// 金币飘字（原版 cb0e447 → 935aaf6 → 2c5f424 后的 2bf27d7 Hud.Float / Hud.Update 飘字段，所有模式都生效）：
//   0.3 秒内同类（纯「+N」/ 同名家具 / 箱子）、世界 6 米内、屏幕 max(80, 屏高 15%) 内的合并成一条，位置换成最新命中点、t 不回退、
//   总寿命封顶 1.6 秒；名字不同不合并；暴击 / 现金 / 非金色 / 26 号大字不合并；同屏普通金币最多 4 条，再来的并进唯一一条汇总「+N」，
//   箱子奖励（24 号字）不算在 4 条里；摆位置时任意两条不重叠、避开准星旁的连击字、夹在屏幕上下 78 以内；16 个槽。
// 对照原版 Dev/tower_m2_test 的 R1 / X2 和 tower_m5pre_test 的同屏上限检查（那边跑 Urho UI，这里直接跑 main/hud-state.ts）。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const { HudState, parseCoinFloat } = await load(['assets/scripts/main/hud-state'])

// 正交「相机」：世界 x / y → 屏幕（1 米 = 40 基准像素），屏幕 1150×531
const W = 1150, H = 531
const toScreen = (x, y, z) => (z < 0 ? null : { x: W / 2 + x * 40, y: H / 2 - (y - 1.6) * 40 })
const P = (x, y = 1.6, z = 2) => ({ x, y, z })
function frame(h, dt = 1 / 60) {
  h.update(dt)
  return h.project(toScreen, { scale: 1, w: W, h: H }).floats
}
const shown = fl => fl.filter(f => f.visible)

// ---------------------------------------------------------------- 识别
assert.deepEqual(parseCoinFloat('+120', 'gold', 20), ['plain', '', 120])
assert.deepEqual(parseCoinFloat('木椅 +1,200', 'gold', 20), ['named:木椅', '木椅', 1200])
assert.deepEqual(parseCoinFloat('保险柜 +300', 'gold', 24), ['crate:保险柜', '保险柜', 300])
assert.equal(parseCoinFloat('暴击×2 +80', 'gold', 24), null, '暴击不合并')
assert.equal(parseCoinFloat('现金 +50', 'gold', 24), null, '保险箱现金不合并')
assert.equal(parseCoinFloat('小车 +500', 'gold', 26), null, '26 号大字（车）不合并')
assert.equal(parseCoinFloat('+30', 'rgb(255,120,60)', 20), null, '非金色不合并')
assert.equal(parseCoinFloat('工期 +60 秒', 'gold', 20), null)
assert.equal(parseCoinFloat('电费 -3', 'warn', 15), null)

// ---------------------------------------------------------------- 0.3 秒内合并
{
  const h = new HudState()
  frame(h)
  h.float(P(0), '+100', 'gold', 20)
  frame(h, 0.1)
  h.float(P(0.5), '+50', 'gold', 20)
  let fl = shown(frame(h, 0.01))
  assert.equal(fl.length, 1, '0.3 秒内、离得近：合并成一条')
  assert.equal(fl[0].text, '+150')
  assert.equal(fl[0].size, 22, '合并后至少 22 号字')
  // 名字不同不合并，同名合并保留名字
  h.float(P(1), '木椅 +20', 'gold', 20)
  h.float(P(1), '木椅 +30', 'gold', 20)
  h.float(P(1), '台灯 +40', 'gold', 20)
  fl = shown(frame(h, 0.01))
  assert.deepEqual(fl.map(f => f.text).sort(), ['+150', '台灯 +40', '木椅 +50'].sort())
  // 过了 0.3 秒合并窗口：不再并
  frame(h, 0.35)
  h.float(P(0), '+5', 'gold', 20)
  fl = shown(frame(h, 0.01))
  assert.ok(fl.some(f => f.text === '+5'), '超过 0.3 秒：新起一条')
  // 离得远（世界 > 6 米）不合并
  const h2 = new HudState()
  frame(h2)
  h2.float(P(-8), '+1', 'gold', 20)
  h2.float(P(8), '+2', 'gold', 20)
  assert.equal(shown(frame(h2, 0.01)).length, 2, '离得远不合并')
}

// ---------------------------------------------------------------- 总寿命封顶 1.6 秒；1.25 秒后不再往老的上并
{
  const h = new HudState()
  frame(h)
  h.float(P(0), '+1', 'gold', 20)
  for (let i = 0; i < 12; i++) { h.update(0.1); h.project(toScreen); h.float(P(0), '+1', 'gold', 20) }   // 每 0.1 秒并一次，到 1.2 秒
  assert.deepEqual(h.activeFloats(), ['+13'], '一直在并：还是一条')
  h.update(0.1); h.project(toScreen)
  h.float(P(0), '+1', 'gold', 20)   // 1.3 秒：老的那条过了 1.25 秒不再收
  assert.deepEqual(h.activeFloats().sort(), ['+1', '+13'])
  for (let i = 0; i < 4; i++) { h.update(0.1); h.project(toScreen) }
  assert.deepEqual(h.activeFloats(), ['+1'], '老的那条 1.6 秒到点消失（一直合并也一样）')
}

// ---------------------------------------------------------------- 同屏普通金币最多 4 条 + 汇总；箱子不算
{
  const h = new HudState()
  frame(h)
  // 8 个不同名字的家具（不会互相合并），隔得远
  for (let i = 0; i < 8; i++) h.float(P(-14 + i * 4, 1.6 + (i % 3)), `家具${i} +10`, 'gold', 20)
  h.float(P(0, 3), '保险柜 +500', 'gold', 24) // 箱子奖励
  const fl = shown(frame(h, 0.01))
  const regular = fl.filter(f => /^家具/.test(f.text))
  const summary = fl.filter(f => /^\+\d/.test(f.text))
  assert.equal(regular.length, 4, '同屏普通金币飘字最多 4 条')
  assert.equal(summary.length, 1, '再来的并进唯一一条汇总')
  assert.equal(summary[0].text, '+40', '汇总 = 后 4 个的合计')
  assert.ok(fl.some(f => f.text === '保险柜 +500'), '箱子奖励不算在 4 条里、单独显示')
  // 非金币飘字不受限
  h.float(P(2), '要塌了！×80', 'warn', 26)
  assert.ok(shown(frame(h, 0.01)).some(f => f.text.startsWith('要塌了')))
}

// ---------------------------------------------------------------- 摆位置：不重叠、避开连击字、夹在屏幕里
{
  const h = new HudState()
  h.combo = 12
  frame(h)
  // 一堆字挤在准星附近（同一点）
  for (let i = 0; i < 10; i++) h.float(P(0.6, 1.4), `碎片${i}`, 'white', 18)
  h.float(P(0, 9), '屋顶 +5', 'gold', 20) // 很高：要夹到上边 78 以下
  const fl = shown(frame(h, 0.01))
  assert.ok(fl.length >= 9, `挤在一起也尽量都摆下：${fl.length}`)
  const boxes = fl.map(f => {
    const [w, hh] = h.measureFloat(f.text, f.size)
    return { x0: f.x - w * f.scale / 2, x1: f.x + w * f.scale / 2, y0: f.y - hh * f.scale / 2, y1: f.y + hh * f.scale / 2, t: f.text }
  })
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const ov = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
      assert.ok(!ov, `飘字重叠：${a.t} / ${b.t}`)
    }
  }
  // 连击字框：左上 (W/2+31, H/2-17)
  const [cw, ch] = h.measureFloat('连击 ×12', Math.max(18, Math.min(26, 16 + 12 * 0.25)))
  const combo = { x0: W / 2 + 31, x1: W / 2 + 31 + cw, y0: H / 2 - 17, y1: H / 2 - 17 + ch }
  for (const b of boxes) assert.ok(!(b.x0 < combo.x1 && combo.x0 < b.x1 && b.y0 < combo.y1 && combo.y0 < b.y1), `压到连击字：${b.t}`)
  for (const b of boxes) assert.ok(b.y0 >= Math.max(78, H * 0.145) - 0.5 && b.y1 <= H - 78 + 0.5, `出了上下 78：${b.t}`)
  for (const b of boxes) assert.ok(b.x0 >= 11.5 && b.x1 <= W - 11.5, `出了左右 12：${b.t}`)
}

// ---------------------------------------------------------------- 16 个槽：满了顶掉最老的（汇总那条不顶）
{
  const h = new HudState()
  frame(h)
  for (let i = 0; i < 20; i++) { h.float(P(i - 10, 2), `字${i}`, 'white', 18); frame(h, 0.01) }
  assert.equal(h.activeFloats().length, 16)
  assert.ok(h.activeFloats().includes('字19') && !h.activeFloats().includes('字0'), '顶掉最老的')
}

console.log('hud-floats ok：金币飘字识别 / 0.3 秒合并 / 1.6 秒封顶 / 同屏 4 条 + 汇总（箱子不算）/ 不重叠·避开连击字·夹在屏幕里 / 16 槽')
