// 运行平台判断（拆楼 233 版只发 233 乐园 H5；抖音小游戏的分支从大海捞针骨架带过来，留着不影响 233）。
// - 233（H5）：激励视频（MetaH5Ad）+ 永久免广告卡（H5MetaApi，配置了 appKey / cpId 才开）。
// - 抖音小游戏：没有虚拟支付 → 关内购，只留激励视频（广告位 ID 没填时按不支持处理、入口全隐藏）。
// 浏览器里可用 ?platform=douyin 预览抖音分支。
// 大海捞针骨架里的清草文案、健康游戏忠告、软著号等已删（拆楼不用）。

const g = globalThis as any

function detectDouyin(): boolean {
  if (typeof g.tt !== 'undefined' && typeof g.tt.getSystemInfoSync === 'function') return true
  try {
    return new URLSearchParams(g.location?.search || '').get('platform') === 'douyin'
  } catch {
    return false
  }
}

export const IS_DOUYIN = detectDouyin()

/** 是否开放内购（永久免广告卡）：抖音版关 */
export const IAP_ENABLED = !IS_DOUYIN

/** 抖音激励视频广告位 ID：为空 = 不支持激励视频（看视频入口全部隐藏） */
export const DOUYIN_REWARDED_AD_UNIT_ID = ''
