// ≈ Game/AdService.lua + Game/AdOffers.lua 里和平台无关的部分：点位表、每单 / 每日次数、新手期、发奖逻辑。
// 「看广告」本身不在这里：集成层注入 AdService.provider = (placement) => Promise<{ ok, reason }>（233 激励视频）。
// 7 个点位（发奖：开箱两个在 crates.ts，其余在下面的 AdOffers）：
//   1. crate_weapon  金色军火箱：本单试用武器                                         每单 1
//   2. crate_boost   铁皮工具箱 / 保险柜开出后：道具时长 ×3 / 金币 ×2                 每单 3
//   3. overtime      工期到点未达标：工期 +120 秒                                     每单 1
//   4. free_upgrade  工具棚：任选一项免费升一级                                       每单 1
//   5. free_upkeep   付不起电费 / 油费 / 炸药时：免耗材 3 分钟（含炸药）              每天 4
//   6. start_supply  合同书「开工补给」：开工多带 supplyRatio × 物价基数              每单 1
//   7. tool_short    工具栏点没买的工具、差价 ≤ 价格 × 20%：看广告补齐差价直接买下     每单 2
// 规则：全部玩家主动点击；第 1 单新手期不出任何广告按钮（NEWBIE_CONTRACTS）；45 秒超时兜底；只有成功才发奖；
// 失败 / 取消 / 超时 / 无填充都不扣次数（failText 给提示）；没有广告通道时只有 Config.DevTools 为真才模拟发奖。
//
// 233 版新增：¥4.9 永久免广告卡（商品 ad_free_permanent）只管局内宝箱——
//   有卡时 crate_weapon（金色箱领武器）和 crate_boost（开箱加倍）不放视频直接发奖：照样占每单 / 每日次数、照样记埋点（via = ad_free）；
//   其余 5 个点位照旧要看视频。卡的拥有状态从注入的 AdService.adFree() 读（平台层接 Iap 的 adFreePermanent）。
//   有卡时这两个点位不再要求有广告通道（不放视频）；新手期、次数上限照旧。
import { CFG } from './config-fn'
import { Contract } from './contract'
import { Buffs } from './buffs'
import { formatNum, hooks } from './hooks'
import { Run } from './run'
import { State } from './state'

export interface PlacementDef {
  id: string
  name: string
  dailyCap: number
  perContract?: number
  addSeconds?: number
  duration?: number
  gapRatio?: number
}

// 原版 AdService.lua 第 32–40 行
export const PLACEMENTS: Record<string, PlacementDef> = {
  crate_weapon: { id: 'crate_weapon', name: '金色军火箱', dailyCap: 999, perContract: 1 },
  crate_boost: { id: 'crate_boost', name: '开箱加倍', dailyCap: 999, perContract: 3 },
  overtime: { id: 'overtime', name: '超时救援', dailyCap: 10, perContract: 1, addSeconds: 120.0 },
  free_upgrade: { id: 'free_upgrade', name: '免费升级', dailyCap: 999, perContract: 1 },
  free_upkeep: { id: 'free_upkeep', name: '免耗材', dailyCap: 4, duration: 180.0 },
  start_supply: { id: 'start_supply', name: '开工补给', dailyCap: 999, perContract: 1 },
  tool_short: { id: 'tool_short', name: '补差价买工具', dailyCap: 999, perContract: 2, gapRatio: 0.2 },
}
/** 免广告卡管的点位（233 版） */
export const AD_FREE_PLACEMENTS: readonly string[] = ['crate_weapon', 'crate_boost']
/** 免广告卡的商品编码 */
export const AD_FREE_PRODUCT = 'ad_free_permanent'

// 读档时只留这些点位的次数（老点位的旧字段丢掉）
State.adKeys = {}
for (const k of Object.keys(PLACEMENTS)) State.adKeys[k] = true

/** 看一次广告的结果；via = 怎么发的奖（video 看完视频 / ad_free 免广告卡 / training 训练场免费 / mock 本机模拟） */
export interface AdShowResult { ok: boolean; reason: string; via?: 'video' | 'ad_free' | 'training' | 'mock' }

/** 平台层的激励视频：resolve { ok: 看完了没, reason: 失败原因（code_1004 / closed / timeout…）} */
export type AdProvider = (placement: string) => Promise<{ ok: boolean; reason?: string }>

interface AdRequest {
  placement: string
  done: boolean
  elapsed: number
  timeout: number
  paused: boolean
  skipUpdate: boolean
  resolve: (r: AdShowResult) => void
}

/** 不支持激励视频时要删掉的引导短语（原文 → 替换）；见 AdService.adWording */
const AD_WORDING: [string, string][] = [
  ['，看视频本单能用（训练场免费）', '，本单能用（训练场免费）'], // 训练场「金色军火箱」任务卡（原版 Training.lua 第 245 行）
  ['\n平时要看一段视频，训练场免费领；', '\n训练场免费领；'],           // 训练场金色箱领取弹窗说明
]

let contractCounts_: Record<string, number> = {}
let activeReq_: AdRequest | null = null

/** 北京时间（UTC+8）自然日序号，用于每日零点重置上限 */
function todayKey(): number {
  return Math.floor((AdService.now() + 8 * 3600) / 86400)
}

function ensureDaily(): Record<string, number> {
  const d = todayKey()
  if (!State.ads || typeof State.ads !== 'object') {
    State.ads = { day: d, counts: {} }
  } else if (State.ads.day !== d) {
    State.ads.day = d
    State.ads.counts = {}
    State.dirty = true
  }
  if (!State.ads.counts || typeof State.ads.counts !== 'object') State.ads.counts = {}
  return State.ads.counts
}

function finishRequest(req: AdRequest, success: boolean, reason: string, via: AdShowResult['via']) {
  if (req.done) return
  req.done = true
  if (activeReq_ === req) activeReq_ = null
  if (success) {
    const counts = ensureDaily()
    counts[req.placement] = (counts[req.placement] || 0) + 1
    contractCounts_[req.placement] = (contractCounts_[req.placement] || 0) + 1
    State.dirty = true
    State.save()
    const ev: Record<string, unknown> = { placement: req.placement, success: true, reason, used: counts[req.placement] }
    if (via === 'ad_free') ev.via = 'ad_free'
    AdService.logEvent('ad_result', ev)
  } else {
    AdService.logEvent('ad_result', { placement: req.placement, success: false, reason })
  }
  req.resolve({ ok: success, reason, via: success ? via : undefined })
}

export const AdService = {
  PLACEMENTS,
  /** 新手期单数：通关这么多单之前不出任何广告按钮（现在只有第 1 单） */
  NEWBIE_CONTRACTS: 1,
  /** 新手训练场里为真：所有广告按钮免费领，不放视频、不计次数（training.ts 开关） */
  freeMode: false,
  /** 没有广告通道时：allowMock 且 Config.DevTools 为真才模拟发奖（测试里设 false 模拟「没有广告通道」） */
  allowMock: true,
  timeoutSec: 45.0,
  /** 当前时间（秒）；测试换成假的钟验证零点重置 */
  now: (): number => Date.now() / 1000,
  /** 平台层注入的激励视频（没有 = 没有广告通道） */
  provider: null as AdProvider | null,
  /** 平台层注入：有没有永久免广告卡（Iap 的 adFreePermanent） */
  adFree: (): boolean => false,

  todayKey,

  /** 接新合同：每单次数清零 */
  resetContract() {
    contractCounts_ = {}
  },

  /** 本单某点位已发奖次数 */
  usedThisContract(placementId: string): number {
    return contractCounts_[placementId] || 0
  },

  /** 中途存档：本单次数 */
  contractSnapshot(): Record<string, number> {
    return { ...contractCounts_ }
  },

  restoreContract(t: any) {
    contractCounts_ = {}
    if (!t || typeof t !== 'object') return
    for (const k of Object.keys(t)) {
      if (PLACEMENTS[k]) contractCounts_[k] = Math.floor(Number(t[k]) || 0)
    }
  },

  /** 失败原因是不是「广告不可用 / 无填充」（金色箱改发替代奖励）；用户中途关掉、超时、正忙不算 */
  isNoFill(reason: string | null | undefined): boolean {
    if (reason == null) return false
    if (reason === 'unavailable' || reason === 'sdk_rejected' || reason === 'unsupported platform' || reason === 'embed fetch failed') return true
    // 宿主广告 SDK 错误码 1000–2005（1004 = 无填充）：广告后端 / 广告位 / 频控问题，玩家重试也没用
    const m = /^code_(-?\d+)$/.exec(reason)
    return m !== null && Number(m[1]) >= 1000
  },

  /** 埋点统一出口（≈ AdService.LogEvent）：交给 hooks.logEvent */
  logEvent(event: string, params?: Record<string, unknown>) {
    hooks.logEvent(event, params || {})
  },

  /** 新手期：前 NEWBIE_CONTRACTS 单不出任何广告按钮（测试全解锁除外） */
  newbieProtected(): boolean {
    if (State.unlockAll) return false
    return State.completedCount() < AdService.NEWBIE_CONTRACTS
  },

  /** 某点位今日已发奖次数 */
  usedToday(placementId: string): number {
    return ensureDaily()[placementId] || 0
  },

  /** 某点位今日剩余次数 */
  remaining(placementId: string): number {
    const def = PLACEMENTS[placementId]
    if (!def) return 0
    return Math.max(0, (def.dailyCap || 0) - AdService.usedToday(placementId))
  },

  /** 正在请求 / 播放广告 */
  isBusy(): boolean {
    return activeReq_ !== null && !activeReq_.done
  },

  mockAllowed(): boolean {
    return AdService.allowMock === true && CFG.DevTools === true
  },

  /** 有可用通道（注入了激励视频，或本地预览模拟模式） */
  hasProvider(): boolean {
    if (AdService.provider) return true
    return AdService.mockAllowed()
  },

  /**
   * 233 版：当前环境支持激励视频没有（不在 233 乐园里、旧版 App、SDK 没加载上 → provider 为 null）。
   * 不支持时所有看视频按钮本来就不出（canShow 为假）；提到「看视频」的引导文案再用 adWording 换掉（迁移验收 P3 / D1）。
   */
  adsSupported(): boolean {
    return AdService.hasProvider()
  },

  /**
   * 不支持激励视频时，把引导文案里「看视频 / 广告」的说法去掉（只删短语、不加新说法；支持时原样返回）。
   * 用在：训练场任务卡、金色箱提示 / 气泡 / 领取说明。训练场里的「免费领」按钮不受影响（训练场本来就不放视频）。
   */
  adWording(text: string): string {
    if (AdService.adsSupported() || !text) return text
    let s = text
    for (const [from, to] of AD_WORDING) s = s.split(from).join(to)
    return s
  },

  /** 这个点位现在由免广告卡直接发奖（不放视频） */
  coveredByCard(placementId: string): boolean {
    return AD_FREE_PLACEMENTS.includes(placementId) && AdService.adFree() === true
  },

  /** 本单某点位还剩几次（没有每单上限返回 undefined） */
  remainingThisContract(placementId: string): number | undefined {
    const def = PLACEMENTS[placementId]
    if (!def || !def.perContract) return undefined
    return Math.max(0, def.perContract - AdService.usedThisContract(placementId))
  },

  /** 某点位当前是否允许展示 */
  canShow(placementId: string): boolean {
    const def = PLACEMENTS[placementId]
    if (!def) return false
    if (AdService.freeMode) return true // 新手训练场：广告免费领
    if (AdService.newbieProtected()) return false
    if (!AdService.hasProvider() && !AdService.coveredByCard(placementId)) return false
    if (def.perContract && AdService.usedThisContract(placementId) >= def.perContract) return false
    return AdService.remaining(placementId) > 0
  },

  /** 记一次广告入口露出（埋点 ad_offer） */
  trackOffer(placementId: string, contractId?: string) {
    const ev: Record<string, unknown> = { placement: placementId, contract: contractId || 'free' }
    if (AdService.coveredByCard(placementId)) ev.via = 'ad_free'
    AdService.logEvent('ad_offer', ev)
  },

  /** 没发奖时给玩家的一句提示（都不扣次数）；正忙返回 undefined */
  failText(placementId: string, reason: string | undefined): string | undefined {
    if (reason === 'busy') return undefined
    if (reason === 'unavailable') {
      const def = PLACEMENTS[placementId]
      if (def && def.perContract && AdService.usedThisContract(placementId) >= def.perContract) return '这一单已经看过了'
      if (def && AdService.remaining(placementId) <= 0) return '今天的次数用完了，明天零点再来'
      return '暂时没有可播放的视频，稍后再试（没扣次数）'
    }
    if (AdService.isNoFill(reason)) return '暂时没有可播放的视频，稍后再试（没扣次数）'
    if (reason === 'timeout') return '视频加载超时，稍后再试（没扣次数）'
    return '视频没看完，没有发放奖励（没扣次数）'
  },

  /** 发起一次激励视频（单请求互斥、45 秒超时兜底、只认成功）；免广告卡管的点位直接成功 */
  show(placementId: string, opts?: { contract?: string }): Promise<AdShowResult> {
    const contract = (opts && opts.contract) || 'free'
    // 新手训练场：不放视频，直接发奖（不计次数）
    if (AdService.freeMode && PLACEMENTS[placementId]) {
      AdService.logEvent('ad_training_free', { placement: placementId })
      return Promise.resolve({ ok: true, reason: 'training', via: 'training' })
    }
    if (AdService.isBusy()) return Promise.resolve({ ok: false, reason: 'busy' })
    if (!AdService.canShow(placementId)) return Promise.resolve({ ok: false, reason: 'unavailable' })
    const card = AdService.coveredByCard(placementId)
    const click: Record<string, unknown> = { placement: placementId, contract }
    if (card) click.via = 'ad_free'
    AdService.logEvent('ad_click', click)
    return new Promise<AdShowResult>(resolve => {
      const req: AdRequest = {
        placement: placementId, done: false, elapsed: 0.0, timeout: AdService.timeoutSec,
        paused: false, skipUpdate: false, resolve,
      }
      activeReq_ = req
      // 免广告卡：不放视频，直接按成功走完整发奖链路（占次数、记埋点）
      if (card) {
        finishRequest(req, true, 'ad_free', 'ad_free')
        return
      }
      const provider = AdService.provider
      if (provider) {
        let p: Promise<{ ok: boolean; reason?: string }>
        try {
          p = provider(placementId)
        } catch {
          finishRequest(req, false, 'sdk_rejected', undefined)
          return
        }
        Promise.resolve(p).then(
          res => {
            const ok = !!res && res.ok === true
            finishRequest(req, ok, ok ? 'success' : String((res && res.reason) || 'closed'), 'video')
          },
          () => finishRequest(req, false, 'sdk_rejected', undefined),
        )
        return
      }
      // 本机无通道预览（只在 Config.DevTools 为真时）：直接模拟观看完成
      if (AdService.mockAllowed()) {
        finishRequest(req, true, 'mock_preview', 'mock')
        return
      }
      finishRequest(req, false, 'unavailable', undefined)
    })
  },

  /** 每帧推进超时计时 */
  update(dt: number) {
    const req = activeReq_
    if (!req || req.done || req.paused) return
    if (req.skipUpdate) { req.skipUpdate = false; return }
    if (typeof dt !== 'number' || dt <= 0) return
    req.elapsed += dt
    if (req.elapsed >= req.timeout) finishRequest(req, false, 'timeout', undefined)
  },

  /** 应用切后台 / 恢复时暂停或恢复超时计时 */
  setPaused(paused: boolean) {
    const req = activeReq_
    if (!req || req.done) return
    paused = paused === true
    if (req.paused && !paused) req.skipUpdate = true
    req.paused = paused
  },

  /** 测试用：丢掉进行中的请求（不回调） */
  _resetForTest() {
    activeReq_ = null
    contractCounts_ = {}
  },
}

// ============================================================================ AdOffers：点位出现条件 + 发奖
/** 界面出口（Hud / Home 的对应函数）；集成层覆盖，默认空 */
export interface AdOffersUi {
  /** 补给条（≈ Hud.SetAdBanner）：kind = null 收起 */
  setAdBanner(kind: string | null, text?: string, remain?: number, total?: number): void
  /** 收起超时救援弹窗（≈ Hud.HideOvertime） */
  hideOvertime(): void
  /** 合同书上的「开工补给」按钮 + 今日首单补给那一行（≈ Hud.SetBriefSupply） */
  setBriefSupply(info: SupplyInfo | null, dailyNote: number): void
  /** 工具棚刷新（≈ Hud.RefreshShop） */
  refreshShop(): void
  /** 首页右下「今日首单补给」提示牌（≈ Home.SetDailyCrate）：null 收起 */
  setDailyCrate(info: { title: string; sub: string } | null): void
  /** 首页开着没有（≈ Home.IsOpen） */
  homeOpen(): boolean
}

/** 合同书「开工补给」按钮的样子 */
export interface SupplyInfo { text: string; note: string; done?: boolean; remain: number; total: number }

const noop = () => {}
let dismissed_: Record<string, boolean> = {}
let dayT_ = 0.0
let lastDay_: number | null = null
let supplyBusy_ = false
let bannerKind_: string | null = null

function cid(): string {
  return Contract.def ? Contract.def.id : 'free'
}

function failToast(placement: string, reason: string | undefined) {
  const why = AdService.failText(placement, reason)
  if (why) hooks.toast(why, 'white', 2.4)
}

function setBanner(kind: string | null, text?: string, remain?: number, total?: number) {
  bannerKind_ = kind
  AdOffers.ui.setAdBanner(kind, text, remain, total)
}

export const AdOffers = {
  /** 免耗材 3 分钟 */
  UPKEEP_SEC: 180,
  ui: {
    setAdBanner: noop, hideOvertime: noop, setBriefSupply: noop, refreshShop: noop, setDailyCrate: noop, homeOpen: () => false,
  } as AdOffersUi,

  failToast,

  /** 补给条现在是哪一种（null = 没出） */
  bannerKind(): string | null {
    return bannerKind_
  },

  /** 换单 / 回合同板：补给条「不用」的记录清掉、收起补给条 */
  resetContract() {
    dismissed_ = {}
    supplyBusy_ = false
    setBanner(null)
  },

  /** 补给条点了「不用」：这一单不再出（补给条一并收起） */
  dismiss(kind: string) {
    dismissed_[kind] = true
    if (bannerKind_ === kind) setBanner(null)
  },

  /** 按钮的统一入口（补给条 / 超时救援 / 合同书开工补给） */
  trigger(placement: string): Promise<boolean> {
    if (placement === 'overtime') return AdOffers.watchOvertime()
    if (placement === 'free_upkeep') return AdOffers.watchUpkeep()
    if (placement === 'start_supply') return AdOffers.watchSupply()
    return Promise.resolve(false)
  },

  // ------------------------------------------------------------------ overtime 超时救援
  /** 工期到点：要不要弹超时救援（没达标、本单没用过、点位能出）；不弹就直接按超时结算 */
  shouldOfferOvertime(): boolean {
    return !Contract.met() && !Contract.overtimeUsed && AdService.canShow('overtime')
  },

  async watchOvertime(): Promise<boolean> {
    const r = await AdService.show('overtime', { contract: cid() })
    if (!r.ok) { failToast('overtime', r.reason); return false }
    const add = PLACEMENTS.overtime.addSeconds ?? 120
    Contract.extendTime(add)
    AdOffers.ui.hideOvertime()
    hooks.sfx('coin_ding')
    hooks.toast(`超时救援成功：工期延长 ${Math.floor(add + 0.5)} 秒，抓紧收尾！`, 'good', 2.4)
    return true
  },

  // ------------------------------------------------------------------ free_upkeep 免耗材 3 分钟
  /** 付不起耗材时调：能出就弹补给条；返回补给条在不在 */
  offerUpkeep(): boolean {
    if (!Contract.working()) return false // 自由拆不出（道具只在合同里倒计时）
    if (dismissed_.free_upkeep || Buffs.freeUpkeep()) return false
    if (bannerKind_ === 'free_upkeep') return true
    if (!AdService.canShow('free_upkeep')) return false
    AdService.trackOffer('free_upkeep', cid())
    setBanner('free_upkeep', '免耗材 3 分钟（含炸药）', AdService.remaining('free_upkeep'), PLACEMENTS.free_upkeep.dailyCap)
    return true
  },

  async watchUpkeep(): Promise<boolean> {
    const r = await AdService.show('free_upkeep', { contract: cid() })
    if (!r.ok) { failToast('free_upkeep', r.reason); return false }
    const sec = PLACEMENTS.free_upkeep.duration ?? AdOffers.UPKEEP_SEC
    Buffs.add('free', sec, true) // 看过广告：这一类封顶 300 秒
    if (bannerKind_ === 'free_upkeep') setBanner(null)
    hooks.sfx('coin_ding')
    hooks.toast(`免耗材 ${Math.floor(sec / 60 + 0.5)} 分钟：电费、油费、炸药全免！`, 'good', 2.4)
    return true
  },

  // ------------------------------------------------------------------ start_supply 开工补给（合同书）
  /** 合同书上「开工补给」按钮现在该是什么样；新手期 / 没有广告通道时 null（不出按钮） */
  supplyInfo(): SupplyInfo | null {
    const def = Run.def
    if (!def) return null
    const amount = Run.supplyAmount(def)
    if (Run.supplyAd) {
      return {
        text: '已领开工补给', note: `开工多带 +${formatNum(amount)}（${Run.active ? '已到账' : '盖章开工时到账'}）`,
        done: true, remain: 0, total: 1,
      }
    }
    if (amount <= 0 || !AdService.canShow('start_supply')) return null
    return {
      text: '开工补给 +' + formatNum(amount), note: '看视频 · 开工多带一笔备用金',
      remain: AdService.remainingThisContract('start_supply') ?? 0, total: PLACEMENTS.start_supply.perContract ?? 0,
    }
  },

  /** 合同书上「今日首单补给」那一行的金额（今天已经用过 / 新手期 / 已开工 → 0） */
  dailyNote(): number {
    if (Run.active || !AdOffers.dailyAvailable()) return 0
    return Run.supplyAmount(Run.def)
  },

  /** 合同书打开时：能出就记一次露出埋点、把按钮摆上；返回按钮是不是可点 */
  offerSupply(): boolean {
    const info = AdOffers.supplyInfo()
    AdOffers.ui.setBriefSupply(info, AdOffers.dailyNote())
    if (info && !info.done) {
      AdService.trackOffer('start_supply', Run.def ? Run.def.id : cid())
      return true
    }
    return false
  },

  async watchSupply(): Promise<boolean> {
    if (supplyBusy_ || Run.supplyAd) return false
    const contractId = Run.def ? Run.def.id : cid()
    supplyBusy_ = true
    const r = await AdService.show('start_supply', { contract: contractId })
    supplyBusy_ = false
    if (!r.ok) { failToast('start_supply', r.reason); return false }
    const n = Run.grantSupplyAd()
    AdService.logEvent('supply_grant', { source: 'ad', amount: n, contract: contractId })
    AdOffers.ui.setBriefSupply(AdOffers.supplyInfo(), AdOffers.dailyNote())
    if (Run.active) hooks.pulseCoins()
    hooks.sfx('coin_ding')
    hooks.toast(`开工补给：多带 +${formatNum(n)} 备用金（${Run.active ? '已到账' : '盖章开工时到账'}）`, 'good', 2.4)
    return true
  },

  // ------------------------------------------------------------------ free_upgrade 工具棚免费升一级（每单 1）
  /** 工具棚里这一项能不能出「看视频免费升一级」：没满级、这一单还没用过 */
  canFreeUpgrade(kind: string, id: string): boolean {
    return State.canFreeLevel(kind, id) && AdService.canShow('free_upgrade')
  },

  /** 看视频免费升一级（不扣钱）；返回升到的等级（没升返回 undefined） */
  async watchUpgrade(kind: string, id: string): Promise<number | undefined> {
    if (!State.canFreeLevel(kind, id)) return undefined
    const r = await AdService.show('free_upgrade', { contract: cid() })
    if (!r.ok) { failToast('free_upgrade', r.reason); return undefined }
    const lv = State.grantFreeLevel(kind, id)
    if (lv) {
      AdService.logEvent(kind === 'weapon' ? 'tool_level' : 'upgrade_level', { id, lv, free: true })
      hooks.sfx('coin_ding')
      const name = kind === 'weapon' ? (State.toolDef(id)?.name ?? id) : (State.upgradeDef(id)?.name ?? id)
      hooks.toast(`免费升级：「${name}」升到 Lv${lv}`, 'good', 2.2)
    }
    AdOffers.ui.refreshShop()
    return lv
  },

  /** 工具棚露出免费升级按钮时（每次打开工具棚记一次 ad_offer） */
  trackUpgradeOffer() {
    AdService.trackOffer('free_upgrade', cid())
  },

  // ------------------------------------------------------------------ tool_short 看广告补齐差价买工具（每单 2）
  /** 补差价的上限：差额 ≤ 价格 × gapRatio（20%） */
  gapRatio(): number {
    return PLACEMENTS.tool_short.gapRatio ?? 0.2
  },

  /** 「金币不够」弹窗里能不能出「看广告补齐差价」：开工中、确实差钱、差额 ≤ 价格 × 20%、点位能出 */
  canCoverGap(id: string): boolean {
    if (!Run.active) return false
    const [price, gap] = State.toolShortfall(id)
    if (price === undefined || gap === undefined) return false
    if (gap > price * AdOffers.gapRatio()) return false
    return AdService.canShow('tool_short')
  },

  /** 弹窗露出广告按钮（每次打开记一次 ad_offer） */
  trackGapOffer() {
    AdService.trackOffer('tool_short', cid())
  },

  /**
   * 看广告补齐差价买下：只有看完才买，玩家付现有资金、广告出差额；失败 / 取消不扣次数、给一句提示。
   * 买到返回 { id, price, paid, gap }（集成层接着换上工具、飘字、记 tool_buy 埋点，见 flow.afterBarBuy），没买到返回 null
   */
  async watchToolGap(id: string): Promise<{ id: string; price: number; paid: number; gap: number } | null> {
    if (State.toolShortfall(id)[0] === undefined) return null
    const r = await AdService.show('tool_short', { contract: cid() })
    if (!r.ok) { failToast('tool_short', r.reason); return null }
    const price = Run.toolPrice(id) ?? 0
    const [got, paid, gap] = State.buyToolAdGap(id) // 看完了就给：按钮只在差 ≤ 20% 时出，弹窗开着时钱只会多不会少
    if (!got) {
      hooks.toast('这件工具现在买不了，钱没扣', 'warn', 2.2)
      return null
    }
    return { id, price, paid, gap }
  },

  // ------------------------------------------------------------------ 今日首单开工补给（不看视频）
  /** 今天的状态（跨北京时间零点就重置「用没用过」） */
  daily(): { day: number; used: boolean } {
    const today = AdService.todayKey()
    let d = State.daily
    if (!d || typeof d !== 'object') {
      d = { day: today, used: false }
      State.daily = d
    }
    if (d.day !== today) {
      d.day = today
      d.used = false
      State.dirty = true
    }
    return d
  },

  /** 今天的首单补给还能不能领（第 1 单新手期不给） */
  dailyAvailable(): boolean {
    if (AdService.newbieProtected()) return false
    return !AdOffers.daily().used
  },

  /** 首页右下的提示牌：今天的首单补给还在就显示（点它 = 接下一单，集成层接） */
  refreshHome() {
    const d = AdOffers.daily()
    lastDay_ = d.day
    if (!AdOffers.dailyAvailable()) {
      AdOffers.ui.setDailyCrate(null)
      return
    }
    AdOffers.ui.setDailyCrate({ title: '今日首单补给', sub: '开工多带一笔备用金' })
  },

  /** 盖章开工：今天第一单自动多带一笔备用金；返回多带了多少（没有 0） */
  onContractBegin(): number {
    if (!AdOffers.dailyAvailable()) return 0
    const n = Run.grantDaily()
    if (n <= 0) return 0
    const d = AdOffers.daily()
    d.used = true
    State.dirty = true
    State.save()
    AdService.logEvent('supply_grant', { source: 'daily', amount: n, contract: cid() })
    return n
  },

  /** 每帧：首页开着时跨了北京时间零点，提示牌跟着刷新（每秒查一次） */
  update(dt: number) {
    dayT_ += dt
    if (dayT_ < 1.0) return
    dayT_ = 0.0
    if (AdOffers.ui.homeOpen() && AdService.todayKey() !== lastDay_) AdOffers.refreshHome()
  },
}
