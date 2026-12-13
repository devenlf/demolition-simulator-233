// 全部界面（DOM）的总入口：建根节点、样式、按视口缩放的舞台、各层（HUD / 首页 / 训练卡 / 弹窗 / 提示 / 黑场），
// 主循环每帧调 update(view, dt)。界面只依赖 view.ts 里的视图类型，不 import 游戏逻辑。
//
// 缩放：原版 UI 用「基准像素」排版（手机横屏 852×393 上 1 基准像素 ≈ 0.74 pt）。这里把整个界面放在一块舞台上，
// 舞台按 1 基准像素 = scale 个 CSS 像素整体缩放：scale = min(视口高 / 531, 视口宽 / 1100)，所以 844×390 的手机上
// 舞台是 1150×531 基准像素（和原版手机上一样），1280×590 同样大小，568×320 窄屏多给一点宽度。
// 安全区：233 横屏左右至少 47、底部至少 21 CSS 像素（再和 env(safe-area-inset-*) 取大），换算成基准像素给 .safe 层。
//
// 主循环接线（集成者照这个来）：
//   const ui = new DomUi(callbacks)                 // 建一次；根节点挂在 body 上，盖在 Cocos 画布上面
//   每帧：ui.update(view, dt)                        // view 见 view.ts（可以是同一个对象原地改）
//   触控面板（view.pad.active 为真时）：
//     const [mx, mz] = ui.pad.movement()            // 摇杆：x 向右、z 向前，长度 ≤ 1
//     const [lx, ly] = ui.pad.consumeLook()         // 视角增量（设计单位）× Config.Player.touchSens × 灵敏度 = 度
//     ui.pad.hitHeld() / ui.pad.loopOn              // 出手键按着 / 「连续」开着
//     ui.pad.consumePress('blast' | 'jump')         // 按一下的键
//   弹窗互斥、✕ 返回来处、Esc / 键盘、音效、存档都在主循环：界面只回调（UiCallbacks），显示 view.popups 里列的弹窗。
//   飘字 / 场景标签：主循环每帧把世界坐标投影成屏幕 CSS 像素放进 view.hud.floats / labels（飘字带 t = 出现秒数）。
//   截图 / 测试：ui.debugStampPose(t)、ui.debugResultAt(t)、ui.debugResetConfirm()、ui.debugTitle(id)。
import { uiDocument, uiWindow } from './dom-env'
import { C, css, div, pt, setAdBusyHooks, setClickSfx, setText, show, span, tickAdButtons } from './dom'
import { BriefLayer, ResultLayer } from './docs'
import { HomeLayer } from './home'
import { HudLayer } from './hud'
import { AchievePanel, BoardPanel, CrateOfferPanel, CratePendPanel, IapPanel, OvertimePanel, PausePanel, SettingsPanel, ShopPanel, ShortPanel } from './panels'
import { RecordsPanel } from './records'
import { styleCss } from './style'
import { TouchPad } from './touchpad'
import { TrainingLayer } from './training'
import { TowerLayer } from './tower'
import type { UiCallbacks, UiPopup, UiView } from './view'

const document = uiDocument
const window = uiWindow

export interface SafeInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/** 233 横屏安全区下限（CSS 像素） */
export const SAFE_MIN: SafeInsets = { top: 0, right: 47, bottom: 21, left: 47 }
/** 舞台设计尺寸（基准像素）：高 531、最窄 1100 */
const DESIGN_H = 531
const DESIGN_W_MIN = 1100

export class DomUi {
  readonly root: HTMLDivElement
  readonly stage: HTMLDivElement
  readonly pad: TouchPad
  private readonly probe: HTMLDivElement

  readonly hud: HudLayer
  readonly home: HomeLayer
  readonly training: TrainingLayer
  private readonly popupLayer: HTMLDivElement
  readonly brief: BriefLayer
  readonly result: ResultLayer
  readonly overtime: OvertimePanel
  readonly shop: ShopPanel
  readonly board: BoardPanel
  readonly pause: PausePanel
  readonly settings: SettingsPanel
  readonly crateOffer: CrateOfferPanel
  /** 待领列表（原版 0d4b045） */
  readonly cratePend: CratePendPanel
  readonly short: ShortPanel
  readonly achieve: AchievePanel
  readonly records: RecordsPanel
  /** 永久免广告卡购买（233 版） */
  readonly iap: IapPanel
  /** 爬塔整备 / 四张卡 / 搬运中（原版 2bf27d7 TowerPanel / TowerCards / Hud.SetLoading） */
  readonly tower: TowerLayer
  private readonly popupEls: Record<UiPopup, HTMLElement>

  private readonly topLayer: HTMLDivElement
  private readonly toastWrap: HTMLDivElement
  private readonly toastText: HTMLDivElement
  private readonly noticeBox: HTMLDivElement
  private readonly noticeText: HTMLDivElement
  private readonly titleToasts: HTMLDivElement
  private readonly fadeEl: HTMLDivElement
  /** 全屏闪光（≈ Hud.ScreenFlash：在提示 / 加载层之上、黑场之下，不吃点击） */
  private readonly flashEl: HTMLDivElement
  private flashKey = ''
  private readonly loadingEl: HTMLDivElement
  private readonly loadingBar: HTMLDivElement
  private readonly loadingText: HTMLDivElement

  private toastSeq: number | undefined
  private toastT = 0
  /** 爬塔「搬运中…」遮罩挂着，提示条先按住（见 update） */
  private toastHeld = false
  private noticeSeq: number | undefined
  private noticeT = 0
  private titleSeq: number | undefined
  private viewW = 0
  private viewH = 0
  private _scale = 1
  private _safe: SafeInsets = { ...SAFE_MIN }

  constructor(private readonly cb: UiCallbacks) {
    if (!document.getElementById('cl-ui-style')) {
      const style = document.createElement('style')
      style.id = 'cl-ui-style'
      style.textContent = styleCss()
      document.head.appendChild(style)
    }
    setClickSfx(cb.onUiClick ? () => cb.onUiClick!() : null)
    setAdBusyHooks(() => !!(cb.onAdBusyQuery && cb.onAdBusyQuery()), () => { if (cb.onAdBusyTap) cb.onAdBusyTap() })

    this.probe = document.createElement('div')
    this.probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);visibility:hidden;pointer-events:none;z-index:-1;'
    document.body.appendChild(this.probe)

    this.root = document.createElement('div')
    this.root.id = 'cl-ui-root'
    this.stage = div('cl-stage', null)
    // 界面上的按下不往下传给游戏（Cocos 的输入监听）
    for (const t of ['pointerdown', 'touchstart', 'mousedown', 'wheel']) {
      this.stage.addEventListener(t, e => e.stopPropagation())
    }

    this.pad = new TouchPad(this.stage, (saved, layout) => this.cb.onPadEditEnd(saved, layout))
    this.root.appendChild(this.pad.canvas)
    this.root.appendChild(this.stage)

    this.hud = new HudLayer(this.stage, cb)
    this.home = new HomeLayer(this.stage, cb)
    this.training = new TrainingLayer(this.stage, cb)
    this.popupLayer = div('layer', this.stage)
    const pl = this.popupLayer
    this.brief = new BriefLayer(pl, cb)
    this.result = new ResultLayer(pl, cb)
    this.overtime = new OvertimePanel(pl, cb)
    this.shop = new ShopPanel(pl, cb)
    this.board = new BoardPanel(pl, cb)
    this.pause = new PausePanel(pl, cb)
    this.settings = new SettingsPanel(pl, cb)
    this.crateOffer = new CrateOfferPanel(pl, cb)
    this.cratePend = new CratePendPanel(pl, cb)
    this.short = new ShortPanel(pl, cb)
    this.achieve = new AchievePanel(pl, cb)
    this.records = new RecordsPanel(pl, cb)
    this.iap = new IapPanel(pl, cb)
    this.popupEls = {
      brief: this.brief.layer, result: this.result.layer, overtime: this.overtime.p.layer, shop: this.shop.p.layer,
      board: this.board.p.layer, pause: this.pause.p.layer, settings: this.settings.p.layer, crateOffer: this.crateOffer.p.layer, cratePend: this.cratePend.p.layer,
      short: this.short.p.layer, achieve: this.achieve.p.layer, records: this.records.p.layer, iap: this.iap.p.layer,
    }
    for (const k of Object.keys(this.popupEls) as UiPopup[]) show(this.popupEls[k], false)
    this.tower = new TowerLayer(this.stage, cb)
    // 触控面板编辑条放在弹窗上面
    this.stage.appendChild(this.pad.editLayer)

    // 提示条（Hud.Toast）、称号横幅、黑场（Hud.FadeIn）
    this.topLayer = div('layer', this.stage)
    const topSafe = div('safe', this.topLayer)
    // toast 和醒目提示条一列（原版 Hud.lua：Column top 236、gap 10 { toastLabel_, noticeBox_ }）
    const toastCol = div('toastcol', topSafe)
    this.toastWrap = div('toast', toastCol)
    this.toastText = div('toast-t', this.toastWrap)
    show(this.toastWrap, false)
    // 醒目提示条（原版 0d4b045 Hud.Notice：深底橙边小切角、橙色 ▲ + 黄字，文字定宽 230）
    this.noticeBox = div('notice row bv bvs', toastCol)
    this.noticeBox.id = 'hud_notice'
    span('notice-a', this.noticeBox, '▲')
    this.noticeText = div('notice-t', this.noticeBox)
    this.noticeText.id = 'hud_notice_text'
    show(this.noticeBox, false)
    this.titleToasts = div('layer', topSafe)
    this.flashEl = div('screen-flash', this.stage)
    this.flashEl.id = 'hud_screen_flash'
    show(this.flashEl, false)
    this.fadeEl = div('fade', this.stage)
    show(this.fadeEl, false)

    // 加载页
    this.loadingEl = div('loading', this.stage)
    const lt = div('home-title', this.loadingEl, '拆楼模拟器')
    lt.style.fontSize = pt(36)
    const track = div('pbar', this.loadingEl)
    track.style.cssText += 'width:360px;height:10px;'
    this.loadingBar = div('pbar-f pb-yellow', track)
    this.loadingText = div('set-note', this.loadingEl, '正在进场…')
    show(this.loadingEl, false)

    document.body.appendChild(this.root)
    this.measure()
    const onResize = () => this.measure()
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120))
  }

  /** 1 基准像素多少 CSS 像素 */
  get scale(): number {
    return this._scale
  }

  /** 当前安全区（CSS 像素） */
  get safe(): SafeInsets {
    return this._safe
  }

  /** 量视口、安全区，重排舞台 */
  measure() {
    const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 852)
    const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 393)
    const cs = window.getComputedStyle(this.probe)
    const env = {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
    }
    const land = w >= h
    this._safe = land
      ? {
          top: Math.ceil(Math.max(env.top, SAFE_MIN.top)),
          right: Math.ceil(Math.max(env.right, SAFE_MIN.right)),
          bottom: Math.ceil(Math.max(env.bottom, SAFE_MIN.bottom)),
          left: Math.ceil(Math.max(env.left, SAFE_MIN.left)),
        }
      : { top: Math.ceil(Math.max(env.top, 24)), right: 12, bottom: Math.ceil(Math.max(env.bottom, 24)), left: 12 }
    const u = Math.max(0.3, Math.min(2.2, Math.min(h / DESIGN_H, w / DESIGN_W_MIN)))
    this._scale = u
    this.viewW = w
    this.viewH = h
    const s = this.stage.style
    s.width = `${w / u}px`
    s.height = `${h / u}px`
    s.transform = `scale(${u})`
    s.setProperty('--sl', `${this._safe.left / u}px`)
    s.setProperty('--sr', `${this._safe.right / u}px`)
    s.setProperty('--st', `${this._safe.top / u}px`)
    s.setProperty('--sb', `${this._safe.bottom / u}px`)
    const dpr = window.devicePixelRatio || 1
    // 触控面板的安全区：横屏左右 18、底 14（和大海捞针一样比界面松一点，按键离边近好按）
    this.pad.setViewport(w, h, {
      left: Math.max(env.left, 18), right: Math.max(env.right, 18), top: Math.max(env.top, 8), bottom: Math.max(env.bottom, 14),
    }, dpr)
  }

  /** 主循环每帧调用 */
  update(view: UiView, dt: number) {
    const w = window.innerWidth, h = window.innerHeight
    if (w !== this.viewW || h !== this.viewH) this.measure()
    dt = Math.max(0, Math.min(0.1, dt || 0))

    const popups = view.popups || []
    // 爬塔的整备 / 卡片 / 搬运中也算弹层（藏触控面板、开箱加倍卡片、训练卡）
    const towerOpen = !!view.towerPrep || !!view.towerCards || !!view.towerLoading
    const modal = popups.length > 0 || towerOpen
    const play = view.page === 'play'

    // 加载页
    show(this.loadingEl, view.page === 'loading')
    if (view.page === 'loading') {
      const lp = view.loading
      css(this.loadingBar, 'width', `${Math.round(Math.max(0, Math.min(1, lp?.progress ?? 0)) * 100)}%`)
      setText(this.loadingText, lp?.text || '正在进场…')
    }

    // 局内 HUD（首页开着时藏起来；有弹窗时开箱加倍卡片 / 奇点炮收起）
    show(this.hud.root, play)
    this.hud.setWorldVisible(play)
    if (play) {
      const hv = modal ? { ...view.hud, boost: null, ult: null } : view.hud
      this.hud.update(hv, dt, view.mobile, this._scale)
    }

    // 首页（有弹窗时首页按钮层藏起来，背景照旧）
    const homeOn = view.page === 'home' && !modal
    show(this.home.root, homeOn)
    if (view.page === 'home') this.home.update(view.home)

    // 新手训练任务卡
    const tr = view.training
    const trOn = !!tr && play && !modal
    this.training.setVisible(trOn)
    if (tr && trOn) {
      const target = tr.pointAt ? this.hud.elFor(tr.pointAt) : null
      const bottom = this.training.update(tr, dt, target, this.hud.contractVisible ? this.hud.ct : null, this._scale)
      this.hud.setBuffTop(bottom)
    } else {
      this.hud.setBuffTop(null)
    }

    // 弹窗
    const order: Partial<Record<UiPopup, number>> = {}
    popups.forEach((p, i) => (order[p] = i))
    for (const k of Object.keys(this.popupEls) as UiPopup[]) {
      const idx = order[k]
      const data = (view as any)[k]
      const on = idx !== undefined && !!data
      show(this.popupEls[k], on)
      if (!on) continue
      css(this.popupEls[k], 'z-index', String(10 + (idx as number)))
      switch (k) {
        case 'brief': this.brief.update(view.brief!, dt); break
        case 'result': this.result.update(view.result!, dt); break
        case 'overtime': this.overtime.update(view.overtime!); break
        case 'shop': this.shop.update(view.shop!); break
        case 'board': this.board.update(view.board!); break
        case 'pause': this.pause.update(view.pause!); break
        case 'settings': this.settings.update(view.settings!); break
        case 'crateOffer': this.crateOffer.update(view.crateOffer!); break
        case 'cratePend': this.cratePend.update(view.cratePend!); break
        case 'short': this.short.update(view.short!); break
        case 'achieve': this.achieve.update(view.achieve!); break
        case 'records': this.records.update(view.records!); break
        case 'iap': this.iap.update(view.iap!); break
      }
    }

    // 爬塔整备 / 四张卡 / 搬运中
    this.tower.update(view.towerPrep, view.towerCards, view.towerLoading)

    // 「视频加载中…」的广告按钮：请求结束了就恢复（≈ Theme.TickAdButtons）
    tickAdButtons()

    // 触控面板（首页 / 弹窗时隐藏并松开所有手指；编辑布局时照样显示）
    this.pad.update(dt, view.pad, !play || modal)

    // 提示条。233 版：浏览器里按需读楼型时爬塔的「搬运中…」会挂好几秒，本层的开场提示（词缀 /「第N层·首领」）在这期间就发出来了，
    // 会叠在遮罩的金边面板上（原版同步装完才弹，和遮罩不会同时出现）：遮罩挂着时先不换提示条、已经显示的先藏起来，遮罩收了再照常显示（时长从那时算）
    if (view.towerLoading) {
      if (!this.toastHeld && this.toastT > 0) show(this.toastWrap, false)
      this.toastHeld = true
    } else if (this.toastHeld) {
      this.toastHeld = false
      if (this.toastT > 0) show(this.toastWrap, true)
    }
    const t = this.toastHeld ? null : view.toast
    if (t && t.seq !== this.toastSeq) {
      this.toastSeq = t.seq
      if (t.text) {
        this.toastT = t.dur ?? 1.8
        setText(this.toastText, t.text)
        css(this.toastText, 'color', colorOf(t.color))
        css(this.toastText, 'opacity', '1')
        show(this.toastWrap, true)
      } else {
        // 文字空 = 马上收起（≈ Hud.ClearToast）
        this.toastT = 0
        show(this.toastWrap, false)
      }
    }
    if (this.toastT > 0 && !this.toastHeld) {
      this.toastT -= dt
      if (this.toastT <= 0) show(this.toastWrap, false)
      else if (this.toastT < 0.2) css(this.toastText, 'opacity', (this.toastT / 0.2).toFixed(2))
    }

    // 醒目提示条（≈ Hud.Notice：到时间收起；text 空 = 马上收起）
    const n = view.notice
    if (n && n.seq !== this.noticeSeq) {
      this.noticeSeq = n.seq
      if (n.text) {
        this.noticeT = n.dur ?? 5.0
        setText(this.noticeText, n.text)
        show(this.noticeBox, true)
      } else {
        this.noticeT = 0
        show(this.noticeBox, false)
      }
    }
    if (this.noticeT > 0) {
      this.noticeT -= dt
      if (this.noticeT <= 0) show(this.noticeBox, false)
    }

    // 称号横幅
    const tt = view.titleToast
    if (tt && tt.seq !== this.titleSeq) {
      const first = this.titleSeq === undefined && tt.seq === 0
      this.titleSeq = tt.seq
      if (!first) this.pushTitleToast(tt.name, tt.icon)
    }

    // 全屏闪光（爬塔巨锤蓄满一锤等）
    const sf = view.hud ? view.hud.screenFlash : null
    show(this.flashEl, !!sf && sf.opacity > 0.001)
    if (sf && sf.opacity > 0.001) {
      const key = `${sf.r},${sf.g},${sf.b}`
      if (key !== this.flashKey) { this.flashKey = key; css(this.flashEl, 'background', `rgb(${key})`) }
      css(this.flashEl, 'opacity', sf.opacity.toFixed(3))
    }

    // 黑场
    const f = Math.max(0, Math.min(1, view.fade || 0))
    show(this.fadeEl, f > 0.001)
    if (f > 0.001) css(this.fadeEl, 'opacity', f.toFixed(3))
  }

  private measureCtx: CanvasRenderingContext2D | null = null
  /** 量一行粗体字的宽（基准像素；飘字摆位置用，≈ 原版 UI.MeasureTextWidth） */
  measureText(text: string, px: number): number {
    if (!this.measureCtx) {
      const c = document.createElement('canvas')
      this.measureCtx = c.getContext('2d')
    }
    const ctx = this.measureCtx
    if (!ctx) return Array.from(text).length * px
    ctx.font = `700 ${px}px MiSans, Twemoji, "PingFang SC", "Microsoft YaHei", sans-serif`
    return ctx.measureText(text).width
  }

  /** 称号解锁横幅：不挡操作，几条叠起来各自 3.3 秒消失 */
  pushTitleToast(name: string, icon?: string) {
    const live = Array.from(this.titleToasts.children) as HTMLElement[]
    const el = div('ttoast', this.titleToasts)
    el.style.bottom = `${96 + live.length * 38}px`
    const a = span('', el, '获得称号 ')
    a.style.color = C.textDim
    if (icon && !/\.png$/.test(icon)) span('', el, icon + ' ')
    const b = span('b', el, `「${name}」`)
    b.style.color = C.yellow
    window.setTimeout(() => el.remove(), 3300)
  }

  // -------------------------------------------------------------------------- 截图 / 测试用
  /** 把合同书上的盖章动画定格在 t 秒（Hud.DebugStampPose） */
  debugStampPose(t: number) {
    this.brief.pose(t)
  }

  /** 验收单动画直接跳到 t 秒 */
  debugResultAt(t: number) {
    this.result.skipTo(t)
  }

  /** 打开设置里的重置确认框 */
  debugResetConfirm() {
    this.settings.showResetConfirm()
  }

  /** 打开称号详情 */
  debugTitle(id: string) {
    this.records.openTitle(id)
  }

  destroy() {
    this.root.remove()
    this.probe.remove()
  }
}

function colorOf(c: string | undefined): string {
  switch (c) {
    case undefined: case 'white': return '#ffffff'
    case 'gold': return C.gold
    case 'warn': return C.warn
    case 'good': return C.goodHud
    case 'bad': return C.bad
    case 'orange': return C.orange
    default: return c
  }
}
