// 发光件光晕的开销（port/glowbloom；同 perf.mjs 的量法：每帧 + gl.finish 中位 / 95%、引擎每帧 JS、绘制次数）。三种情况：
//   A 没有发光件：第 1 单路边小平房，羊角锤按住砸（光晕应整段跳过）
//   B 巨锤待机：爬塔第 1 层，拿着破城巨锤站着不动（锤头在画面里，glow 呼吸）
//   C 超级武器满屏：第 21 层大楼前，超武 Lv30 按住打、每 0.25 秒清冷却（超武 glow 槽在画面里 + 满屏特效）
// 每种情况同一段里「光晕开 → 运行时关掉（world.post.pass.enabled = false，等于改前的全关）→ 再开」各量一次，开的两次取平均；
// 旧构建（--dir 改前的构建）没有光晕，只量一次。
//   node tools/browser/run.mjs tools/browser/scenarios/perf-glow.mjs --gpu --size 844x390@3 --port 18557 --quality <high|mid> [--dir …] [--weapon chain_hammer]
// 本机（Mac + ANGLE Metal）的数，不代表手机；结果另存 perf-glow.json。
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HOOK } from './perf.mjs'
import { enterContract, faceMain, until } from './_flow.mjs'

/** 量 ms 毫秒：每帧 + gl.finish、引擎每帧 JS（不加 gl.finish 的一段）、绘制次数、光晕画了几帧 / 跳了几帧 */
const measure = (t, ms, hold) => t.ev(async (ms, hold) => {
  const c = globalThis.__chailou, d = globalThis.cc.director, tick0 = d.tick
  const gl = globalThis.cc.game.canvas.getContext('webgl2') || globalThis.cc.game.canvas.getContext('webgl')
  const gs0 = c.world.glowStats ? c.world.glowStats() : null
  if (hold) c.hold(true)
  const ticks = [], fin = []
  d.tick = function (dt) { const a = performance.now(); const r = tick0.call(this, dt); ticks.push(performance.now() - a); return r }
  await new Promise(r => setTimeout(r, ms / 2))
  d.tick = function (dt) { const a = performance.now(); const r = tick0.call(this, dt); gl.finish(); fin.push(performance.now() - a); return r }
  await new Promise(r => setTimeout(r, ms / 2))
  d.tick = tick0
  if (hold) c.hold(false)
  const gs1 = c.world.glowStats ? c.world.glowStats() : null
  ticks.sort((a, b) => a - b); fin.sort((a, b) => a - b)
  const q = (a, p) => +(a[Math.min(a.length - 1, Math.floor(a.length * p))] || 0).toFixed(2)
  const st = c.world.stats()
  return { draws: st.drawCalls, finMed: q(fin, 0.5), finP95: q(fin, 0.95), tickMed: q(ticks, 0.5), tickP95: q(ticks, 0.95),
    glowFrames: gs1 ? gs1.frames - gs0.frames : null, glowSkipped: gs1 ? gs1.skipped - gs0.skipped : null, frames: fin.length + ticks.length }
}, ms, hold)

export default async function (t) {
  await t.init(HOOK)
  const wantQ = t.opt('quality', 'high')
  await t.init(q => { try { localStorage.setItem('chailou233.v1.prefs', JSON.stringify({ quality: q })) } catch {} }, wantQ)
  await t.open()
  await t.ready(120000)
  await t.wait(1500)
  await t.cb('onHomeTutorialAnswer', false).catch(() => {})
  const hasGlow = await t.ev(() => typeof globalThis.__chailou.world.glowStats === 'function')
  const q = await t.ev(() => globalThis.__chailou.world.quality)
  console.log(`画质 ${q} · ${hasGlow ? '新构建（有光晕）' : '旧构建（没有光晕）'}`)
  const MS = Number(t.opt('ms', '6000'))
  const out = { quality: q, hasGlow, cases: [] }
  const setGlow = on => t.ev(on => { const p = globalThis.__chailou.world.post.pass; p.enabled = on }, on)
  const run = async (name, hold, prep) => {
    const rows = []
    if (hasGlow) {
      for (const on of [true, false, true]) {
        await setGlow(on)
        if (prep) await prep()
        await t.wait(800)
        rows.push({ on, ...(await measure(t, MS, hold)) })
      }
      await setGlow(true)
    } else {
      if (prep) await prep()
      await t.wait(800)
      rows.push({ on: false, ...(await measure(t, MS, hold)) })
    }
    const avg = k => { const a = rows.filter(r => r.on); return a.length ? +(a.reduce((s, r) => s + r[k], 0) / a.length).toFixed(2) : null }
    const off = rows.find(r => !r.on)
    const res = { name, rows, on: hasGlow ? { draws: avg('draws'), finMed: avg('finMed'), finP95: avg('finP95'), tickMed: avg('tickMed'), tickP95: avg('tickP95') } : null, off }
    out.cases.push(res)
    const f = r => `绘制 ${r.draws} · 每帧+gl.finish ${r.finMed} / ${r.finP95} ms · 引擎 JS ${r.tickMed} / ${r.tickP95} ms`
    for (const r of rows) console.log(`[${name}] ${r.on ? '光晕开' : '光晕关'}：${f(r)}` + (r.glowFrames != null ? ` · 光晕画 ${r.glowFrames} 帧、跳 ${r.glowSkipped} 帧（共约 ${r.frames} 帧）` : ''))
    if (res.on) console.log(`[${name}] 开（两次平均）：${f(res.on)}`)
  }

  // ---------------------------------------------------------------- A 第 1 单路边小平房，羊角锤按住砸
  await enterContract(t, 'shack')
  await faceMain(t)
  await t.wait(2500)
  await run('A 没有发光件（第 1 单羊角锤按住砸）', true)
  await t.ev(() => { const c = globalThis.__chailou; c.game.popups.closeAll(); c.settle() })
  await until(t, () => globalThis.__chailou.game.popups.list().includes('result'), 20000).catch(() => {})
  await t.wait(1200)
  await t.cb('onResultHome')
  await t.wait(1200)

  // ---------------------------------------------------------------- B 爬塔第 1 层，巨锤待机
  await t.cb('onHomeTower')
  await until(t, () => { const c = globalThis.__chailou, g = c.game; const vm = g.viewModels.get('tower_hammer'); return c.tower.active() && c.contract.working() && !g.tower.loadingText && vm && !vm.fallback }, 90000)
  await t.wait(1500)
  const faceTower = () => t.ev(() => {
    const g = globalThis.__chailou.game, m = g.site.main
    g.placeTowerFloorStart(null, null, m)
    const [x0, , z0, x1, , z1] = m.bounds(); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, px = g.player.x, pz = g.player.z
    g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI; g.player.pitch = 4; g.player.stun = 0
  })
  await run('B 巨锤待机（爬塔第 1 层出生点对着楼）', false, faceTower)

  // ---------------------------------------------------------------- C 第 21 层，超武 Lv30 按住打
  const wid = t.opt('weapon', 'chain_hammer')
  await t.ev(id => { const c = globalThis.__chailou; c.towerOwn(id); c.towerSetWeaponLevel(id, 30); c.towerSave.data.best = 100; c.towerSetCoins(99999) }, wid)
  await t.ev(() => { globalThis.__chailou.towerStart(21) })
  await until(t, () => { const c = globalThis.__chailou; return c.contract.def && c.contract.def.id === 'tower_f21' && c.contract.working() && !c.game.tower.loadingText }, 90000)
  await t.ev(id => globalThis.__chailou.tower.equipWeapon(id), wid)
  await until(t, id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, 20000, wid)
  const faceBig = () => t.ev(() => {
    const g = globalThis.__chailou.game
    const w = g.walls.filter(x => !x.protected).sort((a, b) => b.solid - a.solid)[0]
    const [x0, , z0, x1] = w.bounds()
    g.player.teleport((x0 + x1) / 2, z0 - 6.3, 0); g.player.yaw = 0; g.player.pitch = 3
  })
  await faceBig()
  await t.wait(2500)
  // 每 0.25 秒清一次出手冷却，按满屏特效测（同 perf-arsenal）
  const pump = t.ev(async total => { const g = globalThis.__chailou.game; const t0 = performance.now(); while (performance.now() - t0 < total) { g.tools.resetTowerCooldowns(); await new Promise(r => setTimeout(r, 250)) } }, (MS + 1200) * (hasGlow ? 3 : 1) + 2000)
  await run(`C 超级武器满屏（${wid} Lv30 第 21 层按住打）`, true)
  await pump
  await t.shot('perf-glow-weapon')
  await writeFile(join(t.outDir, 'perf-glow.json'), JSON.stringify(out, null, 2))
}
