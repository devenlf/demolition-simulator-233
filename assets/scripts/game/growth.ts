// ≈ Game/Growth.lua（原版 2bf27d7 新加的 GameGrowth 接入）里 233 版用得到的那一小块：里程碑和尝试 ID。
//   233 版没有 GameGrowth SDK，上报端一律换成已有的百度统计（AdService.logEvent → hooks.logEvent → Analytics.logGameEvent）：
//   · milestone new_user（进入首页 → 开工第1单 → 完成第1/2/3/5/10单）、milestone training（训练场逐站漏斗）
//       → 事件 milestone { type, point, key }：point 是原版的中文节点名（只留在本地日志），key 是上报用的英文标签；
//         原版靠 SDK 去重（每人每节点一次），这里由 Analytics 按本机标记去重（每台设备每个节点一次）
//   · _training_* / _tutorial_ask / _tool_buy / _ad_timing：原版 TapDB 和 GameGrowth 各报一次同名事件，233 版只报一次
//   · level_start / level_end：已有的 contract_start / settle / contract_abandon / contract_timeout 承担；
//     杀进程补的那条 level_end quit（Growth.EndSnapshot）没有对应，训练场靠 training_end quit_app 补报
//   · ad_view / ad_fail（SDK 自动报）：已有的 ad_click / ad_result
import { AdService } from './ads'

/** 中文节点名 → 上报标签 */
const POINT_KEYS: Record<string, string> = { 进入首页: 'home', 开工第1单: 'first_start', 训练完成: 'done' }

let attemptSeq = 0

export const Growth = {
  MILESTONE_TYPE: 'new_user',
  /** 新手漏斗里「完成第 N 单」的节点（累计验收合格的不同合同数） */
  DONE_STEPS: [1, 2, 3, 5, 10],

  /** 一次尝试的 ID（≈ Growth.NewAttemptId：训练场 run_id 用；只在本地关联事件，不上报） */
  newAttemptId(): string {
    attemptSeq++
    const r = () => Math.floor(Math.random() * 65536).toString(16).padStart(4, '0')
    return `att_${r()}${r()}${r()}_${attemptSeq}`
  },

  /** 节点名换上报标签：表里的 / 「完成第N单」→ done_N / 「第i站·标题」→ 调用方给 */
  pointKey(point: string): string {
    if (POINT_KEYS[point]) return POINT_KEYS[point]
    const m = /^完成第(\d+)单$/.exec(point)
    return m ? `done_${m[1]}` : 'other'
  },

  /** 任意类型的里程碑 ≈ Growth.MilestoneOf（key 不给就按节点名换） */
  milestoneOf(type: string, point: string, key?: string) {
    AdService.logEvent('milestone', { type, point, key: key || Growth.pointKey(point) })
  },

  /** 新手前期流程（new_user）≈ Growth.Milestone */
  milestone(point: string) {
    Growth.milestoneOf(Growth.MILESTONE_TYPE, point)
  },

  /** 验收合格后：按累计合格的合同数补「完成第 N 单」（重复的由上报端去重）≈ Growth.OnCompleted */
  onCompleted(completed: number) {
    for (const n of Growth.DONE_STEPS) {
      if (completed >= n) Growth.milestone(`完成第${n}单`)
    }
  },
}
