// 视图构建器：原版 Lua 界面模块（Hud / Home / Shop / Board / PauseMenu / Settings / AchievePanel / ShortPanel / CratePanel /
// Training / TouchPad）里「拼数据」的那一半，移植成纯函数，返回 ui/view.ts 的类型，喂给 DOM 界面（ui/DomUi.ts）。
//
// 约定：
// - 不 import 'cc'、不碰 DOM：直接读 game/ 下的单例（State / Run / Contract / Records / AdService / AdOffers / Training …）。
// - 除了注明的（padLayoutToState 写存档），都不改游戏状态、不记埋点。原版在打开面板时顺手记的「露出」埋点
//   （Shop.NoteFreeOffer、ShortPanel.Open → TrackGapOffer、AdOffers.OfferSupply …）由主循环在打开那一刻调，见各函数注释。
// - 数值、文案从 game/ 的模块和 game/data/* 取；原版界面代码里写死的中文文案照抄，注明出处行。
// - 每个函数头写「≈ 原版 Xxx.lua 第 N 行 函数名」；原版的 bug / 怪处照搬，标【原版如此】。
import type {
  AchieveView, BoardChapterView, BoardContractView, BoardView, BoostCardView, BriefToolView, BriefView, BuffView, CatalogSegView,
  ContractBarView, CrateOfferView, HomeView, OvertimeView, PadKey, PadLayout, PadSlot, PauseView, RecordContractView, RecordRecentView,
  RecordsView, ResultView, SettingsView, ShopToolView, ShopUpgradeView, ShopView, ShortView, TitleView, ToolSlotView, ToolStatsView,
  TrainingView, UiTarget,
} from '../ui/view'
import { Achieve } from '../game/achieve'
import { AdOffers, AdService, PLACEMENTS, type SupplyInfo } from '../game/ads'
import { Buffs } from '../game/buffs'
import { CFG, CONTRACT_ORDER, CONTRACTS, TOOLS, UPGRADES, type ContractDef, type ToolDef, sortByPower, toolDef } from '../game/config-fn'
import { Contract, type ContractResult } from '../game/contract'
import type { BoostInfo, OfferInfo } from '../game/crates'
import { Flow } from '../game/flow'
import { formatNum, formatTime } from '../game/hooks'
import { RARITY_NAMES, Records, TITLE_CATEGORIES, TITLE_DEFS, towerLoopOf, type StateView } from '../game/records'
import { Run } from '../game/run'
import { State } from '../game/state'
import { Training, type TrainCard } from '../game/training'
import { Upkeep } from '../game/upkeep'
import { Prefs } from './prefs'
import { Tower } from '../game/tower/tower'
import { homeTowerSub, towerToolbarIds, towerToolbarView } from './tower-views'

// ============================================================================ 常量（原版界面里写死的）
/** 版本号（≈ Settings.lua 第 20 行 Settings.VERSION；233 版从 1.0.0 起，和 package.json 的 version 保持一致） */
export const GAME_VERSION = '1.0.0'

/** 乙方公司名（≈ Hud.lua 第 736 行 Hud.COMPANY；ui/home.ts 也有一份同样的 COMPANY） */
export const COMPANY = '砸墙拆除工程队'

/** 底部工具栏最多几格（≈ Hud.lua 第 56 行 MAX_SLOTS） */
export const MAX_SLOTS = 9

/** 工具栏 / 合同书上的短名（≈ Hud.lua 第 194 行 SHORT_TOOL；ui/dom.ts 也有一份） */
const SHORT_TOOL: Record<string, string> = {
  fist: '手套', hammer: '羊角锤', crowbar: '撬棍', sledge: '大锤',
  drill: '电锤', jackhammer: '风镐', cutter: '切割机', excavator: '挖掘机',
  dynamite: '炸药', shears: '液压剪', longarm: '长臂机', ball: '铁球车',
  vac_basic: '吸渣机', vac_mid: '旋风炮', vac_pro: '黑洞炮',
  ad_pulse: '脉冲钻', ad_rocket: '火箭筒', ad_plasma: '蓝焰炮',
}

/** 合同板章页签短名（≈ Board.lua 第 49 行 SHORT） */
const BOARD_SHORT = ['一 · 单栋', '二 · 片区', '三 · 大楼', '四 · 厂区', '五 · 小镇']
/** 合同板页签数（≈ Board.lua 第 176 行 `for ch = 1, 5`：固定 5 章，没合同的章显示「敬请期待」） */
const BOARD_CHAPTERS = 5
/** 合同卡上「主力 X」的短名（≈ Board.lua 第 83 行） */
const BOARD_REQ_SHORT: Record<string, string> = { excavator: '挖掘机', longarm: '长臂机', ball: '铁球车' }

/** 工具档位名（≈ Shop.lua 第 22 行 GRADE_NAME；金色箱弹窗 crates.ts 也用同一套） */
export const GRADE_NAME = ['手工', '电动', '机械', '神装']
/** 图鉴 7 段的叫法（≈ Shop.lua 第 24 行 SEG_NAME） */
const SEG_NAME = ['新手', '电动入门', '钢混', '挖掘机', '长臂', '铁球', '神装']
/** 工具棚网格最多几张卡（≈ Shop.lua 第 25 行 MAX_CARDS） */
const MAX_CARDS = 9

/** 触控面板按键（≈ TouchPad.lua 第 21 行 KEYS；原版 4b7df89 去掉了「切换」、2bf27d7 加了「技能」）与大小 / 透明度范围（第 26–27 行） */
const PAD_KEYS: PadKey[] = ['stick', 'hit', 'loop', 'blast', 'jump', 'skill']
const PAD_SIZE_MIN = 0.6
const PAD_SIZE_MAX = 1.6
const PAD_ALPHA_MIN = 0.3

// ============================================================================ 小工具（原版 Hud 的拼字函数）
/** 千分位整数（≈ Hud.lua 第 171 行 fmt / Hud.Format） */
export { formatNum, formatTime }

/** 百分比整数（≈ Hud.lua 第 1711 行 pct） */
function pct(v: number): number {
  return Math.floor(v * 100 + 0.5)
}

/** 「3 分钟」「3 分 20 秒」（≈ Hud.lua 第 1692 行 Hud.FormatDuration） */
export function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60)
  const s = Math.floor(secs % 60)
  if (s === 0) return `${m} 分钟`
  return `${m} 分 ${s} 秒`
}

/** 合同在合同板上的序号（第几单；不在合同板上的——训练场——是 0）≈ Hud.lua 第 1718 行 Hud.ContractIndex */
export function contractIndex(id: string): number {
  return CONTRACT_ORDER.indexOf(id) + 1
}

/** 工具全名（≈ Hud.lua 第 1770 行 toolName） */
function toolName(id: string): string {
  const d = toolDef(id)
  return d ? d.name : id
}

/** 工具短名（≈ Hud.lua 第 284 行 `SHORT_TOOL[def.id] or def.name`） */
export function shortToolName(id: string): string {
  return SHORT_TOOL[id] || toolName(id)
}

/** 章名（Config.Chapters 按章号） */
function chapterName(ch: number): string {
  const list = CFG.Chapters as { id: number; name: string }[]
  const c = list.find(x => x.id === ch) || list[ch - 1]
  return c ? c.name : ''
}

/** 合同书「推荐工具」（≈ Hud.lua 第 1778 行 Hud.RecommendText；界面 docs.ts 用 BriefView 的素材自己拼，这里给主循环 / 测试用） */
export function recommendText(def: ContractDef): string {
  const entry = Run.entry(def)
  const mainId = Run.mainTool(def)
  const others: string[] = []
  for (const id of Run.toolIds(def)) if (id !== entry && id !== mainId) others.push(toolName(id))
  let s = `开工带「${toolName(entry)}」`
  if (mainId) {
    s += `；本段主力「${toolName(mainId)}」${def.reqTool === mainId ? '（这单的硬骨头靠它：不用开工前买，单内卖渣攒钱买）' : '（单内卖渣攒钱买）'}`
  }
  if (others.length > 0) s += '；另有 ' + others.join('、')
  return s + '。'
}

/** 跨合同存档给称号判定用（不依赖 flow.ts 里 setStateView 的时序） */
function stateView(): StateView {
  return { stats: State.stats, contracts: State.contracts, tutorialDone: State.tutorialDone }
}

// ============================================================================ 底部工具栏（Hud.lua）
/**
 * 这一单工具栏上从左到右的工具 id（数字键 1–9 对应）≈ Hud.lua 第 306 行 Hud.ToolbarIds(allowBlast) / 第 326 行 Hud.ToolbarOrder：
 * 本段窗口、炸药（爆破单 / 训练场第 13 站起）、本单试用的武器（临时多一格），最多 9 格；
 * 原版 4b7df89 起从左到右按破坏力从低到高排（Config.SortByPower：炸药在武器后面、吸渣机最右），先截 9 格再排（同原版）。
 * allowBlast 不给 = Flow.blastAllowed()（≈ main.lua 第 541 行 blastAllowed，第 2794 行传进 Hud.Update）。
 */
export function toolbarIds(allowBlast: boolean = Flow.blastAllowed()): string[] {
  if (Tower.active()) return towerToolbarIds(allowBlast) // 原版 2bf27d7 Hud.ToolbarIds 爬塔分支
  const out: string[] = []
  const seen: Record<string, boolean> = {}
  for (const id of Run.toolIds()) {
    if (id !== 'dynamite' || allowBlast) {
      out.push(id)
      seen[id] = true
    }
  }
  if (allowBlast && !seen.dynamite) {
    out.push('dynamite')
    seen.dynamite = true
  }
  const trial = State.trialTool
  if (trial && !seen[trial]) out.push(trial)
  while (out.length > MAX_SLOTS) out.pop()
  return sortByPower(out)
}

/**
 * 工具栏每一格 ≈ Hud.lua 第 1385–1408 行（Hud.Update 里的工具栏）：
 * 能拿的（炸药看许可、其余 State.HasTool）usable，手里那把 active；没买的 locked，标本单价格（Run.ToolPrice），本单资金买得起 canBuy；
 * 金色箱试用的 trial。curTool = 手上实际拿的那把（原版 `tool and tool.id or State.tool`，main.lua 第 2793 行）。
 * coins / allowBlast 不给就读 State.coins / Flow.blastAllowed()。
 */
export function toolbarView(curTool: string, coins: number = State.coins, allowBlast: boolean = Flow.blastAllowed()): ToolSlotView[] {
  if (Tower.active()) return towerToolbarView(curTool, allowBlast)
  const out: ToolSlotView[] = []
  for (const id of toolbarIds(allowBlast)) {
    const def = State.toolDef(id)
    if (!def) continue
    const usable = (def.blastOnly === true && allowBlast) || State.hasTool(id)
    const active = usable && curTool === id
    const price = !usable ? (Run.toolPrice(id) ?? null) : null
    const canBuy = price !== null && price > 0 && coins >= price
    out.push({
      id, name: shortToolName(id), state: active ? 'active' : usable ? 'usable' : 'locked',
      price, canBuy, trial: State.isTrialTool(id),
    })
  }
  return out
}

/**
 * 右上「升级」红点 ≈ Hud.lua 第 1427–1436 行（State.CanAffordSomething：本单资金买得起本段工具 / 工具等级 / 通用升级）。
 * 原版每 0.25 秒才算一次（v2_.affordT），主循环想省可以照样节流。
 */
export function upgradeDot(): boolean {
  return State.canAffordSomething()
}

/**
 * 左上金币下面那一行：手上这把工具花多少耗材 ≈ 原版 0d4b045 Hud.CostLine(def, freeAll)。返回 [文字, 种类]
 * （power / fuel / explosive / free / none，界面按种类着色）；freeAll = 免耗材道具 / 广告「免耗材 3 分钟」生效中（Buffs.FreeUpkeep）
 */
export function costLine(def: ToolDef | null | undefined, freeAll: boolean): [string, 'power' | 'fuel' | 'explosive' | 'free' | 'none'] {
  if (!def) return ['', 'none']
  const u = def.upkeep
  if (!u) return [def.name + '：不花耗材', 'none']
  const name = (CFG.Upkeep.names as Record<string, string>)[u.kind] || '耗材'
  if (State.isTrialTool(def.id)) return [`${def.name}：${name}全免（试用武器）`, 'free']
  if (freeAll) return [`${def.name}：${name}全免（免耗材中）`, 'free']
  if (u.kind === 'explosive') return [`炸药：每包 ${formatNum(Upkeep.packPrice())}（引爆时扣）`, 'explosive']
  const per = u.per * Upkeep.scale()
  if (def.mode === 'auto' || def.mode === 'suck') {
    return [`${def.name}：${name} 约 ${formatNum(Math.max(1, Math.floor(per / (def.cooldown || 1) + 0.5)))}/秒`, u.kind as 'power' | 'fuel']
  }
  return [`${def.name}：${name} 每下 ${formatNum(Math.max(1, Math.floor(per + 0.5)))}`, u.kind as 'power' | 'fuel']
}

/** 左侧限时道具竖排（≈ Hud.lua 第 1597 行 Hud.SetBuffs，最多 6 个；数据就是 Buffs.list()） */
export function buffsView(): BuffView[] {
  return Buffs.list().slice(0, 6)
}

// ============================================================================ 合同条（Hud.UpdateContract + main.lua specialStatus / 底部提示）
/** 合同条特殊说明要读的场景状态（炸药、倒塌这些在场景里，主循环每帧填） */
export interface SpecialScene {
  /** 手机按键（「点「引爆」」/「按 F 引爆」） */
  mobile?: boolean
  /** 已贴炸药包数（Blast.Count）、已点火（Blast.Armed）、引信剩余秒（Blast.fuse） */
  blastCount?: number
  blastArmed?: boolean
  blastFuse?: number
  /** 一次最多贴几包（dynamiteDef().maxCharges；不给读工具表） */
  maxCharges?: number
  /** 这单起爆过（main.lua blasted_） */
  blasted?: boolean
  /** 分段起爆：正在贴第几组（Blast.group）、各组包数（Blast.GroupCounts：组号 → 包数）、组数上限（Blast.MAXGROUP） */
  group?: number
  groupCounts?: Record<number, number>
  maxGroup?: number
  /** 分段起爆的规定顺序（sequence.ts sequenceDescribe(seqTargets_)；空 = 「按规定顺序」） */
  seqOrder?: string
  /** 大地块定向倒塌：落进黄区的格数 / 倒下的总格数（main.lua toppleIn_ / toppleAll_） */
  toppleIn?: number
  toppleAll?: number
  /** 第一章水塔：正在倒的个数（Collapse.ToppleCount） */
  toppleCount?: number
}

/**
 * 合同条上的特殊验收说明 [文字, 绿 / 橙] ≈ main.lua specialStatus（没有特殊条件返回 [undefined, true]）。
 * 文案照原版 bbb1d77（≤10 字）：分段起爆不再写规定顺序和各组包数；保留建筑受损时整句换成「保留建筑受损N格」
 */
export function contractSpecial(s: SpecialScene = {}): [string | undefined, boolean] {
  const sp = Contract.special()
  const def = Contract.def
  if (!def) return [undefined, true]
  const dmg = Contract.protectedDamage
  if (sp === 'precision') {
    const who = def.level ? '保留建筑' : '隔壁楼'
    if (dmg === 0) return [who + '完好', true]
    return [`${who}受损${dmg}格`, false]
  } else if (sp === 'topple' && def.level) {
    const t = Contract.toppled
    let str: string
    if (t === undefined) {
      const all = s.toppleAll || 0
      str = all > 0 ? `在倒，落区${Math.floor(((s.toppleIn || 0) * 100) / all + 0.5)}%` : '砍断支撑，倒进落区'
    } else if (t === 'zone') {
      str = '倒进落区【达成】'
    } else {
      str = '倒偏了【未达】'
    }
    if (dmg > 0) str = `保留建筑受损${dmg}格`
    return [str, (t === undefined || t === 'zone') && dmg === 0]
  } else if (sp === 'bridge') {
    return ['先剪断连廊再拆楼', true]
  } else if (sp === 'sequence') {
    if (Contract.seqWrong) return ['起爆顺序错了', false]
    return [`分段起爆·贴第${s.group ?? 1}组`, true]
  } else if (sp === 'topple') {
    const t = Contract.toppled
    let str: string
    if (t === undefined) str = (s.toppleCount || 0) > 0 ? '水塔正在倒……' : '砸断朝路一侧支架'
    else if (t === 'zone') str = '倒进落区【达成】'
    else if (t === 'miss') str = '水塔倒偏了【未达】'
    else str = '原地塌了【未达】'
    if (dmg > 0) str = `保留建筑受损${dmg}格`
    return [str, (t === undefined || t === 'zone') && dmg === 0]
  } else if (sp === 'blast') {
    const count = s.blastCount || 0
    if (s.blasted && count === 0) return ['已起爆【达成】', true]
    if (s.blastArmed) return [`起爆倒计时${Math.max(0, s.blastFuse || 0).toFixed(1)}秒`, false]
    if (count > 0) {
      const max = s.maxCharges ?? (toolDef('dynamite')?.maxCharges as number | undefined) ?? 0
      return [`已贴${count}/${max}包`, true]
    }
    return [def.level ? '点「炸药」贴柱子' : '点「炸药」贴红叉', true]
  }
  return [undefined, true]
}

/**
 * 顶部合同条 ≈ main.lua 第 2804–2826 行 cinfo（Flow.contractHud）+ 特殊说明（contractSpecial）；没在干返回 null（合同条藏起来）。
 * 收起成一行看 Prefs.hudMini（HudView.contractMini），不在这里。
 */
export function contractBarView(s: SpecialScene = {}): ContractBarView | null {
  const h = Flow.contractHud()
  if (!h) return null
  const [special, specialOk] = contractSpecial(s)
  return {
    title: h.title, timeLeft: h.timeLeft, demolish: h.demolish, target: h.target,
    main: h.main ?? null, mainTarget: h.mainTarget ?? null, met: h.met, clear: h.clear, reached: h.reached,
    spent: h.spent ?? null, spentPower: h.spentPower, spentFuel: h.spentFuel, spentExplosive: h.spentExplosive, earned: h.earned,
    special: special || '', specialOk,
  }
}

/** 底部提示要读的场景状态 */
export interface HintScene {
  /** 站在粉碎机倒料圈里（Grinder.InRange） */
  inRange?: boolean
  /** 被砸晕（Player.Stunned） */
  stunned?: boolean
  /** 炸药点火了（Blast.Armed） */
  blastArmed?: boolean
  mobile?: boolean
  /** 有弹窗（Hud.IsModalOpen） */
  modal?: boolean
}

/** 底部提示条（HudView.hint）≈ main.lua 底部提示；没有返回 undefined。文案照原版 bbb1d77（≤10 字） */
export function hudHint(s: HintScene = {}): string | undefined {
  const towerOn = Tower.active() // 原版 2bf27d7：爬塔没有渣土袋、不出新手提示
  if (!towerOn && State.bagFull()) return '袋满了，去粉碎机'
  if (s.inRange && State.bag.count > 0) return '倒料中…'
  if (s.stunned) return '眼冒金星……'
  if (!towerOn && Flow.firstHintActive()) return Flow.FIRST_HINT
  if (s.blastArmed) return '快离炸点远点！'
  if (Contract.state === 'free' && !s.modal) return '自由拆，随便砸'
  return undefined
}

// ============================================================================ 首页（Home.lua）
/** 下一单：已解锁、还没验收合格的第一单；都做过了就是最后解锁的那单 ≈ Home.lua 第 86 行 Home.NextContract */
export function nextContract(): string {
  let last = CONTRACT_ORDER[0]
  for (const id of CONTRACT_ORDER) {
    if (State.contractUnlocked(id)[0]) {
      last = id
      const rec = State.contracts[id]
      if (!rec || (rec.stars || 0) === 0) return id
    }
  }
  return last
}

/** 第一次进游戏（新手训练没做完、一单都没验收过）≈ Home.lua 第 100 行 Home.IsFirstTime */
export function isFirstTime(): boolean {
  return !State.tutorialDone && State.completedCount() === 0
}

/**
 * 该不该问「要不要开始新手教程」≈ Home.lua 第 297 行 Home.ShouldAskTutorial（原版 bf6a7dc 新加）：
 * 新玩家（一单没验收、训练没做完）、首页主按钮不是「继续施工」、还没问过、没开「测试全开」。
 * 原版在 Home.Open 时按这个决定弹不弹、回答 / 关首页时藏；这里每次拼首页数据都算一遍（回答后 tutorialAsked 变真，自然就藏了）。
 */
export function shouldAskTutorial(mainMode: HomeView['mainMode']): boolean {
  return isFirstTime() && mainMode !== 'continue' && !State.tutorialAsked && !State.unlockAll
}

/**
 * 首页 ≈ Home.lua 第 223 行 Home.Refresh：
 *   有活在干（Contract.Working() 且有 def）→ continue「继续施工」：「#4 老公寓 · 拆除 37%」（训练场「新手训练场 · 接着练」）；
 *   第一次进游戏 → start「开始拆楼」：「第 1 单 · 路边小平房」；否则 → next「接下一单」：「#15 旧机关大院 · 价款 20,000」。
 * daily = 右下今日首单补给牌（AdOffers.ui.setDailyCrate 给的，原版 Home.SetDailyCrate）；点它原版等于点主按钮（AdOffers.lua 第 322 行
 * onClick = Home.PressMain）。dots.records = 称号墙有新称号（233 版新增；原版次按钮的红点建了但从不显示）。
 */
export function homeView(daily: { title: string; sub: string } | null): HomeView {
  const [rank] = State.rank()
  let mainMode: HomeView['mainMode']
  let contractId: string
  let mainSub: string
  const def = Contract.def
  if (Contract.working() && def) {
    mainMode = 'continue'
    contractId = def.id
    mainSub = def.special === 'training' ? '新手训练场 · 接着练' : `#${contractIndex(def.id)} ${def.name} · 拆除 ${pct(Contract.demolish())}%`
  } else if (isFirstTime()) {
    mainMode = 'start'
    contractId = CONTRACT_ORDER[0]
    const d = CONTRACTS[contractId]
    mainSub = `第 1 单 · ${d ? d.name : ''}`
  } else {
    mainMode = 'next'
    contractId = nextContract()
    const d = CONTRACTS[contractId]
    mainSub = `#${contractIndex(contractId)} ${d.name} · 价款 ${formatNum(d.pay || 0)}`
  }
  return {
    mainMode, mainSub, contractId, rank, totalStars: State.totalStars(), completed: State.completedCount(),
    trainingFresh: !State.tutorialDone, daily: daily || null, dots: { records: Records.unseenCount() > 0 },
    askTutorial: shouldAskTutorial(mainMode),
    tower: { sub: homeTowerSub() }, // 原版 2bf27d7 第二按钮「无限爬塔」
  }
}

// ============================================================================ 合同书（Hud.ShowBrief）
/**
 * 合同书 ≈ Hud.lua 第 1853 行 Hud.ShowBrief + 第 1796 行 FillBriefTools + 第 1778 行 RecommendText + 第 1827 行 SetBriefSupply。
 * 合同 = Contract.def（接单后 Contract.setup 设好），没有就 Run.def（原版 ShowBrief(def) 传的就是这单的 Config 定义）；def 可显式传。
 * supply / dailyNote：开工补给按钮和今日首单补给那一行（原版 AdOffers.OfferSupply → Hud.SetBriefSupply(info, daily)）。
 *   主循环打开合同书时调一次 AdOffers.offerSupply()（记露出埋点；AdOffers.ui.setBriefSupply 回调里把两样存下来），
 *   或者直接传 AdOffers.supplyInfo() / AdOffers.dailyNote()。看完视频后 AdOffers 会再调 setBriefSupply，换成「已领开工补给」。
 * supply.adFree = 免广告卡管不管开工补给：免广告卡只管 crate_weapon / crate_boost，所以一般是 false。
 */
export function briefView(seq: number, supply: SupplyInfo | null, dailyNote: number, def?: ContractDef | null): BriefView {
  const d = def || Contract.def || Run.def || CONTRACTS[CONTRACT_ORDER[0]]
  const entry = Run.entry(d)
  const mainId = Run.mainTool(d)
  const ids = Run.toolIds(d)
  // 「本单工具」那一排按破坏力从低到高排（原版 4b7df89 FillBriefTools：Config.SortByPower）；推荐那句话（RecommendText）还按原顺序
  const tools: BriefToolView[] = sortByPower(ids).map(id => {
    if (id === entry) return { id, name: shortToolName(id), entry: true }
    if (id === 'dynamite') return { id, name: shortToolName(id), price: Run.packPrice(d), perPack: true }
    return { id, name: shortToolName(id), price: Run.toolPrice(id, d) ?? 0 }
  })
  const rec = State.contracts[d.id]
  const [rank] = State.rank()
  return {
    seq,
    index: contractIndex(d.id),
    chapterName: chapterName(d.chapter || 1),
    name: d.name,
    client: d.client || '',
    company: COMPANY,
    address: d.address,
    area: d.area,
    time: d.time,
    pay: d.pay,
    target: d.target,
    clearTarget: d.clearTarget,
    timeStar: d.timeStar,
    bonus2: d.bonus2,
    bonus3: d.bonus3,
    desc: d.desc || '',
    entryName: toolName(entry),
    mainName: mainId ? toolName(mainId) : null,
    mainIsReq: mainId !== undefined && d.reqTool === mainId,
    otherNames: ids.filter(id => id !== entry && id !== mainId).map(toolName),
    tools,
    startBudget: Run.startBudget(d),
    special: d.special || null,
    level: d.level !== undefined && d.level !== null,
    mainTarget: d.mainTarget ?? null,
    penalty: d.penalty,
    // 再承包（方案 1.2）：以前验收过 → 价款按 Config.Econ.replayPay（第 1876 行）
    replayPay: rec && (rec.stars || 0) > 0 ? CFG.Econ.replayPay : null,
    rank,
    totalStars: State.totalStars(),
    supply: supply
      ? { text: supply.text || '开工补给', remain: supply.remain, total: supply.total, done: supply.done === true, adFree: AdService.coveredByCard('start_supply') }
      : null,
    daily: dailyNote > 0 ? dailyNote : 0,
    noAds: !AdService.adsSupported(), // 233 版：不支持激励视频时合同书不提广告
  }
}

// ============================================================================ 验收单（Hud.ShowResult）
/**
 * 工程验收单 ≈ Hud.lua 第 1967 行 Hud.ShowResult（文字由界面 docs.ts 照原版拼）+ 第 2082 行 Hud.AddResultLines（extraLines）。
 * r = Flow.settleContract 的 result；def = 这单的定义（收工后 Contract.def 还在）；training = 新手训练场（练习单，按钮换成「开始第 1 单」）。
 * 【原版如此】r.improved 是「星级刷新了」（State.RecordContract 的返回），验收单上写在碎渣收入后面「· 新纪录！」。
 */
export function resultView(r: ContractResult, def: ContractDef, seq: number, training: boolean,
  extraLines?: { text: string; emph?: boolean }[]): ResultView {
  const up = r.upkeep
  return {
    seq,
    index: contractIndex(def.id),
    name: def.name,
    client: def.client || '',
    training: training || def.special === 'training',
    met: r.met,
    reason: r.reason,
    stars: r.stars,
    demolish: r.demolish,
    target: def.target,
    clear: r.clear,
    clearTarget: def.clearTarget,
    star2: r.star2,
    star3: r.star3,
    timeLeft: r.timeLeft,
    timeStar: def.timeStar,
    special: r.special ?? null,
    specialOk: r.specialOk,
    protectedDamage: r.protectedDamage,
    pay: r.pay,
    deduct: r.deduct,
    bonus: r.bonus,
    // 碎渣收入 = 粉碎机卖的钱（老结果没有 debris 就按总进账写，第 2015 行）
    debris: r.debris ?? r.earned,
    earned: r.earned,
    improved: r.improved,
    replay: r.replay ? { payFull: r.payFull || 0, ratio: CFG.Econ.replayPay } : null,
    net: r.net ?? null,
    runLeft: r.runLeft ?? null,
    upkeep: up ? { spent: up.spent, explosive: up.explosive, fuel: up.fuel, power: up.power } : null,
    extraLines: extraLines ? extraLines.slice() : undefined,
  }
}

/**
 * 超时救援 ≈ Hud.lua 第 1530 行 Hud.ShowOvertime（main.lua 第 2672 行传 Contract.Demolish()、Contract.def.target）。
 * 【原版如此】正文写「本单限用 1 次」，角标却是今日剩余次数（AdService.Remaining / dailyCap）。
 */
export function overtimeView(): OvertimeView {
  return {
    demolish: Contract.demolish(),
    target: Contract.def ? Contract.def.target : 0,
    remain: AdService.remaining('overtime'),
    total: PLACEMENTS.overtime ? PLACEMENTS.overtime.dailyCap : null,
    adFree: AdService.coveredByCard('overtime'),
  }
}

// ============================================================================ 工具棚 / 工具图鉴（Shop.lua）
/** 原始数值：[dps, 半径, 射程, 耗材每秒（炸药每包）, 每秒吸几块] ≈ Shop.lua 第 93 行 rawStats */
function rawStats(def: ToolDef): [number, number, number, number, number] {
  const cd = Math.max(0.05, def.cooldown || 1)
  let dps = (def.damage || 0) / cd
  if (def.charge) dps = ((def.damage || 0) * (def.chargeDamageMul || 1)) / (cd + def.charge)
  let up = 0.0
  if (def.upkeep) up = def.upkeep.kind === 'explosive' ? def.upkeep.per : def.upkeep.per / cd
  const pull = def.mode === 'suck' ? (def.maxPull || 0) / cd : 0
  return [dps, def.radius || def.coneRadius || 0, def.range || 0, up, pull]
}

let maxStat_: { dps: number; radius: number; range: number; upkeep: number; pull: number } | null = null

/** 数值条归一用的最大值：只算普通武器（档位 < 4、不是炸药），神装超出就顶满 ≈ Shop.lua 第 105 行 computeMax */
function maxStat() {
  if (maxStat_) return maxStat_
  const m = { dps: 1, radius: 1, range: 1, upkeep: 1, pull: 1 }
  for (const def of TOOLS) {
    if (State.toolTier(def.id) < 4 && !def.blastOnly) {
      const [dps, r, rg, up, pull] = rawStats(def)
      m.dps = Math.max(m.dps, dps)
      m.radius = Math.max(m.radius, r)
      m.range = Math.max(m.range, rg)
      m.upkeep = Math.max(m.upkeep, up)
      m.pull = Math.max(m.pull, pull)
    }
  }
  maxStat_ = m
  return m
}

/** ≈ Shop.lua 第 121 行 norm：开方归一，封顶 1 */
function norm(v: number, m: number): number {
  if (m <= 0) return 0
  return Math.min(1, Math.sqrt(Math.max(0, v) / m))
}

/**
 * 工具详情的四根数值条 ≈ Shop.lua 第 318–333 行（refreshDetail 的数值条）：
 * 吸渣机第一根是「吸 N 块/秒」；耗材条是原始单价（每秒 / 每包），不乘本单的耗材系数【原版如此】。
 */
export function toolStats(def: ToolDef): ToolStatsView {
  const [dps, r, rg, up, pull] = rawStats(def)
  const m = maxStat()
  const suck = def.mode === 'suck'
  return {
    dps: suck ? pull : dps,
    suck,
    radius: r,
    range: rg,
    upkeep: up,
    upkeepKind: def.upkeep ? def.upkeep.kind : null,
    norm: [suck ? norm(pull, m.pull) : norm(dps, m.dps), norm(r, m.radius), norm(rg, m.range), def.upkeep ? norm(up, m.upkeep) : 0],
  }
}

/** 第 i 段（1 起）里这件工具的物价比例（入门 0；不在这段 undefined）≈ Shop.lua 第 176 行 segRatio */
function segRatio(id: string, seg: number): number | undefined {
  const w = Run.Tune.windows[seg - 1]
  if (!w) return undefined
  for (const t of w.tools) if (t[0] === id) return t[1]
  if (w.vac && w.vac[0] === id) return w.vac[1]
  return undefined
}

function baseTool(id: string): ShopToolView | null {
  const def = State.toolDef(id)
  if (!def) return null
  return { id, name: def.name, tier: State.toolTier(id), desc: def.desc || '', stats: toolStats(def) }
}

/**
 * 单内工具棚网格：本段窗口（不含炸药）+ 本单试用的武器 ≈ Shop.lua 第 155 行 gridIds；
 * 原版 4b7df89 起按破坏力从低到高排（Config.SortByPower），排完再按卡片数截（原版卡片只有 MAX_CARDS 张）
 */
function shopGridIds(): string[] {
  const out: string[] = []
  const seen: Record<string, boolean> = {}
  for (const id of Run.toolIds()) {
    if (id !== 'dynamite') {
      out.push(id)
      seen[id] = true
    }
  }
  if (State.trialTool && !seen[State.trialTool]) out.push(State.trialTool)
  return sortByPower(out).slice(0, MAX_CARDS)
}

/**
 * 工具棚（mode = shop，单内）/ 工具图鉴（mode = catalog，首页，只读）≈ Shop.lua：
 *   卡片 / 详情 ≈ 第 207 行 styleCard + 第 300 行 refreshDetail；通用升级 ≈ 第 459 行 refreshUpgrades；页签红点 ≈ 第 623 行 Refresh；
 *   图鉴 7 段 ≈ 第 590 行 ShowSegment / 第 720 行 OpenCatalog。
 * opts：打开时停在哪页 / 选哪件（shopOpenDefaults 算），图鉴停在第几段（0 基；不给 = 当前场地所在的段，见 OpenCatalog）。
 * 免费升级（广告 free_upgrade）按钮露出时原版每次打开工具棚记一次 ad_offer（Shop.NoteFreeOffer → AdOffers.TrackUpgradeOffer）：
 *   主循环在打开工具棚、而且 freeUpgrade 非空 / 某件工具 freeLevel 非空时调一次 AdOffers.trackUpgradeOffer()。
 */
export function shopView(mode: 'shop' | 'catalog', openSeq: number, rev: number,
  opts: { tab?: 'tools' | 'up'; select?: string | null; seg?: number } = {}): ShopView {
  if (mode === 'catalog') {
    const segs: CatalogSegView[] = []
    const n = Run.windowCount()
    for (let i = 1; i <= n; i++) {
      const w = Run.Tune.windows[i - 1]
      const tools: ShopToolView[] = []
      for (const id of sortByPower(Run.windowTools(i)).slice(0, MAX_CARDS)) {   // 图鉴每段也按破坏力排（原版 4b7df89）
        const t = baseTool(id)
        if (!t) continue
        t.entry = w.entry === id
        t.ratio = segRatio(id, i) ?? 0
        tools.push(t)
      }
      segs.push({
        name: SEG_NAME[i - 1] || `第 ${i} 段`,
        range: w ? `#${w.from}–${w.to}` : '',
        entryName: (State.toolDef(w ? w.entry : '') || { name: '—' }).name,
        tools,
      })
    }
    // 【原版如此】OpenCatalog(seg) 不给段时停在 Run.WindowIndex()：首页时 Run.def 是首页背景那单（最后能接的街道合同），
    // 不一定是「下一单」所在的段（注释写的是下一单）
    const seg = Math.max(0, Math.min(n - 1, opts.seg ?? Run.windowIndex() - 1))
    return {
      mode, openSeq, rev, coins: State.coins, tools: [], upgrades: [], segs, seg, select: opts.select ?? null,
      adFree: AdService.coveredByCard('free_upgrade'),
    }
  }

  const coins = State.coins
  const ids = shopGridIds()
  const freeTotal = PLACEMENTS.free_upgrade ? PLACEMENTS.free_upgrade.perContract ?? 1 : 1
  const freeRemain = AdService.remainingThisContract('free_upgrade') ?? 0
  const tools: ShopToolView[] = []
  let dotTools = false
  for (const id of ids) {
    const t = baseTool(id)
    if (!t) continue
    const own = State.hasTool(id)
    const price = Run.toolPrice(id)
    const ownLv = State.owned[id] === true
    const levelCost = State.toolLevelCost(id)
    t.owned = own
    t.trial = State.isTrialTool(id)
    t.using = State.tool === id
    t.level = State.toolLevel(id)
    t.maxLevel = Run.levelMax()
    t.levelCost = levelCost ?? null
    t.price = price ?? null
    t.freeLevel = ownLv && AdOffers.canFreeUpgrade('weapon', id) ? { remain: freeRemain, total: freeTotal } : null
    // 看视频直接拥有（原版 7dfc5a9：本段没拥有的里破坏力最低那件）
    t.freeTool = !own && AdOffers.canFreeTool(id)
      ? { remain: AdService.remainingThisContract('tool_free') ?? null, total: PLACEMENTS.tool_free.perContract ?? null } : null
    tools.push(t)
    // 页签红点（第 628–635 行）：没有的买得起，或拥有的升级买得起
    if (!own && price !== undefined && price > 0 && coins >= price) dotTools = true
    if (ownLv && levelCost !== undefined && coins >= levelCost) dotTools = true
  }
  let dotUp = false
  const upgrades: ShopUpgradeView[] = UPGRADES.map(u => {
    const cost = State.upgradeNextCost(u.id)
    if (cost !== undefined && coins >= cost) dotUp = true
    return {
      id: u.id, name: u.name, desc: u.desc, level: State.up[u.id] || 0, max: u.max, cost: cost ?? null,
      free: AdOffers.canUpgradeMax(u.id),   // 原版 7dfc5a9：通用升级页每项「一键满级」（upgrade_max，不限次数）
    }
  })
  return {
    mode, openSeq, rev, coins,
    tab: opts.tab === 'up' ? 'up' : 'tools',
    select: opts.select ?? null,
    tools,
    upgrades,
    freeUpgrade: AdService.canShow('free_upgrade') ? { remain: freeRemain, total: freeTotal } : null,
    dots: { tools: dotTools, up: dotUp },
    adFree: AdService.coveredByCard('free_upgrade'),
  }
}

/**
 * 工具棚打开时停在哪页、选中哪件 ≈ Shop.lua 第 698 行 Shop.Open(opts)：
 *   从工具栏点没买的工具进来（focusId，原版 opts.tool）→ 本段工具页、选中它（主循环同时记下 focus = focusId，买到就关，见 shopFocusDone）；
 *   不带参数（右上「升级」、暂停菜单「工具棚」、B 键）→ 本段工具页、选中本段还没买的最便宜那件（State.NextLockedTool），都买了选手里那把；
 *   tab = 'up' → 通用升级页（原版这时 sel_ 沿用上次的选择；这里选「最便宜没买的」，界面切回工具页时不在网格里会退到第一张）。
 */
export function shopOpenDefaults(focusId?: string | null, tab?: 'tools' | 'up'): { tab: 'tools' | 'up'; select: string | null } {
  if (focusId && State.toolDef(focusId)) return { tab: 'tools', select: focusId }
  const next = State.nextLockedTool()
  return { tab: tab === 'up' ? 'up' : 'tools', select: next ? next.id : State.tool }
}

/**
 * 「从工具栏点没买的工具进工具棚，买到就关掉回去干活」≈ Shop.lua 第 653 行 Shop.Action：
 * 点详情主按钮前记下 wasOwned = State.owned[id]，交给 onShopTool（买 / 装备）之后，focus（打开时的 opts.tool）就是这件、
 * 而且这次从没有变成有了 → true（主循环关工具棚，回到来处 = 原版 Shop.Close + Theme.Back("shop")）。
 * focus 在切页签（Shop.ShowTab，第 573 行）和关工具棚（Shop.Close）时清掉；选别的卡不清，但只有买的正好是 focus 那件才关。
 */
export function shopFocusDone(focus: string | null | undefined, id: string, wasOwned: boolean): boolean {
  return !!focus && focus === id && State.owned[id] === true && !wasOwned
}

// ============================================================================ 合同板（Board.lua）
/** 推荐的那一单：已解锁、还没验收的第一单（没有 = null）≈ Board.lua 第 222 行 recommended */
export function boardRecommended(): string | null {
  for (const id of CONTRACT_ORDER) {
    if (State.contractUnlocked(id)[0]) {
      const rec = State.contracts[id]
      if (!rec || (rec.stars || 0) === 0) return id
    }
  }
  return null
}

/** 合同板打开时停在哪章：进度所在的章（已解锁、还没验收的第一单；都做过 = 最后解锁那单的章）≈ Board.lua 第 330 行 progressChapter */
export function boardProgressChapter(): number {
  let last = 1
  for (const id of CONTRACT_ORDER) {
    const def = CONTRACTS[id]
    if (State.contractUnlocked(id)[0]) {
      last = def.chapter || 1
      const rec = State.contracts[id]
      if (!rec || (rec.stars || 0) === 0) return last
    }
  }
  return last
}

/**
 * 合同板 ≈ Board.lua 第 232 行 Board.Refresh + 第 278 行 ShowChapter + 第 343 行 Open（章、星、解锁、推荐、标签）。
 * dev = 测试入口「测试全开」（原版 Config.DevTools）。渐进显露（每章未解锁只预告 2 单）在界面里做。
 */
export function boardView(openSeq: number, rev: number, dev: boolean): BoardView {
  const [rank, , nextAt] = State.rank()
  const total = State.totalStars()
  const chStars: Record<number, number> = {}
  const chMax: Record<number, number> = {}
  const contracts: BoardContractView[] = CONTRACT_ORDER.map((id, i) => {
    const def = CONTRACTS[id]
    const rec = State.contracts[id]
    const stars = rec ? rec.stars || 0 : 0
    const ch = def.chapter || 1
    chStars[ch] = (chStars[ch] || 0) + stars
    chMax[ch] = (chMax[ch] || 0) + 3
    let reqTool: string | null = null
    if (def.reqTool) {
      const td = State.toolDef(def.reqTool)
      reqTool = BOARD_REQ_SHORT[def.reqTool] || (td ? td.name : def.reqTool)
    }
    return {
      id, index: i + 1, chapter: ch, name: def.name, stars, pay: def.pay, time: def.time,
      unlocked: State.contractUnlocked(id)[0], unlockAt: def.unlock || 0,
      area: def.area, special: def.special || null, mainTarget: def.mainTarget ?? null, reqTool,
    }
  })
  const chapters: BoardChapterView[] = []
  for (let ch = 1; ch <= BOARD_CHAPTERS; ch++) {
    chapters.push({ id: ch, short: BOARD_SHORT[ch - 1], name: chapterName(ch) || `第 ${ch} 章`, stars: chStars[ch] || 0, maxStars: chMax[ch] || 0 })
  }
  return {
    openSeq, rev, rank, totalStars: total, nextAt: nextAt ?? null,
    chapter: boardProgressChapter(), chapters, contracts,
    recommended: boardRecommended(), unlockAll: State.unlockAll, dev,
  }
}

// ============================================================================ 暂停（PauseMenu.lua）
/** 暂停菜单 ≈ PauseMenu.lua 第 79 行 PauseMenu.Refresh（工具棚红点 = State.CanAffordSomething） */
export function pauseView(): PauseView {
  const coins = State.coins
  const shopDot = State.canAffordSomething()
  const def = Contract.def
  if (Contract.working() && def) {
    return {
      state: 'working', index: contractIndex(def.id), name: def.name, timeLeft: Contract.timeLeft,
      demolish: Contract.demolish(), target: def.target ?? 0.85, clear: Contract.clearRate(), coins, shopDot,
    }
  }
  if (Contract.state === 'free') return { state: 'free', coins, shopDot }
  return { state: 'none', coins, shopDot }
}

// ============================================================================ 设置（Settings.lua + Prefs.lua）
/**
 * 设置面板 ≈ Settings.lua 第 249 行 Settings.Refresh + 第 274 行 Open（读 Prefs + State.pad.sens / floating）。
 * page 不给 = 停在上次那页（界面记）；mobile = 手机按键模式（含「在电脑上试手机按键」之后）；dev = 测试页（原版 Config.DevTools）。
 * 控件改了走 UiCallbacks.onSetting → prefs.ts 的 applySetting。
 */
export function settingsView(openSeq: number, page: SettingsView['page'], mobile: boolean, dev: boolean): SettingsView {
  const p = State.pad
  return {
    openSeq, page: page ?? null, mobile,
    sfx: Prefs.sfx, mute: Prefs.mute, quality: Prefs.quality,
    fps: Prefs.fps === 30 ? 30 : 60, // 原版 tostring(Prefs.fps or 60)：没设过显示 60
    sens: p.sens ?? 1.0, floating: p.floating !== false, vibrate: Prefs.vibrate, lightWall: Prefs.lightWall !== false,
    version: GAME_VERSION, company: COMPANY,
    dev: dev ? { unlockAll: State.unlockAll } : null,
  }
}

// ============================================================================ 成就（AchievePanel.lua）
/** 成就面板 ≈ AchievePanel.lua 第 79 行 AchievePanel.Refresh（达成 = State.achieved[id]；总进度界面自己数） */
export function achieveView(rev: number): AchieveView {
  return { rev, list: Achieve.LIST.map(a => ({ id: a.id, name: a.name, desc: a.desc, done: State.achieved[a.id] === true })) }
}

// ============================================================================ 成绩 + 称号墙（233 版，替代 RankPanel；数据来自 records.ts）
/**
 * 成绩 + 称号墙（docs/records-titles.md 第 2–3 节）：
 *   最高合同 = Records.topContract（达标过的最高一单，和原版最高合同榜同口径）；资质、总星；
 *   累计 = 通关次数 Records.totalClears()、累计净赚 State.wealth()（原版财富榜的分）、累计拆格 State.stats.cells、来干活天数；
 *   按章每一单 = Records.contractBest(id)（最快 / 最赚 / 通关次数 / 最近一次；星级取合同记录和成绩里大的那个）；
 *   最近战绩 = Records.data.recent（新 → 旧，≤ 20）；称号 = TITLE_DEFS 顺序，进度 Records.titleProgress，新解锁 = 没看过。
 * select = 打开时选中哪一单（验收单「本单成绩」进来 = 这单 id，原版 RankPanel.Open(id, "time")）；不认识的 id 当没给。
 * 打开称号墙时界面回调 onTitlesSeen → 主循环 Records.markSeen() + Records.save()。
 */
export function recordsView(openSeq: number, rev: number, tab: 'records' | 'titles' = 'records', select: string | null = null): RecordsView {
  const sv = stateView()
  const topc = Records.topContract(sv)
  const [rank] = State.rank()
  // 按章分组
  const byCh = new Map<number, RecordContractView[]>()
  CONTRACT_ORDER.forEach((id, i) => {
    const def = CONTRACTS[id]
    const ch = def.chapter || 1
    const b = Records.contractBest(id)
    const rec = State.contracts[id]
    const item: RecordContractView = {
      id, index: i + 1, name: def.name, unlocked: State.contractUnlocked(id)[0],
      stars: Math.max(b ? b.bestStars : 0, rec ? rec.stars || 0 : 0),
      clears: b ? b.clears : 0,
      bestTime: b ? b.bestTime : null,
      bestNet: b ? b.bestNet : null,
      lastAt: b ? b.lastAt : null,
    }
    if (!byCh.has(ch)) byCh.set(ch, [])
    byCh.get(ch)!.push(item)
  })
  const chapters = Array.from(byCh.keys()).sort((a, b) => a - b).map(ch => ({ name: chapterName(ch) || `第 ${ch} 章`, contracts: byCh.get(ch)! }))
  const recent: RecordRecentView[] = Records.data.recent.map(r => ({
    at: r.at, id: r.id, index: r.no, name: r.name, stars: r.stars, met: r.met, time: r.timeUsed, net: r.net,
    pbTime: r.pbTime, pbNet: r.pbNet, replay: r.replay, reason: r.reason,
  }))
  const titles: TitleView[] = TITLE_DEFS.map(d => {
    const t = Records.data.titles[d.id]
    return {
      id: d.id, name: d.name, icon: d.icon, cat: d.cat, desc: d.desc,
      rarity: d.rarity, rarityName: RARITY_NAMES[d.rarity],
      unlocked: !!t, at: t ? t.at : null,
      hidden: d.hidden === true, hint: d.hint,
      progress: Records.titleProgress(d, sv),
      fresh: !!t && !t.seen,
    }
  })
  return {
    openSeq, rev, tab,
    select: select && CONTRACTS[select] ? select : null,
    top: topc.no > 0 && topc.id ? { index: topc.no, id: topc.id, name: topc.name || CONTRACTS[topc.id].name } : null,
    rank,
    totalStars: State.totalStars(),
    totals: {
      clears: Records.totalClears(), net: State.wealth(), cells: Math.floor(State.stats.cells || 0), days: Records.data.days.length,
    },
    tower: { best: Records.towerBest(), at: Records.data.tower ? Records.data.tower.at : null, loop: towerLoopOf(Records.towerBest()) },
    chapters,
    recent,
    titles,
    titleCats: TITLE_CATEGORIES.map(c => ({ id: c.id, name: c.name })),
    equipped: Records.data.equipped,
  }
}

// ============================================================================ 金币不够 / 开箱
/**
 * 「金币不够」≈ ShortPanel.lua 第 88 行 ShortPanel.Open（info = Flow.shortInfo(id)；那一步已经记了露出埋点，打开时只调一次）。
 * ad 非空 = 差额 ≤ 价格 × 20% 且广告点位能出：「看广告补齐差价，直接拥有」。
 */
export function shortView(info: NonNullable<ReturnType<typeof Flow.shortInfo>>): ShortView {
  return {
    tool: info.id, name: info.name, price: info.price, have: info.have, gap: info.gap, affordable: info.affordable,
    ad: info.adMode ? { mode: info.adMode, remain: info.adRemain ?? null, total: info.adTotal ?? null, note: info.adNote } : null,
  }
}

/**
 * 金色军火箱领取弹窗 ≈ CratePanel.lua 第 144 行 CratePanel.ShowOffer（info = Crates.ui.showOffer 给的）。
 * 剩余秒数之后由 Crates.ui.setOfferRemain(sec) 每帧给（≈ SetOfferRemain），主循环把 remain 换掉再调一次就行。
 */
export function crateOfferView(info: OfferInfo): CrateOfferView {
  return {
    tool: info.tool, name: info.name, tierName: info.tierName, desc: info.desc,
    remain: info.remain, total: info.total || 300,
    watchText: info.watchText,
    adRemain: info.adRemain ?? null, adTotal: info.adTotal ?? null,
    adFree: info.free === 'ad_free',
  }
}

/**
 * 开箱加倍卡片 ≈ CratePanel.lua 第 194 行 CratePanel.ShowBoost + 第 211 行 SetBoostLeft（left = 还剩多久自己收起 0..1，
 * Crates.ui.setBoostLeft 给）。adFree 只认免广告卡（训练场免费领时原版照样画电视图标）。
 */
export function boostCardView(info: BoostInfo, left: number): BoostCardView {
  return {
    title: info.title, button: info.button, remain: info.remain ?? null, total: info.total ?? null, left,
    adFree: info.free === true && AdService.coveredByCard('crate_boost'),
  }
}

// ============================================================================ 新手训练场（Training.lua）
/**
 * 任务卡要指的界面按钮：training.ts 的 ui 字符串 id → UiTarget（≈ Training.lua 各步 s.ui() 返回的控件：
 * Hud.ToolSlotWidget(id) / Hud.UpgradeTile() / Hud.UnstuckTile() / Hud.SettleButton()）。不认识的 → null。
 */
export function uiTarget(id: string | null | undefined): UiTarget | null {
  if (!id) return null
  if (id.startsWith('tool:')) {
    const tool = id.slice(5)
    return tool ? { tool } : null
  }
  switch (id) {
    case 'hud_upgrade': return 'upgrade'
    case 'hud_unstuck': return 'unstuck'
    case 'hud_settle': return 'settle'
    case 'hud_pause': return 'pause'
    case 'hud_group': return 'group'
  }
  return null
}

/**
 * 训练任务卡 ≈ Training.lua 第 391 行 refreshCard + 第 620 行 Update（「✓ 完成！」、进度行、指界面按钮）。
 * card = Training.card()（null 时别调，HudView.training 给 null）。有弹窗时原版整张卡藏起来、不指按钮（第 642–643、685 行），
 * 界面按 popups 自己藏；头顶「▼ 文字」场景目标（card.target）是世界标签，主循环自己投影。
 */
export function trainingView(card: TrainCard): TrainingView {
  const [step] = Training.step()
  return {
    step,
    total: Training.STEPS.length,
    title: card.title,
    body: card.body,
    progress: card.progress || undefined,
    done: card.done,
    button: card.button,
    canSkip: card.canSkip,
    pointAt: uiTarget(card.ui),
  }
}

// ============================================================================ 手机触控面板布局（TouchPad.lua 存档格式）
function padSlotOf(s: unknown): PadSlot | null {
  if (!s || typeof s !== 'object') return null
  const v = s as Record<string, unknown>
  if ((v.ax !== 'l' && v.ax !== 'r') || (v.ay !== 't' && v.ay !== 'b')) return null
  if (typeof v.x !== 'number' || !isFinite(v.x) || typeof v.y !== 'number' || !isFinite(v.y)) return null
  const size = typeof v.size === 'number' && isFinite(v.size) ? v.size : 1.0
  const alpha = typeof v.alpha === 'number' && isFinite(v.alpha) ? v.alpha : 1.0
  return {
    ax: v.ax, ay: v.ay, x: v.x, y: v.y,
    size: Math.min(PAD_SIZE_MAX, Math.max(PAD_SIZE_MIN, size)),
    alpha: Math.min(1.0, Math.max(PAD_ALPHA_MIN, alpha)),
  }
}

/**
 * 存档里的按键布局 → 界面 PadLayout ≈ TouchPad.lua 第 142 行 settings()：
 * 每个按键 { ax: l|r, ay: t|b, x, y, size, alpha }（设计单位，屏幕短边 1080，已扣安全区）；ax / ay / x / y 坏的整项丢掉
 * （界面 sanitizePadLayout 补默认），大小夹在 0.6..1.6、透明度 0.3..1。一项都没有返回 null（全用默认）。
 * 原版 settings() 会把坏项就地改成默认写回 State.pad.layout；这里不改存档（纯函数）。
 */
export function padLayoutFromState(): Partial<PadLayout> | null {
  const raw = State.pad && State.pad.layout
  if (!raw || typeof raw !== 'object') return null
  const out: Partial<PadLayout> = {}
  let n = 0
  for (const k of PAD_KEYS) {
    const s = padSlotOf((raw as Record<string, unknown>)[k])
    if (s) {
      out[k] = s
      n++
    }
  }
  return n > 0 ? out : null
}

/**
 * 编辑完点「保存」：界面 PadLayout → State.pad.layout ≈ TouchPad.lua 第 763 行 TouchPad.EndEdit(true)
 * （State.pad.layout = edit_; State.dirty = true; State.Save()）。坏的按键不写（下次读出来补默认）。
 */
export function padLayoutToState(layout: PadLayout): void {
  const out: Record<string, PadSlot> = {}
  for (const k of PAD_KEYS) {
    const s = padSlotOf(layout ? layout[k] : null)
    if (s) out[k] = s
  }
  State.pad.layout = out
  State.dirty = true
  State.save()
}
