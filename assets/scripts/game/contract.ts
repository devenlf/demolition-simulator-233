// ≈ Game/Contract.lua：拆除合同——开工单 → 工期倒计时 → 达标 → 收工结算（星级与奖金）。
// 拆除率 = 已拆格数 / 整栋格数；清运率 = 送进粉碎机的格数 / 已拆格数。
// ★ 工期内达到拆除线；★★ 再加清运率达标；★★★ 再加剩余工期够多（特殊合同另有条件）。超时没达标：价款归零，碎渣钱照拿。
// 特殊：precision 碰坏保留建筑每格扣钱、★★★ 要零损伤；topple 要倒进区域才给 ★★★；sequence 起爆顺序错了少一星。
// 多栋地块（第三章起）：拆除率 / 清运率按片区量（Contract.measure，体积加权）；分项验收（mainTarget）主楼也要达标。
// 单栋楼的量法读墙（wall.ts 的 Wall）：只用到 progress() / total / solid / vol，集成层把真墙传进来。
import { CFG, CONTRACTS, ContractDef } from './config-fn'
import { formatTime } from './hooks'
import { State } from './state'
import type { UpkeepSettle } from './upkeep'

/** 合同读墙用到的那几样（wall.ts 的 Wall 满足这个形状即可） */
export interface ContractWall {
  progress(): number
  total: number
  solid: number
  vol?: number
}

/** 多栋地块的量法（体积，0.25 米格为 1） */
export type ContractMeasure = () => { total: number; gone: number; mainTotal: number; mainGone: number }

/** 合同状态：none 没接 | brief 看合同书 | work 开工中 | done 已结算 | free 自由拆 */
export type ContractState = 'none' | 'brief' | 'work' | 'done' | 'free'

/** 结算结果（字段照原版 ContractResult；upkeep 之后的字段由收工流程 flow.ts 补上） */
export interface ContractResult {
  met: boolean
  stars: number
  star2: boolean
  star3: boolean
  demolish: number
  clear: number
  timeLeft: number
  timeUsed: number
  timeRatio: number
  pay: number
  bonus: number
  deduct: number
  /** 本单进账（碎渣 + 开箱 / 道具现金） */
  earned: number
  /** 本单碎渣收入（只算粉碎机卖的钱） */
  debris: number
  reason: string
  special?: string
  specialOk: boolean
  protectedDamage: number
  improved: boolean
  /** 主楼拆除率 */
  main: number
  mainTarget?: number
  /** 再承包（这单以前达标过）：价款按 30%，星级奖金只发新拿到的星 */
  replay: boolean
  /** 合同原价款 */
  payFull: number
  /** 这次发了 ★★ 奖金 */
  paidB2: boolean
  /** 这次发了 ★★★ 奖金 */
  paidB3: boolean
  /** 耗材结算 */
  upkeep?: UpkeepSettle
  /** 本单净赚（碎渣 + 开箱 / 道具现金 + 价款 + 奖金 − 耗材；不扣单内买工具 / 升级） */
  net?: number
  /** 收工时本单资金还剩多少（清零） */
  runLeft?: number
  /** 本单买工具 / 升级花的钱 */
  runSpent?: number
  /** 本单净赚是不是新纪录 */
  bestNet?: boolean
}

export const Contract = {
  def: null as ContractDef | null,
  wall: null as ContractWall | null,
  measure: null as ContractMeasure | null,
  state: 'none' as ContractState,
  timeLeft: 0.0,
  delivered: 0.0,
  earned: 0,
  /** 本单粉碎机卖碎渣的钱（不含开箱 / 道具现金） */
  debris: 0,
  reached: false,
  protectedDamage: 0,
  /** undefined 还没倒 / zone 倒进区域 / miss 倒偏了 / down 原地塌 */
  toppled: undefined as 'zone' | 'miss' | 'down' | undefined,
  /** 分段起爆：顺序起错了（少一星，不判违约） */
  seqWrong: false,
  /** 分段起爆：全部按顺序达成（原版 2bf27d7 新加；合同模式不读，爬塔判层用） */
  seqDone: false,
  /** 本单是否已用过「超时救援 +2 分钟」 */
  overtimeUsed: false,
  result: null as ContractResult | null,
  runs: 0,

  /** 接单：wall = 单栋楼的主楼；measure = 多栋地块 / 训练场的量法（有它就不看 wall） */
  setup(id: string, wall: ContractWall | null, measure: ContractMeasure | null) {
    Contract.def = CONTRACTS[id]
    Contract.wall = wall
    Contract.measure = measure
    Contract.state = 'brief'
    Contract.timeLeft = Contract.def.time
    Contract.delivered = 0.0
    Contract.earned = 0
    Contract.debris = 0
    Contract.reached = false
    Contract.protectedDamage = 0
    Contract.toppled = undefined
    Contract.seqWrong = false
    Contract.seqDone = false
    Contract.overtimeUsed = false
    Contract.result = null
  },

  /** 超时救援：延长本单工期（每单限 1 次） */
  extendTime(sec?: number) {
    if (Contract.state !== 'work') return
    Contract.timeLeft = Math.max(0.0, Contract.timeLeft) + (sec ?? 120.0)
    Contract.overtimeUsed = true
  },

  begin() {
    if (Contract.state !== 'brief') return
    Contract.state = 'work'
    Contract.runs += 1
  },

  working(): boolean {
    return Contract.state === 'work'
  },

  special(): string | undefined {
    return Contract.def ? Contract.def.special : undefined
  },

  /** 拆除率 0..1 */
  demolish(): number {
    if (Contract.measure) {
      const m = Contract.measure()
      return m.total > 0 ? Math.min(1.0, m.gone / m.total) : 0
    }
    if (!Contract.wall) return 0
    return Contract.wall.progress()
  },

  /** 主楼拆除率（分项验收）；单栋合同就是整栋 */
  mainDemolish(): number {
    if (Contract.measure) {
      const m = Contract.measure()
      return m.mainTotal > 0 ? Math.min(1.0, m.mainGone / m.mainTotal) : Contract.demolish()
    }
    return Contract.demolish()
  },

  /** 达标：全单拆除率到线，有分项验收的主楼也到线 */
  met(): boolean {
    const def = Contract.def
    if (!def) return false
    if (Contract.demolish() < def.target) return false
    if (def.mainTarget && Contract.mainDemolish() < def.mainTarget) return false
    return true
  },

  /** 已拆格数（体积：0.25 米格为 1） */
  destroyed(): number {
    if (Contract.measure) return Contract.measure().gone
    const w = Contract.wall
    if (!w) return 0
    return (w.total - w.solid) * (w.vol ?? 1)
  },

  /** 清运率 0..1 */
  clearRate(): number {
    const d = Contract.destroyed()
    if (d <= 0) return 0
    return Math.min(1.0, Contract.delivered / d)
  },

  onDelivered(cells: number) {
    if (Contract.state === 'work') Contract.delivered += cells
  },

  onEarned(coins: number) {
    if (Contract.state === 'work') Contract.earned += coins
  },

  /** 粉碎机卖碎渣的钱（另外也要调 onEarned） */
  onDebris(coins: number) {
    if (Contract.state === 'work') Contract.debris += coins
  },

  /** 保留建筑被碰坏的格数 */
  onProtectedDamage(n: number) {
    if (Contract.state === 'work') Contract.protectedDamage += n
  },

  onToppled(how: 'zone' | 'miss' | 'down') {
    if (Contract.state === 'work' && Contract.toppled === undefined) Contract.toppled = how
  },

  /** 当前特殊条件是否满足（用于 ★★★ 和界面） */
  specialOk(): boolean {
    const sp = Contract.special()
    if (sp === 'precision') return Contract.protectedDamage === 0
    if (sp === 'topple') return Contract.toppled === 'zone' && Contract.protectedDamage === 0
    if (sp === 'sequence') return !Contract.seqWrong && Contract.protectedDamage === 0
    return true
  },

  /** 每帧推进；返回事件 reached / timeout / undefined */
  tick(dt: number): 'reached' | 'timeout' | undefined {
    if (Contract.state !== 'work' || !Contract.def) return undefined
    Contract.timeLeft = Math.max(0.0, Contract.timeLeft - dt)
    if (!Contract.reached && Contract.met()) {
      Contract.reached = true
      return 'reached'
    }
    if (Contract.timeLeft <= 0) return 'timeout'
    return undefined
  },

  /** 结算（reason = settle 收工 / timeout 超时） */
  settle(reason: string): ContractResult {
    const def = Contract.def || CONTRACTS.oldhouse
    const demolish = Contract.demolish()
    const clear = Contract.clearRate()
    const ratio = Contract.timeLeft / def.time
    const met = Contract.met()
    const specialOk = Contract.specialOk()
    const star2 = met && clear >= def.clearTarget
    const star3 = met && ratio >= def.timeStar && specialOk
    const stars = met ? 1 + (star2 ? 1 : 0) + (star3 ? 1 : 0) : 0
    // 再承包（方案 1.2）：以前达标过的单，价款 × 30%，星级奖金只发以前没发过的
    const rec = State.contracts[def.id]
    const replay = rec !== undefined && (rec.stars || 0) > 0
    const [had2, had3] = State.bonusPaid(def.id)
    let pay = 0
    if (met) pay = replay ? Math.floor(def.pay * CFG.Econ.replayPay + 0.5) : def.pay
    const pay2 = star2 && !(replay && had2)
    const pay3 = star3 && !(replay && had3)
    let deduct = 0
    if (def.penalty && Contract.protectedDamage > 0) deduct = Math.min(pay, Contract.protectedDamage * def.penalty)
    const r: ContractResult = {
      met, stars, star2, star3,
      demolish, clear, timeLeft: Contract.timeLeft,
      timeUsed: def.time - Contract.timeLeft, timeRatio: ratio,
      pay: pay - deduct, deduct,
      bonus: (pay2 ? def.bonus2 : 0) + (pay3 ? def.bonus3 : 0),
      replay, payFull: def.pay, paidB2: pay2, paidB3: pay3,
      earned: Contract.earned, debris: Contract.debris,
      reason, special: def.special, specialOk,
      protectedDamage: Contract.protectedDamage, improved: false,
      main: Contract.mainDemolish(), mainTarget: def.mainTarget,
    }
    Contract.result = r
    Contract.state = 'done'
    return r
  },

  free() {
    Contract.state = 'free'
  },

  /** 放弃当前合同（不结算、不给钱） */
  abandon() {
    Contract.state = 'none'
  },

  formatTime,
}
