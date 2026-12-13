// 爬塔「拆遍全城」接主循环（M1 骨架）≈ 原版 2bf27d7 main.lua 里 V2.Tower 的接入点：
//   · Start() 第 4315–4317 行：TowerSave.Load、State.towerProvider = Tower、Hud.SetTowerProvider；
//   · 第 4663–5036 行 Tower.Init 的回调表（onLoadingStart / onBeforeEnter / onCloseAll / onLoadFloor / onRestoreMode / onOpenPrep …）；
//   · 第 4294–4298 行 flushTowerPendingCoins、第 3771 行 setTowerStreetHidden（场景那一半在 game.ts）；
//   · 广告：Tower 的 env.ads 接 game/ads.ts 的 AdService（7 个 tower_* 点位已并进点位表，豁免新手保护，免广告卡不管）；
//   · 埋点：TowerGrowth 走 hooks.logEvent（→ 百度，Analytics.ts 有映射），页面切换接 platform.trackPage；
//   · 成绩：Ranking.OnTowerFloor（cl_tower 云排行榜）换成本机成绩 Records.onTowerFloor（用户 2026-12-13 定）。
// 场景相关（装楼层、换武器、退塔恢复合同 / 首页背景）在 game.ts（loadTowerFloor / restoreFromTower …），这里只做接线和爬塔界面状态。
// M1 接 1–20 层（街边单原地换楼）；M3 接 21–80 层：大地块 / 整图（CanSwitchPlot / onSwitchFloor / onPlotCleared / 过图行走 onTransitChanged /
// onTransitFinished / onTeleportNext / PlotRegion / IsInRegion / IsNearTargetPlot，原版 2bf27d7 第 4834–4979 行），场景那一半在 game.ts。
// M5：81–120 层「全城加固」（lot / park / town 交替，整图 cleared 键 reinforce_<图>）和 121 层起的无限层（按 81–120 循环、耐久 ×2.5^圈数、
// cleared 键 endless_<圈>_<图>、存档只留当前圈和上一圈）走的是同一套回调：区段 / 图 / cleared 键三样都一样才同图换层（Tower.startFloor canReuse），
// 原版 1ffe03b 起 onLoadFloor 带 opts.clearedKey，game.ts loadTowerFloor 照用。90 / 100 / 110 / 120 层 Boss 卡「解锁<武器>」同样指向 M4 未移植的武器，
// 照旧拦下提示「暂未实装」（blockUnported）。
import type { MainGame } from './game'
import { Tower } from '../game/tower/tower'
import { TowerSave } from '../game/tower/tower-save'
import { TowerCards } from '../game/tower/tower-cards'
import { TowerGrowth } from '../game/tower/tower-growth'
import { TowerBuffs } from '../game/tower/tower-buffs'
import { towerToolDef } from '../game/tower/tower-weapons'
import { TowerFx } from '../game/art/tower-fx'
import { towerSuperPorted } from './tower-views'
import { AdService } from '../game/ads'
import { Buffs } from '../game/buffs'
import { Collapse } from '../game/collapse'
import { Records } from '../game/records'
import { State } from '../game/state'
import type { ToolDef } from '../game/config-fn'

/** ≈ main.lua 第 3781 行 isTowerContract */
export function isTowerContract(def: any): boolean {
  return def != null && (def.tower === true || def.towerFloor != null || (typeof def.id === 'string' && def.id.slice(0, 6) === 'tower_'))
}

/** 原版 AdService.IsUserCancel：233 激励视频关闭 / 跳过回的是 closed */
function isUserCancel(reason: string | null | undefined): boolean {
  return reason === 'cancel' || reason === 'closed' || reason === 'embed manual close'
}

/** TowerGrowth.page 的页面名 → 百度虚拟页面 */
const PAGE_PATH: Record<string, string> = { '爬塔·整备': '/tower/prep', '爬塔·拆楼': '/tower/play', '爬塔·结算': '/tower/result' }

export class TowerGlue {
  private panelOpen_ = false
  /**
   * 整备 / 超武面板开着（≈ TowerPanel.IsOpen：原版 open_ 管两块面板，view_ 决定显示哪块）。超武开着时也是 true，
   * 所以 modal()（倒计时暂停、出手冻结）、B / Tab「开着就关」都照原版连超武一起算。设成 false ≈ TowerPanel.Close（超武状态一起复位）
   */
  get prepOpen(): boolean { return this.panelOpen_ }
  set prepOpen(on: boolean) {
    if (on) this.panelOpen_ = true
    else this.closePanel()
  }
  /** 当前显示哪块面板（≈ TowerPanel view_ / applyView）：prep 整备 / super 超武 */
  panel: 'prep' | 'super' = 'prep'
  /** 超武页签（≈ superTab_，关了再开记得上次的） */
  superTab: 'supers' | 'hammer' = 'supers'
  /** 超武是从整备底栏点进来的（≈ superFromPrep_：关掉 / 返回回整备）；否则是局内右上直接打开（关掉回本层） */
  superFromPrep = false
  /** 打开超武的次数（界面复位滚动） */
  superSeq = 0
  /** 下一次打开面板显示哪块（≈ requestedView_：局内右上「超武」先设 super 再走 Tower.openPrep） */
  private requestedView: 'super' | null = null
  prepTab: 'weapons' | 'skills' = 'weapons'
  /** 整备面板打开次数（界面复位页签 / 滚动） */
  prepSeq = 0
  /** 整备面板的数据版本（按了按钮 +1；ui-glue 另按存档签名比对） */
  prepRev = 0
  /** 卡片控件变了的次数（TowerCards.onChange） */
  cardsRev = 0
  /** 「搬运中…」遮罩（≈ Hud.SetLoading）：Tower 分帧加载 / 浏览器里按需读楼型数据时；null 收起 */
  loadingText: string | null = null
  /** 浏览器里楼型数据还在读（遮罩不收、出手冻结） */
  assetBusy = false
  /** 右上「直达下一栋」（≈ Hud.SetTowerNextVisible：整图过图 3 秒还没走到时出现） */
  nextVisible = false

  constructor(private g: MainGame) {}

  /** 开机接一次（≈ Start() 里 TowerSave.Load / provider + Tower.Init + TowerPanel / TowerCards.Build） */
  install() {
    const g = this.g
    TowerSave.setState(State as any)
    // ≈ State.towerProvider = V2.Tower：进塔后 State.ToolBoost / DamageMul / SpeedMul / ToolCdMul / UltBoost 改读 Tower，
    // 合同工具表里没有的再找破城巨锤和超级武器（State.ToolDef 的爬塔那一半）
    State.towerProvider = {
      active: () => Tower.active(),
      toolBoost: (tool: ToolDef) => Tower.toolBoost(tool),
      damageMul: () => Tower.damageMul(),
      speedMul: () => Tower.speedMul(),
      toolCdMul: (id: string) => Tower.toolCdMul(id),
      ultBoost: (tool: ToolDef) => Tower.ultBoost(tool),
      toolDef: (id: string, towerOn: boolean) => towerToolDef(id, towerOn),
    }
    Tower.setEnv({
      ads: {
        canShow: p => AdService.canShow(p),
        isBusy: () => AdService.isBusy(),
        isUserCancel,
        todayKey: () => AdService.todayKey(),
        trackOffer: (p, c) => AdService.trackOffer(p, c),
        resetContract: () => AdService.resetContract(),
        show: (p, cb, opts) => {
          AdService.show(p, opts).then(r => cb(r.ok, r.reason), () => cb(false, 'sdk_rejected'))
          return true
        },
      },
      // 弹窗 / 整备 / 卡片之外，「搬运中…」（浏览器里读楼型数据）也算：Tower 的倒计时、冷却都停
      isModalOpen: () => g.isModal() || this.loading(),
      setLoading: (on, text) => { this.loadingText = on ? (text || '搬运中…') : (this.assetBusy ? this.loadingText : null) },
      clearToast: () => g.hud.clearToast(),
      onTowerFloor: best => { if (Records.onTowerFloor(best)) Records.save() },
      // 爬塔称号 T01–T13（开打 / 通关 / 失败 / 技能升级）：记进成绩存档（不碰塔存档、合同统计），爬塔里只判爬塔称号和「收藏家」两条；
      // 新解锁的走合同那套称号横幅（announce 里会 Records.save()）
      onTitleEvent: e => {
        Records.onTowerEvent(e)
        const ids = Records.checkTowerTitles()
        if (ids.length) g.announce([], ids)
        else Records.save()
      },
    })
    TowerGrowth.page = name => g.trackPage(PAGE_PATH[name] || '/tower')
    TowerCards.onChange = () => { this.cardsRev++ }
    Tower.init({
      onLoadingStart: () => g.ensureTowerPlayUiVisible(),
      onBeforeEnter: () => g.onTowerBeforeEnter(),
      onCloseAll: () => this.closeAll(),
      onLoadFloor: (def: any, hpMul: number, meta: any, opts: any) => g.loadTowerFloor(def, hpMul, meta, opts),
      // M3：41–80 整图同区段换层不重载、过图行走 + 指路光柱 + 「直达下一栋」（原版 2bf27d7 第 4834–4979 行）
      CanSwitchPlot: (srcNo: number) => g.canSwitchTowerPlot(srcNo),
      onSwitchFloor: (def: any, hpMul: number, meta: any, swOpts: any) => g.switchTowerFloor(def, hpMul, meta, swOpts),
      onPlotCleared: (srcNo: number) => g.markTowerPlotCleared(srcNo),
      onTransitChanged: (showBtn: boolean) => g.setTowerNext(showBtn),
      onTransitFinished: () => g.onTowerTransitFinished(),
      onTeleportNext: (srcNo: number) => g.teleportToTowerPlot(srcNo),
      PlotRegion: (srcNo: number) => g.towerPlotRegion(srcNo),
      IsInRegion: (r: number[], pad?: number) => g.inTowerRegion(r, pad),
      IsNearTargetPlot: (srcNo: number) => g.inTowerRegion(g.towerPlotRegion(srcNo), 10.0),
      onGrantBuff: (id: string, sec: number) => { Buffs.add(id, sec) },
      onBeforeExit: () => this.flushPendingCoins(),
      onRestoreMode: () => g.restoreFromTower(),
      onEquipChanged: (id: string) => g.equip(id),
      onOpenPrep: () => { TowerCards.closeAll(); this.openPrep() },
      onClosePrep: () => { this.prepOpen = false; g.popups.resumePlay() },
      onShowWin: (info: any) => TowerCards.showWin(info),
      onUpdateWinCard: (info: any) => TowerCards.updateWinEarned(info),
      onShowFail: (info: any) => TowerCards.showFail(info),
      // 不支持激励视频：巨锤引导卡整张就是看视频的引导，不弹，直接开打（用户 2026-12-13 定：同原版规则隐藏、不给替代）
      onStarterGuide: (guide: any) => {
        if (AdService.adsSupported()) TowerCards.showStarterGuide(guide)
        else Tower.startFloor(guide.floor, { deferLoad: true })
      },
      onHideCards: () => { TowerCards.closeAll(); g.popups.resumePlay() },
    })
  }

  /** 爬塔的弹层开着（≈ Hud.RegisterModal(TowerPanel.IsOpen / TowerCards 各卡)；prepOpen 连超武面板一起算） */
  modal(): boolean {
    return this.prepOpen || TowerCards.isOpen()
  }

  /** 搬运中（≈ Hud.IsLoading）：出手冻结 */
  loading(): boolean {
    return this.loadingText != null
  }

  /** ≈ main.lua 第 4294 行 flushTowerPendingCoins：切层 / 退塔清场前，还在排队 / 下落的碎块按材质价值记进塔钱包并落盘 */
  flushPendingCoins() {
    Collapse.flushPendingCoins(v => Tower.settleDeferredCoins(v))
  }

  /** ≈ Tower.Init onCloseAll（第 4677–4695 行）：开打新的一层前收起首页 / 暂停 / 整备 / 卡片 / 合同书 / 验收单 / 超时救援 / 补给条 / 合同板 */
  closeAll() {
    const g = this.g, p = g.popups
    p.close('home')
    p.close('pause')
    this.prepOpen = false
    TowerCards.closeAll()
    p.close('brief')
    p.close('result')
    p.close('overtime')
    g.ui.banner = null
    g.adWeaponFx.clear()
    TowerFx.clear() // 原版 onCloseAll 第 4680 / 4686 行
    if (p.isOpen('board')) {
      g.suppressBoardClose = true
      p.close('board')
      g.suppressBoardClose = false
    }
    p.resumePlay()
  }

  /**
   * ≈ TowerPanel.Open：打开面板（打开时 TowerBuffs.EnsureSegment，同原版 Refresh）。局内右上「超武」先 requestedView = super
   * 再走 Tower.openPrep → onOpenPrep → 这里，就直接显示超武（关掉回本层，superFromPrep = false）
   */
  openPrep() {
    TowerBuffs.ensureSegment(TowerSave.data.floor ?? 1)
    this.g.popups.close('pause')
    const v = this.requestedView === 'super' ? 'super' : 'prep'
    this.requestedView = null
    if (v === 'super') { this.superFromPrep = false; this.superSeq++ }
    this.panel = v
    this.panelOpen_ = true
    this.prepSeq++
    this.prepRev++
  }

  /** ≈ TowerPanel.Close：两块面板都收起，超武状态复位（不动 Tower 阶段；要回本层的另调 Tower.closePrep） */
  closePanel() {
    this.panelOpen_ = false
    this.superFromPrep = false
    this.panel = 'prep'
    this.requestedView = null
  }

  /**
   * ≈ TowerPanel.OpenSuper(fromPrep)：面板没开（局内右上「超武」）→ 记下要超武、走 Tower.openPrep（同整备一样暂停本层）；
   * 开着（整备底栏「超武」fromPrep = true）→ 收起整备、显示超武，关掉 / 返回回整备
   */
  openSuper(fromPrep: boolean) {
    if (!Tower.active()) return
    if (!this.panelOpen_) {
      this.requestedView = 'super'
      Tower.openPrep()
      this.requestedView = null
      return
    }
    this.superFromPrep = fromPrep === true
    this.panel = 'super'
    this.superSeq++
    this.prepRev++
  }

  /** ≈ TowerPanel.BackFromSuper：超武的 ✕ / 「返回」/ Esc —— 从整备点进来的回整备；局内直接打开的关掉回本层 */
  backFromSuper() {
    if (!this.panelOpen_) return
    if (this.superFromPrep) {
      this.superFromPrep = false
      this.panel = 'prep'
      this.prepRev++
      return
    }
    this.closePanel()
    Tower.closePrep()
  }

  /** ≈ TowerPanel.ShowTab('supers' / 'hammer')：面板开着但在整备那块时先切到超武（记作从整备进来） */
  setSuperTab(tab: 'supers' | 'hammer') {
    const key = tab === 'hammer' ? 'hammer' : 'supers'
    if (this.panelOpen_ && this.panel !== 'super') this.openSuper(true)
    this.superTab = key
    this.prepRev++
  }

  /**
   * 超武面板上的按钮：武器行（pin / free / up / act / watch，≈ buildWeaponRow 各 onClick，同整备走 prepAction）、
   * hammerWatch（巨锤进阶页看视频，≈ 第 254–259 行 Tower.WatchStarter）、back（返回 / ✕）。
   * 兜底：M4 九把超级武器（不在 M2_SUPER_IDS、也不是破城巨锤）武器本身还没移植——「视频解锁」/「装备」拦下，提示「暂未实装」，
   * 不拉视频（M1–M2 只开放 1–20 层，正常走不到这里）
   */
  superAction(action: string, id?: string) {
    switch (action) {
      case 'back':
      case 'close':
        this.backFromSuper()
        return
      case 'hammerWatch':
        Tower.watchStarter(() => { this.prepRev++ })
        return
    }
    if ((action === 'watch' || action === 'act') && id && !towerSuperPorted(id)) {
      this.g.hud.showToast('暂未实装', 'warn', 1.6)
      this.prepRev++
      return
    }
    this.prepAction(action, id)
  }

  /** 整备面板上的按钮（≈ TowerPanel 各 onClick） */
  prepAction(action: string, id?: string) {
    const g = this.g
    // 看视频的按钮不先 +1：界面一刷新会把按钮上的「视频加载中…」冲掉（原版也是看完回调里才 Refresh）
    if (action !== 'watch' && action !== 'frenzy' && action !== 'trial') this.prepRev++
    switch (action) {
      case 'pin': if (id && TowerSave.hasWeapon(id)) Tower.togglePin(id, !TowerSave.isPinned(id)); break
      case 'free': if (id) Tower.upgradeWeapon(id, true); break
      case 'up': if (id) Tower.upgradeWeapon(id, false); break
      case 'act':
        if (!id) break
        if (TowerSave.hasWeapon(id)) Tower.equipWeapon(id)
        else Tower.buyCoinTool(id)
        break
      case 'watch':
        if (!id) break
        if (id === 'tower_hammer') Tower.watchStarter(() => { this.prepRev++ })
        else Tower.watchWeaponUnlock(id, () => { this.prepRev++ })
        break
      case 'skillFree': if (id) Tower.upgradeSkill(id, true); break
      case 'skillUp': if (id) Tower.upgradeSkill(id, false); break
      case 'frenzy': Tower.watchOverdrive('frenzy', () => { this.prepRev++ }); break
      case 'trial': {
        const next = Tower.nextLockedSuperWeapon()
        if (this.blockUnported(next ? next.id : null)) break
        Tower.watchOverdrive('trial', () => { this.prepRev++ })
        break
      }
      case 'start':
        // ≈ startBtn：TowerPanel.Close(); Tower.RequestStartFloor(nil, { deferLoad = true })
        this.closePanel()
        Tower.requestStartFloor(null, { deferLoad: true })
        break
      case 'home':
        this.closePanel()
        Tower.exit()
        break
      case 'super':
        // 底栏「超武」≈ 第 399–400 行 TowerPanel.OpenSuper(true)：关掉回整备
        this.openSuper(true)
        break
      case 'close':
        // ✕ / Esc ≈ TowerPanel.Close(); Tower.ClosePrep()
        this.closePanel()
        Tower.closePrep()
        break
    }
    void g
  }

  /**
   * M4 的 9 把超级武器本身还没移植（第 30 / 50 / 60 / 70 / 80 层、M5 开放后再加 90 / 100 / 110 / 120 层 Boss 卡的「解锁<武器>」、
   * 失败卡 / 整备战前助推的「试用<武器>」都可能指向它们）：拦下提示「暂未实装」、不拉视频（同 M2 超武面板的兜底）。
   * 原版 2bf27d7 九把都已实装，看视频解锁后直接装备；233 武器本身 M4 才移植，这里一律拦下（PLAN §6）
   */
  private blockUnported(id: string | null | undefined): boolean {
    if (!id || towerSuperPorted(id)) return false
    this.g.hud.showToast('暂未实装', 'warn', 1.6)
    this.cardsRev++
    this.prepRev++
    return true
  }

  /** 卡片按钮（TowerCards.act[action]）；buffCard 带卡下标（0 基）、buffReplace 带槽位（1..4） */
  cardAction(action: string, arg?: number) {
    if (action === 'winWeapon') {
      const info = Tower.lastWinCardInfo()
      if (this.blockUnported(info && info.bossWeapon ? info.bossWeapon.id : null)) return
    } else if (action === 'failTrial') {
      const next = Tower.nextLockedSuperWeapon()
      if (this.blockUnported(next ? next.id : null)) return
    }
    const act = (TowerCards.act as Record<string, (a?: number) => void>)[action]
    if (typeof act === 'function') act(arg)
  }

  /**
   * Esc：关最上面那层爬塔弹层（≈ main.lua 第 4211–4214 行）；处理了返回 true。照原版：超武 = BackFromSuper（从整备进的回整备）；
   * 引导卡只关卡不开打（Tower 停在 prep，按 B 能开整备），三选一卡 Esc 不管（原版 HandleKeys 里没有 tower_buffpick 分支）——见 PLAN §6
   */
  escape(): boolean {
    const v = TowerCards.view()
    if (this.prepOpen && this.panel === 'super') { this.backFromSuper(); return true }
    if (this.prepOpen) { this.prepAction('close'); return true }
    if (v.starterOpen) { TowerCards.closeStarterGuide(); return true }
    if (v.buffOpen) return true
    if (v.winOpen || v.failOpen) { TowerCards.closeAll(); Tower.openPrep(); return true }
    return false
  }

  /**
   * B / Tab：开关整备（≈ main.lua 第 4180–4186 行：开着就关，没有别的弹层才开）。照原版：超武开着（不管从哪进的）按 B 也是
   * TowerPanel.Close + Tower.ClosePrep，整个收起回本层，不回整备
   */
  togglePrep(modal: boolean) {
    if (this.prepOpen) this.prepAction('close')
    else if (!modal) Tower.openPrep()
  }
}
