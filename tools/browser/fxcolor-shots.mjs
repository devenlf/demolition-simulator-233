// 巨锤 / 爬塔特效对色截图（run.mjs 外壳，画面和手机一样 2400×1080：--size 800x360@3）。对照 资料/手机实录-原版/adb/08_tower_*.png（1.0.24，画质高）
// 和 资料/巨锤手感-截图/hammer_charged.png（电脑预览，只作次要参照）。对色：tools/lookcal/compare.mjs（08_tower_1 / 08_tower_9 区域），
// 叠加特效按原版公式出逐像素参照：tools/lookcal/addref.mjs。
//   node tools/browser/run.mjs tools/browser/fxcolor-shots.mjs --gpu --size 800x360@3 --port 18590 --out .cache/fxcolor/shots/high [--dir 构建目录]
//        [--quality high|mid|low] [--only t1,t9,glow,charge,tap]
// 每个镜头都在同一帧上冻结主循环（game.frozen）再截，所以同一帧可以截好几种画法：
//   <名>.png              正常画面
//   <名>_noadd.png        叠加特效藏起来（背景，算参照用）
//   <名>_raw.png          叠加特效按「线性 HDR × 0.75 / 8」相加、别的都画黑（新构建才有 world.fxDebug；算参照用）
//   <名>_raw_noadd.png    同上但藏掉叠加（相减去掉界面）
//   <名>_old.png          同一帧换回改前的叠加近似（新构建才有：BLEND.addPow 0.65、addDim 0）
//   <名>_refl.png         巨锤镜头：受光材质输出世界反射方向（新构建、高 / 中画质；tools/lookcal/envfit.mjs 用）
//   <名>_g0.png / <名>_g0_noadd.png  同一帧停掉发光件光晕（port/glowbloom 起的构建才有）
// 巨锤自发光：待机呼吸 1.1 + 0.25·sin(6t)，等到 pulse ≈ 1.10 那一帧冻结（手机截图的相位不知道）；glow42 = 强制 ×4.2（蓄满）的待机姿态。
// 蓄满砸中的手机参照（手机截图里冲击环被烟尘盖住了）用录像帧：
//   ffmpeg -ss 2.2 -t 0.5 -i 资料/手机实录-原版/adb/08_tower_第1层_巨锤蓄力两锤.mp4 -vf fps=30 帧_%03d.png，取第 3 帧（2.27 秒）
//   → .cache/fxcolor/ref/08_tower_charged_hit_video.png（H.264 有色度压缩，只看大致颜色）。
export default async function (t) {
  const only = (t.opt('only', '') || '').split(',').filter(Boolean)
  const want = n => !only.length || only.includes(n)
  const quality = t.opt('quality', 'high')
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1200)
  await t.cb('onHomeTutorialAnswer', false).catch(() => {})
  await t.cb('onSetting', 'quality', quality)
  await t.wait(400)
  const hasDebug = await t.ev(() => typeof globalThis.__chailou.world.fxDebug === 'function')
  console.log('画质', quality, '· 新构建调试口', hasDebug)

  const freeze = on => t.ev(on => { globalThis.__chailou.game.frozen = on }, on)
  const untilRaf = (cond, timeout, arg) => t.page.waitForFunction(cond, { timeout, polling: 'raf' }, arg)
  const st = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game, w = c.world, s = w.stats()
    const p = g.player
    return `pulse ${g.tools.glowPulse().toFixed(3)} · ${g.tools.phase()} · TowerFx ${c.towerFx.list().filter(i => i.visible).length} · 绘制 ${s.drawCalls} · 位置 (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) yaw ${p.yaw.toFixed(1)} pitch ${p.pitch.toFixed(1)}`
  })
  const shot = async (name, note = '') => { await t.shot(name); console.log('截图', name.padEnd(24), '|', await st(), note) }
  /** 冻结着的这一帧：正常 / 藏叠加 / 叠加原始值 / 改前近似 各截一张 */
  const shotSet = async name => {
    await t.wait(250)
    await shot(name)
    await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = false })
    await t.wait(250)
    await t.shot(name + '_noadd')
    await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = true })
    if (hasDebug) {
      await t.ev(() => globalThis.__chailou.world.fxDebug('raw'))
      await t.wait(400)
      await t.shot(name + '_raw')
      await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = false })
      await t.wait(250)
      await t.shot(name + '_raw_noadd')
      await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = true })
      await t.ev(() => globalThis.__chailou.world.fxDebug('old'))
      await t.wait(400)
      await t.shot(name + '_old')
      await t.ev(() => globalThis.__chailou.world.fxDebug('off'))
      await t.wait(300)
    }
    // port/glowbloom：同一帧停掉发光件光晕再截正常 / 藏叠加两张（<名>_g0 / <名>_g0_noadd；raw 两张本来就不带光晕），看光晕对叠加对色有没有影响
    if (await t.ev(() => typeof globalThis.__chailou.world.glowStats === 'function')) {
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = true })
      await t.wait(300)
      await t.shot(name + '_g0')
      await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = false })
      await t.wait(250)
      await t.shot(name + '_g0_noadd')
      await t.ev(() => { for (const n of globalThis.__chailou.world.fx.node.children) if (n.name.includes('_add')) n.active = true })
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = false })
      await t.wait(250)
    }
  }
  /** 冻结着的这一帧再截一张反射方向（新构建、高 / 中画质；tools/lookcal/envfit.mjs 按原版环境图推算金属面颜色用） */
  const shotRefl = async name => {
    if (!hasDebug || quality === 'low') return
    await t.ev(() => globalThis.__chailou.world.fxDebug('refl'))
    await t.wait(400)
    await t.shot(name + '_refl')
    await t.ev(() => globalThis.__chailou.world.fxDebug('off'))
    await t.wait(300)
  }
  const waitPulse = target => untilRaf(target => {
    const g = globalThis.__chailou.game
    const p = g.tools.glowPulse()
    if (Math.abs(p - target) < 0.02) { g.frozen = true; return true }
    return false
  }, 8000, target)
  const press = on => t.ev(on => { globalThis.__chailou.hold(on) }, on)

  // ---------------------------------------------------------------- 进塔第 1 层（手机 08 是新存档第一次进塔：免费试用破城巨锤）
  await t.cb('onHomeTower')
  await t.page.waitForFunction(() => {
    const c = globalThis.__chailou, g = c.game
    const vm = g.viewModels.get('tower_hammer')
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f1' && c.contract.working() && !g.tower.loadingText && vm && !vm.fallback
  }, { timeout: 90000, polling: 200 })
  await t.wait(1500)
  // 关掉开局提示 / 引导
  await t.ev(() => { const h = globalThis.__chailou.game.hud; h.toastSeq++; h.toast = { seq: h.toastSeq, text: ' ', color: 'white', dur: 0.01 } })
  const start = await t.ev(() => { const p = globalThis.__chailou.game.player; return { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch } })
  console.log('出生点', JSON.stringify(start))
  const place = (x, z, yaw, pitch) => t.ev((x, z, yaw, pitch) => {
    const g = globalThis.__chailou.game
    g.player.teleport(x, z); g.player.yaw = yaw; g.player.pitch = pitch; g.player.stun = 0
  }, x, z, yaw, pitch)

  // 08_tower_1：出生点、出生朝向（手机：开局手持破城巨锤）
  const T1 = { ...start, ...JSON.parse(t.opt('t1', 'null') || 'null') }
  if (want('t1')) {
    await place(T1.x, T1.z, T1.yaw, T1.pitch)
    await t.wait(1500)
    await waitPulse(1.10)
    await shot('08_tower_1', '（对照 08_tower_1_开局手持破城巨锤：暗钢 / 金 / 发光菱形）')
    await shotRefl('08_tower_1')
    await freeze(false)
  }
  // 08_tower_9：仰视天空（手机：纯天空底色 + 巨锤金属；手机的朝向不知道，--t9sweep 0,45,… 按几个朝向各截一张 + 反射方向，
  // tools/lookcal/envfit.mjs 用原版环境图推算哪个朝向和手机对得上，再用 --t9 '{"yaw":…,"pitch":…}' 定下来）
  const T9 = { x: start.x, z: start.z, yaw: start.yaw + 30, pitch: -55, ...JSON.parse(t.opt('t9', 'null') || 'null') }
  if (want('t9')) {
    const sweep = (t.opt('t9sweep', '') || '').split(',').filter(Boolean).map(Number)
    for (const yaw of sweep) {
      await place(T9.x, T9.z, yaw, T9.pitch)
      await t.wait(900)
      await waitPulse(1.10)
      await shot('08_tower_9_y' + yaw)
      await shotRefl('08_tower_9_y' + yaw)
      await freeze(false)
    }
    await place(T9.x, T9.z, T9.yaw, T9.pitch)
    await t.wait(1200)
    await waitPulse(1.10)
    await shot('08_tower_9', '（对照 08_tower_9_仰视天空与巨锤金属）')
    await shotRefl('08_tower_9')
    await freeze(false)
  }
  // 蓄满的 glow ×4.2 放到待机姿态上看（蓄力时锤头在画面外）。port/glowbloom 起高 / 中画质带发光件光晕：glow42 是正常画面，
  // glow42_noglow 同一帧停掉光晕（旧构建没有光晕，只截 glow42）
  if (want('glow')) {
    await place(T9.x, T9.z, T9.yaw, T9.pitch)
    await t.ev(() => { const g = globalThis.__chailou.game; g.tools.glowPulse = () => 4.2 })
    await t.wait(800)
    await freeze(true)
    await shot('glow42', '（glow ×4.2）')
    if (await t.ev(() => typeof globalThis.__chailou.world.glowStats === 'function')) {
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = true })
      await t.wait(400)
      await shot('glow42_noglow', '（glow ×4.2，停掉光晕）')
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = false })
      await t.wait(300)
    }
    await freeze(false)
    await t.ev(() => { const g = globalThis.__chailou.game; delete g.tools.glowPulse })
  }

  /** 站到主楼正前方、朝楼中心（低头 pitch 度），沿视线走到离第一面墙 dist 米；yawOff 偏一点换一块完好的墙面（同 tower-m2-shots） */
  const face = (dist = 1.4, pitch = 4, yawOff = 0) => t.ev((dist, pitch, yawOff) => {
    const g = globalThis.__chailou.game, m = g.site.main
    if (!m) return 'no main'
    g.placeTowerFloorStart(null, null, m)
    const [x0, , z0, x1, , z1] = m.bounds()
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const px = g.player.x, pz = g.player.z
    g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI + yawOff
    g.player.pitch = pitch
    g.player.stun = 0
    const r = g.aimRay(60)
    if (!r.wall) return 'no wall'
    const yr = g.player.yaw * Math.PI / 180, hd = r.t * Math.cos(pitch * Math.PI / 180)
    const mv = Math.max(0, hd - dist)
    g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
    return 'ok ' + g.aimRay(4).t.toFixed(2)
  }, dist, pitch, yawOff)
  const hitDelay = Number(t.opt('hitdelay', '90'))
  /** 等到砸中那一帧（g.impacts 变了），再过 hitDelay 毫秒冻结 */
  const waitImpact = async i0 => {
    await untilRaf(i0 => globalThis.__chailou.game.impacts > i0, 4000, i0)
    await t.wait(hitDelay)
    await freeze(true)
  }

  // 蓄满砸中（对照 hammer_charged.png / 08_tower_6）：冲击环 + 命中闪爆
  if (want('charge')) {
    await t.ev(() => { globalThis.__chailou.tower.resetHammerHits && globalThis.__chailou.tower.resetHammerHits() })
    console.log('站位', await face(1.6, 6, 8))
    await t.wait(600)
    await press(true)
    await t.wait(1250)
    await freeze(true)
    await shot('charge_full', '（蓄满 ×4.2）')
    await freeze(false)
    const i0 = await t.ev(() => globalThis.__chailou.game.impacts)
    await press(false)
    await waitImpact(i0)
    await shotSet('charged_hit')
    await freeze(false)
    await t.wait(1500)
  }
  // 轻点一锤（对照 hammer_tap.png / 08_tower_2）：贴墙圆环 + 闪光
  if (want('tap')) {
    await t.ev(() => { globalThis.__chailou.towerStart(1) })
    await t.page.waitForFunction(() => {
      const c = globalThis.__chailou
      return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f1' && c.contract.working() && !c.game.tower.loadingText
    }, { timeout: 90000, polling: 200 })
    await t.wait(800)
    console.log('站位', await face(1.5, 6, -10))
    await t.wait(600)
    const i0 = await t.ev(() => globalThis.__chailou.game.impacts)
    await press(true)
    await t.wait(40)
    await press(false)
    await waitImpact(i0)
    await shotSet('tap_hit')
    await freeze(false)
  }
  console.log('页面报错', errors.length, errors.slice(0, 3).join(' | '))
}
