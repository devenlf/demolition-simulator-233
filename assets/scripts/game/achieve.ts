// ≈ Game/Achieve.lua：成就。条件看 State.stats（累计统计）/ 合同记录（星级）；每单一局没有长期钱包，达成只记荣誉、不发金币
// （reward 字段留着，原版推演导出脚本还在读）。表是原版第 13–41 行写死的，照抄。
// 233 版另有 records.ts 的称号墙（更多、更细）；这 12 个成就照原版保留，成就面板照旧显示。
import { State } from './state'

export interface AchieveDef {
  id: string
  name: string
  desc: string
  reward: number
  check: (S: typeof State) => boolean
}

export const ACHIEVE_LIST: AchieveDef[] = [
  { id: 'first_job', name: '开工大吉', desc: '完成第一份合同（达标）', reward: 100, check: S => (S.stats.contracts || 0) >= 1 },
  { id: 'big_hit', name: '一锤定音', desc: '一下打碎 30 格以上', reward: 200, check: S => (S.stats.bestHit || 0) >= 30 },
  { id: 'collapse', name: '轰然倒塌', desc: '一次塌下 300 格以上', reward: 300, check: S => (S.stats.bigCollapse || 0) >= 300 },
  { id: 'combo', name: '停不下来', desc: '连击达到 50', reward: 300, check: S => (S.stats.bestCombo || 0) >= 50 },
  { id: 'clean', name: '工完场清', desc: '一份合同清运率 100%', reward: 500, check: S => (S.stats.perfectClear || 0) >= 1 },
  {
    id: 'three_star', name: '金牌包工头', desc: '任意合同拿到三星', reward: 500,
    check: S => Object.keys(S.contracts).some(id => (S.contracts[id].stars || 0) >= 3),
  },
  { id: 'safes', name: '开箱有喜', desc: '撬开 3 个保险箱', reward: 600, check: S => (S.stats.safes || 0) >= 3 },
  { id: 'precision', name: '绣花功夫', desc: '烂尾写字楼：隔壁居民楼零损伤达标', reward: 2000, check: S => (S.stats.cleanPrecision || 0) >= 1 },
  { id: 'topple', name: '指哪倒哪', desc: '老水塔倒进黄色区域', reward: 2000, check: S => (S.stats.toppleZone || 0) >= 1 },
  { id: 'blast', name: '爆破专家', desc: '一次引爆 8 包炸药', reward: 3000, check: S => (S.stats.blasts || 0) >= 8 },
  { id: 'cells', name: '城市清道夫', desc: '累计拆掉 50,000 格', reward: 3000, check: S => (S.stats.cells || 0) >= 50000 },
  { id: 'rank_top', name: '特级资质', desc: '总星数达到 45', reward: 10000, check: S => S.totalStars() >= 45 },
]

export const Achieve = {
  LIST: ACHIEVE_LIST,

  /** 检查并记下新成就；返回新达成的列表（有新的就存一次档） */
  check(S: typeof State = State): AchieveDef[] {
    const out: AchieveDef[] = []
    for (const a of ACHIEVE_LIST) {
      if (!S.achieved[a.id] && a.check(S)) {
        S.achieved[a.id] = true
        S.dirty = true
        out.push(a)
      }
    }
    if (out.length > 0) S.save()
    return out
  },

  /** [已达成, 总数] */
  progress(S: typeof State = State): [number, number] {
    let n = 0
    for (const a of ACHIEVE_LIST) if (S.achieved[a.id]) n++
    return [n, ACHIEVE_LIST.length]
  },
}
