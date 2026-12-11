// ≈ Game/Upkeep.lua：耗材经济——电费 / 油费 / 炸药。
// 每单一局：全部从本单资金（State.coins）扣；付不起就不扣、这一下白挥（集成层弹「免耗材」广告提示）；没有赊账。
// 单价跟着合同走：电费 / 油费 × upkeepScale(合同) × 本段耗材倍数；炸药每包 = Run.packPrice(合同)。自由拆用当前场地那单的价。
// 免耗材（限时道具 / 广告 free_upkeep）走 buffs.ts 的 free 道具，由调用方在付钱前查（flow.ts 的 payUpkeepRule），这里不管。
import { upkeepScale } from './config-fn'
import { Contract } from './contract'
import { Run } from './run'
import { State } from './state'

/** 结算：本单耗材明细（credit / fee / repaid 每单一局后恒为 0，留着给老界面） */
export interface UpkeepSettle {
  spent: number
  power: number
  fuel: number
  explosive: number
  credit: number
  fee: number
  repaid: number
}

export type UpkeepKind = 'power' | 'fuel' | 'explosive'

/** 中途存档里的耗材账 */
export interface UpkeepSnapshot { frac: number; power: number; fuel: number; explosive: number }

/** 这单（当前场地）的合同：Run.def 跟着场地走；Contract.def 在首页背景楼上可能还是上一单 */
function siteDef() {
  return Run.def || Contract.def
}

export const Upkeep = {
  /** 不足 1 金币的零头 */
  frac: 0.0,
  spent: { power: 0.0, fuel: 0.0, explosive: 0.0 } as Record<UpkeepKind, number>,

  /** 每包炸药的价钱（当前场地那单） */
  packPrice(): number {
    return Run.packPrice(siteDef())
  },

  /** 电费 / 油费的单价系数（当前场地那单）= 价款曲线系数 × 本段耗材倍数（RunTune.windows[段].upkeep，缺省 1） */
  scale(): number {
    const def = siteDef()
    const w = def ? Run.window(def) : null
    return upkeepScale(def) * (w && w.upkeep != null ? w.upkeep : 1.0)
  },

  /** 接新合同（或读中途存档前）：清零本单耗材账 */
  reset() {
    Upkeep.frac = 0.0
    Upkeep.spent = { power: 0.0, fuel: 0.0, explosive: 0.0 }
  },

  /** 现在能付多少（= 本单资金） */
  fund(): number {
    return Math.max(0, State.coins)
  },

  available(): number {
    return Upkeep.fund()
  },

  /**
   * 付耗材钱。amount 可带小数（零头攒够 1 金币再扣）。
   * 电费 / 油费传工具表里的原价（这里乘本单系数）；炸药传已经按本单定价算好的钱。
   * 本单资金不够付这一笔：什么都不扣，返回 false
   */
  pay(kind: UpkeepKind, amount: number): boolean {
    if (amount <= 0) return true
    if (kind !== 'explosive') amount = amount * Upkeep.scale()
    const total = Upkeep.frac + amount
    const whole = Math.floor(total)
    const cash = Upkeep.fund()
    if (whole > cash || (whole <= 0 && cash <= 0)) return false
    if (whole > 0) {
      State.coins -= whole
      State.stats.upkeep = (State.stats.upkeep || 0) + whole
      State.dirty = true
    }
    Upkeep.frac = total - whole
    Upkeep.spent[kind] = (Upkeep.spent[kind] || 0) + amount
    return true
  },

  /** 本单耗材合计（取整） */
  total(): number {
    const s = Upkeep.spent
    return Math.floor((s.power || 0) + (s.fuel || 0) + (s.explosive || 0) + 0.5)
  },

  /** 结算：本单耗材明细 */
  settle(): UpkeepSettle {
    const s = Upkeep.spent
    return {
      spent: Upkeep.total(),
      power: Math.floor((s.power || 0) + 0.5), fuel: Math.floor((s.fuel || 0) + 0.5), explosive: Math.floor((s.explosive || 0) + 0.5),
      credit: 0, fee: 0, repaid: 0,
    }
  },

  /** 存档用 */
  snapshot(): UpkeepSnapshot {
    const s = Upkeep.spent
    return { frac: Upkeep.frac, power: s.power, fuel: s.fuel, explosive: s.explosive }
  },

  restore(t: any) {
    if (!t || typeof t !== 'object') return
    const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d)
    Upkeep.frac = num(t.frac, 0.0)
    Upkeep.spent = { power: num(t.power, 0.0), fuel: num(t.fuel, 0.0), explosive: num(t.explosive, 0.0) }
  },
}
