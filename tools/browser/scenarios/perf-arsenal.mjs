// 爬塔 M4a 超武满屏特效性能（同 perf.mjs 的量法：引擎出帧 / rAF、每帧逻辑、引擎每帧 JS、绘制次数 / 三角形、每帧 + gl.finish、显存、JS 堆）：
//   第 21 层大地块（楼多、塌方大）站在最大那栋楼前，5 把超武都 Lv30，各按住打 6 秒：
//     集束枪（连射粘弹 → 连环引爆，特效 + 粘弹模型最多）、链锤（6 跳电弧 + 每 5 击天雷）、链枷（按住 / 松手交替：双球横扫 + 收回冲击波）、
//     轨道炮（蓄满 / 松手交替：贯穿隧道 + 横切 + 末端爆裂）、打桩机（抽底塌方 + 两次余震）；
//   另记这段时间里 TowerFx 可见实例峰值、超武自带节点峰值、分帧队列长度峰值、每帧掉落格数峰值（≤ 3000）。
//   node tools/browser/run.mjs tools/browser/scenarios/perf-arsenal.mjs --gpu --size 844x390@3 --port 18533 --quality <high|mid|low>
// --set m4b（爬塔 M4b）：黑洞 / 空袭 / 龙卷风 / 核爆都 Lv30，各打 6 秒满屏大招——每 0.6 秒清冷却再放一次大招（黑洞 / 龙卷风场上最多 2 个，
//   空袭信标 / 核爆叠着放），同时按住普攻（每 0.25 秒清出手冷却）；另记 M4b 特效节点实例峰值（并进 drawFx('towerfx') 的那部分）。
// 本机（Mac + ANGLE Metal）的数，不代表手机；结果另存 perf-arsenal.json。
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HOOK, MB, mem, fps } from './perf.mjs'
import { until } from './_flow.mjs'

export default async function (t) {
  await t.init(HOOK)
  const wantQ = t.opt('quality', '')
  if (wantQ) await t.init(q => { try { localStorage.setItem('chailou233.v1.prefs', JSON.stringify({ quality: q })) } catch {} }, wantQ)
  await t.open()
  await t.ready(120000)
  await t.wait(1500)
  const q = await t.ev(() => globalThis.__chailou.world.quality || '')
  console.log(`画质：${q}`)
  const out = { size: `${t.viewport.width}x${t.viewport.height}@${t.viewport.deviceScaleFactor}`, quality: q, runs: [] }
  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(300)
  await t.cb('onHomeTower')
  await until(t, () => { const c = globalThis.__chailou; return c.tower.active() && c.contract.working() && !c.game.tower.loadingText }, 90000)
  const M4B = t.opt('set', '') === 'm4b'
  const IDS = M4B ? ['black_hole', 'airstrike', 'tornado', 'nuke'] : ['cluster_gun', 'chain_hammer', 'flail', 'railgun', 'quake_piler']
  await t.ev(ids => { const c = globalThis.__chailou; for (const id of ids) { c.towerOwn(id); c.towerSetWeaponLevel(id, 30) } c.towerSave.data.best = 100; c.towerSetCoins(99999) }, IDS)
  const PLAN = {
    cluster_gun: { dist: 7, pump: null }, chain_hammer: { dist: 6, pump: null }, flail: { dist: 2.4, pump: [600, 400] },
    railgun: { dist: 8, pump: [900, 350] }, quake_piler: { dist: 2.5, pump: null },
    black_hole: { dist: 7, pump: null, ult: true }, airstrike: { dist: 9, pump: null, ult: true }, tornado: { dist: 8, pump: null, ult: true }, nuke: { dist: 11, pump: null, ult: true },
  }
  for (const id of IDS) {
    await t.ev(() => { globalThis.__chailou.towerStart(21) })
    await until(t, () => { const c = globalThis.__chailou; return c.contract.def && c.contract.def.id === 'tower_f21' && c.contract.working() && !c.game.tower.loadingText }, 90000)
    await t.ev(id => globalThis.__chailou.tower.equipWeapon(id), id)
    await until(t, id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, 20000, id)
    // 站到本层最大那栋楼跟前（等按栋激活）、对准
    const p = PLAN[id]
    const face = () => t.ev(dist => {
      const g = globalThis.__chailou.game
      const w = g.walls.filter(x => !x.protected).sort((a, b) => b.solid - a.solid)[0]
      if (!w) return 'no wall'
      const [x0, y0, z0, x1, , z1] = w.bounds()
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
      g.player.teleport(cx, z0 - dist - 0.3, 0)
      g.player.yaw = 0
      g.player.pitch = 3
      return `${w.name} ${w.solid}`
    }, p.dist)
    await face()
    await t.wait(2500)
    const who = await face()
    await t.wait(500)
    // 这段时间的峰值（每帧查）
    await t.ev(() => {
      const c = globalThis.__chailou, g = c.game
      const pk = window.__arsPeak = { fx: 0, nodes: 0, q: 0, cells: 0, m4b: 0 }
      g.arsenal.m4bPeak = 0
      const tick = () => {
        const s = g.arsenal.stats()
        pk.fx = Math.max(pk.fx, c.towerFx.list().filter(i => i.visible).length)
        pk.nodes = Math.max(pk.nodes, s.fxNodes)
        pk.q = Math.max(pk.q, s.sliced + s.deferred)
        pk.cells = Math.max(pk.cells, s.maxSlicedCells)
        pk.m4b = Math.max(pk.m4b, g.arsenal.m4bPeak)
        if (window.__arsPeakOn) requestAnimationFrame(tick)
      }
      window.__arsPeakOn = true
      requestAnimationFrame(tick)
    })
    let pump = null
    if (p.pump) {
      pump = t.ev(async (on, off) => {
        const c = globalThis.__chailou; const t0 = performance.now()
        while (performance.now() - t0 < 8600) { c.hold(true); await new Promise(r => setTimeout(r, on)); c.hold(false); await new Promise(r => setTimeout(r, off)) }
      }, p.pump[0], p.pump[1])
    } else if (p.ult) {
      // M4b：每 0.6 秒清冷却放一次大招 + 一直按着普攻（每 0.25 秒清出手冷却），满屏大招持续体叠着测
      pump = t.ev(async () => {
        const c = globalThis.__chailou, g = c.game; const t0 = performance.now(); let k = 0
        while (performance.now() - t0 < 8600) {
          g.tools.resetTowerCooldowns()
          if (k % 12 === 0) { g.skillCds.clear(); c.skill() }
          k++
          await new Promise(r => setTimeout(r, 50))
        }
      })
    } else {
      // 冷却期间也一直按着（fps 里 hold(true)）；另外每 0.25 秒清一次出手冷却，按满屏特效测
      pump = t.ev(async () => { const g = globalThis.__chailou.game; const t0 = performance.now(); while (performance.now() - t0 < 8600) { g.tools.resetTowerCooldowns(); await new Promise(r => setTimeout(r, 250)) } })
    }
    const f = await fps(t, 6000)
    await pump
    const pk = await t.ev(() => { window.__arsPeakOn = false; return window.__arsPeak })
    await t.shot(`perf-${id}`)
    const m = await mem(t)
    out.runs.push({ id, target: who, fps: f, peak: pk, mem: { tex: MB(m.tex), rb: MB(m.rb), js: MB(m.js) } })
    console.log(`[${id} Lv30 · ${who}] 帧率 ${f.fps}（rAF ${f.rafFps}，最慢一帧 ${f.worstFrameMs} ms）· 每帧逻辑中位 ${f.logicMedianMs} ms、最慢 ${f.logicMaxMs} ms · 引擎 JS 中位 ${f.tickMedianMs} / 95% ${f.tickP95Ms} ms`)
    console.log(`    绘制 ${f.draws} 次 · 三角形 ${f.tris} · 每帧 + gl.finish 中位 ${f.gpuMedianMs} ms、95% ${f.gpuP95Ms} ms · TowerFx 峰值 ${pk.fx} 个 · 超武节点峰值 ${pk.nodes} · 队列峰值 ${pk.q} · 每帧掉落峰值 ${pk.cells} 格${M4B ? ` · M4b 节点实例峰值 ${pk.m4b}` : ''} · JS 堆 ${MB(m.js)}MB · 贴图 ${MB(m.tex)}MB`)
  }
  await writeFile(join(t.outDir, M4B ? 'perf-arsenal-m4b.json' : 'perf-arsenal.json'), JSON.stringify(out, null, 2))
}
