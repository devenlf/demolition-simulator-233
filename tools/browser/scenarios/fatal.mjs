// 验收 E4 出错兜底：单帧出错只记日志；每帧都出错 2 秒以上、WebGL 上下文丢失、启动阶段出错 → 弹「重新加载」、停帧、静音、
// 上报 flow/fatal/<类型>_<阶段>；点「重新加载」能恢复。
//   node tools/browser/run.mjs tools/browser/scenarios/fatal.mjs
import assert from 'node:assert/strict'

const fatalOf = t => t.ev(() => {
  const el = document.getElementById('cl-fatal')
  if (!el) return null
  return { title: el.querySelector('.cl-fatal-title').textContent, code: el.querySelector('.cl-fatal-code').textContent, text: el.querySelector('.cl-fatal-text').textContent }
})
const fatalEvents = async t => (await t.hmt()).filter(c => c[0] === '_trackEvent' && c[1] === 'flow' && c[2] === 'fatal').map(c => c[3])
const frames = t => t.ev(() => globalThis.cc.director.getTotalFrames())

export default async function (t) {
  const ok = msg => console.log('通过：' + msg)

  // ---------------------------------------------------------------- 1. 单个错误：只记日志，照常跑
  await t.open()
  await t.ready()
  await t.wait(800)
  await t.ev(() => {
    const g = globalThis.__chailou.glue
    const orig = g.build.bind(g)
    let once = true
    g.build = p => { if (once) { once = false; throw new Error('测试：单帧出错') } return orig(p) }
  })
  const f0 = await frames(t)
  await t.wait(1500)
  assert.equal(await fatalOf(t), null, '单个错误不弹兜底')
  assert.ok((await frames(t)) - f0 > 10, '照常出帧')
  assert.ok(t.logs.some(l => l.includes('测试：单帧出错')), '错误进了日志')
  ok('单帧出错：只记日志（console.error [frame]），不弹兜底，游戏照常出帧')

  // ---------------------------------------------------------------- 2. 每帧都出错 2 秒以上
  await t.ev(() => { globalThis.__chailou.glue.build = () => { throw new Error('测试：每帧出错') } })
  await t.wait(1000)
  assert.equal(await fatalOf(t), null, '1 秒内还不弹')
  await t.wait(2500)
  let f = await fatalOf(t)
  assert.ok(f, '持续出错 2 秒以上弹兜底')
  assert.equal(f.code, '错误代码：js-play')
  const fr1 = await frames(t)
  await t.wait(600)
  assert.equal(await frames(t), fr1, '停帧')
  assert.equal(await t.ev(() => globalThis.__chailou.sfx.paused === true), true, '静音')
  assert.deepEqual(await fatalEvents(t), ['js_play'])
  await t.shot('fatal-js-play')
  ok(`每帧出错 2 秒以上：弹「${f.title}」（${f.code}），停帧、静音，上报 flow/fatal/js_play`)

  // 点「重新加载」能恢复
  await t.ev(() => document.querySelector('#cl-fatal .cl-fatal-btn').click())
  await t.page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }).catch(() => {})
  await t.ready()
  assert.equal(await fatalOf(t), null)
  ok('点「重新加载」：页面重新加载，回到首页')

  // ---------------------------------------------------------------- 3. WebGL 上下文丢失
  await t.wait(800)
  await t.cb('onHomeMain') // 进第 1 单，看局内丢画面
  await t.wait(2500)
  const lost = await t.ev(() => {
    const c = globalThis.cc.game.canvas
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    const ext = gl && gl.getExtension('WEBGL_lose_context')
    if (!ext) return false
    ext.loseContext()
    return true
  })
  assert.ok(lost, '浏览器支持 WEBGL_lose_context')
  await t.wait(800)
  f = await fatalOf(t)
  assert.ok(f && f.code === '错误代码：gl_lost-play', `WebGL 丢失弹兜底：${JSON.stringify(f)}`)
  assert.deepEqual(await fatalEvents(t), ['gl_lost_play'])
  assert.equal(await t.ev(() => globalThis.__chailou.sfx.paused === true), true, '静音')
  await t.shot('fatal-gl-lost')
  ok(`WebGL 上下文丢失：弹「${f.title}」（${f.code}），上报 flow/fatal/gl_lost_play，静音`)

  // ---------------------------------------------------------------- 4. 启动阶段出错（加载页上，首页还没出来）
  await t.reload()
  await t.page.waitForFunction(() => {
    const s = globalThis.cc && globalThis.cc.director && globalThis.cc.director.getScene()
    return !!(s && s.getComponentInChildren('ChailouGame'))
  }, { timeout: 30000, polling: 20 })
  const early = await t.ev(() => !globalThis.__chailou)
  await t.ev(() => {
    const b = globalThis.cc.director.getScene().getComponentInChildren('ChailouGame')
    b.fail(new RangeError('Array buffer allocation failed'))
  })
  await t.wait(500)
  f = await fatalOf(t)
  assert.ok(early, '首页出来之前')
  assert.ok(f && f.code === '错误代码：oom-boot' && f.title === '游戏加载失败', JSON.stringify(f))
  assert.deepEqual(await fatalEvents(t), ['oom_boot'])
  await t.shot('fatal-oom-boot')
  ok(`启动阶段内存不够：弹「${f.title}」（${f.code}），上报 flow/fatal/oom_boot`)
}
