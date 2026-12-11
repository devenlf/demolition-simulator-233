// ≈ Game/Run.lua：每单一局（docs/方案-每单一局.md）——本单资金、本单工具和等级、本单通用升级；物价按本单规模算。
// 数值全部来自 game/data/runtune.ts（原版 Data/RunTune.lua 导出）。
//
// 本单状态放在 State 原来的字段上（接口名照旧）：
//   State.coins 本单资金 · State.owned / toolLv 本单拥有的工具和等级 · State.up 本单通用升级 · State.bag 渣土袋 · State.tool / recentTools 手里的工具
// 这些不进常规存档（State.toSave），只进中途存档（Run.snapshot / restore）。
//
// 一局的流程：
//   接单（合同书）  Run.reset(def)  只有本段入门工具，资金 0；合同书上能看视频领「开工补给」（Run.supplyAd）
//   盖章开工        Run.begin()     资金 = 开工备用金（+ 开工补给），每日首单补给由 ads.ts 在开工时另加
//   单内            卖渣进资金；买本段工具、升等级、买通用升级、付耗材都从资金扣
//   收工 / 放弃     Run.end()       资金清零；工具、等级、升级留给自由拆，离开场地时 Run.reset 清掉
//
// 段号（windowIndex）照原版是 1 起的「第几段」（1–7），不是数组下标。
import { RUN_TUNE } from './data/runtune'
import { CFG, ContractDef, RunWindow, UPGRADES, incomeMul, incomeRaw, toolDef } from './config-fn'
import { State } from './state'

const Tune: any = RUN_TUNE
const WINDOWS: RunWindow[] = Tune.windows

/** 合同序号（没有合同按第 1 单） */
function noOf(def: ContractDef | null | undefined): number {
  if (!def) return 1
  return def.no ?? 1 // Lua 的 or：训练场 no = 0 照样是 0
}

/** Lua 的 tonumber：数字原样，数字字符串转数字，其他 undefined */
export function tonumber(v: unknown): number | undefined {
  if (typeof v === 'number') return isFinite(v) ? v : undefined
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return isFinite(n) ? n : undefined
  }
  return undefined
}

/** 中途存档里的本单经济（Run.snapshot 的格式） */
export interface RunSnapshot {
  contract?: string
  coins: number
  owned: string[]
  toolLv: Record<string, number>
  up: Record<string, number>
  tool: string
  bag: { count: number; value: number; cells: number; byMat: Record<string, number> }
  supplyAd: boolean
  supplyDaily: boolean
  budget: number
  spent: number
}

export const Run = {
  Tune,
  /** 当前场地 / 这一局的合同（算物价、本段窗口） */
  def: null as ContractDef | null,
  /** 盖章开工到收工之间 */
  active: false,
  /** 这一局看视频领了开工补给（合同书上领，开工时到账） */
  supplyAd: false,
  /** 这一局用了「今日首单免费开工补给」 */
  supplyDaily: false,
  /** 开工时到手的钱（备用金 + 补给） */
  budget: 0,
  /** 这一局买工具 / 升级花的钱 */
  spent: 0,

  // ------------------------------------------------------------------ 窗口
  /** 第 no 单在第几段（1–7） */
  windowIndexOf(no: number): number {
    for (let i = 0; i < WINDOWS.length; i++) {
      const w = WINDOWS[i]
      if (no >= w.from && no <= w.to) return i + 1
    }
    if (no < WINDOWS[0].from) return 1
    return WINDOWS.length
  },

  /** def 缺省 = Run.def */
  windowIndex(def?: ContractDef | null): number {
    return Run.windowIndexOf(noOf(def || Run.def))
  },

  window(def?: ContractDef | null): RunWindow {
    const d = def || Run.def
    if (d && d.window) return d.window // 新手训练场自带一套工具窗口（Config.Contracts.training）
    return WINDOWS[Run.windowIndex(def) - 1] || WINDOWS[0]
  },

  /** 本段入门工具 */
  entry(def?: ContractDef | null): string {
    return Run.window(def).entry
  },

  /** 这单有爆破许可（定向爆破 / 分段起爆）：工具栏多一格炸药 */
  hasDynamite(def?: ContractDef | null): boolean {
    const d = def || Run.def
    return d != null && (d.special === 'blast' || d.special === 'sequence')
  },

  /** 这单能看到的工具（入门 → 顶配，然后吸渣机，爆破单最后加炸药）；不含金色箱试用 */
  toolIds(def?: ContractDef | null): string[] {
    const d = def || Run.def
    const w = Run.window(d)
    const out: string[] = []
    for (const t of w.tools) out.push(t[0])
    if (w.vac) out.push(w.vac[0])
    if (Run.hasDynamite(d)) out.push('dynamite')
    return out
  },

  /** 物价比例（不在本段窗口返回 undefined；炸药不是商品，返回 undefined） */
  ratio(id: string, def?: ContractDef | null): number | undefined {
    const w = Run.window(def)
    for (const t of w.tools) if (t[0] === id) return t[1]
    if (w.vac && w.vac[0] === id) return w.vac[1]
    return undefined
  },

  /** 在本段窗口里（含吸渣机；炸药只在爆破单算） */
  inWindow(id: string, def?: ContractDef | null): boolean {
    if (id === 'dynamite') return Run.hasDynamite(def)
    return Run.ratio(id, def) !== undefined
  },

  /** 第 i 段（1 起）能看到的工具（入门 → 顶配，再加吸渣机；不含炸药） */
  windowTools(i: number): string[] {
    const w = WINDOWS[i - 1]
    const out: string[] = []
    if (!w) return out
    for (const t of w.tools) out.push(t[0])
    if (w.vac) out.push(w.vac[0])
    return out
  },

  windowCount(): number {
    return WINDOWS.length
  },

  /** 本段主力：合同的「必需设备」在本段窗口里就是它；否则取物价比例最接近 15% 的那件（不算入门和吸渣机） */
  mainTool(def?: ContractDef | null): string | undefined {
    const d = def || Run.def
    const w = Run.window(d)
    if (d && d.reqTool) {
      for (const t of w.tools) if (t[0] === d.reqTool) return d.reqTool
    }
    let best: string | undefined
    let bestD = Infinity
    for (const t of w.tools) {
      if (t[0] !== w.entry) {
        const dd = Math.abs(t[1] - 0.15)
        if (dd < bestD) { best = t[0]; bestD = dd }
      }
    }
    return best
  },

  /** 金色箱候选：本段之后 1–2 段才出现的工具（含神装，不含炸药、本段已有的）；最后一段没有后续时退到本段的神装 */
  goldPool(def?: ContractDef | null): string[] {
    const i = Run.windowIndex(def)
    const inWin: Record<string, boolean> = {}
    for (const id of Run.windowTools(i)) inWin[id] = true
    const out: string[] = []
    const seen: Record<string, boolean> = {}
    for (let j = i + 1; j <= Math.min(WINDOWS.length, i + 2); j++) {
      for (const id of Run.windowTools(j)) {
        if (!inWin[id] && !seen[id]) { seen[id] = true; out.push(id) }
      }
    }
    if (out.length === 0) {
      for (const id of Run.windowTools(i)) {
        const td = toolDef(id)
        if (td && (td.grade || 1) >= 4) out.push(id)
      }
    }
    return out
  },

  // ------------------------------------------------------------------ 物价
  /** 本单物价基数 = 这单全清碎渣能卖的钱（碎渣原价 × 收入系数；没量过原价的楼按 价款 × K） */
  priceBase(def?: ContractDef | null): number {
    const d = def || Run.def
    if (!d) return 0
    if (d.priceBase) return d.priceBase // 新手训练场：物价基数写死，价格是整数好记
    const raw = incomeRaw(d.id)
    if (raw && raw > 0) return raw * incomeMul(d)
    const k = CFG.Econ.incomeK[(d.chapter || 1) - 1] ?? 1.0
    return (d.pay || 0) * k
  },

  /** 比例 × 物价基数，四舍五入，至少 1（比例 ≤ 0 = 0） */
  priceOf(ratio: number, def?: ContractDef | null): number {
    if (ratio <= 0) return 0
    return Math.max(1, Math.floor(Run.priceBase(def) * ratio + 0.5))
  },

  /** 工具价格：入门 0；不在本段窗口返回 undefined */
  toolPrice(id: string, def?: ContractDef | null): number | undefined {
    const r = Run.ratio(id, def)
    if (r === undefined) return undefined
    return Run.priceOf(r, def)
  },

  /** 从 lv 升到 lv+1 的价格（满级 / lv < 1 返回 undefined）：levelBaseRatio × 物价基数 × levelGrowth^(lv − 1) */
  levelCost(lv: number, def?: ContractDef | null): number | undefined {
    if (lv < 1 || lv >= Tune.levelMax) return undefined
    return Run.priceOf(Tune.levelBaseRatio * Math.pow(Tune.levelGrowth, lv - 1), def)
  },

  /** 通用升级从 lv 升到 lv+1 的价格：upgradeBaseRatio[id] × 物价基数 × upgradeGrowth^lv */
  upgradeCost(id: string, lv: number, def?: ContractDef | null): number {
    const r = Tune.upgradeBaseRatio[id] ?? 0.02
    return Run.priceOf(r * Math.pow(Tune.upgradeGrowth, lv), def)
  },

  /** 开工备用金 */
  startBudget(def?: ContractDef | null): number {
    return Run.priceOf(Tune.startBudgetRatio, def)
  },

  /** 开工补给（看视频 / 每日首单各一笔） */
  supplyAmount(def?: ContractDef | null): number {
    return Run.priceOf(Tune.supplyRatio, def)
  },

  /** 炸药每包 */
  packPrice(def?: ContractDef | null): number {
    return Run.priceOf(Tune.dynamitePackRatio, def)
  },

  /** 工期倍数（推演定的，缺省 1） */
  timeMul(no: number): number {
    return Tune.timeMul[no] ?? 1.0
  },

  /** 每级伤害加成 */
  levelDmgPer(): number {
    return Tune.levelDmgPer
  },

  levelMax(): number {
    return Tune.levelMax
  },

  // ------------------------------------------------------------------ 一局的生命周期
  /** 清空本单状态：只剩本段入门工具 Lv1，资金 0，通用升级 0，渣土袋空（接单、换单、回首页背景、重开本单） */
  reset(def: ContractDef | null | undefined) {
    Run.def = def || null
    Run.active = false
    Run.supplyAd = false
    Run.supplyDaily = false
    Run.budget = 0
    Run.spent = 0
    const entry = Run.entry(def)
    State.coins = 0
    State.owned = { [entry]: true }
    State.toolLv = { [entry]: 1 }
    State.up = { strength: 0, bag: 0, magnet: 0, grinder: 0, boots: 0, helmet: 0 }
    State.bag = { count: 0, value: 0.0, cells: 0.0, byMat: {} }
    State.tool = entry
    State.recentTools = [entry]
    State.trialTool = null // 试用武器跟着这一局走（集成层的 reclaimTrial 先记埋点再收回）
  },

  /** 盖章开工：资金 = 开工备用金（+ 合同书上看视频领的开工补给） */
  begin() {
    Run.active = true
    let budget = Run.startBudget(Run.def)
    if (Run.supplyAd) budget += Run.supplyAmount(Run.def)
    Run.budget = budget
    State.coins = budget
  },

  /** 每日首单补给：开工时另加一笔（ads.ts 判断今天用没用过）；返回加了多少 */
  grantDaily(): number {
    if (Run.supplyDaily) return 0
    const n = Run.supplyAmount(Run.def)
    Run.supplyDaily = true
    Run.budget += n
    State.coins += n
    return n
  },

  /** 合同书上看完「开工补给」视频：开工时多带一笔（已经开工了就直接到账） */
  grantSupplyAd(): number {
    if (Run.supplyAd) return 0
    Run.supplyAd = true
    const n = Run.supplyAmount(Run.def)
    if (Run.active) {
      Run.budget += n
      State.coins += n
    }
    return n
  },

  /** 收工 / 放弃：资金清零（工具、等级、升级留给自由拆，离开场地时 Run.reset 清掉） */
  end() {
    Run.active = false
    State.coins = 0
  },

  /** 记一笔买东西花的钱（工具 / 等级 / 通用升级） */
  noteSpend(n: number) {
    Run.spent += n
  },

  // ------------------------------------------------------------------ 中途存档
  snapshot(): RunSnapshot {
    const owned: string[] = []
    for (const id of Object.keys(State.owned)) if (State.owned[id]) owned.push(id)
    owned.sort()
    const lv: Record<string, number> = {}
    for (const id of Object.keys(State.toolLv)) lv[id] = State.toolLv[id]
    const up: Record<string, number> = {}
    for (const k of Object.keys(State.up)) up[k] = State.up[k]
    const b = State.bag
    return {
      contract: Run.def ? Run.def.id : undefined,
      coins: State.coins, owned, toolLv: lv, up, tool: State.tool,
      bag: { count: b.count, value: b.value, cells: b.cells, byMat: { ...b.byMat } },
      supplyAd: Run.supplyAd, supplyDaily: Run.supplyDaily, budget: Run.budget, spent: Run.spent,
    }
  },

  /** 读中途存档：本单资金、工具、等级、通用升级、渣土袋、补给领没领原样复原（def 先由 Run.reset 设好） */
  restore(t: any) {
    if (!t || typeof t !== 'object') return
    Run.active = true
    State.coins = Math.max(0, Math.floor(tonumber(t.coins) ?? 0))
    if (Array.isArray(t.owned)) {
      for (const id of t.owned) {
        if (typeof id === 'string' && toolDef(id)) State.owned[id] = true
      }
    }
    if (t.toolLv && typeof t.toolLv === 'object') {
      for (const id of Object.keys(t.toolLv)) {
        if (toolDef(id) && State.owned[id]) {
          State.toolLv[id] = Math.max(1, Math.min(Tune.levelMax, Math.floor(tonumber(t.toolLv[id]) ?? 1)))
        }
      }
    }
    if (t.up && typeof t.up === 'object') {
      for (const u of UPGRADES) {
        State.up[u.id] = Math.max(0, Math.min(u.max, Math.floor(tonumber(t.up[u.id]) ?? 0)))
      }
    }
    if (t.bag && typeof t.bag === 'object') {
      State.bag.count = Math.max(0, Math.floor(tonumber(t.bag.count) ?? 0))
      State.bag.value = tonumber(t.bag.value) ?? 0
      State.bag.cells = tonumber(t.bag.cells) ?? State.bag.count
      State.bag.byMat = t.bag.byMat && typeof t.bag.byMat === 'object' && !Array.isArray(t.bag.byMat) ? { ...t.bag.byMat } : {}
    }
    if (typeof t.tool === 'string' && State.owned[t.tool]) State.tool = t.tool
    Run.supplyAd = t.supplyAd === true
    Run.supplyDaily = t.supplyDaily === true
    Run.budget = Math.floor(tonumber(t.budget) ?? 0)
    Run.spent = Math.floor(tonumber(t.spent) ?? 0)
  },
}
