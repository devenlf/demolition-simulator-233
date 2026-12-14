// 平台层（不带 Cocos）：
//   Analytics：没注入百度统计时全部静默；注入后原版 LogEvent 事件翻成 _trackEvent（合同收工 / 星级 / 用时分段、广告漏斗、
//   耗材按单累计、每单露出去重），label 只留安全字符、不带 uid / 订单号；
//   PlatformGlue：node 里（没有 window / localStorage）也能建，存储退回内存，没有激励视频 / 没配置内购时全部不可用。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

// ---------------------------------------------------------------- Analytics：没注入
{
  const A = await load(['assets/scripts/Analytics'])
  assert.equal(A.analyticsEnabled(), false)
  A.startSession({ getItem: () => null, setItem: () => {} })
  A.trackPage('/home')
  A.logGameEvent('settle', { contract: 'shack', stars: 3, timeUsed: 99 })
  A.trackEvent('x', 'y', 'z', 1)
  assert.equal(globalThis._hmt, undefined, '没注入时不建队列')
}

// ---------------------------------------------------------------- Analytics：注入以后
{
  const A = await load(['assets/scripts/Analytics']) // 同样的打包内容 = 同一个模块实例：先清状态
  A.resetAnalyticsForTest()
  const q = []
  globalThis.window = { _hmt: q }
  const ev = () => q.filter(c => c[0] === '_trackEvent').map(c => c.slice(1).join('|'))
  const store = new Map()
  A.startSession({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) })
  assert.ok(ev().includes('flow|app_start|first'))
  assert.equal(store.get('chailou233.v1.analytics.visited'), '1')

  A.trackPage('/playing/shack')
  A.trackPage('/playing/shack')
  A.trackPage('result/<b>shack')
  assert.deepEqual(q.filter(c => c[0] === '_trackPageview').map(c => c[1]), ['/playing/shack', '/result/bshack'])

  q.length = 0
  A.logGameEvent('load', { stage: 'assets', ms: 1234.4 })
  A.logGameEvent('load', { stage: 'assets', ms: 999 })
  A.logGameEvent('load', { stage: 'home', ms: 2000 })
  assert.deepEqual(ev(), ['lifecycle|load_assets|web-mobile|1234', 'lifecycle|load_home|web-mobile|2000', 'lifecycle|game_ready|first|2000'])

  q.length = 0
  A.logGameEvent('contract_start', { contract: 'shack', mode: 'new' })
  A.logGameEvent('ad_offer', { placement: 'start_supply', contract: 'shack' })
  A.logGameEvent('ad_offer', { placement: 'start_supply', contract: 'shack' })
  A.logGameEvent('ad_offer', { placement: 'crate_weapon', contract: 'shack', via: 'ad_free' })
  A.logGameEvent('ad_click', { placement: 'overtime', contract: 'shack' })
  A.logGameEvent('ad_click', { placement: 'crate_weapon', contract: 'shack', via: 'ad_free' })
  A.logGameEvent('ad_result', { placement: 'overtime', success: true, reason: 'success', used: 1 })
  A.logGameEvent('ad_result', { placement: 'crate_weapon', success: true, reason: 'ad_free', via: 'ad_free' })
  A.logGameEvent('ad_result', { placement: 'free_upkeep', success: false, reason: 'closed' })
  A.logGameEvent('ad_result', { placement: 'free_upkeep', success: false, reason: 'code_1004' })
  A.logGameEvent('ad_result', { placement: 'nope', success: false, reason: 'timeout' })
  A.logGameEvent('consumable_spend', { kind: 'explosive', amount: 120, contract: 'shack' })
  A.logGameEvent('consumable_spend', { kind: 'explosive', amount: 80, contract: 'shack' })
  A.logGameEvent('tool_buy', { id: 'sledge', price: 101, contract: 'shack', via: 'ad_gap', paid: 90, gap: 11 })
  A.logGameEvent('crate_reward', { type: 'toolbox', reward: 'coins:120 buff:speed:30' })
  A.logGameEvent('crate_reward', { type: 'gold', reward: 'trial:ad_rocket', via: 'ad_free' })
  A.logGameEvent('crate_reward', { type: 'gold', reward: 'fallback:code_1004' })
  A.logGameEvent('contract_timeout', { contract: 'shack' })
  A.logGameEvent('settle', { contract: 'shack', stars: 2, timeUsed: 150.4, replay: false })
  assert.deepEqual(ev(), [
    'contract|start|shack:new',
    'ad|offer|start_supply',
    'ad|offer|crate_weapon:card',
    'ad|request|overtime',
    'ad|complete|overtime',
    'ad|ad_free|crate_weapon',
    'ad|cancel|free_upkeep',
    'ad|fail|free_upkeep:nofill',
    'ad|fail|other:timeout',
    'economy|tool_buy|sledge:ad_gap|101',
    'crate|reward|toolbox:coins:buff|120',
    'crate|reward|gold:trial:ad_rocket:card',
    'crate|reward|gold:fallback:nofill',
    'contract|timeout|shack',
    'contract|finish|shack:met|150',
    'contract|finish_stars|shack:s2|2',
    'contract|finish_time|shack:2-3m|150',
    'economy|explosive_spend|shack|200',
  ])

  q.length = 0
  A.logGameEvent('contract_start', { contract: 'oldhouse', mode: 'replay' })
  A.logGameEvent('ad_offer', { placement: 'start_supply', contract: 'oldhouse' }) // 新的一单：露出重新算
  A.logGameEvent('contract_abandon', { contract: 'oldhouse', sec: 61.6, reason: 'home' })
  A.logGameEvent('settle', { contract: 'lv21', stars: 0, timeUsed: 900, replay: true })
  assert.deepEqual(ev(), [
    'contract|start|oldhouse:replay', 'ad|offer|start_supply', 'contract|abandon|oldhouse:home|62',
    'contract|finish|lv21:fail:replay|900', 'contract|finish_stars|lv21:s0|0',
  ])

  q.length = 0
  A.logGameEvent('training_step', { step: 3, key: 'collect' })
  A.logGameEvent('training_skip', { step: 4, key: 'sell' })
  A.logGameEvent('training_done', { skipped: 1, subsidy: 300 })
  A.logGameEvent('iap_entry_view', { source: 'home', uid: 'user-123' })
  A.logGameEvent('iap_entry_view', { source: 'home' })
  A.logGameEvent('iap_open', { source: 'home' })
  A.trackIap('buy')
  A.trackIap('success', undefined, 490)
  A.logGameEvent('Weird-Event', { a: 1 })
  A.logGameEvent('home_click', { button: 'board' })
  assert.deepEqual(ev(), [
    'training|step|3:collect', 'training|skip|4:sell', 'training|done|skipped_1|300',
    'iap|entry_view|home', 'iap|open|home', 'iap|buy|home', 'iap|success|home|490', 'ui|home_click|board',
  ])
  assert.ok(!JSON.stringify(q).includes('user-123'), '不上传账号')

  // 原版 2bf27d7 新埋点（GameGrowth / TapDB 的 training_* / tutorial_ask / milestone）：run_id、中文进度 / 节点名不上报；
  // 里程碑每台设备每节点一次（本机存储记着，换一次会话也不重报）
  q.length = 0
  A.logGameEvent('tutorial_ask', { answer: 'shown' })
  A.logGameEvent('training_start', { run_id: 'att_12ab34cd56ef_1', entry: 'ask', run_no: 1, first_run: true, completed: 0 })
  A.logGameEvent('milestone', { type: 'training', point: '第1站·走动和跳跃', key: 's1_move' })
  A.logGameEvent('milestone', { type: 'training', point: '第1站·走动和跳跃', key: 's1_move' })
  A.logGameEvent('training_target_restore', { run_id: 'att_x', step: 7, step_key: 'collapse', target: 'train_pavilion', remain_pct: 12, phase: 'enter', first_run: true })
  A.logGameEvent('training_step_end', { run_id: 'att_x', step: 7, step_key: 'collapse', result: 'exit', dur_s: 33.4, run_s: 300, restores: 1, first_run: true, progress: '砸断一根柱子' })
  A.logGameEvent('training_end', { run_id: 'att_x', result: 'exit', last_step: 7, last_key: 'collapse', run_s: 300.2, steps_done: 1, entry: 'ask' })
  A.logGameEvent('training_end', { result: 'weird', last_step: 2, run_s: 5 })
  A.logGameEvent('training_start', { entry: '<x>', run_no: 3, first_run: false })
  A.logGameEvent('milestone', { type: 'new_user', point: '完成第1单', key: 'done_1' })
  assert.deepEqual(ev(), [
    'ui|tutorial_ask|shown', 'training|start|ask:first|1', 'funnel|training|s1_move', 'training|target_restore|7:train_pavilion:enter|12',
    'training|step_end|7:collapse:exit|33', 'training|end|exit:7|300', 'training|end|other:2|5', 'training|start|other:again|3',
    'funnel|new_user|done_1',
  ])
  const sent = JSON.stringify(q)
  assert.ok(!sent.includes('att_') && !sent.includes('砸断') && !sent.includes('走动'), '不报 run_id / 中文进度 / 中文节点名')
  assert.deepEqual(JSON.parse(store.get('chailou233.v1.analytics.milestones')), ['training:s1_move', 'new_user:done_1'], '报过的里程碑记在本机')
  A.resetAnalyticsForTest()
  A.startSession({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) })
  q.length = 0
  A.logGameEvent('milestone', { type: 'training', point: '第1站·走动和跳跃', key: 's1_move' })
  A.logGameEvent('milestone', { type: 'training', point: '第2站·砸墙', key: 's2_smash' })
  assert.deepEqual(ev(), ['funnel|training|s2_smash'], '下次启动：报过的里程碑不再报')

  assert.equal(A.timeBucket(30), '0-1m')
  assert.equal(A.timeBucket(60), '1-2m')
  assert.equal(A.timeBucket(3600 * 2), '60m+')
  A.trackAdSupport(true)
  A.trackAdSupport(false)
  assert.equal(q.filter(c => c[2] === 'ad_support').length, 1)

  q.length = 0
  A.markBackground()
  A.markBackground()
  A.markForeground()
  assert.deepEqual(ev().map(s => s.split('|').slice(0, 2).join('|')), ['flow|background', 'flow|foreground'])

  // 统计出错不能打断游戏
  globalThis.window = { _hmt: { push() { throw new Error('boom') } } }
  A.logGameEvent('settle', { contract: 'shack', stars: 1, timeUsed: 10 })
  A.trackPage('/home')
  delete globalThis.window
}

// ---------------------------------------------------------------- PlatformGlue（node：没有 window / localStorage）
{
  const P = await load(['assets/scripts/PlatformGlue'])
  const p = P.initPlatform()
  assert.equal(P.initPlatform(), p, '重复调用返回同一个')
  assert.equal(p.storage.setItem('chailou233.v1.save', '{"a":1}'), false, '没有本机存储：只进内存')
  assert.equal(p.storage.getItem('chailou233.v1.save'), '{"a":1}')
  p.storage.removeItem('chailou233.v1.save')
  assert.equal(p.storage.getItem('chailou233.v1.save'), null)
  await new Promise(r => setTimeout(r, 20))
  assert.equal(p.hasAds(), false)
  assert.deepEqual(await p.adProvider('overtime'), { ok: false, reason: 'unavailable' })
  assert.deepEqual(await p.adProvider('nope'), { ok: false, reason: 'unavailable' })
  assert.equal(p.adPlaying(), false)
  assert.equal(p.adFree(), false)
  assert.equal(p.iap.available(), false, '233DS 没登录好（node 里没有 SDK）：入口不出')
  assert.equal(p.iap.owned(), false)
  assert.ok(p.sdk, '233 版有 233DS 会话')
  assert.equal(p.sdk.state, 'error', 'node 里没有 SDK：error（遮罩给「重试」）')
  assert.equal(p.iap.priceText, '¥4.9')
  assert.equal(p.iap.productName, '永久免广告卡')
  assert.equal((await p.iap.buy()).ok, false, '没登录买不了')
  assert.equal(p.isMobile(), false)
  p.vibrate('heavy')
  p.trackPage('/home')
  p.logEvent('settle', { contract: 'shack', stars: 3, timeUsed: 10 })
  let paused = null
  p.bindAudio({ setPaused: v => { paused = v } })
  assert.equal(paused, true, '233DS 没登录好（遮罩盖着）：静音')
  p.onVisibility(() => {})
  p.onChange(() => {})
}

console.log('platform ok')
