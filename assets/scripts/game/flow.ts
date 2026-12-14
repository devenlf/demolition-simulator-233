// 原版 main.lua 里散落的规则，抽成不碰场景的函数（集成层 Boot.ts 按原版 main 的顺序调，场景 / 界面那一半自己做）：
//   接单 / 开工 / 收工 / 自由拆 / 换单确认 / 首页背景挑哪单；工具栏直接买（tryBuyFromBar）与「金币不够」（补差价 20%）；
//   收回试用武器；付耗材 / 炸药钱；吸渣满袋压缩折现、粉碎机进账、街边道具和保险箱现金；累计统计；
//   新手第 1 单提示；训练场收工不计成绩；每秒查成就和称号。
// 函数后面的「≈ main.xxx」是原版出处。
import { CFG, CONTRACT_ORDER, CONTRACTS, ToolDef, incomeMul } from './config-fn'
import { Achieve, AchieveDef } from './achieve'
import { AdOffers, AdService } from './ads'
import { Buffs } from './buffs'
import { Contract, ContractMeasure, ContractResult, ContractWall } from './contract'
import { Crates } from './crates'
import { Growth } from './growth'
import { formatNum, formatTime, hooks, ToastKind, Vec3 } from './hooks'
import { Records, setStateView } from './records'
import { Ranking } from './ranking'
import { Resume } from './resume'
import { Run } from './run'
import { State } from './state'
import { Training } from './training'
import { Upkeep } from './upkeep'
import { Tower } from './tower/tower'

/** 在不在爬塔里（原版 main.lua 到处的 V2.Tower.Active()）：爬塔的统计 / 进账走 Tower（独立存档、独立钱包），绝不碰 State.stats / 成就 / 成绩 */
const towerOn = () => Tower.active()

// 称号判定读 State（records.ts 不直接 import state，避免循环）
setStateView(() => ({ stats: State.stats, contracts: State.contracts, tutorialDone: State.tutorialDone }))

// 加时沙漏：工期 +60 秒，立即生效（不算超时救援）≈ main Start() 里的 Buffs.onInstant
Buffs.onInstant = (id, sec) => {
  if (id === 'hourglass' && Contract.working()) Contract.timeLeft += sec
}

let upkeepToastT_ = 0
let upkeepFloat_ = { amount: 0, t: 0, kind: 'power' }
let pendingPick_: string | null = null
let pendingT_ = 0
let achieveT_ = 0
let firstHintT_ = 0

/** 收工结果（给验收单） */
export interface SettleOutcome {
  result: ContractResult
  /** 新手训练场（练习单：不计星、不进成绩） */
  training: boolean
  /** 新达成的成就 */
  achievements: AchieveDef[]
  /** 新解锁的称号 id */
  titles: string[]
  /** 刷新了这单最快 / 最赚（成绩页的「新纪录」） */
  pbTime: boolean
  pbNet: boolean
}

export const Flow = {
  /**
   * 买到以后换上（集成层接：关「金币不够」弹窗 → 还原手上那把 → equip，≈ main afterBarBuy 里的 equip(id)）。原版先换上、后出「拿到 / 买下」提示，
   * 换工具自己的提示（「开上 X！」「太窄，先去空地」…）在前、被购买提示盖掉；node 纯逻辑测试不接 = 不换
   */
  onBarBought: null as ((id: string) => void) | null,
  /** 工具棚买到以后换上（≈ Shop onShopTool：equip(id) 在「买到 X」提示之前） */
  onShopBought: null as ((id: string) => void) | null,

  // ------------------------------------------------------------------ 合同流程
  /**
   * 接单（规则那一半）≈ main.startContract 前半：收训练任务卡、清补给条、放弃在干的单、（不是读档时）收回试用 / 清道具 / 清本单广告次数，
   * 本单状态回到入门工具（Run.reset）、耗材账清零。返回 { training, propCash 这次摆的道具给不给现金, incomeMul 碎渣卖价系数 }。
   * 之后集成层：装场地 → Crates.beginContract(def, …) → Contract.setup(id, 主楼, measure) → training ? Flow.beginTraining() : 弹合同书 + AdOffers.offerSupply()
   */
  prepareContract(id: string, resuming = false): { training: boolean; propCash: boolean; incomeMul: number } {
    const def = CONTRACTS[id]
    const training = def.special === 'training'
    Training.stop(training ? 'restart' : 'switch') // 换单 / 重练：先收起训练场的任务卡（重练时后面再开）；埋点 step_end / training_end 的结果
    if (!resuming) Resume.clear()
    AdOffers.resetContract()
    if (Contract.working()) Contract.abandon()
    if (!resuming) {
      Flow.reclaimTrial()
      Buffs.clear()
      AdService.resetContract()
    }
    Run.reset(def)
    Upkeep.reset()
    pendingPick_ = null
    // 读中途存档接着干时重新摆的街边 / 室内道具不给现金（不然退出重进能刷）；箱子记着开过哪些，现金资格跟存档走
    return { training, propCash: !resuming, incomeMul: incomeMul(def) } // 碎渣卖价系数（≈ siteIncomeMul_）
  },

  /** 新手训练场直接开工：不弹合同书、不出开工补给、不占今日首单补给 ≈ main.startContract 的 training 分支 */
  beginTraining() {
    Contract.begin()
    Run.begin()
    Training.start()
    hooks.toast('跟着左边任务卡练', 'gold', 2.8)
  },

  /** 盖章开工 ≈ main.beginContract：开工备用金（+ 开工补给）、金色箱保底落账、今日首单补给；返回提示用的数 */
  beginContract(): { budget: number; daily: number; supplyAd: boolean; text: string } {
    Contract.begin()
    if (Contract.def && Contract.def.special !== 'training') Growth.milestone('开工第1单') // 新手漏斗（原版 2bf27d7；上报端去重）
    Run.begin()
    Crates.onBegin()
    const daily = AdOffers.onContractBegin()
    hooks.sfx('ui_click')
    hooks.pulseCoins()
    const text = `开工！工期${formatTime(Contract.timeLeft)}`   // 原版 bbb1d77（≤10 字）：不再写备用金 / 补给
    hooks.toast(text, 'gold', 2.2)
    firstHintT_ = Flow.firstHintSeconds()
    return { budget: State.coins, daily, supplyAd: Run.supplyAd, text }
  },

  /** 第 1 单：没做过新手训练的，开工后底部提示几秒「不熟悉操作？回首页点「新手教程」」（≈ main.beginContract 末行） */
  firstHintSeconds(): number {
    return Contract.special() === 'tutorial' && !State.tutorialDone ? 20.0 : 0.0
  },

  /** 现在底部要不要出那句新手提示 */
  firstHintActive(): boolean {
    return firstHintT_ > 0 && Contract.working()
  },

  FIRST_HINT: '不会玩？看新手教程',

  /** 工期到点：offer = 弹超时救援（记一次露出），settle = 直接按超时结算 ≈ main HandleUpdate 的 timeout 分支 */
  onTimeout(): 'offer' | 'settle' {
    if (AdOffers.shouldOfferOvertime()) {
      AdService.trackOffer('overtime', Contract.def ? Contract.def.id : 'free')
      return 'offer'
    }
    return 'settle'
  },

  /**
   * 收工结算 ≈ main.settleContract（场景那一半——清没起爆的炸药、弹验收单——集成层做；调之前先存一次中途存档）。
   * 训练场：验收单照常算，但不记星、不进成绩、不算统计；记「已完成新手训练」。
   */
  settleContract(reason: 'settle' | 'timeout'): SettleOutcome | null {
    if (!Contract.working()) return null
    const def = Contract.def!
    const toppled = Contract.toppled
    const r = Contract.settle(reason)
    const fullKit = Run.toolIds().filter(id => id !== 'dynamite').every(id => State.owned[id])
    const up = Upkeep.settle()
    r.upkeep = up
    r.net = r.earned + r.pay + r.bonus - up.spent // 净赚 = 本单进账（碎渣 + 开箱 / 道具现金）+ 价款 + 奖金 − 耗材
    r.runLeft = State.coins // 收工时本单资金还剩多少（清零）
    r.runSpent = Run.spent // 本单买工具 / 升级花的钱
    if (def.special === 'training') {
      Flow.reclaimTrial()
      Crates.endContract()
      Buffs.clear()
      Run.end()
      Training.finish()
      State.save()
      const achievements = Achieve.check()
      Resume.clear()
      return { result: r, training: true, achievements, titles: Records.checkTitles(), pbTime: false, pbNet: false }
    }
    r.improved = State.recordContract(def.id, r.stars, r.timeUsed, r.paidB2, r.paidB3)
    // 每单一局：价款、星级奖金照原规则算、写在验收单上、记进净赚，但不进任何钱包（收工资金清零）
    r.bestNet = State.recordNet(def.id, r.met, r.net)
    State.addNet(r.net)
    if (r.met) {
      State.stats.contracts = (State.stats.contracts || 0) + 1
      if (r.clear >= 0.995) State.stats.perfectClear = (State.stats.perfectClear || 0) + 1
      if (def.special === 'precision' && r.protectedDamage === 0) State.stats.cleanPrecision = (State.stats.cleanPrecision || 0) + 1
    }
    AdService.logEvent('settle', { contract: def.id, stars: r.stars, timeUsed: Math.floor(r.timeUsed + 0.5), replay: r.replay === true })
    if (r.met) Growth.onCompleted(State.completedCount()) // 新手漏斗「完成第 N 单」（原版 2bf27d7）
    Flow.reclaimTrial()
    Crates.endContract() // 没开的箱子、地上的气泡、待领武器作废
    Buffs.clear() // 限时道具结算清空
    Run.end() // 收工：本单资金清零（工具、等级、通用升级留给这块场地上的自由拆）
    State.save()
    const achievements = Achieve.check()
    // 233 版：本机成绩 + 称号（替代原版 Ranking.OnSettle 上传云排行榜）
    const at = Records.now()
    const rec = Records.onSettle({
      id: def.id, stars: r.stars, met: r.met, timeUsed: r.timeUsed, timeLeft: r.timeLeft, time: def.time, net: r.net,
      replay: r.replay, reason, special: def.special, specialOk: r.specialOk && (def.special !== 'topple' || toppled === 'zone'),
      runSpent: r.runSpent, fullKit, at, hour: new Date(at).getHours(),
    })
    Records.save()
    Ranking.onSettle(r.met) // ≈ 原版 Ranking.OnSettle（233DS 排行榜：财富榜、达标再传最高合同榜）
    Resume.clear()
    return { result: r, training: false, achievements, titles: rec.titles, pbTime: rec.pbTime, pbNet: rec.pbNet }
  },

  /** 验收单上「继续自由拆」≈ main.freeMode：没有工期，刚才这单的工具接着用，离开场地就收走 */
  enterFreeMode() {
    AdOffers.resetContract()
    Contract.free()
    Resume.clear()
    hooks.toast('自由拆，随便砸', 'white', 2.4)
  },

  /** 干活中点了合同板上别的单：第一次提示，3 秒内再点一次才放弃 ≈ main.onBoardPick；返回 start = 可以接 */
  boardPick(id: string): 'confirm' | 'start' {
    if (Contract.working() && Contract.def && (pendingPick_ !== id || pendingT_ <= 0)) {
      pendingPick_ = id
      pendingT_ = 3.0
      hooks.toast('再点一次换这单', 'warn', 3.0)
      return 'confirm'
    }
    pendingPick_ = null
    return 'start'
  },

  /** 首页背景楼：进度所在的场地（最后一单能接的街道合同那栋楼）≈ main.loadHomeBackdrop 开头 */
  homeBackdropContract(): string {
    let bg = CONTRACT_ORDER[0]
    for (const id of CONTRACT_ORDER) {
      const d = CONTRACTS[id]
      if (d && d.building && State.contractUnlocked(id)[0]) bg = id
    }
    return bg
  },

  /** 回首页背景（规则那一半）：放弃在干的单、收回试用、清道具、本单状态按背景那单重置；返回背景合同 id */
  prepareHomeBackdrop(): string {
    const bg = Flow.homeBackdropContract()
    if (Contract.working() || Contract.state !== 'none') Contract.abandon()
    Flow.reclaimTrial()
    Buffs.clear()
    Run.reset(CONTRACTS[bg])
    Training.stop('home')
    Contract.abandon()
    return bg
  },

  /** 合同条要显示的（没在干返回 null）≈ main HandleUpdate 的 cinfo（特殊合同那一行由集成层 specialStatus 拼） */
  contractHud(): {
    title: string; timeLeft: number; demolish: number; target: number; main?: number; mainTarget?: number
    met: boolean; clear: number; reached: boolean; spent?: number
    spentPower?: number; spentFuel?: number; spentExplosive?: number; earned?: number
  } | null {
    if (!Contract.working() || !Contract.def) return null
    const def = Contract.def
    const info: any = {
      title: def.name, timeLeft: Contract.timeLeft, demolish: Contract.demolish(), target: def.target,
      main: def.mainTarget ? Contract.mainDemolish() : undefined, mainTarget: def.mainTarget,
      met: Contract.met(), clear: Contract.clearRate(), reached: Contract.reached,
    }
    if (def.special === 'training') info.reached = Training.canSettle() // 新手训练场：最后一站才出「收工结算」
    // 本单资金就是左上角的金币；这里记本单耗材（合计、电 / 油 / 炸药、本单进账，合同条算占进账几成）≈ 原版 0d4b045 cinfo
    const spent = Upkeep.total()
    if (spent > 0) {
      const u = Upkeep.spent
      info.spent = spent
      info.spentPower = Math.floor((u.power || 0) + 0.5)
      info.spentFuel = Math.floor((u.fuel || 0) + 0.5)
      info.spentExplosive = Math.floor((u.explosive || 0) + 0.5)
      info.earned = Contract.earned || 0
    }
    return info
  },

  // ------------------------------------------------------------------ 工具
  /**
   * 收回本单试用武器（结算、放弃、换单时）≈ main.reclaimTrial：记 trial_use 埋点，手里拿着它就换回最近用的常规工具。
   * roomForVehicle：脚下能不能开车（换回的是车但太窄就换入门工具）。返回换上的工具 id（集成层 Tools.equip + 上下车）；没换返回 undefined
   */
  reclaimTrial(roomForVehicle?: () => boolean): string | undefined {
    const id = State.trialTool
    if (!id) return undefined
    Crates.onTrialEnd(id)
    State.setTrialTool(null)
    if (State.tool !== id) return undefined
    const entry = Run.entry()
    let fallback = entry
    for (const t of State.recentTools || []) {
      if (t !== id && State.owned[t] && t !== 'dynamite') { fallback = t; break }
    }
    const fd = State.toolDef(fallback)
    if (fd && fd.vehicle && roomForVehicle && !roomForVehicle()) fallback = entry
    State.tool = fallback
    return fallback
  },

  /** 这单能不能用炸药 ≈ main.blastAllowed：定向爆破 / 分段起爆单（训练场第 13 站起）；收工后在同一块场地自由拆照样能用 */
  blastAllowed(): boolean {
    if (Contract.state === 'work' || Contract.state === 'brief') {
      const sp = Contract.special()
      if (sp === 'training') return Training.blastAllowed()
      return sp === 'blast' || sp === 'sequence'
    }
    return Run.hasDynamite()
  },

  /**
   * 工具栏 / 数字键点没买的工具 ≈ main.tryBuyFromBar：这件能看视频直接拥有（本段没拥有的里破坏力最低那件，原版 7dfc5a9）→ freeOffer
   * （集成层弹「获取工具」，看视频还是花钱玩家自己选）；钱够直接买下（bought，集成层换上）；钱不够 short（集成层弹「金币不够」）；
   * 已有 / 炸药 / 本段不卖 none
   */
  tryBuyFromBar(id: string): 'bought' | 'short' | 'freeOffer' | 'none' {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.hasTool(id)) return 'none'
    const price = Run.toolPrice(id)
    if (price === undefined) return 'none' // 本段不卖
    if (AdOffers.canFreeTool(id) && Flow.shortInfo(id, false)) return 'freeOffer'
    if (State.coins >= price) return Flow.buyDirect(id) ? 'bought' : 'none'
    return 'short'
  },

  /** 钱够：花本单资金直接买下（「获取工具」弹窗里的「花 X 买下」也走这里）≈ main.buyFromBarDirect；返回买到没有 */
  buyDirect(id: string): boolean {
    const price = Run.toolPrice(id)
    if (price === undefined || State.coins < price) return false
    if (!State.buyTool(id)) return false
    Flow.afterBarBuy(id, price, price)
    return true
  },

  /**
   * 拿到以后（工具栏直接买 / 「金币不够」里看广告补齐差价 / 看视频直接拥有）≈ main.afterBarBuy 的规则那一半：埋点 tool_buy
   * （via bar / ad_gap / ad_free）、成绩记「用过」、音效飘字。换上工具（Tools.equip、上下车）由集成层做。文案照原版 bbb1d77
   */
  afterBarBuy(id: string, price: number, paid: number, gap?: number, free?: boolean) {
    const def = State.toolDef(id) || ({ name: id } as ToolDef)
    const ev: Record<string, unknown> = { id, price, contract: Contract.def ? Contract.def.id : 'free' }
    if (free) { ev.via = 'ad_free'; ev.paid = 0 } else if (gap !== undefined) { ev.via = 'ad_gap'; ev.paid = paid; ev.gap = gap } else ev.via = 'bar'
    AdService.logEvent('tool_buy', ev)
    Records.noteTool(id)
    if (Flow.onBarBought) Flow.onBarBought(id)
    hooks.sfx('coin_ding')
    hooks.pulseCoins()
    if (free) {
      hooks.float(null, `拿到${def.name}`, 'gold', 22)
      hooks.toast(`拿到${def.name}`, 'good', 2.2)
      return
    }
    hooks.float(null, `−${formatNum(paid)}`, 'gold', 22)
    if (gap !== undefined) hooks.toast(`买下${def.name}`, 'good', 2.2)
  },

  /** 工具棚里买（≈ main Shop.onShopTool 的买那一支）：买到记埋点（没有 via）和成绩 */
  buyFromShop(id: string): boolean {
    if (State.owned[id]) return false
    if (!State.buyTool(id)) return false
    AdService.logEvent('tool_buy', { id, price: Run.toolPrice(id) ?? 0, contract: Contract.def ? Contract.def.id : 'free' })
    Records.noteTool(id)
    if (Flow.onShopBought) Flow.onShopBought(id)
    hooks.sfx('coin_ding')
    hooks.toast('买到' + (State.toolDef(id) || { name: id }).name, 'good', 2.0)
    return true
  },

  /** 工具升一级（工具棚）：成功记埋点和成绩（满级称号） */
  buyToolLevel(id: string): [boolean, string | undefined] {
    const res = State.buyToolLevel(id)
    if (res[0]) {
      const lv = State.toolLevel(id)
      AdService.logEvent('tool_level', { id, lv })
      Records.noteLevel(id, lv, Run.levelMax())
      hooks.sfx('coin_ding')
      hooks.toast(`升到Lv${lv}！`, 'good', 1.8)
    }
    return res
  },

  /** 通用升级一级（工具棚） */
  buyUpgrade(id: string): boolean {
    if (!State.buyUpgrade(id)) return false
    AdService.logEvent('upgrade_level', { id, lv: State.up[id] })
    hooks.sfx('coin_ding')
    return true
  },

  /**
   * 「金币不够」/「获取工具」弹窗的内容 ≈ ShortPanel.Open（原版 7dfc5a9）：本段不卖 / 已经有了 / 炸药不弹；钱够又不能看视频直接拥有时
   * 也不弹（工具栏直接买），返回 null。adMode：free = 看视频直接拥有（本段没拥有的里破坏力最低那件；这时钱够也弹，标题「获取工具」，
   * 底部按钮「花 X 买下」）/ gap = 差额 ≤ 价格 × 20% 看广告补齐差价 / null 没有广告按钮。track = 顺手记一次露出埋点（打开时）
   */
  shortInfo(id: string, track = true): {
    id: string; name: string; price: number; have: number; gap: number; canAd: boolean; adMode: 'free' | 'gap' | null; affordable: boolean
    adNote?: string; adRemain?: number; adTotal?: number
  } | null {
    const def = State.toolDef(id)
    if (!def || def.blastOnly || State.owned[id]) return null
    const listPrice = Run.toolPrice(id)
    if (listPrice === undefined) return null
    const [price, gap] = State.toolShortfall(id)
    const free = AdOffers.canFreeTool(id)
    if (gap === undefined && !free) return null
    const affordable = gap === undefined
    const adMode: 'free' | 'gap' | null = free ? 'free' : (gap !== undefined && AdOffers.canCoverGap(id) ? 'gap' : null)
    const out: any = {
      id, name: def.name, price: price ?? listPrice, have: Math.max(0, Math.floor(State.coins)), gap: gap ?? 0,
      canAd: adMode !== null, adMode, affordable,
    }
    if (adMode === 'free') {
      out.adNote = '不花钱，本单有效（本段没拥有的工具里最低的那件才能看视频拿，不能跳着拿）'
      out.adRemain = AdService.remainingThisContract('tool_free')
      out.adTotal = AdService.PLACEMENTS.tool_free.perContract
      if (track) AdOffers.trackFreeToolOffer()
    } else if (adMode === 'gap') {
      out.adNote = `看完广告：你付现有的 ${formatNum(price! - gap!)}，差的 ${formatNum(gap!)} 由广告补上`
      out.adRemain = AdService.remainingThisContract('tool_short')
      out.adTotal = AdService.PLACEMENTS.tool_short.perContract
      if (track) AdOffers.trackGapOffer()
    }
    return out
  },

  /**
   * 「金币不够」/「获取工具」弹窗里点了广告按钮 ≈ ShortPanel.Watch：free = 看视频直接拥有（不花钱）；gap = 点的那一刻钱已经够了就按原价
   * 直接买（不放广告、不占次数），否则看广告补差价。返回拿到没有（拿到时埋点已记、集成层关弹窗换工具）
   */
  async watchShort(id: string): Promise<boolean> {
    const info = Flow.shortInfo(id, false)
    if (info && info.adMode === 'free') {
      const got = await AdOffers.watchFreeTool(id)
      if (!got) return false
      Flow.afterBarBuy(got.id, got.price, 0, undefined, true)
      return true
    }
    if (State.toolShortfall(id)[0] === undefined) return Flow.buyDirect(id)
    const got = await AdOffers.watchToolGap(id)
    if (!got) return false
    Flow.afterBarBuy(got.id, got.price, got.paid, got.gap)
    return true
  },

  /** 工具棚详情里「看视频直接拥有」（原版 7dfc5a9 Shop.FreeTool）：拿到返回 true（埋点、飘字已记；集成层换上） */
  async watchFreeTool(id: string): Promise<boolean> {
    const got = await AdOffers.watchFreeTool(id)
    if (!got) return false
    Flow.afterBarBuy(got.id, got.price, 0, undefined, true)
    return true
  },

  // ------------------------------------------------------------------ 耗材
  /**
   * 电费 / 油费：打到东西才扣，付不起这一下就白挥 ≈ main.payUpkeep（试用武器、免耗材道具不收；手工工具没有耗材）。
   * pos = 命中点（飘「电费 -3」用）。返回 false = 这一下白挥（集成层不结算伤害）
   */
  payUpkeep(tool: ToolDef, pos: Vec3 | null): boolean {
    if (towerOn()) return true // 原版 2bf27d7：爬塔免耗材
    const u = tool.upkeep
    if (!u || u.kind === 'explosive') return true
    if (State.isTrialTool(tool.id)) return true // 试用武器免耗材
    if (Buffs.freeUpkeep()) return true // 限时道具「免耗材」/ 广告「免耗材 3 分钟」
    const name = CFG.Upkeep.names[u.kind] || '耗材'
    if (!Upkeep.pay(u.kind, u.per)) {
      if (upkeepToastT_ <= 0) {
        hooks.toast(`付不起${name}，先卖渣`, 'warn', 3.0)
        upkeepToastT_ = 3.5
      }
      AdOffers.offerUpkeep() // 广告 free_upkeep：免耗材 3 分钟（含炸药）
      hooks.sfx('whoosh', { gain: 0.4, minGap: 0.3 })
      return false
    }
    const f = upkeepFloat_
    f.amount += u.per * Upkeep.scale()
    f.kind = u.kind
    if (f.t <= 0 && f.amount >= 1) {
      hooks.float(pos, `${name} -${formatNum(Math.floor(f.amount + 0.5))}`, 'rgb(235,120,90)' as ToastKind, 15) // 原版 main.lua 第 978 行 { 235, 120, 90 }
      f.amount = 0
      f.t = 1.0
    }
    return true
  },

  /**
   * 点火时按包扣炸药钱 ≈ main.payCharges：免耗材期间不收；付不起这几包就不点火（返回 null，并弹「免耗材」补给条）。
   * 返回提示里附带的一段「 · 炸药 N 包 -X」
   */
  payCharges(n: number): string | null {
    if (towerOn()) return '' // 原版 2bf27d7：爬塔免炸药费
    const price = Upkeep.packPrice()
    if (price <= 0 || n <= 0) return ''
    if (Buffs.freeUpkeep()) return ` · 免耗材道具：${n} 包炸药不收钱`
    const cost = n * price
    if (!Upkeep.pay('explosive', cost)) {
      hooks.toast('炸药钱不够，先卖渣', 'warn', 2.8)
      AdOffers.offerUpkeep()
      return null
    }
    AdService.logEvent('consumable_spend', { kind: 'explosive', amount: cost, contract: Contract.def ? Contract.def.id : 'free' })
    return ` · 炸药 ${n} 包 -${formatNum(cost)}`
  },

  /** 贴第 packs 包前查钱（贴时就按引爆时要付的总数查）≈ main.placeCharge 里的检查；false = 不让贴 */
  canPlaceCharge(packs: number): boolean {
    const price = Upkeep.packPrice()
    if (!towerOn() && price > 0 && !Buffs.freeUpkeep() && Upkeep.available() < price * packs) {
      hooks.toast('炸药钱不够，先卖渣', 'warn', 2.8)
      AdOffers.offerUpkeep()
      return false
    }
    return true
  },

  // ------------------------------------------------------------------ 进账
  /**
   * 吸到一块碎渣 ≈ main.onCollect：袋满且拿着黑洞吸渣炮（autoCompress）→ 就地压缩折现（售价 × 0.85）；否则进袋。
   * 返回 compressed / bagged
   */
  onCollect(value: number, mat: string, cells: number, tool: ToolDef | null | undefined): 'compressed' | 'bagged' {
    if (State.bagFull() && tool && tool.autoCompress) {
      const pay = Math.max(1, Math.floor(value * State.grinderPriceMul() * Buffs.priceMul() * 0.85 + 0.5))
      State.addCoins(pay)
      Contract.onEarned(pay)
      Contract.onDelivered(cells)
      hooks.pulseCoins()
      return 'compressed'
    }
    State.addToBag(value, mat, cells)
    return 'bagged'
  },

  /** 粉碎机吃进一批（清运率）≈ main Grinder.onFeed */
  onGrinderFeed(cells: number) {
    Contract.onDelivered(cells)
  },

  /** 粉碎机出钱 ≈ main Grinder.onPayout（暴击飘字集成层做） */
  onGrinderPayout(amount: number) {
    State.addCoins(amount)
    Contract.onEarned(amount)
    Contract.onDebris(amount)
    hooks.pulseCoins()
  },

  /** 街边 / 室内道具砸坏 ≈ main.onPropBreak（箱子先交给 Crates.open）：cash = 这次摆的道具给不给现金；返回给了多少 */
  onPropBreak(coins: number, cash: boolean): number {
    if (towerOn()) Tower.addStat('props', 1)
    else State.stats.props = (State.stats.props || 0) + 1
    if (!cash) return 0
    if (towerOn()) {
      Tower.addCoins(coins) // 原版 2bf27d7：爬塔进塔钱包
    } else {
      State.addCoins(coins)
      Contract.onEarned(coins)
    }
    hooks.pulseCoins()
    return coins
  },

  /** 楼体里的保险箱格子被打掉 ≈ main.lootSafes：fresh = 新撬开的保险箱个数（统计用），n = 这次打掉的保险箱格数；返回给的现金 */
  onSafeCells(n: number, fresh: number, cash: boolean): number {
    if (fresh > 0) {
      if (towerOn()) Tower.addStat('safes', fresh)
      else State.stats.safes = (State.stats.safes || 0) + fresh
    }
    const per = CFG.Materials.safe.loot || 0
    if (n <= 0 || per <= 0 || !cash) return 0
    const amount = n * per
    if (towerOn()) {
      Tower.addCoins(amount)
    } else {
      State.addCoins(amount)
      Contract.onEarned(amount)
    }
    hooks.pulseCoins()
    return amount
  },

  // ------------------------------------------------------------------ 累计统计（State.stats；称号跟着重判）
  // 爬塔里（原版 2bf27d7 addCellsStat / Tower.AddStat / MaxStat）一律记进塔存档的 stats，合同统计一个字都不动
  /** 拆掉了几格（体积折算后） */
  noteCells(n: number) {
    if (towerOn()) { Tower.addStat('totalCells', n); return }
    State.stats.cells += n; Records.version++
  },
  /** 一下打碎几格 */
  noteHit(n: number) {
    if (towerOn()) { Tower.maxStat('bestHit', n); return }
    if (n > (State.stats.bestHit || 0)) { State.stats.bestHit = n; Records.version++ }
  },
  /** 连击数 */
  noteCombo(c: number) {
    if (towerOn()) { Tower.maxStat('bestCombo', c); return }
    if (c > (State.stats.bestCombo || 0)) { State.stats.bestCombo = c; Records.version++ }
  },
  /** 一次塌下几格 */
  noteCollapse(n: number) {
    if (towerOn()) { Tower.maxStat('bigCollapse', n); return }
    if (n > (State.stats.bigCollapse || 0)) { State.stats.bigCollapse = n; Records.version++ }
  },
  /** 被砸晕 / 震晕 */
  noteStun() {
    if (towerOn()) { Tower.addStat('stuns', 1); return }
    State.stats.stuns = (State.stats.stuns || 0) + 1; Records.version++
  },
  /** 一轮起爆了几包 */
  noteBlast(n: number) {
    if (!towerOn() && n > (State.stats.blasts || 0)) { State.stats.blasts = n; Records.version++ }
    Training.noteBlast()
  },
  /** 第一章水塔倒进黄区（爬塔第 9 层同一座水塔不算：倒对了只影响通关奖励 ×1.4） */
  noteToppleZone() {
    if (towerOn()) return
    State.stats.toppleZone = (State.stats.toppleZone || 0) + 1; Records.version++
  },

  // ------------------------------------------------------------------ 每帧
  /**
   * 工期和限时道具倒计时 ≈ main HandleUpdate 第 2663–2677 行。paused = 有弹窗（合同板、超时救援、从首页 / 暂停菜单进的工具棚…）时暂停；
   * 局内直接开的工具棚不暂停。返回 reached（达标，已提示）/ offerOvertime（集成层弹超时救援，之后算弹窗）/ settleTimeout（集成层直接按超时收工）
   */
  tickContract(realDt: number, paused: boolean): 'reached' | 'offerOvertime' | 'settleTimeout' | undefined {
    if (paused) return undefined
    if (Contract.working()) Buffs.tick(realDt) // 限时道具倒计时（和工期一样，弹窗时暂停）
    const ev = Contract.tick(realDt)
    if (ev === 'reached' && Contract.special() !== 'training') {
      hooks.toast('达标了！可收工', 'good', 3.0)
      hooks.sfx('coin_ding')
      return 'reached'
    }
    if (ev === 'timeout') return Flow.onTimeout() === 'offer' ? 'offerOvertime' : 'settleTimeout'
    return undefined
  },

  /**
   * 每帧一站式（规则这一半，≈ main HandleUpdate 里不碰场景的部分）：广告超时、首页补给牌跨零点、工期 / 道具倒计时、训练场、
   * 每秒查成就称号、8 秒一存档。开箱（Crates.update，要玩家位置）集成层另调
   */
  frame(realDt: number, paused: boolean): { event?: 'reached' | 'offerOvertime' | 'settleTimeout'; achievements: AchieveDef[]; titles: string[] } {
    AdService.update(realDt)
    AdOffers.update(realDt)
    const event = Flow.tickContract(realDt, paused)
    Training.update(realDt)
    const got = Flow.update(realDt)
    State.tick(realDt)
    return { event, ...got }
  },

  /** 每帧（realDt）：计时器、每秒查一次成就和称号；返回新达成的（集成层弹提示） */
  update(realDt: number): { achievements: AchieveDef[]; titles: string[] } {
    upkeepToastT_ = Math.max(0, upkeepToastT_ - realDt)
    upkeepFloat_.t = Math.max(0, upkeepFloat_.t - realDt)
    pendingT_ = Math.max(0, pendingT_ - realDt)
    firstHintT_ = Math.max(0, firstHintT_ - realDt)
    if (towerOn()) return { achievements: [], titles: [] } // 原版：爬塔不触发合同成就
    achieveT_ += realDt
    if (achieveT_ < 1.0) return { achievements: [], titles: [] }
    achieveT_ = 0
    return { achievements: Achieve.check(), titles: Records.checkTitlesIfChanged() }
  },

  /** 测试用 */
  _resetForTest() {
    upkeepToastT_ = 0
    upkeepFloat_ = { amount: 0, t: 0, kind: 'power' }
    pendingPick_ = null
    pendingT_ = 0
    achieveT_ = 0
    firstHintT_ = 0
  },
}


export type { ContractWall, ContractMeasure }
