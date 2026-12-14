// 发光件光晕截图（port/glowbloom；run.mjs 外壳，画面和手机一样 2400×1080：--size 800x360@3）。对照 资料/手机实录-原版/adb/08_tower_*.png。
//   node tools/browser/run.mjs tools/browser/glowbloom-shots.mjs --gpu --size 800x360@3 --port 18550 --out .cache/glowbloom/shots/high
//        [--dir 构建目录] [--quality high|mid|low] [--only t1,t9,glow,charge,metal,arsenal] [--arsenal chain_hammer,nuke]
//        [--cal '{"pose":"t1"|"t9","pulse":[…],"gain":[…]}'] [--levelpx 8（以前按 1/4 画布起的核，对比用）] [--rgba8（缓冲一律 RGBA8）] [--gain 0.3]
// 镜头（手持模型挂在镜头上，和手机逐像素同一个位置；机位同 fxcolor-shots）：
//   08_tower_1   出生点开局，待机呼吸 pulse ≈ 1.10 冻结（手机的相位不知道）
//   08_tower_9   仰视天空（yaw 出生朝向 + 30、pitch -55），pulse ≈ 1.10
//   glow42       仰视那个姿态强制 glow ×4.2（蓄满；蓄力时锤头在画面外，手机 08_tower_4 / 5 里看不到发光件）
//   charge_full  站在楼前按住蓄满 1.25 秒（对照 08_tower_4：锤头在画面外）
//   08_tower_9_metal  同 08_tower_9，打开 GLOW.weaponMetal（手持模型的金属高光也进光晕；默认关，给用户看对比）
//   arsenal_<id> 超武（第 21 层大楼前按住打），看超武 glow 槽的光晕
// 每个开了光晕的镜头再截一张 <名>_noglow.png（同一帧停掉光晕），差出来就是光晕本身。
// --cal：仰视姿态（"pose":"t1" 换出生点）、冻结，按给的 pulse × gain 各截一张 cal_<姿态>_p<pulse>_g<gain>.png（标定总强度）。
export default async function (t) {
  const only = (t.opt('only', '') || '').split(',').filter(Boolean)
  const want = n => !only.length || only.includes(n)
  const quality = t.opt('quality', 'high')
  const cal = JSON.parse(t.opt('cal', 'null') || 'null')
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1200)
  await t.cb('onHomeTutorialAnswer', false).catch(() => {})
  await t.cb('onSetting', 'quality', quality)
  await t.wait(400)
  const hasGlow = await t.ev(() => typeof globalThis.__chailou.world.glowStats === 'function')
  console.log('画质', quality, '· 新构建（有光晕）', hasGlow)
  // --levelpx 8：第 0 级按 1/8 屏幕（= 以前按 1/4 画布起的核，A/B 对比用）；--rgba8：缓冲一律 RGBA8（测降级）；--gain：临时换总强度
  if (hasGlow && (t.opt('levelpx', '') || t.flag('rgba8'))) {
    await t.ev((px, rgba8) => { const w = globalThis.__chailou.world; if (px) w.glow.levelPx = px; if (rgba8) w.glow.halfFloat = false; w.glowResize() },
      Number(t.opt('levelpx', '0')), t.flag('rgba8'))
    await t.wait(300)
  }
  if (hasGlow && t.opt('gain', '')) await t.ev(g => { globalThis.__chailou.world.glow.gain = g }, Number(t.opt('gain', '0.3')))

  const freeze = on => t.ev(on => { globalThis.__chailou.game.frozen = on }, on)
  const untilRaf = (cond, timeout, arg) => t.page.waitForFunction(cond, { timeout, polling: 'raf' }, arg)
  const st = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game, w = c.world, s = w.stats()
    const gs = w.glowStats ? w.glowStats() : null
    return `pulse ${g.tools.glowPulse().toFixed(3)} · 绘制 ${s.drawCalls}` + (gs ? ` · 光晕 ${gs.enabled ? '开' : '关'} 格式 ${gs.format}` +
      (gs.levels && gs.levels.length ? ` 发光件图 ${gs.src.join('×')} 第0级 ${gs.levels[0].join('×')}${gs.l0IsSrc ? '（=发光件图）' : ''}` : '') +
      ` 画 ${gs.frames} 跳 ${gs.skipped} 亮着 ${gs.visible} 登记 ${gs.emitters}` : '')
  })
  const shot = async (name, note = '') => { await t.shot(name); console.log('截图', name.padEnd(24), '|', await st(), note) }
  /** 冻结着的这一帧：正常 + 停掉光晕各一张 */
  const shotPair = async (name, note = '') => {
    await t.wait(250)
    await shot(name, note)
    if (!hasGlow) return
    await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = true })
    await t.wait(250)
    await t.shot(name + '_noglow')
    await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = false })
    await t.wait(150)
  }
  const waitPulse = target => untilRaf(target => {
    const g = globalThis.__chailou.game
    if (Math.abs(g.tools.glowPulse() - target) < 0.02) { g.frozen = true; return true }
    return false
  }, 8000, target)
  const press = on => t.ev(on => { globalThis.__chailou.hold(on) }, on)
  const forcePulse = p => t.ev(p => { const g = globalThis.__chailou.game; if (p == null) delete g.tools.glowPulse; else g.tools.glowPulse = () => p }, p)

  // ---------------------------------------------------------------- 进塔第 1 层（新存档第一次进塔：免费试用破城巨锤）
  await t.cb('onHomeTower')
  await t.page.waitForFunction(() => {
    const c = globalThis.__chailou, g = c.game
    const vm = g.viewModels.get('tower_hammer')
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f1' && c.contract.working() && !g.tower.loadingText && vm && !vm.fallback
  }, { timeout: 90000, polling: 200 })
  await t.wait(1500)
  await t.ev(() => { const h = globalThis.__chailou.game.hud; h.toastSeq++; h.toast = { seq: h.toastSeq, text: ' ', color: 'white', dur: 0.01 } })
  const start = await t.ev(() => { const p = globalThis.__chailou.game.player; return { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch } })
  const place = (x, z, yaw, pitch) => t.ev((x, z, yaw, pitch) => {
    const g = globalThis.__chailou.game
    g.player.teleport(x, z); g.player.yaw = yaw; g.player.pitch = pitch; g.player.stun = 0
  }, x, z, yaw, pitch)
  const T9 = { x: start.x, z: start.z, yaw: start.yaw + 30, pitch: -55, ...JSON.parse(t.opt('t9', 'null') || 'null') }

  if (want('t1')) {
    await place(start.x, start.z, start.yaw, start.pitch)
    await t.wait(1500)
    await waitPulse(1.10)
    await shotPair('08_tower_1', '（对照 08_tower_1_开局手持破城巨锤）')
    await freeze(false)
  }
  if (want('t9')) {
    await place(T9.x, T9.z, T9.yaw, T9.pitch)
    await t.wait(1200)
    await waitPulse(1.10)
    await shotPair('08_tower_9', '（对照 08_tower_9_仰视天空与巨锤金属）')
    await freeze(false)
  }
  if (want('metal') && hasGlow && quality !== 'low') {
    await place(T9.x, T9.z, T9.yaw, T9.pitch)
    await t.ev(() => globalThis.__chailou.world.glowWeaponMetal(true))
    await t.wait(1200)
    await waitPulse(1.10)
    await shotPair('08_tower_9_metal', '（GLOW.weaponMetal：金属高光也进光晕）')
    await freeze(false)
    await t.ev(() => globalThis.__chailou.world.glowWeaponMetal(false))
  }
  if (want('glow')) {
    await place(T9.x, T9.z, T9.yaw, T9.pitch)
    await forcePulse(4.2)
    await t.wait(800)
    await freeze(true)
    await shotPair('glow42', '（glow ×4.2）')
    await freeze(false)
    await forcePulse(null)
  }
  // 标定：仰视姿态、冻结，pulse × gain 扫一遍
  if (cal && hasGlow) {
    const pose = cal.pose === 't1' ? { ...start } : T9
    await place(pose.x, pose.z, pose.yaw, pose.pitch)
    await t.wait(1200)
    const g0 = await t.ev(() => globalThis.__chailou.world.glow.gain)
    for (const p of cal.pulse || [1.1]) {
      await forcePulse(p)
      await t.wait(300)
      await freeze(true)
      for (const gain of cal.gain || [g0]) {
        await t.ev(g => { globalThis.__chailou.world.glow.gain = g }, gain)
        await t.wait(200)
        await t.shot(`cal_${cal.pose || 't9'}_p${p}_g${gain}`)
      }
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = true })
      await t.wait(200)
      await t.shot(`cal_${cal.pose || 't9'}_p${p}_noglow`)
      await t.ev(() => { globalThis.__chailou.world.post.pass.suspended = false })
      await freeze(false)
    }
    await t.ev(g => { globalThis.__chailou.world.glow.gain = g }, g0)
    await forcePulse(null)
    console.log('标定截图', (cal.pulse || []).length, '×', (cal.gain || []).length)
  }
  // 蓄满（对照 08_tower_4：锤头在画面外，看得到的是锤柄）
  if (want('charge')) {
    const r = await t.ev(() => {
      const g = globalThis.__chailou.game, m = g.site.main
      if (!m) return 'no main'
      g.placeTowerFloorStart(null, null, m)
      const [x0, , z0, x1, , z1] = m.bounds()
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, px = g.player.x, pz = g.player.z
      g.player.yaw = Math.atan2(cx - px, cz - pz) * 180 / Math.PI + 8; g.player.pitch = 6; g.player.stun = 0
      const ray = g.aimRay(60); if (!ray.wall) return 'no wall'
      const yr = g.player.yaw * Math.PI / 180, mv = Math.max(0, ray.t * Math.cos(6 * Math.PI / 180) - 1.6)
      g.player.teleport(px + Math.sin(yr) * mv, pz + Math.cos(yr) * mv, 0)
      return 'ok'
    })
    console.log('站位', r)
    await t.wait(600)
    await press(true)
    await t.wait(1250)
    await freeze(true)
    await shotPair('charge_full', '（蓄满 ×4.2）')
    await freeze(false)
    await press(false)
    await t.wait(1500)
  }
  // 超武：第 21 层，Lv30，站在最大那栋楼前对准（同 perf-arsenal）；拿在手里待机一张、按住打一张
  if (want('arsenal') && t.opt('arsenal', '')) {
    const ids = t.opt('arsenal', '').split(',')
    await t.ev(ids => { const c = globalThis.__chailou; for (const id of ids) { c.towerOwn(id); c.towerSetWeaponLevel(id, 30) } c.towerSave.data.best = 100; c.towerSetCoins(99999) }, ids)
    for (const id of ids) {
      await t.ev(() => { globalThis.__chailou.towerStart(21) })
      await t.page.waitForFunction(() => { const c = globalThis.__chailou; return c.contract.def && c.contract.def.id === 'tower_f21' && c.contract.working() && !c.game.tower.loadingText }, { timeout: 90000, polling: 200 })
      await t.ev(id => globalThis.__chailou.tower.equipWeapon(id), id)
      await t.page.waitForFunction(id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, { timeout: 20000, polling: 200 }, id)
      await t.ev(() => {
        const g = globalThis.__chailou.game
        const w = g.walls.filter(x => !x.protected).sort((a, b) => b.solid - a.solid)[0]
        const [x0, , z0, x1] = w.bounds()
        g.player.teleport((x0 + x1) / 2, z0 - 5, 0); g.player.yaw = 0; g.player.pitch = 3
      })
      await t.wait(2500)
      await freeze(true)
      await shotPair(`arsenal_${id}`, '（超武待机）')
      await freeze(false)
      await press(true)
      await t.wait(900)
      await freeze(true)
      await shotPair(`arsenal_${id}_fire`, '（超武按住打）')
      await freeze(false)
      await press(false)
      await t.wait(800)
    }
  }
  console.log('页面报错', errors.length, errors.slice(0, 3).join(' | '))
}
