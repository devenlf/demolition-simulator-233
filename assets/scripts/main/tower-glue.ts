// 爬塔「拆遍全城」接主循环（M1 骨架）≈ 原版 2bf27d7 main.lua 里 V2.Tower 的接入点：
//   · Start() 第 4315–4317 行：TowerSave.Load、State.towerProvider = Tower、Hud.SetTowerProvider；
//   · 第 4663–5036 行 Tower.Init 的回调表（onLoadingStart / onBeforeEnter / onCloseAll / onLoadFloor / onRestoreMode / onOpenPrep …）；
//   · 第 4294–4298 行 flushTowerPendingCoins、第 3771 行 setTowerStreetHidden（场景那一半在 game.ts）；
//   · 广告：Tower 的 env.ads 接 game/ads.ts 的 AdService（7 个 tower_* 点位已并进点位表，豁免新手保护，免广告卡不管）；
//   · 埋点：TowerGrowth 走 hooks.logEvent（→ 百度，Analytics.ts 有映射），页面切换接 platform.trackPage；
//   · 成绩：Ranking.OnTowerFloor（cl_tower 云排行榜）换成本机成绩 Records.onTowerFloor（用户 2026-12-13 定）。
// 场景相关（装楼层、换武器、退塔恢复合同 / 首页背景）在 game.ts（loadTowerFloor / restoreFromTower …），这里只做接线和爬塔界面状态。
// M1 只有 1–20 层（街边单原地换楼）；大地块 / 整图（CanSwitchPlot / onSwitchFloor / 过图行走）是 M3，回调不接（Tower 走「不能复用」分支）。
import type { MainGame } from './game'
import { Tower } from '../game/tower/tower'
import { TowerSave } from '../game/tower/tower-save'
import { TowerCards } from '../game/tower/tower-cards'
import { TowerGrowth } from '../game/tower/tower-growth'
import { TowerBuffs } from '../game/tower/tower-buffs'
import { towerToolDef } from '../game/tower/tower-weapons'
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
  /** 整备面板开着（≈ TowerPanel.IsOpen；超武面板是 M2） */
  prepOpen = false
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
    })
    TowerGrowth.page = name => g.trackPage(PAGE_PATH[name] || '/tower')
    TowerCards.onChange = () => { this.cardsRev++ }
    Tower.init({
      onLoadingStart: () => g.ensureTowerPlayUiVisible(),
      onBeforeEnter: () => g.onTowerBeforeEnter(),
      onCloseAll: () => this.closeAll(),
      onLoadFloor: (def: any, hpMul: number, meta: any, opts: any) => g.loadTowerFloor(def, hpMul, meta, opts),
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

  /** 爬塔的弹层开着（≈ Hud.RegisterModal(TowerPanel.IsOpen / TowerCards 各卡)） */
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
    if (p.isOpen('board')) {
      g.suppressBoardClose = true
      p.close('board')
      g.suppressBoardClose = false
    }
    p.resumePlay()
  }

  /** ≈ TowerPanel.Open：整备面板（打开时 TowerBuffs.EnsureSegment，同原版 Refresh） */
  openPrep() {
    TowerBuffs.ensureSegment(TowerSave.data.floor ?? 1)
    this.g.popups.close('pause')
    this.prepOpen = true
    this.prepSeq++
    this.prepRev++
  }

  /** 整备面板上的按钮（≈ TowerPanel 各 onClick） */
  prepAction(action: string, id?: string) {
    const g = this.g
    this.prepRev++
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
      case 'trial': Tower.watchOverdrive('trial', () => { this.prepRev++ }); break
      case 'start':
        // ≈ startBtn：TowerPanel.Close(); Tower.RequestStartFloor(nil, { deferLoad = true })
        this.prepOpen = false
        Tower.requestStartFloor(null, { deferLoad: true })
        break
      case 'home':
        this.prepOpen = false
        Tower.exit()
        break
      case 'close':
        // ✕ / Esc ≈ TowerPanel.Close(); Tower.ClosePrep()
        this.prepOpen = false
        Tower.closePrep()
        break
    }
    void g
  }

  /** 卡片按钮（TowerCards.act[action]）；buffCard 带卡下标（0 基）、buffReplace 带槽位（1..4） */
  cardAction(action: string, arg?: number) {
    const act = (TowerCards.act as Record<string, (a?: number) => void>)[action]
    if (typeof act === 'function') act(arg)
  }

  /**
   * Esc：关最上面那层爬塔弹层（≈ main.lua 第 4211–4214 行）；处理了返回 true。照原版：引导卡只关卡不开打（Tower 停在 prep，按 B 能开整备），
   * 三选一卡 Esc 不管（原版 HandleKeys 里没有 tower_buffpick 分支）——见 PLAN §6
   */
  escape(): boolean {
    const v = TowerCards.view()
    if (this.prepOpen) { this.prepAction('close'); return true }
    if (v.starterOpen) { TowerCards.closeStarterGuide(); return true }
    if (v.buffOpen) return true
    if (v.winOpen || v.failOpen) { TowerCards.closeAll(); Tower.openPrep(); return true }
    return false
  }

  /** B / Tab：开关整备（≈ main.lua 第 4180–4186 行：开着就关，没有别的弹层才开） */
  togglePrep(modal: boolean) {
    if (this.prepOpen) this.prepAction('close')
    else if (!modal) Tower.openPrep()
  }
}
