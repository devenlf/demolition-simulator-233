// ≈ 原版 scripts/Game/Tower.lua：爬塔「拆遍全城」核心状态机（1–120 层 + 121+ 无限、破城巨锤三段、超级武器与金币工具线、9 项技能、
// 8 种词缀、工地三选一、整图无缝切换）。纯逻辑，不 import 'cc'；和场景 / 界面 / 广告 / 合同的交互全部经注入：
//   · Tower.init(cb)：原版 Tower.Init 的回调表（onLoadFloor / onSwitchFloor / onShowWin / onShowFail / onOpenPrep …，名字照抄）。
//   · Tower.setEnv(env)：原版直接 require 的 AdService / Hud / Contract / State / Run / Config.Contracts / Ranking（见 TowerEnv）。
//   · 提示条 / 金币跳动 / 飘字 / 音效走 hooks（同 game/ 其他模块）；埋点走 TowerGrowth（→ hooks.logEvent → 百度统计）。
// 函数名照原版改小驼峰（Tower.StartFloor → Tower.startFloor）；多返回值改成数组（Tower.ToolBoost → [dmgMul, radiusMul, rangeAdd]）。
// 随机：只有暴击用随机（Tower.rand，默认 Math.random，测试可换成和原版同一串数）；词缀 / 三选一是按层号播种的确定性序列（tower-tune / tower-buffs）。
// 和原版的差别（PLAN 第 6 节）：
//   · 原版 cb_.getAffixes 在 main.lua 里没人提供；这里照样留着接口。
//   · TowerGrowth / Growth 换成 233 的埋点；Ranking.OnTowerFloor 换成 env.ranking（233 本机成绩 / 称号墙）。
import { hooks, formatNum, ToastKind } from '../hooks'
import { CONTRACTS } from '../config-fn'
import { State } from '../state'
import { Run } from '../run'
import { Contract } from '../contract'
import { TowerTune, TowerAffixDef, TowerFloorDef, WeaponTune, utf8Count } from './tower-tune'
import { TowerSave, StateSnapshot, StateLike, RunLike } from './tower-save'
import { TowerWeapons, towerToolDef } from './tower-weapons'
import { TowerBuffs, TowerBuffPoolDef } from './tower-buffs'
import { TowerGrowth } from './tower-growth'

export type TowerPhase = 'idle' | 'prep' | 'play' | 'win' | 'fail'
type AdCb = ((ok: boolean, reason?: string | null) => void) | null | undefined

/** 激励视频（≈ AdService 的那几个函数；集成层接 game/ads.ts 的 AdService，tower_* 点位要先并进点位表） */
export interface TowerAdPort {
  canShow(placement: string): boolean
  isBusy(): boolean
  isUserCancel(reason: string | null | undefined): boolean
  todayKey(): number
  trackOffer(placement: string, contract: string): void
  resetContract(): void
  /** 放视频，看完 / 失败都回调一次 cb(ok, reason)；返回是否发起了 */
  show(placement: string, cb: (ok: boolean, reason: string) => void, opts?: { contract?: string }): boolean
}

/** 合同模块里 Tower 读写的那几个字段（≈ Game/Contract） */
export interface TowerContractPort {
  readonly def: any
  readonly toppled: string | null | undefined
  readonly seqDone: boolean | undefined
  readonly timeLeft: number
  working(): boolean
  extendTime(sec: number): void
}

export interface TowerEnv {
  ads: TowerAdPort
  contract: TowerContractPort
  /** 有没有模态弹窗（≈ Hud.IsModalOpen） */
  isModalOpen(): boolean
  /** 「搬运中…」加载遮罩（≈ Hud.SetLoading） */
  setLoading(on: boolean, text?: string): void
  /** 清掉当前提示条（≈ Hud.ClearToast） */
  clearToast(): void
  state: StateLike
  run: RunLike
  /** 合同表（≈ Config.Contracts；BuildContractDef 往里注册 tower_fN，绝不进 ContractOrder） */
  contracts: Record<string, any>
  /** ≈ State.ToolDef（合同工具 → 破城巨锤 → 超级武器注册表） */
  toolDef(id: string | null | undefined): any
  /** ≈ State.StunMul */
  stunMul(): number
  /** ≈ Ranking.OnTowerFloor（233：本机成绩 / 称号墙「爬塔最高层」） */
  onTowerFloor(best: number): void
  /**
   * 233 版新增（原版没有爬塔称号）：爬塔称号 T01–T13 要的事件，集成层接 Records.onTowerEvent（记进成绩存档，不碰塔存档 / 合同统计）。
   * 只读不改：调用点只读状态、不改流水和返回值；默认空函数
   */
  onTitleEvent(e: TowerTitleEvent): void
}

/**
 * 爬塔称号事件（env.onTitleEvent；233 版新增，docs/records-titles.md 第 5 节）：
 *   · start：startFloor 开打第 floor 层（同一层再开打 = 重来过；上一次开打没结算就又开打 = 中途放弃过）；
 *   · clear：onReached 通关（黄金屋超时不败也算）。firstTry = 本层连败 0 且没续时；timeLeft / timeLimit = 通关时剩余 / 本层限时（秒；
 *     限时含技能和增益加时，不含续时 30 秒）；revived = 本层看视频续过时；
 *   · fail：onTimeout 超时失败（黄金屋超时算通关，不发 fail）；
 *   · skill：upgradeSkill 升级成功后；maxed = 升完这一级后升满的技能项数，total = 技能总项数（9）。
 * kind = 楼层种类 TowerTune.kind（normal / elite / boss / fragile 极脆层 / gold_rush 黄金屋）
 */
export type TowerTitleEvent =
  | { type: 'start'; floor: number; kind: string }
  | { type: 'clear'; floor: number; kind: string; boss: boolean; firstTry: boolean; revived: boolean; timeLeft: number; timeLimit: number }
  | { type: 'fail'; floor: number; kind: string }
  | { type: 'skill'; id: string; lv: number; maxLv: number; maxed: number; total: number }

/** 没接广告时：什么都不能看 */
const NO_ADS: TowerAdPort = {
  canShow: () => false,
  isBusy: () => false,
  isUserCancel: (r) => r === 'cancel' || r === 'closed' || r === 'skipped',
  todayKey: () => Math.floor((Date.now() / 1000 + 8 * 3600) / 86400),
  trackOffer: () => {},
  resetContract: () => {},
  show: (_p, cb) => { cb(false, 'unavailable'); return false },
}

const env: TowerEnv = {
  ads: NO_ADS,
  contract: {
    get def() { return Contract.def },
    get toppled() { return Contract.toppled },
    get seqDone() { return (Contract as any).seqDone },
    get timeLeft() { return Contract.timeLeft },
    working: () => Contract.working(),
    extendTime: (s) => Contract.extendTime(s),
  },
  isModalOpen: () => false,
  setLoading: () => {},
  clearToast: () => {},
  state: State as unknown as StateLike,
  run: Run as unknown as RunLike,
  contracts: CONTRACTS as Record<string, any>,
  toolDef: (id) => towerToolDef(id, active_),
  stunMul: () => ((env.state as any).stunMul ? (env.state as any).stunMul() : 1.0),
  onTowerFloor: () => {},
  onTitleEvent: () => {},
}

const max = Math.max, min = Math.min, floor = Math.floor

let active_ = false
let phase_: TowerPhase = 'idle'
let floorLoaded_ = false
let loadedFloor_ = 0
let lastPlayedFloor_ = 1
let floorEarned_ = 0
let elapsed_ = 0.0
let floatBusyUntil_ = 0.0
let lowTimeWarned_ = false
let revivedThisRun_ = false
let totalClearedBonus_ = 0
let lastWinTotalGain_ = 0
let winFreeUpUsed_ = false
let hammerHits_ = 0
let currentAffixDefs_: TowerAffixDef[] = []
let currentAffixes_: string[] = []
let currentSpecial_: string | null = null
let worldMapKind_: string | null = null
let worldSegment_: number | null = null
let worldClearedKey_: string | null = null
let transit_: { floor: number; srcNo: number | null; region: any; timer: number; shown: boolean } | null = null
let pendingLoad_: { floor: number; def: any; hpMul: number; meta: TowerFloorDef; odStarted: string | null; frames: number } | null = null
let pendingFloorStart_: { floor: number; meta: TowerFloorDef; hpMul: number; odStarted: string | null; weapon: string; fails: number } | null = null
export interface TowerBuffOffer {
  floor: number
  segment: number
  targetSegment: number
  rerolled: boolean
  rerollCount: number
  picked: string | null
  cards: TowerBuffPoolDef[]
}
let buffOffer_: TowerBuffOffer | null = null
let pendingFailEnd_ = false
let lastFailTimeS_ = 0
let prepReturnPhase_: TowerPhase | null = null
let lastWinCardInfo_: any = null
let lastFailCardInfo_: any = null
let runWeapon_: string | null = null
let affixesProvider_: ((floorNo: number, meta: any) => string[] | null | undefined) | null = null
let starterGuided_: Record<number, boolean> = {}
let overdrive_: { kind: string; toolId: string | null; armedForFloor: number; active: boolean; remain: number } | null = null
let overdriveTrialWeapon_: string | null = null
let stateSnapshot_: StateSnapshot | null = null
let cb_: Record<string, any> = {}

// TowerSave 判断「工具在不在」用 State.ToolDef（爬塔时会加载武器注册表，没进塔时只偷看）
TowerSave.setToolRegistered((id) => env.toolDef(id) != null)

function toast(text: string, kind: ToastKind, sec: number, opts?: { deferOnModal?: boolean }) { hooks.toast(text, kind, sec, opts) }

function updateRunWeapon(id: any) {
  if (typeof id !== 'string' || id === '') return
  if (pendingFloorStart_) {
    pendingFloorStart_.weapon = id
    runWeapon_ = id
  } else if (active_ && TowerGrowth.hasRun()) {
    runWeapon_ = id
    TowerGrowth.setRunWeapon(id)
  }
}

function settleUnfinishedRun(resultOverride: string | null) {
  if (!TowerGrowth.hasRun()) return
  const res = resultOverride ?? (pendingFailEnd_ ? 'lose' : 'quit')
  const timeS = pendingFailEnd_ ? lastFailTimeS_ : floor(elapsed_ + 0.5)
  const wep = runWeapon_ ?? overdriveTrialWeapon_ ?? env.state.tool ?? TowerSave.data.equipped ?? 'sledge'
  TowerGrowth.floorEnd({ result: res, time_s: timeS, coins: floorEarned_, weapon: wep, revived: revivedThisRun_ })
  pendingFailEnd_ = false
  runWeapon_ = null
}

function shortName(id: string): string {
  const w = TowerWeapons.getModule(id)
  if (w && w.shortName) return w.shortName
  return TowerTune.weaponShortName(id)
}

function clearedRegionKey(floorNo: number, mapKind: string | null | undefined): string | null {
  if (!mapKind) return null
  const n = Number(floorNo) || 1
  if (n <= 80) return mapKind
  if (n <= 120) return 'reinforce_' + mapKind
  const cycle = floor((n - 121) / 40) + 1
  return `endless_${cycle}_${mapKind}`
}

/** 本层临时试用武器（F1 破城巨锤 + 助推试用的超级武器，绝不写盘）：[集合, 列表] */
function tempWeaponSet(): [Record<string, boolean>, string[]] {
  const set: Record<string, boolean> = {}
  const list: string[] = []
  if (Tower.isF1HammerTrial()) {
    set.tower_hammer = true
    list.push('tower_hammer')
  }
  if (overdriveTrialWeapon_ && !TowerSave.hasWeapon(overdriveTrialWeapon_)) {
    set[overdriveTrialWeapon_] = true
    list.push(overdriveTrialWeapon_)
  }
  return [set, list]
}

/** 楼层对应的原版合同（街边单按 src，大地块按 lv<编号>） */
function resolveSourceContract(meta: TowerFloorDef | null | undefined): [any, boolean] {
  if (!meta) return [null, false]
  const C = env.contracts
  const isStreet = meta.map === 'street' || meta.srcNo == null || meta.srcNo <= 20
  const lvDef = meta.srcNo != null ? C['lv' + meta.srcNo] : undefined
  const srcDef = isStreet ? (C[meta.src] ?? lvDef ?? C[meta.src]) : (lvDef ?? C[meta.src])
  return [srcDef ?? null, isStreet]
}


function emitFloorStartAndToast(n: number, meta: TowerFloorDef, hpMul: number, odStarted: string | null, activeWep: string, fails: number) {
  runWeapon_ = activeWep
  TowerGrowth.floorStart({
    floor: n,
    kind: meta.kind,
    affix: Tower.currentAffixes(n, meta),
    weapon: activeWep,
    attempt_no: fails + 1,
    weaken: hpMul < TowerTune.hardness(n),
    overdrive: odStarted ?? 'none',
  })
  // 开场提示（全部 ≤ 10 字；原版 1.0.30：整备 / 超武 / 卡片等弹窗开着时延后到关了再出）
  const D = { deferOnModal: true }
  const weakenPct = floor((1.0 - TowerTune.weakenMul(fails, n)) * 100 + 0.5)
  const affText = TowerTune.formatAffixesShort(currentAffixDefs_)
  if (odStarted === 'frenzy') toast('狂暴30秒！', 'gold', 2.5, D)
  else if (odStarted === 'trial' && overdriveTrialWeapon_) toast('试用' + shortName(overdriveTrialWeapon_), 'gold', 2.5, D)
  else if (weakenPct > 0) toast(`墙体疲软-${weakenPct}%`, 'good', 2.6, D)
  else if (meta.kind === 'gold_rush') toast('黄金屋·金币×2', 'gold', 2.4, D)
  else if (meta.kind === 'fragile') toast('极脆层·一碰就碎', 'gold', 2.4, D)
  else if (affText !== '') toast(affText, 'white', 2.4, D)
  else {
    const tag = meta.kind === 'boss' ? '首领' : (meta.kind === 'elite' ? '精英' : '开拆')
    toast(`第${n}层·${tag}`, 'gold', 2.2, D)
  }
}

function flushPendingFloorStart() {
  const ps = pendingFloorStart_
  if (!ps) return
  pendingFloorStart_ = null
  emitFloorStartAndToast(ps.floor, ps.meta, ps.hpMul, ps.odStarted, ps.weapon, ps.fails)
}

function finishFloorStart(n: number, def: any, hpMul: number, meta: TowerFloorDef, odStarted: string | null, canReuse: boolean, walkTransit: boolean) {
  const isWholeMap = meta.map === 'park' || meta.map === 'town'
  if (canReuse && cb_.onSwitchFloor) {
    cb_.onSwitchFloor(def, hpMul, meta, { walkTransit })
  } else {
    worldMapKind_ = isWholeMap ? meta.map : null
    worldSegment_ = isWholeMap ? TowerSave.segmentOf(n) : null
    worldClearedKey_ = isWholeMap ? clearedRegionKey(n, meta.map) : null
    if (cb_.onLoadFloor) cb_.onLoadFloor(def, hpMul, meta, { wholeWorld: isWholeMap, clearedKey: worldClearedKey_ })
  }
  if (walkTransit) {
    const reg = (cb_.PlotRegion && meta.srcNo != null) ? cb_.PlotRegion(meta.srcNo) : null
    transit_ = { floor: n, srcNo: meta.srcNo ?? null, region: reg ?? null, timer: 0.0, shown: false }
    if (cb_.onTransitChanged) cb_.onTransitChanged(false)
  } else {
    transit_ = null
    if (cb_.onTransitChanged) cb_.onTransitChanged(false)
  }
  // 「开局加速」词缀：开局送加速卡 30 秒
  if (Tower.hasAffix('rush_start') && cb_.onGrantBuff) cb_.onGrantBuff('speed', 30.0)
  // 切到合适武器：试用超级武器 > F1 免费巨锤试用 > 玩家已装备武器
  if (overdriveTrialWeapon_ && cb_.onEquipChanged) cb_.onEquipChanged(overdriveTrialWeapon_)
  else if (n === 1 && (TowerSave.data.starter ?? 0) === 0 && cb_.onEquipChanged) cb_.onEquipChanged('tower_hammer')
  const fails = TowerSave.data.consecFails ?? 0
  const activeWep = overdriveTrialWeapon_ ?? ((n === 1 && (TowerSave.data.starter ?? 0) === 0) ? 'tower_hammer' : null)
    ?? env.state.tool ?? TowerSave.data.equipped ?? 'sledge'
  if (walkTransit) {
    runWeapon_ = activeWep
    pendingFloorStart_ = { floor: n, meta, hpMul, odStarted, weapon: activeWep, fails }
  } else {
    pendingFloorStart_ = null
    emitFloorStartAndToast(n, meta, hpMul, odStarted, activeWep, fails)
  }
}

function refreshWinCardFields(info: any): any {
  const f = info.floor ?? lastPlayedFloor_
  const kind = info.kind ?? TowerTune.kind(f)
  const [used, dailyCap, , stock, stockCap] = Tower.dailyFreeUpInfo()
  info.showStarter = f === 1 && (TowerSave.data.starter ?? 0) === 0
  info.bossWeapon = kind === 'boss' ? Tower.bossUnlockWeapon(f) : null
  info.buffOffer = buffOffer_
  info.canDouble = kind === 'boss' && !TowerSave.adUsed(f, 'double')
  info.canFreeUp = stock < stockCap && used < dailyCap && !winFreeUpUsed_
  info.freeUpUsed = used
  info.freeUpCap = dailyCap
  info.freeUpStock = stock
  info.freeUpMaxStock = stockCap
  return info
}

function adFailText(reason: string | null | undefined, cancelText: string): string {
  return env.ads.isUserCancel(reason) ? cancelText : '暂时没有视频'
}

export const Tower = {
  /** 暴击随机源（默认 Math.random，测试可换成确定性函数） */
  rand: Math.random as () => number,

  /** 原版 Tower.Init(fn)：回调表 */
  init(fn: Record<string, any> | null | undefined): void {
    cb_ = fn || {}
  },

  /** 注入广告 / 界面 / 合同 / State 等（只覆盖给出的字段） */
  setEnv(e: Partial<TowerEnv>): void {
    Object.assign(env, e)
  },
  env,

  active(): boolean { return active_ },
  phase(): TowerPhase { return phase_ },
  hasFloorLoaded(): boolean { return active_ && floorLoaded_ },

  /** 倒计时是否暂停（整备、层间卡、失败卡、引导卡、任意模态弹窗、过图行走、分帧加载或广告期间） */
  isPaused(): boolean {
    if (!active_) return false
    return phase_ !== 'play' || env.ads.isBusy() || env.isModalOpen() || transit_ != null || pendingLoad_ != null
  },

  /** 武器 / 技能冷却是否冻结（过图行走期间不冻结） */
  isCooldownPaused(): boolean {
    if (!active_) return false
    return phase_ !== 'play' || env.ads.isBusy() || env.isModalOpen() || pendingLoad_ != null
  },

  inTransit(): boolean { return active_ && phase_ === 'play' && transit_ != null },
  canTeleportNext(): boolean { return Tower.inTransit() && transit_!.timer >= 3.0 },

  hasAffix(id: string): boolean {
    for (const a of currentAffixDefs_) if (a.id === id) return true
    for (const a of currentAffixes_) if (a === id) return true
    return false
  },

  clearedKey(floorNo?: number | null, mapKind?: string | null): string | null {
    const f = floorNo ?? lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    let mk = mapKind
    if (!mk) {
      const m = TowerTune.floorMeta(f)
      mk = m ? m.map : null
    }
    return clearedRegionKey(f, mk)
  },

  worldMapKind(): string | null { return worldMapKind_ },

  finishTransitOnAction(): boolean {
    if (!transit_) return false
    transit_ = null
    if (cb_.onTransitFinished) cb_.onTransitFinished()
    if (cb_.onTransitChanged) cb_.onTransitChanged(false)
    flushPendingFloorStart()
    return true
  },

  teleportToNext(): boolean {
    if (!transit_) return false
    const srcNo = transit_.srcNo
    transit_ = null
    if (cb_.onTeleportNext && srcNo != null) cb_.onTeleportNext(srcNo)
    if (cb_.onTransitChanged) cb_.onTransitChanged(false)
    flushPendingFloorStart()
    return true
  },

  floor(): number { return TowerSave.data.floor ?? 1 },

  /** 局内顶栏显示的楼层（通关 / 失败卡没切下一层前还显示刚打完的那层） */
  displayFloor(): number {
    if (floorLoaded_ && (phase_ === 'play' || phase_ === 'win' || phase_ === 'fail')) return lastPlayedFloor_
    return TowerSave.data.floor ?? 1
  },

  best(): number { return TowerSave.data.best ?? 0 },
  coins(): number { return TowerSave.data.coins ?? 0 },
  consecFails(): number { return TowerSave.data.consecFails ?? 0 },
  starterStage(): number { return TowerSave.data.starter ?? 0 },

  /** 第 1 层是否在免费试用破城巨锤（1 段） */
  isF1HammerTrial(): boolean {
    if ((TowerSave.data.starter ?? 0) >= 1) return false
    if (floorLoaded_) return lastPlayedFloor_ === 1
    return (TowerSave.data.floor ?? 1) === 1
  },

  /** 当前生效的巨锤段数（F1 试用 = 1） */
  effectiveStarterStage(): number {
    const st = TowerSave.data.starter ?? 0
    if (st >= 1) return st
    return Tower.isF1HammerTrial() ? 1 : 0
  },

  isFirstEntry(): boolean {
    const d = TowerSave.data
    return (d.best ?? 0) === 0 && (d.floor ?? 1) === 1 && (d.stats.plays ?? 0) === 0
  },

  skillLevel(skillId: string): number {
    return (TowerSave.data.skills && TowerSave.data.skills[skillId]) || 0
  },

  isFrenzyActive(): boolean {
    return active_ && phase_ === 'play' && overdrive_ != null && overdrive_.active && overdrive_.kind === 'frenzy' && overdrive_.remain > 0
  },

  overdriveState() { return overdrive_ },
  trialWeapon(): string | null { return overdriveTrialWeapon_ },

  setAffixesProvider(fn: ((floorNo: number, meta: any) => string[] | null | undefined) | null): void {
    affixesProvider_ = fn
  },

  setCurrentAffixes(list: (string | TowerAffixDef)[] | null | undefined): void {
    currentAffixes_ = []
    currentAffixDefs_ = []
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (typeof item === 'string') currentAffixes_.push(item)
      else if (item && typeof item === 'object' && item.id) {
        currentAffixes_.push(item.id)
        currentAffixDefs_.push(item)
      }
    }
  },

  /** 当前层（或指定层）实际抽到的词缀 ID */
  currentAffixes(floorNo?: number | null, meta?: any): string[] {
    const f = floorNo ?? lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    if (affixesProvider_) {
      const res = affixesProvider_(f, meta)
      if (Array.isArray(res)) return res
    }
    if (cb_.getAffixes) {
      const res = cb_.getAffixes(f, meta)
      if (Array.isArray(res)) return res
    }
    if (floorLoaded_ && f === loadedFloor_) return currentAffixes_ ?? []
    const [defs] = Tower.previewAffixes(f)
    return defs.map(d => d.id)
  },

  /** 本层有效墙体耐久倍率（H(N) × 疲软 × 钢筋加固 1.5；极脆层 1.0） */
  hpMul(floorNo?: number | null): number {
    const n = floorNo ?? TowerSave.data.floor ?? 1
    if (TowerTune.kind(n) === 'fragile') return 1.0
    let mul = TowerTune.hardness(n) * TowerTune.weakenMul(TowerSave.data.consecFails ?? 0, n)
    let reinforced = false
    if (n === loadedFloor_ && floorLoaded_) {
      reinforced = Tower.hasAffix('reinforced')
    } else {
      const [, sp] = Tower.previewAffixes(n)
      for (const a of TowerTune.floorAffixes(n, sp)) if (a.id === 'reinforced') { reinforced = true; break }
    }
    if (reinforced) mul = mul * 1.5
    return mul
  },

  /** 预测第 N 层的词缀与固有规则名（special）：[词缀, special] */
  previewAffixes(floorNo?: number | null): [TowerAffixDef[], string | null] {
    const n = floorNo ?? TowerSave.data.floor ?? 1
    const meta = TowerTune.floorMeta(n)
    const [srcDef] = resolveSourceContract(meta)
    const sp = srcDef ? (srcDef.special ?? null) : null
    return [TowerTune.floorAffixes(n, sp), sp]
  },

  isFragile(floorNo?: number | null): boolean {
    const n = floorNo ?? loadedFloor_ ?? TowerSave.data.floor ?? 1
    return TowerTune.kind(n) === 'fragile'
  },

  /** 危楼：支撑衰减 ×1.8 */
  supportLossMul(): number { return Tower.hasAffix('rickety') ? 1.8 : 1.0 },
  /** 危楼：被砸眩晕 ×1.5 */
  stunMul(): number { return env.stunMul() * (Tower.hasAffix('rickety') ? 1.5 : 1.0) },
  /** 防爆墙：爆炸伤害 −40% */
  explosiveMul(): number { return Tower.hasAffix('blast_proof') ? 0.6 : 1.0 },
  radiusMul(): number { return TowerBuffs.radiusMul() },
  aftershockInfo(): [number, number] { return TowerBuffs.aftershockInfo() },
  /** 炸药 / 塌落砸击对墙的等比缩放（同 HpMul） */
  impactScale(floorNo?: number | null): number { return Tower.hpMul(floorNo) },

  /** 碎渣折现系数（楼层 × 招财 × 黄金屋 ×2 × 金币楼 ×2 × 赏金工头） */
  incomeMul(floorNo?: number | null): number {
    const n = floorNo ?? TowerSave.data.floor ?? 1
    let affixMul = 1.0
    if (n === loadedFloor_ && floorLoaded_) {
      affixMul = Tower.hasAffix('coin_floor') ? 2.0 : 1.0
    } else {
      for (const a of Tower.previewAffixes(n)[0]) if (a.id === 'coin_floor') { affixMul = 2.0; break }
    }
    return TowerTune.coinPerCellMul(n, Tower.skillLevel('fortune')) * affixMul * TowerBuffs.coinMul()
  },

  /** 工具实际硬度档（破城巨锤 1 段 5、2/3 段 6） */
  effectivePower(tool: any): number {
    if (!tool) return 1
    if (tool.id === 'tower_hammer') return TowerWeapons.hammerPower(max(1, Tower.effectiveStarterStage()))
    return tool.power ?? 1
  },

  /** 单武器调参（破城巨锤默认取当前段） */
  tune(toolId: string | null | undefined, stage?: number | null): WeaponTune {
    if (toolId === 'tower_hammer' && stage == null) stage = max(1, Tower.effectiveStarterStage())
    return TowerTune.tune(toolId, stage)
  },

  /** 工具加成：[伤害倍率, 半径倍率, 射程加长]（武器等级进阶 × 单武器调参 × 破甲重击；范围 × 技能 × 爆破专精） */
  toolBoost(tool: any): [number, number, number] {
    const lv = (tool.id === overdriveTrialWeapon_ && !TowerSave.hasWeapon(tool.id)) ? 1 : TowerSave.weaponLevel(tool.id)
    const stage = tool.id === 'tower_hammer' ? max(1, Tower.effectiveStarterStage()) : (TowerSave.data.starter ?? 0)
    let [dmgMul, radiusMul] = TowerTune.weaponBoost(tool.id, lv, stage)
    const tune = Tower.tune(tool.id, tool.id === 'tower_hammer' ? stage : null)
    dmgMul = dmgMul * tune.dmgMul * TowerBuffs.damageMul()
    radiusMul = radiusMul * tune.radiusMul * (1.0 + 0.05 * Tower.skillLevel('area')) * TowerBuffs.radiusMul()
    return [dmgMul, radiusMul, 0.0]
  },

  /** 大招独立加成：[伤害倍率, 半径倍率] */
  ultBoost(tool: any): [number, number] {
    const lv = (tool.id === overdriveTrialWeapon_ && !TowerSave.hasWeapon(tool.id)) ? 1 : TowerSave.weaponLevel(tool.id)
    const stage = tool.id === 'tower_hammer' ? max(1, Tower.effectiveStarterStage()) : (TowerSave.data.starter ?? 0)
    let [dmgMul, radiusMul] = TowerTune.weaponBoost(tool.id, lv, stage)
    const tune = Tower.tune(tool.id, tool.id === 'tower_hammer' ? stage : null)
    dmgMul = dmgMul * tune.ultDmgMul * TowerBuffs.damageMul()
    radiusMul = radiusMul * tune.ultRadiusMul * (1.0 + 0.05 * Tower.skillLevel('area')) * TowerBuffs.radiusMul()
    return [dmgMul, radiusMul]
  },

  /** 单武器出手冷却倍率（最低 0.2） */
  toolCdMul(toolId: string | null | undefined): number { return max(0.2, Tower.tune(toolId).cdMul) },
  toolRadiusTuneMul(toolId: string | null | undefined): number { return Tower.tune(toolId).radiusMul },
  shockMul(toolId: string | null | undefined, stage?: number | null): number { return Tower.tune(toolId, stage).shockMul },
  hammerShockMul(): number { return Tower.shockMul('tower_hammer') },
  ultDmgMul(toolId: string | null | undefined): number { return Tower.tune(toolId).ultDmgMul },

  /** 伤害总乘区（臂力 +8%/级 × 狂暴 ×2） */
  damageMul(): number {
    const frenzy = Tower.isFrenzyActive() ? 2.0 : 1.0
    return (1.0 + 0.08 * Tower.skillLevel('strength')) * frenzy
  },

  /** 移速（劳保鞋 +6%/级） */
  speedMul(): number { return 1.0 + 0.06 * Tower.skillLevel('boots') },

  /** 出手速度（手速每级冷却 −2.5%、最低 25% × 极速装填 × 狂暴 ×1.5） */
  swingMul(): number {
    const lv = Tower.skillLevel('speed')
    const cdScale = max(0.25, 1.0 - 0.025 * lv)
    const frenzy = Tower.isFrenzyActive() ? 1.5 : 1.0
    return (1.0 / cdScale) * TowerBuffs.swingMul() * frenzy
  },

  /** 承重克星（技能每级 −6% + 三选一）：返回新的承重倍率 */
  applyLoadBuster(rawLoadMul: number): number {
    if (rawLoadMul >= 1.0) return rawLoadMul
    let m = rawLoadMul
    const lv = Tower.skillLevel('load')
    if (lv > 0) {
      const penalty = (1.0 - m) * max(0.0, 1.0 - 0.06 * lv)
      m = 1.0 - penalty
    }
    return TowerBuffs.applyLoadBuster(m)
  },

  /** 暴击判定：[倍率, 是否暴击]（技能每级 +2% + 暴击狂潮；倍率 2 + 狂潮） */
  rollCrit(): [number, boolean] {
    const lv = Tower.skillLevel('crit')
    const chance = min(1.0, 0.02 * lv + TowerBuffs.critChanceAdd())
    if (chance <= 0.0) return [1.0, false]
    if (Tower.rand() < chance) return [2.0 + TowerBuffs.critMulAdd(), true]
    return [1.0, false]
  },

  /** 武器大招冷却（武器等级规则 × 单武器调参 × 极速装填） */
  skillCooldown(tool: any): number {
    if (!tool || !tool.skill) return 0.0
    const lv = (tool.id === overdriveTrialWeapon_ && !TowerSave.hasWeapon(tool.id)) ? 1 : TowerSave.weaponLevel(tool.id)
    const tune = Tower.tune(tool.id)
    return TowerWeapons.skillCooldown(tool, lv) * tune.ultCdMul * TowerBuffs.cooldownMul()
  },

  /** 破城巨锤锤击计数：[是否出冲击波, 第几锤, 进阶参数]（每 3 锤，Lv20 起每 2 锤） */
  recordHammerHit(): [boolean, number, any] {
    hammerHits_ = hammerHits_ + 1
    const lv = TowerSave.weaponLevel('tower_hammer')
    const evo = TowerWeapons.hammerEvo(lv)
    const triggered = hammerHits_ % evo.shockEvery === 0
    return [triggered, hammerHits_, evo]
  },

  resetHammerHits(): void { hammerHits_ = 0 },

  toolbarIds(): string[] {
    const [, list] = tempWeaponSet()
    return TowerSave.toolbarIds(list)
  },

  canEquip(id: string): boolean {
    const [set] = tempWeaponSet()
    return TowerSave.hasWeaponOrTemp(id, set)
  },

  onToolEquipped(id: string): void {
    const [set] = tempWeaponSet()
    TowerSave.setEquipped(id, set)
    updateRunWeapon(id)
  },

  /** 构造并注册 contracts["tower_fN"]（绝不放进 ContractOrder）：[def, meta] */
  buildContractDef(n: number): [any, TowerFloorDef] {
    const meta = TowerTune.floorMeta(n)
    const [srcDef, isStreet] = resolveSourceContract(meta)
    const special = srcDef ? (srcDef.special ?? null) : null
    const affixes = TowerTune.floorAffixes(n, special)
    let timeLim = TowerTune.timeLimit(n, Tower.skillLevel('overtime'))
    for (const a of affixes) {
      if (a.id === 'rush_time') {
        timeLim = max(20, floor(timeLim * 0.75 + 0.5))
        break
      }
    }
    timeLim = timeLim + TowerBuffs.timeAdd()
    const id = 'tower_f' + n
    const def = {
      id,
      chapter: (srcDef && srcDef.chapter != null) ? srcDef.chapter : 1,
      name: `第${n}层 ${meta.name}`,
      building: (isStreet && srcDef && srcDef.building) ? srcDef.building : ('syn_' + meta.src),
      level: !isStreet ? meta.srcNo : undefined,
      map: meta.map,
      time: timeLim,
      target: TowerTune.effectiveTargetRatio(n),
      mainTarget: undefined,
      clearTarget: 0,
      pay: 0,
      special: special ?? undefined,
      penalty: (srcDef && srcDef.penalty != null) ? srcDef.penalty : 15,
      tower: true,
      towerFloor: n,
      towerKind: meta.kind,
      affixes,
    }
    env.contracts[id] = def
    return [def, meta]
  },

  /** 加爬塔金币（统计与金币隔离入口）：返回实际加的整数 */
  addCoins(amount: number): number {
    const gained = TowerSave.addCoins(amount)
    if (gained > 0) {
      floorEarned_ = floorEarned_ + gained
      env.state.coins = TowerSave.data.coins
      hooks.pulseCoins()
      if ((phase_ === 'win' || prepReturnPhase_ === 'win') && lastWinCardInfo_) {
        lastWinCardInfo_.earned = floorEarned_
        lastWinTotalGain_ = floorEarned_ + (lastWinCardInfo_.bonus ?? 0)
        lastWinCardInfo_.totalGain = lastWinTotalGain_
        if (lastWinCardInfo_.doubledGain) lastWinCardInfo_.doubledGain = lastWinCardInfo_.doubledGain + gained
        if (phase_ === 'win' && cb_.onUpdateWinCard) cb_.onUpdateWinCard(lastWinCardInfo_)
      }
    }
    return gained
  },

  /** 切层 / 退塔前把还在路上的碎块金币直接记进钱包并落盘（不混进下一层 floorEarned_） */
  settleDeferredCoins(amount: number): number {
    const gained = TowerSave.addCoins(amount)
    if (gained > 0) {
      if (active_) {
        env.state.coins = TowerSave.data.coins
        hooks.pulseCoins()
      }
      TowerSave.save()
    }
    return gained
  },

  /** 碎渣生成时直接折现（替代物理拾取）；飘字 0.55 秒一条 */
  onDebrisSpawn(x: number, y: number, z: number, value: number, _matKey?: string, _cells?: number): void {
    if (!active_ || phase_ !== 'play') return
    if (!value || value <= 0) return
    const gained = Tower.addCoins(value)
    if (gained > 0 && elapsed_ >= floatBusyUntil_) {
      floatBusyUntil_ = elapsed_ + 0.55
      hooks.float({ x, y: y + 0.35, z }, '+' + formatNum(gained), 'gold', 20)
    }
  },

  /** 爬塔局内统计（绝不碰 State.stats） */
  addStat(key: string, delta?: number | null): void {
    const s = TowerSave.data.stats
    s[key] = (s[key] ?? 0) + (delta ?? 1)
    TowerSave.markDirty(0)
  },

  maxStat(key: string, val: number): void {
    const s = TowerSave.data.stats
    if (val > (s[key] ?? 0)) {
      s[key] = val
      TowerSave.markDirty(0)
    }
  },

  /** 保留楼误伤：从爬塔钱包扣（每格 perCell，默认 15） */
  onProtectedHurt(n: number, perCell?: number | null): void {
    if (!active_ || n <= 0) return
    const pen = max(1, floor((perCell ?? 15) * n + 0.5))
    TowerSave.deductCoins(pen)
    env.state.coins = TowerSave.data.coins
    toast('保留楼勿碰！', 'warn', 1.8)
  },

  /** 金币工具解锁没有：[解锁, 要求层]（到过的最高层 ≥ unlockFloor） */
  isCoinToolUnlocked(id: string): [boolean, number] {
    const meta = TowerTune.weaponMeta(id)
    if (!meta) return [false, 999]
    const reached = max(TowerSave.data.floor ?? 1, TowerSave.data.best ?? 0)
    return [reached >= (meta.unlockFloor ?? 0), meta.unlockFloor ?? 0]
  },

  /** 超级武器解锁条件（通关对应 Boss 层：best ≥ unlockFloor）：[解锁, 要求层] */
  isSuperWeaponUnlocked(id: string): [boolean, number] {
    const meta = TowerTune.weaponMeta(id)
    if (!meta || meta.kind !== 'ad') return [false, 999]
    const req = meta.unlockFloor ?? 0
    return [(TowerSave.data.best ?? 0) >= req, req]
  },

  /** Boss 层通关后该引导解锁哪把超级武器（没拥有的） */
  bossUnlockWeapon(floorNo: number): any {
    for (const meta of TowerWeapons.superWeaponMetas()) {
      if (meta && meta.unlockFloor === floorNo && !TowerSave.hasWeapon(meta.id)) return meta
    }
    const fallback = TowerTune.weaponByUnlockFloor(floorNo)
    if (fallback && !TowerSave.hasWeapon(fallback.id) && ((fallback.unlockFloor ?? 0) >= 90 || env.toolDef(fallback.id) != null)) return fallback
    return null
  },

  /** 下一把没解锁的已实装超级武器（战前助推「试用」） */
  nextLockedSuperWeapon(): any {
    for (const meta of TowerWeapons.superWeaponMetas()) {
      if (env.toolDef(meta.id) != null && !TowerSave.hasWeapon(meta.id)) return meta
    }
    return null
  },

  /** 花爬塔金币买金币工具：[ok, 原因] */
  buyCoinTool(id: string): [boolean, string | null] {
    const meta = TowerTune.weaponMeta(id)
    if (!meta || meta.kind !== 'coin') return [false, '不可购买']
    if (TowerSave.hasWeapon(id)) return [false, '已拥有']
    const [unlocked, req] = Tower.isCoinToolUnlocked(id)
    if (!unlocked) return [false, `第${req}层解锁`]
    const price = TowerTune.coinToolPrice(id) ?? 0
    if (!TowerSave.spendCoins(price)) {
      toast('金币不够！', 'warn', 1.8)
      return [false, '金币不够']
    }
    TowerSave.ownWeapon(id, true)
    TowerSave.setEquipped(id)
    TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    hooks.sfx('coin_ding')
    hooks.pulseCoins()
    toast(`买下${shortName(id)}`, 'good', 2.0)
    TowerGrowth.weaponUnlock({ weapon: id, via: 'coin', price, floor: TowerSave.data.floor ?? 1 })
    updateRunWeapon(id)
    if (active_ && cb_.onEquipChanged) cb_.onEquipChanged(id)
    return [true, null]
  },

  /** 升级武器（Lv1 → Lv30；useFree 用免费次数）：[ok, 原因] */
  upgradeWeapon(id: string, useFree?: boolean): [boolean, string | null] {
    if (!env.toolDef(id)) {
      toast('暂未实装', 'warn', 1.6)
      return [false, '暂未实装']
    }
    if (!TowerSave.hasWeapon(id)) return [false, '未拥有']
    const curLv = TowerSave.weaponLevel(id)
    if (curLv >= TowerTune.WEAPON_LV_MAX) return [false, '已满级']
    let spent = 0
    if (useFree) {
      if (!TowerSave.useFreeUp()) {
        toast('没有免费次数', 'warn', 1.6)
        return [false, '无免费次数']
      }
    } else {
      const cost = TowerTune.weaponUpCost(id, curLv)
      if (cost == null) return [false, '已满级']
      if (!TowerSave.spendCoins(cost)) {
        toast('金币不够！', 'warn', 1.8)
        return [false, '金币不够']
      }
      spent = cost
    }
    const nextLv = curLv + 1
    TowerSave.setWeaponLevel(id, nextLv)
    TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    env.state.coins = TowerSave.data.coins
    hooks.sfx('coin_ding')
    hooks.pulseCoins()
    toast(`升到Lv${nextLv}！`, 'good', 1.8)
    TowerGrowth.upgrade({ kind: 'weapon', item_id: id, lv: nextLv, cost: spent, free: useFree === true, floor: TowerSave.data.floor ?? 1 })
    return [true, null]
  },

  /** 升级技能（Lv0 → maxLv）：[ok, 原因] */
  upgradeSkill(id: string, useFree?: boolean): [boolean, string | null] {
    const sk = TowerTune.skillMeta(id)
    if (!sk) return [false, '未知技能']
    const curLv = Tower.skillLevel(id)
    if (curLv >= sk.maxLv) return [false, '已满级']
    let spent = 0
    if (useFree) {
      if (!TowerSave.useFreeUp()) {
        toast('没有免费次数', 'warn', 1.6)
        return [false, '无免费次数']
      }
    } else {
      const cost = TowerTune.skillUpCost(id, curLv)
      if (cost == null) return [false, '已满级']
      if (!TowerSave.spendCoins(cost)) {
        toast('金币不够！', 'warn', 1.8)
        return [false, '金币不够']
      }
      spent = cost
    }
    const nextLv = curLv + 1
    TowerSave.setSkillLevel(id, nextLv)
    env.state.coins = TowerSave.data.coins
    hooks.sfx('coin_ding')
    hooks.pulseCoins()
    toast(`${sk.name}Lv${nextLv}！`, 'good', 1.8)
    TowerGrowth.upgrade({ kind: 'skill', item_id: id, lv: nextLv, cost: spent, free: useFree === true, floor: TowerSave.data.floor ?? 1 })
    // 233 版：爬塔称号「技能全满」（T12）
    const skills = TowerTune.SKILLS
    env.onTitleEvent({
      type: 'skill', id, lv: nextLv, maxLv: sk.maxLv,
      maxed: skills.filter(s => Tower.skillLevel(s.id) >= s.maxLv).length, total: skills.length,
    })
    return [true, null]
  },

  /** 每日免费升级：[今日已用, 每日上限 6, 今日剩, 库存, 库存上限 3]（北京时间零点重置） */
  dailyFreeUpInfo(): [number, number, number, number, number] {
    const today = env.ads.todayKey()
    const used = TowerSave.dailyFreeUpUsed(today)
    const cap = TowerTune.DAILY_FREE_UP_CAP
    const stock = TowerSave.data.freeUps ?? 0
    const stockCap = TowerTune.FREE_UP_MAX_STOCK
    return [used, cap, max(0, cap - used), stock, stockCap]
  },

  canWatchFreeUp(floorNo?: number | null): boolean {
    const [used, cap, , stock, stockCap] = Tower.dailyFreeUpInfo()
    if (stock >= stockCap) return false
    if (used >= cap) return false
    if (winFreeUpUsed_) return false
    if (floorNo != null && TowerSave.adUsed(floorNo, 'freeUp')) return false
    return env.ads.canShow('tower_free_up')
  },

  /** 看视频得 1 次免费升级（tower_free_up） */
  watchFreeUp(cb?: AdCb): boolean {
    const f = lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    const [used, cap, , stock, stockCap] = Tower.dailyFreeUpInfo()
    if (stock >= stockCap) {
      toast('免费次数已满', 'warn', 1.8)
      if (cb) cb(false, 'stock_full')
      return false
    }
    if (used >= cap) {
      toast('今日次数用完了', 'warn', 1.8)
      if (cb) cb(false, 'daily_cap')
      return false
    }
    if (winFreeUpUsed_ || !env.ads.canShow('tower_free_up')) {
      toast('暂时没有视频', 'warn', 1.8)
      if (cb) cb(false, 'unavailable')
      return false
    }
    env.ads.trackOffer('tower_free_up', 'tower_f' + f)
    return env.ads.show('tower_free_up', (ok, reason) => {
      if (ok) {
        winFreeUpUsed_ = true
        TowerSave.recordDailyFreeUp(env.ads.todayKey())
        TowerSave.addFreeUp(1)
        TowerSave.markAdUsed(f, 'freeUp')
        hooks.sfx('coin_ding')
        toast('免费升级+1！', 'good', 2.0)
      } else {
        toast(adFailText(reason, '没看完，没扣次数'), 'warn', 1.8)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  /** 看视频推进破城巨锤（tower_starter：0 → 1 → 2 → 3） */
  watchStarter(cb?: AdCb): boolean {
    const st = TowerSave.data.starter ?? 0
    if (st >= 3) {
      if (cb) cb(false, 'maxed')
      return false
    }
    if (!env.ads.canShow('tower_starter')) {
      toast('暂时没有视频', 'warn', 2.0)
      if (cb) cb(false, 'unavailable')
      return false
    }
    const f = lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    env.ads.trackOffer('tower_starter', 'tower_f' + f)
    return env.ads.show('tower_starter', (ok, reason) => {
      if (ok) {
        const nxt = min(3, (TowerSave.data.starter ?? 0) + 1)
        TowerSave.setStarter(nxt)
        TowerSave.setEquipped('tower_hammer')
        TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
        hooks.sfx('coin_ding')
        if (nxt === 1) toast('破城巨锤已保留！', 'gold', 2.2)
        else toast(`巨锤升到${nxt}段！`, 'gold', 2.2)
        TowerGrowth.weaponUnlock({ weapon: 'tower_hammer', via: 'ad', stage: nxt, floor: f })
        updateRunWeapon('tower_hammer')
        if (active_ && cb_.onEquipChanged) cb_.onEquipChanged('tower_hammer')
      } else {
        // 没视频提示「暂时没有视频」，不扣进度；中途关闭也不扣进度
        toast(adFailText(reason, '没看完，没扣进度'), 'warn', 2.0)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  /** 看视频解锁超级武器（tower_weapon） */
  watchWeaponUnlock(id: string, cb?: AdCb): boolean {
    const meta = TowerTune.weaponMeta(id)
    if (!meta || meta.kind !== 'ad' || id === 'tower_hammer') {
      if (cb) cb(false, 'invalid')
      return false
    }
    if (TowerSave.hasWeapon(id)) {
      if (cb) cb(false, 'owned')
      return false
    }
    const [unlocked] = Tower.isSuperWeaponUnlocked(id)
    if (!unlocked) {
      toast(`第${meta.unlockFloor ?? 10}层解锁`, 'warn', 1.8)
      if (cb) cb(false, 'locked')
      return false
    }
    if (!env.ads.canShow('tower_weapon')) {
      toast('暂时没有视频', 'warn', 2.0)
      if (cb) cb(false, 'unavailable')
      return false
    }
    const f = lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    env.ads.trackOffer('tower_weapon', 'tower_f' + f)
    return env.ads.show('tower_weapon', (ok, reason) => {
      if (ok) {
        TowerSave.ownWeapon(id, false)
        const implemented = env.toolDef(id) != null
        if (implemented) TowerSave.setEquipped(id)
        TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
        hooks.sfx('coin_ding')
        toast('解锁' + shortName(id), 'gold', 2.2)
        TowerGrowth.weaponUnlock({ weapon: id, via: 'ad', floor: f })
        if (implemented) {
          updateRunWeapon(id)
          if (active_ && cb_.onEquipChanged) cb_.onEquipChanged(id)
        }
      } else {
        toast(adFailText(reason, '没看完，没扣次数'), 'warn', 2.0)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  /** 看视频 Boss 奖励金币 ×2（tower_double；加的是本层累计 lastWinTotalGain） */
  watchDouble(cb?: AdCb): boolean {
    const f = lastPlayedFloor_ ?? 1
    if (TowerTune.kind(f) !== 'boss' || TowerSave.adUsed(f, 'double')) {
      if (cb) cb(false, 'unavailable')
      return false
    }
    if (!env.ads.canShow('tower_double')) {
      toast('暂时没有视频', 'warn', 2.0)
      if (cb) cb(false, 'unavailable')
      return false
    }
    env.ads.trackOffer('tower_double', 'tower_f' + f)
    return env.ads.show('tower_double', (ok, reason) => {
      if (ok) {
        TowerSave.markAdUsed(f, 'double')
        const extra = max(1, lastWinTotalGain_)
        TowerSave.addCoins(extra)
        TowerSave.save()
        env.state.coins = TowerSave.data.coins
        hooks.sfx('coin_ding')
        hooks.pulseCoins()
        toast('奖励翻倍！', 'gold', 2.2)
      } else {
        toast(adFailText(reason, '没看完，没扣次数'), 'warn', 1.8)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  /** 当前层能不能看战前助推（连败 ≥1、本层没用过、没备过） */
  canOverdrive(floorNo?: number | null): boolean {
    const f = floorNo ?? TowerSave.data.floor ?? 1
    if ((TowerSave.data.consecFails ?? 0) < 1) return false
    if (overdrive_ && overdrive_.armedForFloor === f) return false
    if (TowerSave.adUsed(f, 'overdrive')) return false
    return env.ads.canShow('tower_overdrive')
  },

  /** 看视频备战前助推（choice = 'frenzy' 狂暴 30 秒 | 'trial' 试用下一把超级武器） */
  watchOverdrive(choice: string, cb?: AdCb): boolean {
    let f = TowerSave.data.floor ?? 1
    if (phase_ === 'fail') f = lastPlayedFloor_
    if ((TowerSave.data.consecFails ?? 0) < 1 || TowerSave.adUsed(f, 'overdrive')) {
      if (cb) cb(false, 'unavailable')
      return false
    }
    let trialMeta: any = null
    if (choice === 'trial') {
      trialMeta = Tower.nextLockedSuperWeapon()
      if (!trialMeta) {
        toast('已全解锁武器', 'warn', 1.8)
        if (cb) cb(false, 'no_locked_super')
        return false
      }
    } else {
      choice = 'frenzy'
    }
    if (!env.ads.canShow('tower_overdrive')) {
      toast('暂时没有视频', 'warn', 2.0)
      if (cb) cb(false, 'unavailable')
      return false
    }
    env.ads.trackOffer('tower_overdrive', 'tower_f' + f)
    return env.ads.show('tower_overdrive', (ok, reason) => {
      if (ok) {
        TowerSave.markAdUsed(f, 'overdrive')
        overdrive_ = { kind: choice, toolId: trialMeta ? trialMeta.id : null, armedForFloor: f, active: false, remain: 30.0 }
        hooks.sfx('coin_ding')
        if (choice === 'frenzy') toast('狂暴已就绪！', 'gold', 2.0)
        else toast('试用' + shortName(trialMeta.id), 'gold', 2.0)
        if (pendingFailEnd_) settleUnfinishedRun('lose')
        TowerGrowth.overdrive(f, choice, trialMeta ? trialMeta.id : '')
      } else {
        toast(adFailText(reason, '没看完，没扣次数'), 'warn', 1.8)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  /** 第 4–5 层（升 2 段）、第 8–10 层（升 3 段）开打前要不要弹巨锤引导 */
  getPreFloorStarterGuide(targetFloor?: number | null): { floor: number; curStage: number; nextStage: number } | null {
    const f = targetFloor ?? TowerSave.data.floor ?? 1
    const st = TowerSave.data.starter ?? 0
    if (st >= 3) return null
    if (starterGuided_[f]) return null
    let need: number | null = null
    if ((f === 4 || f === 5) && st < 2) need = 2
    else if (f >= 8 && f <= 10 && st < 3) need = 3
    if (need == null) return null
    return { floor: f, curStage: st, nextStage: min(3, st + 1) }
  },

  /** 请求开打（命中引导节奏且有回调时先弹引导，否则直接 startFloor） */
  requestStartFloor(targetFloor?: number | null, opts?: any): void {
    const f = targetFloor ?? TowerSave.data.floor ?? 1
    const guide = Tower.getPreFloorStarterGuide(f)
    if (guide && cb_.onStarterGuide) {
      starterGuided_[f] = true
      cb_.onStarterGuide(guide)
      return
    }
    Tower.startFloor(f, opts)
  },

  equipWeapon(id: string): [boolean, string | null] {
    if (!Tower.canEquip(id)) return [false, '未拥有']
    TowerSave.setEquipped(id, tempWeaponSet()[0])
    TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    updateRunWeapon(id)
    if (active_ && cb_.onEquipChanged) cb_.onEquipChanged(id)
    return [true, null]
  },

  togglePin(id: string, pinned: boolean): [boolean, string | null] {
    const [ok, reason] = TowerSave.setPin(id, pinned)
    if (!ok && reason) toast(reason, 'warn', 1.6)
    return [ok, reason]
  },

  /** 首页「无限爬塔」：第一次进塔直接开打第 1 层（巨锤免费试用），之后先到整备 */
  enterFromHome(): void {
    if (!active_ && Tower.isFirstEntry()) {
      Tower.requestStartFloor(1, { deferLoad: true })
      return
    }
    Tower.enter()
  },

  /** 进塔（先开整备面板） */
  enter(floorOverride?: number | null): void {
    if (!active_) {
      if (cb_.onBeforeEnter) cb_.onBeforeEnter()
      stateSnapshot_ = TowerSave.snapshotAndEnter(env.state, env.run)
      active_ = true
      floorLoaded_ = false
      prepReturnPhase_ = null
      lastWinCardInfo_ = null
      lastFailCardInfo_ = null
    } else {
      TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    }
    if (floorOverride != null) {
      const target = max(1, floor(floorOverride))
      if (target !== TowerSave.data.floor) {
        TowerSave.data.consecFails = 0
        TowerSave.data.floor = target
        overdrive_ = null
        overdriveTrialWeapon_ = null
      }
    }
    TowerSave.data.floor = max(1, floor(TowerSave.data.floor ?? 1))
    Tower.openPrep()
  },

  /** 真正加载并开始打第 N 层 */
  startFloor(floorOverride?: number | null, opts?: any): void {
    opts = opts || {}
    env.clearToast() // 原版 1.0.30
    if (pendingLoad_) {
      pendingLoad_ = null
      env.setLoading(false)
    }
    if (!active_) {
      if (cb_.onBeforeEnter) cb_.onBeforeEnter()
      stateSnapshot_ = TowerSave.snapshotAndEnter(env.state, env.run)
      active_ = true
    }
    settleUnfinishedRun(null)
    let n = floorOverride ?? TowerSave.data.floor ?? 1
    n = max(1, floor(n))
    if (floorOverride != null && n !== loadedFloor_ && n !== TowerSave.data.floor) {
      TowerSave.data.consecFails = 0
      overdrive_ = null
    }
    TowerBuffs.ensureSegment(n)
    TowerSave.pruneEndless(n)
    TowerSave.data.floor = n
    loadedFloor_ = n
    lastPlayedFloor_ = n
    floorLoaded_ = true
    floorEarned_ = 0
    elapsed_ = 0.0
    floatBusyUntil_ = 0.0
    lowTimeWarned_ = false
    revivedThisRun_ = false
    pendingFailEnd_ = false
    lastFailTimeS_ = 0
    prepReturnPhase_ = null
    lastWinCardInfo_ = null
    lastFailCardInfo_ = null
    runWeapon_ = null
    pendingFloorStart_ = null
    currentAffixDefs_ = []
    currentAffixes_ = []
    totalClearedBonus_ = 0
    lastWinTotalGain_ = 0
    winFreeUpUsed_ = false
    hammerHits_ = 0
    overdriveTrialWeapon_ = null
    buffOffer_ = null

    // 激活战前助推（只认备给本层的）
    let odStarted: string | null = null
    if (overdrive_ && overdrive_.armedForFloor === n) {
      overdrive_.active = true
      if (overdrive_.kind === 'frenzy') {
        overdrive_.remain = 30.0
        odStarted = 'frenzy'
      } else if (overdrive_.kind === 'trial' && overdrive_.toolId) {
        overdriveTrialWeapon_ = overdrive_.toolId
        odStarted = 'trial'
      }
    } else {
      overdrive_ = null
    }

    TowerSave.coinFrac = 0.0
    TowerSave.data.stats.plays = (TowerSave.data.stats.plays ?? 0) + 1

    env.ads.resetContract()
    const tempSet = tempWeaponSet()[0]
    TowerSave.syncToState(env.state, env.run, tempSet)
    phase_ = 'play'
    TowerSave.save()
    env.onTitleEvent({ type: 'start', floor: n, kind: TowerTune.kind(n) }) // 233 版：爬塔称号（Boss 连斩「一次打过」）

    const [def, meta] = Tower.buildContractDef(n)
    currentAffixDefs_ = def.affixes || []
    currentAffixes_ = currentAffixDefs_.map(a => a.id)
    currentSpecial_ = def.special ?? null
    const hpMul = Tower.hpMul(n)
    if (cb_.onCloseAll) cb_.onCloseAll()

    const isWholeMap = meta.map === 'park' || meta.map === 'town'
    const seg = TowerSave.segmentOf(n)
    const ckey = clearedRegionKey(n, meta.map)
    const canReuse = isWholeMap && worldMapKind_ === meta.map && worldSegment_ === seg && worldClearedKey_ === ckey
      && cb_.CanSwitchPlot != null && cb_.CanSwitchPlot(meta.srcNo) === true
    const walkTransit = canReuse && opts.walkTransit === true

    if (opts.deferLoad === true && !canReuse && (isWholeMap || meta.map === 'lot')) {
      transit_ = null
      if (cb_.onTransitChanged) cb_.onTransitChanged(false)
      pendingLoad_ = { floor: n, def, hpMul, meta, odStarted, frames: 2 }
      if (cb_.onLoadingStart) cb_.onLoadingStart()
      env.setLoading(true, '搬运中…')
      return
    }
    finishFloorStart(n, def, hpMul, meta, odStarted, canReuse, walkTransit)
  },

  /** 局内每帧：爬塔时间、过图行走、狂暴倒计时、剩 15 秒提示、定时落盘 */
  tick(dt: number): void {
    if (!active_) return
    if (pendingLoad_) {
      pendingLoad_.frames = pendingLoad_.frames - 1
      if (pendingLoad_.frames <= 0) {
        const pl = pendingLoad_
        pendingLoad_ = null
        finishFloorStart(pl.floor, pl.def, pl.hpMul, pl.meta, pl.odStarted, false, false)
        env.setLoading(false)
      }
      TowerSave.tick(dt)
      return
    }
    if (phase_ === 'play' && !env.ads.isBusy() && !env.isModalOpen()) {
      if (transit_) {
        let near = false
        if (transit_.region && cb_.IsInRegion) near = cb_.IsInRegion(transit_.region, 10.0)
        else if (cb_.IsNearTargetPlot) near = cb_.IsNearTargetPlot(transit_.srcNo)
        if (near) {
          Tower.finishTransitOnAction()
        } else {
          transit_.timer = transit_.timer + dt
          if (!transit_.shown && transit_.timer >= 3.0) {
            transit_.shown = true
            if (cb_.onTransitChanged) cb_.onTransitChanged(true)
          }
        }
      } else if (!Tower.isPaused()) {
        elapsed_ = elapsed_ + dt
        TowerSave.data.stats.playSec = (TowerSave.data.stats.playSec ?? 0) + dt
        if (overdrive_ && overdrive_.active && overdrive_.kind === 'frenzy') {
          overdrive_.remain = overdrive_.remain - dt
          if (overdrive_.remain <= 0) {
            overdrive_ = null
            toast('狂暴结束', 'white', 1.6)
          }
        }
        const C = env.contract
        if (C.working() && !lowTimeWarned_ && C.timeLeft > 0 && C.timeLeft <= TowerTune.LOW_TIME_WARN) {
          lowTimeWarned_ = true
          toast('还剩15秒！', 'warn', 2.0)
        }
      }
    }
    TowerSave.tick(dt)
  },

  /** 顶部爬塔条的短标签（≤10 字）：[文字或 null, ok] */
  hudSpecialText(): [string | null, boolean] {
    const fit10 = (s: string | null | undefined, fallback: string | null): string | null => {
      if (!s || s === '') return null
      if (utf8Count(s) <= 10) return s
      return fallback
    }
    if (Tower.isFrenzyActive() && overdrive_) return [`狂暴 ${max(1, Math.ceil(overdrive_.remain))}s`, true]
    const n = Tower.displayFloor()
    const meta = TowerTune.floorMeta(n)
    if (meta.kind === 'gold_rush') return ['黄金屋·金币×2', true]
    if (meta.kind === 'fragile') return ['极脆层·1血全碎', true]
    const fails = TowerSave.data.consecFails ?? 0
    const weakenPct = floor((1.0 - TowerTune.weakenMul(fails, n)) * 100 + 0.5)
    const affText = TowerTune.formatAffixesShort(currentAffixDefs_)
    if (weakenPct > 0) return [`疲软-${weakenPct}%`, true]
    const cdef = env.contract.def
    if (cdef && cdef.special === 'precision') {
      if (affText !== '') {
        const comb = fit10('保留·' + affText, null)
        if (comb) return [comb, false]
      }
      return ['保留楼勿碰', false]
    }
    if (affText !== '') {
      const a0 = currentAffixDefs_[0]
      return [fit10(affText, a0 ? (a0.hud ?? a0.name) : ''), true]
    }
    if (meta.kind === 'boss') return ['首领层', false]
    if (meta.kind === 'elite') return ['精英层', false]
    return [null, true]
  },

  buffOffer(): TowerBuffOffer | null { return buffOffer_ },

  /** 选三选一的卡（replaceSlot 1..4）：[ok, 新等级] */
  pickBuff(id: string, replaceSlot?: number | null): [boolean, number] {
    if (!buffOffer_ || buffOffer_.picked != null) return [false, 0]
    const [ok, lv] = TowerBuffs.pick(id, replaceSlot, buffOffer_.targetSegment)
    if (ok) {
      buffOffer_.picked = id
      Tower.trackBuffPick(id, lv, buffOffer_.rerolled === true)
    }
    return [ok, lv]
  },

  /** 看视频换一批（tower_reroll；每张卡一次）；cb(ok, 'ok' | 'used' | 'stale' | 'cancel' | 'nofill', offer) */
  watchReroll(cb?: ((ok: boolean, reason: string, offer: TowerBuffOffer | null) => void) | null): void {
    const offer = buffOffer_
    if (!offer || offer.rerolled || offer.picked != null) {
      if (cb) cb(false, 'used', offer)
      return
    }
    env.ads.show('tower_reroll', (ok, reason) => {
      if (buffOffer_ !== offer) {
        if (cb) cb(false, 'stale', buffOffer_)
        return
      }
      if (ok) {
        offer.rerolled = true
        offer.rerollCount = (offer.rerollCount ?? 0) + 1
        const excl = (offer.cards || []).map(c => c.id)
        offer.cards = TowerBuffs.rollChoices(offer.floor, offer.rerollCount, excl)
        Tower.trackBuffReroll(TowerTune.kind(offer.floor))
        if (cb) cb(true, 'ok', offer)
      } else if (env.ads.isUserCancel(reason)) {
        if (cb) cb(false, 'cancel', offer)
      } else {
        // 除用户中途关闭外一律按无填充处理，不扣换批次数
        if (cb) cb(false, 'nofill', offer)
      }
    }, { contract: 'tower_f' + offer.floor })
  },

  /** 通关达标 */
  onReached(_fromGoldTimeout?: boolean): void {
    if (!active_ || phase_ !== 'play') return
    flushPendingFloorStart()
    phase_ = 'win'
    transit_ = null
    if (cb_.onTransitChanged) cb_.onTransitChanged(false)
    const f = lastPlayedFloor_
    const meta = TowerTune.floorMeta(f)
    const kind = TowerTune.kind(f)
    const endWeapon = runWeapon_ ?? overdriveTrialWeapon_ ?? env.state.tool ?? TowerSave.data.equipped ?? 'sledge'
    const failsBefore = TowerSave.data.consecFails ?? 0 // 233 版：爬塔称号「一次打过」（清零前取）
    TowerSave.data.consecFails = 0
    overdrive_ = null
    overdriveTrialWeapon_ = null
    if (worldMapKind_ && meta.srcNo != null) {
      TowerSave.markCleared(worldClearedKey_ ?? clearedRegionKey(f, worldMapKind_), meta.srcNo)
      if (cb_.onPlotCleared) cb_.onPlotCleared(meta.srcNo)
    }
    // 通关后清本层复活与战前助推记录（保留 Boss 双倍记录）
    const fk = String(f)
    if (TowerSave.data.adUsed && TowerSave.data.adUsed[fk]) {
      delete TowerSave.data.adUsed[fk].revive
      delete TowerSave.data.adUsed[fk].overdrive
    }
    if (f > (TowerSave.data.best ?? 0)) {
      TowerSave.data.best = f
      env.onTowerFloor(f)
    }
    let rawBonus = TowerTune.clearBonus(f, Tower.skillLevel('fortune'))
    const cdef = env.contract.def
    const sp = cdef ? cdef.special : null
    if (sp === 'topple' || sp === 'sequence') {
      const ok = env.contract.toppled === 'zone' || env.contract.seqDone === true
      rawBonus = max(1, floor(rawBonus * (ok ? 1.4 : 0.7) + 0.5))
    }
    totalClearedBonus_ = TowerSave.addCoins(rawBonus)
    lastWinTotalGain_ = floorEarned_ + totalClearedBonus_
    env.state.coins = TowerSave.data.coins

    // Boss 层通关直接送 1 次免费升级（不看视频、不计每日上限）
    let bossFreeGranted = false
    if (kind === 'boss') bossFreeGranted = TowerSave.addFreeUp(1) > 0

    // 精英 / Boss 层（每 5 层）生成工地三选一；区段末 Boss（20/40/60/80）计入下一区段
    if (kind === 'elite' || kind === 'boss' || f % 5 === 0) {
      const seg = TowerSave.segmentOf(f)
      buffOffer_ = {
        floor: f,
        segment: seg,
        targetSegment: f % 20 === 0 ? seg + 1 : seg,
        rerolled: false,
        rerollCount: 0,
        picked: null,
        cards: TowerBuffs.rollChoices(f, 0, null),
      }
    } else {
      buffOffer_ = null
    }

    const nextFloor = f + 1
    TowerSave.data.floor = nextFloor
    TowerSave.pruneEndless(nextFloor)
    TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    TowerSave.save()

    pendingFailEnd_ = false
    runWeapon_ = null
    TowerGrowth.floorEnd({ result: 'win', time_s: floor(elapsed_ + 0.5), coins: lastWinTotalGain_, weapon: endWeapon, revived: revivedThisRun_ })

    hooks.sfx('coin_ding')
    env.clearToast()
    lastWinCardInfo_ = refreshWinCardFields({
      floor: f,
      nextFloor,
      kind,
      earned: floorEarned_,
      bonus: totalClearedBonus_,
      totalGain: lastWinTotalGain_,
      atM1Cap: false,
      firstCampaignClear: f === TowerTune.M1_MAX_FLOOR,
      bossFreeGranted,
    })
    lastFailCardInfo_ = null
    // 233 版：爬塔称号（通关第 N 层 / Boss 连斩 / 塔中快手 / 黄金屋常客）
    const tdef = env.contract.def
    env.onTitleEvent({
      type: 'clear', floor: f, kind, boss: kind === 'boss', firstTry: failsBefore === 0 && !revivedThisRun_, revived: revivedThisRun_,
      timeLeft: max(0, Number(env.contract.timeLeft) || 0), timeLimit: (tdef && Number(tdef.time)) || 0,
    })
    if (cb_.onShowWin) cb_.onShowWin(lastWinCardInfo_)
  },

  /** 倒计时耗尽（黄金屋不败：直接算通关） */
  onTimeout(): void {
    if (!active_ || phase_ !== 'play') return
    flushPendingFloorStart()
    const f = lastPlayedFloor_
    if (TowerTune.kind(f) === 'gold_rush') {
      Tower.onReached(true)
      return
    }
    phase_ = 'fail'
    runWeapon_ = runWeapon_ ?? overdriveTrialWeapon_ ?? env.state.tool ?? TowerSave.data.equipped ?? 'sledge'
    pendingFailEnd_ = true
    lastFailTimeS_ = floor(elapsed_ + 0.5)
    overdrive_ = null
    overdriveTrialWeapon_ = null
    TowerSave.data.consecFails = (TowerSave.data.consecFails ?? 0) + 1
    TowerSave.data.stats.fails = (TowerSave.data.stats.fails ?? 0) + 1
    TowerSave.syncToState(env.state, env.run, tempWeaponSet()[0])
    TowerSave.save()

    env.clearToast()
    const fails = TowerSave.data.consecFails ?? 0
    const nextSuper = Tower.nextLockedSuperWeapon()
    lastFailCardInfo_ = {
      floor: f,
      earned: floorEarned_,
      consecFails: fails,
      weakenPct: floor((1.0 - TowerTune.weakenMul(fails, f)) * 100 + 0.5),
      canRevive: Tower.canRevive(f),
      canOverdrive: fails >= 1 && !TowerSave.adUsed(f, 'overdrive'),
      nextSuper,
    }
    lastWinCardInfo_ = null
    env.onTitleEvent({ type: 'fail', floor: f, kind: TowerTune.kind(f) }) // 233 版：爬塔称号（Boss 连斩断掉）
    if (cb_.onShowFail) cb_.onShowFail(lastFailCardInfo_)
  },

  canRevive(floorNo?: number | null): boolean {
    const f = floorNo ?? lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    if (revivedThisRun_) return false
    if (TowerSave.adUsed(f, 'revive')) return false
    return env.ads.canShow('tower_revive')
  },

  /** 看视频续时 30 秒（tower_revive） */
  watchRevive(cb?: AdCb): boolean {
    const f = lastPlayedFloor_ ?? TowerSave.data.floor ?? 1
    if (!Tower.canRevive(f)) {
      toast('暂时没有视频', 'warn', 2.0)
      if (cb) cb(false, 'unavailable')
      return false
    }
    env.ads.trackOffer('tower_revive', 'tower_f' + f)
    return env.ads.show('tower_revive', (ok, reason) => {
      if (ok) {
        revivedThisRun_ = true
        pendingFailEnd_ = false
        prepReturnPhase_ = null
        lastFailCardInfo_ = null
        TowerSave.markAdUsed(f, 'revive')
        lowTimeWarned_ = false
        phase_ = 'play'
        if (cb_.onHideCards) cb_.onHideCards()
        env.contract.extendTime(TowerTune.REVIVE_SECONDS)
        hooks.sfx('coin_ding')
        toast('续时30秒！', 'good', 2.2)
        TowerSave.save()
        TowerGrowth.markRevived()
        TowerGrowth.revive(f)
      } else {
        toast(adFailText(reason, '没看完，没扣次数'), 'warn', 2.0)
      }
      if (cb) cb(ok, reason)
    }, { contract: 'tower_f' + f })
  },

  retryFloor(opts?: any): void {
    if (!active_) return
    Tower.startFloor(lastPlayedFloor_ ?? TowerSave.data.floor ?? 1, opts)
  },

  nextFloor(opts?: any): void {
    if (!active_) return
    const f = TowerSave.data.floor ?? 1
    const meta = TowerTune.floorMeta(f)
    const guide = Tower.getPreFloorStarterGuide(f)
    if (guide) {
      phase_ = 'prep'
      if (cb_.onStarterGuide) cb_.onStarterGuide(guide)
      return
    }
    const nextSeg = TowerSave.segmentOf(f)
    const nextKey = clearedRegionKey(f, meta.map)
    Tower.startFloor(f, {
      walkTransit: worldMapKind_ != null && worldMapKind_ === meta.map && worldSegment_ === nextSeg && worldClearedKey_ === nextKey,
      deferLoad: !!(opts && opts.deferLoad === true),
    })
  },

  trackBuffReroll(kind: string) {
    return TowerGrowth.reroll(lastPlayedFloor_ ?? TowerSave.data.floor ?? 1, kind)
  },

  trackBuffPick(buffId: string, lv: number, rerolled: boolean) {
    return TowerGrowth.buffPick(lastPlayedFloor_ ?? TowerSave.data.floor ?? 1, buffId, lv, rerolled)
  },

  openPrep(): void {
    if (!active_) {
      Tower.enter()
      return
    }
    if (phase_ !== 'prep') prepReturnPhase_ = phase_
    if (phase_ === 'fail' && pendingFailEnd_) settleUnfinishedRun('lose')
    phase_ = 'prep'
    TowerGrowth.page('爬塔·整备', 'lobby')
    if (cb_.onOpenPrep) cb_.onOpenPrep()
  },

  closePrep(): void {
    if (!active_) return
    const ret = prepReturnPhase_
    prepReturnPhase_ = null
    if (!floorLoaded_ || ret === 'idle') {
      Tower.exit()
      return
    }
    if (ret === 'win') {
      phase_ = 'win'
      TowerGrowth.page('爬塔·结算', 'settlement')
      if (cb_.onClosePrep) cb_.onClosePrep()
      if (cb_.onShowWin && lastWinCardInfo_) {
        refreshWinCardFields(lastWinCardInfo_)
        cb_.onShowWin(lastWinCardInfo_)
      }
      return
    } else if (ret === 'fail') {
      phase_ = 'fail'
      TowerGrowth.page('爬塔·结算', 'settlement')
      if (cb_.onClosePrep) cb_.onClosePrep()
      if (cb_.onShowFail && lastFailCardInfo_) {
        const f = lastFailCardInfo_.floor ?? lastPlayedFloor_
        const fails = TowerSave.data.consecFails ?? 0
        lastFailCardInfo_.canRevive = Tower.canRevive(f) && TowerGrowth.hasRun()
        lastFailCardInfo_.canOverdrive = fails >= 1 && !TowerSave.adUsed(f, 'overdrive')
        lastFailCardInfo_.nextSuper = Tower.nextLockedSuperWeapon()
        cb_.onShowFail(lastFailCardInfo_)
      }
      return
    }
    phase_ = 'play'
    TowerGrowth.page('爬塔·拆楼', 'gameplay')
    if (cb_.onClosePrep) cb_.onClosePrep()
  },

  /** 选别的已解锁楼层（离开卡关层清连败） */
  selectFloor(floorNo: number): void {
    floorNo = max(1, floor(floorNo))
    if (floorNo !== TowerSave.data.floor) {
      TowerSave.data.consecFails = 0
      TowerSave.data.floor = floorNo
      overdrive_ = null
      overdriveTrialWeapon_ = null
      TowerSave.save()
    }
  },

  /** 退塔回首页（恢复合同 State 快照） */
  exit(): void {
    if (!active_) return
    env.clearToast() // 原版 1.0.30
    if (cb_.onBeforeExit) cb_.onBeforeExit()
    settleUnfinishedRun(null)
    active_ = false
    phase_ = 'idle'
    floorLoaded_ = false
    worldMapKind_ = null
    worldSegment_ = null
    worldClearedKey_ = null
    transit_ = null
    pendingLoad_ = null
    pendingFloorStart_ = null
    env.setLoading(false)
    buffOffer_ = null
    currentAffixDefs_ = []
    currentAffixes_ = []
    currentSpecial_ = null
    pendingFailEnd_ = false
    prepReturnPhase_ = null
    lastWinCardInfo_ = null
    lastFailCardInfo_ = null
    runWeapon_ = null
    overdrive_ = null
    overdriveTrialWeapon_ = null
    hammerHits_ = 0
    TowerSave.save()
    TowerSave.restoreState(env.state, env.run, stateSnapshot_)
    stateSnapshot_ = null
    if (cb_.onRestoreMode) cb_.onRestoreMode()
  },

  /** 进程退出 / 页面关闭时落盘并还原 */
  onStop(): void {
    pendingLoad_ = null
    pendingFloorStart_ = null
    transit_ = null
    env.clearToast() // 原版 1.0.30
    env.setLoading(false)
    if (active_) {
      settleUnfinishedRun(null)
      worldMapKind_ = null
      worldSegment_ = null
      worldClearedKey_ = null
      buffOffer_ = null
      currentAffixDefs_ = []
      currentAffixes_ = []
      currentSpecial_ = null
      pendingFailEnd_ = false
      prepReturnPhase_ = null
      lastWinCardInfo_ = null
      lastFailCardInfo_ = null
      runWeapon_ = null
      overdrive_ = null
      overdriveTrialWeapon_ = null
      TowerSave.save()
      TowerSave.restoreState(env.state, env.run, stateSnapshot_)
      stateSnapshot_ = null
      active_ = false
    }
  },

  /** 当前层的固有规则（special；precision / topple / sequence / blast） */
  currentSpecial(): string | null { return currentSpecial_ },
  lastWinCardInfo(): any { return lastWinCardInfo_ },
  lastFailCardInfo(): any { return lastFailCardInfo_ },
  elapsed(): number { return elapsed_ },
  floorEarned(): number { return floorEarned_ },

  /** 测试用：回到模块刚加载的状态（不动 TowerSave） */
  _resetForTest(): void {
    active_ = false; phase_ = 'idle'; floorLoaded_ = false; loadedFloor_ = 0; lastPlayedFloor_ = 1; floorEarned_ = 0; elapsed_ = 0
    floatBusyUntil_ = 0; lowTimeWarned_ = false; revivedThisRun_ = false; totalClearedBonus_ = 0; lastWinTotalGain_ = 0; winFreeUpUsed_ = false
    hammerHits_ = 0; currentAffixDefs_ = []; currentAffixes_ = []; currentSpecial_ = null; worldMapKind_ = null; worldSegment_ = null
    worldClearedKey_ = null; transit_ = null; pendingLoad_ = null; pendingFloorStart_ = null; buffOffer_ = null; pendingFailEnd_ = false
    lastFailTimeS_ = 0; prepReturnPhase_ = null; lastWinCardInfo_ = null; lastFailCardInfo_ = null; runWeapon_ = null; affixesProvider_ = null
    starterGuided_ = {}; overdrive_ = null; overdriveTrialWeapon_ = null; stateSnapshot_ = null; cb_ = {}
  },
}
