// ≈ Game/State.lua：玩家进度 + 本单状态。
// 每单一局（docs/方案-每单一局.md）：
//   跨合同只存：星级 / 合同记录、成就、统计、新手训练完成、广告每日次数、每日首单补给、金色箱保底、操作设置。
//   coins / owned / toolLv / up / bag / tool 是「本单」状态（接口名照旧），由 run.ts 在接单、开工、收工时初始化 / 清零，
//   不进常规存档，只进中途存档（Run.snapshot）。
// 233 版改动：
//   · 存档不再自己写文件：toSave() 给出可 JSON 化的对象，load(obj) 读回；真正写本机存储由平台层做（setSaveSink 注入）。
//   · 存档键名换成 233 版自己的（SAVE_KEY），不读 TapTap 版的 chailou_v2_save.json。
//   · 没有云排行榜：原版的 rankPending（待传排行榜）不存了；本机成绩和称号在 records.ts（另一个键）。
import { CFG, ContractDef, ToolDef, UpgradeDef, CONTRACTS, CONTRACT_ORDER, TOOLS, UPGRADES, sortByPower, toolDef, upgradeDef } from './config-fn'
import { Run, tonumber } from './run'

/** 233 版存档键（平台层用它写本机存储） */
export const SAVE_KEY = 'chailou233.v1.save'
/** 存档格式版本（233 版从 1 起） */
export const SAVE_VERSION = 1

export interface BagState { count: number; value: number; cells: number; byMat: Record<string, number> }

/** 一单的记录。best：达标那几次里最快用时（秒）；net：达标那几次里本单净赚最多 */
export interface ContractRecord { stars: number; best: number; runs: number; net?: number; b2?: boolean; b3?: boolean }

/** 累计统计（原版 newStats 的字段；开箱 crates、街边道具 props 等运行中按需加） */
export interface Stats {
  cells: number; earned: number; walls: number; bestCombo: number; bigCollapse: number; safes: number; blasts: number
  contracts: number; bestHit: number; perfectClear: number; toppleZone: number; cleanPrecision: number; stuns: number
  upkeep: number; netSum: number
  [k: string]: number
}

/** 手机按键布局里的一个按键 */
export interface PadSlot { ax?: unknown; ay?: unknown; x?: number; y?: number; size: number; alpha: number }

/** 常规存档的格式（toSave / load） */
export interface SaveData {
  v: number
  stats: Stats
  contracts: Record<string, ContractRecord>
  achieved: Record<string, boolean>
  tutorialDone: boolean
  /** 第一次进首页问过「要不要开始新手教程」（原版 12-11 新加；只在 true 时写，同原版 `State.tutorialAsked or nil`） */
  tutorialAsked?: boolean
  /** 一共进过几次新手训练场（原版 2bf27d7 埋点 run_no；0 不写） */
  trainingRuns?: number
  /** 正在练的那一轮（第几站、用时…）：训练场不存中途存档，杀进程后下次启动靠它补报（Training.reportStale） */
  trainingLive?: Record<string, unknown>
  unlockAll?: boolean
  pad: { layout: Record<string, PadSlot>; sens: number; floating: boolean }
  ads: { day: number; counts: Record<string, number> }
  daily: { day: number; used: boolean }
  crates: { miss: number }
}

export function newStats(): Stats {
  return {
    cells: 0, earned: 0, walls: 0, bestCombo: 0, bigCollapse: 0, safes: 0, blasts: 0,
    contracts: 0, bestHit: 0, perfectClear: 0, toppleZone: 0, cleanPrecision: 0, stuns: 0, upkeep: 0, netSum: 0,
  }
}

/**
 * 爬塔（≈ 原版 State.towerProvider = V2.Tower，main.lua 第 4316 行）：进塔后工具加成 / 伤害 / 移速 / 出手冷却 / 大招加成改读 Tower，
 * 合同工具表里找不到的工具再找破城巨锤和超级武器注册表（≈ State.ToolDef 的爬塔那一半）。集成层（main/tower-glue.ts）注入，
 * 避免 state ↔ tower 循环引用；没注入 / 不在塔里时一切照旧。
 */
export interface TowerProvider {
  active(): boolean
  toolBoost(tool: ToolDef): [number, number, number]
  damageMul(): number
  speedMul(): number
  toolCdMul?(id: string): number
  ultBoost?(tool: ToolDef): [number, number]
  /** towerOn = false 时只「偷看」已加载的武器模块（≈ TowerWeapons.Def(id, not towerOn)） */
  toolDef?(id: string, towerOn: boolean): ToolDef | undefined
}

type SaveSink = (key: string, data: SaveData) => boolean | void
let saveSink_: SaveSink | null = null

/** 平台层注入：State.save() 时把存档对象交给它写本机存储（返回 false 表示没写成，dirty 不清） */
export function setSaveSink(fn: SaveSink | null) {
  saveSink_ = fn
}

export const State = {
  // ------------------------------------------------------------------ 本单状态（Run 管，不进常规存档）
  /** 本单资金 */
  coins: 0,
  /** 本单拥有的工具 */
  owned: { hammer: true } as Record<string, boolean>,
  tool: 'hammer',
  /** 最近使用的工具（换回 / 收回试用时用） */
  recentTools: ['hammer'] as string[],
  /** 本单通用升级 */
  up: { strength: 0, bag: 0, magnet: 0, grinder: 0, boots: 0, helmet: 0 } as Record<string, number>,
  /** 本单工具等级 1–levelMax（没记的按 1 级） */
  toolLv: {} as Record<string, number>,
  /** 本单试用中的武器（金色箱；结算、放弃、换单时收回） */
  trialTool: null as string | null,
  bag: { count: 0, value: 0.0, cells: 0.0, byMat: {} } as BagState,
  // ------------------------------------------------------------------ 跨合同（常规存档）
  stats: newStats(),
  contracts: {} as Record<string, ContractRecord>,
  achieved: {} as Record<string, boolean>,
  tutorialDone: false,
  /** 第一次进首页问过「要不要开始新手教程」没有（≈ 原版 State.lua 第 40 行：答过就不再问；重置进度后再问） */
  tutorialAsked: false,
  /** 一共进过几次新手训练场（埋点 run_no）≈ State.trainingRuns */
  trainingRuns: 0,
  /** 正在练的那一轮（杀进程后下次启动补报 quit_app）≈ State.trainingLive */
  trainingLive: null as Record<string, unknown> | null,
  /** 测试用：所有合同直接解锁（不改星级记录） */
  unlockAll: false,
  /** 操作设置（重置进度不清掉）：手机按键布局、视角灵敏度、摇杆浮动/固定 */
  pad: { layout: {} as Record<string, PadSlot>, sens: 1.0, floating: true },
  /** 激励视频每日次数（北京时间零点重置） */
  ads: { day: 0, counts: {} as Record<string, number> },
  /** 现有广告点位（ads.ts 加载时填；读档只留这些点位的次数） */
  adKeys: null as Record<string, boolean> | null,
  /** 今日首单免费开工补给：今天用没用过（北京时间零点重置） */
  daily: { day: 0, used: false },
  /** 楼内开箱：金色军火箱连续没出现的单数（保底计数） */
  crates: { miss: 0 },
  dirty: false,
  saveTimer: 0.0,
  /** 爬塔（见 TowerProvider）；null = 没接 */
  towerProvider: null as TowerProvider | null,
  /** 掷骰：返回 [lo, hi] 里的整数（≈ math.random(lo, hi)；测试换成固定序列） */
  randInt: (lo: number, hi: number): number => lo + Math.floor(Math.random() * (hi - lo + 1)),

  bagCap(): number {
    return CFG.Player.baseBag + CFG.Player.bagPerLevel * State.up.bag
  },

  magnetR(): number {
    return CFG.Player.baseMagnet + CFG.Player.magnetPerLevel * State.up.magnet
  },

  /** 工具等级带来的加成：[伤害倍率, 半径倍率, 射程加长（米）]。试用武器按 1 级算 */
  toolBoost(tool: ToolDef): [number, number, number] {
    const tp = State.towerProvider
    if (tp && tp.active()) return tp.toolBoost(tool)
    const lv = State.toolLevelEff(tool.id)
    return [1 + Run.levelDmgPer() * (lv - 1), 1, 0]
  },

  /** 吸渣器的等级加成：[吸附数量倍率, 射程倍率] */
  vacBoost(tool: ToolDef): [number, number] {
    const lv = State.toolLevelEff(tool.id)
    const L = CFG.ToolLevel
    return [1 + L.pullPer * (lv - 1), 1 + L.rangePer * (lv - 1)]
  },

  /** 大招独立加成（爬塔读 Tower.UltBoost，不叠普攻；合同模式同 toolBoost）≈ State.UltBoost */
  ultBoost(tool: ToolDef): [number, number] {
    const tp = State.towerProvider
    if (tp && tp.active() && tp.ultBoost) return tp.ultBoost(tool)
    const b = State.toolBoost(tool)
    return [b[0], b[1]]
  },

  /** 单武器出手冷却倍率（爬塔 Tower.ToolCdMul；合同模式 1）≈ State.ToolCdMul */
  toolCdMul(id: string): number {
    const tp = State.towerProvider
    if (tp && tp.active() && tp.toolCdMul) return tp.toolCdMul(id)
    return 1.0
  },

  damageMul(): number {
    const tp = State.towerProvider
    if (tp && tp.active()) return tp.damageMul()
    return 1.0 + 0.15 * (State.up.strength || 0)
  },

  speedMul(): number {
    const tp = State.towerProvider
    if (tp && tp.active()) return tp.speedMul()
    return 1.0 + 0.08 * (State.up.boots || 0)
  },

  /** 眩晕时间倍率 */
  stunMul(): number {
    return Math.max(0.25, 1.0 - 0.25 * (State.up.helmet || 0))
  },

  /** 已通关合同数（新手期免广告保护用，ads.ts 的 NEWBIE_CONTRACTS） */
  completedCount(): number {
    let n = 0
    for (const id of Object.keys(State.contracts)) if ((State.contracts[id].stars || 0) > 0) n++
    return n
  },

  totalStars(): number {
    let n = 0
    for (const id of Object.keys(State.contracts)) n += State.contracts[id].stars || 0
    return n
  },

  /** [资质名, 当前门槛, 下一档门槛（没有 = undefined）] */
  rank(): [string, number, number | undefined] {
    const ranks: { stars: number; name: string }[] = CFG.Ranks
    const stars = State.totalStars()
    let name = ranks[0].name, at = 0, nextAt: number | undefined
    for (let i = 0; i < ranks.length; i++) {
      const r = ranks[i]
      if (stars >= r.stars) {
        name = r.name
        at = r.stars
        nextAt = ranks[i + 1] ? ranks[i + 1].stars : undefined
      }
    }
    return [name, at, nextAt]
  },

  /** 本单能不能买这件工具：在本段窗口里就能买（不再看星数、前置工具）；返回 [ok, reason] */
  toolUnlocked(id: string): [boolean, string | undefined] {
    const def = State.toolDef(id)
    if (!def) return [false, '未知工具']
    if (State.owned[id] || def.blastOnly) return [true, undefined]
    if (Run.inWindow(id)) return [true, undefined]
    return [false, '本段用不上']
  },

  // ------------------------------------------------------------------ 分档 / 等级 / 试用
  /** 档位：1 手工 / 2 电动 / 3 机械 / 4 神装 */
  toolTier(id: string): number {
    const def = State.toolDef(id)
    return def ? def.grade || 1 : 1
  },

  /** 本单能看到：在本段窗口里，或本单试用中（炸药不是工具棚商品） */
  toolVisible(id: string): boolean {
    const def = State.toolDef(id)
    if (!def || def.blastOnly) return false
    return Run.inWindow(id) || State.trialTool === id
  },

  /** 本单工具等级：0 = 没有；拥有的 1–levelMax（入门工具也能升） */
  toolLevel(id: string): number {
    if (!State.owned[id]) return 0
    return Math.max(1, Math.min(Run.levelMax(), State.toolLv[id] || 1))
  },

  /** 算伤害用的等级：拥有的按等级，试用的按 1 级 */
  toolLevelEff(id: string): number {
    return Math.max(1, State.toolLevel(id))
  },

  /** 下一级价格（物价按本单规模）；满级 / 没拥有返回 undefined */
  toolLevelCost(id: string): number | undefined {
    const def = State.toolDef(id)
    if (!def || def.blastOnly) return undefined
    const lv = State.toolLevel(id)
    if (lv <= 0) return undefined
    return Run.levelCost(lv)
  },

  /** 工具升一级（从本单资金扣）：[ok, reason] */
  buyToolLevel(id: string): [boolean, string | undefined] {
    const def = State.toolDef(id)
    if (!def) return [false, '未知工具']
    if (!State.owned[id]) return [false, '还没买这件']
    const lv = State.toolLevel(id)
    if (lv >= Run.levelMax()) return [false, '已满级']
    const cost = State.toolLevelCost(id) || 0
    if (State.coins < cost) return [false, `钱不够，差${cost - State.coins}`]
    if (!State.spend(cost)) return [false, '钱不够']
    Run.noteSpend(cost)
    State.toolLv[id] = lv + 1
    return [true, undefined]
  },

  /** 通用升级下一级的价格（满级返回 undefined） */
  upgradeNextCost(id: string): number | undefined {
    const def = State.upgradeDef(id)
    if (!def) return undefined
    const lv = State.up[id] || 0
    if (lv >= def.max) return undefined
    return Run.upgradeCost(id, lv)
  },

  /** 能不能免费升一级（广告 free_upgrade）：kind = weapon（本单拥有的工具，没满级）| upgrade（通用升级，没满级） */
  canFreeLevel(kind: string, id: string): boolean {
    if (kind === 'weapon') return State.toolLevelCost(id) !== undefined
    if (kind === 'upgrade') {
      const def = State.upgradeDef(id)
      return def !== undefined && (State.up[id] || 0) < def.max
    }
    return false
  },

  /** 免费升一级（不扣钱），返回升到的等级；不能升返回 undefined */
  grantFreeLevel(kind: string, id: string): number | undefined {
    if (!State.canFreeLevel(kind, id)) return undefined
    let lv: number
    if (kind === 'weapon') {
      lv = State.toolLevel(id) + 1
      State.toolLv[id] = lv
    } else {
      lv = (State.up[id] || 0) + 1
      State.up[id] = lv
    }
    return lv
  },

  /** 买不了时给界面的一句话；本段能买 / 已拥有返回 undefined */
  toolUnlockText(id: string): string | undefined {
    const def = State.toolDef(id)
    if (!def || State.owned[id] || def.blastOnly) return undefined
    const [ok, reason] = State.toolUnlocked(id)
    if (ok) return undefined
    return reason
  },

  /** 本单试用中？ */
  isTrialTool(id: string | null | undefined): boolean {
    return id != null && State.trialTool === id
  },

  /** 设置 / 收回本单试用武器（null = 收回）；本单已经买了就不用试用 */
  setTrialTool(id: string | null) {
    if (id != null) {
      if (!State.toolDef(id)) return
      if (State.owned[id]) id = null
    }
    State.trialTool = id
  },

  /** 局内能不能拿：本单拥有，或本单试用中 */
  hasTool(id: string | null | undefined): boolean {
    if (id == null) return false
    return State.owned[id] === true || State.trialTool === id
  },

  /** 本段还没买的工具里最便宜的一件（工具棚默认选中它）；都买了返回 undefined */
  nextLockedTool(): ToolDef | undefined {
    let best: ToolDef | undefined
    let bestPrice = Infinity
    for (const id of Run.toolIds()) {
      if (id !== 'dynamite' && !State.owned[id]) {
        const p = Run.toolPrice(id) ?? Infinity
        if (p < bestPrice) { best = State.toolDef(id); bestPrice = p }
      }
    }
    return best
  },

  /** 记录最近装备的工具 */
  touchTool(id: string) {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.trialTool === id) return
    const list = State.recentTools
    for (let i = list.length - 1; i >= 0; i--) if (list[i] === id) list.splice(i, 1)
    list.unshift(id)
    while (list.length > 8) list.pop()
  },

  /** 合同能不能接：只看总星数（必需设备不再要求开工前拥有）：[ok, reason] */
  contractUnlocked(id: string): [boolean, string | undefined] {
    const def = CONTRACTS[id]
    if (!def) return [false, '未知合同']
    if (State.unlockAll) return [true, undefined]
    const rec = State.contracts[id]
    if (rec && (rec.stars || 0) > 0) return [true, undefined] // 做过的单一直能接
    const total = State.totalStars()
    if (total < (def.unlock || 0)) return [false, `总星到${def.unlock}才能接`]
    return [true, undefined]
  },

  /** 记录一次结算；返回是否刷新了星级 */
  recordContract(id: string, stars: number, timeUsed: number, paidB2?: boolean, paidB3?: boolean): boolean {
    let c = State.contracts[id]
    if (!c) {
      c = { stars: 0, best: 0, runs: 0 }
      State.contracts[id] = c
    }
    c.runs = (c.runs || 0) + 1
    const improved = stars > (c.stars || 0)
    if (improved) c.stars = stars
    if (paidB2) c.b2 = true
    if (paidB3) c.b3 = true
    if (stars > 0 && (c.best == null || c.best <= 0 || timeUsed < c.best)) c.best = timeUsed
    State.dirty = true
    return improved
  },

  /** 这单的 ★★ / ★★★ 奖金发过没有（没记的按星数推）：[paid2, paid3] */
  bonusPaid(id: string): [boolean, boolean] {
    const c = State.contracts[id]
    if (!c) return [false, false]
    const s = c.stars || 0
    const p2 = c.b2 === true || (c.b2 == null && s >= 2)
    const p3 = c.b3 === true || (c.b3 == null && s >= 3)
    return [p2, p3]
  },

  /** 达标的单记本单净赚最多的一次；返回是不是新纪录 */
  recordNet(id: string, met: boolean, net: number): boolean {
    const c = State.contracts[id]
    if (!c || !met) return false
    if (c.net == null || net > c.net) {
      c.net = Math.floor(net)
      State.dirty = true
      return true
    }
    return false
  },

  /** 记一单的净赚（每次结算都记，违约的单净赚 = 碎渣 − 耗材） */
  addNet(net: number) {
    State.stats.netSum = (State.stats.netSum || 0) + Math.floor(net)
    State.dirty = true
  },

  /** 财富：各单净赚累加（不含自由拆） */
  wealth(): number {
    return Math.max(0, Math.floor(State.stats.netSum || 0))
  },

  grinderRate(): number {
    return CFG.Grinder.baseRate * (1.0 + CFG.Grinder.ratePerLevel * State.up.grinder)
  },

  grinderPriceMul(): number {
    return 1.0 + CFG.Grinder.pricePerLevel * State.up.grinder
  },

  bagFull(): boolean {
    return State.bag.count >= State.bagCap()
  },

  addToBag(value: number, mat: string, cells?: number) {
    const b = State.bag
    b.count += 1
    b.value += value
    b.cells = (b.cells ?? 0) + (cells ?? 1)
    b.byMat[mat] = (b.byMat[mat] || 0) + 1
  },

  /** 从袋子里取出一块（倒料用），返回 [该块价值, 材质, 代表格数]；材质按各材质块数随机抽（State.randInt） */
  takeFromBag(): [number, string, number] {
    const b = State.bag
    if (b.count <= 0) return [0, 'brick', 0]
    const value = b.value / b.count
    const cells = (b.cells ?? b.count) / b.count // Lua 的 or：0 也算有值
    let pick = State.randInt(1, b.count)
    let mat = 'brick'
    for (const key of CFG.MaterialOrder as string[]) {
      const n = b.byMat[key] || 0
      if (pick <= n) { mat = key; break }
      pick -= n
    }
    b.byMat[mat] = Math.max((b.byMat[mat] ?? 1) - 1, 0)
    b.count -= 1
    b.value = Math.max(b.value - value, 0)
    b.cells = Math.max((b.cells ?? 0) - cells, 0)
    if (b.count === 0) { b.value = 0; b.cells = 0 }
    return [value, mat, cells]
  },

  /** 本单进账（卖渣、开箱 / 道具现金）：进本单资金，同时记进累计统计 */
  addCoins(n: number) {
    State.coins += n
    State.stats.earned += n
    State.dirty = true
  },

  /** 从本单资金扣钱（买工具 / 升级 / 耗材） */
  spend(n: number): boolean {
    if (State.coins < n) return false
    State.coins -= n
    return true
  },

  toolDef(id: string | null | undefined): ToolDef | undefined {
    const t = toolDef(id)
    if (t || typeof id !== 'string' || id === '') return t
    const tp = State.towerProvider
    return tp && tp.toolDef ? tp.toolDef(id, tp.active()) : undefined
  },

  upgradeDef(id: string): UpgradeDef | undefined {
    return upgradeDef(id)
  },

  /** 买本段工具（从本单资金扣） */
  buyTool(id: string): boolean {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.owned[id]) return false
    const price = Run.toolPrice(id)
    if (price === undefined) return false
    if (price > 0 && !State.spend(price)) return false
    Run.noteSpend(price)
    grantTool(id)
    return true
  },

  /**
   * 「看视频直接拥有」（广告 tool_free，原版 7dfc5a9）只给这一件：本段还没拥有的工具里破坏力最低的（按工具栏顺序；吸渣机、炸药不算；
   * 试用中的武器还没买下，也算没拥有）；都有了返回 undefined
   */
  nextAdTool(): string | undefined {
    const list: string[] = []
    for (const id of Run.toolIds()) {
      const def = State.toolDef(id)
      if (def && !def.blastOnly && def.mode !== 'suck' && !State.owned[id]) list.push(id)
    }
    if (list.length === 0) return undefined
    return sortByPower(list)[0]
  },

  /** 看完视频：不花钱直接拥有（只认 State.nextAdTool 那一件）≈ State.GrantToolFree */
  grantToolFree(id: string): boolean {
    if (!id || State.nextAdTool() !== id) return false
    grantTool(id)
    return true
  },

  /** 通用升级「一键满级」（广告 upgrade_max，原版 7dfc5a9）：直接升到这一项的最高级；已经满级返回 undefined */
  grantMaxLevel(id: string): number | undefined {
    const def = State.upgradeDef(id)
    if (!def || (State.up[id] || 0) >= def.max) return undefined
    State.up[id] = def.max
    State.dirty = true
    return def.max
  },

  /** 本单资金买这件本段工具还差多少：[price, gap]（已经有了 / 炸药 / 本段不卖 / 钱够了 → [undefined, undefined]） */
  toolShortfall(id: string): [number | undefined, number | undefined] {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.owned[id]) return [undefined, undefined]
    const price = Run.toolPrice(id)
    if (price === undefined || price <= 0 || State.coins >= price) return [undefined, undefined]
    return [price, Math.ceil(price - State.coins)]
  },

  /**
   * 看广告补齐差价买下（广告点位 tool_short）：玩家付现有资金里够的那部分（price − 差额，即资金清零），差额由广告出；
   * 只把玩家付的记进本单花费。差额超过 price × maxRatio 不成立（maxRatio 不传不限）。钱其实已经够了就按原价买。
   * 返回 [ok, paid, gap]
   */
  buyToolAdGap(id: string, maxRatio?: number): [boolean, number, number] {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.owned[id]) return [false, 0, 0]
    const price = Run.toolPrice(id)
    if (price === undefined || price <= 0) return [false, 0, 0]
    const gap = State.toolShortfall(id)[1]
    if (gap === undefined) {
      if (State.buyTool(id)) return [true, price, 0]
      return [false, 0, 0]
    }
    if (maxRatio !== undefined && gap > price * maxRatio) return [false, 0, gap]
    const paid = Math.max(0, price - gap)
    State.coins = Math.max(0, State.coins - paid)
    Run.noteSpend(paid)
    grantTool(id)
    State.dirty = true
    return [true, paid, gap]
  },

  /** 买一级通用升级（从本单资金扣） */
  buyUpgrade(id: string): boolean {
    const cost = State.upgradeNextCost(id)
    if (cost === undefined) return false
    if (!State.spend(cost)) return false
    Run.noteSpend(cost)
    State.up[id] = (State.up[id] || 0) + 1
    return true
  },

  /** 有没有买得起的东西（右上「升级」按钮 / 暂停菜单「工具棚」/ 工具棚页签的红点） */
  canAffordSomething(): boolean {
    for (const id of Run.toolIds()) {
      if (id === 'dynamite') continue
      if (!State.owned[id]) {
        const p = Run.toolPrice(id)
        if (p && p > 0 && State.coins >= p) return true
      } else {
        const c = State.toolLevelCost(id)
        if (c && State.coins >= c) return true
      }
    }
    for (const u of UPGRADES) {
      const c = State.upgradeNextCost(u.id)
      if (c && State.coins >= c) return true
    }
    return false
  },

  // ------------------------------------------------------------------ 存档
  /** 常规存档对象（只含跨合同数据；可直接 JSON.stringify） */
  toSave(): SaveData {
    const data: SaveData = {
      v: SAVE_VERSION,
      stats: { ...State.stats },
      contracts: JSON.parse(JSON.stringify(State.contracts)),
      achieved: { ...State.achieved },
      tutorialDone: State.tutorialDone,
      // 原版 State.Save：tutorialAsked = State.tutorialAsked or nil（没问过不写）
      ...(State.tutorialAsked ? { tutorialAsked: true } : {}),
      // 原版 2bf27d7：trainingRuns = (State.trainingRuns or 0) > 0 and State.trainingRuns or nil, trainingLive = State.trainingLive
      ...(State.trainingRuns > 0 ? { trainingRuns: State.trainingRuns } : {}),
      ...(State.trainingLive ? { trainingLive: JSON.parse(JSON.stringify(State.trainingLive)) } : {}),
      pad: JSON.parse(JSON.stringify(State.pad)),
      ads: { day: State.ads.day, counts: { ...State.ads.counts } },
      daily: { day: State.daily.day, used: State.daily.used },
      crates: { miss: State.crates.miss },
    }
    if (State.unlockAll) data.unlockAll = true
    return data
  },

  /** 写存档：交给平台层注入的 sink（setSaveSink）；写成了清 dirty */
  save() {
    if (!saveSink_) return
    let ok: boolean | void = false
    try {
      ok = saveSink_(SAVE_KEY, State.toSave())
    } catch {
      return
    }
    if (ok !== false) State.dirty = false
  },

  /** 读档：激励视频每日次数。只留现有点位的次数（下线点位的旧字段丢掉，不报错） */
  parseAds(t: any): { day: number; counts: Record<string, number> } {
    const out = { day: 0, counts: {} as Record<string, number> }
    if (!t || typeof t !== 'object') return out
    out.day = Math.floor(tonumber(t.day) ?? 0)
    if (t.counts && typeof t.counts === 'object') {
      for (const k of Object.keys(t.counts)) {
        const n = tonumber(t.counts[k])
        if (n !== undefined && (State.adKeys == null || State.adKeys[k])) out.counts[k] = Math.max(0, Math.floor(n))
      }
    }
    return out
  },

  /** 读档：今日首单补给 */
  parseDaily(t: any): { day: number; used: boolean } {
    const out = { day: 0, used: false }
    if (!t || typeof t !== 'object') return out
    out.day = Math.floor(tonumber(t.day) ?? 0)
    out.used = t.used === true
    return out
  },

  /** 读档（平台层读出 JSON 字符串或解析好的对象交进来）；坏档保留默认值，返回是否读到 */
  load(raw: unknown): boolean {
    let data: any = raw
    if (typeof raw === 'string') {
      try { data = JSON.parse(raw) } catch { return false }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false
    if (data.stats && typeof data.stats === 'object') {
      for (const k of Object.keys(data.stats)) State.stats[k] = tonumber(data.stats[k]) ?? 0
    }
    if (data.contracts && typeof data.contracts === 'object') {
      for (const id of Object.keys(data.contracts)) {
        const c = data.contracts[id]
        if (c && typeof c === 'object' && CONTRACTS[id]) {
          const rec: ContractRecord = {
            stars: Math.floor(tonumber(c.stars) ?? 0), best: tonumber(c.best) ?? 0, runs: Math.floor(tonumber(c.runs) ?? 0),
          }
          const net = tonumber(c.net)
          if (net !== undefined) rec.net = Math.floor(net)
          if (c.b2 === true) rec.b2 = true
          if (c.b3 === true) rec.b3 = true
          State.contracts[id] = rec
        }
      }
    }
    if (data.achieved && typeof data.achieved === 'object') {
      for (const id of Object.keys(data.achieved)) {
        if (data.achieved[id]) State.achieved[id] = true
        else delete State.achieved[id]
      }
    }
    State.tutorialDone = data.tutorialDone === true
    State.tutorialAsked = data.tutorialAsked === true
    State.trainingRuns = Math.max(0, Math.floor(tonumber(data.trainingRuns) ?? 0))
    State.trainingLive = data.trainingLive && typeof data.trainingLive === 'object' && !Array.isArray(data.trainingLive) ? data.trainingLive : null
    State.ads = State.parseAds(data.ads)
    State.daily = State.parseDaily(data.daily)
    State.crates = { miss: 0 }
    if (data.crates && typeof data.crates === 'object') {
      State.crates.miss = Math.max(0, Math.floor(tonumber(data.crates.miss) ?? 0))
    }
    State.unlockAll = data.unlockAll === true
    if (data.pad && typeof data.pad === 'object') {
      const p = data.pad
      State.pad.sens = Math.min(2.5, Math.max(0.4, tonumber(p.sens) ?? 1.0))
      State.pad.floating = p.floating !== false
      if (p.layout && typeof p.layout === 'object') {
        for (const k of Object.keys(p.layout)) {
          const v = p.layout[k]
          if (v && typeof v === 'object') {
            State.pad.layout[k] = {
              ax: v.ax, ay: v.ay, x: tonumber(v.x), y: tonumber(v.y),
              size: tonumber(v.size) ?? 1.0, alpha: tonumber(v.alpha) ?? 1.0,
            }
          }
        }
      }
    }
    return true
  },

  /** 测试用：全部合同解锁、跳过新手；这一局拿到全部工具、资金补到 100 万（换单时照样清零） */
  unlockAllForTest() {
    for (const def of TOOLS) {
      State.owned[def.id] = true
      State.toolLv[def.id] = State.toolLv[def.id] || 1
    }
    State.trialTool = null
    State.unlockAll = true
    State.tutorialDone = true
    State.coins = Math.max(State.coins, 1000000)
    State.dirty = true
    State.save()
  },

  /** 每帧：攒够 8 秒、有改动就存一次 */
  tick(dt: number) {
    State.saveTimer += dt
    if (State.saveTimer >= 8.0) {
      State.saveTimer = 0
      if (State.dirty) State.save()
    }
  },

  /** 重置进度（设置里「重置进度」）：跨合同的记录全清，本单状态回到第 1 段开局（操作设置 pad 不清） */
  reset() {
    State.trialTool = null
    Run.reset(CONTRACTS[CONTRACT_ORDER[0]])
    State.stats = newStats()
    State.contracts = {}
    State.achieved = {}
    State.tutorialDone = false
    State.tutorialAsked = false
    State.trainingRuns = 0
    State.trainingLive = null
    State.unlockAll = false
    State.ads = { day: 0, counts: {} }
    State.daily = { day: 0, used: false }
    State.crates = { miss: 0 }
    State.save()
  },
}

/** 工具到手（买下 / 补差价买下共用）：Lv1、试用转正、拿在手上 */
function grantTool(id: string) {
  State.owned[id] = true
  State.toolLv[id] = 1
  if (State.trialTool === id) State.trialTool = null
  State.tool = id
  State.touchTool(id)
}

export type { ContractDef }
