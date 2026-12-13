// ≈ 原版 scripts/Game/TowerBuffs.lua：「工地三选一」区段增益（方案 §1.1）。纯逻辑，不 import 'cc'。
// 每次通关精英层 / Boss 层（每 5 层）后随机给 3 张选 1；当前 20 层区段内有效，换段清空；最多 4 槽（同卡升阶或替换旧槽）。
// 增益池（POOL）由 tools/export-tower.lua 导出到 game/data/tower-buffs.ts；三选一用按层号 + 换批次数播种的确定性随机（同原版公式）。
import { TOWER_BUFFS } from '../data/tower-buffs'
import { TowerSave } from './tower-save'

export interface TowerBuffPoolDef { id: string; name: string; desc: string; short: string }

const POOL: TowerBuffPoolDef[] = TOWER_BUFFS.POOL
const byId_ = new Map<string, TowerBuffPoolDef>()
for (const d of POOL) byId_.set(d.id, d)
const floor = Math.floor, min = Math.min, max = Math.max

export const TowerBuffs = {
  MAX_SLOTS: TOWER_BUFFS.MAX_SLOTS as number,
  POOL,

  def(id: string): TowerBuffPoolDef | undefined {
    return byId_.get(id)
  },

  segment(): number {
    return TowerSave.buffPicks().segment ?? 1
  },

  ensureSegment(floorNo: number): boolean {
    return TowerSave.ensureBuffSegment(floorNo)
  },

  /** 已装的增益（targetSeg 不是当前区段时返回空） */
  list(targetSeg?: number | null): { id: string; lv: number; def: TowerBuffPoolDef }[] {
    const bp = TowerSave.buffPicks()
    if (targetSeg != null && (bp.segment ?? 1) !== targetSeg) return []
    const out: { id: string; lv: number; def: TowerBuffPoolDef }[] = []
    for (const item of bp.list || []) {
      const def = byId_.get(item.id)
      if (def) out.push({ id: item.id, lv: item.lv ?? 1, def })
    }
    return out
  },

  count(targetSeg?: number | null): number {
    const bp = TowerSave.buffPicks()
    if (targetSeg != null && (bp.segment ?? 1) !== targetSeg) return 0
    return (bp.list || []).length
  },

  isFull(targetSeg?: number | null): boolean {
    return TowerBuffs.count(targetSeg) >= TowerBuffs.MAX_SLOTS
  },

  level(id: string, targetSeg?: number | null): number {
    const bp = TowerSave.buffPicks()
    if (targetSeg != null && (bp.segment ?? 1) !== targetSeg) return 0
    for (const item of bp.list || []) if (item.id === id) return item.lv ?? 1
    return 0
  },

  hasSlot(id: string): boolean {
    return TowerBuffs.level(id) > 0
  },

  /**
   * 三选一（≈ RollChoices）：种子 = (层号 × 73856093 + 换批次数 × 19349663 + 17) & 0x7fffffff，Park–Miller 16807；
   * 排除上一批的卡（excludeIds）优先抽别的，凑不够 3 张再从排除的里补。洗牌是原版的 Fisher–Yates（1 基下标，这里换算 0 基）。
   */
  rollChoices(floorNo: number, rerollCount?: number | null, excludeIds?: string[] | null): TowerBuffPoolDef[] {
    const f = max(1, Number(floorNo) || 1)
    const r = max(0, Number(rerollCount) || 0)
    // 原版 64 位整数运算后取低 31 位；Math.imul 取的是低 32 位，和 & 0x7fffffff 组合后结果相同
    let seed = (Math.imul(floor(f), 73856093) + Math.imul(floor(r), 19349663) + 17) & 0x7fffffff
    if (seed === 0) seed = 97531
    const rng = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    const excl = new Set<string>(excludeIds || [])
    const pref: TowerBuffPoolDef[] = [], rest: TowerBuffPoolDef[] = []
    for (const d of POOL) (excl.has(d.id) ? rest : pref).push(d)
    const shuffle = (arr: TowerBuffPoolDef[]) => {
      for (let i = arr.length; i >= 2; i--) {
        const j = min(i, max(1, floor(rng() * i) + 1))
        const t = arr[i - 1]; arr[i - 1] = arr[j - 1]; arr[j - 1] = t
      }
    }
    shuffle(pref)
    shuffle(rest)
    const out: TowerBuffPoolDef[] = []
    for (const d of pref) {
      out.push(d)
      if (out.length >= 3) break
    }
    for (const d of rest) {
      if (out.length >= 3) break
      out.push(d)
    }
    return out
  },

  /** 选卡（replaceSlot 1..4，满槽替换用；同原版 1 基）：返回 [ok, 新等级]，成功立刻落盘 */
  pick(id: string, replaceSlot?: number | null, targetSegment?: number | null): [boolean, number] {
    if (!byId_.has(id)) return [false, 0]
    const [ok, lv] = TowerSave.addOrUpgradeBuff(id, replaceSlot, targetSegment)
    if (ok) TowerSave.save()
    return [ok, lv]
  },

  /** 爆破专精：范围 +20%/阶 */
  radiusMul(): number {
    return 1.0 + 0.20 * TowerBuffs.level('blast_radius')
  },

  /** 破甲重击：伤害 +25%/阶 */
  damageMul(): number {
    return 1.0 + 0.25 * TowerBuffs.level('wall_dmg')
  },

  /** 承重克星：承重减伤额外 −20%/阶（减的是被扣掉的那部分，封顶 80%） */
  applyLoadBuster(rawLoadMul: number): number {
    const lv = TowerBuffs.level('load_buster')
    if (lv <= 0 || rawLoadMul >= 1.0) return rawLoadMul
    const pen = 1.0 - rawLoadMul
    const reduce = min(0.80, 0.20 * lv)
    return min(1.0, 1.0 - pen * (1.0 - reduce))
  },

  /** 赏金工头：金币 +30%/阶 */
  coinMul(): number {
    return 1.0 + 0.30 * TowerBuffs.level('coin_bonus')
  },

  /** 极速装填：出手速度 +20%/阶 */
  swingMul(): number {
    return 1.0 + 0.20 * TowerBuffs.level('fast_cd')
  },

  /** 极速装填：大招冷却 −20%/阶（最低 35%） */
  cooldownMul(): number {
    return max(0.35, 1.0 - 0.20 * TowerBuffs.level('fast_cd'))
  },

  /** 时间充裕：每层限时 +15 秒/阶 */
  timeAdd(): number {
    return 15.0 * TowerBuffs.level('extra_time')
  },

  /** 暴击狂潮：暴击率 +15%/阶 */
  critChanceAdd(): number {
    return 0.15 * TowerBuffs.level('crit_surge')
  },

  /** 暴击狂潮：暴击倍率 +0.5/阶 */
  critMulAdd(): number {
    return 0.50 * TowerBuffs.level('crit_surge')
  },

  /** 震荡余波：[半径, 伤害比例]（1.5 米起每阶 +25%；35% 起每阶 +15%） */
  aftershockInfo(): [number, number] {
    const lv = TowerBuffs.level('aftershock')
    if (lv <= 0) return [0.0, 0.0]
    return [1.5 * (1.0 + 0.25 * (lv - 1)), 0.35 + 0.15 * (lv - 1)]
  },

  summaryText(): string {
    const list = TowerBuffs.list()
    if (list.length === 0) return '本段增益：暂无（精英/Boss 后三选一）'
    const parts = list.map(item => item.lv > 1 ? `${item.def.name}×${item.lv}` : item.def.name)
    return `本段增益(${list.length}/4)：` + parts.join(' · ')
  },
}
