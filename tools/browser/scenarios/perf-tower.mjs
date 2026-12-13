// 爬塔 M3 整图层性能（TOWER-PLAN §8 M3 验收 ③：手机预览帧率 ≥30、同时可拆 ≤10 万格；这一轮先用 Mac 数据，真机之后主会话测）：
//   第 21 层（大地块）、第 41 层（厂区整图开局）、第 42 层（同图换层后、站在本块出生点）、第 61 层（小镇整图开局）、第 77 层（小镇夜班）各量一次：
//   District 栋数 / 激活 / 可拆格、绘制距离外关掉的代理 / 道具 / 冻结外观个数、按住出手 6 秒的帧率 / 每帧逻辑 / 引擎 JS、绘制次数 / 三角形、
//   「每帧 + gl.finish」、贴图显存 / 渲染缓冲 / JS 堆（量法同 perf.mjs；JS 堆另报强制 GC 后的数）；最后退回街边第 1 层再量一次 JS 堆（查泄漏）。
//   node tools/browser/run.mjs tools/browser/scenarios/perf-tower.mjs --gpu --size 844x390@3 --port 18583 --quality <high|mid|low>
// --set m5（爬塔 M5）：第 81 层（全城加固·厂区整图开局）、第 82 层（同图直达）、第 90 层（Boss·超高层烂尾工地，大地块）、第 100 层（Boss·钟楼主楼，厂区整图）、
//   第 117 层（全城加固·新村夜班）、第 120 层（Boss·钟楼广场，小镇整图）、第 121 层（无限第 1 圈开局·厂区）、第 161 层（无限第 2 圈·厂区，耐久 ×6.25）。
//   这些层直接跳（Tower.startFloor），塔存档里 reinforce_* / endless_* 没有拆平记录 = 整张图一栋不少（比顺着打上来的最坏）。
// 结果另存 perf-tower.json（--set m5 存 perf-tower-m5.json）。Mac + ANGLE Metal 无头 Chrome，不代表低端安卓。
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { until } from './_flow.mjs'
import { HOOK, MB, fps, mem } from './perf.mjs'

export default async function (t) {
  // 强制 GC（CDP HeapProfiler.collectGarbage）：JS 堆按真正还拿着的算，不算还没回收的垃圾
  const cdp = await t.page.target().createCDPSession()
  const gc = async () => { await cdp.send('HeapProfiler.collectGarbage'); await t.wait(300); await cdp.send('HeapProfiler.collectGarbage') }
  await t.init(HOOK)
  const wantQ = t.opt('quality', '')
  if (wantQ) await t.init(q => { try { localStorage.setItem('chailou233.v1.prefs', JSON.stringify({ quality: q })) } catch {} }, wantQ)
  await t.open()
  const bootMs = await t.ready(120000)
  await t.wait(2000)
  const q = await t.ev(() => globalThis.__chailou.world.quality || '')
  console.log(`画质：${q}`)
  const out = { size: `${t.viewport.width}x${t.viewport.height}@${t.viewport.deviceScaleFactor}`, quality: q, bootMs, steps: [] }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 180000, n)
  const towerStats = () => t.ev(() => {
    const c = globalThis.__chailou, d = c.district, w = c.world
    const cs = w.culler ? w.culler.stats() : { entries: 0, culled: 0 }
    return { slots: d.loaded() ? d.slots().length : 0, active: d.loaded() ? d.slots().filter(s => s.state === 'active').length : 0,
      frozen: d.loaded() ? d.slots().filter(s => s.state === 'frozen').length : 0,
      cells: d.loaded() ? d.activeCells() : 0, maxCells: d.loaded() ? d.stats().maxActive : 0, budget: d.budget,
      distEntries: cs.entries, distCulled: cs.culled, worldLoads: c.game.towerWorldLoads, night: !!w.night }
  })

  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  const set = t.opt('set', 'm3')
  await t.ev(best => { const c = globalThis.__chailou; c.towerSave.data.starter = 3; c.towerSave.data.best = best }, set === 'm5' ? 160 : 80)
  const runs = set === 'm5'
    ? [['第 81 层 全城加固·厂区整图开局（厂门区）', 81, false], ['第 82 层 全城加固·厂区同图直达（冷却塔）', 82, true],
      ['第 90 层 Boss·超高层烂尾工地（大地块）', 90, false], ['第 100 层 Boss·钟楼主楼（厂区整图）', 100, false],
      ['第 117 层 全城加固·新村夜班（小镇整图）', 117, false], ['第 120 层 Boss·钟楼广场（小镇整图）', 120, false],
      ['第 121 层 无限第 1 圈开局（厂门区）', 121, false], ['第 161 层 无限第 2 圈开局（厂门区）', 161, false]]
    : [['第 21 层 大地块（连廊双拼楼）', 21, false], ['第 41 层 厂区整图开局（厂门区）', 41, false], ['第 42 层 厂区同图换层（单身宿舍）', 42, true],
      ['第 61 层 小镇整图开局（镇口）', 61, false], ['第 77 层 小镇夜班（新村）', 77, false]]
  out.set = set
  for (const [name, n, viaTeleport] of runs) {
    const t0 = Date.now()
    if (viaTeleport) {
      // 同图换层：上一层通关、去下一层、直达
      await t.ev(() => { const c = globalThis.__chailou; c.towerWin() })
      await t.wait(400)
      await t.cb('onTowerCard', 'winNext')
      await t.wait(300)
      await t.cb('onTowerNext')
    } else {
      await t.ev(n => globalThis.__chailou.towerStart(n), n)
    }
    await waitFloor(n)
    const loadMs = Date.now() - t0
    // 等本层主楼建好（按栋激活分帧建）
    await until(t, () => {
      const c = globalThis.__chailou, src = c.towerTune.floorMeta(c.tower.displayFloor()).srcNo
      return c.district.plotSlots(src).filter(s => s.def.main && !s.def.keep).every(s => s.state === 'active' || s.state === 'frozen')
    }, 30000).catch(() => {})
    await t.wait(2500)
    const ts0 = await towerStats()
    const f = await fps(t, 6000)
    await t.wait(400)
    const ts1 = await towerStats()
    await t.shot(`perf-tower-f${n}`)
    const m0 = await mem(t)
    await gc()
    const m = await mem(t)
    m.jsBeforeGc = m0.js
    out.steps.push({ name, floor: n, loadMs, tower: ts1, mem: { ...m, tex: MB(m.tex), texMax: MB(m.texMax), rb: MB(m.rb), js: MB(m.js), jsTotal: MB(m.jsTotal) }, fps: f })
    console.log(`[${name}]（开打 ${loadMs} ms）District ${ts1.slots} 栋 · 激活 ${ts1.active} · 冻结 ${ts1.frozen} · 可拆 ${(ts1.cells / 10000).toFixed(1)} 万格（峰值 ${(ts1.maxCells / 10000).toFixed(1)} 万 / 预算 ${ts1.budget / 10000} 万）` +
      ` · 绘制距离登记 ${ts1.distEntries}、距离外关掉 ${ts1.distCulled}（出手前 ${ts0.distCulled}）· 整图装 ${ts1.worldLoads} 次${ts1.night ? ' · 夜班' : ''}` +
      `\n    帧率 ${f.fps}（rAF ${f.rafFps}，最慢一帧 ${f.worstFrameMs} ms）· 每帧逻辑中位 ${f.logicMedianMs} ms、最慢 ${f.logicMaxMs} ms · 引擎每帧 JS 中位 ${f.tickMedianMs} ms、95% ${f.tickP95Ms} ms` +
      `\n    绘制 ${f.draws} 次 · 三角形 ${f.tris} · 每帧 + gl.finish 中位 ${f.gpuMedianMs} ms、95% ${f.gpuP95Ms} ms` +
      `\n    贴图 ${MB(m.tex)}MB · 渲染缓冲 ${MB(m.rb)}MB · JS 堆 ${MB(m.js)}MB（强制 GC 前 ${MB(m.jsBeforeGc)}MB，总 ${MB(m.jsTotal)}MB）· 画布 ${m.canvas.join('x')}`)
  }
  // 退回街边第 1 层再量一次（整图卸掉之后 JS 堆回不回得来：查泄漏）
  await t.ev(() => globalThis.__chailou.towerStart(1))
  await waitFloor(1)
  await t.wait(2000)
  await gc()
  const mEnd = await mem(t)
  out.afterBackToStreet = { js: MB(mEnd.js), tex: MB(mEnd.tex) }
  console.log(`[回到第 1 层（街边）] 强制 GC 后 JS 堆 ${MB(mEnd.js)}MB · 贴图 ${MB(mEnd.tex)}MB`)
  await writeFile(join(t.outDir, set === 'm5' ? 'perf-tower-m5.json' : 'perf-tower.json'), JSON.stringify(out, null, 2))
}
