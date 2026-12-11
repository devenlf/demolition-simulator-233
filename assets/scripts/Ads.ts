import { DOUYIN_REWARDED_AD_UNIT_ID, IS_DOUYIN } from './platform'

// 拆楼 233 版的 7 个激励视频点位（和 TapTap 版 AdService.PLACEMENTS 一致，id 照原版）
export type AdPlacement =
  | 'crate_weapon'   // 金色军火箱：本单试用武器（买了免广告卡直接领）
  | 'crate_boost'    // 开箱加倍：铁皮工具箱道具时长 ×3 / 保险柜金币 ×2（买了免广告卡直接领）
  | 'overtime'       // 超时救援：工期 +120 秒
  | 'free_upgrade'   // 工具棚免费升一级
  | 'free_upkeep'    // 免耗材 3 分钟（含炸药）
  | 'start_supply'   // 合同书「开工补给」
  | 'tool_short'     // 工具栏「金币不够」补差价买工具

export type RewardedAdResult = 'completed' | 'dismissed' | 'unavailable' | 'failed'

export const ACTIVE_PLACEMENTS: readonly AdPlacement[] = [
  'crate_weapon', 'crate_boost', 'overtime', 'free_upgrade', 'free_upkeep', 'start_supply', 'tool_short',
]

const REWARD_VIDEO = 1

export interface RewardedAds {
  available(placement: AdPlacement): boolean
  show(placement: AdPlacement): Promise<RewardedAdResult>
  cancel?(): void
}

export const disabledAds: RewardedAds = {
  available: () => false,
  show: async () => 'unavailable',
}

interface MetaH5Ad {
  isAdSupport(type: number, callback: (result: { code: number; data: number }) => void): void
  showAd(type: number, callback: (result: { code: number; adType: number; data?: { status: number } }) => void): void
}

const findSdk = () =>
  typeof window !== 'undefined' ? (window as Window & { MetaH5Ad?: MetaH5Ad }).MetaH5Ad : undefined

function withTimeout<T>(ms: number, fallback: T, start: (finish: (value: T) => void) => void) {
  let cancelFn = () => {}
  const promise = new Promise<T>(resolve => {
    let settled = false
    const finish = (value: T) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    cancelFn = () => finish(fallback)
    const timer = setTimeout(() => finish(fallback), ms)
    try {
      start(finish)
    } catch {
      finish(fallback)
    }
  })
  return { promise, cancel: cancelFn }
}

/** 抖音小游戏激励视频（tt.createRewardedVideoAd）。没有广告位 ID 或接口不可用时返回 disabledAds。 */
function loadDouyinRewardedAds(adUnitId: string): RewardedAds {
  const tt = (globalThis as any).tt
  if (!adUnitId || !tt || typeof tt.createRewardedVideoAd !== 'function') return disabledAds
  let ad: any
  try {
    ad = tt.createRewardedVideoAd({ adUnitId })
  } catch {
    return disabledAds
  }
  let pending: ((r: RewardedAdResult) => void) | null = null
  const settle = (r: RewardedAdResult) => {
    const fn = pending
    pending = null
    fn?.(r)
  }
  ad.onClose?.((res: any) => {
    // 旧版基础库不带 isEnded：视为看完
    settle(!res || res.isEnded === undefined || res.isEnded ? 'completed' : 'dismissed')
    ad.load?.().catch?.(() => {})
  })
  ad.onError?.(() => settle('failed'))
  ad.load?.().catch?.(() => {})
  return {
    available: placement => ACTIVE_PLACEMENTS.indexOf(placement) >= 0,
    show: placement => {
      if (ACTIVE_PLACEMENTS.indexOf(placement) < 0) return Promise.resolve('unavailable')
      if (pending) return Promise.resolve('failed')
      return new Promise<RewardedAdResult>(resolve => {
        pending = resolve
        const fail = () => settle('failed')
        // Every path (incl. a synchronous throw from show/load) must settle, or `pending` blocks all later ads.
        Promise.resolve()
          .then(() => ad.show())
          .catch(() => Promise.resolve().then(() => ad.load?.()).then(() => ad.show()))
          .catch(fail)
      })
    },
    cancel: () => settle('dismissed'),
  }
}

export async function loadRewardedAds(): Promise<RewardedAds> {
  if (IS_DOUYIN) return loadDouyinRewardedAds(DOUYIN_REWARDED_AD_UNIT_ID)
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof document.getElementById !== 'function') {
    return disabledAds
  }
  const script = document.getElementById('233-reward-sdk')
  if (!script || !window.crypto?.getRandomValues) return disabledAds

  const sdk =
    findSdk() ??
    (await withTimeout<MetaH5Ad | undefined>(8000, undefined, finish => {
      const now = findSdk()
      if (now) {
        finish(now)
        return
      }
      if (document.readyState === 'complete') {
        finish(undefined)
        return
      }
      script.addEventListener('load', () => finish(findSdk()), { once: true })
      script.addEventListener('error', () => finish(undefined), { once: true })
    }).promise)

  if (!sdk || typeof sdk.isAdSupport !== 'function' || typeof sdk.showAd !== 'function') return disabledAds

  const supported = await withTimeout(5000, false, finish => {
    sdk.isAdSupport(REWARD_VIDEO, result => finish(result?.code === 0 && result.data === 1))
  }).promise
  if (!supported) return disabledAds

  let currentCancel: (() => void) | undefined
  return {
    available: placement => ACTIVE_PLACEMENTS.indexOf(placement) >= 0,
    show: placement => {
      if (ACTIVE_PLACEMENTS.indexOf(placement) < 0) return Promise.resolve('unavailable')
      if (currentCancel) return Promise.resolve('failed')
      const { promise, cancel } = showVideo(sdk)
      currentCancel = () => {
        const fn = currentCancel
        currentCancel = undefined
        if (fn) cancel()
      }
      return promise.then(outcome => {
        currentCancel = undefined
        return outcome
      })
    },
    cancel: () => {
      if (currentCancel) currentCancel()
    },
  }
}

/** 播放开始后最长等 10 分钟（迁移验收标准 P3：慢网络下看完了也要能发奖） */
const SHOW_TIMEOUT_MS = 10 * 60 * 1000
/** status 1 / 2（关闭 / 跳过）之后再等 1.5 秒，接住迟到的 status 4（迁移验收标准 P3） */
const LATE_REWARD_GRACE_MS = 1500

function showVideo(sdk: MetaH5Ad) {
  let grace: ReturnType<typeof setTimeout> | undefined
  const r = withTimeout<RewardedAdResult>(SHOW_TIMEOUT_MS, 'failed', finish => {
    sdk.showAd(REWARD_VIDEO, result => {
      if (result?.code !== 0 || result.adType !== REWARD_VIDEO) {
        finish('failed')
        return
      }
      switch (result.data?.status) {
        case 0: // 播放成功（只说明链路通了，不发奖）
        case 3: // 点击广告
          return
        case 1: // 关闭
        case 2: // 跳过
          if (grace === undefined) grace = setTimeout(() => finish('dismissed'), LATE_REWARD_GRACE_MS)
          return
        case 4: // 获得激励奖励：唯一发奖的状态
          finish('completed')
          return
        default: // -1 播放失败，或未知状态
          finish('failed')
      }
    })
  })
  r.promise.then(() => { if (grace !== undefined) clearTimeout(grace) })
  return r
}

const CHEST_TIERS = [
  [0, 10],
  [1, 20],
  [5, 50],
  [10, 100],
  [16, 200],
] as const



export interface AdRewardRequest {
  requestId: string
  rewardCode: AdPlacement
  quantity: number
}

function generateRequestId(): string {
  const bytes = new Uint8Array(16)
  const cryptoApi = (typeof window !== 'undefined' && (window as any).crypto) || (globalThis as any).crypto
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256) // 小游戏没有 crypto
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 发奖请求的数量合法性（防止存档被改出离谱的奖励）：拆楼每个点位一次只发 1 份，超时救援固定 120 秒 */
function validateAdRewardQuantity(rewardCode: AdPlacement, quantity: number) {
  if (ACTIVE_PLACEMENTS.indexOf(rewardCode) < 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
    throw Error('Invalid ad reward request')
  }
  if (rewardCode === 'overtime' && quantity !== 120) throw Error('Invalid overtime seconds')
  if (rewardCode !== 'overtime' && quantity !== 1) throw Error('Invalid ad reward quantity')
}

export function newAdRewardRequest(rewardCode: AdPlacement, quantity: number): AdRewardRequest {
  validateAdRewardQuantity(rewardCode, quantity)
  return { requestId: generateRequestId(), rewardCode, quantity }
}

export interface DurableAdState {
  lastAdReward?: AdRewardRequest
  grantedAdIds?: string[]
}

export function hasGrantedAdReward(snapshot: DurableAdState, requestId: string) {
  if (snapshot.lastAdReward?.requestId === requestId) return true
  return Array.isArray(snapshot.grantedAdIds) && snapshot.grantedAdIds.indexOf(requestId) >= 0
}

export function persistAdReward<T extends DurableAdState>(
  snapshot: T,
  request: AdRewardRequest,
  applyReward: (draft: T) => void,
  write: (next: T) => void,
): T {
  if (!request || typeof request.requestId !== 'string' || !/^[a-f0-9]{32}$/.test(request.requestId)) {
    throw Error('Invalid ad reward request')
  }
  validateAdRewardQuantity(request.rewardCode, request.quantity)
  if (hasGrantedAdReward(snapshot, request.requestId)) return snapshot

  const draft = JSON.parse(JSON.stringify(snapshot)) as T
  applyReward(draft)
  const history = Array.isArray(draft.grantedAdIds) ? draft.grantedAdIds.slice(-31) : []
  history.push(request.requestId)
  draft.lastAdReward = { ...request }
  draft.grantedAdIds = history
  write(draft)
  return draft
}
