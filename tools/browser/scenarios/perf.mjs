// 验收 E1 内存 / E2 启动 / E3 帧率（照农场 scenarios/mem.mjs 的显存计数）：
//   启动到首页的耗时；首页、第 1 单（路边小平房）、#80 钟楼广场（收官，大地块 + 分段起爆）、#77 新村（夜班）各量一次：
//   贴图显存（拦 WebGL texImage2D / texStorage2D / compressedTexImage2D，按纹理累计、deleteTexture 扣掉）、渲染缓冲、JS 堆、
//   画布尺寸（手机渲染 ≤1.5 倍设备像素）、按住出手 6 秒里的帧率和每帧逻辑耗时。
//   node tools/browser/run.mjs tools/browser/scenarios/perf.mjs --gpu --size 844x390@3 [--quality high|mid|low]
// 本机（Mac + ANGLE Metal）的数，不代表低端安卓；结果另存 perf.json。
// --collapse（port/quality 加）：第 10 单「高楼」贴好标记的炸药起爆、整栋塌（同 look-shots 04 的机位），起爆后 4 秒逐帧量
//   绘制次数 / 在场塌落块（峰值）和「每帧 + gl.finish」（中位 / 95% / 最慢），看塌落块投影的代价；--collapse-only 跳过三单只量这一段。
// --quality：先在设置里切画质（render2 起有高 / 中 / 低三档）；另外量绘制次数 / 三角形（引擎上一帧统计），
// 以及「每帧 + gl.finish」的耗时（逼 GPU 画完再计时，近似一帧 CPU + GPU 的总成本，比帧率更能看出画质档之间的差别）。
// 帧率两个数：引擎出帧（cc.director 帧数）和浏览器 rAF。Cocos 3.8 的节拍器按「开机时刻 + 整数个 16.7 ms」对齐，回调时刻一抖就会跳过一帧，
// 所以引擎出帧可能低于 rAF；再看「引擎每帧 JS 耗时」判断是不是真的算不过来。
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { enterContract, faceDistrict, faceMain, until } from './_flow.mjs'

export const HOOK = () => {
  const BPP = { 0x1908: 4, 0x1907: 3, 0x8058: 4, 0x8051: 3, 0x8C43: 4, 0x1909: 1, 0x190A: 2, 0x1903: 1, 0x822A: 2, 0x8229: 1, 0x881A: 8, 0x8814: 16, 0x88F0: 4, 0x81A6: 4, 0x8CAC: 4, 0x8D48: 1, 0x81A5: 2, 0x8D62: 2 }
  const texBytes = new Map(), rbBytes = new Map()
  const stats = window.__gpuMem = { tex: 0, rb: 0, maxTex: 0, count: 0 }
  const recount = () => {
    let t = 0; for (const v of texBytes.values()) t += v.total
    let r = 0; for (const v of rbBytes.values()) r += v
    stats.tex = t; stats.rb = r; stats.count = texBytes.size
    stats.maxTex = Math.max(stats.maxTex, t)
  }
  const patch = proto => {
    if (!proto) return
    const bound = new WeakMap()
    const cur = gl => { let m = bound.get(gl); if (!m) bound.set(gl, m = {}); return m }
    const oBind = proto.bindTexture
    proto.bindTexture = function (target, tex) { cur(this)[target] = tex; return oBind.call(this, target, tex) }
    const add = (gl, target, level, bytes, w, h) => {
      const t = target >= 0x8515 && target <= 0x851A ? 0x8513 : target
      const tex = cur(gl)[t]; if (!tex) return
      let e = texBytes.get(tex); if (!e) texBytes.set(tex, e = { levels: {}, total: 0, w: 0, h: 0 })
      const key = target + ':' + level
      e.total += bytes - (e.levels[key] || 0); e.levels[key] = bytes
      if (level === 0) { e.w = w; e.h = h }
      recount()
    }
    const oImg = proto.texImage2D
    proto.texImage2D = function (target, level, fmt, a, b, c, d, e2, f) {
      let w, h
      if (typeof c === 'number' || arguments.length >= 9) { w = a; h = b } else { const src = c ?? f; w = src && (src.width || src.videoWidth) || 0; h = src && (src.height || src.videoHeight) || 0 }
      add(this, target, level, w * h * (BPP[fmt] || 4), w, h)
      return oImg.apply(this, arguments)
    }
    const oComp = proto.compressedTexImage2D
    if (oComp) proto.compressedTexImage2D = function (target, level, fmt, w, h, border, data) {
      add(this, target, level, data && data.byteLength || Math.ceil(w * h / 2), w, h)
      return oComp.apply(this, arguments)
    }
    const oStore = proto.texStorage2D
    if (oStore) proto.texStorage2D = function (target, levels, fmt, w, h) {
      let bytes = 0, lw = w, lh = h
      for (let i = 0; i < levels; i++) { bytes += lw * lh * (BPP[fmt] || 4); lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1) }
      if (target === 0x8513) bytes *= 6
      add(this, target === 0x8513 ? 0x8513 : target, 0, bytes, w, h)
      return oStore.apply(this, arguments)
    }
    const oDel = proto.deleteTexture
    proto.deleteTexture = function (tex) { texBytes.delete(tex); recount(); return oDel.call(this, tex) }
    const oDelRb = proto.deleteRenderbuffer
    proto.deleteRenderbuffer = function (rb) { rbBytes.delete(rb); recount(); return oDelRb.call(this, rb) }
    let curRb = null
    const oBindRb = proto.bindRenderbuffer
    proto.bindRenderbuffer = function (t, rb) { curRb = rb; return oBindRb.call(this, t, rb) }
    const oRb = proto.renderbufferStorage
    proto.renderbufferStorage = function (t, fmt, w, h) { if (curRb) { rbBytes.set(curRb, w * h * 4); recount() } return oRb.apply(this, arguments) }
    const oRbMs = proto.renderbufferStorageMultisample
    if (oRbMs) proto.renderbufferStorageMultisample = function (t, s, fmt, w, h) { if (curRb) { rbBytes.set(curRb, w * h * 4 * Math.max(1, s)); recount() } return oRbMs.apply(this, arguments) }
    window.__gpuTexList = () => Array.from(texBytes.values()).map(e => [e.w, e.h, e.total]).sort((a, b) => b[2] - a[2])
  }
  patch(window.WebGLRenderingContext && WebGLRenderingContext.prototype)
  patch(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype)
}

export const MB = b => +(b / 1048576).toFixed(1)

/** 内存快照 */
export const mem = t => t.ev(() => {
  const pm = performance.memory || {}
  const canvas = globalThis.cc.game.canvas
  const big = window.__gpuTexList().slice(0, 4).map(([w, h, b]) => `${w}x${h}=${(b / 1048576).toFixed(1)}MB`)
  return { tex: window.__gpuMem.tex, texMax: window.__gpuMem.maxTex, texCount: window.__gpuMem.count, rb: window.__gpuMem.rb,
    js: pm.usedJSHeapSize || 0, jsTotal: pm.totalJSHeapSize || 0, canvas: [canvas.width, canvas.height], big }
})

/** 按住出手 ms 毫秒，量帧率（rAF 计数 + 引擎帧数）和每帧逻辑耗时 */
export const fps = (t, ms) => t.ev(async ms => {
  const c = globalThis.__chailou, g = c.game
  // 引擎每帧在 JS 里花的时间（逻辑 + 界面 + 提交渲染命令；不含 GPU 真正画的时间）
  const d = globalThis.cc.director
  const tick0 = d.tick
  const ticks = []
  d.tick = function (dt) { const a = performance.now(); const r = tick0.call(this, dt); ticks.push(performance.now() - a); return r }
  const f0 = globalThis.cc.director.getTotalFrames()
  let raf = 0, worst = 0, last = performance.now()
  let on = true
  const tick = now => { raf++; worst = Math.max(worst, now - last); last = now; if (on) requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  c.hold(true)
  const t0 = performance.now()
  await new Promise(r => setTimeout(r, ms))
  on = false
  c.hold(false)
  d.tick = tick0
  ticks.sort((a, b) => a - b)
  const sec = (performance.now() - t0) / 1000
  const frames = globalThis.cc.director.getTotalFrames() - f0
  const logic = g.perf.logic.slice().sort((a, b) => a - b)
  const st = c.world.stats ? c.world.stats() : { drawCalls: 0, tris: 0 }
  // 每帧 tick 后 gl.finish：一帧 CPU + GPU 的总耗时（2 秒）
  const gl = globalThis.cc.game.canvas.getContext('webgl2') || globalThis.cc.game.canvas.getContext('webgl')
  const fin = []
  d.tick = function (dt) { const a = performance.now(); const r = tick0.call(this, dt); gl.finish(); fin.push(performance.now() - a); return r }
  c.hold(true)
  await new Promise(r => setTimeout(r, 2000))
  c.hold(false)
  d.tick = tick0
  fin.sort((a, b) => a - b)
  return { draws: st.drawCalls, tris: st.tris, gpuMedianMs: +(fin[fin.length >> 1] || 0).toFixed(1), gpuP95Ms: +(fin[Math.floor(fin.length * 0.95)] || 0).toFixed(1),
    fps: +(frames / sec).toFixed(1), rafFps: +(raf / sec).toFixed(1), worstFrameMs: Math.round(worst),
    logicMedianMs: +(logic[logic.length >> 1] || 0).toFixed(2), logicMaxMs: +g.perf.maxLogic.toFixed(1),
    tickMedianMs: +(ticks[ticks.length >> 1] || 0).toFixed(1), tickP95Ms: +(ticks[Math.floor(ticks.length * 0.95)] || 0).toFixed(1) }
}, ms)

export default async function (t) {
  await t.init(HOOK)
  // --quality：开机前写进偏好（≈ 玩家上次存的画质），开机就按这一档建缓冲，显存数才准
  const wantQ = t.opt('quality', '')
  if (wantQ) await t.init(q => { try { localStorage.setItem('chailou233.v1.prefs', JSON.stringify({ quality: q })) } catch {} }, wantQ)
  await t.open()
  const bootMs = await t.ready(120000)
  await t.wait(2000)
  const q = await t.ev(() => globalThis.__chailou.world.quality || '')
  console.log(`画质：${q || '（没有画质分档）'}`)
  const out = { size: `${t.viewport.width}x${t.viewport.height}@${t.viewport.deviceScaleFactor}`, quality: q, bootMs, steps: [] }
  const line = (name, m, f) => {
    out.steps.push({ name, mem: { ...m, tex: MB(m.tex), texMax: MB(m.texMax), rb: MB(m.rb), js: MB(m.js), jsTotal: MB(m.jsTotal) }, fps: f || null })
    console.log(`[${name}] 贴图 ${MB(m.tex)}MB（${m.texCount} 张，峰值 ${MB(m.texMax)}MB；最大 ${m.big.join(' ')}）· 渲染缓冲 ${MB(m.rb)}MB · ` +
      `JS 堆 ${MB(m.js)}MB（总 ${MB(m.jsTotal)}MB）· 画布 ${m.canvas.join('x')}` +
      (f ? `\n    帧率 ${f.fps}（rAF ${f.rafFps}，最慢一帧 ${f.worstFrameMs} ms）· 每帧逻辑中位 ${f.logicMedianMs} ms、最慢 ${f.logicMaxMs} ms · 引擎每帧 JS 耗时中位 ${f.tickMedianMs} ms、95% ${f.tickP95Ms} ms` +
        `\n    绘制 ${f.draws} 次 · 三角形 ${f.tris} · 每帧 + gl.finish 中位 ${f.gpuMedianMs} ms、95% ${f.gpuP95Ms} ms` : ''))
  }
  console.log(`启动：打开页面 → 首页可点 ${bootMs} ms`)
  line('首页', await mem(t))
  await t.shot('perf-home')

  const runs = t.flag('collapse-only') ? [] : [['第 1 单 路边小平房', 'shack', faceMain], ['#80 钟楼广场（收官）', 'lv80', faceDistrict], ['#77 新村（夜班）', 'lv77', faceDistrict]]
  for (const [name, id, face] of runs) {
    const t0 = Date.now()
    await enterContract(t, id)
    const loadMs = Date.now() - t0
    await face(t)
    await t.wait(3000)
    const f = await fps(t, 6000)
    await t.wait(500)
    await t.shot(`perf-${id}`)
    line(`${name}（接单到开工 ${loadMs} ms）`, await mem(t), f)
    // 收工回首页，接下一单
    await t.ev(() => { const c = globalThis.__chailou; c.game.popups.closeAll(); c.settle() })
    await until(t, () => globalThis.__chailou.game.popups.list().includes('result'), 20000).catch(() => {})
    await t.wait(1500)
    await t.cb('onResultHome')
    await t.wait(1500)
  }
  if (runs.length) line('三单打完回首页', await mem(t))
  if (t.flag('collapse') || t.flag('collapse-only')) {
    await enterContract(t, 'tower')
    await t.wait(2000)
    const mc = Number(t.opt('max-cast', '0'))
    if (mc > 0) await t.ev(n => { const v = globalThis.__chailou.world.collapse; if (v) v.maxCast = n }, mc)
    await t.ev(() => {
      const c = globalThis.__chailou, g = c.game
      c.equipForce('dynamite')
      c.state.coins = 9999999
      c.placeMarkedCharges()
      const [x0, , z0, x1] = g.site.main.bounds()
      const cx = (x0 + x1) / 2, px = cx + 2, pz = z0 - 10
      g.player.teleport(px, pz, 0)
      g.player.yaw = Math.atan2(cx - px, z0 - pz) * 180 / Math.PI; g.player.pitch = -16
    })
    await t.wait(1500)
    const r = await t.ev(async () => {
      const c = globalThis.__chailou, g = c.game, d = globalThis.cc.director, tick0 = d.tick
      const gl = globalThis.cc.game.canvas.getContext('webgl2') || globalThis.cc.game.canvas.getContext('webgl')
      c.detonate()
      const tw = performance.now()
      while (!(g.blast.fuse < 0) && performance.now() - tw < 15000) await new Promise(r => setTimeout(r, 16))
      const fin = []
      let maxDraws = 0, maxChunks = 0
      d.tick = function (dt) {
        const a = performance.now(); const r = tick0.call(this, dt); gl.finish(); fin.push(performance.now() - a)
        const st = c.world.stats(); maxDraws = Math.max(maxDraws, st.drawCalls); maxChunks = Math.max(maxChunks, st.collapse); return r
      }
      await new Promise(r => setTimeout(r, 4000))
      d.tick = tick0
      const s = fin.slice().sort((a, b) => a - b)
      return { frames: fin.length, maxDraws, maxChunks, medianMs: +(s[s.length >> 1] || 0).toFixed(1), p95Ms: +(s[Math.floor(s.length * 0.95)] || 0).toFixed(1), worstMs: +(s[s.length - 1] || 0).toFixed(1) }
    })
    out.collapse = r
    console.log(`[整栋塌（第 10 单高楼起爆后 4 秒）] ${r.frames} 帧 · 绘制峰值 ${r.maxDraws} · 塌落块峰值 ${r.maxChunks} · 每帧 + gl.finish 中位 ${r.medianMs} ms、95% ${r.p95Ms} ms、最慢 ${r.worstMs} ms`)
    await t.shot('perf-collapse')
  }
  // --tower（port/fxcolor 加）：爬塔第 1 层破城巨锤，站在楼前反复「蓄满 1.25 秒 → 砸」（glow 每帧变亮、冲击环 / 闪爆叠加特效），量同样的数
  if (t.flag('tower')) {
    await t.cb('onHomeTower')
    await until(t, () => { const c = globalThis.__chailou, g = c.game; const vm = g.viewModels.get('tower_hammer'); return c.tower.active() && c.contract.working() && !g.tower.loadingText && vm && !vm.fallback }, 90000)
    await t.wait(1500)
    await t.ev(() => {
      const g = globalThis.__chailou.game, m = g.site.main
      g.placeTowerFloorStart(null, null, m)
      const [x0, , z0, x1, , z1] = m.bounds(); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, px = g.player.x, pz = g.player.z
      g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI; g.player.pitch = 6
      const r = g.aimRay(60); const yr = g.player.yaw * Math.PI / 180, mv = Math.max(0, r.t * Math.cos(6 * Math.PI / 180) - 1.6)
      g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
    })
    await t.wait(1500)
    // 蓄满 / 松手交替（fps 里的 hold(true) 之外再按节拍切换）
    const pump = t.ev(async () => { const c = globalThis.__chailou; const t0 = performance.now(); while (performance.now() - t0 < 8600) { c.hold(true); await new Promise(r => setTimeout(r, 1250)); c.hold(false); await new Promise(r => setTimeout(r, 450)) } })
    const f = await fps(t, 6000)
    await pump
    await t.shot('perf-tower')
    line('爬塔第 1 层 破城巨锤（蓄满 / 砸 交替）', await mem(t), f)
  }
  await writeFile(join(t.outDir, 'perf.json'), JSON.stringify(out, null, 2))
}
