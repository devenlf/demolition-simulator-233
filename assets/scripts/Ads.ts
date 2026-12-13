// 233 激励视频（window.MetaH5Ad，规则见 .233-agent/skills/iaa/SKILL.md 与迁移验收标准 P3）：
//   - SDK 由 index.html 的 <script id="233-reward-sdk"> 从官方 CDN 加载（不打进包）；加载失败 / isAdSupport 不是 code 0 + data 1 → disabledAds，
//     游戏里所有看视频入口和引导文案都隐藏（game/ads.ts canShow / adWording）。
//   - 只有 code === 0 && adType === 1 && data.status === 4 才算看完（status 0 播放成功、3 点击都只是过程）。
//   - status 1 关闭 / 2 跳过后再等 1.5 秒接迟到的 status 4；播放开始后最长等 10 分钟；同一时间只放一个（第二个直接 failed，PlatformGlue 回 busy）。
//   - 发奖、扣次数在 game/ads.ts（只在成功时记次数）；播放期间静音在 PlatformGlue。
// 测试：tools/tests/rewarded-sdk.test.mjs（假 SDK 逐个回调分支）、tools/browser/scenarios/ads.mjs（构建产物 + 本地 Mock）。
import { DOUYIN_REWARDED_AD_UNIT_ID, IS_DOUYIN } from './platform'

// 拆楼 233 版的 9 + 7 个激励视频点位（和 TapTap 版 AdService.PLACEMENTS / TOWER_PLACEMENTS 一致，id 照原版；原版 7dfc5a9 加了
// upgrade_max / tool_free，2bf27d7 爬塔加了 tower_*）。233 激励视频没有分点位的广告位 ID，点位名只进埋点
export type AdPlacement =
  | 'crate_weapon'   // 金色军火箱：本单试用武器（买了免广告卡直接领）
  | 'crate_boost'    // 开箱加倍：铁皮工具箱道具时长 ×3 / 保险柜金币 ×2（买了免广告卡直接领）
  | 'overtime'       // 超时救援：工期 +120 秒
  | 'free_upgrade'   // 工具棚工具详情：本单工具等级免费升一级
  | 'upgrade_max'    // 工具棚通用升级「一键满级」（不限次数）
  | 'tool_free'      // 本段没拥有的工具里破坏力最低那件「看视频直接拥有」（每单 2 次）
  | 'free_upkeep'    // 免耗材 3 分钟（含炸药）
  | 'start_supply'   // 合同书「开工补给」
  | 'tool_short'     // 工具栏「金币不够」补差价买工具
  | 'tower_starter'  // 爬塔：破城巨锤保留 / 进阶（共 3 次永久）
  | 'tower_weapon'   // 爬塔：超级武器解锁（每把 1 次永久）
  | 'tower_revive'   // 爬塔：续时 30 秒（每层 1 次）
  | 'tower_free_up'  // 爬塔：免费升级 +1（每层 1 次、每日 6 次）
  | 'tower_double'   // 爬塔：Boss 奖励翻倍
  | 'tower_overdrive' // 爬塔：战前助推（30 秒狂暴 / 试用超级武器）
  | 'tower_reroll'   // 爬塔：工地三选一换一批

export type RewardedAdResult = 'completed' | 'dismissed' | 'unavailable' | 'failed'

export const ACTIVE_PLACEMENTS: readonly AdPlacement[] = [
  'crate_weapon', 'crate_boost', 'overtime', 'free_upgrade', 'upgrade_max', 'tool_free', 'free_upkeep', 'start_supply', 'tool_short',
  'tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll',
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
