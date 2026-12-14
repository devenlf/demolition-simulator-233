// 内购（Iap.ts，永久免广告卡 ad_free_permanent）：
//   没配置 appKey / cpId 时 available 为假、不碰 SDK、不发请求、不写存储；不能残留大海捞针的 appKey / cpId；
//   配置后（测试里注入假的 appKey 和假 SDK）：成功发货并按 uid 持久化、换号不串、重开读回；
//   取消 / 失败解锁、结果未知保留订单锁不重复付款、写锁失败不发起支付、付款成功但保存失败可重试（不二次扣款）、订单幂等。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from './_bundle.mjs'

const M = await load(['assets/scripts/Iap'])
const {
  AD_FREE_PRODUCT, H5IapClient, IAP_APP_KEY, IAP_CP_ID, IAP_PRODUCTS, IAP_STATE_KEY, iapAccountKey, iapConfigured,
  classifyPayResult, persistAdFreeEntitlement, hasAdFreeEntitlement,
} = M

/** 记录读写的内存存储；failWrites = true 时 setItem 抛异常 */
function memStorage() {
  const map = new Map()
  const s = {
    map, reads: 0, writes: 0, failWrites: false,
    getItem(k) { s.reads++; return map.has(k) ? map.get(k) : null },
    setItem(k, v) { if (s.failWrites) throw new Error('quota'); s.writes++; map.set(k, String(v)) },
  }
  return s
}

/** 假 233 SDK：pay 依次返回 results 里的值（函数则调用） */
function fakeApi(uid, results = []) {
  const api = {
    calls: { init: 0, login: 0, pay: 0 }, lastPay: null, uid,
    async init(appKey, cpId) { api.calls.init++; assert.ok(appKey && cpId, 'init 要带 appKey / cpId') },
    async login() { api.calls.login++; return { uid: api.uid, sid: 'secret-session' } },
    async pay(info) {
      api.calls.pay++
      api.lastPay = info
      const r = results.shift()
      return typeof r === 'function' ? r(info) : r
    },
  }
  return api
}

// ---------------------------------------------------------------- 商品与配置
assert.equal(IAP_PRODUCTS.length, 1, '拆楼只卖一件商品')
assert.equal(AD_FREE_PRODUCT.productCode, 'ad_free_permanent')
assert.equal(AD_FREE_PRODUCT.price, 490)
assert.equal(AD_FREE_PRODUCT.priceText, '¥4.9')
assert.ok(/金色军火箱/.test(AD_FREE_PRODUCT.description) && /开箱加倍/.test(AD_FREE_PRODUCT.description), '说明写清管哪两个点位')
assert.ok(!/全部|所有/.test(AD_FREE_PRODUCT.description), '不能夸大成免全部广告')
assert.equal(IAP_STATE_KEY, 'chailou233.v1.iap')
assert.equal(iapAccountKey('a b'), 'chailou233.v1.iap.a%20b')
// appKey = 233 后台「拆楼模拟器」（gameId 2748156，game/sdk-config 查到）；cpId 是开发者账号级的，同账号游戏共用
assert.equal(IAP_APP_KEY, '10000086782')
assert.equal(IAP_CP_ID, '112068707')
assert.equal(iapConfigured(), true)
assert.equal(iapConfigured('k', ''), false)
assert.equal(iapConfigured('k', 'c'), true)
const src = readFileSync('assets/scripts/Iap.ts', 'utf8')
assert.ok(!src.includes('10000079638'), 'Iap.ts 里不能有大海捞针的 appKey')
assert.ok(!/mta-h5-api\.js'|H5MetaApi\b.*window/.test(src.replace(/^\/\/.*$/gm, '')), '不再自己去找独立内购 SDK（走 233DS）')
assert.ok(!/needle-haystack|mecha|storm/i.test(src), '大海捞针的存储键 / 皮肤 / 吸草器商品要删干净')

// ---------------------------------------------------------------- 没配置：什么都不做
{
  const st = memStorage()
  let loads = 0
  const api = fakeApi('u1', [0])
  globalThis.window = { H5MetaApi: api } // 就算页面里真有 SDK 也不能碰
  const c = new H5IapClient(st, () => {}, { appKey: '', cpId: '', loadApi: async () => { loads++; return api } })
  assert.equal(c.configured, false)
  assert.equal(c.readyStatus, 'disabled')
  assert.equal(await c.ensureReady(true), 'disabled')
  const r = await c.purchase()
  assert.equal(r.kind, 'unavailable')
  assert.equal(c.hasAdFreePass, false)
  assert.equal(loads, 0, '没配置不等 SDK')
  assert.deepEqual(api.calls, { init: 0, login: 0, pay: 0 }, '没配置不 init / login / pay')
  assert.equal(st.reads + st.writes, 0, '没配置不读写存储')
  delete globalThis.window
}

// ---------------------------------------------------------------- 结果分类
assert.equal(classifyPayResult(0, 'o').kind, 'success')
assert.equal(classifyPayResult({ code: 0 }, 'o').kind, 'success')
assert.equal(classifyPayResult(8, 'o').kind, 'failed')
assert.equal(classifyPayResult({ code: 10 }, 'o').kind, 'cancelled')
for (const weird of ['0', { code: '0' }, undefined, null, true, 3, { data: { code: 0 } }]) {
  assert.equal(classifyPayResult(weird, 'o').kind, 'unknown', `结果 ${JSON.stringify(weird)} 只能算未知`)
}

const CFG = { appKey: 'test-app', cpId: 'test-cp' }
const client = (st, api, onChange = () => {}) => new H5IapClient(st, onChange, { ...CFG, loadApi: async () => api })
const record = (st, uid) => JSON.parse(st.map.get(iapAccountKey(uid)) || 'null')

// ---------------------------------------------------------------- 成功发货、持久化、换号不串
{
  const st = memStorage()
  const api = fakeApi('u1', [0])
  const c = client(st, api)
  assert.equal(await c.ensureReady(), 'ready')
  assert.equal(c.uid, 'u1')
  assert.equal(c.hasAdFreePass, false)
  const r = await c.purchase()
  assert.equal(r.kind, 'success', r.message)
  assert.equal(api.calls.pay, 1)
  assert.match(api.lastPay.cpOrderId, /^adfree_[0-9a-z]+_[0-9a-f]{32}$/)
  assert.equal(api.lastPay.productCode, 'ad_free_permanent')
  assert.equal(api.lastPay.price, 490)
  assert.ok(api.lastPay.cpExtra.length <= 128 && !api.lastPay.cpExtra.includes('secret'))
  assert.equal(c.hasAdFreePass, true)
  const rec = record(st, 'u1')
  assert.equal(rec.adFreePermanent, true)
  assert.equal(rec.adFreeUid, 'u1')
  assert.equal(rec.adFreeOrderId, api.lastPay.cpOrderId)
  assert.deepEqual(rec.grantedOrderIds, [api.lastPay.cpOrderId])
  assert.equal(rec.pendingOrder, undefined, '发货后订单锁清掉')
  // 已有卡：不再拉起支付
  const again = await c.purchase()
  assert.equal(again.kind, 'owned')
  assert.equal(api.calls.pay, 1)
  // 重开游戏：同一个账号读回权益
  const c2 = client(st, fakeApi('u1'))
  await c2.ensureReady()
  assert.equal(c2.hasAdFreePass, true)
  // 换了 233 账号：不串
  const c3 = client(st, fakeApi('u2'))
  await c3.ensureReady()
  assert.equal(c3.uid, 'u2')
  assert.equal(c3.hasAdFreePass, false)
  // 存储里被改成别人的记录：读出错，当没有、也不发起支付
  st.map.set(iapAccountKey('u3'), JSON.stringify({ adFreePermanent: true, adFreeUid: 'u1', adFreeOrderId: 'x' }))
  const api4 = fakeApi('u3', [0])
  const c4 = client(st, api4)
  await c4.ensureReady()
  assert.equal(c4.hasAdFreePass, false)
  assert.equal((await c4.purchase()).kind, 'storage_error')
  assert.equal(api4.calls.pay, 0)
}

// ---------------------------------------------------------------- 取消 / 失败：解锁，可以再买
{
  const st = memStorage()
  const api = fakeApi('u1', [10, 8, { code: 0 }])
  const c = client(st, api)
  assert.equal((await c.purchase()).kind, 'cancelled')
  assert.equal(record(st, 'u1').pendingOrder, undefined)
  assert.equal(c.hasAdFreePass, false)
  assert.equal((await c.purchase()).kind, 'failed')
  assert.equal(record(st, 'u1').pendingOrder, undefined)
  assert.equal((await c.purchase()).kind, 'success')
  assert.equal(c.hasAdFreePass, true)
  assert.equal(api.calls.pay, 3)
}

// ---------------------------------------------------------------- 结果未知 / SDK 异常：保留订单锁、不发货、不让重复付款
{
  const st = memStorage()
  const api = fakeApi('u1', ['0'])
  const c = client(st, api)
  const r = await c.purchase()
  assert.equal(r.kind, 'unknown')
  assert.ok(r.message.includes(api.lastPay.cpOrderId), '提示里带订单号方便找客服')
  assert.equal(c.hasAdFreePass, false)
  assert.equal(record(st, 'u1').pendingOrder.status, 'unknown')
  assert.equal(c.recovery, 'unresolved')
  const r2 = await c.purchase()
  assert.equal(r2.kind, 'unknown')
  assert.equal(api.calls.pay, 1, '有未确认的订单就不再拉起支付')
  // 刷新页面以后锁还在
  const c2 = client(st, fakeApi('u1', [0]))
  await c2.ensureReady()
  assert.equal(c2.recovery, 'unresolved')

  const st2 = memStorage()
  const api2 = fakeApi('u1', [() => { throw new Error('bridge broken') }])
  const c3 = client(st2, api2)
  assert.equal((await c3.purchase()).kind, 'unknown')
  assert.equal(record(st2, 'u1').pendingOrder.status, 'unknown')
}

// ---------------------------------------------------------------- 写订单锁失败：不发起支付
{
  const st = memStorage()
  const api = fakeApi('u1', [0])
  const c = client(st, api)
  await c.ensureReady()
  st.failWrites = true
  const r = await c.purchase()
  assert.equal(r.kind, 'storage_error')
  assert.equal(api.calls.pay, 0)
}

// ---------------------------------------------------------------- 付款成功但保存失败：再点 = 重试保存，不二次扣款
{
  const st = memStorage()
  const api = fakeApi('u1', [() => { st.failWrites = true; return 0 }])
  const c = client(st, api)
  const r = await c.purchase()
  assert.equal(r.kind, 'storage_error')
  assert.ok(r.message.includes('不会再次扣款'))
  assert.equal(c.recovery, 'saving')
  assert.equal(c.hasAdFreePass, false, '没存上之前不算拥有')
  const orderId = api.lastPay.cpOrderId
  st.failWrites = false
  const r2 = await c.purchase()
  assert.equal(r2.kind, 'success')
  assert.equal(api.calls.pay, 1, '重试保存不再拉起支付')
  assert.equal(c.hasAdFreePass, true)
  assert.equal(record(st, 'u1').adFreeOrderId, orderId)
  assert.equal(c.recovery, 'none')
}

// ---------------------------------------------------------------- 发货幂等
{
  let writes = 0
  const write = () => { writes++ }
  const s1 = persistAdFreeEntitlement({}, 'order-1', 'u1', write)
  assert.ok(hasAdFreeEntitlement(s1, 'u1'))
  const s2 = persistAdFreeEntitlement(s1, 'order-1', 'u1', write)
  assert.equal(s2, s1, '同一订单重复回调原样返回')
  assert.equal(writes, 1)
  const s3 = persistAdFreeEntitlement(s2, 'order-2', 'u1', write)
  assert.equal(s3.adFreeOrderId, 'order-1', '已有卡时保留第一次的订单号')
  assert.deepEqual(s3.grantedOrderIds, ['order-1', 'order-2'])
  assert.throws(() => persistAdFreeEntitlement(s3, 'order-3', 'u2', write), /mismatch/)
  let s = {}
  for (let i = 0; i < 40; i++) s = persistAdFreeEntitlement({ ...s, pendingOrder: { x: 1 } }, 'o' + i, 'u1', () => {})
  assert.equal(s.grantedOrderIds.length, 16, '订单号历史只留最近 16 个')
}

// ---------------------------------------------------------------- 并发：支付中再点返回 busy
{
  const st = memStorage()
  let release
  const api = fakeApi('u1', [() => new Promise(r => { release = r })])
  const c = client(st, api)
  const p = c.purchase()
  await new Promise(r => setTimeout(r, 10))
  assert.equal(c.isPending, true)
  assert.equal((await c.purchase()).kind, 'busy')
  release(0)
  assert.equal((await p).kind, 'success')
  assert.equal(api.calls.pay, 1)
}

console.log('iap ok')
