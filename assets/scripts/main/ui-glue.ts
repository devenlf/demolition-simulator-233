// 主循环 ↔ 界面：每帧把主循环（game.ts）和规则单例拼成 ui/view.ts 的 UiView，界面按钮（UiCallbacks）接回主循环。
// ≈ 原版 main.lua Start() 里 Hud.Init / Shop.Build / Board.Build / CratePanel.Build / ShortPanel.Build / Settings.Build /
//   Home.Build / Pause.Build / Training.Init 传进去的那一堆回调，加上 HandleUpdateInner 末尾的 Hud.Update / UpdateContract。
// 不 import 'cc'、不碰 DOM（node 测试里也能拼 view、按「按钮」）。
import type { UiCallbacks, UiPopup, UiView, PadLayout } from '../ui/view'
import { CFG, CONTRACT_ORDER } from '../game/config-fn'
import { State } from '../game/state'
import { Records } from '../game/records'
import { Resume } from '../game/resume'
import { AdOffers, AdService } from '../game/ads'
import { Crates } from '../game/crates'
import { Training } from '../game/training'
import { Flow } from '../game/flow'
import { Achieve } from '../game/achieve'
import { Contract } from '../game/contract'
import { Buffs } from '../game/buffs'
import type { MainGame } from './game'
import { Prefs, applySetting } from './prefs'
import * as V from './views'
import { Tower } from '../game/tower/tower'
import { TowerSave, TOWER_SAVE_KEY } from '../game/tower/tower-save'
import { towerCardsView, towerHudView, towerPrepSig, towerPrepView, towerSuperView } from './tower-views'
import type { TowerSuperView } from '../ui/view'

export { newGameInput } from './game'

/** 平台无关的规则接线（Boot 和 node 测试都调）：中途存档 / 偏好的存储、免广告卡 */
export function wireRules(opts: { storage: { getItem(k: string): string | null; setItem(k: string, v: string): void | boolean; removeItem(k: string): void }; adFree?: () => boolean }) {
  Resume.setStorage(opts.storage as any)
  Prefs.storage = opts.storage as any
  if (opts.adFree) AdService.adFree = opts.adFree
  // 爬塔存档（≈ Start() 第 4315 行 TowerSave.Load）：233 只有本机存储，键 chailou233.v1.tower（不读 TapTap 版的文件）
  TowerSave.setStorage({
    read: k => opts.storage.getItem(k),
    write: (k, t) => opts.storage.setItem(k, t) !== false,
  })
  TowerSave.load()
}

export { TOWER_SAVE_KEY }

/** 底部工具栏顺序（数字键 1–9） */
export function toolbarIdsSafe(): string[] {
  try { return V.toolbarIds() } catch { return [] }
}

/** 界面弹窗名 ← 主循环弹窗名（home 不是弹窗，是页面） */
const POPUP_MAP: Record<string, UiPopup | null> = {
  home: null, pause: 'pause', brief: 'brief', result: 'result', overtime: 'overtime', shop: 'shop', settings: 'settings',
  achieve: 'achieve', records: 'records', board: 'board', crateOffer: 'crateOffer', cratePend: 'cratePend', short: 'short', iap: 'iap' as UiPopup,
}

export interface UiGlueOpts {
  /** 「在电脑上试手机按键」（≈ enableTouchPadOnPC） */
  onTryPad?: () => void
  /** 编辑按键布局（Boot 把 pad 切到编辑） */
  onPadEdit?: (on: boolean) => void
  /** 内购入口（233 免广告卡；没配置 appKey 时 iap() 返回 null） */
  iap?: () => { priceText: string; owned: boolean; productName: string; description: string; busy?: boolean; message?: string; retrySave?: boolean } | null
  iapBuy?: () => Promise<{ ok: boolean; message: string }>
  /** 233 排行榜（233DS 登录好且可玩时为真；打开平台榜单页） */
  leaderboard?: () => boolean
  openLeaderboard?: () => void
  /** 埋点（入口露出 / 打开弹窗） */
  logEvent?: (event: string, params: Record<string, unknown>) => void
}

export class UiGlue {
  readonly view: UiView
  private shortInfo: ReturnType<typeof Flow.shortInfo> = null
  private shortFor = -1
  private shopSig = ''
  private shopRev = 0
  private boardSig = ''
  private homeCache: { sig: string; v: any } | null = null
  /** 这次运行记过「要不要开始新手教程」弹出没有（原版 2bf27d7 Home askShownLogged_：每次启动只记一次） */
  private askShownLogged = false
  private resultCache: { seq: number; v: any } | null = null
  private briefCache: { sig: string; v: any } | null = null
  private iapState = { busy: false, message: '', seq: 0 }
  /** 这次打开工具棚记过露出的广告按钮（每次打开每种一次 ad_offer，≈ Shop.lua free_.offered / maxOffered / toolOffered） */
  private shopOffered = { seq: -1, set: new Set<string>() }
  /** 爬塔整备面板：存档签名变了就 +1 重排 */
  private towerPrepSig = ''
  private towerPrepRev = 0
  /** 超武面板：同一版本（rev / 打开次数 / 页签）不重拼 */
  private towerSuperCache: TowerSuperView | null = null

  constructor(private g: MainGame, private opts: UiGlueOpts = {}) {
    this.view = {
      page: 'home', popups: [], mobile: g.isMobile,
      hud: {
        coins: 0, bag: 0, bagCap: 1, aim: 'none', charging: false, charge: 0, combo: 0, tools: [], upgradeDot: false,
        unstuckFlash: false, buffs: [], contractMini: false, floats: [], labels: [],
      },
      home: { mainMode: 'start', mainSub: '', rank: '', totalStars: 0, completed: 0, trainingFresh: true },
      pad: { active: g.isMobile, tool: 'hammer', charge: 0, charging: false, blast: 0, floating: true },
    }
  }

  /** 每帧拼界面数据（≈ Hud.Update / UpdateContract / Home.Refresh / 各面板 Refresh） */
  /** screen = 1 基准像素多少 CSS 像素 + 视口 CSS 宽高（飘字在基准像素里摆位置；Boot 给 DomUi 的；node 测试不给按 1 倍 1150×531） */
  build(toScreen: (x: number, y: number, z: number) => { x: number; y: number } | null, screen?: { scale: number; w: number; h: number }): UiView {
    const g = this.g, v = this.view
    const pop = g.popups
    const modal = g.isModal()
    const homeOpen = pop.isOpen('home')
    // 局内 HUD：首页开着、或者正在从首页点开的面板里都藏起来（≈ Hud.IsPlayHudVisible）
    v.page = homeOpen || (pop.origin() === 'home' && pop.anyOpen()) ? 'home' : 'play'
    v.popups = pop.list().map(n => POPUP_MAP[n]).filter((p): p is UiPopup => !!p)
    v.mobile = g.isMobile
    v.fade = g.hud.fadeAlpha()
    v.toast = g.hud.toast
    v.notice = g.hud.notice
    v.titleToast = g.hud.titleToast

    // ---------------------------------------------------------------- HUD
    const cur = g.tools.current()
    const curId = cur ? cur.id : State.tool
    const h = v.hud
    h.coins = State.coins
    h.coinPulse = g.hud.coinPulse
    h.bag = State.bag.count
    h.bagCap = State.bagCap()
    // 左上耗材行（≈ 原版 0d4b045 Hud.Update 的 costTool = Tools.Current()、costFree = Buffs.FreeUpkeep()）
    const [costText, costKind] = V.costLine(cur as any, Buffs.freeUpkeep())
    h.cost = costText ? { text: costText, kind: costKind } : null
    h.aim = g.aim.warn ? 'warn' : g.aim.ok ? 'ok' : 'none'
    h.aimText = g.aim.text
    h.charging = g.tools.isCharging()
    h.charge = g.tools.chargeLevel()
    h.combo = g.combo
    h.hint = V.hudHint(g.hintScene())
    g.hud.checkTip('aim', h.aimText, true)   // ≈ Hud.CheckTip（原版 bbb1d77：准星 / 底部 / 合同条特殊条件超 10 字打 [LongTip]）
    g.hud.checkTip('hint', h.hint, true)
    h.tools = V.toolbarView(curId)
    const towerOn = Tower.active()
    h.upgradeDot = !towerOn && V.upgradeDot()
    h.freeHome = Contract.state === 'free' || towerOn   // 原版 bbb1d77：自由拆右上「首页」；2bf27d7 爬塔也有
    h.hideUpgrade = towerOn                            // 爬塔：「升级」换成「整备」
    h.unstuckFlash = g.hud.isUnstuckFlashing()
    // 全屏闪光（≈ Hud.ScreenFlash：爬塔巨锤蓄满一锤 0.16 秒暖金）
    const fo = g.hud.flashOpacity()
    h.screenFlash = fo > 0 ? { r: g.hud.flash.r, g: g.hud.flash.g, b: g.hud.flash.b, opacity: fo } : null
    h.group = g.ui.group
    // 右上「待领」（≈ Hud.SetPending(list)）：第一条最快过期
    const pd = g.ui.pending
    h.offer = pd && pd.length > 0 ? { count: pd.length, key: pd[0].key, name: pd[0].name, remain: pd[0].remain, icon: pd[0].icon } : null
    h.buffs = V.buffsView()
    if (towerOn) {
      // 原版 2bf27d7：爬塔顶栏一行 + 词缀小字；耗材行、渣土袋藏起来
      h.cost = null
      h.contract = null
      h.tower = towerHudView(g.tower.nextVisible)
      if (h.tower.bar) g.hud.checkTip('special', h.tower.bar.special, true)
    } else {
      h.tower = null
      h.contract = V.contractBarView(g.specialScene())
      if (h.contract) g.hud.checkTip('special', h.contract.special, true)
    }
    h.contractMini = Prefs.hudMini
    // 主动技能（原版 2bf27d7：带 skill 的武器；电脑上出按钮，触控面板启用时由面板的「技能」键负责）
    const skill = g.skillStatus()
    // 原版 Hud.lua 第 2085 行：有弹窗时藏起来
    h.ult = skill && !g.isMobile && !modal ? { cd: skill.cd, cdMax: skill.cdMax, name: skill.name } : null
    h.banner = g.ui.banner ? { kind: g.ui.banner.kind, text: g.ui.banner.text, remain: g.ui.banner.remain ?? null, total: g.ui.banner.total ?? null } : null
    h.boost = g.ui.boost && !g.ui.cratesModal ? V.boostCardView(g.ui.boost, g.ui.boostLeft) : null
    g.hud.combo = g.combo   // 飘字要让开准星旁的连击字
    const pr = g.hud.project(toScreen, screen)
    h.floats = pr.floats
    h.labels = pr.labels
    h.perf = g.hud.perf

    // ---------------------------------------------------------------- 首页（数据变了才重拼）
    if (v.page === 'home') {
      const sig = [Contract_sig(), State.totalStars(), State.tutorialDone, State.tutorialAsked, State.unlockAll, Records.version, JSON.stringify(g.ui.daily),
        Tower.floor(), Tower.best(), Tower.isFirstEntry()].join('|')
      if (!this.homeCache || this.homeCache.sig !== sig) this.homeCache = { sig, v: V.homeView(g.ui.daily) }
      v.home = this.homeCache.v
      if (homeOpen && v.home.askTutorial && !this.askShownLogged) {
        this.askShownLogged = true
        AdService.logEvent('tutorial_ask', { answer: 'shown' })
      }
      const iap = this.opts.iap ? this.opts.iap() : null
      ;(v.home as any).iap = iap ? { priceText: iap.priceText, owned: iap.owned } : null
      if (iap && this.opts.logEvent) this.opts.logEvent('iap_entry_view', { source: 'home' }) // 每次运行只报一次（平台层去重）
    }

    // ---------------------------------------------------------------- 弹窗
    v.brief = null
    if (pop.isOpen('brief')) {
      const sig = [g.ui.briefSeq, JSON.stringify(g.ui.briefSupply), g.ui.briefDaily].join('|')
      if (!this.briefCache || this.briefCache.sig !== sig) {
        const b = V.briefView(g.ui.briefSeq, g.ui.briefSupply as any, g.ui.briefDaily)
        this.briefCache = { sig, v: b }
      }
      v.brief = this.briefCache.v
    }
    v.result = null
    if (pop.isOpen('result') && g.ui.result) {
      if (!this.resultCache || this.resultCache.seq !== g.ui.resultSeq) {
        const r = g.ui.result
        this.resultCache = { seq: g.ui.resultSeq, v: V.resultView(r.r, r.def, g.ui.resultSeq, r.training, r.extra) }
      }
      v.result = this.resultCache.v
    }
    v.overtime = pop.isOpen('overtime') ? V.overtimeView() : null
    v.shop = null
    if (pop.isOpen('shop')) {
      const s = g.ui.shop
      const sig = [s.openSeq, s.rev, State.coins | 0, State.tool, JSON.stringify(State.owned), JSON.stringify(State.toolLv), JSON.stringify(State.up),
        State.trialTool, AdService.usedThisContract('free_upgrade')].join('|')
      if (sig !== this.shopSig) { this.shopSig = sig; this.shopRev++ }
      v.shop = V.shopView(s.mode, s.openSeq, this.shopRev, { tab: s.tab, select: s.select, seg: s.seg })
    }
    v.board = null
    if (pop.isOpen('board')) {
      const sig = [g.ui.boardSeq, g.ui.boardRev, State.totalStars(), State.unlockAll].join('|')
      if (sig !== this.boardSig) { this.boardSig = sig; g.ui.boardRev++ }
      v.board = V.boardView(g.ui.boardSeq, g.ui.boardRev, !!CFG.DevTools)
    }
    v.pause = pop.isOpen('pause') ? V.pauseView() : null
    v.settings = pop.isOpen('settings') ? V.settingsView(g.ui.settingsSeq, g.ui.settingsPage, g.isMobile, !!CFG.DevTools) : null
    v.crateOffer = pop.isOpen('crateOffer') && g.ui.offer ? V.crateOfferView(g.ui.offer) : null
    v.cratePend = pop.isOpen('cratePend')
      ? { rows: g.ui.pendList.map(e => ({ key: e.key, title: e.title, desc: e.desc, icon: e.icon, remain: e.remain, free: !!e.free })) }
      : null
    v.short = null
    if (pop.isOpen('short') && g.ui.shortId) {
      // Flow.shortInfo 顺手记露出埋点：每次打开只读一次
      if (this.shortFor !== g.ui.shortSeq) { this.shortFor = g.ui.shortSeq; this.shortInfo = Flow.shortInfo(g.ui.shortId) }
      if (this.shortInfo) v.short = V.shortView(this.shortInfo)
    }
    v.achieve = pop.isOpen('achieve') ? V.achieveView(Object.keys(State.achieved).length) : null
    v.records = pop.isOpen('records') ? V.recordsView(g.ui.recordsSeq, Records.version, g.ui.recordsTab, g.ui.recordsSelect) : null
    if (v.records) v.records.leaderboard = !!this.opts.leaderboard?.()
    if (pop.isOpen('iap')) {
      const iap = this.opts.iap ? this.opts.iap() : null
      ;(v as any).iap = iap ? { openSeq: this.iapState.seq, productName: iap.productName, description: iap.description, priceText: iap.priceText,
        owned: iap.owned, busy: iap.busy ?? this.iapState.busy, message: iap.message ?? this.iapState.message, retrySave: !!iap.retrySave } : null
    } else {
      ;(v as any).iap = null
    }

    // ---------------------------------------------------------------- 爬塔整备 / 卡片 / 搬运中（原版 2bf27d7 TowerPanel / TowerCards / Hud.SetLoading）
    const tg = g.tower
    if (tg.prepOpen && Tower.active()) {
      const sig = towerPrepSig() + '|' + tg.prepRev + '|' + tg.prepTab + '|' + tg.panel + '|' + tg.superTab
      if (sig !== this.towerPrepSig) { this.towerPrepSig = sig; this.towerPrepRev++ }
      v.towerPrep = towerPrepView(tg.prepSeq, this.towerPrepRev, tg.prepTab)
      // 超武面板（≈ TowerPanel view_ = super）：和整备共用「开着」，界面按 panel 切两块的显隐
      v.towerPrep.panel = tg.panel
      if (tg.panel === 'super') {
        const c = this.towerSuperCache
        if (!c || c.rev !== this.towerPrepRev || c.openSeq !== tg.superSeq || c.tab !== tg.superTab) {
          this.towerSuperCache = towerSuperView(tg.superSeq, this.towerPrepRev, tg.superTab)
        }
        v.towerPrep.super = this.towerSuperCache
      } else {
        v.towerPrep.super = null
      }
    } else {
      v.towerPrep = null
    }
    v.towerCards = Tower.active() ? towerCardsView(tg.cardsRev) : null
    v.towerLoading = tg.loadingText

    // ---------------------------------------------------------------- 训练任务卡（有弹窗时藏起来）
    const card = Training.card()
    v.training = card && !modal ? V.trainingView(card) : null

    // ---------------------------------------------------------------- 触控面板
    const p = v.pad
    p.active = g.isMobile
    p.forced = g.padForced
    p.tool = curId
    p.verb = (g.tools.current() as any)?.verb ?? null // 原版 main.lua 第 5653 行
    p.charge = g.tools.chargeLevel()
    p.charging = g.tools.isCharging()
    p.blast = g.blast.count() > 0 && !g.blast.armed() ? g.blast.count() : 0
    p.firing = g.tools.isFiring()
    p.canJump = g.player.canJump()
    p.skill = skill
    // 原版 2bf27d7 TouchPad.SetStatus cdLeft / cdFrac：爬塔里攻击键冷却倒计时
    p.cdLeft = g.atkCd.left
    p.cdFrac = g.atkCd.frac
    p.layout = V.padLayoutFromState()
    p.floating = State.pad.floating !== false
    p.editing = g.ui.padEditing
    return v
  }

  /** 界面按钮回调（≈ main.lua Start() 里各面板 Build 的回调表） */
  callbacks(): UiCallbacks {
    const g = this.g
    const go = (p: Promise<unknown> | void) => { if (p && typeof (p as any).catch === 'function') (p as Promise<unknown>).catch(e => g.log('[ui] ' + String(e))) }
    const hideResult = () => { g.popups.close('result'); g.popups.close('overtime'); g.adWeaponFx.clear(); AdOffers.resetContract() }
    // 首页按钮埋点 ≈ Home.lua logClick：按钮名照原版（tile id board / shop / achieve、settings、training、daily_crate、main_<模式>），
    // 原版「排行榜」tile 的 rank 在 233 版是「成绩」，记 records
    const click = (button: string) => AdService.logEvent('home_click', { button })
    return {
      onUiClick: () => g.sfx('ui_click'),
      // ---- 首页（≈ Home.Build）
      onHomeMain: (mode, id) => {
        click('main_' + mode)
        if (mode === 'continue') { g.popups.close('home'); g.popups.resumePlay(); return }
        if (mode === 'start') { go(g.requestStart(CONTRACT_ORDER[0])); return }
        if (id) go(g.requestStart(id))
      },
      onHomeTraining: () => { click('training'); go(g.onHomeTraining('home')) },
      onHomeBoard: () => { click('board'); g.openBoard() },
      onHomeCatalog: () => { click('shop'); g.openCatalog() },
      onHomeAchieve: () => { click('achieve'); g.openAchieve() },
      onHomeRecords: () => { click('records'); g.openRecords(null) },
      onOpenLeaderboard: () => { click('leaderboard'); this.opts.openLeaderboard?.() },
      onHomeSettings: () => { click('settings'); g.openSettings() },
      onHomeDaily: () => {
        click('daily_crate')
        // 今日首单补给牌 = 点主按钮
        const hv = V.homeView(g.ui.daily)
        click('main_' + hv.mainMode) // 原版补给牌走 PressMain，再记一条 main_<模式>
        if (hv.mainMode === 'continue') { g.popups.close('home'); g.popups.resumePlay() } else go(g.requestStart(hv.contractId || CONTRACT_ORDER[0]))
      },
      onHomeTutorialAnswer: yes => go(g.answerTutorial(yes)),
      // ---- 爬塔（原版 2bf27d7：首页第二按钮、右上整备、整备面板、四张卡）
      onHomeTower: () => { click('tower'); g.onHomeTower() },
      onTowerPrep: () => { if (Tower.active()) Tower.openPrep() },
      // 右上「超武」≈ main.lua 第 4468–4471 行：RequestView("super") + Tower.OpenPrep（同整备一样暂停本层，关掉回本层）
      onTowerSuper: () => { if (Tower.active()) g.tower.openSuper(false) },
      // 右上「直达下一栋」≈ main.lua 第 4472 行 onTowerNext → Tower.TeleportToNext（过图途中才有）
      onTowerNext: () => { if (Tower.active()) Tower.teleportToNext() },
      onTowerPrepTab: tab => { g.tower.prepTab = tab === 'skills' ? 'skills' : 'weapons'; g.tower.prepRev++ },
      onTowerPrepAction: (action, id) => g.tower.prepAction(action, id),
      onTowerSuperTab: tab => g.tower.setSuperTab(tab),
      onTowerSuperAction: (action, id) => g.tower.superAction(action, id),
      onTowerCard: (action, arg) => g.tower.cardAction(action, arg),
      // ---- 局内 HUD（≈ Hud.Init 的 cb）
      onToolClick: id => g.equip(id),
      onToolBuy: id => { g.tryBuyFromBar(id) },
      onUpgrade: () => g.openShop(),
      onUnstuck: () => { g.unstuck() },
      onPause: () => g.openPause(),
      onGroup: () => g.cycleGroup(),
      // ≈ onFreeHome：爬塔 Tower.Exit（回首页，合同 State 还原），自由拆 V2.Home.Open（没有中途存档可存）
      onFreeHome: () => { if (Tower.active()) Tower.exit(); else g.openHome() },
      onOffer: () => Crates.openPending(),
      onPendWatch: key => go(Crates.watchPending(key)),
      onPendDrop: key => Crates.dropPending(key),
      onUltimate: () => g.fireUltimate(),
      onSettle: () => g.settleContract('settle'),
      onContractMini: mini => Prefs.setHudMini(mini),
      onBannerAd: kind => go(AdOffers.trigger(kind)),
      onBannerDismiss: kind => AdOffers.dismiss(kind),
      onBoostWatch: () => go(Crates.watchBoost()),
      onBoostDismiss: () => Crates.dismissBoost(),
      onPopupClose: p => {
        if ((p as string) === 'iap') { g.popups.close('iap'); g.popups.back('iap'); return }
        g.closePopup(p as any)
      },
      // ---- 合同书
      onStamp: met => {
        if (g.popups.isOpen('brief')) g.ui.stamping = true
        g.sfx('stamp', { gain: met ? 1.0 : 0.8, pitch: met ? 1.0 : 0.85 })
      },
      onBriefBegin: () => g.beginContract(),
      onBriefBack: () => g.briefBack(),
      onBriefSupply: () => go(AdOffers.trigger('start_supply')),
      // ---- 验收单
      // 原版 onBoard = toggleBoard：收起验收单 / 超时救援、清超武特效、清爬塔冷却、合同工具冷却复位（以前少了后两步）、本单广告次数复位、开合同板
      onResultBoard: () => { if (g.popups.isOpen('board')) hideResult(); else g.toggleBoard() },
      onTrainingNext: () => { g.popups.close('result'); go(g.requestStart(CONTRACT_ORDER[0])) },
      onResultRestart: () => go(g.restartContract()),
      onResultHome: () => { g.popups.close('result'); g.popups.close('overtime'); AdOffers.resetContract(); g.openHome() },
      onResultRecords: () => {
        const id = g.ui.result ? g.ui.result.def.id : null
        hideResult()
        g.openRecords(id, 'records')
      },
      onResultFree: () => g.freeMode(),
      onStar: i => g.sfx('coin_ding', { gain: 0.5 + i * 0.15, minGap: 0.01 }),
      onLedger: () => { /* 原版逐行入账没有音效 */ },
      // ---- 超时救援
      onOvertimeAd: () => go(AdOffers.trigger('overtime')),
      onOvertimeSkip: () => { g.popups.close('overtime'); g.settleContract('timeout') },
      // ---- 工具棚（≈ Shop.Build 的 cb + Shop.Action 的 focus）
      onShopTool: id => {
        const wasOwned = State.owned[id] === true
        if (State.owned[id]) g.equip(id)
        else if (Flow.buyFromShop(id)) { /* 换上在 Flow.buyFromShop 里（onShopBought，提示之前） */ }
        else if (State.hasTool(id)) g.equip(id)
        if (V.shopFocusDone(g.ui.shop.focus, id, wasOwned)) {
          // 从工具栏点进来买的：买到就回去干活
          g.popups.close('shop')
          g.popups.back('shop')
          return
        }
        g.ui.shop.select = id
        g.ui.shop.rev++
      },
      onShopTab: () => { g.ui.shop.focus = null },
      onShopLevelUp: id => {
        const [ok, why] = Flow.buyToolLevel(id)
        if (!ok && why) g.hud.showToast(why, 'warn', 1.8)
        g.ui.shop.select = id
        g.ui.shop.rev++
      },
      onShopFreeLevel: id => go(AdOffers.watchUpgrade('weapon', id).then(() => { g.ui.shop.rev++ })),
      onShopUpgrade: id => {
        if (Flow.buyUpgrade(id)) g.bagFullWarned = false
        g.ui.shop.tab = 'up'
        g.ui.shop.rev++
      },
      // 原版 7dfc5a9：通用升级页每项「一键满级」（upgrade_max，不限次数）
      onShopFreeUpgrade: id => go(AdOffers.watchUpgradeMax(id).then(() => { g.ui.shop.tab = 'up'; g.ui.shop.rev++ })),
      // 详情里「看视频直接拥有」（tool_free）：拿到换上；从工具栏点进来的拿到就回去干活（≈ Shop.FreeTool）
      onShopFreeTool: id => go(Flow.watchFreeTool(id).then(got => {
        if (!got) return // 换上在 Flow.afterBarBuy 里
        if (g.ui.shop.focus === id) {
          g.popups.close('shop')
          g.popups.back('shop')
          return
        }
        g.ui.shop.select = id
        g.ui.shop.rev++
      })),
      onShopAdShown: placement => {
        const so = this.shopOffered
        if (so.seq !== g.ui.shop.openSeq) { so.seq = g.ui.shop.openSeq; so.set.clear() }
        if (so.set.has(placement)) return
        so.set.add(placement)
        if (placement === 'free_upgrade') AdOffers.trackUpgradeOffer()
        else if (placement === 'upgrade_max') AdOffers.trackUpgradeMaxOffer()
        else if (placement === 'tool_free') AdOffers.trackFreeToolOffer()
      },
      // ---- 合同板
      onBoardPick: id => go(g.onBoardPick(id)),
      onBoardUnlockAll: () => g.unlockAllForTest(),
      // ---- 暂停（≈ Pause.Build）
      onResume: () => g.closePause(),
      // ≈ Pause.Build：爬塔里「工具棚」= 整备、「合同板」不响应、「回首页」= 退塔
      onPauseShop: () => { if (Tower.active()) Tower.openPrep(); else g.openShop() },
      onPauseBoard: () => { if (!Tower.active()) g.toggleBoard() },
      onPauseSettings: () => g.openSettings(),
      onPauseHome: () => {
        if (Tower.active()) { g.popups.close('pause'); Tower.exit(); return }
        g.saveResume(); g.openHome()
      },
      // ---- 设置
      onSetting: (key, value) => {
        applySetting(key, value)
        // 拆除区光墙：场景里立刻全显示 / 全藏（≈ Settings.lua 第 112 行 onChange → LightWall.SetEnabled）
        if (key === 'lightWall') g.lightWalls.setEnabled(Prefs.lightWall)
      },
      onPadEditStart: () => {
        g.popups.close('settings')
        g.ui.padEditing = true
        if (this.opts.onPadEdit) this.opts.onPadEdit(true)
      },
      onTryPad: () => {
        if (this.opts.onTryPad) this.opts.onTryPad()
        g.hud.showToast('已切成手机按键', 'white', 2.4)
      },
      onReset: () => { g.popups.close('settings'); go(g.resetProgress()) },
      onDevUnlockAll: () => g.unlockAllForTest(),
      onDevPerf: () => g.togglePerf(),
      onDevPerfDistrict: () => { /* 原版真机性能样机（28 栋片区）只在测试版有，233 版不搬 */ },
      onDevNextLevel: () => g.debugNextLevel(),
      // ---- 金色军火箱（≈ CratePanel.Build）
      onCrateWatch: () => go(Crates.watchWeapon()),
      onCrateLater: () => Crates.laterOffer(),
      onCrateDecline: () => Crates.declineOffer(),
      // ---- 金币不够 / 获取工具（≈ ShortPanel.Build：看广告补齐差价 / 看视频直接拥有以后和工具栏直接买一样换上）
      onShortAd: () => {
        const id = g.ui.shortId
        if (!id) return
        go(Flow.watchShort(id).then(got => {
          if (!got) return
          g.popups.close('short') // 已在 onBarBought 里关过；换上也在那里
        }))
      },
      // 底部按钮：钱够「花 X 买下」（和工具栏点一下一样），不够「知道了」（≈ ShortPanel.Ok）
      onShortOk: () => {
        const id = g.ui.shortId
        // 原版 ShortPanel.Ok：只有打开时就钱够（按钮是「花 X 买下」）才买；打开时是「知道了」、开着时钱凑够了也只关掉
        const affordable = !!(this.shortInfo && this.shortInfo.id === id && this.shortInfo.affordable)
        g.popups.close('short')
        if (affordable && id && State.toolShortfall(id)[1] === undefined && !State.owned[id]) Flow.buyDirect(id) // 换上在 Flow.afterBarBuy 里
      },
      // 广告按钮加载中再点（≈ Theme.OnAdBusyTap）/ 有没有请求在进行（≈ Theme.AdBusy）
      onAdBusyTap: () => g.hud.showToast(AdService.failText(null, 'busy') || '视频正在加载…', 'white', 1.8),
      onAdBusyQuery: () => AdService.isBusy(),
      // ---- 成绩 + 称号墙
      onEquipTitle: id => { Records.equip(id); Records.save() },
      onTitlesSeen: () => { Records.markSeen(); Records.save() },
      // ---- 新手训练场
      onTrainSkip: () => Training.skip(),
      onTrainExit: () => Training.exit(),
      onTrainConfirm: () => Training.confirm(),
      // ---- 触控面板布局编辑（≈ TouchPad.EndEdit → Settings 的回调）
      onPadEditEnd: (saved: boolean, layout: PadLayout | null) => {
        g.ui.padEditing = false
        if (this.opts.onPadEdit) this.opts.onPadEdit(false)
        if (saved && layout) {
          V.padLayoutToState(layout)
          State.dirty = true
          State.save()
          g.hud.showToast('按键布局已保存', 'white', 1.6)
        } else {
          g.hud.showToast('已取消，按键布局没改', 'white', 1.6)
        }
        g.popups.back('settings')
      },
      // ---- 233 内购：永久免广告卡（没配置 appKey 时入口不出）
      ...({
        onIapOpen: () => {
          this.iapState.message = ''
          this.iapState.seq++
          g.popups.open('iap')
          if (this.opts.logEvent) this.opts.logEvent('iap_open', { source: 'home' })
        },
        onIapBuy: () => {
          if (!this.opts.iapBuy || this.iapState.busy) return
          this.iapState.busy = true
          this.iapState.message = ''
          go(this.opts.iapBuy().then(r => {
            this.iapState.busy = false
            this.iapState.message = r.message
            if (r.ok) g.hud.showToast('免广告卡已开通', 'good', 2.6)   // 局内提示 ≤10 字（原版 bbb1d77 规则）
          }, () => { this.iapState.busy = false }))
        },
      } as any),
    }
  }
}

/** 首页缓存签名里「合同在干没有」 */
function Contract_sig(): string {
  const f = Flow.contractHud()
  return f ? f.title + ':' + Math.floor(f.demolish * 100) : 'none'
}

export { Achieve }
