// ≈ 原版 Game/Ranking.lua 的总榜部分（1.0.30）：最高合同榜 cl_top、财富总榜 cl_wealth、爬塔最高层 cl_tower。
// 233 版走 233DS 排行榜（Sdk233.ts，平台上按名字建榜）；这里只算分数、在原版上传的时机通知平台层：
//   Ranking.OnSettle(id, met)：财富榜每次结算都传，最高合同榜达标才传（原版第 153 行）；
//   Ranking.OnTowerFloor(best)：爬塔最高层刷新就传（原版第 163 行）；
//   开游戏 / 登录好以后补传当前成绩（原版 MarkTop / MarkTower，平台层 Sdk233Session.submitAll 调 Ranking.scores()）。
// 每单「最快完工 / 最赚钱」榜（cl_t_ / cl_n_，80 单 160 个榜）没接：233 版是本机成绩页（用户 2026-12-14 定只要总榜）。
import { CONTRACT_ORDER } from './config-fn'
import { State } from './state'
import { TowerSave } from './tower/tower-save'

export type RankBoard = 'top' | 'wealth' | 'tower'

/** 三个榜的分数（照原版）：最高合同 = 验收合格的最高一单序号 × 1000 + min(999, 总星数)；财富 = 累计净赚；爬塔 = 历史最高层 */
export function rankScores(input: {
  contractOrder: readonly string[]
  contracts: Record<string, { stars?: number } | undefined>
  totalStars: number
  wealth: number
  towerBest: number
}): Record<RankBoard, number> {
  let no = 0
  input.contractOrder.forEach((id, i) => { if ((input.contracts[id]?.stars || 0) > 0) no = i + 1 })
  return {
    top: no > 0 ? no * 1000 + Math.min(999, Math.max(0, Math.floor(input.totalStars))) : 0,
    wealth: Math.max(0, Math.floor(input.wealth || 0)),
    tower: Math.max(0, Math.floor(input.towerBest || 0)),
  }
}

export const Ranking = {
  /** 平台层接（Boot：233DS 提交成绩）；没接时什么都不做（node 测试、抖音版） */
  sink: null as ((board: RankBoard, score: number) => void) | null,

  /** 当前三个榜的分数 */
  scores(): Record<RankBoard, number> {
    return rankScores({
      contractOrder: CONTRACT_ORDER,
      contracts: State.contracts,
      totalStars: State.totalStars(),
      wealth: State.wealth(),
      towerBest: Number(TowerSave.data.best) || 0,
    })
  },

  /** ≈ Ranking.OnSettle：结算后财富榜照传，达标再传最高合同榜 */
  onSettle(met: boolean): void {
    const s = Ranking.scores()
    Ranking.send('wealth', s.wealth)
    if (met) Ranking.send('top', s.top)
  },

  /** ≈ Ranking.OnTowerFloor：爬塔最高层刷新 */
  onTowerFloor(best: number): void {
    Ranking.send('tower', Math.max(Number(best) || 0, Ranking.scores().tower))
  },

  send(board: RankBoard, score: number): void {
    if (!Ranking.sink || !(score > 0)) return
    try { Ranking.sink(board, score) } catch { /* 平台层出错不影响结算 */ }
  },
}
