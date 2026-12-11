// 233 乐园 H5 内购（window.H5MetaApi，本地发货，没有游戏服务端）。拆楼只卖一件商品：
//   ¥4.9「永久免广告卡」（productCode ad_free_permanent）——局内宝箱的两个激励视频点位
//   （crate_weapon 金色军火箱领武器、crate_boost 开箱加倍）不放视频直接领；其余 5 个点位照旧看视频。
//   规则本身在 game/ads.ts（AD_FREE_PLACEMENTS / AdService.adFree），这里只管买、存、查。
//
// appKey / cpId：要等 233 后台建好「拆楼」这款游戏后用 `233 game/iap-config` 查到再填到下面两个常量。
//   **不要**沿用大海捞针的。留空时 iapConfigured() = false：
//   入口不显示、不等 SDK、不 init / login / pay、不发任何请求（tools/build.mjs 也不往 index.html 注入内购 SDK）。
//
// 稳健做法沿用大海捞针 233 版：
//   - 权益按 233 账号（login 返回的 uid）分开存：chailou233.v1.iap.<uid>；换号不串权益。
//   - 发起 pay 之前先把「待支付订单」写进本机存储（兼作存储可写的预检 + 跨刷新的订单锁）；写不进去就不发起支付。
//   - pay 结果只认数字 0 / 8 / 10（或 { code } 里的这三个数字）：0 成功才发货；8 失败、10 取消解锁；
//     其余（字符串、缺失、reject、60 秒没回）一律「结果未知」：保留订单锁、不发货、不让重复付款，提示联系客服核对。
//   - 成功但本地保存失败（storage_error）：回执留在内存里，再点购买 = 重试保存，不会二次扣款。
//   - 发过货的订单号记在 grantedOrderIds（最近 16 个），同一订单重复回调只发一次（幂等）。
//   - 支付超时只结束界面等待；迟到的成功回执照样给原 uid 发货。

export const IAP_SDK_SCRIPT_ID = '233-iap-sdk'
export const IAP_SDK_URL = 'https://wstatic-01-ali.233leyuan.com/common/h5API/mta-h5-api.js'
/** 233 后台「拆楼模拟器」的 appKey（建好游戏后填；留空 = 内购关闭） */
export const IAP_APP_KEY = ''
/** 233 后台「拆楼模拟器」的 cpId / developerId（建好游戏后填；留空 = 内购关闭） */
export const IAP_CP_ID = ''

/** appKey 和 cpId 都填了才算开通内购 */
export function iapConfigured(appKey: string = IAP_APP_KEY, cpId: string = IAP_CP_ID): boolean {
  return String(appKey || '').trim() !== '' && String(cpId || '').trim() !== ''
}

export interface IapProduct {
  readonly productCode: string
  readonly productName: string
  /** 人民币分 */
  readonly price: number
  readonly priceText: string
  readonly description: string
}

function pricedProduct(product: Omit<IapProduct, 'priceText'>): IapProduct {
  return { ...product, priceText: `¥${product.price / 100}` }
}

export const AD_FREE_PRODUCT = pricedProduct({
  productCode: 'ad_free_permanent',
  productName: '永久免广告卡',
  price: 490,
  description: '一次购买，永久生效：局内宝箱的两个视频——金色军火箱领武器、开箱加倍——不用看视频直接领。' +
    '超时救援、免费升级、免耗材、开工补给、补差价买工具照旧看视频领取。',
})

export const IAP_PRODUCTS: readonly IapProduct[] = [AD_FREE_PRODUCT]

export interface IapUserInfo {
  uid: string
  sid?: string
  userName?: string
  userIcon?: string
  age?: number
  isRealName?: boolean
}

export interface IapPayInfo {
  cpOrderId: string
  productCode: string
  productName: string
  price: number
  cpExtra: string
}

export interface H5MetaApi {
  init(appKey: string, cpId: string): Promise<unknown>
  login(): Promise<IapUserInfo>
  pay(payInfo: IapPayInfo): Promise<unknown>
}

/** disabled = 没配置 appKey / cpId（内购关闭）；unavailable = 不在 233 乐园里 / SDK 没加载；login_failed = 登录失败 */
export type IapReadyStatus = 'disabled' | 'idle' | 'initializing' | 'ready' | 'unavailable' | 'login_failed'

export type IapPayOutcomeKind = 'success' | 'owned' | 'failed' | 'cancelled' | 'unknown' | 'error' | 'storage_error' | 'busy' | 'unavailable'

export interface IapPayOutcome {
  kind: IapPayOutcomeKind
  code?: number
  cpOrderId?: string
  productCode?: string
  uid?: string
  message: string
}

export interface DurableIapState {
  adFreePermanent?: boolean
  adFreeOrderId?: string
  adFreeUid?: string
  adFreeGrantedAt?: number
  grantedOrderIds?: string[]
  pendingOrder?: LocalIapOrder
}

export interface LocalIapOrder extends IapPayInfo {
  uid: string
  createdAt: number
  status: 'pending' | 'unknown' | 'paid'
}

export interface IapStorage {
  getItem(key: string): string | null
  /** 写不进去要抛异常（订单锁靠它判断能不能发起支付） */
  setItem(key: string, value: string): void
}

export type IapRecovery = 'none' | 'saving' | 'unresolved'
export const IAP_STATE_KEY = 'chailou233.v1.iap'
export const iapAccountKey = (uid: string) => `${IAP_STATE_KEY}.${encodeURIComponent(uid)}`
const AUTH_TIMEOUT_MS = 15000
const PAY_TIMEOUT_MS = 60000
/** grantedOrderIds 保留最近几个订单号 */
const GRANTED_HISTORY = 16

function deadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('233 connection timed out')), ms)
    promise.then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
  })
}

const findMetaApi = (): H5MetaApi | undefined =>
  typeof window !== 'undefined' ? (window as Window & { H5MetaApi?: H5MetaApi }).H5MetaApi : undefined

function withTimeout<T>(ms: number, fallback: T, start: (finish: (value: T) => void) => void): Promise<T> {
  return new Promise<T>(resolve => {
    let settled = false
    const finish = (value: T) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(fallback), ms)
    try {
      start(finish)
    } catch {
      finish(fallback)
    }
  })
}

/** 等 index.html 里的内购 SDK 脚本（<script id="233-iap-sdk">）挂上 window.H5MetaApi；页面里没有这个脚本直接返回 undefined */
async function waitForMetaApi(timeoutMs = 8000): Promise<H5MetaApi | undefined> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
  const existing = findMetaApi()
  if (existing) return existing

  const script = typeof document.getElementById === 'function' ? document.getElementById(IAP_SDK_SCRIPT_ID) : null
  if (!script) return undefined

  return withTimeout<H5MetaApi | undefined>(timeoutMs, undefined, finish => {
    const now = findMetaApi()
    if (now) {
      finish(now)
      return
    }
    let polls = 0
    const pollTimer = setInterval(() => {
      polls++
      const api = findMetaApi()
      if (api) {
        clearInterval(pollTimer)
        finish(api)
      } else if (polls >= 80) {
        clearInterval(pollTimer)
      }
    }, 100)
    const done = (val: H5MetaApi | undefined) => {
      clearInterval(pollTimer)
      finish(val)
    }
    script.addEventListener('load', () => {
      const api = findMetaApi()
      if (api) done(api)
    }, { once: true })
    script.addEventListener('error', () => done(undefined), { once: true })
  })
}

/** pay 的返回统一取结果码：数字本身，或 { code: 数字 }；其余（字符串 "0"、布尔、缺失）都是 undefined */
export function extractPayResultCode(result: unknown): number | undefined {
  if (typeof result === 'number' && Number.isFinite(result)) return result
  if (result && typeof result === 'object' && 'code' in result) {
    const code = (result as { code?: unknown }).code
    if (typeof code === 'number' && Number.isFinite(code)) return code
  }
  return undefined
}

export function classifyPayResult(result: unknown, cpOrderId: string, productCode?: string): IapPayOutcome {
  const code = extractPayResultCode(result)
  switch (code) {
    case 0:
      return {
        kind: 'success', code: 0, cpOrderId, productCode,
        message: '支付成功，永久免广告卡已生效：金色军火箱领武器、开箱加倍以后直接领！',
      }
    case 8:
      return { kind: 'failed', code: 8, cpOrderId, productCode, message: '支付失败，请稍后重试。' }
    case 10:
      return { kind: 'cancelled', code: 10, cpOrderId, productCode, message: '已取消本次购买。' }
    default:
      return { kind: 'unknown', code, cpOrderId, productCode, message: '支付结果未知，本次未发放权益，请勿重复支付。' }
  }
}

/** 支付调用异常给玩家看的话：短、不带会话 / 密钥字样，否则换成通用提示 */
export function normalizePaymentError(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const raw = String((error as { message?: unknown }).message || '').trim()
    if (raw && !/sid|secret|token/i.test(raw) && raw.length <= 80) {
      return `支付调用异常：${raw}`
    }
  }
  return '支付服务暂时不可用，请在 233 乐园 App 内重试。'
}

function secureRandomBytes(n: number): Uint8Array {
  const cryptoApi: Crypto | undefined =
    (typeof window !== 'undefined' && window.crypto) || (globalThis as { crypto?: Crypto }).crypto
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') throw Error('Secure order ID generation unavailable')
  return cryptoApi.getRandomValues(new Uint8Array(n))
}

/** 客户端订单号：前缀_时间戳(36 进制)_32 位随机十六进制 */
export function generateClientOrderId(prefix = 'adfree'): string {
  const ts = Date.now().toString(36)
  const rand = Array.from(secureRandomBytes(16), b => b.toString(16).padStart(2, '0')).join('')
  return `${prefix}_${ts}_${rand}`
}

export function buildClientPayInfo(product: IapProduct, uid: string): IapPayInfo {
  const safeUid = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
  const payInfo: IapPayInfo = {
    cpOrderId: generateClientOrderId('adfree'),
    productCode: product.productCode,
    productName: product.productName,
    price: product.price,
    cpExtra: `uid=${safeUid};sku=${product.productCode}`.slice(0, 128),
  }
  validatePayInfo(payInfo)
  return payInfo
}

export function validatePayInfo(payInfo: IapPayInfo) {
  if (!payInfo || typeof payInfo !== 'object') throw Error('Invalid payInfo')
  if (typeof payInfo.cpOrderId !== 'string' || !payInfo.cpOrderId.trim()) throw Error('Invalid cpOrderId')
  if (typeof payInfo.productCode !== 'string' || !payInfo.productCode.trim()) throw Error('Invalid productCode')
  if (typeof payInfo.productName !== 'string' || !payInfo.productName.trim()) throw Error('Invalid productName')
  if (typeof payInfo.price !== 'number' || !Number.isSafeInteger(payInfo.price) || payInfo.price <= 0) {
    throw Error('Invalid price')
  }
  if (typeof payInfo.cpExtra !== 'string' || payInfo.cpExtra.length > 128) {
    throw Error('Invalid cpExtra')
  }
}

export function hasAdFreeEntitlement(state: DurableIapState, uid: string): boolean {
  return Boolean(uid && state && state.adFreePermanent === true && state.adFreeUid === uid)
}

/**
 * 发货（写权益）：同一订单号已经发过、又没有待处理订单时原样返回（幂等）；否则写 adFreePermanent + 订单号历史、清掉订单锁。
 * write 抛异常 = 没存上（调用方留着回执稍后重试）。
 */
export function persistAdFreeEntitlement(
  snapshot: DurableIapState,
  cpOrderId: string,
  uid: string,
  write: (next: DurableIapState) => void,
): DurableIapState {
  if (!cpOrderId || typeof cpOrderId !== 'string') throw Error('Invalid cpOrderId')
  if (!uid || (snapshot.adFreeUid && snapshot.adFreeUid !== uid)) throw Error('Entitlement account mismatch')
  const history = Array.isArray(snapshot.grantedOrderIds) ? snapshot.grantedOrderIds : []
  if (hasAdFreeEntitlement(snapshot, uid) && !snapshot.pendingOrder && (snapshot.adFreeOrderId === cpOrderId || history.indexOf(cpOrderId) >= 0)) {
    return snapshot
  }
  const draft: DurableIapState = JSON.parse(JSON.stringify(snapshot || {}))
  const nextIds = Array.isArray(draft.grantedOrderIds) ? draft.grantedOrderIds.slice(-(GRANTED_HISTORY - 1)) : []
  if (nextIds.indexOf(cpOrderId) < 0) nextIds.push(cpOrderId)
  // 已经有卡（换了一单重复回调）就保留第一次的订单号和时间
  if (!hasAdFreeEntitlement(draft, uid)) {
    draft.adFreeOrderId = cpOrderId
    draft.adFreeGrantedAt = Date.now()
  }
  draft.adFreePermanent = true
  draft.adFreeUid = uid
  draft.grantedOrderIds = nextIds
  delete draft.pendingOrder
  write(draft)
  return draft
}

export interface H5IapClientOptions {
  /** 不给用上面的 IAP_APP_KEY / IAP_CP_ID（测试里换成假的） */
  appKey?: string
  cpId?: string
  /** 取 SDK（默认等 index.html 的 <script id="233-iap-sdk">；测试里换成假的） */
  loadApi?: () => Promise<H5MetaApi | undefined>
}

export class H5IapClient {
  private api: H5MetaApi | null = null
  private userUid = ''
  private status: IapReadyStatus
  private pending = false
  private initPromise: Promise<IapReadyStatus> | null = null
  private loginRefreshRequested = false
  private readonly accounts = new Map<string, { state: DurableIapState; dirty: boolean; readError: boolean }>()
  private activePayment: LocalIapOrder | null = null
  private readonly appKey: string
  private readonly cpId: string
  private readonly loadApi: () => Promise<H5MetaApi | undefined>

  constructor(
    private readonly storage: IapStorage,
    private readonly onChange: (outcome?: IapPayOutcome) => void = () => {},
    opts: H5IapClientOptions = {},
  ) {
    this.appKey = String(opts.appKey ?? IAP_APP_KEY).trim()
    this.cpId = String(opts.cpId ?? IAP_CP_ID).trim()
    this.loadApi = opts.loadApi ?? (() => waitForMetaApi())
    this.status = this.configured ? 'idle' : 'disabled'
  }

  /** appKey / cpId 都配了 */
  get configured(): boolean {
    return iapConfigured(this.appKey, this.cpId)
  }

  private notify(outcome?: IapPayOutcome) {
    try { this.onChange(outcome) } catch { /* 界面出错不能丢掉已付款的订单 */ }
  }

  /** 当前登录的 233 账号有没有永久免广告卡（没配置 / 没登录 / 购买记录读不出来都算没有） */
  get hasAdFreePass(): boolean {
    if (!this.configured) return false
    const account = this.accounts.get(this.userUid)
    return Boolean(account && !account.readError && hasAdFreeEntitlement(account.state, this.userUid))
  }

  /** saving = 付款成功但权益还没存上（再点购买 = 重试保存）；unresolved = 有结果未知的订单（暂停重复购买） */
  get recovery(): IapRecovery {
    const order = this.accounts.get(this.userUid)?.state.pendingOrder
    return order?.status === 'paid' ? 'saving' : order ? 'unresolved' : 'none'
  }

  private loadAccount(uid: string) {
    const previous = this.accounts.get(uid)
    // 还没写进存储的成功回执、正在等 SDK 返回的订单：留着内存里这份
    if (previous && (previous.dirty || this.activePayment?.uid === uid)) return previous
    const account = { state: {} as DurableIapState, dirty: false, readError: false }
    try {
      const raw = this.storage.getItem(iapAccountKey(uid))
      if (raw !== null) {
        const state = JSON.parse(raw) as DurableIapState
        if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error('Invalid purchase record')
        if (state.adFreeUid && state.adFreeUid !== uid) throw Error('Purchase account mismatch')
        if (state.adFreePermanent === true && (state.adFreeUid !== uid || !state.adFreeOrderId)) throw Error('Invalid entitlement')
        const order = state.pendingOrder
        if (order) {
          validatePayInfo(order)
          const knownSku = IAP_PRODUCTS.some(p => p.productCode === order.productCode)
          if (order.uid !== uid || !knownSku || !['pending', 'unknown', 'paid'].includes(order.status)) {
            throw Error('Invalid pending order')
          }
        }
        account.state = state
      }
    } catch {
      account.readError = true
    }
    this.accounts.set(uid, account)
    return account
  }

  private writeAccount(uid: string, state: DurableIapState) {
    this.storage.setItem(iapAccountKey(uid), JSON.stringify(state))
  }

  private unresolved(order: LocalIapOrder): IapPayOutcome {
    return {
      kind: 'unknown', cpOrderId: order.cpOrderId, productCode: order.productCode, uid: order.uid,
      message: `订单 ${order.cpOrderId} 的支付结果待确认，已暂停重复购买。请保留订单号及支付凭证，联系 233 乐园客服核对；可返回继续游戏。`,
    }
  }

  private finishPaidOrder(order: LocalIapOrder): IapPayOutcome {
    const account = this.accounts.get(order.uid)!
    // 最后一次写失败也要把成功回执留在内存里
    account.state = { ...account.state, pendingOrder: { ...order, status: 'paid' } }
    account.dirty = true
    try {
      account.state = persistAdFreeEntitlement(account.state, order.cpOrderId, order.uid,
        next => this.writeAccount(order.uid, next))
      account.dirty = false
      return { ...classifyPayResult(0, order.cpOrderId, order.productCode), uid: order.uid }
    } catch {
      return {
        kind: 'storage_error', cpOrderId: order.cpOrderId, productCode: order.productCode, uid: order.uid,
        message: `支付已成功，权益尚未保存。请保留当前页面，释放设备空间后再点一次购买按钮重试保存，不会再次扣款。订单：${order.cpOrderId}`,
      }
    }
  }

  private settleOrder(order: LocalIapOrder, outcome: IapPayOutcome): IapPayOutcome {
    if (outcome.kind === 'success') return this.finishPaidOrder(order)
    const account = this.accounts.get(order.uid)!
    if (outcome.kind === 'failed' || outcome.kind === 'cancelled') {
      const next = { ...account.state }
      delete next.pendingOrder
      // 写失败时存储里的订单锁还在，下次安全时机再解
      account.state = next
      account.dirty = true
      try { this.writeAccount(order.uid, next); account.dirty = false } catch { /* 下次购买前重试 */ }
      return { ...outcome, uid: order.uid }
    }
    account.state = { ...account.state, pendingOrder: { ...order, status: 'unknown' } }
    account.dirty = true
    try { this.writeAccount(order.uid, account.state); account.dirty = false } catch { /* 支付前已经写过 pending 锁 */ }
    return this.unresolved(order)
  }

  get readyStatus(): IapReadyStatus {
    return this.status
  }

  get isPending(): boolean {
    return this.pending
  }

  get uid(): string {
    return this.userUid
  }

  /** 等 SDK、init、login（没配置时直接返回 disabled，什么都不做） */
  async ensureReady(forceLogin = false): Promise<IapReadyStatus> {
    if (!this.configured) {
      this.status = 'disabled'
      return this.status
    }
    if (this.initPromise) {
      if (forceLogin) this.loginRefreshRequested = true
      return this.initPromise
    }
    if (!forceLogin && this.status === 'ready' && this.api && this.userUid) return 'ready'

    this.status = 'initializing'
    this.userUid = ''
    this.loginRefreshRequested = false
    this.initPromise = (async () => {
      // 先把共享的 promise 装好，回调里再要求刷新时能合并
      await Promise.resolve()
      try {
        while (true) {
          let nextStatus: IapReadyStatus = 'unavailable'
          let nextUid = ''
          try {
            const api = await this.loadApi()
            if (!api || typeof api.init !== 'function' || typeof api.login !== 'function' || typeof api.pay !== 'function') {
              this.api = null
            } else {
              if (this.api !== api) {
                await deadline(Promise.resolve(api.init(this.appKey, this.cpId)), AUTH_TIMEOUT_MS)
                this.api = api
              }
              const userInfo = await deadline(Promise.resolve(api.login()), AUTH_TIMEOUT_MS)
              nextUid = userInfo && typeof userInfo.uid === 'string' ? userInfo.uid.trim() : ''
              nextStatus = nextUid ? 'ready' : 'login_failed'
            }
          } catch {
            nextStatus = this.api ? 'login_failed' : 'unavailable'
          }
          // 这一轮收到的刷新请求合并掉；下一轮期间收到的照样再跑一轮。绝不把被替换掉的账号和它的权益露出来
          if (this.loginRefreshRequested) {
            this.loginRefreshRequested = false
            continue
          }
          this.userUid = nextUid
          if (nextUid) this.loadAccount(nextUid)
          this.status = nextStatus
          return this.status
        }
      } finally {
        this.initPromise = null
        this.notify()
      }
    })()
    this.notify()
    return this.initPromise
  }

  async purchase(product: IapProduct = AD_FREE_PRODUCT): Promise<IapPayOutcome> {
    if (!this.configured) {
      return { kind: 'unavailable', productCode: product.productCode, message: '内购暂未开放。' }
    }
    if (this.pending) {
      return { kind: 'busy', productCode: product.productCode, message: '正在处理支付，请稍候…' }
    }
    this.pending = true
    this.notify()
    try {
      const ready = await this.ensureReady(true)
      if (ready !== 'ready' || !this.api || !this.userUid) {
        return {
          kind: 'unavailable',
          productCode: product.productCode,
          message:
            ready === 'login_failed'
              ? '233 账号登录已失效，请重新打开游戏后重试购买。'
              : '当前环境暂不支持购买，请在 233 乐园 App 内打开游戏购买。',
        }
      }
      const uid = this.userUid
      const account = this.accounts.get(uid)!
      if (account.readError) {
        return { kind: 'storage_error', productCode: product.productCode, message: '购买记录暂时无法读取，未发起支付。请保留游戏数据并稍后重试。' }
      }
      const previousOrder = account.state.pendingOrder
      if (previousOrder?.status === 'paid') return this.finishPaidOrder(previousOrder)
      if (previousOrder) return this.unresolved(previousOrder)
      if (!IAP_PRODUCTS.some(p => p.productCode === product.productCode)) throw Error('Unsupported product')
      if (this.hasAdFreePass) {
        return { kind: 'owned', uid, productCode: product.productCode, message: '当前账号已开通永久免广告卡，无需重复购买。' }
      }
      if (this.activePayment) {
        return { kind: 'busy', productCode: product.productCode, message: '上一笔支付仍在等待返回，请勿重复付款，可先返回继续游戏。' }
      }

      const payInfo = buildClientPayInfo(product, uid)
      const order: LocalIapOrder = { ...payInfo, uid, createdAt: Date.now(), status: 'pending' }
      const next = { ...account.state, pendingOrder: order }
      try {
        // 这次写既是存储可写的预检，也是跨刷新的订单锁
        this.writeAccount(uid, next)
      } catch {
        return { kind: 'storage_error', productCode: product.productCode, message: '当前无法保存购买记录，未发起支付。请释放设备空间后重试。' }
      }
      account.state = next
      account.dirty = false
      this.activePayment = order
      const api = this.api
      let timedOut = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const payment = Promise.resolve().then(() => api.pay(payInfo)).then(
        result => this.settleOrder(order, classifyPayResult(result, order.cpOrderId, order.productCode)),
        () => this.settleOrder(order, this.unresolved(order)),
      ).then(outcome => {
        if (this.activePayment === order) this.activePayment = null
        // 超时只结束界面等待；迟到的回执照样按原 uid 处理并通知界面
        this.notify(timedOut ? outcome : undefined)
        return outcome
      })
      const timeout = new Promise<IapPayOutcome>(resolve => {
        timer = setTimeout(() => {
          timedOut = true
          resolve(this.settleOrder(order, this.unresolved(order)))
        }, PAY_TIMEOUT_MS)
      })
      try { return await Promise.race([payment, timeout]) } finally { clearTimeout(timer) }
    } catch (error) {
      return {
        kind: 'error',
        productCode: product.productCode,
        message: normalizePaymentError(error),
      }
    } finally {
      this.pending = false
      this.notify()
    }
  }
}
