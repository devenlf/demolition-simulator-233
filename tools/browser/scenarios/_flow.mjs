// 场景脚本共用的几步（都走界面回调 / 调试口 globalThis.__chailou，和玩家点按钮是同一条路）。不是场景本身（文件名带下划线）。

/** 当前状态一行字：弹窗、合同阶段 */
export const status = t => t.ev(() => {
  const c = globalThis.__chailou
  return { popups: c.game.popups.list(), contract: c.contract.state, id: c.contract.def ? c.contract.def.id : null }
})

/** 等到 cond（页面里执行）为真 */
export async function until(t, cond, timeout = 60000, arg) {
  await t.page.waitForFunction(cond, { timeout, polling: 200 }, arg)
}

/**
 * 从首页接某一单并开工（合同板 → 合同书 → 盖章开工），等场地装好。
 * unlock = 测试口全解锁（不用先打通前面的单；新手期广告保护也一起关掉）
 */
export async function enterContract(t, id, { unlock = true } = {}) {
  if (unlock) await t.ev(() => { globalThis.__chailou.state.unlockAll = true })
  await t.cb('onHomeBoard')
  await t.wait(500)
  await t.cb('onBoardPick', id)
  await t.wait(400)
  // 合同板第一次点是选中，第二次才打开合同书
  if (!(await t.ev(() => globalThis.__chailou.game.popups.list().includes('brief')))) await t.cb('onBoardPick', id)
  await until(t, () => globalThis.__chailou.game.popups.list().includes('brief'), 60000)
  await t.wait(800)
  await t.cb('onBriefBegin')
  await until(t, want => {
    const c = globalThis.__chailou
    return c.contract.def && c.contract.def.id === want && c.contract.working() && c.game.popups.list().length === 0
  }, 90000, id)
}

/** 站到主楼正前方（≈ play.mjs 走到墙前），朝墙 */
export const faceMain = t => t.ev(() => {
  const c = globalThis.__chailou, g = c.game, m = g.site.main
  if (!m) return false
  const [x0, , z0, x1] = m.bounds()
  g.player.teleport((x0 + x1) / 2 - 1.5, z0 + 0.6, 0)
  g.player.yaw = 0; g.player.pitch = 12
  return true
})

/** 大地块（第三章起）：站到主楼前 9 米（≈ play.mjs 第三章那一段） */
export const faceDistrict = t => t.ev(() => {
  const c = globalThis.__chailou, g = c.game
  const slots = c.district.slots()
  if (!slots.length) return false
  const s = slots.find(s => s.def.main) || slots[0]
  g.player.teleport((s.x0 + s.x1) / 2, s.z0 - 9, 0)
  g.player.yaw = 0; g.player.pitch = -4
  return true
})

/** 按住出手 ms 毫秒 */
export async function hit(t, ms) {
  await t.ev(() => { globalThis.__chailou.hold(true) })
  await t.wait(ms)
  await t.ev(() => { globalThis.__chailou.hold(false) })
}

/** 模拟切到后台（233 App 切走 / 锁屏）：visibilityState = hidden + visibilitychange + pagehide；back = true 再切回来 */
export async function background(t, back = false) {
  await t.ev(hidden => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.dispatchEvent(new Event('visibilitychange'))
    if (hidden) window.dispatchEvent(new Event('pagehide'))
    else window.dispatchEvent(new Event('pageshow'))
  }, !back)
}
