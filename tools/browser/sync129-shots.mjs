// 同步原版 1c2e7b6（Maker 1.0.29，port/sync129）界面改动的验收截图（run.mjs 外壳）：f0f143e 大招冷却跨层保留 + 一分钟以上 m:ss 显示——
//   放完黑洞大招（M5tune 起冷却 6 × 12.25 = 73.5 秒）：手机技能键「1:13」（字号 0.44）/ 电脑技能按钮「⚡ 冷却 1:13」、再按提示「冷却中 1:13」、
//   超武面板武器行「… · 技能 1 分 14 秒 CD」（整备 / 面板开着冷却照走）、去下一层后冷却还在走（跨层保留）、核爆 Lv1 冷却 16 分钟「16:00」。
// 对照：资料/爬塔验收/终验截图_7956a10/skill_new.png（f0f143e 之前的版本，技能键写「73s / 163s / 288s」）。
//   node tools/browser/run.mjs tools/browser/sync129-shots.mjs --gpu --size 844x390@2 --port 18542 --out .cache/sync129-shots/mobile
//   node tools/browser/run.mjs tools/browser/sync129-shots.mjs --gpu --pc --size 1280x590@1 --port 18543 --out .cache/sync129-shots/pc
import { until } from './scenarios/_flow.mjs'

export default async function (t) {
  const errors = []
  t.page.on('pageerror', e => errors.push(e.message))
  await t.open()
  await t.ready()
  await t.wait(1200)
  const st = () => t.ev(() => {
    const c = globalThis.__chailou, g = c.game
    const cur = g.tools.current()
    const toasts = (g.hud.log || []).slice(-1).map(x => x.text).join(' / ')
    const btn = document.getElementById('hud_skill_btn')
    return `第 ${c.tower.displayFloor()} 层 · 工具 ${cur ? cur.id : '-'} · ultCd ${g.ultCd.toFixed(1)} · 冷却表 ${JSON.stringify([...g.skillCds].map(([k, v]) => [k, Math.round(v)]))}` +
      ` · 弹层 ${g.tower.prepOpen ? '整备' : '-'} · 最近提示「${toasts}」${btn ? ' · 按钮「' + btn.textContent + '」' : ''}`
  })
  const shot = async (name, note = '') => {
    await t.shot(name)
    console.log('截图', name, '|', await st(), note)
  }
  const waitFloor = n => until(t, n => {
    const c = globalThis.__chailou
    return c.tower.active() && c.contract.def && c.contract.def.id === 'tower_f' + n && c.contract.working() && !c.game.tower.loadingText
  }, 90000, n)
  const face = () => t.ev(() => {
    const g = globalThis.__chailou.game, m = g.site.main
    if (!m) return 'no main'
    g.placeTowerFloorStart(null, null, m)
    const [x0, , z0, x1, , z1] = m.bounds()
    g.player.yaw = Math.atan2((x0 + x1) / 2 - g.player.x, (z0 + z1) / 2 - g.player.z) * 180 / Math.PI
    g.player.pitch = 6
    g.player.stun = 0
    return 'ok'
  })
  const equip = async (id, lv, floor) => {
    await t.ev((id, lv, floor) => {
      const c = globalThis.__chailou
      c.towerOwn(id); c.towerSetWeaponLevel(id, lv)
      c.towerSave.data.best = Math.max(c.towerSave.data.best || 0, 120)
      c.towerCards.closeAll()
      c.towerStart(floor)
    }, id, lv, floor)
    await waitFloor(floor)
    await t.ev(id => { const c = globalThis.__chailou; c.tower.equipWeapon(id); c.towerArsenal.get(id).Clear() }, id)
    await until(t, id => { const vm = globalThis.__chailou.game.viewModels.get(id); return vm && !vm.fallback }, 15000, id)
    await t.wait(400)
  }

  await t.cb('onHomeTutorialAnswer', false)
  await t.wait(400)
  await t.cb('onHomeTower')
  await waitFloor(1)
  await t.ev(() => { globalThis.__chailou.towerSetCoins(88000) })

  // 黑洞 Lv1 第 20 层：放大招 → 冷却 73.5 秒（m:ss）
  await equip('black_hole', 1, 20)
  console.log('机位', await face())
  await t.wait(600)
  await t.ev(() => { const c = globalThis.__chailou; c.game.skillCds.clear(); c.skill() })
  await t.wait(1600)
  await shot('01_black_hole_cd', '（技能键 / 按钮写 m:ss：手机「1:12」字号 0.44，电脑「⚡ 冷却 1:12」）')
  await t.ev(() => globalThis.__chailou.skill())
  await t.wait(250)
  await shot('02_black_hole_cd_toast', '（冷却中再按：提示「冷却中 m:ss」）')

  // 整备 → 超武面板：黑洞那一行「… · 技能 1 分 14 秒 CD」（整备 / 面板开着大招冷却照走）
  await t.ev(() => { const c = globalThis.__chailou; c.tower.openPrep(); c.game.tower.openSuper(true) })
  await t.wait(700)
  await t.ev(() => {
    const body = document.getElementById('tower_super_view')
    if (!body) return
    const el = [...body.querySelectorAll('*')].find(e => e.children.length === 0 && /黑洞坍缩器/.test(e.textContent || ''))
    if (el) el.scrollIntoView({ block: 'center' })
  })
  await t.wait(1500)
  const rowText = await t.ev(() => {
    const body = document.getElementById('tower_super_view')
    return body ? [...body.querySelectorAll('*')].filter(e => e.children.length === 0 && /CD/.test(e.textContent || '')).map(e => e.textContent).join(' ｜ ') : ''
  })
  console.log('超武面板 CD 文案：', rowText)
  await shot('03_super_row_cd', '（超武面板黑洞一行「… · 技能 1 分 14 秒 CD」；面板开着大招冷却照走）')
  await t.ev(() => { const g = globalThis.__chailou.game; g.tower.backFromSuper(); g.tower.prepAction('close') })
  await t.wait(300)

  // 去第 21 层：冷却跨层保留
  await t.ev(() => { const c = globalThis.__chailou; c.towerCards.closeAll(); c.towerStart(21) })
  await waitFloor(21)
  await t.ev(() => { const c = globalThis.__chailou; c.tower.equipWeapon('black_hole') })
  await t.wait(1500)
  await shot('04_next_floor_cd_kept', '（换到第 21 层：黑洞大招冷却还在走，没清掉）')

  // 核爆 Lv1：冷却 30 × 32 = 960 秒「16:00」
  await equip('nuke', 1, 20)
  await face()
  await t.ev(() => { const c = globalThis.__chailou; c.game.skillCds.clear(); c.skill() })
  await t.wait(2500)
  await shot('05_nuke_cd', '（核爆大招冷却 16 分钟：「15:58」一类）')

  console.log(errors.length ? '页面报错：' + errors.join(' | ') : '0 页面报错')
}
