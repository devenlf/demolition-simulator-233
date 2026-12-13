// 233 激励视频 SDK 回调分支（assets/scripts/Ads.ts，迁移验收 P3 / D1，按 .233-agent/skills/iaa/SKILL.md）：
//   用假的 window.MetaH5Ad 逐个喂回调，确认只有 code 0 + adType 1 + status 4 才算看完；关闭 / 跳过后 1.5 秒宽限接迟到的 4；
//   播放失败、错误码、广告类型不对都不算；同一时间只放一个；播放后最长等 10 分钟；不支持 / 查询失败时整个不可用。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const { loadRewardedAds, disabledAds } = await load(['assets/scripts/Ads'])
const sleep = ms => new Promise(r => setTimeout(r, ms))

// 记下 Ads.ts 设过的定时器时长（找 10 分钟兜底）
const delays = []
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (fn, ms, ...a) => { delays.push(ms); return realSetTimeout(fn, ms, ...a) }

/** 装一个假 SDK：support = isAdSupport 的回包；script(cb) = 每次 showAd 时怎么回调 */
function install(support, script) {
  const sdk = {
    shows: 0,
    isAdSupport(type, cb) { assert.equal(type, 1); realSetTimeout(() => cb(support), 5) },
    showAd(type, cb) { assert.equal(type, 1); sdk.shows++; script(cb) },
  }
  globalThis.window = { MetaH5Ad: sdk, crypto: { getRandomValues: a => a } }
  globalThis.document = { readyState: 'complete', getElementById: id => (id === '233-reward-sdk' ? { addEventListener() {} } : null) }
  return sdk
}
const send = (cb, status, extra = {}) => cb({ adType: 1, code: 0, message: 'success', data: { type: 1, status }, ...extra })
/** 按 [延迟 ms, status | 回包对象] 的顺序回调 */
const seq = steps => cb => {
  for (const [ms, s] of steps) realSetTimeout(() => (typeof s === 'number' ? send(cb, s) : cb(s)), ms)
}
const ok = msg => console.log('  通过：' + msg)

// ---------------------------------------------------------------- 支持性查询
for (const [why, support] of [
  ['data 0（不支持）', { adType: 1, code: 0, message: 'success', data: 0 }],
  ['code -1（查询出错）', { adType: 1, code: -1, message: 'error', data: 1 }],
  ['回包不是对象', null],
]) {
  install(support, () => assert.fail('不支持时不能拉起视频'))
  const ads = await loadRewardedAds()
  assert.equal(ads, disabledAds, why)
  assert.equal(ads.available('overtime'), false)
  assert.equal(await ads.show('overtime'), 'unavailable')
  ok(`isAdSupport ${why} → 不可用，入口不出`)
}
{
  globalThis.window = { crypto: { getRandomValues: a => a } } // 脚本没加载上：没有 MetaH5Ad
  globalThis.document = { readyState: 'complete', getElementById: id => (id === '233-reward-sdk' ? { addEventListener() {} } : null) }
  assert.equal(await loadRewardedAds(), disabledAds)
  ok('SDK 脚本没加载上（window.MetaH5Ad 不存在）→ 不可用')
}

// ---------------------------------------------------------------- 播放回调
const SUPPORT = { adType: 1, code: 0, message: 'success', data: 1 }
async function play(steps, placement = 'overtime') {
  const sdk = install(SUPPORT, seq(steps))
  const ads = await loadRewardedAds()
  assert.notEqual(ads, disabledAds)
  const t0 = Date.now()
  const r = await ads.show(placement)
  return { r, ms: Date.now() - t0, shows: sdk.shows }
}

let x = await play([[10, 0], [40, 4], [60, 1]])
assert.equal(x.r, 'completed'); ok('0 → 4 → 1：看完，发奖')
x = await play([[10, 0], [20, 3], [40, 4]])
assert.equal(x.r, 'completed'); ok('0 → 3（点了广告）→ 4：看完')
x = await play([[10, 0], [30, 1]])
assert.equal(x.r, 'dismissed'); assert.ok(x.ms >= 1450 && x.ms < 2500, `关闭后等了 ${x.ms} ms`)
ok(`0 → 1（关闭）：等满 1.5 秒宽限（实测 ${x.ms} ms）后按没看完处理`)
x = await play([[10, 0], [30, 2]])
assert.equal(x.r, 'dismissed'); ok('0 → 2（跳过）：没看完')
x = await play([[10, 0], [30, 1], [1030, 4]])
assert.equal(x.r, 'completed'); ok('关闭后 1 秒才来 status 4：在宽限内，照样发奖')
x = await play([[10, 0], [30, 1], [2030, 4]])
assert.equal(x.r, 'dismissed'); ok('关闭后 2 秒才来 status 4：超过宽限，不发奖')
x = await play([[10, 0], [30, -1]])
assert.equal(x.r, 'failed'); ok('status -1（播放失败）：不发奖')
x = await play([[10, { adType: 1, code: -1, message: 'error', data: { type: 1, status: 4 } }]])
assert.equal(x.r, 'failed'); ok('code -1 即使带 status 4：不发奖')
x = await play([[10, { adType: 2, code: 0, message: 'success', data: { type: 2, status: 4 } }]])
assert.equal(x.r, 'failed'); ok('adType 不是 1（不是激励视频）即使 status 4：不发奖')
x = await play([[10, { adType: 1, code: 0, message: 'success' }]])
assert.equal(x.r, 'failed'); ok('回包没有 data.status：不发奖')
x = await play([[10, 0], [20, 4], [25, 4], [30, 4]])
assert.equal(x.r, 'completed'); ok('重复的 status 4 只结算一次')
x = await play([[10, 4]], 'no_such_placement')
assert.equal(x.r, 'unavailable'); assert.equal(x.shows, 0); ok('不认识的点位：不拉起')
{
  // 9 + 7 个点位（原版 7dfc5a9 加了一键满级 upgrade_max、看视频拿工具 tool_free；2bf27d7 爬塔 tower_*）都能拉起
  const { ACTIVE_PLACEMENTS } = await load(['assets/scripts/Ads'])
  assert.deepEqual([...ACTIVE_PLACEMENTS].sort(), ['crate_boost', 'crate_weapon', 'free_upgrade', 'free_upkeep', 'overtime', 'start_supply', 'tool_free', 'tool_short',
    'tower_double', 'tower_free_up', 'tower_overdrive', 'tower_reroll', 'tower_revive', 'tower_starter', 'tower_weapon', 'upgrade_max'])
  for (const pl of ['upgrade_max', 'tool_free', 'tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']) {
    x = await play([[10, 0], [20, 4], [30, 1]], pl)
    assert.equal(x.r, 'completed', pl)
  }
  ok('16 个点位；upgrade_max / tool_free 和爬塔 7 个点位看完照样发奖')
}

// ---------------------------------------------------------------- 同一时间只放一个 + 10 分钟兜底
{
  delays.length = 0
  const sdk = install(SUPPORT, seq([[10, 0], [300, 4]]))
  const ads = await loadRewardedAds()
  const p1 = ads.show('overtime')
  const r2 = await ads.show('free_upkeep')
  assert.equal(r2, 'failed', '第二个请求直接拒绝')
  assert.equal(await p1, 'completed')
  assert.equal(sdk.shows, 1, 'showAd 只调了一次')
  ok('播放中再点：第二个请求直接拒绝，showAd 只调 1 次')
  assert.ok(delays.includes(10 * 60 * 1000), `播放后最长等 10 分钟（定时器 ${delays.filter(d => d > 10000).join(',')} ms）`)
  ok('播放开始后的兜底等待 = 10 分钟（600000 ms）')
  const r3 = await ads.show('free_upkeep')
  assert.equal(r3, 'completed'); ok('上一个结束后可以再放')
}
{
  // 宽限里的关闭不会把下一次请求的结果带歪：关闭 → 宽限结束 → 再放一次看完
  const sdk = install(SUPPORT, cb => { if (sdk.shows === 1) seq([[10, 0], [20, 1]])(cb); else seq([[10, 0], [20, 4]])(cb) })
  const ads = await loadRewardedAds()
  assert.equal(await ads.show('overtime'), 'dismissed')
  assert.equal(await ads.show('overtime'), 'completed')
  ok('关闭一次后再看一次：第二次正常发奖')
}

globalThis.setTimeout = realSetTimeout
console.log('rewarded-sdk ok')
