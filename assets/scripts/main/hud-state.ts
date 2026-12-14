// 局内 HUD 的运行时状态（≈ 原版 Game/Hud.lua 里不画界面的那一半）：提示条、醒目提示条、飘字（16 个槽、1.1 秒上浮淡出）、
// 场景标签（6 个槽：1 粉碎机 2 主楼 3 保留建筑 4 工具棚 5 倒向区域 / 炸药位置 6 训练目标 / 气泡名）、黑场、「脱困」闪烁、
// 金币跳动、性能面板文字。每帧 project() 用 GameWorld.worldToScreen 把世界坐标投到屏幕，拼成 ui/view.ts 的 FloatView / WorldLabelView。
// 金币飘字（原版 935aaf6 / 2c5f424 及之前的 cb0e447，所有模式都生效）：0.3 秒内同类、离得近的合并成一条（总寿命封顶 1.6 秒）；
// 同屏普通金币飘字最多 4 条，再来的并进唯一一条金色汇总「+N」；摆位置时避开别的飘字和准星旁的连击字（先同列往上、再往下，
// 不行换左右列），夹在屏幕上下 78、左右 12 以内。飘字坐标在这里摆好（基准像素），界面只照着画。
// 不 import 'cc'。
import type { FloatView, UiColor, WorldLabelView, ToastView, TitleToastView } from '../ui/view'
import type { ToastKind, Vec3 } from '../game/hooks'

interface FloatSlot {
  id: number; active: boolean
  /** 上浮用的计时 t、总寿命 totalT（合并后 t 不回退）、弹一下的 popT、合并窗口 mergeWindowT */
  t: number; totalT: number; popT: number; mergeWindowT: number; life: number
  x: number; y: number; z: number; rise: number; text: string; color: UiColor; size: number
  /** 量出来的框（基准像素，没缩放） */
  w: number; h: number
  /** 金币飘字：金额、种类（plain / named:前缀 / crate:前缀 / coin_summary）、前缀；汇总那一条 */
  coinVal: number | null; coinKind: string | null; coinPrefix: string; isSummary: boolean
}
interface LabelSlot { pos: Vec3 | null; text: string; color: UiColor }
interface Box { cx: number; cy: number; w: number; h: number; top: number; bottom: number }

/** 原版 2bf27d7 Hud.lua：16 个飘字槽（原来 14） */
const FLOAT_SLOTS = 16
// 原版 Hud.lua 第 1474–1478 行
const COIN_MERGE_WIN = 0.30
const FLOAT_MAX_TOTAL_LIFE = 1.60
const MERGE_MAX_WORLD_DIST_SQ = 36.0
const MAX_REGULAR_COIN_FLOATS = 4
const FLOAT_COL_OFFSETS = [0, -1, 1, -2, 2, -3, 3]

/** 原版 Hud.GOLD（金币飘字只认这个颜色） */
function isNormalGold(c: UiColor | undefined): boolean {
  return c === undefined || c === 'gold'
}

/** ≈ parseCoinFloat：金币飘字 → [种类, 前缀, 金额]；不是金币飘字返回 null */
export function parseCoinFloat(text: string, color: UiColor | undefined, size: number): [string, string, number] | null {
  if (!isNormalGold(color)) return null
  if (size > 24) return null // 只认 ≤24 号字（车辆等 26 号大字不参与合并与汇总）
  if (text.includes('暴击') || text.includes('现金')) return null
  let m = /^\+(\d[\d,]*)$/.exec(text)
  if (m) return ['plain', '', Number(m[1].replace(/,/g, ''))]
  m = /^(.*?)\s+\+(\d[\d,]*)$/.exec(text)
  if (m && !m[1].includes('%') && !m[1].includes('秒') && !m[1].includes('层')) {
    const prefix = m[1]
    return [size >= 24 ? 'crate:' + prefix : 'named:' + prefix, prefix, Number(m[2].replace(/,/g, ''))]
  }
  return null
}

/** 千分位（≈ Hud.Format） */
function fmtNum(n: number): string {
  const v = Math.floor((n || 0) + 0.5)
  return String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/^/, v < 0 ? '-' : '')
}

/** 原版字号（pt）→ 基准像素（≈ UI.Theme.FontSize，同 ui/dom.ts pt()） */
export function fontPx(size: number): number {
  return size * 4 / 3
}

export class HudState {
  toast: ToastView | null = null
  /** 醒目提示条（≈ 原版 0d4b045 Hud.Notice：toast 下面带橙边框，开工「先拆上层」这类一定要看到的提醒；和 toast 分开，不会被顶掉） */
  notice: ToastView | null = null
  titleToast: TitleToastView | null = null
  /** 黑场剩余秒数（≈ Hud.FadeIn：0.35 秒从黑到透明） */
  fadeT = 0
  /** 「脱困」闪烁剩余秒数（≈ Hud.FlashUnstuck） */
  flashT = 0
  coinPulse = 0
  perf: string | null = null
  /** 首页开着时场景标签全收起（≈ Hud.SetWorldLabelsHidden） */
  labelsHidden = false
  private toastSeq = 0
  private noticeSeq = 0
  private titleSeq = 0
  private floats: FloatSlot[] = []
  private labels: LabelSlot[] = []
  private floatOut: FloatView[] = []
  private labelOut: WorldLabelView[] = []
  /** 最近的提示（测试 / 调试读） */
  readonly log: { text: string; kind: string; t: number }[] = []
  /** 局内提示最多几个字（原版 bbb1d77 Hud.TIP_MAX）；超了记进 longTips 并回调 onLongTip（主循环打日志 [LongTip]） */
  static TIP_MAX = 10
  readonly longTips: string[] = []
  onLongTip: ((msg: string) => void) | null = null
  private lastTip: Record<string, string> = {}
  clock = 0
  /**
   * 量字宽（基准像素，粗体）：界面层接上真的 canvas 量字；不给就按 ≈ 原版 measureFloatSize 的兜底估（汉字 1 字宽、ASCII 0.56）
   */
  measure: ((text: string, fontPx: number) => number) | null = null
  /** 上一次 project 用的投影（飘字合并时比屏幕距离用；≈ 原版 Hud.Project 用当前相机）、1 基准像素多少 CSS 像素、屏幕（基准像素） */
  private lastToScreen: ((x: number, y: number, z: number) => { x: number; y: number } | null) | null = null
  private scale = 1
  private uw = 1150
  private uh = 531
  /** 准星旁连击字（「连击 ×N」）的框：飘字要让开（≈ comboObstacle_） */
  combo = 0
  private comboCache = { text: '', fs: 0, w: 0, h: 0 }
  private placed: Box[] = []
  private boxPool: Box[] = []

  constructor() {
    for (let i = 0; i < FLOAT_SLOTS; i++) {
      this.floats.push({
        id: i + 1, active: false, t: 0, totalT: 0, popT: 0, mergeWindowT: 0, life: 1, x: 0, y: 0, z: 0, rise: 0, text: '', color: 'gold',
        size: 18, w: 64, h: 28, coinVal: null, coinKind: null, coinPrefix: '', isSummary: false,
      })
    }
    for (let i = 0; i < 7; i++) this.labels.push({ pos: null, text: '', color: 'white' })
  }

  /** ≈ measureFloatSize：框宽 = 字宽 + 10（夹在 44–260），高 = 字号像素 × 1.32 + 8 */
  measureFloat(text: string, size: number): [number, number] {
    const px = fontPx(size)
    let tw: number
    if (this.measure) {
      tw = this.measure(text, px)
    } else {
      tw = 0
      for (const ch of text) tw += ch.charCodeAt(0) < 0x80 ? px * 0.56 : px
    }
    const w = Math.min(260, Math.max(44, Math.floor(tw + 10)))
    const h = Math.floor(px * 1.32 + 8)
    return [w, h]
  }

  private screenOf(x: number, y: number, z: number): { x: number; y: number } | null {
    const f = this.lastToScreen
    if (!f) return null
    const s = f(x, y, z)
    return s ? { x: s.x / this.scale, y: s.y / this.scale } : null
  }

  private applyDisplay(f: FloatSlot, text: string, size: number, color: UiColor) {
    f.text = text
    f.size = size
    f.color = color
    const [w, h] = this.measureFloat(text, size)
    f.w = w; f.h = h
  }

  private clearFloat(f: FloatSlot) {
    f.active = false
    f.coinVal = null
    f.coinKind = null
    f.coinPrefix = ''
    f.isSummary = false
  }

  /**
   * ≈ Hud.CheckTip(kind, text)：局内提示（提示条 / 醒目提示条 / 准星 / 底部 / 合同条特殊条件）超过 10 个字就记一笔 [LongTip]。
   * changedOnly = 每帧都会给的那几种（准星 / 底部 / 合同条）只在字变了时查（原版在 changed() 里查）
   */
  checkTip(kind: string, text: string | null | undefined, changedOnly = false) {
    if (typeof text !== 'string' || text === '') return
    if (changedOnly) {
      if (this.lastTip[kind] === text) return
      this.lastTip[kind] = text
    }
    const n = Array.from(text).length
    if (n > HudState.TIP_MAX) {
      const msg = `[LongTip] ${kind} ${n}字：${text}`
      this.longTips.push(msg)
      if (this.longTips.length > 100) this.longTips.splice(0, this.longTips.length - 100)
      if (this.onLongTip) this.onLongTip(msg)
    }
  }

  /**
   * 弹窗开没开（≈ 原版 Hud anyModal：合同书 / 验收单 / 超时救援 + RegisterModal 的各面板、整备、爬塔四张卡）、
   * 提示条要不要整个压掉（≈ anyToastBlocked：原版只有 TowerCards.IsOpen 注册了）。集成层接上；node 测试不接 = 都没开
   */
  isModal: () => boolean = () => false
  isToastBlocked: () => boolean = () => false
  /** 提示条自己的计时（≈ 原版 toastT_；界面层另按 toast.dur 计时显示，这里只为原版 1.0.30 弹窗延后那套判断） */
  private toastT = 0
  private toastText = ''
  /** 原版 1.0.30（ac0ffdf）adUI_.toastPending / toastDeferActive / toastFromModal */
  private toastPending: { text: string; color: ToastKind | UiColor; dur: number } | null = null
  private toastDeferActive: { text: string; color: ToastKind | UiColor; dur: number } | null = null
  private toastFromModal = false

  private emitToast(text: string, color: ToastKind | UiColor, dur: number) {
    this.toastSeq++
    this.toast = { seq: this.toastSeq, text, color, dur }
    this.toastText = text
    this.toastT = dur
  }

  private hideToast() {
    this.toastSeq++
    this.toast = { seq: this.toastSeq, text: '', dur: 0 }
    this.toastText = ''
    this.toastT = 0
  }

  /**
   * ≈ Hud.Toast(text, color, dur, opts)：默认 1.8 秒。原版 1.0.30：提示条被压（爬塔卡片开着）就收起；
   * opts.deferOnModal（爬塔进层提示）碰上弹窗开着先挂起，弹窗关了再出
   */
  showToast(text: string, kind: ToastKind | UiColor = 'white', dur = 1.8, opts?: { deferOnModal?: boolean }) {
    this.checkTip('toast', text)
    this.log.push({ text, kind, t: this.clock })
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200)
    const deferOnModal = !!(opts && opts.deferOnModal === true)
    const modalNow = this.isModal()
    if (this.isToastBlocked()) {
      this.clearToast()
      return
    }
    if (deferOnModal && modalNow) {
      this.toastPending = { text, color: kind, dur }
      this.toastDeferActive = null
      this.toastFromModal = false
      this.hideToast()
      return
    }
    this.toastPending = null
    this.toastFromModal = modalNow
    this.toastDeferActive = deferOnModal ? { text, color: kind, dur } : null
    this.emitToast(text, kind, dur)
  }

  /** ≈ Hud.ClearToast：马上收起提示条，挂起的也丢掉（弹全屏结算 / 失败卡、切层、退塔前，原版 1.0.30） */
  clearToast() {
    this.toastPending = null
    this.toastDeferActive = null
    this.toastFromModal = false
    this.hideToast()
  }

  /** 原版 1.0.30 Hud.ToastText：提示条正显示着的字（没显示 = null；测试读） */
  visibleToast(): string | null {
    return this.toastT > 0 && this.toastText !== '' ? this.toastText : null
  }

  /**
   * ≈ 原版 1.0.30 syncToastForModal（Hud.NotifyModal 和每帧 Hud.Update 都调）：
   * 压着 → 收起；弹窗开着时，不是弹窗里发的提示条收起（进层提示把剩下的时长挂起）；弹窗都关了、提示条空着 → 把挂起的那条放出来
   */
  syncToastForModal() {
    if (this.isToastBlocked()) {
      // 原版每帧调 ClearToast（只是重复置零）；这里已经空着就不再发收起事件
      if (this.toastT > 0 || this.toastPending || this.toastDeferActive) this.clearToast()
      return
    }
    if (this.isModal()) {
      if (this.toastT > 0 && !this.toastFromModal) {
        const a = this.toastDeferActive
        if (a) this.toastPending = { text: a.text, color: a.color, dur: this.toastT }
        this.toastDeferActive = null
        this.hideToast()
      }
    } else if (this.toastPending && this.toastT <= 0) {
      const p = this.toastPending
      this.toastPending = null
      this.toastFromModal = false
      this.toastDeferActive = { text: p.text, color: p.color, dur: p.dur }
      this.emitToast(p.text, p.color, p.dur || 1.8)
    }
  }

  /** ≈ Hud.Notice(text, dur)：默认 5 秒；text 空 = 收起 */
  showNotice(text: string | null, dur = 5.0) {
    this.noticeSeq++
    this.notice = { seq: this.noticeSeq, text: text || '', dur: text ? dur : 0 }
    if (text) {
      this.checkTip('notice', text)
      this.log.push({ text, kind: 'notice', t: this.clock })
      if (this.log.length > 200) this.log.splice(0, this.log.length - 200)
    }
  }

  /** 称号解锁横幅 */
  showTitle(name: string, icon?: string) {
    this.titleSeq++
    this.titleToast = { seq: this.titleSeq, name, icon }
  }

  /**
   * ≈ Hud.Float(pos, text, color, size)（原版 2bf27d7）：金币飘字先试着合并 / 并进汇总；不然占一个空槽，没有空槽就顶掉最老的
   * （汇总那条不顶）
   */
  float(pos: Vec3, text: string, color: UiColor = 'gold', size = 18) {
    let fSize = size
    const coin = parseCoinFloat(text, color, fSize)
    let coinKind: string | null = coin ? coin[0] : null
    let prefix = coin ? coin[1] : ''
    const coinVal = coin ? coin[2] : null
    if (coin && coinVal! > 0) {
      const isCrate = coinKind!.startsWith('crate:')
      const np = this.screenOf(pos.x, pos.y, pos.z)
      let mergeTarget: FloatSlot | null = null
      let summary: FloatSlot | null = null
      let regular = 0
      const maxScreen = Math.max(80.0, this.uh * 0.15)
      for (const f of this.floats) {
        if (!f.active || f.coinVal === null) continue
        if (f.isSummary) { summary = f; continue }
        if (!(f.coinKind && f.coinKind.startsWith('crate:'))) regular++
        if (!mergeTarget && np && f.coinKind === coinKind && f.mergeWindowT <= COIN_MERGE_WIN && f.totalT < 1.25) {
          const dx = f.x - pos.x, dy = f.y - pos.y, dz = f.z - pos.z
          if (dx * dx + dy * dy + dz * dz <= MERGE_MAX_WORLD_DIST_SQ) {
            const fp = this.screenOf(f.x, f.y, f.z)
            if (fp) {
              const sdx = fp.x - np.x, sdy = fp.y - np.y
              if (sdx * sdx + sdy * sdy <= maxScreen * maxScreen) mergeTarget = f
            }
          }
        }
      }
      if (mergeTarget) {
        const m = mergeTarget
        m.coinVal = m.coinVal! + coinVal!
        m.mergeWindowT = 0
        m.popT = 0
        // 位置换成最新命中点（t 不回退，接着平滑上浮），总寿命封顶 1.6 秒
        m.x = pos.x; m.y = pos.y; m.z = pos.z
        m.life = Math.min(FLOAT_MAX_TOTAL_LIFE, m.t + 0.90)
        let merged: string
        if (prefix !== '' && prefix === m.coinPrefix) {
          merged = prefix + ' +' + fmtNum(m.coinVal)
        } else {
          m.coinPrefix = ''
          merged = '+' + fmtNum(m.coinVal)
        }
        this.applyDisplay(m, merged, Math.max(m.size || 18, fSize, 22), 'gold')
        return
      }
      // 同屏普通金币飘字（含家具 / 道具；箱子奖励和车辆除外）最多 4 条，再来的并进唯一一条金色汇总「+N」
      if (!isCrate && regular >= MAX_REGULAR_COIN_FLOATS) {
        if (summary && summary.totalT < 1.25) {
          summary.coinVal = summary.coinVal! + coinVal!
          summary.mergeWindowT = 0
          summary.popT = 0
          summary.x = pos.x; summary.y = pos.y; summary.z = pos.z
          summary.life = Math.min(FLOAT_MAX_TOTAL_LIFE, summary.t + 0.90)
          this.applyDisplay(summary, '+' + fmtNum(summary.coinVal), Math.max(summary.size || 20, fSize, 22), 'gold')
          return
        } else if (summary) {
          this.clearFloat(summary)
        }
        coinKind = 'coin_summary'
        prefix = ''
        text = '+' + fmtNum(coinVal!)
        color = 'gold'
        fSize = Math.max(fSize, 22)
      }
    }
    let slot = this.floats.find(f => !f.active) || null
    if (!slot) {
      for (const f of this.floats) if (!f.isSummary && (!slot || f.totalT > slot.totalT)) slot = f
      slot = slot || this.floats[0]
    }
    slot.active = true
    slot.t = 0
    slot.totalT = 0
    slot.popT = 0
    slot.mergeWindowT = 0
    slot.life = 1.1
    slot.x = pos.x; slot.y = pos.y; slot.z = pos.z
    slot.rise = 0.9
    slot.coinVal = coinVal
    slot.coinKind = coinKind
    slot.coinPrefix = prefix
    slot.isSummary = coinKind === 'coin_summary'
    this.applyDisplay(slot, text, fSize, color || 'gold')
  }

  /** 清空所有进行中的飘字（≈ Hud.ClearFloats） */
  clearFloats() {
    for (const f of this.floats) this.clearFloat(f)
  }

  /** ≈ Hud.SetWorldLabel(i, pos, text, color)：pos = null 收起 */
  setLabel(i: number, pos: Vec3 | null, text = '', color: UiColor = 'white') {
    const l = this.labels[i]
    if (!l) return
    l.pos = pos ? { x: pos.x, y: pos.y, z: pos.z } : null
    l.text = text
    l.color = color
  }

  label(i: number): LabelSlot | undefined { return this.labels[i] }

  /** 全屏闪光（≈ Hud.ScreenFlash，原版 2bf27d7 Hud.lua 第 1803–1821 / 1919–1924 行；爬塔巨锤蓄满一锤、M4 核爆用）：颜色 0–255、按剩余比例淡出 */
  readonly flash = { r: 255, g: 255, b: 255, alpha: 0, t: 0, dur: 0.25 }
  /** color：[r,g,b]（都 ≤1 按 0–1 算，否则 0–255）或空（白）；seconds 夹在 0.05–0.45（默认 0.22）；alpha 夹在 0.05–0.85（默认 0.65） */
  screenFlash(color?: number[] | null, seconds?: number, alpha?: number) {
    let r = 255, g = 255, b = 255
    if (color && color.length) {
      const c1 = color[0] ?? 1, c2 = color[1] ?? 1, c3 = color[2] ?? 1
      if (c1 <= 1.0 && c2 <= 1.0 && c3 <= 1.0) { r = Math.floor(c1 * 255 + 0.5); g = Math.floor(c2 * 255 + 0.5); b = Math.floor(c3 * 255 + 0.5) }
      else { r = Math.floor(c1); g = Math.floor(c2); b = Math.floor(c3) }
    }
    const f = this.flash
    f.r = r; f.g = g; f.b = b
    f.dur = Math.min(0.45, Math.max(0.05, seconds ?? 0.22))
    f.t = f.dur
    f.alpha = Math.min(0.85, Math.max(0.05, alpha ?? 0.65))
  }
  /** 这一帧闪光层的不透明度（0 = 不显示） */
  flashOpacity(): number {
    const f = this.flash
    return f.t > 0 ? f.alpha * (f.t / Math.max(0.01, f.dur)) : 0
  }

  fadeIn(seconds = 0.35) { this.fadeT = seconds }
  flashUnstuck(seconds: number) { this.flashT = seconds }
  isUnstuckFlashing(): boolean { return this.flashT > 0 }
  pulseCoins() { this.coinPulse++ }

  /** 正在飘的字（测试读） */
  activeFloats(): string[] { return this.floats.filter(f => f.active).map(f => f.text) }

  /** 每帧推进计时（realDt） */
  /** holdToast = 爬塔「搬运中…」挂着（界面层这时不换、不计时提示条，见 DomUi），提示条计时跟着停 */
  update(dt: number, holdToast = false) {
    this.clock += dt
    // 提示条（≈ 原版 1.0.30 Hud.Update：先 syncToastForModal 再计时）
    this.syncToastForModal()
    if (this.toastT > 0 && !holdToast) {
      this.toastT -= dt
      if (this.toastT <= 0) {
        this.toastT = 0
        this.toastText = ''
        this.toastDeferActive = null
        this.toastFromModal = false
      }
    }
    if (this.fadeT > 0) this.fadeT = Math.max(0, this.fadeT - dt)
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt)
    if (this.flash.t > 0) this.flash.t = Math.max(0, this.flash.t - dt)
    for (const f of this.floats) {
      if (!f.active) continue
      f.t += dt
      f.totalT += dt
      f.popT += dt
      f.mergeWindowT += dt
      if (f.t >= f.life || f.totalT >= FLOAT_MAX_TOTAL_LIFE) this.clearFloat(f)
    }
  }

  private box(cx: number, cy: number, w: number, h: number): Box {
    const b = this.boxPool.pop() || { cx: 0, cy: 0, w: 0, h: 0, top: 0, bottom: 0 }
    b.cx = cx; b.cy = cy; b.w = w; b.h = h; b.top = cy - h * 0.5; b.bottom = cy + h * 0.5
    return b
  }

  /** 和已经摆好的框有没有重叠（≈ overlapsBox：左右留 10、上下留 6）；有就返回挡着的那个 */
  private hitBox(cx: number, cy: number, w: number, h: number): Box | null {
    for (const p of this.placed) {
      if (Math.abs(cx - p.cx) < (w + p.w) * 0.5 + 10 && Math.abs(cy - p.cy) < (h + p.h) * 0.5 + 6) return p
    }
    return null
  }

  /** 黑场不透明度（≈ opacity = fadeT / 0.35） */
  fadeAlpha(): number { return this.fadeT > 0 ? Math.min(1, this.fadeT / 0.35) : 0 }

  /**
   * 投影：飘字（位置 = 起点 + 上升 rise × t，摆好位置、不透明度、弹一下的缩放，坐标是基准像素）和场景标签（视口 CSS 像素）。
   * screen = 1 基准像素多少 CSS 像素、视口 CSS 宽高（界面层给；node 测试不给按 1 倍 1150×531）
   */
  project(toScreen: (x: number, y: number, z: number) => { x: number; y: number } | null,
    screen?: { scale: number; w: number; h: number }): { floats: FloatView[]; labels: WorldLabelView[] } {
    this.lastToScreen = toScreen
    this.scale = screen && screen.scale > 0 ? screen.scale : 1
    if (screen) { this.uw = screen.w / this.scale; this.uh = screen.h / this.scale }
    const uw = this.uw, uh = this.uh
    // 已摆的框：先放连击字（≈ comboObstacle_：准星 6×6 容器左上 (uw/2-3, uh/2-3)，连击字 left 34 top -14）
    for (const b of this.placed) this.boxPool.push(b)
    this.placed.length = 0
    if (this.combo >= 3) {
      const txt = `连击 ×${this.combo}`
      const cfs = Math.max(18, Math.min(26, 16 + this.combo * 0.25))
      const cc = this.comboCache
      if (cc.text !== txt || cc.fs !== cfs) { cc.text = txt; cc.fs = cfs; [cc.w, cc.h] = this.measureFloat(txt, cfs) }
      const left = uw * 0.5 + 31, top = uh * 0.5 - 17
      this.placed.push(this.box(left + cc.w * 0.5, top + cc.h * 0.5, cc.w, cc.h))
    }
    const fo = this.floatOut
    fo.length = 0
    for (const f of this.floats) {
      if (!f.active) continue
      const s = this.screenOf(f.x, f.y + f.rise * f.t, f.z)
      const a = f.t < f.life * 0.6 ? 1.0 : Math.max(0, 1.0 - (f.t - f.life * 0.6) / (f.life * 0.4))
      const pop = f.popT < 0.12 ? 1.0 + (0.12 - f.popT) * 3 : 1.0
      let visible = false, fx = 0, fy = 0
      if (s) {
        // 按缩放后的宽高摆：屏幕上下各留 78（≥ 14.5% 屏高）、左右 12；同列先往上再往下让，不行换左右列
        const bw = f.w * pop, bh = f.h * pop
        const minY = Math.max(78.0, uh * 0.145) + bh * 0.5
        const maxY = Math.max(minY + 4.0, uh - 78.0 - bh * 0.5)
        const minX = bw * 0.5 + 12.0
        const maxX = Math.max(minX + 4.0, uw - bw * 0.5 - 12.0)
        const baseX = Math.min(maxX, Math.max(minX, s.x))
        const baseY = Math.min(maxY, Math.max(minY, s.y))
        const colStep = Math.max(130.0, bw + 18.0)
        for (const off of FLOAT_COL_OFFSETS) {
          const tx = Math.min(maxX, Math.max(minX, baseX + off * colStep))
          let ty = baseY
          for (let k = 0; k < 24; k++) {
            const hit = this.hitBox(tx, ty, bw, bh)
            if (!hit) { visible = true; fx = tx; fy = ty; break }
            const ny = hit.top - bh * 0.5 - 8.0
            if (ny < minY || ny >= ty - 1.0) break
            ty = ny
          }
          if (visible) break
          ty = baseY
          for (let k = 0; k < 24; k++) {
            const hit = this.hitBox(tx, ty, bw, bh)
            if (!hit) { visible = true; fx = tx; fy = ty; break }
            const ny = hit.bottom + bh * 0.5 + 8.0
            if (ny > maxY || ny <= ty + 1.0) break
            ty = ny
          }
          if (visible) break
        }
        if (visible) this.placed.push(this.box(fx, fy, bw, bh))
      }
      fo.push({ id: f.id, text: f.text, x: fx, y: fy, h: f.h, t: f.t, alpha: a, scale: pop, color: f.color, size: f.size, visible })
    }
    const lo = this.labelOut
    lo.length = 0
    if (!this.labelsHidden) {
      for (let i = 1; i < this.labels.length; i++) {
        const l = this.labels[i]
        if (!l.pos) continue
        const s = toScreen(l.pos.x, l.pos.y, l.pos.z)
        if (s) lo.push({ id: i, text: l.text, x: s.x, y: s.y, color: l.color })
      }
    }
    return { floats: fo, labels: lo }
  }
}
