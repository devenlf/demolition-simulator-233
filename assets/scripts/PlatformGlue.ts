// 平台胶水：把 233 平台能力（本机存储、激励视频、永久免广告卡、百度统计、震动、前后台、触屏判断）打包成一个 PlatformApi 交给主循环。
// 不 import 'cc'：只用浏览器 API 和 Ads / Iap / Analytics / platform 四个平台模块；没有 window 时（node 测试）全部退化成空实现。
// 做法照大海捞针 233 版 Boot.ts：广告单请求互斥、播放期间暂停音频、回前台重新验证 233 账号、内购结果分类与订单幂等（在 Iap.ts）。
//
// ============================================================================ 主循环接线（Boot.ts 照这个接）
// 1. 越早越好（Boot.start 第一行）：
//      const platform = initPlatform()        // 开始探测 233 激励视频、（配置了 appKey 时）内购登录，记 app_start；重复调用返回同一个
// 2. 存储（三个键都在 game/ 里定义，chailou233.v1.* 前缀；本机存储不可用时退回内存，setItem 返回 false）：
//      State.load(json(platform.storage.getItem(SAVE_KEY)))          // json = s => { try { return s ? JSON.parse(s) : null } catch { return null } }
//      Records.load(json(platform.storage.getItem(RECORDS_KEY)))
//      setSaveSink((key, data) => platform.storage.setItem(key, JSON.stringify(data)))
//      setRecordsSink((key, data) => platform.storage.setItem(key, JSON.stringify(data)))
//      Resume.setStorage(platform.storage)
// 3. 激励视频 / 免广告卡（规则在 game/ads.ts）：
//      AdService.adFree = () => platform.adFree()
//      AdService.timeoutSec = 11 * 60
//        ↑ 必改：原版 45 秒兜底是 TapTap 宿主的。233 的视频播放时游戏照样在跑，45 秒一到 AdService 就判超时，
//          玩家看完了也不发奖。播放开始后的 10 分钟兜底在 Ads.ts（迁移验收标准 P3）。
//      每帧（很便宜）：AdService.provider = platform.hasAds() ? platform.adProvider : null
//        ↑ SDK 是启动后异步探测的（最长十几秒）；不支持激励视频时 provider 为 null → AdService.canShow 为假 → 看视频按钮全不出
//          （验收 D1「不支持时入口全隐藏」）。免广告卡管的两个宝箱点位不要求 provider。
// 4. 埋点：setHooks({ logEvent: platform.logEvent })   // 原版 LogEvent 事件 → 百度，见 Analytics.ts logGameEvent 的表
//    主循环另外补发这几条（原版没有，233 统计要用）：
//      platform.logEvent('load', { stage: 'assets' | 'sfx' | 'scene' })      // 资源加载里程碑（ms 不给 = 从页面打开算）
//      platform.logEvent('load', { stage: 'home' })                         // 首页第一次出现（同时记 game_ready）
//      platform.logEvent('load_error', { stage })
//      platform.logEvent('contract_start', { contract: id, mode: 'new' | 'replay' | 'resume' | 'free' })  // 盖章开工 / 读中途存档接着干
//      platform.logEvent('contract_timeout', { contract: id })               // 工期到点（Flow.onTimeout 那一刻）
//      platform.logEvent('contract_abandon', { contract: id, sec, reason: 'home' | 'switch' | 'restart' })  // 没收工就走了
//      platform.trackPage('/home' | `/playing/${id}` | `/result/${id}` | '/training')
//    收工（settle）、训练场每站 / 跳过 / 完成、广告漏斗都由 game/ 里原有的 LogEvent 自动报，主循环不用管。
// 5. 音效（Sfx.ts）：
//      const sfx = new Sfx(this.node); await sfx.load(); platform.bindAudio(sfx)   // 看视频 / 切后台时 PlatformGlue 调 sfx.setPaused
//      setHooks({ sfx: (name, opts) => sfx.play(name, opts) })
//      sfx.setVolume(prefs.sfx); sfx.setMuted(prefs.mute)
//      循环声 ≈ 原版 main.lua updateLoops：want 变了就 h?.stop(0.12)，h = want ? sfx.loop(want, want === 'engine_loop' ? 0.35 : 0.6) : null；
//      粉碎机 ≈ Grinder.lua：运转时 sfx.loop('grinder_loop', 0.5)，停 0.4 秒后 stop(0.3)。
//      H5 音频解锁 Sfx 自己处理（window 上听第一次手势），主循环不用管。
// 6. 前后台：platform.onVisibility(visible => { if (!visible) { 存中途存档；AdService.setPaused(true) } else AdService.setPaused(false) })
//      音频暂停、统计前后台、回前台重新验证 233 账号这几件 PlatformGlue 自己做。
// 7. 内购入口（appKey / cpId 没配置时 available() 恒为 false，入口不出）：
//      view.home.iap = platform.iap.available() || platform.iap.owned() ? { priceText: platform.iap.priceText, owned: platform.iap.owned() } : null
//      入口露出时 platform.logEvent('iap_entry_view', { source: 'home' })（每次运行每个来源只报一次，可以每帧调）
//      onIapOpen：开 'iap' 弹窗，platform.logEvent('iap_open', { source: 'home' })；
//        view.iap = { productName, description, priceText, owned: platform.iap.owned(), busy: platform.iap.busy(), message: platform.iap.message() }
//      onIapBuy：void platform.iap.buy()（结果消息同时留在 platform.iap.message()；买到后 adFree() 立刻为真）
//      platform.onChange(() => 刷新界面)   // 广告探测完、登录完、支付状态变了、迟到的支付回执
// 8. 震动：prefs.vibrate 为真时 platform.vibrate('heavy' | 'medium' | 'light')（自带 0.3 秒节流，照原版 Prefs.Vibrate）
// 9. 触控面板：view.mobile = platform.isMobile()（设置里「在电脑上试手机按键」另算）
import { ACTIVE_PLACEMENTS, disabledAds, loadRewardedAds, type AdPlacement, type RewardedAds } from './Ads'
import {
  logGameEvent, markBackground, markForeground, markPageHide, markPageShow, startSession, tickSession, trackAdSupport, trackFatal, trackIap,
  trackPage as trackPageView,
} from './Analytics'
import { AD_FREE_PRODUCT, H5IapClient, type IapRecovery, type IapStorage } from './Iap'
import { IAP_ENABLED, IS_DOUYIN } from './platform'
import { Sdk233Session } from './Sdk233'

export interface PlatformStorage {
  getItem(k: string): string | null
  /** 返回 false = 本机存储写不进去（满了 / 被禁用），只记在了内存里，刷新会丢 */
  setItem(k: string, v: string): boolean
  removeItem(k: string): void
}

export interface PlatformIap {
  /** 能买：配置了 appKey / cpId、不是抖音版、在 233 乐园里登录成功过 */
  available(): boolean
  /** 当前 233 账号已有永久免广告卡 */
  owned(): boolean
  /** 正在登录 / 支付（购买按钮置灰） */
  busy(): boolean
  /** saving = 付款成功但权益还没存上（再点购买 = 重试保存，不会二次扣款）；unresolved = 有结果未知的订单 */
  recovery(): IapRecovery
  /** 最近一次购买结果的提示（含支付超时后迟到的回执）；没有为空串 */
  message(): string
  readonly priceText: string
  readonly productName: string
  readonly description: string
  /** 拉起 233 支付；ok = 买到了（或本来就有） */
  buy(): Promise<{ ok: boolean; message: string }>
}

export interface PlatformApi {
  storage: PlatformStorage
  /** 给 AdService.provider：没有 233 激励视频时 { ok: false, reason: 'unavailable' } */
  adProvider: (placement: string) => Promise<{ ok: boolean; reason?: string }>
  /** 233 激励视频可用（异步探测完、宿主支持） */
  hasAds(): boolean
  /** 激励视频正在播 */
  adPlaying(): boolean
  /** 给 AdService.adFree：当前账号有永久免广告卡 */
  adFree(): boolean
  iap: PlatformIap
  /** 给 hooks.logEvent：原版 LogEvent → 百度统计 */
  logEvent(event: string, params: Record<string, unknown>): void
  /** 百度虚拟页面 */
  trackPage(path: string): void
  vibrate(kind: 'light' | 'medium' | 'heavy'): void
  /** 切后台（false）/ 回前台（true）；visibilitychange 与 pagehide / pageshow 合并去重 */
  onVisibility(fn: (visible: boolean) => void): void
  /** 触屏设备（决定显示手机触控面板） */
  isMobile(): boolean
  /** 广告探测完、内购登录 / 支付状态变了：界面刷新 */
  onChange(fn: () => void): void
  /** 看视频、切后台时要暂停的音频（Sfx 实现了 setPaused）；null 解绑 */
  bindAudio(audio: { setPaused(paused: boolean): void } | null): void
  /** 游戏没法继续（Boot 的出错兜底，迁移验收 P4）：上报 flow/fatal/<类型>_<阶段>，音频从此一直停着 */
  fatal(kind: 'oom' | 'gl_lost' | 'js'): void
  /** 233DS 会话（登录 / 可玩校验 / 内购 / 排行榜，Sdk233.ts）；抖音版为 null */
  sdk: Sdk233Session | null
}

const hasWindow = () => typeof window !== 'undefined' && typeof window.addEventListener === 'function'
const hasDocument = () => typeof document !== 'undefined' && typeof document.addEventListener === 'function'

/** 本机存储：localStorage，读写异常时退回内存（游戏照常玩，只是刷新会丢） */
function makeStorage(ls: Storage | null): PlatformStorage {
  const mem = new Map<string, string>()
  return {
    getItem(k) {
      if (mem.has(k)) return mem.get(k)!
      try { return ls ? ls.getItem(k) : null } catch { return null }
    },
    setItem(k, v) {
      const s = String(v)
      try {
        if (ls) {
          ls.setItem(k, s)
          mem.delete(k)
          return true
        }
      } catch { /* 满了 / 被禁用：退回内存 */ }
      mem.set(k, s)
      return false
    },
    removeItem(k) {
      mem.delete(k)
      try { ls?.removeItem(k) } catch { /* 忽略 */ }
    },
  }
}

function probeLocalStorage(): Storage | null {
  try {
    // 走 window.localStorage（和 Cocos web 的 sys.localStorage 是同一个）；node 里没有 window 直接退回内存
    const ls = typeof window !== 'undefined' ? window.localStorage : null
    if (!ls) return null
    ls.getItem('chailou233.v1.probe')
    return ls
  } catch {
    return null
  }
}

function detectMobile(): boolean {
  if (IS_DOUYIN) return true
  if (typeof navigator === 'undefined' || !hasWindow()) return false
  const ua = navigator.userAgent || ''
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua)) return true
  const touchPoints = navigator.maxTouchPoints || 0
  if (/Macintosh/i.test(ua) && touchPoints > 1) return true // iPadOS 13+ 的 UA 报成 Mac
  try {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true
  } catch { /* 老浏览器 */ }
  const touch = touchPoints > 0 || 'ontouchstart' in window
  return touch && Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 500
}

let instance_: PlatformApi | null = null

/** 建平台层（重复调用返回同一个） */
export function initPlatform(): PlatformApi {
  if (instance_) return instance_

  const ls = probeLocalStorage()
  const storage = makeStorage(ls)
  const changeFns: (() => void)[] = []
  const emitChange = () => {
    for (const fn of changeFns.slice()) {
      try { fn() } catch { /* 界面出错不影响平台层 */ }
    }
  }

  // ---------------------------------------------------------------- 统计会话
  startSession(storage)
  if (hasWindow()) setInterval(tickSession, 10000)

  // ---------------------------------------------------------------- 音频暂停（看视频 / 切后台）
  let audio: { setPaused(paused: boolean): void } | null = null
  let visible = !hasDocument() || document.visibilityState !== 'hidden'
  let adActive = false
  let halted = false // 出错兜底弹出来以后：一直静音
  // 233 没登录好 / 不可玩时游戏被遮罩停住：一起静音（sdk 在下面建，这里按名字晚绑定）
  let sdkBlocked = () => false
  const syncAudio = () => {
    try { audio?.setPaused(halted || adActive || !visible || sdkBlocked()) } catch { /* 音频出错不影响广告 */ }
  }

  // ---------------------------------------------------------------- 激励视频
  let ads: RewardedAds = disabledAds
  void loadRewardedAds().then(
    a => {
      ads = a
      trackAdSupport(a !== disabledAds)
      emitChange()
    },
    () => trackAdSupport(false),
  )

  const adProvider = async (placement: string): Promise<{ ok: boolean; reason?: string }> => {
    if (ACTIVE_PLACEMENTS.indexOf(placement as AdPlacement) < 0) return { ok: false, reason: 'unavailable' }
    // 同一时间只允许一个广告请求（AdService 自己也互斥，这里再兜一层）；正在支付时也不拉视频（大海捞针的做法）
    if (adActive || iapClient.isPending) return { ok: false, reason: 'busy' }
    const a = ads
    if (a === disabledAds || !a.available(placement as AdPlacement)) return { ok: false, reason: 'unavailable' }
    adActive = true
    syncAudio() // 播放期间游戏静音（验收 D1）
    emitChange()
    try {
      const r = await a.show(placement as AdPlacement)
      if (r === 'completed') return { ok: true }
      if (r === 'dismissed') return { ok: false, reason: 'closed' } // 关闭 / 跳过：没看完
      if (r === 'unavailable') return { ok: false, reason: 'unavailable' }
      return { ok: false, reason: 'sdk_rejected' } // 播放失败 / 10 分钟没回：按「暂时没有可播放的视频」处理
    } catch {
      return { ok: false, reason: 'sdk_rejected' }
    } finally {
      adActive = false
      syncAudio()
      emitChange()
    }
  }

  // ---------------------------------------------------------------- 233DS（登录 + 可玩校验；内购和排行榜都走它）
  const sdk = IS_DOUYIN ? null : new Sdk233Session({ log: m => console.log(m) })
  if (sdk) {
    sdkBlocked = () => sdk.state !== 'ready'
    sdk.onChange(() => syncAudio())
    void sdk.start()
  }

  // ---------------------------------------------------------------- 永久免广告卡
  // 内购用严格的存储：写不进去要抛异常（订单锁靠它判断能不能发起支付），不退回内存
  const iapStorage: IapStorage = {
    getItem: k => {
      if (!ls) throw Error('storage unavailable')
      return ls.getItem(k)
    },
    setItem: (k, v) => {
      if (!ls) throw Error('storage unavailable')
      ls.setItem(k, v)
    },
  }
  let iapMessage = ''
  let everReady = false
  const iapClient = new H5IapClient(iapStorage, outcome => {
    if (outcome) {
      // 支付超时以后才回来的结果（迟到的回执照样按原账号发货）
      iapMessage = outcome.message
      trackIap(outcome.kind, undefined, outcome.kind === 'success' ? AD_FREE_PRODUCT.price : undefined)
    }
    if (iapClient.readyStatus === 'ready') everReady = true
    emitChange()
  }, {
    // 底层走 233DS（sdk.iapApi：init 等会话、login 要已登录可玩、pay = window['233DS'].pay）；同一个对象，H5IapClient 只 init 一次
    loadApi: (() => { const api = sdk ? sdk.iapApi() : undefined; return async () => api })(),
  })
  const iapOn = IAP_ENABLED && iapClient.configured && !!sdk
  if (iapOn) void iapClient.ensureReady()
  // 233 登录 / 可玩状态变了：刷新界面；登录好（或换了账号重新登录好）就重新读这个账号的免广告卡
  if (sdk) {
    sdk.onChange(state => {
      if (state === 'ready' && iapOn && !iapClient.isPending) void iapClient.ensureReady(true)
      emitChange()
    })
  }

  const iap: PlatformIap = {
    available: () => iapOn && (everReady || iapClient.readyStatus === 'ready'),
    owned: () => iapOn && iapClient.hasAdFreePass,
    busy: () => iapOn && (iapClient.isPending || iapClient.readyStatus === 'initializing'),
    recovery: () => (iapOn ? iapClient.recovery : 'none'),
    message: () => iapMessage,
    priceText: AD_FREE_PRODUCT.priceText,
    productName: AD_FREE_PRODUCT.productName,
    description: AD_FREE_PRODUCT.description,
    async buy() {
      if (!iapOn) return { ok: false, message: '内购暂未开放。' }
      if (adActive) return { ok: false, message: '正在播放视频，请稍后再试。' }
      trackIap('buy')
      iapMessage = ''
      emitChange()
      const outcome = await iapClient.purchase(AD_FREE_PRODUCT)
      trackIap(outcome.kind, undefined, outcome.kind === 'success' ? AD_FREE_PRODUCT.price : undefined)
      iapMessage = outcome.message
      emitChange()
      return { ok: outcome.kind === 'success' || outcome.kind === 'owned', message: outcome.message }
    },
  }

  // ---------------------------------------------------------------- 前后台
  const visFns: ((v: boolean) => void)[] = []
  const setVisible = (v: boolean) => {
    if (v === visible) return
    visible = v
    if (v) {
      markForeground()
      // 从宿主回来可能换了 233 账号：不在支付中就重新登录验证（大海捞针 onShow 的做法）
      if (iapOn && !iapClient.isPending) void iapClient.ensureReady(true)
    } else {
      markBackground()
    }
    syncAudio()
    for (const fn of visFns.slice()) {
      try { fn(v) } catch { /* 主循环的回调出错不影响别的 */ }
    }
  }
  if (hasDocument()) {
    document.addEventListener('visibilitychange', () => setVisible(document.visibilityState !== 'hidden'))
  }
  if (hasWindow()) {
    window.addEventListener('pagehide', () => {
      setVisible(false)
      markPageHide()
    })
    window.addEventListener('pageshow', () => {
      markPageShow()
      setVisible(!hasDocument() || document.visibilityState !== 'hidden')
    })
  }

  // ---------------------------------------------------------------- 震动、触屏
  let lastVibrate = 0
  const vibrate = (kind: 'light' | 'medium' | 'heavy') => {
    try {
      const nav = typeof navigator !== 'undefined' ? navigator : null
      if (!nav || typeof nav.vibrate !== 'function') return // iOS Safari 等不支持：静默
      const ua = (nav as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
      if (ua && !ua.hasBeenActive) return // 用户还没点过页面：浏览器会拦并打警告
      const t = Date.now()
      if (t - lastVibrate < 300) return // 原版 Prefs.Vibrate：0.3 秒内只震一次
      lastVibrate = t
      nav.vibrate(kind === 'heavy' ? 40 : kind === 'medium' ? 22 : 12)
    } catch { /* 静默 */ }
  }
  let mobile = detectMobile()
  if (hasWindow()) {
    const re = () => { mobile = detectMobile() }
    window.addEventListener('resize', re)
    window.addEventListener('orientationchange', re)
  }

  instance_ = {
    storage,
    adProvider,
    hasAds: () => ads !== disabledAds,
    adPlaying: () => adActive,
    adFree: () => iapOn && iapClient.hasAdFreePass,
    iap,
    logEvent: (event, params) => logGameEvent(event, params || {}),
    trackPage: path => trackPageView(path),
    vibrate,
    onVisibility: fn => { if (typeof fn === 'function') visFns.push(fn) },
    isMobile: () => mobile,
    onChange: fn => { if (typeof fn === 'function') changeFns.push(fn) },
    bindAudio: a => {
      audio = a
      syncAudio()
    },
    fatal: kind => {
      halted = true
      syncAudio()
      trackFatal(kind)
    },
    sdk,
  }
  return instance_
}
