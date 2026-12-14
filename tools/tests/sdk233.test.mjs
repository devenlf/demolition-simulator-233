// 233DS 接入（Sdk233.ts / game/ranking.ts / ui/LoginGate.ts）：假的 window['233DS'] 跑
//   端内自动登录、端外恢复登录态 / 要点登录、取消、实名 / 时长阻断与恢复、登录过期、SDK 没连上与重试；
//   内购底层（未登录不给 uid、端外 PAY_NOT_SUPPORTED 当取消、免广告卡整条购买流程）；
//   排行榜（按名字找榜、没建的榜不交、登录好补交、不可玩不交、分数算法照原版 Ranking.lua）；遮罩文案。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/Sdk233', 'assets/scripts/game/ranking', 'assets/scripts/ui/LoginGate', 'assets/scripts/Iap'])
const { Sdk233Session, SDK233_CONFIG, RANK_BOARDS, rankScores, Ranking, gateContent, H5IapClient } = M
const pass = m => console.log('  通过：' + m)
const tick = () => new Promise(r => setTimeout(r, 0))

/** 假 233DS：opts 控制平台、登录结果、可玩状态、榜单 */
function fakeSdk(opts = {}) {
  const sdk = {
    calls: { init: 0, login: 0, fetch: 0, pay: 0, list: 0, submit: [], open: 0 },
    platform: opts.platform ?? 'inside',
    loginResult: opts.loginResult ?? { status: 'success', userInfo: { uid: 'u1', sid: 's' } },
    fetchResult: opts.fetchResult ?? { status: 'failure', code: 'NO_SESSION' },
    play: opts.play ?? { allowed: true },
    boards: opts.boards ?? [{ groupId: null, boards: [{ leaderboardId: 11, name: '最高合同榜' }, { leaderboardId: 12, name: '财富总榜' }] }],
    payImpl: opts.payImpl ?? (async () => 0),
    listener: null,
    lastInit: null,
    async init(o) { sdk.calls.init++; sdk.lastInit = o; if (opts.initFail) throw Object.assign(new Error('x'), { code: 'INIT_FAILED' }); return { platform: sdk.platform } },
    async login() { sdk.calls.login++; return typeof sdk.loginResult === 'function' ? sdk.loginResult() : sdk.loginResult },
    async fetchUserInfo(p) { sdk.calls.fetch++; assert.equal(p, 'user_info'); return sdk.fetchResult },
    getPlayStatus() { return sdk.play },
    onPlayStatusChange(fn) { sdk.listener = fn; return () => {} },
    async pay(info) { sdk.calls.pay++; return sdk.payImpl(info) },
    async listLeaderboards() { sdk.calls.list++; return sdk.boards },
    async submitScore(o) { sdk.calls.submit.push(o); return { status: 1 } },
    async openLeaderboard() { sdk.calls.open++ },
  }
  return sdk
}
const session = (sdk, extra = {}) => new Sdk233Session({ loadSdk: async () => sdk, ...extra })

// ---------------------------------------------------------------- 配置
assert.deepEqual(SDK233_CONFIG, { gameId: 2748156, appKey: '10000086782', cpId: '112068707', gamePackageName: 'com.wkny.hubi.xzfanb.koay' })
assert.deepEqual(RANK_BOARDS, { top: '最高合同榜', wealth: '财富总榜', tower: '爬塔最高层' })
const src = readFileSync('assets/scripts/Sdk233.ts', 'utf8')
assert.ok(!/appSecret|app_secret/i.test(src), '客户端不能有 AppSecret')
pass('233DS 初始化参数（gameId / appKey / cpId / 包名）和三个榜名')

// ---------------------------------------------------------------- 端内：自动登录、可玩 → ready
{
  const sdk = fakeSdk()
  const s = session(sdk)
  const seen = []
  s.onChange(st => seen.push(st))
  await s.start()
  assert.equal(sdk.calls.init, 1)
  assert.deepEqual(sdk.lastInit, SDK233_CONFIG)
  assert.equal(sdk.calls.login, 1, '端内直接 login')
  assert.equal(sdk.calls.fetch, 0, '端内不走 fetchUserInfo')
  assert.equal(s.state, 'ready')
  assert.equal(s.user.uid, 'u1')
  assert.equal(seen.at(-1), 'ready')
  assert.equal(s.start(), s.start(), '重复 start 是同一个')
  pass('端内：init → login → 可玩 → ready')

  // 玩着玩着不可玩（时长用完）→ blocked；恢复 → ready
  sdk.listener({ allowed: false, reason: 'PLAY_TIME_LIMIT' })
  assert.equal(s.state, 'blocked')
  assert.ok(/时长|时段/.test(s.message))
  sdk.listener({ allowed: true })
  assert.equal(s.state, 'ready')
  pass('onPlayStatusChange：不可玩 → blocked，恢复 → ready')

  // 登录过期：端内自动重新登录
  sdk.listener({ allowed: false, reason: 'SESSION_EXPIRED' })
  await tick(); await tick()
  assert.equal(sdk.calls.login, 2, '端内登录过期自动重登')
  assert.equal(s.state, 'ready')
  pass('端内登录过期：自动重新登录')
}

// ---------------------------------------------------------------- 端内：未实名 → blocked；重试后放行
{
  const sdk = fakeSdk({ play: { allowed: false, reason: 'REAL_NAME_REQUIRED' } })
  const s = session(sdk)
  await s.start()
  assert.equal(s.state, 'blocked')
  assert.ok(/实名/.test(s.message))
  sdk.play = { allowed: true }
  await s.retryOrLogin()
  assert.equal(s.state, 'ready')
  pass('登录了但未实名：blocked，「重新检查」后放行')
}

// ---------------------------------------------------------------- 端内：取消登录 / 登录被拒
{
  const sdk = fakeSdk({ loginResult: { status: 'cancel' } })
  const s = session(sdk)
  await s.start()
  assert.equal(s.state, 'need_login')
  sdk.loginResult = { status: 'failure', code: 'PLAY_TIME_LIMIT' }
  await s.retryOrLogin()
  assert.equal(s.state, 'blocked')
  sdk.loginResult = { status: 'failure', code: 'NETWORK' }
  await s.retryOrLogin()
  assert.equal(s.state, 'error')
  sdk.loginResult = { status: 'success', userInfo: { uid: 'u2' } }
  await s.retryOrLogin()
  assert.equal(s.state, 'ready')
  assert.equal(s.user.uid, 'u2')
  pass('端内取消 → 要点登录；时长限制 → blocked；其他失败 → error 可重试')
}

// ---------------------------------------------------------------- 端外：有登录态直接进；没有就等点登录
{
  const sdk = fakeSdk({ platform: 'outside', fetchResult: { status: 'success', userInfo: { uid: 'o1' } } })
  const s = session(sdk)
  await s.start()
  assert.equal(sdk.calls.login, 0, '端外有登录态不弹登录')
  assert.equal(s.state, 'ready')
  pass('端外：fetchUserInfo 恢复登录态直接进')
}
{
  const sdk = fakeSdk({ platform: 'outside', fetchResult: { status: 'failure', code: 'NO_SESSION' } })
  const s = session(sdk)
  await s.start()
  assert.equal(sdk.calls.login, 0, '端外没登录态不自动弹登录')
  assert.equal(s.state, 'need_login')
  let during = null
  sdk.loginResult = () => { during = s.state; return { status: 'success', userInfo: { uid: 'o2' } } }
  await s.retryOrLogin()
  assert.equal(during, 'logging_in')
  assert.equal(s.state, 'ready')
  sdk.listener({ allowed: false, reason: 'SESSION_EXPIRED' })
  assert.equal(s.state, 'need_login', '端外登录过期回到登录按钮')
  pass('端外：没登录态 → 「登录 233 账号」→ 登录中 → ready；过期回登录按钮')
}

// ---------------------------------------------------------------- SDK 没连上 / 初始化失败 → error，重试重新加载
{
  let n = 0
  const sdk = fakeSdk()
  const s = new Sdk233Session({ loadSdk: async () => (++n === 1 ? undefined : sdk) })
  await s.start()
  assert.equal(s.state, 'error')
  assert.ok(/没有连上/.test(s.message))
  await s.retryOrLogin()
  assert.equal(n, 2)
  assert.equal(s.state, 'ready')
  const bad = session(fakeSdk({ initFail: true }))
  await bad.start()
  assert.equal(bad.state, 'error')
  pass('SDK 没加载 / 初始化失败 → error，「重试」重新加载')
}

// ---------------------------------------------------------------- 内购底层
{
  const sdk = fakeSdk({ platform: 'outside', fetchResult: { status: 'failure', code: 'NO_SESSION' } })
  const s = session(sdk)
  const api = s.iapApi()
  await api.init()
  await assert.rejects(api.login(), /Not logged in/, '没登录不给 uid')
  sdk.loginResult = { status: 'success', userInfo: { uid: 'o3' } }
  await s.login()
  assert.deepEqual(await api.login(), { uid: 'o3' })
  sdk.payImpl = async () => { throw Object.assign(new Error('请在233乐园app内完成购买'), { code: 'PAY_NOT_SUPPORTED' }) }
  assert.equal(await api.pay({ cpOrderId: 'a', productCode: 'p', productName: 'n', price: 490, cpExtra: '' }), 10, '端外不支持支付 → 取消')
  sdk.payImpl = async () => { throw Object.assign(new Error('x'), { code: 'NETWORK' }) }
  await assert.rejects(api.pay({ cpOrderId: 'b', productCode: 'p', productName: 'n', price: 490, cpExtra: '' }))
  pass('内购底层：没登录不给 uid、端外 PAY_NOT_SUPPORTED 当取消、其他错误照抛')
}

// ---------------------------------------------------------------- 免广告卡整条流程（H5IapClient + 233DS.pay）
{
  const map = new Map()
  const storage = { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)) } }
  const sdk = fakeSdk()
  let payInfo = null
  sdk.payImpl = async info => { payInfo = info; return 0 }
  const s = session(sdk)
  const api = s.iapApi()
  const c = new H5IapClient(storage, () => {}, { loadApi: async () => api })
  assert.equal(c.configured, true)
  assert.equal(await c.ensureReady(true), 'ready')
  const r = await c.purchase()
  assert.equal(r.kind, 'success')
  assert.equal(c.hasAdFreePass, true)
  assert.equal(payInfo.productCode, 'ad_free_permanent')
  assert.equal(payInfo.price, 490)
  assert.equal(sdk.calls.pay, 1)
  pass('免广告卡：233DS 登录 → pay 0 → 发货并按 uid 存')

  const sdk2 = fakeSdk({ platform: 'outside', fetchResult: { status: 'success', userInfo: { uid: 'o9' } } })
  sdk2.payImpl = async () => { throw Object.assign(new Error('x'), { code: 'PAY_NOT_SUPPORTED' }) }
  const c2 = new H5IapClient({ getItem: () => null, setItem() {} }, () => {}, { loadApi: async () => session(sdk2).iapApi() })
  await c2.ensureReady(true)
  const r2 = await c2.purchase()
  assert.notEqual(r2.kind, 'success')
  assert.equal(c2.hasAdFreePass, false)
  assert.equal(c2.isPending, false, '端外不支持支付不留待确认订单')
  pass('免广告卡端外：不发货、不卡在处理中')
}

// ---------------------------------------------------------------- 排行榜
{
  const sdk = fakeSdk()
  const s = session(sdk)
  s.scoresNow = () => ({ top: 5012, wealth: 123456, tower: 30 })
  assert.equal(await s.submit('top', 100), false, '没登录不交')
  await s.start()
  for (let i = 0; i < 5; i++) await tick()
  assert.deepEqual(sdk.calls.submit, [{ leaderboardId: 11, score: 5012 }, { leaderboardId: 12, score: 123456 }], '登录好补交；平台没建的「爬塔最高层」不交')
  assert.equal(sdk.calls.list, 1, '榜单列表只拉一次（缓存）')
  sdk.calls.submit.length = 0
  assert.equal(await s.submit('wealth', 0), false, '0 分不交')
  assert.equal(await s.submit('wealth', 2.7e15), true)
  assert.equal(await s.submit('wealth', 2 ** 60), false, '超出安全整数不交')
  assert.deepEqual(sdk.calls.submit, [{ leaderboardId: 12, score: 2.7e15 }])
  sdk.listener({ allowed: false, reason: 'PLAY_TIME_LIMIT' })
  assert.equal(await s.submit('top', 9000), false, '不可玩不交')
  assert.equal(await s.openLeaderboard(), false, '不可玩不开榜单页')
  sdk.listener({ allowed: true })
  assert.equal(await s.openLeaderboard(), true)
  assert.equal(sdk.calls.open, 1)
  pass('排行榜：按名字找榜、登录好补交、没建的榜 / 0 分 / 不可玩都不交、开平台榜单页')
}

// 分数算法（原版 Ranking.lua：最高合同 = 第几单 × 1000 + min(999, 总星)）
{
  const order = ['a', 'b', 'c', 'd']
  assert.deepEqual(rankScores({ contractOrder: order, contracts: {}, totalStars: 0, wealth: 0, towerBest: 0 }), { top: 0, wealth: 0, tower: 0 })
  assert.deepEqual(rankScores({ contractOrder: order, contracts: { a: { stars: 3 }, c: { stars: 1 }, d: { stars: 0 } }, totalStars: 4, wealth: 1234.9, towerBest: 17 }), { top: 3004, wealth: 1234, tower: 17 })
  assert.equal(rankScores({ contractOrder: order, contracts: { b: { stars: 2 } }, totalStars: 5000, wealth: -5, towerBest: 0 }).top, 2999)
  assert.equal(rankScores({ contractOrder: order, contracts: {}, totalStars: 0, wealth: -5, towerBest: 0 }).wealth, 0)
  pass('分数算法：最高合同 = 序号 × 1000 + min(999, 总星)、财富取整不为负、爬塔最高层')

  const sent = []
  Ranking.sink = (b, v) => sent.push([b, v])
  Ranking.send('top', 0)
  Ranking.send('wealth', 10)
  Ranking.sink = () => { throw new Error('boom') }
  Ranking.send('wealth', 10) // 平台层出错不影响结算
  Ranking.sink = null
  Ranking.send('wealth', 10)
  assert.deepEqual(sent, [['wealth', 10]])
  pass('Ranking.send：0 分不交、平台层出错吞掉、没接平台层不做事')
}

// ---------------------------------------------------------------- 遮罩文案
{
  assert.equal(gateContent('ready', ''), null)
  assert.equal(gateContent('loading', '').button, null)
  assert.equal(gateContent('logging_in', '').button, null)
  assert.equal(gateContent('need_login', '').button, '登录 233 账号')
  assert.equal(gateContent('blocked', '完成实名认证后才能开始游戏。').text, '完成实名认证后才能开始游戏。')
  assert.equal(gateContent('error', '').button, '重试')
  pass('登录遮罩：可玩不显示；加载 / 登录中没按钮；没登录 / 不可玩 / 出错各有按钮')
}

// ---------------------------------------------------------------- 结算 / 爬塔接上了排行榜
{
  const flow = readFileSync('assets/scripts/game/flow.ts', 'utf8')
  assert.ok(/Records\.save\(\)\s*\n\s*Ranking\.onSettle\(r\.met\)/.test(flow), '合同结算存档后交榜')
  const tg = readFileSync('assets/scripts/main/tower-glue.ts', 'utf8')
  assert.ok(/onTowerFloor: best => \{[^\n]*Ranking\.onTowerFloor\(best\)/.test(tg), '爬塔刷新最高层交榜')
  const html = readFileSync('tools/build.mjs', 'utf8')
  assert.ok(html.includes('https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js') && !/<script[^>]*mta-h5-api/.test(html), '只注入 233DS，不注入独立内购 SDK')
  pass('合同结算 / 爬塔最高层接排行榜；构建只注入 233DS')
}

console.log('sdk233 ok')
